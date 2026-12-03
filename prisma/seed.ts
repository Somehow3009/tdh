import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { APPROVAL_POLICY_SETTING_KEYS, DEFAULT_APPROVAL_POLICY } from "../src/server/services/approvalPolicy";
import { DepartmentCode, PositionLevel, SystemRole, DataStatus } from "../src/shared/domainEnums";

const prisma = new PrismaClient();
const seedPassword = process.env.TDH_SEED_PASSWORD ?? "";

if (!seedPassword) {
  throw new Error("Set TDH_SEED_PASSWORD to a temporary development password before seeding.");
}

const accounts = [
  { username: "admin_khang", fullName: "System Administrator - Khang", role: SystemRole.SYSTEM_ADMIN, departmentCode: DepartmentCode.ADMIN, positionLevel: PositionLevel.MANAGER },
  { username: "sales_mgr", fullName: "Sales Manager", role: SystemRole.SALES_MANAGER, departmentCode: DepartmentCode.SALES, positionLevel: PositionLevel.MANAGER },
  { username: "dung_tech", fullName: "Technical Manager - Dung", role: SystemRole.TECH_MANAGER, departmentCode: DepartmentCode.TECHNICAL, positionLevel: PositionLevel.MANAGER },
  { username: "mai_pricing", fullName: "Pricing Manager - Mai", role: SystemRole.PRICING_MANAGER, departmentCode: DepartmentCode.PRICING, positionLevel: PositionLevel.MANAGER },
  { username: "hieu_exec", fullName: "Executive - Hieu", role: SystemRole.EXECUTIVE, departmentCode: DepartmentCode.EXECUTIVE, positionLevel: PositionLevel.MANAGER },
  { username: "sales_staff", fullName: "Sales Staff", role: SystemRole.SALES_STAFF, departmentCode: DepartmentCode.SALES, positionLevel: PositionLevel.STAFF, managerRole: SystemRole.SALES_MANAGER },
  { username: "tech_staff", fullName: "Technical Staff", role: SystemRole.TECH_STAFF, departmentCode: DepartmentCode.TECHNICAL, positionLevel: PositionLevel.STAFF, managerRole: SystemRole.TECH_MANAGER },
  { username: "pricing_staff", fullName: "Pricing Staff", role: SystemRole.PRICING_STAFF, departmentCode: DepartmentCode.PRICING, positionLevel: PositionLevel.STAFF, managerRole: SystemRole.PRICING_MANAGER },
];

const prices = [
  { materialCode: "201-0000013", materialName: "Ash (Russian) clear sawn timber 26mm", unit: "m3", unitPriceVnd: 19_898_025 },
  { materialCode: "201-0000124", materialName: "Gỗ Oak (Sồi Mỹ) Phôi Tinh 50mm", unit: "m3", unitPriceVnd: 32_950_000 },
  { materialCode: "201-0000003", materialName: "Thermo Pine 32mm", unit: "m3", unitPriceVnd: 7_963_136 },
  { materialCode: "222-0000010", materialName: "EPI 1922 wood glue", unit: "kg", unitPriceVnd: 32_300 },
  { materialCode: "222-0000008", materialName: "PRF wood glue", unit: "kg", unitPriceVnd: 229_500 },
  { materialCode: "205-0000042", materialName: "Poplar plywood 9mm", unit: "sheet", unitPriceVnd: 325_000 },
  { materialCode: "VTP1", materialName: "Khung xương Thông H3 23×42 mm, pát/vít mạ kẽm", unit: "m2", unitPriceVnd: 97_900, materialGroup: "HARDWARE_VTP" },
  { materialCode: "VTP2", materialName: "Khung xương Thông H3 23×42 mm, pát/vít Inox 304", unit: "m2", unitPriceVnd: 110_000, materialGroup: "HARDWARE_VTP" },
  { materialCode: "VTP3", materialName: "Khung xương Thông H3 30×30 mm, pát/vít mạ kẽm", unit: "m2", unitPriceVnd: 181_500, materialGroup: "HARDWARE_VTP" },
  { materialCode: "VTP4", materialName: "Khung xương Thông H3 30×30 mm, pát/vít Inox 304", unit: "m2", unitPriceVnd: 194_700, materialGroup: "HARDWARE_VTP" },
  { materialCode: "VTP5", materialName: "Trần thả ±500 mm, xương Thông H3 30×30 mm, pát/vít mạ kẽm", unit: "m2", unitPriceVnd: 262_900, materialGroup: "HARDWARE_VTP" },
  { materialCode: "VTP6", materialName: "Trần thả ±500 mm, xương Thông H3 30×30 mm, pát/vít Inox 304", unit: "m2", unitPriceVnd: 278_300, materialGroup: "HARDWARE_VTP" },
];

