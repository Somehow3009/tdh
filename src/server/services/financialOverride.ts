import { calculateQuotationCosting, DEFAULT_COST_PRICE_RATIO, resolveRfqApprovalStatus, type RfqApprovalStatus } from "./costingEngine";
import { roundPercent, roundVND } from "./mathUtils";

export type FinancialOverrideInput = {
  directMaterialCostVnd: number;
  costPriceRatio: number;
  exchangeRateUsd: number;
  laborRatePercent: number;
  overheadRatePercent: number;
  salesMultiplier: number;
  areaSqm: number;
  previousFactoryCostVnd?: number;
};

export type FinancialOverrideResult = {
  directMaterialCostVnd: number;
  directLaborCostVnd: number;
  factoryOverheadCostVnd: number;
  totalFactoryCostVnd: number;
  baseTargetPriceVnd: number;
  proposedPriceVnd: number;
  totalOrderValueVnd: number;
  grossMarginPercent: number;
  baselineCostPriceRatio: number;
  approvalStatus: RfqApprovalStatus;
};

export function calculateFinancialOverride(input: FinancialOverrideInput): FinancialOverrideResult {
  const values = Object.values(input);
  if (!values.every((value) => value === undefined || Number.isFinite(value)) || input.directMaterialCostVnd <= 0 || input.costPriceRatio <= 0 || input.costPriceRatio > 1
    || input.exchangeRateUsd <= 0 || input.laborRatePercent < 0 || input.laborRatePercent > 100
    || input.overheadRatePercent < 0 || input.overheadRatePercent > 100 || input.salesMultiplier <= 0 || input.areaSqm <= 0) {
    throw new RangeError("Financial override values are outside the supported range");
  }
  // The workbook's anchor is Direct Materials / Base Target Price. Labor and
  // overhead are additional factory costs and must not be folded into that
  // anchor a second time.
  const costing = calculateQuotationCosting({ directMaterialCostVnd: input.directMaterialCostVnd,
    costPriceRatio: input.costPriceRatio, laborRate: input.laborRatePercent / 100,
    overheadRate: input.overheadRatePercent / 100, salesMultiplier: input.salesMultiplier, quantity: input.areaSqm });
  const { baseTargetPriceVnd, baselineCostPriceRatio, directLaborCostVnd, factoryOverheadCostVnd,
    totalFactoryCostVnd, proposedPriceVnd, totalOrderValueVnd } = costing;
  return {
    directMaterialCostVnd: roundVND(input.directMaterialCostVnd), directLaborCostVnd: roundVND(directLaborCostVnd),
    factoryOverheadCostVnd: roundVND(factoryOverheadCostVnd), totalFactoryCostVnd: roundVND(totalFactoryCostVnd),
    baseTargetPriceVnd: roundVND(baseTargetPriceVnd), proposedPriceVnd: roundVND(proposedPriceVnd), totalOrderValueVnd: roundVND(totalOrderValueVnd),
    grossMarginPercent: costing.grossMarginPercent,
    baselineCostPriceRatio,
    approvalStatus: resolveOverrideApprovalStatus({
      baselineCostPriceRatio, salesMultiplier: input.salesMultiplier, totalOrderValueVnd,
      previousFactoryCostVnd: input.previousFactoryCostVnd, currentFactoryCostVnd: totalFactoryCostVnd,
      thresholdRatio: DEFAULT_COST_PRICE_RATIO,
    }),
  };
}

export type FactoryCostVariance = { previousVnd: number; currentVnd: number; deltaVnd: number; deltaPercent: number };

export type OverrideApprovalInput = {
  baselineCostPriceRatio: number;
  salesMultiplier: number;
  totalOrderValueVnd: number;
  previousFactoryCostVnd?: number;
  currentFactoryCostVnd: number;
  thresholdRatio?: number;
};

/** Adds the previous-version price movement to the shared financial approval policy. */
export function resolveOverrideApprovalStatus(input: OverrideApprovalInput): RfqApprovalStatus {
  const previous = input.previousFactoryCostVnd;
  const threshold = input.thresholdRatio ?? DEFAULT_COST_PRICE_RATIO;
  if (![input.baselineCostPriceRatio, input.salesMultiplier, input.totalOrderValueVnd,
    input.currentFactoryCostVnd, threshold].every(Number.isFinite)
    || (previous !== undefined && (!Number.isFinite(previous) || previous < 0))) {
    throw new RangeError("Override approval inputs must be finite");
  }
  const baseStatus = resolveRfqApprovalStatus(input.baselineCostPriceRatio, input.salesMultiplier, input.totalOrderValueVnd);
  const increasePercent = previous !== undefined && previous > 0
    ? (input.currentFactoryCostVnd - previous) / previous * 100 : 0;
  if (baseStatus === "PENDING_EXEC" || input.baselineCostPriceRatio > threshold + 1e-9 || input.salesMultiplier < 0.95
    || input.totalOrderValueVnd >= 500_000_000 || increasePercent > 5) return "PENDING_EXEC";
  if (baseStatus === "PENDING_SALES_MGR" || increasePercent > 0) return "PENDING_SALES_MGR";
  return "AUTO_APPROVED";
}

export function calculateFactoryCostVariance(previousVnd: number, currentVnd: number): FactoryCostVariance {
  if (![previousVnd, currentVnd].every(Number.isFinite) || previousVnd < 0 || currentVnd < 0) {
    throw new RangeError("Factory costs must be finite non-negative numbers");
  }
  const deltaVnd = roundVND(currentVnd - previousVnd);
  return { previousVnd: roundVND(previousVnd), currentVnd: roundVND(currentVnd), deltaVnd,
    deltaPercent: previousVnd > 0 ? roundPercent(deltaVnd / previousVnd * 100) : 0 };
}
