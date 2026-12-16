import { Prisma, PrismaClient } from "@prisma/client";
import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import bcrypt from "bcryptjs";
import { DepartmentCode, PositionLevel, SystemRole } from "../../shared/domainEnums";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { createUserImportTemplate, generateTemporaryPassword, parseUserImportWorkbook, validateUserImportRows } from "../services/userProvisioning";
import { parseId } from "../utils/ids";

const prisma = new PrismaClient();
const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
router.use(requireAuth);

function isAdmin(request: AuthenticatedRequest): boolean { return request.auth?.role === "SYSTEM_ADMIN"; }
function isSchemaNotSynchronized(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === "P2022");
}
function requireSystemAdmin(request: AuthenticatedRequest, response: Response, next: NextFunction) {
  if (!isAdmin(request)) { response.status(403).json({ error: "System administrator role required" }); return; }
  next();
}

const expectedDepartment: Record<SystemRole, DepartmentCode> = {
  SYSTEM_ADMIN: DepartmentCode.ADMIN,
  SALES_STAFF: DepartmentCode.SALES, SALES_MANAGER: DepartmentCode.SALES,
  TECH_STAFF: DepartmentCode.TECHNICAL, TECH_MANAGER: DepartmentCode.TECHNICAL,
  PRICING_STAFF: DepartmentCode.PRICING, PRICING_MANAGER: DepartmentCode.PRICING,
  EXECUTIVE: DepartmentCode.EXECUTIVE,
};
const expectedPosition: Record<SystemRole, PositionLevel> = {
  SYSTEM_ADMIN: PositionLevel.MANAGER, SALES_STAFF: PositionLevel.STAFF, SALES_MANAGER: PositionLevel.MANAGER,
  TECH_STAFF: PositionLevel.STAFF, TECH_MANAGER: PositionLevel.MANAGER, PRICING_STAFF: PositionLevel.STAFF,
  PRICING_MANAGER: PositionLevel.MANAGER, EXECUTIVE: PositionLevel.MANAGER,
};

function uploadSingleUserFile(request: Request, response: Response, next: NextFunction) {
  upload.single("file")(request, response, (error: unknown) => {
    if (error) { response.status(400).json({ error: error instanceof Error ? error.message : "File Excel không hợp lệ." }); return; }
    next();
  });
}

router.get("/template.xlsx", async (request: AuthenticatedRequest, response) => {
  if (!isAdmin(request)) { response.status(403).json({ error: "System administrator role required" }); return; }
  const workbook = createUserImportTemplate();
  const buffer = await workbook.xlsx.writeBuffer();
  response.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  response.setHeader("Content-Disposition", "attachment; filename=tdh-user-import-template.xlsx");
  response.send(Buffer.from(buffer));
});

router.get("/", async (request: AuthenticatedRequest, response) => {
  if (!isAdmin(request)) { response.status(403).json({ error: "System administrator role required" }); return; }
  const page = Math.max(1, Number.parseInt(String(request.query.page ?? "1"), 10) || 1);
  const requestedLimit = request.query.limit ?? request.query.pageSize ?? "10";
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(String(requestedLimit), 10) || 10));
  const departmentCode = request.query.departmentCode;
  if (departmentCode !== undefined && !Object.values(DepartmentCode).includes(String(departmentCode) as DepartmentCode)) {
    response.status(400).json({ error: "Invalid departmentCode" }); return;
  }
  const where: Prisma.UserWhereInput = {};
  if (departmentCode) where.departmentCode = String(departmentCode) as DepartmentCode;
  if (request.query.positionLevel !== undefined) {
    if (!Object.values(PositionLevel).includes(String(request.query.positionLevel) as PositionLevel)) { response.status(400).json({ error: "Invalid positionLevel" }); return; }
    where.positionLevel = String(request.query.positionLevel) as PositionLevel;
  }
  if (request.query.isActive !== undefined) {
    if (!["true", "false"].includes(String(request.query.isActive))) { response.status(400).json({ error: "Invalid isActive" }); return; }
    where.isActive = String(request.query.isActive) === "true";
  }
  if (request.query.role !== undefined) {
    if (!Object.values(SystemRole).includes(String(request.query.role) as SystemRole)) { response.status(400).json({ error: "Invalid role" }); return; }
    where.role = String(request.query.role) as SystemRole;
  }
  const search = typeof request.query.search === "string" ? request.query.search.trim().slice(0, 120) : "";
  if (search) where.OR = [{ username: { contains: search } }, { fullName: { contains: search } }];
  try {
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where, orderBy: [{ departmentCode: "asc" }, { username: "asc" }], skip: (page - 1) * pageSize, take: pageSize,
        select: { id: true, username: true, fullName: true, role: true, departmentCode: true, positionLevel: true, managerId: true, isActive: true, mustChangePassword: true, passwordChangedAt: true, lastPasswordResetAt: true, manager: { select: { id: true, username: true, fullName: true } }, lastPasswordResetBy: { select: { id: true, username: true, fullName: true } } },
      }),
    ]);
    response.json({ users, pagination: { page, pageSize, limit: pageSize, total, pages: Math.ceil(total / pageSize) } });
  } catch (error) {
    if (isSchemaNotSynchronized(error)) {
      response.status(503).json({ error: "CSDL chưa được đồng bộ các trường quản lý mật khẩu. Cần sao lưu và đồng bộ schema trước khi dùng Quản lý người dùng." });
      return;
    }
    response.status(500).json({ error: "Không tải được danh sách tài khoản." });
  }
});

