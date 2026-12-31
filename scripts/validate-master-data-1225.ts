import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { parseCostingWorkbooks, type ImportedCostingProfile, type ImportedWorkbookPrice } from "../src/server/services/costingWorkbook";

const workbookNames = [
  "1- Van vach trong 1225.xlsx",
  "2- Van san trong nha 1225.xlsx",
  "3- Van vach ngoai 1225.xlsx",
] as const;
const workbookDirectory = path.resolve(process.cwd(), "docs", "refactor", "newdocs");
const outputPath = path.resolve(process.cwd(), "GOLDEN_TEST_CASES.json");

type RawSourceCell = {
  address: string;
  value: number | string | boolean | null;
  formula: string | null;
  numberFormat: string;
};

function scalar(value: ExcelJS.CellValue): unknown {
  if (value && typeof value === "object") {
    if ("result" in value) return value.result ?? null;
    if ("text" in value) return value.text ?? null;
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("formula" in value || "sharedFormula" in value) return null;
  }
  return value ?? null;
}

function numericValue(value: ExcelJS.CellValue): number | null {
  const raw = scalar(value);
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim() && Number.isFinite(Number(raw))) return Number(raw);
  return null;
}

function sourceCell(sheet: ExcelJS.Worksheet, row: number, column: number | null): RawSourceCell | null {
  if (column === null || column < 1) return null;
  const cell = sheet.getCell(row, column);
  const value = cell.value;
  const formula = value && typeof value === "object"
    ? "formula" in value ? String(value.formula ?? "")
      : "sharedFormula" in value ? `shared:${String(value.sharedFormula ?? "")}` : null
    : null;
  const raw = scalar(value);
  return {
    address: cell.address,
    value: typeof raw === "number" || typeof raw === "string" || typeof raw === "boolean" ? raw : null,
    formula,
    numberFormat: cell.numFmt,
  };
}

function excelCellEvidence(cell: ExcelJS.Cell) {
  const value = cell.value;
  const formula = value && typeof value === "object"
    ? "formula" in value ? String(value.formula ?? "")
      : "sharedFormula" in value ? `shared:${String(value.sharedFormula ?? "")}` : null
    : null;
  return {
    address: cell.address,
    value: scalar(value),
    formula,
    numberFormat: cell.numFmt,
  };
}

function headerColumn(labels: unknown[], predicate: (label: string) => boolean, preferLast = false): number | null {
  const matches = labels.map((value, index) => predicate(String(value ?? "").toLowerCase()) ? index + 1 : null)
    .filter((index): index is number => index !== null);
  return matches.length ? matches[preferLast ? matches.length - 1 : 0] : null;
}

function profileSourceCells(profile: ImportedCostingProfile, sheet: ExcelJS.Worksheet) {
  const calculation = JSON.parse(profile.calculationJson) as {
    headerLabels?: unknown[];
    priceColumn?: number;
    costUsdColumn?: number | null;
    costVndColumn?: number | null;
  };
  const labels = calculation.headerLabels ?? [];
  const priceCurrency = profile.baselineUnitPriceVnd !== null ? "VND" : "USD";
  const costCurrency = profile.baselineCostVnd !== null ? "VND" : "USD";
  const priceColumn = priceCurrency === "USD"
    ? headerColumn(labels, (label) => label.includes("don gia") && label.includes("usd") && !label.includes("m3"), true)
    : calculation.priceColumn ?? null;
  const costColumn = costCurrency === "USD" ? calculation.costUsdColumn ?? null : calculation.costVndColumn ?? null;
  const priceCell = sourceCell(sheet, profile.sourceRow, priceColumn);
  const factoryCostCell = sourceCell(sheet, profile.sourceRow, costColumn);
  const lengthColumn = 6;
  const lengthCell = sourceCell(sheet, profile.sourceRow, lengthColumn);
  return {
    priceCurrency,
    costCurrency,
    priceCell,
    factoryCostCell,
    priceColumn,
    costColumn,
    priceHeader: priceColumn === null ? null : String(labels[priceColumn - 1] ?? ""),
    costHeader: costColumn === null ? null : String(labels[costColumn - 1] ?? ""),
    lengthCell,
    lengthHeader: String(labels[lengthColumn - 1] ?? ""),
    rawPrice: priceCell ? numericValue(sheet.getCell(profile.sourceRow, priceColumn!).value) : null,
    rawFactoryCost: factoryCostCell ? numericValue(sheet.getCell(profile.sourceRow, costColumn!).value) : null,
    parsedPrice: profile.baselineUnitPriceUsd ?? profile.baselineUnitPriceVnd,
    parsedFactoryCost: profile.baselineCostUsd ?? profile.baselineCostVnd,
  };
}

