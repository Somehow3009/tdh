import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { TDSW_SALES_SELECTABLE_WORKBOOKS } from "../../shared/tdswCatalog";

export const IMPORT_ELIGIBILITY_SHA256 =
  "ed5371f614a2335db720f3a648de9171a3e03b4bfe77d8efbaffc776416f19f2";

export const ELIGIBILITY_MANAGED_WORKBOOKS = [
  "1- Van vach trong 1225.xlsx",
  "2- Van san trong nha 1225.xlsx",
  "3- Van vach ngoai 1225.xlsx",
] as const;

export type ProfileReadiness = "READY" | "BLOCKED" | "NEEDS_BUSINESS_CONFIRMATION";

export type ImportEligibilityCase = {
  profileCode: string;
  profileVersion: string;
  profileStatus: string;
  unit: string;
  productCode: string;
  specification: { thicknessMm: number; widthMm: number; lengthMm: number | null };
  finishingOption: "UNFINISHED" | "FINISHED";
  pricing: {
    expectedUnitPrice: number;
    expectedFactoryCost: number;
    expectedUnitPriceVndAtMultiplier1: number;
    expectedFactoryCostVnd: number;
    currency: { unitPrice: string; factoryCost: string };
    sourceExchangeRate: number;
  };
  lengthClassification: string;
  readiness: ProfileReadiness;
  source: { workbook: string; sheet: string; row: number };
  exactSalesSpecificationMatches: unknown[];
};

export type ImportEligibilityManifest = {
  schemaVersion: number;
  sources: {
    costingWorkbooks: Array<{ workbook: string; sha256: string; bytes: number }>;
  };
  summary: {
    profileCount: number;
    readinessCounts: Record<string, number>;
    ambiguousSalesSpecificationMatchCount: number;
  };
  cases: ImportEligibilityCase[];
};

type ParsedProfile = {
  profileCode: string;
  profileVersion: string;
  status: string;
  isActive: boolean;
  sourceWorkbook: string;
  sourceWorksheet: string;
  sourceRow: number;
  thicknessMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
  finishType: string | null;
  unit: string | null;
  sourceExchangeRate: number | null;
  baselineUnitPriceVnd: number | null;
  baselineUnitPriceUsd: number | null;
  baselineCostVnd: number | null;
  baselineCostUsd: number | null;
};

const expectedReadinessCounts = {
  BLOCKED: 34,
  NEEDS_BUSINESS_CONFIRMATION: 8,
  READY: 86,
} as const;

function invalidEligibility(message: string): Error {
  return Object.assign(new Error(`Import eligibility is invalid or stale: ${message}`), {
    code: "IMPORT_ELIGIBILITY_INVALID",
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sourceList(manifest: ImportEligibilityManifest) {
  return manifest.sources.costingWorkbooks;
}

function profileKey(profileCode: string, profileVersion: string) {
  return `${profileCode}|${profileVersion}`;
}

export function parseImportEligibilityManifest(raw: string): ImportEligibilityManifest {
  const digest = createHash("sha256").update(raw, "utf8").digest("hex");
  if (digest !== IMPORT_ELIGIBILITY_SHA256) {
    throw invalidEligibility("the reviewed manifest checksum does not match");
  }

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw invalidEligibility("manifest JSON cannot be parsed");
  }
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.sources)
    || !Array.isArray(value.sources.costingWorkbooks) || !isRecord(value.summary)
    || !Array.isArray(value.cases)) {
    throw invalidEligibility("manifest schema is not supported");
  }

  const manifest = value as unknown as ImportEligibilityManifest;
  const sources = sourceList(manifest);
  if (sources.length !== ELIGIBILITY_MANAGED_WORKBOOKS.length
    || ELIGIBILITY_MANAGED_WORKBOOKS.some((name) => !sources.some((source) => source.workbook === name))
    || sources.some((source) => !/^[a-f0-9]{64}$/i.test(source.sha256)
      || !Number.isSafeInteger(source.bytes) || source.bytes <= 0)) {
    throw invalidEligibility("the source workbook set or hash metadata is invalid");
  }

  if (manifest.summary.profileCount !== 128 || manifest.cases.length !== 128
    || manifest.summary.ambiguousSalesSpecificationMatchCount !== 0) {
    throw invalidEligibility("the profile count or ambiguity validation changed");
  }

  const observedCounts: Record<string, number> = {};
  const seenProfiles = new Set<string>();
  const seenSourceRows = new Set<string>();
  for (const item of manifest.cases) {
    if (!item || !item.profileCode || !item.profileVersion
      || !ELIGIBILITY_MANAGED_WORKBOOKS.includes(item.source.workbook as typeof ELIGIBILITY_MANAGED_WORKBOOKS[number])
      || !item.source.sheet || !Number.isInteger(item.source.row) || item.source.row <= 0
      || !["READY", "BLOCKED", "NEEDS_BUSINESS_CONFIRMATION"].includes(item.readiness)
      || !Array.isArray(item.exactSalesSpecificationMatches)) {
      throw invalidEligibility("a profile record is incomplete");
    }
    const key = profileKey(item.profileCode, item.profileVersion);
    const sourceRow = `${item.source.workbook}|${item.source.sheet}|${item.source.row}`;
    if (seenProfiles.has(key) || seenSourceRows.has(sourceRow)) {
      throw invalidEligibility("profile keys or source rows are ambiguous");
    }
    seenProfiles.add(key);
    seenSourceRows.add(sourceRow);
    observedCounts[item.readiness] = (observedCounts[item.readiness] ?? 0) + 1;
    if (item.readiness === "READY" && (item.profileStatus !== "ACTIVE"
      || !item.unit.trim() || item.pricing.expectedUnitPriceVndAtMultiplier1 <= 0
      || item.pricing.expectedFactoryCostVnd <= 0 || item.exactSalesSpecificationMatches.length !== 1)) {
      throw invalidEligibility(`READY profile ${item.profileCode} lacks required source evidence`);
    }
  }
  for (const status of ["BLOCKED", "NEEDS_BUSINESS_CONFIRMATION", "READY"] as const) {
    if (observedCounts[status] !== expectedReadinessCounts[status]
      || manifest.summary.readinessCounts[status] !== expectedReadinessCounts[status]) {
      throw invalidEligibility(`the reviewed ${status} profile count changed`);
    }
  }
  return manifest;
}

