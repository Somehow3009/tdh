import "dotenv/config";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { TDSW_3012_WORKBOOKS, TDSW_LEGACY_WORKBOOKS, TDSW_RUNTIME_WORKBOOKS } from "../../shared/tdswCatalog";
import { profileBoardStructure, profileDisplayName } from "../../shared/productProfileMatching";
import { parseCostingWorkbooks } from "../services/costingWorkbook";
import {
  calculateCostingProfileQuote,
  findExactProfile,
  profileCoreMaterialFromBom,
  profilesForFinishing,
  selectProfileForQuote,
} from "../services/costingProfilePricing";
import { isProfileEligibleForSales, parseImportEligibilityManifest } from "../services/importEligibility";
import { sourceWorkbookPath } from "../services/sourceWorkbookPaths";

const workbookNames = [...TDSW_RUNTIME_WORKBOOKS];
const readSourceWorkbook = (filename: string) => readFile(sourceWorkbookPath(filename));

const r1WorkbookNames = [
  "1- Van vach trong_R1.xlsx",
  "2- Van san trong nha_R1.xlsx",
  "3- Van vach ngoai_R1.xlsx",
  "4- Decking_R1.xlsx",
];

test("exact profile lookup does not fall back to a nearby dimension", () => {
  const profiles = [
    { profileCode: "exact", thicknessMm: 18, widthMm: 115, lengthMm: 1200 },
    { profileCode: "nearest", thicknessMm: 18, widthMm: 115, lengthMm: 1500 },
  ];
  assert.equal(findExactProfile(profiles, { thicknessMm: 18, widthMm: 115, lengthMm: 1200 })?.profileCode, "exact");
  assert.equal(findExactProfile(profiles, { thicknessMm: 18, widthMm: 115, lengthMm: 1300 }), null);
  assert.equal(findExactProfile([
    ...profiles,
    { profileCode: "duplicate", thicknessMm: 18, widthMm: 115, lengthMm: 1200 },
  ], { thicknessMm: 18, widthMm: 115, lengthMm: 1200 }), null);
});

test("workbook quote selection never substitutes an unrequested profile", () => {
  const profiles = [
    { profileCode: "unfinished", finishType: "NONE", thicknessMm: 18, widthMm: 115, lengthMm: 1200 },
    { profileCode: "finished", finishType: "FINISHED", thicknessMm: 18, widthMm: 115, lengthMm: 1200 },
    { profileCode: "nearby", finishType: "FINISHED", thicknessMm: 18, widthMm: 115, lengthMm: 1500 },
  ];
  assert.equal(selectProfileForQuote(profiles, {
    finishingOption: "FINISHED",
  }), null);
  assert.equal(selectProfileForQuote(profiles, {
    profileCode: "unfinished",
    finishingOption: "FINISHED",
  }), null);
  assert.equal(selectProfileForQuote(profiles, {
    profileCode: "finished",
    finishingOption: "FINISHED",
  }), profiles[1]);
  assert.equal(selectProfileForQuote(profiles, {
    dimensions: { thicknessMm: 18, widthMm: 115, lengthMm: 1300 },
    finishingOption: "FINISHED",
  }), null);
});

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

test("parses the approved 3012 workbooks as the current selectable profile version", async () => {
  const files = await Promise.all(TDSW_3012_WORKBOOKS.map(async (filename) => ({
    filename,
    buffer: await readSourceWorkbook(filename),
  })));
  const imported = await parseCostingWorkbooks(files);

  assert.deepEqual(imported.warnings, []);
  assert.ok(imported.prices.length > 0);
  assert.ok(imported.profiles.length > 0);
  for (const filename of TDSW_3012_WORKBOOKS) {
    const profiles = imported.profiles.filter((profile) => profile.sourceWorkbook === filename);
    assert.ok(profiles.length > 0, `${filename} contains parsed profiles`);
    assert.ok(profiles.every((profile) => profile.profileVersion === "workbook_3012"));
    assert.ok(profiles.every((profile) => {
      const calculation = JSON.parse(profile.calculationJson) as { workbookRevision?: string };
      return calculation.workbookRevision === "3012";
    }));
  }
});

