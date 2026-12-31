export type AppSessionUser = {
  id: string;
  username: string;
  fullName: string;
  role: string;
  departmentCode: string;
  positionLevel: string;
  mustChangePassword?: boolean;
};

const roleAssignments = {
  SYSTEM_ADMIN: { departmentCode: "ADMIN", positionLevel: "LEVEL_1" },
  SALES_STAFF: { departmentCode: "SALES", positionLevel: "LEVEL_3" },
  SALES_TEAM_LEAD: { departmentCode: "SALES", positionLevel: "LEVEL_2" },
  SALES_DIRECTOR: { departmentCode: "SALES", positionLevel: "LEVEL_1" },
  TECH_STAFF: { departmentCode: "TECHNICAL", positionLevel: "LEVEL_3" },
  TECH_MANAGER: { departmentCode: "TECHNICAL", positionLevel: "LEVEL_2" },
  PRICING_STAFF: { departmentCode: "PRICING", positionLevel: "LEVEL_3" },
  PRICING_MANAGER: { departmentCode: "PRICING", positionLevel: "LEVEL_1" },
  EXECUTIVE: { departmentCode: "EXECUTIVE", positionLevel: "LEVEL_1" },
  EXECUTIVE_APPROVER: { departmentCode: "EXECUTIVE", positionLevel: "LEVEL_1" },
} as const;

const roleDestinations: Record<keyof typeof roleAssignments, string> = {
  SYSTEM_ADMIN: "/admin/users",
  SALES_STAFF: "/sales",
  SALES_TEAM_LEAD: "/sales",
  SALES_DIRECTOR: "/sales-manager",
  TECH_STAFF: "/technical",
  TECH_MANAGER: "/technical",
  PRICING_STAFF: "/pricing",
  PRICING_MANAGER: "/pricing",
  EXECUTIVE: "/executive",
  EXECUTIVE_APPROVER: "/executive",
};

export type SessionInspection =
  | { status: "valid"; token: string; user: AppSessionUser; expiresAt: number }
  | { status: "missing" | "invalid" | "expired" | "unavailable" };

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function parseSessionUser(raw: unknown): AppSessionUser | null {
  try {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const value = raw as Record<string, unknown>;
    if (
      !isNonEmptyString(value.username) ||
      !isNonEmptyString(value.fullName) ||
      !isNonEmptyString(value.role) ||
      !isNonEmptyString(value.departmentCode) ||
      !isNonEmptyString(value.positionLevel) ||
      (value.mustChangePassword !== undefined && typeof value.mustChangePassword !== "boolean")
    ) return null;

    const assignment = Object.prototype.hasOwnProperty.call(roleAssignments, value.role)
      ? roleAssignments[value.role as keyof typeof roleAssignments]
      : null;
    if (!assignment || assignment.departmentCode !== value.departmentCode || assignment.positionLevel !== value.positionLevel) return null;

    const id = typeof value.id === "string" && /^[1-9]\d*$/.test(value.id)
      ? value.id
      : typeof value.id === "number" && Number.isSafeInteger(value.id) && value.id > 0
        ? String(value.id) : null;
    if (id === null) return null;

    return {
      id,
      username: value.username.trim(),
      fullName: value.fullName.trim(),
      role: value.role,
      departmentCode: value.departmentCode,
      positionLevel: value.positionLevel,
      ...(typeof value.mustChangePassword === "boolean" ? { mustChangePassword: value.mustChangePassword } : {}),
    };
  } catch {
    return null;
  }
}

export function readSessionUser(): AppSessionUser | null {
  try {
    return parseSessionUser(JSON.parse(globalThis.sessionStorage.getItem("tdh_user") ?? "null"));
  } catch {
    return null;
  }
}

// Client-side expiry check only; protected APIs remain responsible for verifying the JWT.
export function tokenExpiresAt(token: string): number | null {
  try {
    const segments = token.split(".");
    if (segments.length !== 3 || !segments[0] || !segments[1] || !segments[2]) return null;
    const payload = segments[1];
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const parsed: unknown = JSON.parse(globalThis.atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const expiresAtSeconds = (parsed as Record<string, unknown>).exp;
    if (typeof expiresAtSeconds !== "number" || !Number.isFinite(expiresAtSeconds) || expiresAtSeconds <= 0) return null;
    const expiresAt = expiresAtSeconds * 1000;
    return Number.isFinite(expiresAt) ? expiresAt : null;
  } catch {
    return null;
  }
}

export function inspectSession(now = Date.now()): SessionInspection {
  let token: string | null;
  try {
    token = globalThis.sessionStorage.getItem("tdh_access_token");
  } catch {
    return { status: "unavailable" };
  }
  if (!token) return { status: "missing" };

  const user = readSessionUser();
  const expiresAt = tokenExpiresAt(token);
  if (!user || expiresAt === null) return { status: "invalid" };
  if (expiresAt <= now) return { status: "expired" };
  return { status: "valid", token, user, expiresAt };
}

export function destinationForRole(user: Pick<AppSessionUser, "role" | "departmentCode" | "positionLevel" | "mustChangePassword">): string {
  const assignment = Object.prototype.hasOwnProperty.call(roleAssignments, user.role)
    ? roleAssignments[user.role as keyof typeof roleAssignments]
    : null;
  if (!assignment || assignment.departmentCode !== user.departmentCode || assignment.positionLevel !== user.positionLevel) return "/login";
  if (user.mustChangePassword) return "/change-password";
  return roleDestinations[user.role as keyof typeof roleDestinations] ?? "/login";
}

export function clearLocalSession(): void {
  for (const key of ["tdh_access_token", "tdh_user"]) {
    try {
      globalThis.sessionStorage.removeItem(key);
    } catch (error) {
      console.error(`Could not remove ${key} from session storage.`, error);
    }
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("tdh-auth-changed"));
}

export async function readApiPayload(response: Response): Promise<Record<string, unknown>> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const payload: unknown = await response.json().catch(() => null);
    return payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  }
  const text = await response.text().catch(() => "");
  return { error: response.status >= 500
    ? "Dịch vụ đang gặp sự cố. Vui lòng thử lại sau hoặc liên hệ Quản trị hệ thống."
    : text.slice(0, 500) };
}