const norms = [
  { structureType: "2_LAYER", woodYieldFactor: 3.2, glueNormKgSqm: 0.33, normVersion: "norm_v2026.1" },
  { structureType: "3_LAYER", woodYieldFactor: 1.5, glueNormKgSqm: 0.33, normVersion: "norm_v2026.1" },
  { structureType: "3_LAYER", woodYieldFactor: 1.5, glueNormKgSqm: 0.35, normVersion: "norm_v2026.2" },
  { structureType: "SOLID", woodYieldFactor: 2.0, glueNormKgSqm: 0, normVersion: "norm_v2026.1" },
  { structureType: "PLYWOOD", woodYieldFactor: 1.03, glueNormKgSqm: 0.33, normVersion: "norm_v2026.1" },
];

async function main() {
  const passwordHash = await bcrypt.hash(seedPassword, 10);
  for (const account of accounts) {
    const manager = "managerRole" in account
      ? await prisma.user.findFirstOrThrow({ where: { role: account.managerRole } })
      : null;
    await prisma.user.upsert({
      where: { username: account.username },
      update: {},
      create: {
        username: account.username,
        fullName: account.fullName,
        role: account.role,
        departmentCode: account.departmentCode,
        positionLevel: account.positionLevel,
        passwordHash,
        managerId: manager?.id,
      },
    });
  }

  for (const price of prices) {
    await prisma.priceBank.upsert({
      where: { materialCode_priceVersion: { materialCode: price.materialCode, priceVersion: "price_v2026.1" } },
      update: price.materialGroup === "HARDWARE_VTP" ? {
        materialName: price.materialName, unit: price.unit, unitPriceVnd: price.unitPriceVnd,
        status: DataStatus.ACTIVE, isActive: true,
      } : {},
      create: { ...price, priceVersion: "price_v2026.1", status: DataStatus.ACTIVE, isActive: true },
    });
  }
  for (const norm of norms) {
    await prisma.technicalNorm.upsert({
      where: { structureType_normVersion: { structureType: norm.structureType, normVersion: norm.normVersion } },
      update: {},
      create: { ...norm, status: DataStatus.ACTIVE, isActive: true },
    });
  }
  await prisma.systemSetting.upsert({ where: { settingKey: "USD_VND_RATE" }, update: {}, create: { settingKey: "USD_VND_RATE", numberValue: 26_100 } });
  await prisma.systemSetting.upsert({ where: { settingKey: "COST_PRICE_RATIO" }, update: {}, create: { settingKey: "COST_PRICE_RATIO", numberValue: DEFAULT_APPROVAL_POLICY.maxBaselineCostPriceRatio } });
  for (const [policyKey, settingKey] of Object.entries(APPROVAL_POLICY_SETTING_KEYS)) {
    await prisma.systemSetting.upsert({ where: { settingKey }, update: {}, create: { settingKey, numberValue: DEFAULT_APPROVAL_POLICY[policyKey as keyof typeof DEFAULT_APPROVAL_POLICY] } });
  }
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
