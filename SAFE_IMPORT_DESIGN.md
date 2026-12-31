# Phase 3B - Safe Import Design

## Current safeguards

- `scripts/import-costing-workbooks.ts` accepts only the three approved 1225 workbooks. It verifies the source bytes against both `IMPORT_ELIGIBILITY.json` and `GOLDEN_TEST_CASES.json` before parsing or querying the database.
- `src/server/services/importEligibility.ts` pins the reviewed eligibility manifest SHA-256 (`ed5371f614a2335db720f3a648de9171a3e03b4bfe77d8efbaffc776416f19f2`), validates the 128-case schema and the reviewed readiness counts, and fails closed on a changed manifest or workbook set.
- The parser output is joined to eligibility by `(profileCode, profileVersion)` and checked against workbook, sheet, row, dimensions, finishing, unit, FX, and Excel-derived price/cost values. Duplicate profile/version keys and stale source metadata stop processing.
- The importer prepares only 86 `READY` profiles. The 34 `BLOCKED` and 8 `NEEDS_BUSINESS_CONFIRMATION` profiles are excluded. If any excluded profile is already active in the database, apply mode is blocked instead of silently leaving it commercially selectable.
- Profile import identity is `(profileCode, profileVersion)`. PriceBank review identity is `(materialCode, priceVersion)`; the 1225 rows use `workbook_3012`. Duplicate keys block apply.
- A PriceBank row can be active only when it has a unit, at least one price, and every populated currency price is positive. Zero or negative values are prepared as `DRAFT` and inactive, including updates to existing rows.
- The existing parser tests assert 128 profiles and 296 material-price rows from the exact three workbooks. Catalog-code duplicates with differing variants are reported separately from exact duplicate variants.

## Source workbook versions reviewed

| Workbook | SHA-256 | Bytes |
|---|---|---:|
| `1- Van vach trong 1225.xlsx` | `9df67a3051c1501530a87bbc57ac840e52c35e537812f07fde75ee21008721a3` | 466,411 |
| `2- Van san trong nha 1225.xlsx` | `887c976af71a2534cfbd4bfcf5fe1700a660f453c802033bb1b125e8d9569507` | 512,839 |
| `3- Van vach ngoai 1225.xlsx` | `4c4c417a1ddbc85b09dd8f832e3fe5b5d3f5976b473ab20eae9e19c61b57e384` | 338,696 |

## Database impact and remaining gates

- No importer command, `--apply`, migration, `db push`, or database write was run for Phase 3B.
- The importer was not run even in dry-run mode: its dry-run reads existing database rows, and the connected database environment has not been independently identified as a test database. Therefore, existing-row diffs, active-profile conflicts, and actual Sales catalog matches remain unverified in this phase.
- The parser’s source-derived validation is not evidence that an import has occurred. The database must be identified and independently confirmed as a non-production test target before a dry-run against it; production status must not be inferred from a local environment variable.
- Before a future apply, review the dry-run diff, verify a restorable backup, resolve active non-READY conflicts and obtain the required approvals already enforced by the importer. Eligibility approval does not approve any of the six zero-price material values.
- A changed workbook or eligibility manifest requires a new reviewed validation artifact and deliberate code review; this implementation stops on the old pinned hash rather than accepting changed inputs.
