import assert from "node:assert/strict";
import test from "node:test";
import { calculateCustomerQuotationTotals } from "../services/customerQuotationTotals";

test("returns exact signed item and order price differences without negative zero", () => {
  const discounted = calculateCustomerQuotationTotals({
    items: [{ baseUnitPrice: 1_000_000, quantity: 1, subtotalAmountVnd: 890_000 }],
    orderDiscountPercent: 0,
    vatRate: 0,
  });
  assert.equal(discounted.lineDiscountAmountVnd, 110_000);
  assert.equal(discounted.orderDiscountAmountVnd, 0);
  assert.equal(discounted.subtotalVnd, 890_000);

  const increased = calculateCustomerQuotationTotals({
    items: [{ baseUnitPrice: 1_000_000, quantity: 1, subtotalAmountVnd: 890_000 }],
    orderDiscountPercent: -10,
    vatRate: 0,
  });
  assert.equal(increased.orderDiscountAmountVnd, -89_000);
  assert.equal(increased.subtotalVnd, 979_000);
});

test("applies the order multiplier to entered fees before VAT", () => {
  const totals = calculateCustomerQuotationTotals({
    items: [{ baseUnitPrice: 1_000_000, quantity: 1, subtotalAmountVnd: 900_000 }],
    orderDiscountPercent: 10,
    vatRate: 0.08,
    otherCifFeesVnd: 100_000,
  });

  assert.equal(totals.orderDiscountAmountVnd, 100_000);
  assert.equal(totals.subtotalVnd, 810_000);
  assert.equal(totals.feesVnd, 90_000);
  assert.equal(totals.beforeVatVnd, 900_000);
  assert.equal(totals.vatVnd, 72_000);
  assert.equal(totals.grandTotalVnd, 972_000);
});
