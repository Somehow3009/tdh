import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import type { TdswProductSpecification } from "../../shared/tdswProductSpecifications";
import { PRODUCT_REFERENCE_IMAGE_FILES } from "../../shared/productReferenceImageManifest";

const sourceDirectory = path.resolve(process.cwd(), "docs", "qa");
const sourceFilePrefix = "2026_Bang quy";

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object" && "richText" in value) {
    return value.richText.map((part) => part.text).join("").trim();
  }
  if (typeof value === "object" && "result" in value) return String(value.result ?? "").trim();
  return String(value).trim();
}

function cellNumber(value: ExcelJS.CellValue): number | null {
  const parsed = Number(cellText(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function categoryForRow(sheetName: string, productName: string): string {
  if (sheetName.includes("OUTDOOR")) {
    return /decking|gạch gỗ/i.test(productName) ? "OUTDOOR_DECKING" : "OUTDOOR_WALL";
  }
  return /vách|trần/i.test(productName) ? "INDOOR_WALL_CEILING" : "INDOOR_FLOORING";
}

function profileImageCodeByRow(worksheet: ExcelJS.Worksheet): Map<number, string> {
  const imageCodesByRow = new Map<number, string>();
  const profileMerges = worksheet.model.merges.flatMap((range) => {
    const match = range.match(/^\$?G\$?(\d+)(?::\$?G\$?(\d+))?$/);
    return match ? [{ first: Number(match[1]), last: Number(match[2] ?? match[1]) }] : [];
  });

  for (const image of worksheet.getImages()) {
    const anchorRow = image.range.tl.nativeRow + 1;
    if (image.range.tl.nativeCol !== 6) continue;
    const code = cellText(worksheet.getRow(anchorRow).getCell(1).value).toLocaleUpperCase("en-US");
    if (!PRODUCT_REFERENCE_IMAGE_FILES[code]) continue;
    const mergedRange = profileMerges.find(({ first, last }) => anchorRow >= first && anchorRow <= last);
    const firstRow = mergedRange?.first ?? anchorRow;
    const lastImageRow = image.range.br ? Math.ceil(image.range.br.row) : anchorRow;
    const lastRow = mergedRange?.last ?? Math.max(anchorRow, lastImageRow);
    for (let row = firstRow; row <= lastRow; row++) {
      const currentCode = imageCodesByRow.get(row);
      if (currentCode && currentCode !== code) {
        throw new Error(`Conflicting profile images in ${worksheet.name} row ${row}`);
      }
      imageCodesByRow.set(row, code);
    }
  }
  return imageCodesByRow;
}

export async function parseTdswProductSpecifications(workbookBuffer: Uint8Array): Promise<TdswProductSpecification[]> {
  const workbook = new ExcelJS.Workbook();
  const workbookArrayBuffer = new ArrayBuffer(workbookBuffer.byteLength);
  new Uint8Array(workbookArrayBuffer).set(workbookBuffer);
  await workbook.xlsx.load(workbookArrayBuffer);
  const specificationSheets = workbook.worksheets.filter((sheet) => sheet.name.startsWith("TDSW - "));
  const expectedSheets = ["TDSW - OUTDOOR", "TDSW - INTERIOR (new)"];
  if (expectedSheets.some((name) => !specificationSheets.some((sheet) => sheet.name === name))) {
    throw new Error("TDSW specification workbook is missing a required product sheet");
  }
  const specifications: TdswProductSpecification[] = [];

  for (const worksheet of specificationSheets) {
    const imageCodesByRow = profileImageCodeByRow(worksheet);
    const surfaceLabels = [11, 12, 13, 14].map((column) => cellText(worksheet.getRow(11).getCell(column).value));
    for (let rowNumber = 12; rowNumber <= worksheet.rowCount; rowNumber++) {
      const row = worksheet.getRow(rowNumber);
      const productCode = cellText(row.getCell(1).value).toLocaleUpperCase("en-US");
      const productName = cellText(row.getCell(2).value).replace(/\s+/g, " ");
      if (!productCode) {
        const hasProductDimensions = [3, 4, 5].some((column) => cellNumber(row.getCell(column).value) !== null)
          || Boolean(cellText(row.getCell(6).value));
        if (hasProductDimensions) {
          throw new Error(`TDSW product row is missing its product code in ${worksheet.name} row ${rowNumber}`);
        }
        continue;
      }
      if (!/^(INT|OUT)_\d+(?:\.\d+)?$/.test(productCode) || !productName) {
        throw new Error(`Incomplete TDSW product row in ${worksheet.name} row ${rowNumber}`);
      }

      const imageCode = imageCodesByRow.get(rowNumber) ?? null;
      specifications.push({
        productCode,
        productName,
        productCategory: categoryForRow(worksheet.name, productName),
        thicknessMm: cellNumber(row.getCell(3).value),
        finishedWidthMm: cellNumber(row.getCell(4).value),
        overallWidthMm: cellNumber(row.getCell(5).value),
        lengthSpecification: cellText(row.getCell(6).value),
        woodMaterial: cellText(row.getCell(8).value),
        finishLayer: cellText(row.getCell(9).value),
        treatment: cellText(row.getCell(10).value),
        surfaceOptions: surfaceLabels.flatMap((label, index) =>
          cellText(row.getCell(index + 11).value).includes("✓") ? [label] : []),
        imageCode,
        imageSrc: imageCode ? `/product-images/${PRODUCT_REFERENCE_IMAGE_FILES[imageCode]}` : null,
        sourceWorksheet: worksheet.name,
        sourceRow: rowNumber,
      });
    }
  }

  if (specifications.length === 0) throw new Error("TDSW specification workbook contains no product profiles");
  return specifications;
}

async function loadSpecifications(): Promise<TdswProductSpecification[]> {
  const files = await readdir(sourceDirectory);
  const sourceFile = files.find((file) => file.startsWith(sourceFilePrefix) && file.endsWith(".xlsx"));
  if (!sourceFile) throw new Error(`TDSW specification workbook starting with "${sourceFilePrefix}" was not found`);
  const buffer = await readFile(path.join(sourceDirectory, sourceFile));
  return parseTdswProductSpecifications(buffer);
}

let specificationsPromise: Promise<TdswProductSpecification[]> | undefined;

export function getTdswProductSpecifications(): Promise<TdswProductSpecification[]> {
  specificationsPromise ??= loadSpecifications();
  return specificationsPromise;
}
