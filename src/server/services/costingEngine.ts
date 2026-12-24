import { roundPercent, roundVND } from "./mathUtils";
import { DEFAULT_APPROVAL_POLICY, type ApprovalPolicy } from "./approvalPolicy";
import type { SlaStatus } from "../../shared/domainEnums";

export type { SlaStatus } from "../../shared/domainEnums";

export const DEFAULT_COST_PRICE_RATIO = DEFAULT_APPROVAL_POLICY.maxBaselineCostPriceRatio;
export const PRICE_ROUNDING_UNIT_VND = 5_000;
export const DIRECT_LABOR_RATE = 0.075;
export const UNFINISHED_LABOR_RATE = 0.06;
export const FACTORY_OVERHEAD_RATE = 0.035;
export const TARGET_GROSS_MARGIN_RATE = 0.35;
export const PLYWOOD_SHEET_AREA_SQM = 2.9768;
export const PLYWOOD_COST_PER_SQM_VND = 127_931;
export const PLYWOOD_AREA_FACTOR = 1.1;

export type RfqApprovalStatus = "AUTO_APPROVED" | "PENDING_SALES_MGR" | "PENDING_EXEC";

export function resolveInitialRfqStage(approvalStatus: RfqApprovalStatus, bomRecalculationRequired: boolean): "TECHNICAL" | "SALES" | "EXECUTIVE" {
  if (bomRecalculationRequired) return "TECHNICAL";
  if (approvalStatus === "PENDING_EXEC") return "EXECUTIVE";
  if (approvalStatus === "PENDING_SALES_MGR") return "SALES";
  return "TECHNICAL";
}

/** One approval policy shared by quote preview, persistence and revisions. */
export function resolveRfqApprovalStatus(
  costPriceRatio: number,
  salesMultiplier: number,
  totalOrderValueVnd: number,
  policy: ApprovalPolicy = DEFAULT_APPROVAL_POLICY,
  factoryCostIncreasePercent = 0,
  lineDiscountRequiresApproval = false,
): RfqApprovalStatus {
  if (![costPriceRatio, salesMultiplier, totalOrderValueVnd, factoryCostIncreasePercent].every(Number.isFinite)
    || costPriceRatio < 0 || salesMultiplier <= 0 || totalOrderValueVnd < 0 || factoryCostIncreasePercent < -100) {
    throw new RangeError("Approval inputs must be valid non-negative numbers");
  }
  // Compare the unrounded ratio; rounding is only for responses and display.
  if (costPriceRatio > policy.maxBaselineCostPriceRatio
    || salesMultiplier < policy.executiveMinMultiplier
    || totalOrderValueVnd >= policy.executiveMinContractVnd
    || factoryCostIncreasePercent > policy.managerMaxFactoryCostIncreasePercent) return "PENDING_EXEC";
  if (salesMultiplier < 1 || factoryCostIncreasePercent > 0 || lineDiscountRequiresApproval) return "PENDING_SALES_MGR";
  return "AUTO_APPROVED";
}

/** Explain the same baseline-price policy used to persist the approval status. */
export function explainRfqApproval(costPriceRatio: number, salesMultiplier: number, totalOrderValueVnd: number, policy: ApprovalPolicy = DEFAULT_APPROVAL_POLICY, lineDiscountRequiresApproval = false): string {
  const status = resolveRfqApprovalStatus(costPriceRatio, salesMultiplier, totalOrderValueVnd, policy, 0, lineDiscountRequiresApproval);
  const baselineLimitPercent = (policy.maxBaselineCostPriceRatio * 100).toFixed(2).replace(/\.?0+$/, "");
  const reasons: string[] = [];
  const multiplierPercent = (salesMultiplier * 100).toFixed(4);
  const multiplierLabel = `Hệ số tổng hợp ${salesMultiplier.toFixed(6)}× (${multiplierPercent}% giá gốc)`;
  const contractValue = `${Math.round(totalOrderValueVnd).toLocaleString("vi-VN")} VNĐ`;
  const executiveThreshold = `${Math.round(policy.executiveMinContractVnd).toLocaleString("vi-VN")} VNĐ`;

  if (status === "PENDING_EXEC") {
    if (salesMultiplier < policy.executiveMinMultiplier) {
      reasons.push(`${multiplierLabel}, thấp hơn ngưỡng ${policy.executiveMinMultiplier.toFixed(2)}×`);
    }
    if (costPriceRatio > policy.maxBaselineCostPriceRatio) {
      reasons.push(`Cost/Price gốc ${(costPriceRatio * 100).toFixed(2)}% vượt ngưỡng ${baselineLimitPercent}%`);
    }
    if (totalOrderValueVnd >= policy.executiveMinContractVnd) {
      reasons.push(`Giá trị trước VAT ${contractValue} đạt/vượt ngưỡng ${executiveThreshold}`);
    }
    return `${reasons.join("; ") || "Điều kiện ngoại lệ theo chính sách duyệt"} → Cần Tổng Giám đốc duyệt.`;
  }

  if (status === "PENDING_SALES_MGR") {
    if (salesMultiplier < 1) reasons.push(`${multiplierLabel}, thấp hơn giá gốc.`);
    if (lineDiscountRequiresApproval) reasons.push("Có giảm giá riêng ở ít nhất một hạng mục.");
    return `${reasons.join("; ") || "Điều kiện giá cần quản lý Kinh doanh kiểm tra"} → Cần Giám đốc Điều hành và Kinh doanh duyệt.`;
  }

  return `Cost/Price gốc ${(costPriceRatio * 100).toFixed(2)}%, ${multiplierLabel}, giá trị trước VAT ${contractValue} → Không cần duyệt bổ sung.`;
}
export function convertPricePerPlywoodSheetToSqm(pricePerSheetVnd: number): number {
  requireNonNegative(pricePerSheetVnd, "pricePerSheetVnd");
  return pricePerSheetVnd / PLYWOOD_SHEET_AREA_SQM;
}

