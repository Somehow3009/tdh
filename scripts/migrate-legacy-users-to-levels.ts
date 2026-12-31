import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

function levelForRole(role: string): "LEVEL_1" | "LEVEL_2" | "LEVEL_3" | null {
  if (["SALES_STAFF"].includes(role)) return "LEVEL_3";
  if (["SALES_TEAM_LEAD", "SALES_MANAGER"].includes(role)) return "LEVEL_2";
  if (["PRICING_MANAGER", "EXECUTIVE", "SYSTEM_ADMIN", "SALES_DIRECTOR"].includes(role)) return "LEVEL_1";
  return null;
}

async function main() {
  const users = await prisma.user.findMany({
    select: { id: true, username: true, recipientEmail: true, role: true, positionLevel: true },
  });
  const changes = users.flatMap((user) => {
    const level = levelForRole(user.role);
    if (!level) return [];
    const recipientEmail = user.recipientEmail ?? user.username;
    if (user.positionLevel === level && (user.recipientEmail === recipientEmail)) return [];
    return [{ id: user.id, username: user.username, role: user.role, level, recipientEmail }];
  });
  console.log(JSON.stringify({
    mode: apply ? "APPLY" : "DRY_RUN",
    changeCount: changes.length,
    changes: changes.map((change) => ({ ...change, id: change.id.toString() })),
  }, null, 2));
  if (!apply) return;

  await prisma.$transaction(async (tx) => {
    for (const change of changes) {
      await tx.user.update({
        where: { id: change.id },
        data: { positionLevel: change.level, ...(change.recipientEmail ? { recipientEmail: change.recipientEmail } : {}) },
      });
    }
  });
  console.log("Legacy user levels migrated.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
