import assert from "node:assert/strict";
import test from "node:test";
import { calculateFactoryCost, calculateProposedPrice } from "../services/costingEngine";

function assertFlooringBenchmark(name: string, directMaterialVnd: number, expectedBasePriceVnd: number, expectedFactoryCostVnd: number) {
  const costs = calculateFactoryCost({
    woodComponents: [{ thicknessM: 0.001, yieldFactor: 1, pricePerM3: 0 }],
    additionalDirectCostPerSqm: directMaterialVnd,
    glueNormKgPerSqm: 0,
    gluePricePerKg: 0,
  });
  assert.equal(costs.directCostPerSqm, directMaterialVnd, `${name}: direct materials`);
  assert.equal(calculateProposedPrice(directMaterialVnd), expectedBasePriceVnd, `${name}: 54% material anchor`);
  assert.equal(costs.factoryCostPerSqm, expectedFactoryCostVnd, `${name}: direct materials + labor + overhead`);
}

test("TC-001 Oak 2-Layer: anchor direct material cost at 54% of base target price", () => {
  const costs = calculateFactoryCost({
    woodComponents: [{ thicknessM: 0.003, yieldFactor: 3.2, pricePerM3: 32_950_000 }],
    additionalWoodCostPerSqm: 310_318,
    glueNormKgPerSqm: 0.33,
    gluePricePerKg: 32_300,
  });
  assert.equal(costs.directCostPerSqm, 637_297);
  assert.equal(calculateProposedPrice(costs.directCostPerSqm), 1_180_000);
  assert.equal(costs.laborCostPerSqm, 88_513);
  assert.equal(costs.overheadCostPerSqm, 41_306);
  assert.equal(costs.factoryCostPerSqm, 767_117);
});

test("TC-002 Ash 2-Layer: apply the shared 54% / 7.5% / 3.5% costing rule", () => {
  assertFlooringBenchmark("TC-002", 565_765, 1_050_000, 681_013);
});

test("TC-003 Ash 3-Layer: apply the shared 54% / 7.5% / 3.5% costing rule", () => {
  assertFlooringBenchmark("TC-003", 682_000, 1_265_000, 820_926);
});

test("TC-004 Solid Ash Thermo D: apply the shared 54% / 7.5% / 3.5% costing rule", () => {
  assertFlooringBenchmark("TC-004", 689_200, 1_275_000, 829_593);
});

test("TC-005 Decking + VTP1: include the selected VTP SKU in direct materials before applying 54%", () => {
  const exchangeRate = 26_100;
  const exwCost = 45 * exchangeRate;
  const vtp1Cost = 97_900;
  const directMaterialVnd = exwCost + vtp1Cost;
  assert.equal(exwCost, 1_174_500);
  assert.equal(directMaterialVnd, 1_272_400);
  assert.equal(calculateProposedPrice(directMaterialVnd), 2_355_000);
});
