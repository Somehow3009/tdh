import { Prisma, PrismaClient } from "@prisma/client";
import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import bcrypt from "bcryptjs";
import { DepartmentCode, normalizeSystemRole, PositionLevel, SystemRole } from "../../shared/domainEnums";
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
  SALES_STAFF: DepartmentCode.SALES,
  SALES_TEAM_LEAD: DepartmentCode.SALES, SALES_DIRECTOR: DepartmentCode.SALES,
  TECH_STAFF: DepartmentCode.TECHNICAL, TECH_MANAGER: DepartmentCode.TECHNICAL,
  PRICING_STAFF: DepartmentCode.PRICING, PRICING_MANAGER: DepartmentCode.PRICING,
  EXECUTIVE: DepartmentCode.EXECUTIVE, EXECUTIVE_APPROVER: DepartmentCode.EXECUTIVE,
};
const expectedPosition: Record<SystemRole, PositionLevel> = {
  SYSTEM_ADMIN: PositionLevel.LEVEL_1,
  SALES_STAFF: PositionLevel.LEVEL_3,
  SALES_TEAM_LEAD: PositionLevel.LEVEL_2, SALES_DIRECTOR: PositionLevel.LEVEL_1,
  TECH_STAFF: PositionLevel.LEVEL_3, TECH_MANAGER: PositionLevel.LEVEL_2,
  PRICING_STAFF: PositionLevel.LEVEL_3, PRICING_MANAGER: PositionLevel.LEVEL_1,
  EXECUTIVE: PositionLevel.LEVEL_1, EXECUTIVE_APPROVER: PositionLevel.LEVEL_1,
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
  const includeDeleted = String(request.query.includeDeleted ?? "false") === "true";
  if (!includeDeleted) where.deletedAt = null;
  try {
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where, orderBy: [{ departmentCode: "asc" }, { username: "asc" }], skip: (page - 1) * pageSize, take: pageSize,
        select: { id: true, username: true, recipientEmail: true, fullName: true, role: true, departmentCode: true, positionLevel: true, managerId: true, isActive: true, mustChangePassword: true, passwordChangedAt: true, lastPasswordResetAt: true, deletedAt: true, deletedById: true, deletedBy: { select: { id: true, username: true, fullName: true } }, manager: { select: { id: true, username: true, fullName: true } }, lastPasswordResetBy: { select: { id: true, username: true, fullName: true } } },
      }),
    ]);
    response.json({ users: users.map((user) => ({ ...user, role: normalizeSystemRole(user.role) ?? user.role })), pagination: { page, pageSize, limit: pageSize, total, pages: Math.ceil(total / pageSize) } });
  } catch (error) {
    if (isSchemaNotSynchronized(error)) {
      response.status(503).json({ error: "CSDL chưa được đồng bộ các trường quản lý mật khẩu. Cần sao lưu và đồng bộ schema trước khi dùng Quản lý người dùng." });
      return;
    }
    response.status(500).json({ error: "Không tải được danh sách tài khoản." });
  }
});

router.get("/export.csv", requireSystemAdmin, async (request: AuthenticatedRequest, response) => {
  try {
    const users = await prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: [{ departmentCode: "asc" }, { username: "asc" }],
      select: { id: true, username: true, fullName: true, role: true, departmentCode: true, positionLevel: true, isActive: true, managerId: true, manager: { select: { username: true, fullName: true } }, mustChangePassword: true, lastPasswordResetAt: true },
    });
    const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const lines = [
      ["id", "username", "fullName", "role", "departmentCode", "positionLevel", "isActive", "managerUsername", "managerFullName", "mustChangePassword", "lastPasswordResetAt"].join(","),
      ...users.map((user) => [
        user.id.toString(), user.username, user.fullName, normalizeSystemRole(user.role) ?? user.role,
        user.departmentCode, user.positionLevel, user.isActive ? "true" : "false",
        user.manager?.username ?? "", user.manager?.fullName ?? "", user.mustChangePassword ? "true" : "false",
        user.lastPasswordResetAt?.toISOString() ?? "",
      ].map(escape).join(",")),
    ];
    response.setHeader("Content-Type", "text/csv; charset=utf-8");
    response.setHeader("Content-Disposition", 'attachment; filename="tdh-users.csv"');
    response.send(`\uFEFF${lines.join("\r\n")}`);
  } catch {
    response.status(500).json({ error: "Không xuất được danh sách tài khoản." });
  }
});