export async function loadImportEligibilityManifest(): Promise<ImportEligibilityManifest> {
  const file = path.resolve(process.cwd(), "IMPORT_ELIGIBILITY.json");
  try {
    return parseImportEligibilityManifest(await readFile(file, "utf8"));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error
      && (error as { code?: unknown }).code === "IMPORT_ELIGIBILITY_INVALID") throw error;
    throw invalidEligibility("the reviewed manifest cannot be read");
  }
}

export function verifyEligibilitySourceWorkbooks(
  manifest: ImportEligibilityManifest,
  files: Array<{ filename: string; buffer: Buffer }>,
  goldenSources: Array<{ workbook: string; sha256: string; bytes: number }>,
): void {
  if (files.length !== ELIGIBILITY_MANAGED_WORKBOOKS.length
    || ELIGIBILITY_MANAGED_WORKBOOKS.some((name, index) => files[index]?.filename !== name)) {
    throw invalidEligibility("import input is not the exact three-workbook set");
  }
  const manifestSources = sourceList(manifest);
  if (goldenSources.length !== manifestSources.length) {
    throw invalidEligibility("golden-data source metadata does not match the manifest");
  }
  for (const file of files) {
    const expected = manifestSources.find((source) => source.workbook === file.filename);
    const golden = goldenSources.find((source) => source.workbook === file.filename);
    const actualHash = createHash("sha256").update(file.buffer).digest("hex");
    if (!expected || !golden || actualHash !== expected.sha256 || actualHash !== golden.sha256
      || file.buffer.byteLength !== expected.bytes || file.buffer.byteLength !== golden.bytes) {
      throw invalidEligibility(`workbook hash or version changed: ${file.filename}`);
    }
  }
}

