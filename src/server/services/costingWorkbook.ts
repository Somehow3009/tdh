import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { calculateQuotationCosting } from "./costingEngine";

export type WorkbookCurrency = "USD" | "VND" | null;

export interface ImportedWorkbookPrice {
  materialCode: string;
  materialName: string;
  unit: string;
  unitPriceUsd: number | null;
  unitPriceVnd: number | null;
  priceCurrency: Exclude<WorkbookCurrency, null>;
  materialGroup: string;
  sourceWorkbook: string;
  sourceWorksheet: string;
  sourceCell: string;
}

export interface ImportedCostingProfile {
  profileCode: string;
  productCategory: string;
  productName: string;
  structureType: string | null;
  woodSpecies: string | null;
  finishType: string | null;
  thicknessMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
  unit: string | null;
  sourceCurrency: string | null;
  sourceExchangeRate: number | null;
  baselineCostVnd: number | null;
  baselineCostUsd: number | null;
  baselineUnitPriceUsd: number | null;
  baselineUnitPriceVnd: number | null;
  baselineCostPriceRatio: number | null;
  baselineEbitPercent: number | null;
  bomJson: string;
  calculationJson: string;
  sourceWorkbook: string;
  sourceWorksheet: string;
  sourceRow: number;
  profileVersion: string;
  status: "ACTIVE" | "DRAFT";
  isActive: boolean;
}

/** Selects the workbook's matching price sheet without mixing finished and unfinished baselines. */
export function workbookProfilesForFinishing<T extends { finishType: string | null }>(
  profiles: T[],
  finishingOption: "UNFINISHED" | "FINISHED" | "FINISHED_WITH_ACCESSORIES",
): T[] {
  const explicit = profiles.some((profile) => profile.finishType === "NONE" || profile.finishType === "FINISHED");
  if (!explicit) return finishingOption === "FINISHED" ? profiles.filter((profile) => profile.finishType === null) : [];
  const target = finishingOption === "UNFINISHED" ? "NONE" : "FINISHED";
  return profiles.filter((profile) => profile.finishType === target);
}

export interface WorkbookImportResult {
  prices: ImportedWorkbookPrice[];
  profiles: ImportedCostingProfile[];
  warnings: string[];
}

const workbookCategories: Record<string, string> = {
  "1- Van vach trong_R1.xlsx": "INDOOR_WALL_CEILING",
  "2- Van san trong nha_R1.xlsx": "INDOOR_FLOORING",
  "3- Van vach ngoai_R1.xlsx": "OUTDOOR_WALL",
  "4- Decking_R1.xlsx": "OUTDOOR_DECKING",
  "5- 0622 Van vach trong.xlsx": "INDOOR_WALL_CEILING",
  "6- 0622 Van vach ngoai Thong Thermo.xlsx": "OUTDOOR_WALL",
  "7- 0618 Decking Thong Thermo.xlsx": "OUTDOOR_DECKING",
  "8- 0622 Decking Ash Thermo.xlsx": "OUTDOOR_DECKING",
  "9- 0622 Flooring.xlsx": "INDOOR_FLOORING",
  "CLT - Go Spruce.xlsx": "CLT",
  "GLT.xlsx": "GLT",
};

const fold = (value: unknown) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase().trim();
/** Return explicit core/backing labels preserved from workbook BOM rows. */
export function workbookProfileCoreMaterial(bomJson: string): string {
  try {
    const parsed = JSON.parse(bomJson) as { componentRows?: Array<{ values?: unknown[] }> };
    const rows = (parsed.componentRows ?? []).map((row) => row.values?.[1])
      .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
    const coreRows = rows.filter((name) => {
      const normalized = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      return /van nen|de go|cot|plywood|\bh[34]\b/.test(normalized);
    });
    return coreRows.length ? [...new Set(coreRows)].join(" + ") : "Không tách cốt trong dòng BOM nguồn";
  } catch {
    return "Không tách cốt trong dòng BOM nguồn";
  }
}

