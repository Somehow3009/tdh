import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

type AccountDefinition = {
  email: string;
  fullName: string;
  level: "LEVEL_1" | "LEVEL_2" | "LEVEL_3";
  role: "SALES_STAFF" | "SALES_TEAM_LEAD" | "SALES_DIRECTOR" | "PRICING_MANAGER" | "EXECUTIVE" | "EXECUTIVE_APPROVER";
  departmentCode: "SALES" | "PRICING" | "EXECUTIVE";
  managerEmail?: string;
};

async function main() {
  const json = process.env.TDH_PRODUCTION_ACCOUNTS_JSON?.trim();
  if (!json) throw new Error("Set TDH_PRODUCTION_ACCOUNTS_JSON to a JSON array of real accounts.");
  const accounts = JSON.parse(json) as AccountDefinition[];
  const password = process.env.TDH_SEED_PASSWORD?.trim();
  if (!password) throw new Error("Set TDH_SEED_PASSWORD to a temporary reset password.");

  for (const account of accounts) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account.email)) throw new Error(`Invalid email: ${account.email}`);
  }

  const byEmail = new Map<string, { id: bigint }>();
  for (const account of accounts) {
    if (account.managerEmail) continue;
    const created = await prisma.user.upsert({
      where: { username: account.email },
      update: { fullName: account.fullName, role: account.role, departmentCode: account.departmentCode, positionLevel: account.level, recipientEmail: account.email, isActive: true },
      create: { username: account.email, recipientEmail: account.email, fullName: account.fullName, role: account.role, departmentCode: account.departmentCode, positionLevel: account.level, passwordHash: await bcrypt.hash(password, 12), mustChangePassword: true },
      select: { id: true },
    });
    byEmail.set(account.email, created);
  }
  for (const account of accounts) {
    if (!account.managerEmail) continue;
    const manager = byEmail.get(account.managerEmail);
    if (!manager) throw new Error(`Manager account not found: ${account.managerEmail}`);
    const created = await prisma.user.upsert({
      where: { username: account.email },
      update: { fullName: account.fullName, role: account.role, departmentCode: account.departmentCode, positionLevel: account.level, recipientEmail: account.email, managerId: manager.id, isActive: true },
      create: { username: account.email, recipientEmail: account.email, fullName: account.fullName, role: account.role, departmentCode: account.departmentCode, positionLevel: account.level, managerId: manager.id, passwordHash: await bcrypt.hash(password, 12), mustChangePassword: true },
      select: { id: true },
    });
    byEmail.set(account.email, created);
  }
  console.log(`Production account seed complete: ${accounts.length} account(s).`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
