import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { createUserImportTemplate, generateTemporaryPassword, parseUserImportWorkbook, validateUserImportRows } from "../services/userProvisioning";

async function workbookBuffer(headers: string[], rows: unknown[][]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Users");
  sheet.addRow(headers);
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

test("generates a strong-looking unique temporary password without storing it in a fixture", () => {
  const first = generateTemporaryPassword();
  const second = generateTemporaryPassword();
  assert.match(first, /^Tdh-[A-Za-z0-9_-]{24}$/);
  assert.notEqual(first, second);
});

test("builds a blank user import template that does not create demo accounts when uploaded unchanged", async () => {
  const workbook = createUserImportTemplate();
  const parsed = await parseUserImportWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()));
  assert.equal(parsed.rows.length, 0);
  assert.deepEqual(parsed.issues, [{ row: 2, message: "File không có dòng tài khoản nào." }]);
});

test("parses and validates Excel user rows with department and role alignment", async () => {
  const buffer = await workbookBuffer(
    ["username", "fullName", "role", "departmentCode", "positionLevel", "managerUsername"],
    [["sales_lan", "Nguyễn Thị Lan", "SALES_STAFF", "SALES", "STAFF", "sales_mgr"]],
  );
  const parsed = await parseUserImportWorkbook(buffer);
  assert.deepEqual(parsed.issues, []);
  const validated = validateUserImportRows(parsed.rows, new Set());
  assert.deepEqual(validated.issues, []);
  assert.equal(validated.rows[0].username, "sales_lan");
  assert.equal(validated.rows[0].managerUsername, "sales_mgr");
});

test("rejects duplicate usernames and a role assigned to the wrong department", async () => {
  const buffer = await workbookBuffer(
    ["username", "fullName", "role", "departmentCode", "positionLevel"],
    [
      ["sales_lan", "Nguyễn Thị Lan", "SALES_STAFF", "SALES", "STAFF"],
      ["sales_lan", "Lan Nguyễn", "SALES_STAFF", "PRICING", "STAFF"],
    ],
  );
  const parsed = await parseUserImportWorkbook(buffer);
  const validated = validateUserImportRows(parsed.rows, new Set());
  assert.equal(validated.rows.length, 2);
  assert.ok(validated.issues.some((issue) => issue.message.includes("đã tồn tại hoặc bị lặp")));
  assert.ok(validated.issues.some((issue) => issue.message.includes("không khớp với role")));
});

test("rejects a username already present in the system", () => {
  const validated = validateUserImportRows([{ __rowNumber: "3", username: "SALES_LAN", fullName: "Lan Nguyễn", role: "SALES_STAFF", departmentCode: "SALES", positionLevel: "STAFF" }], new Set(["sales_lan"]));
  assert.ok(validated.issues.some((issue) => issue.message.includes("đã tồn tại")));
});

test("requires Sales Staff imports to name the Team Lead who owns their team", () => {
  const missingLead = validateUserImportRows([{
    __rowNumber: "2", username: "sales_lan", fullName: "Lan Nguyễn", role: "SALES_STAFF",
    departmentCode: "SALES", positionLevel: "STAFF",
  }], new Set());
  assert.ok(missingLead.issues.some((issue) => issue.message.includes("phải được gán")));

  const assignedLead = validateUserImportRows([{
    __rowNumber: "2", username: "sales_lan", fullName: "Lan Nguyễn", role: "SALES_STAFF",
    departmentCode: "SALES", positionLevel: "STAFF", managerUsername: "lead_lam",
  }], new Set());
  assert.equal(assignedLead.issues.length, 0);
});
