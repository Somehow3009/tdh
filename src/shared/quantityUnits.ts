export function displayQuantityUnit(unit: string | null | undefined): string {
  const trimmed = unit?.trim() ?? "";
  const normalized = trimmed.toLocaleLowerCase("vi-VN");
  if (normalized === "m" || normalized === "mét") return "m";
  if (normalized === "m2" || normalized === "m²") return "m²";
  if (normalized === "m3" || normalized === "m³") return "m³";
  return trimmed;
}
