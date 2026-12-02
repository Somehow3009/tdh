import { randomUUID } from "node:crypto";
import { Router, type Response } from "express";
import { Prisma, PrismaClient, ApprovalStatus } from "@prisma/client";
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
  calculateMultiItemTotals,
  explainRfqApproval,
  resolveInitialRfqStage,
  type RfqApprovalStatus,
  type FactoryCostSpecInput,
} from "../services/costingEngine";
import { isFinishingOption, readMultiItemSnapshot, readRfqItems, type RfqItem } from "../services/rfqItemSnapshot";
import { requireAuth, salesDataMask, technicalDataMask, type AuthenticatedRequest } from "../middleware/auth";
import { generateQuotationPdf, safePdfFilename } from "../services/pdfService";
import { TDSW_RUNTIME_WORKBOOKS } from "../../shared/tdswCatalog";
import { durationMinutes, estimateSlaDeadlineFrom, getStageSlaStatus, STAGE_SLA_HOURS, stageDeadlineFrom } from "../services/stageSla";
import { incrementQuoteVersion, resolveSalesRevisionApproval } from "../services/salesRevision";
import { calculateProductMetrics, createProductDimensionBomItem, deriveDimensionGuardrails, isWithinDimensionGuardrails, type ProductDimensions } from "../services/productDimensions";
import { calculateWorkbookProfileQuote, workbookProfileCoreMaterial, workbookProfilesForFinishing } from "../services/costingWorkbook";
import { calculateFactoryCostVariance, calculateFinancialOverride, resolveOverrideApprovalStatus } from "../services/financialOverride";
import { roundPercent, roundVND } from "../services/mathUtils";
import { assessProductFeasibility } from "../services/feasibilityEngine";
import { loadApprovalPolicy, type ApprovalPolicy } from "../services/approvalPolicy";
import { idempotencyKey } from "../middleware/idempotency";
import { logger } from "../utils/logger";
import { ensureImmutableVersionSnapshot } from "../services/quotationRepository";

const prisma = new PrismaClient();
const router = Router();
const LEGACY_PENDING_PRICING_STATUS = "PENDING_PRICING_MGR";

function projectNameFromSnapshot(snapshotJson: string | null | undefined): string | null {
  if (!snapshotJson) return null;
  try {
    const snapshot = JSON.parse(snapshotJson) as { metadata?: { projectName?: unknown }; projectName?: unknown };
    const name = snapshot.metadata?.projectName ?? snapshot.projectName;
    return typeof name === "string" && name.trim() ? name.trim() : null;
  } catch { return null; }
}

function baseTargetPriceFromSnapshot(snapshotJson: string | null | undefined): number | null {
  const snapshot = readRfqSnapshot(snapshotJson);
  const metadata = isRecord(snapshot.metadata) ? snapshot.metadata : {};
  const quotation = isRecord(snapshot.quotation) ? snapshot.quotation : {};
  const value = metadata.baseTargetPriceVnd ?? quotation.baseTargetPriceVnd;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

type SnapshotVersion = { key: string; label: string; version: string };
type RfqVersionSnapshots = { pricing: SnapshotVersion[]; technical: SnapshotVersion[] };

function readRfqSnapshot(snapshotJson: string | null | undefined): Record<string, unknown> {
  let snapshot: Record<string, unknown> = {};
  try { const parsed: unknown = snapshotJson ? JSON.parse(snapshotJson) : {}; if (isRecord(parsed)) snapshot = parsed; } catch { /* tolerate legacy malformed snapshots */ }
  return snapshot;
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
  return JSON.stringify({ ...snapshot, metadata: { ...metadata, ...metadataPatch },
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
      current = { pricing: [{ key, label: "Workbook baseline", version: activeProfile.profileVersion }],
        technical: [{ key, label: "Workbook BOM baseline", version: activeProfile.profileVersion }] };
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
  const status = resolveRfqApprovalStatus(costPriceRatio, multiplier, totalOrderValueVnd, policy);
  return status === "PENDING_EXEC" ? "EXECUTIVE" as const
    : status === "PENDING_SALES_MGR" ? "SALES_MANAGER" as const : "AUTO_APPROVED" as const;
}

function approvalReasonPreview(multiplier: number, costPriceRatio: number, totalOrderValueVnd: number, policy: ApprovalPolicy) {
  return explainRfqApproval(costPriceRatio, multiplier, totalOrderValueVnd, policy);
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

router.get("/notifications", async (request: AuthenticatedRequest, response) => {
  const approvalPolicy = await loadApprovalPolicy(prisma);
  const role = request.auth!.role;
  const userId = request.auth!.userId;
  const departmentByRole: Record<string, string> = {
    SALES_STAFF: "SALES", SALES_MANAGER: "SALES", TECH_STAFF: "TECHNICAL", TECH_MANAGER: "TECHNICAL",
    PRICING_STAFF: "PRICING", PRICING_MANAGER: "PRICING",
  };
  const now = new Date();
  const nearDeadline = new Date(now.getTime() + 12 * 60 * 60 * 1000);
  const stageScope = role === "EXECUTIVE" ? {} : departmentByRole[role] ? { currentStageDepartment: departmentByRole[role] } : null;
  const stageAlerts = stageScope === null ? [] : await prisma.rfqQuotation.findMany({
    where: { completedAt: null, stageDeadline: { lte: nearDeadline }, ...stageScope },
    orderBy: { stageDeadline: "asc" }, take: 30,
    select: { id: true, rfqCode: true, currentStageDepartment: true, stageDeadline: true },
  });
  const approverStatus = role === "SALES_MANAGER" ? ["PENDING_SALES_MGR"]
    : role === "EXECUTIVE" ? ["PENDING_EXEC", "PENDING_PRICING_AND_EXEC"] : [];
  const exceptionAlerts = approverStatus.length ? await prisma.rfqQuotation.findMany({
    where: { approvalStatus: { in: approverStatus as ApprovalStatus[] }, createdBy: { departmentCode: "SALES" },
      ...(role === "EXECUTIVE" ? { executiveApprovedAt: null } : {}) }, orderBy: { createdAt: "desc" }, take: 50,
    select: { id: true, rfqCode: true, customerName: true, approvalStatus: true, salesMultiplier: true, calculatedFactoryCost: true,
      proposedPriceVnd: true, areaSqm: true, costingProfileSnapshotJson: true, createdAt: true,
      createdBy: { select: { fullName: true } } },
  }) : [];
  const recentLogs = await prisma.rfqStatusLog.findMany({
    where: { actionType: { in: ["STAGE_START", "STAGE_HANDOFF", "FAST_TRACK", "SALES_MANAGER_APPROVED", "RFQ_APPROVED", "REJECTED", "SALES_REVISION", "PRICING_FINANCIAL_OVERRIDE", "PRICING_MATERIAL_OVERRIDE", "TECHNICAL_BOM_OVERRIDE"] } },
    orderBy: { entryTime: "desc" }, take: 100,
    select: { id: true, rfqId: true, actionType: true, actionNote: true, fromDepartment: true, toDepartment: true, entryTime: true,
      actionByUserId: true,
      quotation: { select: { rfqCode: true, createdByUserId: true, salesMultiplier: true, proposedPriceVnd: true } } },
  });
  const actorIds = [...new Set(recentLogs.flatMap((log) => log.actionByUserId === null ? [] : [log.actionByUserId]))];
  const actors = new Map((await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true, departmentCode: true } }))
    .map((user) => [user.id, user]));
  const notifications: Array<{ id: string; rfqId: number; title: string; message: string; severity: "warning" | "danger" | "info"; createdAt: string; priority: boolean; action?: "REVISION" | "DETAIL" | "APPROVAL" }> = [];
  for (const quote of stageAlerts) {
    const overdue = quote.stageDeadline !== null && quote.stageDeadline.getTime() <= now.getTime();
    notifications.push({ id: `sla:${quote.id}:${quote.stageDeadline?.toISOString() ?? "none"}`, rfqId: quote.id, title: overdue ? "RFQ quá hạn SLA" : "RFQ sắp đến hạn SLA",
      message: `${quote.rfqCode} · Bộ phận xử lý: ${quote.currentStageDepartment ?? "Chưa phân công"}`, severity: overdue ? "danger" : "warning", createdAt: now.toISOString(), priority: false });
  }
  for (const quote of exceptionAlerts) {
    const basePrice = baseTargetPriceFromSnapshot(quote.costingProfileSnapshotJson)
      ?? (quote.salesMultiplier > 0 ? quote.proposedPriceVnd / quote.salesMultiplier : quote.proposedPriceVnd);
    const ratio = basePrice > 0 ? quote.calculatedFactoryCost / basePrice * 100 : 0;
    const discountPercent = roundPercent(Math.max(0, (1 - quote.salesMultiplier) * 100));
    const trigger = explainRfqApproval(ratio / 100, quote.salesMultiplier, quote.proposedPriceVnd * quote.areaSqm, approvalPolicy);
    notifications.push({ id: `approval:${quote.id}:${quote.approvalStatus}`, rfqId: quote.id,
      title: `Chờ duyệt: RFQ ${quote.rfqCode} · ${quote.createdBy.fullName}`,
      message: `${quote.customerName} · Chiết khấu ${discountPercent.toFixed(1)}% · Giá chào ${quote.proposedPriceVnd.toLocaleString("vi-VN")} đồng/đơn vị · ${trigger}`,
      severity: "warning", createdAt: quote.createdAt.toISOString(), priority: true });
  }
  for (const log of recentLogs) {
    const isSalesOwner = log.quotation.createdByUserId === userId;
    const pricingFinancialOverride = log.actionType === "PRICING_FINANCIAL_OVERRIDE";
    const materialOverride = log.actionType === "PRICING_MATERIAL_OVERRIDE";
    const technicalOverride = log.actionType === "TECHNICAL_BOM_OVERRIDE";
    const isOverride = pricingFinancialOverride || materialOverride || technicalOverride;
    const belongsToCurrentDepartment = (["STAGE_START", "FAST_TRACK"].includes(log.actionType ?? "")
      || (isOverride && log.toDepartment === departmentByRole[role]))
      && (role === "EXECUTIVE" || log.toDepartment === departmentByRole[role]);
    const salesHandoff = log.actionType === "STAGE_HANDOFF" && log.fromDepartment === "PRICING";
    const isSalesUpdate = ["RFQ_APPROVED", "REJECTED", "SALES_REVISION", "SALES_MANAGER_APPROVED", "PRICING_FINANCIAL_OVERRIDE", "PRICING_MATERIAL_OVERRIDE", "TECHNICAL_BOM_OVERRIDE"].includes(log.actionType ?? "") || salesHandoff;
    if ((belongsToCurrentDepartment && (log.actionType !== "STAGE_HANDOFF" || log.toDepartment === departmentByRole[role])) || (isSalesUpdate && isSalesOwner)) {
      const actor = log.actionByUserId === null ? undefined : actors.get(log.actionByUserId);
      const executiveApproval = log.actionType === "RFQ_APPROVED" && actor?.departmentCode === "EXECUTIVE";
      const discountPercent = roundPercent(Math.max(0, (1 - log.quotation.salesMultiplier) * 100));
      const basePriceFromNote = pricingFinancialOverride ? Number(/newBasePrice=(\d+(?:\.\d+)?)/.exec(log.actionNote ?? "")?.[1]) : undefined;
      notifications.push({ id: `log:${log.id}`, rfqId: log.rfqId,
        title: pricingFinancialOverride ? `Cập nhật giá: RFQ ${log.quotation.rfqCode}`
          : materialOverride ? `Cập nhật vật tư: RFQ ${log.quotation.rfqCode}`
            : technicalOverride ? `Cập nhật BOM kỹ thuật: RFQ ${log.quotation.rfqCode}`
              : executiveApproval ? `Đã duyệt ngoại lệ: RFQ ${log.quotation.rfqCode}`
                : log.actionType === "FAST_TRACK" ? "RFQ được ưu tiên xử lý"
                  : log.actionType === "STAGE_START" || salesHandoff ? "RFQ đã chuyển công đoạn"
                    : log.actionType === "REJECTED" ? `RFQ ${log.quotation.rfqCode} bị từ chối`
                      : log.actionType === "SALES_REVISION" ? `RFQ ${log.quotation.rfqCode} cần cập nhật` : `RFQ ${log.quotation.rfqCode} đã được duyệt`,
        message: pricingFinancialOverride ? `Phòng Báo giá đã lưu phiên bản mới. Giá xưởng gốc: ${(Number.isFinite(basePriceFromNote) && basePriceFromNote ? roundVND(basePriceFromNote) : log.quotation.proposedPriceVnd).toLocaleString("vi-VN")} đồng/đơn vị.`
          : materialOverride ? `${log.quotation.rfqCode} · ${log.actionNote ?? "Đã cập nhật vật tư và lưu phiên bản mới."}`
            : technicalOverride ? `${log.quotation.rfqCode} · ${log.actionNote ?? "Đã cập nhật BOM và lưu phiên bản mới."}`
              : executiveApproval ? `Người duyệt: ${actor?.fullName ?? "Executive"} · Chiết khấu ${discountPercent.toFixed(1)}% · Giá chào ${log.quotation.proposedPriceVnd.toLocaleString("vi-VN")} đồng/đơn vị.`
                : `${log.quotation.rfqCode}${log.actionNote ? ` · ${log.actionNote}` : ""}`,
        severity: log.actionType === "REJECTED" ? "danger" : "info", createdAt: log.entryTime.toISOString(), priority: false,
        ...(["REJECTED", "SALES_REVISION"].includes(log.actionType ?? "") ? { action: "REVISION" as const }
          : isOverride ? { action: "DETAIL" as const }
            : ["RFQ_APPROVED", "SALES_MANAGER_APPROVED"].includes(log.actionType ?? "") ? { action: "APPROVAL" as const } : {}) });
    }
  }
  notifications.sort((a, b) => Number(b.priority) - Number(a.priority) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
  response.json({ notifications: notifications.slice(0, 30) });
});

router.get("/currency-rate", async (_request: AuthenticatedRequest, response) => {
  const setting = await prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" }, select: { numberValue: true } });
  response.json({ exchangeRateUsd: setting?.numberValue ?? 26_100 });
});

router.get("/product-profiles", async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["SALES_STAFF", "SALES_MANAGER", "PRICING_STAFF", "PRICING_MANAGER", "TECH_STAFF", "TECH_MANAGER", "EXECUTIVE"].includes(role)) {
    response.status(403).json({ error: "Not allowed to view product profiles" }); return;
  }
  const category = typeof request.query.category === "string" ? request.query.category.trim().toUpperCase() : "";
  const where: Prisma.ProductCostingProfileWhereInput = {
    sourceWorkbook: { in: [...TDSW_RUNTIME_WORKBOOKS] },
    ...(category ? { productCategory: category } : {}),
  };
  const profiles = await prisma.productCostingProfile.findMany({
    where, orderBy: [{ isActive: "desc" }, { productName: "asc" }, { sourceWorkbook: "asc" }, { sourceRow: "asc" }], take: 500,
    select: { id: true, profileCode: true, productCategory: true, productName: true, structureType: true, woodSpecies: true,
      finishType: true, thicknessMm: true, widthMm: true, lengthMm: true, unit: true, baselineUnitPriceVnd: true, status: true,
      baselineUnitPriceUsd: true, baselineCostVnd: true, baselineCostUsd: true, sourceExchangeRate: true,
      isActive: true, sourceWorkbook: true, sourceWorksheet: true, sourceRow: true, bomJson: true },
  });
  const sellableProfiles = profiles
    .filter((profile) => profile.sourceWorkbook.startsWith("CLT")
      ? /^W\d/i.test(profile.productName.trim())
      : !/vật tư thi công/i.test(profile.productName))
    .map(({ isActive, baselineUnitPriceVnd, baselineUnitPriceUsd, baselineCostVnd, baselineCostUsd, sourceExchangeRate, bomJson, ...profile }) => {
      const hasPrice = (baselineUnitPriceVnd !== null && baselineUnitPriceVnd > 0)
        || (baselineUnitPriceUsd !== null && baselineUnitPriceUsd > 0 && sourceExchangeRate !== null && sourceExchangeRate > 0);
      const hasCost = (baselineCostVnd !== null && baselineCostVnd > 0)
        || (baselineCostUsd !== null && baselineCostUsd > 0 && sourceExchangeRate !== null && sourceExchangeRate > 0);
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
      return { ...profile, coreMaterial, sourceRecordCode, catalogProductCode, isConfigured: isActive && profile.status === "ACTIVE" && hasPrice && hasCost };
    });
  response.json({ profiles: technicalDataMask(salesDataMask(sellableProfiles, role), role) });
});

