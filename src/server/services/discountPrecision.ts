export function parseLineDiscountPercent(value: unknown, label = "lineDiscountPercent"): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value >= 100) {
    throw new TypeError(`${label} must be less than 100% so the quoted price remains positive`);
  }
  const rounded = Math.round(value * 10) / 10;
  if (Math.abs(value - rounded) > 1e-7) {
    throw new TypeError(`${label} supports at most one decimal place (0.1%)`);
  }
  return rounded;
}
