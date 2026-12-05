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
  return <section className="mb-6 space-y-4">{error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{[["Pipeline dự báo", money.format(pipeline) + " ₫"], ["Doanh thu WON", money.format(data?.salesMetrics.recognizedRevenueVnd ?? 0) + " ₫"], ["Tỷ lệ chốt · WON / WON + LOST", `${roundPercent(data?.salesMetrics.winRatePercent ?? 0).toFixed(2)}%`], ["RFQ toàn phòng", String(data?.kpiSummary.totalRfqs ?? "—")], ["Chiết khấu chờ duyệt", String(data?.discountApprovals.length ?? "—")]].map(([label, value]) => <article key={label} className="rounded-xl border bg-white p-4 shadow-sm"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-xl font-semibold text-slate-900">{value}</p></article>)}</div>
    <article className="rounded-2xl border bg-white p-5 shadow-sm"><p className="text-xs font-semibold uppercase tracking-widest text-tdh-700">Hiệu quả kinh doanh</p><h2 className="mt-1 font-semibold">Pipeline theo nhân viên</h2><div className="mt-4 space-y-3">{data?.salesRanking.slice(0, 5).map((item, index) => <div key={item.userId} className="grid grid-cols-[minmax(90px,1fr)_2fr_auto] items-center gap-3 text-sm"><span className="truncate">{String(index + 1).padStart(2, "0")} · {item.salesName}</span><span className="h-2 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-blue-600" style={{ width: `${Math.max(2, item.revenueVnd / maxRevenue * 100)}%` }} /></span><span className="text-right font-medium">{money.format(item.revenueVnd)} ₫</span></div>)}{data && !data.salesRanking.length && <p className="text-sm text-slate-500">Chưa có dữ liệu Sales.</p>}{!data && <p className="text-sm text-slate-500">Đang tải thống kê…</p>}</div></article>
    <details className="rounded-2xl border bg-white shadow-sm"><summary className="cursor-pointer px-5 py-4 font-semibold">Hồ sơ chờ Giám đốc Sales duyệt <span className="ml-1 text-sm font-normal text-slate-500">({data?.discountApprovals.length ?? "…"})</span></summary><div className="divide-y border-t">{data?.discountApprovals.map((quote) => <div key={quote.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"><div><p className="font-mono text-sm font-semibold text-blue-800">{quote.rfqCode}</p><p className="text-xs text-slate-500">{quote.customerName} · hệ số ×{quote.salesMultiplier.toFixed(2)}</p></div><div className="flex items-center gap-2"><span className="mr-2 text-sm font-medium">{money.format(quote.proposedPriceVnd * quote.areaSqm)} ₫</span><button onClick={() => onOpenApproval(quote.id)} className="rounded-md border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">Mở hồ sơ</button></div></div>)}{data && !data.discountApprovals.length && <p className="p-5 text-center text-sm text-slate-500">Không có hồ sơ chờ duyệt.</p>}</div></details>
  </section>;
}
