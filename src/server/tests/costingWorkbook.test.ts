import "dotenv/config";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { TDSW_LEGACY_WORKBOOKS, TDSW_RUNTIME_WORKBOOKS } from "../../shared/tdswCatalog";
import { profileBoardStructure, profileDisplayName } from "../../shared/productProfileMatching";
import { calculateWorkbookProfileQuote, parseCostingWorkbooks, workbookProfileCoreMaterial, workbookProfilesForFinishing } from "../services/costingWorkbook";
import { sourceWorkbooksDirectory } from "../services/sourceWorkbookPaths";

const workbookNames = [...TDSW_RUNTIME_WORKBOOKS];
const readSourceWorkbook = (filename: string) => readFile(path.join(sourceWorkbooksDirectory(), filename));

const r1WorkbookNames = [
  "1- Van vach trong_R1.xlsx",
  "2- Van san trong nha_R1.xlsx",
  "3- Van vach ngoai_R1.xlsx",
  "4- Decking_R1.xlsx",
];

test("parses R1 costing options, catalog dimensions and source codes without treating m² yields as board lengths", async () => {
  const files = await Promise.all(r1WorkbookNames.map(async (filename) => ({ filename, buffer: await readSourceWorkbook(filename) })));
  const imported = await parseCostingWorkbooks(files);
  assert.deepEqual(imported.warnings, []);
  assert.ok(imported.prices.length > 200);
  assert.ok(imported.profiles.length > 100);
  assert.deepEqual(new Set(imported.profiles.map((profile) => profile.sourceWorkbook)), new Set(r1WorkbookNames));
  assert.ok(imported.profiles.every((profile) => profile.profileVersion === "workbook_R1"));
  assert.ok(imported.profiles.every((profile) => !profile.lengthMm || profile.lengthMm < 10_000));
  assert.ok(imported.profiles.every((profile) => {
    const calculation = JSON.parse(profile.calculationJson) as { pricingOption?: string; workbookRevision?: string };
    return calculation.workbookRevision === "R1" && ["FINISHED", "UNFINISHED"].includes(calculation.pricingOption ?? "");
  }));
  assert.ok(imported.profiles.some((profile) => {
    const bom = JSON.parse(profile.bomJson) as { catalogProductCode?: string };
    return profile.sourceWorkbook === "2- Van san trong nha_R1.xlsx" && profile.thicknessMm === 18
      && profile.widthMm === 115 && profile.lengthMm === 1200 && bom.catalogProductCode?.includes("INT_04.1");
  }));
});

test("keeps the Oak flooring catalog code, length and unfinished price paired for 18 mm profiles", async () => {
  const filename = "2- Van san trong nha_R1.xlsx";
  const { profiles } = await parseCostingWorkbooks([{ filename, buffer: await readSourceWorkbook(filename) }]);
  const expected = new Map([
    ["1.2.1", [18, 115, 1200, 1_316_000]],
    ["1.2.2", [18, 115, 1500, 1_389_000]],
    ["1.2.3", [18, 115, 1800, 1_426_000]],
    ["1.2.4", [18, 145, 1200, 1_342_000]],
    ["1.2.5", [18, 145, 1500, 1_415_000]],
    ["1.2.6", [18, 145, 1800, 1_523_000]],
  ] as const);

  for (const [sourceCode, [thickness, width, length, price]] of expected) {
    const profile = profiles.find((candidate) => {
      const bom = JSON.parse(candidate.bomJson) as { sourceCode?: string };
      return bom.sourceCode === sourceCode && candidate.finishType === "NONE";
    });
    assert.ok(profile, `expected unfinished profile for catalog row ${sourceCode}`);
    if (!profile) continue;
    assert.deepEqual([profile.thicknessMm, profile.widthMm, profile.lengthMm], [thickness, width, length], sourceCode);
    assert.equal(profileDisplayName(profile), `Sàn Engineer Oak ${thickness}x${width}x${length}mm`, sourceCode);
    assert.equal(profile.baselineUnitPriceVnd, price, sourceCode);
    const bom = JSON.parse(profile.bomJson) as { catalogProductDescription?: string };
    assert.match(bom.catalogProductDescription ?? "", /2\s*lớp/i, sourceCode);
  }
});

