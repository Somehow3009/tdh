"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { useCallback, useEffect, useState } from "react";
import { roundPercent } from "../../server/services/mathUtils";
import { useLiveRefresh } from "../lib/liveRefresh";

type Summary = {
  kpiSummary: { totalRfqs: number };
  salesRanking: Array<{ userId: string; salesName: string; rfqCount: number; revenueVnd: number; wonRevenueVnd: number }>;
  salesMetrics: { pipelineForecastVnd: number; recognizedRevenueVnd: number; wonCount: number; lostCount: number; winRatePercent: number };
  discountApprovals: Array<{ id: string; rfqCode: string; customerName: string; salesMultiplier: number; proposedPriceVnd: number; areaSqm: number }>;
};
const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

export default function SalesManagerOverview({ onOpenApproval }: { onOpenApproval: (id: string) => void }) {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const response = await fetch("/api/v1/analytics/dashboard-summary", { headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Analytics unavailable");
    setData(body); setError("");
  }, []);
  useEffect(() => { void refresh().catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được số liệu quản lý"))); }, [refresh]);
  const refreshSafely = useCallback(() => refresh().catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được số liệu quản lý"))), [refresh]);
  useLiveRefresh(refreshSafely);
  const pipeline = data?.salesMetrics.pipelineForecastVnd ?? 0;
  const maxRevenue = Math.max(1, ...(data?.salesRanking.map((item) => item.revenueVnd) ?? []));
  return <section className="space-y-4">
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[["Pipeline", money.format(pipeline) + " ₫"], ["Doanh thu WON", money.format(data?.salesMetrics.recognizedRevenueVnd ?? 0) + " ₫"], ["Tỷ lệ chốt", `${roundPercent(data?.salesMetrics.winRatePercent ?? 0).toFixed(2)}%`], ["Tổng RFQ", String(data?.kpiSummary.totalRfqs ?? "—")]].map(([label, value]) =>
        <article key={label} className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="truncate text-xs text-slate-500">{label}</p>
          <p className="mt-1 truncate text-lg font-semibold tabular-nums text-slate-900" title={value}>{value}</p>
        </article>)}
    </div>
    <details open className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-semibold text-slate-900">
        <span>Hồ sơ chờ duyệt</span>
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs tabular-nums text-amber-800">{data?.discountApprovals.length ?? "…"}</span>
      </summary>
      <div className="divide-y border-t border-slate-100">
        {data?.discountApprovals.map((quote) => <div key={quote.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="font-mono text-sm font-semibold text-slate-800">{quote.rfqCode}</p>
            <p className="truncate text-xs text-slate-500">{quote.customerName} · ×{quote.salesMultiplier.toFixed(2)}</p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="text-sm font-medium tabular-nums">{money.format(quote.proposedPriceVnd * quote.areaSqm)} ₫</span>
            <button onClick={() => onOpenApproval(quote.id)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Mở</button>
          </div>
        </div>)}
        {data && !data.discountApprovals.length && <p className="px-4 py-5 text-sm text-slate-500">Chưa có hồ sơ cần duyệt.</p>}
        {!data && <p className="px-4 py-5 text-sm text-slate-500">Đang tải…</p>}
      </div>
    </details>
    <details className="rounded-xl border border-slate-200 bg-white">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-slate-700">Hiệu quả nhóm</summary>
      <div className="space-y-3 border-t border-slate-100 p-4">
        {data?.salesRanking.slice(0, 5).map((item, index) => <div key={item.userId} className="grid grid-cols-[minmax(70px,1fr)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate">{String(index + 1).padStart(2, "0")} · {item.salesName}</span>
          <span className="h-2 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-tdh-500" style={{ width: `${Math.max(2, item.revenueVnd / maxRevenue * 100)}%` }} /></span>
          <span className="text-right font-medium tabular-nums">{money.format(item.revenueVnd)} ₫</span>
        </div>)}
        {data && !data.salesRanking.length && <p className="text-sm text-slate-500">Chưa có dữ liệu.</p>}
      </div>
    </details>
  </section>;
}