router.get("/customers", async (request: AuthenticatedRequest, response) => {
  if (!['SALES_STAFF', 'SALES_MANAGER'].includes(request.auth!.role)) { response.status(403).json({ error: "Sales role required" }); return; }
  const rows = await prisma.rfqQuotation.findMany({ where: { customerName: { not: "" } }, distinct: ["customerName"],
    orderBy: { customerName: "asc" }, take: 500, select: { customerName: true } });
  response.json({ customers: rows.map((row) => row.customerName) });
});

async function closeCurrentStage(tx: Prisma.TransactionClient, quotationId: number, now: Date, action?: { type: string; note?: string; userId: number }) {
  const open = await tx.rfqStatusLog.findFirst({ where: { rfqId: quotationId, exitTime: null }, orderBy: { entryTime: "desc" } });
  if (open) await tx.rfqStatusLog.update({ where: { id: open.id }, data: {
    exitTime: now, durationMinutes: durationMinutes(open.entryTime, now),
    ...(action ? { actionType: action.type, actionNote: action.note, actionByUserId: action.userId } : {}),
  } });
}

async function handoffStage(tx: Prisma.TransactionClient, quotationId: number, department: string, now: Date, userId: number, note: string) {
  const quotation = await tx.rfqQuotation.findUniqueOrThrow({ where: { id: quotationId }, select: { currentStageDepartment: true } });
  await closeCurrentStage(tx, quotationId, now, { type: "STAGE_HANDOFF", note, userId });
  const deadline = stageDeadlineFrom(now, STAGE_SLA_HOURS);
  await tx.rfqStatusLog.create({ data: { rfqId: quotationId, fromDepartment: quotation.currentStageDepartment ?? "SALES", toDepartment: department, entryTime: now, actionType: "STAGE_START", actionNote: note, actionByUserId: userId } });
  return tx.rfqQuotation.update({ where: { id: quotationId }, data: { currentStageDepartment: department, stageStartedAt: now, stageDeadline: deadline, completedAt: null, totalDurationMinutes: null } });
}

async function finishRfqSla(tx: Prisma.TransactionClient, quotationId: number, now: Date, userId: number, note: string, actionType = "COMPLETED") {
  const quotation = await tx.rfqQuotation.findUniqueOrThrow({ where: { id: quotationId }, select: { currentStageDepartment: true, createdAt: true, slaDeadline: true } });
  await closeCurrentStage(tx, quotationId, now, { type: actionType, note, userId });
  if (actionType !== "COMPLETED") await tx.rfqStatusLog.create({ data: { rfqId: quotationId, fromDepartment: quotation.currentStageDepartment, toDepartment: "COMPLETED", entryTime: now, exitTime: now, durationMinutes: 0, actionType, actionNote: note, actionByUserId: userId } });
  return tx.rfqQuotation.update({ where: { id: quotationId }, data: {
    currentStageDepartment: null, stageDeadline: null, completedAt: now,
    totalDurationMinutes: durationMinutes(quotation.createdAt, now),
    slaStatus: quotation.slaDeadline ? calculateSlaStatus(quotation.slaDeadline, now) : "GREEN",
    isPriority: false,
  } });
}

analyticsRouter.get("/dashboard-summary", async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["EXECUTIVE", "SALES_MANAGER", "PRICING_MANAGER", "TECH_MANAGER", "SYSTEM_ADMIN"].includes(role)) {
    response.status(403).json({ error: "Manager or executive role required" }); return;
  }
  const provider = process.env.DATABASE_URL?.startsWith("postgres") ? "postgres" : "sqlite";
  const monthBucket = provider === "postgres"
    ? `to_char(date_trunc('month', "createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh'), 'YYYY-MM')`
    : `strftime('%Y-%m', "createdAt" / 1000, 'unixepoch', '+7 hours')`;
  const ICT_OFFSET_MS = 7 * 60 * 60 * 1000;
  const ictNow = new Date(Date.now() + ICT_OFFSET_MS);
  const ictYear = ictNow.getUTCFullYear();
  const ictMonth = ictNow.getUTCMonth();
  const since = new Date(Date.UTC(ictYear, ictMonth - 11, 1) - ICT_OFFSET_MS);
  const monthStart = new Date(Date.UTC(ictYear, ictMonth, 1) - ICT_OFFSET_MS);
  const sinceParameter = provider === "postgres" ? since : since.getTime();
  const monthStartParameter = provider === "postgres" ? monthStart : monthStart.getTime();
  const pipelineStatuses = ["AUTO_APPROVED", "APPROVED", "PENDING_SALES_MGR", "PENDING_PRICING_AND_EXEC", "PENDING_PRICING", "PENDING_EXEC", LEGACY_PENDING_PRICING_STATUS];
  const [quotationCount, revenueRows, categoryRows, approvalRows, slaRows, margin, ebit, costPriceRatio, monthlyTrend,
    costComposition, technicalVolumeRows, yieldRows, salesRanking, discountApprovals, stageDurationRows, stageOverdueRows, wonRows, dealCounts] = await Promise.all([
    prisma.rfqQuotation.count(),
    prisma.$queryRaw<Array<{ revenue: number | bigint | null }>>(Prisma.sql`SELECT COALESCE(SUM("proposedPriceVnd" * "areaSqm"), 0) AS revenue FROM "RfqQuotation" WHERE "approvalStatus" IN (${Prisma.join(pipelineStatuses)})`),
    prisma.$queryRaw<Array<{ category: string; revenue: number | bigint | null }>>(Prisma.sql`SELECT "productCategory" AS category, COALESCE(SUM("proposedPriceVnd" * "areaSqm"), 0) AS revenue FROM "RfqQuotation" WHERE "approvalStatus" IN (${Prisma.join(pipelineStatuses)}) GROUP BY "productCategory"`),
    prisma.rfqQuotation.groupBy({ by: ["approvalStatus"], _count: { _all: true } }),
    prisma.rfqQuotation.groupBy({ by: ["slaStatus"], _count: { _all: true } }),
    prisma.rfqCostBreakdown.aggregate({ _avg: { grossMarginPercent: true } }),
    prisma.$queryRaw<Array<{ averageEbitPercent: number | null }>>(Prisma.sql`SELECT AVG(CASE WHEN "proposedPriceVnd" > 0 THEN 100.0 * "ebitCostVnd" / "proposedPriceVnd" END) AS averageEbitPercent FROM "RfqCostBreakdown"`),
    prisma.$queryRaw<Array<{ averageCostPriceRatioPercent: number | null }>>(Prisma.sql`SELECT AVG(CASE WHEN "proposedPriceVnd" > 0 THEN 100.0 * "calculatedFactoryCost" / "proposedPriceVnd" END) AS averageCostPriceRatioPercent FROM "RfqQuotation"`),
    prisma.$queryRaw<Array<{ month: string; revenue: number | bigint | null; grossMarginPercent: number | null; ebitPercent: number | null }>>(Prisma.sql`SELECT ${Prisma.raw(monthBucket)} AS month, COALESCE(SUM(q."proposedPriceVnd" * q."areaSqm"), 0) AS revenue, AVG(CASE WHEN q."proposedPriceVnd" > 0 THEN 100.0 * (q."proposedPriceVnd" - q."calculatedFactoryCost") / q."proposedPriceVnd" END) AS grossMarginPercent, AVG(CASE WHEN c."proposedPriceVnd" > 0 THEN 100.0 * c."ebitCostVnd" / c."proposedPriceVnd" END) AS ebitPercent FROM "RfqQuotation" q LEFT JOIN "RfqCostBreakdown" c ON c."rfqQuotationId" = q."id" WHERE q."createdAt" >= ${sinceParameter} AND q."approvalStatus" IN (${Prisma.join(pipelineStatuses)}) GROUP BY ${Prisma.raw(monthBucket)} ORDER BY month`),
    prisma.rfqCostBreakdown.aggregate({ _avg: { totalDirectMaterialCostVnd: true, directLaborCostVnd: true, factoryOverheadCostVnd: true } }),
    prisma.$queryRaw<Array<{ netVolumeM3: number | null; grossVolumeM3: number | null }>>(Prisma.sql`SELECT COALESCE(SUM(b."netVolumeM3" * q."areaSqm"), 0) AS netVolumeM3, COALESCE(SUM(b."grossVolumeM3" * q."areaSqm"), 0) AS grossVolumeM3 FROM "RfqBomItem" b JOIN "RfqQuotation" q ON q."id" = b."rfqQuotationId" WHERE b."costCategory" IN ('WOOD_FACE', 'PLYWOOD', 'THERMO_CORE') AND q."createdAt" >= ${monthStartParameter}`),
    prisma.rfqBomItem.groupBy({ by: ["costCategory"], where: { costCategory: { in: ["WOOD_FACE", "PLYWOOD", "THERMO_CORE", "SOLID"] } }, _avg: { yieldFactor: true }, _count: { _all: true } }),
    prisma.$queryRaw<Array<{ userId: number; salesName: string; rfqCount: number | bigint; revenue: number | bigint | null; wonRevenue: number | bigint | null }>>(Prisma.sql`SELECT u."id" AS userId, u."fullName" AS salesName, COUNT(q."id") AS rfqCount, COALESCE(SUM(CASE WHEN q."approvalStatus" IN (${Prisma.join(pipelineStatuses)}) THEN q."proposedPriceVnd" * q."areaSqm" ELSE 0 END), 0) AS revenue, COALESCE(SUM(CASE WHEN q."approvalStatus" = 'WON' THEN q."proposedPriceVnd" * q."areaSqm" ELSE 0 END), 0) AS wonRevenue FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" WHERE u."departmentCode" = 'SALES' GROUP BY u."id", u."fullName" ORDER BY revenue DESC LIMIT 10`),
    prisma.rfqQuotation.findMany({ where: { salesMultiplier: { lt: 1 }, approvalStatus: "PENDING_SALES_MGR" }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, rfqCode: true, customerName: true, salesMultiplier: true, proposedPriceVnd: true, areaSqm: true, createdAt: true } }),
    prisma.rfqStatusLog.groupBy({ by: ["toDepartment"], where: { durationMinutes: { not: null }, actionType: { in: ["STAGE_HANDOFF", "COMPLETED", "REJECTED", "EXECUTIVE_OVERRIDE", "SALES_REVISION"] }, toDepartment: { not: null } }, _avg: { durationMinutes: true }, _count: { _all: true } }),
    prisma.rfqQuotation.groupBy({ by: ["currentStageDepartment"], where: { completedAt: null, stageDeadline: { lt: new Date() }, currentStageDepartment: { not: null } }, _count: { _all: true } }),
    prisma.$queryRaw<Array<{ revenue: number | bigint | null }>>(Prisma.sql`SELECT COALESCE(SUM("proposedPriceVnd" * "areaSqm"), 0) AS revenue FROM "RfqQuotation" WHERE "approvalStatus" = 'WON'`),
    prisma.rfqQuotation.groupBy({ by: ["approvalStatus"], where: { approvalStatus: { in: ["WON", "LOST"] } }, _count: { _all: true } }),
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
  const wonCount = dealCounts.find((row) => row.approvalStatus === "WON")?._count._all ?? 0;
  const lostCount = dealCounts.find((row) => row.approvalStatus === "LOST")?._count._all ?? 0;
  const winRatePercent = wonCount + lostCount ? wonCount / (wonCount + lostCount) * 100 : 0;
  const byProduct = categoryRows.map((row) => ({
    category: row.category,
    label: ({ INDOOR_FLOORING: "Ván sàn", INDOOR_WALL_CEILING: "Vách/Trần", OUTDOOR_DECKING: "Decking", OUTDOOR_WALL: "Vách Outdoor", BOARD: "Board" } as Record<string, string>)[row.category] ?? row.category,
    revenue: Number(row.revenue ?? 0),
  }));
  const monthly = Array.from({ length: 12 }, (_, index) => { const date = new Date(Date.UTC(ictYear, ictMonth - 11 + index, 1)); return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`; });
  const trendMap = new Map(monthlyTrend.map((row) => [row.month, row]));
  if (role === "SALES_MANAGER") {
    const [salesPipeline, salesRecognized, salesDeals] = await Promise.all([
      prisma.$queryRaw<Array<{ revenue: number | bigint | null }>>(Prisma.sql`SELECT COALESCE(SUM(q."proposedPriceVnd" * q."areaSqm"), 0) AS revenue FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" WHERE u."departmentCode" = 'SALES' AND q."approvalStatus" IN (${Prisma.join(pipelineStatuses)})`),
      prisma.$queryRaw<Array<{ revenue: number | bigint | null }>>(Prisma.sql`SELECT COALESCE(SUM(q."proposedPriceVnd" * q."areaSqm"), 0) AS revenue FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" WHERE u."departmentCode" = 'SALES' AND q."approvalStatus" = 'WON'`),
      prisma.$queryRaw<Array<{ status: string; count: number | bigint }>>(Prisma.sql`SELECT q."approvalStatus" AS status, COUNT(*) AS count FROM "RfqQuotation" q JOIN "User" u ON u."id" = q."createdByUserId" WHERE u."departmentCode" = 'SALES' AND q."approvalStatus" IN ('WON', 'LOST') GROUP BY q."approvalStatus"`),
    ]);
    const salesWonCount = Number(salesDeals.find((row) => row.status === "WON")?.count ?? 0);
    const salesLostCount = Number(salesDeals.find((row) => row.status === "LOST")?.count ?? 0);
    response.json({
      kpiSummary: { totalRfqs: salesRanking.reduce((sum, row) => sum + Number(row.rfqCount), 0) },
      salesRanking: salesRanking.map((row) => ({ userId: row.userId, salesName: row.salesName, rfqCount: Number(row.rfqCount), revenueVnd: Number(row.revenue ?? 0), wonRevenueVnd: Number(row.wonRevenue ?? 0) })),
      salesMetrics: { pipelineForecastVnd: Number(salesPipeline[0]?.revenue ?? 0), recognizedRevenueVnd: Number(salesRecognized[0]?.revenue ?? 0), wonCount: salesWonCount, lostCount: salesLostCount, winRatePercent: salesWonCount + salesLostCount ? salesWonCount / (salesWonCount + salesLostCount) * 100 : 0 },
      discountApprovals,
      slaBottleneck,
    });
    return;
  }
  if (role === "TECH_MANAGER") {
    response.json({
      kpiSummary: { totalRfqs: quotationCount, totalPendingApprovals: pendingApprovals, slaDelayedCount: Number(slaCounts.RED ?? 0) },
      technicalVolume: { netVolumeM3: Number(technicalVolumeRows[0]?.netVolumeM3 ?? 0), grossVolumeM3: Number(technicalVolumeRows[0]?.grossVolumeM3 ?? 0) },
      yieldDistribution: yieldRows.map((row) => ({ component: row.costCategory, averageYieldFactor: row._avg.yieldFactor ?? 0, count: row._count._all })),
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
    approvalStatusDistribution: approvals,
    slaHealthBreakdown: sla,
    monthlyTrend: monthly.map((month) => { const row = trendMap.get(month); return { month, revenueVnd: Number(row?.revenue ?? 0), grossMarginPercent: row?.grossMarginPercent ?? 0, ebitPercent: row?.ebitPercent ?? 0 }; }),
    costComposition: { directMaterialVnd: costComposition._avg.totalDirectMaterialCostVnd ?? 0, laborVnd: costComposition._avg.directLaborCostVnd ?? 0, overheadVnd: costComposition._avg.factoryOverheadCostVnd ?? 0 },
    technicalVolume: { netVolumeM3: Number(technicalVolumeRows[0]?.netVolumeM3 ?? 0), grossVolumeM3: Number(technicalVolumeRows[0]?.grossVolumeM3 ?? 0) },
    yieldDistribution: yieldRows.map((row) => ({ component: row.costCategory, averageYieldFactor: row._avg.yieldFactor ?? 0, count: row._count._all })),
    salesRanking: salesRanking.map((row) => ({ userId: row.userId, salesName: row.salesName, rfqCount: Number(row.rfqCount), revenueVnd: Number(row.revenue ?? 0), wonRevenueVnd: Number(row.wonRevenue ?? 0) })),
    discountApprovals,
    slaBottleneck,
  });
});

