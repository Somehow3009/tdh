import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const password = process.env.TDH_SEED_PASSWORD?.trim();
  if (!password) throw new Error("Set TDH_SEED_PASSWORD before creating test accounts.");
  const passwordHash = await bcrypt.hash(password, 12);

  const lead = await prisma.user.upsert({
    where: { username: "huukhang3092@gmail.com" },
    update: { recipientEmail: "huukhang3092@gmail.com", fullName: "Khang Test", role: "SALES_TEAM_LEAD", departmentCode: "SALES", positionLevel: "LEVEL_2", isActive: true },
    create: { username: "huukhang3092@gmail.com", recipientEmail: "huukhang3092@gmail.com", fullName: "Khang Test", role: "SALES_TEAM_LEAD", departmentCode: "SALES", positionLevel: "LEVEL_2", passwordHash, mustChangePassword: true, isActive: true },
  });
  const director = await prisma.user.upsert({
    where: { username: "khanghh@tranduchomes.com" },
    update: { recipientEmail: "khanghh@tranduchomes.com", fullName: "Khang Test", role: "SALES_DIRECTOR", departmentCode: "SALES", positionLevel: "LEVEL_1", isActive: true },
    create: { username: "khanghh@tranduchomes.com", recipientEmail: "khanghh@tranduchomes.com", fullName: "Khang Test", role: "SALES_DIRECTOR", departmentCode: "SALES", positionLevel: "LEVEL_1", passwordHash, mustChangePassword: true, isActive: true },
  });
  await prisma.user.upsert({
    where: { username: "phupg@tranduchomes.com" },
    update: { recipientEmail: "phupg@tranduchomes.com", fullName: "Phan Gia Phú", role: "SALES_STAFF", departmentCode: "SALES", positionLevel: "LEVEL_3", managerId: lead.id, isActive: true },
    create: { username: "phupg@tranduchomes.com", recipientEmail: "phupg@tranduchomes.com", fullName: "Phan Gia Phú", role: "SALES_STAFF", departmentCode: "SALES", positionLevel: "LEVEL_3", managerId: lead.id, passwordHash, mustChangePassword: true, isActive: true },
  });
  console.log(JSON.stringify({ lead: lead.id.toString(), director: director.id.toString(), sales: "phupg@tranduchomes.com" }));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
