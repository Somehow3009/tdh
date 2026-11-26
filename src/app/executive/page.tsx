"use client";

import { useCallback, useEffect, useState } from "react";
import { roundPercent } from "../../server/services/mathUtils";
import AnalyticsCharts, { type AnalyticsData } from "../components/AnalyticsCharts";
import ExecutiveRfqDetailModal from "../components/ExecutiveRfqDetailModal";
import RfqHistoryTable from "../components/RfqHistoryTable";
import RoleGate from "../components/RoleGate";
import { useLiveRefresh, useRfqDeepLink } from "../lib/liveRefresh";

type Dashboard = AnalyticsData & {
  kpiSummary: { totalRevenueVnd: number; pipelineForecastVnd: number; recognizedRevenueVnd: number; wonCount: number; lostCount: number; winRatePercent: number; totalRfqs: number; averageGrossMarginPercent: number; averageEbitPercent: number; totalPendingApprovals: number; slaDelayedCount: number; slaOnTimeRatePercent: number };
  salesRanking: Array<{ userId: number; salesName: string; rfqCount: number; revenueVnd: number; wonRevenueVnd: number }>;
  discountApprovals: Array<{ id: number; rfqCode: string; customerName: string; salesMultiplier: number; proposedPriceVnd: number; areaSqm: number; createdAt: string }>;
};
const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

