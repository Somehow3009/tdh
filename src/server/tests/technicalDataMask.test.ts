import assert from "node:assert/strict";
import test from "node:test";
import { salesDataMask, technicalDataMask } from "../middleware/auth";

test("sales masking strips direct and derived financial fields recursively but preserves customer prices", () => {
  const response = salesDataMask({
    proposedPriceVnd: 1_000_000,
    baseTargetPriceVnd: 1_000_000,
    salesMultiplier: 0.97,
    raw_wood_cost: 100_000,
    direct_labor: 7_500,
    overhead: 3_500,
    cogs: 650_000,
    factory_cost: 650_000,
    gross_margin: 35,
    ebit: 18,
    nested: { directMaterialCostVnd: 540_000, unitCostVnd: 20_000, discountPercent: 3 },
    items: [{ quotedUnitPrice: 970_000, totalCost: 540_000 }],
  }, "SALES_STAFF");

  assert.deepEqual(response, {
    proposedPriceVnd: 1_000_000,
    baseTargetPriceVnd: 1_000_000,
    salesMultiplier: 0.97,
    nested: { discountPercent: 3 },
    items: [{ quotedUnitPrice: 970_000 }],
  });

  test("all Sales management roles receive the same factory-cost masking", () => {
    for (const role of ["SALES_TEAM_LEAD", "SALES_DIRECTOR"] as const) {
      const response = salesDataMask({
        customerPrice: 1_000_000,
        calculatedFactoryCost: 540_000,
        grossMarginPercent: 35,
      }, role);
      assert.deepEqual(response, { customerPrice: 1_000_000 });
    }
  });
});

test("technical masking retains production measurements and strips financial fields recursively", () => {
  const response = technicalDataMask({
    proposedPriceVnd: 1_000_000,
    calculatedFactoryCost: 540_000,
    costBreakdown: { totalFactoryCostVnd: 540_000, grossMarginPercent: 46 },
    bomItems: [{ thicknessMm: 12, widthMm: 100, lengthMm: 1200, netVolumeM3: 0.18, grossVolumeM3: 0.576,
      yieldFactor: 3.2, glueNormKgM2: 0.33, unitCostVnd: 200_000, totalCostVnd: 250_000 }],
  }, "TECH_MANAGER");

  assert.deepEqual(response, {
    bomItems: [{ thicknessMm: 12, widthMm: 100, lengthMm: 1200, netVolumeM3: 0.18, grossVolumeM3: 0.576,
      yieldFactor: 3.2, glueNormKgM2: 0.33 }],
  });
});