export interface WoodComponentInput {
  thicknessM: number;
  yieldFactor: number;
  pricePerM3: number;
}

export interface FactoryCostSpecInput {
  woodComponents: WoodComponentInput[];
  /** Direct wood costs quoted in non-volume units, such as sheet-priced plywood. */
  additionalWoodCostPerSqm?: number;
  glueNormKgPerSqm: number;
  gluePricePerKg: number;
  /** Additive direct material costs that do not use the wood volume formula. */
  additionalDirectCostPerSqm?: number;
  paintCostPerSqm?: number;
  vtpCostPerSqm?: number;
  /** Optional finishing-specific labor rate; the default preserves the standard 7.5%. */
  laborRate?: number;
}

export type FinishingOption = "UNFINISHED" | "FINISHED" | "FINISHED_WITH_ACCESSORIES";

export interface MultiItemApprovalInput {
  baselineCostPriceRatio: number;
  multiplier: number;
  subtotalAmountVnd: number;
}

export interface MultiItemQuoteInput extends MultiItemApprovalInput {
  id: string;
  productFamily: string;
  productSpec: string;
  finishingOption: FinishingOption;
  quantity: number;
  quantityUnit: string;
  baseUnitPrice: number;
  quotedUnitPrice: number;
  lineDiscountPercent?: number;
  lineDiscountAmountVnd?: number;
}

export interface MultiItemTotals {
  listSubtotalVnd: number;
  lineDiscountedSubtotalVnd: number;
  orderDiscountPercent: number;
  orderDiscountAmountVnd: number;
  subtotalVnd: number;
  vatRate: number;
  vatVnd: number;
  grandTotalVnd: number;
  effectiveSalesMultiplier: number;
  approvalStatus: RfqApprovalStatus;
}

/** Applies the order-level price adjustment after item-level adjustments, then calculates VAT and approval. */
export function calculateMultiItemTotals(
  items: readonly MultiItemQuoteInput[],
  vatRate: number,
  policy: ApprovalPolicy = DEFAULT_APPROVAL_POLICY,
  orderDiscountPercent = 0,
): MultiItemTotals {
  if (!items.length) throw new RangeError("At least one quotation item is required");
  if (vatRate !== 0 && vatRate !== 0.08 && vatRate !== 0.1) throw new RangeError("VAT rate must be 0%, 8%, or 10%");
  if (!Number.isFinite(orderDiscountPercent) || orderDiscountPercent >= 100) {
    throw new RangeError("Order price adjustment must be less than 100% so the quoted price remains positive");
  }
  for (const [index, item] of items.entries()) {
    const lineDiscountPercent = item.lineDiscountPercent ?? (1 - item.multiplier) * 100;
    if (!item.id || !item.productFamily || !item.productSpec || !item.finishingOption || !item.quantityUnit
      || ![item.baselineCostPriceRatio, item.multiplier, item.subtotalAmountVnd, item.quantity, item.baseUnitPrice, item.quotedUnitPrice].every(Number.isFinite)
      || item.baselineCostPriceRatio < 0 || item.multiplier <= 0 || item.subtotalAmountVnd < 0 || item.quantity <= 0
      || item.baseUnitPrice < 0 || item.quotedUnitPrice < 0 || !Number.isFinite(lineDiscountPercent)
      || lineDiscountPercent >= 100) {
      throw new RangeError(`Quotation item ${index + 1} contains invalid fields`);
    }
  }
  const listSubtotalExact = items.reduce((total, item) => total + item.baseUnitPrice * item.quantity, 0);
  const lineDiscountedSubtotalExact = items.reduce((total, item) => total + item.subtotalAmountVnd, 0);
  const orderDiscountAmountExact = lineDiscountedSubtotalExact * orderDiscountPercent / 100;
  const subtotalExact = lineDiscountedSubtotalExact - orderDiscountAmountExact;
  const vatExact = subtotalExact * vatRate;
  const grandTotalExact = subtotalExact + vatExact;
  const effectiveSalesMultiplier = listSubtotalExact > 0 ? subtotalExact / listSubtotalExact : 1;
  const subtotalVnd = roundVND(subtotalExact);
  const vatVnd = roundVND(vatExact);
  const grandTotalVnd = roundVND(grandTotalExact);
  const approvalStatus = resolveRfqApprovalStatus(
    Math.max(...items.map((item) => item.baselineCostPriceRatio)),
    effectiveSalesMultiplier,
    subtotalExact,
    policy,
    0,
    items.some((item) => (item.lineDiscountPercent ?? (1 - item.multiplier) * 100) > 0),
  );
  return {
    listSubtotalVnd: roundVND(listSubtotalExact),
    lineDiscountedSubtotalVnd: roundVND(lineDiscountedSubtotalExact),
    orderDiscountPercent,
    orderDiscountAmountVnd: roundVND(orderDiscountAmountExact),
    subtotalVnd,
    vatRate,
    vatVnd,
    grandTotalVnd,
    effectiveSalesMultiplier,
    approvalStatus,
  };
}

