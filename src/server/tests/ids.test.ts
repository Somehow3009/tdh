import assert from "node:assert/strict";
import test from "node:test";
import { parseId } from "../utils/ids";
import { stringifyWithBigInt } from "../utils/json";

test("parses SQL Server BIGINT IDs without passing through JavaScript Number", () => {
  assert.equal(parseId("9007199254740993"), 9_007_199_254_740_993n);
  assert.equal(parseId("9223372036854775807"), 9_223_372_036_854_775_807n);
  assert.equal(parseId(42), 42n);
});

test("rejects malformed, unsafe numeric, non-positive, and out-of-range IDs", () => {
  for (const value of ["", "0", "-1", "01", "1.5", "1e3", "9223372036854775808", 9_007_199_254_740_992, null]) {
    assert.equal(parseId(value), null, `expected invalid ID: ${String(value)}`);
  }
});

test("serializes BigInt IDs as exact decimal strings", () => {
  assert.equal(stringifyWithBigInt({ id: 9_223_372_036_854_775_807n }), '{"id":"9223372036854775807"}');
});
