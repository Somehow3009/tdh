# Phase 1 — Pricing Validation Plan

## Automated coverage already run

The Phase 1 run recorded below passed 16 tests. Phase 2 added and ran the 128-case Excel golden-data regression; current targeted suite result is **17 passing tests** (see the Phase 2 addendum).

`npm run test:costing-workbooks` — **PASS**, 16 tests. The 1225-specific test asserts:

- The parser accepts exactly the three target workbook inputs and returns 128 profiles and 296 price rows, with per-file counts.
- Profile units and required dimensions are present; the six non-positive price rows are identified.
- `INT_04.1` resolves to six 18×115 mm profiles across lengths 1200/1500/1800 and finishes `NONE`/`FINISHED`.
- Each 1200 mm finish selection returns its own profile, with version `workbook_3012`.
- The baseline quote uses the selected profile’s source price and cost; the VND unit price rounds with `Math.round` to the nearest whole VND. No source prices are edited to force agreement.
- Separate helper tests reject nearby dimensions, missing selection details, and ambiguous duplicate exact profiles.

`npm run server:build` and `npm run build` — **PASS**. The importer command also completed in read-only `DRY_RUN` mode; it showed the mapping and key checks in [IMPORT_DRY_RUN_REPORT.md](IMPORT_DRY_RUN_REPORT.md).

## Acceptance matrix

| Stage | Case | Expected result |
|---|---|---|
| Excel → Parser | Each of the three named 1225 files | Only approved files are parsed; expected per-file counts and no parser warnings. |
| Parser → Profile | Product code + category + dimensions + finish | Distinct `ProductCostingProfile` with source workbook/row and `workbook_3012`; no duplicate exact variant. |
| Profile → Quote calculation | `INT_04.1`, 18×115×1200, `NONE` and `FINISHED`, quantity in `M2` | Each option resolves to its own profile; quote cost/price trace to that profile’s baseline data. |
| Price and rounding | Source VND or USD with its source FX; no master override | Baseline price converted using the profile source FX when needed, multiplied by the Sales multiplier, then rounded to whole VND. |
| Incomplete profile | Missing/invalid unit, price, cost, or exact profile | API returns `UNCONFIGURED` with `isCalculated: false`; no automatic commercial price is created. |
| Manual review | Sales submits the explicit manual-review action | RFQ is stored as `UNCONFIGURED`, marked not calculated, with no price; server rejects a production-fallback flag. |
| Sales UI | Successful API response | UI shows the selected product/spec/finish, quantity/unit, and calculated price. `UNCONFIGURED` displays “Chưa có dữ liệu tính giá” and the manual-review action. |
| Create quotation | Valid exact profile and positive quantity | Server recalculates from the profile and saves only after validation; client-supplied status is not trusted. |

## End-to-end test still required

The test database was not changed and the 1225 profiles have not been imported. Consequently, the Excel → persisted `ProductCostingProfile` → live `/api/v1/quotations/calculate` → browser Sales UI → `/api/v1/quotations/create` path has **not** been run end to end. Build success is not a substitute for that integration test.

Before any apply:

1. Use an isolated, restorable test database and verify the database identity and backup.
2. Obtain review/approval of the 128 profiles, 296 price rows, six draft prices, and Sales catalog mapping.
3. Apply only the three named workbooks to that test database; verify stored keys, versions, units, and source references.
4. Call the calculate API using a test Sales account for both `INT_04.1` finishes and each length; compare response profile/source data and price to the workbook/parser oracle.
5. Select the same variants in Sales UI, check quantity/unit and error/manual-review states, then create a test RFQ and verify its saved snapshot and status.
6. Do not direct this test to production. No price adjustment is permitted merely to make a discrepancy disappear; investigate source cell, parser mapping, version, FX, unit, and rounding instead.

## Phase 2 — Golden-data validation

`npx tsx scripts/validate-master-data-1225.ts` — **PASS**. It read only the three named 1225 source workbooks, generated [GOLDEN_TEST_CASES.json](GOLDEN_TEST_CASES.json), and reported:

- 128 profiles, 296 price rows, 128 mapping keys, no ambiguous/invalid keys, no parser/source-value mismatches.
- Golden expected prices and costs come from the workbook cells or cached formula results; expected base-VND values are independently derived from those values and the workbook FX.
- Current SHA-256 hashes for all three source workbooks are embedded in the golden file and checked by the regression test.
- Source rounding is not uniform: 124 selling prices round to 1,000 VND and four to 10,000 VND; 124 factory costs round to 1,000 VND and four source `SUBTOTAL` costs have no explicit rounding. Do not silently normalize either group.
- Six literal zero material prices are listed with source cells and unresolved business reason in [EXCEL_VALIDATION_REPORT.md](EXCEL_VALIDATION_REPORT.md). No direct profile consumer was detected.
- 44 profiles have null physical length because the workbook has a yield-per-m² expression or no physical length. That does not establish a match for a Sales selection that requests a physical length.

`npm run test:costing-workbooks` — **PASS**, 17 tests. The added test checks all 128 exact code/specification/finish/version keys against one parsed profile each, validates profile values and provenance against the Excel-derived JSON, and checks the workbook-profile quote helper against the independently derived base-VND unit price and cost. It also checks the source formula rounding groups.

`npx tsc --noEmit --pretty false --target ES2022 --module commonjs --moduleResolution node --esModuleInterop --skipLibCheck scripts/validate-master-data-1225.ts` — **PASS**.

`npm run server:build` — **PASS**.

The live database-backed calculate API, browser Sales UI, and create-quotation path remain **NOT RUN**. The target database was not changed and the 1225 data was not applied; helper-level test success is not end-to-end API/UI acceptance.