/** Adjusts finishing-related inputs without making up missing accessory costs. */
export function applyFinishingOption(input: FactoryCostSpecInput, option: FinishingOption): FactoryCostSpecInput {
  if (option === "UNFINISHED") return { ...input, paintCostPerSqm: 0, laborRate: UNFINISHED_LABOR_RATE };
  return { ...input, laborRate: DIRECT_LABOR_RATE };
}

export type BomCostCategory = "WOOD_FACE" | "PLYWOOD" | "THERMO_CORE" | "H3" | "GLUE" | "PAINT" | "PACKAGING";

export interface CostingBomComponent {
  componentCode?: string;
  componentName: string;
  costCategory: BomCostCategory;
  thicknessMm?: number;
  quantityPerSqm?: number;
  yieldFactor: number;
  netVolumeM3?: number;
  grossVolumeM3?: number;
  chemicalTreatment?: string | null;
  glueType?: string | null;
  glueNormKgM2?: number;
  paintType?: string | null;
  paintAreaM2?: number;
  unitCostVnd: number;
  totalCostVnd: number;
}

export interface ProcessStep { id: string; title: string; description: string; amountVnd: number; amountKind: "stage-cost" | "cumulative-checkpoint" | "quote-price"; details: string[] }
export interface CostPriceRatioAssessment { ratioPercent: number; thresholdPercent: number; compliant: boolean; drivers: string[] }

/** Builds a reusable manufacturing pipeline from the persisted RFQ snapshot. */
export function buildManufacturingProcessSteps(input: { bomItems: Array<Pick<CostingBomComponent, "componentName" | "costCategory" | "yieldFactor" | "totalCostVnd" | "chemicalTreatment" | "glueType" | "paintType">>; costBreakdown: Record<string, number>; proposedPriceVnd: number }): ProcessStep[] {
  const costs = input.costBreakdown;
  const sumCategory = (category: string) => input.bomItems.filter((item) => item.costCategory === category).reduce((sum, item) => sum + item.totalCostVnd, 0);
  const wood = sumCategory("WOOD_FACE"), thermo = sumCategory("THERMO_CORE"), plywood = sumCategory("PLYWOOD"), glue = sumCategory("GLUE"), h3 = sumCategory("H3"), paint = sumCategory("PAINT"), packaging = sumCategory("PACKAGING");
  const woodYield = input.bomItems.filter((item) => ["WOOD_FACE", "PLYWOOD", "THERMO_CORE"].includes(item.costCategory)).map((item) => item.componentName + ": yield " + item.yieldFactor.toFixed(2));
  const treatments = input.bomItems.filter((item) => item.chemicalTreatment).map((item) => item.chemicalTreatment + " · " + item.componentName);
  const adhesives = input.bomItems.filter((item) => item.glueType).map((item) => item.glueType!);
  const paints = input.bomItems.filter((item) => item.paintType).map((item) => item.paintType!);
  return [
    { id: "raw-material", title: "Gỗ thô & sấy nhiệt Thermo", description: "Phôi gỗ mặt và cốt Thermo theo snapshot BOM.", amountVnd: wood + thermo + plywood, amountKind: "stage-cost", details: ["Gỗ mặt: " + wood.toLocaleString("vi-VN") + " VND", "Cốt Thermo: " + thermo.toLocaleString("vi-VN") + " VND", "Plywood: " + plywood.toLocaleString("vi-VN") + " VND", ...woodYield] },
    { id: "sawing-glue", title: "Xẻ phôi & dán keo", description: "Keo theo định mức đã lưu; yield nằm trong chi phí phôi ở bước 1.", amountVnd: glue, amountKind: "stage-cost", details: adhesives.length ? adhesives : ["Không có keo trong BOM"] },
    { id: "preservation", title: "Xử lý bảo quản H3/H4", description: "Chỉ hiển thị chi phí xử lý có trong snapshot BOM.", amountVnd: h3, amountKind: "stage-cost", details: treatments.length ? treatments : ["Chưa có định mức xử lý trong BOM"] },
    { id: "woodwork", title: "Bán thành phẩm mộc", description: "Mốc lũy kế trước sơn; không cộng lại vào tổng.", amountVnd: wood + thermo + plywood + glue + h3, amountKind: "cumulative-checkpoint", details: ["Gỗ + plywood + keo + xử lý đã tính ở các bước trên"] },
    { id: "finishing", title: "Xưởng sơn hoàn thiện", description: "Sơn theo diện tích và đơn giá trong BOM.", amountVnd: paint, amountKind: "stage-cost", details: paints.length ? paints : ["Chưa có hệ sơn trong BOM"] },
    { id: "packaging", title: "Đóng gói & tổng NVL trực tiếp", description: "Chi phí đóng gói/VTP là chi phí công đoạn; tổng NVL là mốc lũy kế.", amountVnd: packaging, amountKind: "stage-cost", details: ["Tổng NVL trực tiếp: " + (costs.totalDirectMaterialCostVnd ?? 0).toLocaleString("vi-VN") + " VND/m²"] },
    { id: "factory-allocation", title: "Phân bổ nhà máy", description: "Nhân công 7.5% + Sản xuất chung 3.5%; cả hai tính trên Chi phí NVLVT trực tiếp.", amountVnd: (costs.directLaborCostVnd ?? 0) + (costs.factoryOverheadCostVnd ?? 0), amountKind: "stage-cost", details: ["Giá vốn xưởng lũy kế: " + (costs.totalFactoryCostVnd ?? 0).toLocaleString("vi-VN") + " VND/m²"] },
    { id: "commercial-price", title: "Margin, EBIT & giá chào", description: "Gross Margin = Lợi nhuận gộp / Giá chào khách; EBIT = Lợi nhuận trước thuế / Giá chào khách.", amountVnd: input.proposedPriceVnd, amountKind: "quote-price", details: ["Gross Margin (Lợi nhuận gộp / Giá chào khách): " + (costs.grossMarginPercent ?? 0).toFixed(2) + "%", "EBIT cost: " + (costs.ebitCostVnd ?? 0).toLocaleString("vi-VN") + " VND/m²; tỷ lệ EBIT = Lợi nhuận trước thuế / Giá chào khách"] },
  ];
}