router.get("/sales-users", async (request: AuthenticatedRequest, response) => {
  if (!["EXECUTIVE", "SALES_MANAGER", "PRICING_MANAGER", "TECH_MANAGER", "SYSTEM_ADMIN"].includes(request.auth!.role)) {
    response.status(403).json({ error: "Manager role required" }); return;
  }
  const users = await prisma.user.findMany({ where: { departmentCode: "SALES", isActive: true }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true, username: true } });
  response.json({ users });
});

router.get("/:id/costing-details", async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["PRICING_STAFF", "PRICING_MANAGER", "TECH_MANAGER", "TECH_STAFF", "SALES_MANAGER", "EXECUTIVE"].includes(role)) {
    response.status(403).json({ error: "Pricing or Technical role required" }); return;
  }
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id <= 0) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const quotation = await prisma.rfqQuotation.findFirst({
    where: role === "SALES_MANAGER" ? { id, createdBy: { departmentCode: "SALES" } } : { id },
    select: {
      id: true, rfqCode: true, customerName: true, costingProfileSnapshotJson: true, costingProfileCode: true, productCategory: true, specType: true,
      woodFaceType: true, subFramePackage: true, areaSqm: true, quantityUnit: true, proposedPriceVnd: true, calculatedFactoryCost: true,
      salesMultiplier: true, quoteVersion: true, createdAt: true, slaStatus: true, slaDeadline: true, estimateSlaDeadline: true, approvalStatus: true,
      isLocked: true, lockedAt: true, lockedByUserId: true,
      currentStageDepartment: true, completedAt: true,
      statusLogs: { where: { actionNote: { contains: "CUSTOM_SPEC_PENDING" } }, select: { id: true }, take: 1 },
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
  const canViewApprovalMetrics = ["SALES_MANAGER", "EXECUTIVE"].includes(role);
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
  const savedQuotation = isRecord(savedSnapshot.quotation) ? savedSnapshot.quotation : {};
  const profileSnapshot = isRecord(savedSnapshot.profileSnapshot) ? savedSnapshot.profileSnapshot : {};
  const metadata = isRecord(savedSnapshot.metadata) ? savedSnapshot.metadata : {};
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
    ...(multiItemQuote ? { items: multiItemQuote.items, subtotalVnd: multiItemQuote.subtotalVnd, vatRate: multiItemQuote.vatRate,
      vatVnd: multiItemQuote.vatVnd, grandTotalVnd: multiItemQuote.grandTotalVnd } : {}),
    calculatedFactoryCost: role === "SALES_MANAGER" ? undefined : details.calculatedFactoryCost,
    projectName: projectNameFromSnapshot(costingProfileSnapshotJson),
    customerType: customerTypeFromSnapshot(costingProfileSnapshotJson),
    baselineCostPriceRatio: canViewFinancials ? baseCostPriceRatio : undefined,
    costingSource: canViewFinancials ? costingSource : undefined,
    financialOverride: role === "PRICING_MANAGER" && isRecord(metadata.financialOverride) ? metadata.financialOverride : undefined,
    baseTargetPriceVnd: canViewQuoteMetrics ? baseTargetPriceVnd : undefined,
    workflowStatus: quotation.currentStageDepartment === "TECHNICAL" && !quotation.completedAt && quotation.statusLogs.length
      ? "CUSTOM_SPEC_PENDING" : quotation.approvalStatus,
    isCustomSpecPending: quotation.currentStageDepartment === "TECHNICAL" && !quotation.completedAt && quotation.statusLogs.length > 0,
    proposedTotalVnd: canViewQuoteMetrics ? multiItemQuote?.grandTotalVnd ?? quotation.proposedPriceVnd * quotation.areaSqm : undefined,
    discountAmountVnd: canViewQuoteMetrics && quotation.salesMultiplier > 0
      ? ((baseTargetPriceVnd ?? quotation.proposedPriceVnd) - quotation.proposedPriceVnd) * quotation.areaSqm : undefined,
    discountPercent: canViewQuoteMetrics ? roundPercent(Math.max(0, (1 - quotation.salesMultiplier) * 100)) : undefined,
    approvalReason: canViewApprovalMetrics ? explainRfqApproval(baseCostPriceRatio, quotation.salesMultiplier, quotation.proposedPriceVnd * quotation.areaSqm, approvalPolicy) : undefined,
    costPriceRatioPercent: canViewFinancials || role === "EXECUTIVE" ? roundPercent(baseCostPriceRatio * 100) : undefined,
    grossMarginPercent: (canViewFinancials || role === "EXECUTIVE") && baseTargetPriceVnd ? roundPercent((baseTargetPriceVnd - quotation.calculatedFactoryCost) / baseTargetPriceVnd * 100) : undefined,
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
  const id = Number(request.params.id);
  const body = request.body as Record<string, unknown> | undefined;
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  const directMaterialCostVnd = body?.directMaterialCostVnd;
  const costPriceRatio = body?.costPriceRatio;
  const exchangeRateUsd = body?.exchangeRateUsd;
  const laborRatePercent = body?.laborRatePercent;
  const overheadRatePercent = body?.overheadRatePercent;
  if (!Number.isInteger(id) || id <= 0 || !reason || reason.length > 1000
    || ![directMaterialCostVnd, costPriceRatio, exchangeRateUsd, laborRatePercent, overheadRatePercent]
      .every((value) => typeof value === "number" && Number.isFinite(value))) {
    response.status(400).json({ error: "A valid RFQ, financial values and adjustment reason are required" }); return;
  }
  const current = await prisma.rfqQuotation.findUnique({ where: { id }, include: { costBreakdown: true } });
  if (!current?.costBreakdown) { response.status(404).json({ error: "RFQ costing details not found" }); return; }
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
    const approvalStatus = computed.approvalStatus as ApprovalStatus;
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
        snapshotJson: JSON.stringify({ quotation: current, costBreakdown: current.costBreakdown }),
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
        quoteVersion: nextVersion,
        rejectionReason: null,
        pricingApprovedByUserId: null,
        pricingApprovedAt: null,
        executiveApprovedByUserId: null,
        executiveApprovedAt: null,
        costingProfileSnapshotJson: JSON.stringify({ ...previousOverride, metadata: {
          ...snapshotMetadata,
          baseTargetPriceVnd: computed.baseTargetPriceVnd,
          financialOverride: nextOverride,
        } }),
      } });
      await tx.rfqVersionHistory.create({ data: {
        quotationId: id, version: nextVersion, changedByUserId: request.auth!.userId,
        changeNote: `Pricing financial override: ${reason}`,
        snapshotJson: JSON.stringify({ quotation, costBreakdown: financial, financialOverride: nextOverride }),
      } });
      const destination = approvalStatus === "PENDING_EXEC" ? "EXECUTIVE"
        : approvalStatus === "PENDING_SALES_MGR" ? "SALES" : "SALES";
      await handoffStage(tx, id, destination, now, request.auth!.userId,
        `PRICING_FINANCIAL_OVERRIDE ${current.quoteVersion} → ${nextVersion}; ${approvalStatus}; ${reason}`);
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
  const quotationId = Number(request.params.id);
  const skuCode = typeof request.body?.skuCode === "string" ? request.body.skuCode.trim() : "";
  const quantity = request.body?.quantity;
  if (!Number.isInteger(quotationId) || quotationId <= 0 || !skuCode || typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) {
    response.status(400).json({ error: "Valid quotation, material SKU and positive per-unit quantity are required" }); return;
  }
  const [quotation, material, fx] = await Promise.all([
    prisma.rfqQuotation.findUnique({ where: { id: quotationId }, include: { costBreakdown: true } }),
    prisma.priceBank.findFirst({ where: { materialCode: skuCode, status: "ACTIVE", isActive: true } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
  ]);
  if (!quotation || !material) { response.status(404).json({ error: "RFQ or active Price Bank SKU not found" }); return; }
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
  const totals = calculateMultiItemTotals(items, multi.vatRate, approvalPolicy);
  const nextVersion = incrementQuoteVersion(quotation.quoteVersion);
  const now = new Date();
  const nextMulti = { ...multi, items, subtotalVnd: totals.subtotalVnd, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd };
  const metadata = isRecord(snapshot.metadata) ? snapshot.metadata : {};
  const nextSnapshot = JSON.stringify({ ...snapshot, metadata: { ...metadata, multiItemQuote: nextMulti } });
  const weightedFactoryCost = items.reduce((sum, row) => sum + (row.factoryCostVnd ?? 0) * row.quantity, 0);
  const weightedMaterialCost = items.reduce((sum, row) => sum + (row.directMaterialCostVnd ?? 0) * row.quantity, 0);
  const weightedBasePrice = items.reduce((sum, row) => sum + row.baseUnitPrice * row.quantity, 0);
  const rfqMultiplier = items[0]?.multiplier ?? quotation.salesMultiplier;
  const approvalStatus = resolveOverrideApprovalStatus({ baselineCostPriceRatio: Math.max(...items.map((row) => row.baselineCostPriceRatio)),
    salesMultiplier: Math.min(...items.map((row) => row.multiplier)), totalOrderValueVnd: totals.grandTotalVnd,
    previousFactoryCostVnd: quotation.calculatedFactoryCost, currentFactoryCostVnd: weightedFactoryCost }, approvalPolicy) as ApprovalStatus;
  const updated = await prisma.$transaction(async (tx) => {
    await ensureImmutableVersionSnapshot(tx, { quotationId, version: quotation.quoteVersion, changedByUserId: request.auth!.userId,
      changeNote: "Snapshot before Pricing custom material override", snapshotJson: JSON.stringify({ quotation, costBreakdown: quotation.costBreakdown }) });
    const saved = await tx.rfqQuotation.update({ where: { id: quotationId }, data: { costingProfileSnapshotJson: nextSnapshot, quoteVersion: nextVersion,
      approvalStatus, proposedPriceVnd: totals.subtotalVnd, calculatedFactoryCost: weightedFactoryCost, salesMultiplier: rfqMultiplier,
      pricingApprovedByUserId: null, pricingApprovedAt: null, executiveApprovedByUserId: null, executiveApprovedAt: null,
      costBreakdown: quotation.costBreakdown ? { update: { totalDirectMaterialCostVnd: weightedMaterialCost, totalFactoryCostVnd: weightedFactoryCost,
        proposedPriceVnd: totals.subtotalVnd, costPriceRatio: weightedMaterialCost > 0 ? weightedMaterialCost / Math.max(1, weightedBasePrice) : baselineRatio } } : undefined,
    } });
    await tx.rfqVersionHistory.create({ data: { quotationId, version: nextVersion, changedByUserId: request.auth!.userId,
      changeNote: `Added ${material.materialCode} to item ${item.id}`, snapshotJson: JSON.stringify({ quotation: saved, multiItemQuote: nextMulti }) } });
    await tx.rfqStatusLog.create({ data: { rfqId: quotationId, fromDepartment: "PRICING", toDepartment: "PRICING", entryTime: now,
      actionType: "PRICING_MATERIAL_OVERRIDE", actionNote: `Added ${material.materialCode} x ${quantity}; version=${nextVersion}; status=${approvalStatus}`, actionByUserId: request.auth!.userId } });
    const destination = approvalStatus === "PENDING_EXEC" ? "EXECUTIVE"
      : approvalStatus === "PENDING_SALES_MGR" ? "SALES" : "SALES";
    await handoffStage(tx, quotationId, destination, now, request.auth!.userId, `Pricing SKU override ${quotation.quoteVersion} → ${nextVersion}; ${approvalStatus}`);
    return saved;
  });
  logger.info({ event: "COSTING_MATERIAL_OVERRIDE", rfqId: quotationId, version: nextVersion, skuCode: material.materialCode,
    directMaterialCostVnd, factoryCostVnd: weightedFactoryCost, baseTargetPriceVnd: weightedBasePrice,
    baselineCostPriceRatio: weightedBasePrice > 0 ? weightedMaterialCost / weightedBasePrice : null,
    proposedPriceVnd: totals.subtotalVnd, approvalStatus, actorUserId: request.auth!.userId });
  response.json(salesDataMask({ success: true, quotation: updated, items, subtotalVnd: totals.subtotalVnd, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd, approvalStatus }, request.auth!.role));
});

router.get("/:id", async (request: AuthenticatedRequest, response) => {
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id <= 0) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const role = request.auth!.role;
  const where: Prisma.RfqQuotationWhereInput = role === "SALES_STAFF"
    ? { id, createdByUserId: request.auth!.userId }
    : role === "SALES_MANAGER" ? { id, createdBy: { departmentCode: "SALES" } } : { id };
  const quotation = await prisma.rfqQuotation.findFirst({
    where,
    select: { id: true, rfqCode: true, customerName: true, costingProfileSnapshotJson: true, costingProfileCode: true, productCategory: true, specType: true, woodFaceType: true,
      subFramePackage: true, areaSqm: true, proposedPriceVnd: true, calculatedFactoryCost: true, salesMultiplier: true, approvalStatus: true,
      slaStatus: true, createdAt: true, quoteVersion: true, slaDeadline: true, estimateSlaDeadline: true, currentStageDepartment: true,
      isLocked: true, lockedAt: true, lockedByUserId: true,
      stageStartedAt: true, stageDeadline: true, completedAt: true, totalDurationMinutes: true, isPriority: true,
      createdByUserId: true, createdBy: { select: { departmentCode: true, fullName: true } }, rejectionReason: true },
  });
  if (!quotation) { response.status(404).json({ error: "RFQ not found" }); return; }
  const now = new Date();
  const { costingProfileSnapshotJson, ...quotationRow } = quotation;
  const multiItemQuote = readMultiItemSnapshot(costingProfileSnapshotJson);
  const baseTargetPriceVnd = baseTargetPriceFromSnapshot(costingProfileSnapshotJson)
    ?? (quotation.salesMultiplier > 0 ? quotation.proposedPriceVnd / quotation.salesMultiplier : undefined);
  const stageAware = { ...quotationRow, baseTargetPriceVnd,
    ...(multiItemQuote ? { items: multiItemQuote.items, subtotalVnd: multiItemQuote.subtotalVnd, vatRate: multiItemQuote.vatRate,
      vatVnd: multiItemQuote.vatVnd, grandTotalVnd: multiItemQuote.grandTotalVnd } : {}),
    discountAmountVnd: baseTargetPriceVnd === undefined ? undefined : Math.max(0, (baseTargetPriceVnd - quotation.proposedPriceVnd) * quotation.areaSqm),
    discountPercent: roundPercent(Math.max(0, (1 - quotation.salesMultiplier) * 100)),
    proposedTotalVnd: multiItemQuote?.grandTotalVnd ?? quotation.proposedPriceVnd * quotation.areaSqm,
    projectName: projectNameFromSnapshot(costingProfileSnapshotJson), customerType: customerTypeFromSnapshot(costingProfileSnapshotJson), masterVersions: await resolveMasterVersionBadges(costingProfileSnapshotJson, quotation.costingProfileCode), stageSlaStatus: quotation.completedAt ? "COMPLETE" : quotation.stageDeadline ? getStageSlaStatus(quotation.stageDeadline, now) : "UNTRACKED",
    elapsedMinutes: quotation.completedAt ? quotation.totalDurationMinutes : durationMinutes(quotation.createdAt, now) };
  response.json(technicalDataMask(salesDataMask(stageAware, role), role));
});

