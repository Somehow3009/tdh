export type TdswProductSpecification = {
  id?: string;
  productCode: string;
  productName: string;
  productCategory: string;
  structureType?: string | null;
  thicknessMm: number | null;
  finishedWidthMm: number | null;
  overallWidthMm: number | null;
  lengthOptionsMm?: number[];
  lengthSpecification: string;
  woodMaterial: string;
  finishLayer: string;
  treatment: string;
  treatmentOptions?: string[];
  surfaceOptions: string[];
  imageCode: string | null;
  imageSrc: string | null;
  sourceWorksheet: string;
  sourceRow: number;
  sourceWorkbook?: string;
  sourceWorkbookSha256?: string;
  specificationVersion?: string;
  costingProfiles?: Array<{
    profileCode: string;
    profileVersion: string;
    finishingOption: "UNFINISHED" | "FINISHED";
    mappedLengthMm: number;
    lengthMatchPolicy: "EXACT" | "APPROVED_LENGTH_INDEPENDENT";
  }>;
};

export const TDSW_TREATMENT_OPTIONS = ["H3", "Thermo S", "Thermo D", "H3 + Thermo S", "H3 + Thermo D"] as const;

const TDSW_TREATMENT_DISPLAY_LABELS: Record<typeof TDSW_TREATMENT_OPTIONS[number], string> = {
  H3: "H3 · Chống mối mọt",
  "Thermo S": "Thermo S · Chống cong vênh",
  "Thermo D": "Thermo D · Chống cong vênh",
  "H3 + Thermo S": "H3 + Thermo S · Chống mối mọt và cong vênh",
  "H3 + Thermo D": "H3 + Thermo D · Chống mối mọt và cong vênh",
};

export const TDSW_PRODUCT_APPLICATION_OPTIONS = [
  "Sản phẩm sử dụng trong điều kiện không trực tiếp với nắng mưa",
  "Độ bền bề mặt phù hợp với các khu vực mật độ sử dụng cao",
  "Sản phẩm sử dụng trong điều kiện trực tiếp với nắng mưa",
  "Khả năng kháng ẩm tốt, phù hợp khu vực có độ ẩm cao",
] as const;

const confirmedLengthIndependentPricingMappings = {
  "OUT_01.1": {
    productCategory: "OUTDOOR_WALL",
    treatmentOption: "Thermo S",
    minimumLengthM: 2,
    maximumLengthM: 6,
    lengthStepM: 1,
  },
} as const;

export function tdswTreatmentDisplayLabel(treatment: string): string {
  return TDSW_TREATMENT_DISPLAY_LABELS[treatment as keyof typeof TDSW_TREATMENT_DISPLAY_LABELS] ?? treatment;
}

