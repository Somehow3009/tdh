# Phase 2 — Profile Mapping Validation

## Exact key checked

Each workbook-derived profile was grouped by the tuple:

`productCode + thicknessMm + widthMm + lengthMm + finishingOption + profileVersion`

`UNFINISHED` maps to parser `finishType: NONE`; `FINISHED` maps to `finishType: FINISHED`. The 1225 version is `workbook_3012`. The validator and test use the workbook product code, not product code alone.

## Results

| Check | Result |
|---|---:|
| Parsed profiles / golden cases | 128 / 128 |
| Exact key combinations | 128 |
| Keys with more than one profile | 0 |
| Keys with no matching profile | 0 |
| Invalid/inactive profile cases | 0 |
| Product codes represented | 38 |
| Profiles with no physical `lengthMm` | 44 |

The test asserts exactly one parsed profile for each golden key and verifies its product name/code, specification, finish, version, status, unit, source workbook/sheet/row, source FX, currency, baseline cost, and baseline selling price. It also checks the workbook quote helper against the independently Excel-derived base-VND values.

The prior Phase 1 importer dry-run found all 38 product codes in active `SalesProductCatalog.salesSku` rows. It also found that all 38 codes have multiple profile variants; therefore catalog-code equality alone is not a valid quote key. This Phase 2 did not query or change the database.

## Mapping limitation

The unique-key result proves uniqueness only within the parsed 1225 profile set. It does **not** prove that every Sales UI option maps to a profile. For 44 profiles, the Excel source expresses yield per square metre or omits physical length, so `lengthMm` is null. The Sales specification workbook is separate from the costing workbooks. A Sales selection that requests a specific physical length must remain unavailable for automatic pricing unless an exact, reviewed mapping is established; do not map to the nearest length or treat yield as length.

Before making these profiles selectable, compare the live Sales specification response and the selected finish/dimensions to the matching active profile in an isolated test database. Zero or multiple matches must block commercial calculation and use the existing manual-review workflow where appropriate.

## Reproducible checks

- Validator: `npx tsx scripts/validate-master-data-1225.ts`.
- Golden parser/profile/quote test: `npm run test:costing-workbooks`.
- Source workbook hashes are checked by the golden test so a changed source workbook cannot silently continue to use stale expected values.
