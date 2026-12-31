import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");
const docsDirectory = path.resolve("docs/refactor/docs");
const priceWorkbookName = "Ma vat tu + Don gia.xlsx";
const catalogWorkbookName = "Bang_Anh_Xa_Sales_vs_Costing.xlsx";
const supportedUnitsJson = '["m2", "m3", "m_dai", "thanh"]';

function text(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") return value.text.trim();
    if ("richText" in value && Array.isArray(value.richText)) return value.richText.map((part) => part.text).join("").trim();
    if ("result" in value) return String(value.result ?? "").trim();
  }
  return String(value).trim();
}

function numberValue(value: ExcelJS.CellValue): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const raw = text(value).replace(/\s/g, "");
  if (!raw) return null;
  const parsed = Number(raw.replace(/\./g, "").replace(/,/g, "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
    .replace(/đ/g, "d").replace(/[^a-z0-9]/g, "");
}

function materialGroup(name: string, code: string): string {
  const n = normalize(`${name} ${code}`);
  if (/plywood|vanlot|vanep/.test(n)) return "PLYWOOD";
  if (/veneer|vanlang/.test(n)) return "VENEER";
  if (/keo/.test(n)) return "KEO";
  if (/son|paint/.test(n)) return "SON";
  if (/hoa?chat|chemical/.test(n)) return "HOA_CHAT";
  if (/go|wood|ash|oak|pine|thong/.test(n)) return "GO_PHOI";
  return "HOA_CHAT";
}

function stableCode(workbookName: string, sheetName: string, rowNumber: number): string {
  const source = normalize(path.basename(workbookName).replace(/\.xlsx$/i, "") + sheetName + rowNumber);
  return `CSDL-${source.slice(-48).toUpperCase()}`;
}

async function readWorkbook(fileName: string): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path.join(docsDirectory, fileName));
  return workbook;
}

async function seedPriceBank() {
  const priceWorkbook = await readWorkbook(priceWorkbookName);
  const sheet = priceWorkbook.worksheets[0];
  const rows: Array<{ materialCode: string; materialName: string; unit: string | null; unitPriceVnd: number | null }> = [];
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
    const row = sheet.getRow(rowNumber);
    const materialCode = text(row.getCell(1).value);
    const materialName = text(row.getCell(2).value);
    if (!materialCode || !materialName) continue;
    rows.push({ materialCode, materialName, unit: text(row.getCell(3).value) || null, unitPriceVnd: numberValue(row.getCell(4).value) });
  }

  const csdlRows: Array<{ materialCode: string; materialName: string; unit: string | null; unitPriceUsd: number | null; unitPriceVnd: number | null; sourceWorkbook: string; sourceWorksheet: string }> = [];
  for (const fileName of fs.readdirSync(docsDirectory).filter((name) => /\.xlsx$/i.test(name) && (name.includes("0622") || /R1/i.test(name)))) {
    const workbook = await readWorkbook(fileName);
    const csdl = workbook.getWorksheet("CSDL");
    if (!csdl) continue;
    let exchangeRate: number | null = null;
    const rateCandidate = numberValue(csdl.getRow(1).getCell(4).value);
    if (rateCandidate) exchangeRate = rateCandidate;
    for (let rowNumber = 6; rowNumber <= csdl.rowCount; rowNumber++) {
      const row = csdl.getRow(rowNumber);
      const materialName = text(row.getCell(2).value);
      const unit = text(row.getCell(3).value) || null;
      const usd = numberValue(row.getCell(4).value);
      if (!materialName || !unit || usd === null) continue;
      const match = rows.find((candidate) => normalize(candidate.materialName) === normalize(materialName) && normalize(candidate.unit ?? "") === normalize(unit));
      csdlRows.push({
        materialCode: match?.materialCode ?? stableCode(fileName, "CSDL", rowNumber),
        materialName,
        unit,
        unitPriceUsd: usd,
        unitPriceVnd: exchangeRate ? usd * exchangeRate : null,
        sourceWorkbook: fileName,
        sourceWorksheet: "CSDL",
      });
    }
  }

  if (apply) {
    const manager = await prisma.user.findFirst({ where: { role: "PRICING_MANAGER", isActive: true }, select: { id: true } });
    if (!manager) throw new Error("An active PRICING_MANAGER account is required.");
    const priceVersion = process.env.PRICE_BANK_IMPORT_VERSION ?? "price_v2026.1";
    const mainData = rows.map((row) => ({
      materialCode: row.materialCode,
      materialName: row.materialName,
      unit: row.unit,
      unitPriceVnd: row.unitPriceVnd,
      priceCurrency: "VND",
      materialGroup: materialGroup(row.materialName, row.materialCode),
      sourceWorkbook: priceWorkbookName,
      sourceWorksheet: sheet.name,
      isActive: true,
      status: "ACTIVE",
      createdById: manager.id,
      approvedById: manager.id,
      priceVersion,
    }));
    const csdlData = csdlRows.map((row) => ({
      materialCode: row.materialCode,
      materialName: row.materialName,
      unit: row.unit,
      unitPriceVnd: row.unitPriceVnd,
      unitPriceUsd: row.unitPriceUsd,
      priceCurrency: row.unitPriceUsd !== null ? "USD" : "VND",
      materialGroup: materialGroup(row.materialName, row.materialCode),
      sourceWorkbook: row.sourceWorkbook,
      sourceWorksheet: row.sourceWorksheet,
      isActive: true,
      status: "ACTIVE",
      createdById: manager.id,
      approvedById: manager.id,
      priceVersion,
    }));
    const allCodes = [...new Set([...mainData, ...csdlData].map((row) => row.materialCode))];
    const existingCodes = new Set<string>();
    for (let offset = 0; offset < allCodes.length; offset += 500) {
      const existing = await prisma.priceBank.findMany({
        where: { priceVersion, materialCode: { in: allCodes.slice(offset, offset + 500) } },
        select: { materialCode: true },
      });
      existing.forEach((row) => existingCodes.add(row.materialCode));
    }
    const missingMainData = mainData.filter((row) => !existingCodes.has(row.materialCode));
    await prisma.priceBank.createMany({ data: missingMainData });
    for (const row of mainData) existingCodes.add(row.materialCode);
    await prisma.priceBank.createMany({ data: csdlData.filter((row) => !existingCodes.has(row.materialCode)) });
  }
  console.log(`PriceBank: workbook=${rows.length}, CSDL=${csdlRows.length}, syntheticCodes=${csdlRows.filter((row) => row.materialCode.startsWith("CSDL-")).length}`);
}

