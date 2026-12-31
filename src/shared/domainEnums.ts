export const DepartmentCode = {
  ADMIN: "ADMIN",
  SALES: "SALES",
  TECHNICAL: "TECHNICAL",
  PRICING: "PRICING",
  EXECUTIVE: "EXECUTIVE",
  EXECUTIVE_APPROVER: "EXECUTIVE_APPROVER",
} as const;
export type DepartmentCode = typeof DepartmentCode[keyof typeof DepartmentCode];

export const PositionLevel = {
  LEVEL_1: "LEVEL_1",
  LEVEL_2: "LEVEL_2",
  LEVEL_3: "LEVEL_3",
  MANAGER: "MANAGER",
  STAFF: "STAFF",
} as const;
export type PositionLevel = typeof PositionLevel[keyof typeof PositionLevel];

export const SystemRole = {
  SYSTEM_ADMIN: "SYSTEM_ADMIN",
  SALES_STAFF: "SALES_STAFF",
  SALES_TEAM_LEAD: "SALES_TEAM_LEAD",
  SALES_DIRECTOR: "SALES_DIRECTOR",
  TECH_STAFF: "TECH_STAFF",
  TECH_MANAGER: "TECH_MANAGER",
  PRICING_STAFF: "PRICING_STAFF",
  PRICING_MANAGER: "PRICING_MANAGER",
  EXECUTIVE: "EXECUTIVE",
  EXECUTIVE_APPROVER: "EXECUTIVE_APPROVER",
} as const;
export type SystemRole = typeof SystemRole[keyof typeof SystemRole];

export function normalizeSystemRole(role: string): SystemRole | null {
  if (role === "SALES_MANAGER") return SystemRole.SALES_DIRECTOR;
  return Object.values(SystemRole).includes(role as SystemRole) ? role as SystemRole : null;
}

export const DataStatus = {
  DRAFT: "DRAFT",
  PENDING_APPROVAL: "PENDING_APPROVAL",
  ACTIVE: "ACTIVE",
  ARCHIVED: "ARCHIVED",
} as const;
export type DataStatus = typeof DataStatus[keyof typeof DataStatus];

export const ApprovalStatus = {
  DRAFT: "DRAFT",
  AUTO_APPROVED: "AUTO_APPROVED",
  PENDING_SALES_MGR: "PENDING_SALES_MGR",
  PENDING_PRICING_AND_EXEC: "PENDING_PRICING_AND_EXEC",
  PENDING_PRICING: "PENDING_PRICING",
  PENDING_EXEC: "PENDING_EXEC",
  PENDING_PRICING_APPROVAL: "PENDING_PRICING_APPROVAL",
  PENDING_EXECUTIVE_APPROVAL: "PENDING_EXECUTIVE_APPROVAL",
  PENDING_MANUAL_COSTING: "PENDING_MANUAL_COSTING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
  WON: "WON",
  LOST: "LOST",
} as const;
export type ApprovalStatus = typeof ApprovalStatus[keyof typeof ApprovalStatus];

export const SlaStatus = {
  GREEN: "GREEN",
  YELLOW: "YELLOW",
  RED: "RED",
} as const;
export type SlaStatus = typeof SlaStatus[keyof typeof SlaStatus];
