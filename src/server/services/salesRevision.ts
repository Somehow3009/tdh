import { resolveRfqApprovalStatus, type RfqApprovalStatus } from "./costingEngine";
import { DEFAULT_APPROVAL_POLICY, type ApprovalPolicy } from "./approvalPolicy";

export function incrementQuoteVersion(current: string): string {
  const match = /^v(\d+)\.(\d+)$/.exec(current);
  if (!match) return "v2.0";
  const major = Number(match[1]);
  const minor = Number(match[2]) + 1;
  return minor >= 10 ? `v${major + 1}.0` : `v${major}.${minor}`;
}

export function resolveSalesRevisionApproval(input: {
  factoryCostVnd: number;
  proposedPriceVnd: number;
  baseTargetPriceVnd?: number;
  baselineCostPriceRatio?: number;
  previousSalesMultiplier: number;
  salesMultiplier: number;
  totalOrderValueVnd: number;
  approvalPolicy?: ApprovalPolicy;
}): { approvalStatus: RfqApprovalStatus; costPriceRatio: number; requiresReapproval: boolean } {
  if (![input.factoryCostVnd, input.proposedPriceVnd, input.baseTargetPriceVnd ?? input.proposedPriceVnd / input.salesMultiplier, input.previousSalesMultiplier, input.salesMultiplier, input.totalOrderValueVnd].every(Number.isFinite)
    || input.factoryCostVnd < 0 || input.proposedPriceVnd <= 0 || (input.baseTargetPriceVnd !== undefined && input.baseTargetPriceVnd <= 0) || input.previousSalesMultiplier <= 0 || input.salesMultiplier <= 0 || input.totalOrderValueVnd < 0) {
    throw new RangeError("Sales revision approval inputs must be finite and non-negative");
  }
  const baseTargetPriceVnd = input.baseTargetPriceVnd ?? input.proposedPriceVnd / input.salesMultiplier;
  const costPriceRatio = input.baselineCostPriceRatio ?? input.factoryCostVnd / baseTargetPriceVnd;
  const discountIncreased = input.salesMultiplier < input.previousSalesMultiplier;
  const approvalStatus: RfqApprovalStatus = resolveRfqApprovalStatus(costPriceRatio, input.salesMultiplier, input.totalOrderValueVnd, input.approvalPolicy ?? DEFAULT_APPROVAL_POLICY);
  const requiresReapproval = approvalStatus !== "AUTO_APPROVED" || discountIncreased;
  return { approvalStatus, costPriceRatio, requiresReapproval };
}
