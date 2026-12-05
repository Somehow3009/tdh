"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { useCallback, useEffect, useState } from "react";
import { roundPercent } from "../../server/services/mathUtils";
import AnalyticsCharts, { type AnalyticsData } from "../components/AnalyticsCharts";
import ExecutiveRfqDetailModal from "../components/ExecutiveRfqDetailModal";
import RfqHistoryTable from "../components/RfqHistoryTable";
import RoleGate from "../components/RoleGate";
import { useLiveRefresh, useRfqDeepLink } from "../lib/liveRefresh";

type Dashboard = AnalyticsData & {
  kpiSummary: { totalRevenueVnd: number; pipelineForecastVnd: number; recognizedRevenueVnd: number; wonCount: number; lostCount: number; winRatePercent: number; totalRfqs: number; averageGrossMarginPercent: number; averageEbitPercent: number; totalPendingApprovals: number; slaDelayedCount: number; slaOnTimeRatePercent: number };
  salesRanking: Array<{ userId: string; salesName: string; rfqCount: number; revenueVnd: number; wonRevenueVnd: number }>;
  discountApprovals: Array<{ id: string; rfqCode: string; customerName: string; salesMultiplier: number; proposedPriceVnd: number; areaSqm: number; createdAt: string }>;
  executiveApprovals: Array<{ id: string; rfqCode: string; customerName: string; salesMultiplier: number; proposedPriceVnd: number; areaSqm: number; approvalStatus: string; currentStageDepartment: string | null; createdAt: string }>;
};
const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

