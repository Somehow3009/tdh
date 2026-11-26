import assert from "node:assert/strict";
import test from "node:test";
import { TDSW_RUNTIME_CATEGORY_LABELS, TDSW_RUNTIME_WORKBOOKS } from "../../shared/tdswCatalog";
import { assessProductFeasibility, type FeasibilityProfile } from "../services/feasibilityEngine";

const configured = (overrides: Partial<FeasibilityProfile> = {}): FeasibilityProfile => ({
  profileCode: "FLOOR-12-100-1200",
  productCategory: "INDOOR_FLOORING",
  productName: "Sàn 2 lớp Ash",
  structureType: "2_LAYER",
  woodSpecies: "ASH",
  finishType: "FINISHED",
  thicknessMm: 12,
  widthMm: 100,
  lengthMm: 1200,
  unit: "M2",
  status: "ACTIVE",
  isActive: true,
  baselineUnitPriceVnd: 1_000_000,
  baselineCostVnd: 540_000,
  ...overrides,
});

test("runtime catalogue includes configured workbook families for GLT and CLT", () => {
  assert.ok(TDSW_RUNTIME_WORKBOOKS.includes("GLT.xlsx"));
  assert.ok(TDSW_RUNTIME_WORKBOOKS.includes("CLT - Go Spruce.xlsx"));
  assert.equal(TDSW_RUNTIME_CATEGORY_LABELS.GLT, "Dầm gỗ ghép GLT");
  assert.equal(TDSW_RUNTIME_CATEGORY_LABELS.CLT, "Tấm gỗ khối CLT");
});

test("classifies an exact configured profile as in-spec", () => {
  const result = assessProductFeasibility({
    productCategory: "INDOOR_FLOORING",
    dimensions: { thicknessMm: 12, widthMm: 100, lengthMm: 1200 },
    woodSpecies: "ASH",
    structureType: "2_LAYER",
    finishType: "UNFINISHED",
    profiles: [configured({ finishType: "NONE" })],
  });
  assert.equal(result.status, "IN_SPEC");
  assert.equal(result.isWithinFactoryLimits, true);
  assert.equal(result.requiresTechnicalReview, false);
  assert.deepEqual(result.alternatives, []);
});

test("out-of-spec dimensions return standard, engineered and custom alternatives", () => {
  const profiles = [
    configured(),
    configured({
      profileCode: "FLOOR-H3-ENGINEERED",
      productName: "Ash veneer on Thermo H3 plywood",
      coreMaterial: "Plywood core H3",
      structureType: "PLYWOOD",
      thicknessMm: 15,
      widthMm: 120,
      lengthMm: 1500,
    }),
  ];
  const result = assessProductFeasibility({
    productCategory: "INDOOR_FLOORING",
    dimensions: { thicknessMm: 30, widthMm: 200, lengthMm: 2400 },
    woodSpecies: "ASH",
    structureType: "2_LAYER",
    finishType: "FINISHED",
    profiles,
  });
  assert.equal(result.status, "OUT_OF_SPEC");
  assert.equal(result.isWithinFactoryLimits, false);
  assert.deepEqual(result.alternatives.map((item) => item.code), ["A", "B", "C"]);
  assert.equal(result.alternatives[0].profileCode, "FLOOR-12-100-1200");
  assert.equal(result.alternatives[0].isPriceable, true);
  assert.equal(result.alternatives[1].profileCode, "FLOOR-H3-ENGINEERED");
  assert.equal(result.alternatives[1].isPriceable, true);
  assert.equal(result.alternatives[2].isPriceable, false);
  assert.equal(result.alternatives[2].status, "TECHNICAL_REVIEW");
});

test("engineered alternative never claims a price without configured source cost and price", () => {
  const result = assessProductFeasibility({
    productCategory: "INDOOR_FLOORING",
    dimensions: { thicknessMm: 30, widthMm: 200, lengthMm: 2400 },
    profiles: [configured({
      profileCode: "DRAFT-H3",
      productName: "Thermo veneer on H3 plywood",
      coreMaterial: "Plywood H3",
      baselineUnitPriceVnd: null,
      baselineCostVnd: null,
      status: "DRAFT",
      isActive: false,
    })],
  });
  assert.equal(result.alternatives.length, 3);
  assert.equal(result.alternatives[1].status, "NEEDS_CONFIGURATION");
  assert.equal(result.alternatives[1].isPriceable, false);
  assert.equal(result.alternatives[2].status, "TECHNICAL_REVIEW");
});
