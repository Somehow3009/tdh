import type { Prisma } from "@prisma/client";

export function canCreateQuotation(role: string): boolean {
  return role === "SALES_STAFF";
}

export function canModifyOwnQuotation(role: string, actorUserId: bigint, quotationOwnerUserId: bigint): boolean {
  return role === "SALES_STAFF" && actorUserId === quotationOwnerUserId;
}

export function isClosedQuotationStatus(approvalStatus: string): boolean {
  return approvalStatus === "WON" || approvalStatus === "LOST";
}

export function canReviseQuotationStatus(approvalStatus: string): boolean {
  return !isClosedQuotationStatus(approvalStatus);
}

export function salesManagerQuotationScope(): Prisma.RfqQuotationWhereInput {
  return { createdBy: { departmentCode: "SALES" } };
}

export function salesManagerApprovalScope(userId: bigint, isDesignatedApprover: boolean): Prisma.RfqQuotationWhereInput {
  return {
    approvalStatus: "PENDING_SALES_MGR",
    currentStageDepartment: "SALES",
    completedAt: null,
    createdBy: { departmentCode: "SALES" },
    OR: [
      { assignedManagerId: userId },
      { assignedManagerId: null, createdBy: { managerId: userId } },
      ...(isDesignatedApprover ? [{ assignedManagerId: null, createdBy: { managerId: null } }] : []),
    ],
  };
}
