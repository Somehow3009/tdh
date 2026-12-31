import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  ELIGIBILITY_MANAGED_WORKBOOKS,
  isEligiblePriceForActivation,
  isProfileEligibleForSales,
  parseImportEligibilityManifest,
  partitionEligibleProfiles,
  selectUniqueEligibleSalesProfile,
  verifyEligibilitySourceWorkbooks,
} from "../services/importEligibility";
import { assertPricingDevImportTarget, PRICING_DEV_DATABASE_NAME } from "../services/importTargetSafety";
import { sourceWorkbookPath } from "../services/sourceWorkbookPaths";

async function loadReviewedInputs() {
  const rawManifest = await readFile("IMPORT_ELIGIBILITY.json", "utf8");
  const manifest = parseImportEligibilityManifest(rawManifest);
  const golden = JSON.parse(await readFile("GOLDEN_TEST_CASES.json", "utf8")) as {
    sourceFiles: Array<{ workbook: string; sha256: string; bytes: number }>;
  };
  const files = await Promise.all(ELIGIBILITY_MANAGED_WORKBOOKS.map(async (filename) => ({
    filename,
    buffer: await readFile(sourceWorkbookPath(filename)),
  })));
  return { rawManifest, manifest, golden, files };
}

test("reviewed manifest and workbook bytes match the pinned 1225 source versions", async () => {
  const { manifest, golden, files } = await loadReviewedInputs();
  verifyEligibilitySourceWorkbooks(manifest, files, golden.sourceFiles);
  assert.equal(manifest.cases.length, 128);
  assert.deepEqual(manifest.summary.readinessCounts, {
    BLOCKED: 34,
    NEEDS_BUSINESS_CONFIRMATION: 8,
    READY: 86,
  });
});

test("manifest edits and changed workbook hashes fail closed", async () => {
  const { rawManifest, manifest, golden, files } = await loadReviewedInputs();
  assert.throws(() => parseImportEligibilityManifest(`${rawManifest} `), /checksum does not match/);
  assert.throws(() => verifyEligibilitySourceWorkbooks(manifest, [
    { ...files[0], buffer: Buffer.from("modified workbook") },
    ...files.slice(1),
  ], golden.sourceFiles), /hash or version changed/);
});

test("the parser result is partitioned into 86 READY profiles and 42 excluded profiles", async () => {
  const { manifest } = await loadReviewedInputs();
  const parsedProfiles = manifest.cases.map((item) => ({
    profileCode: item.profileCode,
    profileVersion: item.profileVersion,
    status: item.profileStatus,
    isActive: true,
    sourceWorkbook: item.source.workbook,
    sourceWorksheet: item.source.sheet,
    sourceRow: item.source.row,
    thicknessMm: item.specification.thicknessMm,
    widthMm: item.specification.widthMm,
    lengthMm: item.specification.lengthMm,
    finishType: item.finishingOption === "UNFINISHED" ? "NONE" : "FINISHED",
    unit: item.unit,
    sourceExchangeRate: item.pricing.sourceExchangeRate,
    baselineUnitPriceVnd: item.pricing.currency.unitPrice === "VND" ? item.pricing.expectedUnitPrice : null,
    baselineUnitPriceUsd: item.pricing.currency.unitPrice === "USD" ? item.pricing.expectedUnitPrice : null,
    baselineCostVnd: item.pricing.currency.factoryCost === "VND" ? item.pricing.expectedFactoryCost : null,
    baselineCostUsd: item.pricing.currency.factoryCost === "USD" ? item.pricing.expectedFactoryCost : null,
  }));
  const result = partitionEligibleProfiles(parsedProfiles, manifest);
  assert.equal(result.eligible.length, 86);
  assert.equal(result.excluded.length, 42);
});

test("backend eligibility requires READY status and exact profile source identity", async () => {
  const { manifest } = await loadReviewedInputs();
  const ready = manifest.cases.find((item) => item.readiness === "READY");
  const blocked = manifest.cases.find((item) => item.readiness === "BLOCKED");
  const confirmation = manifest.cases.find((item) => item.readiness === "NEEDS_BUSINESS_CONFIRMATION");
  assert.ok(ready && blocked && confirmation);
  if (!ready || !blocked || !confirmation) return;

  const identity = (item: typeof ready) => ({
    profileCode: item.profileCode,
    profileVersion: item.profileVersion,
    sourceWorkbook: item.source.workbook,
    sourceWorksheet: item.source.sheet,
    sourceRow: item.source.row,
    status: item.profileStatus,
    isActive: true,
    thicknessMm: item.specification.thicknessMm,
    widthMm: item.specification.widthMm,
    lengthMm: item.specification.lengthMm,
    finishType: item.finishingOption === "UNFINISHED" ? "NONE" : "FINISHED",
    unit: item.unit,
    sourceExchangeRate: item.pricing.sourceExchangeRate,
    baselineUnitPriceVnd: item.pricing.currency.unitPrice === "VND" ? item.pricing.expectedUnitPrice : null,
    baselineUnitPriceUsd: item.pricing.currency.unitPrice === "USD" ? item.pricing.expectedUnitPrice : null,
    baselineCostVnd: item.pricing.currency.factoryCost === "VND" ? item.pricing.expectedFactoryCost : null,
    baselineCostUsd: item.pricing.currency.factoryCost === "USD" ? item.pricing.expectedFactoryCost : null,
  });
  assert.equal(isProfileEligibleForSales(identity(ready), manifest), true);
  assert.equal(isProfileEligibleForSales(identity(blocked), manifest), false);
  assert.equal(isProfileEligibleForSales(identity(confirmation), manifest), false);
  assert.equal(isProfileEligibleForSales({ ...identity(ready), sourceRow: ready.source.row + 1 }, manifest), false);
  const readyIdentity = identity(ready);
  assert.equal(isProfileEligibleForSales({
    ...readyIdentity,
    baselineUnitPriceVnd: typeof readyIdentity.baselineUnitPriceVnd === "number"
      ? readyIdentity.baselineUnitPriceVnd + 1 : readyIdentity.baselineUnitPriceVnd,
    baselineUnitPriceUsd: typeof readyIdentity.baselineUnitPriceUsd === "number"
      ? readyIdentity.baselineUnitPriceUsd + 1 : readyIdentity.baselineUnitPriceUsd,
  }, manifest), false);
});

