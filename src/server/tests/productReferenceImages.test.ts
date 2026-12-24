import assert from "node:assert/strict";
import test from "node:test";
import { resolveProductReferenceCode } from "../services/productReferenceImages";

test("product export resolves exact bundled catalog codes from legacy profile snapshots", () => {
  assert.equal(resolveProductReferenceCode("INT_01", "INT_02.3"), "INT_01");
  assert.equal(resolveProductReferenceCode(undefined, "OUT_01.1"), "OUT_01.1");
  assert.equal(resolveProductReferenceCode("legacy-profile", "OUT_01.1"), "OUT_01.1");
  assert.equal(resolveProductReferenceCode("legacy-profile", "unknown-catalog-code"), "legacy-profile");
});
