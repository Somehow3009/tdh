import { roundVND } from "./mathUtils";

export type CustomerQuotationTotalsInput = {
  items: readonly { baseUnitPrice: number; quantity: number; subtotalAmountVnd: number }[];
  orderDiscountPercent: number;
  vatRate: 0 | 0.08 | 0.1;
  installationFeeVnd?: number;
  transportationFeeVnd?: number;
  freightVnd?: number;
  insuranceVnd?: number;
  otherCifFeesVnd?: number;
};

export function calculateCustomerQuotationTotals(input: CustomerQuotationTotalsInput) {
  const { items, orderDiscountPercent, vatRate } = input;
  if (!Number.isFinite(orderDiscountPercent) || orderDiscountPercent >= 100) {
    throw new RangeError("Order price adjustment must be less than 100% so the quoted price remains positive");
  }
  if (vatRate !== 0 && vatRate !== 0.08 && vatRate !== 0.1) {
    throw new RangeError("VAT rate must be 0%, 8%, or 10%");
  }
  for (const [index, item] of items.entries()) {
    if (![item.baseUnitPrice, item.quantity, item.subtotalAmountVnd].every(Number.isFinite)
      || item.baseUnitPrice < 0 || item.quantity <= 0 || item.subtotalAmountVnd < 0) {
      throw new RangeError(`Invalid quote item totals at index ${index}`);
    }
  }
  const fees = [input.installationFeeVnd ?? 0, input.transportationFeeVnd ?? 0, input.freightVnd ?? 0,
    input.insuranceVnd ?? 0, input.otherCifFeesVnd ?? 0];
  if (fees.some((fee) => !Number.isFinite(fee) || fee < 0)) {
    throw new RangeError("Quotation delivery fees must be non-negative finite VND amounts");
  }

  const listSubtotalExact = items.reduce((sum, item) => sum + item.baseUnitPrice * item.quantity, 0);
  const lineDiscountedSubtotalExact = items.reduce((sum, item) => sum + item.subtotalAmountVnd, 0);
  const enteredFeesVnd = roundVND(fees.reduce((sum, fee) => sum + fee, 0));
  const orderAmountBeforeAdjustment = lineDiscountedSubtotalExact + enteredFeesVnd;
  const orderAdjustmentFactor = 1 - orderDiscountPercent / 100;
  const lineDiscountAmountVnd = roundVND(listSubtotalExact - lineDiscountedSubtotalExact);
  const orderDiscountAmountVnd = roundVND(orderAmountBeforeAdjustment * orderDiscountPercent / 100);
  const subtotalVnd = roundVND(lineDiscountedSubtotalExact * orderAdjustmentFactor);
  const beforeVatVnd = roundVND(orderAmountBeforeAdjustment * orderAdjustmentFactor);
  const feesVnd = beforeVatVnd - subtotalVnd;
  const vatVnd = roundVND(beforeVatVnd * vatRate);

  return {
    listSubtotalVnd: roundVND(listSubtotalExact),
    lineDiscountAmountVnd,
    lineDiscountedSubtotalVnd: roundVND(lineDiscountedSubtotalExact),
    orderDiscountPercent,
    orderDiscountAmountVnd,
    subtotalVnd,
    feesVnd,
    beforeVatVnd,
    vatVnd,
    grandTotalVnd: roundVND(beforeVatVnd + vatVnd),
  };
}