const scalar = (value: ExcelJS.CellValue): unknown => {
  if (value && typeof value === "object") {
    if ("result" in value) return value.result ?? null;
    if ("text" in value) return value.text ?? null;
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("formula" in value) return null;
  }
  return value ?? null;
};
const text = (value: ExcelJS.CellValue) => String(scalar(value) ?? "").trim();
const number = (value: ExcelJS.CellValue): number | null => {
  const result = scalar(value);
  if (typeof result === "number" && Number.isFinite(result)) return result;
  if (typeof result === "string" && result.trim() && Number.isFinite(Number(result))) return Number(result);
  return null;
};
const literalNumber = (cell: ExcelJS.Cell): number | null => {
  const value = cell.value;
  if (value && typeof value === "object" && ("formula" in value || "sharedFormula" in value)) return null;
  return number(value);
};
const digest = (value: string) => createHash("sha256").update(value, "utf8").digest("hex").slice(0, 16).toUpperCase();
const cellJson = (cell: ExcelJS.Cell) => {
  const value = cell.value;
  if (value && typeof value === "object" && ("formula" in value || "sharedFormula" in value)) {
    return { address: cell.address, formula: "formula" in value ? value.formula : value.sharedFormula,
      result: "result" in value ? value.result ?? null : null };
  }
  return { address: cell.address, value: scalar(value) };
};

function currencyFromLabel(label: string): WorkbookCurrency {
  const value = fold(label);
  if (value.includes("usd") || value.includes("$") || value.includes("us dollar")) return "USD";
  if (value.includes("vnd") || value.includes("vnđ") || value.includes("vnđ") || value.includes("đồng")) return "VND";
  return null;
}

function materialGroup(name: string, group: string): string {
  const value = fold(`${name} ${group}`);
  if (/veneer|van lang|van lang|oak|ash|spruce|pine|go |go$|thermo|radiata/.test(value)) return "WOOD";
  if (/plywood|van ep|van lot/.test(value)) return "PLYWOOD";
  if (/keo|glue|henkel|loctite|jowat|prf|epi/.test(value)) return "GLUE";
  if (/son|paint|pu|uv/.test(value)) return "PAINT";
  if (/vit|pat|inox|kim loai|gang|xương|xuong|khung|vtp|thep/.test(value)) return "HARDWARE_VTP";
  if (/bao bi|dong goi|carton|pack/.test(value)) return "PACKAGING";
  return "OTHER";
}

function workbookExchangeRate(workbook: ExcelJS.Workbook): number | null {
  for (const sheet of workbook.worksheets) {
    for (let row = 1; row <= Math.min(6, sheet.rowCount); row++) {
      for (let col = 1; col <= Math.min(20, sheet.columnCount); col++) {
        if (fold(text(sheet.getCell(row, col).value)).includes("ty gia")) {
          for (let next = col + 1; next <= Math.min(col + 3, sheet.columnCount); next++) {
            const value = number(sheet.getCell(row, next).value);
            if (value && value > 1000) return value;
          }
        }
      }
    }
  }
  return null;
}

