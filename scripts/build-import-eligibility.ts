import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  costingProfileMatchesSpecification,
  tdswProductCodeMatches,
  tdswSpecificationLengthChoices,
  type TdswProductSpecification,
} from "../src/shared/tdswProductSpecifications";
import { getTdswProductSpecifications } from "../src/server/services/tdswProductSpecifications";

type GoldenCase = {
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
  lengthSource: { header: string; cell: string; rawValue: number | string | null; formula: string | null };
};

const root = process.cwd();
const goldenPath = path.join(root, "GOLDEN_TEST_CASES.json");
const outputPath = path.join(root, "IMPORT_ELIGIBILITY.json");
const specificationDirectory = path.join(root, "docs", "qa");
const specificationWorkbook = "2026_Bang quy cách TD SHIELDWOOD.xlsx";

function sourceSpecificationSummary(specification: TdswProductSpecification) {
  return {
    productCode: specification.productCode,
    category: specification.productCategory,
    thicknessMm: specification.thicknessMm,
    finishedWidthMm: specification.finishedWidthMm,
    overallWidthMm: specification.overallWidthMm,
    lengthSpecification: specification.lengthSpecification,
    woodMaterial: specification.woodMaterial,
    finishLayer: specification.finishLayer,
    treatment: specification.treatment,
    surfaceOptions: specification.surfaceOptions,
    application: specification.application,
    worksheet: specification.sourceWorksheet,
    row: specification.sourceRow,
  };
}

function lengthClassification(
  item: GoldenCase,
  dimensionSpecifications: TdswProductSpecification[],
  exactMatches: TdswProductSpecification[],
): { classification: string; candidateLengthsMm: number[] } {
  if (item.specification.lengthMm !== null) {
    return { classification: "SOURCE_PHYSICAL_LENGTH", candidateLengthsMm: [item.specification.lengthMm] };
  }
  if (exactMatches.length === 1) {
    return {
      classification: "A",
      candidateLengthsMm: tdswSpecificationLengthChoices(exactMatches[0]),
    };
  }

  const choicesBySpecification = dimensionSpecifications.map((specification) =>
    tdswSpecificationLengthChoices(specification));
  const candidateLengthsMm = [...new Set(choicesBySpecification.flat())].sort((a, b) => a - b);
  if (dimensionSpecifications.length
    && choicesBySpecification.every((choices) => choices.length === 1)
    && candidateLengthsMm.length === 1) {
    return { classification: "B", candidateLengthsMm };
  }
  if (dimensionSpecifications.length && candidateLengthsMm.length > 1) {
    return { classification: "C", candidateLengthsMm };
  }
  return { classification: "D", candidateLengthsMm };
}

