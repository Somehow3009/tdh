import assert from "node:assert/strict";
import test from "node:test";
import { canCreateQuotation, canModifyOwnQuotation, canReviseQuotationStatus, salesManagerApprovalScope, salesManagerQuotationScope } from "../services/quotationPermissions";

test("only Sales Staff can create a new quotation", () => {
  assert.equal(canCreateQuotation("SALES_STAFF"), true);
  assert.equal(canCreateQuotation("SALES_MANAGER"), false);
  assert.equal(canCreateQuotation("EXECUTIVE"), false);
});

test("Sales Manager quotation visibility is scoped to the entire Sales department", () => {
  assert.deepEqual(salesManagerQuotationScope(), {
    createdBy: { departmentCode: "SALES" },
  });
});

test("Sales Manager approval queue only includes active Sales-stage RFQs assigned to the manager", () => {
  const managerId = 101n;
  assert.deepEqual(salesManagerApprovalScope(managerId, false), {
    approvalStatus: "PENDING_SALES_MGR",
    currentStageDepartment: "SALES",
    completedAt: null,
    createdBy: { departmentCode: "SALES" },
    OR: [
      { assignedManagerId: managerId },
      { assignedManagerId: null, createdBy: { managerId } },
    ],
  });
  assert.deepEqual(salesManagerApprovalScope(managerId, true).OR, [
    { assignedManagerId: managerId },
    { assignedManagerId: null, createdBy: { managerId } },
    { assignedManagerId: null, createdBy: { managerId: null } },
  ]);
});

test("only the Sales Staff member who created a quotation can revise it or record its deal outcome", () => {
  const ownerId = 101n;
  const otherSalesUserId = 102n;

  assert.equal(canModifyOwnQuotation("SALES_STAFF", ownerId, ownerId), true);
  assert.equal(canModifyOwnQuotation("SALES_STAFF", otherSalesUserId, ownerId), false);
  assert.equal(canModifyOwnQuotation("SALES_MANAGER", ownerId, ownerId), false);
  assert.equal(canModifyOwnQuotation("SALES_MANAGER", otherSalesUserId, ownerId), false);
});

test("won and lost quotations are read-only while active statuses keep their revision rules", () => {
  assert.equal(canReviseQuotationStatus("WON"), false);
  assert.equal(canReviseQuotationStatus("LOST"), false);
  assert.equal(canReviseQuotationStatus("APPROVED"), true);
});
