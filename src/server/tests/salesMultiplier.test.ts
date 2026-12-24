import assert from "node:assert/strict";
import test from "node:test";
import { formatBusinessMultiplier, getMultiplierNote } from "../../app/lib/salesMultiplier";

test("displays business multipliers as ratios with plain-language price changes", () => {
  assert.equal(formatBusinessMultiplier(1), "1.00");
  assert.equal(getMultiplierNote(1).label, "Giá gốc");
  assert.equal(formatBusinessMultiplier(0.9), "0.90");
  assert.equal(getMultiplierNote(0.9).label, "Giảm 10%");
  assert.equal(formatBusinessMultiplier(1.1), "1.10");
  assert.equal(getMultiplierNote(1.1).label, "Tăng 10%");
});
