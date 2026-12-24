"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { useCallback, useEffect, useRef, useState } from "react";
import { roundPercent } from "../../server/services/mathUtils";
import AnalyticsCharts, { type AnalyticsData } from "../components/AnalyticsCharts";
import ActionIcon from "../components/ActionIcon";
import ExecutiveRfqDetailModal from "../components/ExecutiveRfqDetailModal";
import HelpTooltip from "../components/HelpTooltip";
import MoneyDisclosure from "../components/MoneyDisclosure";
import RfqHistoryTable from "../components/RfqHistoryTable";
import RoleGate from "../components/RoleGate";
import { EXECUTIVE_SECTION_EVENT, selectExecutiveSection, useLiveRefresh, useRfqDeepLink, type ExecutiveSection } from "../lib/liveRefresh";
import { formatBusinessMultiplier, getMultiplierNote } from "../lib/salesMultiplier";

type Dashboard = AnalyticsData & {
  kpiSummary: { totalRevenueVnd: number; pipelineForecastVnd: number; recognizedRevenueVnd: number; wonCount: number; lostCount: number; winRatePercent: number; totalRfqs: number; averageGrossMarginPercent: number; averageEbitPercent: number; totalPendingApprovals: number };
  salesRanking: Array<{ userId: string; salesName: string; rfqCount: number; revenueVnd: number; wonRevenueVnd: number }>;
  discountApprovals: Array<{ id: string; rfqCode: string; customerName: string; salesMultiplier: number; proposedPriceVnd: number; areaSqm: number; createdAt: string }>;
  executiveApprovals: Array<{ id: string; rfqCode: string; customerName: string; salesMultiplier: number; proposedPriceVnd: number; areaSqm: number; approvalStatus: string; currentStageDepartment: string | null; createdAt: string }>;
};
function ExecutiveDashboard() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [selectedRfqId, setSelectedRfqId] = useState<string | null>(null);
  const [section, setSection] = useState<ExecutiveSection>("overview");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const requestInFlight = useRef(false);
  function changeSection(next: ExecutiveSection) {
    setSection(next);
    selectExecutiveSection(next);
  }
  useRfqDeepLink((id) => { setSelectedRfqId(id); changeSection("rfqs"); });
  useEffect(() => {
    const handleSectionChange = (event: Event) => {
      const next = (event as CustomEvent<ExecutiveSection>).detail;
      if (next === "overview" || next === "analytics" || next === "rfqs") setSection(next);
    };
    window.addEventListener(EXECUTIVE_SECTION_EVENT, handleSectionChange);
    return () => window.removeEventListener(EXECUTIVE_SECTION_EVENT, handleSectionChange);
  }, []);
  const loadDashboard = useCallback(async (manual = false) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    if (manual) setRefreshing(true);
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    try {
      const response = await fetch("/api/v1/analytics/dashboard-summary", { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không tải được analytics");
      setDashboard(body as Dashboard); setError(""); setLastUpdated(new Date());
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không tải được tổng quan")); }
    finally { setLoading(false); setRefreshing(false); requestInFlight.current = false; }
  }, []);
  useEffect(() => { void loadDashboard(); }, [loadDashboard]);
  useLiveRefresh(loadDashboard);
  return <main className="w-full text-slate-900">
    {section !== "rfqs" && <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">{section === "analytics" ? "Phân tích" : "Tổng quan"}</h1>
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-slate-400" aria-live="polite">
          {refreshing ? "Đang cập nhật…" : lastUpdated ? `Cập nhật lúc ${lastUpdated.toLocaleTimeString("vi-VN")}` : ""}
        </span>
        <button type="button" aria-label="Làm mới dữ liệu điều hành" title="Làm mới dữ liệu điều hành" disabled={loading || refreshing}
          onClick={() => void loadDashboard(true)}
          className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          <ActionIcon name="refresh" className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}/>
        </button>
      </div>
    </header>}
    {error && <p role="alert" className="mb-5 rounded-xl bg-rose-50 p-4 text-rose-700">{error}</p>}
    {loading && !dashboard && <div role="status" className="flex min-h-44 items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-600"><ActionIcon name="refresh" className="h-5 w-5 animate-spin"/>Đang tải dữ liệu điều hành…</div>}
    {section === "overview" && dashboard && <div className="space-y-5">
      <section aria-label="Chỉ số chính" className="grid gap-3 lg:grid-cols-2">
        <article className="rounded-2xl bg-slate-800 p-5 text-white sm:p-6">
          <p className="flex items-center gap-1 text-sm font-medium text-slate-300">Dự báo doanh số<HelpTooltip text="Tổng giá trị báo giá đang xử lý hoặc đã duyệt; chưa phải doanh thu đã chốt."/></p>
          <MoneyDisclosure value={dashboard.kpiSummary.pipelineForecastVnd} className="mt-3 break-words text-3xl font-semibold tracking-tight sm:text-4xl [&_button]:text-white [&_div]:text-slate-200"/>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <p className="flex items-center gap-1 text-sm font-medium text-slate-500">Doanh thu thực tế<HelpTooltip text="Giá trị từ các báo giá đã có kết quả WIN."/></p>
          <MoneyDisclosure value={dashboard.kpiSummary.recognizedRevenueVnd} className="mt-3 break-words text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl"/>
          <p className="mt-2 text-xs text-slate-500">{dashboard.kpiSummary.wonCount.toLocaleString("vi-VN")} hợp đồng đã chốt</p>
        </article>
      </section>
      <section aria-label="Chỉ số bổ sung" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1 truncate text-xs font-medium text-slate-500">Biên lợi nhuận gộp<HelpTooltip text="Lợi nhuận gộp so với giá chào khách."/></p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{roundPercent(dashboard.kpiSummary.averageGrossMarginPercent).toFixed(2)}%</p>
          <p className="mt-1 text-xs text-slate-500">Mục tiêu 35%</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1 truncate text-xs font-medium text-slate-500">Lợi nhuận trước thuế<HelpTooltip text="EBIT so với giá chào khách."/></p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{roundPercent(dashboard.kpiSummary.averageEbitPercent).toFixed(2)}%</p>
          <p className="mt-1 text-xs text-slate-500">Mục tiêu 18%</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1 truncate text-xs font-medium text-slate-500">Tỷ lệ chốt<HelpTooltip text="Số báo giá WIN chia cho tổng WIN và LOST."/></p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{roundPercent(dashboard.kpiSummary.winRatePercent).toFixed(2)}%</p>
          <p className="mt-1 text-xs text-slate-500">Từ các báo giá đã có kết quả</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="truncate text-xs font-medium text-slate-500">Tổng số báo giá</p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{dashboard.kpiSummary.totalRfqs.toLocaleString("vi-VN")}</p>
          <p className="mt-1 text-xs text-slate-500">Toàn hệ thống</p>
        </article>
      </section>
      <section aria-label="Hồ sơ cần xem" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 truncate font-semibold text-slate-900">Báo giá chờ phê duyệt<HelpTooltip text="Mở từng báo giá để xem lý do cần duyệt, thông tin giá và quyết định."/></h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-700">{dashboard.executiveApprovals.length}</span>
            <button type="button" aria-label="Xem danh sách báo giá" title="Xem danh sách báo giá" onClick={() => changeSection("rfqs")} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"><ActionIcon name="list"/></button>
          </div>
        </header>
        <div className="divide-y divide-slate-100">
          {dashboard.executiveApprovals.slice(0, 5).map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1">
              <p className="truncate font-mono text-sm font-semibold text-slate-800" title={item.rfqCode}>{item.rfqCode}</p>
              <p className="truncate text-xs text-slate-500" title={`${item.customerName} · Hệ số kinh doanh ${formatBusinessMultiplier(item.salesMultiplier)} · ${getMultiplierNote(item.salesMultiplier).label}`}>{item.customerName} · Hệ số {formatBusinessMultiplier(item.salesMultiplier)} · {getMultiplierNote(item.salesMultiplier).label}</p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <MoneyDisclosure value={item.proposedPriceVnd * item.areaSqm} className="text-sm font-medium text-slate-700"/>
              <button type="button" aria-label={`Mở báo giá ${item.rfqCode}`} title="Mở báo giá" onClick={() => { setSelectedRfqId(item.id); changeSection("rfqs"); }} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"><ActionIcon name="eye"/></button>
            </div>
          </div>)}
          {dashboard.executiveApprovals.length === 0 && <p className="px-4 py-6 text-sm text-slate-500 sm:px-5">Hiện không có báo giá cần xem.</p>}
        </div>
      </section>
    </div>}
    {section === "analytics" && dashboard && <div className="space-y-4">
      <AnalyticsCharts data={dashboard} />
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-4 sm:px-5"><h2 className="font-semibold">Xếp hạng doanh số</h2></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-4 py-3">Nhân viên</th><th className="px-4 py-3 text-right">Báo giá</th><th className="px-4 py-3 text-right">Đang xử lý</th></tr></thead>
          <tbody>{dashboard.salesRanking.map((item, index) => <tr key={item.userId} className="border-t border-slate-100">
            <td className="max-w-[240px] truncate px-4 py-3" title={item.salesName}><span className="mr-2 text-xs font-semibold text-slate-400">{String(index + 1).padStart(2, "0")}</span>{item.salesName}</td>
            <td className="px-4 py-3 text-right tabular-nums">{item.rfqCount}</td>
            <td className="px-4 py-3 text-right font-medium"><MoneyDisclosure value={item.revenueVnd}/></td>
          </tr>)}{!dashboard.salesRanking.length && <tr><td colSpan={3} className="px-4 py-8 text-center text-slate-500">Chưa có dữ liệu.</td></tr>}</tbody>
        </table></div>
      </div>
    </div>}
    {section === "rfqs" && <div>
      <RfqHistoryTable onDetail={setSelectedRfqId} detailLabel="Mở" headerTitle="Danh sách báo giá" onAnalyze={() => changeSection("analytics")} compactFilters/>
    </div>}
    {selectedRfqId !== null && <ExecutiveRfqDetailModal quotationId={selectedRfqId} onClose={() => setSelectedRfqId(null)} />}
  </main>;
}

export default function ExecutivePage() {
  return <RoleGate allowed={["EXECUTIVE"]}><ExecutiveDashboard /></RoleGate>;
}