router.post("/", async (request: AuthenticatedRequest, response) => {
  if (!isAdmin(request)) { response.status(403).json({ error: "System administrator role required" }); return; }
  const { username, fullName, role, departmentCode, positionLevel, managerId, recipientEmail } = request.body ?? {};
  const parsedManagerId = managerId === undefined || managerId === null ? null : parseId(managerId);
  const normalizedUsername = typeof username === "string" ? username.trim().toLowerCase() : "";
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const traditionalUsernamePattern = /^[a-z0-9._-]{3,50}$/;
  const normalizedRecipientEmail = typeof recipientEmail === "string" ? recipientEmail.trim().toLowerCase() : "";
  const effectiveRecipientEmail = emailPattern.test(normalizedUsername)
    ? normalizedUsername
    : normalizedRecipientEmail || null;
  if (!((emailPattern.test(normalizedUsername) && normalizedUsername.length <= 100) || traditionalUsernamePattern.test(normalizedUsername))
    || (normalizedRecipientEmail && !emailPattern.test(normalizedRecipientEmail))
    || typeof fullName !== "string" || fullName.trim().length < 2 || fullName.trim().length > 120
    || !Object.values(SystemRole).includes(role) || !Object.values(DepartmentCode).includes(departmentCode) || !Object.values(PositionLevel).includes(positionLevel)
    || expectedDepartment[role as SystemRole] !== departmentCode || expectedPosition[role as SystemRole] !== positionLevel
    || (managerId !== undefined && managerId !== null && parsedManagerId === null)
    || (role === SystemRole.SALES_STAFF && parsedManagerId === null)) {
    response.status(400).json({ error: "Kiểm tra username, họ tên, role, phòng ban, cấp bậc và quản lý." }); return;
  }
  try {
    if (parsedManagerId !== null) {
      const manager = await prisma.user.findUnique({ where: { id: parsedManagerId }, select: { role: true, departmentCode: true, positionLevel: true, isActive: true } });
      const validTeamLead = role === SystemRole.SALES_STAFF
        ? manager?.role === SystemRole.SALES_TEAM_LEAD
        : Boolean(manager && [PositionLevel.MANAGER, PositionLevel.LEVEL_1, PositionLevel.LEVEL_2].some((level) => level === manager.positionLevel)
          && manager.departmentCode === departmentCode);
      if (!manager || !manager.isActive || !validTeamLead) {
        response.status(400).json({ error: role === SystemRole.SALES_STAFF
          ? "Nhân viên Kinh doanh phải được gán cho một Trưởng nhóm Kinh doanh đang hoạt động."
          : "Quản lý phải là tài khoản đang hoạt động cùng phòng ban." }); return;
      }
    }
    const temporaryPassword = generateTemporaryPassword();
    const now = new Date();
    const user = await prisma.user.create({
      data: { username: normalizedUsername, recipientEmail: effectiveRecipientEmail, fullName: fullName.trim(), role, departmentCode, positionLevel,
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
    const existingManagers = requestedManagers.length ? await prisma.user.findMany({ where: { username: { in: requestedManagers } }, select: { id: true, username: true, role: true, departmentCode: true, positionLevel: true, isActive: true } }) : [];
    const managerByUsername = new Map(existingManagers.map((manager) => [manager.username.toLowerCase(), manager]));
    for (const row of normalized.rows) {
      if (!row.managerUsername) continue;
      const manager = managerByUsername.get(row.managerUsername);
      const importedManager = importedManagers.get(row.managerUsername);
      const validExisting = row.role === SystemRole.SALES_STAFF
        ? manager?.isActive && manager.role === SystemRole.SALES_TEAM_LEAD
        : manager?.isActive && manager.positionLevel === PositionLevel.MANAGER && manager.departmentCode === row.departmentCode;
      const validImported = row.role === SystemRole.SALES_STAFF
        ? importedManager?.role === SystemRole.SALES_TEAM_LEAD && importedManager.departmentCode === DepartmentCode.SALES
        : importedManager?.departmentCode === row.departmentCode;
      if (!validExisting && !validImported) normalized.issues.push({ row: row.rowNumber, message: row.role === SystemRole.SALES_STAFF
        ? "managerUsername phải là SALES_TEAM_LEAD đang hoạt động (có sẵn hoặc trong file)."
        : "managerUsername phải là quản lý đang hoạt động cùng phòng ban (có sẵn hoặc trong file)." });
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

router.patch("/me/email", async (request: AuthenticatedRequest, response) => {
  const newEmail = typeof request.body?.email === "string" ? request.body.email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
    response.status(400).json({ error: "Email không hợp lệ." });
    return;
  }
  try {
    const current = await prisma.user.findUnique({
      where: { id: request.auth!.userId },
      select: { id: true, username: true, recipientEmail: true, identityVersion: true },
    });
    if (!current) { response.status(404).json({ error: "Không tìm thấy tài khoản." }); return; }
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const usernameIsEmail = emailPattern.test(current.username);
    const nextUsername = usernameIsEmail ? newEmail : current.username;
    const duplicate = await prisma.user.findFirst({
      where: {
        id: { not: current.id },
        OR: [{ username: { in: [newEmail, nextUsername] } }, { recipientEmail: { in: [newEmail, nextUsername] } }],
      },
      select: { id: true },
    });
    if (duplicate) { response.status(409).json({ error: "Email hoặc username đã được sử dụng." }); return; }
    const usernameChanged = nextUsername !== current.username;
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: current.id },
        data: { recipientEmail: newEmail, ...(usernameIsEmail ? { username: newEmail } : {}), ...(usernameChanged ? { identityVersion: { increment: 1 } } : {}) },
      });
      await tx.notificationEmailOutbox.updateMany({
        where: { status: "PENDING", notification: { recipientUserId: current.id } },
        data: { recipientEmail: newEmail },
      });
    });
    response.json({ success: true, username: nextUsername, recipientEmail: newEmail, reauthenticationRequired: usernameChanged });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      response.status(409).json({ error: "Email hoặc username đã được sử dụng." }); return;
    }
    response.status(500).json({ error: "Không cập nhật được email." });
  }
});

