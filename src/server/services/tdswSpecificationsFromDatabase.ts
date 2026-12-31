import type { TdswProductSpecification } from "../../shared/tdswProductSpecifications";
import { PRODUCT_REFERENCE_IMAGE_FILES } from "../../shared/productReferenceImageManifest";

type JsonArrayValue = string | number;

export type DatabaseTdswSpecification = {
  id: bigint;
  productCode: string;
  productName: string;
  productCategory: string;
  structureType: string | null;
  thicknessMm: number | null;
  finishedWidthMm: number | null;
  overallWidthMm: number | null;
  lengthSpecification: string;
  lengthOptionsJson: string;
  woodSpecies: string | null;
  finishLayer: string | null;
  treatment: string | null;
  treatmentOptionsJson: string;
  surfaceOptionsJson: string;
  imageCode: string | null;
  sourceWorkbook: string;
  sourceWorkbookSha256: string;
  sourceWorksheet: string;
  sourceRow: number;
  specificationVersion: string;
  costingMappings: Array<{
    mappedLengthMm: number;
    finishingOption: string;
    effectiveVersion: string;
    lengthMatchPolicy: string;
    productCostingProfile: {
      profileCode: string;
      profileVersion: string;
    };
  }>;
};

function parseJsonArray<T extends JsonArrayValue>(value: string, label: string, isExpected: (item: unknown) => item is T): T[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error(`Database product specification has invalid ${label} JSON`);
  }
  if (!Array.isArray(parsed) || parsed.some((item) => !isExpected(item))) {
    throw new Error(`Database product specification has invalid ${label} values`);
  }
  return parsed;
}

export function tdswSpecificationsFromDatabase(rows: readonly DatabaseTdswSpecification[]): TdswProductSpecification[] {
  return rows.map((row) => {
    if (row.costingMappings.some((mapping) =>
      !["UNFINISHED", "FINISHED"].includes(mapping.finishingOption)
      || !["EXACT", "APPROVED_LENGTH_INDEPENDENT"].includes(mapping.lengthMatchPolicy))) {
      throw new Error(`Database product specification ${row.productCode} has an invalid costing mapping`);
    }

    return {
      id: String(row.id),
      productCode: row.productCode,
      productName: row.productName,
      productCategory: row.productCategory,
      sourceWorkbook: row.sourceWorkbook,
      sourceWorkbookSha256: row.sourceWorkbookSha256,
      specificationVersion: row.specificationVersion,
      structureType: row.structureType,
      thicknessMm: row.thicknessMm,
      finishedWidthMm: row.finishedWidthMm,
      overallWidthMm: row.overallWidthMm,
      lengthOptionsMm: parseJsonArray(row.lengthOptionsJson, "length options",
        (item): item is number => typeof item === "number" && Number.isSafeInteger(item) && item > 0),
      lengthSpecification: row.lengthSpecification,
      woodMaterial: row.woodSpecies ?? "",
      finishLayer: row.finishLayer ?? "",
      treatment: row.treatment ?? "",
      treatmentOptions: parseJsonArray(row.treatmentOptionsJson, "treatment options",
        (item): item is string => typeof item === "string"),
      surfaceOptions: parseJsonArray(row.surfaceOptionsJson, "surface options",
        (item): item is string => typeof item === "string"),
      imageCode: row.imageCode,
      imageSrc: row.imageCode && PRODUCT_REFERENCE_IMAGE_FILES[row.imageCode]
        ? `/product-images/${PRODUCT_REFERENCE_IMAGE_FILES[row.imageCode]}` : null,
      sourceWorksheet: row.sourceWorksheet,
      sourceRow: row.sourceRow,
      costingProfiles: row.costingMappings.map((mapping) => ({
        profileCode: mapping.productCostingProfile.profileCode,
        profileVersion: mapping.effectiveVersion,
        finishingOption: mapping.finishingOption as "UNFINISHED" | "FINISHED",
        mappedLengthMm: mapping.mappedLengthMm,
        lengthMatchPolicy: mapping.lengthMatchPolicy as "EXACT" | "APPROVED_LENGTH_INDEPENDENT",
      })),
    };
  });
}
