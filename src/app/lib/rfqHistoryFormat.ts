import { formatQuantity } from "./numberFormat";
import { displayQuantityUnit } from "../../shared/quantityUnits";

export type RfqHistoryItemQuantity = {
  quantity: number;
  quantityUnit: string;
  productFamily?: string;
  productSpec?: string;
};

export function formatRfqHistoryQuantity(
  productCategory: string,
  items: RfqHistoryItemQuantity[] | undefined,
  areaSqm: number,
): string {
  if (!items?.length) return `${formatQuantity(areaSqm)} m²`;
  if (items.length === 1 && productCategory !== "MULTI_ITEM") {
    const item = items[0];
    const unit = displayQuantityUnit(item.quantityUnit);
    return `${formatQuantity(item.quantity)}${unit ? ` ${unit}` : ""}`;
  }

  return items.map((item, index) => {
    const itemLabel = [item.productFamily?.trim(), item.productSpec?.trim()].filter(Boolean).join(" · ") || `Hạng mục ${index + 1}`;
    const unit = displayQuantityUnit(item.quantityUnit);
    const quantity = `${formatQuantity(item.quantity)}${unit ? ` ${unit}` : ""}`;
    return `${itemLabel}: ${quantity}`;
  }).join(" · ");
}