router.patch("/:id", async (request: AuthenticatedRequest, response) => {
  if (!isAdmin(request)) { response.status(403).json({ error: "System administrator role required" }); return; }
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Mã tài khoản không hợp lệ." }); return; }
  const { fullName, role, departmentCode, positionLevel, managerId, reason, recipientEmail, username } = request.body ?? {};
  if (typeof fullName !== "string" || fullName.trim().length < 2 || fullName.trim().length > 120
    || !Object.values(SystemRole).includes(role)
    || !Object.values(DepartmentCode).includes(departmentCode)
    || !Object.values(PositionLevel).includes(positionLevel)
    || typeof reason !== "string" || reason.trim().length < 3) {
    response.status(400).json({ error: "Nhập đầy đủ họ tên, vai trò, phòng ban, cấp bậc và lý do chỉnh sửa." }); return;
  }
  if (expectedDepartment[role as SystemRole] !== departmentCode || expectedPosition[role as SystemRole] !== positionLevel) {
    response.status(400).json({ error: "Vai trò không phù hợp với phòng ban hoặc cấp bậc." }); return;
  }
  const parsedManagerId = managerId === undefined || managerId === null ? null : parseId(managerId);
  if (managerId !== undefined && managerId !== null && parsedManagerId === null) {
    response.status(400).json({ error: "Mã người quản lý không hợp lệ." }); return;
  }
  try {
    const current = await prisma.user.findUnique({
      where: { id },
      select: { id: true, username: true, recipientEmail: true, identityVersion: true, fullName: true, role: true, departmentCode: true, positionLevel: true, managerId: true, deletedAt: true, isActive: true },
    });
    if (!current || current.deletedAt) { response.status(404).json({ error: "Không tìm thấy tài khoản hoặc tài khoản đã bị xóa." }); return; }
    if (parsedManagerId !== null) {
      const manager = await prisma.user.findUnique({
        where: { id: parsedManagerId },
        select: { role: true, departmentCode: true, positionLevel: true, isActive: true, deletedAt: true },
      });
      if (!manager || !manager.isActive || manager.deletedAt) {
        response.status(400).json({ error: "Người quản lý phải là tài khoản đang hoạt động." }); return;
      }
      if (role === SystemRole.SALES_STAFF) {
        if (manager.role !== SystemRole.SALES_TEAM_LEAD || manager.departmentCode !== DepartmentCode.SALES) {
          response.status(400).json({ error: "Nhân viên Kinh doanh phải được gán cho Trưởng nhóm Kinh doanh đang hoạt động." }); return;
        }
      } else if (manager.departmentCode !== departmentCode
        || ![PositionLevel.MANAGER, PositionLevel.LEVEL_1, PositionLevel.LEVEL_2].some((level) => level === manager.positionLevel)) {
        response.status(400).json({ error: "Người quản lý phải cùng phòng ban và thuộc cấp quản lý." }); return;
      }
    } else if (role === SystemRole.SALES_STAFF) {
      response.status(400).json({ error: "Nhân viên Kinh doanh bắt buộc phải có Trưởng nhóm." }); return;
    }
    if (role === SystemRole.SYSTEM_ADMIN && current.role !== SystemRole.SYSTEM_ADMIN) {
      const activeAdmins = await prisma.user.count({ where: { role: SystemRole.SYSTEM_ADMIN, isActive: true, deletedAt: null } });
      if (activeAdmins < 1) { response.status(409).json({ error: "Phải duy trì ít nhất một quản trị viên đang hoạt động." }); return; }
    }
    const oldValues = {
      fullName: current.fullName, role: normalizeSystemRole(current.role) ?? current.role,
      departmentCode: current.departmentCode, positionLevel: current.positionLevel,
      managerId: current.managerId?.toString() ?? null,
    };
    const nextValues = {
      fullName: fullName.trim(), role, departmentCode, positionLevel,
      managerId: parsedManagerId?.toString() ?? null,
    };
    const updated = await prisma.$transaction(async (tx) => {
      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      const traditionalUsernamePattern = /^[a-z0-9._-]{3,50}$/;
      const requestedUsername = typeof username === "string" ? username.trim().toLowerCase() : "";
      if (requestedUsername && !(emailPattern.test(requestedUsername) && requestedUsername.length <= 100 || traditionalUsernamePattern.test(requestedUsername))) {
        throw new TypeError("Tên đăng nhập hoặc email không hợp lệ.");
      }
      const normalizedRecipientEmail = typeof recipientEmail === "string" ? recipientEmail.trim().toLowerCase() : "";
      if (normalizedRecipientEmail && !emailPattern.test(normalizedRecipientEmail)) throw new TypeError("recipientEmail không hợp lệ.");
      const currentUsernameIsEmail = emailPattern.test(current.username);
      let nextUsername = requestedUsername || current.username;
      let nextRecipientEmail = normalizedRecipientEmail || current.recipientEmail;
      if (normalizedRecipientEmail && currentUsernameIsEmail && !requestedUsername) nextUsername = normalizedRecipientEmail;
      if (!normalizedRecipientEmail && emailPattern.test(nextUsername)) nextRecipientEmail = nextUsername;
      if (!nextRecipientEmail && emailPattern.test(nextUsername)) nextRecipientEmail = nextUsername;

      const reservedAddresses = [...new Set([nextUsername, nextRecipientEmail].filter((value): value is string => Boolean(value)))];
      const duplicate = await tx.user.findFirst({
        where: {
          id: { not: id },
          OR: [
            { username: { in: reservedAddresses } },
            { recipientEmail: { in: reservedAddresses } },
          ],
        },
        select: { id: true },
      });
      if (duplicate) throw Object.assign(new Error("Email hoặc username đã được sử dụng."), { code: "DUPLICATE_USER_EMAIL" });

      const usernameChanged = nextUsername !== current.username;
      const user = await tx.user.update({
        where: { id },
        data: {
          username: nextUsername,
          fullName: nextValues.fullName,
          role,
          departmentCode,
          positionLevel,
          managerId: parsedManagerId,
          recipientEmail: nextRecipientEmail,
          identityVersion: usernameChanged ? { increment: 1 } : undefined,
        },
        select: { id: true, username: true, recipientEmail: true, identityVersion: true, fullName: true, role: true, departmentCode: true, positionLevel: true, managerId: true, isActive: true, mustChangePassword: true, deletedAt: true },
      });
      if (nextRecipientEmail) {
        await tx.notificationEmailOutbox.updateMany({
          where: { status: "PENDING", notification: { recipientUserId: id } },
          data: { recipientEmail: nextRecipientEmail },
        });
      }
      await tx.userAccountAudit.create({
        data: {
          targetUserId: id,
          actorUserId: request.auth!.userId,
          action: "UPDATE",
          oldValuesJson: JSON.stringify({ ...oldValues, username: current.username, recipientEmail: current.recipientEmail }),
          newValuesJson: JSON.stringify({ ...nextValues, username: nextUsername, recipientEmail: nextRecipientEmail }),
          reason: reason.trim(),
        },
      });
      return user;
    });
    response.json({ user: { ...updated, role: normalizeSystemRole(updated.role) ?? updated.role } });
  } catch (error) {
    if (error instanceof TypeError) { response.status(400).json({ error: error.message }); return; }
    if (error && typeof error === "object" && "code" in error && error.code === "DUPLICATE_USER_EMAIL") { response.status(409).json({ error: "Email hoặc username đã được sử dụng." }); return; }
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") { response.status(409).json({ error: "Email hoặc username đã được sử dụng." }); return; }
    response.status(500).json({ error: "Không chỉnh sửa được tài khoản." });
  }
});

