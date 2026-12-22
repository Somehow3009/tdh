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

test("payment terms use exactly two stages and can be omitted from an individual quotation", () => {
  const sixtyForty = salesTermsForQuotation({ deposit1Percent: 60, deposit2Percent: 25, deposit3Percent: 15 });
  const sixtyFortyClause = legalTermsFromSalesTerms(sixtyForty)[2];
  assert.equal(sixtyForty.deposit2Percent, 40);
  assert.equal(sixtyForty.deposit3Percent, null);
  assert.match(sixtyFortyClause, /Tạm ứng 60%/);
  assert.match(sixtyFortyClause, /phần giá trị còn lại trước khi giao hàng/);

  const withoutPayment = salesTermsForQuotation({ paymentTermsEnabled: false, deposit1Percent: 20 });
  const omittedTerms = legalTermsFromSalesTerms(withoutPayment);
  assert.equal(omittedTerms.length, 4);
  assert.ok(!omittedTerms.some((term) => term.startsWith(FORM_BG_TERMS[2])));
});

test("only advances below 40 percent require separate Sales Manager approval", () => {
  assert.equal(requiresSalesManagerPaymentApproval(salesTermsForQuotation({ deposit1Percent: 39.9 })), true);
  assert.equal(requiresSalesManagerPaymentApproval(salesTermsForQuotation({ deposit1Percent: 40 })), false);
  assert.equal(requiresSalesManagerPaymentApproval(salesTermsForQuotation({ deposit1Percent: 20, paymentTermsEnabled: false })), false);
});

test("payment approval only overrides auto-approved routes and keeps higher-priority approvals", () => {
  const belowForty = salesTermsForQuotation({ deposit1Percent: 30 });
  const atForty = salesTermsForQuotation({ deposit1Percent: 40 });
  assert.equal(applyPaymentApprovalRoute("AUTO_APPROVED", belowForty), "PENDING_SALES_MGR");
  assert.equal(applyPaymentApprovalRoute("APPROVED", belowForty), "PENDING_SALES_MGR");
  assert.equal(applyPaymentApprovalRoute("PENDING_EXEC", belowForty), "PENDING_EXEC");
  assert.equal(applyPaymentApprovalRoute("AUTO_APPROVED", atForty), "AUTO_APPROVED");
});

test("quotation inputs cannot replace fixed company clauses or create a third payment stage", () => {
  const terms = salesTermsForQuotation({
    transportTerms: "custom clause",
    progressTerms: "custom progress",
    otherTerms: ["custom other clause"],
    deposit1Percent: 70,
    deposit2Percent: 10,
    deposit3Percent: 20,
  });
  assert.equal(terms.transportTerms, FORM_BG_TERMS[0]);
  assert.equal(terms.progressTerms, FORM_BG_TERMS[4]);
  assert.deepEqual(terms.otherTerms, [FORM_BG_TERMS[1]]);
  assert.equal(terms.deposit2Percent, 30);
  assert.equal(terms.deposit3Percent, null);
  assert.throws(() => salesTermsForQuotation({ deposit1Percent: 101 }), /between 0 and 100/);
});
