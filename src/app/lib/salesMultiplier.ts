export type MultiplierNote = {
  label: string;
  icon: "trendDown" | "scale" | "trendUp";
  tone: "discount" | "standard" | "markup";
};

export function formatBusinessMultiplier(value: string | number): string {
  const multiplier = typeof value === "number" ? value : Number(value);
  return Number.isFinite(multiplier) && multiplier > 0 ? multiplier.toFixed(2) : "—";
}

export function getMultiplierNote(value: string | number): MultiplierNote {
  const multiplier = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(multiplier) || multiplier <= 0) {
    return { label: "Nhập hệ số lớn hơn 0", icon: "scale", tone: "standard" };
  }
  const differencePercent = Math.abs(multiplier - 1) * 100;
  const formatted = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(differencePercent.toFixed(2)));
  if (multiplier < 1) return { label: `Giảm ${formatted}%`, icon: "trendDown", tone: "discount" };
  if (multiplier > 1) return { label: `Tăng ${formatted}%`, icon: "trendUp", tone: "markup" };
  return { label: "Giá gốc", icon: "scale", tone: "standard" };
}

export function multiplierNoteClass(tone: MultiplierNote["tone"]): string {
  if (tone === "discount") return "border-tdhAccent-200 bg-tdhAccent-50 text-tdhAccent-800";
  if (tone === "markup") return "border-tdh-200 bg-tdh-50 text-tdh-800";
  return "border-slate-200 bg-slate-50 text-slate-700";
}
