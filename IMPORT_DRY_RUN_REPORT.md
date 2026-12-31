# Phase 1 — Import Dry-Run Report

## Source workbooks

The importer is restricted to these three files; no other workbook was included:

1. `1- Van vach trong 1225.xlsx`
2. `2- Van san trong nha 1225.xlsx`
3. `3- Van vach ngoai 1225.xlsx`

The importer reads this fixed list in [import-costing-workbooks.ts](scripts/import-costing-workbooks.ts#L16) and checks the exact set before parsing. The 1225 parser has a separate column layout for these workbooks in [costingWorkbook.ts](src/server/services/costingWorkbook.ts#L303).

## Dry-run result

The default command `npm run db:import-costing-workbooks` completed in `DRY_RUN` mode. It queried the configured database to compare keys, but did not write database rows.

| Entity | Parsed | Would create | Would update | Unchanged |
|---|---:|---:|---:|---:|
| `ProductCostingProfile` | 128 | 128 | 0 | 0 |
| `PriceBank` | 296 | 296 | 0 | 0 |

Per-workbook parser counts:

| Workbook | Profiles | Price rows |
|---|---:|---:|
| `1- Van vach trong 1225.xlsx` | 24 | 114 |
| `2- Van san trong nha 1225.xlsx` | 84 | 77 |
| `3- Van vach ngoai 1225.xlsx` | 20 | 105 |

The dry-run found no target profile or price keys already present to update. This is a read-only comparison against the currently configured database; it does not establish that the database is production or authorize an apply.

## Validation findings

- No duplicate `(profileCode, profileVersion)` keys or `(materialCode, priceVersion)` keys.
- No duplicate exact product variants after product code, category/name, dimensions, finish, structure, and wood species are considered.
- 38 distinct workbook product codes; all 38 match active `SalesProductCatalog.salesSku` rows. All 38 codes have more than one profile variant, so product code alone is not a unique price key.
- No active source profile is missing a unit or valid positive baseline price/cost. All 128 parsed profiles are active in the source.
- No price rows are missing a unit. Six non-positive source price rows are classified as `DRAFT`/inactive rather than published `ACTIVE`.
- No legacy-workbook length correction is proposed by this three-file import.

The importer versions these 1225 records as `workbook_3012`. `ProductCostingProfile` uses `(profileCode, profileVersion)` and `PriceBank` uses `(materialCode, priceVersion)` as its composite keys. Changed existing price values would create `PriceHistory` entries during apply; this dry-run has no updates, so it creates none.

## Existing-data impact and recovery

For the currently queried database, the preview is 424 creates and zero updates; no existing target key would be overwritten. A future apply runs the PriceBank, profile, and audit writes in a Prisma transaction, so an error in that transaction rolls its writes back. This is not an independent undo facility: restoring an already committed import requires a verified database backup.

Apply mode requires a `--backup-reference` value and the configured role approvals. The script accepts the backup reference but does not independently verify that the backup is restorable. No apply, migration, or database write was run for this phase.

## Important pricing-path distinction

This import populates `PriceBank` and `ProductCostingProfile` separately. The current workbook-profile quote path calculates from the profile’s baseline price/cost fields; importing `PriceBank` does not automatically replace those profile baselines or change the existing formula. Formula or source changes are outside Phase 1.
