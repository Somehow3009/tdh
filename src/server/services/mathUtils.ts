/** Round a monetary amount to the nearest whole VND. */
export function roundVND(amount: number): number {
  if (!Number.isFinite(amount)) throw new RangeError("VND amount must be finite");
  return Math.round(amount);
}

/** Round a percentage value (for example, 54.076) to two decimal places. */
export function roundPercent(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError("Percentage must be finite");
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
