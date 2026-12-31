import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateFactoryCost,
  calculateProposedPrice,
  calculateQuotationCosting,
  convertPricePerPlywoodSheetToSqm,
  calculateSlaDeadline,
  calculateSlaStatus,
  calculateTotalOrderValue,
  resolveConfigToCostComponents,
  buildCostBreakdown,
  resolveRfqApprovalStatus,
  explainRfqApproval,
  resolveInitialRfqStage,
  assessCostPriceRatio,
  buildManufacturingProcessSteps,
  applyFinishingOption,
  calculateMultiItemTotals,
  resolveSalesPriceApprovalStatus,
} from "../services/costingEngine";
import { calculateProductMetrics, createProductDimensionBomItem, deriveDimensionGuardrails, isWithinDimensionGuardrails } from "../services/productDimensions";

test("calculates plank area, rounded-up board count and finished wood volume", () => {
  const dimensions = { thicknessMm: 13, widthMm: 100, lengthMm: 600 };
  assert.deepEqual(calculateProductMetrics(dimensions, 150), {
    areaPerBoardSqm: 0.06,
    boardCount: 2500,
    netVolumeM3: 1.95,
  });
  assert.equal(createProductDimensionBomItem(dimensions, 150).quantityPerSqm, 2500 / 150);
  assert.throws(() => calculateProductMetrics({ ...dimensions, widthMm: 0 }, 150), RangeError);
});

test("derives custom dimension guardrails and observed workbook steps", () => {
  const guardrails = deriveDimensionGuardrails([
    { thicknessMm: 12, widthMm: 90, lengthMm: 1200 },
    { thicknessMm: 15, widthMm: 120, lengthMm: 1200 },
    { thicknessMm: 15, widthMm: 150, lengthMm: 1800 },
  ]);
  assert.deepEqual(guardrails, {
    thicknessMm: { min: 12, max: 15, values: [12, 15], steps: [3] },
    widthMm: { min: 90, max: 150, values: [90, 120, 150], steps: [30] },
    lengthMm: { min: 1200, max: 1800, values: [1200, 1800], steps: [600] },
  });
  assert.equal(isWithinDimensionGuardrails({ thicknessMm: 13, widthMm: 100, lengthMm: 1500 }, guardrails), true);
  assert.equal(isWithinDimensionGuardrails({ thicknessMm: 16, widthMm: 100, lengthMm: 1500 }, guardrails), false);
});

test("calculates factory cost with the configured 54% material anchor", () => {
  const result = calculateFactoryCost({
    woodComponents: [{ thicknessM: 0.003, yieldFactor: 3.2, pricePerM3: 32_950_000 }],
    additionalWoodCostPerSqm: 310_318,
    glueNormKgPerSqm: 0.33,
    gluePricePerKg: 32_300,
  });
  assert.equal(result.directCostPerSqm, 637_297);
  // The agreed financial anchor is direct materials = 54% of base target price.
  // Labor and overhead are separate shares of that price, so factory COGS = 65%.
  assert.equal(result.laborCostPerSqm, 88_513);
  assert.equal(result.overheadCostPerSqm, 41_306);
  assert.equal(result.factoryCostPerSqm, 767_117);
});

test("canonical costing anchors direct materials at 54% and gross margin at 35%", () => {
  const result = calculateQuotationCosting({ directMaterialCostVnd: 540_000, salesMultiplier: 1, quantity: 100 });
  assert.equal(result.baseTargetPriceVnd, 1_000_000);
  assert.equal(result.directLaborCostVnd, 75_000);
  assert.equal(result.factoryOverheadCostVnd, 35_000);
  assert.equal(result.totalFactoryCostVnd, 650_000);
  assert.equal(result.baselineCostPriceRatio, 0.54);
  assert.equal(result.grossMarginPercent, 35);
  assert.equal(result.totalOrderValueVnd, 100_000_000);

  const discounted = calculateQuotationCosting({ directMaterialCostVnd: 540_000, salesMultiplier: 0.97 });
  assert.equal(discounted.baseTargetPriceVnd, 1_000_000);
  assert.equal(discounted.proposedPriceVnd, 970_000);
});

