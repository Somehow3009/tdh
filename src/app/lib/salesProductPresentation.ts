import {
  isOneMeterGltSegment,
  isValidSalesQuantity,
  salesQuantityInputPresentation,
  salesQuantityUnitLabel,
  type SalesQuantityProfile,
} from "./salesQuantityPresentation";

export type TdswSalesProduct = SalesQuantityProfile & {
  profileCode?: string | null;
  catalogProductCode?: string | null;
  productName?: string | null;
  thermalProcess?: string | null;
  widthMm?: number | null;
  blankWidthMm?: number | null;
};

const DECKING_TILE_CODES = new Set(["OUT_11", "OUT_12", "OUT_13", "OUT_14", "OUT_15"]);
const STANDARD_VTP_PACKAGES = ["VTP1", "VTP3", "VTP5"] as const;
const COASTAL_VTP_PACKAGES = ["VTP2", "VTP4", "VTP6"] as const;
const SQUARE_METER_CATEGORIES = new Set([
  "INDOOR_FLOORING",
  "INDOOR_WALL_CEILING",
  "OUTDOOR_WALL",
  "OUTDOOR_DECKING",
]);

function foldLabel(value: string | null | undefined) {
  return (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d").toLocaleUpperCase("en-US");
}

export function isDeckingTileProduct(product: TdswSalesProduct | null | undefined): boolean {
  if (!product) return false;
  const catalogCode = product.catalogProductCode?.trim().toLocaleUpperCase("en-US");
  const unit = foldLabel(product.unit);
  const category = foldLabel(product.productCategory);
  return Boolean(catalogCode && DECKING_TILE_CODES.has(catalogCode))
    || category.includes("TILE")
    || category.includes("GACH GO")
    || unit === "VI";
}

export function salesUnitForTdswProduct(product: TdswSalesProduct | null | undefined): string {
  if (!product) return "";
  if (isDeckingTileProduct(product)) return "Vỉ";
  const category = product.productCategory?.trim().toLocaleUpperCase("en-US") ?? "";
  if (SQUARE_METER_CATEGORIES.has(category)) return "m²";
  return salesQuantityUnitLabel(product.unit);
}

export function salesQuantityPresentationForTdswProduct(product: TdswSalesProduct | null | undefined) {
  if (isDeckingTileProduct(product)) {
    return { label: "Số lượng (Vỉ)", min: 1, step: 1, hint: "Nhập số nguyên theo số vỉ." };
  }
  const presentation = salesQuantityInputPresentation(product);
  const category = product?.productCategory?.trim().toLocaleUpperCase("en-US") ?? "";
  if (SQUARE_METER_CATEGORIES.has(category) && !isOneMeterGltSegment(product)) {
    return { label: "Diện tích (m²)", min: 0.01, step: 0.01, hint: "" };
  }
  return presentation;
}

export function isValidTdswSalesQuantity(quantity: number, product: TdswSalesProduct | null | undefined): boolean {
  return Number.isFinite(quantity) && quantity > 0
    && (isDeckingTileProduct(product) ? Number.isInteger(quantity) : isValidSalesQuantity(quantity, product));
}

export function formatTdswSalesQuantity(quantity: number, product: TdswSalesProduct | null | undefined): string {
  const wholeNumber = isDeckingTileProduct(product) || isOneMeterGltSegment(product);
  const formatted = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: wholeNumber ? 0 : 2 }).format(quantity);
  const unit = salesUnitForTdswProduct(product);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function salesLengthStepHint(product: TdswSalesProduct | null | undefined): string {
  if (!product || isDeckingTileProduct(product)) return "";
  const category = product.productCategory?.trim().toLocaleUpperCase("en-US") ?? "";
  const thermalProcess = product.thermalProcess?.toLocaleUpperCase("en-US") ?? "";
  if (category === "OUTDOOR_WALL" && (thermalProcess === "THERMO_D" || thermalProcess === "THERMO_S")) {
    // return "Bước nhảy dài tiêu chuẩn 1.0m (2.0m, 3.0m, 4.0m...)";
  }
  if (category === "OUTDOOR_DECKING") {
    // return "Bước nhảy dài tiêu chuẩn 0.2m (2.0m, 2.2m, 2.4m...)";
  }
  if (category === "INDOOR_FLOORING" && foldLabel(product.productName).includes("ENGINEER")) {
    return "";
  }
  return "";
}

export function blankWidthReference(product: TdswSalesProduct | null | undefined): string {
  if (!product || typeof product.widthMm !== "number" || !Number.isFinite(product.widthMm)) return "";
  const blankWidth = product.blankWidthMm;
  if (typeof blankWidth !== "number" || !Number.isFinite(blankWidth) || blankWidth <= 0) {
    return "";
  }
  return `Mặt hoàn thiện ${product.widthMm} mm → phôi chạy ${blankWidth} mm (tham khảo)`;
}

export function recommendedVtpPackages(isCoastalEnvironment: boolean): readonly string[] {
  return isCoastalEnvironment ? COASTAL_VTP_PACKAGES : STANDARD_VTP_PACKAGES;
}
