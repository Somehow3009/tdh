import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { DataStatus } from "../src/shared/domainEnums";
import { parsePriceBankWorkbook } from "../src/server/services/priceBankExcel";
import { priceBankSourceWorkbookPath } from "../src/server/services/sourceWorkbookPaths";

const prisma = new PrismaClient();

async function main() {
  const workbookPath = path.resolve(process.argv[2] ?? priceBankSourceWorkbookPath());
  const rows = await parsePriceBankWorkbook(await fs.readFile(workbookPath));
  const manager = await prisma.user.findFirst({ where: { role: "PRICING_MANAGER", isActive: true }, select: { id: true } });
  if (!manager) throw new Error("An active PRICING_MANAGER account is required to attribute imported prices.");
  const priceVersion = process.env.PRICE_BANK_IMPORT_VERSION ?? "price_v2026.1";
  let inserted = 0;
  let updated = 0;
  const batchSize = 100;

  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const batch = rows.slice(offset, offset + batchSize);
    const result = await prisma.$transaction(async (tx) => {
      let batchInserted = 0;
      let batchUpdated = 0;
      for (const row of batch) {
        const where = { materialCode_priceVersion: { materialCode: row.materialCode, priceVersion } };
        const existing = await tx.priceBank.findUnique({ where, select: { id: true, unit: true, unitPriceVnd: true } });
        const published = row.unit !== null && row.unitPriceVnd !== null;
        if (existing) {
          if (existing.unit !== row.unit || existing.unitPriceVnd !== row.unitPriceVnd) {
            await tx.priceHistory.create({ data: {
              priceBankId: existing.id,
              materialCode: row.materialCode,
              oldUnitPriceVnd: existing.unitPriceVnd,
              newUnitPriceVnd: row.unitPriceVnd,
              oldUnit: existing.unit,
              newUnit: row.unit,
              changedByUserId: manager.id,
            } });
          }
          await tx.priceBank.upsert({
            where,
            update: { materialName: row.materialName, unit: row.unit, unitPriceVnd: row.unitPriceVnd, materialGroup: row.materialGroup, status: published ? DataStatus.ACTIVE : DataStatus.DRAFT, isActive: published, approvedById: published ? manager.id : null },
            create: { materialCode: row.materialCode, materialName: row.materialName, unit: row.unit, unitPriceVnd: row.unitPriceVnd, materialGroup: row.materialGroup, priceVersion, status: published ? DataStatus.ACTIVE : DataStatus.DRAFT, isActive: published, createdById: manager.id, approvedById: published ? manager.id : null },
          });
          batchUpdated += 1;
        } else {
          await tx.priceBank.upsert({
            where,
            update: { materialName: row.materialName, unit: row.unit, unitPriceVnd: row.unitPriceVnd, materialGroup: row.materialGroup, status: published ? DataStatus.ACTIVE : DataStatus.DRAFT, isActive: published, approvedById: published ? manager.id : null },
            create: { materialCode: row.materialCode, materialName: row.materialName, unit: row.unit, unitPriceVnd: row.unitPriceVnd, materialGroup: row.materialGroup, priceVersion, status: published ? DataStatus.ACTIVE : DataStatus.DRAFT, isActive: published, createdById: manager.id, approvedById: published ? manager.id : null },
          });
          batchInserted += 1;
        }
      }
      return { inserted: batchInserted, updated: batchUpdated };
    }, { timeout: 60_000 });
    inserted += result.inserted;
    updated += result.updated;
    console.log(`Processed ${Math.min(offset + batch.length, rows.length)}/${rows.length} rows`);
  }

  const unconfigured = rows.filter((row) => row.unit === null || row.unitPriceVnd === null).length;
  console.log(JSON.stringify({ workbook: path.basename(workbookPath), totalRows: rows.length, inserted, updated, published: rows.length - unconfigured, draftsMissingUnitOrPrice: unconfigured, priceVersion }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Price Bank import failed");
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
