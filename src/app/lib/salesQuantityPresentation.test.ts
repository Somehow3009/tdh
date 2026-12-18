import assert from "node:assert/strict";
import test from "node:test";
import {
  formatSalesQuantity,
  isOneMeterGltSegment,
  isValidSalesQuantity,
  salesQuantityInputPresentation,
  salesQuantityUnitLabel,
} from "./salesQuantityPresentation";

test("uses area input for square-meter profiles", () => {
  assert.deepEqual(salesQuantityInputPresentation({ unit: "M2" }), {
    label: "Diện tích (m²)", min: 0.01, step: 0.01, hint: "",
  });
});

test("treats a 1000 mm GLT profile as a whole-meter quantity", () => {
  const profile = { productCategory: "GLT", unit: "M", lengthMm: 1000 };
  assert.equal(isOneMeterGltSegment(profile), true);
  assert.deepEqual(salesQuantityInputPresentation(profile), {
    label: "Số lượng",
    min: 1,
    step: 1,
  });
  assert.equal(formatSalesQuantity(5, profile), "5 m");
  assert.equal(isValidSalesQuantity(5, profile), true);
  assert.equal(isValidSalesQuantity(1.5, profile), false);
});

test("displays workbook unit codes in customer-friendly notation", () => {
  assert.equal(salesQuantityUnitLabel("M2"), "m²");
  assert.equal(salesQuantityUnitLabel("M"), "m");
  assert.equal(salesQuantityUnitLabel("Cái"), "Cái");
});

test("does not apply the fixed-length GLT rule to other lengths or products", () => {
  assert.equal(isOneMeterGltSegment({ productCategory: "GLT", unit: "M", lengthMm: 5000 }), false);
  assert.equal(isOneMeterGltSegment({ productCategory: "CLT", unit: "M", lengthMm: 1000 }), false);
});
