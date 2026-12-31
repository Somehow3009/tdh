# Phase 4B - Database Setup Plan

**Status:** Preparation only. No database creation, migration, seed, backup, restore, or import was run.

## Preconditions

Do not execute the sample DDL or later commands until IT/DBA confirms a dedicated, isolated development SQL Server instance and authorizes the target. The current company SQL Server is not an approved target for this work.

Required approvals and facts:

1. Confirm server/instance identity and network separation from production and `DTHPortal`.
2. Confirm SQL Server edition/version support, default data/log paths, collation, storage, backup retention, and access policy.
3. Approve a unique development database `DTHPortal_PricingDev`.
4. Provision separate temporary migration/import and restricted runtime identities; deliver credentials only through a secret store.
5. Create a fresh backup and demonstrate restore to a separate recovery target.
6. Resolve source catalog mappings and specify which approved Sales users/test identities are needed.

## Database creation SQL (not executed)

Run only by an authorized DBA after connecting explicitly to the approved, separate development instance. This intentionally refuses to reuse an existing database; it has no drop, alter, or overwrite behavior.

```sql
USE [master];
GO

IF DB_ID(N'DTHPortal_PricingDev') IS NOT NULL
    THROW 51000, 'DTHPortal_PricingDev already exists; stop and inspect the target.', 1;
GO

CREATE DATABASE [DTHPortal_PricingDev];
GO
```

The DBA must validate the instance's defaults and apply the organization's approved database options. Do not substitute the current `DTHPortal` server just because it accepts a connection.

## Prisma schema plan

The Prisma datasource is SQL Server. For a newly approved, empty database:

1. Configure a separate development secret/environment so `DATABASE_URL` selects only the DBA-confirmed `DTHPortal_PricingDev` host/database. Do not edit the existing `.env` in this preparation task.
2. From the approved application revision, run `npx prisma migrate status` and review the target identity before any migration.
3. With the temporary migration identity and explicit approval, run `npx prisma migrate deploy` (not `prisma db push`).
4. Run `npx prisma migrate status`, inspect required tables/constraints read-only, then remove or disable temporary DDL rights and use the restricted runtime identity.

The current migration directory contains 13 ordered migrations:

```text
20261203000000_init_sqlserver
20261205000000_bigint_ids
20261214000000_persistent_notifications
20261215000000_product_costing_profile_audit
20261221000000_sales_quotation_commercial_controls
20261222000000_notification_email_outbox
20261225000000_sales_team_roles
20261226000000_user_account_admin_controls
20261227000000_sales_catalog_cpq
20261228000000_approval_workflow_audit
20261228100000_notification_outbox_content
20261228120000_user_levels
20261228130000_user_identity_version
```

Migration applies schema only; it does not populate required business/test data. Review the migration directory as it exists on the exact approved revision before applying.

## Minimal test data and import sequence

1. **Do not run `npm run db:seed` as-is.** [prisma/seed.ts](./prisma/seed.ts) creates sample accounts, active hard-coded material prices, active norms, and settings. These can contaminate a pricing test or mask the workbook source of a price.
2. **Do not run `scripts/seed-sales-master-data.ts --apply` as-is.** It reads different/older workbooks and deletes all `SalesProductCatalog` rows before recreating them. It is not a safe 1225-only catalog initializer.
3. Prepare only approved development accounts needed by the importer and UI. Import apply requires an active `SYSTEM_ADMIN` actor, distinct `PRICING_MANAGER` approval, and `TECH_MANAGER` approval for profile changes. A Sales test account must be separately authorized; use unique temporary credentials and do not reuse real credentials.
4. Review the 38 source product codes before import. The importer reports `SalesProductCatalog` matches but does not create catalog records or link `defaultCostingProfileId`; unmatched codes are not an apply-mode blocking condition in the current script. Add an explicit operator gate for unmatched codes before any approved apply. After profile import, create/review exact SKU-to-profile links only if the selected Sales route uses `SalesProductCatalog`; require one deterministic match and no ambiguous `findFirst` result. The primary standard workbook-profile flow must also be verified to resolve the exact `ProductCostingProfile` code/specification. Never infer a link from a duplicate SKU or nearby specification.
5. Initialize only the `SystemSetting` values that the selected workbook pricing path actually requires, using business-approved values. Do not copy generic norms or hard-coded seed prices as substitutes for the workbook profile values.
6. Verify the three source workbook hashes and eligibility manifest, then run a fresh `npm run db:import-costing-workbooks -- --dry-run` against this exact development target. Expected source outcome: 128 parsed profiles, 86 READY, 42 excluded, 296 PriceBank rows; six non-positive price rows classified DRAFT/inactive. The clean target should show no unexpected existing profile/price keys. Treat unmatched catalog codes as a manual stop even though the current importer only reports them.
7. Only after separate authorization and all gates pass, use the importer apply mode with a verified backup reference, an eligible actor, and distinct required approvers. The importer now requires both `--target-database=DTHPortal_PricingDev` and the DBA-approved `--target-server=<exact SERVERPROPERTY ServerName>`; it compares these to the live SQL identity and refuses the known company server. This is a misconfiguration guard, not independent proof of isolation or approval.

   Future apply command shape (do not run until all gates pass):

   ```text
   npm run db:import-costing-workbooks -- --apply --target-database=DTHPortal_PricingDev --target-server=<DBA-approved-server> --backup-reference=<verified-backup-id> --actor=<system-admin> --pricing-approver=<pricing-manager> --technical-approver=<technical-manager>
   ```

The PriceBank uniqueness key is `(materialCode, priceVersion)` and profile uniqueness is `(profileCode, profileVersion)`. Use the importer's own version mapping and preview; do not rename a version to force a key match. Six zero-price rows must remain `DRAFT` and inactive. No formula, source value, or profile eligibility status is to be altered as part of environment setup.

## Rollback and recovery

- Before apply, preserve the reviewed dry-run output, source hashes, import batch identifier, approval references, and a backup that has been restore-tested in a separate environment.
- The importer performs the apply writes in a single Prisma transaction. A failure before commit should roll back that transaction; capture the error and verify table counts/read-only state before retrying.
- A committed bad import is not rolled back by rerunning the importer. Use the approved recovery process: stop app/test writers, preserve audit evidence, then restore the verified backup to the isolated development target or recreate the disposable dev database under DBA authorization.
- Do not issue `DROP DATABASE`, truncate, or delete commands as a shortcut. No destructive rollback command is prepared or run here.

## Current limitation

There is no approved target database yet, so the migration, user/bootstrap data, 1225 import, and post-import profile/catalog linking remain future gated steps.