router.post("/", async (request: AuthenticatedRequest, response) => {
  if (!isAdmin(request)) { response.status(403).json({ error: "System administrator role required" }); return; }
  const { username, fullName, role, departmentCode, positionLevel, managerId } = request.body ?? {};
  const parsedManagerId = managerId === undefined || managerId === null ? null : parseId(managerId);
  const normalizedUsername = typeof username === "string" ? username.trim().toLowerCase() : "";
  if (!/^[a-z0-9._-]{3,50}$/.test(normalizedUsername) || typeof fullName !== "string" || fullName.trim().length < 2 || fullName.trim().length > 120
    || !Object.values(SystemRole).includes(role) || !Object.values(DepartmentCode).includes(departmentCode) || !Object.values(PositionLevel).includes(positionLevel)
    || expectedDepartment[role as SystemRole] !== departmentCode || expectedPosition[role as SystemRole] !== positionLevel
    || (managerId !== undefined && managerId !== null && parsedManagerId === null)) {
    response.status(400).json({ error: "Kiểm tra username, họ tên, role, phòng ban, cấp bậc và quản lý." }); return;
  }
  try {
    if (parsedManagerId !== null) {
      const manager = await prisma.user.findUnique({ where: { id: parsedManagerId }, select: { departmentCode: true, positionLevel: true, isActive: true } });
      if (!manager || !manager.isActive || manager.positionLevel !== PositionLevel.MANAGER || manager.departmentCode !== departmentCode) {
        response.status(400).json({ error: "Quản lý phải là tài khoản đang hoạt động cùng phòng ban." }); return;
      }
    }
    const temporaryPassword = generateTemporaryPassword();
    const now = new Date();
    const user = await prisma.user.create({
      data: { username: normalizedUsername, fullName: fullName.trim(), role, departmentCode, positionLevel,
        passwordHash: await bcrypt.hash(temporaryPassword, 12), managerId: parsedManagerId, mustChangePassword: true,
        lastPasswordResetAt: now, lastPasswordResetById: request.auth!.userId },
      select: { id: true, username: true, fullName: true, role: true, departmentCode: true, positionLevel: true, managerId: true, isActive: true, mustChangePassword: true, createdAt: true },
    });
    response.status(201).json({ user, temporaryPassword });
  } catch {
    response.status(409).json({ error: "Username đã tồn tại hoặc quản lý không hợp lệ." });
  }
});

