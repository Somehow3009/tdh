import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { calculateWorkbookProfileQuote, parseCostingWorkbooks, workbookProfileCoreMaterial, workbookProfilesForFinishing } from "../services/costingWorkbook";

const workbookNames = [
  "5- 0622 Van vach trong.xlsx",
  "6- 0622 Van vach ngoai Thong Thermo.xlsx",
  "7- 0618 Decking Thong Thermo.xlsx",
  "8- 0622 Decking Ash Thermo.xlsx",
  "9- 0622 Flooring.xlsx",
  "CLT - Go Spruce.xlsx",
  "GLT.xlsx",
];

const r1WorkbookNames = [
  "1- Van vach trong_R1.xlsx",
  "2- Van san trong nha_R1.xlsx",
  "3- Van vach ngoai_R1.xlsx",
  "4- Decking_R1.xlsx",
];

test("parses R1 costing options, catalog dimensions and source codes without treating m² yields as board lengths", async () => {
  const files = await Promise.all(r1WorkbookNames.map(async (filename) => ({ filename, buffer: await readFile(filename) })));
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

test("uses the selected source core profile baseline so a backing change changes the quoted price", async () => {
  const filename = "2- Van san trong nha_R1.xlsx";
  const { profiles } = await parseCostingWorkbooks([{ filename, buffer: await readFile(filename) }]);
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
    assert.equal(pineQuote.unitPriceVnd, 1_545_000);
    assert.equal(rubberQuote.costBasisVnd, 881_000);
    assert.equal(rubberQuote.unitPriceVnd, 1_630_000);
    assert.notEqual(pineQuote.unitPriceVnd, rubberQuote.unitPriceVnd);
  }
});

test("matches each finishing choice to its own R1 workbook price sheet", async () => {
  const filename = "2- Van san trong nha_R1.xlsx";
  const { profiles } = await parseCostingWorkbooks([{ filename, buffer: await readFile(filename) }]);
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

test("parses currency-aware material prices and product profiles from all seven source workbooks", async () => {
  const files = await Promise.all(workbookNames.map(async (filename) => ({ filename, buffer: await readFile(filename) })));
  const imported = await parseCostingWorkbooks(files);
  assert.equal(imported.warnings.length, 0, imported.warnings.join("\n"));
  assert.ok(imported.prices.length > 100, `expected broad master price import, got ${imported.prices.length}`);
  assert.ok(imported.profiles.length > 100, `expected broad product profile import, got ${imported.profiles.length}`);
  assert.deepEqual(new Set(imported.profiles.map((profile) => profile.sourceWorkbook)), new Set(workbookNames));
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
      assert.equal(quote.costBasisVnd, costVnd, `${profile.sourceWorkbook}/${profile.sourceWorksheet}!${profile.sourceRow}`);
      assert.equal(quote.unitPriceVnd, Math.round((costVnd / 0.54) / 5_000) * 5_000,
        `${profile.sourceWorkbook}/${profile.sourceWorksheet}!${profile.sourceRow}`);
    }
  }
});

test("calculates direct quotes from configured GLT and CLT workbook profiles", async () => {
  for (const filename of ["GLT.xlsx", "CLT - Go Spruce.xlsx"]) {
    const { profiles } = await parseCostingWorkbooks([{ filename, buffer: await readFile(filename) }]);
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

test("anchors Base Target Price to the current master ratio and only overrides workbook FX when requested", () => {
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
  assert.deepEqual(baseline, { isCalculated: true, unitPriceVnd: 1_540_000, costBasisVnd: 831_000,
    approvalCostPriceRatio: 0.54, source: "WORKBOOK_COST_AT_MASTER_RATIO" });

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
  assert.deepEqual(base, { isCalculated: true, unitPriceVnd: 1_850_000, costBasisVnd: 1_000_000,
    approvalCostPriceRatio: 0.54, source: "WORKBOOK_COST_AT_MASTER_RATIO" });
  assert.deepEqual(discounted, { isCalculated: true, unitPriceVnd: 1_795_000, costBasisVnd: 1_000_000,
    approvalCostPriceRatio: 0.54, source: "WORKBOOK_COST_AT_MASTER_RATIO" });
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
    assert.equal(quote.unitPriceVnd, Math.round((40 * 26_350 / 0.54) / 5_000) * 5_000);
  }
});
