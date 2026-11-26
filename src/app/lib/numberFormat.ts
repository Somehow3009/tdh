/** Compact display formatting for dimensions and measured quantities. */
export function formatCompactNumber(value: number | null | undefined, maximumFractionDigits = 2): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const normalized = Math.abs(value) < 10 ** -(maximumFractionDigits + 1) ? 0 : value;
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits, useGrouping: true }).format(normalized);
}

export function formatDimensionMm(value: number | null | undefined): string {
  return formatCompactNumber(value, 1);
}

export function formatVolumeM3(value: number | null | undefined): string {
  return formatCompactNumber(value, 4);
}

export function formatQuantity(value: number | null | undefined): string {
  return formatCompactNumber(value, 2);
}
