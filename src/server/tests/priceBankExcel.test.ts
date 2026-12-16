import "dotenv/config";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import ExcelJS from "exceljs";
import { buildPriceBankWorkbook, parsePriceBankWorkbook } from "../services/priceBankExcel";
import { priceBankSourceWorkbookPath } from "../services/sourceWorkbookPaths";

test("imports all unique material codes and keeps incomplete prices out of PUBLISHED", async () => {
  const sourcePath = priceBankSourceWorkbookPath();
  const rows = await parsePriceBankWorkbook(await fs.readFile(sourcePath));
  const ready = rows.filter((row) => row.unit !== null && row.unitPriceVnd !== null);
  const drafts = rows.filter((row) => row.unit === null || row.unitPriceVnd === null);

  assert.equal(rows.length, 1_894);
  assert.equal(new Set(rows.map((row) => row.materialCode)).size, rows.length);
  assert.equal(ready.length, 1_885);
  assert.equal(drafts.length, 9);
  assert.ok(rows.some((row) => row.materialGroup === "WOOD"));
  assert.ok(rows.some((row) => row.materialGroup === "HARDWARE_VTP"));
});

test("exports the price bank as a readable XLSX workbook", async () => {
  const workbook = buildPriceBankWorkbook([{
    materialCode: "TEST-001", materialName: "Test material", unit: "kg", unitPriceVnd: 1234,
    materialGroup: "OTHER", status: "ACTIVE", priceVersion: "test_v1", updatedAt: new Date("2026-01-01T00:00:00Z"),
  }]);
  const bytes = await workbook.xlsx.writeBuffer();
  const imported = new ExcelJS.Workbook();
  await imported.xlsx.load(bytes);
  const sheet = imported.worksheets[0];

  assert.equal(sheet.getRow(1).getCell(1).text, "Mã vật tư");
  assert.equal(sheet.getRow(2).getCell(1).text, "TEST-001");
  assert.equal(sheet.getRow(2).getCell(4).value, 1234);
});
