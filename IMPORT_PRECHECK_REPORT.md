# Phase 4 - Import Precheck Report

**Precheck date:** 2026-12-30  
**Database:** documented isolated-test `DTHPortal` on `tdhportalvm`  
**Importer mode:** `DRY_RUN` only  
**Outcome:** Source/import validation passed; **test import is NO-GO** pending backup/restore verification and resolution of database risks.

## Source and eligibility validation

The importer completed its source checks against the exact three approved 1225 workbooks and `GOLDEN_TEST_CASES.json`:

| Input | Reviewed value | Precheck |
|---|---|---|
| Eligibility manifest SHA-256 | `ed5371f614a2335db720f3a648de9171a3e03b4bfe77d8efbaffc776416f19f2` | PASS |
| `1- Van vach trong 1225.xlsx` | `9df67a3051c1501530a87bbc57ac840e52c35e537812f07fde75ee21008721a3` · 466,411 bytes | PASS |
| `2- Van san trong nha 1225.xlsx` | `887c976af71a2534cfbd4bfcf5fe1700a660f453c802033bb1b125e8d9569507` · 512,839 bytes | PASS |
| `3- Van vach ngoai 1225.xlsx` | `4c4c417a1ddbc85b09dd8f832e3fe5b5d3f5976b473ab20eae9e19c61b57e384` · 338,696 bytes | PASS |
| Parsed profiles / price rows | 128 / 296 | PASS |
| Eligibility partition | 86 READY / 34 BLOCKED / 8 NEEDS_BUSINESS_CONFIRMATION | PASS |

The reviewed bytes, manifest, and Golden Test source metadata matched; otherwise the importer would have stopped before its database reads.

## Database dry-run result

Dry-run batch `289549f4-8b37-4cf3-a776-9649c311125b` reported:

| Entity | Parsed | Eligible / excluded | Would create | Would update | Unchanged |
|---|---:|---:|---:|---:|---:|
| `ProductCostingProfile` | 128 | 86 eligible / 42 excluded | 86 | 0 | 0 |
| `PriceBank` | 296 | Not readiness-filtered | 296 | 0 | 0 |

Additional validations:

- Existing active profiles outside the READY allow-list: **0**.
- Duplicate `(profileCode, profileVersion)` keys: **0**.
- Duplicate `(materialCode, priceVersion)` keys: **0**.
- Duplicate exact product variants: **0**.
- READY profile missing units / invalid cost or price: **0 / 0**.
- Price rows missing units: **0**.
- Six non-positive source price rows: the dry-run classifies all **6 as DRAFT/inactive**; none will be activated.
- Catalog source codes: **38**, active matches **38**, unmatched **0**.
- Parser warnings: **0**.

The database audit found **0** existing records for the exact 1225 sources, consistent with the preview showing 86 profile creates and 296 PriceBank creates, with no updates. The importer does not write `RfqQuotation`; the current 33 quotations have no `costingProfileId` references. The dry-run ended with “No database rows were written.”

## Source-only validation tests

Ran:

```text
npx tsx --test src/server/tests/importEligibility.test.ts src/server/tests/costingWorkbook.test.ts src/server/tests/priceCalculationEngine.test.ts src/server/tests/tdswProductSpecifications.test.ts
```

Result: **38 passed, 0 failed**. These verify source hashes, parser/Golden Test comparisons, eligibility partitioning, non-positive-price activation guards, and exact profile/specification matching. They do not execute HTTP pricing or quotation persistence against the database.

## Blockers before a test import or E2E acceptance

1. **Backup/restore gate — BLOCKED.** The newest full-backup record is from 2026-12-26 and has checksums, but this server has no restore-history record and project documentation says restore testing is pending. A fresh backup and a verified restore in a separate recovery/test environment are required.
2. **Isolation evidence — INCOMPLETE.** The live endpoint matches the documented isolated-test database, but no production endpoint or infrastructure comparison was available; no explicit runtime environment label is configured. Do not write until the DBA confirms the target is isolated from production.
3. **Database permission scope — HIGH RISK.** The current connection is `db_owner` with DML and DDL/control permissions. Use an explicitly approved import identity and do not rely on this broad account by default.
4. **Existing master-data risks — REVIEW REQUIRED.** The database has 22 active non-positive PriceBank rows from older sources. Also, 31 of 38 target Sales SKUs have multiple `SalesProductCatalog` rows, although every code exists. The dry-run reports code presence, not unique catalog-row selection; establish the intended mapping before Sales acceptance.
5. **E2E pricing — NOT RUN.** The target profiles and prices are not persisted, so a database-backed Calculate → Sales UI → Create validation cannot establish the expected 1225 prices without first satisfying the gated test import.

## Decision

**NO-GO for `--apply` and test import.** No apply, migration, `db push`, backup, or restore was performed. Re-run the dry-run after the DBA verifies isolation and restoreability and after catalog/non-positive-price risks are reviewed. Only then proceed with a separately approved test import and database-backed Golden Test validation.