test("all 86 READY profile identities resolve once; excluded and legacy profiles do not resolve", async () => {
  const { manifest } = await loadReviewedInputs();
  const profiles = manifest.cases.map((item) => ({
    profileCode: item.profileCode,
    profileVersion: item.profileVersion,
    status: item.profileStatus,
    isActive: true,
    sourceWorkbook: item.source.workbook,
    sourceWorksheet: item.source.sheet,
    sourceRow: item.source.row,
    thicknessMm: item.specification.thicknessMm,
    widthMm: item.specification.widthMm,
    lengthMm: item.specification.lengthMm,
    finishType: item.finishingOption === "UNFINISHED" ? "NONE" : "FINISHED",
    unit: item.unit,
    sourceExchangeRate: item.pricing.sourceExchangeRate,
    baselineUnitPriceVnd: item.pricing.currency.unitPrice === "VND" ? item.pricing.expectedUnitPrice : null,
    baselineUnitPriceUsd: item.pricing.currency.unitPrice === "USD" ? item.pricing.expectedUnitPrice : null,
    baselineCostVnd: item.pricing.currency.factoryCost === "VND" ? item.pricing.expectedFactoryCost : null,
    baselineCostUsd: item.pricing.currency.factoryCost === "USD" ? item.pricing.expectedFactoryCost : null,
    readiness: item.readiness,
  }));
  const readyProfiles = profiles.filter((profile) => profile.readiness === "READY");
  assert.equal(readyProfiles.length, 86);
  for (const profile of profiles) {
    const sameCodeCandidates = profiles.filter((candidate) => candidate.profileCode === profile.profileCode);
    const selected = selectUniqueEligibleSalesProfile(sameCodeCandidates, profile.profileCode, manifest);
    assert.equal(selected?.profileVersion, profile.readiness === "READY" ? profile.profileVersion : undefined);
  }

  const ready = readyProfiles[0];
  assert.ok(ready);
  if (!ready) return;
  assert.equal(selectUniqueEligibleSalesProfile([{ ...ready, sourceWorkbook: "2- Van san trong nha_R1.xlsx" }], ready.profileCode, manifest), null);
  assert.equal(selectUniqueEligibleSalesProfile([{ ...ready, isActive: false }], ready.profileCode, manifest), null);
  assert.equal(selectUniqueEligibleSalesProfile([ready, { ...ready }], ready.profileCode, manifest), null);
  assert.equal(selectUniqueEligibleSalesProfile([ready, { ...ready, profileVersion: "other-version" }], ready.profileCode, manifest), ready);
});

test("a zero-price material cannot be activated", () => {
  assert.equal(isEligiblePriceForActivation({ unit: "KG", unitPriceVnd: 0, unitPriceUsd: null }), false);
  assert.equal(isEligiblePriceForActivation({ unit: "KG", unitPriceVnd: null, unitPriceUsd: 0 }), false);
  assert.equal(isEligiblePriceForActivation({ unit: "KG", unitPriceVnd: 10, unitPriceUsd: 0 }), false);
  assert.equal(isEligiblePriceForActivation({ unit: "KG", unitPriceVnd: 10, unitPriceUsd: -1 }), false);
  assert.equal(isEligiblePriceForActivation({ unit: "KG", unitPriceVnd: 10, unitPriceUsd: null }), true);
  assert.equal(isEligiblePriceForActivation({ unit: "", unitPriceVnd: 10, unitPriceUsd: null }), false);
});

test("import apply requires the approved dev DB and rejects the known company SQL Server", () => {
  const approvedIdentity = {
    databaseName: PRICING_DEV_DATABASE_NAME,
    serverName: "pricing-sql-dev",
    machineName: "pricing-sql-dev",
  };
  assert.doesNotThrow(() => assertPricingDevImportTarget(approvedIdentity, {
    databaseName: PRICING_DEV_DATABASE_NAME,
    serverName: "pricing-sql-dev",
  }));
  assert.throws(() => assertPricingDevImportTarget({
    ...approvedIdentity,
    databaseName: "DTHPortal",
  }, { databaseName: PRICING_DEV_DATABASE_NAME, serverName: "pricing-sql-dev" }), /Refusing importer apply/);
  assert.throws(() => assertPricingDevImportTarget({
    ...approvedIdentity,
    machineName: "tdhportalvm",
  }, { databaseName: PRICING_DEV_DATABASE_NAME, serverName: "pricing-sql-dev" }), /Refusing importer apply/);
  assert.throws(() => assertPricingDevImportTarget(approvedIdentity, {
    databaseName: "DTHPortal",
    serverName: "pricing-sql-dev",
  }), /explicitly approved/);
});

test("source file list has no additional workbook", () => {
  assert.deepEqual([...ELIGIBILITY_MANAGED_WORKBOOKS], [
    "1- Van vach trong 1225.xlsx",
    "2- Van san trong nha 1225.xlsx",
    "3- Van vach ngoai 1225.xlsx",
  ]);
  assert.equal(path.basename(sourceWorkbookPath(ELIGIBILITY_MANAGED_WORKBOOKS[0])), ELIGIBILITY_MANAGED_WORKBOOKS[0]);
});
