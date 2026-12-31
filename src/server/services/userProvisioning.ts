import { randomBytes } from "node:crypto";
import ExcelJS from "exceljs";
import { DepartmentCode, PositionLevel, SystemRole } from "../../shared/domainEnums";

export type UserProvisioningRow = {
  username: string;
  fullName: string;
  role: SystemRole;
  departmentCode: DepartmentCode;
  positionLevel: PositionLevel;
  managerUsername: string | null;
  rowNumber: number;
};

export type UserImportIssue = { row: number; message: string };

const roleAssignment: Record<SystemRole, { departmentCode: DepartmentCode; positionLevel: PositionLevel }> = {
  SYSTEM_ADMIN: { departmentCode: DepartmentCode.ADMIN, positionLevel: PositionLevel.MANAGER },
  SALES_STAFF: { departmentCode: DepartmentCode.SALES, positionLevel: PositionLevel.STAFF },
  SALES_TEAM_LEAD: { departmentCode: DepartmentCode.SALES, positionLevel: PositionLevel.MANAGER },
  SALES_DIRECTOR: { departmentCode: DepartmentCode.SALES, positionLevel: PositionLevel.MANAGER },
  TECH_STAFF: { departmentCode: DepartmentCode.TECHNICAL, positionLevel: PositionLevel.STAFF },
  TECH_MANAGER: { departmentCode: DepartmentCode.TECHNICAL, positionLevel: PositionLevel.MANAGER },
  PRICING_STAFF: { departmentCode: DepartmentCode.PRICING, positionLevel: PositionLevel.STAFF },
  PRICING_MANAGER: { departmentCode: DepartmentCode.PRICING, positionLevel: PositionLevel.MANAGER },
  EXECUTIVE: { departmentCode: DepartmentCode.EXECUTIVE, positionLevel: PositionLevel.MANAGER },
  EXECUTIVE_APPROVER: { departmentCode: DepartmentCode.EXECUTIVE, positionLevel: PositionLevel.MANAGER },
};

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") return value.text.trim();
    if ("result" in value && (typeof value.result === "string" || typeof value.result === "number")) return String(value.result).trim();
  }
  return String(value).trim();
}

export async function parseUserImportWorkbook(buffer: Buffer): Promise<{ rows: Array<Record<string, string>>; issues: UserImportIssue[] }> {
  const workbook = new ExcelJS.Workbook();
  const data = Uint8Array.from(buffer);
  await workbook.xlsx.load(data.buffer as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { rows: [], issues: [{ row: 1, message: "File Excel không có worksheet." }] };

  const aliases: Record<string, string> = {
    username: "username", fullname: "fullName", "full name": "fullName", role: "role",
    departmentcode: "departmentCode", department: "departmentCode", positionlevel: "positionLevel", position: "positionLevel",
    managerusername: "managerUsername", "manager username": "managerUsername",
  };
  const headers = new Map<number, string>();
  sheet.getRow(1).eachCell((cell, column) => {
    const key = cellText(cell.value).toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    const normalized = aliases[key.replace(/\s/g, "")] ?? aliases[key];
    if (normalized) headers.set(column, normalized);
  });
  const required = ["username", "fullName", "role", "departmentCode", "positionLevel"];
  const available = new Set(headers.values());
  const missing = required.filter((header) => !available.has(header));
  if (missing.length) return { rows: [], issues: [{ row: 1, message: `Thiếu cột bắt buộc: ${missing.join(", ")}.` }] };

  const rows: Array<Record<string, string>> = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const values: Record<string, string> = {};
    for (const [column, key] of headers) values[key] = cellText(row.getCell(column).value);
    if (Object.values(values).some(Boolean)) rows.push({ ...values, __rowNumber: String(rowNumber) });
  });
  if (!rows.length) return { rows: [], issues: [{ row: 2, message: "File không có dòng tài khoản nào." }] };
  if (rows.length > 500) return { rows: [], issues: [{ row: 0, message: "Mỗi lần import tối đa 500 tài khoản." }] };
  return { rows, issues: [] };
}