router.post("/import", requireSystemAdmin, uploadSingleUserFile, async (request: AuthenticatedRequest, response) => {
  const file = request.file;
  if (!file || !/\.xlsx$/i.test(file.originalname)) { response.status(400).json({ error: "Chọn file .xlsx theo mẫu quản lý người dùng." }); return; }
  try {
    const parsed = await parseUserImportWorkbook(file.buffer);
    if (parsed.issues.length) { response.status(400).json({ error: "Không đọc được file Excel.", issues: parsed.issues }); return; }
    const existing = await prisma.user.findMany({ select: { username: true } });
    const normalized = validateUserImportRows(parsed.rows, new Set(existing.map((user) => user.username.toLowerCase())));
    const importedManagers = new Map(normalized.rows.filter((row) => row.positionLevel === PositionLevel.MANAGER).map((row) => [row.username, row]));
    const requestedManagers = [...new Set(normalized.rows.map((row) => row.managerUsername).filter((value): value is string => Boolean(value)))];
    const existingManagers = requestedManagers.length ? await prisma.user.findMany({ where: { username: { in: requestedManagers } }, select: { id: true, username: true, departmentCode: true, positionLevel: true, isActive: true } }) : [];
    const managerByUsername = new Map(existingManagers.map((manager) => [manager.username.toLowerCase(), manager]));
    for (const row of normalized.rows) {
      if (!row.managerUsername) continue;
      const manager = managerByUsername.get(row.managerUsername);
      const importedManager = importedManagers.get(row.managerUsername);
      const validExisting = manager?.isActive && manager.positionLevel === PositionLevel.MANAGER && manager.departmentCode === row.departmentCode;
      const validImported = importedManager?.departmentCode === row.departmentCode;
      if (!validExisting && !validImported) normalized.issues.push({ row: row.rowNumber, message: "managerUsername phải là quản lý đang hoạt động cùng phòng ban (có sẵn hoặc trong file)." });
    }
    if (normalized.issues.length) { response.status(400).json({ error: "File có dữ liệu chưa hợp lệ; chưa tạo tài khoản nào.", issues: normalized.issues }); return; }

    const credentials = new Map(normalized.rows.map((row) => [row.username, generateTemporaryPassword()]));
    const now = new Date();
    const created = await prisma.$transaction(async (tx) => {
      const createdByUsername = new Map<string, { id: bigint; username: string }>();
      const createRow = async (row: typeof normalized.rows[number]) => {
        const managerId = row.managerUsername ? (createdByUsername.get(row.managerUsername)?.id ?? managerByUsername.get(row.managerUsername)?.id ?? null) : null;
        const user = await tx.user.create({ data: {
          username: row.username, fullName: row.fullName, role: row.role, departmentCode: row.departmentCode, positionLevel: row.positionLevel,
          managerId, passwordHash: await bcrypt.hash(credentials.get(row.username)!, 12), mustChangePassword: true,
          lastPasswordResetAt: now, lastPasswordResetById: request.auth!.userId,
        }, select: { id: true, username: true, fullName: true, role: true, departmentCode: true, positionLevel: true, isActive: true, mustChangePassword: true } });
        createdByUsername.set(user.username, { id: user.id, username: user.username });
        return user;
      };
      const managers = normalized.rows.filter((row) => row.positionLevel === PositionLevel.MANAGER);
      const staff = normalized.rows.filter((row) => row.positionLevel === PositionLevel.STAFF);
      const result = [];
      for (const row of managers) result.push(await createRow(row));
      for (const row of staff) result.push(await createRow(row));
      return result;
    });
    response.status(201).json({ createdCount: created.length, users: created, credentials: created.map((user) => ({ username: user.username, fullName: user.fullName, temporaryPassword: credentials.get(user.username)! })) });
  } catch (error) {
    response.status(400).json({ error: error instanceof Error ? error.message : "Import thất bại; dữ liệu đã được rollback." });
  }
});

router.patch("/:id/status", async (request: AuthenticatedRequest, response) => {
  if (!isAdmin(request)) { response.status(403).json({ error: "System administrator role required" }); return; }
  const id = parseId(request.params.id);
  const { isActive, resetPassword } = request.body ?? {};
  if (id === null || (isActive === undefined && resetPassword === undefined)
    || (isActive !== undefined && typeof isActive !== "boolean") || (resetPassword !== undefined && resetPassword !== true)) {
    response.status(400).json({ error: "Cung cấp trạng thái hợp lệ và/hoặc resetPassword: true." }); return;
  }
  try {
    if (isActive === false && id === request.auth!.userId) { response.status(400).json({ error: "Không thể khóa tài khoản đang đăng nhập." }); return; }
    if (isActive === false) {
      const target = await prisma.user.findUnique({ where: { id }, select: { role: true, isActive: true } });
      if (target?.role === SystemRole.SYSTEM_ADMIN && target.isActive) {
        const activeAdmins = await prisma.user.count({ where: { role: SystemRole.SYSTEM_ADMIN, isActive: true } });
        if (activeAdmins <= 1) { response.status(409).json({ error: "Phải duy trì ít nhất một quản trị viên đang hoạt động." }); return; }
      }
    }
    const temporaryPassword = resetPassword ? generateTemporaryPassword() : undefined;
    const resetAt = temporaryPassword ? new Date() : undefined;
    const user = await prisma.user.update({
      where: { id },
      data: {
        ...(isActive !== undefined ? { isActive } : {}),
        ...(temporaryPassword ? { passwordHash: await bcrypt.hash(temporaryPassword, 12), mustChangePassword: true, passwordChangedAt: resetAt, lastPasswordResetAt: resetAt, lastPasswordResetById: request.auth!.userId } : {}),
      },
      select: { id: true, username: true, fullName: true, role: true, departmentCode: true, positionLevel: true, isActive: true, mustChangePassword: true, lastPasswordResetAt: true },
    });
    response.json({ user, ...(temporaryPassword ? { temporaryPassword } : {}) });
  } catch {
    response.status(404).json({ error: "Không tìm thấy tài khoản." });
  }
});

export default router;