test("parses only the three 1225 target workbooks with the correct product, dimensions and units", async () => {
  const filenames = TDSW_3012_WORKBOOKS.slice(0, 3);
  const files = await Promise.all(filenames.map(async (filename) => ({
    filename,
    buffer: await readSourceWorkbook(filename),
  })));
  const imported = await parseCostingWorkbooks(files);

  assert.deepEqual(imported.warnings, []);
  assert.deepEqual(new Set(imported.profiles.map((profile) => profile.sourceWorkbook)), new Set(filenames));
  assert.deepEqual(new Set(imported.prices.map((price) => price.sourceWorkbook)), new Set(filenames));
  assert.equal(imported.profiles.length, 128);
  assert.equal(imported.prices.length, 296);
  assert.deepEqual(filenames.map((filename) => imported.profiles.filter((profile) => profile.sourceWorkbook === filename).length), [24, 84, 20]);
  assert.deepEqual(filenames.map((filename) => imported.prices.filter((price) => price.sourceWorkbook === filename).length), [114, 77, 105]);
  assert.ok(imported.profiles.every((profile) => profile.unit === "M2"));
  assert.ok(imported.profiles.every((profile) => profile.thicknessMm !== null && profile.widthMm !== null));
  assert.equal(imported.prices.filter((price) => (price.unitPriceVnd ?? price.unitPriceUsd ?? 0) <= 0).length, 6);
  assert.ok(imported.prices.every((price) => price.unit.trim()));

  const flooringVariants = imported.profiles.filter((profile) => {
    const bom = JSON.parse(profile.bomJson) as { catalogProductCode?: string };
    return profile.sourceWorkbook === "2- Van san trong nha 1225.xlsx"
      && bom.catalogProductCode === "INT_04.1"
      && profile.productName === "Sàn Engineer Ash";
  });
  assert.equal(flooringVariants.length, 6);
  assert.deepEqual([...new Set(flooringVariants.map((profile) => profile.lengthMm))].sort(), [1200, 1500, 1800]);
  assert.deepEqual(new Set(flooringVariants.map((profile) => profile.finishType)), new Set(["FINISHED", "NONE"]));
  assert.ok(flooringVariants.every((profile) => profile.thicknessMm === 18 && profile.widthMm === 115 && profile.unit === "M2"));

  const unfinished1200 = flooringVariants.find((profile) => profile.finishType === "NONE" && profile.lengthMm === 1200);
  const finished1200 = flooringVariants.find((profile) => profile.finishType === "FINISHED" && profile.lengthMm === 1200);
  assert.ok(unfinished1200, "the selected 1225 product, dimension and finish resolve to a profile");
  assert.ok(finished1200, "the finished option resolves to its own 1225 profile");
  if (!unfinished1200 || !finished1200) return;
  assert.equal(unfinished1200.profileVersion, "workbook_3012");
  for (const [finishingOption, selectedProfile] of [
    ["UNFINISHED", unfinished1200],
    ["FINISHED", finished1200],
  ] as const) {
    assert.equal(selectProfileForQuote(flooringVariants, {
      dimensions: { thicknessMm: 18, widthMm: 115, lengthMm: 1200 },
      finishingOption,
    }), selectedProfile);
    const quote = calculateCostingProfileQuote({
      baselineUnitPriceVnd: selectedProfile.baselineUnitPriceVnd,
      baselineUnitPriceUsd: selectedProfile.baselineUnitPriceUsd,
      baselineCostVnd: selectedProfile.baselineCostVnd,
      baselineCostUsd: selectedProfile.baselineCostUsd,
      sourceExchangeRate: selectedProfile.sourceExchangeRate,
      baselineCostPriceRatio: selectedProfile.baselineCostPriceRatio,
      salesMultiplier: 1,
      useMasterOverrides: false,
      masterExchangeRate: 26_100,
      masterCostPriceRatio: 0.54,
    });
    assert.equal(quote.isCalculated, true);
    if (quote.isCalculated) {
      const sourcePriceVnd = selectedProfile.baselineUnitPriceVnd
        ?? selectedProfile.baselineUnitPriceUsd! * selectedProfile.sourceExchangeRate!;
      const sourceCostVnd = selectedProfile.baselineCostVnd
        ?? selectedProfile.baselineCostUsd! * selectedProfile.sourceExchangeRate!;
      assert.equal(quote.unitPriceVnd, Math.round(sourcePriceVnd));
      assert.equal(quote.costBasisVnd, sourceCostVnd);
    }
  }
});

