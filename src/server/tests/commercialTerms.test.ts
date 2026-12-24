import assert from "node:assert/strict";
import test from "node:test";
import {
  FORM_BG_TERMS,
  applyPaymentApprovalRoute,
  legalTermsFromSalesTerms,
  requiresSalesManagerPaymentApproval,
  salesTermsForQuotation,
  SYSTEM_DEFAULT_SALES_TERMS,
} from "../services/commercialTerms";

test("company quotation terms use the five clauses from the official quotation form", () => {
  assert.equal(FORM_BG_TERMS.length, 5);
  assert.deepEqual(legalTermsFromSalesTerms(SYSTEM_DEFAULT_SALES_TERMS).map((term) => term.split("\n")[0]), [...FORM_BG_TERMS]);
  assert.equal(SYSTEM_DEFAULT_SALES_TERMS.deposit1Percent, 50);
  assert.equal(SYSTEM_DEFAULT_SALES_TERMS.deposit2Percent, 50);
  assert.equal(SYSTEM_DEFAULT_SALES_TERMS.deposit3Percent, null);
});

test("payment terms always include exactly two stages and cannot be disabled", () => {
  const sixtyForty = salesTermsForQuotation({ deposit1Percent: 60, deposit2Percent: 25, deposit3Percent: 15 });
  const sixtyFortyClause = legalTermsFromSalesTerms(sixtyForty)[2];
  assert.equal(sixtyForty.deposit2Percent, 40);
  assert.equal(sixtyForty.deposit3Percent, null);
  assert.match(sixtyFortyClause, /Tạm ứng 60%/);
  assert.match(sixtyFortyClause, /phần giá trị còn lại trước khi giao hàng/);

  const mandatoryPayment = salesTermsForQuotation({ paymentTermsEnabled: false, deposit1Percent: 20 });
  const mandatoryTerms = legalTermsFromSalesTerms(mandatoryPayment);
  assert.equal(mandatoryPayment.paymentTermsEnabled, true);
  assert.equal(mandatoryTerms.length, 5);
  assert.ok(mandatoryTerms[2].startsWith(FORM_BG_TERMS[2]));
  assert.match(mandatoryTerms[2], /Tạm ứng 20%/);
  const historicalTerms = { ...mandatoryPayment, paymentTermsEnabled: false };
  assert.equal(legalTermsFromSalesTerms(historicalTerms).length, 4);
  assert.equal(requiresSalesManagerPaymentApproval(historicalTerms), false);
});

test("only advances below 50 percent require separate Sales Manager approval", () => {
  assert.equal(requiresSalesManagerPaymentApproval(salesTermsForQuotation({ deposit1Percent: 49.9 })), true);
  assert.equal(requiresSalesManagerPaymentApproval(salesTermsForQuotation({ deposit1Percent: 50 })), false);
  assert.equal(requiresSalesManagerPaymentApproval(salesTermsForQuotation({ deposit1Percent: 50.1 })), false);
  assert.equal(requiresSalesManagerPaymentApproval(salesTermsForQuotation({ deposit1Percent: 20, paymentTermsEnabled: false })), true);
});

test("payment approval only overrides auto-approved routes and keeps higher-priority approvals", () => {
  const belowThreshold = salesTermsForQuotation({ deposit1Percent: 49.9 });
  const atThreshold = salesTermsForQuotation({ deposit1Percent: 50 });
  assert.equal(applyPaymentApprovalRoute("AUTO_APPROVED", belowThreshold), "PENDING_SALES_MGR");
  assert.equal(applyPaymentApprovalRoute("APPROVED", belowThreshold), "PENDING_SALES_MGR");
  assert.equal(applyPaymentApprovalRoute("PENDING_EXEC", belowThreshold), "PENDING_EXEC");
  assert.equal(applyPaymentApprovalRoute("AUTO_APPROVED", atThreshold), "AUTO_APPROVED");
});

test("commercial terms can be customized while payment stays two-stage", () => {
  const terms = salesTermsForQuotation({
    transportTerms: "custom clause",
    progressTerms: "custom progress",
    otherTerms: ["custom other clause"],
    deposit1Percent: 70,
    deposit2Percent: 10,
    deposit3Percent: 20,
  });
  assert.equal(terms.transportTerms, "custom clause");
  assert.equal(terms.progressTerms, "custom progress");
  assert.deepEqual(terms.otherTerms, ["custom other clause"]);
  assert.equal(terms.deposit2Percent, 30);
  assert.equal(terms.deposit3Percent, null);
  assert.throws(() => salesTermsForQuotation({ deposit1Percent: 101 }), /between 0 and 100/);
});
