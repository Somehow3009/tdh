# Phase 3B - Eligibility Enforcement Tests

## Executed checks

| Check | Result |
|---|---|
| Eligibility manifest checksum and reviewed workbook hashes | PASS |
| Stale manifest and changed workbook fail-closed cases | PASS |
| Parser output partition: 86 READY / 42 excluded | PASS |
| Backend eligibility: READY accepted; BLOCKED and NEEDS_BUSINESS_CONFIRMATION rejected | PASS |
| Backend profile source-row and reviewed baseline-price mismatch rejected | PASS |
| Zero/negative populated PriceBank price cannot be activated | PASS |
| Exact-dimension and explicit-profile lookup does not fall back to nearby profile | PASS |
| 128 Excel-derived golden profile prices and costs compared with parser output | PASS |
| Catalog, specification, finishing and unit-related workbook tests | PASS |
| Focused suite | 38 passed, 0 failed |
| `npm run server:build` | PASS |
| `npm run build` | PASS |

The focused command was:

```text
npx tsx --test src/server/tests/importEligibility.test.ts src/server/tests/costingWorkbook.test.ts src/server/tests/priceCalculationEngine.test.ts src/server/tests/tdswProductSpecifications.test.ts
```

## Type-check note

`npx tsc --noEmit` was attempted. It did not complete successfully because two pre-existing errors in `src/server/tests/notificationEmail.test.ts` pass test environment objects without the now-required `NODE_ENV` field. The initial concurrent invocation also raced with `next build` generating `.next/types`; that invocation is not used as a result. The subsequent full check reported only the two unrelated notification-test errors. The production Next.js build and server TypeScript build both passed.

## Not exercised

- No HTTP integration test exercised `/api/v1/quotations/calculate`, `/create`, or revision with a database.
- No importer dry-run or apply was run. Database identity is not verified; no DB writes, migrations, or `db push` occurred.
- Consequently, database active-profile conflicts, imported state, runtime Sales catalog mapping, and end-to-end Golden Test equality through an actual database-backed Pricing API remain **UNVERIFIED**.

## Release gate

Do not enable Sales pricing from the three workbooks until a verified non-production database has the reviewed data, the importer dry-run diff is approved, and database-backed API tests demonstrate exact profile selection and server-recalculated prices against the Excel Golden Test Cases.
