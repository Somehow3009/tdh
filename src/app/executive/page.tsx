"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { useCallback, useEffect, useState } from "react";
import { roundPercent } from "../../server/services/mathUtils";
import AnalyticsCharts, { type AnalyticsData } from "../components/AnalyticsCharts";
import ExecutiveRfqDetailModal from "../components/ExecutiveRfqDetailModal";
import RfqHistoryTable from "../components/RfqHistoryTable";
import RoleGate from "../components/RoleGate";
import { EXECUTIVE_SECTION_EVENT, selectExecutiveSection, useLiveRefresh, useRfqDeepLink, type ExecutiveSection } from "../lib/liveRefresh";

type Dashboard = AnalyticsData & {
  kpiSummary: { totalRevenueVnd: number; pipelineForecastVnd: number; recognizedRevenueVnd: number; wonCount: number; lostCount: number; winRatePercent: number; totalRfqs: number; averageGrossMarginPercent: number; averageEbitPercent: number; totalPendingApprovals: number };
  salesRanking: Array<{ userId: string; salesName: string; rfqCount: number; revenueVnd: number; wonRevenueVnd: number }>;
  discountApprovals: Array<{ id: string; rfqCode: string; customerName: string; salesMultiplier: number; proposedPriceVnd: number; areaSqm: number; createdAt: string }>;
  executiveApprovals: Array<{ id: string; rfqCode: string; customerName: string; salesMultiplier: number; proposedPriceVnd: number; areaSqm: number; approvalStatus: string; currentStageDepartment: string | null; createdAt: string }>;
};
const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

