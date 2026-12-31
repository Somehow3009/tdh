# Phase 4B - Pricing Development Environment Plan

**Review date:** 2026-12-30
**Decision:** No currently verified, writable isolated SQL Server development database is available. Do not create `DTHPortal_PricingDev` on the configured company SQL Server.

## What was checked

All SQL Server inspection in this phase used `SELECT` against the existing `DTHPortal`; no database or schema was changed.

| Area | Finding |
|---|---|
| Configured SQL Server | The only SQL Server connection profile available is the company `DTHPortal` endpoint. The prior live identity check matched database `DTHPortal` on machine `tdhportalvm`; this phase read `SERVERPROPERTY` and found SQL Server `17.0.1000.7`, Express Edition (64-bit). |
| Requested database name | `DTHPortal_PricingDev` does not currently exist on that server. |
| Create-database rights | Current database context is `db_owner` and has `BACKUP DATABASE` on `DTHPortal`, but is not `dbcreator` or `sysadmin`. Effective server permissions include `VIEW ANY DATABASE`; `CREATE ANY DATABASE` and `ALTER ANY DATABASE` were not present. There is no evidence this identity can create another database. |
| Backup/restore | A backup permission on the existing database is not proof of an accessible backup destination or successful restore. The Phase 4 audit found backup history but no restore history. No backup or restore was attempted. |
| Local SQL Server | No SQL Server service/instance, `sqlcmd`, SQL LocalDB, Docker, or listener on local TCP 1433 was detected. A local SQL Server is not currently available. Installation rights were not assessed. |
| Separate development server | No separate development SQL Server was listed or independently confirmed by IT. Availability remains **UNVERIFIED**. |

See [Phase 4 database audit](./DATABASE_PRE_IMPORT_AUDIT.md) for the read-only database findings and [deployment guide](./docs/12_USER_PROVISIONING_AND_DEPLOYMENT.md) for the existing environment documentation.

## Recommended option

1. **Preferred:** Ask IT/DBA to provision or identify a dedicated development SQL Server instance, isolated at the server/network and credential level from both production and `DTHPortal`. Use database name `DTHPortal_PricingDev` on that instance only.
2. **Fallback:** Have IT install/configure a local SQL Server Express or Developer instance on an approved development machine. It is not installed on this machine now.
3. **Not approved by current evidence:** Creating a new database on the existing company server or writing to `DTHPortal`. The current login lacks evidenced database-creation rights, and production isolation is not independently established.

The database name is a label, not evidence that a target is safe. Before any write, record the approved server/instance identity, database, network boundary, named owner, migration/import identities, backup location, and successful restore evidence. Keep credentials in an approved secret store; never put them in these reports, Git, or a checked-in environment file.

## Go/no-go gates

- **Current status: NO-GO.** No dedicated dev instance, target authorization, database-create permission, backup/restore proof, or isolated SQL Server test harness is available.
- **Before database creation:** DBA confirms the target is a separate development instance; approves `DTHPortal_PricingDev`, SQL Server version/edition, storage/default paths, collation, retention, and access controls.
- **Before migration/import:** verify connection identity and selected database from the application process; verify least-privilege migration/runtime/import accounts; take and restore-test a backup in a separate recovery location; resolve the exact Sales catalog-to-profile mapping.
- **Before Sales acceptance:** ensure the app's selected profile path calls the workbook-profile API rather than a legacy generic catalog estimate; verify all selected `SalesProductCatalog` rows resolve deterministically, or use the supported direct profile selection flow.

The live Sales catalog-based calculation path can use `SalesProductCatalog.defaultCostingProfileId`; the model does not make `salesSku` unique and the calculation code uses `findFirst`. Therefore, every tested SKU must have a reviewed, unambiguous active mapping. The 31 duplicate target SKUs reported in the existing `DTHPortal` audit are a review signal; they are not to be copied into a new development database without resolving the intended mapping.

The current Playwright E2E database helper explicitly requires a local SQLite `DATABASE_URL`; the Prisma datasource in this repository is SQL Server. That helper is not evidence of SQL Server E2E coverage and must not be pointed at the company SQL Server.
