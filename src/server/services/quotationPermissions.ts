import type { Prisma } from "@prisma/client";

export function canCreateQuotation(role: string): boolean {
  return role === "SALES_STAFF" || role === "SALES_TEAM_LEAD";
}

export function canModifyOwnQuotation(role: string, actorUserId: bigint, quotationOwnerUserId: bigint): boolean {
  return (role === "SALES_STAFF" || role === "SALES_TEAM_LEAD") && actorUserId === quotationOwnerUserId;
}

export function isClosedQuotationStatus(approvalStatus: string, dealStatus?: string | null): boolean {
  return approvalStatus === "WON" || approvalStatus === "LOST" || dealStatus === "WIN" || dealStatus === "LOST";
}

export function canReviseQuotationStatus(approvalStatus: string, dealStatus?: string | null): boolean {
  return !isClosedQuotationStatus(approvalStatus, dealStatus);
}

export function salesDirectorQuotationScope(): Prisma.RfqQuotationWhereInput {
  return { createdBy: { departmentCode: "SALES" } };
}

export function salesTeamLeadQuotationScope(teamLeadUserId: bigint): Prisma.RfqQuotationWhereInput {
  return {
    createdBy: {
      departmentCode: "SALES",
      managerId: teamLeadUserId,
    },
  };
}

export function salesTeamLeadApprovalScope(teamLeadUserId: bigint): Prisma.RfqQuotationWhereInput {
  return {
    approvalStatus: { in: ["PENDING_SALES_MGR", "PENDING_EXEC"] },
    currentStageDepartment: "SALES",
    completedAt: null,
    assignedManagerId: teamLeadUserId,
    createdBy: { departmentCode: "SALES", managerId: teamLeadUserId },
  };
}

export function delegatedQuotationScope(
  actorUserId: bigint,
  allowedTeamLeadIds: readonly bigint[],
): Prisma.RfqQuotationWhereInput {
  if (allowedTeamLeadIds.length === 0) {
    return { createdBy: { managerId: actorUserId } };
  }
  return {
    createdBy: {
      departmentCode: "SALES",
      managerId: { in: [actorUserId, ...allowedTeamLeadIds] },
    },
  };
}

export function salesDirectorApprovalScope(userId: bigint, isDesignatedApprover: boolean): Prisma.RfqQuotationWhereInput {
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
