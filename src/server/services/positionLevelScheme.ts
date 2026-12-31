export type AccountLevel = "LEVEL_1" | "LEVEL_2" | "LEVEL_3";

export function normalizeAccountLevel(positionLevel: string): AccountLevel {
  if (positionLevel === "LEVEL_1" || positionLevel === "MANAGER") return "LEVEL_1";
  if (positionLevel === "LEVEL_2") return "LEVEL_2";
  if (positionLevel === "LEVEL_3" || positionLevel === "STAFF") return "LEVEL_3";
  throw new RangeError(`Unsupported position level: ${positionLevel}`);
}

export function roleForAccountLevel(level: AccountLevel, defaultRole: string): string {
  if (level === "LEVEL_3" && defaultRole === "SALES_STAFF") return "SALES_STAFF";
  if (level === "LEVEL_2" && ["SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(defaultRole)) return defaultRole;
  if (level === "LEVEL_1" && ["EXECUTIVE", "EXECUTIVE_APPROVER", "SALES_DIRECTOR"].includes(defaultRole)) return defaultRole;
  return defaultRole;
}

export function isLevel3SalesStaff(positionLevel: string, role: string): boolean {
  return role === "SALES_STAFF" && normalizeAccountLevel(positionLevel) === "LEVEL_3";
}

export function isLevel2TeamLead(positionLevel: string, role: string): boolean {
  return ["SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(role) && normalizeAccountLevel(positionLevel) === "LEVEL_2";
}

export function isLevel1Approver(positionLevel: string, role: string): boolean {
  return ["EXECUTIVE", "EXECUTIVE_APPROVER", "SALES_DIRECTOR", "PRICING_MANAGER"].includes(role)
    && normalizeAccountLevel(positionLevel) === "LEVEL_1";
}