test("applies ratio, multiplier and nearest 5,000 VND rounding", () => {
  assert.equal(calculateProposedPrice(707_399.67), 1_310_000);
  assert.equal(calculateProposedPrice(541_350), 1_005_000);
  assert.equal(calculateProposedPrice(709_000, 0.54, 0.95), 1_245_000);
});

test("supports multi-item totals, VAT options, and approval thresholds before VAT", () => {
  const items = [
    { id: "a", productFamily: "INDOOR_FLOORING", productSpec: "12x100x1200", finishingOption: "FINISHED" as const,
      quantity: 150, quantityUnit: "m²", multiplier: 0.97, baseUnitPrice: 1_620_000, quotedUnitPrice: 1_571_400,
      baselineCostPriceRatio: 0.54, subtotalAmountVnd: 235_710_000 },
    { id: "b", productFamily: "GLT", productSpec: "GL8", finishingOption: "FINISHED_WITH_ACCESSORIES" as const,
      quantity: 10, quantityUnit: "m³", multiplier: 1.05, baseUnitPrice: 10_000_000, quotedUnitPrice: 10_500_000,
      baselineCostPriceRatio: 0.53, subtotalAmountVnd: 105_000_000 },
  ];
  assert.deepEqual(calculateMultiItemTotals(items, 0.08), {
    listSubtotalVnd: 343_000_000, lineDiscountedSubtotalVnd: 340_710_000,
    orderDiscountPercent: 0, orderDiscountAmountVnd: 0,
    subtotalVnd: 340_710_000, vatRate: 0.08, vatVnd: 27_256_800, grandTotalVnd: 367_966_800,
    effectiveSalesMultiplier: 340_710_000 / 343_000_000,
    approvalStatus: "PENDING_EXEC",
  });
  assert.equal(calculateMultiItemTotals([{ ...items[0], multiplier: 0.94, lineDiscountPercent: 6,
    quotedUnitPrice: 1_522_800, subtotalAmountVnd: 228_420_000 }], 0.1).approvalStatus, "PENDING_EXEC");
  assert.equal(calculateMultiItemTotals([{ ...items[0], subtotalAmountVnd: 500_000_000 }], 0.1).approvalStatus, "AUTO_APPROVED");
  for (const vatRate of [0.08, 0.1]) {
    assert.equal(calculateMultiItemTotals([{ ...items[0], multiplier: 1, subtotalAmountVnd: 499_995_000 }], vatRate).approvalStatus, "AUTO_APPROVED");
    assert.equal(calculateMultiItemTotals([{ ...items[0], multiplier: 1, subtotalAmountVnd: 500_000_000 }], vatRate).approvalStatus, "AUTO_APPROVED");
  }
  assert.equal(calculateMultiItemTotals([{ ...items[0], multiplier: 1, subtotalAmountVnd: 455_000_000 }], 0.1).approvalStatus, "AUTO_APPROVED");
  const offsetLineDiscount = calculateMultiItemTotals([{ ...items[0], multiplier: 0.9, lineDiscountPercent: 10,
    quotedUnitPrice: 1_458_000, subtotalAmountVnd: 218_700_000 }], 0.1, undefined, -12);
  assert.ok(offsetLineDiscount.effectiveSalesMultiplier > 1);
  assert.equal(offsetLineDiscount.approvalStatus, "PENDING_SALES_MGR");
  assert.equal(calculateMultiItemTotals([{ ...items[0], baselineCostPriceRatio: 0.541 }], 0.1).approvalStatus, "PENDING_EXEC");
  assert.throws(() => calculateMultiItemTotals(items, 0.09), RangeError);
});

test("routes sales price by the base/plus-five-percent matrix", () => {
  assert.equal(resolveSalesPriceApprovalStatus(1_000, 1_050), "AUTO_APPROVED");
  assert.equal(resolveSalesPriceApprovalStatus(1_000, 1_049), "PENDING_SALES_MGR");
  assert.equal(resolveSalesPriceApprovalStatus(1_000, 1_000), "PENDING_SALES_MGR");
  assert.equal(resolveSalesPriceApprovalStatus(1_000, 999), "PENDING_EXEC");
});