function ExecutiveDashboard() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [selectedRfqId, setSelectedRfqId] = useState<number | null>(null);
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
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không tải được dashboard"); }
  }, []);
  useEffect(() => { void loadDashboard(); }, [loadDashboard]);
  useLiveRefresh(loadDashboard);
  const cardData = dashboard ? [
    { label: "Pipeline dự báo", value: `${money.format(dashboard.kpiSummary.pipelineForecastVnd)} ₫`, meta: "RFQ đã duyệt và đang chờ", icon: "↗", tone: "blue" },
    { label: "Doanh thu thực tế · WON", value: `${money.format(dashboard.kpiSummary.recognizedRevenueVnd)} ₫`, meta: `${dashboard.kpiSummary.wonCount} hợp đồng`, icon: "🏆", tone: "emerald" },
    { label: "Tỷ lệ chốt deal", value: `${roundPercent(dashboard.kpiSummary.winRatePercent).toFixed(2)}%`, meta: "WON / (WON + LOST)", icon: "✓", tone: "emerald" },
    { label: "Gross Margin (Lợi nhuận gộp / Giá chào khách)", value: `${roundPercent(dashboard.kpiSummary.averageGrossMarginPercent).toFixed(2)}%`, meta: "Mục tiêu 35% trên giá chào khách", icon: "◉", tone: "emerald" },
    { label: "EBIT (Lợi nhuận trước thuế / Giá chào khách)", value: `${roundPercent(dashboard.kpiSummary.averageEbitPercent).toFixed(2)}%`, meta: "Mục tiêu 18% trên giá chào khách", icon: "⌁", tone: "violet" },
    { label: "Tỷ lệ RFQ đúng hạn SLA / Tổng RFQ", value: `${roundPercent(dashboard.kpiSummary.slaOnTimeRatePercent).toFixed(2)}%`, meta: `${dashboard.kpiSummary.slaDelayedCount.toLocaleString("vi-VN")} RFQ trễ hạn`, icon: "◷", tone: "amber" },
  ] : [];
  const toneStyles: Record<string, string> = { blue: "border-blue-200 bg-blue-50 text-blue-800", emerald: "border-emerald-200 bg-emerald-50 text-emerald-800", violet: "border-violet-200 bg-violet-50 text-violet-800", amber: "border-amber-200 bg-amber-50 text-amber-800" };
  return <main className="min-h-screen bg-[#f5f7fb] px-4 py-8 text-slate-900 sm:px-8"><div className="mx-auto max-w-[1500px]">
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-700">TD Shieldwood · Executive Intelligence</p><h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Bảng điều hành báo giá</h1><p className="mt-2 text-sm text-slate-500">Pipeline, biên lợi nhuận, hiệu quả SLA và các RFQ cần xử lý.</p></div><button onClick={() => loadDashboard()} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50">Đồng bộ tự động mỗi 4 giây <span className="ml-1 inline-block h-2 w-2 rounded-full bg-emerald-500" /></button></header>
    {error && <p role="alert" className="mb-5 rounded-xl bg-rose-50 p-4 text-rose-700">{error}</p>}
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cardData.length ? cardData.map((card) => <article key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between gap-3"><p className="text-xs font-normal text-slate-500">{card.label}</p><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-sm ${toneStyles[card.tone]}`}>{card.icon}</span></div><p className={`mt-3 inline-flex max-w-full rounded-lg border px-3 py-1.5 text-xl font-semibold tracking-tight ${toneStyles[card.tone]}`}>{card.value}</p><p className="mt-1 text-xs font-normal text-slate-500">{card.meta}</p></article>) : Array.from({ length: 4 }, (_, index) => <div key={index} className="h-32 animate-pulse rounded-2xl bg-white" />)}</section>
    <nav aria-label="Executive dashboard sections" className="my-5 flex flex-wrap gap-2">{([["overview", "Tổng quan"], ["analytics", "Phân tích & phê duyệt"], ["rfqs", "Danh sách RFQ"]] as const).map(([key, label]) => <button key={key} onClick={() => setSection(key)} aria-pressed={section === key} className={`rounded-lg px-4 py-2 text-sm font-semibold ${section === key ? "bg-slate-900 text-white" : "border bg-white text-slate-700 hover:bg-slate-50"}`}>{label}</button>)}</nav>
    {section === "overview" && dashboard && <section className="grid gap-3 sm:grid-cols-3"><article className="rounded-xl border bg-white p-4"><p className="text-xs text-slate-500">RFQ đang chờ phê duyệt</p><p className="mt-1 text-xl font-semibold">{dashboard.kpiSummary.totalPendingApprovals.toLocaleString("vi-VN")}</p></article><article className="rounded-xl border bg-white p-4"><p className="text-xs text-slate-500">RFQ quá hạn SLA</p><p className="mt-1 text-xl font-semibold">{dashboard.kpiSummary.slaDelayedCount.toLocaleString("vi-VN")}</p></article><article className="rounded-xl border bg-white p-4"><p className="text-xs text-slate-500">RFQ đúng hạn / Tổng RFQ</p><p className="mt-1 text-xl font-semibold">{roundPercent(dashboard.kpiSummary.slaOnTimeRatePercent).toFixed(2)}%</p></article></section>}
    {section === "analytics" && dashboard && <section className="mt-5 grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b px-5 py-4"><p className="text-xs font-semibold uppercase tracking-widest text-blue-700">Sales performance</p><h2 className="mt-1 font-semibold">Xếp hạng doanh số báo giá</h2></div><div className="overflow-x-auto"><table className="w-full min-w-[500px] text-sm"><thead className="bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-5 py-3">Nhân viên Sales</th><th className="px-5 py-3 text-right">RFQ</th><th className="px-5 py-3 text-right">Pipeline</th></tr></thead><tbody>{dashboard.salesRanking.map((item, index) => <tr key={item.userId} className="border-t"><td className="px-5 py-3"><span className="mr-3 text-xs font-bold text-slate-400">{String(index + 1).padStart(2, "0")}</span>{item.salesName}</td><td className="px-5 py-3 text-right">{item.rfqCount}</td><td className="px-5 py-3 text-right font-medium">{money.format(item.revenueVnd)} ₫</td></tr>)}{!dashboard.salesRanking.length && <tr><td colSpan={3} className="px-5 py-8 text-center text-slate-500">Chưa có dữ liệu Sales.</td></tr>}</tbody></table></div></div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b px-5 py-4"><p className="text-xs font-semibold uppercase tracking-widest text-amber-700">Approval queue</p><h2 className="mt-1 font-semibold">Chiết khấu chờ duyệt · {dashboard.discountApprovals.length}</h2></div><div className="divide-y">{dashboard.discountApprovals.map((item) => <button key={item.id} onClick={() => setSelectedRfqId(item.id)} className="flex w-full items-center justify-between gap-4 px-5 py-3 text-left hover:bg-amber-50"><span><span className="block font-mono text-sm font-semibold text-blue-800">{item.rfqCode}</span><span className="text-xs text-slate-500">{item.customerName}</span></span><span className="text-right"><span className="block font-semibold text-amber-700">×{item.salesMultiplier.toFixed(2)}</span><span className="text-xs text-slate-500">{money.format(item.proposedPriceVnd * item.areaSqm)} ₫</span></span></button>)}{!dashboard.discountApprovals.length && <p className="px-5 py-8 text-center text-sm text-slate-500">Không có yêu cầu chiết khấu chờ duyệt.</p>}</div></div>
    </section>}
    {section === "analytics" && dashboard && <div className="mt-5"><AnalyticsCharts data={dashboard} /></div>}
    {section === "rfqs" && <><nav aria-label="Lọc trạng thái RFQ" className="mb-3 flex flex-wrap gap-2">{([["", "Tất cả"], ["PENDING", "Đang xử lý"], ["APPROVED", "Đã duyệt"], ["WON", "Đã chốt"], ["LOST", "Thua thầu"]] as const).map(([status, label]) => <button key={status || "ALL"} onClick={() => setRfqStatus(status)} aria-pressed={rfqStatus === status} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${rfqStatus === status ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600"}`}>{label}</button>)}</nav><RfqHistoryTable approvalStatusOverride={rfqStatus} onDetail={setSelectedRfqId} detailLabel="360° chi tiết" /></>}
    {selectedRfqId !== null && <ExecutiveRfqDetailModal quotationId={selectedRfqId} onClose={() => setSelectedRfqId(null)} />}
  </div></main>;
}

export default function ExecutivePage() {
  return <RoleGate allowed={["EXECUTIVE"]}><ExecutiveDashboard /></RoleGate>;
}
