import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSystemRole, SystemRole } from "../../shared/domainEnums";
import { canCreateQuotation, canModifyOwnQuotation, canReviseQuotationStatus, delegatedQuotationScope, salesDirectorApprovalScope, salesDirectorQuotationScope, salesTeamLeadApprovalScope, salesTeamLeadQuotationScope } from "../services/quotationPermissions";

test("Sales role set excludes legacy manager role while normalizing old records to Director", () => {
  assert.deepEqual(Object.values(SystemRole).filter((role) => role.startsWith("SALES_")), [
    "SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR",
  ]);
  assert.equal(normalizeSystemRole("SALES_MANAGER"), "SALES_DIRECTOR");
});

test("Sales Staff and Team Lead can create quotations, but Director cannot", () => {
  assert.equal(canCreateQuotation("SALES_STAFF"), true);
  assert.equal(canCreateQuotation("SALES_TEAM_LEAD"), true);
  assert.equal(canCreateQuotation("SALES_DIRECTOR"), false);
  assert.equal(canCreateQuotation("EXECUTIVE"), false);
});

test("Sales Team Lead visibility is scoped to Sales Staff assigned to that lead", () => {
  assert.deepEqual(salesTeamLeadQuotationScope(101n), {
    createdBy: { departmentCode: "SALES", managerId: 101n },
  });
});

test("Sales Team Lead approval queue contains only assigned Sales-stage team requests", () => {
  assert.deepEqual(salesTeamLeadApprovalScope(101n), {
    approvalStatus: { in: ["PENDING_SALES_MGR", "PENDING_EXEC"] },
    currentStageDepartment: "SALES",
    completedAt: null,
    assignedManagerId: 101n,
    createdBy: { departmentCode: "SALES", managerId: 101n },
  });
});

test("Sales Director visibility includes the whole Sales department", () => {
  assert.deepEqual(salesDirectorQuotationScope(), {
    createdBy: { departmentCode: "SALES" },
  });
});

test("delegated visibility can include additional team leads", () => {
  assert.deepEqual(delegatedQuotationScope(101n, [102n, 103n]), {
    createdBy: { departmentCode: "SALES", managerId: { in: [101n, 102n, 103n] } },
  });
});

test("Sales Director approval queue includes only active Sales-stage RFQs in its assigned scope", () => {
  const directorId = 101n;
  assert.deepEqual(salesDirectorApprovalScope(directorId, false), {
    approvalStatus: "PENDING_SALES_MGR",
    currentStageDepartment: "SALES",
    completedAt: null,
    createdBy: { departmentCode: "SALES" },
    OR: [
      { assignedManagerId: directorId },
      { assignedManagerId: null, createdBy: { managerId: directorId } },
    ],
  });
  assert.deepEqual(salesDirectorApprovalScope(directorId, true).OR, [
    { assignedManagerId: directorId },
    { assignedManagerId: null, createdBy: { managerId: directorId } },
    { assignedManagerId: null, createdBy: { managerId: null } },
  ]);
});

test("only the quotation owner can modify their quotation", () => {
  const ownerId = 101n;
  assert.equal(canModifyOwnQuotation("SALES_STAFF", ownerId, ownerId), true);
  assert.equal(canModifyOwnQuotation("SALES_STAFF", 102n, ownerId), false);
  assert.equal(canModifyOwnQuotation("SALES_TEAM_LEAD", ownerId, ownerId), true);
  assert.equal(canModifyOwnQuotation("SALES_DIRECTOR", ownerId, ownerId), false);
});

test("won and lost quotations are read-only while active statuses keep their revision rules", () => {
  assert.equal(canReviseQuotationStatus("WON"), false);
  assert.equal(canReviseQuotationStatus("LOST"), false);
  assert.equal(canReviseQuotationStatus("APPROVED"), true);
});