test("parses Ash 18x115x1200 as a 2-layer H4-backed profile", async () => {
  const filename = "2- Van san trong nha_R1.xlsx";
  const { profiles } = await parseCostingWorkbooks([{ filename, buffer: await readSourceWorkbook(filename) }]);
  const profile = profiles.find((candidate) => {
    const bom = JSON.parse(candidate.bomJson) as { sourceCode?: string };
    return bom.sourceCode === "1.1.1" && candidate.finishType === "NONE";
  });
  assert.ok(profile, "expected the unfinished Ash R1 source profile");
  if (!profile) return;
  assert.deepEqual([profile.thicknessMm, profile.widthMm, profile.lengthMm], [18, 115, 1200]);
  assert.equal(profile.baselineUnitPriceVnd, 1_142_000);
  assert.equal(workbookProfileCoreMaterial(profile.bomJson), "Ván nền H4");
  assert.equal(profileBoardStructure(profile), "2_LAYER");
});

test("keeps formula-based Dài/m2 yields out of lengthMm while retaining literal flooring lengths", async () => {
  const filenames = [
    "2- Van san trong nha_R1.xlsx",
    "5- 0622 Van vach trong.xlsx",
    "6- 0622 Van vach ngoai Thong Thermo.xlsx",
    "7- 0618 Decking Thong Thermo.xlsx",
    "8- 0622 Decking Ash Thermo.xlsx",
  ];
  const files = await Promise.all(filenames.map(async (filename) => ({ filename, buffer: await readSourceWorkbook(filename) })));
  const { profiles } = await parseCostingWorkbooks(files);
  const formulaYields = profiles.filter((profile) => {
    const calculation = JSON.parse(profile.calculationJson) as { sourceValues?: unknown[]; headerLabels?: unknown[] };
    const bom = JSON.parse(profile.bomJson) as { formulaCells?: Array<{ address?: string }> };
    return /m2/i.test(String(calculation.headerLabels?.[4] ?? ""))
      && bom.formulaCells?.some((cell) => cell.address === `E${profile.sourceRow}`) === true
      && typeof calculation.sourceValues?.[4] === "number";
  });
  assert.ok(formulaYields.length > 0, "source workbooks contain formula-derived per-square-metre lengths");
  assert.ok(formulaYields.every((profile) => profile.lengthMm === null),
    "formula results remain auditable source values, not physical product lengths");

  const flooring = profiles.find((profile) => {
    const bom = JSON.parse(profile.bomJson) as { sourceCode?: string };
    return profile.sourceWorkbook === "2- Van san trong nha_R1.xlsx" && bom.sourceCode === "1.1.1";
  });
  assert.ok(flooring, "the R1 flooring profile is present");
  assert.equal(flooring?.lengthMm, 1200, "a literal physical length is retained even under the Dài/m2 header");
});

test("uses the selected source core profile baseline so a backing change changes the quoted price", async () => {
  const filename = "2- Van san trong nha_R1.xlsx";
  const { profiles } = await parseCostingWorkbooks([{ filename, buffer: await readSourceWorkbook(filename) }]);
  const lookup = (name: string) => profiles.find((profile) => profile.productName === name
    && profile.sourceWorksheet === "Bảng tính_Sơn HT" && profile.thicknessMm === 15
    && profile.widthMm === 115 && profile.lengthMm === 1500);
  const pineCore = lookup("Sàn đế gỗ Thông Thermo + ván lạng Ash");
  const rubberCore = lookup("Sàn đế gỗ Cao su Thermo + ván lạng Ash");
  assert.ok(pineCore, "R1 source contains the pine Thermo + H3 profile");
  assert.ok(rubberCore, "R1 source contains the rubber Thermo + H3 profile");
  assert.equal(workbookProfileCoreMaterial(pineCore.bomJson), "Đế gỗ Thông Thermo D + H3");
  assert.equal(workbookProfileCoreMaterial(rubberCore.bomJson), "Đế gỗ Cao su Thermo D + H3");

  const quote = (profile: NonNullable<typeof pineCore>) => calculateWorkbookProfileQuote({
    baselineUnitPriceVnd: profile.baselineUnitPriceVnd, baselineUnitPriceUsd: profile.baselineUnitPriceUsd,
    baselineCostVnd: profile.baselineCostVnd, baselineCostUsd: profile.baselineCostUsd,
    sourceExchangeRate: profile.sourceExchangeRate, baselineCostPriceRatio: profile.baselineCostPriceRatio,
    salesMultiplier: 1, useMasterOverrides: false, masterExchangeRate: 26_100, masterCostPriceRatio: 0.54,
  });
  const pineQuote = quote(pineCore);
  const rubberQuote = quote(rubberCore);
  assert.equal(pineQuote.isCalculated, true);
  assert.equal(rubberQuote.isCalculated, true);
  if (pineQuote.isCalculated && rubberQuote.isCalculated) {
    assert.equal(pineQuote.costBasisVnd, 834_000);
    assert.equal(pineQuote.unitPriceVnd, pineCore.baselineUnitPriceVnd);
    assert.equal(rubberQuote.costBasisVnd, 881_000);
    assert.equal(rubberQuote.unitPriceVnd, rubberCore.baselineUnitPriceVnd);
    assert.notEqual(pineQuote.unitPriceVnd, rubberQuote.unitPriceVnd);
  }
});