async function seedCatalog() {
  const workbook = await readWorkbook(catalogWorkbookName);
  const sheet = workbook.getWorksheet("Đối soát");
  if (!sheet) throw new Error("Sheet Đối soát not found.");
  const catalogRows: Array<{ salesSku: string; productName: string; category: "INTERIOR" | "OUTDOOR"; profileId: bigint | null; sourceWorkbook: string }> = [];
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
    const row = sheet.getRow(rowNumber);
    const salesSku = text(row.getCell(2).value);
    const productName = text(row.getCell(3).value);
    if (!salesSku || !productName) continue;
    catalogRows.push({ salesSku, productName, category: salesSku.startsWith("INT_") ? "INTERIOR" : "OUTDOOR", profileId: null, sourceWorkbook: text(row.getCell(5).value) });
  }

  const profiles = await prisma.productCostingProfile.findMany({ select: { id: true, sourceWorkbook: true, productName: true } });
  for (const row of catalogRows) {
    const reconciliationRow = sheet.getRow(catalogRows.indexOf(row) + 2);
    const expectedProfiles = text(reconciliationRow.getCell(7).value);
    const candidates = profiles.filter((profile) => normalize(profile.sourceWorkbook) === normalize(row.sourceWorkbook));
    const exact = candidates.find((profile) => normalize(expectedProfiles).includes(normalize(profile.productName)));
    row.profileId = exact?.id ?? null;
  }

  if (apply) {
    await prisma.$executeRawUnsafe("DELETE FROM [dbo].[SalesProductCatalog]");
    await prisma.salesProductCatalog.createMany({
      data: catalogRows.map((row) => ({
        salesSku: row.salesSku,
        productName: row.productName,
        category: row.category,
        defaultCostingProfileId: row.profileId,
        supportedUnitsJson,
        isActive: true,
      })),
    });
  }
  console.log(`SalesProductCatalog: rows=${catalogRows.length}, profileLinks=${catalogRows.filter((row) => row.profileId !== null).length}, nullLinks=${catalogRows.filter((row) => row.profileId === null).length}`);
}

async function seedSurfaceOperations() {
  const operations = [
    ["WIRE_BRUSH", "Cào cước"],
    ["SAND_BLAST", "Bắn cát"],
    ["EMBOSSED", "Cán vân"],
    ["SAWCUT", "Cưa mặt"],
    ["GROOVED", "Chạy rãnh"],
  ];
  if (apply) {
    await prisma.surfaceOperationPrice.deleteMany({ where: { operationCode: { in: operations.map(([operationCode]) => operationCode) } } });
    await prisma.surfaceOperationPrice.createMany({
      data: operations.map(([operationCode, operationName]) => ({
        operationCode,
        operationName,
        unitPriceVndPerSqm: null,
        unitPriceUsdPerSqm: null,
        isActive: true,
      })),
    });
  }
  console.log(`SurfaceOperationPrice: operations=${operations.length}`);
}

async function main() {
  console.log(apply ? "Mode: APPLY" : "Mode: DRY-RUN (use --apply to write)");
  await seedPriceBank();
  await seedCatalog();
  await seedSurfaceOperations();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