export function normalizeTdswSourceLabel(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function confirmedTdswLengthRange(productCode: string, productCategory: string): string {
  const mapping = confirmedLengthIndependentPricingMappings[
    productCode as keyof typeof confirmedLengthIndependentPricingMappings
  ];
  if (!mapping || mapping.productCategory !== productCategory) return "";
  return `${mapping.minimumLengthM.toFixed(1)} - ${mapping.maximumLengthM.toFixed(1)} (bước nhảy ${mapping.lengthStepM.toFixed(1)} m)`;
}

export function tdswSpecificationLengthChoices(specification: Pick<
  TdswProductSpecification,
  "productCode" | "productCategory" | "lengthSpecification"
> & Partial<Pick<TdswProductSpecification, "lengthOptionsMm">>): number[] {
  if (Array.isArray(specification.lengthOptionsMm)) return specification.lengthOptionsMm;
  const normalized = normalizeTdswSourceLabel(specification.lengthSpecification);
  const isDeckingTile = specification.productCategory === "OUTDOOR_DECKING"
    && /^OUT_(?:11|12|13|14|15)$/.test(specification.productCode);
  if (isDeckingTile && /^(?:300|500)$/.test(normalized)) return [Number(normalized)];

  const range = normalized.match(/(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?).*?bước\s*nhảy\s*(\d+(?:[.,]\d+)?)\s*m\b/i);
  if (range) {
    const [minimum, maximum, step] = range.slice(1).map((value) =>
      Math.round(Number(value.replace(",", ".")) * 1_000));
    if (![minimum, maximum, step].every(Number.isFinite) || step <= 0 || maximum < minimum) return [];
    const count = Math.floor((maximum - minimum) / step) + 1;
    if (count > 1_000) return [];
    return Array.from({ length: count }, (_, index) => minimum + index * step)
      .filter((lengthMm) => specificationAllowsPhysicalLength(specification, lengthMm));
  }

  const literalMeters = normalized.split(/[•·]/).map((value) => value.trim());
  if (!literalMeters.length || !literalMeters.every((value) => /^\d+(?:[.,]\d+)?$/.test(value))) return [];
  return [...new Set(literalMeters.map((value) => Math.round(Number(value.replace(",", ".")) * 1_000)))];
}

export function tdswSpecificationImageKey(specification: TdswProductSpecification): string {
  return specification.imageCode ?? specification.productCode;
}

export function uniqueTdswSpecificationImages(specifications: TdswProductSpecification[]): TdswProductSpecification[] {
  return [...new Map(specifications.map((specification) =>
    [tdswSpecificationImageKey(specification), specification])).values()];
}

export function uniqueTdswProductSpecifications(specifications: TdswProductSpecification[]): TdswProductSpecification[] {
  return [...new Map(specifications.map((specification) =>
    [specification.productCode, specification])).values()];
}

export function tdswSupportedTreatments(specification: TdswProductSpecification): string[] {
  if (Array.isArray(specification.treatmentOptions)) {
    return TDSW_TREATMENT_OPTIONS.filter((option) => specification.treatmentOptions!.includes(option));
  }
  const sourceTreatment = normalizeTdswSourceLabel(specification.treatment);
  if (TDSW_TREATMENT_OPTIONS.includes(sourceTreatment as typeof TDSW_TREATMENT_OPTIONS[number])) {
    return [sourceTreatment];
  }
  const confirmedMapping = confirmedLengthIndependentPricingMappings[specification.productCode as keyof typeof confirmedLengthIndependentPricingMappings];
  if (confirmedMapping?.productCategory === specification.productCategory) return [confirmedMapping.treatmentOption];
  const sourceText = normalizeTdswSourceLabel(`${specification.productName} ${specification.finishLayer}`);
  const hasH3 = /\bH3\b/i.test(sourceText);
  const hasThermoS = /\bThermo\s+S\b/i.test(sourceText);
  const hasThermoD = /\bThermo\s+D\b/i.test(sourceText);
  const supported = new Set<string>();
  if (hasH3 && !hasThermoS && !hasThermoD) supported.add("H3");
  if (hasThermoS && !hasH3) supported.add("Thermo S");
  if (hasThermoD && !hasH3) supported.add("Thermo D");
  if (hasH3 && hasThermoS) supported.add("H3 + Thermo S");
  if (hasH3 && hasThermoD) supported.add("H3 + Thermo D");
  return TDSW_TREATMENT_OPTIONS.filter((option) => supported.has(option));
}

export function normalizeTdswProductCode(value?: string | null): string | null {
  const match = value?.toLocaleUpperCase("en-US").match(/\b(?:INT|OUT)_\d+(?:\.\d+)?\b/);
  return match?.[0] ?? null;
}

export function tdswProductCodeMatches(catalogCode: string | null, specificationCode: string): boolean {
  const normalizedCatalogCode = normalizeTdswProductCode(catalogCode);
  return Boolean(normalizedCatalogCode
    && (normalizedCatalogCode === specificationCode
      || specificationCode.startsWith(`${normalizedCatalogCode}.`)));
}

export function costingProfileMatchesSpecification(
  profile: {
    profileCode: string;
    catalogProductCode?: string | null;
    thicknessMm: number | null;
    widthMm: number | null;
    lengthMm: number | null;
  },
  specification: TdswProductSpecification,
): boolean {
  const codeMatches = tdswProductCodeMatches(profile.catalogProductCode ?? profile.profileCode, specification.productCode);
  const widthMatches = profile.widthMm !== null
    && (profile.widthMm === specification.finishedWidthMm || profile.widthMm === specification.overallWidthMm);
  const lengthMatches = profile.lengthMm === null
    ? confirmedLengthIndependentProfileMatchesSpecification(specification)
    : specificationAllowsPhysicalLength(specification, profile.lengthMm);
  return codeMatches
    && specification.thicknessMm !== null
    && profile.thicknessMm === specification.thicknessMm
    && widthMatches
    && lengthMatches;
}

function confirmedLengthIndependentProfileMatchesSpecification(specification: TdswProductSpecification): boolean {
  const mapping = confirmedLengthIndependentPricingMappings[
    specification.productCode as keyof typeof confirmedLengthIndependentPricingMappings
  ];
  if (!mapping || mapping.productCategory !== specification.productCategory) return false;

  const normalized = specification.lengthSpecification.replace(/\s+/g, " ").trim();
  const range = normalized.match(/(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?).*?bước nhảy\s*(\d+(?:[.,]\d+)?)\s*m\b/i);
  if (!range) return false;
  const [minimum, maximum, step] = range.slice(1).map((value) => Number(value.replace(",", ".")));
  return minimum === mapping.minimumLengthM
    && maximum === mapping.maximumLengthM
    && step === mapping.lengthStepM;
}

function specificationAllowsPhysicalLength(specification: Pick<
  TdswProductSpecification,
  "productCode" | "productCategory" | "lengthSpecification"
>, lengthMm: number | null): boolean {
  if (lengthMm === null) return false;
  const normalized = specification.lengthSpecification.replace(/\s+/g, " ").trim();
  const deckingTileCode = /^OUT_(?:11|12|13|14|15)$/.test(specification.productCode);
  if (specification.productCategory === "OUTDOOR_DECKING" && deckingTileCode && /^(?:300|500)$/.test(normalized)) {
    return Number(normalized) === lengthMm;
  }

  const range = normalized.match(/(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?).*?bước nhảy\s*(\d+(?:[.,]\d+)?)\s*m\b/i);
  if (range) {
    const [minimum, maximum, step] = range.slice(1).map((value) => Number(value.replace(",", ".")) * 1_000);
    if (![minimum, maximum, step].every(Number.isFinite) || step <= 0 || lengthMm < minimum || lengthMm > maximum) return false;
    return Math.abs((lengthMm - minimum) / step - Math.round((lengthMm - minimum) / step)) < 1e-8;
  }

  const literalMeters = normalized.split(/[•·]/).map((value) => value.trim());
  if (!literalMeters.length || !literalMeters.every((value) => /^\d+(?:[.,]\d+)?$/.test(value))) return false;
  return literalMeters.some((value) => Number(value.replace(",", ".")) * 1_000 === lengthMm);
}
