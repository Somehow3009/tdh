# Phase 4 - Database Pre-Import Audit

**Audit date:** 2026-12-30  
**Scope:** Read-only SQL and metadata inspection. No database rows or schema were changed.

## Database identity and environment

| Check | Evidence | Finding |
|---|---|---|
| Configured `DATABASE_URL` | Parsed locally without printing credentials or the full URL. | SQL Server endpoint `104.208.103.215:1826`, database `DTHPortal`; credentials omitted. |
| Actual connection | Read-only `SELECT DB_NAME(), SERVERPROPERTY('ServerName'), SERVERPROPERTY('MachineName')`. | Database `DTHPortal`; server/machine `tdhportalvm`. It matches the endpoint/database parsed from `.env`. |
| Test classification | [System architecture](./docs/03_SYSTEM_ARCHITECTURE.md) and [deployment guide](./docs/12_USER_PROVISIONING_AND_DEPLOYMENT.md) explicitly describe `DTHPortal` as an isolated test database. | **DOCUMENTED TEST**. This conclusion is based on project deployment documentation and the matched live server/database identity, not merely the database name. |
| Runtime label | Checked process environment and `.env` for `APP_ENV`, `NODE_ENV`, `DATABASE_ENVIRONMENT`, and `DEPLOYMENT_ENVIRONMENT`. | None configured. The runtime has no explicit environment marker. |
| Production isolation | No production endpoint was supplied or queried. | The documentation says isolated, but network/account separation from a production endpoint was not independently compared in this audit. **Do not treat this as authorization to write.** |

No password, username, or full connection string is included in this report.

## Account permissions

The connected database security context can `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `ALTER`, `CONTROL`, and `BACKUP DATABASE`; `db_owner` membership is true. SQL Server `sysadmin` and `dbcreator` membership are false.

This is a write-capable, broad database role, not a read-only or least-privilege runtime identity. The audit itself used only `SELECT`; do not use this identity for `--apply` without explicit authorization and an approved import-specific access plan.

## Backup and restore evidence

- `msdb.dbo.backupset` contains seven full database backup records. The latest recorded full backup finished **2026-12-26 09:07:39**, with backup checksums recorded.
- `msdb.dbo.restorehistory` has **zero** restore records for `DTHPortal` on this server.
- The [deployment guide](./docs/12_USER_PROVISIONING_AND_DEPLOYMENT.md) also states that a backup exists but restore has not been verified.

**Conclusion:** A backup record exists; an accessible, restorable backup has **not** been demonstrated. No restore was attempted because the permitted scope is read-only.

## Existing data

| Table | Current database state |
|---|---|
| `ProductCostingProfile` | 520 rows, all `ACTIVE` and `isActive=true`. **0** rows have any of the three exact 1225 source workbook names or a source name containing `1225`. No `(profileCode, profileVersion)` duplicate groups. The 520 rows are from earlier workbook versions/sources. |
| `PriceBank` | 3,165 rows. **0** rows from the exact three 1225 workbooks. No `(materialCode, priceVersion)` duplicate groups. **23** existing rows have at least one populated non-positive price; 22 are active and one is draft/inactive. No material code has multiple simultaneously active versions. |
| `TechnicalNorm` | 6 rows, all active. `2_LAYER` and `3_LAYER` each have both `norm_v2026.1` and `norm_v2026.2` active; other structures have one active version each. These are existing generic norms, not 1225 profile imports. |
| `SalesProductCatalog` | 167 rows, all active, 49 distinct SKUs. Every one of the 38 source product codes is present, with no missing source code. However, **31 of those 38 SKUs have multiple catalog rows** (138 rows across the 38 source SKUs). The importer reports code existence, not unique catalog-row mapping. |
| `RfqQuotation` | 33 quotations. **0** have a `costingProfileId` foreign key; none are linked to the 1225 profiles because no 1225 profiles are present. |

The database has no persisted 1225 profile or PriceBank rows at this time. The 23 non-positive existing PriceBank rows are from other sources and were not altered or activated during this audit.

## Safety conclusion

- Read-only audit completed; no database write, migration, `db push`, or restore was attempted.
- `DTHPortal` is documented as test and the live configured endpoint resolves to that database. Production was not queried. Production/network isolation was not independently compared, and the runtime has no environment marker.
- Backup restore is unverified and the current database account has broad write permissions.
- These results permit the documented read-only precheck, but **do not satisfy the prerequisites for a test import**.
