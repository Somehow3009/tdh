"use client";

import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import AppShell from "./AppShell";
import { clearLocalSession, destinationForRole, inspectSession, type AppSessionUser } from "../lib/authSession";
const SessionChromeContext = createContext(false);

export default function RoleGate({ allowed, children }: { allowed: string[]; children: ReactNode }) {
  const hasParentChrome = useContext(SessionChromeContext);
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<"loading" | "allowed" | "denied">("loading");
  const [user, setUser] = useState<AppSessionUser | null>(null);
  const allowedKey = allowed.join(",");

  useEffect(() => {
    let expiryTimer: number | undefined;
    const checkSession = () => {
      if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
      const session = inspectSession();
      if (session.status !== "valid") {
        clearLocalSession();
        router.replace(session.status === "expired" ? "/login?reason=expired" : "/login");
        return;
      }
      const { user: currentUser, expiresAt } = session;
      if (currentUser.mustChangePassword && pathname !== "/change-password") {
        router.replace("/change-password");
        return;
      }
      setUser(currentUser);
      setState(allowedKey.split(",").includes(currentUser.role) ? "allowed" : "denied");
      const delay = Math.min(Math.max(0, expiresAt - Date.now()), 2_147_483_647);
      expiryTimer = window.setTimeout(checkSession, delay);
    };
    checkSession();
    window.addEventListener("tdh-auth-changed", checkSession);
    window.addEventListener("focus", checkSession);
    return () => {
      if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
      window.removeEventListener("tdh-auth-changed", checkSession);
      window.removeEventListener("focus", checkSession);
    };
  }, [allowedKey, pathname, router]);

  function logout() {
    clearLocalSession();
    router.replace("/login?reason=logout");
  }

  if (state === "loading") return <main aria-busy="true" className="grid min-h-screen place-items-center bg-slate-50 px-4"><p role="status" aria-live="polite" className="text-sm text-slate-500">Đang kiểm tra phiên đăng nhập…</p></main>;
  if (state === "denied") return <main className="grid min-h-screen place-items-center bg-slate-50 p-6"><section className="max-w-md rounded-2xl border bg-white p-6 text-center shadow-sm"><h1 className="text-xl font-semibold">Bạn không có quyền mở trang này</h1><p className="mt-2 text-sm text-slate-500">Tài khoản hiện tại không được cấp quyền cho trang này.</p><div className="mt-4 flex justify-center gap-2"><Link href={user ? destinationForRole(user) : "/login"} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Về trang của tôi</Link><button onClick={logout} className="rounded-lg border px-4 py-2 text-sm font-semibold">Đăng xuất</button></div></section></main>;
  if (!user) return <main className="grid min-h-screen place-items-center bg-slate-50 text-sm text-slate-500">Đang mở workplace…</main>;

  if (hasParentChrome) return <SessionChromeContext.Provider value>{children}</SessionChromeContext.Provider>;

  return <SessionChromeContext.Provider value>
    <AppShell user={user} onLogout={logout}>{children}</AppShell>
  </SessionChromeContext.Provider>;
}