function sourcePriceRows(filename: string, workbook: ExcelJS.Workbook): ImportedWorkbookPrice[] {
  const prices: ImportedWorkbookPrice[] = [];
  for (const sheet of workbook.worksheets) {
    const sheetKey = fold(sheet.name);
    if (!sheetKey.includes("csdl") && !sheetKey.includes("gvt")) continue;
    const isGlt = filename === "GLT.xlsx";
    const nameCol = isGlt ? 4 : 2;
    const unitCol = isGlt ? 6 : sheetKey.includes("gvt") ? 4 : 3;
    const firstPriceCol = isGlt ? 7 : sheetKey.includes("gvt") ? 5 : 4;
    const headerRows = isGlt ? [2, 3] : [3, 4, 5];
    for (let row = 4; row <= sheet.rowCount; row++) {
      const itemName = text(sheet.getCell(row, nameCol).value);
      const unit = text(sheet.getCell(row, unitCol).value);
      if (!itemName || !unit) continue;
      const group = isGlt ? text(sheet.getCell(row, 3).value) : "";
      for (let col = firstPriceCol; col <= Math.min(sheet.columnCount, isGlt ? 13 : sheetKey.includes("gvt") ? 14 : 13); col++) {
        const value = number(sheet.getCell(row, col).value);
        if (value === null) continue;
        const labels = headerRows.map((headerRow) => text(sheet.getCell(headerRow, col).value)).filter(Boolean);
        const label = labels.join(" / ");
        const currency = currencyFromLabel(label) ?? (isGlt && col === 7 ? "VND" : isGlt || sheetKey.includes("gvt") ? "USD" : null);
        if (!currency) continue;
        const recordName = labels.length ? `${itemName} · ${label}` : itemName;
        const sourceCell = sheet.getCell(row, col).address;
        const sourceId = digest(`${filename}|${sheet.name}|${sourceCell}`);
        prices.push({
          materialCode: `SRC-${sourceId}`,
          materialName: recordName,
          unit: unit.toUpperCase(),
          unitPriceUsd: currency === "USD" ? value : null,
          unitPriceVnd: currency === "VND" ? value : null,
          priceCurrency: currency,
          materialGroup: materialGroup(recordName, group),
          sourceWorkbook: filename,
          sourceWorksheet: sheet.name,
          sourceCell,
        });
      }
    }
  }
  return prices;
}

function profileSheets(filename: string, workbook: ExcelJS.Workbook): ExcelJS.Worksheet[] {
  if (filename.startsWith("CLT")) return workbook.worksheets.filter((sheet) => fold(sheet.name) === "q.exw");
  if (filename === "GLT.xlsx") return workbook.worksheets.filter((sheet) => fold(sheet.name) === "bang tinh");
  // R1 costing workbooks use one costing sheet per commercial option. The
  // installation-material sheet is a separate catalogue, not a product profile.
  return workbook.worksheets.filter((sheet) => {
    const name = fold(sheet.name);
    return name.startsWith("bang tinh") && !name.includes("vat tu") && !name.includes("thi cong");
  });
}

type CatalogProduct = {
  sourceRecordCode: string;
  code: string | null;
  name: string;
  description: string;
  thicknessMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
};

function catalogRows(workbook: ExcelJS.Workbook) {
  const sheet = workbook.worksheets.find((candidate) => fold(candidate.name) === "bang gia");
  const byCode = new Map<string, CatalogProduct>();
  const bySourceRecordCode = new Map<string, CatalogProduct>();
  const byName = new Map<string, CatalogProduct[]>();
  if (!sheet) return { byCode, bySourceRecordCode, byName };
  for (let row = 11; row <= sheet.rowCount; row++) {
    const sourceRecordCode = text(sheet.getCell(row, 1).value);
    const code = text(sheet.getCell(row, 2).value);
    const name = text(sheet.getCell(row, 3).value);
    if ((!sourceRecordCode && !code) || !name || fold(name).includes("vat tu thi cong")) continue;
    const product = { sourceRecordCode, code: code || null, name, description: text(sheet.getCell(row, 4).value),
      thicknessMm: number(sheet.getCell(row, 5).value), widthMm: number(sheet.getCell(row, 6).value),
      lengthMm: literalNumber(sheet.getCell(row, 7)) };
    if (sourceRecordCode) bySourceRecordCode.set(sourceRecordCode, product);
    if (code) byCode.set(code, product);
    byName.set(fold(name), [...(byName.get(fold(name)) ?? []), product]);
  }
  return { byCode, bySourceRecordCode, byName };
}