function roundingReview(item: GoldenCase): string[] {
  const review: string[] = [];
  if (/^ROUND\(.*,-4\)$/i.test(item.unitPriceFormula)) review.push("SELLING_PRICE_ROUNDS_TO_10000_VND");
  if (/^SUBTOTAL\(/i.test(item.factoryCostFormula)) review.push("FACTORY_COST_SUBTOTAL_HAS_NO_EXPLICIT_ROUND");
  return review;
}

async function main() {
  const golden = JSON.parse(await fs.readFile(goldenPath, "utf8")) as {
    schemaVersion: number;
    caseCount: number;
    mappingCombinationCount: number;
    ambiguousMappingCount: number;
    sourceFiles: Array<{ workbook: string; sha256: string }>;
    cases: GoldenCase[];
  };
  if (golden.schemaVersion !== 1 || golden.caseCount !== 128 || golden.cases.length !== 128) {
    throw new Error("Expected the Phase 2 128-case golden dataset; regenerate and review it first.");
  }

  const specificationBytes = await fs.readFile(path.join(specificationDirectory, specificationWorkbook));
  const specifications = await getTdswProductSpecifications();
  const cases = golden.cases.map((item) => {
    const profile = {
      profileCode: item.profileCode,
      catalogProductCode: item.productCode,
      thicknessMm: item.specification.thicknessMm,
      widthMm: item.specification.widthMm,
      lengthMm: item.specification.lengthMm,
    };
    const codeSpecifications = specifications.filter((specification) =>
      tdswProductCodeMatches(item.productCode, specification.productCode));
    const dimensionSpecifications = codeSpecifications.filter((specification) =>
      specification.thicknessMm === item.specification.thicknessMm
      && (specification.finishedWidthMm === item.specification.widthMm
        || specification.overallWidthMm === item.specification.widthMm));
    const exactMatches = specifications.filter((specification) =>
      costingProfileMatchesSpecification(profile, specification));
    const length = lengthClassification(item, dimensionSpecifications, exactMatches);
    const reviewFlags = roundingReview(item);
    const hasPositiveVerifiedPriceAndCost = item.expectedUnitPrice > 0
      && item.expectedFactoryCost > 0
      && item.expectedUnitPriceVndAtMultiplier1 > 0
      && item.expectedFactoryCostVnd > 0
      && item.unit.trim().length > 0
      && item.profileStatus === "ACTIVE"
      && item.sourceExchangeRate > 0;
    const mappingIsBlocked = length.classification === "C" || length.classification === "D"
      || exactMatches.length > 1;
    const readiness = !hasPositiveVerifiedPriceAndCost || mappingIsBlocked
      ? "BLOCKED"
      : length.classification === "B" || reviewFlags.length > 0
        ? "NEEDS_BUSINESS_CONFIRMATION"
        : exactMatches.length === 1 ? "READY" : "BLOCKED";

    const blockers: string[] = [];
    if (!hasPositiveVerifiedPriceAndCost) blockers.push("A required source price, cost, unit, FX, or active status is invalid.");
    if (length.classification === "C") {
      blockers.push("Costing profile has no physical length while the Sales specification permits multiple lengths; no approved length-independent mapping exists.");
    }
    if (length.classification === "D") {
      blockers.push("No exact product-code, thickness, and finished/overall-width match exists in the Sales specification workbook.");
    }
    if (exactMatches.length > 1) blockers.push("More than one Sales specification matches this costing profile.");

    const confirmations: string[] = [];
    if (length.classification === "B") {
      confirmations.push("Pricing must confirm that the M2 costing row applies to the specification's sole candidate length; the candidate is not copied into the costing profile.");
    }
    if (reviewFlags.includes("SELLING_PRICE_ROUNDS_TO_10000_VND")) {
      confirmations.push("Pricing must confirm the source workbook's 10,000 VND selling-price rounding exception.");
    }
    if (reviewFlags.includes("FACTORY_COST_SUBTOTAL_HAS_NO_EXPLICIT_ROUND")) {
      confirmations.push("Pricing must confirm whether the source SUBTOTAL factory cost should remain unrounded.");
    }

    return {
      profileCode: item.profileCode,
      productCode: item.productCode,
      productName: item.productName,
      specification: item.specification,
      finishingOption: item.finishingOption,
      profileVersion: item.profileVersion,
      profileStatus: item.profileStatus,
      unit: item.unit,
      pricing: {
        expectedUnitPrice: item.expectedUnitPrice,
        expectedFactoryCost: item.expectedFactoryCost,
        currency: item.currency,
        sourceExchangeRate: item.sourceExchangeRate,
        expectedUnitPriceVndAtMultiplier1: item.expectedUnitPriceVndAtMultiplier1,
        expectedFactoryCostVnd: item.expectedFactoryCostVnd,
      },
      lengthClassification: length.classification,
      candidatePhysicalLengthsMm: length.candidateLengthsMm,
      catalogCodeMatches: codeSpecifications.map(sourceSpecificationSummary),
      exactSalesSpecificationMatches: exactMatches.map(sourceSpecificationSummary),
      source: {
        workbook: item.sourceWorkbook,
        sheet: item.sourceSheet,
        row: item.sourceRow,
        unitPriceCell: item.sourceCell,
        factoryCostCell: item.factoryCostSourceCell,
        unitPriceFormula: item.unitPriceFormula,
        factoryCostFormula: item.factoryCostFormula,
        lengthHeader: item.lengthSource.header,
        lengthCell: item.lengthSource.cell,
        lengthValue: item.lengthSource.rawValue,
        lengthFormula: item.lengthSource.formula,
      },
      roundingReviewFlags: reviewFlags,
      readiness,
      blockers,
      businessConfirmations: confirmations,
    };
  });

  const countBy = (field: "readiness" | "lengthClassification") => Object.fromEntries(
    [...new Set(cases.map((item) => item[field]))]
      .sort()
      .map((key) => [key, cases.filter((item) => item[field] === key).length]),
  );
  const summary = {
    profileCount: cases.length,
    readinessCounts: countBy("readiness"),
    lengthClassificationCounts: countBy("lengthClassification"),
    exactSalesSpecificationMatchCount: cases.filter((item) => item.exactSalesSpecificationMatches.length === 1).length,
    ambiguousSalesSpecificationMatchCount: cases.filter((item) => item.exactSalesSpecificationMatches.length > 1).length,
  };
  if (JSON.stringify(summary.readinessCounts) !== JSON.stringify({
    BLOCKED: 34,
    NEEDS_BUSINESS_CONFIRMATION: 8,
    READY: 86,
  }) || summary.ambiguousSalesSpecificationMatchCount !== 0) {
    throw new Error(`Readiness/mapping counts changed; review classifications before using this output: ${JSON.stringify(summary)}`);
  }

  await fs.writeFile(outputPath, `${JSON.stringify({
    schemaVersion: 1,
    scope: "Master-data import eligibility only; not live Sales, API, or production readiness.",
    database: "Not queried or changed; no profile is claimed to be persisted.",
    readinessRule: "BLOCKED takes precedence when required mapping/length evidence is missing; any remaining business confirmation is retained as a secondary flag.",
    commercialVariantCoverage: "READY validates the source costing variant and basic product/specification key only; treatment, surface, application, and live Sales/API price mapping are not certified.",
    importBatchDecision: "NO_GO_FULL_BATCH",
    importBatchReason: "The current importer applies all workbook profiles and does not enforce this row-level eligibility list. Do not apply until blocked/confirmation rows are reviewed or safely excluded.",
    sources: {
      goldenFile: "GOLDEN_TEST_CASES.json",
      costingWorkbooks: golden.sourceFiles,
      specificationWorkbook: {
        path: "docs/qa/2026_Bang quy cách TD SHIELDWOOD.xlsx",
        sha256: createHash("sha256").update(specificationBytes).digest("hex"),
      },
      mappingLogic: "src/shared/tdswProductSpecifications.ts:costingProfileMatchesSpecification",
    },
    summary,
    cases,
  }, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ output: outputPath, ...summary }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