router.get("/:id/versions", async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["SALES_STAFF", "SALES_MANAGER", "TECH_STAFF", "TECH_MANAGER", "PRICING_MANAGER", "EXECUTIVE"].includes(role)) {
    response.status(403).json({ error: "Sales, manager, or executive role required" }); return;
  }
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id <= 0) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const quotation = await prisma.rfqQuotation.findUnique({ where: { id }, select: { id: true, createdByUserId: true, createdBy: { select: { departmentCode: true } } } });
  if (!quotation) { response.status(404).json({ error: "RFQ not found" }); return; }
  if (role === "SALES_STAFF" && quotation.createdByUserId !== request.auth!.userId) { response.status(404).json({ error: "RFQ not found" }); return; }
  if (role === "SALES_MANAGER" && quotation.createdBy.departmentCode !== "SALES") { response.status(404).json({ error: "RFQ not found" }); return; }
  const versions = await prisma.rfqVersionHistory.findMany({
    where: { quotationId: id }, orderBy: { createdAt: "desc" },
    select: { id: true, version: true, snapshotJson: true, changeNote: true, createdAt: true, changedBy: { select: { fullName: true, username: true } } },
  });
  const requiresMask = ["SALES_STAFF", "SALES_MANAGER", "TECH_STAFF", "TECH_MANAGER"].includes(role);
  const safeVersions = requiresMask ? versions.map((version) => {
    let snapshot: unknown;
    try { snapshot = JSON.parse(version.snapshotJson); } catch { snapshot = {}; }
    const salesMasked = salesDataMask(snapshot, role);
    return { ...version, snapshotJson: JSON.stringify(technicalDataMask(salesMasked, role)) };
  }) : versions;
  response.json({ versions: safeVersions });
});

router.get("/:id/revision-details", async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!['SALES_STAFF', 'SALES_MANAGER'].includes(role)) { response.status(403).json({ error: "Sales role required" }); return; }
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id <= 0) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const quotation = await prisma.rfqQuotation.findUnique({ where: { id }, include: {
    createdBy: { select: { departmentCode: true } },
    bomItems: { orderBy: { id: "asc" } },
    costingProfile: { select: { finishType: true, bomJson: true } },
  } });
  if (!quotation || (role === "SALES_STAFF" && quotation.createdByUserId !== request.auth!.userId) || (role === "SALES_MANAGER" && quotation.createdBy.departmentCode !== "SALES")) {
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
  response.json(salesDataMask({
    id: quotation.id, rfqCode: quotation.rfqCode, quoteVersion: quotation.quoteVersion,
    nextVersion: incrementQuoteVersion(quotation.quoteVersion), rejectionReason: quotation.rejectionReason,
    customerName: quotation.customerName,
    projectName: projectNameFromSnapshot(quotation.costingProfileSnapshotJson),
    customerType: customerTypeFromSnapshot(quotation.costingProfileSnapshotJson),
    productCategory: quotation.productCategory, specType: quotation.specType, structureType,
    woodFaceCode: faceCode, areaSqm: quotation.areaSqm, salesMultiplier: quotation.salesMultiplier,
    coreMaterial: quotation.costingProfile ? profileCoreMaterialFromBomJson(quotation.costingProfile.bomJson) : "",
    finishType: quotation.costingProfile?.finishType ?? "",
    subFramePackage: quotation.subFramePackage ?? "NONE", thicknessMm: selectedThicknessMm,
    widthMm: productDimension?.widthMm ?? null, lengthMm: productDimension?.lengthMm ?? null,
    solidThicknessM: solidThicknessMm / 1000,
  }, role));
});

