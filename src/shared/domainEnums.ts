export const DepartmentCode = {
  ADMIN: "ADMIN",
  SALES: "SALES",
  TECHNICAL: "TECHNICAL",
  PRICING: "PRICING",
  EXECUTIVE: "EXECUTIVE",
} as const;
export type DepartmentCode = typeof DepartmentCode[keyof typeof DepartmentCode];

export const PositionLevel = {
  MANAGER: "MANAGER",
  STAFF: "STAFF",
} as const;
export type PositionLevel = typeof PositionLevel[keyof typeof PositionLevel];

export const SystemRole = {
  SYSTEM_ADMIN: "SYSTEM_ADMIN",
  SALES_STAFF: "SALES_STAFF",
  SALES_MANAGER: "SALES_MANAGER",
  TECH_STAFF: "TECH_STAFF",
  TECH_MANAGER: "TECH_MANAGER",
  PRICING_STAFF: "PRICING_STAFF",
  PRICING_MANAGER: "PRICING_MANAGER",
  EXECUTIVE: "EXECUTIVE",
} as const;
export type SystemRole = typeof SystemRole[keyof typeof SystemRole];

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
