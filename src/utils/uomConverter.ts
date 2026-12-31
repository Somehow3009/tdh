export type SupportedSalesUnit = "m2" | "m3" | "m_dai" | "thanh";

export function convertToBaseSqm(
  quantity: number,
  unit: string,
  widthMm: number,
  lengthMm: number,
  thicknessMm: number,
): number {
  const normalizedUnit = unit.trim().toLowerCase();

  switch (normalizedUnit) {
    case "m2":
      return quantity;
    case "m3": {
      if (thicknessMm <= 0) {
        throw new RangeError("thicknessMm must be greater than zero for m3 conversion");
      }
      return quantity / (thicknessMm / 1000);
    }
    case "m_dai":
      return quantity * (widthMm / 1000);
    case "thanh":
      return quantity * (widthMm / 1000) * (lengthMm / 1000);
    default:
      throw new RangeError(`Unsupported sales unit: ${unit}`);
  }
}