router.get("/:id/costing-report.xls", async (request: AuthenticatedRequest, response) => {
  if (request.auth!.role !== "PRICING_MANAGER") { response.status(403).json({ error: "Pricing manager role required" }); return; }
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id <= 0) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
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
  const id = Number(request.params.id);
  const changes = request.body?.changes;
  const reason = typeof request.body?.reason === "string" ? request.body.reason.trim() : "";
  if (!Number.isInteger(id) || id <= 0 || !Array.isArray(changes) || changes.length === 0 || !reason) {
    response.status(400).json({ error: "Valid RFQ id, non-empty changes and adjustment reason are required" }); return;
  }
  const quotation = await prisma.rfqQuotation.findUnique({ where: { id }, include: { bomItems: true, costBreakdown: true } });
  if (!quotation?.costBreakdown) { response.status(404).json({ error: "RFQ costing details not found" }); return; }
  const byId = new Map(quotation.bomItems.map((item) => [item.id, item]));
  const updates: Array<{ id: number; data: { yieldFactor?: number; glueNormKgM2?: number; paintAreaM2?: number; grossVolumeM3?: number | null; totalCostVnd: number } }> = [];
  for (const change of changes as Array<Record<string, unknown>>) {
    const bomId = change.id;
    const current = typeof bomId === "number" ? byId.get(bomId) : undefined;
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
      snapshotJson: JSON.stringify({ quotation, bomItems: quotation.bomItems, costBreakdown: quotation.costBreakdown }),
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
        discountPercent: Math.max(0, (1 - quotation.salesMultiplier) * 100),
        discountAmountVnd: Math.max(0, (baseTargetPrice - proposedPrice) * quotation.areaSqm),
      }),
      quoteVersion: nextVersion, rejectionReason: null, pricingApprovedByUserId: null, pricingApprovedAt: null,
      executiveApprovedByUserId: null, executiveApprovedAt: null,
    } });
    await tx.rfqVersionHistory.create({ data: {
      quotationId: id, version: nextVersion, changedByUserId: request.auth!.userId,
      changeNote: `Technical BOM adjustment: ${reason}`,
      snapshotJson: JSON.stringify({ quotation: result, bomItems: updatedItems, costBreakdown: financial }),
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
  const legacyPendingPricingRows = await prisma.$queryRaw<Array<{ id: number }>>(Prisma.sql`SELECT "id" AS id FROM "RfqQuotation" WHERE "approvalStatus" = ${LEGACY_PENDING_PRICING_STATUS}`);
  const legacyPendingPricingIds = legacyPendingPricingRows.map((row) => row.id);
  if (role === "SALES_STAFF") clauses.push({ createdByUserId: request.auth!.userId });
  if (role === "SALES_MANAGER") clauses.push({ createdBy: { departmentCode: "SALES" } });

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
    const projectRows = await prisma.$queryRaw<Array<{ id: number }>>(Prisma.sql`SELECT "id" AS id FROM "RfqQuotation" WHERE LOWER(COALESCE("costingProfileSnapshotJson", '')) LIKE ${`%${search.toLowerCase()}%`}`);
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
    const valueRows = await prisma.$queryRaw<Array<{ id: number }>>(Prisma.sql`SELECT "id" AS id FROM "RfqQuotation" WHERE ${Prisma.join(valueConditions, " AND ")}`);
    clauses.push({ id: { in: valueRows.map((row) => row.id) } });
  }
  if (request.query.salesUserId !== undefined) {
    const salesUserId = Number(request.query.salesUserId);
    if (!Number.isInteger(salesUserId) || salesUserId <= 0) { response.status(400).json({ error: "Invalid salesUserId" }); return; }
    clauses.push({ createdByUserId: salesUserId });
  }
  if (request.query.largeOrPending === "true") {
    const approvalPolicy = await loadApprovalPolicy(prisma);
    const largeRows = await prisma.$queryRaw<Array<{ id: number }>>(Prisma.sql`SELECT "id" AS id FROM "RfqQuotation" WHERE "proposedPriceVnd" * "areaSqm" >= ${approvalPolicy.executiveMinContractVnd}`);
    clauses.push({ OR: [
      { approvalStatus: { in: ["PENDING_SALES_MGR", "PENDING_PRICING_AND_EXEC", "PENDING_PRICING", "PENDING_EXEC"] } },
      { id: { in: legacyPendingPricingIds } },
      { id: { in: largeRows.map((row) => row.id) } },
    ] });
  }
  const where: Prisma.RfqQuotationWhereInput = clauses.length ? { AND: clauses } : {};
  const [total, quotations] = await Promise.all([
    prisma.rfqQuotation.count({ where }),
    prisma.rfqQuotation.findMany({
      where, orderBy: [{ [sortBy]: sortOrder }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize,
      select: { id: true, rfqCode: true, customerName: true, costingProfileSnapshotJson: true, costingProfileCode: true, productCategory: true, specType: true, woodFaceType: true,
        subFramePackage: true, areaSqm: true, proposedPriceVnd: true, salesMultiplier: true, approvalStatus: true, slaStatus: true, createdAt: true, quoteVersion: true, slaDeadline: true, estimateSlaDeadline: true,
        isLocked: true, lockedAt: true, lockedByUserId: true,
        currentStageDepartment: true, stageStartedAt: true, stageDeadline: true, completedAt: true, totalDurationMinutes: true, isPriority: true,
        createdByUserId: true, createdBy: { select: { departmentCode: true, fullName: true } }, calculatedFactoryCost: true, rejectionReason: true,
        pricingApprovedAt: true, executiveApprovedAt: true,
        statusLogs: { where: { actionNote: { contains: "CUSTOM_SPEC_PENDING" } }, select: { id: true }, take: 1 } },
    }),
  ]);
  const now = new Date();
  const stageAwareQuotations = await Promise.all(quotations.map(async (quotation) => {
    const { costingProfileSnapshotJson, ...quotationRow } = quotation;
    const multiItemQuote = readMultiItemSnapshot(costingProfileSnapshotJson);
    const baseTargetPriceVnd = baseTargetPriceFromSnapshot(costingProfileSnapshotJson)
      ?? (quotation.salesMultiplier > 0 ? quotation.proposedPriceVnd / quotation.salesMultiplier : undefined);
    return { ...quotationRow, baseTargetPriceVnd,
    ...(multiItemQuote ? {
      items: multiItemQuote.items,
      subtotalVnd: multiItemQuote.subtotalVnd,
      vatRate: multiItemQuote.vatRate,
      vatVnd: multiItemQuote.vatVnd,
      grandTotalVnd: multiItemQuote.grandTotalVnd,
    } : {}),
    proposedTotalVnd: multiItemQuote?.grandTotalVnd ?? quotation.proposedPriceVnd * quotation.areaSqm,
    discountPercent: roundPercent(Math.max(0, (1 - quotation.salesMultiplier) * 100)),
    discountAmountVnd: baseTargetPriceVnd === undefined ? undefined : Math.max(0, (baseTargetPriceVnd - quotation.proposedPriceVnd) * quotation.areaSqm),
    projectName: projectNameFromSnapshot(costingProfileSnapshotJson), customerType: customerTypeFromSnapshot(costingProfileSnapshotJson),
    masterVersions: await resolveMasterVersionBadges(costingProfileSnapshotJson, quotation.costingProfileCode),
    workflowStatus: quotation.currentStageDepartment === "TECHNICAL" && !quotation.completedAt && quotation.statusLogs.length > 0
      ? "CUSTOM_SPEC_PENDING" : quotation.approvalStatus,
    isCustomSpecPending: quotation.currentStageDepartment === "TECHNICAL" && !quotation.completedAt && quotation.statusLogs.length > 0,
    dealLossReason: quotation.approvalStatus === "LOST" ? quotation.rejectionReason : null,
    stageSlaStatus: quotation.completedAt ? "COMPLETE" : quotation.stageDeadline ? getStageSlaStatus(quotation.stageDeadline, now) : "UNTRACKED",
    elapsedMinutes: quotation.completedAt ? quotation.totalDurationMinutes : durationMinutes(quotation.createdAt, now),
  }; }));
  response.json({ quotations: technicalDataMask(salesDataMask(stageAwareQuotations, role), role), pagination: { page, pageSize, limit: pageSize, total, pages: Math.ceil(total / pageSize) } });
});

router.post("/:id/stage/complete", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id <= 0) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const role = request.auth!.role;
  const departmentByRole: Record<string, string> = { TECH_MANAGER: "TECHNICAL", PRICING_MANAGER: "PRICING", SALES_MANAGER: "SALES" };
  const department = departmentByRole[role];
  if (!department) { response.status(403).json({ error: "Manager role required to complete a stage" }); return; }
  try {
    const approvalPolicy = await loadApprovalPolicy(prisma);
    const result = await prisma.$transaction(async (tx) => {
      const quote = await tx.rfqQuotation.findUnique({ where: { id }, include: { costBreakdown: true } });
      if (!quote) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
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
        const directMaterialCostVnd = quote.costBreakdown?.totalDirectMaterialCostVnd ?? 0;
        const baseTargetPriceVnd = baseTargetPriceFromSnapshot(quote.costingProfileSnapshotJson)
          ?? calculateProposedPrice(directMaterialCostVnd, quote.costBreakdown?.costPriceRatio ?? DEFAULT_COST_PRICE_RATIO, 1);
        const ratio = quote.costBreakdown?.costPriceRatio ?? (baseTargetPriceVnd > 0 ? directMaterialCostVnd / baseTargetPriceVnd : Number.POSITIVE_INFINITY);
        await tx.rfqQuotation.update({ where: { id }, data: { pricingApprovedAt: now, pricingApprovedByUserId: request.auth!.userId } });
        const route = quote.approvalStatus === "PENDING_EXEC" ? "PENDING_EXEC"
          : resolveRfqApprovalStatus(ratio, quote.salesMultiplier, quote.proposedPriceVnd * quote.areaSqm, approvalPolicy);
        if (route === "AUTO_APPROVED") {
          await tx.rfqQuotation.update({ where: { id }, data: { approvalStatus: "APPROVED", rejectionReason: null } });
          const completed = await finishRfqSla(tx, id, now, request.auth!.userId, note || "Pricing stage completed");
          await tx.rfqStatusLog.create({ data: { rfqId: id, entryTime: now, exitTime: now, durationMinutes: 0, actionType: "RFQ_APPROVED", actionNote: `Pricing completed within ${(approvalPolicy.maxBaselineCostPriceRatio * 100).toFixed(2)}% Cost/Price threshold`, actionByUserId: request.auth!.userId } });
          return completed;
        }
        if (route === "PENDING_SALES_MGR") {
          await tx.rfqQuotation.update({ where: { id }, data: { approvalStatus: "PENDING_SALES_MGR" } });
          return handoffStage(tx, id, "SALES", now, request.auth!.userId, note || "Pricing completed; Sales Manager approval required");
        }
        await tx.rfqQuotation.update({ where: { id }, data: { approvalStatus: "PENDING_EXEC" } });
        return handoffStage(tx, id, "EXECUTIVE", now, request.auth!.userId, note || "Executive approval required by the unified approval policy");
      }
      if (department === "SALES" && quote.approvalStatus === "PENDING_SALES_MGR") {
        await tx.rfqQuotation.update({ where: { id }, data: { approvalStatus: "APPROVED", rejectionReason: null } });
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
  if (!["SALES_MANAGER", "TECH_MANAGER", "PRICING_MANAGER", "EXECUTIVE"].includes(role)) { response.status(403).json({ error: "Manager role required" }); return; }
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id <= 0) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const note = typeof request.body?.note === "string" ? request.body.note.trim().slice(0, 500) : "Priority follow-up requested";
  try {
    const quotation = await prisma.$transaction(async (tx) => {
      const current = await tx.rfqQuotation.findUnique({ where: { id }, select: { currentStageDepartment: true, completedAt: true } });
      if (!current) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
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
  const id = Number(request.params.id);
  const reason = typeof request.body?.reason === "string" ? request.body.reason.trim().slice(0, 500) : "";
  if (!Number.isInteger(id) || id <= 0 || !reason) { response.status(400).json({ error: "Valid RFQ id and override reason are required" }); return; }
  try {
    const quotation = await prisma.$transaction(async (tx) => {
      const current = await tx.rfqQuotation.findUnique({ where: { id } });
      if (!current) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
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
  const id = Number(request.params.id);
  const role = request.auth!.role;
  if (!Number.isInteger(id) || id <= 0) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  if (role !== "SALES_STAFF" && role !== "SALES_MANAGER") { response.status(403).json({ error: "Only Sales roles can export customer quotations" }); return; }
  const currency = String(request.query.currency ?? "VND").toUpperCase();
  if (currency !== "VND" && currency !== "USD") { response.status(400).json({ error: "currency must be VND or USD" }); return; }
  const scope: Prisma.RfqQuotationWhereInput = role === "SALES_STAFF"
    ? { id, createdByUserId: request.auth!.userId }
    : { id, createdBy: { departmentCode: "SALES" } };
  const quotation = await prisma.rfqQuotation.findFirst({ where: scope, include: { createdBy: { select: { fullName: true } }, costBreakdown: { select: { exchangeRateUsd: true } } } });
  if (!quotation) { response.status(404).json({ error: "RFQ not found" }); return; }
  try {
    const multiItemQuote = readMultiItemSnapshot(quotation.costingProfileSnapshotJson);
    const pdf = await generateQuotationPdf({
      rfqCode: quotation.rfqCode, createdAt: quotation.createdAt, customerName: quotation.customerName,
      salesOwner: quotation.createdBy.fullName, slaDeadline: quotation.slaDeadline,
      productCategory: quotation.productCategory, specType: quotation.specType, woodFaceType: quotation.woodFaceType,
      subFramePackage: quotation.subFramePackage, areaSqm: quotation.areaSqm, proposedPriceVnd: quotation.proposedPriceVnd,
      currency: currency as "VND" | "USD", exchangeRateUsd: quotation.costBreakdown?.exchangeRateUsd ?? 26_100,
      projectName: projectNameFromSnapshot(quotation.costingProfileSnapshotJson), vatRate: multiItemQuote?.vatRate ?? 0.08,
      items: multiItemQuote?.items, approvalStatus: quotation.approvalStatus,
    });
    response.setHeader("Content-Type", "application/pdf");
    response.setHeader("Content-Disposition", `attachment; filename="${safePdfFilename(quotation.rfqCode)}"`);
    response.setHeader("Content-Length", pdf.length);
    response.send(pdf);
  } catch {
    response.status(500).json({ error: "Unable to generate draft quotation PDF" });
  }
});

router.get("/:id/export-xlsx", async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (role !== "SALES_STAFF" && role !== "SALES_MANAGER") { response.status(403).json({ error: "Only Sales roles can export customer quotations" }); return; }
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id <= 0) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const currency = String(request.query.currency ?? "VND").toUpperCase();
  if (currency !== "VND" && currency !== "USD") { response.status(400).json({ error: "currency must be VND or USD" }); return; }
  const scope: Prisma.RfqQuotationWhereInput = role === "SALES_STAFF"
    ? { id, createdByUserId: request.auth!.userId }
    : { id, createdBy: { departmentCode: "SALES" } };
  const quotation = await prisma.rfqQuotation.findFirst({ where: scope, include: {
    createdBy: { select: { fullName: true } }, costBreakdown: { select: { exchangeRateUsd: true } },
  } });
  if (!quotation) { response.status(404).json({ error: "RFQ not found" }); return; }
  try {
    const { generateCustomerQuotationSpreadsheet } = await import("../services/quotationSpreadsheetService");
    const multiItemQuote = readMultiItemSnapshot(quotation.costingProfileSnapshotJson);
    const content = await generateCustomerQuotationSpreadsheet({
      rfqCode: quotation.rfqCode, createdAt: quotation.createdAt, customerName: quotation.customerName,
      salesOwner: quotation.createdBy.fullName, productCategory: quotation.productCategory,
      specType: quotation.specType, woodFaceType: quotation.woodFaceType, areaSqm: quotation.areaSqm,
      proposedPriceVnd: quotation.proposedPriceVnd, currency: currency as "VND" | "USD",
      exchangeRateUsd: quotation.costBreakdown?.exchangeRateUsd ?? 26_100,
      projectName: projectNameFromSnapshot(quotation.costingProfileSnapshotJson), vatRate: multiItemQuote?.vatRate ?? 0.08,
      items: multiItemQuote?.items, approvalStatus: quotation.approvalStatus,
    });
    const filename = `${quotation.rfqCode.replace(/[^A-Za-z0-9_-]/g, "_")}-draft-quote.xlsx`;
    response.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    response.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    response.setHeader("Content-Length", content.length);
    response.send(content);
  } catch {
    response.status(500).json({ error: "Unable to generate customer quotation spreadsheet" });
  }
});

const decideQuotation = async (request: AuthenticatedRequest, response: Response) => {
  const id = Number(request.params.id);
  const decision = request.body?.decision;
  if (!Number.isInteger(id) || id <= 0 || !["APPROVE", "REJECT"].includes(decision)) {
    response.status(400).json({ error: "Provide a valid RFQ id and decision (APPROVE or REJECT)" }); return;
  }
  const rejectionReason = typeof request.body?.reason === "string" ? request.body.reason.trim() : "";
  if (decision === "REJECT" && !rejectionReason) { response.status(400).json({ error: "A rejection reason is required" }); return; }
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.rfqQuotation.findUnique({ where: { id }, select: { approvalStatus: true, pricingApprovedAt: true, executiveApprovedAt: true, currentStageDepartment: true, completedAt: true, salesMultiplier: true } });
      if (!current) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
      if (current.completedAt) throw Object.assign(new Error("RFQ SLA is already complete"), { statusCode: 409 });
      const role = request.auth!.role;
      if (current.approvalStatus === "PENDING_EXEC" && role === "EXECUTIVE") {
        const now = new Date();
        if (current.currentStageDepartment !== "EXECUTIVE") {
          await handoffStage(tx, id, "EXECUTIVE", now, request.auth!.userId,
            "RFQ đang PENDING_EXEC; đồng bộ công đoạn sang Executive trước khi ra quyết định.");
        }
        const changed = await tx.rfqQuotation.updateMany({ where: { id, approvalStatus: "PENDING_EXEC" }, data: { approvalStatus: decision === "APPROVE" ? "APPROVED" : "REJECTED", rejectionReason: decision === "REJECT" ? rejectionReason : null, executiveApprovedAt: decision === "APPROVE" ? now : undefined, executiveApprovedByUserId: decision === "APPROVE" ? request.auth!.userId : undefined } });
        if (!changed.count) throw Object.assign(new Error("RFQ approval state changed; reload before deciding"), { statusCode: 409 });
        await finishRfqSla(tx, id, now, request.auth!.userId, decision === "REJECT" ? `Rejected: ${rejectionReason}` : "Executive approved Pricing exception", decision === "REJECT" ? "REJECTED" : "COMPLETED");
        if (decision === "APPROVE") await tx.rfqStatusLog.create({ data: { rfqId: id, entryTime: now, exitTime: now, durationMinutes: 0, actionType: "RFQ_APPROVED", actionNote: `Executive approved exception; guaranteed sales multiplier ×${current.salesMultiplier.toFixed(2)} at ${now.toISOString()}`, actionByUserId: request.auth!.userId } });
        return tx.rfqQuotation.findUniqueOrThrow({ where: { id }, select: { id: true, rfqCode: true, approvalStatus: true, rejectionReason: true, completedAt: true, executiveApprovedAt: true, salesMultiplier: true } });
      }
      if (current.approvalStatus === "PENDING_SALES_MGR" && role === "SALES_MANAGER") {
        const changed = await tx.rfqQuotation.updateMany({ where: { id, approvalStatus: "PENDING_SALES_MGR" }, data: { approvalStatus: decision === "APPROVE" ? "APPROVED" : "REJECTED", rejectionReason: decision === "REJECT" ? rejectionReason : null } });
        if (!changed.count) throw Object.assign(new Error("RFQ approval state changed; reload before deciding"), { statusCode: 409 });
        const now = new Date();
        if (decision === "REJECT") await finishRfqSla(tx, id, now, request.auth!.userId, `Rejected: ${rejectionReason}`, "REJECTED");
        else if (current.currentStageDepartment === "SALES") {
          await finishRfqSla(tx, id, now, request.auth!.userId, "Sales Manager approved");
          await tx.rfqStatusLog.create({ data: { rfqId: id, entryTime: now, exitTime: now, durationMinutes: 0, actionType: "RFQ_APPROVED", actionNote: "Sales Manager approved", actionByUserId: request.auth!.userId } });
        }
        else await tx.rfqStatusLog.create({ data: { rfqId: id, fromDepartment: current.currentStageDepartment, toDepartment: current.currentStageDepartment, entryTime: now, exitTime: now, durationMinutes: 0, actionType: "SALES_MANAGER_APPROVED", actionNote: "Approval recorded; stage processing continues", actionByUserId: request.auth!.userId } });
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
        await tx.rfqQuotation.updateMany({ where: { id, approvalStatus: "PENDING_PRICING_AND_EXEC" }, data: { approvalStatus: "APPROVED" } });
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
  const id = Number(request.params.id);
  const status = request.body?.status;
  const reason = typeof request.body?.reason === "string" ? request.body.reason.trim() : "";
  if (!Number.isInteger(id) || id <= 0 || !["WON", "LOST"].includes(status)) {
    response.status(400).json({ error: "Cần mã RFQ hợp lệ và trạng thái WON hoặc LOST" }); return;
  }
  if (!["SALES_STAFF", "SALES_MANAGER"].includes(request.auth!.role)) {
    response.status(403).json({ error: "Chỉ Sales Staff hoặc Sales Manager được cập nhật kết quả deal" }); return;
  }
  if (status === "LOST" && !reason) { response.status(400).json({ error: "Cần nhập lý do rớt thầu" }); return; }
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.rfqQuotation.findUnique({ where: { id }, select: { approvalStatus: true, createdByUserId: true, createdBy: { select: { departmentCode: true } } } });
      if (!current || current.createdBy.departmentCode !== "SALES" || (request.auth!.role === "SALES_STAFF" && current.createdByUserId !== request.auth!.userId)) {
        throw Object.assign(new Error("Không tìm thấy RFQ"), { statusCode: 404 });
      }
      if (!["APPROVED", "AUTO_APPROVED"].includes(current.approvalStatus)) {
        throw Object.assign(new Error("Chỉ RFQ đã được duyệt mới được chốt kết quả"), { statusCode: 409 });
      }
      const nextStatus = status as ApprovalStatus;
      const changed = await tx.rfqQuotation.updateMany({
        where: { id, approvalStatus: current.approvalStatus },
        data: { approvalStatus: nextStatus, rejectionReason: status === "LOST" ? reason : null },
      });
      if (!changed.count) throw Object.assign(new Error("RFQ vừa được cập nhật; tải lại trước khi thao tác"), { statusCode: 409 });
      const now = new Date();
      await tx.rfqStatusLog.create({ data: { rfqId: id, entryTime: now, exitTime: now, durationMinutes: 0, actionType: status === "WON" ? "DEAL_WON" : "DEAL_LOST", actionNote: status === "LOST" ? reason : "Đã chốt hợp đồng", actionByUserId: request.auth!.userId } });
      return tx.rfqQuotation.findUniqueOrThrow({ where: { id }, select: { id: true, rfqCode: true, approvalStatus: true, rejectionReason: true } });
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
  return { productCategory, structureType, woodSpecies, coreMaterial, finishType, dimensions, quantity, salesMultiplier, useMasterOverrides: body.useMasterOverrides === true };
}

function hasUsableWorkbookCosting(profile: Prisma.ProductCostingProfileGetPayload<object>) {
  const hasPrice = (profile.baselineUnitPriceVnd !== null && profile.baselineUnitPriceVnd > 0)
    || (profile.baselineUnitPriceUsd !== null && profile.baselineUnitPriceUsd > 0 && profile.sourceExchangeRate !== null && profile.sourceExchangeRate > 0);
  const hasCost = (profile.baselineCostVnd !== null && profile.baselineCostVnd > 0)
    || (profile.baselineCostUsd !== null && profile.baselineCostUsd > 0 && profile.sourceExchangeRate !== null && profile.sourceExchangeRate > 0);
  return profile.status === "ACTIVE" && profile.isActive && hasPrice && hasCost;
}

function profileWoodSpecies(profile: Prisma.ProductCostingProfileGetPayload<object>) {
  if (profile.woodSpecies) return profile.woodSpecies.toUpperCase();
  const name = profile.productName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
  const species = ["white ebony", "cherry burl", "mappa burl", "radiata pine", "sycamore", "bubinga", "walnut", "mahogany", "ebony", "beech", "louro", "oak", "ash", "spruce", "pine"];
  return species.find((value) => name.includes(value))?.toUpperCase().replaceAll(" ", "_") ?? "__UNSPECIFIED__";
}

function profileStructure(profile: Prisma.ProductCostingProfileGetPayload<object>) {
  if (profile.structureType) return profile.structureType.toUpperCase();
  const name = profile.productName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\bsolid\b|nguyen khoi/.test(name)) return "SOLID";
  if (/3\s*(lop|layer)|3-layer/.test(name)) return "3_LAYER";
  if (/2\s*(lop|layer)|2-layer/.test(name)) return "2_LAYER";
  if (/plywood|van ep/.test(name)) return "PLYWOOD";
  if (profile.productCategory === "INDOOR_FLOORING") {
    if (profile.thicknessMm === 18) return "3_LAYER";
    if (profile.thicknessMm === 12 || profile.thicknessMm === 13) return "2_LAYER";
  }
  return "PROFILE_BASED";
}

function profileCoreMaterialFromBomJson(bomJson: string) {
  return workbookProfileCoreMaterial(bomJson);
}

function customSpecProfileMatch(profile: Prisma.ProductCostingProfileGetPayload<object>, input: CustomSpecRequest) {
  const sameDimensions = profile.thicknessMm === input.dimensions.thicknessMm
    && profile.widthMm === input.dimensions.widthMm && profile.lengthMm === input.dimensions.lengthMm;
  const sameSelections = profileStructure(profile) === input.structureType
    && profileWoodSpecies(profile) === input.woodSpecies
    && (!input.coreMaterial || profileCoreMaterialFromBomJson(profile.bomJson) === input.coreMaterial)
    && (profile.finishType ?? "") === input.finishType;
  const integerDimensions = [input.dimensions.thicknessMm, input.dimensions.widthMm, input.dimensions.lengthMm].every(Number.isInteger);
  return { isExact: sameDimensions && sameSelections && integerDimensions };
}

async function findClosestCustomSpecProfile(input: CustomSpecRequest) {
  const profiles = await prisma.productCostingProfile.findMany({
    where: { productCategory: input.productCategory, sourceWorkbook: { in: [...TDSW_RUNTIME_WORKBOOKS] }, status: "ACTIVE", isActive: true },
    orderBy: [{ productName: "asc" }, { sourceWorkbook: "asc" }, { sourceRow: "asc" }],
  });
  const candidates = profiles.filter((profile) => {
    const saleable = profile.sourceWorkbook.startsWith("CLT") ? /^W\d/i.test(profile.productName.trim()) : !/vật tư thi công/i.test(profile.productName);
    return saleable && hasUsableWorkbookCosting(profile);
  });
  const coreCandidates = input.coreMaterial
    ? candidates.filter((profile) => profileCoreMaterialFromBomJson(profile.bomJson) === input.coreMaterial)
    : candidates;
  const sameStructureAndWood = coreCandidates.filter((profile) => profileStructure(profile) === input.structureType
    && profileWoodSpecies(profile) === input.woodSpecies);
  const sameWood = coreCandidates.filter((profile) => profileWoodSpecies(profile) === input.woodSpecies);
  const preferredCandidates = sameStructureAndWood.length ? sameStructureAndWood : sameWood.length ? sameWood : coreCandidates;
  const score = (profile: typeof profiles[number]) => {
    const relativeDimensionDistance = ([
      [input.dimensions.thicknessMm, profile.thicknessMm],
      [input.dimensions.widthMm, profile.widthMm],
      [input.dimensions.lengthMm, profile.lengthMm],
    ] as const).reduce((total, [requested, candidate]) => total + (candidate === null ? 2 : Math.abs(requested - candidate) / Math.max(1, Math.abs(candidate))), 0);
    return relativeDimensionDistance
      + (profileStructure(profile) === input.structureType ? 0 : 4)
      + (profileWoodSpecies(profile) === input.woodSpecies ? 0 : 4)
      + ((profile.finishType ?? "") === input.finishType ? 0 : 1);
  };
  preferredCandidates.sort((a, b) => score(a) - score(b));
  const profile = preferredCandidates[0] ?? null;
  if (!profile) return null;
  const guardrailProfiles = preferredCandidates.filter((candidate) => candidate.finishType === profile.finishType);
  const dimensionGuardrails = deriveDimensionGuardrails(guardrailProfiles);
  const feasibility = assessProductFeasibility({
    productCategory: input.productCategory,
    dimensions: input.dimensions,
    woodSpecies: input.woodSpecies,
    structureType: input.structureType,
    finishType: input.finishType,
    profiles: profiles.map((candidate) => ({ ...candidate, coreMaterial: profileCoreMaterialFromBomJson(candidate.bomJson) })),
  });
  return { profile, ...customSpecProfileMatch(profile, input), dimensionGuardrails,
    isWithinStandardRange: isWithinDimensionGuardrails(input.dimensions, dimensionGuardrails), feasibility };
}

async function calculateCustomSpec(body: Record<string, unknown>, response: Response, role: NonNullable<AuthenticatedRequest["auth"]>["role"], approvalPolicy: ApprovalPolicy) {
  const input = readCustomSpecRequest(body);
  const match = await findClosestCustomSpecProfile(input);
  if (!match) {
    logger.warn({ event: "QUOTE_CONFIG_FALLBACK", profileId: null, filters: input, filtersMissed: ["no configured profile in selected product group"] });
    response.json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Nhóm sản phẩm này chưa có đủ dữ liệu giá để tạo giá tham khảo. P. Kỹ thuật và P. Báo giá cần hoàn tất cấu hình trước." });
    return;
  }
  const [rateSetting, ratioSetting] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } }),
  ]);
  const masterRatio = ratioSetting?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
  const quote = calculateWorkbookProfileQuote({
    baselineUnitPriceUsd: match.profile.baselineUnitPriceUsd, baselineUnitPriceVnd: match.profile.baselineUnitPriceVnd,
    baselineCostVnd: match.profile.baselineCostVnd, baselineCostUsd: match.profile.baselineCostUsd,
    sourceExchangeRate: match.profile.sourceExchangeRate, baselineCostPriceRatio: match.profile.baselineCostPriceRatio,
    salesMultiplier: input.salesMultiplier, useMasterOverrides: input.useMasterOverrides,
    masterExchangeRate: rateSetting?.numberValue ?? 26_100, masterCostPriceRatio: masterRatio,
  });
  const baseQuote = calculateWorkbookProfileQuote({
    baselineUnitPriceUsd: match.profile.baselineUnitPriceUsd, baselineUnitPriceVnd: match.profile.baselineUnitPriceVnd,
    baselineCostVnd: match.profile.baselineCostVnd, baselineCostUsd: match.profile.baselineCostUsd,
    sourceExchangeRate: match.profile.sourceExchangeRate, baselineCostPriceRatio: match.profile.baselineCostPriceRatio,
    salesMultiplier: 1, useMasterOverrides: input.useMasterOverrides,
    masterExchangeRate: rateSetting?.numberValue ?? 26_100, masterCostPriceRatio: masterRatio,
  });
  if (!quote.isCalculated || quote.costBasisVnd === null || !Number.isFinite(quote.costBasisVnd) || quote.costBasisVnd <= 0) {
    logger.warn({ event: "QUOTE_CONFIG_FALLBACK", profileId: match.profile.id, profileCode: match.profile.profileCode,
      filtersMissed: { hasUsablePrice: quote.isCalculated, hasUsableCost: quote.isCalculated && quote.costBasisVnd !== null && quote.costBasisVnd > 0 } });
    response.json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Không thể tạo giá tham khảo từ phương án gần nhất. P. Báo giá cần hoàn thiện đơn giá." });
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
    approvalReasonPreview: approvalReasonPreview(input.salesMultiplier, masterRatio, quote.unitPriceVnd * input.quantity, approvalPolicy),
    baselineCostPriceRatio: masterRatio,
    salesMultiplier: input.salesMultiplier, quantityUnit: match.profile.unit ?? "m²",
    productProfile: { profileCode: match.profile.profileCode, productCategory: match.profile.productCategory, productName: match.profile.productName, unit: match.profile.unit },
    ...(isPending ? { message: outsideStandardRange
      ? "⚠️ Quy cách ngoài phạm vi tiêu chuẩn. Giá xưởng hiện là giá tham khảo theo phương án gần nhất; cần P. Kỹ thuật thẩm định BOM."
      : "Quy cách khác phương án tiêu chuẩn. Giá tham khảo theo phương án gần nhất; P. Kỹ thuật cần xác nhận BOM trước khi chốt." } : {}),
  }, role));
}

