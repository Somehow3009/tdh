import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");
const confirmProduction = process.argv.includes("--confirm-production");

async function main() {
  if (apply && !confirmProduction) {
    throw new Error("Production cleanup requires --confirm-production.");
  }
  const counts = {
    rfq: await prisma.rfqQuotation.count(),
    bom: await prisma.rfqBomItem.count(),
    costBreakdown: await prisma.rfqCostBreakdown.count(),
    statusLog: await prisma.rfqStatusLog.count(),
    versionHistory: await prisma.rfqVersionHistory.count(),
    discountAudit: await prisma.rfqDiscountAudit.count(),
    notification: await prisma.rfqNotification.count(),
    emailOutbox: await prisma.notificationEmailOutbox.count(),
  };
  const masterCounts = {
    priceBank: await prisma.priceBank.count(),
    salesCatalog: await prisma.salesProductCatalog.count(),
    surfaceOperations: await prisma.surfaceOperationPrice.count(),
    technicalNorms: await prisma.technicalNorm.count(),
  };
  console.log(JSON.stringify({ mode: apply ? "APPLY" : "DRY_RUN", transactionCounts: counts, masterCounts }, null, 2));
  if (!apply) return;

  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("DELETE FROM [dbo].[NotificationEmailOutbox]");
    await tx.$executeRawUnsafe("DELETE FROM [dbo].[RfqDiscountAudit]");
    await tx.$executeRawUnsafe("DELETE FROM [dbo].[RfqVersionHistory]");
    await tx.$executeRawUnsafe("DELETE FROM [dbo].[RfqStatusLog]");
    await tx.$executeRawUnsafe("DELETE FROM [dbo].[RfqBomItem]");
    await tx.$executeRawUnsafe("DELETE FROM [dbo].[RfqCostBreakdown]");
    await tx.$executeRawUnsafe("DELETE FROM [dbo].[RfqNotification]");
    await tx.$executeRawUnsafe("DELETE FROM [dbo].[RfqQuotation]");
  });

  await prisma.systemSetting.upsert({
    where: { settingKey: "USE_MOCK_DATA" },
    update: { numberValue: 0 },
    create: { settingKey: "USE_MOCK_DATA", numberValue: 0 },
  });
  await prisma.systemSetting.upsert({
    where: { settingKey: "ENABLE_REAL_EMAIL" },
    update: { numberValue: 1 },
    create: { settingKey: "ENABLE_REAL_EMAIL", numberValue: 1 },
  });

  const envPath = path.resolve(".env");
  if (fs.existsSync(envPath)) {
    let envText = fs.readFileSync(envPath, "utf8");
    const setOrAppend = (key: string, value: string) => {
      const pattern = new RegExp(`^${key}=.*$`, "m");
      envText = pattern.test(envText) ? envText.replace(pattern, `${key}=${value}`) : `${envText}${envText.endsWith("\n") ? "" : "\n"}${key}=${value}\n`;
    };
    setOrAppend("USE_MOCK_DATA", "false");
    setOrAppend("ENABLE_REAL_EMAIL", "true");
    fs.writeFileSync(envPath, envText);
  }
  console.log("Production transaction data cleared; USE_MOCK_DATA=false; ENABLE_REAL_EMAIL=true.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
