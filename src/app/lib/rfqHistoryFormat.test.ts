import assert from "node:assert/strict";
import test from "node:test";
import { formatRfqHistoryQuantity } from "./rfqHistoryFormat";

test("keeps each multi-item quotation quantity paired with its own item", () => {
  assert.equal(formatRfqHistoryQuantity("MULTI_ITEM", [
    { productFamily: "Sàn gỗ", productSpec: "Oak", quantity: 2, quantityUnit: "m²" },
    { productFamily: "Ván", productSpec: "Ash", quantity: 5, quantityUnit: "m²" },
  ], 0), "Sàn gỗ · Oak: 2 m² · Ván · Ash: 5 m²");
});

test("uses area for quotations without item rows", () => {
  assert.equal(formatRfqHistoryQuantity("FLOORING", undefined, 12.5), "12,5 m²");
});

test("formats source workbook unit codes for quotation history", () => {
  assert.equal(formatRfqHistoryQuantity("MULTI_ITEM", [
    { productFamily: "GLT", quantity: 3, quantityUnit: "M" },
    { productFamily: "Flooring", quantity: 12, quantityUnit: "M2" },
  ], 0), "GLT: 3 m · Flooring: 12 m²");
});
