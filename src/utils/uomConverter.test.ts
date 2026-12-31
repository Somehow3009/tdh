import assert from "node:assert/strict";
import test from "node:test";
import { convertToBaseSqm } from "./uomConverter";

test("converts supported sales units to base square metres", () => {
  const cases = [
    { unit: "m2", quantity: 12, expected: 12 },
    { unit: "m3", quantity: 0.018, thicknessMm: 18, expected: 1 },
    { unit: "m_dai", quantity: 10, widthMm: 145, expected: 1.45 },
    { unit: "thanh", quantity: 10, widthMm: 145, lengthMm: 1200, expected: 1.74 },
  ];

  for (const item of cases) {
    const actual = convertToBaseSqm(
      item.quantity,
      item.unit,
      item.widthMm ?? 145,
      item.lengthMm ?? 1200,
      item.thicknessMm ?? 18,
    );
    assert.ok(Math.abs(actual - item.expected) < 1e-10);
    console.log(`${item.unit}: ${item.quantity} -> ${actual} m2`);
  }
});

test("rejects unsupported units and invalid m3 thickness", () => {
  assert.throws(() => convertToBaseSqm(1, "piece", 100, 1000, 10), /Unsupported sales unit/);
  assert.throws(() => convertToBaseSqm(1, "m3", 100, 1000, 0), /thicknessMm/);
});
