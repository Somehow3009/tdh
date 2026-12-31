import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

async function main() {
  const profiles = await prisma.productCostingProfile.findMany({
    select: {
      id: true,
      profileCode: true,
      baselineUnitPriceVnd: true,
      baselineCostVnd: true,
      baselineCostPriceRatio: true,
      status: true,
      isActive: true,
    },
  });
  const missing = profiles.filter((profile) =>
    profile.status !== "ACTIVE"
    || !profile.isActive
    || !profile.baselineUnitPriceVnd
    || profile.baselineUnitPriceVnd <= 0
    || !profile.baselineCostVnd
    || profile.baselineCostVnd <= 0);
  console.log(JSON.stringify({ mode: apply ? "APPLY" : "DRY_RUN", totalProfiles: profiles.length, fallbackCandidates: missing.length }));
  if (!apply) return;

  for (const profile of missing) {
    await prisma.productCostingProfile.update({
      where: { id: profile.id },
      data: {
        baselineUnitPriceVnd: 1_000_000,
        baselineCostVnd: 540_000,
        baselineCostPriceRatio: 0.54,
        sourceCurrency: "VND",
        status: "ACTIVE",
        isActive: true,
      },
    });
  }
  console.log("Fallback costing profiles applied.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