function extractProfile(filename: string, sheet: ExcelJS.Worksheet, rowNumber: number, fx: number | null): ImportedCostingProfile | null {
  const row = sheet.getRow(rowNumber);
  const sourceCode = text(row.getCell(1).value);
  const productName = text(row.getCell(2).value) || text(row.getCell(3).value);
  if (!sourceCode || !productName || !/\d/.test(sourceCode)) return null;

  const headerRow = sheet.getRow(filename.startsWith("CLT") ? 11 : filename === "GLT.xlsx" ? 8 : 3);
  const labels = Array.from({ length: sheet.columnCount }, (_, index) => fold(text(headerRow.getCell(index + 1).value)));
  const rawCells = Array.from({ length: sheet.columnCount }, (_, index) => cellJson(row.getCell(index + 1)));
  const rawValues = Array.from({ length: sheet.columnCount }, (_, index) => scalar(row.getCell(index + 1).value));
  const getColumn = (predicate: (label: string) => boolean, preferLast = false): number | null => {
    const matches = labels.map((label, index) => predicate(label) ? index + 1 : 0).filter(Boolean);
    return matches.length ? matches[preferLast ? matches.length - 1 : 0] : null;
  };
  const priceCol = filename.startsWith("CLT")
    ? labels.findIndex((label) => label.includes("unit rate") && label.includes("vnd")) + 1
    : filename === "GLT.xlsx"
      ? labels.findIndex((label) => label.includes("don gia") && label.includes("vnd")) + 1
      : getColumn((label) => label.includes("don gia") && label.includes("vnd") && !label.includes("qui ra"), true);
  const priceUsdCol = filename === "GLT.xlsx" ? null
    : getColumn((label) => label.includes("don gia") && label.includes("usd") && !label.includes("m3"), true);
  const costUsdCol = filename === "GLT.xlsx" ? 22 : getColumn((label) => label.includes("don gia") && label.includes("usd") && !label.includes("m3"));
  const costVndCol = filename.startsWith("CLT")
    ? null
    : filename === "GLT.xlsx" ? null
      : getColumn((label) => label.includes("don gia") && label.includes("vnd") && !label.includes("qui ra"));
  const ratioCol = getColumn((label) => label.includes("cost/ban") || label.includes("cost/price"));
  const ebitCol = getColumn((label) => label.includes("loi nhuan truoc thue") || label.includes("ebit"));
  const unitCol = filename.startsWith("CLT") ? 8 : filename === "GLT.xlsx" ? 7 : 6;
  // CLT Q.EXW dimensions are ordered Dày/Rộng/Dài in columns E/F/G.
  const thicknessCol = filename.startsWith("CLT") ? 5 : filename === "GLT.xlsx" ? 4 : 3;
  const widthCol = filename.startsWith("CLT") ? 6 : filename === "GLT.xlsx" ? 5 : 4;
  const lengthCol = filename.startsWith("CLT") ? 7 : filename === "GLT.xlsx" ? 6 : 5;
  const sourceLengthCell = row.getCell(lengthCol);
  const sourceLengthMm = number(sourceLengthCell.value);
  const sourceLengthIsFormula = Boolean(sourceLengthCell.value && typeof sourceLengthCell.value === "object"
    && ("formula" in sourceLengthCell.value || "sharedFormula" in sourceLengthCell.value));
  const profileCode = `WB-${digest(`${filename}|${sheet.name}|${sourceCode}`)}`;
  const baselinePrice = priceCol ? number(row.getCell(priceCol).value) : null;
  const baselinePriceUsd = priceUsdCol ? number(row.getCell(priceUsdCol).value) : null;
  const baselineCostUsd = costUsdCol ? number(row.getCell(costUsdCol).value) : null;
  const baselineCostVnd = costVndCol ? number(row.getCell(costVndCol).value) : null;
  const ratio = ratioCol ? number(row.getCell(ratioCol).value) : null;
  if (baselinePrice === null && baselinePriceUsd === null && baselineCostUsd === null && baselineCostVnd === null
    && ratio === null && !sourceCode.includes(".")) return null;
  const ebit = ebitCol ? number(row.getCell(ebitCol).value) : null;
  const codeFolded = fold(`${filename} ${productName} ${text(row.getCell(4).value)}`);
  const sourceNote = rawValues.find((value): value is string => typeof value === "string"
    && /nhan cong|san xuat chung|sxc/i.test(fold(value))) ?? "";
  const noteRate = (label: string) => {
    const match = fold(sourceNote).match(new RegExp(`${label}\\s*:\\s*(\\d+(?:[.,]\\d+)?)\\s*%?`));
    if (!match) return null;
    const rate = Number(match[1].replace(",", "."));
    return Number.isFinite(rate) ? (rate > 1 ? rate / 100 : rate) : null;
  };
  const sourceLaborRate = number(row.getCell(25).value) ?? noteRate("nhan cong");
  const sourceOverheadRate = number(row.getCell(26).value) ?? noteRate("(?:san xuat chung|sxc)");
  const lengthHeader = labels[lengthCol - 1] ?? "";
  const structureType = filename === "GLT.xlsx" ? "GLT" : filename.startsWith("CLT") ? "CLT" : null;
  const woodSpecies = /spruce/.test(codeFolded) ? "SPRUCE" : /ash/.test(codeFolded) ? "ASH" : /oak|soi/.test(codeFolded) ? "OAK" : /thermo/.test(codeFolded) ? "THERMO_PINE" : null;
  const finishType = /khong son|khong-son/.test(fold(sheet.name)) ? "NONE" : /son ht|son hoan thien/.test(fold(sheet.name)) ? "FINISHED" : null;
  const category = workbookCategories[filename] ?? "OTHER";
  const formulaCells = rawCells.filter((cell) => "formula" in cell);
  const componentRows: Array<{ sourceRow: number; values: unknown[]; cells: Array<Record<string, unknown>> }> = [];
  for (let childRow = rowNumber + 1; childRow <= sheet.rowCount; childRow++) {
    const child = sheet.getRow(childRow);
    const childSerial = text(child.getCell(1).value);
    if (/^\d+(?:\.\d+)*$/.test(childSerial)) break;
    const values = Array.from({ length: sheet.columnCount }, (_, index) => scalar(child.getCell(index + 1).value));
    if (values.some((value) => value !== null && value !== "")) {
      componentRows.push({ sourceRow: childRow, values, cells: Array.from({ length: sheet.columnCount }, (_, index) => cellJson(child.getCell(index + 1))) });
    }
  }
  const bom = { sourceCode, sourceRecord: rawCells, formulaCells };
  Object.assign(bom, { componentRows });
  const calculation = {
    sourceValues: rawValues,
    headerLabels: labels,
    priceColumn: priceCol,
    costUsdColumn: costUsdCol,
    costVndColumn: costVndCol,
    costPriceRatioColumn: ratioCol,
    ebitColumn: ebitCol,
    baselineFormulaAvailable: formulaCells.length > 0,
    workbookRevision: filename.endsWith("_R1.xlsx") ? "R1" : "BASELINE",
    pricingOption: fold(sheet.name).includes("khong son") ? "UNFINISHED"
      : fold(sheet.name).includes("son ht") || fold(sheet.name).includes("son hoan thien") ? "FINISHED" : "SOURCE_DEFINED",
    sourceLaborRate,
    sourceOverheadRate,
    sourceMaterialCostUsd: number(row.getCell(14).value),
    sourceQuotedPriceVnd: number(row.getCell(18).value),
  };
  return {
    profileCode,
    productCategory: category,
    productName,
    structureType,
    woodSpecies,
    finishType,
    thicknessMm: number(row.getCell(thicknessCol).value),
    widthMm: number(row.getCell(widthCol).value),
    // Per-area formulas are yield values; only literal TDSW dimensions become physical lengths.
    lengthMm: filename.startsWith("CLT") || filename === "GLT.xlsx" ? sourceLengthMm
      : /dai|length/.test(lengthHeader) && !/so luong|sl\//.test(lengthHeader)
        && !sourceLengthIsFormula && sourceLengthMm !== null && Number.isInteger(sourceLengthMm)
        && sourceLengthMm > 0 && sourceLengthMm < 10_000 ? sourceLengthMm : null,
    unit: text(row.getCell(unitCol).value) || null,
    sourceCurrency: baselinePriceUsd !== null || baselineCostUsd !== null ? "USD" : baselineCostVnd !== null || baselinePrice !== null ? "VND" : null,
    sourceExchangeRate: fx,
    baselineCostVnd,
    baselineCostUsd,
    baselineUnitPriceUsd: baselinePriceUsd,
    baselineUnitPriceVnd: baselinePrice,
    baselineCostPriceRatio: ratio,
    baselineEbitPercent: ebit === null ? null : Math.abs(ebit) <= 1 ? ebit * 100 : ebit,
    bomJson: JSON.stringify(bom),
    calculationJson: JSON.stringify(calculation),
    sourceWorkbook: filename,
    sourceWorksheet: sheet.name,
    sourceRow: rowNumber,
    profileVersion: filename.endsWith("_R1.xlsx") ? "workbook_R1" : "workbook_v1",
    status: (baselinePrice !== null || (baselinePriceUsd !== null && fx !== null))
      && (baselineCostVnd !== null || (baselineCostUsd !== null && fx !== null)) ? "ACTIVE" : "DRAFT",
    isActive: (baselinePrice !== null || (baselinePriceUsd !== null && fx !== null))
      && (baselineCostVnd !== null || (baselineCostUsd !== null && fx !== null)),
  };
}

