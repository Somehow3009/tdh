export function parseLineDiscountPercent(value: unknown, label = "lineDiscountPercent"): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 99) {
    throw new TypeError(`${label} must be between 0% and 99%`);
  }
  const rounded = Math.round(value * 10) / 10;
  if (Math.abs(value - rounded) > 1e-7) {
    throw new TypeError(`${label} supports at most one decimal place (0.1%)`);
  }
  return rounded;
}
