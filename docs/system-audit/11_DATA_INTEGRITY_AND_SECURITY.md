# 11 — Data integrity và security

## Controls hiện diện

- Auth: bcrypt password comparison/hash (12 rounds on password change), JWT; middleware rereads active account, role, department, position, identity version, password version. Role is normalized from legacy `SALES_MANAGER`.
- Role-based guards on masters/admin/approval routes; quotation ownership/scoping helpers.
- Prisma parameterized ORM queries; transactions used for multi-table quote create/revise and approval.
- SQL Server constraints: 38 FKs, all trusted/enabled; unique/check constraints; child cascade behavior documented in DB report.
- Sales/Technical response masks remove sensitive cost/margin fields.
- Generic server error logs redact keys associated with password/token/secret/customer/email/address; auth errors do not return stack to frontend.
- Idempotency keys coalesce same request in one API process for 60 seconds.
- Notifications are per-recipient and event-key unique; email outbox has durable send state/retry.

## Gaps / unverified

- Idempotency registry is an in-memory `Map`; process restart or multiple API instances do not share keys. No DB idempotency record found in schema.
- P2003 logging records model/operation/field metadata and request key, but transaction step is coarse (`Prisma transaction`), not individual write step.
- Auth middleware has fallback logic for an older SQLite schema after any first-query error; it omits identity/password-version checks in that fallback path. Current SQL schema contains those columns, but failure-mode behavior merits a targeted test.
- `parseLineDiscountPercent` rejects `>=100` but has no lower bound. UI factor is positive, but API permits very large negative adjustment/markup.
- No backup/restore proof, least-privilege DB grants, secret-store configuration, production token rotation, or external mail delivery receipt inspected.
- No P2003 was reproduced during this audit. Current physical order-discount constraint is verified from SQL catalog; historical request/log evidence is outside this audit's live scope.
