import { Router } from "express";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { normalizeSystemRole } from "../../shared/domainEnums";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";

const prisma = new PrismaClient();
const router = Router();

function issueAccessToken(user: {
  id: bigint;
  role: string;
  departmentCode: string;
  positionLevel: string;
  username: string;
  identityVersion?: number;
  passwordChangedAt?: Date | null;
  mustChangePassword?: boolean;
}, secret: string): string {
  const role = normalizeSystemRole(user.role);
  return jwt.sign({
    userId: user.id.toString(),
    role: role ?? user.role,
    departmentCode: user.departmentCode,
    positionLevel: user.positionLevel,
    username: user.username,
    identityVersion: user.identityVersion ?? 0,
    mustChangePassword: Boolean(user.mustChangePassword),
    passwordChangedAt: user.passwordChangedAt?.getTime() ?? null,
  }, secret, { subject: String(user.id), expiresIn: "8h" });
}

router.post("/login", async (request, response) => {
  const username = typeof request.body?.username === "string" ? request.body.username.trim() : "";
  const password = typeof request.body?.password === "string" ? request.body.password : "";
  if (!username || !password) {
    response.status(400).json({ error: "username and password are required" });
    return;
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    response.status(503).json({ error: "Authentication is not configured" });
    return;
  }

  try {
    // Select only fields needed for authentication. A database may not yet
    // have unrelated newer User columns, such as a preferred terms preset.
    let user: {
      id: bigint; username: string; passwordHash: string; fullName: string;
      role: string; departmentCode: string; positionLevel: string; isActive: boolean;
      identityVersion?: number;
      mustChangePassword?: boolean; passwordChangedAt?: Date | null;
    } | null;
    try {
      user = await prisma.user.findUnique({ where: { username }, select: {
        id: true, username: true, passwordHash: true, fullName: true,
        role: true, departmentCode: true, positionLevel: true, isActive: true,
        identityVersion: true,
        mustChangePassword: true, passwordChangedAt: true,
      } });
    } catch {
      // Older local databases may not yet contain password-rotation columns.
      user = await prisma.user.findUnique({ where: { username }, select: {
        id: true, username: true, passwordHash: true, fullName: true,
        role: true, departmentCode: true, positionLevel: true, isActive: true,
      } });
    }
    const mustChangePassword = Boolean(user?.mustChangePassword);
    const validPassword = user ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!user || !user.isActive || !validPassword) {
      response.status(401).json({ error: "Invalid username or password" });
      return;
    }

    const token = issueAccessToken(user, secret);
    response.json({
      token,
      expiresIn: 28_800,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: normalizeSystemRole(user.role) ?? user.role,
        departmentCode: user.departmentCode,
        positionLevel: user.positionLevel,
        mustChangePassword,
      },
    });
  } catch {
    response.status(500).json({ error: "Unable to authenticate" });
  }
});

router.post("/change-password", requireAuth, async (request: AuthenticatedRequest, response) => {
  const currentPassword = typeof request.body?.currentPassword === "string" ? request.body.currentPassword : "";
  const newPassword = typeof request.body?.newPassword === "string" ? request.body.newPassword : "";
  if (newPassword.length < 12 || newPassword.length > 128) {
    response.status(400).json({ error: "Mật khẩu mới cần 12–128 ký tự và khác mật khẩu hiện tại." });
    return;
  }
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    response.status(503).json({ error: "Authentication is not configured" });
    return;
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: request.auth!.userId },
      select: { id: true, passwordHash: true, mustChangePassword: true },
    });
    if (!user) {
      response.status(404).json({ error: "Không tìm thấy tài khoản." });
      return;
    }
    if (!user.mustChangePassword && (!currentPassword || !(await bcrypt.compare(currentPassword, user.passwordHash)))) {
      response.status(401).json({ error: "Mật khẩu hiện tại không đúng." });
      return;
    }
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      response.status(400).json({ error: "Mật khẩu mới phải khác mật khẩu hiện tại." });
      return;
    }
    const passwordChangedAt = new Date();
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(newPassword, 12), mustChangePassword: false, passwordChangedAt },
      select: { id: true, username: true, identityVersion: true, fullName: true, role: true, departmentCode: true, positionLevel: true, mustChangePassword: true, passwordChangedAt: true },
    });
    response.json({ success: true, token: issueAccessToken(updated, secret), expiresIn: 28_800,
      user: { ...updated, role: normalizeSystemRole(updated.role) ?? updated.role } });
  } catch {
    response.status(500).json({ error: "Không thể cập nhật mật khẩu." });
  }
});

export default router;
