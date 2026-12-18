import { displayQuantityUnit } from "../../shared/quantityUnits";

export type SalesQuantityProfile = {
  productCategory?: string;
  unit?: string | null;
  lengthMm?: number | null;
};

function normalizedUnit(unit: string | null | undefined): string {
  return unit?.trim().toLocaleLowerCase("vi-VN") ?? "";
}

export function isSquareMeterUnit(unit: string | null | undefined): boolean {
  const normalized = normalizedUnit(unit);
  return normalized === "m²" || normalized === "m2";
}

export function isOneMeterGltSegment(profile: SalesQuantityProfile | null | undefined): boolean {
  return profile?.productCategory?.toLocaleUpperCase("vi-VN") === "GLT"
    && normalizedUnit(profile.unit) === "m"
    && profile.lengthMm === 1000;
}

export function salesQuantityInputPresentation(profile: SalesQuantityProfile | null | undefined) {
  if (!profile || isSquareMeterUnit(profile.unit)) {
    return { label: "Diện tích (m²)", min: 0.01, step: 0.01, hint: "" };
  }
  if (isOneMeterGltSegment(profile)) {
    return {
      label: "Số lượng",
      min: 1,
      step: 1,
    };
  }
  return {
    label: `Số lượng (${salesQuantityUnitLabel(profile.unit) || "đơn vị sản phẩm"})`,
    min: 0.01,
    step: 0.01,
    hint: "",
  };
}

export function salesQuantityUnitLabel(unit: string | null | undefined): string {
  return displayQuantityUnit(unit);
}

export function formatSalesQuantity(quantity: number, profile: SalesQuantityProfile & { unit?: string | null }): string {
  const formatted = new Intl.NumberFormat("vi-VN", {
    maximumFractionDigits: isOneMeterGltSegment(profile) ? 0 : 2,
  }).format(quantity);
  const unit = salesQuantityUnitLabel(profile.unit);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function isValidSalesQuantity(quantity: number, profile: SalesQuantityProfile | null | undefined): boolean {
  return Number.isFinite(quantity) && quantity > 0
    && (!isOneMeterGltSegment(profile) || Number.isInteger(quantity));
}