export function validateUserImportRows(rawRows: Array<Record<string, string>>, existingUsernames: Set<string>) {
  const rows: UserProvisioningRow[] = [];
  const issues: UserImportIssue[] = [];
  const seen = new Set<string>();
  for (const raw of rawRows) {
    const rowNumber = Number(raw.__rowNumber) || 0;
    const username = (raw.username ?? "").trim().toLowerCase();
    const fullName = (raw.fullName ?? "").trim();
    const role = (raw.role ?? "").trim().toUpperCase() as SystemRole;
    const departmentCode = (raw.departmentCode ?? "").trim().toUpperCase() as DepartmentCode;
    const positionLevel = (raw.positionLevel ?? "").trim().toUpperCase() as PositionLevel;
    const managerUsername = (raw.managerUsername ?? "").trim().toLowerCase() || null;
    const issue = (message: string) => issues.push({ row: rowNumber, message });

    if (!/^[a-z0-9._-]{3,50}$/.test(username)) issue("Username cần 3–50 ký tự: chữ thường, số, dấu chấm, gạch ngang hoặc gạch dưới.");
    if (fullName.length < 2 || fullName.length > 120) issue("Họ tên cần từ 2 đến 120 ký tự.");
    if (!Object.values(SystemRole).includes(role)) issue("Role không hợp lệ.");
    if (!Object.values(DepartmentCode).includes(departmentCode)) issue("DepartmentCode không hợp lệ.");
    if (!Object.values(PositionLevel).includes(positionLevel)) issue("PositionLevel không hợp lệ.");
    if (Object.values(SystemRole).includes(role)) {
      const expected = roleAssignment[role];
      if (expected.departmentCode !== departmentCode || expected.positionLevel !== positionLevel) issue("Phòng ban/cấp bậc không khớp với role.");
    }
    if (role === SystemRole.SALES_STAFF && !managerUsername) issue("Nhân viên Kinh doanh phải được gán managerUsername của một Trưởng nhóm Kinh doanh.");
    if (managerUsername && positionLevel === PositionLevel.MANAGER) issue("Tài khoản quản lý không nhận managerUsername.");
    if (username && (existingUsernames.has(username) || seen.has(username))) issue("Username đã tồn tại hoặc bị lặp trong file.");
    if (username) seen.add(username);
    rows.push({ username, fullName, role, departmentCode, positionLevel, managerUsername, rowNumber });
  }
  return { rows, issues };
}

export function generateTemporaryPassword(): string {
  return `Tdh-${randomBytes(18).toString("base64url")}`;
}

export function createUserImportTemplate(): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "TD Shieldwood";
  const sheet = workbook.addWorksheet("Users");
  sheet.columns = [
    { header: "username", key: "username", width: 24 },
    { header: "fullName", key: "fullName", width: 32 },
    { header: "role", key: "role", width: 24 },
    { header: "departmentCode", key: "departmentCode", width: 20 },
    { header: "positionLevel", key: "positionLevel", width: 18 },
    { header: "managerUsername", key: "managerUsername", width: 24 },
  ];
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = "A1:F1";
  const guide = workbook.addWorksheet("Hướng dẫn");
  guide.addRows([
    ["Cột", "Quy tắc"],
    ["username", "3–50 ký tự; chữ thường, số, dấu chấm, gạch ngang hoặc gạch dưới; phải duy nhất."],
    ["fullName", "Họ tên 2–120 ký tự."],
    ["role", "SYSTEM_ADMIN, SALES_STAFF, SALES_TEAM_LEAD, SALES_DIRECTOR, TECH_STAFF, TECH_MANAGER, PRICING_STAFF, PRICING_MANAGER, EXECUTIVE."],
    ["departmentCode / positionLevel", "Phải khớp với role; xem hai dòng ví dụ."],
    ["managerUsername", "Bắt buộc với SALES_STAFF và phải trỏ tới SALES_TEAM_LEAD đang hoạt động; không áp dụng cho tài khoản quản lý."],
    ["Mật khẩu", "Không nhập mật khẩu trong file. Hệ thống sinh mật khẩu tạm và yêu cầu đổi khi đăng nhập đầu tiên."],
  ]);
  guide.getColumn(1).width = 30;
  guide.getColumn(2).width = 100;
  return workbook;
}
