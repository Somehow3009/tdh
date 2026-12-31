import "dotenv/config";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { TDSW_3012_WORKBOOKS } from "../src/shared/tdswCatalog";
import { tdswSpecificationLengthChoices, tdswSupportedTreatments } from "../src/shared/tdswProductSpecifications";
import { parseTdswProductSpecifications } from "../src/server/services/tdswProductSpecifications";
import { loadImportEligibilityManifest } from "../src/server/services/importEligibility";
import {
  productSpecificationPriceMappings,
  type CostingProfileMappingSource,
} from "../src/server/services/productSpecificationMapping";
import {
  assertPricingDevImportTarget,
  PRICING_DEV_DATABASE_NAME,
} from "../src/server/services/importTargetSafety";

const prisma = new PrismaClient();
const sourceWorkbook = "2026_Bang quy cách TD SHIELDWOOD.xlsx";
const sourcePath = path.resolve(process.cwd(), "docs", "qa", sourceWorkbook);
const APPROVED_COMPANY_DATABASE_NAME = "DTHPortal";
const APPROVED_COMPANY_SERVER_NAME = "tdhportalvm";

function option(name: string): string | undefined {
  return process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function specificationVersion(sha256: string): string {
  return `sha256:${sha256}`;
}

function requiredText(value: string, label: string): string {
  const text = value.trim();
  if (!text) throw new Error(`${label} must not be blank`);
  return text;
}

function preparedSpecification(specification: Awaited<ReturnType<typeof parseTdswProductSpecifications>>[number],
  sha256: string) {
  const lengthOptions = tdswSpecificationLengthChoices(specification);
  const isReady = specification.thicknessMm !== null
    && specification.finishedWidthMm !== null
    && lengthOptions.length > 0;
  return {
    productCode: specification.productCode,
    productCategory: specification.productCategory,
    productName: requiredText(specification.productName, `${specification.sourceWorksheet}!B${specification.sourceRow}`),
    structureType: null,
    woodSpecies: specification.woodMaterial.trim() || null,
    thicknessMm: specification.thicknessMm,
    finishedWidthMm: specification.finishedWidthMm,
    overallWidthMm: specification.overallWidthMm,
    lengthMm: lengthOptions.length === 1 ? lengthOptions[0] : null,
    lengthSpecification: specification.lengthSpecification.trim(),
    lengthOptionsJson: JSON.stringify(lengthOptions),
    finishLayer: specification.finishLayer.trim() || null,
    treatment: specification.treatment.trim() || null,
    treatmentOptionsJson: JSON.stringify(tdswSupportedTreatments(specification)),
    surfaceOptionsJson: JSON.stringify(specification.surfaceOptions),
    application: specification.application.trim() || null,
    imageCode: specification.imageCode,
    sourceWorkbook,
    sourceWorkbookSha256: sha256,
    sourceWorksheet: specification.sourceWorksheet,
    sourceRow: specification.sourceRow,
    specificationVersion: specificationVersion(sha256),
    status: isReady ? "ACTIVE" : "DRAFT",
    isActive: isReady,
  };
}

function differs(existing: Record<string, unknown>, next: Record<string, unknown>, fields: string[]) {
  return fields.some((field) => existing[field] !== next[field]);
}

async function requireActiveUser(username: string | undefined, role: string, label: string) {
  if (!username) throw new Error(`--${label}=<username> is required for apply mode.`);
  const user = await prisma.user.findUnique({
    where: { username },
    select: { id: true, username: true, role: true, isActive: true },
  });
  if (!user || !user.isActive || user.role !== role) {
    throw new Error(`${label} must identify an active ${role} account.`);
  }
  return user;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const approvedCompanyTargetNoBackup = process.argv.includes("--approved-company-target-no-backup");
  const backupReference = option("backup-reference")?.trim();
  const expectedSha256 = option("expected-sha256")?.trim().toLocaleLowerCase("en-US");

  if (apply) {
    const targetDatabase = option("target-database");
    const targetServer = option("target-server")?.trim();
    if (!expectedSha256) {
      throw new Error("Apply requires the reviewed --expected-sha256 from dry-run.");
    }
    const approvedCompanyTarget = approvedCompanyTargetNoBackup
      && targetDatabase?.toLocaleLowerCase("en-US") === APPROVED_COMPANY_DATABASE_NAME.toLocaleLowerCase("en-US")
      && targetServer?.toLocaleLowerCase("en-US") === APPROVED_COMPANY_SERVER_NAME.toLocaleLowerCase("en-US");
    if (!approvedCompanyTarget
      && (targetDatabase !== PRICING_DEV_DATABASE_NAME || !targetServer || !backupReference)) {
      throw new Error(`Apply requires --target-database=${PRICING_DEV_DATABASE_NAME}, a DBA-approved --target-server, a verified --backup-reference, or the explicit approved-company fast-track flags.`);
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
    const actual = identity[0] ?? { databaseName: null, serverName: null, machineName: null };
    if (approvedCompanyTarget) {
      if (actual.databaseName?.toLocaleLowerCase("en-US") !== APPROVED_COMPANY_DATABASE_NAME.toLocaleLowerCase("en-US")
        || actual.serverName?.toLocaleLowerCase("en-US") !== APPROVED_COMPANY_SERVER_NAME.toLocaleLowerCase("en-US")) {
        throw new Error("Refusing fast-track import: connected SQL Server identity does not match approved tdhportalvm/DTHPortal.");
      }
    } else {
      assertPricingDevImportTarget(actual, { databaseName: targetDatabase, serverName: targetServer });
    }
  }

  const workbookBytes = await readFile(sourcePath);
  const sha256 = createHash("sha256").update(workbookBytes).digest("hex");
  if (expectedSha256 && expectedSha256 !== sha256) {
    throw new Error("The specification workbook changed after the reviewed dry-run.");
  }
  const specifications = await parseTdswProductSpecifications(workbookBytes);
  const sourceRows = new Set(specifications.map((specification) =>
    `${specification.sourceWorksheet}|${specification.sourceRow}`));
  if (sourceRows.size !== specifications.length) {
    throw new Error("The specification workbook contains duplicate source sheet/row records.");
  }
  const specificationRows = specifications.map((specification) => preparedSpecification(specification, sha256));
  const uniqueProductCodes = new Set(specificationRows.map((specification) => specification.productCode));

  const eligibility = await loadImportEligibilityManifest();
  const readyProfiles = new Set(eligibility.cases.filter((item) => item.readiness === "READY")
    .map((item) => `${item.profileCode}|${item.profileVersion}`));
  const costingProfiles = await prisma.productCostingProfile.findMany({
    where: {
      sourceWorkbook: { in: [...TDSW_3012_WORKBOOKS] },
      status: "ACTIVE",
      isActive: true,
    },
    select: {
      id: true, profileCode: true, profileVersion: true, productCategory: true, finishType: true,
      thicknessMm: true, widthMm: true, lengthMm: true, status: true, isActive: true,
      baselineUnitPriceVnd: true, baselineUnitPriceUsd: true, baselineCostVnd: true, baselineCostUsd: true,
      sourceExchangeRate: true, bomJson: true, unit: true, sourceWorkbook: true,
    },
  });
  const eligibleCostingProfiles = costingProfiles.filter((profile) =>
    readyProfiles.has(`${profile.profileCode}|${profile.profileVersion}`));
  const mappings = productSpecificationPriceMappings(specifications, eligibleCostingProfiles);
  const profilesByMappingKey = new Map<string, Set<string>>();
  for (const mapping of mappings) {
    const key = `${mapping.productCode}|${mapping.mappedLengthMm}|${mapping.finishingOption}`;
    const values = profilesByMappingKey.get(key) ?? new Set<string>();
    values.add(`${mapping.profileCode}|${mapping.effectiveVersion}`);
    profilesByMappingKey.set(key, values);
  }
  const ambiguousSelections = [...profilesByMappingKey.entries()]
    .filter(([, profiles]) => profiles.size > 1)
    .map(([selection]) => selection);
  const expectedSelections = specificationRows.flatMap((specification, index) => {
    const source = specifications[index];
    return tdswSpecificationLengthChoices(source).flatMap((lengthMm) =>
      ["UNFINISHED", "FINISHED"].map((finishingOption) =>
        `${specification.productCode}|${lengthMm}|${finishingOption}`));
  });
  const mappedSelectionKeys = new Set(profilesByMappingKey.keys());
  const unconfiguredSelections = expectedSelections.filter((selection) => !mappedSelectionKeys.has(selection));
  const tableState = await prisma.$queryRaw<Array<{ productSpecificationExists: number; mappingTableExists: number }>>`
    SELECT
      CASE WHEN OBJECT_ID(N'dbo.ProductSpecification', N'U') IS NULL THEN 0 ELSE 1 END AS productSpecificationExists,
      CASE WHEN OBJECT_ID(N'dbo.ProductSpecificationCostingProfile', N'U') IS NULL THEN 0 ELSE 1 END AS mappingTableExists
  `;
  const tablesExist = tableState[0]?.productSpecificationExists === 1
    && tableState[0]?.mappingTableExists === 1;
  const currentCount = tablesExist
    ? await prisma.productSpecification.count({ where: { sourceWorkbook } })
    : null;

  const preview = {
    mode: apply ? "APPLY_REQUESTED" : "DRY_RUN",
    targetMode: !apply ? "DRY_RUN"
      : approvedCompanyTargetNoBackup ? "APPROVED_COMPANY_FAST_TRACK_WITHOUT_BACKUP" : "PRICING_DEV",
    sourceWorkbook,
    sourceWorkbookSha256: sha256,
    specificationVersion: specificationVersion(sha256),
    specificationRows: specificationRows.length,
    distinctProductCodes: uniqueProductCodes.size,
    sourceSheets: [...new Set(specificationRows.map((specification) => specification.sourceWorksheet))],
    rowsMissingThickness: specificationRows.filter((specification) => specification.thicknessMm === null).length,
    rowsMissingWidth: specificationRows.filter((specification) => specification.finishedWidthMm === null).length,
    rowsWithoutResolvedPhysicalLength: specificationRows.filter((specification) =>
      JSON.parse(specification.lengthOptionsJson).length === 0).length,
    blockedSpecifications: specificationRows.filter((specification) =>
      specification.status !== "ACTIVE" || !specification.isActive).length,
    activeSpecifications: specificationRows.filter((specification) =>
      specification.status === "ACTIVE" && specification.isActive).length,
    activeEligibleCostingProfiles: eligibleCostingProfiles.length,
    costingMappings: mappings.length,
    distinctMappedCostingProfiles: new Set(mappings.map((mapping) => String(mapping.productCostingProfileId))).size,
    ambiguousSelections,
    unconfiguredSelections,
    existingProductSpecifications: currentCount,
    schemaTablesPresent: tablesExist,
  };
  console.log(JSON.stringify(preview, null, 2));
  if (!apply) {
    console.log("Dry run only. No database rows were written.");
    return;
  }
  if (!tablesExist) throw new Error("Product specification tables are missing; apply the reviewed additive migration first.");
  if (ambiguousSelections.length > 0) {
    throw new Error(`Import blocked: ${ambiguousSelections.length} exact product/length/finishing selections map to multiple profiles.`);
  }

  const actor = await requireActiveUser(option("actor"), "SYSTEM_ADMIN", "actor");
  const pricingApprover = await requireActiveUser(option("pricing-approver"), "PRICING_MANAGER", "pricing-approver");
  const technicalApprover = await requireActiveUser(option("technical-approver"), "TECH_MANAGER", "technical-approver");
  if (pricingApprover.id === actor.id || technicalApprover.id === actor.id
    || pricingApprover.id === technicalApprover.id) {
    throw new Error("The importer actor, pricing approver, and technical approver must be distinct accounts.");
  }
  let insertedSpecifications = 0;
  let updatedSpecifications = 0;
  let insertedMappings = 0;
  let updatedMappings = 0;
  await prisma.$transaction(async (tx) => {
    const previousVersions = await tx.productSpecification.findMany({
      where: { sourceWorkbook, isActive: true, specificationVersion: { not: specificationVersion(sha256) } },
      select: { id: true },
    });
    const previousIds = previousVersions.map((row) => row.id);
    if (previousIds.length > 0) {
      await tx.productSpecificationCostingProfile.updateMany({
        where: { productSpecificationId: { in: previousIds }, isActive: true },
        data: { isActive: false, status: "ARCHIVED" },
      });
      await tx.productSpecification.updateMany({
        where: { id: { in: previousIds }, isActive: true },
        data: { isActive: false, status: "ARCHIVED" },
      });
    }

    const savedSpecifications = new Map<string, bigint>();
    for (const next of specificationRows) {
      const where = {
        sourceWorkbook_sourceWorksheet_sourceRow_specificationVersion: {
          sourceWorkbook,
          sourceWorksheet: next.sourceWorksheet,
          sourceRow: next.sourceRow,
          specificationVersion: next.specificationVersion,
        },
      };
      const existingBySource = await tx.productSpecification.findUnique({ where });
      const needsUpdate = existingBySource !== null
        && differs(existingBySource as unknown as Record<string, unknown>, next, [
          "productCode", "productCategory", "productName", "structureType", "woodSpecies", "thicknessMm",
          "finishedWidthMm", "overallWidthMm", "lengthMm", "lengthSpecification", "lengthOptionsJson",
          "finishLayer", "treatment", "treatmentOptionsJson", "surfaceOptionsJson", "application", "imageCode",
          "sourceWorkbookSha256", "status", "isActive",
        ]);
      const saved = existingBySource
        ? needsUpdate
          ? await tx.productSpecification.update({ where: { id: existingBySource.id }, data: next })
          : existingBySource
        : await tx.productSpecification.create({ data: next });
      if (existingBySource) {
        if (needsUpdate) updatedSpecifications++;
      } else {
        insertedSpecifications++;
      }
      const source = `${next.sourceWorksheet}|${next.sourceRow}`;
      savedSpecifications.set(source, saved.id);
    }

    const currentSpecificationIds = [...savedSpecifications.values()];
    const wantedMappingKeys = new Set(mappings.map((mapping) =>
      `${savedSpecifications.get(`${mapping.sourceWorksheet}|${mapping.sourceRow}`)}|${mapping.mappedLengthMm}|${mapping.finishingOption}|${mapping.effectiveVersion}|${mapping.productCostingProfileId}`));
    const oldMappings = currentSpecificationIds.length
      ? await tx.productSpecificationCostingProfile.findMany({
        where: { productSpecificationId: { in: currentSpecificationIds }, isActive: true },
        select: { id: true, productSpecificationId: true, productCostingProfileId: true, mappedLengthMm: true,
          finishingOption: true, effectiveVersion: true },
      })
      : [];
    const staleIds = oldMappings.filter((mapping) => !wantedMappingKeys.has(
      `${mapping.productSpecificationId}|${mapping.mappedLengthMm}|${mapping.finishingOption}|${mapping.effectiveVersion}|${mapping.productCostingProfileId}`,
    )).map((mapping) => mapping.id);
    if (staleIds.length > 0) {
      await tx.productSpecificationCostingProfile.updateMany({
        where: { id: { in: staleIds } },
        data: { isActive: false, status: "ARCHIVED" },
      });
    }

    for (const mapping of mappings) {
      const productSpecificationId = savedSpecifications.get(`${mapping.sourceWorksheet}|${mapping.sourceRow}`);
      if (!productSpecificationId) throw new Error(`Missing imported specification row for ${mapping.productCode}`);
      const where = {
        productSpecificationId_mappedLengthMm_finishingOption_effectiveVersion_productCostingProfileId: {
          productSpecificationId,
          mappedLengthMm: mapping.mappedLengthMm,
          finishingOption: mapping.finishingOption,
          effectiveVersion: mapping.effectiveVersion,
          productCostingProfileId: BigInt(mapping.productCostingProfileId),
        },
      };
      const existing = await tx.productSpecificationCostingProfile.findUnique({ where });
      const data = {
        productSpecificationId,
        productCostingProfileId: BigInt(mapping.productCostingProfileId),
        mappedLengthMm: mapping.mappedLengthMm,
        finishingOption: mapping.finishingOption,
        effectiveVersion: mapping.effectiveVersion,
        lengthMatchPolicy: mapping.lengthMatchPolicy,
        status: "ACTIVE",
        isActive: true,
      };
      if (!existing) {
        await tx.productSpecificationCostingProfile.create({ data });
        insertedMappings++;
      } else if (existing.lengthMatchPolicy !== data.lengthMatchPolicy
        || existing.status !== data.status || existing.isActive !== data.isActive) {
        await tx.productSpecificationCostingProfile.update({ where: { id: existing.id }, data });
        updatedMappings++;
      }
    }
  }, { timeout: 120_000, maxWait: 10_000 });

  console.log(JSON.stringify({
    mode: "APPLIED",
    sourceWorkbookSha256: sha256,
    specifications: { inserted: insertedSpecifications, updated: updatedSpecifications },
    costingMappings: { inserted: insertedMappings, updated: updatedMappings },
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Product specification import failed");
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
