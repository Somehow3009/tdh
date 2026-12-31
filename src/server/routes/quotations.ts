import { randomUUID } from "node:crypto";
import { Router, type RequestHandler, type Response } from "express";
import { Prisma, PrismaClient } from "@prisma/client";
import {
  DEFAULT_COST_PRICE_RATIO,
  calculateFactoryCost,
  calculateQuotationCosting,
  calculateProposedPrice,
  resolveConfigToCostComponents,
  calculateSlaDeadline,
  calculateSlaStatus,
  calculateTotalOrderValue,
  buildCostBreakdown,
  buildManufacturingProcessSteps,
  assessCostPriceRatio,
  type CostingBomComponent,
  resolveRfqApprovalStatus,
  resolveSalesPriceApprovalStatus,
  calculateMultiItemTotals,
  explainRfqApproval,
  resolveInitialRfqStage,
  type RfqApprovalStatus,
  type FactoryCostSpecInput,
} from "../services/costingEngine";
import { isFinishingOption, isSquareMeterUnit, multiItemApprovalValueVnd, readMultiItemSnapshot, readRfqItems, singleItemUnitSummary, type RfqItem } from "../services/rfqItemSnapshot";
import { requireAuth, salesDataMask, technicalDataMask, type AuthenticatedRequest } from "../middleware/auth";
import { generateQuotationPdf, safePdfFilename } from "../services/pdfService";
import { parseDraftQuotationPdfInput } from "../services/draftQuotationPdf";
import { generateCustomerQuotationSpreadsheet, type ExportLineItem } from "../services/quotationSpreadsheetService";
import { getProductReferenceImage } from "../services/productReferenceImages";
import {
  legalTermsFromSalesTerms,
  salesTermsForQuotation,
  salesTermsFromInput,
  salesTermsFromPreset,
  requiresSalesManagerPaymentApproval,
  applyPaymentApprovalRoute,
  SYSTEM_DEFAULT_SALES_TERMS,
  type SalesTerms,
} from "../services/commercialTerms";
import {
  costingProfileMatchesSpecification,
  normalizeTdswSourceLabel,
  tdswSpecificationLengthChoices,
  tdswSupportedTreatments,
} from "../../shared/tdswProductSpecifications";
import { tdswSpecificationsFromDatabase } from "../services/tdswSpecificationsFromDatabase";
import { resolveExactSpecificationProfile } from "../services/productSpecificationMapping";
import {
  normalizeProfileAttribute,
  normalizedFinishType,
  profileBoardStructure as resolveProfileBoardStructure,
  profileConstructionVariant,
  profileDisplayName as resolveProfileDisplayName,
  profileThermalProcess,
  profileWoodSpecies as resolveProfileWoodSpecies,
  sameProductProfileFamily,
} from "../../shared/productProfileMatching";
import { durationMinutes, estimateSlaDeadlineFrom, getStageSlaStatus, STAGE_SLA_HOURS, stageDeadlineFrom } from "../services/stageSla";
import { incrementQuoteVersion, resolveSalesRevisionApproval } from "../services/salesRevision";
import { calculateProductMetrics, createProductDimensionBomItem, deriveDimensionGuardrails, isWithinDimensionGuardrails, type ProductDimensions } from "../services/productDimensions";
import {
  calculateCostingProfileQuote,
  profileCoreMaterialFromBom,
  profilesForFinishing,
} from "../services/costingProfilePricing";
import { calculateFactoryCostVariance, calculateFinancialOverride, resolveOverrideApprovalStatus } from "../services/financialOverride";
import { roundPercent, roundVND } from "../services/mathUtils";
import { assessProductFeasibility } from "../services/feasibilityEngine";
import { canSalesManagerDecide, isSalesApproverRole, loadApprovalPolicy, salesApprovalStatusForSubmission, salesApprovalTargetRole, salesSubmissionNeedsTeamLead, type ApprovalPolicy } from "../services/approvalPolicy";
import { idempotencyKey } from "../middleware/idempotency";
import { logger } from "../utils/logger";
import { ensureImmutableVersionSnapshot } from "../services/quotationRepository";
import { missingNotificationCandidates, type NotificationCandidate } from "../services/notificationPersistence";
import { enqueueSalesManagerNotificationEmail } from "../services/notificationEmailOutbox";
import { SALES_MANAGER_NOTIFICATION_RECIPIENT } from "../services/notificationEmail";
import { ApprovalStatus } from "../../shared/domainEnums";
import { parseId } from "../utils/ids";
import { stringifyWithBigInt } from "../utils/json";
import { canCreateQuotation, canModifyOwnQuotation, canReviseQuotationStatus, isClosedQuotationStatus, salesDirectorApprovalScope, salesDirectorQuotationScope, salesTeamLeadApprovalScope, salesTeamLeadQuotationScope } from "../services/quotationPermissions";
import { DUPLICATE_CUSTOMER_SIMILARITY_THRESHOLD, findBestDuplicateQuotation, fuzzyStringSimilarity } from "../services/duplicateQuotationMatcher";
import { parseLineDiscountPercent } from "../services/discountPrecision";
import { resolveProductReferenceCode } from "../services/productReferenceImages";

const prisma = new PrismaClient();
const router = Router();
const LEGACY_PENDING_PRICING_STATUS = "PENDING_PRICING_MGR";

function closedQuotationReadOnlyMessage(status: string): string {
  return status === "WIN" || status === "WON" ? "Báo giá đã chốt hợp đồng và chỉ có thể xem." : "Báo giá đã ghi nhận không chốt và chỉ có thể xem.";
}

async function findNonSelectableProfileCodes(items: unknown[]): Promise<string[]> {
  void items;
  return [];
}

function isTransactionConflict(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === "P2034");
}

async function retryReadOnTransactionConflict<T>(read: () => Promise<T>, maxRetries = 2): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try { return await read(); }
    catch (error) {
      if (!isTransactionConflict(error) || attempt >= maxRetries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
    }
  }
}

function asyncReadRoute(handler: (request: AuthenticatedRequest, response: Response) => Promise<void>): RequestHandler {
  return (request, response, next) => {
    void retryReadOnTransactionConflict(() => handler(request as AuthenticatedRequest, response))
      .catch((error: unknown) => {
        if (isTransactionConflict(error) && error && typeof error === "object") {
          (error as { statusCode?: number }).statusCode = 503;
        }
        if (error && typeof error === "object" && "code" in error
          && (error as { code?: unknown }).code === "IMPORT_ELIGIBILITY_INVALID") {
          (error as { statusCode?: number }).statusCode = 503;
        }
        next(error);
      });
  };
}

function projectNameFromSnapshot(snapshotJson: string | null | undefined): string | null {
  if (!snapshotJson) return null;
  try {
    const snapshot = JSON.parse(snapshotJson) as { metadata?: { projectName?: unknown }; projectName?: unknown };
    const name = snapshot.metadata?.projectName ?? snapshot.projectName;
    return typeof name === "string" && name.trim() ? name.trim() : null;
  } catch { return null; }
}

function customerNotesFromSnapshot(snapshotJson: string | null | undefined): string | null {
  const snapshot = readRfqSnapshot(snapshotJson);
  const metadata = isRecord(snapshot.metadata) ? snapshot.metadata : {};
  return typeof metadata.customerNotes === "string" && metadata.customerNotes.trim()
    ? metadata.customerNotes.trim() : null;
}

function vatRateFromSnapshot(snapshotJson: string | null | undefined): 0 | 0.08 | 0.1 {
  const snapshot = readRfqSnapshot(snapshotJson);
  const metadata = isRecord(snapshot.metadata) ? snapshot.metadata : {};
  const value = metadata.vatRate;
  return value === 0 || value === 0.08 || value === 0.1 ? value : 0.08;
}

function salesTermsFromSnapshot(snapshotJson: string | null | undefined): SalesTerms {
  if (!snapshotJson) return { ...SYSTEM_DEFAULT_SALES_TERMS, otherTerms: [...SYSTEM_DEFAULT_SALES_TERMS.otherTerms] };
  let snapshot: unknown;
  try {
    snapshot = JSON.parse(snapshotJson);
  } catch {
    throw new Error("Quotation snapshot contains invalid JSON; customer document cannot be generated.");
  }
  if (!isRecord(snapshot) || !isRecord(snapshot.metadata)) {
    return { ...SYSTEM_DEFAULT_SALES_TERMS, otherTerms: [...SYSTEM_DEFAULT_SALES_TERMS.otherTerms] };
  }
  return salesTermsFromInput(snapshot.metadata.salesTerms);
}

function legalTermsFromSnapshot(snapshotJson: string | null | undefined): string[] {
  if (!snapshotJson) return legalTermsFromSalesTerms(SYSTEM_DEFAULT_SALES_TERMS);
  let snapshot: unknown;
  try {
    snapshot = JSON.parse(snapshotJson);
  } catch {
    throw new Error("Quotation snapshot contains invalid JSON; customer document cannot be generated.");
  }
  if (isRecord(snapshot) && isRecord(snapshot.metadata) && Array.isArray(snapshot.metadata.legalTerms)) {
    const terms = snapshot.metadata.legalTerms.filter((term): term is string => typeof term === "string");
    if (terms.length) return terms;
  }
  return legalTermsFromSalesTerms(salesTermsFromSnapshot(snapshotJson));
}

function customerNotesFromInput(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 500) : null;
}

function internalNotesFromInput(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 1000) : null;
}

function discountReasonFromInput(value: unknown, hasDiscount: boolean): string | null {
  const reason = typeof value === "string" ? value.trim().slice(0, 500) : "";
  if (hasDiscount && !reason) throw new TypeError("discountReason is required when a line or order price adjustment is requested");
  return reason || null;
}

function paymentTermsReasonFromInput(value: unknown, requiresApproval: boolean): string | null {
  const reason = typeof value === "string" ? value.trim().slice(0, 500) : "";
  if (requiresApproval && !reason) {
    throw new TypeError("A payment terms reason is required when the advance is below 50%");
  }
  return reason || null;
}

function hasQuotationDiscount(items: unknown, orderDiscountPercent: number): boolean {
  return orderDiscountPercent !== 0 || (Array.isArray(items) && items.some((item) => isRecord(item)
    && (typeof item.lineDiscountPercent === "number" ? item.lineDiscountPercent !== 0
      : typeof item.multiplier === "number" && item.multiplier !== 1)));
}

function orderDiscountPercentFromInput(value: unknown): number {
  const percent = value === undefined ? 0 : value;
  if (typeof percent !== "number" || !Number.isFinite(percent) || percent >= 100) {
    throw new TypeError("orderDiscountPercent must be less than 100 so the quoted price remains positive");
  }
  return parseLineDiscountPercent(percent, "orderDiscountPercent");
}

type QuotationExportPresentation = {
  currency: "VND" | "USD" | "AUD" | "CAD";
  exchangeRateVndPerUnit: number | null;
  incoterm: string;
  destinationPort: string;
  freightVnd: number;
  insuranceVnd: number;
  otherCifFeesVnd: number;
};

const DEFAULT_QUOTATION_EXPORT_PRESENTATION: QuotationExportPresentation = {
  currency: "VND",
  exchangeRateVndPerUnit: null,
  incoterm: "",
  destinationPort: "",
  freightVnd: 0,
  insuranceVnd: 0,
  otherCifFeesVnd: 0,
};

function quotationExportPresentationFromInput(
  value: unknown,
  fallback: QuotationExportPresentation = DEFAULT_QUOTATION_EXPORT_PRESENTATION,
): QuotationExportPresentation {
  if (value === undefined || value === null) return { ...fallback };
  if (!isRecord(value)) throw new TypeError("quotationExportPresentation must be an object");
  const currency = value.currency;
  if (currency !== "VND" && currency !== "USD" && currency !== "AUD" && currency !== "CAD") {
    throw new TypeError("quotation currency must be VND, USD, AUD, or CAD");
  }
  const exchangeRate = value.exchangeRateVndPerUnit;
  let exchangeRateVndPerUnit: number | null = null;
  if (currency === "AUD" || currency === "CAD") {
    if (typeof exchangeRate !== "number" || !Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      throw new TypeError(`A positive VND-per-${currency} exchange rate is required`);
    }
    exchangeRateVndPerUnit = exchangeRate;
  }
  const fee = (key: string) => {
    const amount = value[key] === undefined ? 0 : value[key];
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000_000) {
      throw new TypeError(`${key} must be a non-negative VND amount`);
    }
    return roundVND(amount);
  };
  const incoterm = typeof value.incoterm === "string" ? value.incoterm.trim().slice(0, 80) : "";
  const destinationPort = typeof value.destinationPort === "string" ? value.destinationPort.trim().slice(0, 120) : "";
  const freightVnd = fee("freightVnd");
  const insuranceVnd = fee("insuranceVnd");
  const otherCifFeesVnd = fee("otherCifFeesVnd");
  return { currency, exchangeRateVndPerUnit, incoterm, destinationPort, freightVnd, insuranceVnd, otherCifFeesVnd };
}

function quotationFeesVnd(presentation: QuotationExportPresentation): number {
  return roundVND(presentation.freightVnd + presentation.insuranceVnd + presentation.otherCifFeesVnd);
}

function quotationFeesVndFromInput(value: unknown): number {
  if (value === undefined) return 0;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1_000_000_000_000) {
    throw new TypeError("quotationFeesVnd must be a non-negative VND amount");
  }
  return roundVND(value);
}

function quotationExportPresentationFromSnapshot(snapshotJson: string | null | undefined): QuotationExportPresentation {
  const metadata = readRfqSnapshot(snapshotJson).metadata;
  if (!isRecord(metadata) || metadata.quotationExportPresentation === undefined) {
    return { ...DEFAULT_QUOTATION_EXPORT_PRESENTATION };
  }
  const saved = metadata.quotationExportPresentation;
  const parsed = quotationExportPresentationFromInput(saved);
  const savedRate = isRecord(saved) ? saved.exchangeRateVndPerUnit : undefined;
  return parsed.currency === "USD" && typeof savedRate === "number" && Number.isFinite(savedRate) && savedRate > 0
    ? { ...parsed, exchangeRateVndPerUnit: savedRate }
    : parsed;
}

async function resolveQuotationExportPresentation(value: QuotationExportPresentation): Promise<QuotationExportPresentation> {
  if (value.currency !== "USD") return value;
  const setting = await prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" }, select: { numberValue: true } });
  if (typeof setting?.numberValue !== "number" || !Number.isFinite(setting.numberValue) || setting.numberValue <= 0) {
    throw Object.assign(new Error("USD/VND rate is not configured by the Pricing team"), { statusCode: 409 });
  }
  return { ...value, exchangeRateVndPerUnit: setting.numberValue };
}

function salesTermsPresetData(terms: SalesTerms, ownerUserId: bigint, name: string) {
  return {
    ownerUserId, presetType: "PERSONAL", name,
    transportTerms: terms.transportTerms, progressTerms: terms.progressTerms, paymentTerms: terms.paymentTerms,
    deposit1Percent: terms.deposit1Percent, deposit2Percent: terms.deposit2Percent, deposit3Percent: terms.deposit3Percent,
    quoteValidityDays: terms.quoteValidityDays, advanceGuaranteeTerms: terms.advanceGuaranteeTerms,
    otherTermsJson: JSON.stringify(terms.otherTerms),
  };
}

function quoteItemsForRole<T extends { internalNotes?: string | null }>(items: readonly T[], role: string): T[] {
  const canViewInternalNotes = ["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR", "TECH_STAFF", "TECH_MANAGER"].includes(role);
  return items.map((item) => canViewInternalNotes ? { ...item } : { ...item, internalNotes: undefined });
}

async function resolvePersonalTermsPresetId(value: unknown, ownerUserId: bigint): Promise<bigint | null> {
  if (value === undefined || value === null || value === "SYSTEM_DEFAULT" || value === "CUSTOM") return null;
  const id = parseId(value);
  if (id === null) throw Object.assign(new TypeError("Invalid salesTermsPresetId"), { statusCode: 400 });
  const preset = await prisma.salesTermsPreset.findFirst({
    where: { id, ownerUserId, presetType: "PERSONAL" }, select: { id: true },
  });
  if (!preset) throw Object.assign(new Error("Sales terms preset not found"), { statusCode: 404 });
  return id;
}

function salesTermsPresetSelection(value: unknown, presetId: bigint | null): string {
  if (value === "CUSTOM") return "CUSTOM";
  return presetId?.toString() ?? "SYSTEM_DEFAULT";
}

type QuotationForeignKeyKind =
  | "SALES_TERMS_PRESET"
  | "ASSIGNED_MANAGER"
  | "CREATED_BY"
  | "COSTING_PROFILE"
  | "NOTIFICATION_RECIPIENT"
  | "NOTIFICATION_CREATOR"
  | "VERSION_CHANGED_BY"
  | "DISCOUNT_ACTOR"
  | "BOM_UPDATED_BY"
  | "PRICING_APPROVER"
  | "EXECUTIVE_APPROVER"
  | "LOCKED_BY"
  | "QUOTATION"
  | "PRODUCT_SPECIFICATION"
  | "SPECIFICATION_PROFILE_MAPPING"
  | "ORDER_DISCOUNT_PERCENT"
  | "UNKNOWN";

function quotationForeignKeyKind(meta: unknown): QuotationForeignKeyKind {
  const text = typeof meta === "object" && meta
    ? JSON.stringify(meta)
    : String(meta ?? "");
  const value = text.toLocaleLowerCase("en-US");
  if (/rfq.*sales.*terms|salestermspreset/i.test(value)) return "SALES_TERMS_PRESET";
  if (/preferredsalestermspreset/i.test(value)) return "SALES_TERMS_PRESET";
  if (/orderdiscountpercent/i.test(value)) return "ORDER_DISCOUNT_PERCENT";
  if (/assignedmanager|rfqassignedmanager/i.test(value)) return "ASSIGNED_MANAGER";
  if (/rfq.*createdby|createdbyuserid/i.test(value)) return "CREATED_BY";
  if (/costingprofile/i.test(value)) return "COSTING_PROFILE";
  if (/notification.*recipient|recipientuserid/i.test(value)) return "NOTIFICATION_RECIPIENT";
  if (/notification.*createdby|createdbyuserid.*notification/i.test(value)) return "NOTIFICATION_CREATOR";
  if (/versionhistory.*changedby|changedbyuserid/i.test(value)) return "VERSION_CHANGED_BY";
  if (/discountaudit.*actor|actoruserid/i.test(value)) return "DISCOUNT_ACTOR";
  if (/bom.*updatedby|updatedbyuserid/i.test(value)) return "BOM_UPDATED_BY";
  if (/pricingapprovedby/i.test(value)) return "PRICING_APPROVER";
  if (/executiveapprovedby/i.test(value)) return "EXECUTIVE_APPROVER";
  if (/lockedbyuserid/i.test(value)) return "LOCKED_BY";
  if (/productspecificationcostingprofile|costingprofile.*mapping/i.test(value)) return "SPECIFICATION_PROFILE_MAPPING";
  if (/productspecification/i.test(value)) return "PRODUCT_SPECIFICATION";
  if (/rfqquotation|rfqid|quotationid/i.test(value)) return "QUOTATION";
  return "UNKNOWN";
}

function quotationForeignKeyMessage(kind: QuotationForeignKeyKind): string {
  switch (kind) {
    case "SALES_TERMS_PRESET":
      return "Điều khoản Sales đã thay đổi hoặc không còn tồn tại. Vui lòng tải lại điều khoản hoặc chọn lại.";
    case "ASSIGNED_MANAGER":
      return "Người duyệt hoặc trưởng nhóm đã thay đổi. Vui lòng tải lại trang và chọn lại.";
    case "CREATED_BY":
      return "Tài khoản tạo báo giá không còn hoạt động hoặc không còn hợp lệ. Vui lòng đăng nhập lại.";
    case "COSTING_PROFILE":
      return "Profile tính giá đã thay đổi hoặc không còn tồn tại. Vui lòng tải lại danh mục và tính lại.";
    case "NOTIFICATION_RECIPIENT":
      return "Người nhận thông báo không còn hợp lệ hoặc đã bị vô hiệu hóa. Vui lòng tải lại người duyệt.";
    case "NOTIFICATION_CREATOR":
      return "Tài khoản tạo thông báo không còn hợp lệ. Vui lòng đăng nhập lại.";
    case "VERSION_CHANGED_BY":
      return "Người tạo lịch sử báo giá không còn hợp lệ. Vui lòng đăng nhập lại.";
    case "DISCOUNT_ACTOR":
      return "Tài khoản thực hiện điều chỉnh giá không còn hợp lệ. Vui lòng đăng nhập lại.";
    case "BOM_UPDATED_BY":
      return "Tài khoản cập nhật BOM không còn hợp lệ. Vui lòng đăng nhập lại.";
    case "PRICING_APPROVER":
      return "Người phê duyệt Báo giá đã thay đổi. Vui lòng tải lại dữ liệu phê duyệt.";
    case "EXECUTIVE_APPROVER":
      return "Người phê duyệt điều hành đã thay đổi. Vui lòng tải lại dữ liệu phê duyệt.";
    case "LOCKED_BY":
      return "Người khóa báo giá không còn hợp lệ. Vui lòng tải lại báo giá.";
    case "QUOTATION":
      return "Báo giá hoặc dữ liệu lịch sử của báo giá không còn tồn tại. Vui lòng tải lại.";
    case "PRODUCT_SPECIFICATION":
      return "Quy cách sản phẩm đã thay đổi hoặc không còn tồn tại. Vui lòng tải lại danh mục quy cách.";
    case "SPECIFICATION_PROFILE_MAPPING":
      return "Mapping quy cách và profile tính giá đã thay đổi. Vui lòng tải lại danh mục và tính lại.";
    case "ORDER_DISCOUNT_PERCENT":
      return "Hệ số điều chỉnh toàn đơn không hợp lệ. Hệ số phải lớn hơn 0 và điều chỉnh trước thuế phải nhỏ hơn 100%.";
    default:
      return "Dữ liệu tham chiếu của báo giá đã thay đổi hoặc không còn tồn tại. Vui lòng tải lại dữ liệu và thử lại.";
  }
}

async function validateActiveUser(
  tx: Prisma.TransactionClient,
  userId: bigint,
  label: string,
  allowedRoles?: readonly string[],
): Promise<void> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true, deletedAt: true, role: true },
  });
  if (!user?.isActive || user.deletedAt
    || (allowedRoles && !allowedRoles.includes(user.role))) {
    throw Object.assign(new Error(`${label} không còn hoạt động hoặc không đúng vai trò.`), {
      statusCode: 409,
      code: "QUOTATION_REFERENCE_STALE",
    });
  }
}

async function validateCostingProfileInTransaction(
  tx: Prisma.TransactionClient,
  profileId: bigint,
  profileCode: string,
  profileVersion: string,
): Promise<void> {
  const profile = await tx.productCostingProfile.findFirst({
    where: {
      id: profileId,
      profileCode,
      profileVersion,
      status: "ACTIVE",
      isActive: true,
    },
    select: { id: true },
  });
  if (!profile) {
    throw Object.assign(new Error("Profile tính giá đã thay đổi hoặc không còn tồn tại."), {
      statusCode: 409,
      code: "QUOTATION_REFERENCE_STALE",
    });
  }
}

async function validateTermsPresetInTransaction(
  tx: Prisma.TransactionClient,
  presetId: bigint | null,
  ownerUserId: bigint,
): Promise<void> {
  if (presetId === null) return;
  const preset = await tx.salesTermsPreset.findFirst({
    where: { id: presetId, ownerUserId, presetType: "PERSONAL" },
    select: { id: true },
  });
  if (!preset) {
    throw Object.assign(new Error("Điều khoản Sales đã thay đổi hoặc không còn tồn tại."), {
      statusCode: 409,
      code: "QUOTATION_REFERENCE_STALE",
    });
  }
}

function savedSalesTermsPresetSelection(snapshotJson: string | null | undefined, presetId: bigint | null): string {
  if (presetId) return presetId.toString();
  const metadata = readRfqSnapshot(snapshotJson).metadata;
  return isRecord(metadata) && metadata.salesTermsPresetId === "CUSTOM" ? "CUSTOM" : "SYSTEM_DEFAULT";
}

async function exportItemsForCustomer(items: RfqItem[], orderDiscountPercent: number): Promise<ExportLineItem[]> {
  const profileCodes = [...new Set(items.filter((item) => !resolveProductReferenceCode(item.productCode))
    .map((item) => item.profileCode).filter((code): code is string => Boolean(code)))];
  const profiles = profileCodes.length ? await prisma.productCostingProfile.findMany({
    where: { profileCode: { in: profileCodes } },
    select: { profileCode: true, bomJson: true },
  }) : [];
  const catalogCodeByProfileCode = new Map(profiles.flatMap((profile) => {
    const code = catalogProductCodeFromProfileBom(profile.bomJson);
    return code ? [[profile.profileCode, code] as const] : [];
  }));
  return items.map((item) => ({
    id: item.id,
    productCode: resolveProductReferenceCode(item.productCode, catalogCodeByProfileCode.get(item.profileCode ?? "")),
    productFamily: item.productFamily, productSpec: item.productSpec,
    description: item.description, treatmentOption: item.treatmentOption, surfaceFinish: item.surfaceFinish,
    productApplication: item.productApplication,
    finishingOption: item.finishingOption, thicknessMm: item.thicknessMm,
    widthMm: item.widthMm, lengthMm: item.lengthMm, quantity: item.quantity, quantityUnit: item.quantityUnit,
    baseUnitPrice: item.baseUnitPrice, quotedUnitPrice: item.quotedUnitPrice,
    lineDiscountPercent: item.lineDiscountPercent, lineDiscountAmountVnd: item.lineDiscountAmountVnd,
    subtotalAmountVnd: item.subtotalAmountVnd,
    notes: item.customerNotes ?? item.notes,
  }));
}

function catalogProductCodeFromProfileBom(bomJson: string | null | undefined): string | undefined {
  if (!bomJson) return undefined;
  try {
    const bom: unknown = JSON.parse(bomJson);
    if (!isRecord(bom) || typeof bom.catalogProductCode !== "string") return undefined;
    return bom.catalogProductCode.trim() || undefined;
  } catch {
    return undefined;
  }
}

function baseTargetPriceFromSnapshot(snapshotJson: string | null | undefined): number | null {
  const snapshot = readRfqSnapshot(snapshotJson);
  const metadata = isRecord(snapshot.metadata) ? snapshot.metadata : {};
  const quotation = isRecord(snapshot.quotation) ? snapshot.quotation : {};
  const value = metadata.baseTargetPriceVnd ?? quotation.baseTargetPriceVnd;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function discountAmountVndForQuote(input: {
  baseTargetPriceVnd: number | null | undefined;
  proposedPriceVnd: number;
  areaSqm: number;
  multiItemQuote: ReturnType<typeof readMultiItemSnapshot>;
}): number | undefined {
  const { baseTargetPriceVnd, proposedPriceVnd, areaSqm, multiItemQuote } = input;
  if (multiItemQuote) {
    const itemBaseTotal = multiItemQuote.items.reduce((sum, item) => sum + item.baseUnitPrice * item.quantity, 0);
    const baselineTotal = Number.isFinite(itemBaseTotal) && itemBaseTotal > 0 ? itemBaseTotal : baseTargetPriceVnd;
    if (typeof baselineTotal !== "number" || !Number.isFinite(baselineTotal)) return undefined;
    return roundVND(baselineTotal - multiItemQuote.subtotalVnd);
  }
  if (typeof baseTargetPriceVnd !== "number" || !Number.isFinite(baseTargetPriceVnd)) return undefined;
  return roundVND((baseTargetPriceVnd - proposedPriceVnd) * areaSqm);
}

type SnapshotVersion = { key: string; label: string; version: string };
type RfqVersionSnapshots = { pricing: SnapshotVersion[]; technical: SnapshotVersion[] };

function readRfqSnapshot(snapshotJson: string | null | undefined): Record<string, unknown> {
  let snapshot: Record<string, unknown> = {};
  try { const parsed: unknown = snapshotJson ? JSON.parse(snapshotJson) : {}; if (isRecord(parsed)) snapshot = parsed; } catch { /* tolerate legacy malformed snapshots */ }
  return snapshot;
}

function manualRequestItemsFromSnapshot(snapshotJson: string | null | undefined): Array<Record<string, unknown>> {
  const quotation = readRfqSnapshot(snapshotJson).quotation;
  if (!isRecord(quotation) || !Array.isArray(quotation.items)) return [];
  return quotation.items.filter(isRecord);
}

async function findDuplicateSkuWarning(customerName: string, items: readonly unknown[]) {
  const knownCustomers = await prisma.rfqQuotation.findMany({
    distinct: ["customerName"],
    select: { customerName: true },
  });
  const candidateNames = [...new Set(knownCustomers
    .filter((candidate) => fuzzyStringSimilarity(customerName, candidate.customerName) >= DUPLICATE_CUSTOMER_SIMILARITY_THRESHOLD)
    .map((candidate) => candidate.customerName))];
  if (candidateNames.length === 0) return null;
  const candidates: Array<{
    id: bigint; rfqCode: string; customerName: string; dealStatus: string | null;
    costingProfileCode: string | null; costingProfileSnapshotJson: string | null;
  }> = [];
  for (let offset = 0; offset < candidateNames.length; offset += 500) {
    candidates.push(...await prisma.rfqQuotation.findMany({
      where: {
        customerName: { in: candidateNames.slice(offset, offset + 500) },
        OR: [{ dealStatus: null }, { dealStatus: { notIn: ["WIN", "LOST"] } }],
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, rfqCode: true, customerName: true, dealStatus: true, costingProfileCode: true, costingProfileSnapshotJson: true },
    }));
  }
  const match = findBestDuplicateQuotation(customerName, items, candidates.map((candidate) => {
    const snapshot = readRfqSnapshot(candidate.costingProfileSnapshotJson);
    const metadata = isRecord(snapshot.metadata) ? snapshot.metadata : {};
    const multiItem = isRecord(metadata.multiItemQuote) ? metadata.multiItemQuote
      : isRecord(snapshot.multiItemQuote) ? snapshot.multiItemQuote : null;
    const itemsSnapshot = multiItem && Array.isArray(multiItem.items) ? multiItem.items
      : manualRequestItemsFromSnapshot(candidate.costingProfileSnapshotJson);
    return {
      id: candidate.id.toString(),
      rfqCode: candidate.rfqCode,
      customerName: candidate.customerName,
      items: itemsSnapshot,
      fallbackProfileCode: candidate.costingProfileCode,
      dealStatus: candidate.dealStatus,
    };
  }));
  return match ? { ...match, rfqId: BigInt(match.rfqId) } : null;
}

async function salesApprovalNotificationRecipients(salesOwnerId: bigint): Promise<bigint[]> {
  const owner = await prisma.user.findUnique({ where: { id: salesOwnerId }, select: { managerId: true } });
  if (owner?.managerId) {
    const manager = await prisma.user.findFirst({ where: { id: owner.managerId, role: { in: ["SALES_TEAM_LEAD", "SALES_DIRECTOR", "SALES_MANAGER"] }, isActive: true }, select: { id: true } });
    if (manager) return [manager.id];
  }
  const designated = await designatedApproverId("SALES_DIRECTOR");
  if (designated) return [designated];
  const managers = await prisma.user.findMany({ where: { role: { in: ["SALES_TEAM_LEAD", "SALES_DIRECTOR", "SALES_MANAGER"] }, isActive: true }, select: { id: true } });
  return managers.map((manager) => manager.id);
}

async function executiveApprovalNotificationRecipients(): Promise<bigint[]> {
  const executives = await prisma.user.findMany({
    where: { role: { in: ["EXECUTIVE", "EXECUTIVE_APPROVER"] }, isActive: true, deletedAt: null },
    select: { id: true },
  });
  return executives.map((user) => user.id);
}

async function persistExecutiveApprovalFanout(
  tx: Prisma.TransactionClient,
  createdByUserId: bigint,
  quotation: { id: bigint; rfqCode: string },
  eventKey: string,
  title: string,
  message: string,
): Promise<void> {
  const executives = await tx.user.findMany({
    where: { role: { in: ["EXECUTIVE", "EXECUTIVE_APPROVER"] }, isActive: true, deletedAt: null },
    select: { id: true },
  });
  for (const executive of executives) {
    await persistDirectRfqNotification(
      tx,
      executive.id,
      createdByUserId,
      quotation,
      `${eventKey}:recipient:${executive.id}`,
      title,
      message,
      "APPROVAL",
      true,
    );
  }
}

async function persistDirectRfqNotification(
  tx: Prisma.TransactionClient,
  recipientUserId: bigint,
  createdByUserId: bigint | null,
  quotation: { id: bigint; rfqCode: string },
  eventKey: string,
  title: string,
  message: string,
  action: "REVISION" | "DETAIL" | "APPROVAL" = "DETAIL",
  priority = false,
): Promise<void> {
  const existing = await tx.rfqNotification.findUnique({
    where: { recipientUserId_eventKey: { recipientUserId, eventKey } },
    select: { id: true },
  });
  if (existing) return;
  const persisted = await tx.rfqNotification.create({
    data: {
      recipientUserId,
      createdByUserId,
      rfqId: quotation.id,
      eventKey,
      title,
      message,
      severity: action === "REVISION" ? "warning" : "info",
      priority,
      action,
    },
  });
  const recipient = await tx.user.findUnique({ where: { id: recipientUserId }, select: { username: true, recipientEmail: true } });
  const recipientEmail = recipient?.recipientEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.recipientEmail)
    ? recipient.recipientEmail
    : recipient?.username && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.username)
      ? recipient.username
      : SALES_MANAGER_NOTIFICATION_RECIPIENT;
  const baseUrl = (process.env.APP_PUBLIC_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const quotationUrl = `${baseUrl}/sales?rfq=${quotation.id}`;
  const lowerEventKey = eventKey.toLowerCase();
  const emailEventKey = /approved/.test(lowerEventKey)
    ? "RFQ_APPROVED"
    : /manual|boc tach|cost/.test(lowerEventKey)
      ? "RFQ_MANUAL_COSTING"
      : "RFQ_PENDING_APPROVAL";
  const subject = `${emailEventKey.replaceAll("_", " ")} - ${quotation.rfqCode}`;
  const bodyHtml = `<p>${escapeHtml(title)}</p><p>${escapeHtml(message)}</p><p><a href="${escapeHtml(quotationUrl)}">Mở báo giá ${escapeHtml(quotation.rfqCode)}</a></p>`;
  await enqueueSalesManagerNotificationEmail(tx, persisted.id, `${emailEventKey}:${quotation.id}:${recipientUserId}`, recipientEmail, subject, bodyHtml);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character]!);
}

async function createDuplicateWarningNotifications(
  tx: Prisma.TransactionClient,
  quotation: { id: bigint; rfqCode: string },
  customerName: string,
  warning: NonNullable<Awaited<ReturnType<typeof findDuplicateSkuWarning>>>,
  recipients: bigint[],
  createdAt: Date,
): Promise<NotificationCandidate> {
  const message = `Khách hàng “${customerName}” có tên gần giống báo giá ${warning.rfqCode} (${Math.round(warning.customerSimilarity * 100)}%); sản phẩm trùng khớp ${Math.round(warning.matchPercent * 100)}%. Vui lòng kiểm tra trước khi xử lý.`;
  const notification: NotificationCandidate = {
    eventKey: `duplicate:${quotation.id}:${warning.rfqId}`,
    rfqId: quotation.id.toString(),
    title: `Cảnh báo RFQ trùng: ${quotation.rfqCode}`,
    message,
    severity: "warning",
    createdAt: createdAt.toISOString(),
    priority: true,
    action: "DETAIL",
  };
  for (const recipientUserId of recipients) {
    const recipient = await tx.user.findUnique({
      where: { id: recipientUserId },
      select: { username: true, recipientEmail: true },
    });
    const recipientEmail = recipient?.recipientEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.recipientEmail)
      ? recipient.recipientEmail
      : recipient?.username && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.username)
        ? recipient.username
        : SALES_MANAGER_NOTIFICATION_RECIPIENT;
    const persisted = await tx.rfqNotification.create({ data: {
      recipientUserId, rfqId: quotation.id,
      eventKey: notification.eventKey,
      title: notification.title,
      message: notification.message,
      severity: notification.severity,
      priority: notification.priority,
      action: notification.action,
      createdAt,
    } });
    const baseUrl = (process.env.APP_PUBLIC_URL ?? "http://localhost:3000").replace(/\/$/, "");
    await enqueueSalesManagerNotificationEmail(
      tx,
      persisted.id,
      `${notification.eventKey}:${recipientUserId}`,
      recipientEmail,
      `${notification.title} - ${quotation.rfqCode}`,
      `<p>${escapeHtml(notification.message)}</p><p><a href="${escapeHtml(`${baseUrl}/sales?rfq=${quotation.id}`)}">Mở báo giá ${escapeHtml(quotation.rfqCode)}</a></p>`,
    );
  }
  return notification;
}

function customerTypeFromSnapshot(snapshotJson: string | null | undefined): "INDIVIDUAL" | "COMPANY" {
  const metadata = readRfqSnapshot(snapshotJson).metadata;
  if (!isRecord(metadata)) return "COMPANY";
  return metadata.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY";
}

function versionSnapshotsFromJson(snapshotJson: string | null | undefined): RfqVersionSnapshots {
  const value = readRfqSnapshot(snapshotJson).versionSnapshots;
  if (!isRecord(value)) return { pricing: [], technical: [] };
  const parse = (items: unknown): SnapshotVersion[] => Array.isArray(items) ? items.flatMap((item) =>
    isRecord(item) && typeof item.key === "string" && typeof item.label === "string" && typeof item.version === "string"
      ? [{ key: item.key, label: item.label, version: item.version }] : []) : [];
  return { pricing: parse(value.pricing), technical: parse(value.technical) };
}

function mergeRfqSnapshot(
  snapshotJson: string | null | undefined,
  metadataPatch: Record<string, unknown>,
  versionSnapshots?: RfqVersionSnapshots,
) {
  const snapshot = readRfqSnapshot(snapshotJson);
  const metadata = isRecord(snapshot.metadata) ? snapshot.metadata : {};
  return stringifyWithBigInt({ ...snapshot, metadata: { ...metadata, ...metadataPatch },
    ...(versionSnapshots ? { versionSnapshots } : {}) });
}

function versionBadges(snapshots: RfqVersionSnapshots, current: RfqVersionSnapshots) {
  const compare = (saved: SnapshotVersion[], active: SnapshotVersion[]) => saved.map((item) => ({
    label: item.label,
    version: item.version,
    state: active.some((entry) => entry.key === item.key && entry.version === item.version) ? "CURRENT" : "HISTORICAL",
  }));
  return { pricing: compare(snapshots.pricing, current.pricing), technical: compare(snapshots.technical, current.technical) };
}

function versionsFromMasterRows(priceRows: Array<{ materialCode: string; priceVersion: string }>, normRows: Array<{ structureType: string; normVersion: string }>): RfqVersionSnapshots {
  const firstByKey = <T extends { key: string }>(items: T[]) => [...new Map(items.map((item) => [item.key, item])).values()];
  return {
    pricing: firstByKey(priceRows.map((row) => ({ key: row.materialCode, label: row.materialCode, version: row.priceVersion }))),
    technical: firstByKey(normRows.map((row) => ({ key: row.structureType, label: row.structureType, version: row.normVersion }))),
  };
}

async function resolveMasterVersionBadges(snapshotJson: string | null | undefined, profileCode?: string | null) {
  const saved = versionSnapshotsFromJson(snapshotJson);
  let current: RfqVersionSnapshots = { pricing: [], technical: [] };
  if (profileCode) {
    const activeProfile = await prisma.productCostingProfile.findFirst({
      where: { profileCode, status: "ACTIVE", isActive: true }, orderBy: { updatedAt: "desc" },
      select: { profileCode: true, profileVersion: true },
    });
    if (activeProfile) {
      const key = `PROFILE:${activeProfile.profileCode}`;
      current = { pricing: [{ key, label: "Database profile baseline", version: activeProfile.profileVersion }],
        technical: [{ key, label: "Database profile BOM baseline", version: activeProfile.profileVersion }] };
    }
  } else if (saved.pricing.length || saved.technical.length) {
    const [activePrices, activeNorms] = await Promise.all([
      prisma.priceBank.findMany({ where: { materialCode: { in: saved.pricing.map((item) => item.key) }, status: "ACTIVE", isActive: true }, orderBy: { updatedAt: "desc" }, select: { materialCode: true, priceVersion: true } }),
      prisma.technicalNorm.findMany({ where: { structureType: { in: saved.technical.map((item) => item.key) }, status: "ACTIVE", isActive: true }, orderBy: { updatedAt: "desc" }, select: { structureType: true, normVersion: true } }),
    ]);
    current = versionsFromMasterRows(activePrices, activeNorms);
  }
  return versionBadges(saved, current);
}

function approvalLevelPreview(multiplier: number, costPriceRatio: number, totalOrderValueVnd: number, policy: ApprovalPolicy) {
  void costPriceRatio;
  void totalOrderValueVnd;
  void policy;
  const status = resolveSalesPriceApprovalStatus(1, multiplier);
  return status === "AUTO_APPROVED" ? "AUTO_APPROVED" as const
    : status === "PENDING_EXEC" ? "EXECUTIVE" as const
      : "SALES_DIRECTOR" as const;
}

function approvalReasonPreview(multiplier: number, costPriceRatio: number, totalOrderValueVnd: number, policy: ApprovalPolicy, role: string) {
  void costPriceRatio;
  void totalOrderValueVnd;
  void policy;
  void role;
  const status = resolveSalesPriceApprovalStatus(1, multiplier);
  if (status === "AUTO_APPROVED") {
    return "Giá báo ≥ giá phần mềm +5%; Sales có thể xuất báo giá ngay.";
  }
  return status === "PENDING_EXEC"
    ? "Giá báo dưới giá phần mềm; cần Tổng Giám đốc hoặc Chủ tịch duyệt."
    : "Giá báo từ giá phần mềm đến dưới giá phần mềm +5%; cần Chị Dung duyệt.";
}

const approvalAssigneeSettingByRole = {
  SALES_DIRECTOR: "APPROVAL_DEFAULT_SALES_MANAGER_USER_ID",
  EXECUTIVE: "APPROVAL_DEFAULT_EXECUTIVE_USER_ID",
} as const;

/** Resolve one accountable approver. Ambiguous multi-user roles require an Admin choice. */
async function designatedApproverId(
  role: keyof typeof approvalAssigneeSettingByRole,
  client: Pick<Prisma.TransactionClient, "user" | "systemSetting"> = prisma,
): Promise<bigint | null> {
  const setting = await client.systemSetting.findUnique({ where: { settingKey: approvalAssigneeSettingByRole[role] }, select: { numberValue: true } });
  const configuredId = setting?.numberValue;
  if (configuredId !== undefined && Number.isSafeInteger(configuredId) && configuredId > 0) {
    const roleFilter = role === "SALES_DIRECTOR" ? { in: ["SALES_DIRECTOR", "SALES_MANAGER"] } : role;
    const configured = await client.user.findFirst({ where: { id: BigInt(configuredId), role: roleFilter, isActive: true }, select: { id: true } });
    if (configured) return configured.id;
  }
  const roleFilter = role === "SALES_DIRECTOR" ? { in: ["SALES_DIRECTOR", "SALES_MANAGER"] } : role;
  const activeUsers = await client.user.findMany({ where: { role: roleFilter, isActive: true }, orderBy: { id: "asc" }, take: 2, select: { id: true } });
  return activeUsers.length === 1 ? activeUsers[0].id : null;
}

/** Assign the RFQ to the specific manager/executive rather than broadcasting by role. */
async function resolveApprovalAssigneeId(status: ApprovalStatus, salesUserId: bigint): Promise<bigint | null> {
  const role = status === "PENDING_SALES_MGR" ? "SALES_DIRECTOR" : status === "PENDING_EXEC" ? "EXECUTIVE" : null;
  if (!role) return null;
  if (role === "SALES_DIRECTOR") {
    const owner = await prisma.user.findUnique({ where: { id: salesUserId }, select: { managerId: true } });
    if (owner?.managerId) {
      const manager = await prisma.user.findFirst({ where: { id: owner.managerId, role: { in: ["SALES_TEAM_LEAD", "SALES_DIRECTOR", "SALES_MANAGER"] }, isActive: true }, select: { id: true } });
      if (manager) return manager.id;
    }
  }
  const assignee = await designatedApproverId(role);
  if (!assignee) {
    const roleLabel = role === "SALES_DIRECTOR" ? "Giám đốc Kinh doanh" : "Tổng Giám đốc";
    throw Object.assign(new Error(`Chưa xác định được người duyệt ${roleLabel}. Quản trị viên cần chọn người duyệt mặc định trong Cài đặt hệ thống.`), { statusCode: 409 });
  }
  return assignee;
}

async function resolveSalesTeamLeadId(salesStaffId: bigint, client: Pick<Prisma.TransactionClient, "user"> = prisma): Promise<bigint> {
  const staff = await client.user.findUnique({ where: { id: salesStaffId }, select: { role: true, departmentCode: true, managerId: true } });
  if (staff?.role !== "SALES_STAFF" || staff.departmentCode !== "SALES" || staff.managerId === null) {
    throw Object.assign(new Error("Nhân viên Kinh doanh chưa được gán Trưởng nhóm. Quản trị viên cần cập nhật team trong Quản lý người dùng."), { statusCode: 409 });
  }
  const teamLead = await client.user.findUnique({ where: { id: staff.managerId }, select: { role: true, departmentCode: true, isActive: true } });
  if (teamLead?.role !== "SALES_TEAM_LEAD" || teamLead.departmentCode !== "SALES" || !teamLead.isActive) {
    throw Object.assign(new Error("Trưởng nhóm được gán không còn hoạt động hoặc không hợp lệ. Quản trị viên cần gán lại team."), { statusCode: 409 });
  }
  return staff.managerId;
}

async function resolveSalesApprovalRoute(
  status: string,
  salesOwnerId: bigint,
  salesOwnerRole: string,
  teamLeadReviewCompleted = false,
  client: Pick<Prisma.TransactionClient, "user" | "systemSetting"> = prisma,
) {
  if (status === "AUTO_APPROVED") {
    return {
      approvalStatus: "AUTO_APPROVED" as const,
      currentStageDepartment: "SALES" as const,
      assignedManagerId: null,
      nextApproverRole: null,
    };
  }
  const approvalStatus = salesApprovalStatusForSubmission(status);
  if (!approvalStatus) {
    throw Object.assign(new Error("Báo giá chưa có trạng thái có thể chuyển tới phê duyệt Kinh doanh."), { statusCode: 409 });
  }
  if (!["SALES_STAFF", "SALES_TEAM_LEAD"].includes(salesOwnerRole)) {
    throw Object.assign(new Error("Chỉ nhân viên và Trưởng nhóm Kinh doanh có thể khởi tạo luồng duyệt Sales."), { statusCode: 409 });
  }

  if (salesSubmissionNeedsTeamLead(salesOwnerRole) && !teamLeadReviewCompleted) {
    return {
      approvalStatus,
      currentStageDepartment: "SALES" as const,
      assignedManagerId: await resolveSalesTeamLeadId(salesOwnerId, client),
      nextApproverRole: "SALES_TEAM_LEAD" as const,
    };
  }

  const nextApproverRole = salesApprovalTargetRole(approvalStatus);
  if (!nextApproverRole) throw Object.assign(new Error("Không xác định được cấp phê duyệt tiếp theo."), { statusCode: 409 });
  const assignedManagerId = await designatedApproverId(nextApproverRole, client);
  if (!assignedManagerId) {
    const roleLabel = nextApproverRole === "SALES_DIRECTOR" ? "Giám đốc Điều hành và Kinh doanh" : "Tổng Giám đốc";
    throw Object.assign(new Error(`Chưa xác định được người duyệt ${roleLabel}. Quản trị viên cần chọn người duyệt mặc định trong Cài đặt hệ thống.`), { statusCode: 409 });
  }
  return {
    approvalStatus,
    currentStageDepartment: nextApproverRole === "EXECUTIVE" ? "EXECUTIVE" as const : "SALES" as const,
    assignedManagerId,
    nextApproverRole,
  };
}

async function requireTechnicalManagerAssigneeId(): Promise<bigint> {
  const manager = await prisma.user.findFirst({
    where: { role: "TECH_MANAGER", isActive: true },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  if (!manager) {
    throw Object.assign(new Error("Chưa có Technical Manager đang hoạt động để nhận yêu cầu thẩm định."), { statusCode: 409 });
  }
  return manager.id;
}

function executiveApprovalRfqScope(userId: bigint, isDesignatedApprover: boolean): Prisma.RfqQuotationWhereInput {
  const fallbackForDesignatedApprover: Prisma.RfqQuotationWhereInput[] = isDesignatedApprover
    ? [
        { assignedManagerId: null },
        // Older RFQs may have kept a Sales/Pricing assignee when Pricing handed
        // an exception to Executive. Only the designated Executive can claim
        // those records; a record assigned to another Executive stays private.
        { AND: [
          { currentStageDepartment: "EXECUTIVE" },
          { assignedManagerId: { not: null } },
          { assignedManager: { is: { role: { not: "EXECUTIVE" } } } },
        ] },
      ]
    : [];
  return { OR: [
    { approvalStatus: "PENDING_EXEC", executiveApprovedAt: null,
      OR: [{ assignedManagerId: userId }, ...fallbackForDesignatedApprover] },
    ...(isDesignatedApprover ? [{ approvalStatus: "PENDING_PRICING_AND_EXEC", executiveApprovedAt: null }] : []),
  ] };
}

async function assertApprovalAssignee(
  tx: Prisma.TransactionClient,
  role: string,
  status: ApprovalStatus,
  userId: bigint,
  assignedManagerId: bigint | null,
  salesManagerId: bigint | null,
  currentStageDepartment: string | null,
) {
  if (role === "SALES_TEAM_LEAD") {
    if (currentStageDepartment !== "SALES" || !["PENDING_SALES_MGR", "PENDING_EXEC"].includes(status)) {
      throw Object.assign(new Error("Trưởng nhóm chỉ có thể duyệt báo giá đang ở bước kiểm tra của team."), { statusCode: 409 });
    }
    if (assignedManagerId !== userId) {
      throw Object.assign(new Error("Báo giá này không được giao cho Trưởng nhóm của bạn."), { statusCode: 403 });
    }
    return;
  }
  if (role === "SALES_DIRECTOR" && currentStageDepartment === "SALES" && status !== "PENDING_SALES_MGR") {
    throw Object.assign(new Error("Báo giá chưa đến bước duyệt của Giám đốc Điều hành và Kinh doanh."), { statusCode: 409 });
  }
  if (role === "EXECUTIVE" && status === "PENDING_EXEC" && currentStageDepartment !== "EXECUTIVE") {
    throw Object.assign(new Error("Báo giá cần hoàn tất bước duyệt của Trưởng nhóm trước khi đến Tổng Giám đốc."), { statusCode: 409 });
  }
  const expectedRole = status === "PENDING_SALES_MGR" ? "SALES_DIRECTOR" : status === "PENDING_EXEC" ? "EXECUTIVE" : null;
  const roleMatchesExpected = expectedRole === "SALES_DIRECTOR" ? role === "SALES_DIRECTOR"
    : expectedRole === "EXECUTIVE" && role === "EXECUTIVE";
  if (expectedRole === null || !roleMatchesExpected) return;
  if (assignedManagerId !== null) {
    if (assignedManagerId === userId) return;
    const assignedUser = await tx.user.findUnique({ where: { id: assignedManagerId }, select: { role: true } });
    const designated = await designatedApproverId(expectedRole, tx);
    const legacyExecutiveRecovery = expectedRole === "EXECUTIVE" && currentStageDepartment === "EXECUTIVE"
      && assignedUser?.role !== expectedRole && designated === userId;
    if (legacyExecutiveRecovery) return;
    throw Object.assign(new Error("Yêu cầu này đã được giao cho người duyệt khác."), { statusCode: 403 });
  }
  if (status === "PENDING_SALES_MGR" && salesManagerId !== null) {
    if (salesManagerId !== userId) throw Object.assign(new Error("Yêu cầu này thuộc nhóm của Giám đốc Điều hành và Kinh doanh khác."), { statusCode: 403 });
    return;
  }
  const designated = expectedRole === "SALES_DIRECTOR" || expectedRole === "EXECUTIVE" ? await designatedApproverId(expectedRole, tx) : null;
  if (designated !== userId) throw Object.assign(new Error("Yêu cầu này chưa được giao cho tài khoản của bạn."), { statusCode: 403 });
}

function readProductDimensions(body: Record<string, unknown>, areaSqm: number): ProductDimensions | undefined {
  const keys = ["thicknessMm", "widthMm", "lengthMm"] as const;
  if (body.widthMm === undefined && body.lengthMm === undefined) return undefined;
  const supplied = keys.filter((key) => body[key] !== undefined);
  if (!supplied.length) return undefined;
  if (supplied.length !== keys.length || keys.some((key) => typeof body[key] !== "number" || !Number.isFinite(body[key]) || (body[key] as number) <= 0)) {
    throw new TypeError("thicknessMm, widthMm and lengthMm must all be positive numbers");
  }
  const dimensions = { thicknessMm: body.thicknessMm as number, widthMm: body.widthMm as number, lengthMm: body.lengthMm as number };
  calculateProductMetrics(dimensions, areaSqm);
  return dimensions;
}

function parseIctDateBoundary(value: string, endOfDay: boolean): Date {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const parsed = new Date(dateOnly ? `${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}+07:00` : value);
  return parsed;
}
export const analyticsRouter = Router();
router.use(requireAuth);
analyticsRouter.use(requireAuth);

async function materializeNotificationsForUser(role: string, userId: bigint): Promise<void> {
  const approvalPolicy = await loadApprovalPolicy(prisma);
  const managerRoleByDepartment: Record<string, string> = { SALES: "SALES_DIRECTOR", TECHNICAL: "TECH_MANAGER", PRICING: "PRICING_MANAGER", EXECUTIVE: "EXECUTIVE" };
  const departmentByRole: Record<string, string> = {
    SALES_STAFF: "SALES", SALES_TEAM_LEAD: "SALES", SALES_DIRECTOR: "SALES", TECH_STAFF: "TECHNICAL", TECH_MANAGER: "TECHNICAL",
    PRICING_STAFF: "PRICING", PRICING_MANAGER: "PRICING",
  };
  const recipientDepartment = departmentByRole[role] ?? (role === "EXECUTIVE" ? "EXECUTIVE" : null);
  const managerRole = recipientDepartment ? managerRoleByDepartment[recipientDepartment] : null;
  const designatedManagerId = managerRole === "SALES_DIRECTOR" || managerRole === "EXECUTIVE"
    ? await designatedApproverId(managerRole)
    : managerRole ? (await prisma.user.findFirst({ where: { role: managerRole, isActive: true }, orderBy: { id: "asc" }, select: { id: true } }))?.id ?? null : null;
  const isDesignatedManager = designatedManagerId === userId;
  const technicalManager = role === "TECH_MANAGER"
    ? (isDesignatedManager ? { id: userId } : await prisma.user.findFirst({ where: { role: "TECH_MANAGER", isActive: true, id: userId }, select: { id: true } }))
    : null;
  const customSpecRequests = technicalManager ? await prisma.rfqQuotation.findMany({
    where: { currentStageDepartment: "TECHNICAL", completedAt: null,
      statusLogs: { some: { OR: [{ actionNote: { contains: "CUSTOM_SPEC_PENDING" } }, { actionNote: { contains: "MANUAL_REVIEW_REQUIRED" } }] } },
      OR: [{ assignedManagerId: userId }, ...(isDesignatedManager ? [{ assignedManagerId: null }] : [])] },
    orderBy: { createdAt: "desc" }, take: 30,
    select: { id: true, rfqCode: true, approvalStatus: true, stageStartedAt: true, createdAt: true },
  }) : [];
  const exceptionWhere: Prisma.RfqQuotationWhereInput | null = role === "SALES_DIRECTOR"
    ? salesDirectorApprovalScope(userId, isDesignatedManager)
    : role === "SALES_TEAM_LEAD"
      ? salesTeamLeadApprovalScope(userId)
    : role === "EXECUTIVE"
      ? { createdBy: { departmentCode: "SALES" }, ...executiveApprovalRfqScope(userId, isDesignatedManager) }
      : null;
  const exceptionAlerts = exceptionWhere ? await prisma.rfqQuotation.findMany({
    where: exceptionWhere, orderBy: { createdAt: "desc" }, take: 50,
    select: { id: true, rfqCode: true, customerName: true, approvalStatus: true, salesMultiplier: true, calculatedFactoryCost: true,
      proposedPriceVnd: true, areaSqm: true, costingProfileSnapshotJson: true, createdAt: true,
      createdBy: { select: { fullName: true } } },
  }) : [];
  let recipientLogScope: Prisma.RfqStatusLogWhereInput | null = null;
  if (role === "SALES_STAFF") {
    recipientLogScope = { quotation: { is: { createdByUserId: userId } } };
  } else if (role === "SALES_DIRECTOR") {
    const managerScope = salesDirectorQuotationScope();
    recipientLogScope = { OR: [
      { actionType: "STAGE_START", toDepartment: "SALES" },
      { toDepartment: "SALES", quotation: { is: managerScope } },
      { quotation: { is: { createdByUserId: userId } } },
    ] };
  } else if (recipientDepartment && managerRole) {
    const assignedScope: Prisma.RfqQuotationWhereInput = {
      OR: [{ assignedManagerId: userId }, ...(isDesignatedManager ? [{ assignedManagerId: null }] : [])],
    };
    const stageStartScope: Prisma.RfqStatusLogWhereInput[] = role === "EXECUTIVE"
      ? [] : [{ actionType: "STAGE_START", toDepartment: recipientDepartment }];
    recipientLogScope = { OR: [
      ...stageStartScope,
      { toDepartment: recipientDepartment, quotation: { is: assignedScope } },
      { quotation: { is: { createdByUserId: userId } } },
    ] };
  }
  const recentLogs = recipientLogScope ? await prisma.rfqStatusLog.findMany({
    where: { actionType: { in: ["STAGE_START", "FAST_TRACK", "SALES_MANAGER_APPROVED", "RFQ_APPROVED", "REJECTED", "SALES_REVISION", "PRICING_FINANCIAL_OVERRIDE", "PRICING_MATERIAL_OVERRIDE", "TECHNICAL_BOM_OVERRIDE", "PRICING_REPRICE"] }, ...recipientLogScope },
    orderBy: { entryTime: "desc" }, take: 100,
    select: { id: true, rfqId: true, actionType: true, actionNote: true, fromDepartment: true, toDepartment: true, entryTime: true,
      actionByUserId: true,
      quotation: { select: { rfqCode: true, createdByUserId: true, assignedManagerId: true, approvalStatus: true, currentStageDepartment: true,
        completedAt: true, salesMultiplier: true, proposedPriceVnd: true,
        createdBy: { select: { managerId: true } } } } },
  }) : [];
  const actorIds = [...new Set(recentLogs.flatMap((log) => log.actionByUserId === null ? [] : [log.actionByUserId]))];
  const actors = new Map((await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true, departmentCode: true } }))
    .map((user) => [user.id, user]));
  const notifications: NotificationCandidate[] = [];
  const directNotificationKeys = new Set((await prisma.rfqNotification.findMany({
    where: { recipientUserId: userId },
    select: { eventKey: true },
  })).map((notice) => notice.eventKey));
  const specificNotificationTimes = new Set(recentLogs.flatMap((log) =>
    ["SALES_MANAGER_APPROVED", "RFQ_APPROVED", "REJECTED", "SALES_REVISION", "PRICING_FINANCIAL_OVERRIDE",
      "PRICING_MATERIAL_OVERRIDE", "TECHNICAL_BOM_OVERRIDE", "PRICING_REPRICE"].includes(log.actionType ?? "")
      ? [`${log.rfqId}:${log.entryTime.getTime()}`] : []));
  for (const quote of customSpecRequests) {
    const stageKey = quote.stageStartedAt?.toISOString() ?? quote.createdAt.toISOString();
    const manualRequest = quote.approvalStatus === "UNCONFIGURED";
    notifications.push({ eventKey: `custom-spec:${quote.id}:${stageKey}`, rfqId: quote.id.toString(), title: `${manualRequest ? "Yêu cầu báo giá cần xử lý thủ công" : "Cần thẩm định quy cách"}: ${quote.rfqCode}`,
      message: manualRequest ? "Chưa đủ dữ liệu để tính giá trong hệ thống. Vui lòng tiếp tục quy trình bóc BOM và báo giá thủ công; hệ thống không tạo giá tham khảo." : "Dữ liệu cấu hình hiện chưa đủ để phát hành giá tự động. Vui lòng kiểm tra BOM và định mức; Sales đang giữ giá tham khảo.",
      severity: "warning", createdAt: quote.createdAt.toISOString(), priority: true, action: "DETAIL" });
  }
  for (const quote of exceptionAlerts) {
    const directCreated = directNotificationKeys.has(`created:${quote.id}:stage:SALES`);
    const directTeamLeadApproved = directNotificationKeys.has(`team-lead-approved:${quote.id}:stage:SALES`);
    if ((role === "SALES_TEAM_LEAD" && directCreated)
      || (role === "SALES_DIRECTOR" && directTeamLeadApproved)) continue;
    const basePrice = baseTargetPriceFromSnapshot(quote.costingProfileSnapshotJson)
      ?? (quote.salesMultiplier > 0 ? quote.proposedPriceVnd / quote.salesMultiplier : quote.proposedPriceVnd);
    const ratio = basePrice > 0 ? quote.calculatedFactoryCost / basePrice * 100 : 0;
    const multiItemQuote = readMultiItemSnapshot(quote.costingProfileSnapshotJson);
    const contractValue = multiItemQuote ? multiItemApprovalValueVnd(multiItemQuote) : quote.proposedPriceVnd * quote.areaSqm;
    const trigger = explainRfqApproval(1, quote.salesMultiplier, approvalPolicy);
    notifications.push({ eventKey: `approval:${quote.id}:${quote.approvalStatus}`, rfqId: quote.id.toString(),
      title: `Chờ duyệt: Báo giá ${quote.rfqCode} · ${quote.createdBy.fullName}`,
      message: `${quote.customerName} · Hệ số giá tổng hợp ${quote.salesMultiplier.toFixed(6)}× · Giá chào ${quote.proposedPriceVnd.toLocaleString("vi-VN")} đồng/đơn vị · ${trigger}`,
      severity: "warning", createdAt: quote.createdAt.toISOString(), priority: true, action: "APPROVAL" });
  }
  for (const log of recentLogs) {
    if (log.actionByUserId === userId) continue;
    // Before rejection events were recorded only once, the terminal event was
    // also duplicated as a second zero-duration row ending at COMPLETED.
    // Ignore that historical duplicate while keeping the stage-duration row.
    if (log.actionType === "REJECTED" && log.toDepartment === "COMPLETED") continue;
    if (log.actionType === "STAGE_START" && specificNotificationTimes.has(`${log.rfqId}:${log.entryTime.getTime()}`)) continue;
    if (log.actionType === "STAGE_START"
      && directNotificationKeys.has(`created:${log.rfqId}:stage:${log.toDepartment}`)) continue;
    const directDecisionPrefixes = [
      `director-approved:${log.rfqId}:`,
      `director-rejected:${log.rfqId}:`,
      `executive-approved:${log.rfqId}:`,
      `executive-rejected:${log.rfqId}:`,
      `team-lead-return:${log.rfqId}:`,
    ];
    if (log.quotation.createdByUserId === userId
      && ["RFQ_APPROVED", "REJECTED", "SALES_MANAGER_APPROVED"].includes(log.actionType ?? "")
      && [...directNotificationKeys].some((eventKey) =>
        directDecisionPrefixes.some((prefix) => eventKey.startsWith(prefix)))) continue;
    if (role === "SALES_DIRECTOR" && log.actionType === "STAGE_START" && log.toDepartment === "SALES"
      && log.quotation.approvalStatus === "PENDING_SALES_MGR") continue;
    const isSalesOwner = log.quotation.createdByUserId === userId;
    const pricingFinancialOverride = log.actionType === "PRICING_FINANCIAL_OVERRIDE";
    const materialOverride = log.actionType === "PRICING_MATERIAL_OVERRIDE";
    const technicalOverride = log.actionType === "TECHNICAL_BOM_OVERRIDE";
    const pricingReprice = log.actionType === "PRICING_REPRICE";
    const isOverride = pricingFinancialOverride || materialOverride || technicalOverride || pricingReprice;
    const isStageRecipient = log.actionType === "STAGE_START" && log.toDepartment === recipientDepartment
      && log.toDepartment === log.quotation.currentStageDepartment && !log.quotation.completedAt
      && managerRole === role && role !== "EXECUTIVE";
    const belongsToCurrentDepartment = isStageRecipient || (log.toDepartment === recipientDepartment
      && (log.quotation.assignedManagerId === userId
        || (role === "SALES_DIRECTOR" && log.quotation.createdBy.managerId === userId)
        || (isDesignatedManager && (role !== "SALES_DIRECTOR" || (log.quotation.assignedManagerId === null && log.quotation.createdBy.managerId === null)))));
    const isSalesUpdate = ["RFQ_APPROVED", "REJECTED", "SALES_REVISION", "SALES_MANAGER_APPROVED", "PRICING_FINANCIAL_OVERRIDE", "PRICING_MATERIAL_OVERRIDE", "TECHNICAL_BOM_OVERRIDE", "PRICING_REPRICE"].includes(log.actionType ?? "");
    const isOwnerStageUpdate = isSalesOwner && log.actionType === "STAGE_START" && log.fromDepartment !== "SALES"
      && log.toDepartment === log.quotation.currentStageDepartment && !log.quotation.completedAt;
    if (belongsToCurrentDepartment || (isSalesUpdate && isSalesOwner) || isOwnerStageUpdate) {
      const actor = log.actionByUserId === null ? undefined : actors.get(log.actionByUserId);
      const executiveApproval = log.actionType === "RFQ_APPROVED" && actor?.departmentCode === "EXECUTIVE";
      const basePriceFromNote = pricingFinancialOverride ? Number(/newBasePrice=(\d+(?:\.\d+)?)/.exec(log.actionNote ?? "")?.[1]) : undefined;
      const stageLabel = log.toDepartment === "TECHNICAL" ? "Phòng Kỹ thuật"
        : log.toDepartment === "PRICING" ? "Phòng Báo giá"
          : log.toDepartment === "SALES" ? "Phòng Kinh doanh"
            : log.toDepartment === "EXECUTIVE" ? "Tổng Giám đốc" : "công đoạn tiếp theo";
      notifications.push({ eventKey: `log:${log.id}`, rfqId: log.rfqId.toString(),
        title: pricingReprice ? `Đã tính lại báo giá ${log.quotation.rfqCode} theo giá mới` : pricingFinancialOverride ? `Cập nhật giá: Báo giá ${log.quotation.rfqCode}`
          : materialOverride ? `Cập nhật vật tư: Báo giá ${log.quotation.rfqCode}`
            : technicalOverride ? `Cập nhật BOM kỹ thuật: Báo giá ${log.quotation.rfqCode}`
              : executiveApproval ? `Đã duyệt ngoại lệ: Báo giá ${log.quotation.rfqCode}`
                : log.actionType === "FAST_TRACK" ? "Báo giá được ưu tiên xử lý"
                  : log.actionType === "STAGE_START" ? `Báo giá mới tại ${stageLabel}: ${log.quotation.rfqCode}`
                    : log.actionType === "REJECTED" ? `Báo giá ${log.quotation.rfqCode} bị từ chối`
                      : log.actionType === "SALES_REVISION" ? `Báo giá ${log.quotation.rfqCode} cần cập nhật` : `Báo giá ${log.quotation.rfqCode} đã được duyệt`,
        message: pricingReprice ? `Phòng Báo giá đã tạo phiên bản mới theo Price Bank hiện hành. ${log.actionNote ?? ""}`
          : pricingFinancialOverride ? `Phòng Báo giá đã lưu phiên bản mới. Giá niêm yết gốc: ${(Number.isFinite(basePriceFromNote) && basePriceFromNote ? roundVND(basePriceFromNote) : log.quotation.proposedPriceVnd).toLocaleString("vi-VN")} đồng/đơn vị.`
          : materialOverride ? `${log.quotation.rfqCode} · ${log.actionNote ?? "Đã cập nhật vật tư và lưu phiên bản mới."}`
            : technicalOverride ? `${log.quotation.rfqCode} · ${log.actionNote ?? "Đã cập nhật BOM và lưu phiên bản mới."}`
              : executiveApproval ? `Người duyệt: ${actor?.fullName ?? "Executive"} · Hệ số giá tổng hợp ${log.quotation.salesMultiplier.toFixed(6)}× · Giá chào ${log.quotation.proposedPriceVnd.toLocaleString("vi-VN")} đồng/đơn vị.`
                : log.actionType === "STAGE_START" ? `Báo giá ${log.quotation.rfqCode} đã được chuyển đến ${stageLabel}.${log.actionNote ? ` ${log.actionNote}` : ""}`
                : `${log.quotation.rfqCode}${log.actionNote ? ` · ${log.actionNote}` : ""}`,
        severity: log.actionType === "REJECTED" ? "danger" : "info", createdAt: log.entryTime.toISOString(), priority: false,
        ...(["REJECTED", "SALES_REVISION"].includes(log.actionType ?? "") ? { action: "REVISION" as const }
          : isOverride ? { action: "DETAIL" as const }
            : ["RFQ_APPROVED", "SALES_MANAGER_APPROVED"].includes(log.actionType ?? "") ? { action: "APPROVAL" as const } : {}) });
    }
  }
  notifications.sort((a, b) => Number(b.priority) - Number(a.priority) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const existing = await prisma.rfqNotification.findMany({
    where: { recipientUserId: userId, eventKey: { in: notifications.map((notice) => notice.eventKey) } },
    select: { eventKey: true },
  });
  for (const notice of missingNotificationCandidates(notifications, existing.map((notice) => notice.eventKey))) {
    try {
      await prisma.$transaction(async (tx) => {
        const persisted = await tx.rfqNotification.create({ data: {
          recipientUser: { connect: { id: userId } },
          quotation: { connect: { id: BigInt(notice.rfqId) } },
          eventKey: notice.eventKey,
          title: notice.title,
          message: notice.message,
          severity: notice.severity,
          priority: notice.priority,
          action: notice.action,
          createdAt: new Date(notice.createdAt),
        } });
        const recipient = await tx.user.findUnique({
          where: { id: userId },
          select: { username: true, recipientEmail: true },
        });
        const recipientEmail = recipient?.recipientEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.recipientEmail)
          ? recipient.recipientEmail
          : recipient?.username && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.username)
            ? recipient.username
            : SALES_MANAGER_NOTIFICATION_RECIPIENT;
        const baseUrl = (process.env.APP_PUBLIC_URL ?? "http://localhost:3000").replace(/\/$/, "");
        await enqueueSalesManagerNotificationEmail(
          tx,
          persisted.id,
          `${notice.eventKey}:${userId}`,
          recipientEmail,
          `${notice.title} - ${notice.rfqId}`,
          `<p>${escapeHtml(notice.message)}</p><p><a href="${escapeHtml(`${baseUrl}/sales?rfq=${notice.rfqId}`)}">Mở báo giá</a></p>`,
        );
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    }
  }
}

export async function materializeSalesManagerNotifications(): Promise<void> {
  const managers = await prisma.user.findMany({
    where: { role: { in: ["SALES_DIRECTOR", "SALES_MANAGER", "SALES_TEAM_LEAD"] }, isActive: true },
    orderBy: { id: "asc" },
    select: { id: true, role: true },
  });
  for (const manager of managers) {
    await materializeNotificationsForUser(manager.role === "SALES_TEAM_LEAD" ? "SALES_TEAM_LEAD" : "SALES_DIRECTOR", manager.id);
  }
}

router.get("/notifications", asyncReadRoute(async (request, response) => {
  const role = request.auth!.role;
  const userId = request.auth!.userId;
  await materializeNotificationsForUser(role, userId);

  const cursorId = typeof request.query.cursor === "string" ? parseId(request.query.cursor) : null;
  if (typeof request.query.cursor === "string" && cursorId === null) {
    response.status(400).json({ error: "Invalid notification cursor" });
    return;
  }
  const where: Prisma.RfqNotificationWhereInput = {
    recipientUserId: userId,
    ...(role === "SALES_DIRECTOR" ? { OR: [
      { NOT: { eventKey: { startsWith: "approval:" } } },
      { quotation: { is: { approvalStatus: "PENDING_SALES_MGR", currentStageDepartment: "SALES", completedAt: null } } },
    ] } : {}),
  };
  if (cursorId !== null) {
    const cursor = await prisma.rfqNotification.findFirst({
      where: { id: cursorId, recipientUserId: userId },
      select: { id: true, createdAt: true },
    });
    if (!cursor) {
      response.status(400).json({ error: "Invalid notification cursor" });
      return;
    }
    where.OR = [
      { createdAt: { lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { lt: cursor.id } },
    ];
  }
  const [rows, totalCount, unreadCount] = await Promise.all([
    prisma.rfqNotification.findMany({
      where, take: 31, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, rfqId: true, title: true, message: true, severity: true, createdAt: true, priority: true, action: true, readAt: true, resolvedAt: true },
    }),
    prisma.rfqNotification.count({ where: { recipientUserId: userId } }),
    prisma.rfqNotification.count({ where: { recipientUserId: userId, readAt: null, resolvedAt: null } }),
  ]);
  const page = rows.slice(0, 30);
  response.json({
    notifications: page.map((notice) => ({
      id: notice.id.toString(),
      rfqId: notice.rfqId?.toString() ?? "",
      title: notice.title,
      message: notice.message,
      severity: notice.severity,
      createdAt: notice.createdAt.toISOString(),
      priority: notice.priority,
      ...(notice.action ? { action: notice.action } : {}),
      isRead: notice.readAt !== null,
      isResolved: notice.resolvedAt !== null,
    })),
    unreadCount,
    totalCount,
    nextCursor: rows.length > 30 ? page[page.length - 1]?.id.toString() ?? null : null,
  });
}));

router.post("/notifications/:notificationId/read", (request: AuthenticatedRequest, response, next) => {
  const notificationId = parseId(request.params.notificationId);
  if (notificationId === null) {
    response.status(400).json({ error: "Invalid notification ID" });
    return;
  }
  void prisma.rfqNotification.updateMany({
    where: { id: notificationId, recipientUserId: request.auth!.userId },
    data: { readAt: new Date() },
  }).then(({ count }) => {
    if (count === 0) response.status(404).json({ error: "Notification not found" });
    else response.json({ success: true });
  }).catch(next);
});

router.post("/notifications/:notificationId/handled", (request: AuthenticatedRequest, response, next) => {
  const notificationId = parseId(request.params.notificationId);
  if (notificationId === null) {
    response.status(400).json({ error: "Invalid notification ID" });
    return;
  }
  void prisma.rfqNotification.updateMany({
    where: { id: notificationId, recipientUserId: request.auth!.userId },
    data: { readAt: new Date(), resolvedAt: new Date() },
  }).then(({ count }) => {
    if (count === 0) response.status(404).json({ error: "Notification not found" });
    else response.json({ success: true });
  }).catch(next);
});

router.post("/:id/duplicate-warning/notify-owner", async (request: AuthenticatedRequest, response, next) => {
  if (request.auth!.role !== "SALES_DIRECTOR") {
    response.status(403).json({ error: "Sales Director role required" });
    return;
  }
  const id = parseId(request.params.id);
  if (id === null) {
    response.status(400).json({ error: "Invalid RFQ id" });
    return;
  }
  try {
    const quotation = await prisma.rfqQuotation.findUnique({
      where: { id },
      select: { id: true, rfqCode: true, createdByUserId: true, approvalStatus: true, dealStatus: true, costingProfileSnapshotJson: true },
    });
    if (!quotation) {
      response.status(404).json({ error: "Quotation not found" });
      return;
    }
    if (quotation.approvalStatus !== "AUTO_APPROVED") {
      response.status(409).json({ error: "Creator reminders are only available for auto-approved quotations" });
      return;
    }
    if (quotation.dealStatus === "WIN" || quotation.dealStatus === "LOST") {
      response.status(409).json({ error: "Closed quotations cannot receive duplicate reminders" });
      return;
    }
    const snapshot = readRfqSnapshot(quotation.costingProfileSnapshotJson);
    const metadata = isRecord(snapshot.metadata) ? snapshot.metadata : {};
    const warning = isRecord(metadata.duplicateWarning) ? metadata.duplicateWarning : null;
    const matchedRfqId = typeof warning?.rfqId === "string" && parseId(warning.rfqId) !== null ? warning.rfqId : null;
    const matchedRfqCode = typeof warning?.rfqCode === "string" ? warning.rfqCode : null;
    if (!matchedRfqId || !matchedRfqCode) {
      response.status(409).json({ error: "Quotation has no valid duplicate warning" });
      return;
    }
    const manager = await prisma.user.findUnique({ where: { id: request.auth!.userId }, select: { fullName: true } });
    if (!manager) {
      response.status(401).json({ error: "Active Sales Director not found" });
      return;
    }
    const eventKey = `duplicate-owner-notice:${quotation.id}:${matchedRfqId}`;
    const existing = await prisma.rfqNotification.findUnique({
      where: { recipientUserId_eventKey: { recipientUserId: quotation.createdByUserId, eventKey } },
      select: { id: true },
    });
    if (existing) {
      response.json({ success: true, alreadySent: true });
      return;
    }
    try {
      await prisma.$transaction(async (tx) => {
        const recipient = await tx.user.findUnique({
          where: { id: quotation.createdByUserId },
          select: { username: true, recipientEmail: true },
        });
        const recipientEmail = recipient?.recipientEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.recipientEmail)
          ? recipient.recipientEmail
          : recipient?.username && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.username)
            ? recipient.username
            : SALES_MANAGER_NOTIFICATION_RECIPIENT;
        const notification = await tx.rfqNotification.create({ data: {
          recipientUserId: quotation.createdByUserId,
          createdByUserId: request.auth!.userId,
          rfqId: quotation.id,
          eventKey,
          title: `Nhắc kiểm tra báo giá ${quotation.rfqCode}`,
          message: `Giám đốc Kinh doanh ${manager.fullName} nhắc kiểm tra báo giá ${quotation.rfqCode}, đã được tự động duyệt, do có cảnh báo gần trùng với ${matchedRfqCode}. Vui lòng đối chiếu khách hàng và hạng mục; thông báo này không thay đổi trạng thái duyệt.`,
          severity: "info",
          priority: true,
          action: "DETAIL",
        } });
        const baseUrl = (process.env.APP_PUBLIC_URL ?? "http://localhost:3000").replace(/\/$/, "");
        await enqueueSalesManagerNotificationEmail(
          tx,
          notification.id,
          `${eventKey}:${quotation.createdByUserId}`,
          recipientEmail,
          `Nhắc kiểm tra báo giá ${quotation.rfqCode}`,
          `<p>Giám đốc Kinh doanh ${escapeHtml(manager.fullName)} nhắc kiểm tra báo giá ${escapeHtml(quotation.rfqCode)}.</p><p><a href="${escapeHtml(`${baseUrl}/sales?rfq=${quotation.id}`)}">Mở báo giá</a></p>`,
        );
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
      response.json({ success: true, alreadySent: true });
      return;
    }
    response.status(201).json({ success: true, alreadySent: false });
  } catch (error) {
    next(error);
  }
});

router.get("/currency-rate", async (_request: AuthenticatedRequest, response) => {
  const setting = await prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" }, select: { numberValue: true } });
  if (typeof setting?.numberValue !== "number" || !Number.isFinite(setting.numberValue) || setting.numberValue <= 0) {
    response.status(409).json({ error: "USD/VND rate is not configured by the Pricing team" });
    return;
  }
  response.json({ exchangeRateUsd: setting.numberValue });
});

router.get("/product-profiles", asyncReadRoute(async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR", "PRICING_STAFF", "PRICING_MANAGER", "TECH_STAFF", "TECH_MANAGER", "EXECUTIVE"].includes(role)) {
    response.status(403).json({ error: "Not allowed to view product profiles" }); return;
  }
  const category = typeof request.query.category === "string" ? request.query.category.trim().toUpperCase() : "";
  const where: Prisma.ProductCostingProfileWhereInput = {
    status: "ACTIVE",
    isActive: true,
    ...(category ? { productCategory: category } : {}),
  };
  const profiles = await prisma.productCostingProfile.findMany({
    where, orderBy: [{ isActive: "desc" }, { productName: "asc" }, { sourceWorkbook: "asc" }, { sourceRow: "asc" }],
    select: { id: true, profileCode: true, profileVersion: true, productCategory: true, productName: true, structureType: true, woodSpecies: true,
      finishType: true, thicknessMm: true, widthMm: true, lengthMm: true, unit: true, baselineUnitPriceVnd: true, status: true,
      baselineUnitPriceUsd: true, baselineCostVnd: true, baselineCostUsd: true, sourceExchangeRate: true,
      isActive: true, sourceWorkbook: true, sourceWorksheet: true, sourceRow: true, bomJson: true },
  });
  const sellableProfiles = profiles
    .filter((profile) => profile.productCategory === "CLT"
      ? /^W\d/i.test(profile.productName.trim())
      : !/vật tư thi công/i.test(profile.productName))
    .map(({ isActive, baselineUnitPriceVnd, baselineUnitPriceUsd, baselineCostVnd, baselineCostUsd, sourceExchangeRate, bomJson, ...profile }) => {
      const hasPrice = (baselineUnitPriceVnd !== null && baselineUnitPriceVnd > 0)
        || (baselineUnitPriceUsd !== null && baselineUnitPriceUsd > 0 && sourceExchangeRate !== null && sourceExchangeRate > 0);
      const hasCost = (baselineCostVnd !== null && baselineCostVnd > 0)
        || (baselineCostUsd !== null && baselineCostUsd > 0 && sourceExchangeRate !== null && sourceExchangeRate > 0);
      const hasUnit = Boolean(profile.unit?.trim());
      let sourceRecordCode: string | null = null;
      let catalogProductCode: string | null = null;
      const coreMaterial = profileCoreMaterialFromBomJson(bomJson);
      try {
        const parsed = JSON.parse(bomJson) as { sourceCode?: unknown; catalogProductCode?: unknown; componentRows?: Array<{ values?: unknown[] }> };
        if (typeof parsed.sourceCode === "string") sourceRecordCode = parsed.sourceCode;
        if (typeof parsed.catalogProductCode === "string") catalogProductCode = parsed.catalogProductCode;
      } catch {
        // Older profiles may not contain parseable workbook metadata.
      }
      return { ...profile, structureType: resolveProfileBoardStructure({ ...profile, bomJson }),
        coreMaterial, sourceRecordCode, catalogProductCode,
        constructionVariant: profileConstructionVariant({ productName: profile.productName, bomJson }),
        thermalProcess: profileThermalProcess({ productName: profile.productName, bomJson }),
        isSelectable: true,
        isConfigured: isActive && profile.status === "ACTIVE" && hasPrice && hasCost && hasUnit };
    });
  const specificationRows = await prisma.productSpecification.findMany({
    where: { status: "ACTIVE", isActive: true },
    orderBy: [{ productCategory: "asc" }, { productName: "asc" }, { productCode: "asc" }],
    include: {
      costingMappings: {
        where: {
          status: "ACTIVE",
          isActive: true,
          productCostingProfile: { status: "ACTIVE", isActive: true },
        },
        select: {
          mappedLengthMm: true,
          finishingOption: true,
          effectiveVersion: true,
          lengthMatchPolicy: true,
          productCostingProfile: { select: { profileCode: true, profileVersion: true } },
        },
      },
    },
  });
  const specifications = tdswSpecificationsFromDatabase(specificationRows);
  response.json({ profiles: technicalDataMask(salesDataMask(sellableProfiles, role), role), specifications });
}));

router.get("/product-profile-image", asyncReadRoute(async (request, response) => {
  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR", "PRICING_STAFF", "PRICING_MANAGER", "TECH_STAFF", "TECH_MANAGER", "EXECUTIVE"].includes(request.auth!.role)) {
    response.status(403).json({ error: "Not allowed to view product images" }); return;
  }
  const productCode = typeof request.query.code === "string" ? request.query.code.trim() : "";
  if (!productCode || productCode.length > 100) {
    response.status(400).json({ error: "A valid product code is required" }); return;
  }
  const image = await getProductReferenceImage(productCode);
  if (!image) {
    response.status(404).end(); return;
  }
  const contentType = image.extension === "jpeg" ? "image/jpeg" : `image/${image.extension}`;
  response.set("Cache-Control", "private, max-age=3600");
  response.type(contentType).send(image.buffer);
}));

router.post("/draft-pdf", asyncReadRoute(async (request: AuthenticatedRequest, response) => {
  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(request.auth!.role)) {
    response.status(403).json({ error: "Only Sales roles can preview customer quotation drafts" });
    return;
  }
  const user = await prisma.user.findUnique({
    where: { id: request.auth!.userId },
    select: { fullName: true },
  });
  if (!user) {
    response.status(404).json({ error: "Sales user was not found" });
    return;
  }

  let pdfInput;
  try {
    pdfInput = parseDraftQuotationPdfInput(request.body, user.fullName);
  } catch (error) {
    response.status(400).json({ error: error instanceof Error ? error.message : "Invalid draft quotation payload" });
    return;
  }
  try {
    const pdf = await generateQuotationPdf(pdfInput);
    response.setHeader("Cache-Control", "private, no-store");
    response.setHeader("Content-Type", "application/pdf");
    response.setHeader("Content-Disposition", `inline; filename="${safePdfFilename("BAN-NHAP")}"`);
    response.setHeader("Content-Length", pdf.length);
    response.send(pdf);
  } catch (error) {
    logger.error({ event: "DRAFT_QUOTATION_PDF_PREVIEW_FAILED", userId: request.auth!.userId, error });
    response.status(500).json({ error: "Unable to generate draft quotation PDF" });
  }
}));

router.get("/customers", async (request: AuthenticatedRequest, response) => {
  if (!['SALES_STAFF', 'SALES_TEAM_LEAD', 'SALES_DIRECTOR'].includes(request.auth!.role)) { response.status(403).json({ error: "Sales role required" }); return; }
  const rows = await prisma.rfqQuotation.findMany({ where: { customerName: { not: "" } }, distinct: ["customerName"],
    orderBy: { customerName: "asc" }, take: 500, select: { customerName: true } });
  response.json({ customers: rows.map((row) => row.customerName) });
});

async function closeCurrentStage(tx: Prisma.TransactionClient, quotationId: bigint, now: Date, action?: { type: string; note?: string; userId: bigint }) {
  const open = await tx.rfqStatusLog.findFirst({ where: { rfqId: quotationId, exitTime: null }, orderBy: { entryTime: "desc" } });
  if (!open) return false;
  await tx.rfqStatusLog.update({ where: { id: open.id }, data: {
    exitTime: now, durationMinutes: durationMinutes(open.entryTime, now),
    ...(action ? { actionType: action.type, actionNote: action.note, actionByUserId: action.userId } : {}),
  } });
  return true;
}

async function handoffStage(tx: Prisma.TransactionClient, quotationId: bigint, department: string, now: Date, userId: bigint, note: string) {
  const quotation = await tx.rfqQuotation.findUniqueOrThrow({ where: { id: quotationId }, select: { currentStageDepartment: true } });
  await closeCurrentStage(tx, quotationId, now, { type: "STAGE_HANDOFF", note, userId });
  const deadline = stageDeadlineFrom(now, STAGE_SLA_HOURS);
  await tx.rfqStatusLog.create({ data: { rfqId: quotationId, fromDepartment: quotation.currentStageDepartment ?? "SALES", toDepartment: department, entryTime: now, actionType: "STAGE_START", actionNote: note, actionByUserId: userId } });
  return tx.rfqQuotation.update({ where: { id: quotationId }, data: { currentStageDepartment: department, stageStartedAt: now, stageDeadline: deadline, completedAt: null, totalDurationMinutes: null } });
}

async function finishRfqSla(tx: Prisma.TransactionClient, quotationId: bigint, now: Date, userId: bigint, note: string, actionType = "COMPLETED") {
  const quotation = await tx.rfqQuotation.findUniqueOrThrow({ where: { id: quotationId }, select: { currentStageDepartment: true, createdAt: true, slaDeadline: true } });
  // Record the terminal action once on the closed stage row. Only create a
  // standalone event when a legacy RFQ has no open stage to close.
  const stageClosed = await closeCurrentStage(tx, quotationId, now, { type: actionType, note, userId });
  if (!stageClosed && actionType !== "COMPLETED") await tx.rfqStatusLog.create({ data: { rfqId: quotationId, fromDepartment: quotation.currentStageDepartment, toDepartment: quotation.currentStageDepartment, entryTime: now, exitTime: now, durationMinutes: 0, actionType, actionNote: note, actionByUserId: userId } });
  return tx.rfqQuotation.update({ where: { id: quotationId }, data: {
    currentStageDepartment: null, stageDeadline: null, completedAt: now,
    totalDurationMinutes: durationMinutes(quotation.createdAt, now),
    slaStatus: quotation.slaDeadline ? calculateSlaStatus(quotation.slaDeadline, now) : "GREEN",
    isPriority: false,
  } });
}

analyticsRouter.get("/dashboard-summary", async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["EXECUTIVE", "SALES_DIRECTOR", "PRICING_MANAGER", "TECH_MANAGER", "SYSTEM_ADMIN"].includes(role)) {
    response.status(403).json({ error: "Manager or executive role required" }); return;
  }
  const monthBucket = `CONVERT(char(7), DATEADD(hour, 7, q."createdAt"), 120)`;
  const wonMonthBucket = `CONVERT(char(7), DATEADD(hour, 7, won."wonAt"), 120)`;
  const ICT_OFFSET_MS = 7 * 60 * 60 * 1000;
  const ictNow = new Date(Date.now() + ICT_OFFSET_MS);
  const ictYear = ictNow.getUTCFullYear();
  const ictMonth = ictNow.getUTCMonth();
  const since = new Date(Date.UTC(ictYear, ictMonth - 11, 1) - ICT_OFFSET_MS);
  const monthStart = new Date(Date.UTC(ictYear, ictMonth, 1) - ICT_OFFSET_MS);
  const sinceParameter = since;
  const monthStartParameter = monthStart;
  const pipelineStatuses = ["AUTO_APPROVED", "APPROVED", "PENDING_SALES_MGR", "PENDING_PRICING_AND_EXEC", "PENDING_PRICING", "PENDING_EXEC", LEGACY_PENDING_PRICING_STATUS];
  const monthly = Array.from({ length: 12 }, (_, index) => { const date = new Date(Date.UTC(ictYear, ictMonth - 11 + index, 1)); return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`; });
  if (role === "SALES_DIRECTOR") {
    const isDesignatedSalesManager = await designatedApproverId("SALES_DIRECTOR") === request.auth!.userId;
    const [salesRanking, discountApprovals, salesPipeline, salesRecognized, salesDeals, salesQuoteCount, salesCategoryRows, salesApprovalRows, salesMonthlyRows, salesWonMonthlyRows, salesWonCategoryRows] = await Promise.all([
      prisma.$queryRaw<Array<{ userId: bigint; salesName: string; rfqCount: number | bigint; revenue: number | bigint | null; wonRevenue: number | bigint | null }>>(Prisma.sql`SELECT TOP (10) u."id" AS userId, u."fullName" AS salesName, COUNT(q."id") AS rfqCount, COALESCE(SUM(CASE WHEN q."approvalStatus" IN (${Prisma.join(pipelineStatuses)}) AND COALESCE(q."dealStatus", 'PENDING') = 'PENDING' THEN q."proposedPriceVnd" * q."areaSqm" ELSE 0 END), 0) AS revenue, COALESCE(SUM(CASE WHEN q."dealStatus" = 'WIN' THEN q."proposedPriceVnd" * q."areaSqm" ELSE 0 END), 0) AS wonRevenue FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" WHERE u."departmentCode" = 'SALES' GROUP BY u."id", u."fullName" ORDER BY revenue DESC`),
      prisma.rfqQuotation.findMany({ where: salesDirectorApprovalScope(request.auth!.userId, isDesignatedSalesManager), orderBy: { createdAt: "desc" }, take: 10, select: { id: true, rfqCode: true, customerName: true, salesMultiplier: true, proposedPriceVnd: true, areaSqm: true, createdAt: true } }),
      prisma.$queryRaw<Array<{ revenue: number | bigint | null }>>(Prisma.sql`SELECT COALESCE(SUM(q."proposedPriceVnd" * q."areaSqm"), 0) AS revenue FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" WHERE u."departmentCode" = 'SALES' AND q."approvalStatus" IN (${Prisma.join(pipelineStatuses)}) AND COALESCE(q."dealStatus", 'PENDING') = 'PENDING'`),
      prisma.$queryRaw<Array<{ revenue: number | bigint | null }>>(Prisma.sql`SELECT COALESCE(SUM(q."proposedPriceVnd" * q."areaSqm"), 0) AS revenue FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" WHERE u."departmentCode" = 'SALES' AND q."dealStatus" = 'WIN'`),
      prisma.$queryRaw<Array<{ status: string; count: number | bigint }>>(Prisma.sql`SELECT q."dealStatus" AS status, COUNT(*) AS count FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" WHERE u."departmentCode" = 'SALES' AND q."dealStatus" IN ('WIN', 'LOST') GROUP BY q."dealStatus"`),
      prisma.rfqQuotation.count({ where: { createdBy: { departmentCode: "SALES" } } }),
      prisma.$queryRaw<Array<{ category: string; revenue: number | bigint | null }>>(Prisma.sql`SELECT q."productCategory" AS category, COALESCE(SUM(q."proposedPriceVnd" * q."areaSqm"), 0) AS revenue FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" WHERE u."departmentCode" = 'SALES' AND q."approvalStatus" IN (${Prisma.join(pipelineStatuses)}) AND COALESCE(q."dealStatus", 'PENDING') = 'PENDING' GROUP BY q."productCategory"`),
      prisma.rfqQuotation.groupBy({ by: ["approvalStatus"], where: { createdBy: { departmentCode: "SALES" } }, _count: { _all: true } }),
      prisma.$queryRaw<Array<{ month: string; revenue: number | bigint | null; grossMarginPercent: number | null; ebitPercent: number | null }>>(Prisma.sql`SELECT ${Prisma.raw(monthBucket)} AS month, COALESCE(SUM(q."proposedPriceVnd" * q."areaSqm"), 0) AS revenue, AVG(CASE WHEN q."proposedPriceVnd" > 0 THEN 100.0 * (q."proposedPriceVnd" - q."calculatedFactoryCost") / q."proposedPriceVnd" END) AS grossMarginPercent, AVG(CASE WHEN c."proposedPriceVnd" > 0 THEN 100.0 * c."ebitCostVnd" / c."proposedPriceVnd" END) AS ebitPercent FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" LEFT JOIN "RfqCostBreakdown" c ON c."rfqQuotationId" = q."id" WHERE u."departmentCode" = 'SALES' AND q."createdAt" >= ${sinceParameter} AND q."approvalStatus" IN (${Prisma.join(pipelineStatuses)}) AND COALESCE(q."dealStatus", 'PENDING') = 'PENDING' GROUP BY ${Prisma.raw(monthBucket)} ORDER BY month`),
      prisma.$queryRaw<Array<{ month: string; revenue: number | bigint | null }>>(Prisma.sql`WITH won AS (
        SELECT q."id", q."proposedPriceVnd" * q."areaSqm" AS revenue,
          COALESCE(MAX(CASE WHEN l."actionType" = 'DEAL_WON' THEN l."entryTime" END), q."createdAt") AS "wonAt"
        FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId"
        LEFT JOIN "RfqStatusLog" l ON l."rfqId" = q."id"
        WHERE q."dealStatus" = 'WIN' AND u."departmentCode" = 'SALES'
        GROUP BY q."id", q."proposedPriceVnd", q."areaSqm", q."createdAt"
      ) SELECT ${Prisma.raw(wonMonthBucket)} AS month, COALESCE(SUM(won."revenue"), 0) AS revenue FROM won
        WHERE won."wonAt" >= ${sinceParameter} GROUP BY ${Prisma.raw(wonMonthBucket)} ORDER BY month`),
      prisma.$queryRaw<Array<{ category: string; revenue: number | bigint | null }>>(Prisma.sql`SELECT q."productCategory" AS category, COALESCE(SUM(q."proposedPriceVnd" * q."areaSqm"), 0) AS revenue FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" WHERE u."departmentCode" = 'SALES' AND q."dealStatus" = 'WIN' GROUP BY q."productCategory"`),
    ]);
    const salesWonCount = Number(salesDeals.find((row) => row.status === "WIN")?.count ?? 0);
    const salesLostCount = Number(salesDeals.find((row) => row.status === "LOST")?.count ?? 0);
    const salesTrendMap = new Map(salesMonthlyRows.map((row) => [row.month, row]));
    const salesWonTrendMap = new Map(salesWonMonthlyRows.map((row) => [row.month, Number(row.revenue ?? 0)]));
    const categoryLabel = (category: string) => ({
      INDOOR_FLOORING: "Ván sàn",
      INDOOR_WALL_CEILING: "Vách/Trần",
      OUTDOOR_DECKING: "Decking",
      OUTDOOR_WALL: "Vách Outdoor",
      BOARD: "Board",
      MULTI_ITEM: "Nhiều hạng mục",
    } as Record<string, string>)[category] ?? category;
    response.json({
      kpiSummary: { totalRfqs: salesQuoteCount },
      salesRanking: salesRanking.map((row) => ({ userId: row.userId, salesName: row.salesName, rfqCount: Number(row.rfqCount), revenueVnd: Number(row.revenue ?? 0), wonRevenueVnd: Number(row.wonRevenue ?? 0) })),
      salesMetrics: { pipelineForecastVnd: Number(salesPipeline[0]?.revenue ?? 0), recognizedRevenueVnd: Number(salesRecognized[0]?.revenue ?? 0), wonCount: salesWonCount, lostCount: salesLostCount, winRatePercent: salesWonCount + salesLostCount ? salesWonCount / (salesWonCount + salesLostCount) * 100 : 0 },
      revenueByProductGroup: salesCategoryRows.map((row) => ({ category: row.category, label: categoryLabel(row.category), revenue: Number(row.revenue ?? 0) })),
      wonRevenueByProductGroup: salesWonCategoryRows.map((row) => ({ category: row.category, label: categoryLabel(row.category), revenue: Number(row.revenue ?? 0) })),
      wonMonthlyTrend: monthly.map((month) => ({ month, revenueVnd: salesWonTrendMap.get(month) ?? 0 })),
      approvalStatusDistribution: salesApprovalRows.map((row) => ({ status: row.approvalStatus, count: row._count._all })),
      monthlyTrend: monthly.map((month) => {
        const row = salesTrendMap.get(month);
        return { month, revenueVnd: Number(row?.revenue ?? 0), grossMarginPercent: row?.grossMarginPercent ?? 0, ebitPercent: row?.ebitPercent ?? 0 };
      }),
      discountApprovals,
      executiveApprovals: [],
    });
    return;
  }
  const isDesignatedExecutive = role === "EXECUTIVE"
    && await designatedApproverId("EXECUTIVE") === request.auth!.userId;
  const executiveApprovalScope = role === "EXECUTIVE"
    ? executiveApprovalRfqScope(request.auth!.userId, isDesignatedExecutive)
    : null;
  const [quotationCount, revenueRows, categoryRows, approvalRows, slaRows, margin, ebit, costPriceRatio, monthlyTrend,
    costComposition, technicalVolumeRows, yieldRows, salesRanking, executiveApprovals, stageDurationRows, stageOverdueRows, wonRows, dealCounts, wonCategoryRows, wonMonthlyRows] = await Promise.all([
    prisma.rfqQuotation.count(),
    prisma.$queryRaw<Array<{ revenue: number | bigint | null }>>(Prisma.sql`SELECT COALESCE(SUM("proposedPriceVnd" * "areaSqm"), 0) AS revenue FROM "RfqQuotation" WHERE "approvalStatus" IN (${Prisma.join(pipelineStatuses)}) AND COALESCE("dealStatus", 'PENDING') = 'PENDING'`),
    prisma.$queryRaw<Array<{ category: string; revenue: number | bigint | null }>>(Prisma.sql`SELECT "productCategory" AS category, COALESCE(SUM("proposedPriceVnd" * "areaSqm"), 0) AS revenue FROM "RfqQuotation" WHERE "approvalStatus" IN (${Prisma.join(pipelineStatuses)}) AND COALESCE("dealStatus", 'PENDING') = 'PENDING' GROUP BY "productCategory"`),
    prisma.rfqQuotation.groupBy({ by: ["approvalStatus"], _count: { _all: true } }),
    prisma.rfqQuotation.groupBy({ by: ["slaStatus"], _count: { _all: true } }),
    prisma.rfqCostBreakdown.aggregate({ _avg: { grossMarginPercent: true } }),
    prisma.$queryRaw<Array<{ averageEbitPercent: number | null }>>(Prisma.sql`SELECT AVG(CASE WHEN "proposedPriceVnd" > 0 THEN 100.0 * "ebitCostVnd" / "proposedPriceVnd" END) AS averageEbitPercent FROM "RfqCostBreakdown"`),
    prisma.$queryRaw<Array<{ averageCostPriceRatioPercent: number | null }>>(Prisma.sql`SELECT AVG(CASE WHEN "proposedPriceVnd" > 0 THEN 100.0 * "calculatedFactoryCost" / "proposedPriceVnd" END) AS averageCostPriceRatioPercent FROM "RfqQuotation"`),
    prisma.$queryRaw<Array<{ month: string; revenue: number | bigint | null; grossMarginPercent: number | null; ebitPercent: number | null }>>(Prisma.sql`SELECT ${Prisma.raw(monthBucket)} AS month, COALESCE(SUM(q."proposedPriceVnd" * q."areaSqm"), 0) AS revenue, AVG(CASE WHEN q."proposedPriceVnd" > 0 THEN 100.0 * (q."proposedPriceVnd" - q."calculatedFactoryCost") / q."proposedPriceVnd" END) AS grossMarginPercent, AVG(CASE WHEN c."proposedPriceVnd" > 0 THEN 100.0 * c."ebitCostVnd" / c."proposedPriceVnd" END) AS ebitPercent FROM "RfqQuotation" q LEFT JOIN "RfqCostBreakdown" c ON c."rfqQuotationId" = q."id" WHERE q."createdAt" >= ${sinceParameter} AND q."approvalStatus" IN (${Prisma.join(pipelineStatuses)}) AND COALESCE(q."dealStatus", 'PENDING') = 'PENDING' GROUP BY ${Prisma.raw(monthBucket)} ORDER BY month`),
    prisma.rfqCostBreakdown.aggregate({ _avg: { totalDirectMaterialCostVnd: true, directLaborCostVnd: true, factoryOverheadCostVnd: true } }),
    prisma.$queryRaw<Array<{ netVolumeM3: number | null; grossVolumeM3: number | null }>>(Prisma.sql`SELECT COALESCE(SUM(b."netVolumeM3" * q."areaSqm"), 0) AS netVolumeM3, COALESCE(SUM(b."grossVolumeM3" * q."areaSqm"), 0) AS grossVolumeM3 FROM "RfqBomItem" b JOIN "RfqQuotation" q ON q."id" = b."rfqQuotationId" WHERE b."costCategory" IN ('WOOD_FACE', 'PLYWOOD', 'THERMO_CORE') AND q."createdAt" >= ${monthStartParameter}`),
    prisma.rfqBomItem.groupBy({ by: ["costCategory"], where: { costCategory: { in: ["WOOD_FACE", "PLYWOOD", "THERMO_CORE", "SOLID"] } }, _avg: { yieldFactor: true }, _count: { _all: true } }),
    prisma.$queryRaw<Array<{ userId: bigint; salesName: string; rfqCount: number | bigint; revenue: number | bigint | null; wonRevenue: number | bigint | null }>>(Prisma.sql`SELECT TOP (10) u."id" AS userId, u."fullName" AS salesName, COUNT(q."id") AS rfqCount, COALESCE(SUM(CASE WHEN q."approvalStatus" IN (${Prisma.join(pipelineStatuses)}) AND COALESCE(q."dealStatus", 'PENDING') = 'PENDING' THEN q."proposedPriceVnd" * q."areaSqm" ELSE 0 END), 0) AS revenue, COALESCE(SUM(CASE WHEN q."dealStatus" = 'WIN' THEN q."proposedPriceVnd" * q."areaSqm" ELSE 0 END), 0) AS wonRevenue FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" WHERE u."departmentCode" = 'SALES' GROUP BY u."id", u."fullName" ORDER BY revenue DESC`),
    executiveApprovalScope
      ? prisma.rfqQuotation.findMany({ where: { createdBy: { departmentCode: "SALES" }, ...executiveApprovalScope }, orderBy: { createdAt: "desc" }, take: 20,
          select: { id: true, rfqCode: true, customerName: true, salesMultiplier: true, proposedPriceVnd: true, areaSqm: true, approvalStatus: true, currentStageDepartment: true, createdAt: true } })
      : Promise.resolve([]),
    prisma.rfqStatusLog.groupBy({ by: ["toDepartment"], where: { durationMinutes: { not: null }, actionType: { in: ["STAGE_HANDOFF", "COMPLETED", "REJECTED", "EXECUTIVE_OVERRIDE", "SALES_REVISION"] }, toDepartment: { not: null } }, _avg: { durationMinutes: true }, _count: { _all: true } }),
    prisma.rfqQuotation.groupBy({ by: ["currentStageDepartment"], where: { completedAt: null, stageDeadline: { lt: new Date() }, currentStageDepartment: { not: null } }, _count: { _all: true } }),
    prisma.$queryRaw<Array<{ revenue: number | bigint | null }>>(Prisma.sql`SELECT COALESCE(SUM("proposedPriceVnd" * "areaSqm"), 0) AS revenue FROM "RfqQuotation" WHERE "dealStatus" = 'WIN'`),
    prisma.rfqQuotation.groupBy({ by: ["dealStatus"], where: { dealStatus: { in: ["WIN", "LOST"] } }, _count: { _all: true } }),
    prisma.$queryRaw<Array<{ category: string; revenue: number | bigint | null }>>(Prisma.sql`SELECT "productCategory" AS category, COALESCE(SUM("proposedPriceVnd" * "areaSqm"), 0) AS revenue FROM "RfqQuotation" WHERE "dealStatus" = 'WIN' GROUP BY "productCategory"`),
    prisma.$queryRaw<Array<{ month: string; revenue: number | bigint | null }>>(Prisma.sql`WITH won AS (
      SELECT q."id", q."proposedPriceVnd" * q."areaSqm" AS revenue,
        COALESCE(MAX(CASE WHEN l."actionType" = 'DEAL_WON' THEN l."entryTime" END), q."createdAt") AS "wonAt"
      FROM "RfqQuotation" q LEFT JOIN "RfqStatusLog" l ON l."rfqId" = q."id"
      WHERE q."dealStatus" = 'WIN'
      GROUP BY q."id", q."proposedPriceVnd", q."areaSqm", q."createdAt"
    ) SELECT ${Prisma.raw(wonMonthBucket)} AS month, COALESCE(SUM(won."revenue"), 0) AS revenue FROM won
      WHERE won."wonAt" >= ${sinceParameter} GROUP BY ${Prisma.raw(wonMonthBucket)} ORDER BY month`),
  ]);
  const approvals = approvalRows.map((row) => ({ status: row.approvalStatus, count: row._count._all }));
  const sla = slaRows.map((row) => ({ status: row.slaStatus, count: row._count._all }));
  const pendingApprovals = approvalRows.filter((row) => String(row.approvalStatus).startsWith("PENDING")).reduce((sum, row) => sum + row._count._all, 0);
  const slaCounts = Object.fromEntries(slaRows.map((row) => [row.slaStatus, row._count._all]));
  const overdueByDepartment = new Map(stageOverdueRows.map((row) => [row.currentStageDepartment ?? "UNKNOWN", row._count._all]));
  const slaBottleneck = stageDurationRows.map((row) => ({
    department: row.toDepartment ?? "UNKNOWN",
    averageHours: Number(row._avg.durationMinutes ?? 0) / 60,
    completedStages: row._count._all,
    overdueNow: overdueByDepartment.get(row.toDepartment ?? "UNKNOWN") ?? 0,
  }));
  const pipelineValueVnd = Number(revenueRows[0]?.revenue ?? 0);
  const recognizedRevenueVnd = Number(wonRows[0]?.revenue ?? 0);
  const wonCount = dealCounts.find((row) => row.dealStatus === "WIN")?._count._all ?? 0;
  const lostCount = dealCounts.find((row) => row.dealStatus === "LOST")?._count._all ?? 0;
  const winRatePercent = wonCount + lostCount ? wonCount / (wonCount + lostCount) * 100 : 0;
  const byProduct = categoryRows.map((row) => ({
    category: row.category,
    label: ({ INDOOR_FLOORING: "Ván sàn", INDOOR_WALL_CEILING: "Vách/Trần", OUTDOOR_DECKING: "Decking", OUTDOOR_WALL: "Vách Outdoor", BOARD: "Board" } as Record<string, string>)[row.category] ?? row.category,
    revenue: Number(row.revenue ?? 0),
  }));
  const wonRevenueByProductGroup = wonCategoryRows.map((row) => ({
    category: row.category,
    label: ({ INDOOR_FLOORING: "Ván sàn", INDOOR_WALL_CEILING: "Vách/Trần", OUTDOOR_DECKING: "Decking", OUTDOOR_WALL: "Vách Outdoor", BOARD: "Board", MULTI_ITEM: "Đa hạng mục" } as Record<string, string>)[row.category] ?? row.category,
    revenue: Number(row.revenue ?? 0),
  }));
  const trendMap = new Map(monthlyTrend.map((row) => [row.month, row]));
  const wonTrendMap = new Map(wonMonthlyRows.map((row) => [row.month, Number(row.revenue ?? 0)]));
  if (role === "TECH_MANAGER") {
    response.json({
      kpiSummary: { totalRfqs: quotationCount, totalPendingApprovals: pendingApprovals, slaDelayedCount: Number(slaCounts.RED ?? 0) },
      technicalVolume: { netVolumeM3: Number(technicalVolumeRows[0]?.netVolumeM3 ?? 0), grossVolumeM3: Number(technicalVolumeRows[0]?.grossVolumeM3 ?? 0) },
      yieldDistribution: yieldRows.map((row) => ({ component: row.costCategory, averageYieldFactor: row._avg.yieldFactor ?? 0, count: row._count._all })),
      executiveApprovals: [],
      slaBottleneck,
    });
    return;
  }
  response.json({
    kpiSummary: {
      totalRevenueVnd: pipelineValueVnd, pipelineForecastVnd: pipelineValueVnd, recognizedRevenueVnd, wonCount, lostCount, winRatePercent, totalRfqs: quotationCount,
      averageGrossMarginPercent: margin._avg.grossMarginPercent ?? 0,
      averageEbitPercent: Number(ebit[0]?.averageEbitPercent ?? 0), totalPendingApprovals: pendingApprovals,
      averageCostPriceRatioPercent: Number(costPriceRatio[0]?.averageCostPriceRatioPercent ?? 0),
      slaDelayedCount: Number(slaCounts.RED ?? 0), slaOnTimeRatePercent: quotationCount ? ((quotationCount - Number(slaCounts.RED ?? 0)) / quotationCount) * 100 : 0,
    },
    revenueByProductGroup: byProduct,
    wonRevenueByProductGroup,
    wonMonthlyTrend: monthly.map((month) => ({ month, revenueVnd: wonTrendMap.get(month) ?? 0 })),
    approvalStatusDistribution: approvals,
    slaHealthBreakdown: sla,
    monthlyTrend: monthly.map((month) => { const row = trendMap.get(month); return { month, revenueVnd: Number(row?.revenue ?? 0), grossMarginPercent: row?.grossMarginPercent ?? 0, ebitPercent: row?.ebitPercent ?? 0 }; }),
    costComposition: { directMaterialVnd: costComposition._avg.totalDirectMaterialCostVnd ?? 0, laborVnd: costComposition._avg.directLaborCostVnd ?? 0, overheadVnd: costComposition._avg.factoryOverheadCostVnd ?? 0 },
    technicalVolume: { netVolumeM3: Number(technicalVolumeRows[0]?.netVolumeM3 ?? 0), grossVolumeM3: Number(technicalVolumeRows[0]?.grossVolumeM3 ?? 0) },
    yieldDistribution: yieldRows.map((row) => ({ component: row.costCategory, averageYieldFactor: row._avg.yieldFactor ?? 0, count: row._count._all })),
    salesRanking: salesRanking.map((row) => ({ userId: row.userId, salesName: row.salesName, rfqCount: Number(row.rfqCount), revenueVnd: Number(row.revenue ?? 0), wonRevenueVnd: Number(row.wonRevenue ?? 0) })),
    discountApprovals: [],
    executiveApprovals,
    slaBottleneck,
  });
});

router.get("/sales-users", async (request: AuthenticatedRequest, response) => {
  if (!["EXECUTIVE", "SALES_DIRECTOR", "PRICING_MANAGER", "TECH_MANAGER", "SYSTEM_ADMIN"].includes(request.auth!.role)) {
    response.status(403).json({ error: "Manager role required" }); return;
  }
  const users = await prisma.user.findMany({ where: { departmentCode: "SALES", isActive: true }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true, username: true } });
  response.json({ users });
});

router.get("/terms-presets", async (request: AuthenticatedRequest, response) => {
  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(request.auth!.role)) {
    response.status(403).json({ error: "Sales role required" }); return;
  }
  const [presets, user] = await Promise.all([
    prisma.salesTermsPreset.findMany({
      where: { ownerUserId: request.auth!.userId, presetType: "PERSONAL" },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    }),
    prisma.user.findUnique({ where: { id: request.auth!.userId }, select: { preferredSalesTermsPresetId: true } }),
  ]);
  response.json({
    systemDefault: { id: "SYSTEM_DEFAULT", name: "Mẫu chuẩn", terms: SYSTEM_DEFAULT_SALES_TERMS },
    preferredPresetId: user?.preferredSalesTermsPresetId?.toString() ?? null,
    personalPresets: presets.map((preset) => ({
      id: String(preset.id), name: preset.name, terms: salesTermsFromPreset(preset),
      isPreferred: preset.id === user?.preferredSalesTermsPresetId,
    })),
  });
});

router.post("/terms-presets", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(request.auth!.role)) {
    response.status(403).json({ error: "Sales role required" }); return;
  }
  const name = typeof request.body?.name === "string" ? request.body.name.trim().slice(0, 100) : "";
  if (!name) { response.status(400).json({ error: "Preset name is required" }); return; }
  const terms = salesTermsFromInput({ ...(isRecord(request.body?.terms) ? request.body.terms : {}), paymentTermsEnabled: true });
  const templateTerms = { ...terms, deposit1Percent: null, deposit2Percent: null, deposit3Percent: null };
  const preset = await prisma.$transaction(async (tx) => {
    const created = await tx.salesTermsPreset.create({ data: salesTermsPresetData(templateTerms, request.auth!.userId, name) });
    const user = await tx.user.findUnique({ where: { id: request.auth!.userId }, select: { preferredSalesTermsPresetId: true } });
    const isPreferred = user?.preferredSalesTermsPresetId === null;
    if (isPreferred) {
      await tx.user.update({ where: { id: request.auth!.userId }, data: { preferredSalesTermsPresetId: created.id } });
    }
    return { ...created, isPreferred };
  });
  response.status(201).json({ preset: { id: String(preset.id), name: preset.name, terms: salesTermsFromPreset(preset), isPreferred: preset.isPreferred } });
});

router.put("/terms-presets/:id", async (request: AuthenticatedRequest, response) => {
  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(request.auth!.role)) {
    response.status(403).json({ error: "Sales role required" }); return;
  }
  const id = parseId(request.params.id);
  const name = typeof request.body?.name === "string" ? request.body.name.trim().slice(0, 100) : "";
  if (id === null || !name) { response.status(400).json({ error: "A valid preset ID and name are required" }); return; }
  const existing = await prisma.salesTermsPreset.findFirst({
    where: { id, ownerUserId: request.auth!.userId, presetType: "PERSONAL" }, select: { id: true },
  });
  if (!existing) { response.status(404).json({ error: "Sales terms preset not found" }); return; }
  const terms = salesTermsFromInput({ ...(isRecord(request.body?.terms) ? request.body.terms : {}), paymentTermsEnabled: true });
  const templateTerms = { ...terms, deposit1Percent: null, deposit2Percent: null, deposit3Percent: null };
  const preset = await prisma.salesTermsPreset.update({ where: { id }, data: salesTermsPresetData(templateTerms, request.auth!.userId, name) });
  response.json({ preset: { id: String(preset.id), name: preset.name, terms: salesTermsFromPreset(preset) } });
});

router.post("/terms-presets/:id/prefer", async (request: AuthenticatedRequest, response) => {
  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(request.auth!.role)) {
    response.status(403).json({ error: "Sales role required" }); return;
  }
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid sales terms preset ID" }); return; }
  const preset = await prisma.salesTermsPreset.findFirst({
    where: { id, ownerUserId: request.auth!.userId, presetType: "PERSONAL" }, select: { id: true },
  });
  if (!preset) { response.status(404).json({ error: "Sales terms preset not found" }); return; }
  await prisma.user.update({ where: { id: request.auth!.userId }, data: { preferredSalesTermsPresetId: id } });
  response.json({ success: true, preferredPresetId: id.toString() });
});

router.delete("/terms-presets/:id", async (request: AuthenticatedRequest, response) => {
  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(request.auth!.role)) {
    response.status(403).json({ error: "Sales role required" }); return;
  }
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid sales terms preset ID" }); return; }
  const preset = await prisma.salesTermsPreset.findFirst({
    where: { id, ownerUserId: request.auth!.userId, presetType: "PERSONAL" }, select: { id: true },
  });
  if (!preset) { response.status(404).json({ error: "Sales terms preset not found" }); return; }
  const quotationCount = await prisma.rfqQuotation.count({ where: { salesTermsPresetId: id } });
  if (quotationCount > 0) {
    response.status(409).json({ error: "This preset is used by saved quotations and cannot be deleted. Edit it or choose another preferred preset." });
    return;
  }
  await prisma.$transaction(async (tx) => {
    await tx.user.updateMany({
      where: { id: request.auth!.userId, preferredSalesTermsPresetId: id },
      data: { preferredSalesTermsPresetId: null },
    });
    await tx.salesTermsPreset.delete({ where: { id } });
  });
  response.json({ success: true });
});

router.get("/:id/costing-details", async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["PRICING_STAFF", "PRICING_MANAGER", "TECH_MANAGER", "TECH_STAFF", "SALES_DIRECTOR", "SALES_TEAM_LEAD", "EXECUTIVE"].includes(role)) {
    response.status(403).json({ error: "Pricing or Technical role required" }); return;
  }
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const quotation = await prisma.rfqQuotation.findFirst({
    where: role === "SALES_DIRECTOR" ? { id, ...salesDirectorQuotationScope() } : { id },
    select: {
      id: true, rfqCode: true, customerName: true, costingProfileSnapshotJson: true, costingProfileCode: true, productCategory: true, specType: true,
      woodFaceType: true, subFramePackage: true, areaSqm: true, quantity: true, quantityUnit: true, proposedPriceVnd: true, calculatedFactoryCost: true,
      salesMultiplier: true, quoteVersion: true, createdAt: true, slaStatus: true, slaDeadline: true, estimateSlaDeadline: true, approvalStatus: true,
      internalNotes: true, customerNotes: true, orderDiscountPercent: true, discountReason: true, dealStatus: true, lostReason: true,
      salesTermsPresetId: true,
      isLocked: true, lockedAt: true, lockedByUserId: true,
      currentStageDepartment: true, completedAt: true,
      statusLogs: { where: { OR: [{ actionNote: { contains: "CUSTOM_SPEC_PENDING" } }, { actionNote: { contains: "MANUAL_REVIEW_REQUIRED" } }] }, select: { actionNote: true }, take: 2 },
      bomItems: { orderBy: { id: "asc" } }, costBreakdown: true,
      costingProfile: { select: { sourceCurrency: true, sourceExchangeRate: true, baselineCostVnd: true,
        baselineCostUsd: true, baselineUnitPriceVnd: true, baselineUnitPriceUsd: true, baselineCostPriceRatio: true,
        baselineEbitPercent: true, profileVersion: true } },
    },
  });
  if (!quotation) { response.status(404).json({ error: "RFQ not found" }); return; }
  const approvalPolicy = await loadApprovalPolicy(prisma);
  const { costBreakdown, costingProfileSnapshotJson, ...details } = quotation;
  const canViewFinancials = ["PRICING_STAFF", "PRICING_MANAGER", "EXECUTIVE"].includes(role);
  const canViewApprovalMetrics = ["SALES_TEAM_LEAD", "SALES_DIRECTOR", "EXECUTIVE"].includes(role);
  const canViewQuoteMetrics = canViewFinancials || canViewApprovalMetrics || role === "SALES_STAFF";
  const engineBom = quotation.bomItems.map(dbBomToEngine);
  const masterVersions = await resolveMasterVersionBadges(costingProfileSnapshotJson, quotation.costingProfileCode);
  const baseTargetPriceVnd = baseTargetPriceFromSnapshot(costingProfileSnapshotJson)
    ?? (quotation.salesMultiplier > 0 ? quotation.proposedPriceVnd / quotation.salesMultiplier : undefined);
  const baseCostPriceRatio = typeof costBreakdown?.costPriceRatio === "number" && Number.isFinite(costBreakdown.costPriceRatio)
    ? costBreakdown.costPriceRatio : baseTargetPriceVnd && baseTargetPriceVnd > 0
      ? quotation.calculatedFactoryCost / baseTargetPriceVnd : DEFAULT_COST_PRICE_RATIO;
  const savedSnapshot = readRfqSnapshot(costingProfileSnapshotJson);
  const multiItemQuote = readMultiItemSnapshot(costingProfileSnapshotJson);
  const canViewInternalNotes = ["SALES_TEAM_LEAD", "SALES_DIRECTOR", "TECH_MANAGER", "TECH_STAFF"].includes(role);
  const manualRequestItems = quotation.approvalStatus === "UNCONFIGURED" ? manualRequestItemsFromSnapshot(costingProfileSnapshotJson) : [];
  const savedQuotation = isRecord(savedSnapshot.quotation) ? savedSnapshot.quotation : {};
  const profileSnapshot = isRecord(savedSnapshot.profileSnapshot) ? savedSnapshot.profileSnapshot : {};
  const metadata = isRecord(savedSnapshot.metadata) ? savedSnapshot.metadata : {};
  const isCustomSpecPending = quotation.statusLogs.some((log) => log.actionNote?.includes("CUSTOM_SPEC_PENDING"));
  const isUnconfigured = quotation.approvalStatus === "UNCONFIGURED";
  const approvalItems = multiItemQuote ? multiItemQuote.items.map((item) => ({
    ...item, ...(canViewInternalNotes ? {} : { internalNotes: undefined }),
  })) : !isUnconfigured && !manualRequestItems.length ? [{
    id: `single-${quotation.id.toString()}`,
    productCode: quotation.costingProfileCode ?? (typeof savedQuotation.profileCode === "string" ? savedQuotation.profileCode : "Hạng mục 1"),
    productSpec: typeof savedQuotation.productName === "string" ? savedQuotation.productName : quotation.specType,
    quantity: typeof savedQuotation.quantity === "number" ? savedQuotation.quantity : quotation.quantity ?? quotation.areaSqm,
    quantityUnit: typeof savedQuotation.unit === "string" ? savedQuotation.unit : quotation.quantityUnit,
    lineDiscountPercent: typeof savedQuotation.lineDiscountPercent === "number"
      ? savedQuotation.lineDiscountPercent : roundPercent((1 - quotation.salesMultiplier) * 100),
    multiplier: typeof savedQuotation.multiplier === "number" ? savedQuotation.multiplier : undefined,
    baseUnitPrice: typeof savedQuotation.baseTargetPriceVnd === "number" ? savedQuotation.baseTargetPriceVnd : baseTargetPriceVnd ?? quotation.proposedPriceVnd,
    quotedUnitPrice: typeof savedQuotation.lineSubtotalVnd === "number" && (typeof savedQuotation.quantity === "number" ? savedQuotation.quantity : quotation.quantity ?? quotation.areaSqm) > 0
      ? roundVND(savedQuotation.lineSubtotalVnd / (typeof savedQuotation.quantity === "number" ? savedQuotation.quantity : quotation.quantity ?? quotation.areaSqm))
      : quotation.proposedPriceVnd,
    subtotalAmountVnd: typeof savedQuotation.lineSubtotalVnd === "number"
      ? savedQuotation.lineSubtotalVnd : quotation.proposedPriceVnd * quotation.areaSqm,
  }] : [];
  const costingSource = {
    workbook: typeof savedQuotation.sourceWorkbook === "string" ? savedQuotation.sourceWorkbook : null,
    worksheet: typeof savedQuotation.sourceWorksheet === "string" ? savedQuotation.sourceWorksheet : null,
    row: typeof savedQuotation.sourceRow === "number" ? savedQuotation.sourceRow : null,
    profileVersion: typeof savedQuotation.profileVersion === "string" ? savedQuotation.profileVersion : quotation.costingProfile?.profileVersion ?? null,
    unit: typeof savedQuotation.unit === "string" ? savedQuotation.unit : quotation.quantityUnit,
    sourceCurrency: typeof savedQuotation.sourceCurrency === "string" ? savedQuotation.sourceCurrency : quotation.costingProfile?.sourceCurrency ?? null,
    sourceExchangeRate: typeof savedQuotation.sourceExchangeRate === "number" ? savedQuotation.sourceExchangeRate : quotation.costingProfile?.sourceExchangeRate ?? null,
    baselineCostVnd: typeof savedQuotation.baselineCostVnd === "number" ? savedQuotation.baselineCostVnd : quotation.costingProfile?.baselineCostVnd ?? null,
    baselineCostUsd: typeof savedQuotation.baselineCostUsd === "number" ? savedQuotation.baselineCostUsd : quotation.costingProfile?.baselineCostUsd ?? null,
    baselineUnitPriceVnd: typeof savedQuotation.baselineUnitPriceVnd === "number" ? savedQuotation.baselineUnitPriceVnd : quotation.costingProfile?.baselineUnitPriceVnd ?? null,
    baselineUnitPriceUsd: typeof savedQuotation.baselineUnitPriceUsd === "number" ? savedQuotation.baselineUnitPriceUsd : quotation.costingProfile?.baselineUnitPriceUsd ?? null,
    workbookCostPriceRatio: typeof savedQuotation.workbookCostPriceRatio === "number" ? savedQuotation.workbookCostPriceRatio : quotation.costingProfile?.baselineCostPriceRatio ?? null,
    workbookEbitPercent: typeof savedQuotation.workbookEbitPercent === "number" ? savedQuotation.workbookEbitPercent : quotation.costingProfile?.baselineEbitPercent ?? null,
    profile: profileSnapshot,
  };
  response.json(technicalDataMask({
    ...details,
    ...(manualRequestItems.length ? { items: manualRequestItems } : {}),
    ...(approvalItems.length ? { items: approvalItems } : {}),
    ...(multiItemQuote ? { subtotalVnd: multiItemQuote.subtotalVnd, vatRate: multiItemQuote.vatRate,
      vatVnd: multiItemQuote.vatVnd, grandTotalVnd: multiItemQuote.grandTotalVnd } : {}),
    isMultiItem: Boolean(multiItemQuote),
    calculatedFactoryCost: role === "SALES_DIRECTOR" || role === "SALES_TEAM_LEAD" ? undefined : details.calculatedFactoryCost,
    projectName: projectNameFromSnapshot(costingProfileSnapshotJson),
    customerNotes: quotation.customerNotes ?? customerNotesFromSnapshot(costingProfileSnapshotJson),
    internalNotes: canViewInternalNotes ? quotation.internalNotes : undefined,
    discountReason: ["SALES_TEAM_LEAD", "SALES_DIRECTOR", "EXECUTIVE"].includes(role) ? quotation.discountReason : undefined,
    orderDiscountAmountVnd: canViewApprovalMetrics
      ? multiItemQuote?.orderDiscountAmountVnd ?? (typeof metadata.orderDiscountAmountVnd === "number" ? metadata.orderDiscountAmountVnd : undefined)
      : undefined,
    salesTerms: canViewApprovalMetrics ? salesTermsFromSnapshot(costingProfileSnapshotJson) : undefined,
    paymentTermsReason: canViewApprovalMetrics && typeof metadata.paymentTermsReason === "string" ? metadata.paymentTermsReason : undefined,
    duplicateWarning: canViewApprovalMetrics && isRecord(metadata.duplicateWarning) ? metadata.duplicateWarning : undefined,
    salesTermsPresetId: savedSalesTermsPresetSelection(costingProfileSnapshotJson, quotation.salesTermsPresetId),
    customerType: customerTypeFromSnapshot(costingProfileSnapshotJson),
    baselineCostPriceRatio: canViewFinancials && !isUnconfigured ? baseCostPriceRatio : undefined,
    costingSource: canViewFinancials ? costingSource : undefined,
    financialOverride: role === "PRICING_MANAGER" && isRecord(metadata.financialOverride) ? metadata.financialOverride : undefined,
    baseTargetPriceVnd: canViewQuoteMetrics && !isUnconfigured ? baseTargetPriceVnd : undefined,
    workflowStatus: isCustomSpecPending
      ? "CUSTOM_SPEC_PENDING" : quotation.approvalStatus,
    isCustomSpecPending,
    proposedPriceVnd: quotation.approvalStatus === "UNCONFIGURED" ? undefined : details.proposedPriceVnd,
    proposedTotalVnd: quotation.approvalStatus === "UNCONFIGURED" ? undefined : canViewQuoteMetrics ? multiItemQuote?.grandTotalVnd ?? quotation.proposedPriceVnd * quotation.areaSqm : undefined,
    discountAmountVnd: canViewQuoteMetrics && quotation.salesMultiplier > 0
      ? discountAmountVndForQuote({ baseTargetPriceVnd, proposedPriceVnd: quotation.proposedPriceVnd, areaSqm: quotation.areaSqm, multiItemQuote }) : undefined,
    discountPercent: canViewQuoteMetrics ? roundPercent((1 - quotation.salesMultiplier) * 100) : undefined,
    approvalReason: canViewApprovalMetrics && !isUnconfigured ? explainRfqApproval(1, quotation.salesMultiplier, approvalPolicy) : undefined,
    costPriceRatioPercent: !isUnconfigured && (canViewFinancials || role === "EXECUTIVE") ? roundPercent(baseCostPriceRatio * 100) : undefined,
    grossMarginPercent: !isUnconfigured && (canViewFinancials || role === "EXECUTIVE") && baseTargetPriceVnd ? roundPercent((baseTargetPriceVnd - quotation.calculatedFactoryCost) / baseTargetPriceVnd * 100) : undefined,
    masterVersions,
    detailedBomAvailable: quotation.productCategory === "INDOOR_FLOORING",
    costBreakdown: canViewFinancials ? costBreakdown : undefined,
    ...(canViewFinancials && costBreakdown ? {
      ratioAssessment: assessCostPriceRatio({ factoryCostVnd: quotation.calculatedFactoryCost, proposedPriceVnd: quotation.proposedPriceVnd, baseTargetPriceVnd,
        baselineCostPriceRatio: baseCostPriceRatio, salesMultiplier: quotation.salesMultiplier, bomItems: engineBom, approvalPolicy }),
      processSteps: buildManufacturingProcessSteps({ bomItems: engineBom, costBreakdown: costBreakdown as unknown as Record<string, number>, proposedPriceVnd: quotation.proposedPriceVnd }),
    } : {}),
  }, role));
});

router.post("/:id/financial-override", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  if (request.auth!.role !== "PRICING_MANAGER") {
    response.status(403).json({ error: "Pricing manager role required" }); return;
  }
  const id = parseId(request.params.id);
  const body = request.body as Record<string, unknown> | undefined;
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  const directMaterialCostVnd = body?.directMaterialCostVnd;
  const costPriceRatio = body?.costPriceRatio;
  const exchangeRateUsd = body?.exchangeRateUsd;
  const laborRatePercent = body?.laborRatePercent;
  const overheadRatePercent = body?.overheadRatePercent;
  if (id === null || !reason || reason.length > 1000
    || ![directMaterialCostVnd, costPriceRatio, exchangeRateUsd, laborRatePercent, overheadRatePercent]
      .every((value) => typeof value === "number" && Number.isFinite(value))) {
    response.status(400).json({ error: "A valid RFQ, financial values and adjustment reason are required" }); return;
  }
  const current = await prisma.rfqQuotation.findUnique({ where: { id }, include: { costBreakdown: true, createdBy: { select: { role: true } } } });
  if (!current?.costBreakdown) { response.status(404).json({ error: "RFQ costing details not found" }); return; }
  if (isClosedQuotationStatus(current.approvalStatus, current.dealStatus)) {
    response.status(409).json({ error: closedQuotationReadOnlyMessage(current.dealStatus ?? current.approvalStatus) }); return;
  }
  try {
    const approvalPolicy = await loadApprovalPolicy(prisma);
    const beforeFactoryCostVnd = current.calculatedFactoryCost;
    const computed = calculateFinancialOverride({
      directMaterialCostVnd: directMaterialCostVnd as number,
      costPriceRatio: costPriceRatio as number,
      exchangeRateUsd: exchangeRateUsd as number,
      laborRatePercent: laborRatePercent as number,
      overheadRatePercent: overheadRatePercent as number,
      salesMultiplier: current.salesMultiplier,
      areaSqm: current.areaSqm,
      previousFactoryCostVnd: beforeFactoryCostVnd,
      approvalPolicy,
    });
    const now = new Date();
    const nextVersion = incrementQuoteVersion(current.quoteVersion);
    const calculatedApprovalStatus = applyPaymentApprovalRoute(
      computed.approvalStatus as ApprovalStatus,
      salesTermsFromSnapshot(current.costingProfileSnapshotJson),
    );
    const salesRoute = await resolveSalesApprovalRoute(calculatedApprovalStatus, current.createdByUserId, current.createdBy.role);
    const approvalStatus = salesRoute.approvalStatus;
    const previousOverride = readRfqSnapshot(current.costingProfileSnapshotJson);
    const snapshotMetadata = isRecord(previousOverride.metadata) ? previousOverride.metadata : {};
    const nextOverride = {
      directMaterialCostVnd: computed.directMaterialCostVnd,
      costPriceRatio: costPriceRatio as number,
      baselineCostPriceRatio: computed.baselineCostPriceRatio,
      exchangeRateUsd: exchangeRateUsd as number,
      laborRatePercent: laborRatePercent as number,
      overheadRatePercent: overheadRatePercent as number,
      adjustedByUserId: request.auth!.userId,
      adjustedAt: now.toISOString(),
      reason,
    };
    const updated = await prisma.$transaction(async (tx) => {
      await ensureImmutableVersionSnapshot(tx, {
        quotationId: id, version: current.quoteVersion, changedByUserId: request.auth!.userId,
        changeNote: "Snapshot before Pricing financial override",
        snapshotJson: stringifyWithBigInt({ quotation: current, costBreakdown: current.costBreakdown }),
      });
      const financial = await tx.rfqCostBreakdown.update({ where: { rfqQuotationId: id }, data: {
        totalDirectMaterialCostVnd: computed.directMaterialCostVnd,
        directLaborCostVnd: computed.directLaborCostVnd,
        factoryOverheadCostVnd: computed.factoryOverheadCostVnd,
        totalFactoryCostVnd: computed.totalFactoryCostVnd,
        costPriceRatio: computed.baselineCostPriceRatio,
        proposedPriceVnd: computed.proposedPriceVnd,
        grossMarginPercent: computed.grossMarginPercent,
        operatingCostVnd: computed.proposedPriceVnd * 0.015,
        indirectSalaryCostVnd: computed.proposedPriceVnd * 0.065,
        financialCostVnd: computed.proposedPriceVnd * 0.035,
        depreciationCostVnd: computed.proposedPriceVnd * 0.035,
        contingencyCostVnd: computed.proposedPriceVnd * 0.02,
        ebitCostVnd: computed.proposedPriceVnd * 0.18,
        exchangeRateUsd: exchangeRateUsd as number,
      } });
      const quotation = await tx.rfqQuotation.update({ where: { id }, data: {
        calculatedFactoryCost: computed.totalFactoryCostVnd,
        proposedPriceVnd: computed.proposedPriceVnd,
        approvalStatus,
        assignedManagerId: salesRoute.assignedManagerId,
        quoteVersion: nextVersion,
        rejectionReason: null,
        pricingApprovedByUserId: null,
        pricingApprovedAt: null,
        executiveApprovedByUserId: null,
        executiveApprovedAt: null,
        costingProfileSnapshotJson: stringifyWithBigInt({ ...previousOverride, metadata: {
          ...snapshotMetadata,
          baseTargetPriceVnd: computed.baseTargetPriceVnd,
          financialOverride: nextOverride,
        } }),
      } });
      await tx.rfqVersionHistory.create({ data: {
        quotationId: id, version: nextVersion, changedByUserId: request.auth!.userId,
        changeNote: `Pricing financial override: ${reason}`,
        snapshotJson: stringifyWithBigInt({ quotation, costBreakdown: financial, financialOverride: nextOverride }),
      } });
      const destination = salesRoute.currentStageDepartment;
      const nextApprover = salesRoute.nextApproverRole === "SALES_TEAM_LEAD" ? "Trưởng nhóm Kinh doanh"
        : salesRoute.nextApproverRole === "SALES_DIRECTOR" ? "Giám đốc Điều hành và Kinh doanh" : "Tổng Giám đốc";
      await handoffStage(tx, id, destination, now, request.auth!.userId,
        `PRICING_FINANCIAL_OVERRIDE ${current.quoteVersion} → ${nextVersion}; chuyển tới ${nextApprover}; ${reason}`);
      await tx.rfqStatusLog.create({ data: {
        rfqId: id, fromDepartment: "PRICING", toDepartment: "SALES", entryTime: now,
        actionType: "PRICING_FINANCIAL_OVERRIDE",
        actionNote: `Pricing financial override ${current.quoteVersion} → ${nextVersion}; newBasePrice=${computed.baseTargetPriceVnd}; ${reason}`,
        actionByUserId: request.auth!.userId,
      } });
      return { quotation, costBreakdown: financial };
    });
    logger.info({ event: "COSTING_FINANCIAL_OVERRIDE", rfqId: id, version: nextVersion, directMaterialCostVnd: computed.directMaterialCostVnd,
      factoryCostVnd: computed.totalFactoryCostVnd, baseTargetPriceVnd: computed.baseTargetPriceVnd,
      baselineCostPriceRatio: computed.baselineCostPriceRatio, salesMultiplier: current.salesMultiplier,
      proposedPriceVnd: computed.proposedPriceVnd, approvalStatus, actorUserId: request.auth!.userId });
    response.json({ success: true, ...updated, financialOverride: nextOverride,
      variance: calculateFactoryCostVariance(beforeFactoryCostVnd, computed.totalFactoryCostVnd),
      baseTargetPriceVnd: computed.baseTargetPriceVnd, approvalStatus });
  } catch (error) {
    response.status(400).json({ error: error instanceof Error ? error.message : "Invalid financial override" });
  }
});

router.post("/:id/items/:itemId/materials", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  if (request.auth!.role !== "PRICING_MANAGER") { response.status(403).json({ error: "Pricing manager role required" }); return; }
  const quotationId = parseId(request.params.id);
  const skuCode = typeof request.body?.skuCode === "string" ? request.body.skuCode.trim() : "";
  const quantity = request.body?.quantity;
  if (quotationId === null || !skuCode || typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) {
    response.status(400).json({ error: "Valid quotation, material SKU and positive per-unit quantity are required" }); return;
  }
  const [quotation, material, fx] = await Promise.all([
    prisma.rfqQuotation.findUnique({ where: { id: quotationId }, include: { costBreakdown: true, createdBy: { select: { role: true } } } }),
    prisma.priceBank.findFirst({ where: { materialCode: skuCode, status: "ACTIVE", isActive: true } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
  ]);
  if (!quotation || !material) { response.status(404).json({ error: "RFQ or active Price Bank SKU not found" }); return; }
  if (isClosedQuotationStatus(quotation.approvalStatus, quotation.dealStatus)) {
    response.status(409).json({ error: closedQuotationReadOnlyMessage(quotation.dealStatus ?? quotation.approvalStatus) }); return;
  }
  const snapshot = readRfqSnapshot(quotation.costingProfileSnapshotJson);
  const multi = readMultiItemSnapshot(quotation.costingProfileSnapshotJson);
  if (!multi) { response.status(409).json({ error: "Custom BOM rows are currently supported for multi-item RFQs only" }); return; }
  const item = multi.items.find((row) => row.id === request.params.itemId);
  if (!item) { response.status(404).json({ error: "RFQ item not found" }); return; }
  const unitPriceVnd = material.unitPriceVnd ?? (material.unitPriceUsd !== null ? material.unitPriceUsd * (fx?.numberValue ?? 26_100) : null);
  if (unitPriceVnd === null || !Number.isFinite(unitPriceVnd) || unitPriceVnd < 0) { response.status(422).json({ error: "Selected SKU has no usable unit price" }); return; }
  const accessory = { skuCode: material.materialCode, itemName: material.materialName, unit: material.unit ?? "", quantity,
    unitPriceVnd, totalCostVnd: unitPriceVnd * quantity };
  const directMaterialCostVnd = (item.directMaterialCostVnd ?? item.factoryCostVnd ?? 0) + accessory.totalCostVnd;
  const laborRate = item.finishingOption === "UNFINISHED" ? 0.06 : 0.075;
  const baselineRatio = item.baselineCostPriceRatio;
  const accessoryCosting = calculateQuotationCosting({ directMaterialCostVnd, costPriceRatio: baselineRatio,
    laborRate, overheadRate: 0.035, salesMultiplier: item.multiplier });
  const factoryCostVnd = accessoryCosting.totalFactoryCostVnd;
  const baseUnitPrice = accessoryCosting.baseTargetPriceVnd;
  const quotedUnitPrice = accessoryCosting.proposedPriceVnd;
  const items = multi.items.map((row) => row.id === item.id ? { ...row, directMaterialCostVnd, factoryCostVnd, baseUnitPrice, quotedUnitPrice,
    subtotalAmountVnd: roundVND(quotedUnitPrice * row.quantity), accessoryItems: [...(row.accessoryItems ?? []), accessory] } : row);
  const approvalPolicy = await loadApprovalPolicy(prisma);
  const savedFees = quotationFeesVnd(quotationExportPresentationFromSnapshot(quotation.costingProfileSnapshotJson));
  const totals = calculateMultiItemTotals(items, multi.vatRate, approvalPolicy, multi.orderDiscountPercent, savedFees);
  const nextVersion = incrementQuoteVersion(quotation.quoteVersion);
  const now = new Date();
  const nextMulti = { ...multi, items, subtotalVnd: totals.subtotalVnd, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd };
  const metadata = isRecord(snapshot.metadata) ? snapshot.metadata : {};
  const nextSnapshot = stringifyWithBigInt({ ...snapshot, metadata: { ...metadata, multiItemQuote: nextMulti } });
  const weightedFactoryCost = items.reduce((sum, row) => sum + (row.factoryCostVnd ?? 0) * row.quantity, 0);
  const weightedMaterialCost = items.reduce((sum, row) => sum + (row.directMaterialCostVnd ?? 0) * row.quantity, 0);
  const weightedBasePrice = items.reduce((sum, row) => sum + row.baseUnitPrice * row.quantity, 0);
  const rfqMultiplier = items[0]?.multiplier ?? quotation.salesMultiplier;
  const calculatedApprovalStatus = applyPaymentApprovalRoute(resolveOverrideApprovalStatus({ baselineCostPriceRatio: Math.max(...items.map((row) => row.baselineCostPriceRatio)),
    salesMultiplier: Math.min(...items.map((row) => row.multiplier)), totalOrderValueVnd: totals.subtotalVnd,
    previousFactoryCostVnd: quotation.calculatedFactoryCost, currentFactoryCostVnd: weightedFactoryCost }, approvalPolicy) as ApprovalStatus,
    salesTermsFromSnapshot(quotation.costingProfileSnapshotJson));
  const salesRoute = await resolveSalesApprovalRoute(calculatedApprovalStatus, quotation.createdByUserId, quotation.createdBy.role);
  const approvalStatus = salesRoute.approvalStatus;
  const updated = await prisma.$transaction(async (tx) => {
    await ensureImmutableVersionSnapshot(tx, { quotationId, version: quotation.quoteVersion, changedByUserId: request.auth!.userId,
      changeNote: "Snapshot before Pricing custom material override", snapshotJson: stringifyWithBigInt({ quotation, costBreakdown: quotation.costBreakdown }) });
    const saved = await tx.rfqQuotation.update({ where: { id: quotationId }, data: { costingProfileSnapshotJson: nextSnapshot, quoteVersion: nextVersion,
      approvalStatus, proposedPriceVnd: totals.subtotalVnd, calculatedFactoryCost: weightedFactoryCost, salesMultiplier: rfqMultiplier,
      pricingApprovedByUserId: null,       pricingApprovedAt: null, executiveApprovedByUserId: null, executiveApprovedAt: null,
      assignedManagerId: salesRoute.assignedManagerId,
      costBreakdown: quotation.costBreakdown ? { update: { totalDirectMaterialCostVnd: weightedMaterialCost, totalFactoryCostVnd: weightedFactoryCost,
        proposedPriceVnd: totals.subtotalVnd, costPriceRatio: weightedMaterialCost > 0 ? weightedMaterialCost / Math.max(1, weightedBasePrice) : baselineRatio } } : undefined,
    } });
    await tx.rfqVersionHistory.create({ data: { quotationId, version: nextVersion, changedByUserId: request.auth!.userId,
      changeNote: `Added ${material.materialCode} to item ${item.id}`, snapshotJson: stringifyWithBigInt({ quotation: saved, multiItemQuote: nextMulti }) } });
    await tx.rfqStatusLog.create({ data: { rfqId: quotationId, fromDepartment: "PRICING", toDepartment: "PRICING", entryTime: now,
      actionType: "PRICING_MATERIAL_OVERRIDE", actionNote: `Added ${material.materialCode} x ${quantity}; version=${nextVersion}; status=${approvalStatus}`, actionByUserId: request.auth!.userId } });
    const destination = salesRoute.currentStageDepartment;
    const nextApprover = salesRoute.nextApproverRole === "SALES_TEAM_LEAD" ? "Trưởng nhóm Kinh doanh"
      : salesRoute.nextApproverRole === "SALES_DIRECTOR" ? "Giám đốc Điều hành và Kinh doanh" : "Tổng Giám đốc";
    await handoffStage(tx, quotationId, destination, now, request.auth!.userId,
      `Pricing SKU override ${quotation.quoteVersion} → ${nextVersion}; chuyển tới ${nextApprover}.`);
    return saved;
  });
  logger.info({ event: "COSTING_MATERIAL_OVERRIDE", rfqId: quotationId, version: nextVersion, skuCode: material.materialCode,
    directMaterialCostVnd, factoryCostVnd: weightedFactoryCost, baseTargetPriceVnd: weightedBasePrice,
    baselineCostPriceRatio: weightedBasePrice > 0 ? weightedMaterialCost / weightedBasePrice : null,
    proposedPriceVnd: totals.subtotalVnd, approvalStatus, actorUserId: request.auth!.userId });
  response.json(salesDataMask({ success: true, quotation: updated, items, subtotalVnd: totals.subtotalVnd, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd, approvalStatus }, request.auth!.role));
});

router.get("/:id", async (request: AuthenticatedRequest, response) => {
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const role = request.auth!.role;
  const teamLeadScope = role === "SALES_TEAM_LEAD" ? salesTeamLeadQuotationScope(request.auth!.userId) : null;
  const directorScope = role === "SALES_DIRECTOR" ? salesDirectorQuotationScope() : null;
  const where: Prisma.RfqQuotationWhereInput = role === "SALES_STAFF"
    ? { id, createdByUserId: request.auth!.userId }
    : teamLeadScope ? { id, ...teamLeadScope }
      : directorScope ? { id, ...directorScope }
        : { id };
  const quotation = await prisma.rfqQuotation.findFirst({
    where,
    select: { id: true, rfqCode: true, customerName: true, costingProfileSnapshotJson: true, costingProfileCode: true, productCategory: true, specType: true, woodFaceType: true,
      assignedManagerId: true,
      subFramePackage: true, areaSqm: true, proposedPriceVnd: true, calculatedFactoryCost: true, salesMultiplier: true,
      internalNotes: true, customerNotes: true, orderDiscountPercent: true, discountReason: true, dealStatus: true, lostReason: true, approvalStatus: true,
      slaStatus: true, createdAt: true, quoteVersion: true, slaDeadline: true, estimateSlaDeadline: true, currentStageDepartment: true,
      isLocked: true, lockedAt: true, lockedByUserId: true,
      stageStartedAt: true, stageDeadline: true, completedAt: true, totalDurationMinutes: true, isPriority: true,
      createdByUserId: true, createdBy: { select: { departmentCode: true, fullName: true } }, rejectionReason: true },
  });
  if (!quotation) { response.status(404).json({ error: "RFQ not found" }); return; }
  const now = new Date();
  const { costingProfileSnapshotJson, ...quotationRow } = quotation;
  const multiItemQuote = readMultiItemSnapshot(costingProfileSnapshotJson);
  const manualRequestItems = quotation.approvalStatus === "UNCONFIGURED" ? manualRequestItemsFromSnapshot(costingProfileSnapshotJson) : [];
  const baseTargetPriceVnd = baseTargetPriceFromSnapshot(costingProfileSnapshotJson)
    ?? (quotation.salesMultiplier > 0 ? quotation.proposedPriceVnd / quotation.salesMultiplier : undefined);
  const stageAware = { ...quotationRow, baseTargetPriceVnd: quotation.approvalStatus === "UNCONFIGURED" ? undefined : baseTargetPriceVnd,
    ...(multiItemQuote ? { items: quoteItemsForRole(multiItemQuote.items, role), subtotalVnd: multiItemQuote.subtotalVnd, vatRate: multiItemQuote.vatRate,
      vatVnd: multiItemQuote.vatVnd, grandTotalVnd: multiItemQuote.grandTotalVnd } : {}),
    ...(manualRequestItems.length ? { items: manualRequestItems } : {}),
    proposedPriceVnd: quotation.approvalStatus === "UNCONFIGURED" ? undefined : quotation.proposedPriceVnd,
    discountAmountVnd: discountAmountVndForQuote({ baseTargetPriceVnd, proposedPriceVnd: quotation.proposedPriceVnd, areaSqm: quotation.areaSqm, multiItemQuote }),
    discountPercent: roundPercent((1 - quotation.salesMultiplier) * 100),
    proposedTotalVnd: quotation.approvalStatus === "UNCONFIGURED" ? undefined : multiItemQuote?.grandTotalVnd ?? quotation.proposedPriceVnd * quotation.areaSqm,
    projectName: projectNameFromSnapshot(costingProfileSnapshotJson),
    customerNotes: quotation.customerNotes ?? customerNotesFromSnapshot(costingProfileSnapshotJson),
    ...( ["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR", "TECH_STAFF", "TECH_MANAGER"].includes(role)
      ? { internalNotes: quotation.internalNotes } : { internalNotes: undefined }),
    ...( ["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR", "EXECUTIVE", "PRICING_MANAGER"].includes(role)
      ? { discountReason: quotation.discountReason } : { discountReason: undefined }),
    customerType: customerTypeFromSnapshot(costingProfileSnapshotJson), masterVersions: await resolveMasterVersionBadges(costingProfileSnapshotJson, quotation.costingProfileCode), stageSlaStatus: quotation.completedAt ? "COMPLETE" : quotation.stageDeadline ? getStageSlaStatus(quotation.stageDeadline, now) : "UNTRACKED",
    elapsedMinutes: quotation.completedAt ? quotation.totalDurationMinutes : durationMinutes(quotation.createdAt, now) };
  response.json(technicalDataMask(salesDataMask(stageAware, role), role));
});

router.get("/:id/versions", async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR", "TECH_STAFF", "TECH_MANAGER", "PRICING_MANAGER", "EXECUTIVE"].includes(role)) {
    response.status(403).json({ error: "Sales, manager, or executive role required" }); return;
  }
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const quotationScope = role === "SALES_DIRECTOR" ? salesDirectorQuotationScope()
    : role === "SALES_TEAM_LEAD" ? salesTeamLeadQuotationScope(request.auth!.userId) : {};
  const quotation = role === "SALES_STAFF"
    ? await prisma.rfqQuotation.findUnique({ where: { id }, select: { id: true, createdByUserId: true, createdBy: { select: { departmentCode: true } } } })
    : await prisma.rfqQuotation.findFirst({ where: { id, ...quotationScope }, select: { id: true, createdByUserId: true, createdBy: { select: { departmentCode: true } } } });
  if (!quotation) { response.status(404).json({ error: "RFQ not found" }); return; }
  if (role === "SALES_STAFF" && quotation.createdByUserId !== request.auth!.userId) { response.status(404).json({ error: "RFQ not found" }); return; }
  const versions = await prisma.rfqVersionHistory.findMany({
    where: { quotationId: id }, orderBy: { createdAt: "desc" },
    select: { id: true, version: true, snapshotJson: true, changeNote: true, createdAt: true, changedBy: { select: { fullName: true, username: true } } },
  });
  const requiresMask = ["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR", "TECH_STAFF", "TECH_MANAGER"].includes(role);
  const safeVersions = requiresMask ? versions.map((version) => {
    let snapshot: unknown;
    try { snapshot = JSON.parse(version.snapshotJson); } catch { snapshot = {}; }
    const salesMasked = salesDataMask(snapshot, role);
    return { ...version, snapshotJson: stringifyWithBigInt(technicalDataMask(salesMasked, role)) };
  }) : versions;
  response.json({ versions: safeVersions });
});

router.get("/:id/revision-details", async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!['SALES_STAFF', 'SALES_TEAM_LEAD', 'SALES_DIRECTOR'].includes(role)) { response.status(403).json({ error: "Sales role required" }); return; }
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const salesScope = role === "SALES_DIRECTOR" ? salesDirectorQuotationScope()
    : role === "SALES_TEAM_LEAD" ? salesTeamLeadQuotationScope(request.auth!.userId) : {};
  const quotation = await prisma.rfqQuotation.findFirst({ where: {
    id,
    ...(role === "SALES_STAFF" ? { createdByUserId: request.auth!.userId } : salesScope),
  }, include: {
    createdBy: { select: { departmentCode: true } },
    bomItems: { orderBy: { id: "asc" } },
    costingProfile: { select: { finishType: true, bomJson: true } },
  } });
  if (!quotation) {
    response.status(404).json({ error: "RFQ not found" }); return;
  }
  const faceCode = quotation.bomItems.find((item) => item.costCategory === "WOOD_FACE")?.componentCode
    ?? ({ ASH: "201-0000013", OAK: "201-0000124", "THERMO PINE": "201-0000003", THERMO_PINE: "201-0000003" } as Record<string, string>)[quotation.woodFaceType.toUpperCase()]
    ?? "201-0000013";
  const structureType = quotation.specType as "2_LAYER" | "3_LAYER" | "SOLID";
  const woodItems = quotation.bomItems.filter((item) => ["WOOD_FACE", "PLYWOOD", "THERMO_CORE"].includes(item.costCategory));
  const savedProductThicknessMm = woodItems.reduce((total, item) => total + (item.thicknessMm ?? 0), 0);
  const solidThicknessMm = quotation.bomItems.find((item) => item.costCategory === "WOOD_FACE")?.thicknessMm ?? 12;
  const productDimension = quotation.bomItems.find((item) => item.costCategory === "PRODUCT_DIMENSION");
  // Layer BOM snapshots retain each material thickness, so reconstruct the selected finished thickness for revision.
  const selectedThicknessMm = productDimension?.thicknessMm ?? (structureType === "SOLID" ? solidThicknessMm
    : [9, 12, 13, 15, 18, 21, 27].includes(savedProductThicknessMm) ? savedProductThicknessMm
      : structureType === "2_LAYER" ? 12 : 18);
  const multiItemQuote = readMultiItemSnapshot(quotation.costingProfileSnapshotJson);
  const revisionSnapshot = readRfqSnapshot(quotation.costingProfileSnapshotJson);
  const revisionMetadata = isRecord(revisionSnapshot.metadata) ? revisionSnapshot.metadata : {};
  const quantityUnit = quotation.quantityUnit?.trim() ?? "";
  const itemSummary = multiItemQuote ? singleItemUnitSummary(multiItemQuote.items) : null;
  const currentQuantity = itemSummary?.currentQuantity
    ?? (isSquareMeterUnit(quantityUnit) ? quotation.areaSqm : quotation.quantity ?? quotation.areaSqm);
  const currentQuantityUnit = itemSummary?.currentQuantityUnit ?? (quantityUnit || "đơn vị");
  const baseTargetPriceVnd = baseTargetPriceFromSnapshot(quotation.costingProfileSnapshotJson)
    ?? (quotation.salesMultiplier > 0 ? quotation.proposedPriceVnd / quotation.salesMultiplier : quotation.proposedPriceVnd);
  const safeItems = multiItemQuote?.items.map((item) => ({ id: item.id, productCode: item.productCode,
    productFamily: item.productFamily, productSpec: item.productSpec, finishingOption: item.finishingOption,
    quantity: item.quantity, quantityUnit: item.quantityUnit, baseUnitPrice: item.baseUnitPrice,
    quotedUnitPrice: item.quotedUnitPrice, subtotalAmountVnd: item.subtotalAmountVnd,
    lineDiscountPercent: item.lineDiscountPercent ?? roundPercent((1 - item.multiplier) * 100),
    customerNotes: item.customerNotes ?? item.notes, internalNotes: item.internalNotes,
    specificationCode: item.specificationCode, treatmentOption: item.treatmentOption, surfaceFinish: item.surfaceFinish,
    productApplication: item.productApplication,
    profileCode: item.profileCode, productCategory: item.productCategory, woodSpecies: item.woodSpecies,
    structureType: item.structureType, coreMaterial: item.coreMaterial, customDimensions: item.customDimensions,
    thicknessMm: item.thicknessMm, widthMm: item.widthMm, lengthMm: item.lengthMm, subFramePackage: item.subFramePackage,
    accessoryItems: item.accessoryItems, notes: item.notes }));
  response.json(salesDataMask({
    id: quotation.id, rfqCode: quotation.rfqCode, quoteVersion: quotation.quoteVersion,
    nextVersion: incrementQuoteVersion(quotation.quoteVersion), rejectionReason: quotation.rejectionReason,
    approvalStatus: quotation.approvalStatus, salesMultiplier: quotation.salesMultiplier,
    proposedPriceVnd: itemSummary?.proposedPriceVnd ?? quotation.proposedPriceVnd,
    baseTargetPriceVnd: itemSummary?.baseTargetPriceVnd ?? baseTargetPriceVnd,
    currentQuantity, currentQuantityUnit,
    currentTotalVnd: multiItemQuote?.grandTotalVnd ?? roundVND(quotation.proposedPriceVnd * currentQuantity),
    vatRate: multiItemQuote?.vatRate,
    orderDiscountPercent: multiItemQuote?.orderDiscountPercent ?? quotation.orderDiscountPercent,
    discountReason: quotation.discountReason,
    ...(safeItems ? { items: safeItems } : {}),
    customerName: quotation.customerName,
    projectName: projectNameFromSnapshot(quotation.costingProfileSnapshotJson),
    customerNotes: quotation.customerNotes ?? customerNotesFromSnapshot(quotation.costingProfileSnapshotJson),
    internalNotes: quotation.internalNotes,
    salesTerms: salesTermsFromSnapshot(quotation.costingProfileSnapshotJson),
    paymentTermsReason: typeof revisionMetadata.paymentTermsReason === "string" ? revisionMetadata.paymentTermsReason : "",
    salesTermsPresetId: savedSalesTermsPresetSelection(quotation.costingProfileSnapshotJson, quotation.salesTermsPresetId),
    quotationExportPresentation: quotationExportPresentationFromSnapshot(quotation.costingProfileSnapshotJson),
    customerType: customerTypeFromSnapshot(quotation.costingProfileSnapshotJson),
    productCategory: quotation.productCategory, specType: quotation.specType, structureType,
    woodFaceCode: faceCode, areaSqm: quotation.areaSqm,
    coreMaterial: quotation.costingProfile ? profileCoreMaterialFromBomJson(quotation.costingProfile.bomJson) : "",
    finishType: quotation.costingProfile?.finishType ?? "",
    subFramePackage: quotation.subFramePackage ?? "NONE", thicknessMm: selectedThicknessMm,
    widthMm: productDimension?.widthMm ?? null, lengthMm: productDimension?.lengthMm ?? null,
    solidThicknessM: solidThicknessMm / 1000,
  }, role));
});

router.get("/:id/costing-report.xls", async (request: AuthenticatedRequest, response) => {
  if (request.auth!.role !== "PRICING_MANAGER") { response.status(403).json({ error: "Pricing manager role required" }); return; }
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const quotation = await prisma.rfqQuotation.findUnique({
    where: { id },
    select: { rfqCode: true, customerName: true, productCategory: true, specType: true, woodFaceType: true,
      areaSqm: true, bomItems: { orderBy: { id: "asc" } }, costBreakdown: true },
  });
  if (!quotation?.costBreakdown) { response.status(404).json({ error: "Cost breakdown not found" }); return; }
  const { generateCostingSpreadsheet, safeSpreadsheetFilename } = await import("../services/costingReportService");
  const currency = String(request.query.currency ?? "VND").toUpperCase();
  if (currency !== "VND" && currency !== "USD") { response.status(400).json({ error: "currency must be VND or USD" }); return; }
  const content = generateCostingSpreadsheet(quotation, { currency: currency as "VND" | "USD" });
  response.setHeader("Content-Type", "application/vnd.ms-excel; charset=utf-8");
  response.setHeader("Content-Disposition", `attachment; filename="${safeSpreadsheetFilename(quotation.rfqCode)}"`);
  response.send(content);
});

router.post("/:id/bom/recalculate", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  if (request.auth!.role !== "TECH_MANAGER") { response.status(403).json({ error: "Technical manager role required" }); return; }
  const id = parseId(request.params.id);
  const changes = request.body?.changes;
  const reason = typeof request.body?.reason === "string" ? request.body.reason.trim() : "";
  if (id === null || !Array.isArray(changes) || changes.length === 0 || !reason) {
    response.status(400).json({ error: "Valid RFQ id, non-empty changes and adjustment reason are required" }); return;
  }
  const quotation = await prisma.rfqQuotation.findUnique({ where: { id }, include: { bomItems: true, costBreakdown: true } });
  if (!quotation?.costBreakdown) { response.status(404).json({ error: "RFQ costing details not found" }); return; }
  if (isClosedQuotationStatus(quotation.approvalStatus, quotation.dealStatus)) {
    response.status(409).json({ error: closedQuotationReadOnlyMessage(quotation.dealStatus ?? quotation.approvalStatus) }); return;
  }
  const byId = new Map(quotation.bomItems.map((item) => [item.id, item]));
  const updates: Array<{ id: bigint; data: { yieldFactor?: number; glueNormKgM2?: number; paintAreaM2?: number; grossVolumeM3?: number | null; totalCostVnd: number } }> = [];
  for (const change of changes as Array<Record<string, unknown>>) {
    const bomId = change.id;
    const parsedBomId = parseId(bomId);
    const current = parsedBomId === null ? undefined : byId.get(parsedBomId);
    if (!current) { response.status(400).json({ error: "A BOM item does not belong to this RFQ" }); return; }
    const data: { yieldFactor?: number; glueNormKgM2?: number; paintAreaM2?: number; grossVolumeM3?: number | null; totalCostVnd: number } = { totalCostVnd: current.totalCostVnd };
    if (change.yieldFactor !== undefined) {
      if (!["WOOD_FACE", "PLYWOOD", "THERMO_CORE"].includes(current.costCategory) || !isNonNegative(change.yieldFactor)) {
        response.status(400).json({ error: "yieldFactor can only be changed to a non-negative number for wood components" }); return;
      }
      data.yieldFactor = change.yieldFactor;
    }
    if (change.glueNormKgM2 !== undefined) {
      if (current.costCategory !== "GLUE" || !isNonNegative(change.glueNormKgM2)) {
        response.status(400).json({ error: "glueNormKgM2 can only be changed for glue components" }); return;
      }
      data.glueNormKgM2 = change.glueNormKgM2;
    }
    if (change.paintAreaM2 !== undefined) {
      if (current.costCategory !== "PAINT" || !isNonNegative(change.paintAreaM2)) {
        response.status(400).json({ error: "paintAreaM2 can only be changed for paint components" }); return;
      }
      data.paintAreaM2 = change.paintAreaM2;
    }
    const yieldFactor = data.yieldFactor ?? current.yieldFactor;
    const glueNorm = data.glueNormKgM2 ?? current.glueNormKgM2;
    const paintArea = data.paintAreaM2 ?? current.paintAreaM2;
    if (["WOOD_FACE", "PLYWOOD", "THERMO_CORE"].includes(current.costCategory)) {
      data.totalCostVnd = (current.netVolumeM3 ?? 0) * yieldFactor * current.unitCostVnd;
      if (data.yieldFactor !== undefined) data.grossVolumeM3 = (current.netVolumeM3 ?? 0) * yieldFactor;
    } else if (current.costCategory === "GLUE") {
      data.totalCostVnd = (glueNorm ?? 0) * current.unitCostVnd;
    } else if (current.costCategory === "PAINT") {
      data.totalCostVnd = (paintArea ?? 0) * current.unitCostVnd;
    }
    updates.push({ id: current.id, data });
  }

  const updatedItems = quotation.bomItems.map((item) => {
    const update = updates.find((entry) => entry.id === item.id)?.data;
    return update ? { ...item, ...update } : item;
  });
  const directMaterial = updatedItems.reduce((total, item) => total + item.totalCostVnd, 0);
  const priorBaseTargetPrice = baseTargetPriceFromSnapshot(quotation.costingProfileSnapshotJson)
    ?? (quotation.salesMultiplier > 0 ? quotation.proposedPriceVnd / quotation.salesMultiplier : undefined);
  const ratio = Number.isFinite(quotation.costBreakdown.costPriceRatio)
    ? quotation.costBreakdown.costPriceRatio : priorBaseTargetPrice && priorBaseTargetPrice > 0
      ? directMaterial / priorBaseTargetPrice : DEFAULT_COST_PRICE_RATIO;
  const costing = calculateQuotationCosting({ directMaterialCostVnd: directMaterial, costPriceRatio: ratio,
    salesMultiplier: quotation.salesMultiplier, quantity: quotation.areaSqm });
  const factoryCost = costing.totalFactoryCostVnd;
  const proposedPrice = costing.proposedPriceVnd;
  const totalOrder = calculateTotalOrderValue(proposedPrice, quotation.areaSqm);
  const baseTargetPrice = costing.baseTargetPriceVnd;
  const approvalPolicy = await loadApprovalPolicy(prisma);
  const approvalStatus = resolveOverrideApprovalStatus({ baselineCostPriceRatio: ratio, salesMultiplier: quotation.salesMultiplier,
    totalOrderValueVnd: totalOrder, previousFactoryCostVnd: quotation.calculatedFactoryCost, currentFactoryCostVnd: factoryCost }, approvalPolicy);
  const financial = buildCostBreakdown({ bomComponents: updatedItems.map(dbBomToEngine), directCostPerSqm: directMaterial,
    factoryCostPerSqm: factoryCost, proposedPriceVnd: proposedPrice, costPriceRatio: ratio, salesMultiplier: quotation.salesMultiplier,
    exchangeRateUsd: quotation.costBreakdown.exchangeRateUsd });
  const nextVersion = incrementQuoteVersion(quotation.quoteVersion);
  const updated = await prisma.$transaction(async (tx) => {
    await ensureImmutableVersionSnapshot(tx, {
      quotationId: id, version: quotation.quoteVersion, changedByUserId: request.auth!.userId,
      changeNote: `Snapshot before technical BOM adjustment: ${reason}`,
      snapshotJson: stringifyWithBigInt({ quotation, bomItems: quotation.bomItems, costBreakdown: quotation.costBreakdown }),
    });
    for (const update of updates) {
      await tx.rfqBomItem.update({ where: { id: update.id }, data: { ...update.data, updatedByUserId: request.auth!.userId } });
    }
    await tx.rfqCostBreakdown.update({ where: { rfqQuotationId: id }, data: financial });
    const result = await tx.rfqQuotation.update({ where: { id }, data: {
      calculatedFactoryCost: factoryCost, proposedPriceVnd: proposedPrice, approvalStatus,
      costingProfileSnapshotJson: mergeRfqSnapshot(quotation.costingProfileSnapshotJson, {
        projectName: projectNameFromSnapshot(quotation.costingProfileSnapshotJson),
        customerType: customerTypeFromSnapshot(quotation.costingProfileSnapshotJson),
        baseTargetPriceVnd: baseTargetPrice, salesMultiplier: quotation.salesMultiplier, proposedPriceVnd: proposedPrice,
        discountPercent: (1 - quotation.salesMultiplier) * 100,
        discountAmountVnd: (baseTargetPrice - proposedPrice) * quotation.areaSqm,
      }),
      quoteVersion: nextVersion, rejectionReason: null, pricingApprovedByUserId: null, pricingApprovedAt: null,
      executiveApprovedByUserId: null, executiveApprovedAt: null,
    } });
    await tx.rfqVersionHistory.create({ data: {
      quotationId: id, version: nextVersion, changedByUserId: request.auth!.userId,
      changeNote: `Technical BOM adjustment: ${reason}`,
      snapshotJson: stringifyWithBigInt({ quotation: result, bomItems: updatedItems, costBreakdown: financial }),
    } });
    await tx.rfqStatusLog.create({ data: { rfqId: id, fromDepartment: "TECHNICAL", toDepartment: "PRICING", entryTime: new Date(),
      actionType: "TECHNICAL_BOM_OVERRIDE", actionNote: `Technical BOM ${quotation.quoteVersion} → ${nextVersion}; newBasePrice=${baseTargetPrice}; ${reason}`,
      actionByUserId: request.auth!.userId } });
    await handoffStage(tx, id, "PRICING", new Date(), request.auth!.userId, "Technical BOM saved; sent to Pricing");
    return result;
  });
  logger.info({ event: "COSTING_TECHNICAL_BOM_RECALCULATED", rfqId: id, version: nextVersion, directMaterialCostVnd: directMaterial,
    factoryCostVnd: factoryCost, baseTargetPriceVnd: baseTargetPrice, baselineCostPriceRatio: ratio,
    proposedPriceVnd: proposedPrice, approvalStatus, actorUserId: request.auth!.userId });
  response.json(technicalDataMask({ success: true, quotation: updated, bomItems: updatedItems, costBreakdown: financial }, request.auth!.role));
});

router.get("/", async (request: AuthenticatedRequest, response) => {
  const page = Math.max(1, Number.parseInt(String(request.query.page ?? "1"), 10) || 1);
  const requestedLimit = request.query.limit ?? request.query.pageSize ?? "10";
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(String(requestedLimit), 10) || 10));
  const sortBy = String(request.query.sortBy ?? "createdAt");
  const sortOrder = String(request.query.sortOrder ?? "desc");
  const sortableFields = ["createdAt", "rfqCode", "customerName", "proposedPriceVnd", "areaSqm", "slaDeadline", "approvalStatus"] as const;
  if (!sortableFields.includes(sortBy as typeof sortableFields[number]) || !["asc", "desc"].includes(sortOrder)) {
    response.status(400).json({ error: "Invalid sortBy or sortOrder" }); return;
  }
  const role = request.auth!.role;
  const clauses: Prisma.RfqQuotationWhereInput[] = [];
  const legacyPendingPricingRows = await prisma.$queryRaw<Array<{ id: bigint }>>(Prisma.sql`SELECT "id" AS id FROM "RfqQuotation" WHERE "approvalStatus" = ${LEGACY_PENDING_PRICING_STATUS}`);
  const legacyPendingPricingIds = legacyPendingPricingRows.map((row) => row.id);
  if (role === "SALES_STAFF") clauses.push({ createdByUserId: request.auth!.userId });
  if (role === "SALES_TEAM_LEAD") clauses.push(salesTeamLeadQuotationScope(request.auth!.userId));
  if (role === "SALES_DIRECTOR") clauses.push(salesDirectorQuotationScope());
  if (role === "SALES_DIRECTOR") clauses.push(salesDirectorQuotationScope());

  const categoryAliases: Record<string, string> = {
    FLOORING: "INDOOR_FLOORING", WALL_CEILING: "INDOOR_WALL_CEILING", DECKING: "OUTDOOR_DECKING",
    BOARD: "BOARD", INDOOR_FLOORING: "INDOOR_FLOORING", INDOOR_WALL_CEILING: "INDOOR_WALL_CEILING",
    OUTDOOR_DECKING: "OUTDOOR_DECKING", OUTDOOR_WALL: "OUTDOOR_WALL",
  };
  if (request.query.productCategory) {
    const category = categoryAliases[String(request.query.productCategory).toUpperCase()];
    if (!category) { response.status(400).json({ error: "Invalid productCategory" }); return; }
    clauses.push({ productCategory: category });
  }
  if (request.query.approvalStatus) {
    const approvalStatus = String(request.query.approvalStatus);
    if (approvalStatus === "PENDING") clauses.push({ OR: [
      { approvalStatus: { in: ["PENDING_SALES_MGR", "PENDING_PRICING_AND_EXEC", "PENDING_PRICING", "PENDING_EXEC"] } },
      { id: { in: legacyPendingPricingIds } },
    ] });
    else if (approvalStatus === "APPROVED") clauses.push({ approvalStatus: { in: ["AUTO_APPROVED", "APPROVED"] } });
    else if (approvalStatus === "CUSTOM_SPEC_PENDING") clauses.push({ currentStageDepartment: "TECHNICAL", completedAt: null, statusLogs: { some: { actionNote: { contains: "CUSTOM_SPEC_PENDING" } } } });
    else {
      if (!Object.values(ApprovalStatus).includes(approvalStatus as ApprovalStatus)) { response.status(400).json({ error: "Invalid approvalStatus" }); return; }
      clauses.push({ approvalStatus: approvalStatus as ApprovalStatus });
    }
    if (request.query.dealStatus) {
      const dealStatus = String(request.query.dealStatus);
      if (!["PENDING", "WIN", "LOST"].includes(dealStatus)) {
        response.status(400).json({ error: "Invalid dealStatus" }); return;
      }
      clauses.push({ dealStatus });
    }
  }
  if (request.query.slaStatus) {
    const slaStatus = String(request.query.slaStatus);
    if (!["GREEN", "YELLOW", "RED"].includes(slaStatus)) { response.status(400).json({ error: "Invalid slaStatus" }); return; }
    clauses.push({ slaStatus: slaStatus as "GREEN" | "YELLOW" | "RED" });
  }
  if (request.query.stageSlaStatus) {
    const status = String(request.query.stageSlaStatus);
    const now = new Date();
    const warningCutoff = new Date(now.getTime() + STAGE_SLA_HOURS * 60 * 60 * 1000);
    if (status === "RED") clauses.push({ currentStageDepartment: { not: null }, completedAt: null, stageDeadline: { lte: now } });
    else if (status === "YELLOW") clauses.push({ currentStageDepartment: { not: null }, completedAt: null, stageDeadline: { gt: now, lt: warningCutoff } });
    else if (status === "GREEN") clauses.push({ currentStageDepartment: { not: null }, completedAt: null, stageDeadline: { gte: warningCutoff } });
    else if (status === "COMPLETE") clauses.push({ completedAt: { not: null } });
    else { response.status(400).json({ error: "Invalid stageSlaStatus" }); return; }
  }
  const search = typeof request.query.search === "string" ? request.query.search.trim().slice(0, 120) : "";
  if (search) {
    const projectRows = await prisma.$queryRaw<Array<{ id: bigint }>>(Prisma.sql`SELECT "id" AS id FROM "RfqQuotation" WHERE LOWER(COALESCE("costingProfileSnapshotJson", '')) LIKE ${`%${search.toLowerCase()}%`}`);
    clauses.push({ OR: [
      { rfqCode: { contains: search } }, { customerName: { contains: search } }, { createdBy: { fullName: { contains: search } } },
      { id: { in: projectRows.map((row) => row.id) } },
    ] });
  }
  const dateFilter: Prisma.DateTimeFilter = {};
  if (request.query.startDate) {
    const start = parseIctDateBoundary(String(request.query.startDate), false);
    if (Number.isNaN(start.getTime())) { response.status(400).json({ error: "Invalid startDate" }); return; }
    dateFilter.gte = start;
  }
  if (request.query.endDate) {
    const end = parseIctDateBoundary(String(request.query.endDate), true);
    if (Number.isNaN(end.getTime())) { response.status(400).json({ error: "Invalid endDate" }); return; }
    dateFilter.lte = end;
  }
  if (dateFilter.gte || dateFilter.lte) clauses.push({ createdAt: dateFilter });
  const valueConditions: Prisma.Sql[] = [];
  if (request.query.minPrice !== undefined) {
    const min = Number(request.query.minPrice); if (!Number.isFinite(min) || min < 0) { response.status(400).json({ error: "Invalid minPrice" }); return; }
    valueConditions.push(Prisma.sql`"proposedPriceVnd" * "areaSqm" >= ${min}`);
  }
  if (request.query.maxPrice !== undefined) {
    const max = Number(request.query.maxPrice); if (!Number.isFinite(max) || max < 0) { response.status(400).json({ error: "Invalid maxPrice" }); return; }
    valueConditions.push(Prisma.sql`"proposedPriceVnd" * "areaSqm" <= ${max}`);
  }
  if (valueConditions.length) {
    const valueRows = await prisma.$queryRaw<Array<{ id: bigint }>>(Prisma.sql`SELECT "id" AS id FROM "RfqQuotation" WHERE ${Prisma.join(valueConditions, " AND ")}`);
    clauses.push({ id: { in: valueRows.map((row) => row.id) } });
  }
  if (request.query.salesUserId !== undefined) {
    const salesUserId = parseId(request.query.salesUserId);
    if (salesUserId === null) { response.status(400).json({ error: "Invalid salesUserId" }); return; }
    clauses.push({ createdByUserId: salesUserId });
  }
  if (request.query.largeOrPending === "true") {
    clauses.push({ OR: [
      { approvalStatus: { in: ["PENDING_SALES_MGR", "PENDING_PRICING_AND_EXEC", "PENDING_PRICING", "PENDING_EXEC"] } },
      { id: { in: legacyPendingPricingIds } },
    ] });
  }
  const where: Prisma.RfqQuotationWhereInput = clauses.length ? { AND: clauses } : {};
  const [total, quotations] = await Promise.all([
    prisma.rfqQuotation.count({ where }),
    prisma.rfqQuotation.findMany({
      where, orderBy: [{ [sortBy]: sortOrder }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize,
      select: { id: true, rfqCode: true, customerName: true, costingProfileSnapshotJson: true, costingProfileCode: true, productCategory: true, specType: true, woodFaceType: true,
        assignedManagerId: true,
        subFramePackage: true, areaSqm: true, proposedPriceVnd: true, salesMultiplier: true, approvalStatus: true, slaStatus: true, createdAt: true, quoteVersion: true, slaDeadline: true, estimateSlaDeadline: true,
        isLocked: true, lockedAt: true, lockedByUserId: true,
        currentStageDepartment: true, stageStartedAt: true, stageDeadline: true, completedAt: true, totalDurationMinutes: true, isPriority: true, dealStatus: true, lostReason: true,
        createdByUserId: true, createdBy: { select: { departmentCode: true, fullName: true } }, calculatedFactoryCost: true, rejectionReason: true,
        pricingApprovedAt: true, executiveApprovedAt: true,
        statusLogs: { where: { actionNote: { contains: "CUSTOM_SPEC_PENDING" } }, select: { id: true }, take: 1 } },
    }),
  ]);
  const now = new Date();
  const stageAwareQuotations = await Promise.all(quotations.map(async (quotation) => {
    const { costingProfileSnapshotJson, ...quotationRow } = quotation;
    const multiItemQuote = readMultiItemSnapshot(costingProfileSnapshotJson);
    const manualRequestItems = quotation.approvalStatus === "UNCONFIGURED" ? manualRequestItemsFromSnapshot(costingProfileSnapshotJson) : [];
    const baseTargetPriceVnd = quotation.approvalStatus === "UNCONFIGURED" ? undefined : baseTargetPriceFromSnapshot(costingProfileSnapshotJson)
      ?? (quotation.salesMultiplier > 0 ? quotation.proposedPriceVnd / quotation.salesMultiplier : undefined);
    return { ...quotationRow, baseTargetPriceVnd,
    ...(multiItemQuote ? {
      items: quoteItemsForRole(multiItemQuote.items, role),
      subtotalVnd: multiItemQuote.subtotalVnd,
      vatRate: multiItemQuote.vatRate,
      vatVnd: multiItemQuote.vatVnd,
      grandTotalVnd: multiItemQuote.grandTotalVnd,
    } : {}),
    ...(manualRequestItems.length ? { items: manualRequestItems } : {}),
    proposedPriceVnd: quotation.approvalStatus === "UNCONFIGURED" ? undefined : quotation.proposedPriceVnd,
    proposedTotalVnd: quotation.approvalStatus === "UNCONFIGURED" ? undefined : multiItemQuote?.grandTotalVnd ?? quotation.proposedPriceVnd * quotation.areaSqm,
    discountPercent: quotation.approvalStatus === "UNCONFIGURED" ? undefined : roundPercent((1 - quotation.salesMultiplier) * 100),
    discountAmountVnd: quotation.approvalStatus === "UNCONFIGURED" ? undefined : discountAmountVndForQuote({ baseTargetPriceVnd, proposedPriceVnd: quotation.proposedPriceVnd, areaSqm: quotation.areaSqm, multiItemQuote }),
    projectName: projectNameFromSnapshot(costingProfileSnapshotJson), customerType: customerTypeFromSnapshot(costingProfileSnapshotJson),
    masterVersions: await resolveMasterVersionBadges(costingProfileSnapshotJson, quotation.costingProfileCode),
    workflowStatus: quotation.currentStageDepartment === "TECHNICAL" && !quotation.completedAt && quotation.statusLogs.length > 0
      ? "CUSTOM_SPEC_PENDING" : quotation.approvalStatus,
    isCustomSpecPending: quotation.currentStageDepartment === "TECHNICAL" && !quotation.completedAt && quotation.statusLogs.length > 0,
    dealLossReason: quotation.dealStatus === "LOST" ? quotation.lostReason : null,
    stageSlaStatus: quotation.completedAt ? "COMPLETE" : quotation.stageDeadline ? getStageSlaStatus(quotation.stageDeadline, now) : "UNTRACKED",
    elapsedMinutes: quotation.completedAt ? quotation.totalDurationMinutes : durationMinutes(quotation.createdAt, now),
  }; }));
  response.json({ quotations: technicalDataMask(salesDataMask(stageAwareQuotations, role), role), pagination: { page, pageSize, limit: pageSize, total, pages: Math.ceil(total / pageSize) } });
});

router.post("/:id/stage/complete", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const role = request.auth!.role;
  const departmentByRole: Record<string, string> = { TECH_MANAGER: "TECHNICAL", PRICING_MANAGER: "PRICING" };
  const department = departmentByRole[role];
  if (!department) { response.status(403).json({ error: "Manager role required to complete a stage" }); return; }
  try {
    const approvalPolicy = await loadApprovalPolicy(prisma);
    const result = await prisma.$transaction(async (tx) => {
      const quote = await tx.rfqQuotation.findFirst({ where: { id }, include: { costBreakdown: true, createdBy: { select: { role: true, managerId: true } } } });
      if (!quote) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
      if (isClosedQuotationStatus(quote.approvalStatus, quote.dealStatus)) {
        throw Object.assign(new Error(closedQuotationReadOnlyMessage(quote.dealStatus ?? quote.approvalStatus)), { statusCode: 409 });
      }
      if (quote.completedAt) throw Object.assign(new Error("RFQ SLA is already complete"), { statusCode: 409 });
      if (quote.currentStageDepartment !== department) throw Object.assign(new Error("RFQ is not currently assigned to this department"), { statusCode: 409 });
      const now = new Date();
      const note = typeof request.body?.note === "string" ? request.body.note.trim() : "Stage completed";
      if (department === "TECHNICAL") {
        const hasBom = await tx.rfqBomItem.count({ where: { rfqQuotationId: id } });
        if (!hasBom || !quote.costBreakdown) throw Object.assign(new Error("Save a calculated BOM before completing the Technical stage"), { statusCode: 409 });
        await tx.rfqQuotation.update({ where: { id }, data: { approvalStatus: "PENDING_PRICING" } });
        return handoffStage(tx, id, "PRICING", now, request.auth!.userId, note || "Technical stage completed; sent to Pricing");
      }
      if (department === "PRICING") {
        const multiItemQuote = readMultiItemSnapshot(quote.costingProfileSnapshotJson);
        if (quote.productCategory === "MULTI_ITEM" && !multiItemQuote) {
          throw Object.assign(new Error("Multi-item RFQ snapshot is missing or invalid; approval cannot be recalculated"), { statusCode: 409 });
        }
        const directMaterialCostVnd = quote.costBreakdown?.totalDirectMaterialCostVnd ?? 0;
        const baseTargetPriceVnd = baseTargetPriceFromSnapshot(quote.costingProfileSnapshotJson)
          ?? calculateProposedPrice(directMaterialCostVnd, quote.costBreakdown?.costPriceRatio ?? DEFAULT_COST_PRICE_RATIO, 1);
        const ratio = quote.costBreakdown?.costPriceRatio ?? (baseTargetPriceVnd > 0 ? directMaterialCostVnd / baseTargetPriceVnd : Number.POSITIVE_INFINITY);
        const approvalValueVnd = multiItemQuote
          ? multiItemApprovalValueVnd(multiItemQuote) : quote.proposedPriceVnd * quote.areaSqm;
        await tx.rfqQuotation.update({ where: { id }, data: { pricingApprovedAt: now, pricingApprovedByUserId: request.auth!.userId } });
        const baseRoute = quote.approvalStatus === "PENDING_EXEC" ? "PENDING_EXEC"
          : resolveRfqApprovalStatus(1, quote.salesMultiplier, approvalPolicy);
        const route = applyPaymentApprovalRoute(baseRoute, salesTermsFromSnapshot(quote.costingProfileSnapshotJson));
        const salesRoute = await resolveSalesApprovalRoute(route, quote.createdByUserId, quote.createdBy.role, false, tx);
        await tx.rfqQuotation.update({ where: { id }, data: {
          approvalStatus: salesRoute.approvalStatus, assignedManagerId: salesRoute.assignedManagerId,
        } });
        const nextStep = salesRoute.nextApproverRole === "SALES_TEAM_LEAD" ? "Trưởng nhóm Kinh doanh"
          : salesRoute.nextApproverRole === "SALES_DIRECTOR" ? "Giám đốc Điều hành và Kinh doanh" : "Tổng Giám đốc";
        return handoffStage(tx, id, salesRoute.currentStageDepartment, now, request.auth!.userId,
          note || `Phòng Báo giá đã hoàn tất; chuyển tới ${nextStep} theo ngưỡng phê duyệt.`);
      }
      return finishRfqSla(tx, id, now, request.auth!.userId, note || `${department} stage completed`);
    });
    response.json(technicalDataMask({ success: true, quotation: result }, role));
  } catch (error) {
    const statusCode = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 409;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : "Stage could not be completed" });
  }
});

router.post("/:id/sla/fast-track", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["SALES_DIRECTOR", "SALES_TEAM_LEAD", "TECH_MANAGER", "PRICING_MANAGER", "EXECUTIVE"].includes(role)) { response.status(403).json({ error: "Manager role required" }); return; }
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const note = typeof request.body?.note === "string" ? request.body.note.trim().slice(0, 500) : "Priority follow-up requested";
  try {
    const quotation = await prisma.$transaction(async (tx) => {
      const salesScope = role === "SALES_TEAM_LEAD" ? salesTeamLeadQuotationScope(request.auth!.userId)
        : role === "SALES_DIRECTOR" ? salesDirectorQuotationScope() : {};
      const current = await tx.rfqQuotation.findFirst({ where: { id, ...salesScope }, select: { currentStageDepartment: true, completedAt: true, approvalStatus: true, dealStatus: true } });
      if (!current) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
      if (isClosedQuotationStatus(current.approvalStatus, current.dealStatus)) {
        throw Object.assign(new Error(closedQuotationReadOnlyMessage(current.dealStatus ?? current.approvalStatus)), { statusCode: 409 });
      }
      if (current.completedAt) throw Object.assign(new Error("Completed RFQ cannot be fast-tracked"), { statusCode: 409 });
      await tx.rfqStatusLog.create({ data: { rfqId: id, fromDepartment: current.currentStageDepartment, toDepartment: current.currentStageDepartment, entryTime: new Date(), exitTime: new Date(), durationMinutes: 0, actionType: "FAST_TRACK", actionNote: note, actionByUserId: request.auth!.userId } });
      return tx.rfqQuotation.update({ where: { id }, data: { isPriority: true, priorityAt: new Date(), priorityByUserId: request.auth!.userId } });
    });
    response.json({ success: true, notificationSent: false, message: "Đã đánh dấu ưu tiên nội bộ; hệ thống chưa có kênh gửi thông báo.", quotation });
  } catch (error) {
    const statusCode = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 409;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : "Fast-track failed" });
  }
});

router.post("/:id/sla/override", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["PRICING_MANAGER", "EXECUTIVE"].includes(role)) { response.status(403).json({ error: "Pricing manager or Executive role required" }); return; }
  const id = parseId(request.params.id);
  const reason = typeof request.body?.reason === "string" ? request.body.reason.trim().slice(0, 500) : "";
  if (id === null || !reason) { response.status(400).json({ error: "Valid RFQ id and override reason are required" }); return; }
  try {
    const quotation = await prisma.$transaction(async (tx) => {
      const current = await tx.rfqQuotation.findUnique({ where: { id } });
      if (!current) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
      if (isClosedQuotationStatus(current.approvalStatus, current.dealStatus)) {
        throw Object.assign(new Error(closedQuotationReadOnlyMessage(current.dealStatus ?? current.approvalStatus)), { statusCode: 409 });
      }
      if (current.completedAt || !["TECHNICAL", "PRICING"].includes(current.currentStageDepartment ?? "") || getStageSlaStatus(current.stageDeadline, new Date()) !== "RED") {
        throw Object.assign(new Error("Override is available only for overdue Technical or Pricing stages"), { statusCode: 409 });
      }
      await tx.rfqQuotation.update({ where: { id }, data: { approvalStatus: "APPROVED", rejectionReason: null } });
      return finishRfqSla(tx, id, new Date(), request.auth!.userId, reason, "EXECUTIVE_OVERRIDE");
    });
    response.json({ success: true, quotation });
  } catch (error) {
    const statusCode = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 409;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : "Override failed" });
  }
});

router.get("/:id/export-pdf", async (request: AuthenticatedRequest, response) => {
  const id = parseId(request.params.id);
  const role = request.auth!.role;
  if (id === null) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(role)) { response.status(403).json({ error: "Only Sales roles can export customer quotations" }); return; }
  const requestedCurrency = request.query.currency === undefined ? undefined : String(request.query.currency).toUpperCase();
  if (requestedCurrency !== undefined && !["VND", "USD", "AUD", "CAD"].includes(requestedCurrency)) {
    response.status(400).json({ error: "currency must be VND, USD, AUD, or CAD" }); return;
  }
  const scope: Prisma.RfqQuotationWhereInput = role === "SALES_STAFF"
    ? { id, createdByUserId: request.auth!.userId }
    : role === "SALES_TEAM_LEAD"
      ? { id, ...salesTeamLeadQuotationScope(request.auth!.userId) }
      : { id, ...salesDirectorQuotationScope() };
  const quotation = await prisma.rfqQuotation.findFirst({ where: scope, include: {
    createdBy: { select: { fullName: true } },
    costBreakdown: { select: { exchangeRateUsd: true } },
    costingProfile: { select: { bomJson: true } },
  } });
  if (!quotation) { response.status(404).json({ error: "RFQ not found" }); return; }
  if (!["AUTO_APPROVED", "APPROVED"].includes(quotation.approvalStatus)) {
    response.status(409).json({ error: "Báo giá chưa được duyệt; chỉ có thể xem bản nháp." });
    return;
  }
  try {
    const savedPresentation = quotationExportPresentationFromSnapshot(quotation.costingProfileSnapshotJson);
    const currency = (requestedCurrency ?? savedPresentation.currency) as QuotationExportPresentation["currency"];
    if ((currency === "AUD" || currency === "CAD") && currency !== savedPresentation.currency) {
      response.status(400).json({ error: `The saved ${currency} exchange rate is required to export in ${currency}` }); return;
    }
    const exchangeRateUsd = currency === "USD"
      ? (savedPresentation.currency === "USD" ? savedPresentation.exchangeRateVndPerUnit : null)
        ?? quotation.costBreakdown?.exchangeRateUsd
      : undefined;
    if (currency === "USD" && (typeof exchangeRateUsd !== "number" || !Number.isFinite(exchangeRateUsd) || exchangeRateUsd <= 0)) {
      response.status(409).json({ error: "The USD exchange rate is unavailable for this quotation; contact the Pricing team." }); return;
    }
    const multiItemQuote = readMultiItemSnapshot(quotation.costingProfileSnapshotJson);
    const salesTerms = salesTermsFromSnapshot(quotation.costingProfileSnapshotJson);
    const pdf = await generateQuotationPdf({
      rfqCode: quotation.rfqCode, createdAt: quotation.createdAt, customerName: quotation.customerName,
      salesOwner: quotation.createdBy.fullName, slaDeadline: quotation.slaDeadline,
      productCategory: quotation.productCategory, specType: quotation.specType, woodFaceType: quotation.woodFaceType,
      subFramePackage: quotation.subFramePackage, areaSqm: quotation.areaSqm, proposedPriceVnd: quotation.proposedPriceVnd,
      currency, exchangeRateUsd,
      exchangeRateVndPerUnit: currency === savedPresentation.currency ? savedPresentation.exchangeRateVndPerUnit ?? undefined : undefined,
      incoterm: savedPresentation.incoterm, destinationPort: savedPresentation.destinationPort,
      freightVnd: savedPresentation.freightVnd, insuranceVnd: savedPresentation.insuranceVnd,
      otherCifFeesVnd: savedPresentation.otherCifFeesVnd,
      projectName: projectNameFromSnapshot(quotation.costingProfileSnapshotJson),
      customerNotes: quotation.customerNotes ?? customerNotesFromSnapshot(quotation.costingProfileSnapshotJson),
      vatRate: multiItemQuote?.vatRate ?? vatRateFromSnapshot(quotation.costingProfileSnapshotJson),
      orderDiscountPercent: multiItemQuote?.orderDiscountPercent ?? 0,
      productCode: multiItemQuote ? undefined : catalogProductCodeFromProfileBom(quotation.costingProfile?.bomJson),
      items: multiItemQuote ? await exportItemsForCustomer(multiItemQuote.items, multiItemQuote.orderDiscountPercent) : undefined,
      legalTerms: legalTermsFromSnapshot(quotation.costingProfileSnapshotJson), quoteValidityDays: salesTerms.quoteValidityDays,
      approvalStatus: quotation.approvalStatus,
    });
    response.setHeader("Content-Type", "application/pdf");
    response.setHeader("Content-Disposition", `attachment; filename="${safePdfFilename(quotation.rfqCode)}"`);
    response.setHeader("Content-Length", pdf.length);
    response.send(pdf);
  } catch (error) {
    logger.error({ event: "CUSTOMER_QUOTATION_PDF_EXPORT_FAILED", rfqId: id.toString(), error });
    response.status(500).json({ error: "Unable to generate draft quotation PDF" });
  }
});

router.get("/:id/export-xlsx", async (request: AuthenticatedRequest, response) => {
  const id = parseId(request.params.id);
  const role = request.auth!.role;
  if (id === null) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(role)) { response.status(403).json({ error: "Only Sales roles can export customer quotations" }); return; }
  const requestedCurrency = request.query.currency === undefined ? undefined : String(request.query.currency).toUpperCase();
  if (requestedCurrency !== undefined && !["VND", "USD", "AUD", "CAD"].includes(requestedCurrency)) {
    response.status(400).json({ error: "currency must be VND, USD, AUD, or CAD" }); return;
  }
  const scope: Prisma.RfqQuotationWhereInput = role === "SALES_STAFF"
    ? { id, createdByUserId: request.auth!.userId }
    : role === "SALES_TEAM_LEAD"
      ? { id, ...salesTeamLeadQuotationScope(request.auth!.userId) }
      : { id, ...salesDirectorQuotationScope() };
  const quotation = await prisma.rfqQuotation.findFirst({
    where: scope, include: {
      createdBy: { select: { fullName: true } },
      costBreakdown: { select: { exchangeRateUsd: true } },
      costingProfile: { select: { bomJson: true } },
    },
  });
  if (!quotation) { response.status(404).json({ error: "RFQ not found" }); return; }
  if (!["AUTO_APPROVED", "APPROVED"].includes(quotation.approvalStatus)) {
    response.status(409).json({ error: "Báo giá chưa được duyệt; chỉ có thể xem bản nháp." });
    return;
  }
  try {
    const savedPresentation = quotationExportPresentationFromSnapshot(quotation.costingProfileSnapshotJson);
    const currency = (requestedCurrency ?? savedPresentation.currency) as QuotationExportPresentation["currency"];
    if ((currency === "AUD" || currency === "CAD") && currency !== savedPresentation.currency) {
      response.status(400).json({ error: `The saved ${currency} exchange rate is required to export in ${currency}` }); return;
    }
    const exchangeRateUsd = currency === "USD"
      ? (savedPresentation.currency === "USD" ? savedPresentation.exchangeRateVndPerUnit : null)
        ?? quotation.costBreakdown?.exchangeRateUsd
      : undefined;
    if (currency === "USD" && (typeof exchangeRateUsd !== "number" || !Number.isFinite(exchangeRateUsd) || exchangeRateUsd <= 0)) {
      response.status(409).json({ error: "The USD exchange rate is unavailable for this quotation; contact the Pricing team." }); return;
    }
    const multiItemQuote = readMultiItemSnapshot(quotation.costingProfileSnapshotJson);
    const salesTerms = salesTermsFromSnapshot(quotation.costingProfileSnapshotJson);
    const content = await generateCustomerQuotationSpreadsheet({
      rfqCode: quotation.rfqCode, createdAt: quotation.createdAt, customerName: quotation.customerName,
      salesOwner: quotation.createdBy.fullName, productCategory: quotation.productCategory,
      specType: quotation.specType, woodFaceType: quotation.woodFaceType,
      areaSqm: quotation.areaSqm, proposedPriceVnd: quotation.proposedPriceVnd, currency,
      exchangeRateUsd,
      exchangeRateVndPerUnit: currency === savedPresentation.currency ? savedPresentation.exchangeRateVndPerUnit ?? undefined : undefined,
      incoterm: savedPresentation.incoterm, destinationPort: savedPresentation.destinationPort,
      freightVnd: savedPresentation.freightVnd, insuranceVnd: savedPresentation.insuranceVnd,
      otherCifFeesVnd: savedPresentation.otherCifFeesVnd,
      vatRate: multiItemQuote?.vatRate ?? vatRateFromSnapshot(quotation.costingProfileSnapshotJson),
      orderDiscountPercent: multiItemQuote?.orderDiscountPercent ?? 0,
      productCode: multiItemQuote ? undefined : catalogProductCodeFromProfileBom(quotation.costingProfile?.bomJson),
      items: multiItemQuote ? await exportItemsForCustomer(multiItemQuote.items, multiItemQuote.orderDiscountPercent) : undefined,
      projectName: projectNameFromSnapshot(quotation.costingProfileSnapshotJson),
      customerNotes: quotation.customerNotes ?? customerNotesFromSnapshot(quotation.costingProfileSnapshotJson),
      legalTerms: legalTermsFromSnapshot(quotation.costingProfileSnapshotJson), quoteValidityDays: salesTerms.quoteValidityDays,
      approvalStatus: quotation.approvalStatus,
    });
    const filename = `${quotation.rfqCode.replace(/[^A-Za-z0-9._-]/g, "_")}.xlsx`;
    response.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    response.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    response.setHeader("Content-Length", content.length);
    response.send(content);
  } catch (error) {
    logger.error({ event: "CUSTOMER_QUOTATION_XLSX_EXPORT_FAILED", rfqId: id.toString(), error });
    response.status(500).json({ error: "Unable to generate customer quotation Excel" });
  }
});

const decideQuotation = async (request: AuthenticatedRequest, response: Response) => {
  const id = parseId(request.params.id);
  const decision = request.body?.decision;
  if (id === null || !["APPROVE", "REJECT"].includes(decision)) {
    response.status(400).json({ error: "Provide a valid RFQ id and decision (APPROVE or REJECT)" }); return;
  }
  const rejectionReason = typeof request.body?.reason === "string" ? request.body.reason.trim() : "";
  if (decision === "REJECT" && !rejectionReason) { response.status(400).json({ error: "A rejection reason is required" }); return; }
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.rfqQuotation.findUnique({ where: { id }, select: { approvalStatus: true, dealStatus: true, pricingApprovedAt: true, executiveApprovedAt: true,
        currentStageDepartment: true, completedAt: true, salesMultiplier: true, orderDiscountPercent: true, discountReason: true,
        rfqCode: true, proposedPriceVnd: true, calculatedFactoryCost: true, costingProfileSnapshotJson: true, quoteVersion: true,
        assignedManagerId: true, createdByUserId: true, createdBy: { select: { role: true, managerId: true } },
        costBreakdown: { select: { rfqQuotationId: true, totalFactoryCostVnd: true } } } });
      if (!current) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
      if (isClosedQuotationStatus(current.approvalStatus, current.dealStatus)) {
        throw Object.assign(new Error(closedQuotationReadOnlyMessage(current.dealStatus ?? current.approvalStatus)), { statusCode: 409 });
      }
      if (current.completedAt) throw Object.assign(new Error("RFQ SLA is already complete"), { statusCode: 409 });
      const role = request.auth!.role;
      const teamLeadReviewPending = role === "SALES_TEAM_LEAD" && current.currentStageDepartment === "SALES"
        && ["PENDING_SALES_MGR", "PENDING_EXEC"].includes(current.approvalStatus);
      if (isSalesApproverRole(role) && !teamLeadReviewPending
        && !canSalesManagerDecide(current.approvalStatus, current.currentStageDepartment)) {
        throw Object.assign(new Error("Sales approval is available only after the RFQ reaches the Sales stage"), { statusCode: 409 });
      }
      await assertApprovalAssignee(tx, role, current.approvalStatus as ApprovalStatus, request.auth!.userId,
        current.assignedManagerId, current.createdBy.managerId, current.currentStageDepartment);
      if (request.body?.discountChanges !== undefined) {
        if (role !== "SALES_DIRECTOR" || decision !== "APPROVE" || current.approvalStatus !== "PENDING_SALES_MGR") {
          throw Object.assign(new Error("Only the assigned Sales Director can adjust factors while approving at the Director stage"), { statusCode: 403 });
        }
        const changes = request.body.discountChanges;
        if (!isRecord(changes) || !Array.isArray(changes.items)) {
          throw Object.assign(new Error("discountChanges must include an order discount and item discounts"), { statusCode: 400 });
        }
        const snapshot = readMultiItemSnapshot(current.costingProfileSnapshotJson);
        if (!snapshot) throw Object.assign(new Error("Multi-item quotation snapshot is required to adjust discounts"), { statusCode: 409 });
        const orderDiscountPercent = changes.orderDiscountPercent;
        if (typeof orderDiscountPercent !== "number" || !Number.isFinite(orderDiscountPercent)
          || orderDiscountPercent >= 100 || changes.items.length !== snapshot.items.length) {
          throw Object.assign(new Error("Invalid order discount or item discount list"), { statusCode: 400 });
        }
        const discountById = new Map<string, number>();
        for (const change of changes.items) {
          if (!isRecord(change) || typeof change.id !== "string" || typeof change.lineDiscountPercent !== "number"
            || !Number.isFinite(change.lineDiscountPercent) || change.lineDiscountPercent >= 100
            || Math.abs(change.lineDiscountPercent - Math.round(change.lineDiscountPercent * 10) / 10) > 1e-7
            || discountById.has(change.id)) {
            throw Object.assign(new Error("Each item price adjustment must have a unique id and leave a positive quoted price, in 0.1% increments"), { statusCode: 400 });
          }
          discountById.set(change.id, change.lineDiscountPercent);
        }
        if (snapshot.items.some((item) => !discountById.has(item.id))) {
          throw Object.assign(new Error("Item discount list does not match the quotation"), { statusCode: 400 });
        }
        const items = snapshot.items.map((item) => {
          const lineDiscountPercent = discountById.get(item.id)!;
          const multiplier = 1 - lineDiscountPercent / 100;
          const quotedUnitPrice = Math.round(item.baseUnitPrice * multiplier);
          return { ...item, lineDiscountPercent, multiplier, quotedUnitPrice,
            subtotalAmountVnd: roundVND(quotedUnitPrice * item.quantity) };
        });
        const feesVnd = quotationFeesVnd(quotationExportPresentationFromSnapshot(current.costingProfileSnapshotJson));
        const totals = calculateMultiItemTotals(items, snapshot.vatRate, await loadApprovalPolicy(tx), orderDiscountPercent, feesVnd);
        const discountReason = typeof changes.discountReason === "string" ? changes.discountReason.trim().slice(0, 500)
          : current.discountReason ?? "";
        if (hasQuotationDiscount(items, orderDiscountPercent) && !discountReason) {
          throw Object.assign(new Error("A reason is required when any item or order price adjustment is requested"), { statusCode: 400 });
        }
        const previousSnapshot = readRfqSnapshot(current.costingProfileSnapshotJson);
        const metadata = isRecord(previousSnapshot.metadata) ? previousSnapshot.metadata : {};
        const nextMultiItemQuote = { ...snapshot, orderDiscountPercent: totals.orderDiscountPercent,
          orderDiscountAmountVnd: totals.orderDiscountAmountVnd, subtotalVnd: totals.subtotalVnd,
          vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd, items };
        const nextSnapshot = {
          ...previousSnapshot,
          metadata: { ...metadata, discountReason, multiItemQuote: nextMultiItemQuote,
            approvalDiscountEdit: { actorUserId: request.auth!.userId.toString(), editedAt: new Date().toISOString() } },
          multiItemQuote: nextMultiItemQuote,
          quotation: { ...(isRecord(previousSnapshot.quotation) ? previousSnapshot.quotation : {}),
            items, subtotalVnd: totals.subtotalVnd, vatRate: totals.vatRate, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd },
        };
        const previousDiscounts = { orderDiscountPercent: current.orderDiscountPercent,
          items: snapshot.items.map((item) => ({ id: item.id, lineDiscountPercent: item.lineDiscountPercent ?? roundPercent((1 - item.multiplier) * 100) })) };
        const nextVersion = incrementQuoteVersion(current.quoteVersion);
        const now = new Date();
        await ensureImmutableVersionSnapshot(tx, { quotationId: id, version: current.quoteVersion,
          changedByUserId: request.auth!.userId, changeNote: "Snapshot before Sales Director discount adjustment",
          snapshotJson: stringifyWithBigInt({ quotation: current, costingProfileSnapshotJson: current.costingProfileSnapshotJson }) });
        const saved = await tx.rfqQuotation.update({ where: { id }, data: {
          costingProfileSnapshotJson: stringifyWithBigInt(nextSnapshot), salesMultiplier: totals.effectiveSalesMultiplier,
          orderDiscountPercent, discountReason, proposedPriceVnd: totals.subtotalVnd, quoteVersion: nextVersion,
        } });
        if (current.costBreakdown) await tx.rfqCostBreakdown.update({ where: { rfqQuotationId: id }, data: {
          proposedPriceVnd: totals.subtotalVnd,
          grossMarginPercent: (1 - current.costBreakdown.totalFactoryCostVnd / Math.max(1, totals.subtotalVnd)) * 100,
        } });
        await tx.rfqDiscountAudit.create({ data: { quotationId: id, actorUserId: request.auth!.userId,
          actorRole: role, action: "SALES_MANAGER_ADJUSTED",
          discountsJson: stringifyWithBigInt({ before: previousDiscounts,
            after: { orderDiscountPercent, items: items.map((item) => ({ id: item.id, lineDiscountPercent: item.lineDiscountPercent })) } }),
          discountReason: discountReason || null } });
        await tx.rfqVersionHistory.create({ data: { quotationId: id, version: nextVersion,
          changedByUserId: request.auth!.userId, changeNote: "Sales Director adjusted quotation discounts",
          snapshotJson: stringifyWithBigInt({ ...nextSnapshot, quotation: saved }) } });
        if (totals.approvalStatus === "PENDING_EXEC") {
          const assignedManagerId = await resolveApprovalAssigneeId("PENDING_EXEC", current.createdByUserId);
          await tx.rfqQuotation.update({ where: { id }, data: { approvalStatus: "PENDING_EXEC", assignedManagerId } });
          await handoffStage(tx, id, "EXECUTIVE", now, request.auth!.userId,
            "Sales Director adjusted discounts; revised value requires Executive approval.");
          if (assignedManagerId) {
            await persistExecutiveApprovalFanout(
              tx,
              request.auth!.userId,
              { id, rfqCode: current.rfqCode },
              `director-adjustment-to-exec:${id}:${now.toISOString()}`,
              `Báo giá chờ TGĐ / Chủ tịch duyệt: ${current.rfqCode}`,
              "Giám đốc đã điều chỉnh hệ số kinh doanh; giá trị sau điều chỉnh chạm ngưỡng Tổng Giám đốc.",
            );
          }
          return tx.rfqQuotation.findUniqueOrThrow({ where: { id }, select: { id: true, rfqCode: true, approvalStatus: true,
            rejectionReason: true, quoteVersion: true, salesMultiplier: true, orderDiscountPercent: true } });
        }
      }
      if (teamLeadReviewPending && role === "SALES_TEAM_LEAD") {
        if (decision === "REJECT") {
          const changed = await tx.rfqQuotation.updateMany({
            where: { id, approvalStatus: current.approvalStatus, currentStageDepartment: "SALES", assignedManagerId: request.auth!.userId },
            data: { approvalStatus: "REJECTED", rejectionReason: rejectionReason },
          });
          if (!changed.count) throw Object.assign(new Error("RFQ approval state changed; reload before deciding"), { statusCode: 409 });
          const now = new Date();
          await finishRfqSla(tx, id, now, request.auth!.userId, `Team Lead returned for revision: ${rejectionReason}`, "REJECTED");
          await persistDirectRfqNotification(
            tx,
            current.createdByUserId,
            request.auth!.userId,
            { id, rfqCode: current.rfqCode },
            `team-lead-return:${id}:${now.toISOString()}`,
            "Trưởng nhóm yêu cầu chỉnh sửa báo giá",
            `${rejectionReason}`,
            "REVISION",
            true,
          );
          return tx.rfqQuotation.findUniqueOrThrow({ where: { id }, select: { id: true, rfqCode: true, approvalStatus: true, rejectionReason: true } });
        }
        const salesRoute = await resolveSalesApprovalRoute(current.approvalStatus, current.createdByUserId,
          current.createdBy.role, true, tx);
        const changed = await tx.rfqQuotation.updateMany({
          where: { id, approvalStatus: current.approvalStatus, currentStageDepartment: "SALES", assignedManagerId: request.auth!.userId },
          data: { approvalStatus: salesRoute.approvalStatus, assignedManagerId: salesRoute.assignedManagerId },
        });
        if (!changed.count) throw Object.assign(new Error("RFQ approval state changed; reload before deciding"), { statusCode: 409 });
        const now = new Date();
        const nextStep = salesRoute.nextApproverRole === "SALES_DIRECTOR" ? "Giám đốc Điều hành và Kinh doanh" : "Tổng Giám đốc";
        await handoffStage(tx, id, salesRoute.currentStageDepartment, now, request.auth!.userId,
          `Trưởng nhóm đã duyệt; chuyển tiếp tới ${nextStep}.`);
        await tx.rfqStatusLog.create({ data: { rfqId: id, fromDepartment: "SALES", toDepartment: salesRoute.currentStageDepartment,
          entryTime: now, exitTime: now, durationMinutes: 0, actionType: "SALES_TEAM_LEAD_APPROVED",
          actionNote: `Team Lead approved; handed off to ${nextStep}`, actionByUserId: request.auth!.userId } });
        if (salesRoute.approvalStatus === "PENDING_EXEC") {
          await persistExecutiveApprovalFanout(
            tx,
            request.auth!.userId,
            { id, rfqCode: current.rfqCode },
            `team-lead-approved:${id}:stage:EXECUTIVE`,
            `Báo giá chờ TGĐ / Chủ tịch duyệt: ${current.rfqCode}`,
            `Trưởng nhóm đã duyệt báo giá ${current.rfqCode}; giá thấp hơn giá cơ sở nên cần Tổng Giám đốc / Chủ tịch duyệt.`,
          );
        } else if (salesRoute.assignedManagerId) {
          await persistDirectRfqNotification(
            tx,
            salesRoute.assignedManagerId,
            request.auth!.userId,
            { id, rfqCode: current.rfqCode },
            `team-lead-approved:${id}:stage:${salesRoute.currentStageDepartment}`,
            `Báo giá chờ ${nextStep} duyệt: ${current.rfqCode}`,
            `Trưởng nhóm đã duyệt báo giá và chuyển đến ${nextStep}.`,
            "APPROVAL",
            true,
          );
        }
        return tx.rfqQuotation.findUniqueOrThrow({ where: { id }, select: { id: true, rfqCode: true, approvalStatus: true,
          rejectionReason: true, currentStageDepartment: true, assignedManagerId: true } });
      }
      if (current.approvalStatus === "PENDING_EXEC" && role === "EXECUTIVE") {
        const now = new Date();
        if (current.currentStageDepartment !== "EXECUTIVE") {
          await handoffStage(tx, id, "EXECUTIVE", now, request.auth!.userId,
            "RFQ đang PENDING_EXEC; đồng bộ công đoạn sang Executive trước khi ra quyết định.");
        }
        const changed = await tx.rfqQuotation.updateMany({ where: { id, approvalStatus: "PENDING_EXEC" }, data: { approvalStatus: decision === "APPROVE" ? "APPROVED" : "REJECTED", dealStatus: decision === "APPROVE" ? "PENDING" : undefined, rejectionReason: decision === "REJECT" ? rejectionReason : null, executiveApprovedAt: decision === "APPROVE" ? now : undefined, executiveApprovedByUserId: decision === "APPROVE" ? request.auth!.userId : undefined } });
        if (!changed.count) throw Object.assign(new Error("RFQ approval state changed; reload before deciding"), { statusCode: 409 });
        await finishRfqSla(tx, id, now, request.auth!.userId, decision === "REJECT" ? `Rejected: ${rejectionReason}` : "Executive approved Pricing exception", decision === "REJECT" ? "REJECTED" : "COMPLETED");
        await persistDirectRfqNotification(
          tx,
          current.createdByUserId,
          request.auth!.userId,
          { id, rfqCode: current.rfqCode },
          `executive-${decision === "APPROVE" ? "approved" : "rejected"}:${id}:${now.toISOString()}`,
          decision === "APPROVE" ? `Tổng Giám đốc đã duyệt: ${current.rfqCode}` : `Báo giá ${current.rfqCode} bị Tổng Giám đốc trả lại`,
          decision === "APPROVE" ? "Báo giá đã được duyệt và có hiệu lực." : `Lý do: ${rejectionReason}`,
          decision === "APPROVE" ? "APPROVAL" : "REVISION",
          true,
        );
        if (decision === "APPROVE") await tx.rfqStatusLog.create({ data: { rfqId: id, entryTime: now, exitTime: now, durationMinutes: 0, actionType: "RFQ_APPROVED", actionNote: `Executive approved exception; guaranteed sales multiplier ×${current.salesMultiplier.toFixed(2)} at ${now.toISOString()}`, actionByUserId: request.auth!.userId } });
        return tx.rfqQuotation.findUniqueOrThrow({ where: { id }, select: { id: true, rfqCode: true, approvalStatus: true, rejectionReason: true, completedAt: true, executiveApprovedAt: true, salesMultiplier: true } });
      }
      if (current.approvalStatus === "PENDING_SALES_MGR" && isSalesApproverRole(role)) {
        const changed = await tx.rfqQuotation.updateMany({ where: { id, approvalStatus: "PENDING_SALES_MGR" }, data: { approvalStatus: decision === "APPROVE" ? "APPROVED" : "REJECTED", dealStatus: decision === "APPROVE" ? "PENDING" : undefined, rejectionReason: decision === "REJECT" ? rejectionReason : null } });
        if (!changed.count) throw Object.assign(new Error("RFQ approval state changed; reload before deciding"), { statusCode: 409 });
        const now = new Date();
        if (decision === "REJECT") await finishRfqSla(tx, id, now, request.auth!.userId, `Rejected: ${rejectionReason}`, "REJECTED");
        else if (current.currentStageDepartment === "SALES") {
          await finishRfqSla(tx, id, now, request.auth!.userId, "Sales Director approved");
          await tx.rfqStatusLog.create({ data: { rfqId: id, entryTime: now, exitTime: now, durationMinutes: 0, actionType: "RFQ_APPROVED", actionNote: "Sales Director approved", actionByUserId: request.auth!.userId } });
        }
        else await tx.rfqStatusLog.create({ data: { rfqId: id, fromDepartment: current.currentStageDepartment, toDepartment: current.currentStageDepartment, entryTime: now, exitTime: now, durationMinutes: 0, actionType: "SALES_MANAGER_APPROVED", actionNote: "Approval recorded; stage processing continues", actionByUserId: request.auth!.userId } });
        await persistDirectRfqNotification(
          tx,
          current.createdByUserId,
          request.auth!.userId,
          { id, rfqCode: current.rfqCode },
          `director-${decision === "APPROVE" ? "approved" : "rejected"}:${id}:${now.toISOString()}`,
          decision === "APPROVE" ? `Giám đốc đã duyệt: ${current.rfqCode}` : `Báo giá ${current.rfqCode} bị trả lại`,
          decision === "APPROVE" ? "Báo giá đã được Giám đốc duyệt." : `Lý do: ${rejectionReason}`,
          decision === "APPROVE" ? "APPROVAL" : "REVISION",
          true,
        );
        return tx.rfqQuotation.findUniqueOrThrow({ where: { id }, select: { id: true, rfqCode: true, approvalStatus: true, rejectionReason: true } });
      }
      if (current.approvalStatus !== "PENDING_PRICING_AND_EXEC" || !["PRICING_MANAGER", "EXECUTIVE"].includes(role)) {
        throw Object.assign(new Error("This role cannot decide the current RFQ approval stage"), { statusCode: 403 });
      }
      const expectedDepartment = role === "PRICING_MANAGER" ? "PRICING" : "EXECUTIVE";
      if (decision === "APPROVE" && current.currentStageDepartment !== expectedDepartment) throw Object.assign(new Error(`RFQ must reach ${expectedDepartment} before approval`), { statusCode: 409 });
      if (decision === "REJECT") {
        const changed = await tx.rfqQuotation.updateMany({ where: { id, approvalStatus: "PENDING_PRICING_AND_EXEC" }, data: { approvalStatus: "REJECTED", rejectionReason } });
        if (!changed.count) throw Object.assign(new Error("RFQ approval state changed; reload before deciding"), { statusCode: 409 });
        await finishRfqSla(tx, id, new Date(), request.auth!.userId, `Rejected: ${rejectionReason}`, "REJECTED");
        return tx.rfqQuotation.findUniqueOrThrow({ where: { id }, select: { id: true, rfqCode: true, approvalStatus: true, rejectionReason: true } });
      }
      const alreadyApproved = role === "PRICING_MANAGER" ? current.pricingApprovedAt : current.executiveApprovedAt;
      if (alreadyApproved) throw Object.assign(new Error("This approver has already approved the RFQ"), { statusCode: 409 });
      const data = role === "PRICING_MANAGER"
        ? { pricingApprovedByUserId: request.auth!.userId, pricingApprovedAt: new Date() }
        : { executiveApprovedByUserId: request.auth!.userId, executiveApprovedAt: new Date() };
      const changed = await tx.rfqQuotation.updateMany({
        where: { id, approvalStatus: "PENDING_PRICING_AND_EXEC", ...(role === "PRICING_MANAGER" ? { pricingApprovedAt: null } : { executiveApprovedAt: null }) }, data,
      });
      if (!changed.count) throw Object.assign(new Error("RFQ approval state changed; reload before deciding"), { statusCode: 409 });
      const after = await tx.rfqQuotation.findUniqueOrThrow({ where: { id }, select: { pricingApprovedAt: true, executiveApprovedAt: true } });
      if (after.pricingApprovedAt && after.executiveApprovedAt) {
        await tx.rfqQuotation.updateMany({ where: { id, approvalStatus: "PENDING_PRICING_AND_EXEC" }, data: { approvalStatus: "APPROVED", dealStatus: "PENDING" } });
        await finishRfqSla(tx, id, new Date(), request.auth!.userId, "Pricing and Executive approvals completed");
        const now = new Date();
        await tx.rfqStatusLog.create({ data: { rfqId: id, entryTime: now, exitTime: now, durationMinutes: 0, actionType: "RFQ_APPROVED", actionNote: "Pricing and Executive approvals completed", actionByUserId: request.auth!.userId } });
      } else if (role === "PRICING_MANAGER" && current.currentStageDepartment === "PRICING") {
        await handoffStage(tx, id, "EXECUTIVE", new Date(), request.auth!.userId, "Pricing approved; awaiting Executive approval");
      }
      return tx.rfqQuotation.findUniqueOrThrow({ where: { id }, select: { id: true, rfqCode: true, approvalStatus: true, pricingApprovedAt: true, executiveApprovedAt: true } });
    });
    response.json(updated);
  } catch (error) {
    const statusCode = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 409;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : "RFQ approval state could not be updated" });
  }
};
router.post("/:id/approve", idempotencyKey(), decideQuotation);
router.post("/:id/decision", idempotencyKey(), decideQuotation);

router.post("/:id/deal", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  const id = parseId(request.params.id);
  const status = request.body?.status;
  const reason = typeof request.body?.reason === "string" ? request.body.reason.trim() : "";
  if (id === null || !["PENDING", "WIN", "LOST"].includes(status)) {
    response.status(400).json({ error: "Cần mã báo giá hợp lệ và trạng thái PENDING, WIN hoặc LOST" }); return;
  }
  if (!["SALES_STAFF", "SALES_TEAM_LEAD"].includes(request.auth!.role)) {
    response.status(403).json({ error: "Chỉ Nhân viên hoặc Trưởng nhóm tạo báo giá mới được cập nhật kết quả deal" }); return;
  }
  if (status === "LOST" && !reason) { response.status(400).json({ error: "Cần nhập lý do rớt thầu" }); return; }
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.rfqQuotation.findUnique({ where: { id }, select: { approvalStatus: true, dealStatus: true, createdByUserId: true, createdBy: { select: { departmentCode: true } } } });
      if (!current || current.createdBy.departmentCode !== "SALES"
        || !canModifyOwnQuotation(request.auth!.role, request.auth!.userId, current.createdByUserId)) {
        throw Object.assign(new Error("Không tìm thấy RFQ"), { statusCode: 404 });
      }
      if (isClosedQuotationStatus(current.approvalStatus, current.dealStatus)) {
        throw Object.assign(new Error(closedQuotationReadOnlyMessage(current.dealStatus ?? current.approvalStatus)), { statusCode: 409 });
      }
      if (!["APPROVED", "AUTO_APPROVED"].includes(current.approvalStatus)) {
        throw Object.assign(new Error("Chỉ RFQ đã được duyệt mới được chốt kết quả"), { statusCode: 409 });
      }
      const now = new Date();
      const changed = await tx.rfqQuotation.updateMany({
        where: { id, approvalStatus: current.approvalStatus, dealStatus: current.dealStatus },
        data: { dealStatus: status, lostReason: status === "LOST" ? reason.slice(0, 500) : null },
      });
      if (!changed.count) throw Object.assign(new Error("RFQ vừa được cập nhật; tải lại trước khi thao tác"), { statusCode: 409 });
      await tx.rfqStatusLog.create({ data: {
        rfqId: id, entryTime: now, exitTime: now, durationMinutes: 0, actionType: "DEAL_STATUS_CHANGED",
        actionNote: `${current.dealStatus ?? "PENDING"} -> ${status}${status === "LOST" ? `: ${reason.slice(0, 500)}` : ""}`,
        actionByUserId: request.auth!.userId,
      } });
      if (status === "WIN" || status === "LOST") {
        await finishRfqSla(tx, id, now, request.auth!.userId,
          status === "LOST" ? reason : "Đã chốt hợp đồng", status === "WIN" ? "DEAL_WON" : "DEAL_LOST");
      }
      return tx.rfqQuotation.findUniqueOrThrow({ where: { id }, select: { id: true, rfqCode: true, approvalStatus: true, dealStatus: true, lostReason: true } });
    });
    response.json({ success: true, quotation: updated });
  } catch (error) {
    const statusCode = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 409;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : "Không cập nhật được kết quả deal" });
  }
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function dbBomToEngine(item: {
  componentCode: string | null; componentName: string; costCategory: string;
  thicknessMm: number | null; yieldFactor: number; netVolumeM3: number | null;
  grossVolumeM3: number | null; chemicalTreatment: string | null; glueType: string | null; glueNormKgM2: number | null;
  paintType: string | null; paintAreaM2: number | null; unitCostVnd: number; totalCostVnd: number;
}): CostingBomComponent {
  return {
    componentCode: item.componentCode ?? undefined,
    componentName: item.componentName,
    costCategory: item.costCategory as CostingBomComponent["costCategory"],
    thicknessMm: item.thicknessMm ?? undefined,
    yieldFactor: item.yieldFactor,
    netVolumeM3: item.netVolumeM3 ?? undefined,
    grossVolumeM3: item.grossVolumeM3 ?? undefined,
    chemicalTreatment: item.chemicalTreatment ?? undefined,
    glueType: item.glueType ?? undefined,
    glueNormKgM2: item.glueNormKgM2 ?? undefined,
    paintType: item.paintType ?? undefined,
    paintAreaM2: item.paintAreaM2 ?? undefined,
    unitCostVnd: item.unitCostVnd,
    totalCostVnd: item.totalCostVnd,
  };
}

type CustomSpecRequest = {
  productCategory: string;
  productProfileCode?: string;
  profileVersion?: string;
  structureType: string;
  woodSpecies: string;
  coreMaterial?: string;
  finishType: string;
  dimensions: ProductDimensions;
  quantity: number;
  salesMultiplier: number;
  useMasterOverrides: boolean;
};

function readCustomSpecRequest(body: Record<string, unknown>): CustomSpecRequest {
  const productCategory = typeof body.productCategory === "string" ? body.productCategory.trim().toUpperCase() : "";
  const productProfileCode = typeof body.productProfileCode === "string" ? body.productProfileCode.trim() : undefined;
  const profileVersion = typeof body.profileVersion === "string" ? body.profileVersion.trim() : undefined;
  const structureType = typeof body.structureType === "string" ? body.structureType.trim().toUpperCase() : "";
  const woodSpecies = typeof body.woodSpecies === "string" ? body.woodSpecies.trim().toUpperCase() : "";
  const coreMaterial = typeof body.coreMaterial === "string" ? body.coreMaterial.trim() : undefined;
  const finishType = typeof body.finishType === "string" ? body.finishType.trim() : "";
  const dimensions = readProductDimensions(body, typeof body.areaSqm === "number" ? body.areaSqm : 0);
  const quantity = body.quantity === undefined ? body.areaSqm : body.quantity;
  const salesMultiplier = body.salesMultiplier === undefined ? 1 : body.salesMultiplier;
  if (!productCategory || !structureType || !woodSpecies || !dimensions
    || typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0
    || typeof salesMultiplier !== "number" || !Number.isFinite(salesMultiplier) || salesMultiplier <= 0) {
    throw new TypeError("A product group, structure, wood type, dimensions, quantity and positive sales multiplier are required for custom specs");
  }
  return { productCategory, productProfileCode, profileVersion, structureType, woodSpecies, coreMaterial, finishType, dimensions, quantity, salesMultiplier, useMasterOverrides: body.useMasterOverrides === true };
}

function costingDataUnavailable(message: string, status: "UNCONFIGURED" | "AMBIGUOUS_PROFILE" = "UNCONFIGURED") {
  return Object.assign(new Error(message), { statusCode: 422, code: "COSTING_DATA_UNAVAILABLE", status });
}

function hasUsableCostingProfile(profile: Pick<Prisma.ProductCostingProfileGetPayload<object>,
  "status" | "isActive" | "baselineUnitPriceVnd" | "baselineUnitPriceUsd" | "baselineCostVnd" | "baselineCostUsd" | "sourceExchangeRate" | "unit">) {
  const hasPrice = (profile.baselineUnitPriceVnd !== null && profile.baselineUnitPriceVnd > 0)
    || (profile.baselineUnitPriceUsd !== null && profile.baselineUnitPriceUsd > 0 && profile.sourceExchangeRate !== null && profile.sourceExchangeRate > 0);
  const hasCost = (profile.baselineCostVnd !== null && profile.baselineCostVnd > 0)
    || (profile.baselineCostUsd !== null && profile.baselineCostUsd > 0 && profile.sourceExchangeRate !== null && profile.sourceExchangeRate > 0);
  return profile.status === "ACTIVE" && profile.isActive && hasPrice && hasCost && Boolean(profile.unit?.trim());
}

function profileWoodSpecies(profile: Prisma.ProductCostingProfileGetPayload<object>) {
  return resolveProfileWoodSpecies(profile);
}

function profileStructure(profile: Prisma.ProductCostingProfileGetPayload<object>) {
  return resolveProfileBoardStructure(profile);
}

function profileCoreMaterialFromBomJson(bomJson: string) {
  return profileCoreMaterialFromBom(bomJson);
}

function profileCatalogProductCode(profile: Prisma.ProductCostingProfileGetPayload<object>): string | null {
  try {
    const bom = JSON.parse(profile.bomJson) as { catalogProductCode?: unknown };
    return typeof bom.catalogProductCode === "string" && bom.catalogProductCode.trim()
      ? bom.catalogProductCode.trim()
      : null;
  } catch {
    return null;
  }
}

function customSpecProfileMatch(profile: Prisma.ProductCostingProfileGetPayload<object>, input: CustomSpecRequest) {
  const sameDimensions = profile.thicknessMm === input.dimensions.thicknessMm
    && profile.widthMm === input.dimensions.widthMm && profile.lengthMm === input.dimensions.lengthMm;
  const sameSelections = profileStructure(profile) === input.structureType
    && profileWoodSpecies(profile) === input.woodSpecies
    && (!input.coreMaterial || normalizeProfileAttribute(profileCoreMaterialFromBomJson(profile.bomJson)) === normalizeProfileAttribute(input.coreMaterial))
    && normalizedFinishType(profile.finishType) === normalizedFinishType(input.finishType);
  const integerDimensions = [input.dimensions.thicknessMm, input.dimensions.widthMm, input.dimensions.lengthMm].every(Number.isInteger);
  return { isExact: sameDimensions && sameSelections && integerDimensions };
}

async function findExactCustomSpecProfile(input: CustomSpecRequest) {
  const profiles = await prisma.productCostingProfile.findMany({
    where: { productCategory: input.productCategory, status: "ACTIVE", isActive: true },
    orderBy: [{ productName: "asc" }, { profileCode: "asc" }, { sourceRow: "asc" }],
  });
  const candidates = profiles.filter((profile) => {
    const saleable = profile.productCategory === "CLT" ? /^W\d/i.test(profile.productName.trim()) : !/vật tư thi công/i.test(profile.productName);
    return saleable && hasUsableCostingProfile(profile);
  });
  const referenceCandidates = input.productProfileCode
    ? candidates.filter((profile) => profile.profileCode === input.productProfileCode
      && (!input.profileVersion || profile.profileVersion === input.profileVersion))
    : [];
  if (referenceCandidates.length > 1) return { status: "AMBIGUOUS_PROFILE" as const };
  const referenceProfile = referenceCandidates[0] ?? null;
  if (input.productProfileCode && !referenceProfile) return null;
  const sameProductFamily = candidates.filter((profile) => referenceProfile
    ? sameProductProfileFamily(referenceProfile, profile)
    : profileStructure(profile) === input.structureType
      && profileWoodSpecies(profile) === input.woodSpecies
      && (!input.coreMaterial || normalizeProfileAttribute(profileCoreMaterialFromBomJson(profile.bomJson)) === normalizeProfileAttribute(input.coreMaterial)));
  const preferredCandidates = profilesForFinishing(sameProductFamily, input.finishType === "UNFINISHED" ? "UNFINISHED" : "FINISHED");
  if (!preferredCandidates.length) return null;
  const exactCandidates = preferredCandidates.filter((candidate) => customSpecProfileMatch(candidate, input).isExact);
  if (exactCandidates.length > 1) return { status: "AMBIGUOUS_PROFILE" as const };
  if (!exactCandidates.length) return null;
  const profile = exactCandidates[0];
  const guardrailProfiles = preferredCandidates.filter((candidate) => candidate.finishType === profile.finishType);
  const dimensionGuardrails = deriveDimensionGuardrails(guardrailProfiles);
  const feasibility = assessProductFeasibility({
    productCategory: input.productCategory,
    dimensions: input.dimensions,
    woodSpecies: input.woodSpecies,
    structureType: input.structureType,
    coreMaterial: input.coreMaterial,
    finishType: input.finishType,
    profiles: profiles.map((candidate) => ({ ...candidate, coreMaterial: profileCoreMaterialFromBomJson(candidate.bomJson) })),
  });
  return { profile, ...customSpecProfileMatch(profile, input), dimensionGuardrails,
    isWithinStandardRange: isWithinDimensionGuardrails(input.dimensions, dimensionGuardrails), feasibility };
}

async function calculateCustomSpec(body: Record<string, unknown>, response: Response, role: NonNullable<AuthenticatedRequest["auth"]>["role"], approvalPolicy: ApprovalPolicy) {
  const input = readCustomSpecRequest(body);
  const match = await findExactCustomSpecProfile(input);
  if (match?.status === "AMBIGUOUS_PROFILE") {
    response.status(422).json({ success: false, isCalculated: false, status: "AMBIGUOUS_PROFILE",
      message: "Tìm thấy nhiều hồ sơ giá khớp chính xác. Vui lòng chọn mã hồ sơ và phiên bản cụ thể." });
    return;
  }
  if (!match) {
    logger.warn({ event: "QUOTE_CONFIG_FALLBACK", profileId: null, filters: input, filtersMissed: ["no configured profile in selected product group"] });
    response.json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Sản phẩm chưa được cấu hình giá sản xuất. P. Kỹ thuật và P. Báo giá cần hoàn tất cấu hình trước." });
    return;
  }
  const profileUnit = match.profile.unit?.trim();
  if (!profileUnit) {
    response.json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Hồ sơ chưa có đơn vị tính hợp lệ. Vui lòng liên hệ P. Báo giá và P. Kỹ thuật." });
    return;
  }
  const [rateSetting, ratioSetting] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } }),
  ]);
  const masterRatio = ratioSetting?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
  const quote = calculateCostingProfileQuote({
    baselineUnitPriceUsd: match.profile.baselineUnitPriceUsd, baselineUnitPriceVnd: match.profile.baselineUnitPriceVnd,
    baselineCostVnd: match.profile.baselineCostVnd, baselineCostUsd: match.profile.baselineCostUsd,
    sourceExchangeRate: match.profile.sourceExchangeRate, baselineCostPriceRatio: match.profile.baselineCostPriceRatio,
    salesMultiplier: input.salesMultiplier, useMasterOverrides: input.useMasterOverrides,
    masterExchangeRate: rateSetting?.numberValue ?? 26_100, masterCostPriceRatio: masterRatio,
  });
  const baseQuote = calculateCostingProfileQuote({
    baselineUnitPriceUsd: match.profile.baselineUnitPriceUsd, baselineUnitPriceVnd: match.profile.baselineUnitPriceVnd,
    baselineCostVnd: match.profile.baselineCostVnd, baselineCostUsd: match.profile.baselineCostUsd,
    sourceExchangeRate: match.profile.sourceExchangeRate, baselineCostPriceRatio: match.profile.baselineCostPriceRatio,
    salesMultiplier: 1, useMasterOverrides: input.useMasterOverrides,
    masterExchangeRate: rateSetting?.numberValue ?? 26_100, masterCostPriceRatio: masterRatio,
  });
  if (!quote.isCalculated || quote.costBasisVnd === null || !Number.isFinite(quote.costBasisVnd) || quote.costBasisVnd <= 0) {
    logger.warn({ event: "QUOTE_CONFIG_FALLBACK", profileId: match.profile.id, profileCode: match.profile.profileCode,
      filtersMissed: { hasUsablePrice: quote.isCalculated, hasUsableCost: quote.isCalculated && quote.costBasisVnd !== null && quote.costBasisVnd > 0 } });
    response.json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Hồ sơ khớp chính xác chưa có đủ giá và giá vốn. P. Báo giá cần hoàn thiện dữ liệu." });
    return;
  }
  const isPending = !match.isExact;
  const outsideStandardRange = !match.isWithinStandardRange;
  response.json(salesDataMask({
    success: true, isCalculated: true, status: isPending ? "CUSTOM_SPEC_PENDING" : "CALCULATED",
    estimateSlaDeadline: estimateSlaDeadlineFrom(new Date()).toISOString(),
    isProvisional: isPending, proposedPriceVnd: quote.unitPriceVnd, totalOrderValueVnd: quote.unitPriceVnd * input.quantity,
    dimensionGuardrails: match.dimensionGuardrails,
    isWithinStandardRange: match.isWithinStandardRange,
    feasibility: match.feasibility,
    wastageAdjustmentApplied: false,
    baseTargetPriceVnd: baseQuote.isCalculated ? baseQuote.unitPriceVnd : quote.unitPriceVnd,
    approvalLevelPreview: approvalLevelPreview(input.salesMultiplier, masterRatio, quote.unitPriceVnd * input.quantity, approvalPolicy),
    approvalReasonPreview: approvalReasonPreview(input.salesMultiplier, masterRatio, quote.unitPriceVnd * input.quantity, approvalPolicy, role),
    baselineCostPriceRatio: masterRatio,
    salesMultiplier: input.salesMultiplier, quantityUnit: profileUnit,
    productProfile: { profileCode: match.profile.profileCode, profileVersion: match.profile.profileVersion, productCategory: match.profile.productCategory,
      productName: resolveProfileDisplayName(match.profile), unit: match.profile.unit },
    ...(isPending ? { message: outsideStandardRange
      ? "⚠️ Quy cách khớp chính xác hồ sơ giá nhưng nằm ngoài dải tiêu chuẩn; cần P. Kỹ thuật thẩm định BOM."
      : "Quy cách khớp chính xác hồ sơ giá; P. Kỹ thuật cần xác nhận BOM trước khi chốt." } : {}),
  }, role));
}

async function calculateFromDatabaseProfile(body: Record<string, unknown>, response: Response, role: NonNullable<AuthenticatedRequest["auth"]>["role"], approvalPolicy: ApprovalPolicy) {
  const profileCode = typeof body.productProfileCode === "string" ? body.productProfileCode : "";
  const requestedProfileVersion = typeof body.profileVersion === "string" ? body.profileVersion.trim() : "";
  const quantity = typeof body.quantity === "number" ? body.quantity : body.areaSqm;
  const multiplier = body.salesMultiplier === undefined ? 1 : body.salesMultiplier;
  if (!profileCode || typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0
    || typeof multiplier !== "number" || !Number.isFinite(multiplier) || multiplier <= 0) {
    response.status(400).json({ success: false, error: "productProfileCode, quantity and salesMultiplier are required" }); return;
  }
  const candidates = await prisma.productCostingProfile.findMany({
    where: { profileCode, status: "ACTIVE", isActive: true },
  });
  if (!candidates.length) { response.status(404).json({ success: false, error: "Product costing profile not found" }); return; }
  const usableCandidates = candidates.filter((candidate) => hasUsableCostingProfile(candidate)
    && (!requestedProfileVersion || candidate.profileVersion === requestedProfileVersion));
  if (usableCandidates.length > 1) {
    response.status(422).json({ success: false, isCalculated: false, status: "AMBIGUOUS_PROFILE",
      message: "Mã hồ sơ khớp nhiều phiên bản. Vui lòng chọn phiên bản cụ thể." });
    return;
  }
  const profile = usableCandidates.length === 1 ? usableCandidates[0] : null;
  if (!profile) {
    response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED",
      message: "Hồ sơ không duy nhất, chưa đủ điều kiện hoặc không được phép bán." });
    return;
  }
  if (profile.status !== "ACTIVE" || !profile.isActive || !profile.unit?.trim()) {
    logger.warn({ event: "QUOTE_CONFIG_FALLBACK",
      profileId: profile.id,
      profileCode: profile.profileCode,
      filtersMissed: { status: profile.status, isActive: profile.isActive, unit: profile.unit },
    });
    response.json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Cấu hình giá hoặc đơn vị tính của sản phẩm này chưa hoàn chỉnh. Vui lòng liên hệ P. Báo giá và P. Kỹ thuật." }); return;
  }
  const profileUnit = profile.unit.trim();
  const [rateSetting, ratioSetting] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } }),
  ]);
  const masterRatio = ratioSetting?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
  const useMasterOverrides = body.useMasterOverrides === true;
  const quote = calculateCostingProfileQuote({
    baselineUnitPriceUsd: profile.baselineUnitPriceUsd,
    baselineUnitPriceVnd: profile.baselineUnitPriceVnd,
    baselineCostVnd: profile.baselineCostVnd,
    baselineCostUsd: profile.baselineCostUsd,
    sourceExchangeRate: profile.sourceExchangeRate,
    baselineCostPriceRatio: profile.baselineCostPriceRatio,
    salesMultiplier: multiplier,
    useMasterOverrides,
    masterExchangeRate: rateSetting?.numberValue ?? 26_100,
    masterCostPriceRatio: masterRatio,
  });
  const baseQuote = calculateCostingProfileQuote({
    baselineUnitPriceUsd: profile.baselineUnitPriceUsd,
    baselineUnitPriceVnd: profile.baselineUnitPriceVnd,
    baselineCostVnd: profile.baselineCostVnd,
    baselineCostUsd: profile.baselineCostUsd,
    sourceExchangeRate: profile.sourceExchangeRate,
    baselineCostPriceRatio: profile.baselineCostPriceRatio,
    salesMultiplier: 1,
    useMasterOverrides,
    masterExchangeRate: rateSetting?.numberValue ?? 26_100,
    masterCostPriceRatio: masterRatio,
  });
  if (!quote.isCalculated) {
    logger.warn({ event: "QUOTE_CONFIG_FALLBACK",
      profileId: profile.id,
      profileCode: profile.profileCode,
      filtersMissed: { profileStatus: profile.status, isActive: profile.isActive, baselinePriceAvailable: false },
    });
    response.json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Phương án này chưa có đủ đơn giá và giá vốn để tính tự động." }); return;
  }
  if (quote.costBasisVnd === null || !Number.isFinite(quote.costBasisVnd) || quote.costBasisVnd <= 0) {
    logger.warn({ event: "QUOTE_CONFIG_FALLBACK",
      profileId: profile.id,
      profileCode: profile.profileCode,
      filtersMissed: {
        hasBaselinePrice: profile.baselineUnitPriceVnd !== null || profile.baselineUnitPriceUsd !== null,
        hasBaselineCost: profile.baselineCostVnd !== null || profile.baselineCostUsd !== null,
        sourceExchangeRateAvailable: profile.sourceExchangeRate !== null,
      },
    });
    response.json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Phương án này chưa có giá vốn hợp lệ. P. Báo giá cần hoàn tất cấu hình." }); return;
  }
  response.json(salesDataMask({
    success: true, isCalculated: true, status: "CALCULATED", estimateSlaDeadline: estimateSlaDeadlineFrom(new Date()).toISOString(), proposedPriceVnd: quote.unitPriceVnd,
    baseTargetPriceVnd: baseQuote.isCalculated ? baseQuote.unitPriceVnd : quote.unitPriceVnd,
    approvalLevelPreview: approvalLevelPreview(multiplier, masterRatio, quote.unitPriceVnd * quantity, approvalPolicy),
    approvalReasonPreview: approvalReasonPreview(multiplier, masterRatio, quote.unitPriceVnd * quantity, approvalPolicy, role),
    baselineCostPriceRatio: masterRatio,
    totalOrderValueVnd: quote.unitPriceVnd * quantity, salesMultiplier: multiplier,
    productProfile: { profileCode: profile.profileCode, profileVersion: profile.profileVersion, productCategory: profile.productCategory,
      productName: resolveProfileDisplayName(profile), unit: profile.unit, thicknessMm: profile.thicknessMm,
      widthMm: profile.widthMm, lengthMm: profile.lengthMm, sourceWorkbook: profile.sourceWorkbook,
      sourceWorksheet: profile.sourceWorksheet, sourceRow: profile.sourceRow },
    quantity, quantityUnit: profileUnit, priceSource: quote.source,
    masterOverrideApplied: useMasterOverrides,
  }, role));
}

function normalizedVatRate(value: unknown): 0 | 0.08 | 0.1 {
  const rate = value === 8 ? 0.08 : value === 10 ? 0.1 : value;
  if (rate !== 0 && rate !== 0.08 && rate !== 0.1) throw new TypeError("vatRate must be 0, 0.08, or 0.1");
  return rate;
}

async function calculateMultiItemRows(
  rawItems: unknown,
  vatRateValue: unknown,
  useMasterOverrides: boolean,
  approvalPolicy: ApprovalPolicy,
  orderDiscountPercentValue: unknown = 0,
  orderFeesVnd = 0,
) {
  if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 50) throw new TypeError("items must contain between 1 and 50 products");
  const orderDiscountPercent = orderDiscountPercentValue === undefined ? 0 : orderDiscountPercentValue;
  if (typeof orderDiscountPercent !== "number" || !Number.isFinite(orderDiscountPercent)
    || orderDiscountPercent >= 100) {
    throw new TypeError("orderDiscountPercent must be less than 100 so the quoted price remains positive");
  }
  const inputs = rawItems.map((value, index) => {
    if (!isRecord(value)) throw new TypeError(`items[${index}] must be an object`);
    const profileCode = typeof value.profileCode === "string" ? value.profileCode.trim() : typeof value.productProfileCode === "string" ? value.productProfileCode.trim() : "";
    const quantity = value.quantity;
    const rawLineDiscountPercent = value.lineDiscountPercent ?? (typeof (value.multiplier ?? value.salesMultiplier) === "number"
      ? (1 - Number(value.multiplier ?? value.salesMultiplier)) * 100 : 0);
    const lineDiscountPercent = parseLineDiscountPercent(
      typeof rawLineDiscountPercent === "number" && rawLineDiscountPercent < 0 && rawLineDiscountPercent > -1e-7
        ? 0 : rawLineDiscountPercent,
      `items[${index}].lineDiscountPercent`,
    );
    const multiplier = 1 - lineDiscountPercent / 100;
    const finishingOption = value.finishingOption;
    const subFramePackage = value.subFramePackage;
    if (subFramePackage !== undefined && subFramePackage !== null && subFramePackage !== "NONE"
      && (typeof subFramePackage !== "string" || !/^VTP[1-6]$/.test(subFramePackage))) throw new TypeError(`items[${index}] has an invalid VTP package`);
    const customDimensions = isRecord(value.customDimensions) ? value.customDimensions : null;
    const specificationDimensions = isRecord(value.specificationDimensions) ? value.specificationDimensions : null;
    const dimensionsInput = customDimensions ?? specificationDimensions;
    const dimensions = dimensionsInput && [dimensionsInput.thicknessMm, dimensionsInput.widthMm, dimensionsInput.lengthMm]
      .every((n) => typeof n === "number" && Number.isFinite(n) && n > 0)
      ? { thicknessMm: dimensionsInput.thicknessMm as number, widthMm: dimensionsInput.widthMm as number, lengthMm: dimensionsInput.lengthMm as number } : null;
    const productCategory = typeof value.productCategory === "string" ? value.productCategory : "";
    const woodSpecies = typeof value.woodSpecies === "string" ? value.woodSpecies : "";
    const structureType = typeof value.structureType === "string" ? value.structureType : "";
    const coreMaterial = typeof value.coreMaterial === "string" ? value.coreMaterial : undefined;
    const specificationCode = typeof value.specificationCode === "string" ? value.specificationCode.trim() : "";
    const treatmentOption = typeof value.treatmentOption === "string" ? value.treatmentOption.trim() : "";
    const surfaceFinish = typeof value.surfaceFinish === "string" ? normalizeTdswSourceLabel(value.surfaceFinish) : "";
    const profileVersion = typeof value.profileVersion === "string" ? value.profileVersion.trim() : "";
    if (value.profileVersion !== undefined && value.profileVersion !== null && typeof value.profileVersion !== "string") {
      throw new TypeError(`items[${index}].profileVersion must be a string`);
    }
    if ((!profileCode && !specificationCode)
      || ((isRecord(value.customDimensions) || isRecord(value.specificationDimensions)) && !dimensions)
      || typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0
      || !Number.isFinite(multiplier) || multiplier <= 0 || !isFinishingOption(finishingOption)) {
      throw new TypeError(`items[${index}] requires an active profile, positive quantity, a line discount from 0% to 99%, and valid finishingOption`);
    }
    return { source: value, profileCode, quantity, multiplier, finishingOption, subFramePackage: typeof subFramePackage === "string" ? subFramePackage : "NONE", dimensions,
      isCustomDimensions: Boolean(customDimensions), productCategory, woodSpecies, structureType, coreMaterial,
      specificationCode, treatmentOption, surfaceFinish,
      profileVersion, lineDiscountPercent, id: typeof value.id === "string" && value.id ? value.id : randomUUID() };
  });
  const [allProfiles, ratioSetting, rateSetting] = await Promise.all([
    prisma.productCostingProfile.findMany({ where: { status: "ACTIVE", isActive: true, OR: [
      { profileCode: { in: [...new Set(inputs.map((item) => item.profileCode).filter(Boolean))] } },
      ...[...new Set(inputs.map((item) => item.productCategory).filter(Boolean))].map((productCategory) => ({ productCategory })),
    ] } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
  ]);
  const profiles = allProfiles.filter((profile) => hasUsableCostingProfile(profile));
  const specificationCodes = [...new Set(inputs.map((item) => item.specificationCode).filter(Boolean))];
  const specificationRows = specificationCodes.length
    ? await prisma.productSpecification.findMany({
    where: { productCode: { in: specificationCodes }, status: "ACTIVE", isActive: true },
      include: {
        costingMappings: {
          where: { status: "ACTIVE", isActive: true,
            productCostingProfile: { status: "ACTIVE", isActive: true } },
          include: { productCostingProfile: true },
        },
      },
    })
    : [];
  const specifications = tdswSpecificationsFromDatabase(specificationRows);
  const specificationsByCode = new Map<string, typeof specifications>();
  for (const specification of specifications) {
    const matching = specificationsByCode.get(specification.productCode) ?? [];
    matching.push(specification);
    specificationsByCode.set(specification.productCode, matching);
  }
  const specificationRowsById = new Map(specificationRows.map((row) => [String(row.id), row]));
  const specificationSnapshotByItemId = new Map<string, Record<string, unknown>>();
  for (const [index, item] of inputs.entries()) {
    if (!item.specificationCode) {
      if (item.treatmentOption || item.surfaceFinish) {
        throw costingDataUnavailable(`Hạng mục ${index + 1}: các tùy chọn TD SHIELDWOOD yêu cầu một mã quy cách trong SQL.`);
      }
      continue;
    }
    if (!item.dimensions) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: thiếu kích thước quy cách để tìm hồ sơ giá chính xác.`);
    }
    const specificationsForCode = specificationsByCode.get(item.specificationCode) ?? [];
    const exactSpecifications = specificationsForCode.filter((specification) =>
      specification.productCategory === item.productCategory
      && specification.thicknessMm === item.dimensions!.thicknessMm
      && specification.finishedWidthMm === item.dimensions!.widthMm
      && tdswSpecificationLengthChoices(specification).includes(item.dimensions!.lengthMm));
    if (exactSpecifications.length === 0) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: mã sản phẩm hoặc kích thước chưa được cấu hình trong danh mục SQL.`);
    }
    const supportedTreatments = [...new Set(exactSpecifications.flatMap(tdswSupportedTreatments))];
    if (supportedTreatments.length
      ? (!item.treatmentOption || !supportedTreatments.includes(item.treatmentOption))
      : Boolean(item.treatmentOption)) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: phương án xử lý không được cấu hình trong hồ sơ SQL.`);
    }
    const treatmentSpecifications = exactSpecifications.filter((specification) => {
      const options = tdswSupportedTreatments(specification);
      return supportedTreatments.length ? options.includes(item.treatmentOption) : options.length === 0;
    });
    const supportedSurfaces = [...new Set(exactSpecifications.flatMap((specification) =>
      specification.surfaceOptions.map(normalizeTdswSourceLabel)))];
    if (item.surfaceFinish && !supportedSurfaces.includes(item.surfaceFinish)) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: phương án hoàn thiện không được cấu hình trong hồ sơ SQL.`);
    }
    const sourceVariantKey = (specification: typeof exactSpecifications[number]) => JSON.stringify([
      specification.structureType,
      normalizeTdswSourceLabel(specification.woodMaterial),
      normalizeTdswSourceLabel(specification.finishLayer),
      tdswSupportedTreatments(specification).sort(),
    ]);
    const selectedVariantKeys = [...new Set(treatmentSpecifications.map(sourceVariantKey))];
    if (selectedVariantKeys.length > 1) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: mã quy cách và kích thước khớp nhiều phiên bản danh mục.`, "AMBIGUOUS_PROFILE");
    }
    const specification = treatmentSpecifications[0];
    const mappingSpecifications = treatmentSpecifications.filter((candidate) =>
      sourceVariantKey(candidate) === selectedVariantKeys[0]);
    const desiredFinishingOption = item.finishingOption === "UNFINISHED" ? "UNFINISHED" : "FINISHED";
    const exactMappings = mappingSpecifications.flatMap((mappingSpecification) => {
      const specificationRow = specificationRowsById.get(mappingSpecification.id ?? "");
      if (!specificationRow) return [];
      return specificationRow.costingMappings.flatMap((mapping) => {
        const profile = profiles.find((candidate) => candidate.id === mapping.productCostingProfileId);
        const catalogCode = profile ? profileCatalogProductCode(profile) : null;
        const profileFinishingOption = profile?.finishType === "NONE" ? "UNFINISHED"
          : profile?.finishType === "FINISHED" ? "FINISHED" : null;
        if (!profile || mapping.mappedLengthMm !== item.dimensions!.lengthMm
          || mapping.finishingOption !== desiredFinishingOption
          || profile.profileVersion !== mapping.effectiveVersion
          || profileFinishingOption !== mapping.finishingOption
          || profile.productCategory !== mappingSpecification.productCategory
          || profile.thicknessMm !== mappingSpecification.thicknessMm
          || profile.widthMm !== mappingSpecification.finishedWidthMm
          || catalogCode?.toLocaleUpperCase("en-US") !== mappingSpecification.productCode.toLocaleUpperCase("en-US")
          || !["EXACT", "APPROVED_LENGTH_INDEPENDENT"].includes(mapping.lengthMatchPolicy)
          || (mapping.lengthMatchPolicy === "EXACT" && profile.lengthMm !== item.dimensions!.lengthMm)
          || (mapping.lengthMatchPolicy === "APPROVED_LENGTH_INDEPENDENT" && profile.lengthMm !== null)) return [];
        return [{
          productCostingProfileId: mapping.productCostingProfileId,
          mappedLengthMm: mapping.mappedLengthMm,
          finishingOption: mapping.finishingOption as "UNFINISHED" | "FINISHED",
          effectiveVersion: mapping.effectiveVersion,
          productCostingProfile: profile,
        }];
      });
    });
    const resolved = resolveExactSpecificationProfile(exactMappings, {
      mappedLengthMm: item.dimensions.lengthMm,
      finishingOption: desiredFinishingOption,
    });
    if (resolved.status === "UNCONFIGURED") {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: Chưa có bảng giá cho quy cách và phương án hoàn thiện đã chọn.`);
    }
    if (resolved.status === "AMBIGUOUS_PROFILE") {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: nhiều hồ sơ tính giá đang được ánh xạ chính xác.`, "AMBIGUOUS_PROFILE");
    }
    item.profileCode = resolved.profile.profileCode;
    item.profileVersion = resolved.profile.profileVersion;
    specificationSnapshotByItemId.set(item.id, {
      id: specification.id,
      productCode: specification.productCode,
      productName: specification.productName,
      productCategory: specification.productCategory,
      structureType: specification.structureType ?? null,
      woodSpecies: specification.woodMaterial,
      thicknessMm: specification.thicknessMm,
      finishedWidthMm: specification.finishedWidthMm,
      overallWidthMm: specification.overallWidthMm,
      selectedLengthMm: item.dimensions.lengthMm,
      finishLayer: specification.finishLayer,
      treatmentOptions: supportedTreatments,
      surfaceOptions: supportedSurfaces,
      sourceWorkbook: specification.sourceWorkbook,
      sourceWorkbookSha256: specification.sourceWorkbookSha256,
      sourceWorksheet: specification.sourceWorksheet,
      sourceRow: specification.sourceRow,
      specificationVersion: specification.specificationVersion,
    });
  }
  const profilesByCode = new Map<string, (typeof profiles)[number][]>();
  for (const profile of profiles) {
    const sameCode = profilesByCode.get(profile.profileCode) ?? [];
    sameCode.push(profile);
    profilesByCode.set(profile.profileCode, sameCode);
  }
  const masterRatio = ratioSetting?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
  const exchangeRate = rateSetting?.numberValue ?? 26_100;
  const accessoryCodes = [...new Set(inputs.flatMap(({ source, subFramePackage }) => [
    ...(Array.isArray(source.accessories) ? source.accessories.flatMap((row) => isRecord(row) && typeof row.skuCode === "string" ? [row.skuCode] : []) : []),
    ...(subFramePackage === "NONE" ? [] : [subFramePackage]),
  ]))];
  const accessoryPrices = accessoryCodes.length ? await prisma.priceBank.findMany({ where: { materialCode: { in: accessoryCodes }, status: "ACTIVE", isActive: true } }) : [];
  const accessoryPriceByCode = new Map(accessoryPrices.map((row) => [row.materialCode, row]));
  const items: RfqItem[] = inputs.map(({ source, profileCode, profileVersion, quantity, multiplier, lineDiscountPercent, finishingOption, subFramePackage, dimensions, isCustomDimensions, productCategory, woodSpecies, structureType, coreMaterial, specificationCode, treatmentOption, surfaceFinish, id }, index) => {
    const requestedProfiles = profilesByCode.get(profileCode) ?? [];
    const versionedRequestedProfiles = profileVersion
      ? requestedProfiles.filter((candidate) => candidate.profileVersion === profileVersion)
      : requestedProfiles;
    if (versionedRequestedProfiles.length > 1) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: mã hồ sơ khớp nhiều phiên bản. Vui lòng chọn phiên bản cụ thể.`, "AMBIGUOUS_PROFILE");
    }
    if (!versionedRequestedProfiles.length) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: hồ sơ tính giá không tồn tại hoặc chưa đủ điều kiện.`);
    }
    const requestedProfile = versionedRequestedProfiles[0];
    const matchesSelectedSpecification = (candidate: typeof requestedProfile) => {
      const catalogCode = profileCatalogProductCode(candidate);
      const specification = specifications.find((entry) =>
        entry.productCode.toLocaleUpperCase("en-US") === specificationCode.toLocaleUpperCase("en-US")
        && entry.productCategory === candidate.productCategory
        && (!dimensions || (entry.thicknessMm === dimensions.thicknessMm
          && (entry.finishedWidthMm === dimensions.widthMm || entry.overallWidthMm === dimensions.widthMm)
          && tdswSpecificationLengthChoices(entry).includes(dimensions.lengthMm))));
      return Boolean(specification && costingProfileMatchesSpecification({
        profileCode: candidate.profileCode,
        catalogProductCode: catalogCode,
        thicknessMm: candidate.thicknessMm,
        widthMm: candidate.widthMm,
        lengthMm: candidate.lengthMm,
      }, specification));
    };
    const matchingFamily = profiles.filter((candidate) => candidate.productCategory === productCategory
      && hasUsableCostingProfile(candidate)
      && (requestedProfile ? sameProductProfileFamily(requestedProfile, candidate)
        : profileWoodSpecies(candidate) === woodSpecies && profileStructure(candidate) === structureType
          && (!coreMaterial || normalizeProfileAttribute(profileCoreMaterialFromBomJson(candidate.bomJson)) === normalizeProfileAttribute(coreMaterial))));
    const exactCandidates = profilesForFinishing(matchingFamily, finishingOption).filter((candidate) =>
      candidate.profileCode === requestedProfile.profileCode
      && (!profileVersion || candidate.profileVersion === profileVersion)
      && (!dimensions || (specificationCode
        ? matchesSelectedSpecification(candidate)
        : candidate.thicknessMm === dimensions.thicknessMm
          && candidate.widthMm === dimensions.widthMm && candidate.lengthMm === dimensions.lengthMm)));
    if (exactCandidates.length > 1) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: nhiều hồ sơ giá khớp chính xác. Chọn mã hồ sơ và phiên bản cụ thể.`, "AMBIGUOUS_PROFILE");
    }
    const profile = exactCandidates[0];
    if (requestedProfile && !profile) {
      const finishLabel = finishingOption === "UNFINISHED" ? "ván mộc, không sơn" : "sơn hoàn thiện";
      throw costingDataUnavailable(`Hạng mục ${index + 1}: chưa có dữ liệu giá chuẩn cho phương án ${finishLabel} của sản phẩm đã chọn. Hãy chọn phương án có dữ liệu hoặc nhờ Phòng Báo giá/Kỹ thuật bổ sung.`);
    }
    if (dimensions && !profile) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: chưa có dữ liệu giá cho đúng quy cách đã chọn. Hệ thống không dùng giá của quy cách gần nhất.`);
    }
    if (!profile) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: chưa có hồ sơ giá phù hợp.`);
    }
    if (!hasUsableCostingProfile(profile)) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: hồ sơ chưa có giá thành và giá bán hợp lệ.`);
    }
    const profileUnit = profile.unit?.trim();
    if (!profileUnit) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: hồ sơ chưa có đơn vị tính hợp lệ.`);
    }
    const catalogProductCode = profileCatalogProductCode(profile);
    const hasTdswCatalogCode = /^(INT|OUT)_\d+(?:\.\d+)?$/i.test(catalogProductCode ?? "");
    if ((specificationCode || hasTdswCatalogCode)
      && (!hasTdswCatalogCode || !specificationCode
        || catalogProductCode?.toLocaleUpperCase("en-US") !== specificationCode.toLocaleUpperCase("en-US"))) {
      throw costingDataUnavailable(`Hạng mục ${index + 1}: mã sản phẩm trong hồ sơ SQL không khớp mã quy cách đã chọn.`);
    }
    const customSpecPending = false;
    const quote = calculateCostingProfileQuote({ baselineUnitPriceUsd: profile.baselineUnitPriceUsd, baselineUnitPriceVnd: profile.baselineUnitPriceVnd,
      baselineCostVnd: profile.baselineCostVnd, baselineCostUsd: profile.baselineCostUsd, sourceExchangeRate: profile.sourceExchangeRate,
      baselineCostPriceRatio: profile.baselineCostPriceRatio, salesMultiplier: multiplier, useMasterOverrides,
      masterExchangeRate: exchangeRate, masterCostPriceRatio: masterRatio });
    const baseQuote = calculateCostingProfileQuote({ baselineUnitPriceUsd: profile.baselineUnitPriceUsd, baselineUnitPriceVnd: profile.baselineUnitPriceVnd,
      baselineCostVnd: profile.baselineCostVnd, baselineCostUsd: profile.baselineCostUsd, sourceExchangeRate: profile.sourceExchangeRate,
      baselineCostPriceRatio: profile.baselineCostPriceRatio, salesMultiplier: 1, useMasterOverrides,
      masterExchangeRate: exchangeRate, masterCostPriceRatio: masterRatio });
    if (!quote.isCalculated || !baseQuote.isCalculated || quote.costBasisVnd === null || baseQuote.costBasisVnd === null) {
      throw new TypeError(`Hạng mục ${index + 1}: chưa có đủ dữ liệu giá chuẩn để tính phương án này. Hãy chọn phương án đã có giá hoặc nhờ Phòng Báo giá bổ sung cấu hình.`);
    }
    const bom = costingProfileBomItems(profile, quote.costBasisVnd);
    // The selected active profile stores the finish-specific cost baseline.
    // Do not infer paint cost from parsed BOM rows and subtract it from another sheet.
    let directMaterialCostVnd = quote.costBasisVnd;
    const accessories = Array.isArray(source.accessories) ? source.accessories : [];
    if (finishingOption === "FINISHED_WITH_ACCESSORIES" && accessories.length === 0 && subFramePackage === "NONE") {
      throw new TypeError(`items[${index}] requires explicit accessory SKUs and quantities; no VTP package price is inferred`);
    }
    const accessoryRows = accessories.map((accessory) => {
      if (!isRecord(accessory) || typeof accessory.skuCode !== "string" || typeof accessory.quantity !== "number" || !Number.isFinite(accessory.quantity) || accessory.quantity <= 0) {
        throw new TypeError(`items[${index}] contains an invalid accessory row`);
      }
      const price = accessoryPriceByCode.get(accessory.skuCode);
      if (!price)       throw costingDataUnavailable(`Chưa có đơn giá đã duyệt cho vật tư phụ ${accessory.skuCode}.`);
      const unitPriceVnd = price.unitPriceVnd ?? (price.unitPriceUsd !== null ? price.unitPriceUsd * exchangeRate : null);
      if (unitPriceVnd === null || !Number.isFinite(unitPriceVnd) || unitPriceVnd < 0) throw new TypeError(`Accessory SKU has no usable price: ${accessory.skuCode}`);
      return { skuCode: price.materialCode, itemName: price.materialName, unit: price.unit ?? "", quantity: accessory.quantity,
        unitPriceVnd: roundVND(unitPriceVnd), totalCostVnd: roundVND(accessory.quantity * unitPriceVnd) };
    });
    if (subFramePackage !== "NONE") {
      const packagePrice = accessoryPriceByCode.get(subFramePackage);
      const packageUnitPrice = packagePrice?.unitPriceVnd ?? (packagePrice?.unitPriceUsd !== null && packagePrice?.unitPriceUsd !== undefined
        ? packagePrice.unitPriceUsd * exchangeRate : null);
      if (!packagePrice || packageUnitPrice === null || !Number.isFinite(packageUnitPrice) || packageUnitPrice < 0
        || !packagePrice.unit || !isSquareMeterUnit(packagePrice.unit)) {
          throw costingDataUnavailable(`Chưa có đơn giá m² đã duyệt cho gói VTP ${subFramePackage}.`);
      }
      accessoryRows.push({ skuCode: packagePrice.materialCode, itemName: packagePrice.materialName, unit: packagePrice.unit,
        quantity: 1, unitPriceVnd: roundVND(packageUnitPrice), totalCostVnd: roundVND(packageUnitPrice) });
    }
    const accessoryCostPerUnit = accessoryRows.reduce((sum, row) => sum + row.totalCostVnd, 0);
    directMaterialCostVnd += accessoryCostPerUnit;
    const calculation = JSON.parse(profile.calculationJson) as { sourceLaborRate?: unknown; sourceOverheadRate?: unknown };
    const sourceLaborRate = typeof calculation.sourceLaborRate === "number" ? calculation.sourceLaborRate : null;
    const sourceOverheadRate = typeof calculation.sourceOverheadRate === "number" ? calculation.sourceOverheadRate : null;
    const laborRate = sourceLaborRate ?? (finishingOption === "UNFINISHED" ? 0.06 : 0.075);
    // The imported ratio is audit metadata. Price calculation and approval both
    // use the configured Master anchor, before the 5,000 VND price rounding.
    const baselineRatio = quote.approvalCostPriceRatio;
    // The approved 54% anchor is direct-material cost / base target price.
    // Labor and overhead remain visible in factoryCost, but are not added a
    // second time to this profile's calibrated sales price.
    const itemCosting = calculateQuotationCosting({ directMaterialCostVnd, costPriceRatio: baselineRatio,
      laborRate, overheadRate: sourceOverheadRate ?? 0.035, salesMultiplier: multiplier });
    const factoryCostVnd = itemCosting.totalFactoryCostVnd;
    const baseUnitPrice = roundVND(baseQuote.unitPriceVnd + accessoryCostPerUnit / baselineRatio);
    const quotedUnitPrice = roundVND(baseUnitPrice * multiplier);
    const dimensionsBom = dimensions ? createProductDimensionBomItem(dimensions, quantity) : null;
    const displayName = resolveProfileDisplayName({
      ...profile,
      thicknessMm: dimensions?.thicknessMm ?? profile.thicknessMm,
      widthMm: dimensions?.widthMm ?? profile.widthMm,
      lengthMm: dimensions?.lengthMm ?? profile.lengthMm,
    });
    const productSpecificationSnapshot = specificationSnapshotByItemId.get(id);
    const specificationDetails = [treatmentOption, surfaceFinish].filter(Boolean).join(" · ");
    return {
      id, profileCode: profile.profileCode, profileVersion: profile.profileVersion,
      productCategory: profile.productCategory, woodSpecies: profile.woodSpecies ?? woodSpecies,
      structureType: profile.structureType ?? structureType, coreMaterial: profileCoreMaterialFromBomJson(profile.bomJson),
      ...(dimensions && isCustomDimensions ? { customDimensions: dimensions } : {}),
      ...(productSpecificationSnapshot ? { productSpecificationSnapshot } : {}),
      subFramePackage,
      sourceWorkbook: profile.sourceWorkbook, sourceWorksheet: profile.sourceWorksheet,
      ...(specificationCode ? { specificationCode } : {}),
      ...(treatmentOption ? { treatmentOption } : {}),
      ...(surfaceFinish ? { surfaceFinish } : {}),
      productCode: specificationCode ? catalogProductCode! : typeof source.productCode === "string" ? source.productCode : catalogProductCode ?? profile.profileCode,
      productFamily: profile.productCategory, productSpec: `${dimensions?.thicknessMm ?? profile.thicknessMm ?? "-"}×${dimensions?.widthMm ?? profile.widthMm ?? "-"}×${dimensions?.lengthMm ?? profile.lengthMm ?? "-"} mm · ${displayName}${specificationDetails ? ` · ${specificationDetails}` : ""}`,
      description: displayName, thicknessMm: dimensions?.thicknessMm ?? profile.thicknessMm, widthMm: dimensions?.widthMm ?? profile.widthMm, lengthMm: dimensions?.lengthMm ?? profile.lengthMm,
      finishingOption, quantity, quantityUnit: profileUnit, multiplier, lineDiscountPercent, baselineCostPriceRatio: baselineRatio,
      baseUnitPrice: roundVND(baseUnitPrice), quotedUnitPrice: roundVND(quotedUnitPrice), subtotalAmountVnd: roundVND(quotedUnitPrice * quantity),
      lineDiscountAmountVnd: roundVND(baseUnitPrice * quantity - quotedUnitPrice * quantity),
      directMaterialCostVnd: roundVND(directMaterialCostVnd), factoryCostVnd: roundVND(factoryCostVnd),
      internalNotes: typeof source.internalNotes === "string" ? source.internalNotes.trim().slice(0, 1000) : "",
      customerNotes: typeof source.customerNotes === "string" ? source.customerNotes.trim().slice(0, 500)
        : typeof source.notes === "string" ? source.notes.trim().slice(0, 500) : "",
      notes: typeof source.customerNotes === "string" ? source.customerNotes.trim().slice(0, 500)
        : typeof source.notes === "string" ? source.notes.trim().slice(0, 500) : "",
      laborRatePercent: laborRate * 100, overheadRatePercent: (sourceOverheadRate ?? 0.035) * 100, customSpecPending,
      bomItems: [...bom.items.map((row) => ({ ...row })), ...(dimensionsBom ? [dimensionsBom] : [])],
      accessoryItems: accessoryRows,
    };
  });
  const totals = calculateMultiItemTotals(items, normalizedVatRate(vatRateValue), approvalPolicy, orderDiscountPercent, orderFeesVnd);
  const feasibilityRecommendations = inputs.flatMap((item) => item.dimensions ? [{
    itemId: item.id,
    ...assessProductFeasibility({
      productCategory: item.productCategory,
      dimensions: item.dimensions,
      woodSpecies: item.woodSpecies,
      structureType: item.structureType,
      coreMaterial: item.coreMaterial,
      finishType: item.finishingOption,
      profiles: profiles.filter((profile) => profile.productCategory === item.productCategory)
        .map((profile) => ({ ...profile, coreMaterial: profileCoreMaterialFromBomJson(profile.bomJson) })),
    }),
  }] : []);
  return { items, totals, customSpecPending: items.some((item) => item.customSpecPending === true), feasibilityRecommendations };
}

router.post("/calculate", async (request: AuthenticatedRequest, response) => {
  try {
    if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(request.auth!.role)) {
      response.status(403).json({ error: "Sales role required" }); return;
    }
    const approvalPolicy = await loadApprovalPolicy(prisma);
    if (Array.isArray(request.body?.items)) {
      const requestedMultiplier = request.body.salesMultiplier;
      if (requestedMultiplier !== undefined && (typeof requestedMultiplier !== "number" || !Number.isFinite(requestedMultiplier) || requestedMultiplier <= 0)) {
        response.status(400).json({ error: "salesMultiplier must be a positive finite number" }); return;
      }
      const itemsInput = typeof requestedMultiplier === "number"
        ? request.body.items.map((item: unknown) => isRecord(item) && item.lineDiscountPercent === undefined
          ? { ...item, multiplier: requestedMultiplier, salesMultiplier: requestedMultiplier } : item)
        : request.body.items;
      const orderDiscountPercent = orderDiscountPercentFromInput(request.body.orderDiscountPercent);
      const orderFeesVnd = quotationFeesVndFromInput(request.body.quotationFeesVnd);
      const { items, totals, customSpecPending, feasibilityRecommendations } = await calculateMultiItemRows(
        itemsInput, request.body.vatRate ?? 0.08, request.body.useMasterOverrides === true, approvalPolicy, orderDiscountPercent, orderFeesVnd);
      response.json(salesDataMask({ success: true, isCalculated: true, status: customSpecPending ? "CUSTOM_SPEC_PENDING" : "CALCULATED", isProvisional: customSpecPending,
        estimateSlaDeadline: estimateSlaDeadlineFrom(new Date()).toISOString(),
        message: customSpecPending ? "Quy cách khớp hồ sơ giá nhưng cần Kỹ thuật thẩm định trước khi chốt." : undefined, items, ...totals,
        proposedPriceVnd: totals.subtotalVnd, baseTargetPriceVnd: items.reduce((sum, item) => sum + item.baseUnitPrice * item.quantity, 0), feasibilityRecommendations,
        salesMultiplier: totals.effectiveSalesMultiplier,
        approvalLevelPreview: totals.approvalStatus === "AUTO_APPROVED" ? "AUTO_APPROVED"
          : totals.approvalStatus === "PENDING_EXEC" ? "EXECUTIVE" : "SALES_DIRECTOR",
      }, request.auth!.role));
      return;
    }
    if (request.body?.customSpec === true) {
      await calculateCustomSpec(request.body, response, request.auth!.role, approvalPolicy);
      return;
    }
    if (typeof request.body?.productProfileCode === "string") {
      await calculateFromDatabaseProfile(request.body, response, request.auth!.role, approvalPolicy);
      return;
    }
    if (request.body?.lookupFromCatalog === true) {
      response.status(410).json({ success: false, isCalculated: false, status: "UNCONFIGURED",
        error: "Legacy catalog pricing is disabled. Select an exact active ProductCostingProfile." });
      return;
    }
    response.status(400).json({ error: "Catalog-based calculation is required for Sales users" });
    return;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error
      && error.code === "IMPORT_ELIGIBILITY_INVALID") {
      response.status(503).json({ error: "Master Data eligibility is unavailable or stale. Pricing and quotation creation are disabled." });
      return;
    }
    if (error && typeof error === "object" && "code" in error
      && error.code === "COSTING_DATA_UNAVAILABLE" && error instanceof Error) {
      response.status(422).json({ success: false, isCalculated: false,
        status: "status" in error && error.status === "AMBIGUOUS_PROFILE" ? "AMBIGUOUS_PROFILE" : "UNCONFIGURED",
        message: error.message });
      return;
    }
    response.status(400).json({ error: error instanceof Error ? error.message : "Invalid costing input" });
  }
});

async function calculateFromCatalog(body: Record<string, unknown>, response: Response, role: NonNullable<AuthenticatedRequest["auth"]>["role"], approvalPolicy: ApprovalPolicy) {
  if (typeof body.areaSqm !== "number" || !Number.isFinite(body.areaSqm) || body.areaSqm <= 0
    || (body.salesMultiplier !== undefined && (typeof body.salesMultiplier !== "number" || !Number.isFinite(body.salesMultiplier) || body.salesMultiplier <= 0))) {
    response.status(400).json({ success: false, error: "areaSqm and salesMultiplier must be positive numbers" });
    return;
  }
  const productDimensions = readProductDimensions(body, body.areaSqm);
  const productionMetrics = productDimensions ? calculateProductMetrics(productDimensions, body.areaSqm) : undefined;
  const supportedStructures = new Set(["2_LAYER", "3_LAYER", "SOLID"]);
  const faceCodes = new Set(["201-0000013", "201-0000124", "201-0000003", "RADIATA_PINE"]);
  const supportedCategories = new Set(["INDOOR_FLOORING", "INDOOR_WALL_CEILING", "OUTDOOR_DECKING", "OUTDOOR_WALL"]);
  const packageCode = body.subFramePackage === "NONE" ? null : body.subFramePackage;
  if (packageCode !== null && (typeof packageCode !== "string" || !/^VTP[1-6]$/.test(packageCode))) {
    response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Chưa có đơn giá phù hợp cho gói VTP này; cần cấu hình đúng loại vật tư và quy cách trước khi tính giá." });
    return;
  }
  if (typeof body.structureType !== "string" || !supportedStructures.has(body.structureType)
    || typeof body.woodFaceCode !== "string" || !faceCodes.has(body.woodFaceCode)
    || typeof body.productCategory !== "string" || !supportedCategories.has(body.productCategory)
    || typeof body.thicknessMm !== "number" || ![9, 12, 13, 15, 18, 21, 27].includes(body.thicknessMm)
    || (packageCode !== null && (typeof packageCode !== "string" || !/^VTP[1-6]$/.test(packageCode)))) {
    response.status(400).json({ success: false, error: "Invalid structure, wood face or sub-frame selection" });
    return;
  }
  const codes = [body.woodFaceCode, "205-0000042", "201-0000003", "222-0000010", "222-0000008", ...(packageCode ? [packageCode] : [])];
  const [priceRows, norms] = await Promise.all([
    prisma.priceBank.findMany({ where: { materialCode: { in: codes as string[] }, status: "ACTIVE", isActive: true }, orderBy: { updatedAt: "desc" } }),
    prisma.technicalNorm.findMany({ where: { structureType: { in: ["2_LAYER", "3_LAYER", "SOLID", "PLYWOOD"] }, status: "ACTIVE", isActive: true }, orderBy: { updatedAt: "desc" } }),
  ]);
  const prices = priceRows.flatMap((price) => price.unit === null || price.unitPriceVnd === null ? [] : [{ materialCode: price.materialCode, unit: price.unit, unitPriceVnd: price.unitPriceVnd }]);
  const resolved = resolveConfigToCostComponents({
    structureType: body.structureType as "2_LAYER" | "3_LAYER" | "SOLID",
    woodFaceType: ({ "201-0000013": "ASH", "201-0000124": "OAK", "201-0000003": "THERMO_PINE", RADIATA_PINE: "RADIATA_PINE" } as const)[body.woodFaceCode as "201-0000013" | "201-0000124" | "201-0000003" | "RADIATA_PINE"],
    productCategory: body.productCategory as "INDOOR_FLOORING" | "INDOOR_WALL_CEILING" | "OUTDOOR_DECKING" | "OUTDOOR_WALL" | undefined,
    thicknessMm: typeof body.thicknessMm === "number" ? body.thicknessMm : undefined,
    subFramePackage: (packageCode ?? "NONE") as "NONE" | "VTP1" | "VTP2" | "VTP3" | "VTP4" | "VTP5" | "VTP6",
    prices,
    norms,
    solidThicknessM: typeof body.solidThicknessM === "number" ? body.solidThicknessM : undefined,
  });
  if (!resolved.isCalculated) {
    const species = ({ "201-0000013": "ASH", "201-0000124": "OAK", "201-0000003": "THERMO_PINE", RADIATA_PINE: "RADIATA_PINE" } as Record<string, string>)[String(body.woodFaceCode)];
    const profileMatch = await prisma.productCostingProfile.findFirst({
      where: {
        productCategory: String(body.productCategory),
        structureType: String(body.structureType),
        woodSpecies: species,
        thicknessMm: typeof body.thicknessMm === "number" ? body.thicknessMm : undefined,
        widthMm: typeof body.widthMm === "number" ? body.widthMm : undefined,
        lengthMm: typeof body.lengthMm === "number" ? body.lengthMm : undefined,
      },
      select: { id: true, profileCode: true, status: true, isActive: true },
    });
    logger.warn({ event: "QUOTE_CONFIG_FALLBACK",
      profileId: profileMatch?.id ?? null,
      profileCode: profileMatch?.profileCode ?? null,
      filters: {
        productCategory: body.productCategory,
        structureType: body.structureType,
        woodSpecies: species ?? body.woodFaceCode,
        thicknessMm: body.thicknessMm,
        widthMm: body.widthMm,
        lengthMm: body.lengthMm,
        subFramePackage: body.subFramePackage,
      },
      filtersMissed: resolved.missing,
      matchedProfileStatus: profileMatch ? { status: profileMatch.status, isActive: profileMatch.isActive } : "no exact profile match",
    });
    response.json({
      success: true,
      isCalculated: false,
      status: "UNCONFIGURED",
      message: "Cấu hình này chưa được cập nhật Định mức/Đơn giá. Yêu cầu báo giá đã chuyển tới P. Kỹ thuật & P. Báo giá.",
      missing: resolved.missing,
    });
    return;
  }
  const breakdown = calculateFactoryCost(resolved.specInput);
  const pricing = await prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } });
  const baselineRatio = pricing?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
  const multiplier = typeof body.salesMultiplier === "number" ? body.salesMultiplier : 1;
  const costing = calculateQuotationCosting({ directMaterialCostVnd: breakdown.directCostPerSqm, costPriceRatio: baselineRatio,
    laborRate: resolved.specInput.laborRate, salesMultiplier: multiplier, quantity: body.areaSqm as number });
  const proposedPriceVnd = costing.proposedPriceVnd;
  const baseTargetPriceVnd = costing.baseTargetPriceVnd;
  response.json(salesDataMask({
    success: true,
    isCalculated: true,
    status: "CALCULATED",
    estimateSlaDeadline: estimateSlaDeadlineFrom(new Date()).toISOString(),
    proposedPriceVnd,
    baseTargetPriceVnd,
    approvalLevelPreview: approvalLevelPreview(multiplier, baselineRatio, proposedPriceVnd * (body.areaSqm as number), approvalPolicy),
    approvalReasonPreview: approvalReasonPreview(multiplier, baselineRatio, proposedPriceVnd * (body.areaSqm as number), approvalPolicy, role),
    baselineCostPriceRatio: baselineRatio,
    totalOrderValueVnd: proposedPriceVnd * (body.areaSqm as number),
    salesMultiplier: multiplier,
    ...(productionMetrics ? { productionMetrics } : {}),
  }, role));
}

function costingProfileBomItems(profile: Prisma.ProductCostingProfileGetPayload<object>, fallbackCostVnd: number) {
  const parsed = JSON.parse(profile.bomJson) as { componentRows?: Array<{ sourceRow: number; values?: unknown[] }> };
  const componentRows = parsed.componentRows ?? [];
  const numberAt = (values: unknown[], index: number) => typeof values[index] === "number" && Number.isFinite(values[index]) ? values[index] as number : null;
  const costByCategory = { WOOD_FACE: 0, PLYWOOD: 0, THERMO_CORE: 0, GLUE: 0, PAINT: 0, HARDWARE_VTP: 0, PACKAGING: 0, OTHER: 0 };
  const items = componentRows.flatMap(({ sourceRow, values = [] }) => {
    const componentName = typeof values[1] === "string" ? values[1].trim() : "";
    if (!componentName) return [];
    const isGlt = profile.productCategory === "GLT";
    const material = componentName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const costCategory = /plywood|van nen|van lot/.test(material) ? "PLYWOOD"
      : /keo|glue|loctite|henkel|jowat|prf|epi/.test(material) ? "GLUE"
        : /son|paint|pu|uv/.test(material) ? "PAINT"
          : /bao bi|dong goi|carton|pack/.test(material) ? "PACKAGING"
            : /vit|pat|inox|kim loai|khung|xuong|vtp|thep|gang/.test(material) ? "HARDWARE_VTP"
              : /thermo|h3|h4/.test(material) ? "THERMO_CORE" : "WOOD_FACE";
    const quantity = isGlt
      ? (numberAt(values, 7) ?? 1) * (numberAt(values, 8) ?? 1) * (numberAt(values, 9) ?? 1)
      : numberAt(values, 6) ?? 1;
    const netVolumeM3 = numberAt(values, isGlt ? 10 : 7);
    const yieldFactor = numberAt(values, isGlt ? 13 : 9) ?? 1;
    const rawUnitCost = isGlt ? null : numberAt(values, 14) ?? (numberAt(values, 13) !== null && profile.sourceExchangeRate
      ? numberAt(values, 13)! * profile.sourceExchangeRate : null);
    const totalCostVnd = rawUnitCost ?? 0;
    costByCategory[costCategory] += totalCostVnd;
    return [{ componentName, costCategory, thicknessMm: numberAt(values, isGlt ? 3 : 2), widthMm: numberAt(values, isGlt ? 4 : 3),
      lengthMm: numberAt(values, isGlt ? 5 : 4), quantityPerSqm: quantity, yieldFactor, netVolumeM3,
      grossVolumeM3: netVolumeM3 === null ? null : netVolumeM3 * yieldFactor,
      glueType: isGlt ? (typeof values[17] === "string" ? values[17] : null) : costCategory === "GLUE" ? componentName : null,
      chemicalTreatment: /h4/.test(material) ? "H4" : /h3/.test(material) ? "H3" : null,
      paintType: isGlt ? (typeof values[25] === "string" ? values[25] : null) : costCategory === "PAINT" ? componentName : null,
      paintAreaM2: isGlt ? (numberAt(values, 24) ?? 0) + (numberAt(values, 27) ?? 0) : null,
      unitCostVnd: quantity > 0 ? totalCostVnd / quantity : totalCostVnd, totalCostVnd,
      sourceRow }];
  });
  if (!items.length) {
    const category = profile.productCategory === "GLT" || profile.productCategory === "CLT" ? "WOOD_FACE" : "OTHER";
    costByCategory[category] = fallbackCostVnd;
    items.push({ componentName: `${profile.productName} · ${profile.sourceWorkbook} / ${profile.sourceWorksheet}!${profile.sourceRow}`,
      costCategory: category, thicknessMm: profile.thicknessMm, widthMm: profile.widthMm, lengthMm: profile.lengthMm,
      quantityPerSqm: 1, yieldFactor: 1, netVolumeM3: null, grossVolumeM3: null, glueType: null,
      chemicalTreatment: null, paintType: null, paintAreaM2: null, unitCostVnd: fallbackCostVnd, totalCostVnd: fallbackCostVnd, sourceRow: profile.sourceRow });
  }
  return { items, costByCategory };
}

async function createFromCostingProfile(request: AuthenticatedRequest, response: Response, body: Record<string, unknown>, approvalPolicy: ApprovalPolicy) {
  const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
  const projectName = typeof body.projectName === "string" ? body.projectName.trim().slice(0, 200) : null;
  const customerType = body.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY";
  const isCustomSpec = body.customSpec === true;
  let customInput: CustomSpecRequest | null = null;
  let customMatch: Awaited<ReturnType<typeof findExactCustomSpecProfile>> = null;
  if (isCustomSpec) {
    customInput = readCustomSpecRequest(body);
    customMatch = await findExactCustomSpecProfile(customInput);
    if (customMatch?.status === "AMBIGUOUS_PROFILE") {
      response.status(422).json({ success: false, isCalculated: false, status: "AMBIGUOUS_PROFILE",
        message: "Tìm thấy nhiều hồ sơ giá khớp chính xác. Vui lòng chọn mã hồ sơ và phiên bản cụ thể." });
      return;
    }
  }
  const profileCode = typeof body.productProfileCode === "string" ? body.productProfileCode : "";
  const quantity = customInput?.quantity ?? (typeof body.quantity === "number" ? body.quantity : body.areaSqm);
  const multiplier = customInput?.salesMultiplier ?? (body.salesMultiplier === undefined ? 1 : body.salesMultiplier);
  if (!customerName || (!isCustomSpec && !profileCode) || typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0
    || typeof multiplier !== "number" || !Number.isFinite(multiplier) || multiplier <= 0) {
    response.status(400).json({ error: "customerName, productProfileCode (or custom spec) and positive quantity and salesMultiplier are required" }); return;
  }
  if (multiplier !== 1) parseLineDiscountPercent((1 - multiplier) * 100);
  const profileCandidates = isCustomSpec ? [] : await prisma.productCostingProfile.findMany({
    where: { profileCode, status: "ACTIVE", isActive: true },
  });
  const requestedProfileVersion = typeof body.profileVersion === "string" ? body.profileVersion.trim() : "";
  const versionedCandidates = requestedProfileVersion
    ? profileCandidates.filter((candidate) => candidate.profileVersion === requestedProfileVersion)
    : profileCandidates;
  const usableCandidates = versionedCandidates.filter((candidate) => hasUsableCostingProfile(candidate));
  if (!isCustomSpec && usableCandidates.length > 1) {
    response.status(422).json({ success: false, isCalculated: false, status: "AMBIGUOUS_PROFILE",
      message: "Mã hồ sơ khớp nhiều phiên bản. Vui lòng chọn phiên bản cụ thể." });
    return;
  }
  const profile = isCustomSpec ? customMatch?.profile ?? null
    : usableCandidates.length === 1 ? usableCandidates[0] : null;
  if (!profile) {
    if (isCustomSpec) {
      response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Nhóm sản phẩm này chưa có đủ dữ liệu giá tham chiếu; chưa thể tạo RFQ tùy chỉnh." });
    } else if (!profileCandidates.length) {
      response.status(404).json({ error: "Product costing profile not found" });
    } else {
      response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED",
        message: "Hồ sơ không duy nhất, chưa đủ điều kiện hoặc không được phép bán." });
    }
    return;
  }
  const profileUnit = profile.unit?.trim();
  if (!profileUnit) {
    response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Hồ sơ chưa có đơn vị tính hợp lệ. Chưa thể tạo báo giá." });
    return;
  }
  if (isCustomSpec && profile.productCategory !== customInput!.productCategory) {
    response.status(422).json({ error: "The exact costing profile does not belong to the selected product group" }); return;
  }
  const [rateSetting, ratioSetting] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } }),
  ]);
  const useMasterOverrides = body.useMasterOverrides === true;
  const masterRate = rateSetting?.numberValue ?? 26_100;
  const masterRatio = ratioSetting?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
  const quote = calculateCostingProfileQuote({
    baselineUnitPriceUsd: profile.baselineUnitPriceUsd, baselineUnitPriceVnd: profile.baselineUnitPriceVnd, baselineCostVnd: profile.baselineCostVnd,
    baselineCostUsd: profile.baselineCostUsd, sourceExchangeRate: profile.sourceExchangeRate,
    baselineCostPriceRatio: profile.baselineCostPriceRatio, salesMultiplier: multiplier,
    useMasterOverrides, masterExchangeRate: masterRate, masterCostPriceRatio: masterRatio,
  });
  const baseQuote = calculateCostingProfileQuote({
    baselineUnitPriceUsd: profile.baselineUnitPriceUsd, baselineUnitPriceVnd: profile.baselineUnitPriceVnd, baselineCostVnd: profile.baselineCostVnd,
    baselineCostUsd: profile.baselineCostUsd, sourceExchangeRate: profile.sourceExchangeRate,
    baselineCostPriceRatio: profile.baselineCostPriceRatio, salesMultiplier: 1,
    useMasterOverrides, masterExchangeRate: masterRate, masterCostPriceRatio: masterRatio,
  });
  if (!quote.isCalculated) {
    response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Phương án này chưa có đủ đơn giá và giá vốn để tính tự động." }); return;
  }
  if (quote.costBasisVnd === null || !Number.isFinite(quote.costBasisVnd) || quote.costBasisVnd <= 0) {
    response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Phương án này chưa có giá vốn hợp lệ. P. Báo giá cần hoàn tất cấu hình trước khi lưu RFQ." }); return;
  }
  const duplicateWarning = await findDuplicateSkuWarning(customerName, [{ profileCode: profile.profileCode }]);
  const duplicateWarningRecipients = duplicateWarning
    ? await salesApprovalNotificationRecipients(request.auth!.userId) : [];
  if (duplicateWarning && duplicateWarningRecipients.length === 0) {
    response.status(409).json({ error: "Duplicate RFQ detected, but no active Sales approver is available to receive the warning." });
    return;
  }
  const now = new Date();
  const deadline = calculateSlaDeadline(now, body.requestedDeadline as string | undefined);
  const estimateDeadline = estimateSlaDeadlineFrom(now);
  const slaStatus = calculateSlaStatus(deadline, now);
  const unitCost = quote.costBasisVnd;
  const linePrice = quote.unitPriceVnd;
  const orderDiscountPercent = orderDiscountPercentFromInput(body.orderDiscountPercent);
  const discountReason = discountReasonFromInput(body.discountReason,
    multiplier !== 1 || orderDiscountPercent !== 0);
  const vatRate = normalizedVatRate(body.vatRate ?? 0.08);
  const lineSubtotalVnd = roundVND(linePrice * quantity);
  const orderDiscountAmountVnd = roundVND(lineSubtotalVnd * orderDiscountPercent / 100);
  const totalValue = roundVND(lineSubtotalVnd - orderDiscountAmountVnd);
  const vatVnd = roundVND(totalValue * vatRate);
  const grandTotalVnd = roundVND(totalValue + vatVnd);
  let price = quantity > 0 ? totalValue / quantity : linePrice;
  const baseTargetPriceVnd = baseQuote.isCalculated ? baseQuote.unitPriceVnd : price;
  const actualRatio = unitCost / price;
  const grossMarginPercent = (1 - actualRatio) * 100;
  const effectiveMultiplier = baseTargetPriceVnd > 0 ? totalValue / (baseTargetPriceVnd * quantity) : multiplier;
  // Policy compares the baseline cost ratio before quote-price rounding. Using
  // cost / rounded price here can move a correctly anchored 54% quote above the
  // Executive threshold solely because of the 5,000 VND rounding step.
  const baseCostPriceRatio = masterRatio;
  const customSpecPending = isCustomSpec && !customMatch!.isExact;
  const salesTerms = salesTermsForQuotation(body.salesTerms);
  const requiresDepositApproval = requiresSalesManagerPaymentApproval(salesTerms);
  const paymentTermsReason = paymentTermsReasonFromInput(body.paymentTermsReason, requiresDepositApproval);
  const baseApprovalStatus = customSpecPending
    ? "PENDING_PRICING"
    : resolveRfqApprovalStatus(1, effectiveMultiplier, approvalPolicy);
  const calculatedApprovalStatus = applyPaymentApprovalRoute(baseApprovalStatus, salesTerms);
  const salesRoute = customSpecPending
    ? null
    : await resolveSalesApprovalRoute(calculatedApprovalStatus, request.auth!.userId, request.auth!.role);
  const approvalStatus = salesRoute?.approvalStatus ?? calculatedApprovalStatus as ApprovalStatus;
  const initialStage = customSpecPending ? "TECHNICAL" : salesRoute!.currentStageDepartment;
  const assignedManagerId = customSpecPending
    ? await requireTechnicalManagerAssigneeId()
    : salesRoute!.assignedManagerId;
  if (assignedManagerId) {
    const assignedUser = await prisma.user.findUnique({
      where: { id: assignedManagerId },
      select: { id: true, isActive: true, deletedAt: true },
    });
    if (!assignedUser?.isActive || assignedUser.deletedAt) {
      response.status(409).json({ error: "Người duyệt hoặc trưởng nhóm đã thay đổi. Vui lòng tải lại trang và chọn lại." });
      return;
    }
  }
  const profileBom = costingProfileBomItems(profile, unitCost);
  const profileVersionKey = `PROFILE:${profile.profileCode}`;
  const customerNotes = customerNotesFromInput(body.customerNotes);
  const internalNotes = internalNotesFromInput(body.internalNotes);
  const quotationExportPresentation = await resolveQuotationExportPresentation(
    quotationExportPresentationFromInput(body.quotationExportPresentation),
  );
  const salesTermsPresetId = await resolvePersonalTermsPresetId(body.salesTermsPresetId, request.auth!.userId);
  const masterVersionSnapshot: RfqVersionSnapshots = {
    pricing: [{ key: profileVersionKey, label: "Database profile baseline", version: profile.profileVersion }],
    technical: [{ key: profileVersionKey, label: "Database profile BOM baseline", version: profile.profileVersion }],
  };
  const costBreakdown = {
    woodCostVnd: profileBom.costByCategory.WOOD_FACE,
    plywoodCostVnd: profileBom.costByCategory.PLYWOOD,
    thermoCostVnd: profileBom.costByCategory.THERMO_CORE,
    h3TreatmentCostVnd: 0,
    glueCostVnd: profileBom.costByCategory.GLUE,
    paintCostVnd: profileBom.costByCategory.PAINT,
    packagingCostVnd: profileBom.costByCategory.PACKAGING + profileBom.costByCategory.HARDWARE_VTP + profileBom.costByCategory.OTHER,
    totalDirectMaterialCostVnd: unitCost, directLaborCostVnd: 0, factoryOverheadCostVnd: 0,
    totalFactoryCostVnd: unitCost, costPriceRatio: baseCostPriceRatio, proposedPriceVnd: price,
    grossMarginPercent, operatingCostVnd: 0, indirectSalaryCostVnd: 0, financialCostVnd: 0,
    depreciationCostVnd: 0, contingencyCostVnd: 0,
    ebitCostVnd: profile.baselineEbitPercent === null ? 0 : price * profile.baselineEbitPercent / 100,
    exchangeRateUsd: useMasterOverrides ? masterRate : profile.sourceExchangeRate ?? masterRate,
  };
  const versionSnapshot = {
    metadata: { projectName, customerType, customerNotes, internalNotes, discountReason, paymentTermsReason, orderDiscountPercent, duplicateWarning, quotationExportPresentation,
      orderDiscountAmountVnd, vatRate, vatVnd, grandTotalVnd, salesTerms, legalTerms: legalTermsFromSalesTerms(salesTerms),
      salesTermsPresetId: salesTermsPresetSelection(body.salesTermsPresetId, salesTermsPresetId) },
    versionSnapshots: masterVersionSnapshot,
    quotation: { profileCode: profile.profileCode, productCategory: profile.productCategory, productName: profile.productName, baseTargetPriceVnd,
      salesMultiplier: effectiveMultiplier, proposedPriceVnd: price, discountPercent: (1 - effectiveMultiplier) * 100,
      discountAmountVnd: (baseTargetPriceVnd * quantity) - totalValue,
      lineDiscountPercent: (1 - multiplier) * 100, lineSubtotalVnd, subtotalVnd: totalValue,
      profileVersion: profile.profileVersion, unit: profile.unit, quantity, sourceWorkbook: profile.sourceWorkbook, sourceWorksheet: profile.sourceWorksheet, sourceRow: profile.sourceRow,
      sourceCurrency: profile.sourceCurrency, sourceExchangeRate: profile.sourceExchangeRate,
      baselineCostVnd: profile.baselineCostVnd, baselineCostUsd: profile.baselineCostUsd,
      baselineUnitPriceVnd: profile.baselineUnitPriceVnd, baselineUnitPriceUsd: profile.baselineUnitPriceUsd,
      workbookCostPriceRatio: profile.baselineCostPriceRatio, workbookEbitPercent: profile.baselineEbitPercent,
      ...(isCustomSpec ? { customSpec: { ...customInput, isProvisional: !customMatch!.isExact } } : {}) },
    profileSnapshot: { bom: JSON.parse(profile.bomJson), calculation: JSON.parse(profile.calculationJson) }, costBreakdown,
  };
  const rfqCode = `TDSW-${now.getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
  const { quotation, duplicateNotification } = await prisma.$transaction(async (tx) => {
    await validateActiveUser(tx, request.auth!.userId, "Tài khoản tạo báo giá");
    await validateCostingProfileInTransaction(tx, profile.id, profile.profileCode, profile.profileVersion);
    await validateTermsPresetInTransaction(tx, salesTermsPresetId, request.auth!.userId);
    if (assignedManagerId) await validateActiveUser(tx, assignedManagerId, "Người duyệt hoặc trưởng nhóm");
    const created = await tx.rfqQuotation.create({ data: {
      rfqCode, customerName, productCategory: customInput?.productCategory ?? profile.productCategory,
      specType: customInput?.structureType ?? profile.structureType ?? profile.productCategory,
      woodFaceType: customInput?.woodSpecies ?? profile.woodSpecies ?? "DATABASE_PROFILE",
      areaSqm: quantity, quantity, quantityUnit: profileUnit,
      costingProfileId: profile.id, costingProfileCode: profile.profileCode,
      costingProfileSnapshotJson: stringifyWithBigInt(versionSnapshot),
      subFramePackage: isCustomSpec && body.subFramePackage !== "NONE" && typeof body.subFramePackage === "string" ? body.subFramePackage : null,
      internalNotes, customerNotes, salesMultiplier: effectiveMultiplier, orderDiscountPercent, discountReason, salesTermsPresetId,
      calculatedFactoryCost: unitCost, assignedManagerId,
      proposedPriceVnd: price, approvalStatus, slaStatus, createdByUserId: request.auth!.userId,
      dealStatus: ["AUTO_APPROVED", "APPROVED"].includes(approvalStatus) ? "PENDING" : null,
      createdAt: now, slaDeadline: deadline, estimateSlaDeadline: estimateDeadline, currentStageDepartment: initialStage, stageStartedAt: now,
      stageDeadline: stageDeadlineFrom(now), isPriority: false,
      bomItems: { create: [...profileBom.items.map((item) => ({
        componentName: item.componentName, costCategory: item.costCategory,
        thicknessMm: item.thicknessMm ?? undefined, widthMm: item.widthMm ?? undefined,
        lengthMm: item.lengthMm ?? undefined, quantityPerSqm: item.quantityPerSqm, yieldFactor: item.yieldFactor,
        netVolumeM3: item.netVolumeM3 ?? undefined, grossVolumeM3: item.grossVolumeM3 ?? undefined,
        chemicalTreatment: item.chemicalTreatment ?? undefined, glueType: item.glueType ?? undefined,
        paintType: item.paintType ?? undefined, paintAreaM2: item.paintAreaM2 ?? undefined,
        unitCostVnd: item.unitCostVnd, totalCostVnd: item.totalCostVnd,
      })), ...(customInput ? [createProductDimensionBomItem(customInput.dimensions, quantity)] : [])] },
      costBreakdown: { create: costBreakdown },
    } });
    const duplicateNotification = duplicateWarning
      ? await createDuplicateWarningNotifications(tx, created, customerName, duplicateWarning, duplicateWarningRecipients, now)
      : null;
    await tx.rfqStatusLog.create({ data: { rfqId: created.id, fromDepartment: "SALES", toDepartment: initialStage, entryTime: now,
      actionType: "STAGE_START", actionNote: customSpecPending
        ? "CUSTOM_SPEC_PENDING: exact profile price requires Technical BOM review"
        : initialStage === "EXECUTIVE"
            ? `Sales submitted a database-priced quotation; sent to Executive by policy (multiplier ×${effectiveMultiplier.toFixed(2)}, Cost/Price ${(actualRatio * 100).toFixed(2)}%)`
          : initialStage === "SALES"
              ? `Sales submitted a database-profile quotation; assigned to ${salesRoute?.nextApproverRole === "SALES_TEAM_LEAD" ? "the assigned Sales Team Lead" : "the Sales Director"} (multiplier ×${effectiveMultiplier.toFixed(2)})`
            : "Sales submitted a database-profile quotation; Technical stage started", actionByUserId: request.auth!.userId } });
    await tx.rfqVersionHistory.create({ data: { quotationId: created.id, version: created.quoteVersion,
      changedByUserId: request.auth!.userId, changeNote: "Database costing profile baseline snapshot",
      snapshotJson: stringifyWithBigInt(versionSnapshot) } });
    return { quotation: created, duplicateNotification };
  });
  logger.info({ event: "RFQ_CREATED_WORKBOOK_SNAPSHOT", rfqId: quotation.id, rfqCode: quotation.rfqCode,
    profileCode: profile.profileCode, profileVersion: profile.profileVersion, sourceWorkbook: profile.sourceWorkbook,
    directMaterialCostVnd: unitCost, baseTargetPriceVnd, baselineCostPriceRatio: baseCostPriceRatio,
    salesMultiplier: effectiveMultiplier, proposedPriceVnd: price, exchangeRateUsd: costBreakdown.exchangeRateUsd,
    approvalStatus, actorUserId: request.auth!.userId,
    requestId: request.header("x-idempotency-key")?.trim() || undefined });
  response.status(201).json(salesDataMask({ ...quotation, status: customSpecPending ? "CUSTOM_SPEC_PENDING" : "CALCULATED",
    isProvisional: customSpecPending, totalOrderValue: totalValue, vatRate, vatVnd, grandTotalVnd, quantity, quantityUnit: profileUnit,
    productProfile: { profileCode: profile.profileCode, profileVersion: profile.profileVersion,
      productName: resolveProfileDisplayName(profile), unit: profile.unit },
    ...(customMatch ? { feasibility: customMatch.feasibility } : {}) }, request.auth!.role));
}

router.post("/create", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  try {
    if (!canCreateQuotation(request.auth!.role)) {
      response.status(403).json({ error: "Chỉ Nhân viên hoặc Trưởng nhóm Kinh doanh mới có quyền tạo báo giá mới." }); return;
    }
    const authenticatedUser = await prisma.user.findUnique({
      where: { id: request.auth!.userId },
      select: { id: true, role: true, departmentCode: true, isActive: true, managerId: true },
    });
    if (!authenticatedUser?.isActive) {
      response.status(401).json({ error: "Phiên đăng nhập đã hết hạn hoặc tài khoản không còn hoạt động. Vui lòng đăng nhập lại." });
      return;
    }
    if (authenticatedUser.role === "SALES_STAFF") {
      if (!authenticatedUser.managerId) {
        response.status(409).json({ error: "Nhân viên chưa được gán Trưởng nhóm. Quản trị viên cần cập nhật quản lý." });
        return;
      }
      const teamLead = await prisma.user.findFirst({
        where: { id: authenticatedUser.managerId, role: "SALES_TEAM_LEAD", departmentCode: "SALES", isActive: true },
        select: { id: true },
      });
      if (!teamLead) {
        response.status(409).json({ error: "Trưởng nhóm được gán không hoạt động hoặc không hợp lệ. Vui lòng chọn lại Trưởng nhóm." });
        return;
      }
    }
    const body = request.body;
    if (!isRecord(body)) throw new TypeError("Request body is required");
    if (body.lookupFromCatalog === true) {
      response.status(410).json({ success: false, status: "UNCONFIGURED",
        error: "Legacy catalog pricing is disabled. Submit an exact ProductCostingProfile selection." });
      return;
    }
    const quotationExportPresentation = await resolveQuotationExportPresentation(
      quotationExportPresentationFromInput(body.quotationExportPresentation),
    );
    if (body.manualReviewRequest === true) {
      if (body.allowProductionFallback === true) {
        throw new TypeError("Production fallback is not permitted for manual review requests.");
      }
      if (typeof body.customerName !== "string" || !body.customerName.trim()) throw new TypeError("customerName is required");
      if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 20) throw new TypeError("A manual request must include between 1 and 20 items");
      const items = body.items.map((value: unknown, index: number) => {
        if (!isRecord(value) || typeof value.productFamily !== "string" || typeof value.productSpec !== "string"
          || typeof value.quantity !== "number" || !Number.isFinite(value.quantity) || value.quantity <= 0
          || typeof value.quantityUnit !== "string" || !["m²", "m³", "Thanh", "thanh", "tấm", "Gói", "Cái", "Bộ", "LOT"].includes(value.quantityUnit)
          || !isFinishingOption(value.finishingOption)) throw new TypeError(`Item ${index + 1} is missing a valid product, specification, finishing option, or quantity`);
        const dimensions = ["thicknessMm", "widthMm", "lengthMm"] as const;
        for (const key of dimensions) if (value[key] !== undefined && (typeof value[key] !== "number" || !Number.isFinite(value[key]) || value[key] <= 0)) throw new TypeError(`Item ${index + 1} has an invalid ${key}`);
        return {
          id: typeof value.id === "string" ? value.id.slice(0, 80) : `manual-${index + 1}`,
          productFamily: value.productFamily.slice(0, 100), productSpec: value.productSpec.slice(0, 300),
          productCode: typeof value.productCode === "string" ? value.productCode.slice(0, 100) : undefined,
          description: typeof value.description === "string" ? value.description.slice(0, 500) : undefined,
          woodFaceType: typeof value.woodFaceType === "string" ? value.woodFaceType.slice(0, 100) : undefined,
          coreMaterial: typeof value.coreMaterial === "string" ? value.coreMaterial.slice(0, 100) : undefined,
          structureType: typeof value.structureType === "string" ? value.structureType.slice(0, 100) : undefined,
          finishType: typeof value.finishType === "string" ? value.finishType.slice(0, 100) : undefined,
          profileCode: typeof value.profileCode === "string" ? value.profileCode.slice(0, 100) : undefined,
          finishingOption: value.finishingOption, quantity: value.quantity, quantityUnit: value.quantityUnit,
          subFramePackage: typeof value.subFramePackage === "string" ? value.subFramePackage.slice(0, 50) : undefined,
          thicknessMm: typeof value.thicknessMm === "number" ? value.thicknessMm : undefined,
          widthMm: typeof value.widthMm === "number" ? value.widthMm : undefined,
          lengthMm: typeof value.lengthMm === "number" ? value.lengthMm : undefined,
          notes: customerNotesFromInput(value.customerNotes ?? value.notes) ?? undefined,
          customerNotes: customerNotesFromInput(value.customerNotes ?? value.notes) ?? undefined,
          internalNotes: internalNotesFromInput(value.internalNotes) ?? undefined,
          lineDiscountPercent: value.lineDiscountPercent === undefined ? 0
            : parseLineDiscountPercent(value.lineDiscountPercent, `items[${index}].lineDiscountPercent`),
        };
      });
      const salesMultiplier = body.salesMultiplier === undefined ? 1 : body.salesMultiplier;
      if (typeof salesMultiplier !== "number" || !Number.isFinite(salesMultiplier) || salesMultiplier <= 0) throw new TypeError("salesMultiplier must be positive");
      const customerNotes = customerNotesFromInput(body.customerNotes);
      const internalNotes = internalNotesFromInput(body.internalNotes);
      const orderDiscountPercent = orderDiscountPercentFromInput(body.orderDiscountPercent);
      const discountReason = discountReasonFromInput(body.discountReason, hasQuotationDiscount(items, orderDiscountPercent));
      const salesTerms = salesTermsForQuotation(body.salesTerms);
      const paymentTermsReason = paymentTermsReasonFromInput(
        body.paymentTermsReason, requiresSalesManagerPaymentApproval(salesTerms));
      const salesTermsPresetId = await resolvePersonalTermsPresetId(body.salesTermsPresetId, request.auth!.userId);
      const now = new Date();
      const customerName = body.customerName.trim().slice(0, 200);
      const duplicateWarning = await findDuplicateSkuWarning(customerName, items);
      const duplicateWarningRecipients = duplicateWarning
        ? await salesApprovalNotificationRecipients(request.auth!.userId) : [];
      if (duplicateWarning && duplicateWarningRecipients.length === 0) {
        response.status(409).json({ error: "Duplicate RFQ detected, but no active Sales approver is available to receive the warning." });
        return;
      }
      const projectName = typeof body.projectName === "string" ? body.projectName.trim().slice(0, 200) : null;
      const customerType = body.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY";
      const assignedManagerId = await requireTechnicalManagerAssigneeId();
      const fallbackApprovalStatus = "UNCONFIGURED";
      const fallbackStage = "TECHNICAL";
      const rfqCode = `TDSW-${now.getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
      const quantitySqm = items.filter((item) => isSquareMeterUnit(item.quantityUnit)).reduce((sum, item) => sum + item.quantity, 0);
      const snapshot = { metadata: { projectName, customerType, customerNotes, internalNotes, discountReason, paymentTermsReason, quotationExportPresentation,
        salesTerms, legalTerms: legalTermsFromSalesTerms(salesTerms), salesTermsPresetId: salesTermsPresetSelection(body.salesTermsPresetId, salesTermsPresetId),
        orderDiscountPercent, duplicateWarning, manualReviewRequired: true, calculated: false,
        pricingNote: "No automatic price was calculated because required master data is incomplete." },
        quotation: { items, requestedSalesMultiplier: salesMultiplier } };
      const { quotation: created, duplicateNotification } = await prisma.$transaction(async (tx) => {
        await validateActiveUser(tx, request.auth!.userId, "Tài khoản tạo báo giá");
        await validateTermsPresetInTransaction(tx, salesTermsPresetId, request.auth!.userId);
        if (assignedManagerId) await validateActiveUser(tx, assignedManagerId, "Người duyệt hoặc trưởng nhóm");
        const quotation = await tx.rfqQuotation.create({ data: {
          rfqCode, customerName, productCategory: items.length === 1 ? items[0].productFamily : "MULTI_ITEM",
          specType: items.length === 1 ? items[0].productSpec : "MIXED",
          woodFaceType: items.length === 1 ? items[0].woodFaceType ?? "UNSPECIFIED" : "MULTI",
          subFramePackage: items.length === 1 ? items[0].subFramePackage ?? null : null,
          areaSqm: quantitySqm, quantity: items.length === 1 ? items[0].quantity : quantitySqm,
          quantityUnit: items.length === 1 ? items[0].quantityUnit : quantitySqm > 0 ? "m²" : "LOT",
          costingProfileCode: null, costingProfileSnapshotJson: stringifyWithBigInt(snapshot), internalNotes, customerNotes,
          salesMultiplier, orderDiscountPercent, discountReason, salesTermsPresetId,
          calculatedFactoryCost: 0, proposedPriceVnd: 0, approvalStatus: fallbackApprovalStatus, slaStatus: calculateSlaStatus(calculateSlaDeadline(now), now),
          createdByUserId: request.auth!.userId, assignedManagerId, createdAt: now,
          slaDeadline: calculateSlaDeadline(now), estimateSlaDeadline: estimateSlaDeadlineFrom(now), currentStageDepartment: fallbackStage,
          stageStartedAt: now, stageDeadline: stageDeadlineFrom(now),
        } });
        const note = `MANUAL_REVIEW_REQUIRED: missing costing data; no price calculated; items=${items.length}`;
        await tx.rfqStatusLog.create({ data: { rfqId: quotation.id, fromDepartment: "SALES", toDepartment: fallbackStage, entryTime: now,
          actionType: "STAGE_START", actionNote: note, actionByUserId: request.auth!.userId } });
        const duplicateNotification = duplicateWarning
          ? await createDuplicateWarningNotifications(tx, quotation, customerName, duplicateWarning, duplicateWarningRecipients, now)
          : null;
        const versionSnapshot = stringifyWithBigInt({ ...snapshot, quotation });
        await tx.rfqVersionHistory.create({ data: { quotationId: quotation.id, version: quotation.quoteVersion,
          changedByUserId: request.auth!.userId, changeNote: "Yêu cầu xử lý thủ công; chưa tính giá do thiếu dữ liệu cấu hình.", snapshotJson: versionSnapshot } });
        return { quotation, duplicateNotification };
      });
      logger.info({ event: "RFQ_MANUAL_REVIEW_REQUEST_CREATED", rfqId: created.id, rfqCode: created.rfqCode,
        itemCount: items.length, currentStageDepartment: fallbackStage, assignedManagerId,
        duplicateWarning: duplicateWarning ? { rfqCode: duplicateWarning.rfqCode,
          matchPercent: duplicateWarning.matchPercent, notifiedManagers: duplicateWarningRecipients.length } : null,
        actorUserId: request.auth!.userId });
      response.status(201).json(salesDataMask({
        ...created,
        status: fallbackApprovalStatus,
        approvalStatus: fallbackApprovalStatus,
        items,
        isCalculated: false,
        proposedPriceVnd: undefined,
        proposedTotalVnd: undefined,
        message: "Đã gửi yêu cầu xử lý thủ công. Hệ thống chưa tính giá vì còn thiếu dữ liệu cấu hình.",
      }, request.auth!.role));
      return;
    }
    if (!Array.isArray(body.items) && body.customSpec !== true && typeof body.productProfileCode !== "string") {
      response.status(410).json({ success: false, status: "UNCONFIGURED",
        error: "Legacy catalog quotation creation is disabled. Select an exact active ProductCostingProfile or submit a manual review." });
      return;
    }
    const approvalPolicy = await loadApprovalPolicy(prisma);
    if (Array.isArray(body.items)) {
      const nonSelectableProfiles = await findNonSelectableProfileCodes(body.items);
      if (nonSelectableProfiles.length) {
        response.status(422).json({ error: "Legacy pricing profiles are retained for existing quotations and cannot be selected in a new quotation" });
        return;
      }
      const firstItemInput = isRecord(body.items[0]) ? body.items[0] : {};
      const requestedMultiplier = body.salesMultiplier ?? firstItemInput.salesMultiplier ?? firstItemInput.multiplier ?? 1;
      if (typeof requestedMultiplier !== "number" || !Number.isFinite(requestedMultiplier) || requestedMultiplier <= 0) {
        response.status(400).json({ error: "salesMultiplier must be a positive finite number" }); return;
      }
      const itemsInput = body.items.map((item: unknown) => isRecord(item) && item.lineDiscountPercent === undefined
        ? { ...item, multiplier: requestedMultiplier, salesMultiplier: requestedMultiplier } : item);
      const orderDiscountPercent = orderDiscountPercentFromInput(body.orderDiscountPercent);
      const { items, totals, customSpecPending, feasibilityRecommendations } = await calculateMultiItemRows(
        itemsInput, body.vatRate ?? 0.08, body.useMasterOverrides === true, approvalPolicy, orderDiscountPercent,
        quotationFeesVnd(quotationExportPresentation));
      const discountReason = discountReasonFromInput(body.discountReason,
        hasQuotationDiscount(items, orderDiscountPercent) && totals.approvalStatus !== "AUTO_APPROVED");
      const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
      if (!customerName) throw new TypeError("customerName is required");
      const now = new Date();
      const projectName = typeof body.projectName === "string" ? body.projectName.trim().slice(0, 200) : null;
      const customerType = body.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY";
      const duplicateWarning = await findDuplicateSkuWarning(customerName, items);
      const duplicateWarningRecipients = duplicateWarning
        ? await salesApprovalNotificationRecipients(request.auth!.userId) : [];
      if (duplicateWarning && duplicateWarningRecipients.length === 0) {
        response.status(409).json({ error: "Duplicate RFQ detected, but no active Sales approver is available to receive the warning." });
        return;
      }
      const deadline = calculateSlaDeadline(now, typeof body.requestedDeadline === "string" ? body.requestedDeadline : undefined);
      const estimateDeadline = estimateSlaDeadlineFrom(now);
      const salesTerms = salesTermsForQuotation(body.salesTerms);
      const requiresDepositApproval = requiresSalesManagerPaymentApproval(salesTerms);
      const paymentTermsReason = paymentTermsReasonFromInput(body.paymentTermsReason, requiresDepositApproval);
      const calculatedApprovalStatus = customSpecPending ? "PENDING_PRICING"
        : applyPaymentApprovalRoute(totals.approvalStatus, salesTerms);
      const salesRoute = customSpecPending
        ? null
        : await resolveSalesApprovalRoute(calculatedApprovalStatus, request.auth!.userId, request.auth!.role);
      const approvalStatus = salesRoute?.approvalStatus ?? calculatedApprovalStatus as ApprovalStatus;
      const initialStage = customSpecPending ? "TECHNICAL" : salesRoute!.currentStageDepartment;
      const assignedManagerId = customSpecPending
        ? await requireTechnicalManagerAssigneeId()
        : salesRoute!.assignedManagerId;
      const subtotalVnd = totals.subtotalVnd;
      const first = items[0];
      const weightedBasePrice = items.reduce((sum, item) => sum + item.baseUnitPrice * item.quantity, 0);
      const weightedCost = items.reduce((sum, item) => sum + (item.factoryCostVnd ?? 0) * item.quantity, 0);
      const weightedMaterialCost = items.reduce((sum, item) => sum + (item.directMaterialCostVnd ?? 0) * item.quantity, 0);
      // Reconstruct the weighted baseline from unrounded per-item anchors;
      // using rounded customer prices here can manufacture a false 54.07%.
      const weightedExactBasePrice = items.reduce((sum, item) => {
        const material = (item.directMaterialCostVnd ?? 0) * item.quantity;
        return sum + (item.baselineCostPriceRatio > 0 ? material / item.baselineCostPriceRatio : 0);
      }, 0);
      const weightedBaselineRatio = weightedExactBasePrice > 0
        ? weightedMaterialCost / weightedExactBasePrice : first.baselineCostPriceRatio;
      const weightedLaborCost = items.reduce((sum, item) => sum + ((item.directMaterialCostVnd ?? 0) / item.baselineCostPriceRatio)
        * item.quantity * ((item.laborRatePercent ?? (item.finishingOption === "UNFINISHED" ? 6 : 7.5)) / 100), 0);
      const weightedOverheadCost = items.reduce((sum, item) => sum + ((item.directMaterialCostVnd ?? 0) / item.baselineCostPriceRatio)
        * item.quantity * ((item.overheadRatePercent ?? 3.5) / 100), 0);
      const rfqCode = `TDSW-${now.getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
      const customerNotes = customerNotesFromInput(body.customerNotes);
      const internalNotes = internalNotesFromInput(body.internalNotes);
      const salesTermsPresetId = body.salesTermsPresetId === undefined || body.salesTermsPresetId === null
        || body.salesTermsPresetId === "SYSTEM_DEFAULT" || body.salesTermsPresetId === "CUSTOM" ? null : parseId(body.salesTermsPresetId);
      if (body.salesTermsPresetId !== undefined && body.salesTermsPresetId !== null
        && body.salesTermsPresetId !== "SYSTEM_DEFAULT" && body.salesTermsPresetId !== "CUSTOM" && salesTermsPresetId === null) {
        response.status(400).json({ error: "Invalid salesTermsPresetId" }); return;
      }
      if (salesTermsPresetId !== null && !await prisma.salesTermsPreset.findFirst({
        where: { id: salesTermsPresetId, ownerUserId: request.auth!.userId, presetType: "PERSONAL" }, select: { id: true },
      })) {
        response.status(404).json({ error: "Sales terms preset not found" }); return;
      }
      const itemSnapshot = { schemaVersion: 1 as const, vatRate: totals.vatRate,
        orderDiscountPercent: totals.orderDiscountPercent, orderDiscountAmountVnd: totals.orderDiscountAmountVnd,
        subtotalVnd: totals.subtotalVnd, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd, items };
      const versionSnapshot = { metadata: { projectName, customerType, customerNotes, internalNotes, discountReason, paymentTermsReason, quotationExportPresentation,
        salesTerms, legalTerms: legalTermsFromSalesTerms(salesTerms), salesTermsPresetId: salesTermsPresetSelection(body.salesTermsPresetId, salesTermsPresetId),
        customSpecPending, duplicateWarning, multiItemQuote: itemSnapshot, baseTargetPriceVnd: weightedBasePrice },
        quotation: { items, subtotalVnd, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd } };
      const bomRows = [
        ...items.flatMap((item) => (item.bomItems ?? []).map((bom) => ({
          componentCode: typeof bom.componentCode === "string" ? bom.componentCode : undefined,
          componentName: `${item.id} · ${String(bom.componentName ?? item.productSpec)}`,
          costCategory: String(bom.costCategory ?? "OTHER"), thicknessMm: typeof bom.thicknessMm === "number" ? bom.thicknessMm : undefined,
          widthMm: typeof bom.widthMm === "number" ? bom.widthMm : undefined, lengthMm: typeof bom.lengthMm === "number" ? bom.lengthMm : undefined,
          quantityPerSqm: typeof bom.quantityPerSqm === "number" ? bom.quantityPerSqm : 1,
          yieldFactor: typeof bom.yieldFactor === "number" ? bom.yieldFactor : 1,
          netVolumeM3: typeof bom.netVolumeM3 === "number" ? bom.netVolumeM3 : undefined,
          grossVolumeM3: typeof bom.grossVolumeM3 === "number" ? bom.grossVolumeM3 : undefined,
          unitCostVnd: typeof bom.unitCostVnd === "number" ? bom.unitCostVnd : 0,
          totalCostVnd: typeof bom.totalCostVnd === "number" ? bom.totalCostVnd : 0,
        }))),
        ...items.flatMap((item) => item.accessoryItems ?? []).map((accessory) => ({ componentCode: accessory.skuCode,
          componentName: accessory.itemName, costCategory: "HARDWARE_VTP", quantityPerSqm: accessory.quantity, yieldFactor: 1,
          unitCostVnd: accessory.unitPriceVnd, totalCostVnd: accessory.totalCostVnd })),
      ];
      const { quotation: created, duplicateNotification } = await prisma.$transaction(async (tx) => {
        await validateActiveUser(tx, request.auth!.userId, "Tài khoản tạo báo giá");
        await validateTermsPresetInTransaction(tx, salesTermsPresetId, request.auth!.userId);
        if (assignedManagerId) await validateActiveUser(tx, assignedManagerId, "Người duyệt hoặc trưởng nhóm");
        const quotation = await tx.rfqQuotation.create({ data: {
          rfqCode, customerName, productCategory: "MULTI_ITEM", specType: "MIXED", woodFaceType: "MULTI",
          areaSqm: 1, quantity: 1, quantityUnit: "LOT", costingProfileCode: null,
          costingProfileSnapshotJson: stringifyWithBigInt(versionSnapshot), internalNotes, customerNotes,
          salesMultiplier: totals.effectiveSalesMultiplier, orderDiscountPercent, discountReason, salesTermsPresetId,
          calculatedFactoryCost: weightedCost, proposedPriceVnd: subtotalVnd, approvalStatus,
          dealStatus: ["AUTO_APPROVED", "APPROVED"].includes(approvalStatus) ? "PENDING" : null,
          slaStatus: calculateSlaStatus(deadline, now), createdByUserId: request.auth!.userId,
          createdAt: now, slaDeadline: deadline, estimateSlaDeadline: estimateDeadline, currentStageDepartment: initialStage, assignedManagerId, stageStartedAt: now, stageDeadline: stageDeadlineFrom(now),
          bomItems: { create: bomRows },
          costBreakdown: { create: { totalDirectMaterialCostVnd: weightedMaterialCost, directLaborCostVnd: weightedLaborCost, factoryOverheadCostVnd: weightedOverheadCost,
            totalFactoryCostVnd: weightedCost, costPriceRatio: weightedBaselineRatio, proposedPriceVnd: subtotalVnd,
            grossMarginPercent: (1 - weightedCost / Math.max(1, subtotalVnd)) * 100 } },
        } });
        await tx.rfqStatusLog.create({ data: { rfqId: quotation.id, fromDepartment: "SALES", toDepartment: initialStage, entryTime: now,
          actionType: "STAGE_START", actionNote: `${customSpecPending ? "CUSTOM_SPEC_PENDING: " : ""}Multi-item RFQ created (${items.length} items); approval=${approvalStatus}; assigned=${salesRoute?.nextApproverRole ?? "TECHNICAL"}`, actionByUserId: request.auth!.userId } });
        if (assignedManagerId) {
          const recipientTitle = initialStage === "TECHNICAL"
            ? `Cần thẩm định báo giá ${quotation.rfqCode}`
            : initialStage === "EXECUTIVE"
              ? `Báo giá chờ Tổng Giám đốc duyệt: ${quotation.rfqCode}`
              : `Báo giá chờ Trưởng nhóm duyệt: ${quotation.rfqCode}`;
          if (approvalStatus === "PENDING_EXEC") {
            await persistExecutiveApprovalFanout(
              tx,
              request.auth!.userId,
              quotation,
              `created:${quotation.id}:stage:${initialStage}`,
              recipientTitle,
              `Khách hàng ${customerName}. Giá thấp hơn giá cơ sở nên cần Tổng Giám đốc / Chủ tịch duyệt.`,
            );
          } else {
          await persistDirectRfqNotification(
            tx,
            assignedManagerId,
            request.auth!.userId,
            quotation,
            `created:${quotation.id}:stage:${initialStage}`,
            recipientTitle,
            `Khách hàng ${customerName}. Đơn có ${items.length} hạng mục và đã được chuyển đến công đoạn ${initialStage === "SALES" ? "Kinh doanh" : initialStage === "TECHNICAL" ? "Kỹ thuật" : initialStage === "EXECUTIVE" ? "Tổng Giám đốc" : initialStage}.`,
            "APPROVAL",
            true,
          );
          }
        }
        await tx.rfqVersionHistory.create({ data: { quotationId: quotation.id, version: quotation.quoteVersion, changedByUserId: request.auth!.userId,
          changeNote: "Initial multi-item RFQ snapshot", snapshotJson: stringifyWithBigInt({ ...versionSnapshot, quotation }) } });
        const duplicateNotification = duplicateWarning
          ? await createDuplicateWarningNotifications(tx, quotation, customerName, duplicateWarning, duplicateWarningRecipients, now)
          : null;
        if (hasQuotationDiscount(items, orderDiscountPercent)) {
          await tx.rfqDiscountAudit.create({ data: { quotationId: quotation.id, actorUserId: request.auth!.userId,
            actorRole: request.auth!.role, action: "SALES_SUBMITTED",
            discountsJson: stringifyWithBigInt({ orderDiscountPercent, items: items.map((item) => ({
              id: item.id, lineDiscountPercent: item.lineDiscountPercent ?? 0,
            })) }), discountReason } });
        }
        return { quotation, duplicateNotification };
      });
      logger.info({ event: "RFQ_CREATED_COSTING_SNAPSHOT", rfqId: created.id, rfqCode: created.rfqCode, itemCount: items.length,
        directMaterialCostVnd: weightedMaterialCost, factoryCostVnd: weightedCost, baseTargetPriceVnd: weightedBasePrice,
        baselineCostPriceRatio: weightedBaselineRatio, salesMultiplier: totals.effectiveSalesMultiplier, proposedPriceVnd: subtotalVnd,
        approvalStatus, duplicateWarning: duplicateWarning ? { rfqCode: duplicateWarning.rfqCode,
          matchPercent: duplicateWarning.matchPercent, notifiedManagers: duplicateWarningRecipients.length } : null,
        actorUserId: request.auth!.userId,
        requestId: request.header("x-idempotency-key")?.trim() || undefined });
      response.status(201).json(salesDataMask({ ...created, status: customSpecPending ? "CUSTOM_SPEC_PENDING" : approvalStatus, isProvisional: customSpecPending,
        items, feasibilityRecommendations, subtotalVnd, vatRate: totals.vatRate, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd,
        listSubtotalVnd: totals.listSubtotalVnd, lineDiscountedSubtotalVnd: totals.lineDiscountedSubtotalVnd,
        orderDiscountPercent: totals.orderDiscountPercent, orderDiscountAmountVnd: totals.orderDiscountAmountVnd,
        proposedTotalVnd: totals.grandTotalVnd, baseTargetPriceVnd: weightedBasePrice, firstItemId: first.id }, request.auth!.role));
      return;
    }
    if (body.customSpec === true || typeof body.productProfileCode === "string") {
      await createFromCostingProfile(request, response, body, approvalPolicy);
      return;
    }
    const requiredStrings = ["customerName", "productCategory", "specType", "woodFaceType"] as const;
    for (const field of requiredStrings) {
      if (typeof body[field] !== "string" || !(body[field] as string).trim()) throw new TypeError(`${field} is required`);
    }
    if (typeof body.areaSqm !== "number" || !Number.isFinite(body.areaSqm) || body.areaSqm <= 0) {
      throw new TypeError("areaSqm must be a positive number");
    }
    const productDimensions = readProductDimensions(body, body.areaSqm);
    const multiplier = body.salesMultiplier === undefined ? 1 : body.salesMultiplier;
    if (typeof multiplier !== "number" || !Number.isFinite(multiplier) || multiplier <= 0) {
      throw new TypeError("salesMultiplier must be a positive number");
    }
    if (multiplier !== 1) parseLineDiscountPercent((1 - multiplier) * 100);
    const createdAt = new Date();
    const estimateDeadline = estimateSlaDeadlineFrom(createdAt);
    const projectName = typeof body.projectName === "string" ? body.projectName.trim().slice(0, 200) : null;
  const customerType = body.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY";
    const deadline = calculateSlaDeadline(createdAt, body.requestedDeadline as string | undefined);
    const slaStatus = calculateSlaStatus(deadline, createdAt);
    let specInput: FactoryCostSpecInput;
    let bomComponents: CostingBomComponent[];
    let masterVersionSnapshot: RfqVersionSnapshots = { pricing: [], technical: [] };
    if (body.lookupFromCatalog === true) {
      const structureType = body.structureType;
      const woodFaceCode = body.woodFaceCode;
      const supportedStructures = new Set(["2_LAYER", "3_LAYER", "SOLID"]);
      const supportedFaces = new Set(["201-0000013", "201-0000124", "201-0000003"]);
      const supportedCategories = new Set(["INDOOR_FLOORING", "INDOOR_WALL_CEILING", "OUTDOOR_DECKING", "OUTDOOR_WALL"]);
      const frame = body.subFramePackage ?? "NONE";
      if (frame !== "NONE" && (typeof frame !== "string" || !/^VTP[1-6]$/.test(frame))) {
        response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Chưa có đơn giá phù hợp cho gói VTP này; P. Báo giá cần xác nhận vật tư và đơn giá." }); return;
      }
      if (typeof structureType !== "string" || !supportedStructures.has(structureType)
        || typeof woodFaceCode !== "string" || !supportedFaces.has(woodFaceCode)
        || (frame !== "NONE" && (typeof frame !== "string" || !/^VTP[1-6]$/.test(frame)))
        || typeof body.productCategory !== "string" || !supportedCategories.has(body.productCategory)
        || typeof body.thicknessMm !== "number" || ![9, 12, 13, 15, 18, 21, 27].includes(body.thicknessMm)) {
        response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Cấu hình này chưa được cập nhật Định mức/Đơn giá. Yêu cầu báo giá đã chuyển tới P. Kỹ thuật & P. Báo giá.", missing: ["Approved product configuration"] }); return;
      }
      const approvedThickness = structureType === "2_LAYER" ? [12, 13] : structureType === "3_LAYER" ? [18] : [typeof body.solidThicknessM === "number" ? body.solidThicknessM * 1000 : 0];
      if (body.productCategory !== "INDOOR_FLOORING" || !approvedThickness.includes(body.thicknessMm as number)) {
        response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Cấu hình này chưa được cập nhật Định mức/Đơn giá. Yêu cầu báo giá đã chuyển tới P. Kỹ thuật & P. Báo giá.", missing: ["Approved product configuration"] }); return;
      }
      const codes = [woodFaceCode, "205-0000042", "201-0000003", "222-0000010", "222-0000008", ...(frame === "NONE" ? [] : [frame])];
      const [priceRows, norms] = await Promise.all([
        prisma.priceBank.findMany({ where: { materialCode: { in: codes }, status: "ACTIVE", isActive: true }, orderBy: { updatedAt: "desc" } }),
        prisma.technicalNorm.findMany({ where: { structureType: { in: ["2_LAYER", "3_LAYER", "SOLID", "PLYWOOD"] }, status: "ACTIVE", isActive: true }, orderBy: { updatedAt: "desc" } }),
      ]);
      masterVersionSnapshot = versionsFromMasterRows(priceRows, norms);
      const prices = priceRows.flatMap((price) => price.unit === null || price.unitPriceVnd === null ? [] : [{ materialCode: price.materialCode, unit: price.unit, unitPriceVnd: price.unitPriceVnd }]);
      const resolved = resolveConfigToCostComponents({
        structureType: structureType as "2_LAYER" | "3_LAYER" | "SOLID",
        woodFaceType: ({ "201-0000013": "ASH", "201-0000124": "OAK", "201-0000003": "THERMO_PINE" } as const)[woodFaceCode as "201-0000013" | "201-0000124" | "201-0000003"],
        productCategory: body.productCategory as "INDOOR_FLOORING",
        thicknessMm: body.thicknessMm as number,
        subFramePackage: frame as "NONE" | "VTP1" | "VTP2" | "VTP3" | "VTP4" | "VTP5" | "VTP6", prices, norms,
        solidThicknessM: typeof body.solidThicknessM === "number" ? body.solidThicknessM : undefined,
      });
      if (!resolved.isCalculated) {
        response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Cấu hình này chưa được cập nhật Định mức/Đơn giá. Yêu cầu báo giá đã chuyển tới P. Kỹ thuật & P. Báo giá.", missing: resolved.missing }); return;
      }
      specInput = resolved.specInput;
      bomComponents = resolved.bomComponents;
    } else {
      response.status(400).json({ error: "Catalog-based calculation is required for Sales users" }); return;
    }
    const breakdown = calculateFactoryCost(specInput);
    const [pricing, exchangeRate] = await Promise.all([
      prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } }),
      prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
    ]);
    const costPriceRatio = pricing?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
    const costing = calculateQuotationCosting({ directMaterialCostVnd: breakdown.directCostPerSqm, costPriceRatio,
      laborRate: specInput.laborRate, salesMultiplier: multiplier, quantity: body.areaSqm as number });
    const proposedPriceVnd = costing.proposedPriceVnd;
    const totalOrderValue = calculateTotalOrderValue(proposedPriceVnd, body.areaSqm);
    const baseTargetPriceVnd = costing.baseTargetPriceVnd;
    const salesTerms = salesTermsForQuotation(body.salesTerms);
    const requiresDepositApproval = requiresSalesManagerPaymentApproval(salesTerms);
    const paymentTermsReason = paymentTermsReasonFromInput(body.paymentTermsReason, requiresDepositApproval);
    const discountReason = discountReasonFromInput(body.discountReason, multiplier < 1);
    const baseApprovalStatus = resolveRfqApprovalStatus(1, multiplier, approvalPolicy);
    const salesRoute = await resolveSalesApprovalRoute(
      applyPaymentApprovalRoute(baseApprovalStatus, salesTerms), request.auth!.userId, request.auth!.role,
    );
    const approvalStatus = salesRoute.approvalStatus;
    const initialStage = salesRoute.currentStageDepartment;
    const assignedManagerId = salesRoute.assignedManagerId;
    const costBreakdown = buildCostBreakdown({ bomComponents, directCostPerSqm: breakdown.directCostPerSqm,
      factoryCostPerSqm: breakdown.factoryCostPerSqm, proposedPriceVnd, costPriceRatio,
      exchangeRateUsd: exchangeRate?.numberValue ?? 26_100, salesMultiplier: multiplier, laborRate: specInput.laborRate });
    const rfqCode = `TDSW-${createdAt.getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const quotation = await prisma.$transaction(async (tx) => {
      const created = await tx.rfqQuotation.create({
      data: {
        rfqCode,
        customerName: body.customerName as string,
        productCategory: body.productCategory as string,
        specType: body.specType as string,
        woodFaceType: body.woodFaceType as string,
        subFramePackage: typeof body.subFramePackage === "string" ? body.subFramePackage : null,
        areaSqm: body.areaSqm as number,
        costingProfileSnapshotJson: mergeRfqSnapshot(null, {
          projectName, customerType, quotationExportPresentation,
          baseTargetPriceVnd: costing.baseTargetPriceVnd,
          salesMultiplier: multiplier, proposedPriceVnd,
          discountPercent: (1 - multiplier) * 100,
          discountAmountVnd: (costing.baseTargetPriceVnd - proposedPriceVnd) * (body.areaSqm as number),
          salesTerms, paymentTermsReason, legalTerms: legalTermsFromSalesTerms(salesTerms), discountReason,
        }, masterVersionSnapshot),
        salesMultiplier: multiplier,
        discountReason,
        calculatedFactoryCost: breakdown.factoryCostPerSqm,
        proposedPriceVnd,
        approvalStatus,
        slaStatus,
        createdByUserId: request.auth!.userId,
        assignedManagerId,
        createdAt,
        slaDeadline: deadline,
        estimateSlaDeadline: estimateDeadline,
        currentStageDepartment: initialStage,
        stageStartedAt: createdAt,
        stageDeadline: stageDeadlineFrom(createdAt),
        isPriority: false,
        bomItems: { create: [...bomComponents.map((item) => ({
          componentCode: item.componentCode,
          componentName: item.componentName,
          costCategory: item.costCategory,
          thicknessMm: item.thicknessMm,
          quantityPerSqm: item.quantityPerSqm ?? 1,
          widthMm: null,
          lengthMm: null,
          yieldFactor: item.yieldFactor,
          netVolumeM3: item.netVolumeM3,
          grossVolumeM3: item.grossVolumeM3,
          chemicalTreatment: null,
          glueType: item.glueType,
          glueNormKgM2: item.glueNormKgM2,
          paintType: item.paintType,
          paintAreaM2: item.paintAreaM2,
          unitCostVnd: item.unitCostVnd,
          totalCostVnd: item.totalCostVnd,
        })), ...(productDimensions ? [createProductDimensionBomItem(productDimensions, body.areaSqm as number)] : [])] },
        costBreakdown: { create: costBreakdown },
      } });
      await tx.rfqStatusLog.create({ data: {
        rfqId: created.id, fromDepartment: "SALES", toDepartment: initialStage, entryTime: createdAt,
        actionType: "STAGE_START", actionNote: `Sales submitted RFQ; ${salesRoute.nextApproverRole} review started (BOM and baseline costing are already calculated)`,
        actionByUserId: request.auth!.userId,
      } });
      if (assignedManagerId) {
        if (approvalStatus === "PENDING_EXEC") {
          await persistExecutiveApprovalFanout(
            tx,
            request.auth!.userId,
            created,
            `created:${created.id}:stage:${initialStage}`,
            `Báo giá chờ TGĐ / Chủ tịch duyệt: ${created.rfqCode}`,
            `Khách hàng ${body.customerName as string}. Giá thấp hơn giá cơ sở nên cần Tổng Giám đốc / Chủ tịch duyệt.`,
          );
        } else {
          await persistDirectRfqNotification(
            tx,
            assignedManagerId,
            request.auth!.userId,
            created,
            `created:${created.id}:stage:${initialStage}`,
            initialStage === "EXECUTIVE"
              ? `Báo giá chờ Tổng Giám đốc duyệt: ${created.rfqCode}`
              : `Báo giá chờ duyệt: ${created.rfqCode}`,
            `Khách hàng ${body.customerName as string}. Báo giá đã được chuyển đến công đoạn ${initialStage === "SALES" ? "Kinh doanh" : initialStage === "EXECUTIVE" ? "Tổng Giám đốc" : initialStage}.`,
            "APPROVAL",
            true,
          );
        }
      }
      await tx.rfqVersionHistory.create({ data: {
        quotationId: created.id, version: created.quoteVersion, changedByUserId: request.auth!.userId,
        changeNote: "Initial quotation snapshot",
        snapshotJson: stringifyWithBigInt({ quotation: created, metadata: { projectName, customerType, customerNotes: customerNotesFromInput(body.customerNotes) }, versionSnapshots: masterVersionSnapshot, bomItems: [...bomComponents, ...(productDimensions ? [createProductDimensionBomItem(productDimensions, body.areaSqm as number)] : [])], costBreakdown }),
      } });
      return created;
    });
  logger.info({ event: "RFQ_CREATED_COSTING_SNAPSHOT", rfqId: quotation.id, rfqCode: quotation.rfqCode, itemCount: 1,
    directMaterialCostVnd: breakdown.directCostPerSqm, factoryCostVnd: breakdown.factoryCostPerSqm,
    baseTargetPriceVnd, baselineCostPriceRatio: costPriceRatio, salesMultiplier: multiplier,
    proposedPriceVnd, approvalStatus, exchangeRateUsd: exchangeRate?.numberValue ?? null, actorUserId: request.auth!.userId,
    requestId: request.header("x-idempotency-key")?.trim() || undefined });
    const result = {
      ...quotation,
      totalOrderValue: calculateTotalOrderValue(proposedPriceVnd, body.areaSqm),
    };
    response.status(201).json(salesDataMask(result, request.auth!.role));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error
      && error.code === "QUOTATION_REFERENCE_STALE") {
      response.status(409).json({
        error: error instanceof Error ? error.message : "Dữ liệu tham chiếu của báo giá đã thay đổi. Vui lòng tải lại dữ liệu.",
        code: "QUOTATION_REFERENCE_STALE",
      });
      return;
    }
    if (error && typeof error === "object" && "code" in error
      && error.code === "IMPORT_ELIGIBILITY_INVALID") {
      response.status(503).json({ error: "Master Data eligibility is unavailable or stale. Quotation creation is disabled." });
      return;
    }
    if (error && typeof error === "object" && "code" in error
      && error.code === "COSTING_DATA_UNAVAILABLE" && error instanceof Error) {
      response.status(422).json({ success: false, isCalculated: false,
        status: "status" in error && error.status === "AMBIGUOUS_PROFILE" ? "AMBIGUOUS_PROFILE" : "UNCONFIGURED",
        message: error.message });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      const meta = error.meta as { field_name?: string; fieldName?: string } | undefined;
      const fieldName = meta?.field_name ?? meta?.fieldName ?? "";
      const kind = quotationForeignKeyKind({ fieldName, meta: error.meta });
      const requestId = request.header("x-idempotency-key")?.trim()
        || (typeof request.body === "object" && request.body && "clientRequestId" in request.body
          ? String(request.body.clientRequestId) : "");
      logger.warn({
        event: "RFQ_CREATE_FOREIGN_KEY_REJECTED",
        actorUserId: request.auth!.userId.toString(),
        fieldName,
        prismaMeta: error.meta,
        orderDiscountPercent: isRecord(request.body) && typeof request.body.orderDiscountPercent === "number"
          ? request.body.orderDiscountPercent : undefined,
        model: "RfqQuotation",
        operation: "create",
        transactionStep: "Prisma transaction",
        foreignKeyKind: kind,
        requestId: requestId || undefined,
      });
      const authenticatedUser = await prisma.user.findUnique({
        where: { id: request.auth!.userId },
        select: { id: true, isActive: true },
      });
      if (!authenticatedUser?.isActive) {
        response.status(401).json({ error: "Phiên đăng nhập đã hết hạn hoặc tài khoản không còn hoạt động. Vui lòng đăng nhập lại." });
        return;
      }
      response.status(409).json({
        error: quotationForeignKeyMessage(kind),
        code: kind === "UNKNOWN" ? "QUOTATION_REFERENCE_STALE" : `QUOTATION_REFERENCE_STALE_${kind}`,
      });
      return;
    }
    response.status(400).json({ error: error instanceof Error ? error.message : "Unable to create quotation" });
  }
});

router.post("/:id/lock", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  if (request.auth!.role !== "PRICING_MANAGER") { response.status(403).json({ error: "Pricing manager role required" }); return; }
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const now = new Date();
  try {
    const quotation = await prisma.$transaction(async (tx) => {
      const current = await tx.rfqQuotation.findUnique({ where: { id }, select: { id: true, rfqCode: true, isLocked: true, approvalStatus: true, dealStatus: true } });
      if (!current) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
      if (isClosedQuotationStatus(current.approvalStatus, current.dealStatus)) {
        throw Object.assign(new Error(closedQuotationReadOnlyMessage(current.dealStatus ?? current.approvalStatus)), { statusCode: 409 });
      }
      const locked = await tx.rfqQuotation.update({ where: { id }, data: { isLocked: true, lockedAt: now, lockedByUserId: request.auth!.userId } });
      await tx.rfqStatusLog.create({ data: { rfqId: id, entryTime: now, exitTime: now, durationMinutes: 0, actionType: "QUOTE_LOCKED",
        actionNote: `Quotation locked by Pricing Manager ${request.auth!.userId}`, actionByUserId: request.auth!.userId } });
      return locked;
    });
    response.json({ success: true, quotation });
  } catch (error) {
    const statusCode = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 400;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : "Unable to lock quotation" });
  }
});

router.post("/:id/unlock", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  if (request.auth!.role !== "PRICING_MANAGER") { response.status(403).json({ error: "Pricing manager role required" }); return; }
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const now = new Date();
  try {
    const quotation = await prisma.$transaction(async (tx) => {
      const current = await tx.rfqQuotation.findUnique({ where: { id }, select: { id: true, rfqCode: true, isLocked: true, approvalStatus: true, dealStatus: true } });
      if (!current) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
      if (isClosedQuotationStatus(current.approvalStatus, current.dealStatus)) {
        throw Object.assign(new Error(closedQuotationReadOnlyMessage(current.dealStatus ?? current.approvalStatus)), { statusCode: 409 });
      }
      const unlocked = await tx.rfqQuotation.update({ where: { id }, data: { isLocked: false, lockedAt: null, lockedByUserId: null } });
      await tx.rfqStatusLog.create({ data: { rfqId: id, entryTime: now, exitTime: now, durationMinutes: 0, actionType: "QUOTE_UNLOCKED",
        actionNote: `Quotation unlocked by Pricing Manager ${request.auth!.userId}`, actionByUserId: request.auth!.userId } });
      return unlocked;
    });
    response.json({ success: true, quotation });
  } catch (error) {
    const statusCode = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 400;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : "Unable to unlock quotation" });
  }
});

router.post("/:id/reprice-latest", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["PRICING_MANAGER", "SYSTEM_ADMIN"].includes(role)) { response.status(403).json({ error: "Chỉ Trưởng phòng Báo giá hoặc Admin được tính lại RFQ theo bảng giá mới" }); return; }
  const id = parseId(request.params.id);
  const reason = typeof request.body?.reason === "string" ? request.body.reason.trim().slice(0, 500) : "";
  if (id === null || reason.length < 5) { response.status(400).json({ error: "Cần mã RFQ hợp lệ và lý do tính lại giá (ít nhất 5 ký tự)" }); return; }
  try {
    const current = await prisma.rfqQuotation.findUnique({ where: { id }, include: { createdBy: { select: { role: true, managerId: true } }, bomItems: true, costBreakdown: true } });
    if (!current) { response.status(404).json({ error: "Không tìm thấy RFQ" }); return; }
    if (isClosedQuotationStatus(current.approvalStatus, current.dealStatus)) {
      response.status(409).json({ error: closedQuotationReadOnlyMessage(current.dealStatus ?? current.approvalStatus) }); return;
    }
    if (current.isLocked) { response.status(409).json({ error: "RFQ đang bị khóa. Hãy mở khóa trước khi tính lại giá." }); return; }
    const approvalPolicy = await loadApprovalPolicy(prisma);
    const rootSnapshot = readRfqSnapshot(current.costingProfileSnapshotJson);
    const metadata = isRecord(rootSnapshot.metadata) ? rootSnapshot.metadata : {};
    const multiSnapshot = readMultiItemSnapshot(current.costingProfileSnapshotJson);
    let items: RfqItem[] = [];
    let subtotalVnd: number;
    let vatRate: 0 | 0.08 | 0.1 = 0.08;
    let vatVnd = 0;
    let grandTotalVnd: number;
    let baseTargetPriceVnd: number;
    let directMaterialCostVnd: number;
    let factoryCostVnd: number;
    let laborCostVnd: number;
    let overheadCostVnd: number;
    let costPriceRatio: number;
    let proposedPriceVnd: number;
    let approvalStatus: ApprovalStatus;
    let bomRows: Array<Prisma.RfqBomItemUncheckedCreateInput>;
    let costBreakdownData: Prisma.RfqCostBreakdownUncheckedCreateInput;
    let newMetadata: Record<string, unknown> = { ...metadata, lastRepricedAt: new Date().toISOString(), lastRepricedByUserId: request.auth!.userId.toString(), lastRepriceReason: reason };

    if (multiSnapshot) {
      if (multiSnapshot.items.some((item) => item.customSpecPending)) {
        response.status(422).json({ error: "RFQ có quy cách đang chờ thẩm định thủ công; không thể tự đồng bộ giá theo Master." }); return;
      }
      const inputRows = multiSnapshot.items.map((item) => ({
        id: item.id, profileCode: item.profileCode, specificationCode: item.specificationCode,
        treatmentOption: item.treatmentOption, surfaceFinish: item.surfaceFinish, productApplication: item.productApplication,
        quantity: item.quantity, multiplier: item.multiplier ?? current.salesMultiplier,
        finishingOption: item.finishingOption, subFramePackage: item.subFramePackage ?? "NONE", productCategory: item.productFamily,
        accessories: (item.accessoryItems ?? []).map((accessory) => ({ skuCode: accessory.skuCode, quantity: accessory.quantity })),
        ...(typeof item.thicknessMm === "number" && typeof item.widthMm === "number" && typeof item.lengthMm === "number"
          ? { customDimensions: { thicknessMm: item.thicknessMm, widthMm: item.widthMm, lengthMm: item.lengthMm } } : {}),
      }));
      const savedPresentation = quotationExportPresentationFromSnapshot(current.costingProfileSnapshotJson);
      const recalculated = await calculateMultiItemRows(inputRows, multiSnapshot.vatRate, true, approvalPolicy,
        multiSnapshot.orderDiscountPercent, quotationFeesVnd(savedPresentation));
      if (recalculated.customSpecPending) { response.status(422).json({ error: "RFQ có quy cách ngoài chuẩn; cần Kỹ thuật thẩm định trước khi tính lại giá." }); return; }
      items = recalculated.items;
      vatRate = multiSnapshot.vatRate;
      subtotalVnd = recalculated.totals.subtotalVnd;
      vatVnd = recalculated.totals.vatVnd;
      grandTotalVnd = recalculated.totals.grandTotalVnd;
      approvalStatus = recalculated.totals.approvalStatus as ApprovalStatus;
      const weightedBase = items.reduce((sum, item) => sum + item.baseUnitPrice * item.quantity, 0);
      const weightedFactory = items.reduce((sum, item) => sum + (item.factoryCostVnd ?? 0) * item.quantity, 0);
      const weightedMaterial = items.reduce((sum, item) => sum + (item.directMaterialCostVnd ?? 0) * item.quantity, 0);
      const weightedExactBase = items.reduce((sum, item) => sum + ((item.baselineCostPriceRatio > 0 ? (item.directMaterialCostVnd ?? 0) / item.baselineCostPriceRatio : 0) * item.quantity), 0);
      baseTargetPriceVnd = weightedBase;
      directMaterialCostVnd = weightedMaterial;
      factoryCostVnd = weightedFactory;
      costPriceRatio = weightedExactBase > 0 ? weightedMaterial / weightedExactBase : items[0].baselineCostPriceRatio;
      laborCostVnd = items.reduce((sum, item) => sum + ((item.directMaterialCostVnd ?? 0) / item.baselineCostPriceRatio) * item.quantity * ((item.laborRatePercent ?? 7.5) / 100), 0);
      overheadCostVnd = items.reduce((sum, item) => sum + ((item.directMaterialCostVnd ?? 0) / item.baselineCostPriceRatio) * item.quantity * ((item.overheadRatePercent ?? 3.5) / 100), 0);
      proposedPriceVnd = subtotalVnd;
      const multiItemQuote = { schemaVersion: 1 as const, vatRate, subtotalVnd, vatVnd, grandTotalVnd, items };
      newMetadata = { ...newMetadata, multiItemQuote, baseTargetPriceVnd, priceBankSync: "LATEST_MASTER" };
      const bomCreateRows: Prisma.RfqBomItemUncheckedCreateInput[] = [
        ...items.flatMap((item) => (item.bomItems ?? []).map((bom) => ({
          rfqQuotationId: id, componentCode: typeof bom.componentCode === "string" ? bom.componentCode : null,
          componentName: `${item.id} · ${String(bom.componentName ?? item.productSpec)}`, costCategory: String(bom.costCategory ?? "OTHER"),
          thicknessMm: typeof bom.thicknessMm === "number" ? bom.thicknessMm : null, widthMm: typeof bom.widthMm === "number" ? bom.widthMm : null,
          lengthMm: typeof bom.lengthMm === "number" ? bom.lengthMm : null, quantityPerSqm: typeof bom.quantityPerSqm === "number" ? bom.quantityPerSqm : 1,
          yieldFactor: typeof bom.yieldFactor === "number" ? bom.yieldFactor : 1, netVolumeM3: typeof bom.netVolumeM3 === "number" ? bom.netVolumeM3 : null,
          grossVolumeM3: typeof bom.grossVolumeM3 === "number" ? bom.grossVolumeM3 : null, unitCostVnd: typeof bom.unitCostVnd === "number" ? bom.unitCostVnd : 0,
          totalCostVnd: typeof bom.totalCostVnd === "number" ? bom.totalCostVnd : 0,
        }))),
        ...items.flatMap((item) => item.accessoryItems ?? []).map((accessory) => ({ rfqQuotationId: id, componentCode: accessory.skuCode,
          componentName: accessory.itemName, costCategory: "HARDWARE_VTP", quantityPerSqm: accessory.quantity, yieldFactor: 1,
          unitCostVnd: accessory.unitPriceVnd, totalCostVnd: accessory.totalCostVnd })),
      ];
      bomRows = bomCreateRows;
      costBreakdownData = { rfqQuotationId: id, totalDirectMaterialCostVnd: directMaterialCostVnd,
        directLaborCostVnd: laborCostVnd, factoryOverheadCostVnd: overheadCostVnd, totalFactoryCostVnd: factoryCostVnd,
        costPriceRatio, proposedPriceVnd, grossMarginPercent: subtotalVnd > 0 ? (subtotalVnd - factoryCostVnd) / subtotalVnd * 100 : 0 };
    } else {
      if (!current.costingProfileCode || current.productCategory === "MULTI_ITEM") {
        response.status(422).json({ error: "RFQ này không có cấu hình giá trong database để tính lại tự động; vui lòng xử lý theo quy trình thủ công." }); return;
      }
      const profile = await prisma.productCostingProfile.findFirst({ where: { profileCode: current.costingProfileCode, status: "ACTIVE", isActive: true } });
      if (!profile) { response.status(422).json({ error: "Không tìm thấy Product Costing Profile đang hoạt động cho RFQ này." }); return; }
      if (!profile.unit?.trim()) {
        response.status(422).json({ error: "Profile hiện tại chưa có đơn vị tính hợp lệ; RFQ được giữ nguyên để xử lý thủ công." }); return;
      }
      const [rateSetting, ratioSetting] = await Promise.all([
        prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
        prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } }),
      ]);
      const masterRate = rateSetting?.numberValue ?? 26_100;
      const masterRatio = ratioSetting?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
      const calculateAtMultiplier = (multiplier: number) => calculateCostingProfileQuote({ baselineUnitPriceUsd: profile.baselineUnitPriceUsd,
        baselineUnitPriceVnd: profile.baselineUnitPriceVnd, baselineCostVnd: profile.baselineCostVnd, baselineCostUsd: profile.baselineCostUsd,
        sourceExchangeRate: profile.sourceExchangeRate, baselineCostPriceRatio: profile.baselineCostPriceRatio,
        salesMultiplier: multiplier, useMasterOverrides: true, masterExchangeRate: masterRate, masterCostPriceRatio: masterRatio });
      const multiplier = current.salesMultiplier;
      const quote = calculateAtMultiplier(multiplier);
      const baseQuote = calculateAtMultiplier(1);
      if (!quote.isCalculated || quote.costBasisVnd === null || quote.costBasisVnd <= 0) {
        response.status(422).json({ error: "Profile hiện tại không có đủ dữ liệu hoạt động để tính lại; RFQ được giữ nguyên." }); return;
      }
      const profileBom = costingProfileBomItems(profile, quote.costBasisVnd);
      const quantity = current.quantity ?? current.areaSqm;
      subtotalVnd = roundVND(quote.unitPriceVnd * quantity);
      proposedPriceVnd = quote.unitPriceVnd;
      baseTargetPriceVnd = baseQuote.isCalculated ? baseQuote.unitPriceVnd : quote.unitPriceVnd;
      directMaterialCostVnd = quote.costBasisVnd;
      factoryCostVnd = quote.costBasisVnd;
      laborCostVnd = 0;
      overheadCostVnd = 0;
      costPriceRatio = quote.approvalCostPriceRatio;
      vatRate = 0.08;
      vatVnd = roundVND(subtotalVnd * vatRate);
      grandTotalVnd = subtotalVnd + vatVnd;
      approvalStatus = resolveRfqApprovalStatus(1, multiplier, approvalPolicy) as ApprovalStatus;
      bomRows = profileBom.items.map((item) => ({ rfqQuotationId: id, componentCode: null,
        componentName: item.componentName, costCategory: item.costCategory, thicknessMm: item.thicknessMm ?? null,
        widthMm: null, lengthMm: null, quantityPerSqm: item.quantityPerSqm ?? 1, yieldFactor: item.yieldFactor ?? 1,
        netVolumeM3: item.netVolumeM3 ?? null, grossVolumeM3: item.grossVolumeM3 ?? null, chemicalTreatment: item.chemicalTreatment ?? null,
        glueType: item.glueType ?? null, glueNormKgM2: null, paintType: item.paintType ?? null,
        paintAreaM2: item.paintAreaM2 ?? null, unitCostVnd: item.unitCostVnd ?? 0, totalCostVnd: item.totalCostVnd ?? 0 }));
      const grossMarginPercent = proposedPriceVnd > 0 ? (1 - directMaterialCostVnd / proposedPriceVnd) * 100 : 0;
      costBreakdownData = { rfqQuotationId: id, woodCostVnd: profileBom.costByCategory.WOOD_FACE, plywoodCostVnd: profileBom.costByCategory.PLYWOOD,
        thermoCostVnd: profileBom.costByCategory.THERMO_CORE, h3TreatmentCostVnd: 0, glueCostVnd: profileBom.costByCategory.GLUE,
        paintCostVnd: profileBom.costByCategory.PAINT, packagingCostVnd: profileBom.costByCategory.PACKAGING + profileBom.costByCategory.HARDWARE_VTP + profileBom.costByCategory.OTHER,
        totalDirectMaterialCostVnd: directMaterialCostVnd, directLaborCostVnd: 0, factoryOverheadCostVnd: 0,
        totalFactoryCostVnd: factoryCostVnd, costPriceRatio, proposedPriceVnd, grossMarginPercent, operatingCostVnd: 0,
        indirectSalaryCostVnd: 0, financialCostVnd: 0, depreciationCostVnd: 0, contingencyCostVnd: 0,
        ebitCostVnd: profile.baselineEbitPercent === null ? 0 : proposedPriceVnd * profile.baselineEbitPercent / 100, exchangeRateUsd: masterRate };
      newMetadata = { ...newMetadata, baseTargetPriceVnd, activeProfileVersion: profile.profileVersion, priceBankSync: "LATEST_MASTER" };
    }

    approvalStatus = applyPaymentApprovalRoute(approvalStatus, salesTermsFromSnapshot(current.costingProfileSnapshotJson)) as ApprovalStatus;
    const salesRoute = await resolveSalesApprovalRoute(approvalStatus, current.createdByUserId, current.createdBy.role);
    approvalStatus = salesRoute.approvalStatus;
    const now = new Date();
    const nextVersion = incrementQuoteVersion(current.quoteVersion);
    const assignedManagerId = salesRoute.assignedManagerId;
    const destination = salesRoute.currentStageDepartment;
    const updated = await prisma.$transaction(async (tx) => {
      await validateActiveUser(tx, request.auth!.userId, "Tài khoản sửa báo giá");
      await validateTermsPresetInTransaction(tx, current.salesTermsPresetId, current.createdByUserId);
      if (assignedManagerId) await validateActiveUser(tx, assignedManagerId, "Người duyệt hoặc trưởng nhóm");
      const latest = await tx.rfqQuotation.findUnique({ where: { id }, select: { quoteVersion: true, approvalStatus: true, currentStageDepartment: true } });
      if (!latest || latest.quoteVersion !== current.quoteVersion) throw Object.assign(new Error("RFQ đã được cập nhật trong lúc tính lại; tải lại hồ sơ và thử lại."), { statusCode: 409 });
      await ensureImmutableVersionSnapshot(tx, { quotationId: id, version: current.quoteVersion, changedByUserId: request.auth!.userId,
        changeNote: "Bản chụp trước khi đồng bộ với Price Bank mới", snapshotJson: stringifyWithBigInt({ quotation: current, bomItems: current.bomItems, costBreakdown: current.costBreakdown }) });
      await tx.rfqBomItem.deleteMany({ where: { rfqQuotationId: id } });
      for (const bom of bomRows) await tx.rfqBomItem.create({ data: bom });
      const updatedCost = await tx.rfqCostBreakdown.upsert({ where: { rfqQuotationId: id }, update: costBreakdownData, create: costBreakdownData });
      const currentQuoteSnapshot = isRecord(rootSnapshot.quotation) ? rootSnapshot.quotation : {};
      const multiItemQuote = multiSnapshot ? { schemaVersion: 1, vatRate, subtotalVnd, vatVnd, grandTotalVnd, items } : undefined;
      await tx.rfqQuotation.update({ where: { id }, data: {
        calculatedFactoryCost: factoryCostVnd, proposedPriceVnd, salesMultiplier: current.salesMultiplier, quoteVersion: nextVersion,
        approvalStatus, rejectionReason: null, pricingApprovedByUserId: null, pricingApprovedAt: null, executiveApprovedByUserId: null, executiveApprovedAt: null,
        assignedManagerId, currentStageDepartment: latest.currentStageDepartment, completedAt: null, totalDurationMinutes: null,
        estimateSlaDeadline: estimateSlaDeadlineFrom(now), costingProfileSnapshotJson: stringifyWithBigInt({ ...rootSnapshot, metadata: newMetadata,
          quotation: { ...currentQuoteSnapshot, proposedPriceVnd, calculatedFactoryCost: factoryCostVnd, quoteVersion: nextVersion,
            ...(multiItemQuote ? { items, subtotalVnd, vatRate, vatVnd, grandTotalVnd, multiItemQuote } : {}) } }),
      } });
      const nextApprover = salesRoute.nextApproverRole === "SALES_TEAM_LEAD" ? "Trưởng nhóm Kinh doanh"
        : salesRoute.nextApproverRole === "SALES_DIRECTOR" ? "Giám đốc Điều hành và Kinh doanh" : "Tổng Giám đốc";
      await handoffStage(tx, id, destination, now, request.auth!.userId, `Đồng bộ Price Bank mới ${current.quoteVersion} → ${nextVersion}; chuyển tới ${nextApprover} duyệt.`);
      await tx.rfqStatusLog.create({ data: { rfqId: id, fromDepartment: "PRICING", toDepartment: destination ?? "SALES", entryTime: now,
        exitTime: now, durationMinutes: 0, actionType: "PRICING_REPRICE", actionNote: `version=${nextVersion}; reason=${reason}; newBasePrice=${roundVND(baseTargetPriceVnd)}; newPrice=${roundVND(proposedPriceVnd)}; status=${approvalStatus}`, actionByUserId: request.auth!.userId } });
      const finalQuotation = await tx.rfqQuotation.findUniqueOrThrow({ where: { id } });
      const finalBom = await tx.rfqBomItem.findMany({ where: { rfqQuotationId: id }, orderBy: { id: "asc" } });
      const versionSnapshot = stringifyWithBigInt({ ...rootSnapshot, metadata: newMetadata, quotation: finalQuotation, bomItems: finalBom, costBreakdown: updatedCost });
      await tx.rfqQuotation.update({ where: { id }, data: { costingProfileSnapshotJson: versionSnapshot } });
      await tx.rfqVersionHistory.create({ data: { quotationId: id, version: nextVersion, changedByUserId: request.auth!.userId,
        changeNote: `Đồng bộ theo Price Bank hiện hành: ${reason}`, snapshotJson: versionSnapshot } });
      return { ...finalQuotation, quoteVersion: nextVersion };
    });
    logger.info({ event: "RFQ_REPRICED_FROM_LATEST_MASTER", rfqId: id, rfqCode: current.rfqCode, oldVersion: current.quoteVersion,
      newVersion: nextVersion, previousPriceVnd: current.proposedPriceVnd, proposedPriceVnd, baseTargetPriceVnd, approvalStatus,
      actorUserId: request.auth!.userId });
    response.json(salesDataMask({ success: true, quotation: updated, previousPriceVnd: current.proposedPriceVnd,
      proposedPriceVnd, baseTargetPriceVnd, subtotalVnd, vatVnd, grandTotalVnd, approvalStatus }, role));
  } catch (error) {
    const statusCode = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 422;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : "Không thể tính lại RFQ theo bảng giá hiện hành" });
  }
});

router.post("/:id/revise", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (role !== "SALES_STAFF" && role !== "SALES_TEAM_LEAD") { response.status(403).json({ error: "Only the quotation owner can revise it" }); return; }
  const id = parseId(request.params.id);
  const body = request.body;
  const reason = typeof body?.revisionReason === "string" ? body.revisionReason.trim().slice(0, 500) : "";
  if (id === null || !isRecord(body) || !reason) { response.status(400).json({ error: "RFQ id and revision reason are required" }); return; }
  try {
    const authenticatedUser = await prisma.user.findUnique({
      where: { id: request.auth!.userId },
      select: { id: true, isActive: true },
    });
    if (!authenticatedUser?.isActive) {
      response.status(401).json({ error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." });
      return;
    }
    const current = await prisma.rfqQuotation.findUnique({
      where: { id },
      include: { createdBy: { select: { departmentCode: true, role: true, managerId: true } }, bomItems: true, costBreakdown: true },
    });
    if (!current || current.createdBy.departmentCode !== "SALES"
      || !canModifyOwnQuotation(role, request.auth!.userId, current.createdByUserId)) {
      response.status(404).json({ error: "RFQ not found" }); return;
    }
    if (!canReviseQuotationStatus(current.approvalStatus)) {
      response.status(409).json({ error: closedQuotationReadOnlyMessage(current.approvalStatus) }); return;
    }
    if (current.isLocked) { response.status(409).json({ error: "RFQ is locked by Pricing Manager and cannot be revised" }); return; }
    const approvalPolicy = await loadApprovalPolicy(prisma);
    const previousMultiItemSnapshot = readMultiItemSnapshot(current.costingProfileSnapshotJson);
    if (!previousMultiItemSnapshot || !Array.isArray(body.items)) {
      response.status(410).json({ success: false, status: "UNCONFIGURED",
        error: "This legacy quotation has no exact profile snapshot for safe repricing. Create a new profile-backed quotation or submit a manual review." });
      return;
    }
    if (previousMultiItemSnapshot && Array.isArray(body.items)) {
      const requestedMultiplier = body.salesMultiplier ?? current.salesMultiplier;
      if (typeof requestedMultiplier !== "number" || !Number.isFinite(requestedMultiplier) || requestedMultiplier <= 0) {
        throw new TypeError("Hệ số kinh doanh phải là số lớn hơn 0.");
      }
      const incomingItems = body.items.map((item: unknown) => isRecord(item)
        ? { ...item, multiplier: requestedMultiplier, salesMultiplier: requestedMultiplier } : item);
      const orderDiscountPercent = body.orderDiscountPercent === undefined
        ? previousMultiItemSnapshot.orderDiscountPercent : orderDiscountPercentFromInput(body.orderDiscountPercent);
      const presentationInput = quotationExportPresentationFromInput(body.quotationExportPresentation,
        quotationExportPresentationFromSnapshot(current.costingProfileSnapshotJson));
      const { items, totals, customSpecPending } = await calculateMultiItemRows(incomingItems, body.vatRate ?? previousMultiItemSnapshot.vatRate,
        body.useMasterOverrides === true, approvalPolicy, orderDiscountPercent, quotationFeesVnd(presentationInput));
      const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
      if (!customerName) throw new TypeError("Cần nhập tên khách hàng.");
      const projectName = typeof body.projectName === "string" ? body.projectName.trim().slice(0, 200) : null;
      const customerType = body.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY";
      const savedSnapshotForTerms = readRfqSnapshot(current.costingProfileSnapshotJson);
      const savedMetadataForTerms = isRecord(savedSnapshotForTerms.metadata) ? savedSnapshotForTerms.metadata : {};
      const salesTerms = salesTermsForQuotation(body.salesTerms === undefined
        ? salesTermsFromSnapshot(current.costingProfileSnapshotJson) : body.salesTerms);
      const paymentTermsReason = paymentTermsReasonFromInput(
        body.paymentTermsReason === undefined ? savedMetadataForTerms.paymentTermsReason : body.paymentTermsReason,
        requiresSalesManagerPaymentApproval(salesTerms));
      const quotationExportPresentation = await resolveQuotationExportPresentation(presentationInput);
      const salesTermsPresetId = await resolvePersonalTermsPresetId(body.salesTermsPresetId, request.auth!.userId);
      const customerNotes = body.customerNotes === undefined ? current.customerNotes : customerNotesFromInput(body.customerNotes);
      const internalNotes = body.internalNotes === undefined ? current.internalNotes : internalNotesFromInput(body.internalNotes);
      const discountReason = body.discountReason === undefined ? current.discountReason
        : discountReasonFromInput(body.discountReason,
          hasQuotationDiscount(items, orderDiscountPercent) && totals.approvalStatus !== "AUTO_APPROVED");
      if (hasQuotationDiscount(items, orderDiscountPercent) && totals.approvalStatus !== "AUTO_APPROVED" && !discountReason) {
        throw new TypeError("discountReason is required when a line or order discount is greater than 0%");
      }
      const now = new Date();
      const nextVersion = incrementQuoteVersion(current.quoteVersion);
      const requiresDepositApproval = requiresSalesManagerPaymentApproval(salesTerms);
      const calculatedApprovalStatus = customSpecPending ? "PENDING_PRICING"
        : applyPaymentApprovalRoute(totals.approvalStatus, salesTerms);
      const approvalStatus = customSpecPending ? "PENDING_PRICING" as ApprovalStatus
        : salesApprovalStatusForSubmission(calculatedApprovalStatus) as ApprovalStatus;
      if (!approvalStatus) throw Object.assign(new Error("Không xác định được trạng thái duyệt của báo giá."), { statusCode: 409 });
      const assignedManagerId = await requireTechnicalManagerAssigneeId();
      const weightedBasePrice = items.reduce((sum, item) => sum + item.baseUnitPrice * item.quantity, 0);
      const weightedFactoryCost = items.reduce((sum, item) => sum + (item.factoryCostVnd ?? 0) * item.quantity, 0);
      const weightedMaterialCost = items.reduce((sum, item) => sum + (item.directMaterialCostVnd ?? 0) * item.quantity, 0);
      const weightedExactBasePrice = items.reduce((sum, item) => {
        const material = (item.directMaterialCostVnd ?? 0) * item.quantity;
        return sum + (item.baselineCostPriceRatio > 0 ? material / item.baselineCostPriceRatio : 0);
      }, 0);
      const weightedBaselineRatio = weightedExactBasePrice > 0 ? weightedMaterialCost / weightedExactBasePrice : items[0].baselineCostPriceRatio;
      const weightedLaborCost = items.reduce((sum, item) => sum + ((item.directMaterialCostVnd ?? 0) / item.baselineCostPriceRatio)
        * item.quantity * ((item.laborRatePercent ?? (item.finishingOption === "UNFINISHED" ? 6 : 7.5)) / 100), 0);
      const weightedOverheadCost = items.reduce((sum, item) => sum + ((item.directMaterialCostVnd ?? 0) / item.baselineCostPriceRatio)
        * item.quantity * ((item.overheadRatePercent ?? 3.5) / 100), 0);
      const quantitySqm = items.filter((item) => isSquareMeterUnit(item.quantityUnit)).reduce((sum, item) => sum + item.quantity, 0);
      const multiItemQuote = { schemaVersion: 1 as const, vatRate: totals.vatRate, subtotalVnd: totals.subtotalVnd,
        orderDiscountPercent: totals.orderDiscountPercent, orderDiscountAmountVnd: totals.orderDiscountAmountVnd,
        vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd, items };
      const previousSnapshot = readRfqSnapshot(current.costingProfileSnapshotJson);
      const previousMetadata = isRecord(previousSnapshot.metadata) ? previousSnapshot.metadata : {};
      const nextSnapshot = { ...previousSnapshot,
        metadata: { ...previousMetadata, projectName, customerType, customerNotes, internalNotes, discountReason, paymentTermsReason, quotationExportPresentation,
          salesTerms, legalTerms: legalTermsFromSalesTerms(salesTerms), salesTermsPresetId: salesTermsPresetSelection(body.salesTermsPresetId, salesTermsPresetId),
          customSpecPending, multiItemQuote, baseTargetPriceVnd: weightedBasePrice,
          requestedSalesMultiplier: totals.effectiveSalesMultiplier, salesRevisionReason: reason },
        multiItemQuote,
        quotation: { items, subtotalVnd: totals.subtotalVnd, vatRate: totals.vatRate, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd },
      };
      const bomRows = [
        ...items.flatMap((item) => (item.bomItems ?? []).map((bom) => ({
          componentCode: typeof bom.componentCode === "string" ? bom.componentCode : null,
          componentName: `${item.id} · ${String(bom.componentName ?? item.productSpec)}`,
          costCategory: String(bom.costCategory ?? "OTHER"),
          thicknessMm: typeof bom.thicknessMm === "number" ? bom.thicknessMm : null,
          widthMm: typeof bom.widthMm === "number" ? bom.widthMm : null,
          lengthMm: typeof bom.lengthMm === "number" ? bom.lengthMm : null,
          quantityPerSqm: typeof bom.quantityPerSqm === "number" ? bom.quantityPerSqm : 1,
          yieldFactor: typeof bom.yieldFactor === "number" ? bom.yieldFactor : 1,
          netVolumeM3: typeof bom.netVolumeM3 === "number" ? bom.netVolumeM3 : null,
          grossVolumeM3: typeof bom.grossVolumeM3 === "number" ? bom.grossVolumeM3 : null,
          unitCostVnd: typeof bom.unitCostVnd === "number" ? bom.unitCostVnd : 0,
          totalCostVnd: typeof bom.totalCostVnd === "number" ? bom.totalCostVnd : 0,
        }))),
        ...items.flatMap((item) => item.accessoryItems ?? []).map((accessory) => ({ componentCode: accessory.skuCode,
          componentName: accessory.itemName, costCategory: "HARDWARE_VTP", quantityPerSqm: accessory.quantity, yieldFactor: 1,
          unitCostVnd: accessory.unitPriceVnd, totalCostVnd: accessory.totalCostVnd })),
      ];
      const costBreakdownData: Prisma.RfqCostBreakdownUncheckedCreateInput = {
        rfqQuotationId: id, totalDirectMaterialCostVnd: weightedMaterialCost, directLaborCostVnd: weightedLaborCost,
        factoryOverheadCostVnd: weightedOverheadCost, totalFactoryCostVnd: weightedFactoryCost,
        costPriceRatio: weightedBaselineRatio, proposedPriceVnd: totals.subtotalVnd,
        grossMarginPercent: (1 - weightedFactoryCost / Math.max(1, totals.subtotalVnd)) * 100,
      };
      const updated = await prisma.$transaction(async (tx) => {
        await validateActiveUser(tx, request.auth!.userId, "Tài khoản sửa báo giá");
        await validateTermsPresetInTransaction(tx, salesTermsPresetId, request.auth!.userId);
        if (assignedManagerId) await validateActiveUser(tx, assignedManagerId, "Người duyệt hoặc trưởng nhóm");
        const latest = await tx.rfqQuotation.findUnique({ where: { id }, select: { quoteVersion: true, approvalStatus: true } });
        if (!latest || latest.quoteVersion !== current.quoteVersion || latest.approvalStatus !== current.approvalStatus) {
          throw Object.assign(new Error("RFQ đã thay đổi trong lúc chuẩn bị cập nhật. Hãy tải lại hồ sơ rồi thử lại."), { statusCode: 409 });
        }
        await ensureImmutableVersionSnapshot(tx, { quotationId: id, version: current.quoteVersion, changedByUserId: request.auth!.userId,
          changeNote: "Bản chụp trước khi Sales cập nhật RFQ", snapshotJson: stringifyWithBigInt({ quotation: current, bomItems: current.bomItems, costBreakdown: current.costBreakdown }) });
        await closeCurrentStage(tx, id, now, { type: "SALES_REVISION", note: reason, userId: request.auth!.userId });
        await tx.rfqBomItem.deleteMany({ where: { rfqQuotationId: id } });
        for (const bom of bomRows) await tx.rfqBomItem.create({ data: { rfqQuotationId: id, ...bom } });
        const savedCost = await tx.rfqCostBreakdown.upsert({ where: { rfqQuotationId: id }, update: costBreakdownData, create: costBreakdownData });
        const revised = await tx.rfqQuotation.update({ where: { id }, data: {
          customerName, productCategory: "MULTI_ITEM", specType: "MIXED", woodFaceType: "MULTI", subFramePackage: null,
          areaSqm: 1, quantity: 1, quantityUnit: "LOT", costingProfileCode: null,
          costingProfileSnapshotJson: stringifyWithBigInt(nextSnapshot), internalNotes, customerNotes,
          salesMultiplier: totals.effectiveSalesMultiplier, orderDiscountPercent, discountReason, salesTermsPresetId,
          calculatedFactoryCost: weightedFactoryCost, proposedPriceVnd: totals.subtotalVnd, quoteVersion: nextVersion,
          approvalStatus, dealStatus: null, lostReason: null, rejectionReason: null, pricingApprovedByUserId: null, pricingApprovedAt: null,
          executiveApprovedByUserId: null, executiveApprovedAt: null, assignedManagerId,
          slaStatus: current.slaDeadline ? calculateSlaStatus(current.slaDeadline, now) : "GREEN",
          currentStageDepartment: "TECHNICAL", stageStartedAt: now, stageDeadline: stageDeadlineFrom(now),
          completedAt: null, totalDurationMinutes: null, isPriority: false,
          slaDeadline: current.slaDeadline, estimateSlaDeadline: estimateSlaDeadlineFrom(now),
        } });
        await tx.rfqStatusLog.create({ data: { rfqId: id, fromDepartment: current.currentStageDepartment ?? "SALES", toDepartment: "TECHNICAL",
          entryTime: now, actionType: "STAGE_START", actionNote: `Sales revision ${nextVersion}: ${reason}; items=${items.length}; approval=${approvalStatus}`,
          actionByUserId: request.auth!.userId } });
        const savedBom = await tx.rfqBomItem.findMany({ where: { rfqQuotationId: id }, orderBy: { id: "asc" } });
        const versionSnapshot = stringifyWithBigInt({ ...nextSnapshot, quotation: revised, bomItems: savedBom, costBreakdown: savedCost });
        await tx.rfqQuotation.update({ where: { id }, data: { costingProfileSnapshotJson: versionSnapshot } });
        await tx.rfqVersionHistory.create({ data: { quotationId: id, version: nextVersion, changedByUserId: request.auth!.userId,
          changeNote: `Sales cập nhật RFQ: ${reason}; chuyển Phòng Kỹ thuật thẩm định`, snapshotJson: versionSnapshot } });
        if (hasQuotationDiscount(items, orderDiscountPercent)) {
          await tx.rfqDiscountAudit.create({ data: { quotationId: id, actorUserId: request.auth!.userId,
            actorRole: role, action: "SALES_REVISED",
            discountsJson: stringifyWithBigInt({ orderDiscountPercent, items: items.map((item) => ({
              id: item.id, lineDiscountPercent: item.lineDiscountPercent ?? 0,
            })) }), discountReason } });
        }
        return { ...revised, costingProfileSnapshotJson: versionSnapshot };
      });
      logger.info({ event: "RFQ_MULTI_ITEM_SALES_REVISION", rfqId: id, rfqCode: updated.rfqCode, version: nextVersion,
        itemCount: items.length, baseTargetPriceVnd: weightedBasePrice, proposedPriceVnd: totals.subtotalVnd,
        approvalStatus, actorUserId: request.auth!.userId,
        requestId: request.header("x-idempotency-key")?.trim() || undefined });
      response.json(salesDataMask({ success: true, quotation: updated, items, subtotalVnd: totals.subtotalVnd,
        vatRate: totals.vatRate, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd,
        proposedPriceVnd: items.length === 1 ? items[0].quotedUnitPrice : totals.subtotalVnd,
        baseTargetPriceVnd: items.length === 1 ? items[0].baseUnitPrice : weightedBasePrice,
        proposedTotalVnd: totals.grandTotalVnd, approvalStatus, customSpecPending,
        estimateSlaDeadline: updated.estimateSlaDeadline }, role));
      return;
    }
    for (const field of ["customerName", "productCategory", "specType", "woodFaceType"] as const) {
      if (typeof body[field] !== "string" || !body[field].trim()) throw new TypeError(`${field} is required`);
    }
    if (typeof body.areaSqm !== "number" || !Number.isFinite(body.areaSqm) || body.areaSqm <= 0
      || typeof body.salesMultiplier !== "number" || !Number.isFinite(body.salesMultiplier) || body.salesMultiplier <= 0) {
      throw new TypeError("areaSqm and salesMultiplier must be positive numbers");
    }
    const productDimensions = readProductDimensions(body, body.areaSqm);
    const structureType = body.structureType;
    const woodFaceCode = body.woodFaceCode;
    const frame = body.subFramePackage ?? "NONE";
    if (frame !== "NONE" && (typeof frame !== "string" || !/^VTP[1-6]$/.test(frame))) {
      response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Chưa có đơn giá phù hợp cho gói VTP này; P. Báo giá cần xác nhận vật tư và đơn giá." }); return;
    }
    if (!(["2_LAYER", "3_LAYER", "SOLID"].includes(String(structureType))
      && ["201-0000013", "201-0000124", "201-0000003"].includes(String(woodFaceCode))
      && ["INDOOR_FLOORING", "INDOOR_WALL_CEILING", "OUTDOOR_DECKING", "OUTDOOR_WALL"].includes(String(body.productCategory))
      && typeof body.thicknessMm === "number" && [9, 12, 13, 15, 18, 21, 27].includes(body.thicknessMm)
      && (frame === "NONE" || (typeof frame === "string" && /^VTP[1-6]$/.test(frame))))) {
      response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Cấu hình này chưa được cập nhật Định mức/Đơn giá.", missing: ["Approved product configuration"] }); return;
    }
    const solidThicknessM = structureType === "SOLID" && typeof body.solidThicknessM === "number" ? body.solidThicknessM : undefined;
    const codes = [String(woodFaceCode), "205-0000042", "201-0000003", "222-0000010", "222-0000008", ...(frame === "NONE" ? [] : [frame])];
    const [priceRows, norms, ratioSetting, exchangeRateSetting] = await Promise.all([
      prisma.priceBank.findMany({ where: { materialCode: { in: codes }, status: "ACTIVE", isActive: true }, orderBy: { updatedAt: "desc" } }),
      prisma.technicalNorm.findMany({ where: { structureType: { in: ["2_LAYER", "3_LAYER", "SOLID", "PLYWOOD"] }, status: "ACTIVE", isActive: true }, orderBy: { updatedAt: "desc" } }),
      prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } }),
      prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
    ]);
    const prices = priceRows.flatMap((price) => price.unit === null || price.unitPriceVnd === null ? [] : [{ materialCode: price.materialCode, unit: price.unit, unitPriceVnd: price.unitPriceVnd }]);
    const resolved = resolveConfigToCostComponents({
      structureType: structureType as "2_LAYER" | "3_LAYER" | "SOLID",
      woodFaceType: ({ "201-0000013": "ASH", "201-0000124": "OAK", "201-0000003": "THERMO_PINE" } as const)[woodFaceCode as "201-0000013" | "201-0000124" | "201-0000003"],
      productCategory: body.productCategory as "INDOOR_FLOORING" | "INDOOR_WALL_CEILING" | "OUTDOOR_DECKING" | "OUTDOOR_WALL",
      thicknessMm: body.thicknessMm, subFramePackage: frame as "NONE" | "VTP1" | "VTP2" | "VTP3" | "VTP4" | "VTP5" | "VTP6",
      prices, norms, solidThicknessM,
    });
    if (!resolved.isCalculated) {
      response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Cấu hình này chưa được cập nhật Định mức/Đơn giá.", missing: resolved.missing }); return;
    }
    const breakdown = calculateFactoryCost(resolved.specInput);
    const costPriceRatio = ratioSetting?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
    const costing = calculateQuotationCosting({ directMaterialCostVnd: breakdown.directCostPerSqm, costPriceRatio,
      laborRate: resolved.specInput.laborRate, salesMultiplier: body.salesMultiplier, quantity: body.areaSqm as number });
    const proposedPriceVnd = costing.proposedPriceVnd;
    const baseTargetPriceVnd = costing.baseTargetPriceVnd;
    const totalOrderValue = calculateTotalOrderValue(proposedPriceVnd, body.areaSqm);
    const revisionApproval = resolveSalesRevisionApproval({ factoryCostVnd: breakdown.factoryCostPerSqm, proposedPriceVnd, baseTargetPriceVnd,
      baselineCostPriceRatio: costPriceRatio,
      previousSalesMultiplier: current.salesMultiplier, salesMultiplier: body.salesMultiplier, totalOrderValueVnd: totalOrderValue, approvalPolicy });
    const { costPriceRatio: ratio, requiresReapproval } = revisionApproval;
    const savedSnapshotForTerms = readRfqSnapshot(current.costingProfileSnapshotJson);
    const savedMetadataForTerms = isRecord(savedSnapshotForTerms.metadata) ? savedSnapshotForTerms.metadata : {};
    const salesTerms = salesTermsForQuotation(body.salesTerms === undefined
      ? salesTermsFromSnapshot(current.costingProfileSnapshotJson) : body.salesTerms);
    const paymentTermsReason = paymentTermsReasonFromInput(
      body.paymentTermsReason === undefined ? savedMetadataForTerms.paymentTermsReason : body.paymentTermsReason,
      requiresSalesManagerPaymentApproval(salesTerms));
    const calculatedApprovalStatus = applyPaymentApprovalRoute(revisionApproval.approvalStatus, salesTerms);
    const approvalStatus = salesApprovalStatusForSubmission(calculatedApprovalStatus) as ApprovalStatus;
    if (!approvalStatus) throw Object.assign(new Error("Không xác định được trạng thái duyệt của báo giá."), { statusCode: 409 });
    const revisedCustomerName = (body.customerName as string).trim();
    const revisedProjectName = typeof body.projectName === "string" ? body.projectName.trim().slice(0, 200) : null;
    const revisedCustomerType = body.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY";
    const revisedProductCategory = body.productCategory as string;
    const revisedWoodFaceType = body.woodFaceType as string;
    const revisedAreaSqm = body.areaSqm as number;
    const revisedSalesMultiplier = body.salesMultiplier as number;
    const costBreakdown = buildCostBreakdown({ bomComponents: resolved.bomComponents, directCostPerSqm: breakdown.directCostPerSqm,
      factoryCostPerSqm: breakdown.factoryCostPerSqm, proposedPriceVnd, costPriceRatio,
      exchangeRateUsd: exchangeRateSetting?.numberValue ?? 26_100, salesMultiplier: revisedSalesMultiplier, laborRate: resolved.specInput.laborRate });
    const masterVersionSnapshot = versionsFromMasterRows(priceRows, norms);
    const now = new Date();
    const nextVersion = incrementQuoteVersion(current.quoteVersion);
    const revisedAssignedManagerId = await requireTechnicalManagerAssigneeId();
    const updated = await prisma.$transaction(async (tx) => {
      await validateActiveUser(tx, request.auth!.userId, "Tài khoản sửa báo giá");
      await validateTermsPresetInTransaction(tx, current.salesTermsPresetId, request.auth!.userId);
      if (revisedAssignedManagerId) await validateActiveUser(tx, revisedAssignedManagerId, "Người duyệt hoặc trưởng nhóm");
      const latest = await tx.rfqQuotation.findUnique({ where: { id }, select: { quoteVersion: true, approvalStatus: true } });
      if (!latest || latest.quoteVersion !== current.quoteVersion || latest.approvalStatus !== current.approvalStatus) {
        throw Object.assign(new Error("RFQ changed while this revision was being prepared; reload and try again"), { statusCode: 409 });
      }
      const previousSnapshot = stringifyWithBigInt({ quotation: current, bomItems: current.bomItems, costBreakdown: current.costBreakdown });
      await ensureImmutableVersionSnapshot(tx, {
        quotationId: id, version: current.quoteVersion, changedByUserId: request.auth!.userId,
        changeNote: "Snapshot before Sales revision", snapshotJson: previousSnapshot,
      });
      await tx.rfqBomItem.deleteMany({ where: { rfqQuotationId: id } });
      for (const item of resolved.bomComponents) await tx.rfqBomItem.create({ data: {
        rfqQuotationId: id, componentCode: item.componentCode, componentName: item.componentName, costCategory: item.costCategory,
        thicknessMm: item.thicknessMm, quantityPerSqm: item.quantityPerSqm ?? 1, widthMm: null, lengthMm: null,
        yieldFactor: item.yieldFactor, netVolumeM3: item.netVolumeM3, grossVolumeM3: item.grossVolumeM3,
        chemicalTreatment: null, glueType: item.glueType, glueNormKgM2: item.glueNormKgM2,
        paintType: item.paintType, paintAreaM2: item.paintAreaM2, unitCostVnd: item.unitCostVnd, totalCostVnd: item.totalCostVnd,
        updatedByUserId: request.auth!.userId,
      } });
      if (productDimensions) await tx.rfqBomItem.create({ data: {
        rfqQuotationId: id, ...createProductDimensionBomItem(productDimensions, body.areaSqm as number), updatedByUserId: request.auth!.userId,
      } });
      await tx.rfqCostBreakdown.upsert({ where: { rfqQuotationId: id }, update: costBreakdown, create: { rfqQuotationId: id, ...costBreakdown } });
      await tx.rfqQuotation.update({ where: { id }, data: {
        customerName: revisedCustomerName, productCategory: revisedProductCategory, specType: structureType as string,
        costingProfileSnapshotJson: mergeRfqSnapshot(current.costingProfileSnapshotJson,
          { projectName: revisedProjectName, customerType: revisedCustomerType,
            customerNotes: typeof body.customerNotes === "string"
              ? customerNotesFromInput(body.customerNotes) : customerNotesFromSnapshot(current.costingProfileSnapshotJson),
            salesTerms, paymentTermsReason, legalTerms: legalTermsFromSalesTerms(salesTerms),
            baseTargetPriceVnd: costing.baseTargetPriceVnd,
            salesMultiplier: revisedSalesMultiplier, proposedPriceVnd,
            discountPercent: (1 - revisedSalesMultiplier) * 100,
            discountAmountVnd: (costing.baseTargetPriceVnd - proposedPriceVnd) * revisedAreaSqm }, masterVersionSnapshot),
        woodFaceType: revisedWoodFaceType, subFramePackage: frame === "NONE" ? null : frame,
        areaSqm: revisedAreaSqm, salesMultiplier: revisedSalesMultiplier,
        calculatedFactoryCost: breakdown.factoryCostPerSqm, proposedPriceVnd, quoteVersion: nextVersion,
        approvalStatus, rejectionReason: null, pricingApprovedByUserId: null, pricingApprovedAt: null,
        executiveApprovedByUserId: null, executiveApprovedAt: null,
        assignedManagerId: revisedAssignedManagerId,
        slaStatus: current.slaDeadline ? calculateSlaStatus(current.slaDeadline, now) : "GREEN",
        completedAt: null, totalDurationMinutes: null, isPriority: false, estimateSlaDeadline: estimateSlaDeadlineFrom(now),
      } });
      const deadline = stageDeadlineFrom(now, STAGE_SLA_HOURS);
      await closeCurrentStage(tx, id, now, { type: "SALES_REVISION", note: reason, userId: request.auth!.userId });
      await tx.rfqStatusLog.create({ data: { rfqId: id, fromDepartment: current.currentStageDepartment ?? "SALES", toDepartment: "TECHNICAL", entryTime: now, actionType: "STAGE_START", actionNote: `Sales revision ${nextVersion}: ${reason}`, actionByUserId: request.auth!.userId } });
      const revised = await tx.rfqQuotation.update({ where: { id }, data: {
        currentStageDepartment: "TECHNICAL", stageStartedAt: now, stageDeadline: deadline,
        completedAt: null, totalDurationMinutes: null, slaDeadline: current.slaDeadline, estimateSlaDeadline: estimateSlaDeadlineFrom(now),
      } });
      const bomItems = await tx.rfqBomItem.findMany({ where: { rfqQuotationId: id }, orderBy: { id: "asc" } });
      await tx.rfqVersionHistory.create({ data: {
        quotationId: id, version: nextVersion, changedByUserId: request.auth!.userId,
        changeNote: `Sales revision: ${reason}; Stage SLA restarted at Technical`,
        snapshotJson: stringifyWithBigInt({ quotation: revised, bomItems, costBreakdown }),
      } });
      return revised;
    });
    logger.info({ event: "RFQ_SALES_REVISION_SNAPSHOT", rfqId: id, rfqCode: updated.rfqCode, version: nextVersion,
      directMaterialCostVnd: breakdown.directCostPerSqm, factoryCostVnd: breakdown.factoryCostPerSqm,
      baseTargetPriceVnd, baselineCostPriceRatio: ratio, salesMultiplier: revisedSalesMultiplier,
      proposedPriceVnd, approvalStatus, actorUserId: request.auth!.userId,
      requestId: request.header("x-idempotency-key")?.trim() || undefined });
    response.json(salesDataMask({ success: true, quotation: updated, proposedPriceVnd, approvalStatus, costPriceRatio: ratio, requiresReapproval }, role));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error
      && error.code === "QUOTATION_REFERENCE_STALE") {
      response.status(409).json({
        error: error instanceof Error ? error.message : "Dữ liệu tham chiếu của báo giá đã thay đổi. Vui lòng tải lại dữ liệu.",
        code: "QUOTATION_REFERENCE_STALE",
      });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      const meta = error.meta as { field_name?: string; fieldName?: string } | undefined;
      const fieldName = meta?.field_name ?? meta?.fieldName ?? "";
      const kind = quotationForeignKeyKind({ fieldName, meta: error.meta });
      const requestId = request.header("x-idempotency-key")?.trim()
        || (typeof request.body === "object" && request.body && "clientRequestId" in request.body
          ? String(request.body.clientRequestId) : "");
      logger.warn({
        event: "RFQ_REVISION_FOREIGN_KEY_REJECTED",
        rfqId: id?.toString() ?? request.params.id,
        actorUserId: request.auth!.userId.toString(),
        fieldName,
        prismaMeta: error.meta,
        orderDiscountPercent: isRecord(request.body) && typeof request.body.orderDiscountPercent === "number"
          ? request.body.orderDiscountPercent : undefined,
        model: "RfqQuotation",
        operation: "revise",
        transactionStep: "Prisma transaction",
        foreignKeyKind: kind,
        requestId: requestId || undefined,
      });
      const authenticatedUser = await prisma.user.findUnique({
        where: { id: request.auth!.userId },
        select: { id: true, isActive: true },
      });
      response.status(authenticatedUser?.isActive ? 409 : 401).json({
        error: authenticatedUser?.isActive
          ? quotationForeignKeyMessage(kind)
          : "Phiên đăng nhập đã hết hạn hoặc tài khoản không còn hoạt động. Vui lòng đăng nhập lại.",
        code: kind === "UNKNOWN" ? "QUOTATION_REFERENCE_STALE" : `QUOTATION_REFERENCE_STALE_${kind}`,
      });
      return;
    }
    const statusCode = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 400;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : "Unable to revise quotation" });
  }
});

export default router;