test("matches each finishing choice to its own R1 workbook price sheet", async () => {
  const filename = "2- Van san trong nha_R1.xlsx";
  const { profiles } = await parseCostingWorkbooks([{ filename, buffer: await readSourceWorkbook(filename) }]);
  const paired = profiles.filter((profile) => profile.productName === "Sàn đế gỗ Thông Thermo + ván lạng Ash"
    && profile.thicknessMm === 15 && profile.widthMm === 115 && profile.lengthMm === 1500);
  const raw = workbookProfilesForFinishing(paired, "UNFINISHED");
  const finished = workbookProfilesForFinishing(paired, "FINISHED");
  assert.ok(raw.length > 0, "the source has a no-paint sheet for this configuration");
  assert.ok(finished.length > 0, "the source has a finished sheet for this configuration");
  assert.ok(raw.every((profile) => profile.finishType === "NONE"));
  assert.ok(finished.every((profile) => profile.finishType === "FINISHED"));
  assert.deepEqual(workbookProfilesForFinishing(paired, "FINISHED_WITH_ACCESSORIES"), finished);
  assert.deepEqual(workbookProfilesForFinishing([{ finishType: null }], "UNFINISHED"), []);
  assert.equal(workbookProfilesForFinishing([{ finishType: null }], "FINISHED").length, 1);
});

