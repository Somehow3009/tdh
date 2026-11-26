"use client";

import { useCurrency } from "../lib/currency";

type ProcessStep = { id: string; title: string; description: string; amountVnd: number; amountKind: "stage-cost" | "cumulative-checkpoint" | "quote-price"; details: string[] };

export default function ManufacturingProcessPipeline({ steps, exchangeRateUsd }: { steps: ProcessStep[] | undefined; exchangeRateUsd?: number }) {
  const { format } = useCurrency();
  if (!steps?.length) return null;
  return <details className="rounded-xl border bg-slate-50" aria-label="Chuỗi công đoạn sản xuất">
    <summary className="cursor-pointer px-4 py-3 font-semibold text-slate-900">Mở chuỗi 8 công đoạn sản xuất <span className="ml-2 text-xs font-normal text-slate-500">Chi phí bước và mốc lũy kế được phân biệt.</span></summary>
    <ol className="grid gap-3 border-t p-4 lg:grid-cols-4">
      {steps.map((step, index) => <li key={step.id} className="relative rounded-xl border bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2"><span className="rounded-full bg-indigo-100 px-2 py-1 text-xs font-bold text-indigo-800">{String(index + 1).padStart(2, "0")}</span><span className="text-right text-xs font-medium text-slate-500">{step.amountKind === "cumulative-checkpoint" ? "LŨY KẾ" : step.amountKind === "quote-price" ? "GIÁ CHÀO" : "CHI PHÍ BƯỚC"}</span></div>
        <h4 className="mt-3 font-semibold text-slate-900">{step.title}</h4><p className="mt-1 min-h-10 text-xs text-slate-500">{step.description}</p>
        <p className="mt-3 font-bold text-slate-900">{format(step.amountVnd, exchangeRateUsd)}/m²</p>
        <ul className="mt-2 space-y-1 text-xs text-slate-600">{step.details.map((detail, detailIndex) => <li key={detailIndex}>{detail}</li>)}</ul>
      </li>)}
    </ol>
  </details>;
}
