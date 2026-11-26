import assert from "node:assert/strict";
import test from "node:test";
import { incrementQuoteVersion, resolveSalesRevisionApproval } from "../services/salesRevision";

test("increments RFQ versions from v1.0 to v1.1 and rolls v1.9 to v2.0", () => {
  assert.equal(incrementQuoteVersion("v1.0"), "v1.1");
  assert.equal(incrementQuoteVersion("v1.9"), "v2.0");
  assert.equal(incrementQuoteVersion("v2.0"), "v2.1");
});

test("keeps a revision auto-approved at or below the 54% cost-price threshold", () => {
  const result = resolveSalesRevisionApproval({ factoryCostVnd: 540, proposedPriceVnd: 1_000, previousSalesMultiplier: 1, salesMultiplier: 1, totalOrderValueVnd: 100_000 });
  assert.equal(result.costPriceRatio, 0.54);
  assert.equal(result.requiresReapproval, false);
  assert.equal(result.approvalStatus, "AUTO_APPROVED");
});

test("revision approval uses the configured baseline ratio instead of the rounded price ratio", () => {
  const result = resolveSalesRevisionApproval({
    factoryCostVnd: 832_000,
    proposedPriceVnd: 1_480_000,
    baseTargetPriceVnd: 1_540_000,
    baselineCostPriceRatio: 0.54,
    previousSalesMultiplier: 1,
    salesMultiplier: 0.96,
    totalOrderValueVnd: 243_000_000,
  });
  assert.ok(832_000 / 1_540_000 > 0.54);
  assert.equal(result.costPriceRatio, 0.54);
  assert.equal(result.approvalStatus, "PENDING_SALES_MGR");
});

test("routes a revision over 54% Cost/Price to Executive", () => {
  const result = resolveSalesRevisionApproval({ factoryCostVnd: 550, proposedPriceVnd: 1_000, previousSalesMultiplier: 1, salesMultiplier: 1, totalOrderValueVnd: 100_000 });
  assert.equal(result.requiresReapproval, true);
  assert.equal(result.approvalStatus, "PENDING_EXEC");
});

test("requires Sales Manager review when the revision increases the customer discount", () => {
  const result = resolveSalesRevisionApproval({ factoryCostVnd: 500, proposedPriceVnd: 1_000, previousSalesMultiplier: 1, salesMultiplier: 0.95, totalOrderValueVnd: 100_000 });
  assert.equal(result.requiresReapproval, true);
  assert.equal(result.approvalStatus, "PENDING_SALES_MGR");
});

test("uses the base target price for the 54% approval test after a 4% discount", () => {
  const result = resolveSalesRevisionApproval({ factoryCostVnd: 540, baseTargetPriceVnd: 1_000,
    proposedPriceVnd: 960, previousSalesMultiplier: 1, salesMultiplier: 0.96, totalOrderValueVnd: 243_000_000 });
  assert.equal(result.costPriceRatio, 0.54);
  assert.equal(result.approvalStatus, "PENDING_SALES_MGR");

  const overBaseThreshold = resolveSalesRevisionApproval({ factoryCostVnd: 541, baseTargetPriceVnd: 1_000,
    proposedPriceVnd: 960, previousSalesMultiplier: 1, salesMultiplier: 0.96, totalOrderValueVnd: 243_000_000 });
  assert.equal(overBaseThreshold.approvalStatus, "PENDING_EXEC");
});

test("routes over-threshold or large-order revisions to Executive", () => {
  const lowMargin = resolveSalesRevisionApproval({ factoryCostVnd: 710, proposedPriceVnd: 1_000, previousSalesMultiplier: 1, salesMultiplier: 1, totalOrderValueVnd: 100_000 });
  const largeOrder = resolveSalesRevisionApproval({ factoryCostVnd: 550, proposedPriceVnd: 1_000, previousSalesMultiplier: 1, salesMultiplier: 1, totalOrderValueVnd: 500_000_000 });
  assert.equal(lowMargin.approvalStatus, "PENDING_EXEC");
  assert.equal(largeOrder.approvalStatus, "PENDING_EXEC");
});

test("routes a revision below factory cost to Executive instead of rejecting the input", () => {
  const result = resolveSalesRevisionApproval({ factoryCostVnd: 1_050, proposedPriceVnd: 1_000, previousSalesMultiplier: 1, salesMultiplier: 0.9, totalOrderValueVnd: 100_000 });
  assert.ok(Math.abs(result.costPriceRatio - 0.945) < 1e-9);
  assert.equal(result.approvalStatus, "PENDING_EXEC");
});