async function calculateFromWorkbookProfile(body: Record<string, unknown>, response: Response, role: NonNullable<AuthenticatedRequest["auth"]>["role"], approvalPolicy: ApprovalPolicy) {
  const profileCode = typeof body.productProfileCode === "string" ? body.productProfileCode : "";
  const quantity = typeof body.quantity === "number" ? body.quantity : body.areaSqm;
  const multiplier = body.salesMultiplier === undefined ? 1 : body.salesMultiplier;
  if (!profileCode || typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0
    || typeof multiplier !== "number" || !Number.isFinite(multiplier) || multiplier <= 0) {
    response.status(400).json({ success: false, error: "productProfileCode, quantity and salesMultiplier are required" }); return;
  }
  const profile = await prisma.productCostingProfile.findFirst({ where: { profileCode, sourceWorkbook: { in: [...TDSW_RUNTIME_WORKBOOKS] } } });
  if (!profile) { response.status(404).json({ success: false, error: "Product costing profile not found" }); return; }
  if (profile.status !== "ACTIVE" || !profile.isActive) {
    logger.warn({ event: "QUOTE_CONFIG_FALLBACK",
      profileId: profile.id,
      profileCode: profile.profileCode,
      filtersMissed: { status: profile.status, isActive: profile.isActive },
    });
    response.json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Cấu hình giá của sản phẩm này chưa hoàn chỉnh. Vui lòng liên hệ P. Báo giá và P. Kỹ thuật." }); return;
  }
  const [rateSetting, ratioSetting] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } }),
  ]);
  const masterRatio = ratioSetting?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
  const useMasterOverrides = body.useMasterOverrides === true;
  const quote = calculateWorkbookProfileQuote({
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
  const baseQuote = calculateWorkbookProfileQuote({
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
    approvalReasonPreview: approvalReasonPreview(multiplier, masterRatio, quote.unitPriceVnd * quantity, approvalPolicy),
    baselineCostPriceRatio: masterRatio,
    totalOrderValueVnd: quote.unitPriceVnd * quantity, salesMultiplier: multiplier,
    productProfile: { profileCode: profile.profileCode, productCategory: profile.productCategory,
      productName: profile.productName, unit: profile.unit, thicknessMm: profile.thicknessMm,
      widthMm: profile.widthMm, lengthMm: profile.lengthMm, sourceWorkbook: profile.sourceWorkbook,
      sourceWorksheet: profile.sourceWorksheet, sourceRow: profile.sourceRow },
    quantity, quantityUnit: profile.unit ?? "m2", priceSource: quote.source,
    masterOverrideApplied: useMasterOverrides,
  }, role));
}

function normalizedVatRate(value: unknown): 0.08 | 0.1 {
  const rate = value === 8 ? 0.08 : value === 10 ? 0.1 : value;
  if (rate !== 0.08 && rate !== 0.1) throw new TypeError("vatRate must be 0.08 or 0.1");
  return rate;
}

async function calculateMultiItemRows(rawItems: unknown, vatRateValue: unknown, useMasterOverrides: boolean, approvalPolicy: ApprovalPolicy) {
  if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 50) throw new TypeError("items must contain between 1 and 50 products");
  const inputs = rawItems.map((value, index) => {
    if (!isRecord(value)) throw new TypeError(`items[${index}] must be an object`);
    const profileCode = typeof value.profileCode === "string" ? value.profileCode.trim() : typeof value.productProfileCode === "string" ? value.productProfileCode.trim() : "";
    const quantity = value.quantity;
    const multiplier = value.multiplier ?? value.salesMultiplier ?? 1;
    const finishingOption = value.finishingOption ?? "FINISHED";
    const subFramePackage = value.subFramePackage;
    if (subFramePackage !== undefined && subFramePackage !== null && subFramePackage !== "NONE"
      && (typeof subFramePackage !== "string" || !/^VTP[1-6]$/.test(subFramePackage))) throw new TypeError(`items[${index}] has an invalid VTP package`);
    const customDimensions = isRecord(value.customDimensions) ? value.customDimensions : null;
    const dimensions = customDimensions && [customDimensions.thicknessMm, customDimensions.widthMm, customDimensions.lengthMm].every((n) => typeof n === "number" && Number.isFinite(n) && n > 0)
      ? { thicknessMm: customDimensions.thicknessMm as number, widthMm: customDimensions.widthMm as number, lengthMm: customDimensions.lengthMm as number } : null;
    const productCategory = typeof value.productCategory === "string" ? value.productCategory : "";
    const woodSpecies = typeof value.woodSpecies === "string" ? value.woodSpecies : "";
    const structureType = typeof value.structureType === "string" ? value.structureType : "";
    const coreMaterial = typeof value.coreMaterial === "string" ? value.coreMaterial : undefined;
    if ((!profileCode && !(dimensions && productCategory && woodSpecies && structureType)) || (isRecord(value.customDimensions) && !dimensions)
      || typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0
      || typeof multiplier !== "number" || !Number.isFinite(multiplier) || multiplier <= 0 || !isFinishingOption(finishingOption)) {
      throw new TypeError(`items[${index}] requires an active profile, positive quantity/multiplier, and valid finishingOption`);
    }
    return { source: value, profileCode, quantity, multiplier, finishingOption, subFramePackage: typeof subFramePackage === "string" ? subFramePackage : "NONE", dimensions, productCategory, woodSpecies, structureType, coreMaterial,
      id: typeof value.id === "string" && value.id ? value.id : randomUUID() };
  });
  const [profiles, ratioSetting, rateSetting] = await Promise.all([
    prisma.productCostingProfile.findMany({ where: { status: "ACTIVE", isActive: true, sourceWorkbook: { in: [...TDSW_RUNTIME_WORKBOOKS] }, OR: [
      { profileCode: { in: [...new Set(inputs.map((item) => item.profileCode).filter(Boolean))] } },
      ...[...new Set(inputs.filter((item) => item.dimensions).map((item) => item.productCategory))].map((productCategory) => ({ productCategory })),
    ] } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
  ]);
  const profileByCode = new Map(profiles.map((profile) => [profile.profileCode, profile]));
  const masterRatio = ratioSetting?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
  const exchangeRate = rateSetting?.numberValue ?? 26_100;
  const accessoryCodes = [...new Set(inputs.flatMap(({ source, subFramePackage }) => [
    ...(Array.isArray(source.accessories) ? source.accessories.flatMap((row) => isRecord(row) && typeof row.skuCode === "string" ? [row.skuCode] : []) : []),
    ...(subFramePackage === "NONE" ? [] : [subFramePackage]),
  ]))];
  const accessoryPrices = accessoryCodes.length ? await prisma.priceBank.findMany({ where: { materialCode: { in: accessoryCodes }, status: "ACTIVE", isActive: true } }) : [];
  const accessoryPriceByCode = new Map(accessoryPrices.map((row) => [row.materialCode, row]));
  const items: RfqItem[] = inputs.map(({ source, profileCode, quantity, multiplier, finishingOption, subFramePackage, dimensions, productCategory, woodSpecies, structureType, coreMaterial, id }, index) => {
    const candidates = dimensions ? workbookProfilesForFinishing(profiles.filter((candidate) => candidate.productCategory === productCategory && (!candidate.woodSpecies || candidate.woodSpecies === woodSpecies)
      && (!candidate.structureType || candidate.structureType === structureType)
      && (!coreMaterial || profileCoreMaterialFromBomJson(candidate.bomJson) === coreMaterial)
      && hasUsableWorkbookCosting(candidate)), finishingOption) : [];
    const selectedProfile = dimensions ? (candidates.find((candidate) => candidate.thicknessMm === dimensions.thicknessMm && candidate.widthMm === dimensions.widthMm && candidate.lengthMm === dimensions.lengthMm)
      ?? candidates.sort((a, b) => {
        const distance = (candidate: typeof a) => Math.abs((candidate.thicknessMm ?? 0) - dimensions.thicknessMm) / Math.max(1, dimensions.thicknessMm)
          + Math.abs((candidate.widthMm ?? 0) - dimensions.widthMm) / Math.max(1, dimensions.widthMm)
          + Math.abs((candidate.lengthMm ?? 0) - dimensions.lengthMm) / Math.max(1, dimensions.lengthMm);
        return distance(a) - distance(b);
      })[0]) : profileByCode.get(profileCode);
    const profile = selectedProfile && workbookProfilesForFinishing([selectedProfile], finishingOption).length
      ? selectedProfile : undefined;
    if (selectedProfile && !profile) {
      throw new TypeError(`items[${index}] has no source workbook baseline for finishing option ${finishingOption}; choose a configured matching finish sheet`);
    }
    if (!profile || !hasUsableWorkbookCosting(profile)) throw new TypeError(`items[${index}] profile is unavailable or unconfigured: ${profileCode || `${productCategory}/${woodSpecies}/${structureType}`}`);
    if (coreMaterial && profileCoreMaterialFromBomJson(profile.bomJson) !== coreMaterial) {
      throw new TypeError(`items[${index}] selected core does not match the chosen workbook profile; select the matching core profile before calculating`);
    }
    const customSpecPending = Boolean(dimensions && !candidates.some((candidate) => candidate.thicknessMm === dimensions.thicknessMm
      && candidate.widthMm === dimensions.widthMm && candidate.lengthMm === dimensions.lengthMm));
    const quote = calculateWorkbookProfileQuote({ baselineUnitPriceUsd: profile.baselineUnitPriceUsd, baselineUnitPriceVnd: profile.baselineUnitPriceVnd,
      baselineCostVnd: profile.baselineCostVnd, baselineCostUsd: profile.baselineCostUsd, sourceExchangeRate: profile.sourceExchangeRate,
      baselineCostPriceRatio: profile.baselineCostPriceRatio, salesMultiplier: multiplier, useMasterOverrides,
      masterExchangeRate: exchangeRate, masterCostPriceRatio: masterRatio });
    const baseQuote = calculateWorkbookProfileQuote({ baselineUnitPriceUsd: profile.baselineUnitPriceUsd, baselineUnitPriceVnd: profile.baselineUnitPriceVnd,
      baselineCostVnd: profile.baselineCostVnd, baselineCostUsd: profile.baselineCostUsd, sourceExchangeRate: profile.sourceExchangeRate,
      baselineCostPriceRatio: profile.baselineCostPriceRatio, salesMultiplier: 1, useMasterOverrides,
      masterExchangeRate: exchangeRate, masterCostPriceRatio: masterRatio });
    if (!quote.isCalculated || !baseQuote.isCalculated || quote.costBasisVnd === null || baseQuote.costBasisVnd === null) {
      throw new TypeError(`items[${index}] has no complete costing baseline: ${profileCode}`);
    }
    const bom = workbookProfileBomItems(profile, quote.costBasisVnd);
    // The selected workbook sheet is the source of truth for finish-specific cost.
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
      if (!price) throw new TypeError(`Accessory SKU is missing an active Price Bank price: ${accessory.skuCode}`);
      const unitPriceVnd = price.unitPriceVnd ?? (price.unitPriceUsd !== null ? price.unitPriceUsd * exchangeRate : null);
      if (unitPriceVnd === null || !Number.isFinite(unitPriceVnd) || unitPriceVnd < 0) throw new TypeError(`Accessory SKU has no usable price: ${accessory.skuCode}`);
      return { skuCode: price.materialCode, itemName: price.materialName, unit: price.unit ?? "", quantity: accessory.quantity,
        unitPriceVnd: roundVND(unitPriceVnd), totalCostVnd: roundVND(accessory.quantity * unitPriceVnd) };
    });
    if (subFramePackage !== "NONE") {
      const packagePrice = accessoryPriceByCode.get(subFramePackage);
      const packageUnitPrice = packagePrice?.unitPriceVnd ?? (packagePrice?.unitPriceUsd !== null && packagePrice?.unitPriceUsd !== undefined
        ? packagePrice.unitPriceUsd * exchangeRate : null);
      if (!packagePrice || packageUnitPrice === null || !Number.isFinite(packageUnitPrice) || packageUnitPrice < 0 || packagePrice.unit !== "m2") {
        throw new TypeError(`Selected VTP package has no active m² Price Bank price: ${subFramePackage}`);
      }
      accessoryRows.push({ skuCode: packagePrice.materialCode, itemName: packagePrice.materialName, unit: packagePrice.unit,
        quantity: 1, unitPriceVnd: roundVND(packageUnitPrice), totalCostVnd: roundVND(packageUnitPrice) });
    }
    const accessoryCostPerUnit = accessoryRows.reduce((sum, row) => sum + row.totalCostVnd, 0);
    directMaterialCostVnd += accessoryCostPerUnit;
    const laborRate = finishingOption === "UNFINISHED" ? 0.06 : 0.075;
    // The workbook ratio is audit metadata. Price calculation and approval both
    // use the configured Master anchor, before the 5,000 VND price rounding.
    const baselineRatio = quote.approvalCostPriceRatio;
    // The approved 54% anchor is direct-material cost / base target price.
    // Labor and overhead remain visible in factoryCost, but are not added a
    // second time to this workbook-calibrated sales price.
    const itemCosting = calculateQuotationCosting({ directMaterialCostVnd, costPriceRatio: baselineRatio,
      laborRate, overheadRate: 0.035, salesMultiplier: multiplier });
    const factoryCostVnd = itemCosting.totalFactoryCostVnd;
    const baseUnitPrice = itemCosting.baseTargetPriceVnd;
    const quotedUnitPrice = itemCosting.proposedPriceVnd;
    const dimensionsBom = dimensions ? createProductDimensionBomItem(dimensions, quantity) : null;
    return {
      id, profileCode: profile.profileCode, profileVersion: profile.profileVersion,
      sourceWorkbook: profile.sourceWorkbook, sourceWorksheet: profile.sourceWorksheet,
      productCode: typeof source.productCode === "string" ? source.productCode : (() => { try { return (JSON.parse(profile.bomJson) as { catalogProductCode?: string }).catalogProductCode ?? profile.profileCode; } catch { return profile.profileCode; } })(),
      productFamily: profile.productCategory, productSpec: `${dimensions?.thicknessMm ?? profile.thicknessMm ?? "-"}×${dimensions?.widthMm ?? profile.widthMm ?? "-"}×${dimensions?.lengthMm ?? profile.lengthMm ?? "-"} mm · ${profile.productName}`,
      description: profile.productName, thicknessMm: dimensions?.thicknessMm ?? profile.thicknessMm, widthMm: dimensions?.widthMm ?? profile.widthMm, lengthMm: dimensions?.lengthMm ?? profile.lengthMm,
      finishingOption, quantity, quantityUnit: profile.unit ?? "m²", multiplier, baselineCostPriceRatio: baselineRatio,
      baseUnitPrice: roundVND(baseUnitPrice), quotedUnitPrice: roundVND(quotedUnitPrice), subtotalAmountVnd: roundVND(quotedUnitPrice * quantity),
      directMaterialCostVnd: roundVND(directMaterialCostVnd), factoryCostVnd: roundVND(factoryCostVnd), notes: typeof source.notes === "string" ? source.notes.slice(0, 500) : "",
      laborRatePercent: laborRate * 100, overheadRatePercent: 3.5, customSpecPending,
      bomItems: [...bom.items.map((row) => ({ ...row })), ...(dimensionsBom ? [dimensionsBom] : [])],
      accessoryItems: accessoryRows,
    };
  });
  const totals = calculateMultiItemTotals(items, normalizedVatRate(vatRateValue), approvalPolicy);
  const feasibilityRecommendations = inputs.flatMap((item) => item.dimensions ? [{
    itemId: item.id,
    ...assessProductFeasibility({
      productCategory: item.productCategory,
      dimensions: item.dimensions,
      woodSpecies: item.woodSpecies,
      structureType: item.structureType,
      finishType: item.finishingOption,
      profiles: profiles.filter((profile) => profile.productCategory === item.productCategory)
        .map((profile) => ({ ...profile, coreMaterial: profileCoreMaterialFromBomJson(profile.bomJson) })),
    }),
  }] : []);
  return { items, totals, customSpecPending: items.some((item) => item.customSpecPending === true), feasibilityRecommendations };
}

