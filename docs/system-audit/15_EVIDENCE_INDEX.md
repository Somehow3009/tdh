# 15 — Evidence index

## Source evidence

| Evidence | File / symbol / lines | What it establishes |
|---|---|---|
| Process and route mounting | `src/server/index.ts:30-38,62-78` | Health route, route groups, API port/email worker |
| Frontend rewrite | `next.config.mjs:1-9` | `API_ORIGIN` default and `/api/*` proxy |
| Dependencies/scripts | `package.json:1-56` | Next/Express/Prisma/SQL Server, run/test scripts |
| SQL Server schema | `prisma/schema.prisma:1-521` | models, BigInt IDs, JSON columns, relations/indexes |
| Sale catalog resolver | `src/server/routes/quotations.ts:1451,3649-3850` | SQL data loaded and exact matching |
| Calculate/create/revise | `src/server/routes/quotations.ts:3958,4419,5231` | quote request paths, transactions, snapshots |
| Profile quote math | `src/server/services/costingWorkbook.ts:556-585` | baseline/profile override calculation and whole-VND rounding |
| Canonical BOM formulas | `src/server/services/costingEngine.ts:7-11,310-337,503-563` | 54%, labor/overhead and nearest-5,000 branch |
| Order totals | `src/server/services/customerQuotationTotals.ts:14-67` | line/order factor, fees, VAT |
| Policy | `src/server/services/approvalPolicy.ts:58-100` | default threshold and live-setting load |
| UI multiplier/save | `src/app/sales/page.tsx:316-351,1585,3048,3270-3340` | default, conversion, API requests/idempotency |
| Auth/masking | `src/server/middleware/auth.ts:18-100` | role claims, active account verification, masks |
| Idempotency | `src/server/middleware/idempotency.ts:1-95` | in-memory registry and 60s TTL |
| Workbook parser/import | `scripts/import-costing-workbooks.ts:27-36`; `src/server/services/tdswProductSpecifications.ts:58-126` | source allowlist and parser |
| Migration constraint | `prisma/migrations/20261231000000_fix_order_discount_percent_check/migration.sql` | migration content only; DB history lacks its applied record |

## SQL evidence (all SELECT-only)

1. `sys.tables/sys.schemas/sys.columns` + pre-aggregated `sys.dm_db_partition_stats`: 22 dbo tables, column and row counts in [03_DATABASE_AS_IS.md](./03_DATABASE_AS_IS.md).
2. `sys.foreign_keys/sys.foreign_key_columns/sys.columns`: parent/reference columns and delete action; 38 FKs, all enabled/trusted.
3. `sys.key_constraints/sys.indexes/sys.index_columns`: 22 PKs, 9 unique constraints; four standalone unique indexes.
4. `sys.check_constraints`: physical definition `RfqQuotation_orderDiscountPercent_ck = ([orderDiscountPercent]<(100))`; CHECK/FK disabled/untrusted aggregate is zero.
5. Status GROUP BY on PriceBank/Profile/Specification/Mapping/Quotation/User; plus `COUNT_BIG` scalar checks: 3,461 PriceBank, 606 profiles, 49 specs, 94 mappings, 35 RFQs; 27 active specs without active mappings; mapping orphans/inactive targets/duplicate groups all zero.
6. `dbo.SystemSetting` SELECT: 6 pricing/approval setting values summarized in [10_BUSINESS_RULES_AND_CONSTANTS.md](./10_BUSINESS_RULES_AND_CONSTANTS.md).
7. `_prisma_migrations` SELECT: 15 rows, 14 succeeded, 1 rolled back, none incomplete; discount CHECK migration unrecorded.
8. Specific product mapping SELECT for `INT_04.4`, `INT_05.4`, `OUT_01.1`: profile/version/length/finish/unit/baseline values in [05_PRODUCT_SPECIFICATION_MAPPING.md](./05_PRODUCT_SPECIFICATION_MAPPING.md).
9. ProductSpecification provenance SELECT: 49 rows from one workbook/hash; same hash computed from local source.
10. NotificationEmailOutbox status SELECT: 87 `SENT`; this does not establish recipient inbox delivery.

No source query read customer names, quote text, credentials, password hashes or tokens. Environment type and backup status remain unverified.
