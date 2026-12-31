# 12 — Test coverage

## Inventory

`src/server/tests` contains 39 `*.test.ts` files; test domains include costing/workbooks, mapping, quotation mock API, approval, permissions, notifications/outbox, exports, idempotency, imports, user provisioning and masking. Package scripts also include pricing-offline Playwright and general E2E.

## Tests actually run in this audit

| Command/scope | Result | Environment/limitations |
|---|---|---|
| `npm run test:pricing-api-mock` | PASS 14/14 | Mock DB + local ephemeral HTTP server; not SQL Server/live |
| Selected unit files (8 files) | FAIL 73/74 | Offline; approvalPolicy test failed at `approvalPolicy.test.ts:65`; rest passed |
| Database integration / create quote | NOT RUN | Explicitly prohibited for this audit |
| Playwright E2E | NOT RUN | Local UI/API unavailable; no quote or notification created |
| Build/typecheck | NOT RUN | Audit-only; VS Code reports deprecated `baseUrl` in `tsconfig.json:25` |

Failure: `Sales approval preserves Executive exceptions...` expects `salesSubmissionNeedsTeamLead("SALES_STAFF")` to be false, but implementation returns true. This is a source/test/business-policy mismatch; no code was changed.

Unit pass set includes approval workflow, costing engine, workbook parsing/golden prices, customer totals, profile mapping, idempotency, UOM and price calculation. Mock API tests include exact SQL mapping behavior, stale/missing profile, P2003 classification and negative markup constraint. These results do not prove live SQL Server behavior.

The configured package pins TypeScript `^5.7.2`, while VS Code Problems currently reports TypeScript 6 deprecation for `baseUrl`; runtime build result was not collected.