test("parses currency-aware material prices and product profiles from every runtime workbook", async () => {
  const files = await Promise.all(workbookNames.map(async (filename) => ({ filename, buffer: await readSourceWorkbook(filename) })));
  const imported = await parseCostingWorkbooks(files);
  assert.equal(imported.warnings.length, 0, imported.warnings.join("\n"));
  assert.ok(imported.prices.length > 100, `expected broad master price import, got ${imported.prices.length}`);
  assert.ok(imported.profiles.length > 100, `expected broad product profile import, got ${imported.profiles.length}`);
  assert.deepEqual(new Set(imported.profiles.map((profile) => profile.sourceWorkbook)), new Set(workbookNames));
  for (const filename of TDSW_LEGACY_WORKBOOKS) {
    assert.ok(workbookNames.includes(filename), `${filename} is available to runtime quoting`);
    assert.ok(imported.profiles.some((profile) => profile.sourceWorkbook === filename), `${filename} has parsed profiles`);
  }
  assert.ok(imported.profiles.some((profile) => {
    if (profile.sourceWorkbook !== TDSW_LEGACY_WORKBOOKS[0]) return false;
    const calculation = JSON.parse(profile.calculationJson) as { sourceLaborRate?: number | null; sourceOverheadRate?: number | null };
    return calculation.sourceLaborRate === 0.075 && calculation.sourceOverheadRate === 0.035;
  }), "legacy workbook notes preserve labor and overhead rates");
  assert.ok(imported.prices.some((price) => price.priceCurrency === "USD" && price.unitPriceUsd !== null));
  assert.ok(imported.prices.some((price) => price.priceCurrency === "VND" && price.unitPriceVnd !== null));
  assert.ok(imported.profiles.every((profile) => profile.bomJson.length > 0 && profile.calculationJson.length > 0));
  assert.ok(imported.profiles.some((profile) => profile.sourceWorkbook === "GLT.xlsx" && profile.baselineCostUsd !== null));
  assert.ok(imported.profiles.some((profile) => profile.sourceWorkbook === "CLT - Go Spruce.xlsx" && profile.baselineUnitPriceVnd !== null));
  const publishedProfiles = imported.profiles.filter((profile) => profile.isActive);
  assert.ok(publishedProfiles.length > 0);
  for (const profile of publishedProfiles) {
    const quote = calculateWorkbookProfileQuote({
      baselineUnitPriceVnd: profile.baselineUnitPriceVnd,
      baselineUnitPriceUsd: profile.baselineUnitPriceUsd,
      baselineCostVnd: profile.baselineCostVnd,
      baselineCostUsd: profile.baselineCostUsd,
      sourceExchangeRate: profile.sourceExchangeRate,
      baselineCostPriceRatio: profile.baselineCostPriceRatio,
      salesMultiplier: 1,
      useMasterOverrides: false,
      masterExchangeRate: 26_100,
      masterCostPriceRatio: 0.54,
    });
    assert.equal(quote.isCalculated, true, `${profile.sourceWorkbook}/${profile.sourceWorksheet}!${profile.sourceRow}`);
    if (quote.isCalculated) {
      const costVnd = profile.baselineCostVnd ?? profile.baselineCostUsd! * profile.sourceExchangeRate!;
      const sourcePriceVnd = profile.baselineUnitPriceVnd ?? profile.baselineUnitPriceUsd! * profile.sourceExchangeRate!;
      assert.equal(quote.costBasisVnd, costVnd, `${profile.sourceWorkbook}/${profile.sourceWorksheet}!${profile.sourceRow}`);
      assert.equal(quote.unitPriceVnd, Math.round(sourcePriceVnd),
        `${profile.sourceWorkbook}/${profile.sourceWorksheet}!${profile.sourceRow}`);
    }
  }
});

test("calculates direct quotes from configured GLT and CLT workbook profiles", async () => {
  for (const filename of ["GLT.xlsx", "CLT - Go Spruce.xlsx"]) {
    const { profiles } = await parseCostingWorkbooks([{ filename, buffer: await readSourceWorkbook(filename) }]);
    const profile = profiles.find((candidate) => candidate.status === "ACTIVE" && candidate.isActive);
    assert.ok(profile, `${filename} contains at least one configured runtime profile`);
    if (!profile) continue;
    if (filename.startsWith("CLT")) {
      assert.deepEqual([profile.thicknessMm, profile.widthMm, profile.lengthMm], [100, 7010, 2970]);
      const mapping = JSON.parse(profile.calculationJson) as { directMaterialCostMapping?: { worksheet?: string; sourceCell?: string } };
      assert.equal(mapping.directMaterialCostMapping?.worksheet, "KL");
      assert.match(mapping.directMaterialCostMapping?.sourceCell ?? "", /^BI\d+$/);
    }
    const quote = calculateWorkbookProfileQuote({
      baselineUnitPriceVnd: profile.baselineUnitPriceVnd,
      baselineUnitPriceUsd: profile.baselineUnitPriceUsd,
      baselineCostVnd: profile.baselineCostVnd,
      baselineCostUsd: profile.baselineCostUsd,
      sourceExchangeRate: profile.sourceExchangeRate,
      baselineCostPriceRatio: profile.baselineCostPriceRatio,
      salesMultiplier: 1,
      useMasterOverrides: false,
      masterExchangeRate: 26_100,
      masterCostPriceRatio: 0.54,
    });
    assert.equal(quote.isCalculated, true, `${filename}/${profile.sourceWorksheet}!${profile.sourceRow}`);
    if (quote.isCalculated) {
      assert.ok(quote.unitPriceVnd > 0);
      assert.ok((quote.costBasisVnd ?? 0) > 0);
    }
  }
});

