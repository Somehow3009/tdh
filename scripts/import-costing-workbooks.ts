/**
 * Reviews costing workbook changes by default.
 * Apply only after reviewing the diff, verifying a restorable backup, and obtaining
 * active System Admin, Technical Manager, and Pricing Manager approvals as needed.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { DataStatus } from "../src/shared/domainEnums";
import { TDSW_3012_WORKBOOKS, TDSW_LEGACY_WORKBOOKS } from "../src/shared/tdswCatalog";
import { parseCostingWorkbooks } from "../src/server/services/costingWorkbook";
import {
  isEligiblePriceForActivation,
  loadImportEligibilityManifest,
  partitionEligibleProfiles,
  verifyEligibilitySourceWorkbooks,
} from "../src/server/services/importEligibility";
import {
  assertPricingDevImportTarget,
  PRICING_DEV_DATABASE_NAME,
} from "../src/server/services/importTargetSafety";
import { sourceWorkbookPath } from "../src/server/services/sourceWorkbookPaths";

const prisma = new PrismaClient();
const workbookNames = [
  "1- Van vach trong 1225.xlsx",
  "2- Van san trong nha 1225.xlsx",
  "3- Van vach ngoai 1225.xlsx",
] as const;
const derivedLengthWorkbooks = new Set<string>(TDSW_LEGACY_WORKBOOKS.slice(0, 4));

type FieldChange = { field: string; before: unknown; after: unknown };

function option(name: string): string | undefined {
  return process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function equalValue(left: unknown, right: unknown): boolean {
  if (typeof left === "number" && typeof right === "number") {
    return Math.abs(left - right) <= 1e-12 * Math.max(1, Math.abs(left), Math.abs(right));
  }
  return Object.is(left, right);
}

function changesBetween(before: object | null, after: object): FieldChange[] {
  return Object.entries(after).flatMap(([field, afterValue]) => {
    if (before === null) return [{ field, before: null, after: afterValue }];
    const beforeValue = Object.getOwnPropertyDescriptor(before, field)?.value;
    return equalValue(beforeValue, afterValue) ? [] : [{ field, before: beforeValue ?? null, after: afterValue }];
  });
}

function displayValue(value: unknown): unknown {
  if (typeof value === "string" && value.length > 180) return `${value.slice(0, 140)}... [${value.length} chars]`;
  return value;
}

function compactChanges(changes: FieldChange[]) {
  return changes.map(({ field, before, after }) => ({ field, before: displayValue(before), after: displayValue(after) }));
}

function duplicateKeys(values: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates].sort();
}

function priceVersion(sourceWorkbook: string): string {
  if ((TDSW_3012_WORKBOOKS as readonly string[]).includes(sourceWorkbook)) return "workbook_3012";
  return sourceWorkbook.endsWith("_R1.xlsx") ? "workbook_R1_2026.1" : "workbook_2026.1";
}

async function requireActiveUser(username: string | undefined, role: string, label: string) {
  if (!username) throw new Error(`--${label}=<username> is required for apply mode.`);
  const user = await prisma.user.findUnique({ where: { username }, select: { id: true, username: true, role: true, isActive: true } });
  if (!user || !user.isActive || user.role !== role) {
    throw new Error(`${label} must identify an active ${role} account.`);
  }
  return user;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const lengthFixesOnly = process.argv.includes("--length-fixes-only");
  const backupReference = option("backup-reference");
  if (apply) {
    const targetServer = option("target-server");
    const targetDatabase = option("target-database");
    if (targetDatabase !== PRICING_DEV_DATABASE_NAME || !targetServer?.trim()) {
      throw new Error(`Apply requires --target-database=${PRICING_DEV_DATABASE_NAME} and the DBA-approved --target-server=<server>.`);
    }
    const identity = await prisma.$queryRaw<Array<{
      databaseName: string | null;
      serverName: string | null;
      machineName: string | null;
    }>>`
      SELECT DB_NAME() AS databaseName,
        CAST(SERVERPROPERTY('ServerName') AS nvarchar(128)) AS serverName,
        CAST(SERVERPROPERTY('MachineName') AS nvarchar(128)) AS machineName
    `;
    const actualIdentity = identity[0] ?? { databaseName: null, serverName: null, machineName: null };
    assertPricingDevImportTarget(actualIdentity, {
      databaseName: targetDatabase,
      serverName: targetServer,
    });
  }
  if (lengthFixesOnly) throw new Error("--length-fixes-only is not supported by the 1225 three-workbook import.");
  const files = await Promise.all(workbookNames.map(async (filename) => ({ filename, buffer: await fs.readFile(sourceWorkbookPath(filename)) })));
  if (files.length !== 3 || files.some((file, index) => file.filename !== workbookNames[index])) {
    throw new Error("This import is restricted to the three approved 1225 workbooks.");
  }
  const eligibility = await loadImportEligibilityManifest();
  const goldenData = JSON.parse(await fs.readFile(path.resolve(process.cwd(), "GOLDEN_TEST_CASES.json"), "utf8")) as {
    sourceFiles: Array<{ workbook: string; sha256: string; bytes: number }>;
  };
  verifyEligibilitySourceWorkbooks(eligibility, files, goldenData.sourceFiles);
  const imported = await parseCostingWorkbooks(files);
  if (!imported.profiles.length) throw new Error("No costing profiles were parsed from the source workbooks.");
  if (imported.warnings.length) throw new Error(`Workbook parsing produced warnings: ${imported.warnings.join("; ")}`);
  const { eligible: eligibleProfiles, excluded: excludedProfiles } = partitionEligibleProfiles(imported.profiles, eligibility);

  const profileKeyDuplicates = duplicateKeys(imported.profiles.map((profile) => `${profile.profileCode}|${profile.profileVersion}`));
  const priceKeyDuplicates = duplicateKeys(imported.prices.map((item) => `${item.materialCode}|${priceVersion(item.sourceWorkbook)}`));
  const profileRowsMissingUnit = eligibleProfiles.filter((profile) => profile.isActive && !profile.unit?.trim()).length;
  const profileRowsWithInvalidCosting = eligibleProfiles.filter((profile) => {
    if (!profile.isActive) return false;
    const hasPrice = (profile.baselineUnitPriceVnd !== null && profile.baselineUnitPriceVnd > 0)
      || (profile.baselineUnitPriceUsd !== null && profile.baselineUnitPriceUsd > 0 && profile.sourceExchangeRate !== null && profile.sourceExchangeRate > 0);
    const hasCost = (profile.baselineCostVnd !== null && profile.baselineCostVnd > 0)
      || (profile.baselineCostUsd !== null && profile.baselineCostUsd > 0 && profile.sourceExchangeRate !== null && profile.sourceExchangeRate > 0);
    return !hasPrice || !hasCost;
  }).length;
  const sourceCatalogCodes = [...new Set(imported.profiles.flatMap((profile) => {
    const bom = JSON.parse(profile.bomJson) as { catalogProductCode?: unknown };
    return typeof bom.catalogProductCode === "string" && bom.catalogProductCode.trim() ? [bom.catalogProductCode.trim()] : [];
  }))].sort();
  const profileVariantsByCatalogCode = new Map<string, Set<string>>();
  const exactProfileVariantKeys: string[] = [];
  for (const profile of imported.profiles) {
    const bom = JSON.parse(profile.bomJson) as { catalogProductCode?: unknown };
    if (typeof bom.catalogProductCode !== "string" || !bom.catalogProductCode.trim()) continue;
    const variant = [profile.productCategory, profile.productName, profile.thicknessMm, profile.widthMm,
      profile.lengthMm, profile.finishType, profile.structureType, profile.woodSpecies].join("|");
    const variants = profileVariantsByCatalogCode.get(bom.catalogProductCode) ?? new Set<string>();
    variants.add(variant);
    profileVariantsByCatalogCode.set(bom.catalogProductCode, variants);
    exactProfileVariantKeys.push(`${bom.catalogProductCode}|${variant}`);
  }
  const duplicateExactProductVariants = duplicateKeys(exactProfileVariantKeys);
  const salesCatalogRows = await prisma.salesProductCatalog.findMany({
    where: { salesSku: { in: sourceCatalogCodes } },
    select: { salesSku: true, isActive: true },
  });
  const activeSalesSkus = new Set(salesCatalogRows.filter((row) => row.isActive).map((row) => row.salesSku));
  const inactiveSalesSkus = new Set(salesCatalogRows.filter((row) => !row.isActive).map((row) => row.salesSku));
  const importValidation = {
    exactWorkbookSet: files.map((file) => file.filename),
    profileKeyDuplicates,
    priceKeyDuplicates,
    productCodes: sourceCatalogCodes.length,
    productCodesWithMultipleProfileVariants: [...profileVariantsByCatalogCode.values()].filter((variants) => variants.size > 1).length,
    duplicateExactProductVariants,
    activeProfilesMissingUnit: profileRowsMissingUnit,
    activeProfilesWithInvalidCostOrPrice: profileRowsWithInvalidCosting,
    pricesMissingUnit: imported.prices.filter((item) => !item.unit.trim()).length,
    pricesNonPositive: imported.prices.filter((item) =>
      [item.unitPriceVnd, item.unitPriceUsd].some((price) => price !== null && price <= 0)).length,
    zeroPriceRowsDrafted: imported.prices.filter((item) => !isEligiblePriceForActivation(item)).length,
    profileReadiness: {
      ready: eligibleProfiles.length,
      blocked: excludedProfiles.filter((item) => item.readiness === "BLOCKED").length,
      needsBusinessConfirmation: excludedProfiles.filter((item) => item.readiness === "NEEDS_BUSINESS_CONFIRMATION").length,
      excludedFromImport: excludedProfiles.length,
    },
    salesProductCatalog: {
      activeMatches: activeSalesSkus.size,
      inactiveMatches: inactiveSalesSkus.size,
      unmatchedProductCodes: sourceCatalogCodes.filter((code) => !activeSalesSkus.has(code) && !inactiveSalesSkus.has(code)),
    },
  };
  if (apply && (profileKeyDuplicates.length || priceKeyDuplicates.length || duplicateExactProductVariants.length
    || profileRowsMissingUnit || profileRowsWithInvalidCosting)) {
    throw new Error("Import blocked by duplicate keys/variants or active profiles with invalid unit/costing data. Review dry-run validation first.");
  }

  const existingPrices = await prisma.priceBank.findMany({
    where: { materialCode: { in: [...new Set(imported.prices.map((item) => item.materialCode))] } },
  });
  const existingProfiles = await prisma.productCostingProfile.findMany({
    where: { profileCode: { in: [...new Set(imported.profiles.map((profile) => profile.profileCode))] } },
  });
  const priceByKey = new Map(existingPrices.map((row) => [`${row.materialCode}|${row.priceVersion}`, row]));
  const profileByKey = new Map(existingProfiles.map((row) => [`${row.profileCode}|${row.profileVersion}`, row]));
  const eligibleProfileKeys = new Set(eligibleProfiles.map((profile) => `${profile.profileCode}|${profile.profileVersion}`));
  const ineligibleExistingActiveProfiles = existingProfiles.filter((profile) =>
    profile.status === DataStatus.ACTIVE && profile.isActive
    && !eligibleProfileKeys.has(`${profile.profileCode}|${profile.profileVersion}`)
    && workbookNames.includes(profile.sourceWorkbook as typeof workbookNames[number]));
  if (apply && ineligibleExistingActiveProfiles.length) {
    throw new Error("Import blocked: existing active workbook profiles are outside the READY allow-list. Quarantine them through a separately reviewed process first.");
  }

  const priceChanges = imported.prices.flatMap((item) => {
    const version = priceVersion(item.sourceWorkbook);
    const existing = priceByKey.get(`${item.materialCode}|${version}`) ?? null;
    const published = isEligiblePriceForActivation(item);
    const next = {
      materialName: item.materialName, unit: item.unit,
      unitPriceVnd: item.unitPriceVnd, unitPriceUsd: item.unitPriceUsd,
      priceCurrency: item.priceCurrency, materialGroup: item.materialGroup,
      sourceWorkbook: item.sourceWorkbook, sourceWorksheet: item.sourceWorksheet, sourceCell: item.sourceCell,
      status: published ? DataStatus.ACTIVE : DataStatus.DRAFT, isActive: published,
    };
    const changes = changesBetween(existing, next);
    return changes.length ? [{ item, version, existing, changes, next }] : [];
  });
  const profileChanges = eligibleProfiles.flatMap((profile) => {
    const existing = profileByKey.get(`${profile.profileCode}|${profile.profileVersion}`) ?? null;
    const changes = changesBetween(existing, profile);
    return changes.length ? [{ profile, existing, changes }] : [];
  });
  const lengthCorrections = imported.profiles.flatMap((profile) => {
    if (!derivedLengthWorkbooks.has(profile.sourceWorkbook) || profile.lengthMm !== null) return [];
    const calculation = JSON.parse(profile.calculationJson) as { headerLabels?: unknown[]; sourceValues?: unknown[] };
    const bom = JSON.parse(profile.bomJson) as { formulaCells?: Array<{ address?: string }> };
    const hasFormulaYield = /m2/i.test(String(calculation.headerLabels?.[4] ?? ""))
      && typeof calculation.sourceValues?.[4] === "number"
      && bom.formulaCells?.some((cell) => cell.address === `E${profile.sourceRow}`) === true;
    if (!hasFormulaYield) return [];
    const existing = profileByKey.get(`${profile.profileCode}|${profile.profileVersion}`) ?? null;
    return existing && existing.lengthMm !== null ? [{ profile, existing }] : [];
  });
  const effectivePriceChanges = lengthFixesOnly ? [] : priceChanges;
  const effectiveProfileChanges = lengthFixesOnly ? [] : profileChanges;
  const effectiveLengthCorrections = lengthFixesOnly ? lengthCorrections : [];

  const profileLengthChanges = lengthFixesOnly ? lengthCorrections
    : profileChanges.filter(({ existing, changes }) => existing !== null
      && changes.some(({ field }) => field === "lengthMm"));
  const lengthChangesByWorkbook = Object.fromEntries([...new Set(profileLengthChanges.map(({ profile }) => profile.sourceWorkbook))]
    .map((filename) => [filename, profileLengthChanges.filter(({ profile }) => profile.sourceWorkbook === filename).length]));
  const priceChangeDetails = effectivePriceChanges.map(({ item, version, existing, changes }) => ({
    entity: "PriceBank", key: `${item.materialCode}@${version}`, action: existing ? "UPDATE" : "CREATE",
    fields: compactChanges(changes),
  }));
  const profileChangeDetails = lengthFixesOnly
    ? effectiveLengthCorrections.map(({ profile, existing }) => ({
      entity: "ProductCostingProfile", key: `${profile.profileCode}@${profile.profileVersion}`, action: "UPDATE",
      source: `${profile.sourceWorkbook}/${profile.sourceWorksheet}!${profile.sourceRow}`,
      fields: [{ field: "lengthMm", before: existing.lengthMm, after: null }],
    }))
    : effectiveProfileChanges.map(({ profile, existing, changes }) => ({
      entity: "ProductCostingProfile", key: `${profile.profileCode}@${profile.profileVersion}`,
      action: existing ? "UPDATE" : "CREATE", source: `${profile.sourceWorkbook}/${profile.sourceWorksheet}!${profile.sourceRow}`,
      fields: compactChanges(changes),
    }));
  const profilePreviewLimit = lengthFixesOnly ? profileChangeDetails.length : 50;
  const review = {
    mode: apply ? "APPLY_REQUESTED" : "DRY_RUN",
    lengthFixesOnly,
    batchId: randomUUID(),
    backupReference: backupReference ?? null,
    requiredApprovals: [
      "SYSTEM_ADMIN actor",
      ...(effectivePriceChanges.length || effectiveProfileChanges.length || effectiveLengthCorrections.length ? ["PRICING_MANAGER"] : []),
      ...(effectiveProfileChanges.length || effectiveLengthCorrections.length ? ["TECH_MANAGER"] : []),
    ],
    workbooks: files.map((file) => file.filename),
    existingActiveProfilesOutsideReadyAllowList: ineligibleExistingActiveProfiles.map((profile) =>
      `${profile.profileCode}@${profile.profileVersion}`),
    priceBank: {
      parsed: imported.prices.length,
      changed: effectivePriceChanges.length,
      created: effectivePriceChanges.filter(({ existing }) => !existing).length,
      updated: effectivePriceChanges.filter(({ existing }) => Boolean(existing)).length,
      unchanged: imported.prices.length - effectivePriceChanges.length,
    },
    productCostingProfiles: {
      parsed: imported.profiles.length,
      eligibleForImport: eligibleProfiles.length,
      excludedByReadiness: excludedProfiles.length,
      changed: lengthFixesOnly ? effectiveLengthCorrections.length : effectiveProfileChanges.length,
      created: lengthFixesOnly ? 0 : effectiveProfileChanges.filter(({ existing }) => !existing).length,
      updated: lengthFixesOnly ? effectiveLengthCorrections.length : effectiveProfileChanges.filter(({ existing }) => Boolean(existing)).length,
      unchanged: eligibleProfiles.length - (lengthFixesOnly ? effectiveLengthCorrections.length : effectiveProfileChanges.length),
      activeFromSource: imported.profiles.filter((profile) => profile.isActive).length,
      activeAndEligibleFromSource: eligibleProfiles.filter((profile) => profile.isActive).length,
    },
    importValidation,
    lengthMmChangesByWorkbook: lengthChangesByWorkbook,
    changePreviews: {
      priceBank: priceChangeDetails.slice(0, 20),
      productCostingProfiles: profileChangeDetails.slice(0, profilePreviewLimit),
    },
    omittedChanges: {
      priceBank: Math.max(0, priceChangeDetails.length - 20),
      productCostingProfiles: Math.max(0, profileChangeDetails.length - profilePreviewLimit),
    },
    warnings: imported.warnings,
  };
  console.log(JSON.stringify(review, null, 2));

  if (!apply) {
    console.log("Dry run only. No database rows were written. Re-run with --apply only after reviewing this diff and verifying the backup.");
    return;
  }
  if (!backupReference?.trim()) throw new Error("--backup-reference=<verified backup identifier> is required for apply mode.");
  if (!effectivePriceChanges.length && !effectiveProfileChanges.length && !effectiveLengthCorrections.length) {
    console.log("No changes to apply.");
    return;
  }

  const actor = await requireActiveUser(option("actor"), "SYSTEM_ADMIN", "actor");
  const pricingApprover = effectivePriceChanges.length || effectiveProfileChanges.length || effectiveLengthCorrections.length
    ? await requireActiveUser(option("pricing-approver"), "PRICING_MANAGER", "pricing-approver")
    : null;
  const technicalApprover = effectiveProfileChanges.length || effectiveLengthCorrections.length
    ? await requireActiveUser(option("technical-approver"), "TECH_MANAGER", "technical-approver")
    : null;
  if (pricingApprover && pricingApprover.id === actor.id) throw new Error("The importer actor cannot approve the pricing changes.");
  if (technicalApprover && technicalApprover.id === actor.id) throw new Error("The importer actor cannot approve technical changes.");

  let priceCreated = 0;
  let priceUpdated = 0;
  let profileCreated = 0;
  let profileUpdated = 0;
  let lengthMmCleared = 0;
  const batchId = review.batchId;
  await prisma.$transaction(async (tx) => {
    for (const { item, version, existing: reviewedPrice } of effectivePriceChanges) {
      const where = { materialCode_priceVersion: { materialCode: item.materialCode, priceVersion: version } };
      const existing = await tx.priceBank.findUnique({ where });
      if ((existing === null) !== (reviewedPrice === null)
        || (existing && reviewedPrice && existing.updatedAt.getTime() !== reviewedPrice.updatedAt.getTime())) {
        throw new Error(`PriceBank changed after diff review: ${item.materialCode}@${version}`);
      }
      if (existing && reviewedPrice && changesBetween(existing, {
        materialName: item.materialName, unit: item.unit, unitPriceVnd: item.unitPriceVnd, unitPriceUsd: item.unitPriceUsd,
        priceCurrency: item.priceCurrency, materialGroup: item.materialGroup, sourceWorkbook: item.sourceWorkbook,
        sourceWorksheet: item.sourceWorksheet, sourceCell: item.sourceCell,
        status: isEligiblePriceForActivation(item) ? DataStatus.ACTIVE : DataStatus.DRAFT,
        isActive: isEligiblePriceForActivation(item),
      }).length === 0) continue;

      const published = isEligiblePriceForActivation(item);
      if (existing && (existing.unit !== item.unit || existing.unitPriceVnd !== item.unitPriceVnd
        || existing.unitPriceUsd !== item.unitPriceUsd || existing.priceCurrency !== item.priceCurrency)) {
        await tx.priceHistory.create({ data: {
          priceBankId: existing.id, materialCode: item.materialCode,
          oldUnitPriceVnd: existing.unitPriceVnd, newUnitPriceVnd: item.unitPriceVnd,
          oldUnitPriceUsd: existing.unitPriceUsd, newUnitPriceUsd: item.unitPriceUsd,
          oldCurrency: existing.priceCurrency, newCurrency: item.priceCurrency,
          oldUnit: existing.unit, newUnit: item.unit, changedByUserId: pricingApprover!.id,
        } });
      }
      await tx.priceBank.upsert({
        where,
        update: {
          materialName: item.materialName, unit: item.unit, unitPriceVnd: item.unitPriceVnd, unitPriceUsd: item.unitPriceUsd,
          priceCurrency: item.priceCurrency, materialGroup: item.materialGroup,
          sourceWorkbook: item.sourceWorkbook, sourceWorksheet: item.sourceWorksheet, sourceCell: item.sourceCell,
          status: published ? DataStatus.ACTIVE : DataStatus.DRAFT, isActive: published, approvedById: published ? pricingApprover!.id : null,
        },
        create: {
          materialCode: item.materialCode, materialName: item.materialName, unit: item.unit,
          unitPriceVnd: item.unitPriceVnd, unitPriceUsd: item.unitPriceUsd, priceCurrency: item.priceCurrency,
          materialGroup: item.materialGroup, sourceWorkbook: item.sourceWorkbook, sourceWorksheet: item.sourceWorksheet,
          sourceCell: item.sourceCell, priceVersion: version, status: published ? DataStatus.ACTIVE : DataStatus.DRAFT,
          isActive: published, createdById: actor.id, approvedById: published ? pricingApprover!.id : null,
        },
      });
      if (existing) priceUpdated++; else priceCreated++;
    }

    for (const { profile, existing: reviewedProfile } of effectiveProfileChanges) {
      const where = { profileCode_profileVersion: { profileCode: profile.profileCode, profileVersion: profile.profileVersion } };
      const existing = await tx.productCostingProfile.findUnique({ where });
      if ((existing === null) !== (reviewedProfile === null)
        || (existing && reviewedProfile && existing.updatedAt.getTime() !== reviewedProfile.updatedAt.getTime())) {
        throw new Error(`ProductCostingProfile changed after diff review: ${profile.profileCode}@${profile.profileVersion}`);
      }
      if (existing && reviewedProfile && changesBetween(existing, profile).length === 0) continue;
      const changed = changesBetween(existing, profile);
      const saved = await tx.productCostingProfile.upsert({ where, update: profile, create: { ...profile } });
      await tx.productCostingProfileAudit.create({ data: {
        profileId: saved.id, profileCode: profile.profileCode, profileVersion: profile.profileVersion,
        action: existing ? "UPDATED" : "CREATED", sourceWorkbook: profile.sourceWorkbook,
        sourceWorksheet: profile.sourceWorksheet, sourceRow: profile.sourceRow,
        importBatchId: batchId, backupReference: backupReference!.trim(),
        oldValuesJson: existing ? JSON.stringify(Object.fromEntries(changed.map(({ field, before }) => [field, before]))) : null,
        newValuesJson: JSON.stringify(Object.fromEntries(changed.map(({ field, after }) => [field, after]))),
        changedByUserId: actor.id, technicalApproverUserId: technicalApprover!.id,
        pricingApproverUserId: pricingApprover!.id,
      } });
      if (existing) profileUpdated++; else profileCreated++;
    }
    for (const { profile, existing: reviewedProfile } of effectiveLengthCorrections) {
      const where = { profileCode_profileVersion: { profileCode: profile.profileCode, profileVersion: profile.profileVersion } };
      const existing = await tx.productCostingProfile.findUnique({ where });
      if (!existing || existing.updatedAt.getTime() !== reviewedProfile.updatedAt.getTime()
        || existing.lengthMm !== reviewedProfile.lengthMm || existing.lengthMm === null) {
        throw new Error(`ProductCostingProfile changed after length correction review: ${profile.profileCode}@${profile.profileVersion}`);
      }
      const updated = await tx.productCostingProfile.update({ where, data: { lengthMm: null } });
      await tx.productCostingProfileAudit.create({ data: {
        profileId: updated.id, profileCode: profile.profileCode, profileVersion: profile.profileVersion,
        action: "UPDATED", sourceWorkbook: profile.sourceWorkbook,
        sourceWorksheet: profile.sourceWorksheet, sourceRow: profile.sourceRow,
        importBatchId: batchId, backupReference: backupReference!.trim(),
        oldValuesJson: JSON.stringify({ lengthMm: existing.lengthMm }), newValuesJson: JSON.stringify({ lengthMm: null }),
        changedByUserId: actor.id, technicalApproverUserId: technicalApprover!.id,
        pricingApproverUserId: pricingApprover!.id,
      } });
      profileUpdated++;
      lengthMmCleared++;
    }
  }, { timeout: 120_000, maxWait: 10_000 });

  console.log(JSON.stringify({
    mode: "APPLIED", batchId, backupReference,
    priceBank: { created: priceCreated, updated: priceUpdated },
    productCostingProfiles: { created: profileCreated, updated: profileUpdated },
    lengthMmCleared,
    actor: actor.username, technicalApprover: technicalApprover?.username ?? null,
    pricingApprover: pricingApprover?.username ?? null,
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Costing workbook import failed");
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
