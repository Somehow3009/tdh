import assert from "node:assert/strict";
import test from "node:test";
import { uniqueOptionDefault, uniqueValueDefault } from "./salesSelectorDefaults";

test("defaults to the only available option", () => {
  assert.equal(uniqueOptionDefault(["ASH"] as const, ""), "ASH");
});

test("keeps a selected option that remains available", () => {
  assert.equal(uniqueOptionDefault(["ASH", "OAK"] as const, "OAK"), "OAK");
});

test("does not choose when options are missing or ambiguous", () => {
  assert.equal(uniqueOptionDefault([] as const, ""), "");
  assert.equal(uniqueOptionDefault(["ASH", "OAK"] as const, ""), "");
});

test("replaces a stale selection only when one valid option remains", () => {
  assert.equal(uniqueOptionDefault(["OAK"] as const, "ASH"), "OAK");
});

test("defaults numeric dimensions only when filtering leaves one value", () => {
  assert.equal(uniqueValueDefault([12] as const, null), 12);
  assert.equal(uniqueValueDefault([12, 18] as const, null), undefined);
  assert.equal(uniqueValueDefault([12, 18] as const, 18), 18);
});
