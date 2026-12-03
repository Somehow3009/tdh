/**
 * Upserts the six approved VTP master packages only.
 * Run with `npm run db:sync-vtp`; this intentionally does not run the full seed.
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { DataStatus } from "../src/shared/domainEnums";

const prisma = new PrismaClient();
const PRICE_VERSION = "price_v2026.1";
const packages = [
  { materialCode: "VTP1", materialName: "Khung xương gỗ Thông H3 23x42 mm, pát/vít mạ kẽm", unitPriceVnd: 97_900 },
  { materialCode: "VTP2", materialName: "Khung xương gỗ Thông H3 23x42 mm, pát/vít Inox 304", unitPriceVnd: 110_000 },
  { materialCode: "VTP3", materialName: "Khung xương gỗ Thông H3 30x30 mm, pát/vít mạ kẽm", unitPriceVnd: 181_500 },
  { materialCode: "VTP4", materialName: "Khung xương gỗ Thông H3 30x30 mm, pát/vít Inox 304", unitPriceVnd: 194_700 },
  { materialCode: "VTP5", materialName: "Trần thả ±500 mm, xương Thông H3 30x30 mm, pát/vít mạ kẽm", unitPriceVnd: 262_900 },
  { materialCode: "VTP6", materialName: "Trần thả ±500 mm, xương Thông H3 30x30 mm, pát/vít Inox 304", unitPriceVnd: 278_300 },
] as const;

async function main() {
  const pricingManager = await prisma.user.findFirst({ where: { role: "PRICING_MANAGER", isActive: true }, select: { id: true } });
  await prisma.$transaction(async (tx) => {
    for (const item of packages) {
      const existing = await tx.priceBank.findUnique({
        where: { materialCode_priceVersion: { materialCode: item.materialCode, priceVersion: PRICE_VERSION } },
        select: { id: true, unit: true, unitPriceVnd: true, priceCurrency: true },
      });
      if (existing && (existing.unit !== "m2" || existing.unitPriceVnd !== item.unitPriceVnd || existing.priceCurrency !== "VND")) {
        if (!pricingManager) throw new Error("An active Pricing Manager is required to audit VTP price changes.");
        await tx.priceHistory.create({ data: {
          priceBankId: existing.id, materialCode: item.materialCode,
          oldUnitPriceVnd: existing.unitPriceVnd, newUnitPriceVnd: item.unitPriceVnd,
          oldCurrency: existing.priceCurrency, newCurrency: "VND", oldUnit: existing.unit, newUnit: "m2",
          changedByUserId: pricingManager.id,
        } });
      }
      await tx.priceBank.upsert({
        where: { materialCode_priceVersion: { materialCode: item.materialCode, priceVersion: PRICE_VERSION } },
        update: { materialName: item.materialName, materialGroup: "HARDWARE_VTP", unit: "m2", unitPriceVnd: item.unitPriceVnd,
          unitPriceUsd: null, priceCurrency: "VND", status: DataStatus.ACTIVE, isActive: true },
        create: { ...item, unit: "m2", priceCurrency: "VND", materialGroup: "HARDWARE_VTP", priceVersion: PRICE_VERSION,
          status: DataStatus.ACTIVE, isActive: true, approvedById: pricingManager?.id ?? null },
      });
    }
  });
  console.log(`Synchronized ${packages.length} VTP master packages as active m² prices.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Unable to synchronize VTP package prices.");
  process.exitCode = 1;
}).finally(async () => prisma.$disconnect());