test("validates all 128 profile variants against Excel-derived golden prices and costs", async () => {
  const filenames = TDSW_3012_WORKBOOKS.slice(0, 3);
  const files = await Promise.all(filenames.map(async (filename) => ({
    filename,
    buffer: await readSourceWorkbook(filename),
  })));
  const imported = await parseCostingWorkbooks(files);
  const eligibility = parseImportEligibilityManifest(await readFile("IMPORT_ELIGIBILITY.json", "utf8"));
  const golden = JSON.parse(await readFile("GOLDEN_TEST_CASES.json", "utf8")) as {
    caseCount: number;
    mappingCombinationCount: number;
    ambiguousMappingCount: number;
    sourceFiles: Array<{ workbook: string; sha256: string }>;
    cases: Array<{
      productCode: string;
      productName: string;
      specification: { thicknessMm: number; widthMm: number; lengthMm: number | null };
      finishingOption: "UNFINISHED" | "FINISHED";
      expectedUnitPrice: number;
      expectedFactoryCost: number;
      expectedUnitPriceVndAtMultiplier1: number;
      expectedFactoryCostVnd: number;
      currency: { unitPrice: string; factoryCost: string };
      sourceExchangeRate: number;
      unit: string;
      profileVersion: string;
      profileCode: string;
      profileStatus: string;
      sourceWorkbook: string;
      sourceSheet: string;
      sourceRow: number;
      sourceCell: string;
      factoryCostSourceCell: string;
      unitPriceFormula: string;
      factoryCostFormula: string;
    }>;
  };
  assert.equal(golden.caseCount, 128);
  assert.equal(golden.mappingCombinationCount, 128);
  assert.equal(golden.ambiguousMappingCount, 0);
  assert.equal(golden.cases.length, imported.profiles.length);
  const readyCases = eligibility.cases.filter((item) => item.readiness === "READY");
  assert.equal(readyCases.length, 86);
  for (const readyCase of readyCases) {
    const matchingProfiles = imported.profiles.filter((profile) =>
      profile.profileCode === readyCase.profileCode && profile.profileVersion === readyCase.profileVersion);
    assert.equal(matchingProfiles.length, 1, `READY profile must map once: ${readyCase.profileCode}`);
    const profile = matchingProfiles[0];
    assert.ok(profile, `READY profile must exist in parser output: ${readyCase.profileCode}`);
    if (!profile) continue;
    assert.equal(isProfileEligibleForSales(profile, eligibility), true, `READY profile must be eligible: ${readyCase.profileCode}`);
    const goldenCase = golden.cases.find((item) =>
      item.profileCode === readyCase.profileCode && item.profileVersion === readyCase.profileVersion);
    assert.ok(goldenCase, `READY profile must have a Golden Test: ${readyCase.profileCode}`);
    if (!goldenCase) continue;
    assert.equal(profile.baselineUnitPriceVnd ?? profile.baselineUnitPriceUsd, goldenCase.expectedUnitPrice);
    assert.equal(profile.baselineCostVnd ?? profile.baselineCostUsd, goldenCase.expectedFactoryCost);
  }
  assert.deepEqual(golden.sourceFiles.map(({ workbook }) => {
    const source = files.find((file) => file.filename === workbook);
    assert.ok(source, `expected source workbook ${workbook}`);
    return [workbook, createHash("sha256").update(source.buffer).digest("hex")];
  }), golden.sourceFiles.map(({ workbook, sha256 }) => [workbook, sha256]));

  const profileKey = (profile: typeof imported.profiles[number]) => {
    const bom = JSON.parse(profile.bomJson) as { catalogProductCode?: string };
    const finishingOption = profile.finishType === "NONE" ? "UNFINISHED"
      : profile.finishType === "FINISHED" ? "FINISHED" : null;
    return JSON.stringify([bom.catalogProductCode ?? null, profile.thicknessMm, profile.widthMm,
      profile.lengthMm, finishingOption, profile.profileVersion]);
  };
  const profilesByKey = new Map<string, typeof imported.profiles>();
  for (const profile of imported.profiles) {
    const key = profileKey(profile);
    profilesByKey.set(key, [...(profilesByKey.get(key) ?? []), profile]);
  }

  let unitPriceRoundThousandCount = 0;
  let unitPriceRoundTenThousandCount = 0;
  let factoryCostRoundCount = 0;
  let factoryCostUnroundedCount = 0;
  for (const testCase of golden.cases) {
    const key = JSON.stringify([testCase.productCode, testCase.specification.thicknessMm,
      testCase.specification.widthMm, testCase.specification.lengthMm, testCase.finishingOption, testCase.profileVersion]);
    const matches = profilesByKey.get(key) ?? [];
    assert.equal(matches.length, 1, `expected exactly one profile for ${key}`);
    const profile = matches[0];
    assert.ok(profile, `expected a profile for ${key}`);
    if (!profile) continue;

    assert.equal(profile.profileCode, testCase.profileCode);
    assert.equal(profile.productName, testCase.productName);
    assert.equal(profile.status, testCase.profileStatus);
    assert.equal(profile.isActive, true);
    assert.equal(profile.unit, testCase.unit);
    assert.equal(profile.finishType, testCase.finishingOption === "UNFINISHED" ? "NONE" : "FINISHED");
    assert.equal(profile.sourceWorkbook, testCase.sourceWorkbook);
    assert.equal(profile.sourceWorksheet, testCase.sourceSheet);
    assert.equal(profile.sourceRow, testCase.sourceRow);
    assert.match(testCase.sourceCell, /^[A-Z]+\d+$/);
    assert.match(testCase.factoryCostSourceCell, /^[A-Z]+\d+$/);
    assert.equal(profile.sourceExchangeRate, testCase.sourceExchangeRate);
    assert.equal(profile.baselineUnitPriceVnd !== null ? "VND" : "USD", testCase.currency.unitPrice);
    assert.equal(profile.baselineCostVnd !== null ? "VND" : "USD", testCase.currency.factoryCost);
    if (/^ROUND\(.*,-3\)$/i.test(testCase.unitPriceFormula)) unitPriceRoundThousandCount++;
    if (/^ROUND\(.*,-4\)$/i.test(testCase.unitPriceFormula)) unitPriceRoundTenThousandCount++;
    if (/^ROUND\(.*,-3\)$/i.test(testCase.factoryCostFormula)) factoryCostRoundCount++;
    else factoryCostUnroundedCount++;
    assert.equal(profile.baselineUnitPriceVnd ?? profile.baselineUnitPriceUsd, testCase.expectedUnitPrice);
    assert.equal(profile.baselineCostVnd ?? profile.baselineCostUsd, testCase.expectedFactoryCost);

    const quote = calculateCostingProfileQuote({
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
    assert.equal(quote.isCalculated, true, `expected a calculated baseline quote for ${key}`);
    if (quote.isCalculated) {
      assert.equal(quote.unitPriceVnd, testCase.expectedUnitPriceVndAtMultiplier1);
      assert.equal(quote.costBasisVnd, testCase.expectedFactoryCostVnd);
    }
  }
  assert.equal(unitPriceRoundThousandCount, 124, "124 source selling-price cells round to the nearest 1,000 VND");
  assert.equal(unitPriceRoundTenThousandCount, 4, "4 source selling-price cells round to the nearest 10,000 VND");
  assert.equal(factoryCostRoundCount, 124, "124 source factory-cost cells round to the nearest 1,000 VND");
  assert.equal(factoryCostUnroundedCount, 4, "4 source factory-cost cells preserve their SUBTOTAL result without explicit rounding");
  assert.ok(golden.cases.filter((item) => !/^ROUND\(.*,-3\)$/i.test(item.factoryCostFormula))
    .every((item) => /^SUBTOTAL\(9,P\d+:P\d+\)$/i.test(item.factoryCostFormula)));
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
  assert.equal(profileCoreMaterialFromBom(profile.bomJson), "Ván nền H4");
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
  assert.equal(profileCoreMaterialFromBom(pineCore.bomJson), "Đế gỗ Thông Thermo D + H3");
  assert.equal(profileCoreMaterialFromBom(rubberCore.bomJson), "Đế gỗ Cao su Thermo D + H3");

  const quote = (profile: NonNullable<typeof pineCore>) => calculateCostingProfileQuote({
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
  const raw = profilesForFinishing(paired, "UNFINISHED");
  const finished = profilesForFinishing(paired, "FINISHED");
  assert.ok(raw.length > 0, "the source has a no-paint sheet for this configuration");
  assert.ok(finished.length > 0, "the source has a finished sheet for this configuration");
  assert.ok(raw.every((profile) => profile.finishType === "NONE"));
  assert.ok(finished.every((profile) => profile.finishType === "FINISHED"));
  assert.deepEqual(profilesForFinishing(paired, "FINISHED_WITH_ACCESSORIES"), finished);
  assert.deepEqual(profilesForFinishing([{ finishType: null }], "UNFINISHED"), []);
  assert.equal(profilesForFinishing([{ finishType: null }], "FINISHED").length, 1);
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
    const quote = calculateCostingProfileQuote({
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
    const quote = calculateCostingProfileQuote({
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
  const baseline = calculateCostingProfileQuote({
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
    approvalCostPriceRatio: 0.54, source: "DATABASE_PROFILE" });

  const override = calculateCostingProfileQuote({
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
  const base = calculateCostingProfileQuote({ ...input, salesMultiplier: 1 });
  const discounted = calculateCostingProfileQuote({ ...input, salesMultiplier: 0.97 });
  assert.deepEqual(base, { isCalculated: true, unitPriceVnd: 2_000_000, costBasisVnd: 1_000_000,
    approvalCostPriceRatio: 0.5, source: "DATABASE_PROFILE" });
  assert.deepEqual(discounted, { isCalculated: true, unitPriceVnd: 1_940_000, costBasisVnd: 1_000_000,
    approvalCostPriceRatio: 0.5, source: "DATABASE_PROFILE" });
});

test("anchors USD workbook costs at the master ratio while using workbook FX by default", () => {
  const quote = calculateCostingProfileQuote({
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
  const quote = calculateCostingProfileQuote({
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
