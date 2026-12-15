import { deriveDimensionGuardrails, isWithinDimensionGuardrails, type ProductDimensions } from "./productDimensions";
import {
  normalizeProfileAttribute,
  normalizedFinishType,
  profileBoardStructure,
  profileCoreMaterial,
  profileWoodSpecies,
} from "../../shared/productProfileMatching";

export type FeasibilityProfile = {
  profileCode: string;
  productCategory: string;
  productName: string;
  structureType?: string | null;
  woodSpecies?: string | null;
  finishType?: string | null;
  thicknessMm?: number | null;
  widthMm?: number | null;
  lengthMm?: number | null;
  unit?: string | null;
  status?: string;
  isActive?: boolean;
  isConfigured?: boolean;
  baselineUnitPriceVnd?: number | null;
  baselineUnitPriceUsd?: number | null;
  baselineCostVnd?: number | null;
  baselineCostUsd?: number | null;
  sourceExchangeRate?: number | null;
  coreMaterial?: string | null;
  bomJson?: string | null;
};

export type FeasibilityAlternative = {
  code: "A" | "B" | "C";
  kind: "STANDARD_PROFILE" | "ENGINEERED_ALTERNATIVE" | "CUSTOM_REQUEST";
  title: string;
  description: string;
  status: "CONFIGURED" | "NEEDS_CONFIGURATION" | "TECHNICAL_REVIEW";
  isPriceable: boolean;
  profileCode?: string;
  profileName?: string;
  dimensions?: ProductDimensions;
};

export type FeasibilityResult = {
  status: "IN_SPEC" | "NON_STANDARD_WITHIN_RANGE" | "OUT_OF_SPEC" | "UNCONFIGURED";
  isWithinFactoryLimits: boolean;
  exactStandardProfile: boolean;
  requiresTechnicalReview: boolean;
  requestedDimensions: ProductDimensions;
  dimensionGuardrails: ReturnType<typeof deriveDimensionGuardrails>;
  alternatives: FeasibilityAlternative[];
};

const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function normalizedFinish(value: string | null | undefined): string | null {
  if (!value) return null;
  return normalizedFinishType(value);
}

function isPriceable(profile: FeasibilityProfile): boolean {
  if (profile.isConfigured !== undefined) return profile.isConfigured;
  const hasPrice = (profile.baselineUnitPriceVnd ?? 0) > 0
    || ((profile.baselineUnitPriceUsd ?? 0) > 0 && (profile.sourceExchangeRate ?? 0) > 0);
  const hasCost = (profile.baselineCostVnd ?? 0) > 0
    || ((profile.baselineCostUsd ?? 0) > 0 && (profile.sourceExchangeRate ?? 0) > 0);
  return profile.status !== "DRAFT" && profile.isActive !== false && hasPrice && hasCost;
}

function profileDimensions(profile: FeasibilityProfile): ProductDimensions | null {
  const { thicknessMm, widthMm, lengthMm } = profile;
  if ([thicknessMm, widthMm, lengthMm].some((value) => typeof value !== "number" || !Number.isFinite(value) || value <= 0)) return null;
  return { thicknessMm: thicknessMm!, widthMm: widthMm!, lengthMm: lengthMm! };
}

function distance(requested: ProductDimensions, candidate: ProductDimensions): number {
  return (Object.keys(requested) as Array<keyof ProductDimensions>).reduce((sum, key) =>
    sum + Math.abs(requested[key] - candidate[key]) / Math.max(1, candidate[key]), 0);
}

function coreText(profile: FeasibilityProfile): string {
  const sources = [profile.coreMaterial ?? "", profile.bomJson ?? "", profile.productName];
  try {
    if (profile.bomJson) {
      const bom = JSON.parse(profile.bomJson) as { componentRows?: Array<{ values?: unknown[] }> };
      sources.push(...(bom.componentRows ?? []).map((row) => String(row.values?.[1] ?? "")));
    }
  } catch {
    // A malformed optional BOM snapshot is simply not evidence for this alternative.
  }
  return fold(sources.join(" "));
}

function closestProfile(requested: ProductDimensions, profiles: FeasibilityProfile[]) {
  return profiles
    .map((profile) => ({ profile, dimensions: profileDimensions(profile) }))
    .filter((row): row is { profile: FeasibilityProfile; dimensions: ProductDimensions } => row.dimensions !== null)
    .sort((a, b) => distance(requested, a.dimensions) - distance(requested, b.dimensions)
      || a.profile.productName.localeCompare(b.profile.productName))[0] ?? null;
}

/**
 * Compares a requested product dimension set with observed workbook limits.
 * Recommendations never invent prices: an option is priceable only when a
 * matching configured source profile provides both cost and selling baseline.
 */