test("applies line discount before order discount, then calculates VAT including zero VAT", () => {
  const item = { id: "a", productFamily: "INDOOR_FLOORING", productSpec: "12x100x1200",
    finishingOption: "FINISHED" as const, quantity: 150, quantityUnit: "m²", multiplier: 0.9,
    lineDiscountPercent: 10, baseUnitPrice: 1_620_000, quotedUnitPrice: 1_458_000,
    baselineCostPriceRatio: 0.54, subtotalAmountVnd: 218_700_000 };
  const totals = calculateMultiItemTotals([item], 0, undefined, 5);
  assert.equal(totals.listSubtotalVnd, 243_000_000);
  assert.equal(totals.lineDiscountedSubtotalVnd, 218_700_000);
  assert.equal(totals.orderDiscountAmountVnd, 10_935_000);
  assert.equal(totals.subtotalVnd, 207_765_000);
  assert.equal(totals.vatRate, 0);
  assert.equal(totals.vatVnd, 0);
  assert.equal(totals.grandTotalVnd, 207_765_000);
  assert.equal(totals.effectiveSalesMultiplier, 0.855);
  assert.equal(totals.approvalStatus, "PENDING_EXEC");
});

test("applies the order factor to estimated fees and includes them in approval value", () => {
  const item = { id: "fee", productFamily: "INDOOR_FLOORING", productSpec: "13x100x1200",
    finishingOption: "FINISHED" as const, quantity: 1, quantityUnit: "m²", multiplier: 1,
    lineDiscountPercent: 0, baseUnitPrice: 900_000, quotedUnitPrice: 900_000,
    baselineCostPriceRatio: 0.54, subtotalAmountVnd: 900_000 };
  const discounted = calculateMultiItemTotals([item], 0.08, undefined, 4, 100_000);
  assert.equal(discounted.orderDiscountAmountVnd, 40_000);
  assert.equal(discounted.subtotalVnd, 960_000);
  assert.equal(discounted.vatVnd, 76_800);
  assert.equal(discounted.grandTotalVnd, 1_036_800);
  assert.equal(discounted.effectiveSalesMultiplier, 0.96);
  assert.equal(discounted.approvalStatus, "AUTO_APPROVED");

  const threshold = calculateMultiItemTotals([{
    ...item, baseUnitPrice: 499_900_000, quotedUnitPrice: 499_900_000, subtotalAmountVnd: 499_900_000,
  }], 0, undefined, 0, 100_000);
  assert.equal(threshold.subtotalVnd, 500_000_000);
  assert.equal(threshold.approvalStatus, "PENDING_SALES_MGR");
});

test("supports mixed item price factors and both directions of order-level adjustment", () => {
  const items = [
    { id: "below", productFamily: "INDOOR_FLOORING", productSpec: "12x100x1200",
      finishingOption: "FINISHED" as const, quantity: 1, quantityUnit: "m²", multiplier: 0.9,
      lineDiscountPercent: 10, baseUnitPrice: 1_000, quotedUnitPrice: 900,
      baselineCostPriceRatio: 0.54, subtotalAmountVnd: 900 },
    { id: "above", productFamily: "INDOOR_FLOORING", productSpec: "12x100x1200",
      finishingOption: "FINISHED" as const, quantity: 1, quantityUnit: "m²", multiplier: 1.1,
      lineDiscountPercent: -10, baseUnitPrice: 1_000, quotedUnitPrice: 1_100,
      baselineCostPriceRatio: 0.54, subtotalAmountVnd: 1_100 },
  ];
  const aboveBase = calculateMultiItemTotals(items, 0, undefined, -10);
  assert.equal(aboveBase.lineDiscountedSubtotalVnd, 2_000);
  assert.equal(aboveBase.orderDiscountAmountVnd, -200);
  assert.equal(aboveBase.subtotalVnd, 2_200);
  assert.equal(aboveBase.effectiveSalesMultiplier, 1.1);

  const belowBase = calculateMultiItemTotals(items, 0, undefined, 10);
  assert.equal(belowBase.orderDiscountAmountVnd, 200);
  assert.equal(belowBase.subtotalVnd, 1_800);
  assert.equal(belowBase.effectiveSalesMultiplier, 0.9);
  assert.equal(belowBase.approvalStatus, "PENDING_EXEC");
});