router.post("/calculate", async (request: AuthenticatedRequest, response) => {
  try {
    if (request.auth!.role !== "SALES_STAFF" && request.auth!.role !== "SALES_MANAGER") {
      response.status(403).json({ error: "Sales role required" }); return;
    }
    const approvalPolicy = await loadApprovalPolicy(prisma);
    if (Array.isArray(request.body?.items)) {
      const requestedMultiplier = request.body.salesMultiplier;
      if (requestedMultiplier !== undefined && (typeof requestedMultiplier !== "number" || !Number.isFinite(requestedMultiplier) || requestedMultiplier <= 0)) {
        response.status(400).json({ error: "salesMultiplier must be a positive finite number" }); return;
      }
      const itemsInput = typeof requestedMultiplier === "number"
        ? request.body.items.map((item: unknown) => isRecord(item) ? { ...item, multiplier: requestedMultiplier, salesMultiplier: requestedMultiplier } : item)
        : request.body.items;
      const { items, totals, customSpecPending, feasibilityRecommendations } = await calculateMultiItemRows(itemsInput, request.body.vatRate ?? 0.08, request.body.useMasterOverrides === true, approvalPolicy);
      response.json(salesDataMask({ success: true, isCalculated: true, status: customSpecPending ? "CUSTOM_SPEC_PENDING" : "CALCULATED", isProvisional: customSpecPending,
        estimateSlaDeadline: estimateSlaDeadlineFrom(new Date()).toISOString(),
        message: customSpecPending ? "Quy cách ngoài phạm vi tiêu chuẩn; giá tham khảo theo phương án gần nhất, cần Kỹ thuật thẩm định." : undefined, items, ...totals,
        proposedPriceVnd: totals.subtotalVnd, baseTargetPriceVnd: items.reduce((sum, item) => sum + item.baseUnitPrice * item.quantity, 0), feasibilityRecommendations,
        salesMultiplier: typeof requestedMultiplier === "number" ? requestedMultiplier : items[0]?.multiplier ?? 1,
        approvalLevelPreview: totals.approvalStatus === "PENDING_EXEC" ? "EXECUTIVE" : totals.approvalStatus === "PENDING_SALES_MGR" ? "SALES_MANAGER" : "AUTO_APPROVED",
      }, request.auth!.role));
      return;
    }
    if (request.body?.customSpec === true) {
      await calculateCustomSpec(request.body, response, request.auth!.role, approvalPolicy);
      return;
    }
    if (typeof request.body?.productProfileCode === "string") {
      await calculateFromWorkbookProfile(request.body, response, request.auth!.role, approvalPolicy);
      return;
    }
    if (request.body?.lookupFromCatalog === true) {
      await calculateFromCatalog(request.body, response, request.auth!.role, approvalPolicy);
      return;
    }
    response.status(400).json({ error: "Catalog-based calculation is required for Sales users" });
    return;
  } catch (error) {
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
    approvalReasonPreview: approvalReasonPreview(multiplier, baselineRatio, proposedPriceVnd * (body.areaSqm as number), approvalPolicy),
    baselineCostPriceRatio: baselineRatio,
    totalOrderValueVnd: proposedPriceVnd * (body.areaSqm as number),
    salesMultiplier: multiplier,
    ...(productionMetrics ? { productionMetrics } : {}),
  }, role));
}