export function assessProductFeasibility(input: {
  productCategory: string;
  dimensions: ProductDimensions;
  profiles: FeasibilityProfile[];
  woodSpecies?: string;
  structureType?: string;
  coreMaterial?: string;
  finishType?: string;
}): FeasibilityResult {
  const categoryProfiles = input.profiles.filter((profile) => profile.productCategory === input.productCategory);
  const hasExplicitFinishVariants = categoryProfiles.some((profile) => profile.finishType === "NONE" || profile.finishType === "FINISHED");
  const compatibleProfiles = categoryProfiles.filter((profile) =>
    (!input.woodSpecies || profileWoodSpecies(profile) === input.woodSpecies.toUpperCase())
    && (!input.structureType || profileBoardStructure(profile) === input.structureType.toUpperCase())
    && (!input.coreMaterial || normalizeProfileAttribute(profileCoreMaterial(profile)) === normalizeProfileAttribute(input.coreMaterial))
    && (input.finishType === undefined || (hasExplicitFinishVariants
      ? normalizedFinish(profile.finishType) === normalizedFinish(input.finishType)
      : normalizedFinish(input.finishType) === "FINISHED" && profile.finishType === null)));
  const dimensioned = compatibleProfiles.filter((profile) => profileDimensions(profile) !== null);
  const dimensionGuardrails = deriveDimensionGuardrails(dimensioned);
  const isWithinFactoryLimits = isWithinDimensionGuardrails(input.dimensions, dimensionGuardrails);
  const exact = dimensioned.some((profile) => {
    const dims = profileDimensions(profile)!;
    return dims.thicknessMm === input.dimensions.thicknessMm
      && dims.widthMm === input.dimensions.widthMm
      && dims.lengthMm === input.dimensions.lengthMm
      && isPriceable(profile);
  });
  const standardProfiles = dimensioned.filter(isPriceable);
  const nearestStandard = closestProfile(input.dimensions, standardProfiles);
  const engineered = categoryProfiles.find((profile) => {
    const normalized = coreText(profile);
    return normalized.includes("plywood") && /\bh3\b/.test(normalized)
      && (normalized.includes("veneer") || normalized.includes("thermo") || normalized.includes("lang"));
  });
  const hasEngineeredProfile = engineered ? isPriceable(engineered) : false;
  const alternatives: FeasibilityAlternative[] = [
    {
      code: "A", kind: "STANDARD_PROFILE", title: "Quy cách tiêu chuẩn gần nhất",
      description: nearestStandard
        ? `${nearestStandard.profile.productName} · ${nearestStandard.dimensions.thicknessMm} × ${nearestStandard.dimensions.widthMm} × ${nearestStandard.dimensions.lengthMm} mm`
        : "Chưa có profile tiêu chuẩn đủ dữ liệu giá trong nhóm này.",
      status: nearestStandard ? "CONFIGURED" : "NEEDS_CONFIGURATION", isPriceable: Boolean(nearestStandard),
      ...(nearestStandard ? { profileCode: nearestStandard.profile.profileCode, profileName: nearestStandard.profile.productName, dimensions: nearestStandard.dimensions } : {}),
    },
    {
      code: "B", kind: "ENGINEERED_ALTERNATIVE", title: "Veneer / Thermo trên cốt Plywood H3",
      description: engineered
        ? `${engineered.productName}${hasEngineeredProfile ? " · profile đã cấu hình" : " · cần hoàn thiện dữ liệu giá"}`
        : "Phương án cấu tạo cần P. Kỹ thuật và P. Báo giá xác nhận; chưa có profile nguồn khớp để tính giá.",
      status: hasEngineeredProfile ? "CONFIGURED" : "NEEDS_CONFIGURATION", isPriceable: hasEngineeredProfile,
      ...(engineered ? { profileCode: engineered.profileCode, profileName: engineered.productName } : {}),
    },
    {
      code: "C", kind: "CUSTOM_REQUEST", title: "Yêu cầu quy cách tùy chỉnh",
      description: "Chuyển P. Kỹ thuật bóc BOM tham số và P. Báo giá thẩm định trước khi chốt giá.",
      status: "TECHNICAL_REVIEW", isPriceable: false, dimensions: input.dimensions,
    },
  ];

  const status = !dimensioned.length ? "UNCONFIGURED"
    : !isWithinFactoryLimits ? "OUT_OF_SPEC"
      : exact ? "IN_SPEC" : "NON_STANDARD_WITHIN_RANGE";
  return {
    status,
    isWithinFactoryLimits,
    exactStandardProfile: exact,
    requiresTechnicalReview: !exact,
    requestedDimensions: input.dimensions,
    dimensionGuardrails,
    alternatives: status === "OUT_OF_SPEC" ? alternatives : [],
  };
}