test("unfinished finishing removes paint and applies its labor share of base target price", () => {
  const base = { woodComponents: [{ thicknessM: 0.01, yieldFactor: 1, pricePerM3: 1_000_000 }], glueNormKgPerSqm: 0, gluePricePerKg: 0, paintCostPerSqm: 50_000 };
  const unfinished = calculateFactoryCost(applyFinishingOption(base, "UNFINISHED"));
  const finished = calculateFactoryCost(applyFinishingOption(base, "FINISHED"));
  assert.equal(unfinished.paintCostPerSqm, 0);
  assert.equal(unfinished.laborCostPerSqm, 1_111);
  assert.equal(finished.paintCostPerSqm, 50_000);
  assert.equal(finished.laborCostPerSqm, 8_333);
});

test("keeps approval anchored to direct materials before customer-price rounding", () => {
  const costing = calculateQuotationCosting({ directMaterialCostVnd: 449_280, costPriceRatio: 0.54 });
  assert.equal(costing.baselineCostPriceRatio, 0.54);
  assert.equal(resolveRfqApprovalStatus(1_000, 1_050), "AUTO_APPROVED");
  assert.equal(resolveRfqApprovalStatus(1_000, 1_049), "PENDING_SALES_MGR");
  assert.equal(resolveRfqApprovalStatus(1_000, 999), "PENDING_EXEC");
});

test("calculates total order value from rounded unit price", () => {
  assert.equal(calculateTotalOrderValue(1_315_000, 150), 197_250_000);
});

test("routes approval requests directly to their approver when BOM recalculation is not required", () => {
  assert.equal(resolveInitialRfqStage("PENDING_EXEC", false), "EXECUTIVE");
  assert.equal(resolveInitialRfqStage("PENDING_EXEC", true), "TECHNICAL");
  assert.equal(resolveInitialRfqStage("PENDING_SALES_MGR", false), "SALES");
  assert.equal(resolveInitialRfqStage("PENDING_SALES_MGR", true), "TECHNICAL");
  assert.equal(resolveInitialRfqStage("AUTO_APPROVED", false), "TECHNICAL");
  assert.equal(resolveRfqApprovalStatus(1_000, 1_049), "PENDING_SALES_MGR");
  assert.equal(resolveRfqApprovalStatus(1_000, 999), "PENDING_EXEC");
  assert.equal(resolveRfqApprovalStatus(1_000, 1_050), "AUTO_APPROVED");
});

test("rejects invalid costing inputs", () => {
  assert.throws(() => calculateProposedPrice(Number.NaN), RangeError);
  assert.throws(() => calculateProposedPrice(100_000, 0.54, 0), RangeError);
});

test("uses requested SLA deadline, otherwise adds 48 elapsed hours", () => {
  const created = new Date("2026-01-01T00:00:00Z");
  assert.equal(calculateSlaDeadline(created).toISOString(), "2026-01-03T00:00:00.000Z");
  assert.equal(calculateSlaDeadline(created, "2026-01-05T00:00:00Z").toISOString(), "2026-01-05T00:00:00.000Z");
  assert.equal(calculateSlaDeadline(created, "2026-01-05T07:00:00").toISOString(), "2026-01-05T00:00:00.000Z");
  assert.equal(calculateSlaDeadline(created, "2026-01-05").toISOString(), "2026-01-04T17:00:00.000Z");
});

test("classifies SLA status at every defined boundary", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  assert.equal(calculateSlaStatus(new Date(now.getTime() + 25 * 3600_000), now), "GREEN");
  assert.equal(calculateSlaStatus(new Date(now.getTime() + 24 * 3600_000), now), "YELLOW");
  assert.equal(calculateSlaStatus(new Date(now.getTime() + 12 * 3600_000), now), "YELLOW");
  assert.equal(calculateSlaStatus(now, now), "RED");
  assert.equal(calculateSlaStatus(new Date(now.getTime() - 1), now), "RED");
});