function ExecutiveDashboard() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [selectedRfqId, setSelectedRfqId] = useState<string | null>(null);
  const [section, setSection] = useState<ExecutiveSection>("overview");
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
  return <main className="w-full text-slate-900">
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-tdh-700">Tổng Giám đốc</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Bảng điều hành</h1>
        <p className="mt-1 text-sm text-slate-500">Dữ liệu tổng hợp được cập nhật tự động.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => changeSection("analytics")} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Phân tích</button>
        <button onClick={() => void loadDashboard()} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Làm mới</button>
      </div>
    </header>
    {error && <p role="alert" className="mb-5 rounded-xl bg-rose-50 p-4 text-rose-700">{error}</p>}
    {section === "overview" && dashboard && <div className="space-y-5">
      <section aria-label="Chỉ số chính" className="grid gap-3 lg:grid-cols-2">
        <article className="rounded-2xl bg-slate-800 p-5 text-white sm:p-6">
          <p className="text-sm font-medium text-slate-300">Dự báo doanh số</p>
          <p className="mt-3 break-words text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">{money.format(dashboard.kpiSummary.pipelineForecastVnd)} ₫</p>
          <p className="mt-2 text-xs text-slate-300">RFQ đang xử lý hoặc đã duyệt</p>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <p className="text-sm font-medium text-slate-500">Doanh thu thực tế</p>
          <p className="mt-3 break-words text-3xl font-semibold tracking-tight tabular-nums text-slate-900 sm:text-4xl">{money.format(dashboard.kpiSummary.recognizedRevenueVnd)} ₫</p>
          <p className="mt-2 text-xs text-slate-500">{dashboard.kpiSummary.wonCount.toLocaleString("vi-VN")} hợp đồng đã chốt</p>
        </article>
      </section>
      <section aria-label="Chỉ số bổ sung" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-xl border border-slate-200 bg-white p-4" title="Lợi nhuận gộp / giá chào khách">
          <p className="truncate text-xs font-medium text-slate-500">Biên lợi nhuận gộp</p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{roundPercent(dashboard.kpiSummary.averageGrossMarginPercent).toFixed(2)}%</p>
          <p className="mt-1 text-xs text-slate-500">Mục tiêu 35%</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-4" title="Lợi nhuận trước thuế / giá chào khách">
          <p className="truncate text-xs font-medium text-slate-500">EBIT</p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{roundPercent(dashboard.kpiSummary.averageEbitPercent).toFixed(2)}%</p>
          <p className="mt-1 text-xs text-slate-500">Mục tiêu 18%</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-4" title="WON / (WON + LOST)">
          <p className="truncate text-xs font-medium text-slate-500">Tỷ lệ chốt</p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{roundPercent(dashboard.kpiSummary.winRatePercent).toFixed(2)}%</p>
          <p className="mt-1 text-xs text-slate-500">Từ các RFQ đã có kết quả</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="truncate text-xs font-medium text-slate-500">Tổng số RFQ</p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{dashboard.kpiSummary.totalRfqs.toLocaleString("vi-VN")}</p>
          <p className="mt-1 text-xs text-slate-500">Toàn hệ thống</p>
        </article>
      </section>
      <section aria-label="Hồ sơ cần xem" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h2 className="truncate font-semibold text-slate-900">Hồ sơ chờ phê duyệt</h2>
            <p className="mt-1 text-xs text-slate-500">Có thể mở từng hồ sơ để xem thông tin và quyết định.</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-700">{dashboard.executiveApprovals.length}</span>
            <button onClick={() => changeSection("rfqs")} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Tất cả RFQ</button>
          </div>
        </header>
        <div className="divide-y divide-slate-100">
          {dashboard.executiveApprovals.slice(0, 5).map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1">
              <p className="truncate font-mono text-sm font-semibold text-slate-800" title={item.rfqCode}>{item.rfqCode}</p>
              <p className="truncate text-xs text-slate-500" title={`${item.customerName} · ×${item.salesMultiplier.toFixed(2)}`}>{item.customerName} · ×{item.salesMultiplier.toFixed(2)}</p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span className="text-sm font-medium tabular-nums text-slate-700">{money.format(item.proposedPriceVnd * item.areaSqm)} ₫</span>
              <button onClick={() => { setSelectedRfqId(item.id); changeSection("rfqs"); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Mở</button>
            </div>
          </div>)}
          {dashboard.executiveApprovals.length === 0 && <p className="px-4 py-6 text-sm text-slate-500 sm:px-5">Hiện không có hồ sơ cần xem.</p>}
        </div>
      </section>
    </div>}
    {section === "analytics" && dashboard && <div className="space-y-5">
      <div><h2 className="text-lg font-semibold text-slate-900">Phân tích</h2><p className="mt-1 text-sm text-slate-500">Doanh số, kết quả phê duyệt và hiệu quả kinh doanh.</p></div>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-4 sm:px-5"><h2 className="font-semibold">Xếp hạng doanh số</h2></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-4 py-3">Nhân viên</th><th className="px-4 py-3 text-right">RFQ</th><th className="px-4 py-3 text-right">Pipeline</th></tr></thead>
          <tbody>{dashboard.salesRanking.map((item, index) => <tr key={item.userId} className="border-t border-slate-100">
            <td className="max-w-[240px] truncate px-4 py-3" title={item.salesName}><span className="mr-2 text-xs font-semibold text-slate-400">{String(index + 1).padStart(2, "0")}</span>{item.salesName}</td>
            <td className="px-4 py-3 text-right tabular-nums">{item.rfqCount}</td>
            <td className="px-4 py-3 text-right font-medium tabular-nums">{money.format(item.revenueVnd)} ₫</td>
          </tr>)}{!dashboard.salesRanking.length && <tr><td colSpan={3} className="px-4 py-8 text-center text-slate-500">Chưa có dữ liệu.</td></tr>}</tbody>
        </table></div>
      </div>
      <AnalyticsCharts data={dashboard} />
    </div>}
    {section === "rfqs" && <div className="space-y-4">
      <div><h2 className="text-lg font-semibold text-slate-900">Danh sách RFQ</h2><p className="mt-1 text-sm text-slate-500">Tìm hồ sơ hoặc lọc theo trạng thái khi cần.</p></div>
      <RfqHistoryTable onDetail={setSelectedRfqId} detailLabel="Mở"/>
    </div>}
    {selectedRfqId !== null && <ExecutiveRfqDetailModal quotationId={selectedRfqId} onClose={() => setSelectedRfqId(null)} />}
  </main>;
}

export default function ExecutivePage() {
  return <RoleGate allowed={["EXECUTIVE"]}><ExecutiveDashboard /></RoleGate>;
}
