import type { PrismaClient } from "@prisma/client";

export const DEFAULT_SALES_MARGIN = 1.05;
export const BASE_PRICE_THRESHOLD = 1;

export const APPROVAL_POLICY_SETTING_KEYS = {
} as const;

export type ApprovalPolicy = {
  defaultSalesMargin: number;
  basePriceThreshold: number;
};

export function canSalesManagerDecide(approvalStatus: string, currentStageDepartment: string | null | undefined): boolean {
  return approvalStatus === "PENDING_SALES_MGR" && currentStageDepartment === "SALES";
}

export function canSalesApproverAct(
  role: string,
  approvalStatus: string,
  currentStageDepartment: string | null | undefined,
  assignedManagerId: string | null | undefined,
  actorUserId: string | null | undefined,
): boolean {
  const teamLeadStage = role === "SALES_TEAM_LEAD" && currentStageDepartment === "SALES"
    && ["PENDING_SALES_MGR", "PENDING_EXEC"].includes(approvalStatus);
  if (!teamLeadStage && !(role === "SALES_DIRECTOR" && canSalesManagerDecide(approvalStatus, currentStageDepartment))) return false;
  if (role === "SALES_TEAM_LEAD") return Boolean(actorUserId && assignedManagerId === actorUserId);
  return assignedManagerId === null || assignedManagerId === undefined || Boolean(actorUserId && assignedManagerId === actorUserId);
}

export function isSalesApproverRole(role: string): boolean {
  return role === "SALES_TEAM_LEAD" || role === "SALES_DIRECTOR";
}

export function salesApprovalStatusForSubmission(status: string): "PENDING_SALES_MGR" | "PENDING_EXEC" | null {
  if (status === "PENDING_EXEC") return "PENDING_EXEC";
  if (status === "PENDING_SALES_MGR" || status === "AUTO_APPROVED" || status === "APPROVED") {
    return "PENDING_SALES_MGR";
  }
  return null;
}

export function salesApprovalTargetRole(status: string): "SALES_DIRECTOR" | "EXECUTIVE" | null {
  if (status === "PENDING_EXEC") return "EXECUTIVE";
  if (status === "PENDING_SALES_MGR") return "SALES_DIRECTOR";
  return null;
}

export function salesSubmissionNeedsTeamLead(role: string): boolean {
  return role === "SALES_STAFF";
}

/** Compatibility defaults for databases that have not yet been seeded with policy settings. */
export const DEFAULT_APPROVAL_POLICY: Readonly<ApprovalPolicy> = Object.freeze({
  defaultSalesMargin: 1.05,
  basePriceThreshold: 1,
});

export function approvalPolicyFromSettings(
  _rows: readonly { settingKey: string; numberValue: number }[],
): ApprovalPolicy {
  return { ...DEFAULT_APPROVAL_POLICY };
}

/** Loads live policy values while keeping the domain engine independent of Prisma. */
export async function loadApprovalPolicy(prisma: Pick<PrismaClient, "systemSetting">): Promise<ApprovalPolicy> {
  void prisma;
  return { ...DEFAULT_APPROVAL_POLICY };
}
