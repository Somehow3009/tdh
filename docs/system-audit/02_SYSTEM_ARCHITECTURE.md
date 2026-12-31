# 02 — Kiến trúc hệ thống

## Sơ đồ runtime

```text
Browser
  → Next.js 14 App Router (src/app)
  → Next rewrite /api/:path* → API_ORIGIN (mặc định http://localhost:4000)
  → Express API (src/server/index.ts)
  → route / service / Prisma Client
  → SQL Server DTHPortal
```

`package.json` định nghĩa tiến trình riêng `dev` (`next dev`) và `server:dev` (`tsx watch src/server/index.ts`). `next.config.mjs` cấu hình proxy rewrite; API không nằm trong `src/app/api` (thư mục không tồn tại).

| Thành phần | Source | Đầu vào → đầu ra | Trạng thái |
|---|---|---|---|
| UI | `src/app/**/page.tsx`, components | Form/list/detail → REST JSON/PDF/XLSX | Code tồn tại; runtime live chưa xác minh |
| API | `src/server/index.ts`, `src/server/routes/*.ts` | HTTP + JWT → JSON/binary | Express, route groups được mount tại dòng 31–38 |
| Business services | `src/server/services/*.ts` | Input đã validate + Prisma → quote/approval/snapshot | Nhiều nhánh đời cũ và mới cùng tồn tại |
| ORM | `prisma/schema.prisma` | Prisma queries/transactions | Provider `sqlserver` |
| Database | SQL Server `DTHPortal` | Tables/constraints/indexes | Kết nối chỉ đọc thành công trong audit; môi trường production/test chưa xác minh |

## Thành phần và phụ thuộc

- `src/server/routes/quotations.ts`: catalog, calculate/create/revise, approval, workflow, export, notifications. Dùng `ProductSpecification`, mapping, `ProductCostingProfile`, `SystemSetting` và các bảng RFQ.
- `src/server/services/costingWorkbook.ts`: parse workbook ở import/test; tính giá từ baseline profile khi API chạy.
- `src/server/services/costingEngine.ts`: công thức BOM/PriceBank, cost, approval và rounding; còn được dùng bởi nhánh tính thủ công, recalculate và legacy code.
- `src/server/services/priceCalculationEngine.ts`: engine lookup theo `SalesProductCatalog`/`PriceBank`; không tìm thấy caller runtime trong source hiện tại.
- `src/server/routes/salesApi.ts`: catalog cũ còn GET; calculate/submit trả HTTP 410.
- `src/server/services/tdswProductSpecifications.ts`: Excel parser; `tdswSpecificationsFromDatabase.ts` là adapter SQL→UI/API.

## Pricing engine và code legacy

Phân biệt ít nhất ba nhóm implementation: profile-baseline (`calculateWorkbookProfileQuote`), BOM cost engine (`calculateQuotationCosting`/`calculateFactoryCost`) và `PriceCalculationEngine` lookup catalog/PriceBank. Các module không có cùng vai trò. Luồng Sales nhiều dòng gửi `POST /api/v1/quotations/calculate` và route này resolve profile chính xác; route legacy `/api/rfq/calculate` và `/api/products/calculate` trả 410. `RfqQuotationForm.tsx` chỉ còn definition và không được render (nút mount trong Sales bị comment).

## Trạng thái repo/runtime

Branch là `feature/phase1-safety-import-prep`; git status ban đầu đã dirty rộng. Không xác định được commit/deployment tương ứng. Browser hiện có trang Sales nhưng request localhost gần nhất lỗi kết nối; không kết luận backend hoặc UI live đang chạy.

**Bằng chứng:** `package.json`; `next.config.mjs`; `src/server/index.ts:30-38`; `src/server/routes/salesApi.ts:25-37`; `src/server/routes/quotations.ts:1451,3958,4419`; `src/app/sales/page.tsx:2139,3048,3271`; tìm caller `RfqQuotationForm`/`PriceCalculationEngine` trong `src`.