function normalize(value: unknown): string {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d").toLocaleLowerCase("en-US").replace(/\s+/g, " ").trim();
}

function columnNumber(value: string): number {
  return value.replace(/\$/g, "").split("").reduce((total, character) =>
    total * 26 + character.charCodeAt(0) - 64, 0);
}

function rangeContainsCell(start: string, end: string | undefined, target: string): boolean {
  const parse = (address: string) => {
    const match = address.replace(/\$/g, "").match(/^([A-Z]+)(\d+)$/i);
    return match ? { column: columnNumber(match[1].toUpperCase()), row: Number(match[2]) } : null;
  };
  const first = parse(start);
  const last = parse(end ?? start);
  const point = parse(target);
  return Boolean(first && last && point
    && point.column >= Math.min(first.column, last.column) && point.column <= Math.max(first.column, last.column)
    && point.row >= Math.min(first.row, last.row) && point.row <= Math.max(first.row, last.row));
}

function formulaUsesCell(formula: string, formulaSheet: string, targetSheet: string, targetAddress: string): boolean {
  const explicitSheetRange = /(?:'((?:[^']|'')+)'|([A-Za-z0-9_. -]+))!\$?([A-Z]{1,3}\$?\d+)(?::\$?([A-Z]{1,3}\$?\d+))?/g;
  let remainder = formula;
  for (const match of formula.matchAll(explicitSheetRange)) {
    const sheetName = (match[1] ?? match[2] ?? "").replace(/''/g, "'").trim();
    const first = match[3];
    const last = match[4];
    if (normalize(sheetName) === normalize(targetSheet) && rangeContainsCell(first, last, targetAddress)) return true;
    remainder = remainder.replace(match[0], " ");
  }
  if (normalize(formulaSheet) !== normalize(targetSheet)) return false;
  const localRange = /\$?([A-Z]{1,3}\$?\d+)(?::\$?([A-Z]{1,3}\$?\d+))?/gi;
  for (const match of remainder.matchAll(localRange)) {
    if (rangeContainsCell(match[1], match[2], targetAddress)) return true;
  }
  return false;
}

