import { Router } from "express";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";

const prisma = new PrismaClient();
const router = Router();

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
    // Prefer the complete current model. A local database may not yet have
    // received the password-rotation columns, so retry with legacy columns.
    let user: {
      id: bigint; username: string; passwordHash: string; fullName: string;
      role: string; departmentCode: string; positionLevel: string; isActive: boolean;
      mustChangePassword?: boolean;
    } | null;
    try {
      user = await prisma.user.findUnique({ where: { username } });
    } catch {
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

    const claims = {
      userId: user.id.toString(),
      role: user.role,
      departmentCode: user.departmentCode,
      positionLevel: user.positionLevel,
      mustChangePassword,
    };
    const token = jwt.sign(claims, secret, { subject: String(user.id), expiresIn: "8h" });
    response.json({
      token,
      expiresIn: 28_800,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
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
  if (newPassword.length < 12 || newPassword.length > 128 || newPassword === currentPassword) {
    response.status(400).json({ error: "Mật khẩu mới cần 12–128 ký tự và khác mật khẩu hiện tại." });
    return;
  }
  try {
    const user = await prisma.user.findUnique({ where: { id: request.auth!.userId } });
    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      response.status(401).json({ error: "Mật khẩu hiện tại không đúng." });
      return;
    }
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(newPassword, 12), mustChangePassword: false, passwordChangedAt: new Date() },
      select: { id: true, username: true, fullName: true, role: true, departmentCode: true, positionLevel: true, mustChangePassword: true },
    });
    response.json({ success: true, user: updated });
  } catch {
    response.status(500).json({ error: "Không thể cập nhật mật khẩu." });
  }
});

export default router;
