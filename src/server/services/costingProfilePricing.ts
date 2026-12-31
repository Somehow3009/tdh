import { calculateQuotationCosting } from "./costingEngine";

export function profilesForFinishing<T extends { finishType: string | null }>(
  profiles: T[],
  finishingOption: "UNFINISHED" | "FINISHED" | "FINISHED_WITH_ACCESSORIES",
): T[] {
  const explicit = profiles.some((profile) => profile.finishType === "NONE" || profile.finishType === "FINISHED");
  if (!explicit) return finishingOption === "FINISHED" ? profiles.filter((profile) => profile.finishType === null) : [];
  const target = finishingOption === "UNFINISHED" ? "NONE" : "FINISHED";
  return profiles.filter((profile) => profile.finishType === target);
}

export function findExactProfile<T extends {
  thicknessMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
}>(
  profiles: readonly T[],
  dimensions: { thicknessMm: number; widthMm: number; lengthMm: number },
): T | null {
  const exact = profiles.filter((profile) => profile.thicknessMm === dimensions.thicknessMm
    && profile.widthMm === dimensions.widthMm
    && profile.lengthMm === dimensions.lengthMm);
  return exact.length === 1 ? exact[0] : null;
}

export function selectProfileForQuote<T extends {
  profileCode: string;
  finishType: string | null;
  thicknessMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
}>(
  profiles: readonly T[],
  selection: {
    profileCode?: string | null;
    dimensions?: { thicknessMm: number; widthMm: number; lengthMm: number };
    finishingOption: "UNFINISHED" | "FINISHED" | "FINISHED_WITH_ACCESSORIES";
  },
): T | null {
  const finishProfiles = profilesForFinishing([...profiles], selection.finishingOption);
  const dimensions = selection.dimensions;
  if (dimensions) {
    const exact = finishProfiles.filter((profile) => profile.thicknessMm === dimensions.thicknessMm
      && profile.widthMm === dimensions.widthMm
      && profile.lengthMm === dimensions.lengthMm);
    if (selection.profileCode) return exact.find((profile) => profile.profileCode === selection.profileCode) ?? null;
    return exact.length === 1 ? exact[0] : null;
  }
  if (!selection.profileCode) return null;
  return finishProfiles.find((profile) => profile.profileCode === selection.profileCode) ?? null;
}

export function profileCoreMaterialFromBom(bomJson: string): string {
  try {
    const parsed = JSON.parse(bomJson) as { componentRows?: Array<{ values?: unknown[] }> };
    const rows = (parsed.componentRows ?? []).map((row) => row.values?.[1])
      .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
    const coreRows = rows.filter((name) => {
      const normalized = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      return /van nen|de go|cot|plywood|\bh[34]\b/.test(normalized);
    });
    return coreRows.length ? [...new Set(coreRows)].join(" + ") : "Không tách cốt trong dòng BOM nguồn";
  } catch {
    return "Không tách cốt trong dòng BOM nguồn";
  }
}

export interface CostingProfileQuoteInput {
  baselineUnitPriceUsd?: number | null;
  baselineUnitPriceVnd: number | null;
  baselineCostVnd: number | null;
  baselineCostUsd: number | null;
  sourceExchangeRate: number | null;
  baselineCostPriceRatio: number | null;
  salesMultiplier: number;
  useMasterOverrides: boolean;
  masterExchangeRate: number;
  masterCostPriceRatio: number;
}

export function calculateCostingProfileQuote(input: CostingProfileQuoteInput) {
  const values = [input.salesMultiplier, input.masterExchangeRate, input.masterCostPriceRatio];
  if (!values.every(Number.isFinite) || input.salesMultiplier <= 0 || input.masterExchangeRate <= 0
    || input.masterCostPriceRatio <= 0 || input.masterCostPriceRatio > 1) throw new RangeError("Invalid costing profile parameters");
  const sourceFx = input.useMasterOverrides ? input.masterExchangeRate : input.sourceExchangeRate;
  const sourceCost = input.useMasterOverrides && input.baselineCostUsd !== null && input.baselineCostUsd !== undefined
    ? input.baselineCostUsd * input.masterExchangeRate
    : input.baselineCostVnd ?? (input.baselineCostUsd !== null && input.baselineCostUsd !== undefined && sourceFx
      ? input.baselineCostUsd * sourceFx : null);
  if (sourceCost === null || sourceCost === undefined || !Number.isFinite(sourceCost)) return { isCalculated: false as const, status: "UNCONFIGURED" as const };
  const sourceUnitPriceVnd = input.baselineUnitPriceVnd
    ?? (input.baselineUnitPriceUsd !== null && input.baselineUnitPriceUsd !== undefined && sourceFx
      ? input.baselineUnitPriceUsd * sourceFx : null);
  if (!input.useMasterOverrides && (sourceUnitPriceVnd === null || !Number.isFinite(sourceUnitPriceVnd) || sourceUnitPriceVnd <= 0)) {
    return { isCalculated: false as const, status: "UNCONFIGURED" as const };
  }
  const unitPriceVnd = input.useMasterOverrides
    ? calculateQuotationCosting({ directMaterialCostVnd: sourceCost,
      costPriceRatio: input.masterCostPriceRatio, salesMultiplier: input.salesMultiplier }).proposedPriceVnd
    : Math.round(sourceUnitPriceVnd! * input.salesMultiplier);
  return {
    isCalculated: true as const,
    unitPriceVnd,
    costBasisVnd: sourceCost,
    approvalCostPriceRatio: input.useMasterOverrides
      ? input.masterCostPriceRatio
      : input.baselineCostPriceRatio ?? sourceCost / sourceUnitPriceVnd!,
    source: input.useMasterOverrides ? "MASTER_OVERRIDE" as const : "DATABASE_PROFILE" as const,
  };
}
