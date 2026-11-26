import assert from "node:assert/strict";
import test from "node:test";
import { generateCostingSpreadsheet, safeSpreadsheetFilename } from "../services/costingReportService";

test("exports an Excel-compatible workbook with summary and technical BOM sheets", () => {
  const report = generateCostingSpreadsheet({
    rfqCode: "TDSW-2026-001", customerName: "Công ty & đối tác", productCategory: "INDOOR_FLOORING",
    specType: "2_LAYER", woodFaceType: "ASH", areaSqm: 12,
    bomItems: [{ componentCode: "201-0000013", componentName: "Ván lạng Ash", costCategory: "WOOD_FACE",
      thicknessMm: 3, quantityPerSqm: 1, widthMm: null, lengthMm: null, yieldFactor: 3.2, netVolumeM3: 0.003,
      grossVolumeM3: 0.0096, chemicalTreatment: null, glueType: null, glueNormKgM2: null,
      paintType: null, paintAreaM2: null, unitCostVnd: 20_000_000, totalCostVnd: 192_000 }],
    costBreakdown: {
      woodCostVnd: 192_000, plywoodCostVnd: 0, thermoCostVnd: 0, h3TreatmentCostVnd: 0, glueCostVnd: 0,
      paintCostVnd: 50_000, packagingCostVnd: 0, totalDirectMaterialCostVnd: 242_000, directLaborCostVnd: 18_150,
      factoryOverheadCostVnd: 8_470, totalFactoryCostVnd: 268_620, costPriceRatio: 0.54, proposedPriceVnd: 500_000,
      grossMarginPercent: 46.276, operatingCostVnd: 7_500, indirectSalaryCostVnd: 32_500, financialCostVnd: 17_500,
      depreciationCostVnd: 17_500, contingencyCostVnd: 10_000, ebitCostVnd: 90_000, exchangeRateUsd: 26_100,
    },
  });
  assert.match(report, /<Worksheet ss:Name="Cost Summary">/);
  assert.match(report, /<Worksheet ss:Name="Technical BOM">/);
  assert.match(report, /Công ty &amp; đối tác/);
  assert.match(report, /192000/);
  assert.equal(safeSpreadsheetFilename("TDSW/2026:001"), "TDSW_2026_001-costing.xls");
});