test("resolves configured catalog selections into priced cost components", () => {
  const result = resolveConfigToCostComponents({
    structureType: "2_LAYER",
    woodFaceType: "ASH",
    subFramePackage: "VTP1",
    prices: [
      { materialCode: "201-0000013", unit: "m3", unitPriceVnd: 19_898_025 },
      { materialCode: "205-0000042", unit: "sheet", unitPriceVnd: 325_000 },
      { materialCode: "222-0000010", unit: "kg", unitPriceVnd: 32_300 },
      { materialCode: "VTP1", unit: "m2", unitPriceVnd: 97_900 },
    ],
    norms: [
      { structureType: "2_LAYER", woodYieldFactor: 3.2, glueNormKgSqm: 0.33 },
      { structureType: "PLYWOOD", woodYieldFactor: 1.03, glueNormKgSqm: 0.33 },
    ],
  });
  assert.equal(result.isCalculated, true);
  if (!result.isCalculated) return;
  const costs = calculateFactoryCost(result.specInput);
  assert.equal(result.specInput.woodComponents.length, 1);
  assert.equal(result.specInput.additionalWoodCostPerSqm, 1.1 * 1.03 * 127_931);
  assert.ok(Math.abs(result.specInput.additionalWoodCostPerSqm! - 144_945.823) < 1e-8);
  assert.equal(result.specInput.paintCostPerSqm, 50_000);
  assert.equal(result.specInput.vtpCostPerSqm, 97_900);
  assert.ok(costs.factoryCostPerSqm > costs.directCostPerSqm);
  assert.deepEqual(result.bomComponents.map((item) => item.costCategory), ["WOOD_FACE", "PLYWOOD", "GLUE", "PAINT", "PACKAGING"]);
  assert.ok(Math.abs(result.bomComponents.reduce((total, item) => total + item.totalCostVnd, 0) - costs.directCostPerSqm) < 1e-8);
  assert.ok(Math.abs(result.bomComponents[0].grossVolumeM3! - 0.0096) < 1e-12);
  assert.ok(Math.abs(result.bomComponents[1].netVolumeM3! - 0.011) < 1e-12);
  assert.equal(result.bomComponents[1].quantityPerSqm, 1.1);
});

test("accepts workbook unit labels and case differences for the live material catalog", () => {
  const result = resolveConfigToCostComponents({
    structureType: "2_LAYER", woodFaceType: "ASH", subFramePackage: "VTP1",
    prices: [
      { materialCode: "201-0000013", unit: "M3", unitPriceVnd: 19_898_025 },
      { materialCode: "205-0000042", unit: "Tấm", unitPriceVnd: 325_000 },
      { materialCode: "222-0000010", unit: "KG", unitPriceVnd: 32_300 },
      { materialCode: "VTP1", unit: "M2", unitPriceVnd: 97_900 },
    ],
    norms: [
      { structureType: "2_LAYER", woodYieldFactor: 3.2, glueNormKgSqm: 0.33 },
      { structureType: "PLYWOOD", woodYieldFactor: 1.03, glueNormKgSqm: 0.33 },
    ],
  });
  assert.equal(result.isCalculated, true);
  if (result.isCalculated) {
    assert.equal(result.specInput.additionalWoodCostPerSqm, 1.1 * 1.03 * 127_931);
    assert.equal(result.specInput.gluePricePerKg, 32_300);
    assert.equal(result.specInput.vtpCostPerSqm, 97_900);
  }
});

test("accepts the approved 13 mm two-layer standard profile", () => {
  const result = resolveConfigToCostComponents({
    structureType: "2_LAYER", woodFaceType: "ASH", productCategory: "INDOOR_FLOORING", thicknessMm: 13, subFramePackage: "NONE",
    prices: [
      { materialCode: "201-0000013", unit: "m3", unitPriceVnd: 19_898_025 },
      { materialCode: "205-0000042", unit: "sheet", unitPriceVnd: 325_000 },
      { materialCode: "222-0000010", unit: "kg", unitPriceVnd: 32_300 },
    ],
    norms: [
      { structureType: "2_LAYER", woodYieldFactor: 3.2, glueNormKgSqm: 0.33 },
      { structureType: "PLYWOOD", woodYieldFactor: 1.03, glueNormKgSqm: 0.33 },
    ],
  });
  assert.equal(result.isCalculated, true);
});

