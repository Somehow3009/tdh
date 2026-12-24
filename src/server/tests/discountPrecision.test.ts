import assert from "node:assert/strict";
import test from "node:test";
import { parseLineDiscountPercent } from "../services/discountPrecision";

test("price adjustments accept increments of 0.1 percent in either direction", () => {
  assert.equal(parseLineDiscountPercent(12.3), 12.3);
  assert.equal(parseLineDiscountPercent(-12.3), -12.3);
  assert.equal(parseLineDiscountPercent(0), 0);
  assert.throws(() => parseLineDiscountPercent(12.35), /at most one decimal place/);
  assert.throws(() => parseLineDiscountPercent(100), /less than 100%/);
});