function workbookProfileBomItems(profile: Prisma.ProductCostingProfileGetPayload<object>, fallbackCostVnd: number) {
  const parsed = JSON.parse(profile.bomJson) as { componentRows?: Array<{ sourceRow: number; values?: unknown[] }> };
  const componentRows = parsed.componentRows ?? [];
  const numberAt = (values: unknown[], index: number) => typeof values[index] === "number" && Number.isFinite(values[index]) ? values[index] as number : null;
  const costByCategory = { WOOD_FACE: 0, PLYWOOD: 0, THERMO_CORE: 0, GLUE: 0, PAINT: 0, HARDWARE_VTP: 0, PACKAGING: 0, OTHER: 0 };
  const items = componentRows.flatMap(({ sourceRow, values = [] }) => {
    const componentName = typeof values[1] === "string" ? values[1].trim() : "";
    if (!componentName) return [];
    const isGlt = profile.sourceWorkbook === "GLT.xlsx";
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

async function createFromWorkbookProfile(request: AuthenticatedRequest, response: Response, body: Record<string, unknown>, approvalPolicy: ApprovalPolicy) {
  const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
  const projectName = typeof body.projectName === "string" ? body.projectName.trim().slice(0, 200) : null;
  const customerType = body.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY";
  const isCustomSpec = body.customSpec === true;
  let customInput: CustomSpecRequest | null = null;
  let customMatch: Awaited<ReturnType<typeof findClosestCustomSpecProfile>> = null;
  if (isCustomSpec) {
    customInput = readCustomSpecRequest(body);
    customMatch = await findClosestCustomSpecProfile(customInput);
  }
  const profileCode = typeof body.productProfileCode === "string" ? body.productProfileCode : "";
  const quantity = customInput?.quantity ?? (typeof body.quantity === "number" ? body.quantity : body.areaSqm);
  const multiplier = customInput?.salesMultiplier ?? (body.salesMultiplier === undefined ? 1 : body.salesMultiplier);
  if (!customerName || (!isCustomSpec && !profileCode) || typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0
    || typeof multiplier !== "number" || !Number.isFinite(multiplier) || multiplier <= 0) {
    response.status(400).json({ error: "customerName, productProfileCode (or custom spec) and positive quantity and salesMultiplier are required" }); return;
  }
  const profile = isCustomSpec ? customMatch?.profile ?? null
    : await prisma.productCostingProfile.findFirst({ where: { profileCode, sourceWorkbook: { in: [...TDSW_RUNTIME_WORKBOOKS] }, status: "ACTIVE", isActive: true } });
  if (!profile) {
    if (isCustomSpec) {
      response.status(422).json({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Nhóm sản phẩm này chưa có đủ dữ liệu giá tham chiếu; chưa thể tạo RFQ tùy chỉnh." });
    } else response.status(404).json({ error: "Product costing profile not found" });
    return;
  }
  if (isCustomSpec && profile.productCategory !== customInput!.productCategory) {
    response.status(422).json({ error: "The nearest costing profile does not belong to the selected product group" }); return;
  }
  const [rateSetting, ratioSetting] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { settingKey: "USD_VND_RATE" } }),
    prisma.systemSetting.findUnique({ where: { settingKey: "COST_PRICE_RATIO" } }),
  ]);
  const useMasterOverrides = body.useMasterOverrides === true;
  const masterRate = rateSetting?.numberValue ?? 26_100;
  const masterRatio = ratioSetting?.numberValue ?? DEFAULT_COST_PRICE_RATIO;
  const quote = calculateWorkbookProfileQuote({
    baselineUnitPriceUsd: profile.baselineUnitPriceUsd, baselineUnitPriceVnd: profile.baselineUnitPriceVnd, baselineCostVnd: profile.baselineCostVnd,
    baselineCostUsd: profile.baselineCostUsd, sourceExchangeRate: profile.sourceExchangeRate,
    baselineCostPriceRatio: profile.baselineCostPriceRatio, salesMultiplier: multiplier,
    useMasterOverrides, masterExchangeRate: masterRate, masterCostPriceRatio: masterRatio,
  });
  const baseQuote = calculateWorkbookProfileQuote({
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
  const now = new Date();
  const deadline = calculateSlaDeadline(now, body.requestedDeadline as string | undefined);
  const estimateDeadline = estimateSlaDeadlineFrom(now);
  const slaStatus = calculateSlaStatus(deadline, now);
  const unitCost = quote.costBasisVnd;
  const price = quote.unitPriceVnd;
  const baseTargetPriceVnd = baseQuote.isCalculated ? baseQuote.unitPriceVnd : price;
  const actualRatio = unitCost / price;
  const grossMarginPercent = (1 - actualRatio) * 100;
  const totalValue = calculateTotalOrderValue(price, quantity);
  // Policy compares the baseline cost ratio before quote-price rounding. Using
  // cost / rounded price here can move a correctly anchored 54% quote above the
  // Executive threshold solely because of the 5,000 VND rounding step.
  const baseCostPriceRatio = masterRatio;
  const customSpecPending = isCustomSpec && !customMatch!.isExact;
  const approvalStatus: ApprovalStatus = customSpecPending
    ? "PENDING_PRICING"
    : resolveRfqApprovalStatus(baseCostPriceRatio, multiplier, totalValue, approvalPolicy);
  const initialStage = resolveInitialRfqStage(approvalStatus as RfqApprovalStatus, customSpecPending);
  const workbookBom = workbookProfileBomItems(profile, unitCost);
  const profileVersionKey = `PROFILE:${profile.profileCode}`;
  const masterVersionSnapshot: RfqVersionSnapshots = {
    pricing: [{ key: profileVersionKey, label: "Workbook baseline", version: profile.profileVersion }],
    technical: [{ key: profileVersionKey, label: "Workbook BOM baseline", version: profile.profileVersion }],
  };
  const costBreakdown = {
    woodCostVnd: workbookBom.costByCategory.WOOD_FACE,
    plywoodCostVnd: workbookBom.costByCategory.PLYWOOD,
    thermoCostVnd: workbookBom.costByCategory.THERMO_CORE,
    h3TreatmentCostVnd: 0,
    glueCostVnd: workbookBom.costByCategory.GLUE,
    paintCostVnd: workbookBom.costByCategory.PAINT,
    packagingCostVnd: workbookBom.costByCategory.PACKAGING + workbookBom.costByCategory.HARDWARE_VTP + workbookBom.costByCategory.OTHER,
    totalDirectMaterialCostVnd: unitCost, directLaborCostVnd: 0, factoryOverheadCostVnd: 0,
    totalFactoryCostVnd: unitCost, costPriceRatio: baseCostPriceRatio, proposedPriceVnd: price,
    grossMarginPercent, operatingCostVnd: 0, indirectSalaryCostVnd: 0, financialCostVnd: 0,
    depreciationCostVnd: 0, contingencyCostVnd: 0,
    ebitCostVnd: profile.baselineEbitPercent === null ? 0 : price * profile.baselineEbitPercent / 100,
    exchangeRateUsd: useMasterOverrides ? masterRate : profile.sourceExchangeRate ?? masterRate,
  };
  const versionSnapshot = {
    metadata: { projectName, customerType },
    versionSnapshots: masterVersionSnapshot,
    quotation: { profileCode: profile.profileCode, productCategory: profile.productCategory, productName: profile.productName, baseTargetPriceVnd,
      salesMultiplier: multiplier, proposedPriceVnd: price, discountPercent: Math.max(0, (1 - multiplier) * 100),
      discountAmountVnd: Math.max(0, (baseTargetPriceVnd - price) * quantity),
      profileVersion: profile.profileVersion, unit: profile.unit, quantity, sourceWorkbook: profile.sourceWorkbook, sourceWorksheet: profile.sourceWorksheet, sourceRow: profile.sourceRow,
      sourceCurrency: profile.sourceCurrency, sourceExchangeRate: profile.sourceExchangeRate,
      baselineCostVnd: profile.baselineCostVnd, baselineCostUsd: profile.baselineCostUsd,
      baselineUnitPriceVnd: profile.baselineUnitPriceVnd, baselineUnitPriceUsd: profile.baselineUnitPriceUsd,
      workbookCostPriceRatio: profile.baselineCostPriceRatio, workbookEbitPercent: profile.baselineEbitPercent,
      ...(isCustomSpec ? { customSpec: { ...customInput, isProvisional: !customMatch!.isExact } } : {}) },
    profileSnapshot: { bom: JSON.parse(profile.bomJson), calculation: JSON.parse(profile.calculationJson) }, costBreakdown,
  };
  const rfqCode = `TDSW-${now.getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
  const quotation = await prisma.$transaction(async (tx) => {
    const created = await tx.rfqQuotation.create({ data: {
      rfqCode, customerName, productCategory: customInput?.productCategory ?? profile.productCategory,
      specType: customInput?.structureType ?? profile.structureType ?? profile.productCategory,
      woodFaceType: customInput?.woodSpecies ?? profile.woodSpecies ?? "WORKBOOK_PROFILE",
      areaSqm: quantity, quantity, quantityUnit: profile.unit ?? "unit",
      costingProfileId: profile.id, costingProfileCode: profile.profileCode,
      costingProfileSnapshotJson: JSON.stringify(versionSnapshot),
      subFramePackage: isCustomSpec && body.subFramePackage !== "NONE" && typeof body.subFramePackage === "string" ? body.subFramePackage : null,
      salesMultiplier: multiplier, calculatedFactoryCost: unitCost,
      proposedPriceVnd: price, approvalStatus, slaStatus, createdByUserId: request.auth!.userId,
      createdAt: now, slaDeadline: deadline, estimateSlaDeadline: estimateDeadline, currentStageDepartment: initialStage, stageStartedAt: now,
      stageDeadline: stageDeadlineFrom(now), isPriority: false,
      bomItems: { create: [...workbookBom.items.map((item) => ({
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
    await tx.rfqStatusLog.create({ data: { rfqId: created.id, fromDepartment: "SALES", toDepartment: initialStage, entryTime: now,
      actionType: "STAGE_START", actionNote: customSpecPending
        ? "CUSTOM_SPEC_PENDING: provisional price from nearest configured workbook profile; Technical BOM review required"
        : initialStage === "EXECUTIVE"
          ? `Sales submitted an exception RFQ with workbook BOM; sent directly to Executive for approval (multiplier ×${multiplier.toFixed(2)}, Cost/Price ${(actualRatio * 100).toFixed(2)}%)`
          : "Sales submitted a workbook-profile RFQ; Technical stage started", actionByUserId: request.auth!.userId } });
    await tx.rfqVersionHistory.create({ data: { quotationId: created.id, version: created.quoteVersion,
      changedByUserId: request.auth!.userId, changeNote: "Workbook costing profile baseline snapshot",
      snapshotJson: JSON.stringify(versionSnapshot) } });
    return created;
  });
  logger.info({ event: "RFQ_CREATED_WORKBOOK_SNAPSHOT", rfqId: quotation.id, rfqCode: quotation.rfqCode,
    profileCode: profile.profileCode, profileVersion: profile.profileVersion, sourceWorkbook: profile.sourceWorkbook,
    directMaterialCostVnd: unitCost, baseTargetPriceVnd, baselineCostPriceRatio: baseCostPriceRatio,
    salesMultiplier: multiplier, proposedPriceVnd: price, exchangeRateUsd: costBreakdown.exchangeRateUsd,
    approvalStatus, actorUserId: request.auth!.userId });
  response.status(201).json(salesDataMask({ ...quotation, status: customSpecPending ? "CUSTOM_SPEC_PENDING" : "CALCULATED",
    isProvisional: customSpecPending, totalOrderValue: totalValue, quantity, quantityUnit: profile.unit ?? "unit",
    productProfile: { profileCode: profile.profileCode, productName: profile.productName, unit: profile.unit },
    ...(customMatch ? { feasibility: customMatch.feasibility } : {}) }, request.auth!.role));
}

router.post("/create", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  try {
    if (request.auth!.role !== "SALES_STAFF" && request.auth!.role !== "SALES_MANAGER") {
      response.status(403).json({ error: "Sales role required" }); return;
    }
    const body = request.body;
    if (!isRecord(body)) throw new TypeError("Request body is required");
    const approvalPolicy = await loadApprovalPolicy(prisma);
    if (Array.isArray(body.items)) {
      const firstItemInput = isRecord(body.items[0]) ? body.items[0] : {};
      const requestedMultiplier = body.salesMultiplier ?? firstItemInput.salesMultiplier ?? firstItemInput.multiplier ?? 1;
      if (typeof requestedMultiplier !== "number" || !Number.isFinite(requestedMultiplier) || requestedMultiplier <= 0) {
        response.status(400).json({ error: "salesMultiplier must be a positive finite number" }); return;
      }
      const itemsInput = body.items.map((item: unknown) => isRecord(item) ? { ...item, multiplier: requestedMultiplier, salesMultiplier: requestedMultiplier } : item);
      const { items, totals, customSpecPending, feasibilityRecommendations } = await calculateMultiItemRows(itemsInput, body.vatRate ?? 0.08, body.useMasterOverrides === true, approvalPolicy);
      const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
      if (!customerName) throw new TypeError("customerName is required");
      const now = new Date();
      const projectName = typeof body.projectName === "string" ? body.projectName.trim().slice(0, 200) : null;
      const customerType = body.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY";
      const deadline = calculateSlaDeadline(now, typeof body.requestedDeadline === "string" ? body.requestedDeadline : undefined);
      const estimateDeadline = estimateSlaDeadlineFrom(now);
      const approvalStatus = (customSpecPending ? "PENDING_PRICING" : totals.approvalStatus) as ApprovalStatus;
      const initialStage = resolveInitialRfqStage(approvalStatus as RfqApprovalStatus, customSpecPending);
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
      const itemSnapshot = { schemaVersion: 1 as const, vatRate: totals.vatRate, subtotalVnd: totals.subtotalVnd, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd, items };
      const versionSnapshot = { metadata: { projectName, customerType, customSpecPending, multiItemQuote: itemSnapshot, baseTargetPriceVnd: weightedBasePrice }, quotation: { items, subtotalVnd, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd } };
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
      const created = await prisma.$transaction(async (tx) => {
        const quotation = await tx.rfqQuotation.create({ data: {
          rfqCode, customerName, productCategory: "MULTI_ITEM", specType: "MIXED", woodFaceType: "MULTI",
          areaSqm: 1, quantity: 1, quantityUnit: "LOT", costingProfileCode: null,
          costingProfileSnapshotJson: JSON.stringify(versionSnapshot), salesMultiplier: requestedMultiplier,
          calculatedFactoryCost: weightedCost, proposedPriceVnd: subtotalVnd, approvalStatus,
          slaStatus: calculateSlaStatus(deadline, now), createdByUserId: request.auth!.userId,
          createdAt: now, slaDeadline: deadline, estimateSlaDeadline: estimateDeadline, currentStageDepartment: initialStage, stageStartedAt: now, stageDeadline: stageDeadlineFrom(now),
          bomItems: { create: bomRows },
          costBreakdown: { create: { totalDirectMaterialCostVnd: weightedMaterialCost, directLaborCostVnd: weightedLaborCost, factoryOverheadCostVnd: weightedOverheadCost,
            totalFactoryCostVnd: weightedCost, costPriceRatio: weightedBaselineRatio, proposedPriceVnd: subtotalVnd,
            grossMarginPercent: (1 - weightedCost / Math.max(1, subtotalVnd)) * 100 } },
        } });
        await tx.rfqStatusLog.create({ data: { rfqId: quotation.id, fromDepartment: "SALES", toDepartment: initialStage, entryTime: now,
          actionType: "STAGE_START", actionNote: `${customSpecPending ? "CUSTOM_SPEC_PENDING: " : ""}Multi-item RFQ created (${items.length} items); approval=${approvalStatus}`, actionByUserId: request.auth!.userId } });
        await tx.rfqVersionHistory.create({ data: { quotationId: quotation.id, version: quotation.quoteVersion, changedByUserId: request.auth!.userId,
          changeNote: "Initial multi-item RFQ snapshot", snapshotJson: JSON.stringify({ ...versionSnapshot, quotation }) } });
        return quotation;
      });
      logger.info({ event: "RFQ_CREATED_COSTING_SNAPSHOT", rfqId: created.id, rfqCode: created.rfqCode, itemCount: items.length,
        directMaterialCostVnd: weightedMaterialCost, factoryCostVnd: weightedCost, baseTargetPriceVnd: weightedBasePrice,
        baselineCostPriceRatio: weightedBaselineRatio, salesMultiplier: requestedMultiplier, proposedPriceVnd: subtotalVnd,
        approvalStatus, actorUserId: request.auth!.userId });
      response.status(201).json(salesDataMask({ ...created, status: customSpecPending ? "CUSTOM_SPEC_PENDING" : approvalStatus, isProvisional: customSpecPending,
        items, feasibilityRecommendations, subtotalVnd, vatRate: totals.vatRate, vatVnd: totals.vatVnd, grandTotalVnd: totals.grandTotalVnd,
        proposedTotalVnd: totals.grandTotalVnd, baseTargetPriceVnd: weightedBasePrice, firstItemId: first.id }, request.auth!.role));
      return;
    }
    if (body.customSpec === true || typeof body.productProfileCode === "string") {
      await createFromWorkbookProfile(request, response, body, approvalPolicy);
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
    const approvalStatus: ApprovalStatus = resolveRfqApprovalStatus(costPriceRatio, multiplier, totalOrderValue, approvalPolicy);
    const initialStage = resolveInitialRfqStage(approvalStatus as RfqApprovalStatus, false);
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
          projectName, customerType,
          baseTargetPriceVnd: costing.baseTargetPriceVnd,
          salesMultiplier: multiplier, proposedPriceVnd,
          discountPercent: Math.max(0, (1 - multiplier) * 100),
          discountAmountVnd: Math.max(0, (costing.baseTargetPriceVnd - proposedPriceVnd) * (body.areaSqm as number)),
        }, masterVersionSnapshot),
        salesMultiplier: multiplier,
        calculatedFactoryCost: breakdown.factoryCostPerSqm,
        proposedPriceVnd,
        approvalStatus,
        slaStatus,
        createdByUserId: request.auth!.userId,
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
        actionType: "STAGE_START", actionNote: initialStage === "EXECUTIVE"
          ? "Sales submitted RFQ; policy exception sent directly to Executive (BOM and baseline costing are already calculated)"
          : "Sales submitted RFQ; Technical stage started",
        actionByUserId: request.auth!.userId,
      } });
      await tx.rfqVersionHistory.create({ data: {
        quotationId: created.id, version: created.quoteVersion, changedByUserId: request.auth!.userId,
        changeNote: "Initial quotation snapshot",
        snapshotJson: JSON.stringify({ quotation: created, metadata: { projectName, customerType }, versionSnapshots: masterVersionSnapshot, bomItems: [...bomComponents, ...(productDimensions ? [createProductDimensionBomItem(productDimensions, body.areaSqm as number)] : [])], costBreakdown }),
      } });
      return created;
    });
  logger.info({ event: "RFQ_CREATED_COSTING_SNAPSHOT", rfqId: quotation.id, rfqCode: quotation.rfqCode, itemCount: 1,
    directMaterialCostVnd: breakdown.directCostPerSqm, factoryCostVnd: breakdown.factoryCostPerSqm,
    baseTargetPriceVnd, baselineCostPriceRatio: costPriceRatio, salesMultiplier: multiplier,
    proposedPriceVnd, approvalStatus, exchangeRateUsd: exchangeRate?.numberValue ?? null, actorUserId: request.auth!.userId });
    const result = {
      ...quotation,
      totalOrderValue: calculateTotalOrderValue(proposedPriceVnd, body.areaSqm),
    };
    response.status(201).json(salesDataMask(result, request.auth!.role));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      response.status(401).json({ error: "Authenticated user does not exist" });
      return;
    }
    response.status(400).json({ error: error instanceof Error ? error.message : "Unable to create quotation" });
  }
});

router.post("/:id/lock", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  if (request.auth!.role !== "PRICING_MANAGER") { response.status(403).json({ error: "Pricing manager role required" }); return; }
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id <= 0) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const now = new Date();
  try {
    const quotation = await prisma.$transaction(async (tx) => {
      const current = await tx.rfqQuotation.findUnique({ where: { id }, select: { id: true, rfqCode: true, isLocked: true } });
      if (!current) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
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
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id <= 0) { response.status(400).json({ error: "Invalid RFQ id" }); return; }
  const now = new Date();
  try {
    const quotation = await prisma.$transaction(async (tx) => {
      const current = await tx.rfqQuotation.findUnique({ where: { id }, select: { id: true, rfqCode: true, isLocked: true } });
      if (!current) throw Object.assign(new Error("RFQ not found"), { statusCode: 404 });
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

router.post("/:id/revise", idempotencyKey(), async (request: AuthenticatedRequest, response) => {
  const role = request.auth!.role;
  if (!["SALES_STAFF", "SALES_MANAGER"].includes(role)) { response.status(403).json({ error: "Sales role required" }); return; }
  const id = Number(request.params.id);
  const body = request.body;
  const reason = typeof body?.revisionReason === "string" ? body.revisionReason.trim().slice(0, 500) : "";
  if (!Number.isInteger(id) || id <= 0 || !isRecord(body) || !reason) { response.status(400).json({ error: "RFQ id and revision reason are required" }); return; }
  try {
    const current = await prisma.rfqQuotation.findUnique({ where: { id }, include: { createdBy: { select: { departmentCode: true } }, bomItems: true, costBreakdown: true } });
    if (!current || (role === "SALES_STAFF" && current.createdByUserId !== request.auth!.userId) || (role === "SALES_MANAGER" && current.createdBy.departmentCode !== "SALES")) {
      response.status(404).json({ error: "RFQ not found" }); return;
    }
    if (current.isLocked) { response.status(409).json({ error: "RFQ is locked by Pricing Manager and cannot be revised" }); return; }
    const approvalPolicy = await loadApprovalPolicy(prisma);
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
    const approvalStatus: ApprovalStatus = revisionApproval.approvalStatus;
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
    const updated = await prisma.$transaction(async (tx) => {
      const latest = await tx.rfqQuotation.findUnique({ where: { id }, select: { quoteVersion: true, approvalStatus: true } });
      if (!latest || latest.quoteVersion !== current.quoteVersion || latest.approvalStatus !== current.approvalStatus) {
        throw Object.assign(new Error("RFQ changed while this revision was being prepared; reload and try again"), { statusCode: 409 });
      }
      const previousSnapshot = JSON.stringify({ quotation: current, bomItems: current.bomItems, costBreakdown: current.costBreakdown });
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
            baseTargetPriceVnd: costing.baseTargetPriceVnd,
            salesMultiplier: revisedSalesMultiplier, proposedPriceVnd,
            discountPercent: Math.max(0, (1 - revisedSalesMultiplier) * 100),
            discountAmountVnd: Math.max(0, (costing.baseTargetPriceVnd - proposedPriceVnd) * revisedAreaSqm) }, masterVersionSnapshot),
        woodFaceType: revisedWoodFaceType, subFramePackage: frame === "NONE" ? null : frame,
        areaSqm: revisedAreaSqm, salesMultiplier: revisedSalesMultiplier,
        calculatedFactoryCost: breakdown.factoryCostPerSqm, proposedPriceVnd, quoteVersion: nextVersion,
        approvalStatus, rejectionReason: null, pricingApprovedByUserId: null, pricingApprovedAt: null,
        executiveApprovedByUserId: null, executiveApprovedAt: null,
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
        snapshotJson: JSON.stringify({ quotation: revised, bomItems, costBreakdown }),
      } });
      return revised;
    });
    logger.info({ event: "RFQ_SALES_REVISION_SNAPSHOT", rfqId: id, rfqCode: updated.rfqCode, version: nextVersion,
      directMaterialCostVnd: breakdown.directCostPerSqm, factoryCostVnd: breakdown.factoryCostPerSqm,
      baseTargetPriceVnd, baselineCostPriceRatio: ratio, salesMultiplier: revisedSalesMultiplier,
      proposedPriceVnd, approvalStatus, actorUserId: request.auth!.userId });
    response.json(salesDataMask({ success: true, quotation: updated, proposedPriceVnd, approvalStatus, costPriceRatio: ratio, requiresReapproval }, role));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") { response.status(401).json({ error: "Authenticated user does not exist" }); return; }
    const statusCode = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 400;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : "Unable to revise quotation" });
  }
});

export default router;

