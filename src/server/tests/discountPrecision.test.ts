import assert from "node:assert/strict";
import test from "node:test";
import { parseLineDiscountPercent } from "../services/discountPrecision";

test("line discounts accept increments of 0.1 percent and reject finer precision", () => {
  assert.equal(parseLineDiscountPercent(12.3), 12.3);
  assert.equal(parseLineDiscountPercent(0), 0);
  assert.throws(() => parseLineDiscountPercent(12.35), /at most one decimal place/);
  assert.throws(() => parseLineDiscountPercent(100), /between 0% and 99%/);
});