export function assessCostPriceRatio(input: { factoryCostVnd: number; proposedPriceVnd: number; baseTargetPriceVnd?: number; baselineCostPriceRatio?: number; salesMultiplier: number; bomItems: Array<Pick<CostingBomComponent, "componentName" | "costCategory" | "yieldFactor" | "netVolumeM3" | "unitCostVnd" | "totalCostVnd" | "chemicalTreatment" | "paintType">>; approvalPolicy?: ApprovalPolicy }): CostPriceRatioAssessment {
  const thresholdPrice = input.baseTargetPriceVnd ?? input.proposedPriceVnd;
  const ratioPercentExact = input.baselineCostPriceRatio !== undefined
    ? input.baselineCostPriceRatio * 100 : thresholdPrice > 0 ? input.factoryCostVnd / thresholdPrice * 100 : 0;
  const drivers: string[] = [];
  if (input.salesMultiplier < 1) {
    const discount = Math.max(0, input.proposedPriceVnd / input.salesMultiplier - input.proposedPriceVnd);
    drivers.push("Giá sau giảm còn " + (input.salesMultiplier * 100).toFixed(2) + "% giá gốc; giảm khoảng " + Math.round(discount).toLocaleString("vi-VN") + " VND/m².");
  }
  const benchmark: Record<string, number> = { WOOD_FACE: 3.2, PLYWOOD: 1.03, THERMO_CORE: 1.5 };
  for (const item of input.bomItems) {
    const standard = item.costCategory === "WOOD_FACE" && /solid/i.test(item.componentName) ? 2 : benchmark[item.costCategory];
    if (standard && item.yieldFactor > standard) {
      const delta = (item.netVolumeM3 ?? 0) * (item.yieldFactor - standard) * item.unitCostVnd;
      drivers.push(item.componentName + ": yield " + standard.toFixed(2) + " → " + item.yieldFactor.toFixed(2) + " (+" + ((item.yieldFactor / standard - 1) * 100).toFixed(1) + "% phôi; khoảng +" + Math.round(delta).toLocaleString("vi-VN") + " VND/m²).");
    }
    if (item.chemicalTreatment === "H4" && item.totalCostVnd > 0) drivers.push("Có xử lý H4 trong BOM (+" + Math.round(item.totalCostVnd).toLocaleString("vi-VN") + " VND/m²).");
    if (item.costCategory === "PAINT" && item.paintType && !/flooring/i.test(item.paintType) && item.totalCostVnd > 0) drivers.push("Hệ sơn " + item.paintType + " trong BOM (+" + Math.round(item.totalCostVnd).toLocaleString("vi-VN") + " VND/m²).");
  }
  const thresholdPercent = (input.approvalPolicy ?? DEFAULT_APPROVAL_POLICY).maxBaselineCostPriceRatio * 100;
  return { ratioPercent: roundPercent(ratioPercentExact), thresholdPercent: roundPercent(thresholdPercent), compliant: ratioPercentExact <= thresholdPercent, drivers };
}

export interface FactoryCostBreakdown {
  woodCostPerSqm: number;
  glueCostPerSqm: number;
  paintCostPerSqm: number;
  vtpCostPerSqm: number;
  directCostPerSqm: number;
  laborCostPerSqm: number;
  overheadCostPerSqm: number;
  factoryCostPerSqm: number;
}

export interface QuotationCostingInput {
  directMaterialCostVnd: number;
  costPriceRatio?: number;
  laborRate?: number;
  overheadRate?: number;
  salesMultiplier?: number;
  quantity?: number;
}

export interface QuotationCostingResult {
  directMaterialCostVnd: number;
  baseTargetPriceVnd: number;
  directLaborCostVnd: number;
  factoryOverheadCostVnd: number;
  totalFactoryCostVnd: number;
  proposedPriceVnd: number;
  totalOrderValueVnd: number;
  baselineCostPriceRatio: number;
  grossMarginPercent: number;
}

