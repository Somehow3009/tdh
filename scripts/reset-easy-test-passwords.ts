import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const password = "TdhTest@2026";
  const usernames = [
    "admin_khang",
    "phupg@tranduchomes.com",
    "huukhang3092@gmail.com",
    "khanghh@tranduchomes.com",
  ];
  const passwordHash = await bcrypt.hash(password, 12);
  const passwordChangedAt = new Date();
  for (const username of usernames) {
    const result = await prisma.user.updateMany({
      where: { username },
      data: { passwordHash, mustChangePassword: false, passwordChangedAt, isActive: true },
    });
    if (result.count !== 1) throw new Error(`Expected 1 account for ${username}, found ${result.count}`);
  }
  console.log(`Reset ${usernames.length} test accounts.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
