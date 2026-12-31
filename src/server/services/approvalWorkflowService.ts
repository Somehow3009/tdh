import type { Prisma } from "@prisma/client";

export type ThreeLevelApprovalRoute =
  | { status: "AUTO_APPROVED"; currentStageDepartment: null }
  | { status: "PENDING_PRICING_APPROVAL"; currentStageDepartment: "PRICING_DEPT" }
  | { status: "PENDING_EXECUTIVE_APPROVAL"; currentStageDepartment: "EXECUTIVE_DEPT" };

export const MANUAL_PRICING_APPROVAL_ROLES = ["PRICING_MANAGER", "PRICING_STAFF"] as const;
export const EXECUTIVE_APPROVER_ROLES = ["EXECUTIVE", "EXECUTIVE_APPROVER"] as const;

export function level2ApproverRoles(): readonly string[] {
  return ["SALES_DIRECTOR", "SALES_TEAM_LEAD"];
}

export function level1ExecutiveApproverRoles(): readonly string[] {
  return ["EXECUTIVE", "EXECUTIVE_APPROVER"];
}

export function level1DirectorRoleForPricingApproval(): readonly string[] {
  return ["SALES_DIRECTOR"];
}

export function resolveThreeLevelApprovalRoute(basePrice: number, proposedPrice: number): ThreeLevelApprovalRoute {
  if (!Number.isFinite(basePrice) || basePrice < 0 || !Number.isFinite(proposedPrice) || proposedPrice < 0) {
    throw new RangeError("Base and proposed prices must be non-negative finite numbers");
  }
  const defaultSalesPrice = basePrice * 1.05;
  if (proposedPrice >= defaultSalesPrice) {
    return { status: "AUTO_APPROVED", currentStageDepartment: null };
  }
  if (proposedPrice >= basePrice) {
    return { status: "PENDING_PRICING_APPROVAL", currentStageDepartment: "PRICING_DEPT" };
  }
  return { status: "PENDING_EXECUTIVE_APPROVAL", currentStageDepartment: "EXECUTIVE_DEPT" };
}

export type DiscountAuditParams = {
  quotationId: bigint;
  actorUserId: bigint;
  actorRole: string;
  action: "ADJUST_PRICE" | "APPROVE" | "REJECT";
  discountsJson: unknown;
  discountReason?: string | null;
  snapshotJson: unknown;
  changeNote?: string | null;
  version: string;
};

export async function recordApprovalAudit(
  tx: Prisma.TransactionClient,
  params: DiscountAuditParams,
): Promise<void> {
  await tx.rfqDiscountAudit.create({
    data: {
      quotationId: params.quotationId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: params.action,
      discountsJson: JSON.stringify(params.discountsJson),
      discountReason: params.discountReason ?? null,
    },
  });
  await tx.rfqVersionHistory.create({
    data: {
      quotationId: params.quotationId,
      version: params.version,
      snapshotJson: JSON.stringify(params.snapshotJson),
      changedByUserId: params.actorUserId,
      changeNote: params.changeNote ?? null,
    },
  });
}

export async function applyThreeLevelApprovalRoute(
  tx: Prisma.TransactionClient,
  quotationId: bigint,
  basePrice: number,
  proposedPrice: number,
): Promise<ThreeLevelApprovalRoute> {
  const route = resolveThreeLevelApprovalRoute(basePrice, proposedPrice);
  await tx.rfqQuotation.update({
    where: { id: quotationId },
    data: {
      approvalStatus: route.status,
      currentStageDepartment: route.currentStageDepartment,
      proposedPriceVnd: proposedPrice,
    },
  });
  return route;
}