function columnName(column: number): string {
  let value = column;
  let result = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function stripFunctionCalls(formula: string, functionName: string): string {
  const startPattern = new RegExp(`${functionName}\\s*\\(`, "gi");
  let result = formula;
  for (const match of [...formula.matchAll(startPattern)].reverse()) {
    const start = match.index ?? 0;
    let depth = 1;
    let end = start + match[0].length;
    while (end < result.length && depth > 0) {
      if (result[end] === "(") depth++;
      else if (result[end] === ")") depth--;
      end++;
    }
    result = `${result.slice(0, start)} ${result.slice(end)}`;
  }
  return result;
}

function vlookupReturnsCell(
  formula: string,
  formulaSheet: ExcelJS.Worksheet,
  targetSheet: ExcelJS.Worksheet,
  targetAddress: string,
): boolean {
  const vlookup = /VLOOKUP\(\s*([^,]+),\s*(?:'((?:[^']|'')+)'|([A-Za-z0-9_. -]+))!\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)\s*,\s*(\d+)\s*,/gi;
  const target = targetAddress.replace(/\$/g, "").match(/^([A-Z]+)(\d+)$/i);
  if (!target) return false;
  const targetColumn = columnNumber(target[1].toUpperCase());
  const targetRow = Number(target[2]);
  const targetLookup = scalar(targetSheet.getCell(targetRow, 2).value);
  for (const match of formula.matchAll(vlookup)) {
    const lookupSheetName = (match[2] ?? match[3] ?? "").replace(/''/g, "'").trim();
    if (normalize(lookupSheetName) !== normalize(targetSheet.name)) continue;
    const firstColumn = columnNumber(match[4].toUpperCase());
    const firstRow = Number(match[5]);
    const lastColumn = columnNumber(match[6].toUpperCase());
    const lastRow = Number(match[7]);
    const returnIndex = Number(match[8]);
    if (targetColumn < firstColumn || targetColumn > lastColumn || targetRow < firstRow || targetRow > lastRow
      || targetColumn - firstColumn + 1 !== returnIndex) continue;
    const lookupExpression = match[1].trim().replace(/\$/g, "");
    if (!/^[A-Z]{1,3}\d+$/i.test(lookupExpression)) continue;
    const lookupValue = scalar(formulaSheet.getCell(lookupExpression).value);
    if (normalize(lookupValue) === normalize(targetLookup)) return true;
  }
  return false;
}

function formulaReferences(formula: string, currentSheet: string) {
  const expression = stripFunctionCalls(formula, "VLOOKUP").replace(/"(?:""|[^"])*"/g, " ");
  const references: Array<{ sheet: string; first: string; last?: string }> = [];
  const sheetReference = /(?:'((?:[^']|'')+)'|([A-Za-z0-9_. -]+))!\$?([A-Z]{1,3}\$?\d+)(?::\$?([A-Z]{1,3}\$?\d+))?/g;
  let remainder = expression;
  for (const match of expression.matchAll(sheetReference)) {
    references.push({ sheet: (match[1] ?? match[2] ?? "").replace(/''/g, "'").trim(), first: match[3], last: match[4] });
    remainder = remainder.replace(match[0], " ");
  }
  const localReference = /(?:^|[^A-Z0-9_!])\$?([A-Z]{1,3}\$?\d+)(?::\$?([A-Z]{1,3}\$?\d+))?/gi;
  for (const match of remainder.matchAll(localReference)) {
    references.push({ sheet: currentSheet, first: match[1], last: match[2] });
  }
  return references;
}

function cellDependsOnTarget(
  workbook: ExcelJS.Workbook,
  formulaMap: Map<string, { sheet: string; address: string; formula: string }>,
  currentSheet: string,
  currentAddress: string,
  targetSheet: string,
  targetAddress: string,
  visited = new Set<string>(),
): boolean {
  const currentKey = `${normalize(currentSheet)}!${currentAddress.replace(/\$/g, "").toUpperCase()}`;
  const targetKey = `${normalize(targetSheet)}!${targetAddress.replace(/\$/g, "").toUpperCase()}`;
  if (currentKey === targetKey) return true;
  if (visited.has(currentKey)) return false;
  visited.add(currentKey);
  const formula = formulaMap.get(currentKey);
  if (!formula) return false;
  const worksheet = workbook.getWorksheet(formula.sheet);
  const targetWorksheet = workbook.getWorksheet(targetSheet);
  if (!worksheet || !targetWorksheet) return false;
  if (vlookupReturnsCell(formula.formula, worksheet, targetWorksheet, targetAddress)) return true;

  for (const reference of formulaReferences(formula.formula, formula.sheet)) {
    const referencedSheet = workbook.getWorksheet(reference.sheet);
    if (!referencedSheet) continue;
    if (normalize(reference.sheet) === normalize(targetSheet)
      && rangeContainsCell(reference.first, reference.last, targetAddress)) return true;
    const first = reference.first.replace(/\$/g, "").match(/^([A-Z]+)(\d+)$/i);
    const last = (reference.last ?? reference.first).replace(/\$/g, "").match(/^([A-Z]+)(\d+)$/i);
    if (!first || !last) continue;
    const minColumn = Math.min(columnNumber(first[1].toUpperCase()), columnNumber(last[1].toUpperCase()));
    const maxColumn = Math.max(columnNumber(first[1].toUpperCase()), columnNumber(last[1].toUpperCase()));
    const minRow = Math.min(Number(first[2]), Number(last[2]));
    const maxRow = Math.max(Number(first[2]), Number(last[2]));
    for (let row = minRow; row <= maxRow; row++) {
      for (let column = minColumn; column <= maxColumn; column++) {
        const address = `${columnName(column)}${row}`;
        if (cellDependsOnTarget(workbook, formulaMap, referencedSheet.name, address, targetSheet, targetAddress, visited)) return true;
      }
    }
  }
  return false;
}

