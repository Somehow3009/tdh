export type ProductDimensions = { thicknessMm: number; widthMm: number; lengthMm: number };

export type DimensionGuardrails = {
  min: number;
  max: number;
  values: number[];
  steps: number[];
};

/** Derives dimension ranges and observed increments from imported workbook profiles. */
export function deriveDimensionGuardrails(profiles: Array<{ thicknessMm?: number | null; widthMm?: number | null; lengthMm?: number | null }>) {
  const dimension = (key: keyof ProductDimensions): DimensionGuardrails | null => {
    const values = [...new Set(profiles.map((profile) => profile[key]).filter((value): value is number =>
      typeof value === "number" && Number.isFinite(value) && value > 0))].sort((a, b) => a - b);
    if (!values.length) return null;
    return { min: values[0], max: values[values.length - 1], values,
      steps: [...new Set(values.slice(1).map((value, index) => value - values[index]))].sort((a, b) => a - b) };
  };
  return { thicknessMm: dimension("thicknessMm"), widthMm: dimension("widthMm"), lengthMm: dimension("lengthMm") };
}

export function isWithinDimensionGuardrails(dimensions: ProductDimensions, guardrails: ReturnType<typeof deriveDimensionGuardrails>) {
  return (Object.keys(dimensions) as Array<keyof ProductDimensions>).every((key) => {
    const range = guardrails[key];
    const value = dimensions[key];
    return range !== null && value >= range.min && value <= range.max;
  });
}

export function calculateProductMetrics(dimensions: ProductDimensions, areaSqm: number) {
  if (![dimensions.thicknessMm, dimensions.widthMm, dimensions.lengthMm, areaSqm].every(Number.isFinite)
    || dimensions.thicknessMm <= 0 || dimensions.widthMm <= 0 || dimensions.lengthMm <= 0 || areaSqm <= 0) {
    throw new RangeError("Product dimensions and area must be positive numbers");
  }
  const areaPerBoardSqm = dimensions.widthMm * dimensions.lengthMm / 1_000_000;
  return {
    areaPerBoardSqm,
    boardCount: Math.ceil(areaSqm / areaPerBoardSqm),
    netVolumeM3: areaSqm * dimensions.thicknessMm / 1000,
  };
}

export function createProductDimensionBomItem(dimensions: ProductDimensions, areaSqm: number) {
  const metrics = calculateProductMetrics(dimensions, areaSqm);
  return {
    componentCode: null,
    componentName: "Finished product dimensions",
    costCategory: "PRODUCT_DIMENSION",
    thicknessMm: dimensions.thicknessMm,
    widthMm: dimensions.widthMm,
    lengthMm: dimensions.lengthMm,
    quantityPerSqm: metrics.boardCount / areaSqm,
    yieldFactor: 1,
    netVolumeM3: metrics.netVolumeM3,
    grossVolumeM3: metrics.netVolumeM3,
    chemicalTreatment: null,
    glueType: null,
    glueNormKgM2: null,
    paintType: null,
    paintAreaM2: null,
    unitCostVnd: 0,
    totalCostVnd: 0,
  };
}
