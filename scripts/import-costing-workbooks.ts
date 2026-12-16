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
import { TDSW_LEGACY_WORKBOOKS, TDSW_RUNTIME_WORKBOOKS } from "../src/shared/tdswCatalog";
import { parseCostingWorkbooks } from "../src/server/services/costingWorkbook";
import { sourceWorkbooksDirectory } from "../src/server/services/sourceWorkbookPaths";

const prisma = new PrismaClient();
const workbookNames = [...TDSW_RUNTIME_WORKBOOKS];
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

function priceVersion(sourceWorkbook: string): string {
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
  const root = sourceWorkbooksDirectory();
  const files = await Promise.all(workbookNames.map(async (filename) => ({ filename, buffer: await fs.readFile(path.join(root, filename)) })));
  const imported = await parseCostingWorkbooks(files);
  if (!imported.profiles.length) throw new Error("No costing profiles were parsed from the source workbooks.");

  const existingPrices = await prisma.priceBank.findMany({
    where: { materialCode: { in: [...new Set(imported.prices.map((item) => item.materialCode))] } },
  });
  const existingProfiles = await prisma.productCostingProfile.findMany({
    where: { profileCode: { in: [...new Set(imported.profiles.map((profile) => profile.profileCode))] } },
  });
  const priceByKey = new Map(existingPrices.map((row) => [`${row.materialCode}|${row.priceVersion}`, row]));
  const profileByKey = new Map(existingProfiles.map((row) => [`${row.profileCode}|${row.profileVersion}`, row]));

  const priceChanges = imported.prices.flatMap((item) => {
    const version = priceVersion(item.sourceWorkbook);
    const existing = priceByKey.get(`${item.materialCode}|${version}`) ?? null;
    const published = item.unitPriceVnd !== null || item.unitPriceUsd !== null;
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
  const profileChanges = imported.profiles.flatMap((profile) => {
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
    : profileChanges.filter(({ changes }) => changes.some(({ field }) => field === "lengthMm"));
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
    priceBank: { parsed: imported.prices.length, changed: effectivePriceChanges.length,
      unchanged: imported.prices.length - effectivePriceChanges.length },
    productCostingProfiles: {
      parsed: imported.profiles.length,
      changed: lengthFixesOnly ? effectiveLengthCorrections.length : effectiveProfileChanges.length,
      unchanged: imported.profiles.length - (lengthFixesOnly ? effectiveLengthCorrections.length : effectiveProfileChanges.length),
      activeFromSource: imported.profiles.filter((profile) => profile.isActive).length,
    },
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
        status: item.unitPriceVnd !== null || item.unitPriceUsd !== null ? DataStatus.ACTIVE : DataStatus.DRAFT,
        isActive: item.unitPriceVnd !== null || item.unitPriceUsd !== null,
      }).length === 0) continue;

      const published = item.unitPriceVnd !== null || item.unitPriceUsd !== null;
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