function profileProductCode(profile: ImportedCostingProfile): string | null {
  const bom = JSON.parse(profile.bomJson) as { catalogProductCode?: unknown };
  return typeof bom.catalogProductCode === "string" && bom.catalogProductCode.trim()
    ? bom.catalogProductCode.trim() : null;
}

function profileDisplay(profile: ImportedCostingProfile) {
  return {
    profileCode: profile.profileCode,
    productCode: profileProductCode(profile),
    productName: profile.productName,
    specification: { thicknessMm: profile.thicknessMm, widthMm: profile.widthMm, lengthMm: profile.lengthMm },
    finishingOption: profile.finishType === "NONE" ? "UNFINISHED" : profile.finishType === "FINISHED" ? "FINISHED" : null,
    profileVersion: profile.profileVersion,
    source: { workbook: profile.sourceWorkbook, sheet: profile.sourceWorksheet, row: profile.sourceRow },
  };
}

async function main() {
  const files = await Promise.all(workbookNames.map(async (filename) => {
    const filePath = path.join(workbookDirectory, filename);
    const buffer = await fs.readFile(filePath);
    return { filename, buffer, sha256: createHash("sha256").update(buffer).digest("hex") };
  }));
  const parsed = await parseCostingWorkbooks(files);
  const workbooks = new Map<string, ExcelJS.Workbook>();
  for (const file of files) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file.buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    workbooks.set(file.filename, workbook);
  }

  const goldenCases = parsed.profiles.map((profile) => {
    const workbook = workbooks.get(profile.sourceWorkbook)!;
    const sheet = workbook.getWorksheet(profile.sourceWorksheet);
    if (!sheet) throw new Error(`Missing source sheet: ${profile.sourceWorkbook}/${profile.sourceWorksheet}`);
    const raw = profileSourceCells(profile, sheet);
    const catalogCode = profileProductCode(profile);
    const expectedUnitPrice = raw.rawPrice;
    const expectedFactoryCost = raw.rawFactoryCost;
    const parsedUnitPrice = profile.baselineUnitPriceVnd ?? profile.baselineUnitPriceUsd;
    const parsedFactoryCost = profile.baselineCostVnd ?? profile.baselineCostUsd;
    return {
      productCode: catalogCode,
      productName: profile.productName,
      specification: { thicknessMm: profile.thicknessMm, widthMm: profile.widthMm, lengthMm: profile.lengthMm },
      finishingOption: profile.finishType === "NONE" ? "UNFINISHED" : profile.finishType === "FINISHED" ? "FINISHED" : null,
      expectedUnitPrice,
      expectedFactoryCost,
      currency: { unitPrice: raw.priceCurrency, factoryCost: raw.costCurrency },
      sourceExchangeRate: profile.sourceExchangeRate,
      expectedUnitPriceVndAtMultiplier1: expectedUnitPrice === null ? null
        : Math.round(raw.priceCurrency === "USD" ? expectedUnitPrice * (profile.sourceExchangeRate ?? 0) : expectedUnitPrice),
      expectedFactoryCostVnd: expectedFactoryCost === null ? null
        : raw.costCurrency === "USD" ? expectedFactoryCost * (profile.sourceExchangeRate ?? 0) : expectedFactoryCost,
      unit: profile.unit,
      profileVersion: profile.profileVersion,
      profileCode: profile.profileCode,
      profileStatus: profile.status,
      profileActive: profile.isActive,
      source: {
        workbook: profile.sourceWorkbook,
        sheet: profile.sourceWorksheet,
        row: profile.sourceRow,
        sourceCell: raw.priceCell?.address ?? null,
        factoryCostSourceCell: raw.factoryCostCell?.address ?? null,
        unitPriceFormula: raw.priceCell?.formula ?? null,
        factoryCostFormula: raw.factoryCostCell?.formula ?? null,
        unitPriceNumberFormat: raw.priceCell?.numberFormat ?? null,
        factoryCostNumberFormat: raw.factoryCostCell?.numberFormat ?? null,
        priceHeader: raw.priceHeader,
        factoryCostHeader: raw.costHeader,
        lengthSourceCell: raw.lengthCell?.address ?? null,
        lengthSourceValue: raw.lengthCell?.value ?? null,
        lengthSourceFormula: raw.lengthCell?.formula ?? null,
        lengthHeader: raw.lengthHeader,
      },
      parserBaseline: { unitPrice: raw.parsedPrice, factoryCost: raw.parsedFactoryCost },
      sourceValuesMatchParser: expectedUnitPrice === parsedUnitPrice && expectedFactoryCost === parsedFactoryCost,
    };
  });

  const mappingGroups = new Map<string, typeof goldenCases>();
  for (const testCase of goldenCases) {
    const key = [testCase.productCode, testCase.specification.thicknessMm, testCase.specification.widthMm,
      testCase.specification.lengthMm, testCase.finishingOption, testCase.profileVersion].join("|");
    mappingGroups.set(key, [...(mappingGroups.get(key) ?? []), testCase]);
  }
  const ambiguousMappings = [...mappingGroups.entries()]
    .filter(([, matches]) => matches.length > 1)
    .map(([key, matches]) => ({ key, profileCodes: matches.map((item) => item.profileCode) }));

  const formulaCellsByWorkbook = new Map<string, Array<{ sheet: string; address: string; formula: string }>>();
  const formulaMaps = new Map<string, Map<string, { sheet: string; address: string; formula: string }>>();
  for (const [filename, workbook] of workbooks) {
    const formulas: Array<{ sheet: string; address: string; formula: string }> = [];
    for (const sheet of workbook.worksheets) {
      sheet.eachRow((row) => row.eachCell((cell) => {
        const value = cell.value;
        if (value && typeof value === "object" && "formula" in value && typeof value.formula === "string") {
          formulas.push({ sheet: sheet.name, address: cell.address, formula: value.formula });
        }
      }));
    }
    formulaCellsByWorkbook.set(filename, formulas);
    formulaMaps.set(filename, new Map(formulas.map((formula) => [
      `${normalize(formula.sheet)}!${formula.address.replace(/\$/g, "").toUpperCase()}`, formula,
    ])));
  }

  const nonPositivePrices = parsed.prices.filter((price) => (price.unitPriceVnd ?? price.unitPriceUsd ?? 0) <= 0);
  const zeroPriceRows = nonPositivePrices.map((price: ImportedWorkbookPrice) => {
    const workbook = workbooks.get(price.sourceWorkbook)!;
    const sheet = workbook.getWorksheet(price.sourceWorksheet)!;
    const cell = sheet.getCell(price.sourceCell);
    const cellValue = cell.value;
    const sourceFormula = cellValue && typeof cellValue === "object" && "formula" in cellValue
      ? String(cellValue.formula ?? "") : null;
    const resultValue = numericValue(cellValue);
    const sourceRowValues = Array.from({ length: sheet.columnCount }, (_, index) =>
      excelCellEvidence(sheet.getCell(cell.row, index + 1)));
    const sourceHeaders = [3, 4, 5].map((row) => ({
      row,
      values: Array.from({ length: sheet.columnCount }, (_, index) =>
        scalar(sheet.getCell(row, index + 1).value)),
    }));
    const itemName = normalize(price.materialName.split(" · ")[0]);
    const nameMatchedProfiles = parsed.profiles.filter((profile) => {
      const bom = JSON.parse(profile.bomJson) as { componentRows?: Array<{ values?: unknown[] }> };
      return (bom.componentRows ?? []).some((row) =>
        (row.values ?? []).some((value) => normalize(value) === itemName && itemName.length > 0));
    }).map(profileDisplay);

    const formulas = formulaCellsByWorkbook.get(price.sourceWorkbook) ?? [];
    const formulasDirectlyUsingPriceCell = formulas.filter((formula) => {
      const worksheet = workbook.getWorksheet(formula.sheet);
      const targetWorksheet = workbook.getWorksheet(price.sourceWorksheet);
      return Boolean(worksheet && targetWorksheet
        && (vlookupReturnsCell(formula.formula, worksheet, targetWorksheet, price.sourceCell)
          || formulaUsesCell(stripFunctionCalls(formula.formula, "VLOOKUP"), formula.sheet, price.sourceWorksheet, price.sourceCell)));
    });
    const profilePriceCostConsumers = parsed.profiles.filter((profile) => {
      if (profile.sourceWorkbook !== price.sourceWorkbook) return false;
      const outputCells = goldenCases.find((item) => item.profileCode === profile.profileCode)?.source;
      if (!outputCells) return false;
      const formulaMap = formulaMaps.get(price.sourceWorkbook)!;
      return [outputCells.sourceCell, outputCells.factoryCostSourceCell].some((address) => {
        if (!address) return false;
        return cellDependsOnTarget(workbook, formulaMap, profile.sourceWorksheet, address,
          price.sourceWorksheet, price.sourceCell);
      });
    }).map(profileDisplay);

    return {
      materialCode: price.materialCode,
      materialName: price.materialName,
      unit: price.unit,
      currency: price.priceCurrency,
      value: resultValue,
      sourceWorkbook: price.sourceWorkbook,
      sourceSheet: price.sourceWorksheet,
      sourceCell: price.sourceCell,
      sourceMaterialCodeCell: excelCellEvidence(sheet.getCell(cell.row, 1)),
      sourceMaterialNameCell: excelCellEvidence(sheet.getCell(cell.row, 2)),
      sourceHeaders,
      sourceRowValues,
      cellFormula: sourceFormula,
      cellNumberFormat: cell.numFmt,
      causeAssessment: sourceFormula
        ? `Formula cached result is ${resultValue}; business reason for the zero result is not stated in this cell.`
        : `Literal source-cell value is ${resultValue}; business reason for the non-positive value is not stated in this cell.`,
      directFormulaConsumers: formulasDirectlyUsingPriceCell,
      profilesMatchingBOMMaterialName: nameMatchedProfiles,
      profilePriceCostConsumers,
      impactConclusion: profilePriceCostConsumers.length > 0
          ? "A profile price/cost source formula depends on this cell through a direct reference or a matching VLOOKUP result."
        : nameMatchedProfiles.length > 0
          ? "Material name appears in a profile BOM row, but no direct price/cost source-cell formula reference was detected."
          : "No direct profile BOM-name match or profile price/cost formula reference was detected.",
    };
  });

  const sourceValueMismatches = goldenCases.filter((item) => !item.sourceValuesMatchParser);
  const unitPriceRoundThousandCount = goldenCases.filter((item) => /^ROUND\(.*,-3\)$/i.test(item.source.unitPriceFormula ?? "")).length;
  const unitPriceRoundTenThousandCount = goldenCases.filter((item) => /^ROUND\(.*,-4\)$/i.test(item.source.unitPriceFormula ?? "")).length;
  const factoryCostRoundCount = goldenCases.filter((item) => /^ROUND\(.*,-3\)$/i.test(item.source.factoryCostFormula ?? "")).length;
  const factoryCostUnroundedCount = goldenCases.length - factoryCostRoundCount;
  const invalidCases = goldenCases.filter((item) => !item.productCode || !item.finishingOption
    || item.specification.thicknessMm === null || item.specification.widthMm === null
    || item.profileStatus !== "ACTIVE" || !item.profileActive
    || !item.unit || !item.profileVersion || !(item.expectedUnitPrice !== null && item.expectedUnitPrice > 0)
    || !(item.expectedFactoryCost !== null && item.expectedFactoryCost > 0)
    || ((item.currency.unitPrice === "USD" || item.currency.factoryCost === "USD")
      && !(typeof item.sourceExchangeRate === "number" && item.sourceExchangeRate > 0))
    || item.expectedUnitPriceVndAtMultiplier1 === null || item.expectedFactoryCostVnd === null);
  const result = {
    sourceFiles: files.map((file) => ({ workbook: file.filename, sha256: file.sha256, bytes: file.buffer.length })),
    sourcePolicy: "Expected unit prices and factory costs come from the source workbook cells/cached formulas. The base-VND quote oracle is independently derived from those Excel values and workbook FX; the Pricing Engine is not used to create expected values.",
    profileCount: parsed.profiles.length,
    priceRowCount: parsed.prices.length,
    warnings: parsed.warnings,
    profileCountsByWorkbook: workbookNames.map((workbook) => ({
      workbook, count: parsed.profiles.filter((profile) => profile.sourceWorkbook === workbook).length,
    })),
    priceCountsByWorkbook: workbookNames.map((workbook) => ({
      workbook, count: parsed.prices.filter((price) => price.sourceWorkbook === workbook).length,
    })),
    profileVersions: [...new Set(parsed.profiles.map((profile) => profile.profileVersion))],
    profileUnits: [...new Set(parsed.profiles.map((profile) => profile.unit))],
    missingPhysicalLengths: parsed.profiles.filter((profile) => profile.lengthMm === null).map((profile) => {
      const worksheet = workbooks.get(profile.sourceWorkbook)!.getWorksheet(profile.sourceWorksheet)!;
      const row = profile.sourceRow;
      const evidence = goldenCases.find((item) => item.profileCode === profile.profileCode)?.source;
      return { ...profileDisplay(profile), lengthHeader: evidence?.lengthHeader ?? null,
        lengthSourceCell: excelCellEvidence(worksheet.getCell(row, 6)) };
    }),
    mappingCombinationCount: mappingGroups.size,
    ambiguousMappings,
    invalidCases: invalidCases.map((item) => ({ profileCode: item.profileCode, productCode: item.productCode,
      source: item.source, specification: item.specification, finishingOption: item.finishingOption,
      expectedUnitPrice: item.expectedUnitPrice, expectedFactoryCost: item.expectedFactoryCost, unit: item.unit })),
    sourceValueMismatches: sourceValueMismatches.map((item) => ({ profileCode: item.profileCode,
      source: item.source, expectedUnitPrice: item.expectedUnitPrice, expectedFactoryCost: item.expectedFactoryCost,
      parserBaseline: item.parserBaseline })),
    zeroPriceRows,
    goldenCases,
  };
  const goldenFile = {
    schemaVersion: 1,
    sourcePolicy: result.sourcePolicy,
    sourceFiles: result.sourceFiles,
    caseCount: goldenCases.length,
    mappingCombinationCount: mappingGroups.size,
    ambiguousMappingCount: ambiguousMappings.length,
    sourceFormulaRounding: {
      unitPriceNearest1000Vnd: unitPriceRoundThousandCount,
      unitPriceNearest10000Vnd: unitPriceRoundTenThousandCount,
      factoryCostNearest1000Vnd: factoryCostRoundCount,
      factoryCostWithoutExplicitRound: factoryCostUnroundedCount,
    },
    cases: goldenCases.map((item) => ({
      productCode: item.productCode,
      productName: item.productName,
      specification: item.specification,
      finishingOption: item.finishingOption,
      expectedUnitPrice: item.expectedUnitPrice,
      expectedFactoryCost: item.expectedFactoryCost,
      currency: item.currency,
      sourceExchangeRate: item.sourceExchangeRate,
      expectedUnitPriceVndAtMultiplier1: item.expectedUnitPriceVndAtMultiplier1,
      expectedFactoryCostVnd: item.expectedFactoryCostVnd,
      unit: item.unit,
      profileVersion: item.profileVersion,
      profileCode: item.profileCode,
      profileStatus: item.profileStatus,
      sourceWorkbook: item.source.workbook,
      sourceSheet: item.source.sheet,
      sourceRow: item.source.row,
      sourceCell: item.source.sourceCell,
      factoryCostSourceCell: item.source.factoryCostSourceCell,
      unitPriceFormula: item.source.unitPriceFormula,
      factoryCostFormula: item.source.factoryCostFormula,
      unitPriceNumberFormat: item.source.unitPriceNumberFormat,
      factoryCostNumberFormat: item.source.factoryCostNumberFormat,
      lengthSource: {
        header: item.source.lengthHeader,
        cell: item.source.lengthSourceCell,
        rawValue: item.source.lengthSourceValue,
        formula: item.source.lengthSourceFormula,
      },
    })),
  };
  await fs.writeFile(outputPath, `${JSON.stringify(goldenFile, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({
    output: outputPath,
    profileCount: result.profileCount,
    priceRowCount: result.priceRowCount,
    mappingCombinationCount: result.mappingCombinationCount,
    ambiguousMappingCount: ambiguousMappings.length,
    invalidCaseCount: invalidCases.length,
    sourceValueMismatchCount: sourceValueMismatches.length,
    missingPhysicalLengthCount: result.missingPhysicalLengths.length,
    sourceFormulaRounding: {
      unitPriceNearest1000Vnd: unitPriceRoundThousandCount,
      unitPriceNearest10000Vnd: unitPriceRoundTenThousandCount,
      factoryCostNearest1000Vnd: factoryCostRoundCount,
      factoryCostWithoutExplicitRound: factoryCostUnroundedCount,
    },
    zeroPriceRows: zeroPriceRows.map((item) => ({
      materialCode: item.materialCode, materialName: item.materialName, unit: item.unit, currency: item.currency,
      value: item.value, sourceWorkbook: item.sourceWorkbook, sourceSheet: item.sourceSheet, sourceCell: item.sourceCell,
      sourceName: item.sourceMaterialNameCell.value, sourceCode: item.sourceMaterialCodeCell.value,
      causeAssessment: item.causeAssessment, directFormulaConsumerCount: item.directFormulaConsumers.length,
      affectedProfiles: item.profilePriceCostConsumers.map((profile) => profile.profileCode),
      bomNameMatchedProfiles: item.profilesMatchingBOMMaterialName.map((profile) => profile.profileCode),
      impactConclusion: item.impactConclusion,
    })),
  }, null, 2));
  if (parsed.warnings.length || parsed.profiles.length !== 128 || parsed.prices.length !== 296
    || ambiguousMappings.length || invalidCases.length || sourceValueMismatches.length || nonPositivePrices.length !== 6
    || unitPriceRoundThousandCount + unitPriceRoundTenThousandCount !== 128
    || factoryCostRoundCount !== 124 || factoryCostUnroundedCount !== 4) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Master data validation failed");
  process.exitCode = 1;
});