function ExecutiveDashboard() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [selectedRfqId, setSelectedRfqId] = useState<string | null>(null);
  useRfqDeepLink((id) => { setSelectedRfqId(id); setSection("rfqs"); });
  const [section, setSection] = useState<"overview" | "analytics" | "rfqs">("overview");
  const [rfqStatus, setRfqStatus] = useState("");
  const loadDashboard = useCallback(async () => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    try {
      const response = await fetch("/api/v1/analytics/dashboard-summary", { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không tải được analytics");
      setDashboard(body as Dashboard); setError("");
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không tải được dashboard")); }
  }, []);
  useEffect(() => { void loadDashboard(); }, [loadDashboard]);
  useLiveRefresh(loadDashboard);
  const cardData = dashboard ? [
    { label: "Dự báo doanh số", value: `${money.format(dashboard.kpiSummary.pipelineForecastVnd)} ₫`, meta: "RFQ đã duyệt và đang chờ", icon: "↗", tone: "blue" },
    { label: "Doanh thu thực tế · WON", value: `${money.format(dashboard.kpiSummary.recognizedRevenueVnd)} ₫`, meta: `${dashboard.kpiSummary.wonCount} hợp đồng`, icon: "🏆", tone: "emerald" },
    { label: "Tỷ lệ chốt deal", value: `${roundPercent(dashboard.kpiSummary.winRatePercent).toFixed(2)}%`, meta: "WON / (WON + LOST)", icon: "✓", tone: "emerald" },
    { label: "Biên lợi nhuận gộp / Giá chào khách", value: `${roundPercent(dashboard.kpiSummary.averageGrossMarginPercent).toFixed(2)}%`, meta: "Mục tiêu 35% trên giá chào khách", icon: "◉", tone: "emerald" },
    { label: "EBIT (Lợi nhuận trước thuế / Giá chào khách)", value: `${roundPercent(dashboard.kpiSummary.averageEbitPercent).toFixed(2)}%`, meta: "Mục tiêu 18% trên giá chào khách", icon: "⌁", tone: "violet" },
    { label: "Tỷ lệ RFQ đúng hạn SLA / Tổng RFQ", value: `${roundPercent(dashboard.kpiSummary.slaOnTimeRatePercent).toFixed(2)}%`, meta: `${dashboard.kpiSummary.slaDelayedCount.toLocaleString("vi-VN")} RFQ trễ hạn`, icon: "◷", tone: "amber" },
  ] : [];
  const toneStyles: Record<string, string> = { blue: "border-blue-200 bg-blue-50 text-blue-800", emerald: "border-emerald-200 bg-emerald-50 text-emerald-800", violet: "border-violet-200 bg-violet-50 text-violet-800", amber: "border-amber-200 bg-amber-50 text-amber-800" };
  return <main className="min-h-screen bg-[#f5f7fb] px-4 py-8 text-slate-900 sm:px-8"><div className="mx-auto max-w-[1500px]">
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.2em] text-tdh-700">TD Shieldwood · Phân tích điều hành</p><h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Bảng điều hành báo giá</h1><p className="mt-2 text-sm text-slate-500">Dự báo doanh số, biên lợi nhuận, thời hạn xử lý và các RFQ cần duyệt.</p></div><button onClick={() => loadDashboard()} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50">Tự đồng bộ mỗi 4 giây <span className="ml-1 inline-block h-2 w-2 rounded-full bg-emerald-500" /></button></header>
    {error && <p role="alert" className="mb-5 rounded-xl bg-rose-50 p-4 text-rose-700">{error}</p>}
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cardData.length ? cardData.map((card) => <article key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between gap-3"><p className="text-xs font-normal text-slate-500">{card.label}</p><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-sm ${toneStyles[card.tone]}`}>{card.icon}</span></div><p className={`mt-3 inline-flex max-w-full rounded-lg border px-3 py-1.5 text-xl font-semibold tracking-tight ${toneStyles[card.tone]}`}>{card.value}</p><p className="mt-1 text-xs font-normal text-slate-500">{card.meta}</p></article>) : Array.from({ length: 4 }, (_, index) => <div key={index} className="h-32 animate-pulse rounded-2xl bg-white" />)}</section>
    <nav aria-label="Điều hướng bảng điều hành" className="my-5 flex flex-nowrap gap-2 overflow-x-auto whitespace-nowrap">{([["overview", "Tổng quan"], ["analytics", "Phân tích & phê duyệt"], ["rfqs", "Danh sách RFQ"]] as const).map(([key, label]) => <button key={key} onClick={() => setSection(key)} aria-pressed={section === key} className={`shrink-0 rounded-lg px-4 py-2 text-sm font-semibold ${section === key ? "bg-slate-900 text-white" : "border bg-white text-slate-700 hover:bg-slate-50"}`}>{label}</button>)}</nav>
    {section === "overview" && dashboard && <section className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <article className="rounded-xl border bg-white p-4"><p className="text-xs text-slate-500">{"RFQ đang chờ phê duyệt"}</p><p className="mt-1 text-xl font-semibold">{dashboard.executiveApprovals.length.toLocaleString("vi-VN")}</p></article>
        <article className="rounded-xl border bg-white p-4"><p className="text-xs text-slate-500">{"RFQ quá hạn SLA"}</p><p className="mt-1 text-xl font-semibold">{dashboard.kpiSummary.slaDelayedCount.toLocaleString("vi-VN")}</p></article>
        <article className="rounded-xl border bg-white p-4"><p className="text-xs text-slate-500">{"RFQ đúng hạn / Tổng RFQ"}</p><p className="mt-1 text-xl font-semibold">{roundPercent(dashboard.kpiSummary.slaOnTimeRatePercent).toFixed(2)}%</p></article>
      </div>
      <details className="rounded-2xl border bg-white shadow-sm">
        <summary className="cursor-pointer px-5 py-4 font-semibold">Hồ sơ chờ Ban Điều hành duyệt <span className="ml-1 text-sm font-normal text-slate-500">({dashboard.executiveApprovals.length})</span></summary>
        <div className="divide-y border-t">{dashboard.executiveApprovals.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"><div><p className="font-mono text-sm font-semibold text-blue-800">{item.rfqCode}</p><p className="text-xs text-slate-500">{item.customerName} · ×{item.salesMultiplier.toFixed(2)} · {item.approvalStatus === "PENDING_PRICING_AND_EXEC" ? "Chờ duyệt phối hợp" : "Chờ Ban Điều hành duyệt"}</p></div><div className="flex items-center gap-2"><span className="mr-2 text-sm font-medium">{money.format(item.proposedPriceVnd * item.areaSqm)} ₫</span><button onClick={() => { setSelectedRfqId(item.id); setSection("rfqs"); }} className="rounded-md border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">Mở hồ sơ</button></div></div>)}{!dashboard.executiveApprovals.length && <p className="p-5 text-center text-sm text-slate-500">Không có hồ sơ chờ duyệt.</p>}</div>
      </details>
    </section>}
    {section === "analytics" && dashboard && <section className="mt-5 grid gap-5">
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b px-5 py-4"><p className="text-xs font-semibold uppercase tracking-widest text-tdh-700">Sales performance</p><h2 className="mt-1 font-semibold">Xếp hạng doanh số báo giá</h2></div><div className="overflow-x-auto"><table className="w-full min-w-[500px] text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-5 py-3">Nhân viên Sales</th><th className="px-5 py-3 text-right">RFQ</th><th className="px-5 py-3 text-right">Pipeline</th></tr></thead><tbody>{dashboard.salesRanking.map((item, index) => <tr key={item.userId} className="border-t"><td className="px-5 py-3"><span className="mr-3 text-xs font-bold text-slate-400">{String(index + 1).padStart(2, "0")}</span>{item.salesName}</td><td className="px-5 py-3 text-right">{item.rfqCount}</td><td className="px-5 py-3 text-right font-medium">{money.format(item.revenueVnd)} ₫</td></tr>)}{!dashboard.salesRanking.length && <tr><td colSpan={3} className="px-5 py-8 text-center text-slate-500">Chưa có dữ liệu Sales.</td></tr>}</tbody></table></div></div>
    </section>}
    {section === "analytics" && dashboard && <div className="mt-5"><AnalyticsCharts data={dashboard} /></div>}
    {section === "rfqs" && <><nav aria-label="Lọc trạng thái RFQ" className="mb-3 flex flex-nowrap gap-2 overflow-x-auto whitespace-nowrap">{([["", "Tất cả"], ["PENDING", "Đang xử lý"], ["APPROVED", "Đã duyệt"], ["WON", "Đã chốt"], ["LOST", "Thua thầu"]] as const).map(([status, label]) => <button key={status || "ALL"} onClick={() => setRfqStatus(status)} aria-pressed={rfqStatus === status} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${rfqStatus === status ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600"}`}>{label}</button>)}</nav><RfqHistoryTable approvalStatusOverride={rfqStatus} onDetail={setSelectedRfqId} detailLabel="Chi tiết" /></>}
    {selectedRfqId !== null && <ExecutiveRfqDetailModal quotationId={selectedRfqId} onClose={() => setSelectedRfqId(null)} />}
  </div></main>;
}

export default function ExecutivePage() {
  return <RoleGate allowed={["EXECUTIVE"]}><ExecutiveDashboard /></RoleGate>;
}
