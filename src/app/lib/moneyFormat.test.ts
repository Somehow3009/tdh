import assert from "node:assert/strict";
import test from "node:test";
import { amountInVietnameseWords, formatCompactVnd, formatVnd } from "./moneyFormat";

test("formats large VND values in tỷ and preserves the exact value formatter", () => {
  assert.equal(formatCompactVnd(1_250_000_000), "1,25 tỷ ₫");
  assert.equal(formatCompactVnd(500_000_000), "0,5 tỷ ₫");
  assert.equal(formatVnd(1_250_000_000), "1.250.000.000 ₫");
});

test("reads VND values in Vietnamese words, including grouped values", () => {
  assert.equal(amountInVietnameseWords(0), "Không đồng");
  assert.equal(amountInVietnameseWords(125_000), "một trăm hai mươi lăm nghìn đồng");
  assert.equal(amountInVietnameseWords(1_250_000_000), "một tỷ hai trăm năm mươi triệu đồng");
});