router.patch("/:id/soft-delete", async (request: AuthenticatedRequest, response) => {
  if (!isAdmin(request)) { response.status(403).json({ error: "System administrator role required" }); return; }
  const id = parseId(request.params.id);
  const reason = typeof request.body?.reason === "string" ? request.body.reason.trim() : "";
  if (id === null || reason.length < 3) { response.status(400).json({ error: "Cung cấp mã tài khoản và lý do xóa." }); return; }
  if (id === request.auth!.userId) { response.status(400).json({ error: "Không thể xóa tài khoản đang đăng nhập." }); return; }
  try {
    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, username: true, fullName: true, role: true, departmentCode: true, positionLevel: true, isActive: true, deletedAt: true, managerId: true },
    });
    if (!target || target.deletedAt) { response.status(404).json({ error: "Không tìm thấy tài khoản hoặc tài khoản đã bị xóa." }); return; }
    if (target.isActive) { response.status(409).json({ error: "Chỉ được xóa tài khoản đã khóa." }); return; }
    if (normalizeSystemRole(target.role) === SystemRole.SYSTEM_ADMIN) {
      const activeAdmins = await prisma.user.count({ where: { role: SystemRole.SYSTEM_ADMIN, isActive: true, deletedAt: null } });
      if (activeAdmins <= 1) { response.status(409).json({ error: "Phải duy trì ít nhất một quản trị viên đang hoạt động." }); return; }
    }
    const now = new Date();
    const oldValues = { isActive: target.isActive, deletedAt: null };
    const nextValues = { isActive: false, deletedAt: now.toISOString() };
    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: { isActive: false, deletedAt: now, deletedById: request.auth!.userId, managerId: null },
        select: { id: true, username: true, fullName: true, role: true, departmentCode: true, positionLevel: true, isActive: true, deletedAt: true, deletedById: true },
      });
      await tx.userAccountAudit.create({
        data: {
          targetUserId: id,
          actorUserId: request.auth!.userId,
          action: "SOFT_DELETE",
          oldValuesJson: JSON.stringify(oldValues),
          newValuesJson: JSON.stringify(nextValues),
          reason,
        },
      });
      return user;
    });
    response.json({ user: { ...updated, role: normalizeSystemRole(updated.role) ?? updated.role } });
  } catch {
    response.status(500).json({ error: "Không xóa được tài khoản." });
  }
});

