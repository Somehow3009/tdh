import type { FinishingOption, MultiItemQuoteInput } from "./costingEngine";

export type RfqItem = MultiItemQuoteInput & {
  productCode?: string;
  productCategory?: string;
  woodSpecies?: string;
  structureType?: string;
  coreMaterial?: string;
  customDimensions?: { thicknessMm: number; widthMm: number; lengthMm: number };
  description?: string;
  thicknessMm?: number | null;
  widthMm?: number | null;
  lengthMm?: number | null;
  internalNotes?: string;
  customerNotes?: string;
  /** Legacy item snapshots used `notes` for customer-facing content. */
  notes?: string;
  lineDiscountPercent?: number;
  lineDiscountAmountVnd?: number;
  specificationCode?: string;
  productSpecificationSnapshot?: Record<string, unknown>;
  treatmentOption?: string;
  surfaceFinish?: string;
  productApplication?: string;
  profileCode?: string;
  profileVersion?: string;
  subFramePackage?: string;
  customSpecPending?: boolean;
  nearestStandardProfileCode?: string;
  dimensionGuardrails?: Record<string, unknown>;
  laborRatePercent?: number;
  overheadRatePercent?: number;
  directMaterialCostVnd?: number;
  factoryCostVnd?: number;
  bomItems?: Array<Record<string, unknown>>;
  accessoryItems?: Array<{ skuCode: string; itemName: string; unit: string; quantity: number; unitPriceVnd: number; totalCostVnd: number }>;
};

export type MultiItemSnapshot = {
  schemaVersion: 1;
  vatRate: 0 | 0.08 | 0.1;
  orderDiscountPercent: number;
  orderDiscountAmountVnd: number;
  subtotalVnd: number;
  vatVnd: number;
  grandTotalVnd: number;
  items: RfqItem[];
};

export function isSquareMeterUnit(unit: unknown): boolean {
  if (typeof unit !== "string") return false;
  const normalized = unit.trim().toLocaleLowerCase("vi-VN");
  return normalized === "m²" || normalized === "m2";
}

export function singleItemUnitSummary(items: readonly RfqItem[]) {
  if (items.length !== 1) return null;
  const [item] = items;
  return {
    baseTargetPriceVnd: item.baseUnitPrice,
    proposedPriceVnd: item.quotedUnitPrice,
    currentQuantity: item.quantity,
    currentQuantityUnit: item.quantityUnit,
  };
}

export function readRfqItems(value: unknown): RfqItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is RfqItem => Boolean(item && typeof item === "object" && !Array.isArray(item)
    && typeof (item as RfqItem).id === "string" && typeof (item as RfqItem).productFamily === "string"
    && typeof (item as RfqItem).quantity === "number" && typeof (item as RfqItem).quotedUnitPrice === "number"));
}

export function multiItemApprovalValueVnd(snapshot: Pick<MultiItemSnapshot, "subtotalVnd">): number {
  return snapshot.subtotalVnd;
}

export function readMultiItemSnapshot(snapshotJson: string | null | undefined): MultiItemSnapshot | null {
  if (!snapshotJson) return null;
  try {
    const root = JSON.parse(snapshotJson) as Record<string, unknown>;
    const metadata = root.metadata && typeof root.metadata === "object" && !Array.isArray(root.metadata)
      ? root.metadata as Record<string, unknown> : {};
    const multi = root.multiItemQuote ?? metadata.multiItemQuote;
    if (!multi || typeof multi !== "object" || Array.isArray(multi)) return null;
    const value = multi as Record<string, unknown>;
    const items = readRfqItems(value.items);
    if (!items.length || (value.vatRate !== 0 && value.vatRate !== 0.08 && value.vatRate !== 0.1)
      || ![value.subtotalVnd, value.vatVnd, value.grandTotalVnd].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
    const orderDiscountPercent = typeof value.orderDiscountPercent === "number" && Number.isFinite(value.orderDiscountPercent)
      ? value.orderDiscountPercent : 0;
    const orderDiscountAmountVnd = typeof value.orderDiscountAmountVnd === "number" && Number.isFinite(value.orderDiscountAmountVnd)
      ? value.orderDiscountAmountVnd : 0;
    return { schemaVersion: 1, vatRate: value.vatRate, orderDiscountPercent, orderDiscountAmountVnd, subtotalVnd: value.subtotalVnd as number,
      vatVnd: value.vatVnd as number, grandTotalVnd: value.grandTotalVnd as number, items };
  } catch { return null; }
}

export function serializeMultiItemSnapshot(snapshot: MultiItemSnapshot): string {
  return JSON.stringify({ schemaVersion: snapshot.schemaVersion, vatRate: snapshot.vatRate,
    orderDiscountPercent: snapshot.orderDiscountPercent, orderDiscountAmountVnd: snapshot.orderDiscountAmountVnd,
    subtotalVnd: snapshot.subtotalVnd, vatVnd: snapshot.vatVnd, grandTotalVnd: snapshot.grandTotalVnd, items: snapshot.items });
}

export function isFinishingOption(value: unknown): value is FinishingOption {
  return value === "UNFINISHED" || value === "FINISHED" || value === "FINISHED_WITH_ACCESSORIES";
}
