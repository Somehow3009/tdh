import assert from "node:assert/strict";
import test from "node:test";
import { canSalesManagerDecide, DEFAULT_APPROVAL_POLICY, approvalPolicyFromSettings, loadApprovalPolicy } from "../services/approvalPolicy";
import { resolveRfqApprovalStatus } from "../services/costingEngine";

test("approval policy reads configured database settings and retains compatibility defaults", () => {
  const configured = approvalPolicyFromSettings([
    { settingKey: "APPROVAL_MAX_BASELINE_COST_PRICE_RATIO", numberValue: 0.56 },
    { settingKey: "APPROVAL_EXECUTIVE_MIN_MULTIPLIER", numberValue: 0.9 },
    { settingKey: "APPROVAL_EXECUTIVE_MIN_CONTRACT_VND", numberValue: 750_000_000 },
    { settingKey: "APPROVAL_MANAGER_MAX_FACTORY_COST_INCREASE_PERCENT", numberValue: 7 },
  ]);
  assert.deepEqual(configured, {
    maxBaselineCostPriceRatio: 0.56,
    executiveMinMultiplier: 0.9,
    executiveMinContractVnd: 750_000_000,
    managerMaxFactoryCostIncreasePercent: 7,
  });
  assert.deepEqual(approvalPolicyFromSettings([]), DEFAULT_APPROVAL_POLICY);
});

test("central approval resolver applies the configured thresholds without rounding inputs", () => {
  const policy = { maxBaselineCostPriceRatio: 0.56, executiveMinMultiplier: 0.9,
    executiveMinContractVnd: 750_000_000, managerMaxFactoryCostIncreasePercent: 7 };
  assert.equal(resolveRfqApprovalStatus(0.55, 0.92, 100_000, policy), "PENDING_SALES_MGR");
  assert.equal(resolveRfqApprovalStatus(0.55, 0.899999, 100_000, policy), "PENDING_EXEC");
  assert.equal(resolveRfqApprovalStatus(0.5600001, 1, 100_000, policy), "PENDING_EXEC");
  assert.equal(resolveRfqApprovalStatus(0.5600000001, 1, 100_000, policy), "PENDING_EXEC");
  assert.equal(resolveRfqApprovalStatus(0.56, 1, 750_000_000, policy), "PENDING_EXEC");
  assert.equal(resolveRfqApprovalStatus(0.54, 1, 749_999_999, policy, 7), "PENDING_SALES_MGR");
  assert.equal(resolveRfqApprovalStatus(0.54, 1, 100_000, policy, 7.0001), "PENDING_EXEC");
});

test("live approval policy follows the Master Cost/Price anchor without a separate policy override", async () => {
  const database = { systemSetting: { findMany: async () => [
    { settingKey: "COST_PRICE_RATIO", numberValue: 0.56 },
  ] } } as unknown as Parameters<typeof loadApprovalPolicy>[0];
  assert.equal((await loadApprovalPolicy(database)).maxBaselineCostPriceRatio, 0.56);
});

test("approval policy rejects invalid configured values instead of silently accepting them", () => {
  assert.throws(() => approvalPolicyFromSettings([{ settingKey: "APPROVAL_MAX_BASELINE_COST_PRICE_RATIO", numberValue: 1.1 }]), RangeError);
  assert.throws(() => approvalPolicyFromSettings([{ settingKey: "APPROVAL_EXECUTIVE_MIN_MULTIPLIER", numberValue: 1 }]), RangeError);
});

test("Sales Manager decisions are available only in the Sales stage", () => {
  assert.equal(canSalesManagerDecide("PENDING_SALES_MGR", "SALES"), true);
  assert.equal(canSalesManagerDecide("PENDING_SALES_MGR", "TECHNICAL"), false);
  assert.equal(canSalesManagerDecide("PENDING_EXEC", "SALES"), false);
});