test("uses the workbook quote baseline by default and only applies master overrides when requested", () => {
  const baseline = calculateWorkbookProfileQuote({
    baselineUnitPriceVnd: 1_539_000,
    baselineCostVnd: 831_000,
    baselineCostUsd: 31.54352334566085,
    sourceExchangeRate: 26_350,
    baselineCostPriceRatio: 0.54,
    salesMultiplier: 1,
    useMasterOverrides: false,
    masterExchangeRate: 26_100,
    masterCostPriceRatio: 0.54,
  });
  assert.deepEqual(baseline, { isCalculated: true, unitPriceVnd: 1_539_000, costBasisVnd: 831_000,
    approvalCostPriceRatio: 0.54, source: "WORKBOOK_BASELINE" });

  const override = calculateWorkbookProfileQuote({
    baselineUnitPriceVnd: 1_539_000,
    baselineCostVnd: 831_000,
    baselineCostUsd: 31.54352334566085,
    sourceExchangeRate: 26_350,
    baselineCostPriceRatio: 0.54,
    salesMultiplier: 1,
    useMasterOverrides: true,
    masterExchangeRate: 26_100,
    masterCostPriceRatio: 0.54,
  });
  assert.equal(override.isCalculated, true);
  if (override.isCalculated) {
    assert.equal(override.costBasisVnd, 31.54352334566085 * 26_100);
    assert.equal(override.source, "MASTER_OVERRIDE");
    assert.equal(override.unitPriceVnd, Math.round((31.54352334566085 * 26_100 / 0.54) / 5_000) * 5_000);
  }
});

test("preserves a Sales multiplier in workbook profile quotes while retaining the exact base price", () => {
  const input = {
    baselineUnitPriceVnd: 2_000_000,
    baselineUnitPriceUsd: null,
    baselineCostVnd: 1_000_000,
    baselineCostUsd: null,
    sourceExchangeRate: 26_100,
    baselineCostPriceRatio: 0.5,
    useMasterOverrides: false,
    masterExchangeRate: 26_100,
    masterCostPriceRatio: 0.54,
  };
  const base = calculateWorkbookProfileQuote({ ...input, salesMultiplier: 1 });
  const discounted = calculateWorkbookProfileQuote({ ...input, salesMultiplier: 0.97 });
  assert.deepEqual(base, { isCalculated: true, unitPriceVnd: 2_000_000, costBasisVnd: 1_000_000,
    approvalCostPriceRatio: 0.5, source: "WORKBOOK_BASELINE" });
  assert.deepEqual(discounted, { isCalculated: true, unitPriceVnd: 1_940_000, costBasisVnd: 1_000_000,
    approvalCostPriceRatio: 0.5, source: "WORKBOOK_BASELINE" });
});

test("anchors USD workbook costs at the master ratio while using workbook FX by default", () => {
  const quote = calculateWorkbookProfileQuote({
    baselineUnitPriceUsd: 58.4,
    baselineUnitPriceVnd: null,
    baselineCostVnd: null,
    baselineCostUsd: 40,
    sourceExchangeRate: 26_350,
    baselineCostPriceRatio: null,
    salesMultiplier: 1,
    useMasterOverrides: false,
    masterExchangeRate: 26_100,
    masterCostPriceRatio: 0.54,
  });
  assert.equal(quote.isCalculated, true);
  if (quote.isCalculated) {
    assert.equal(quote.costBasisVnd, 40 * 26_350);
    assert.equal(quote.unitPriceVnd, Math.round(58.4 * 26_350));
  }
});

test("refuses to calculate from cost alone when a workbook selling price is missing", () => {
  const quote = calculateWorkbookProfileQuote({
    baselineUnitPriceVnd: null,
    baselineUnitPriceUsd: null,
    baselineCostVnd: 1_000_000,
    baselineCostUsd: null,
    sourceExchangeRate: 26_100,
    baselineCostPriceRatio: 0.54,
    salesMultiplier: 1,
    useMasterOverrides: false,
    masterExchangeRate: 26_100,
    masterCostPriceRatio: 0.54,
  });
  assert.deepEqual(quote, { isCalculated: false, status: "UNCONFIGURED" });
});
