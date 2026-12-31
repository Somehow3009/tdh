import assert from "node:assert/strict";
import test from "node:test";
import {
  productSpecificationPriceMappings,
  resolveExactSpecificationProfile,
  type CostingProfileMappingSource,
} from "../services/productSpecificationMapping";
import type { TdswProductSpecification } from "../../shared/tdswProductSpecifications";

function specification(overrides: Partial<TdswProductSpecification> = {}): TdswProductSpecification {
  return {
    productCode: "INT_04.4",
    productName: "Engineer Oak",
    productCategory: "INDOOR_FLOORING",
    thicknessMm: 18,
    finishedWidthMm: 115,
    overallWidthMm: 120,
    lengthSpecification: "1.5",
    woodMaterial: "Oak",
    finishLayer: "Finished",
    treatment: "",
    surfaceOptions: [],
    imageCode: null,
    imageSrc: null,
    sourceWorksheet: "TDSW - INTERIOR (new)",
    sourceRow: 15,
    ...overrides,
  };
}

function profile(overrides: Partial<CostingProfileMappingSource> = {}): CostingProfileMappingSource {
  return {
    id: 1n,
    profileCode: "WB-EXACT",
    profileVersion: "workbook_3012",
    productCategory: "INDOOR_FLOORING",
    finishType: "FINISHED",
    thicknessMm: 18,
    widthMm: 115,
    lengthMm: 1500,
    unit: "M2",
    status: "ACTIVE",
    isActive: true,
    baselineUnitPriceVnd: 1_738_000,
    baselineUnitPriceUsd: null,
    baselineCostVnd: 1_200_000,
    baselineCostUsd: null,
    sourceExchangeRate: null,
    bomJson: JSON.stringify({ catalogProductCode: "INT_04.4" }),
    ...overrides,
  };
}

test("maps INT_04.4 to its exact finished SQL costing profile", () => {
  const exactProfile = profile();
  const mappings = productSpecificationPriceMappings([specification()], [exactProfile]);

  assert.equal(mappings.length, 1);
  assert.equal(mappings[0].profileCode, "WB-EXACT");
  assert.equal(mappings[0].mappedLengthMm, 1500);
  assert.equal(mappings[0].finishingOption, "FINISHED");
  assert.equal(mappings[0].effectiveVersion, "workbook_3012");

  assert.deepEqual(resolveExactSpecificationProfile([{
    ...mappings[0],
    productCostingProfile: exactProfile,
  }], { mappedLengthMm: 1500, finishingOption: "FINISHED" }), {
    status: "MATCHED",
    profile: exactProfile,
  });
});

test("does not map a profile through its WB code when the embedded product code differs", () => {
  const mappings = productSpecificationPriceMappings([specification()], [
    profile({ bomJson: JSON.stringify({ catalogProductCode: "INT_05.4" }) }),
  ]);
  assert.deepEqual(mappings, []);
});

test("maps only the explicitly approved OUT_01.1 lengths for a length-independent profile", () => {
  const outdoorSpec = specification({
    productCode: "OUT_01.1",
    productName: "Outdoor wall",
    productCategory: "OUTDOOR_WALL",
    thicknessMm: 9,
    finishedWidthMm: 92,
    overallWidthMm: 97,
    lengthSpecification: "2.0 - 6.0 (bước nhảy 1.0 m)",
    sourceWorksheet: "TDSW - OUTDOOR",
  });
  const outdoorProfile = profile({
    id: 2n,
    profileCode: "WB-OUT",
    productCategory: "OUTDOOR_WALL",
    thicknessMm: 9,
    widthMm: 92,
    lengthMm: null,
    finishType: "NONE",
    unit: "M2",
    bomJson: JSON.stringify({ catalogProductCode: "OUT_01.1" }),
  });
  const mappings = productSpecificationPriceMappings([outdoorSpec], [outdoorProfile]);

  assert.deepEqual(mappings.map(({ mappedLengthMm, lengthMatchPolicy }) => [mappedLengthMm, lengthMatchPolicy]), [
    [2000, "APPROVED_LENGTH_INDEPENDENT"],
    [3000, "APPROVED_LENGTH_INDEPENDENT"],
    [4000, "APPROVED_LENGTH_INDEPENDENT"],
    [5000, "APPROVED_LENGTH_INDEPENDENT"],
    [6000, "APPROVED_LENGTH_INDEPENDENT"],
  ]);
});

test("returns UNCONFIGURED and AMBIGUOUS_PROFILE instead of using a near match", () => {
  const exactProfile = profile();
  const unmatchedProfile = profile({ id: 3n, lengthMm: 1200 });
  assert.deepEqual(resolveExactSpecificationProfile([], {
    mappedLengthMm: 1500,
    finishingOption: "FINISHED",
  }), { status: "UNCONFIGURED" });

  const mapping = {
    productCostingProfileId: 1n,
    mappedLengthMm: 1500,
    finishingOption: "FINISHED" as const,
    effectiveVersion: "workbook_3012",
    productCostingProfile: exactProfile,
  };
  assert.deepEqual(resolveExactSpecificationProfile([
    mapping,
    { ...mapping, productCostingProfileId: 3n, productCostingProfile: unmatchedProfile },
  ], { mappedLengthMm: 1500, finishingOption: "FINISHED" }), {
    status: "AMBIGUOUS_PROFILE",
  });
  assert.deepEqual(resolveExactSpecificationProfile([{
    ...mapping,
    productCostingProfile: { ...exactProfile, status: "DRAFT" },
  }], { mappedLengthMm: 1500, finishingOption: "FINISHED" }), {
    status: "UNCONFIGURED",
  });
});