router.patch("/:id/restore", async (request: AuthenticatedRequest, response) => {
  if (!isAdmin(request)) { response.status(403).json({ error: "System administrator role required" }); return; }
  const id = parseId(request.params.id);
  const reason = typeof request.body?.reason === "string" ? request.body.reason.trim() : "";
  const managerId = request.body?.managerId === undefined || request.body?.managerId === null ? null : parseId(request.body.managerId);
  if (id === null || reason.length < 3) { response.status(400).json({ error: "Cung cấp mã tài khoản và lý do khôi phục." }); return; }
  if (request.body?.managerId !== undefined && request.body?.managerId !== null && managerId === null) {
    response.status(400).json({ error: "Mã Trưởng nhóm không hợp lệ." }); return;
  }
  try {
    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, username: true, fullName: true, role: true, departmentCode: true, isActive: true, deletedAt: true, deletedById: true },
    });
    if (!target || !target.deletedAt) { response.status(404).json({ error: "Tài khoản không ở trạng thái đã xóa." }); return; }
    const deletedAt = target.deletedAt;
    if (normalizeSystemRole(target.role) === SystemRole.SALES_STAFF) {
      if (managerId === null) { response.status(400).json({ error: "Nhân viên Kinh doanh cần được gán lại Trưởng nhóm khi khôi phục." }); return; }
      const teamLead = await prisma.user.findUnique({
        where: { id: managerId },
        select: { role: true, departmentCode: true, isActive: true, deletedAt: true },
      });
      if (!teamLead || teamLead.role !== SystemRole.SALES_TEAM_LEAD || teamLead.departmentCode !== DepartmentCode.SALES
        || !teamLead.isActive || teamLead.deletedAt) {
        response.status(400).json({ error: "Chọn Trưởng nhóm Kinh doanh đang hoạt động." }); return;
      }
    }
    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: { deletedAt: null, deletedById: null, isActive: false, ...(managerId !== null ? { managerId } : {}) },
        select: { id: true, username: true, fullName: true, role: true, departmentCode: true, positionLevel: true, isActive: true, deletedAt: true, managerId: true },
      });
      await tx.userAccountAudit.create({
        data: {
          targetUserId: id,
          actorUserId: request.auth!.userId,
          action: "RESTORE",
          oldValuesJson: JSON.stringify({ deletedAt: deletedAt.toISOString(), isActive: false }),
          newValuesJson: JSON.stringify({ deletedAt: null, isActive: false }),
          reason,
        },
      });
      return user;
    });
    response.json({ user: { ...updated, role: normalizeSystemRole(updated.role) ?? updated.role } });
  } catch {
    response.status(500).json({ error: "Không khôi phục được tài khoản." });
  }
});

