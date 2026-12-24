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
