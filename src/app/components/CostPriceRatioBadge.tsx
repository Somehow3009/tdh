"use client";
import { roundPercent } from "../../server/services/mathUtils";

type Assessment = { ratioPercent: number; thresholdPercent: number; compliant: boolean; drivers: string[] };

export default function CostPriceRatioBadge({ assessment }: { assessment: Assessment | null | undefined }) {
  if (!assessment) return null;
  const reasons = assessment.drivers.length ? assessment.drivers.join("\n") : "NVLVT trong snapshot nằm trong ngưỡng baseline.";
  const label = "Baseline Cost/Price (Chi phí NVLVT / Giá xưởng niêm yết gốc)";
  return <span
    title={assessment.compliant ? `${label}; ngưỡng quản trị ≤ ${roundPercent(assessment.thresholdPercent).toFixed(2)}%.` : `${label}. ${reasons}`}
    aria-label={`${label} ${roundPercent(assessment.ratioPercent).toFixed(2)}%; ${assessment.compliant ? "đạt chuẩn" : `vượt ngưỡng. ${reasons}`}`}
    className={`inline-flex cursor-help items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${assessment.compliant ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
    {assessment.compliant ? "🟢 Baseline 54% · Đạt" : "🔴 Baseline 54% · Vượt"}
    <span className="rounded-full border border-current px-1.5 text-xs">{roundPercent(assessment.ratioPercent).toFixed(2)}%</span>
  </span>;
}
