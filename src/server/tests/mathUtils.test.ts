import assert from "node:assert/strict";
import test from "node:test";
import { roundPercent, roundVND } from "../services/mathUtils";

test("roundVND removes fractional currency values", () => {
  assert.equal(roundVND(1_538_999.6), 1_539_000);
  assert.equal(roundVND(1_538_999.4), 1_538_999);
});

test("roundPercent stabilizes floating point percentage values", () => {
  assert.equal(roundPercent(39.99999999), 40);
  assert.equal(roundPercent(54.070000001), 54.07);
  assert.equal(roundPercent(35), 35);
});

test("rounding helpers reject non-finite input", () => {
  assert.throws(() => roundVND(Number.NaN), RangeError);
  assert.throws(() => roundPercent(Number.POSITIVE_INFINITY), RangeError);
});
