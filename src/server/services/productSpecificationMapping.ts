import {
  confirmedTdswLengthRange,
  normalizeTdswSourceLabel,
  tdswSpecificationLengthChoices,
  type TdswProductSpecification,
} from "../../shared/tdswProductSpecifications";

export type CostingProfileMappingSource = {
  id: bigint | string;
  profileCode: string;
  profileVersion: string;
  productCategory: string;
  finishType: string | null;
  thicknessMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
  unit: string | null;
  status: string;
  isActive: boolean;
  baselineUnitPriceVnd: number | null;
  baselineUnitPriceUsd: number | null;
  baselineCostVnd: number | null;
  baselineCostUsd: number | null;
  sourceExchangeRate: number | null;
  bomJson: string;
};

export type ProductSpecificationPriceMapping = {
  productCode: string;
  sourceWorksheet: string;
  sourceRow: number;
  productCostingProfileId: bigint | string;
  profileCode: string;
  effectiveVersion: string;
  mappedLengthMm: number;
  finishingOption: "UNFINISHED" | "FINISHED";
  lengthMatchPolicy: "EXACT" | "APPROVED_LENGTH_INDEPENDENT";
};

export function productSpecificationPriceMappings(
  specifications: readonly TdswProductSpecification[],
  profiles: readonly CostingProfileMappingSource[],
): ProductSpecificationPriceMapping[] {
  const mappings: ProductSpecificationPriceMapping[] = [];

  for (const specification of specifications) {
    if (specification.thicknessMm === null || specification.finishedWidthMm === null) continue;
    const lengthOptions = tdswSpecificationLengthChoices(specification);
    if (lengthOptions.length === 0) continue;
    const hasConfirmedLengthIndependentPolicy = confirmedTdswLengthRange(
      specification.productCode,
      specification.productCategory,
    ) !== ""
      && normalizeTdswSourceLabel(specification.lengthSpecification)
        === normalizeTdswSourceLabel(confirmedTdswLengthRange(specification.productCode, specification.productCategory));

    for (const profile of profiles) {
      if (profile.status !== "ACTIVE" || !profile.isActive
        || profile.productCategory !== specification.productCategory
        || profile.thicknessMm !== specification.thicknessMm
        || profile.widthMm !== specification.finishedWidthMm) continue;

      let catalogProductCode: unknown;
      try {
        catalogProductCode = (JSON.parse(profile.bomJson) as { catalogProductCode?: unknown }).catalogProductCode;
      } catch {
        throw new Error(`Active costing profile ${profile.profileCode}@${profile.profileVersion} has invalid BOM JSON`);
      }
      if (typeof catalogProductCode !== "string"
        || catalogProductCode.trim().toLocaleUpperCase("en-US") !== specification.productCode.toLocaleUpperCase("en-US")) continue;

      const finishingOption = profile.finishType === "FINISHED"
        ? "FINISHED"
        : profile.finishType === "NONE" ? "UNFINISHED" : null;
      if (!finishingOption) continue;

      const hasUsablePrice = profile.baselineUnitPriceVnd !== null && profile.baselineUnitPriceVnd > 0;
      const hasUsableCost = profile.baselineCostVnd !== null && profile.baselineCostVnd > 0;
      if (!profile.unit?.trim() || !hasUsablePrice || !hasUsableCost) continue;

      const lengthMatchPolicy = profile.lengthMm === null && hasConfirmedLengthIndependentPolicy
        ? "APPROVED_LENGTH_INDEPENDENT"
        : "EXACT";
      if (profile.lengthMm === null && lengthMatchPolicy !== "APPROVED_LENGTH_INDEPENDENT") continue;
      const matchingLengths = profile.lengthMm === null
        ? lengthOptions
        : lengthOptions.filter((lengthMm) => lengthMm === profile.lengthMm);

      for (const mappedLengthMm of matchingLengths) {
        mappings.push({
          productCode: specification.productCode,
          sourceWorksheet: specification.sourceWorksheet,
          sourceRow: specification.sourceRow,
          productCostingProfileId: profile.id,
          profileCode: profile.profileCode,
          effectiveVersion: profile.profileVersion,
          mappedLengthMm,
          finishingOption,
          lengthMatchPolicy,
        });
      }
    }
  }

  return mappings;
}

export type ExactProfileMapping = {
  productCostingProfileId: bigint | string;
  mappedLengthMm: number;
  finishingOption: "UNFINISHED" | "FINISHED";
  effectiveVersion: string;
  productCostingProfile: CostingProfileMappingSource;
};

export function resolveExactSpecificationProfile(
  mappings: readonly ExactProfileMapping[],
  selection: {
    mappedLengthMm: number;
    finishingOption: "UNFINISHED" | "FINISHED";
    profileVersion?: string;
  },
): { status: "MATCHED"; profile: CostingProfileMappingSource }
  | { status: "UNCONFIGURED" }
  | { status: "AMBIGUOUS_PROFILE" } {
  const matches = mappings.filter((mapping) =>
    mapping.mappedLengthMm === selection.mappedLengthMm
    && mapping.finishingOption === selection.finishingOption
    && (!selection.profileVersion || mapping.effectiveVersion === selection.profileVersion)
    && mapping.effectiveVersion === mapping.productCostingProfile.profileVersion
    && mapping.productCostingProfile.status === "ACTIVE"
    && mapping.productCostingProfile.isActive);
  const distinct = new Map(matches.map((mapping) => [
    String(mapping.productCostingProfileId),
    mapping.productCostingProfile,
  ]));
  if (distinct.size === 0) return { status: "UNCONFIGURED" };
  if (distinct.size > 1) return { status: "AMBIGUOUS_PROFILE" };
  return { status: "MATCHED", profile: [...distinct.values()][0] };
}
