type SheetCell = string | number | null | undefined;
type BomRow = {
  componentCode: string | null;
  componentName: string;
  costCategory: string;
  thicknessMm: number | null;
  quantityPerSqm: number;
  widthMm: number | null;
  lengthMm: number | null;
  yieldFactor: number;
  netVolumeM3: number | null;
  grossVolumeM3: number | null;
  chemicalTreatment: string | null;
  glueType: string | null;
  glueNormKgM2: number | null;
  paintType: string | null;
  paintAreaM2: number | null;
  unitCostVnd: number;
  totalCostVnd: number;
};
type CostBreakdown = {
  woodCostVnd: number; plywoodCostVnd: number; thermoCostVnd: number; h3TreatmentCostVnd: number;
  glueCostVnd: number; paintCostVnd: number; packagingCostVnd: number; totalDirectMaterialCostVnd: number;
  directLaborCostVnd: number; factoryOverheadCostVnd: number; totalFactoryCostVnd: number; costPriceRatio: number;
  proposedPriceVnd: number; grossMarginPercent: number; operatingCostVnd: number; indirectSalaryCostVnd: number;
  financialCostVnd: number; depreciationCostVnd: number; contingencyCostVnd: number; ebitCostVnd: number;
  exchangeRateUsd: number;
};
type ReportInput = {
  rfqCode: string; customerName: string; productCategory: string; specType: string; woodFaceType: string;
  areaSqm: number; bomItems: BomRow[]; costBreakdown: CostBreakdown | null;
};

const financialLabels: Array<[keyof CostBreakdown, string]> = [
  ["woodCostVnd", "Wood / veneer"], ["plywoodCostVnd", "Plywood core"], ["thermoCostVnd", "Thermo core"],
  ["h3TreatmentCostVnd", "H3 treatment"], ["glueCostVnd", "Glue"], ["paintCostVnd", "Paint"],
  ["packagingCostVnd", "Packaging / sub-frame"], ["totalDirectMaterialCostVnd", "Total direct material"],
  ["directLaborCostVnd", "Direct labor (7.5% of direct material cost)"], ["factoryOverheadCostVnd", "Factory overhead (3.5% of direct material cost)"],
  ["totalFactoryCostVnd", "Total factory cost"], ["costPriceRatio", "Cost / price ratio (factory cost / proposed price)"],
  ["proposedPriceVnd", "Proposed price per m²"], ["grossMarginPercent", "Factory gross margin (% of proposed price)"],
  ["operatingCostVnd", "Operating cost (1.5% of proposed price)"], ["indirectSalaryCostVnd", "Indirect salary (6.5% of proposed price)"],
  ["financialCostVnd", "Financial cost (3.5% of proposed price)"], ["depreciationCostVnd", "Depreciation (3.5% of proposed price)"],
  ["contingencyCostVnd", "Contingency (2.0% of proposed price)"], ["ebitCostVnd", "EBIT (18.0% of proposed price)"],
  ["exchangeRateUsd", "USD/VND exchange rate"],
];

function xml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

function cell(value: SheetCell, header = false): string {
  const style = header ? ' ss:StyleID="Header"' : "";
  if (typeof value === "number" && Number.isFinite(value)) return `<Cell${style}><Data ss:Type="Number">${value}</Data></Cell>`;
  return `<Cell${style}><Data ss:Type="String">${xml(value === null || value === undefined ? "" : String(value))}</Data></Cell>`;
}

function row(values: SheetCell[], header = false): string {
  return `<Row>${values.map((value) => cell(value, header)).join("")}</Row>`;
}

export function generateCostingSpreadsheet(input: ReportInput, options: { currency?: "VND" | "USD" } = {}): string {
  const breakdown = input.costBreakdown;
  if (!breakdown) throw new Error("Cost breakdown is required");
  const currency = options.currency ?? "VND";
  const toCurrency = (value: number) => currency === "USD" ? value / (breakdown.exchangeRateUsd || 26_100) : value;
  const monetaryKeys = new Set<keyof CostBreakdown>([
    "woodCostVnd", "plywoodCostVnd", "thermoCostVnd", "h3TreatmentCostVnd", "glueCostVnd", "paintCostVnd", "packagingCostVnd",
    "totalDirectMaterialCostVnd", "directLaborCostVnd", "factoryOverheadCostVnd", "totalFactoryCostVnd", "proposedPriceVnd",
    "operatingCostVnd", "indirectSalaryCostVnd", "financialCostVnd", "depreciationCostVnd", "contingencyCostVnd", "ebitCostVnd",
  ]);
  const summaryRows = [
    row(["Metric", "Value", "Unit"], true),
    row(["Báo giá", input.rfqCode, ""]), row(["Customer", input.customerName, ""]),
    row(["Product", `${input.productCategory} / ${input.specType} / ${input.woodFaceType}`, ""]),
    row(["Area", input.areaSqm, "m²"]),
    ...financialLabels.map(([key, label]) => row([label, monetaryKeys.has(key) ? toCurrency(breakdown[key]) : breakdown[key], key === "costPriceRatio" || key === "exchangeRateUsd" || key === "grossMarginPercent" ? "value" : `${currency}/m²`])),
    row(["Estimated net margin (% of proposed price)", breakdown.grossMarginPercent - 11, "%"]),
  ].join("");
  const bomRows = [
    row(["Code", "Component", "Category", "Thickness mm", "Width mm", "Length mm", "Quantity/m²", "Wood Yield Factor (raw wood m³ / finished wood m³)", "Net volume m³/m²", "Gross volume m³/m²", "Treatment", "Glue", "Glue norm kg/m²", "Paint", "Paint area m²", "Unit cost", `Cost ${currency}/m²`], true),
    ...input.bomItems.map((item) => row([
      item.componentCode, item.componentName, item.costCategory, item.thicknessMm, item.widthMm, item.lengthMm, item.quantityPerSqm,
      item.yieldFactor, item.netVolumeM3, item.grossVolumeM3, item.chemicalTreatment, item.glueType,
      item.glueNormKgM2, item.paintType, item.paintAreaM2, toCurrency(item.unitCostVnd), toCurrency(item.totalCostVnd),
    ])),
  ].join("");
  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="Header"><Font ss:Bold="1"/><Interior ss:Color="#DCE6F1" ss:Pattern="Solid"/></Style></Styles><Worksheet ss:Name="Cost Summary"><Table>${summaryRows}</Table></Worksheet><Worksheet ss:Name="Technical BOM"><Table>${bomRows}</Table></Worksheet></Workbook>`;
}

export function safeSpreadsheetFilename(rfqCode: string): string {
  return `${rfqCode.replace(/[^A-Za-z0-9_-]/g, "_")}-costing.xls`;
}
