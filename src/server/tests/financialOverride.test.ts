import assert from "node:assert/strict";
import test from "node:test";
import { calculateFactoryCostVariance, calculateFinancialOverride, resolveOverrideApprovalStatus } from "../services/financialOverride";

test("financial override balances materials against labor, overhead and 35% gross margin", () => {
  const result = calculateFinancialOverride({
    directMaterialCostVnd: 500_000, costPriceRatio: 0.54, exchangeRateUsd: 26_100,
    laborRatePercent: 7.5, overheadRatePercent: 3.5, salesMultiplier: 1, areaSqm: 100,
  });
  assert.equal(result.directLaborCostVnd, 69_444);
  assert.equal(result.factoryOverheadCostVnd, 32_407);
  assert.equal(result.totalFactoryCostVnd, 601_852);
  assert.equal(result.baseTargetPriceVnd, 925_000);
  assert.equal(result.baselineCostPriceRatio, 0.54);
  assert.ok(Math.abs(result.grossMarginPercent - 35) < 1e-10);
  assert.equal(result.proposedPriceVnd, result.baseTargetPriceVnd);
  assert.equal(result.approvalStatus, "AUTO_APPROVED");
});

test("financial override routes discounts and large orders while preserving the 54% direct-material anchor", () => {
  const input = { directMaterialCostVnd: 500_000, exchangeRateUsd: 26_100, laborRatePercent: 7.5, overheadRatePercent: 3.5, areaSqm: 100 };
  assert.equal(calculateFinancialOverride({ ...input, costPriceRatio: 0.54, salesMultiplier: 0.97 }).approvalStatus, "PENDING_SALES_MGR");
  assert.equal(calculateFinancialOverride({ ...input, costPriceRatio: 0.52, salesMultiplier: 1 }).approvalStatus, "AUTO_APPROVED");
  assert.equal(calculateFinancialOverride({ ...input, costPriceRatio: 0.54, laborRatePercent: 6.3, salesMultiplier: 1 }).approvalStatus, "AUTO_APPROVED");
  assert.equal(calculateFinancialOverride({ ...input, costPriceRatio: 0.541, salesMultiplier: 1 }).approvalStatus, "PENDING_EXEC");
  assert.equal(calculateFinancialOverride({ ...input, costPriceRatio: 0.54, laborRatePercent: 8.5, salesMultiplier: 1 }).approvalStatus, "AUTO_APPROVED");
  assert.equal(calculateFinancialOverride({ ...input, costPriceRatio: 0.54, salesMultiplier: 1, areaSqm: 550 }).approvalStatus, "PENDING_EXEC");
});

test("financial override accepts and applies the database approval policy", () => {
  const result = calculateFinancialOverride({ directMaterialCostVnd: 500_000, costPriceRatio: 0.54, exchangeRateUsd: 26_100,
    laborRatePercent: 7.5, overheadRatePercent: 3.5, salesMultiplier: 1, areaSqm: 100,
    approvalPolicy: { maxBaselineCostPriceRatio: 0.55, executiveMinMultiplier: 0.9,
      executiveMinContractVnd: 750_000_000, managerMaxFactoryCostIncreasePercent: 7 } });
  assert.equal(result.approvalStatus, "AUTO_APPROVED");
});

test("version variance calculates VND and percentage changes, including zero baseline", () => {
  assert.deepEqual(calculateFactoryCostVariance(700_000, 770_000), {
    previousVnd: 700_000, currentVnd: 770_000, deltaVnd: 70_000, deltaPercent: 10,
  });
  assert.deepEqual(calculateFactoryCostVariance(0, 100), {
    previousVnd: 0, currentVnd: 100, deltaVnd: 100, deltaPercent: 0,
  });
  assert.throws(() => calculateFactoryCostVariance(-1, 0), RangeError);
});

test("override routing sends a price increase up to exactly 5% to Sales Manager", () => {
  assert.equal(resolveOverrideApprovalStatus({ baselineCostPriceRatio: 0.54, salesMultiplier: 1, totalOrderValueVnd: 100_000_000,
    previousFactoryCostVnd: 1_000_000, currentFactoryCostVnd: 1_050_000 }), "PENDING_SALES_MGR");
  assert.equal(resolveOverrideApprovalStatus({ baselineCostPriceRatio: 0.54, salesMultiplier: 1, totalOrderValueVnd: 100_000_000,
    previousFactoryCostVnd: 1_000_000, currentFactoryCostVnd: 1_050_001 }), "PENDING_EXEC");
});

test("discount, baseline risk and contract size retain Executive precedence over small increases", () => {
  const base = { baselineCostPriceRatio: 0.54, salesMultiplier: 1, totalOrderValueVnd: 100_000_000,
    previousFactoryCostVnd: 1_000_000, currentFactoryCostVnd: 1_010_000 };
  assert.equal(resolveOverrideApprovalStatus({ ...base, salesMultiplier: 0.949 }), "PENDING_EXEC");
  assert.equal(resolveOverrideApprovalStatus({ ...base, baselineCostPriceRatio: 0.5401 }), "PENDING_EXEC");
  assert.equal(resolveOverrideApprovalStatus({ ...base, totalOrderValueVnd: 500_000_000 }), "PENDING_EXEC");
  assert.equal(resolveOverrideApprovalStatus({ ...base, currentFactoryCostVnd: 1_000_000 }), "AUTO_APPROVED");
});

test("financial override applies prior-version increase routing and rounds derived amounts", () => {
  const unrounded = calculateFinancialOverride({ directMaterialCostVnd: 500_000, costPriceRatio: 0.54, exchangeRateUsd: 26_100,
    laborRatePercent: 7.5, overheadRatePercent: 3.5, salesMultiplier: 1, areaSqm: 100, previousFactoryCostVnd: 570_000 });
  assert.equal(Number.isInteger(unrounded.totalFactoryCostVnd), true);
  assert.equal(Number.isInteger(unrounded.directLaborCostVnd), true);
  assert.equal(unrounded.approvalStatus, "PENDING_EXEC");
});

test("financial override rejects invalid ratios and rates", () => {
  assert.throws(() => calculateFinancialOverride({ directMaterialCostVnd: 100, costPriceRatio: 0, exchangeRateUsd: 26_100, laborRatePercent: 7.5, overheadRatePercent: 3.5, salesMultiplier: 1, areaSqm: 10 }), RangeError);
  assert.throws(() => calculateFinancialOverride({ directMaterialCostVnd: 100, costPriceRatio: 0.54, exchangeRateUsd: 0, laborRatePercent: 7.5, overheadRatePercent: 3.5, salesMultiplier: 1, areaSqm: 10 }), RangeError);
});