export async function parseCostingWorkbooks(files: Array<{ filename: string; buffer: Buffer }>): Promise<WorkbookImportResult> {
  const prices: ImportedWorkbookPrice[] = [];
  const profiles: ImportedCostingProfile[] = [];
  const warnings: string[] = [];
  for (const { filename, buffer } of files) {
    if (!(filename in workbookCategories)) {
      warnings.push(`Unrecognized workbook ignored: ${filename}`);
      continue;
    }
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const fx = workbookExchangeRate(workbook);
    const catalog = catalogRows(workbook);
    prices.push(...sourcePriceRows(filename, workbook));
    const gltQuotePrices = new Map<string, number>();
    if (filename === "GLT.xlsx") {
      const quoteSheet = workbook.worksheets.find((sheet) => fold(sheet.name) === "bao gia");
      if (quoteSheet) for (let row = 11; row <= quoteSheet.rowCount; row++) {
        const code = text(quoteSheet.getCell(row, 1).value);
        const price = number(quoteSheet.getCell(row, 10).value);
        if (code && price !== null) gltQuotePrices.set(code, price);
      }
    }
    const cltDirectMaterialCosts = new Map<string, { totalVnd: number; sourceRow: number }>();
    if (filename.startsWith("CLT")) {
      // CLT's Q.EXW contains selling rates, while KL!BI contains the source
      // workbook's total direct-material amount for each matching quote code.
      const klSheet = workbook.worksheets.find((sheet) => fold(sheet.name) === "kl");
      if (klSheet) for (let row = 10; row <= klSheet.rowCount; row++) {
        const sourceCode = text(klSheet.getCell(row, 1).value);
        const materialTotal = number(klSheet.getCell(row, 61).value); // BI: Tổng NVL (VND)
        if (/^\d+(?:\.\d+)*$/.test(sourceCode) && materialTotal !== null && materialTotal > 0) {
          cltDirectMaterialCosts.set(sourceCode, { totalVnd: materialTotal, sourceRow: row });
        }
      }
    }
    for (const sheet of profileSheets(filename, workbook)) {
      let recognized = 0;
      for (let row = 4; row <= sheet.rowCount; row++) {
        const profile = extractProfile(filename, sheet, row, fx);
        if (profile) {
          if (![profile.thicknessMm, profile.widthMm, profile.lengthMm].some((dimension) => dimension !== null)
            && profile.baselineCostUsd === null && profile.baselineCostVnd === null
            && profile.baselineUnitPriceUsd === null && profile.baselineUnitPriceVnd === null) continue;
          const profileSourceCode = (JSON.parse(profile.bomJson) as { sourceCode?: unknown }).sourceCode;
          const namedProducts = catalog.byName.get(fold(profile.productName)) ?? [];
          const matchingNamedProducts = namedProducts.filter((product) =>
            (profile.thicknessMm === null || product.thicknessMm === profile.thicknessMm)
            && (profile.widthMm === null || product.widthMm === profile.widthMm)
            && (profile.lengthMm === null || product.lengthMm === profile.lengthMm));
          const catalogProduct = (typeof profileSourceCode === "string" ? catalog.bySourceRecordCode.get(profileSourceCode) : undefined)
            ?? (typeof profileSourceCode === "string" ? catalog.byCode.get(profileSourceCode) : undefined)
            ?? (matchingNamedProducts.length === 1 ? matchingNamedProducts[0] : undefined)
            ?? (namedProducts.length === 1 ? namedProducts[0] : undefined);
          if (catalogProduct) {
            profile.thicknessMm ??= catalogProduct.thicknessMm;
            profile.widthMm ??= catalogProduct.widthMm;
            profile.lengthMm ??= catalogProduct.lengthMm;
            if (catalogProduct.code) {
              const bom = JSON.parse(profile.bomJson) as Record<string, unknown>;
              profile.bomJson = JSON.stringify({ ...bom, catalogProductCode: catalogProduct.code,
                catalogProductDescription: catalogProduct.description });
            }
          }
          if (filename === "GLT.xlsx") {
            const sourceCode = String((JSON.parse(profile.bomJson) as { sourceCode?: string }).sourceCode ?? "");
            const quotePrice = gltQuotePrices.get(sourceCode);
            if (quotePrice !== undefined) {
              profile.baselineUnitPriceVnd = quotePrice;
              if (profile.baselineCostUsd !== null && fx) profile.baselineCostPriceRatio = profile.baselineCostUsd * fx / quotePrice;
              profile.status = profile.baselineCostUsd !== null ? "ACTIVE" : "DRAFT";
              profile.isActive = profile.status === "ACTIVE";
            }
          }
          if (filename.startsWith("CLT")) {
            const calculation = JSON.parse(profile.calculationJson) as { sourceValues?: unknown[]; [key: string]: unknown };
            const sourceCode = String((JSON.parse(profile.bomJson) as { sourceCode?: unknown }).sourceCode ?? "");
            const sourceCost = cltDirectMaterialCosts.get(sourceCode);
            const quoteQuantity = typeof calculation.sourceValues?.[8] === "number" ? calculation.sourceValues[8] : null;
            if (sourceCost && quoteQuantity !== null && quoteQuantity > 0) {
              profile.baselineCostVnd = sourceCost.totalVnd / quoteQuantity;
              profile.baselineCostPriceRatio = profile.baselineUnitPriceVnd && profile.baselineUnitPriceVnd > 0
                ? profile.baselineCostVnd / profile.baselineUnitPriceVnd : null;
              const bom = JSON.parse(profile.bomJson) as Record<string, unknown>;
              profile.bomJson = JSON.stringify({ ...bom, directMaterialCostSource: {
                worksheet: "KL", sourceRow: sourceCost.sourceRow, sourceCell: `BI${sourceCost.sourceRow}`,
                totalDirectMaterialCostVnd: sourceCost.totalVnd, quotationQuantity: quoteQuantity,
                unitCostVnd: profile.baselineCostVnd,
              } });
              profile.calculationJson = JSON.stringify({ ...calculation, directMaterialCostMapping: {
                worksheet: "KL", sourceRow: sourceCost.sourceRow, sourceCell: `BI${sourceCost.sourceRow}`,
                totalDirectMaterialCostVnd: sourceCost.totalVnd, quotationQuantity: quoteQuantity,
              } });
              const hasConfiguredPrice = (profile.baselineUnitPriceVnd !== null && profile.baselineUnitPriceVnd > 0)
                || (profile.baselineUnitPriceUsd !== null && profile.baselineUnitPriceUsd > 0 && fx !== null);
              profile.status = hasConfiguredPrice ? "ACTIVE" : "DRAFT";
              profile.isActive = hasConfiguredPrice;
            }
          }
          profiles.push(profile);
          recognized++;
        }
      }
      if (!recognized) warnings.push(`No product rows recognized: ${filename}/${sheet.name}`);
    }
  }
  return { prices, profiles, warnings };
}