/** Canonical costing: direct materials / base target price is the 54% anchor. */
export function calculateQuotationCosting(input: QuotationCostingInput): QuotationCostingResult {
  const ratio = input.costPriceRatio ?? DEFAULT_COST_PRICE_RATIO;
  const laborRate = input.laborRate ?? DIRECT_LABOR_RATE;
  const overheadRate = input.overheadRate ?? FACTORY_OVERHEAD_RATE;
  const multiplier = input.salesMultiplier ?? 1;
  const quantity = input.quantity ?? 1;
  if (!Number.isFinite(input.directMaterialCostVnd) || input.directMaterialCostVnd < 0
    || !Number.isFinite(ratio) || ratio <= 0 || ratio > 1
    || !Number.isFinite(laborRate) || laborRate < 0 || laborRate > 1
    || !Number.isFinite(overheadRate) || overheadRate < 0 || overheadRate > 1
    || !Number.isFinite(multiplier) || multiplier <= 0
    || !Number.isFinite(quantity) || quantity < 0) {
    throw new RangeError("Quotation costing inputs must be finite and within supported ranges");
  }
  const exactBaseTargetPrice = input.directMaterialCostVnd / ratio;
  const exactProposedPrice = exactBaseTargetPrice * multiplier;
  const baseTargetPriceVnd = calculateProposedPrice(input.directMaterialCostVnd, ratio, 1);
  const directLaborCostVnd = exactBaseTargetPrice * laborRate;
  const factoryOverheadCostVnd = exactBaseTargetPrice * overheadRate;
  const totalFactoryCostVnd = input.directMaterialCostVnd + directLaborCostVnd + factoryOverheadCostVnd;
  const proposedPriceVnd = calculateProposedPrice(input.directMaterialCostVnd, ratio, multiplier);
  return {
    directMaterialCostVnd: roundVND(input.directMaterialCostVnd),
    baseTargetPriceVnd: roundVND(baseTargetPriceVnd),
    directLaborCostVnd: roundVND(directLaborCostVnd),
    factoryOverheadCostVnd: roundVND(factoryOverheadCostVnd),
    totalFactoryCostVnd: roundVND(totalFactoryCostVnd),
    proposedPriceVnd: roundVND(proposedPriceVnd),
    totalOrderValueVnd: roundVND(proposedPriceVnd * quantity),
    baselineCostPriceRatio: input.directMaterialCostVnd / exactBaseTargetPrice,
    grossMarginPercent: exactProposedPrice > 0 ? roundPercent((exactProposedPrice - totalFactoryCostVnd) / exactProposedPrice * 100) : 0,
  };
}

export interface LookupPrice {
  materialCode: string;
  unit: string;
  unitPriceVnd: number;
}

export interface LookupNorm {
  structureType: string;
  woodYieldFactor: number;
  glueNormKgSqm: number;
}

export interface CatalogLookupInput {
  structureType: "2_LAYER" | "3_LAYER" | "SOLID";
  woodFaceType: "ASH" | "OAK" | "THERMO_PINE" | "RADIATA_PINE";
  productCategory?: "INDOOR_FLOORING" | "INDOOR_WALL_CEILING" | "OUTDOOR_DECKING" | "OUTDOOR_WALL";
  thicknessMm?: number;
  subFramePackage: "NONE" | "VTP1" | "VTP2" | "VTP3" | "VTP4" | "VTP5" | "VTP6";
  prices: LookupPrice[];
  norms: LookupNorm[];
  solidThicknessM?: number;
}

export type ResolvedCostComponents =
  | { isCalculated: true; specInput: FactoryCostSpecInput; bomComponents: CostingBomComponent[] }
  | { isCalculated: false; status: "UNCONFIGURED"; missing: string[] };