export function partitionEligibleProfiles<T extends ParsedProfile>(profiles: T[], manifest: ImportEligibilityManifest) {
  if (profiles.length !== manifest.cases.length) {
    throw invalidEligibility(`parser returned ${profiles.length} profiles; expected ${manifest.cases.length}`);
  }
  const parsedByKey = new Map<string, T>();
  for (const profile of profiles) {
    const key = profileKey(profile.profileCode, profile.profileVersion);
    if (parsedByKey.has(key)) throw invalidEligibility(`parser produced an ambiguous profile key: ${key}`);
    parsedByKey.set(key, profile);
  }

  const eligible: T[] = [];
  const excluded: Array<{ profile: T; readiness: Exclude<ProfileReadiness, "READY"> }> = [];
  for (const item of manifest.cases) {
    const profile = parsedByKey.get(profileKey(item.profileCode, item.profileVersion));
    if (!profile || profile.sourceWorkbook !== item.source.workbook
      || profile.sourceWorksheet !== item.source.sheet || profile.sourceRow !== item.source.row
      || profile.thicknessMm !== item.specification.thicknessMm
      || profile.widthMm !== item.specification.widthMm || profile.lengthMm !== item.specification.lengthMm
      || (profile.finishType === "NONE" ? "UNFINISHED" : profile.finishType) !== item.finishingOption
      || profile.unit !== item.unit || profile.status !== item.profileStatus || !profile.isActive
      || profile.sourceExchangeRate !== item.pricing.sourceExchangeRate) {
      throw invalidEligibility(`parser data no longer matches profile ${item.profileCode}`);
    }
    const price = item.pricing.currency.unitPrice === "VND" ? profile.baselineUnitPriceVnd : profile.baselineUnitPriceUsd;
    const cost = item.pricing.currency.factoryCost === "VND" ? profile.baselineCostVnd : profile.baselineCostUsd;
    const priceVnd = price === null ? null
      : item.pricing.currency.unitPrice === "USD" ? Math.round(price * item.pricing.sourceExchangeRate) : price;
    const costVnd = cost === null ? null
      : item.pricing.currency.factoryCost === "USD" ? cost * item.pricing.sourceExchangeRate : cost;
    if (price !== item.pricing.expectedUnitPrice || cost !== item.pricing.expectedFactoryCost
      || priceVnd !== item.pricing.expectedUnitPriceVndAtMultiplier1
      || costVnd !== item.pricing.expectedFactoryCostVnd) {
      throw invalidEligibility(`parsed price or cost changed for profile ${item.profileCode}`);
    }
    if (item.readiness === "READY") eligible.push(profile);
    else excluded.push({ profile, readiness: item.readiness });
  }
  if (parsedByKey.size !== manifest.cases.length || eligible.length !== expectedReadinessCounts.READY) {
    throw invalidEligibility("parsed profiles do not map one-to-one to the reviewed eligibility list");
  }
  return { eligible, excluded };
}

export function isProfileEligibleForSales(
  profile: Pick<ParsedProfile, "profileCode" | "profileVersion" | "sourceWorkbook" | "sourceWorksheet" | "sourceRow">
    & Partial<Pick<ParsedProfile, "status" | "isActive" | "thicknessMm" | "widthMm" | "lengthMm" | "finishType" | "unit"
      | "sourceExchangeRate" | "baselineUnitPriceVnd" | "baselineUnitPriceUsd" | "baselineCostVnd" | "baselineCostUsd">>,
  manifest: ImportEligibilityManifest,
): boolean {
  if (!(ELIGIBILITY_MANAGED_WORKBOOKS as readonly string[]).includes(profile.sourceWorkbook)) return true;
  const item = manifest.cases.find((candidate) =>
    candidate.profileCode === profile.profileCode && candidate.profileVersion === profile.profileVersion);
  if (item?.readiness !== "READY" || item.source.workbook !== profile.sourceWorkbook
    || item.source.sheet !== profile.sourceWorksheet || item.source.row !== profile.sourceRow) return false;
  const expectedPrice = item.pricing.currency.unitPrice === "VND"
    ? profile.baselineUnitPriceVnd : profile.baselineUnitPriceUsd;
  const expectedCost = item.pricing.currency.factoryCost === "VND"
    ? profile.baselineCostVnd : profile.baselineCostUsd;
  return profile.status === item.profileStatus && profile.isActive === true
    && profile.thicknessMm === item.specification.thicknessMm
    && profile.widthMm === item.specification.widthMm
    && profile.lengthMm === item.specification.lengthMm
    && (profile.finishType === "NONE" ? "UNFINISHED" : profile.finishType) === item.finishingOption
    && profile.unit === item.unit
    && profile.sourceExchangeRate === item.pricing.sourceExchangeRate
    && expectedPrice === item.pricing.expectedUnitPrice
    && expectedCost === item.pricing.expectedFactoryCost;
}

export function selectUniqueEligibleSalesProfile<T extends ParsedProfile>(
  profiles: T[],
  profileCode: string,
  manifest: ImportEligibilityManifest,
): T | null {
  const selectableWorkbooks = new Set<string>(TDSW_SALES_SELECTABLE_WORKBOOKS);
  const matches = profiles.filter((profile) =>
    profile.profileCode === profileCode
    && profile.status === "ACTIVE"
    && profile.isActive
    && selectableWorkbooks.has(profile.sourceWorkbook)
    && isProfileEligibleForSales(profile, manifest));
  return matches.length === 1 ? matches[0] : null;
}

export function isEligiblePriceForActivation(item: {
  unit: string;
  unitPriceVnd: number | null;
  unitPriceUsd: number | null;
}): boolean {
  const prices = [item.unitPriceVnd, item.unitPriceUsd];
  return Boolean(item.unit.trim())
    && prices.some((price) => price !== null)
    && prices.every((price) => price === null || (Number.isFinite(price) && price > 0));
}