test("does not infer a VTP price when the selected VTP SKU is missing", () => {
  const result = resolveConfigToCostComponents({
    structureType: "2_LAYER", woodFaceType: "ASH", productCategory: "INDOOR_FLOORING",
    thicknessMm: 13, subFramePackage: "VTP1",
    prices: [
      { materialCode: "201-0000013", unit: "m3", unitPriceVnd: 19_898_025 },
      { materialCode: "205-0000042", unit: "sheet", unitPriceVnd: 325_000 },
      { materialCode: "222-0000010", unit: "kg", unitPriceVnd: 32_300 },
    ],
    norms: [
      { structureType: "2_LAYER", woodYieldFactor: 3.2, glueNormKgSqm: 0.33 },
      { structureType: "PLYWOOD", woodYieldFactor: 1.03, glueNormKgSqm: 0.33 },
    ],
  });
  assert.equal(result.isCalculated, false);
  if (!result.isCalculated) assert.ok(result.missing.includes("PriceBank:VTP1"));
});

test("normalizes the catalog sheet price using the approved plywood cost-per-square-meter basis", () => {
  const result = resolveConfigToCostComponents({
    structureType: "2_LAYER", woodFaceType: "ASH", subFramePackage: "VTP1",
    prices: [
      { materialCode: "201-0000013", unit: "m3", unitPriceVnd: 19_898_025 },
      { materialCode: "205-0000042", unit: "sheet", unitPriceVnd: 325_000 },
      { materialCode: "222-0000010", unit: "kg", unitPriceVnd: 32_300 },
      { materialCode: "VTP1", unit: "m2", unitPriceVnd: 97_900 },
    ],
    norms: [
      { structureType: "2_LAYER", woodYieldFactor: 3.2, glueNormKgSqm: 0.33 },
      { structureType: "PLYWOOD", woodYieldFactor: 1.03, glueNormKgSqm: 0.33 },
    ],
  });
  assert.equal(result.isCalculated, true);
  if (result.isCalculated) assert.ok(Math.abs(result.specInput.additionalWoodCostPerSqm! - 144_945.823) < 1e-8);
});

test("creates reconciled BOM components for configured three-layer and solid flooring", () => {
  const catalog = {
    prices: [
      { materialCode: "201-0000013", unit: "m3", unitPriceVnd: 19_898_025 },
      { materialCode: "201-0000003", unit: "m3", unitPriceVnd: 18_000_000 },
      { materialCode: "222-0000008", unit: "kg", unitPriceVnd: 229_500 },
    ],
    norms: [
      { structureType: "2_LAYER", woodYieldFactor: 3.2, glueNormKgSqm: 0.33 },
      { structureType: "3_LAYER", woodYieldFactor: 1.5, glueNormKgSqm: 0.35 },
      { structureType: "SOLID", woodYieldFactor: 2, glueNormKgSqm: 0 },
    ],
  };
  const threeLayer = resolveConfigToCostComponents({
    ...catalog, structureType: "3_LAYER", woodFaceType: "ASH", productCategory: "INDOOR_FLOORING",
    thicknessMm: 18, subFramePackage: "NONE",
  });
  assert.equal(threeLayer.isCalculated, true);
  if (threeLayer.isCalculated) {
    assert.deepEqual(threeLayer.bomComponents.map((item) => item.costCategory), ["WOOD_FACE", "THERMO_CORE", "GLUE", "PAINT"]);
    const cost = calculateFactoryCost(threeLayer.specInput);
    assert.ok(Math.abs(threeLayer.bomComponents.reduce((sum, item) => sum + item.totalCostVnd, 0) - cost.directCostPerSqm) < 1e-8);
  }
  const solid = resolveConfigToCostComponents({
    ...catalog, structureType: "SOLID", woodFaceType: "ASH", productCategory: "INDOOR_FLOORING",
    thicknessMm: 18, solidThicknessM: 0.018, subFramePackage: "NONE",
  });
  assert.equal(solid.isCalculated, true);
  if (solid.isCalculated) {
    assert.deepEqual(solid.bomComponents.map((item) => item.costCategory), ["WOOD_FACE", "PAINT"]);
    const cost = calculateFactoryCost(solid.specInput);
    assert.ok(Math.abs(solid.bomComponents.reduce((sum, item) => sum + item.totalCostVnd, 0) - cost.directCostPerSqm) < 1e-8);
  }
});