export function resolveConfigToCostComponents(input: CatalogLookupInput): ResolvedCostComponents {
  if (input.woodFaceType === "RADIATA_PINE") {
    return { isCalculated: false, status: "UNCONFIGURED", missing: ["PriceBank:Radiata Pine SKU mapping"] };
  }
  if (input.productCategory && input.productCategory !== "INDOOR_FLOORING") {
    return { isCalculated: false, status: "UNCONFIGURED", missing: [`Product BOM/TechnicalNorm:${input.productCategory}`] };
  }
  const supportedProductThicknesses = input.structureType === "2_LAYER" ? [12, 13]
    : input.structureType === "3_LAYER" ? [18] : [12, 18];
  const configuredThickness = input.structureType === "SOLID" && input.solidThicknessM ? input.solidThicknessM * 1000 : undefined;
  if (input.thicknessMm !== undefined && (input.structureType === "SOLID"
    ? input.thicknessMm !== configuredThickness
    : !supportedProductThicknesses.includes(input.thicknessMm))) {
    return { isCalculated: false, status: "UNCONFIGURED", missing: [`Product BOM/TechnicalNorm:${input.thicknessMm}mm`] };
  }
  const face = {
    ASH: { code: "201-0000013", thicknessM: 0.003, yieldFactor: 3.2 },
    OAK: { code: "201-0000124", thicknessM: 0.003, yieldFactor: 3.2 },
    THERMO_PINE: { code: "201-0000003", thicknessM: 0.012, yieldFactor: 1.5 },
  }[input.woodFaceType];
  const structure = {
    "2_LAYER": { coreCode: "205-0000042", coreThicknessM: 0.010, coreYield: 1.03, glueCode: "222-0000010", glueNorm: 0.33 },
    "3_LAYER": { coreCode: "201-0000003", coreThicknessM: 0.015, coreYield: 1.5, glueCode: "222-0000008", glueNorm: 0.35 },
    SOLID: { coreCode: null, coreThicknessM: 0, coreYield: 0, glueCode: null, glueNorm: 0 },
  }[input.structureType];
  const findPrice = (code: string | null) => code ? input.prices.find((price) => price.materialCode === code) : undefined;
  const faceNorm = input.norms.find((row) => row.structureType === (input.structureType === "SOLID" ? "SOLID" : "2_LAYER"));
  const coreNormType = input.structureType === "2_LAYER" ? "PLYWOOD" : input.structureType === "3_LAYER" ? "3_LAYER" : null;
  const coreNorm = coreNormType ? input.norms.find((row) => row.structureType === coreNormType) : undefined;
  const facePrice = findPrice(face.code);
  const corePrice = findPrice(structure.coreCode);
  const gluePrice = findPrice(structure.glueCode);
  const frameCode = input.subFramePackage === "NONE" ? null : input.subFramePackage;
  const framePrice = findPrice(frameCode);
  const faceUnit = facePrice?.unit.trim().toLowerCase();
  const coreUnit = corePrice?.unit.trim().toLowerCase();
  const glueUnit = gluePrice?.unit.trim().toLowerCase();
  const frameUnit = framePrice?.unit.trim().toLowerCase();
  const missing: string[] = [];
  if (!facePrice) missing.push(`PriceBank:${face.code}`);
  else if (faceUnit !== "m3") missing.push(`PriceBank:${face.code} must use m3`);
  if (!faceNorm) missing.push(`TechnicalNorm:${input.structureType === "SOLID" ? "SOLID" : "2_LAYER"}`);
  if (coreNormType && !coreNorm) missing.push(`TechnicalNorm:${coreNormType}`);
  if (structure.coreCode && !corePrice) missing.push(`PriceBank:${structure.coreCode}`);
  else if (corePrice && !(input.structureType === "2_LAYER" && ["sheet", "tấm", "tam", "m2"].includes(coreUnit ?? "")) && coreUnit !== "m3") {
    missing.push(`PriceBank:${structure.coreCode} unit conversion required (${corePrice.unit})`);
  }
  if (structure.glueCode && !gluePrice) missing.push(`PriceBank:${structure.glueCode}`);
  else if (gluePrice && glueUnit !== "kg") missing.push(`PriceBank:${structure.glueCode} must use kg`);
  if (frameCode && !framePrice) missing.push(`PriceBank:${frameCode}`);
  else if (framePrice && frameUnit !== "m2") missing.push(`PriceBank:${frameCode} must use m2`);
  if (input.structureType === "SOLID" && (!input.solidThicknessM || ![0.012, 0.018].includes(input.solidThicknessM))) {
    missing.push("solidThicknessM (choose 0.012 or 0.018)");
  }
  if (missing.length) return { isCalculated: false, status: "UNCONFIGURED", missing };

  const woodComponents: WoodComponentInput[] = [{
    thicknessM: input.structureType === "SOLID" ? input.solidThicknessM! : face.thicknessM,
    yieldFactor: input.structureType === "SOLID" ? faceNorm!.woodYieldFactor : face.code === "201-0000003" ? 1.5 : faceNorm!.woodYieldFactor,
    pricePerM3: facePrice!.unitPriceVnd,
  }];
  const bomComponents: CostingBomComponent[] = [];
  const faceThicknessMm = input.structureType === "SOLID" ? input.solidThicknessM! * 1000 : face.thicknessM * 1000;
  const faceYield = input.structureType === "SOLID" ? faceNorm!.woodYieldFactor : face.code === "201-0000003" ? 1.5 : faceNorm!.woodYieldFactor;
  const faceNetVolumeM3 = faceThicknessMm / 1000;
  bomComponents.push({
    componentCode: face.code,
    componentName: input.structureType === "SOLID" ? `Gỗ Solid ${input.woodFaceType}` : `Ván lạng ${input.woodFaceType} ${faceThicknessMm}mm`,
    costCategory: input.structureType === "SOLID" ? "WOOD_FACE" : "WOOD_FACE",
    thicknessMm: faceThicknessMm,
    yieldFactor: faceYield,
    netVolumeM3: faceNetVolumeM3,
    grossVolumeM3: faceNetVolumeM3 * faceYield,
    unitCostVnd: facePrice!.unitPriceVnd,
    totalCostVnd: faceNetVolumeM3 * faceYield * facePrice!.unitPriceVnd,
  });
  let additionalWoodCostPerSqm: number | undefined;
  if (corePrice && input.structureType === "2_LAYER") {
    const normalizedPlywoodPricePerSqm = coreUnit === "m2" ? corePrice.unitPriceVnd : PLYWOOD_COST_PER_SQM_VND;
    additionalWoodCostPerSqm = PLYWOOD_AREA_FACTOR * coreNorm!.woodYieldFactor * normalizedPlywoodPricePerSqm;
    const plyNetVolumeM3 = structure.coreThicknessM * PLYWOOD_AREA_FACTOR;
    bomComponents.push({
      componentCode: structure.coreCode!, componentName: "Plywood cốt Poplar 9mm", costCategory: "PLYWOOD", quantityPerSqm: PLYWOOD_AREA_FACTOR,
      thicknessMm: structure.coreThicknessM * 1000, yieldFactor: coreNorm!.woodYieldFactor,
      netVolumeM3: plyNetVolumeM3, grossVolumeM3: plyNetVolumeM3 * coreNorm!.woodYieldFactor,
      unitCostVnd: normalizedPlywoodPricePerSqm / structure.coreThicknessM,
      totalCostVnd: additionalWoodCostPerSqm,
    });
  } else if (corePrice) {
    woodComponents.push({ thicknessM: structure.coreThicknessM, yieldFactor: coreNorm!.woodYieldFactor, pricePerM3: corePrice.unitPriceVnd });
    const netVolumeM3 = structure.coreThicknessM;
    bomComponents.push({
      componentCode: structure.coreCode!, componentName: `Cốt Thermo Pine ${structure.coreThicknessM * 1000}mm`, costCategory: "THERMO_CORE",
      thicknessMm: structure.coreThicknessM * 1000, yieldFactor: coreNorm!.woodYieldFactor,
      netVolumeM3, grossVolumeM3: netVolumeM3 * coreNorm!.woodYieldFactor,
      unitCostVnd: corePrice.unitPriceVnd, totalCostVnd: netVolumeM3 * coreNorm!.woodYieldFactor * corePrice.unitPriceVnd,
    });
  }
  if (structure.glueCode && gluePrice) bomComponents.push({
    componentCode: structure.glueCode, componentName: structure.glueCode === "222-0000010" ? "Keo EPI 1922" : "Keo PRF",
    costCategory: "GLUE", yieldFactor: 1, glueType: structure.glueCode === "222-0000010" ? "EPI 1922" : "PRF",
    glueNormKgM2: coreNorm?.glueNormKgSqm ?? structure.glueNorm,
    unitCostVnd: gluePrice.unitPriceVnd, totalCostVnd: (coreNorm?.glueNormKgSqm ?? structure.glueNorm) * gluePrice.unitPriceVnd,
  });
  bomComponents.push({
    componentName: "Sơn Flooring", costCategory: "PAINT", yieldFactor: 1,
    paintType: "Flooring", paintAreaM2: 1, unitCostVnd: 50_000, totalCostVnd: 50_000,
  });
  if (framePrice) bomComponents.push({
    componentCode: frameCode!, componentName: `Gói vật tư phụ ${input.subFramePackage}`, costCategory: "PACKAGING",
    yieldFactor: 1, unitCostVnd: framePrice.unitPriceVnd, totalCostVnd: framePrice.unitPriceVnd,
  });
  return {
    isCalculated: true,
    bomComponents,
    specInput: {
      woodComponents,
      additionalWoodCostPerSqm,
      glueNormKgPerSqm: coreNorm?.glueNormKgSqm ?? structure.glueNorm,
      gluePricePerKg: gluePrice?.unitPriceVnd ?? 0,
      paintCostPerSqm: 50_000,
      vtpCostPerSqm: framePrice?.unitPriceVnd ?? 0,
    },
  };
}

