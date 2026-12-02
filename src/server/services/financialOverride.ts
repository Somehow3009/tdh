import { calculateQuotationCosting, resolveRfqApprovalStatus, type RfqApprovalStatus } from "./costingEngine";
import { DEFAULT_APPROVAL_POLICY, type ApprovalPolicy } from "./approvalPolicy";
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
  approvalPolicy?: ApprovalPolicy;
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
  const numericInputs = [input.directMaterialCostVnd, input.costPriceRatio, input.exchangeRateUsd, input.laborRatePercent,
    input.overheadRatePercent, input.salesMultiplier, input.areaSqm, input.previousFactoryCostVnd];
  if (!numericInputs.every((value) => value === undefined || (typeof value === "number" && Number.isFinite(value)))
    || input.directMaterialCostVnd <= 0 || input.costPriceRatio <= 0 || input.costPriceRatio > 1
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
    }, input.approvalPolicy ?? DEFAULT_APPROVAL_POLICY),
  };
}

export type FactoryCostVariance = { previousVnd: number; currentVnd: number; deltaVnd: number; deltaPercent: number };

export type OverrideApprovalInput = {
  baselineCostPriceRatio: number;
  salesMultiplier: number;
  totalOrderValueVnd: number;
  previousFactoryCostVnd?: number;
  currentFactoryCostVnd: number;
};

/** Adds the previous-version price movement to the shared financial approval policy. */
export function resolveOverrideApprovalStatus(input: OverrideApprovalInput, policy: ApprovalPolicy = DEFAULT_APPROVAL_POLICY): RfqApprovalStatus {
  const previous = input.previousFactoryCostVnd;
  if (![input.baselineCostPriceRatio, input.salesMultiplier, input.totalOrderValueVnd,
    input.currentFactoryCostVnd].every(Number.isFinite)
    || (previous !== undefined && (!Number.isFinite(previous) || previous < 0))) {
    throw new RangeError("Override approval inputs must be finite");
  }
  const increasePercent = previous !== undefined && previous > 0
    ? (input.currentFactoryCostVnd - previous) / previous * 100 : 0;
  return resolveRfqApprovalStatus(input.baselineCostPriceRatio, input.salesMultiplier, input.totalOrderValueVnd, policy, increasePercent);
}

export function calculateFactoryCostVariance(previousVnd: number, currentVnd: number): FactoryCostVariance {
  if (![previousVnd, currentVnd].every(Number.isFinite) || previousVnd < 0 || currentVnd < 0) {
    throw new RangeError("Factory costs must be finite non-negative numbers");
  }
  const deltaVnd = roundVND(currentVnd - previousVnd);
  return { previousVnd: roundVND(previousVnd), currentVnd: roundVND(currentVnd), deltaVnd,
    deltaPercent: previousVnd > 0 ? roundPercent(deltaVnd / previousVnd * 100) : 0 };
}
