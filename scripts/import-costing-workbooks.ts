/**
 * Imports R1 and mass-timber workbook costing profiles and master rates into the configured DB.
 * Run with `npm run db:import-costing-workbooks` after reviewing workbook inputs.
 * This script writes database records; it is not part of unit test execution.
 */
import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { DataStatus } from "../src/shared/domainEnums";
import { parseCostingWorkbooks } from "../src/server/services/costingWorkbook";

const prisma = new PrismaClient();
const workbookNames = [
  "1- Van vach trong_R1.xlsx",
  "2- Van san trong nha_R1.xlsx",
  "3- Van vach ngoai_R1.xlsx",
  "4- Decking_R1.xlsx",
  "GLT.xlsx",
  "CLT - Go Spruce.xlsx",
];

async function main() {
  const root = path.resolve(process.env.COSTING_WORKBOOKS_DIR ?? ".");
  const files = await Promise.all(workbookNames.map(async (filename) => ({ filename, buffer: await fs.readFile(path.join(root, filename)) })));
  const imported = await parseCostingWorkbooks(files);
  if (!imported.profiles.length) throw new Error("No costing profiles were parsed from the source workbooks.");
  const manager = await prisma.user.findFirst({ where: { role: "PRICING_MANAGER", isActive: true }, select: { id: true } });
  if (!manager) throw new Error("An active PRICING_MANAGER account is required to attribute imported PriceBank rows.");

  let priceCreated = 0;
  let priceUpdated = 0;
  let profileCreated = 0;
  let profileUpdated = 0;
  await prisma.$transaction(async (tx) => {
    for (const item of imported.prices) {
      const priceVersion = item.sourceWorkbook.endsWith("_R1.xlsx") ? "workbook_R1_2026.1" : "workbook_2026.1";
      const where = { materialCode_priceVersion: { materialCode: item.materialCode, priceVersion } };
      const existing = await tx.priceBank.findUnique({ where, select: {
        id: true, unit: true, unitPriceVnd: true, unitPriceUsd: true, priceCurrency: true,
      } });
      const published = item.unitPriceVnd !== null || item.unitPriceUsd !== null;
      if (existing && (existing.unit !== item.unit || existing.unitPriceVnd !== item.unitPriceVnd
        || existing.unitPriceUsd !== item.unitPriceUsd || existing.priceCurrency !== item.priceCurrency)) {
        await tx.priceHistory.create({ data: {
          priceBankId: existing.id,
          materialCode: item.materialCode,
          oldUnitPriceVnd: existing.unitPriceVnd,
          newUnitPriceVnd: item.unitPriceVnd,
          oldUnitPriceUsd: existing.unitPriceUsd,
          newUnitPriceUsd: item.unitPriceUsd,
          oldCurrency: existing.priceCurrency,
          newCurrency: item.priceCurrency,
          oldUnit: existing.unit,
          newUnit: item.unit,
          changedByUserId: manager.id,
        } });
      }
      await tx.priceBank.upsert({
        where,
        update: {
          materialName: item.materialName, unit: item.unit,
          unitPriceVnd: item.unitPriceVnd, unitPriceUsd: item.unitPriceUsd,
          priceCurrency: item.priceCurrency, materialGroup: item.materialGroup,
          sourceWorkbook: item.sourceWorkbook, sourceWorksheet: item.sourceWorksheet, sourceCell: item.sourceCell,
          status: published ? DataStatus.ACTIVE : DataStatus.DRAFT,
          isActive: published, approvedById: published ? manager.id : null,
        },
        create: {
          materialCode: item.materialCode, materialName: item.materialName, unit: item.unit,
          unitPriceVnd: item.unitPriceVnd, unitPriceUsd: item.unitPriceUsd,
          priceCurrency: item.priceCurrency, materialGroup: item.materialGroup,
          sourceWorkbook: item.sourceWorkbook, sourceWorksheet: item.sourceWorksheet, sourceCell: item.sourceCell,
          priceVersion, status: published ? DataStatus.ACTIVE : DataStatus.DRAFT,
          isActive: published, createdById: manager.id, approvedById: published ? manager.id : null,
        },
      });
      if (existing) priceUpdated++; else priceCreated++;
    }

    for (const profile of imported.profiles) {
      const where = { profileCode_profileVersion: { profileCode: profile.profileCode, profileVersion: profile.profileVersion } };
      const existing = await tx.productCostingProfile.findUnique({ where, select: { id: true } });
      await tx.productCostingProfile.upsert({
        where,
        update: {
          productCategory: profile.productCategory, productName: profile.productName,
          structureType: profile.structureType, woodSpecies: profile.woodSpecies, finishType: profile.finishType,
          thicknessMm: profile.thicknessMm, widthMm: profile.widthMm, lengthMm: profile.lengthMm,
          unit: profile.unit, sourceCurrency: profile.sourceCurrency, sourceExchangeRate: profile.sourceExchangeRate,
          baselineCostVnd: profile.baselineCostVnd, baselineCostUsd: profile.baselineCostUsd,
          baselineUnitPriceUsd: profile.baselineUnitPriceUsd, baselineUnitPriceVnd: profile.baselineUnitPriceVnd, baselineCostPriceRatio: profile.baselineCostPriceRatio,
          baselineEbitPercent: profile.baselineEbitPercent, bomJson: profile.bomJson,
          calculationJson: profile.calculationJson, sourceWorkbook: profile.sourceWorkbook,
          sourceWorksheet: profile.sourceWorksheet, sourceRow: profile.sourceRow,
          status: profile.status, isActive: profile.isActive,
        },
        create: { ...profile },
      });
      if (existing) profileUpdated++; else profileCreated++;
    }
  }, { timeout: 120_000, maxWait: 10_000 });

  console.log(JSON.stringify({
    workbooks: files.map((file) => file.filename),
    priceBank: { parsed: imported.prices.length, created: priceCreated, updated: priceUpdated },
    productCostingProfiles: {
      parsed: imported.profiles.length, created: profileCreated, updated: profileUpdated,
      active: imported.profiles.filter((profile) => profile.isActive).length,
      draftMissingPrice: imported.profiles.filter((profile) => !profile.isActive).length,
    },
    warnings: imported.warnings,
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Costing workbook import failed");
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
