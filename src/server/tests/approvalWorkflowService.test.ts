import assert from "node:assert/strict";
import test from "node:test";
import { resolveThreeLevelApprovalRoute } from "../services/approvalWorkflowService";

test("routes prices through the three-level approval matrix", () => {
  assert.deepEqual(resolveThreeLevelApprovalRoute(1_000, 1_050), {
    status: "AUTO_APPROVED",
    currentStageDepartment: null,
  });
  assert.deepEqual(resolveThreeLevelApprovalRoute(1_000, 1_049), {
    status: "PENDING_PRICING_APPROVAL",
    currentStageDepartment: "PRICING_DEPT",
  });
  assert.deepEqual(resolveThreeLevelApprovalRoute(1_000, 999), {
    status: "PENDING_EXECUTIVE_APPROVAL",
    currentStageDepartment: "EXECUTIVE_DEPT",
  });
});

test("routes exact base price to pricing approval", () => {
  assert.equal(resolveThreeLevelApprovalRoute(1_000, 1_000).status, "PENDING_PRICING_APPROVAL");
});

test("rejects invalid prices", () => {
  assert.throws(() => resolveThreeLevelApprovalRoute(NaN, 1_000), /finite/);
  assert.throws(() => resolveThreeLevelApprovalRoute(1_000, -1), /finite/);
});