router.get("/:id/audit", async (request: AuthenticatedRequest, response) => {
  if (!isAdmin(request)) { response.status(403).json({ error: "System administrator role required" }); return; }
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Mã tài khoản không hợp lệ." }); return; }
  try {
    const entries = await prisma.userAccountAudit.findMany({
      where: { targetUserId: id },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { actor: { select: { id: true, username: true, fullName: true } } },
    });
    response.json({ entries });
  } catch {
    response.status(500).json({ error: "Không tải được lịch sử tài khoản." });
  }
});

router.patch("/:id/team-lead", async (request: AuthenticatedRequest, response) => {
  if (!isAdmin(request)) { response.status(403).json({ error: "System administrator role required" }); return; }
  const id = parseId(request.params.id);
  const managerId = parseId(request.body?.managerId);
  if (id === null || managerId === null) {
    response.status(400).json({ error: "Cung cấp mã nhân viên và team lead hợp lệ." }); return;
  }
  try {
    const staff = await prisma.user.findUnique({ where: { id }, select: { role: true, departmentCode: true, managerId: true, deletedAt: true } });
    if (!staff || staff.deletedAt || staff.role !== SystemRole.SALES_STAFF || staff.departmentCode !== DepartmentCode.SALES) {
      response.status(409).json({ error: "Chỉ có thể thay đổi team lead của tài khoản SALES_STAFF." }); return;
    }
    const teamLead = await prisma.user.findUnique({ where: { id: managerId }, select: { role: true, departmentCode: true, isActive: true } });
    if (!teamLead || teamLead.role !== SystemRole.SALES_TEAM_LEAD || teamLead.departmentCode !== DepartmentCode.SALES || !teamLead.isActive) {
      response.status(400).json({ error: "Chọn một Trưởng nhóm Kinh doanh đang hoạt động." }); return;
    }
    const user = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: { managerId },
        select: { id: true, username: true, fullName: true, role: true, managerId: true,
          manager: { select: { id: true, username: true, fullName: true } } },
      });
      await tx.userAccountAudit.create({
        data: {
          targetUserId: id,
          actorUserId: request.auth!.userId,
          action: "CHANGE_TEAM_LEAD",
          oldValuesJson: JSON.stringify({ managerId: staff.managerId?.toString() ?? null }),
          newValuesJson: JSON.stringify({ managerId: managerId.toString() }),
        },
      });
      return updated;
    });
    response.json({ user });
  } catch {
    response.status(404).json({ error: "Không tìm thấy tài khoản hoặc team lead." });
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
    const current = await prisma.user.findUnique({
      where: { id },
      select: { id: true, username: true, fullName: true, role: true, isActive: true, deletedAt: true },
    });
    if (!current || current.deletedAt) { response.status(404).json({ error: "Không tìm thấy tài khoản hoặc tài khoản đã bị xóa." }); return; }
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
    const oldValues = { isActive: current.isActive, resetPassword: false };
    const user = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: {
          ...(isActive !== undefined ? { isActive } : {}),
          ...(temporaryPassword ? { passwordHash: await bcrypt.hash(temporaryPassword, 12), mustChangePassword: true, passwordChangedAt: resetAt, lastPasswordResetAt: resetAt, lastPasswordResetById: request.auth!.userId } : {}),
        },
        select: { id: true, username: true, fullName: true, role: true, departmentCode: true, positionLevel: true, isActive: true, mustChangePassword: true, lastPasswordResetAt: true },
      });
      await tx.userAccountAudit.create({
        data: {
          targetUserId: id,
          actorUserId: request.auth!.userId,
          action: resetPassword ? "RESET_PASSWORD" : isActive ? "ACTIVATE" : "LOCK",
          oldValuesJson: JSON.stringify(oldValues),
          newValuesJson: JSON.stringify({ isActive: updated.isActive, resetPassword: Boolean(resetPassword) }),
        },
      });
      return updated;
    });
    response.json({ user: { ...user, role: normalizeSystemRole(user.role) ?? user.role }, ...(temporaryPassword ? { temporaryPassword } : {}) });
  } catch {
    response.status(404).json({ error: "Không tìm thấy tài khoản." });
  }
});

export default router;