test("converts raw plywood sheet price to its catalog VND/m2 price", () => {
  assert.ok(Math.abs(convertPricePerPlywoodSheetToSqm(325_000) - 109_177.640419) < 0.001);
});

test("uses Base Price and the 5 percent Sales margin boundaries", () => {
  assert.equal(resolveRfqApprovalStatus(1_000, 1_050), "AUTO_APPROVED");
  assert.equal(resolveRfqApprovalStatus(1_000, 1_049), "PENDING_SALES_MGR");
  assert.equal(resolveRfqApprovalStatus(1_000, 1_000), "PENDING_SALES_MGR");
  assert.equal(resolveRfqApprovalStatus(1_000, 999), "PENDING_EXEC");
});

test("explains Executive precedence without assigning mixed-risk discounts to Sales Manager", () => {
  const mixedRiskReason = explainRfqApproval(1_000, 999);
  assert.match(mixedRiskReason, /Tổng Giám đốc/);
  assert.doesNotMatch(mixedRiskReason, /Giám đốc Điều hành và Kinh doanh/);

  const managerReason = explainRfqApproval(1_000, 1_020);
  assert.match(managerReason, /Chị Dung/);
  assert.match(explainRfqApproval(1_000, 999), /Tổng Giám đốc/);
  assert.match(explainRfqApproval(1_000, 1_000), /Chị Dung/);
  assert.match(explainRfqApproval(1_000, 1_050), /Tự động duyệt/);
});

test("approval explanation names the Base Price and Sales margin matrix", () => {
  assert.match(explainRfqApproval(1_000, 1_049), /Chị Dung/);
  assert.match(explainRfqApproval(1_000, 999), /Chủ tịch/);
});

test("returns UNCONFIGURED for product categories and wood species without approved catalog mappings", () => {
  const outdoor = resolveConfigToCostComponents({
    structureType: "2_LAYER", woodFaceType: "ASH", productCategory: "OUTDOOR_DECKING", thicknessMm: 27,
    subFramePackage: "VTP1", prices: [], norms: [],
  });
  const radiata = resolveConfigToCostComponents({
    structureType: "2_LAYER", woodFaceType: "RADIATA_PINE", productCategory: "INDOOR_FLOORING", thicknessMm: 12,
    subFramePackage: "NONE", prices: [], norms: [],
  });
  assert.deepEqual(outdoor, { isCalculated: false, status: "UNCONFIGURED", missing: ["Product BOM/TechnicalNorm:OUTDOOR_DECKING"] });
  assert.deepEqual(radiata, { isCalculated: false, status: "UNCONFIGURED", missing: ["PriceBank:Radiata Pine SKU mapping"] });
});

test("builds reconciled costing summary from BOM categories and records finance ratios", () => {
  const summary = buildCostBreakdown({
    bomComponents: [
      { componentName: "Veneer", costCategory: "WOOD_FACE", yieldFactor: 3.2, totalCostVnd: 100, unitCostVnd: 200 },
      { componentName: "Glue", costCategory: "GLUE", yieldFactor: 1, glueNormKgM2: 0.33, totalCostVnd: 50, unitCostVnd: 100 },
      { componentName: "Paint", costCategory: "PAINT", yieldFactor: 1, paintAreaM2: 1, totalCostVnd: 40, unitCostVnd: 40 },
      { componentName: "VTP", costCategory: "PACKAGING", yieldFactor: 1, totalCostVnd: 10, unitCostVnd: 10 },
    ],
    directCostPerSqm: 200, factoryCostPerSqm: 222, proposedPriceVnd: 500, costPriceRatio: 0.54, exchangeRateUsd: 26_100,
  });
  assert.equal(summary.woodCostVnd, 100);
  assert.equal(summary.glueCostVnd, 50);
  assert.equal(summary.paintCostVnd, 40);
  assert.equal(summary.packagingCostVnd, 10);
  assert.equal(summary.totalDirectMaterialCostVnd, 200);
  assert.equal(summary.directLaborCostVnd, 28);
  assert.equal(summary.factoryOverheadCostVnd, 13);
  assert.equal(summary.totalFactoryCostVnd, 241);
  assert.ok(Math.abs(summary.grossMarginPercent - 51.85) < 1e-9);
  assert.equal(summary.ebitCostVnd, 90);
});

