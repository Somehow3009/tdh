import assert from "node:assert/strict";
import test from "node:test";
import { canSalesApproverAct, canSalesManagerDecide, isSalesApproverRole, salesApprovalStatusForSubmission, salesApprovalTargetRole, salesSubmissionNeedsTeamLead, DEFAULT_APPROVAL_POLICY, approvalPolicyFromSettings, loadApprovalPolicy } from "../services/approvalPolicy";
import { resolveRfqApprovalStatus } from "../services/costingEngine";

test("approval policy uses fixed Base Price and 5 percent Sales margins", () => {
  const configured = approvalPolicyFromSettings([]);
  assert.deepEqual(configured, {
    defaultSalesMargin: 1.05,
    basePriceThreshold: 1,
  });
  assert.deepEqual(approvalPolicyFromSettings([]), DEFAULT_APPROVAL_POLICY);
});

test("central approval resolver uses Base Price and 5 percent Sales margin", () => {
  assert.equal(resolveRfqApprovalStatus(1_000, 1_050), "AUTO_APPROVED");
  assert.equal(resolveRfqApprovalStatus(1_000, 1_049), "PENDING_SALES_MGR");
  assert.equal(resolveRfqApprovalStatus(1_000, 1_000), "PENDING_SALES_MGR");
  assert.equal(resolveRfqApprovalStatus(1_000, 999), "PENDING_EXEC");
});

test("live approval policy retains the fixed approval margins", async () => {
  const database = { systemSetting: { findMany: async () => [] } } as unknown as Parameters<typeof loadApprovalPolicy>[0];
  assert.deepEqual(await loadApprovalPolicy(database), DEFAULT_APPROVAL_POLICY);
});

test("approval policy ignores legacy database thresholds", () => {
  assert.deepEqual(approvalPolicyFromSettings([{ settingKey: "APPROVAL_EXECUTIVE_MIN_CONTRACT_VND", numberValue: 750_000_000 }]), DEFAULT_APPROVAL_POLICY);
});

test("Sales Manager decisions are available only in the Sales stage", () => {
  assert.equal(canSalesManagerDecide("PENDING_SALES_MGR", "SALES"), true);
  assert.equal(canSalesManagerDecide("PENDING_SALES_MGR", "TECHNICAL"), false);
  assert.equal(canSalesManagerDecide("PENDING_EXEC", "SALES"), false);
});

test("Team Lead and Sales Director are accepted as Sales approver roles", () => {
  assert.equal(isSalesApproverRole("SALES_TEAM_LEAD"), true);
  assert.equal(isSalesApproverRole("SALES_DIRECTOR"), true);
  assert.equal(isSalesApproverRole("SALES_STAFF"), false);
});

test("Sales approval preserves Executive exceptions and routes ordinary submitted quotes to Director", () => {
  assert.equal(salesApprovalStatusForSubmission("PENDING_EXEC"), "PENDING_EXEC");
  assert.equal(salesApprovalStatusForSubmission("PENDING_SALES_MGR"), "PENDING_SALES_MGR");
  assert.equal(salesApprovalStatusForSubmission("AUTO_APPROVED"), "PENDING_SALES_MGR");
  assert.equal(salesApprovalStatusForSubmission("PENDING_PRICING"), null);
  assert.equal(salesApprovalTargetRole("PENDING_EXEC"), "EXECUTIVE");
  assert.equal(salesApprovalTargetRole("PENDING_SALES_MGR"), "SALES_DIRECTOR");
  assert.equal(salesSubmissionNeedsTeamLead("SALES_STAFF"), true);
  assert.equal(salesSubmissionNeedsTeamLead("SALES_TEAM_LEAD"), false);
});

test("Only the assigned Team Lead acts first; the assigned Director acts after handoff", () => {
  assert.equal(canSalesApproverAct("SALES_TEAM_LEAD", "PENDING_EXEC", "SALES", "101", "101"), true);
  assert.equal(canSalesApproverAct("SALES_TEAM_LEAD", "PENDING_EXEC", "SALES", "102", "101"), false);
  assert.equal(canSalesApproverAct("SALES_DIRECTOR", "PENDING_EXEC", "SALES", "101", "101"), false);
  assert.equal(canSalesApproverAct("SALES_DIRECTOR", "PENDING_SALES_MGR", "SALES", "202", "202"), true);
});
