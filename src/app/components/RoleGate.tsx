"use client";

import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import NotificationCenter from "./NotificationCenter";
import { clearLocalSession, destinationForRole, readSessionUser, tokenExpiresAt, type AppSessionUser } from "../lib/authSession";
import { TDH_BRAND_IMAGE_URL } from "../../shared/brand";

const roleLabels: Record<string, string> = {
  SYSTEM_ADMIN: "Quản trị hệ thống", SALES_STAFF: "Nhân viên Kinh doanh", SALES_MANAGER: "Quản lý Kinh doanh",
  TECH_STAFF: "Nhân viên Kỹ thuật", TECH_MANAGER: "Quản lý Kỹ thuật", PRICING_STAFF: "Nhân viên Báo giá",
  PRICING_MANAGER: "Quản lý Báo giá", EXECUTIVE: "Ban điều hành",
};
const SessionChromeContext = createContext(false);

function workspaceLinks(user: AppSessionUser) {
  if (user.role === "SYSTEM_ADMIN") return [{ href: "/admin/users", label: "Người dùng" }];
  if (user.departmentCode === "SALES") return [
    { href: "/sales", label: user.role === "SALES_MANAGER" ? "Kinh doanh" : "Báo giá" },
  ];
  if (user.departmentCode === "TECHNICAL") return [
    { href: "/technical", label: "Kỹ thuật" },
    ...(user.role === "TECH_MANAGER" ? [{ href: "/technical-manager", label: "Dashboard phòng" }] : []),
  ];
  if (user.departmentCode === "PRICING") return [
    { href: "/pricing", label: "Ngân hàng giá & RFQ" },
    ...(user.role === "PRICING_MANAGER" ? [{ href: "/pricing-manager", label: "Dashboard phòng" }] : []),
  ];
  if (user.role === "EXECUTIVE") return [{ href: "/executive", label: "Dashboard điều hành" }];
  return [{ href: destinationForRole(user), label: "Không gian làm việc" }];
}

export default function RoleGate({ allowed, children }: { allowed: string[]; children: ReactNode }) {
  const hasParentChrome = useContext(SessionChromeContext);
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<"loading" | "allowed" | "denied">("loading");
  const [user, setUser] = useState<AppSessionUser | null>(null);
  const allowedKey = allowed.join(",");
  const links = useMemo(() => user ? workspaceLinks(user) : [], [user]);

  useEffect(() => {
    let expiryTimer: number | undefined;
    const checkSession = () => {
      if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
      const token = sessionStorage.getItem("tdh_access_token") ?? "";
      const currentUser = readSessionUser();
      const expiry = tokenExpiresAt(token);
      if (!token || !currentUser || expiry === null || expiry <= Date.now()) {
        clearLocalSession();
        router.replace("/login");
        return;
      }
      if (currentUser.mustChangePassword && pathname !== "/change-password") {
        router.replace("/change-password");
        return;
      }
      setUser(currentUser);
      setState(allowedKey.split(",").includes(currentUser.role) ? "allowed" : "denied");
      if (expiry !== null) expiryTimer = window.setTimeout(() => {
        clearLocalSession();
        router.replace("/login?reason=expired");
      }, Math.max(0, expiry - Date.now()));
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

  if (state === "loading") return <main className="grid min-h-screen place-items-center bg-slate-50 text-sm text-slate-500">Đang kiểm tra phiên đăng nhập…</main>;
  if (state === "denied") return <main className="grid min-h-screen place-items-center bg-slate-50 p-6"><section className="max-w-md rounded-2xl border bg-white p-6 text-center shadow-sm"><h1 className="text-xl font-semibold">Bạn không có quyền mở trang này</h1><p className="mt-2 text-sm text-slate-500">Tài khoản hiện tại không được cấp quyền cho trang này.</p><div className="mt-4 flex justify-center gap-2"><Link href={user ? destinationForRole(user) : "/login"} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Về trang của tôi</Link><button onClick={logout} className="rounded-lg border px-4 py-2 text-sm font-semibold">Đăng xuất</button></div></section></main>;

  if (hasParentChrome) return <SessionChromeContext.Provider value>{children}</SessionChromeContext.Provider>;

  return <SessionChromeContext.Provider value>
    <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex min-h-14 max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-bold tracking-tight text-slate-900"><img src={TDH_BRAND_IMAGE_URL} alt="Logo Trần Đức Homes" className="h-10 w-auto max-w-[180px] shrink-0 object-contain"/><span>TD Shieldwood <span className="hidden font-normal text-slate-400 sm:inline">· Fast Estimation</span></span></Link>
        <nav aria-label="Điều hướng phòng ban" className="order-3 flex min-w-0 w-full flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap sm:order-none sm:w-auto sm:flex-1 sm:justify-center">
          {links.map((link) => <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined} className={`shrink-0 rounded-xl px-3 py-2 text-xs font-semibold ${pathname === link.href ? "bg-tdh-50 text-tdh-800" : "text-slate-600 hover:bg-slate-100"}`}>{link.label}</Link>)}
        </nav>
        <div className="flex items-center gap-3">
          <div className="hidden text-right sm:block"><p className="text-xs font-semibold text-slate-800">{user?.fullName ?? user?.username}</p><p className="text-[11px] text-slate-500">{roleLabels[user?.role ?? ""] ?? user?.role}</p></div>
          <button onClick={logout} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Đăng xuất</button>
        </div>
      </div>
    </header>
    <NotificationCenter />{children}
  </SessionChromeContext.Provider>;
}