test("assesses the 54 percent cost-price threshold and reports recorded variance drivers", () => {
  const compliant = assessCostPriceRatio({ factoryCostVnd: 540, proposedPriceVnd: 1_000, salesMultiplier: 1, bomItems: [] });
  assert.equal(compliant.compliant, true);
  assert.equal(compliant.ratioPercent, 54);
  const exception = assessCostPriceRatio({
    factoryCostVnd: 650, proposedPriceVnd: 1_000, salesMultiplier: 0.9,
    bomItems: [{ componentName: "Oak veneer", costCategory: "WOOD_FACE", yieldFactor: 3.5, netVolumeM3: 0.003, unitCostVnd: 30_000_000, totalCostVnd: 315_000, chemicalTreatment: null, paintType: null }],
  });
  assert.equal(exception.compliant, false);
  assert.equal(exception.drivers.length, 2);
  assert.match(exception.drivers[0], /Giá sau giảm/);
  assert.match(exception.drivers[1], /yield 3\.20 → 3\.50/);
});

test("assesses the approval Cost/Price threshold against base target price, not discounted price", () => {
  const assessment = assessCostPriceRatio({ factoryCostVnd: 540, baseTargetPriceVnd: 1_000,
    proposedPriceVnd: 960, salesMultiplier: 0.96, bomItems: [] });
  assert.equal(assessment.ratioPercent, 54);
  assert.equal(assessment.compliant, true);
});

test("cost-price assessment remains informational and does not route approval", () => {
  const policy = { defaultSalesMargin: 1.05, basePriceThreshold: 1 };
  const assessment = assessCostPriceRatio({ factoryCostVnd: 560_000.001, baseTargetPriceVnd: 1_000_000,
    proposedPriceVnd: 1_000_000, baselineCostPriceRatio: 0.560000001, salesMultiplier: 1, bomItems: [], approvalPolicy: policy });
  assert.equal(assessment.thresholdPercent, 54);
  assert.equal(assessment.ratioPercent, 56);
  assert.equal(assessment.compliant, false);
});

test("uses the persisted unrounded Master ratio in Cost/Price assessment", () => {
  const assessment = assessCostPriceRatio({ factoryCostVnd: 832_000, proposedPriceVnd: 1_480_000,
    baseTargetPriceVnd: 1_540_000, baselineCostPriceRatio: 0.54, salesMultiplier: 0.96, bomItems: [] });
  assert.ok(832_000 / 1_540_000 > 0.54);
  assert.equal(assessment.ratioPercent, 54);
  assert.equal(assessment.compliant, true);
});

test("builds eight manufacturing steps and distinguishes stage costs from cumulative checkpoints", () => {
  const steps = buildManufacturingProcessSteps({
    bomItems: [
      { componentName: "Oak veneer", costCategory: "WOOD_FACE", yieldFactor: 3.2, totalCostVnd: 100, chemicalTreatment: null, glueType: null, paintType: null },
      { componentName: "EPI", costCategory: "GLUE", yieldFactor: 1, totalCostVnd: 20, chemicalTreatment: null, glueType: "EPI 1922", paintType: null },
      { componentName: "Flooring paint", costCategory: "PAINT", yieldFactor: 1, totalCostVnd: 30, chemicalTreatment: null, glueType: null, paintType: "Flooring" },
    ],
    costBreakdown: { totalDirectMaterialCostVnd: 150, directLaborCostVnd: 11.25, factoryOverheadCostVnd: 5.25, totalFactoryCostVnd: 166.5, grossMarginPercent: 46, ebitCostVnd: 180 },
    proposedPriceVnd: 500,
  });
  assert.equal(steps.length, 8);
  assert.equal(steps[3].amountKind, "cumulative-checkpoint");
  assert.equal(steps[7].amountKind, "quote-price");
});
