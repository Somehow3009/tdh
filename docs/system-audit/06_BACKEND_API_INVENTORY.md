# 06 — Backend và API

## API surface theo route group

Tất cả router nghiệp vụ dùng `requireAuth`; exception là `/api/health` và login. Route inventory được trích từ các `router.get/post/put/patch/delete` hiện tại.

| Base path | Endpoint group | Handler/source | DB scope |
|---|---|---|---|
| `/api/health` | `GET` | `src/server/index.ts` | Không |
| `/api/v1/auth` | `POST /login`, `POST /change-password` | `routes/auth.ts` | User |
| `/api/v1/masters` | settings GET/PUT; prices GET/POST/PATCH/history/export/import/approve; norms GET/POST/approve | `routes/masters.ts` | SystemSetting, PriceBank/History, TechnicalNorm, User |
| `/api/v1/executive` | `GET /summary` | `routes/executive.ts` | RFQ/workflow aggregates |
| `/api/v1/analytics` | `GET /dashboard-summary` | analytics router trong `routes/quotations.ts` | RFQ aggregates |
| `/api/v1/admin/users` | template/list/export/create/import, email/status/team-lead, edit/soft-delete/restore/audit | `routes/users.ts` | User, UserAccountAudit |
| `/api/v1/quotations` | notifications, product-profiles/image, draft PDF, customers/sales-users, terms presets, costing details/report, list/detail/versions/revision-details, exports, calculate/create/revise, approve/decision/deal, stage/SLA/lock/reprice/BOM/material/financial override | `routes/quotations.ts` | Product/spec/mapping, master data, quote/workflow/audit/notification |
| `/api/products`, `/api/rfq` | catalog GET; calculate/submit POST | `routes/salesApi.ts` | Legacy catalog; calculate/submit trả 410 |

Main Sales requests:
- `GET /api/v1/quotations/product-profiles`
- `POST /api/v1/quotations/calculate`
- `POST /api/v1/quotations/create`
- `POST /api/v1/quotations/:id/revise`
- Detail/history/approval/export routes ở trên.

## Request/data path

`page.tsx` → Next rewrite → `quotationsRouter`/`requireAuth` → route validation & resolver → Prisma queries / `$transaction` → SQL Server. Create/revise dùng idempotency middleware, resolve giá và snapshot BOM/cost/terms, ghi quote cùng children, status log, version history, notification/audit theo transaction.

## Validation/error handling

- ID và numeric validation phần lớn do helper/manual guards; chưa thấy một centralized request-schema framework cho toàn bộ API.
- Exact profile miss trả `UNCONFIGURED`; nhiều match trả `AMBIGUOUS_PROFILE`; importer eligibility lỗi trả 503; P2003 classification/log ở create/revise.
- `requestId` chủ yếu là `x-idempotency-key`/clientRequestId. Generic middleware trả thông báo nội bộ đã rút gọn cho frontend.
- `idempotencyKey()` dùng `Map` trong process, TTL 60 giây; không phải durable cross-instance store.

## Phân loại source

`calculateMultiItemRows` + `calculateWorkbookProfileQuote` là Sales baseline runtime; importer-only workbook parsing và legacy `PriceCalculationEngine` không có caller runtime được tìm thấy. `calculateFromCatalog` còn code trong quotations router nhưng nhánh `lookupFromCatalog` được trả 410 trước đó; xác minh dead branch ở full call graph chưa hoàn tất.

**Còn chưa xác minh:** mọi request/response schema, endpoint-level role matrix, mọi status/error code và actual SQL execution plan cho toàn bộ routes.
