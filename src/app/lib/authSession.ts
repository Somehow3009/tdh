export type AppSessionUser = {
  id: string;
  username: string;
  fullName: string;
  role: string;
  departmentCode: string;
  positionLevel: string;
  mustChangePassword?: boolean;
};

export function readSessionUser(): AppSessionUser | null {
  try {
    const value = JSON.parse(sessionStorage.getItem("tdh_user") ?? "null") as Partial<AppSessionUser> | null;
    if (!value || typeof value.role !== "string") return null;
    const id = typeof value.id === "string" && /^[1-9]\d*$/.test(value.id)
      ? value.id
      : typeof value.id === "number" && Number.isSafeInteger(value.id) && value.id > 0
        ? String(value.id) : null;
    return id === null ? null : { ...value, id } as AppSessionUser;
  } catch {
    return null;
  }
}

export function tokenExpiresAt(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const parsed = JSON.parse(window.atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="))) as { exp?: unknown };
    return typeof parsed.exp === "number" ? parsed.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function destinationForRole(user: Pick<AppSessionUser, "role" | "departmentCode" | "mustChangePassword">): string {
  if (user.mustChangePassword) return "/change-password";
  if (user.role === "SYSTEM_ADMIN" || user.departmentCode === "ADMIN") return "/admin/users";
  if (user.departmentCode === "PRICING") return "/pricing";
  if (user.departmentCode === "TECHNICAL") return "/technical";
  if (user.departmentCode === "EXECUTIVE") return "/executive";
  return "/sales";
}

export function clearLocalSession(): void {
  sessionStorage.removeItem("tdh_access_token");
  sessionStorage.removeItem("tdh_user");
  window.dispatchEvent(new Event("tdh-auth-changed"));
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
