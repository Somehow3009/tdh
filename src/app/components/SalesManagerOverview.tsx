"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";
import { useCallback, useEffect, useRef, useState } from "react";
import ActionIcon from "./ActionIcon";
import HelpTooltip from "./HelpTooltip";
import MoneyDisclosure from "./MoneyDisclosure";
import { roundPercent } from "../../server/services/mathUtils";
import { useLiveRefresh } from "../lib/liveRefresh";
import AnalyticsCharts, { type AnalyticsData } from "./AnalyticsCharts";
import { formatBusinessMultiplier, getMultiplierNote } from "../lib/salesMultiplier";

type Summary = AnalyticsData & {
  kpiSummary: { totalRfqs: number };
  salesRanking: Array<{ userId: string; salesName: string; rfqCount: number; revenueVnd: number; wonRevenueVnd: number }>;
  salesMetrics: { pipelineForecastVnd: number; recognizedRevenueVnd: number; wonCount: number; lostCount: number; winRatePercent: number };
  discountApprovals: Array<{ id: string; rfqCode: string; customerName: string; salesMultiplier: number; proposedPriceVnd: number; areaSqm: number }>;
};

export default function SalesManagerOverview({ onOpenApproval }: { onOpenApproval: (id: string) => void }) {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const requestInFlight = useRef(false);
  const hasLoadedRef = useRef(false);

  const refresh = useCallback(async (manual = false) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    if (!hasLoadedRef.current) setInitialLoading(true);
    if (manual) setRefreshing(true);
    try {
      const response = await fetch("/api/v1/analytics/dashboard-summary", {
        headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không tải được số liệu quản lý");
      setData(body as Summary);
      setError("");
      setLastUpdated(new Date());
      hasLoadedRef.current = true;
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không tải được số liệu quản lý"));
    } finally {
      setInitialLoading(false);
      setRefreshing(false);
      requestInFlight.current = false;
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  const refreshSafely = useCallback(() => refresh(), [refresh]);
  useLiveRefresh(refreshSafely);
  const salesMetrics = data?.salesMetrics;

  return <section className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">Tổng quan</h1>
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-slate-400" aria-live="polite">
          {refreshing ? "Đang cập nhật…" : lastUpdated ? `Cập nhật lúc ${lastUpdated.toLocaleTimeString("vi-VN")}` : ""}
        </span>
        <button type="button" aria-label="Làm mới số liệu" title="Làm mới số liệu" disabled={refreshing}
          onClick={() => void refresh(true)}
          className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          <ActionIcon name="refresh" className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}/>
        </button>
      </div>
    </header>

    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

    {initialLoading && !data ? <div role="status" className="flex min-h-44 items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-600">
      <ActionIcon name="refresh" className="h-5 w-5 animate-spin"/><span>Đang tải số liệu Kinh doanh…</span>
    </div> : data && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1 truncate text-xs text-slate-500">Giá trị đang xử lý<HelpTooltip text="Tổng giá trị báo giá đang xử lý hoặc đã duyệt; chưa đồng nghĩa với doanh thu đã chốt."/></p>
          <MoneyDisclosure value={salesMetrics?.pipelineForecastVnd ?? 0} className="mt-1 text-xl font-semibold text-slate-900"/>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1 truncate text-xs text-slate-500">Doanh thu đã chốt<HelpTooltip text="Giá trị báo giá đã có kết quả WIN."/></p>
          <MoneyDisclosure value={salesMetrics?.recognizedRevenueVnd ?? 0} className="mt-1 text-xl font-semibold text-slate-900"/>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1 truncate text-xs text-slate-500">Tỷ lệ chốt<HelpTooltip text="Số báo giá WIN chia cho tổng WIN và LOST."/></p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{roundPercent(salesMetrics?.winRatePercent ?? 0).toFixed(2)}%</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1 truncate text-xs text-slate-500">Tổng số báo giá<HelpTooltip text="Số báo giá được tính trong phạm vi dữ liệu của Sales."/></p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{(data?.kpiSummary.totalRfqs ?? 0).toLocaleString("vi-VN")}</p>
        </article>
      </div>

      <AnalyticsCharts data={data}/>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div>
            <h3 className="flex items-center gap-2 font-semibold text-slate-900">Báo giá chờ duyệt<HelpTooltip text="Mở từng báo giá để xem lý do, kiểm tra hệ số kinh doanh và phê duyệt hoặc yêu cầu chỉnh sửa."/></h3>
          </div>
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs tabular-nums text-amber-800">{data?.discountApprovals.length ?? 0}</span>
        </header>
        <div className="divide-y border-t border-slate-100">
          {data?.discountApprovals.map((quote) => <div key={quote.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="font-mono text-sm font-semibold text-slate-800">{quote.rfqCode}</p>
              <p className="truncate text-xs text-slate-500">{quote.customerName} · Hệ số {formatBusinessMultiplier(quote.salesMultiplier)} · {getMultiplierNote(quote.salesMultiplier).label}</p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <MoneyDisclosure value={quote.proposedPriceVnd * quote.areaSqm} className="text-sm font-medium"/>
              <button type="button" aria-label={`Mở báo giá ${quote.rfqCode}`} title="Mở báo giá" onClick={() => onOpenApproval(quote.id)}
                className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50">
                <ActionIcon name="eye" className="h-4 w-4"/>
              </button>
            </div>
          </div>)}
          {data && !data.discountApprovals.length && <p className="px-4 py-5 text-sm text-slate-500">Hiện không có báo giá chờ duyệt.</p>}
        </div>
      </section>

      <details open className="rounded-xl border border-slate-200 bg-white">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-slate-700">Chi tiết theo nhân viên</summary>
        <div className="divide-y border-t border-slate-100">
          {data?.salesRanking.map((item, index) => <div key={item.userId} className="grid grid-cols-[minmax(70px,1fr)_auto_auto] items-center gap-3 px-4 py-3 text-sm">
            <span className="truncate">{String(index + 1).padStart(2, "0")} · {item.salesName}</span>
            <span className="text-right text-xs text-slate-500">{item.rfqCount.toLocaleString("vi-VN")} báo giá</span>
            <MoneyDisclosure value={item.revenueVnd} className="text-right font-medium"/>
          </div>)}
          {data && !data.salesRanking.length && <p className="px-4 py-5 text-sm text-slate-500">Chưa có dữ liệu.</p>}
        </div>
      </details>
    </>}
  </section>;
}
