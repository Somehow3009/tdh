"use client";

import { ReactNode, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import NotificationCenter from "./NotificationCenter";
import ActionIcon, { type ActionIconName } from "./ActionIcon";
import { TDH_BRAND_IMAGE_URL } from "../../shared/brand";
import type { AppSessionUser } from "../lib/authSession";
import { useEscapeKey } from "../lib/useEscapeKey";
import { EXECUTIVE_SECTION_EVENT, SALES_SECTION_EVENT, type ExecutiveSection, type SalesSection } from "../lib/liveRefresh";

type WorkspaceSection = ExecutiveSection | SalesSection;
type NavItem = { href: string; label: string; icon: ActionIconName; section?: WorkspaceSection };

const roleLabels: Record<string, string> = {
  SYSTEM_ADMIN: "Quản trị hệ thống",
  SALES_STAFF: "Nhân viên Kinh doanh",
  SALES_TEAM_LEAD: "Trưởng nhóm Kinh doanh",
  SALES_DIRECTOR: "Giám đốc Vận hành và Kinh doanh",
  TECH_STAFF: "Nhân viên Kỹ thuật",
  TECH_MANAGER: "Quản lý Kỹ thuật",
  PRICING_STAFF: "Nhân viên Báo giá",
  PRICING_MANAGER: "Quản lý Báo giá",
  EXECUTIVE: "Tổng Giám đốc",
};

const routeLabels: Record<string, string> = {
  "/admin/users": "Tài khoản người dùng",
  "/sales": "Báo giá",
  "/sales/terms": "Điều khoản thương mại",
  "/sales-manager": "Báo giá",
  "/technical": "Không gian làm việc Kỹ thuật",
  "/technical-manager": "Dashboard Kỹ thuật",
  "/pricing": "Ngân hàng giá và báo giá",
  "/pricing-manager": "Tổng quan phòng Báo giá",
  "/executive": "Tổng quan điều hành",
};

function pageLabelForUser(user: AppSessionUser, pathname: string, activeSection: WorkspaceSection): string {
  if (["SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(user.role) && (pathname === "/sales" || pathname === "/sales-manager")) {
    return activeSection === "rfqs" ? "Lịch sử báo giá" : "Tổng quan Kinh doanh";
  }
  if (user.role === "EXECUTIVE" && pathname === "/executive") {
    if (activeSection === "analytics") return "Phân tích";
    if (activeSection === "rfqs") return "Danh sách báo giá";
    return "Tổng quan điều hành";
  }
  return routeLabels[pathname] ?? "Không gian làm việc";
}

function navigationForUser(user: AppSessionUser): NavItem[] {
  if (user.role === "SYSTEM_ADMIN") {
    return [{ href: "/admin/users", label: "Người dùng", icon: "users" }];
  }
  if (user.departmentCode === "SALES") {
    if (user.role === "SALES_DIRECTOR") {
      return [
        { href: "/sales", section: "overview", label: "Tổng quan", icon: "dashboard" },
        { href: "/sales", section: "rfqs", label: "Tất cả báo giá Kinh doanh", icon: "list" },
        { href: "/sales/terms", label: "Điều khoản thương mại", icon: "settings" },
      ];
    }
    return user.role === "SALES_TEAM_LEAD"
      ? [
        { href: "/sales", section: "rfqs", label: "Lịch sử báo giá", icon: "list" },
        { href: "/sales/terms", label: "Điều khoản thương mại", icon: "settings" },
        { href: "/sales", section: "create", label: "Tạo báo giá", icon: "file" },
      ]
      : [
        { href: "/sales", section: "create", label: "Tạo báo giá", icon: "file" },
        { href: "/sales", section: "rfqs", label: "Báo giá của tôi", icon: "list" },
        { href: "/sales/terms", label: "Điều khoản thương mại", icon: "settings" },
      ];
  }
  if (user.departmentCode === "TECHNICAL") {
    return [
      { href: "/technical", label: "Kỹ thuật", icon: "technical" },
      ...(user.role === "TECH_MANAGER" ? [{ href: "/technical-manager", label: "Tổng quan phòng", icon: "dashboard" as const }] : []),
    ];
  }
  if (user.departmentCode === "PRICING") {
    return [
      { href: "/pricing", label: "Ngân hàng giá và báo giá", icon: "money" },
      ...(user.role === "PRICING_MANAGER" ? [{ href: "/pricing-manager", label: "Tổng quan phòng", icon: "dashboard" as const }] : []),
    ];
  }
  if (user.role === "EXECUTIVE") {
    return [
      { href: "/executive", section: "overview", label: "Tổng quan", icon: "dashboard" },
      { href: "/executive", section: "analytics", label: "Phân tích", icon: "chart" },
      { href: "/executive", section: "rfqs", label: "Danh sách báo giá", icon: "list" },
    ];
  }
  return [];
}

function Brand({ compact = false }: { compact?: boolean }) {
  const [imageFailed, setImageFailed] = useState(false);
  return <Link href="/" aria-label="Trần Đức Homes · Fast Estimation" className={`flex min-w-0 items-center rounded-xl bg-white ${compact ? "h-14 w-full justify-center px-1" : "w-full gap-2 px-2 py-2"}`}>
    {!imageFailed
      ? <img src={TDH_BRAND_IMAGE_URL} alt="TranDuc homes" onError={() => setImageFailed(true)} className={`shrink-0 object-contain transition-[width] duration-200 ${compact ? "h-10 w-16 max-w-full" : "h-10 w-[76px]"}`}/>
      : <span className={`grid shrink-0 place-items-center rounded-lg border border-orange-200 bg-orange-50 font-bold text-orange-800 ${compact ? "h-10 w-14 text-xs" : "h-10 w-[76px] text-sm"}`}>TDH</span>}
    {!compact && <span className="min-w-0 leading-4">
      <span className="block whitespace-nowrap text-xs font-semibold text-slate-800">Trần Đức Homes</span>
      <span className="block whitespace-nowrap text-[11px] font-medium text-slate-500">Fast Estimation</span>
    </span>}
  </Link>;
}

function NavigationLinks({ items, pathname, onNavigate, collapsed = false, activeSection, onSelectSection }: {
  items: NavItem[]; pathname: string; onNavigate: () => void; collapsed?: boolean; activeSection: WorkspaceSection; onSelectSection: (section: WorkspaceSection) => void;
}) {
  return <nav aria-label="Điều hướng chính" className="space-y-1">
    {items.map((item) => {
      const active = pathname === item.href && (item.section ? activeSection === item.section : true);
      const className = `flex h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${active ? "bg-orange-50 text-orange-800" : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"} ${collapsed ? "justify-center px-2" : ""}`;
      const content = <><span aria-hidden="true" className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${active ? "bg-orange-100 text-orange-800" : "bg-slate-100 text-slate-500"}`}><ActionIcon name={item.icon} className="h-4 w-4"/></span>{!collapsed && <span className="truncate">{item.label}</span>}</>;
      return <Link key={item.section ?? item.href} href={item.href} aria-current={active ? "page" : undefined}
        onClick={() => { if (item.section) onSelectSection(item.section); onNavigate(); }}
        title={collapsed ? item.label : undefined} className={className}>{content}</Link>;
    })}
  </nav>;
}

function ProfileAvatar() {
  return <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-full border border-orange-200 bg-orange-50">
    <span className="grid h-7 w-7 place-items-center rounded-full border border-orange-100 bg-white text-orange-700">
      <ActionIcon name="profile" className="h-4 w-4"/>
    </span>
  </span>;
}

export default function AppShell({ user, onLogout, children }: {
  user: AppSessionUser; onLogout: () => void; children: ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<WorkspaceSection>(user.departmentCode === "SALES"
    ? user.role === "SALES_DIRECTOR" ? "overview" : "create"
    : "overview");
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const items = navigationForUser(user);
  const currentLabel = pageLabelForUser(user, pathname, activeSection);
  const roleLabel = roleLabels[user.role] ?? user.role;

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEscapeKey(() => setMobileOpen(false), mobileOpen);
  useEscapeKey(() => setProfileOpen(false), profileOpen);

  useEffect(() => {
    const handleSectionChange = (event: Event) => {
      const section = (event as CustomEvent<ExecutiveSection>).detail;
      if (section === "overview" || section === "analytics" || section === "rfqs") setActiveSection(section);
    };
    window.addEventListener(EXECUTIVE_SECTION_EVENT, handleSectionChange);
    const handleSalesSectionChange = (event: Event) => {
      const section = (event as CustomEvent<SalesSection>).detail;
      if (section === "overview" || section === "create" || section === "rfqs") setActiveSection(section);
    };
    window.addEventListener(SALES_SECTION_EVENT, handleSalesSectionChange);
    return () => {
      window.removeEventListener(EXECUTIVE_SECTION_EVENT, handleSectionChange);
      window.removeEventListener(SALES_SECTION_EVENT, handleSalesSectionChange);
    };
  }, []);

  useEffect(() => {
    if (!profileOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!profileMenuRef.current?.contains(event.target as Node)) setProfileOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [profileOpen]);

  function selectSection(section: WorkspaceSection) {
    setActiveSection(section);
    if (user.departmentCode === "SALES") window.dispatchEvent(new CustomEvent(SALES_SECTION_EVENT, { detail: section }));
    else window.dispatchEvent(new CustomEvent(EXECUTIVE_SECTION_EVENT, { detail: section }));
  }

  return <div className="app-shell min-h-screen bg-slate-50 text-slate-900">
    <aside className={`fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex ${collapsed ? "w-[88px]" : "w-64"}`}>
      <div className="flex min-h-[76px] items-center gap-1 border-b border-slate-100 px-2 py-2">
        <button type="button" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
          title={collapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-400">
          <ActionIcon name={collapsed ? "menuUnfold" : "menuFold"} className="h-5 w-5"/>
        </button>
        <div className="min-w-0 flex-1"><Brand compact={collapsed}/></div>
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-4">
        {!collapsed && <p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Không gian làm việc</p>}
        <NavigationLinks items={items} pathname={pathname} onNavigate={() => undefined} collapsed={collapsed} activeSection={activeSection} onSelectSection={selectSection}/>
      </div>
    </aside>

    <div className={`min-w-0 transition-[margin] duration-200 ${collapsed ? "lg:ml-[88px]" : "lg:ml-64"}`}>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="flex min-h-[76px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" onClick={() => setMobileOpen(true)} aria-label="Mở điều hướng" aria-expanded={mobileOpen} title="Mở điều hướng"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-700 lg:hidden"><ActionIcon name="menu"/></button>
            <div className="lg:hidden"><Brand compact/></div>
            <div className="hidden min-w-0 items-center gap-2 text-sm sm:flex">
              <span className="text-slate-400">Không gian làm việc</span><span className="text-slate-300">/</span>
              <span className="truncate font-semibold text-slate-900">{currentLabel}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div id="notification-center-slot" className="shrink-0" />
            <div className="relative shrink-0" ref={profileMenuRef}>
              <button type="button" aria-label="Mở hồ sơ người dùng" aria-haspopup="menu" aria-expanded={profileOpen} onClick={() => setProfileOpen((open) => !open)} className="rounded-full focus-visible:outline-offset-2">
                <ProfileAvatar/>
              </button>
              {profileOpen && <div role="menu" aria-label="Hồ sơ người dùng" className="absolute right-0 top-full z-[80] mt-2 w-[min(16rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-2">
                <div className="border-b border-slate-100 px-3 py-2">
                  <p className="truncate text-sm font-semibold text-slate-900">{user.fullName || user.username}</p>
                  <p className="mt-0.5 break-words text-xs text-slate-500">{roleLabel}</p>
                </div>
                <Link href="/change-password" role="menuitem" onClick={() => setProfileOpen(false)} className="flex h-10 w-full items-center gap-2 rounded-lg px-3 text-sm text-slate-700 hover:bg-slate-50">
                  <ActionIcon name="lock" className="h-4 w-4"/>Đổi mật khẩu
                </Link>
                <button type="button" role="menuitem" aria-label="Đăng xuất" title="Đăng xuất" onClick={onLogout} className="mt-1 grid h-10 w-full place-items-center rounded-lg text-slate-700 hover:bg-slate-50"><ActionIcon name="logout"/></button>
              </div>}
            </div>
          </div>
        </div>
      </header>
      <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>
    </div>

    {mobileOpen && <div className="fixed inset-0 z-50 lg:hidden" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMobileOpen(false); }}>
      <button type="button" aria-label="Đóng điều hướng" onClick={() => setMobileOpen(false)} className="absolute inset-0 bg-slate-950/30"/>
      <aside aria-label="Điều hướng di động" className="relative flex h-full w-[min(20rem,85vw)] flex-col border-r border-slate-200 bg-white p-4 shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4"><Brand/><button type="button" onClick={() => setMobileOpen(false)} aria-label="Đóng điều hướng" title="Đóng điều hướng" className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-600"><ActionIcon name="close"/></button></div>
        <div className="flex-1 overflow-y-auto py-5"><p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Điều hướng</p><NavigationLinks items={items} pathname={pathname} onNavigate={() => setMobileOpen(false)} activeSection={activeSection} onSelectSection={selectSection}/></div>
      </aside>
    </div>}
    <NotificationCenter/>
  </div>;
}
