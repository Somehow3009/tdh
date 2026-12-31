# 08 — Frontend/UI

## Màn hình và các thao tác chính

| Màn hình | Source | API/chức năng quan sát được |
|---|---|---|
| Login / change password | `src/app/login/page.tsx`, `change-password/page.tsx` | auth login, change-password; token/user giữ trong sessionStorage |
| Sales | `src/app/sales/page.tsx` | danh mục, tính giá, create/revise, manual review, terms, currency/VAT, fees, PDF |
| Sales terms | `src/app/sales/terms/page.tsx` | CRUD personal preset, prefer |
| Sales manager | `src/app/sales-manager/page.tsx`, components | queue, approve/reject, duplicate warning |
| Pricing | `src/app/pricing/page.tsx` | PriceBank, settings, exports/imports, history |
| Technical | `src/app/technical/page.tsx` | TechnicalNorm, BOM detail/recalculate |
| Technical manager | `src/app/technical-manager/page.tsx` | technical manager workflow |
| Executive | `src/app/executive/page.tsx` | summary, review/approve/reject |
| Admin users/settings | `src/app/admin/users/page.tsx`, `admin/settings/page.tsx` | user and system administration |
| Shared notifications/history/detail/PDF | `src/app/components/*` | notification feed, list/detail/history/export |

## Sales form: field behavior

- Customer name, project, customer type, product category/specification, dimensions/length, treatment/surface, quantity/unit, finishing, line/order multiplier, adjustment reason, terms/payment, currency/fees, VAT.
- Catalog loaded from SQL API, profile and specification options; currency rate API; no runtime mock price fallback shown on normal calculated flow.
- Order multiplier defaults to 1.05; line factor initialized separately. VAT defaults 8%; AUD/CAD rate is user input; USD rate comes from server.
- `Tính giá nhanh` calls `/quotations/calculate`; `Lưu báo giá`/revision uses `/create` or `/:id/revise`; manual/unconfigured path uses create with `manualReviewRequest`.
- Form prevents submit while `busy`, checks calculated signature and uses an idempotency key. It can reload reference catalog; errors remain in form state.
- A demo path exists in UI/localStorage. Do not treat demo result as database-backed price; UI labels it demo and says it is not written to DB.

## Risks / code-defined-only labels

- Tooltip describes 1.05 default as +5% and suggests Sales can export at/above 1.05; server may still route by other thresholds.
- Inputs/options/hints are implementation, not proof of approved business rule.
- Browser showed Sales page snapshot, but recent localhost requests failed; no live control behavior was verified.
- `RfqQuotationForm.tsx` is not mounted in current Sales page (only a commented trigger was found); if re-enabled, its old `/api/rfq/*` routes return 410.
- Full control-by-control accessibility, mobile layout, label accuracy, and parity with API response was not verified for every role page.