export interface WorkbookProfileQuoteInput {
  baselineUnitPriceUsd?: number | null;
  baselineUnitPriceVnd: number | null;
  baselineCostVnd: number | null;
  baselineCostUsd: number | null;
  sourceExchangeRate: number | null;
  baselineCostPriceRatio: number | null;
  salesMultiplier: number;
  useMasterOverrides: boolean;
  masterExchangeRate: number;
  masterCostPriceRatio: number;
}

export function calculateWorkbookProfileQuote(input: WorkbookProfileQuoteInput) {
  const values = [input.salesMultiplier, input.masterExchangeRate, input.masterCostPriceRatio];
  if (!values.every(Number.isFinite) || input.salesMultiplier <= 0 || input.masterExchangeRate <= 0
    || input.masterCostPriceRatio <= 0 || input.masterCostPriceRatio > 1) throw new RangeError("Invalid workbook costing parameters");
  const sourceFx = input.useMasterOverrides ? input.masterExchangeRate : input.sourceExchangeRate;
  const sourceCost = input.useMasterOverrides && input.baselineCostUsd !== null && input.baselineCostUsd !== undefined
    ? input.baselineCostUsd * input.masterExchangeRate
    : input.baselineCostVnd ?? (input.baselineCostUsd !== null && input.baselineCostUsd !== undefined && sourceFx
      ? input.baselineCostUsd * sourceFx : null);
  if (sourceCost === null || sourceCost === undefined || !Number.isFinite(sourceCost)) return { isCalculated: false as const, status: "UNCONFIGURED" as const };
  const sourceUnitPriceVnd = input.baselineUnitPriceVnd
    ?? (input.baselineUnitPriceUsd !== null && input.baselineUnitPriceUsd !== undefined && sourceFx
      ? input.baselineUnitPriceUsd * sourceFx : null);
  if (!input.useMasterOverrides && (sourceUnitPriceVnd === null || !Number.isFinite(sourceUnitPriceVnd) || sourceUnitPriceVnd <= 0)) {
    return { isCalculated: false as const, status: "UNCONFIGURED" as const };
  }
  const unitPriceVnd = input.useMasterOverrides
    ? calculateQuotationCosting({ directMaterialCostVnd: sourceCost,
      costPriceRatio: input.masterCostPriceRatio, salesMultiplier: input.salesMultiplier }).proposedPriceVnd
    : Math.round(sourceUnitPriceVnd! * input.salesMultiplier);
  return {
    isCalculated: true as const,
    unitPriceVnd,
    costBasisVnd: sourceCost,
    approvalCostPriceRatio: input.useMasterOverrides
      ? input.masterCostPriceRatio
      : input.baselineCostPriceRatio ?? sourceCost / sourceUnitPriceVnd!,
    source: input.useMasterOverrides ? "MASTER_OVERRIDE" as const : "WORKBOOK_BASELINE" as const,
  };
}
