# TDH Fast Estimation — QA Bug Report

**Audit date:** 2026-11-23 (Asia/Saigon)  
**Environment:** Local Playwright Chromium desktop/mobile against an isolated SQLite clone. The source SQLite database was not modified.

## Confirmed issues

### QA-001 — Configured product selectors could remain stuck loading in Sales e-Form

- **Severity:** High (blocked the primary Sales quote workflow)
- **Area:** Sales e-Form / product profile selectors
- **Status:** Fixed and regression-tested
- **Steps to reproduce:** Sign in as Sales Staff → open `/sales` → choose or retain a product family with configured profiles → wait for the profile catalog request to finish → inspect the wood/structure/dimension selectors.
- **Expected:** Once the catalog is loaded, the dependent selectors show available configured choices and the first valid profile can be selected.
- **Actual before fix:** The catalog API returned configured profiles, but the dependent selector UI could remain in a loading/empty state and prevent calculation.
- **Evidence:** Reproduced during the Playwright Sales-flow run before the change; after the change, `sales-quotation.spec.ts` completed calculation, save, lookup, and reload. Post-fix screenshot: [`sales-quote-chromium-desktop.png`](../test-results/e2e/sales-quote-chromium-desktop.png).
- **Root cause:** The form maintained a redundant category-specific profile request/state in addition to the already loaded catalog, leaving selector loading/selection state out of sync. The fix derives category-specific options from the loaded catalog and removes the duplicate fetch/state path.
- **Retest:** Sales E2E passed after the fix; full suite result is recorded below after final run.

## Potential risks / unverified behavior

These are **not confirmed bugs**; the current audit did not exercise them end-to-end:

- Approval, rejection, override, version/revision, SLA handoff, and notification deep-link workflows.
- Technical BOM edits and every technical API response’s masking behavior.
- Pricing financial overrides, Price Bank write/import/export workflows, and audit trail.
- PDF/Excel generation and customer-facing layout/watermark.
- Multi-item/custom-size/VAT edge cases and duplicate-save behavior.
- Executive dashboard metric correctness against larger representative data sets.

## UX recommendations

- **Explain profile variants when dimensions match.** The Sales form can show a standard dimension with multiple variants, followed by a second selector named “Chọn phương án sản phẩm cùng quy cách.” The current helper text is present, but a Sales user may still not know which difference matters. Show the distinguishing attributes (core/base, finish, accessory package) directly in each option label and avoid repeating identical dimension text. Evidence: [`sales-quote-chromium-desktop.png`](../test-results/e2e/sales-quote-chromium-desktop.png).
- **Keep the review/export panel visually compact.** The Sales quote result, approval badge, VAT total, SLA, and PDF/Excel preview buttons appear together after calculation. The primary values are readable; a follow-up visual review should check the sticky top navigation and floating notification bell at shorter desktop heights, since the audit screenshot uses full-page capture and a 1365×900 viewport.

## Test harness issue resolved (not an application bug)

- An initial login-negative assertion matched Next.js’s empty route announcer because both used `role="alert"`. The test was narrowed to the actual inline error paragraph (`p[role="alert"]`). This was a test locator issue; no product change was needed.
- The first cold load of the Technical portal exceeded the initial 30-second navigation timeout, while the retry passed after Next.js had compiled the route. The role smoke test now allows 60 seconds for a cold client-side route transition. The final full suite had no flaky tests.
- On Windows, Playwright evaluated its config in more than one process, which initially caused the isolated DB fixture and test worker to use different generated credentials. The fixture now shares one per-run random value using a Git-ignored temporary file and removes it during global teardown. No static test password is stored in source.

## Test environment blockers / safeguards

- The existing `tests/e2e/fullFlow.spec.ts` mutates quotation, BOM/version, price bank, and report data and is outside the configured `e2e/` test directory. It was not run against the developer database.
- E2E needs a local SQLite database with seeded accounts, active product profiles, and a configured JWT secret. Setup intentionally fails instead of creating a database, applying migrations, or seeding the original DB when prerequisites are missing.
- The audit uses separate ports 3001/4001 and `.next-qa` for its owned processes. Existing development servers on 3000/4000 are not reused or stopped.

## QA execution summary

| Check | Result |
|---|---|
| Playwright E2E | Final `npm run test:e2e`: 14 passed, 10 intentionally skipped, 0 failed, 0 flaky (Chromium desktop + Pixel 7 mobile). API authorization, role-portal, and full Sales quote checks run once on desktop; mobile runs login and responsive smoke coverage. |
| Sales evidence retest | Sales calculate/save/persist flow re-run after screenshot adjustment: 1 passed |
| Unit tests | Final run: 76 passed, 0 failed, 0 skipped |
| TypeScript | `npx tsc --noEmit` passed after the final E2E run |
| Production build | Final `npm run build` passed; type validation and all 14 static pages completed |
| Source SQLite integrity | Read-only `PRAGMA integrity_check = ok`; 6,987,776 bytes and last-write time `2026-11-20T07:30:25.670136Z` unchanged before/after |
| E2E cleanup | No listeners left on ports 3001/4001; temporary E2E password removed |

## Evidence

- Playwright JSON summary: [`results.json`](../test-results/playwright/results.json)
- HTML report: [`index.html`](../playwright-report/index.html)
- Sales workflow: [`sales-quote-chromium-desktop.png`](../test-results/e2e/sales-quote-chromium-desktop.png)
- Responsive Sales view: [`sales-mobile-viewport.png`](../test-results/e2e/sales-mobile-viewport.png)
- Login screenshots: [`login-chromium-desktop.png`](../test-results/e2e/login-chromium-desktop.png), [`login-chromium-mobile.png`](../test-results/e2e/login-chromium-mobile.png)