function requireNonNegative(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative finite number`);
  }
}

export function calculateFactoryCost(specInput: FactoryCostSpecInput): FactoryCostBreakdown {
  if (!specInput || !Array.isArray(specInput.woodComponents) || specInput.woodComponents.length === 0) {
    throw new TypeError("woodComponents must contain at least one component");
  }

  const additionalWoodCost = specInput.additionalWoodCostPerSqm ?? 0;
  const paintCost = specInput.paintCostPerSqm ?? 0;
  const vtpCost = specInput.vtpCostPerSqm ?? 0;
  const additionalDirectCost = specInput.additionalDirectCostPerSqm ?? 0;
  requireNonNegative(specInput.glueNormKgPerSqm, "glueNormKgPerSqm");
  requireNonNegative(specInput.gluePricePerKg, "gluePricePerKg");
  requireNonNegative(additionalWoodCost, "additionalWoodCostPerSqm");
  requireNonNegative(paintCost, "paintCostPerSqm");
  requireNonNegative(vtpCost, "vtpCostPerSqm");
  requireNonNegative(additionalDirectCost, "additionalDirectCostPerSqm");

  const formulaWoodCost = specInput.woodComponents.reduce((sum, component, index) => {
    requireNonNegative(component.thicknessM, `woodComponents[${index}].thicknessM`);
    requireNonNegative(component.yieldFactor, `woodComponents[${index}].yieldFactor`);
    requireNonNegative(component.pricePerM3, `woodComponents[${index}].pricePerM3`);
    return sum + component.thicknessM * component.yieldFactor * component.pricePerM3;
  }, 0);

  const woodCostPerSqm = formulaWoodCost + additionalWoodCost;
  const glueCostPerSqm = specInput.glueNormKgPerSqm * specInput.gluePricePerKg;
  const directCostPerSqm = woodCostPerSqm + glueCostPerSqm + paintCost + vtpCost + additionalDirectCost;
  const laborRate = specInput.laborRate ?? DIRECT_LABOR_RATE;
  if (!Number.isFinite(laborRate) || laborRate < 0 || laborRate > 1) throw new RangeError("laborRate must be between 0 and 1");
  const canonical = calculateQuotationCosting({ directMaterialCostVnd: directCostPerSqm, laborRate, overheadRate: FACTORY_OVERHEAD_RATE });
  const laborCostPerSqm = canonical.directLaborCostVnd;
  const overheadCostPerSqm = canonical.factoryOverheadCostVnd;

  return {
    woodCostPerSqm,
    glueCostPerSqm,
    paintCostPerSqm: paintCost,
    vtpCostPerSqm: vtpCost,
    directCostPerSqm,
    laborCostPerSqm,
    overheadCostPerSqm,
    factoryCostPerSqm: canonical.totalFactoryCostVnd,
  };
}

export function calculateProposedPrice(
  directMaterialCost: number,
  costPriceRatio = DEFAULT_COST_PRICE_RATIO,
  salesMultiplier = 1,
): number {
  requireNonNegative(directMaterialCost, "directMaterialCost");
  if (!Number.isFinite(costPriceRatio) || costPriceRatio <= 0 || costPriceRatio > 1) {
    throw new RangeError("costPriceRatio must be greater than 0 and at most 1");
  }
  if (!Number.isFinite(salesMultiplier) || salesMultiplier <= 0) {
    throw new RangeError("salesMultiplier must be a positive finite number");
  }

  const proposedPrice = (directMaterialCost / costPriceRatio) * salesMultiplier;
  const roundingValue = proposedPrice / PRICE_ROUNDING_UNIT_VND;
  const floatingPointTolerance = Number.EPSILON * Math.max(1, Math.abs(roundingValue)) * 4;
  return Math.round(roundingValue + floatingPointTolerance) * PRICE_ROUNDING_UNIT_VND;
}

export function calculateTotalOrderValue(pricePerSqm: number, areaSqm: number): number {
  requireNonNegative(pricePerSqm, "pricePerSqm");
  requireNonNegative(areaSqm, "areaSqm");
  return roundVND(pricePerSqm * areaSqm);
}

export interface PersistedCostBreakdownInput {
  bomComponents: CostingBomComponent[];
  factoryCostPerSqm: number;
  directCostPerSqm: number;
  proposedPriceVnd: number;
  costPriceRatio: number;
  exchangeRateUsd: number;
  salesMultiplier?: number;
  laborRate?: number;
  overheadRate?: number;
}

export function buildCostBreakdown(input: PersistedCostBreakdownInput) {
  const subtotal = (category: BomCostCategory) => input.bomComponents
    .filter((item) => item.costCategory === category)
    .reduce((sum, item) => sum + item.totalCostVnd, 0);
  const canonical = calculateQuotationCosting({ directMaterialCostVnd: input.directCostPerSqm,
    costPriceRatio: input.costPriceRatio, salesMultiplier: input.salesMultiplier ?? 1,
    laborRate: input.laborRate ?? DIRECT_LABOR_RATE, overheadRate: input.overheadRate ?? FACTORY_OVERHEAD_RATE });
  const exactFactoryCostVnd = input.directCostPerSqm
    + (input.directCostPerSqm / input.costPriceRatio) * ((input.laborRate ?? DIRECT_LABOR_RATE) + (input.overheadRate ?? FACTORY_OVERHEAD_RATE));
  const grossMarginPercent = input.proposedPriceVnd > 0
    ? roundPercent((input.proposedPriceVnd - exactFactoryCostVnd) / input.proposedPriceVnd * 100) : 0;
  const priceShare = (rate: number) => input.proposedPriceVnd * rate;
  return {
    woodCostVnd: subtotal("WOOD_FACE"),
    plywoodCostVnd: subtotal("PLYWOOD"),
    thermoCostVnd: subtotal("THERMO_CORE"),
    h3TreatmentCostVnd: subtotal("H3"),
    glueCostVnd: subtotal("GLUE"),
    paintCostVnd: subtotal("PAINT"),
    packagingCostVnd: subtotal("PACKAGING"),
    totalDirectMaterialCostVnd: input.directCostPerSqm,
    directLaborCostVnd: canonical.directLaborCostVnd,
    factoryOverheadCostVnd: canonical.factoryOverheadCostVnd,
    totalFactoryCostVnd: canonical.totalFactoryCostVnd,
    costPriceRatio: input.costPriceRatio,
    proposedPriceVnd: input.proposedPriceVnd,
    grossMarginPercent,
    operatingCostVnd: priceShare(0.015),
    indirectSalaryCostVnd: priceShare(0.065),
    financialCostVnd: priceShare(0.035),
    depreciationCostVnd: priceShare(0.035),
    contingencyCostVnd: priceShare(0.02),
    ebitCostVnd: priceShare(0.18),
    exchangeRateUsd: input.exchangeRateUsd,
  };
}

export function calculateSlaDeadline(createdAt: Date, requestedDeadline?: Date | string | null): Date {
  if (!Number.isFinite(createdAt.getTime())) throw new RangeError("createdAt must be a valid date");
  if (requestedDeadline !== undefined && requestedDeadline !== null) {
    const localInput = typeof requestedDeadline === "string" && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)?$/.test(requestedDeadline);
    const deadline = requestedDeadline instanceof Date ? new Date(requestedDeadline)
      : new Date(localInput ? `${requestedDeadline}${requestedDeadline.includes("T") ? "" : "T00:00:00"}+07:00` : requestedDeadline);
    if (!Number.isFinite(deadline.getTime())) throw new RangeError("requestedDeadline must be a valid date");
    return deadline;
  }
  return new Date(createdAt.getTime() + 48 * 60 * 60 * 1000);
}

export function calculateSlaStatus(deadline: Date, now = new Date()): SlaStatus {
  const remainingMs = deadline.getTime() - now.getTime();
  if (!Number.isFinite(remainingMs)) throw new RangeError("deadline and now must be valid dates");
  if (remainingMs <= 0) return "RED";
  if (remainingMs <= 24 * 60 * 60 * 1000) return "YELLOW";
  if (remainingMs > 24 * 60 * 60 * 1000) return "GREEN";
  throw new RangeError("Unable to classify SLA status");
}
