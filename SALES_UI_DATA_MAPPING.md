# Sales UI Data Mapping Audit

## Call path đã xác minh trong source

```text
Sales page
  └─ GET /api/v1/quotations/product-profiles
       ├─ SQL: ProductCostingProfile (cột typed + bomJson.catalogProductCode)
       ├─ filter: ACTIVE/selectable/eligibility manifest + usable price/cost/unit
       └─ tdswSpecificationsFromCostingProfiles()
            └─ specifications[] được tái dựng từ profile SQL, không từ workbook spec đầy đủ

Sales chọn sản phẩm/mã/kích thước/finish
  └─ POST /api/v1/quotations/calculate (items[])
       ├─ đọc lại profile candidates từ SQL
       ├─ exact code/version/dimensions/finish selection
       ├─ baselineUnitPrice + baselineCost + unit từ ProductCostingProfile
       └─ status CALCULATED / UNCONFIGURED / AMBIGUOUS_PROFILE

Sales lưu quotation
  └─ POST /api/v1/quotations/create (items[])
       ├─ gọi lại calculateMultiItemRows() phía server
       ├─ tạo snapshot items/profile/version/giá
       └─ transaction: RfqQuotation + RfqBomItem + RfqCostBreakdown
```

`GET /product-profiles` trong [`quotations.ts`](./src/server/routes/quotations.ts) dùng Prisma SQL profiles; frontend gọi endpoint tại [`page.tsx`](./src/app/sales/page.tsx). Endpoint calculation không đọc workbook file: helper `calculateWorkbookProfileQuote()` nhận giá trị profile SQL. Tên “workbook profile” chỉ nói giá baseline có nguồn từ workbook đã import. `POST /create` gọi lại `calculateMultiItemRows()` trước transaction nên không tin giá do client gửi.

`IMPORT_ELIGIBILITY.json` được đọc như manifest kiểm soát lựa chọn; đó không phải nguồn giá/catalog runtime. API route sử dụng `tdswSpecificationsFromCostingProfiles()`, không gọi `getTdswProductSpecifications()` (Excel loader). `getTdswProductSpecifications()` và `tdswFrontendMockSpecifications.json` được dùng trong tests. Các workbook costing được đọc ở importer/test/validation scripts.

## Dropdown và dữ liệu nguồn

| Trường giao diện | Cần dữ liệu | Nguồn hiện tại | Đủ chính xác? / lỗi quan sát được |
|---|---|---|---|
| Nhóm sản phẩm / hướng Indoor-Outdoor | Product category có profile được phép bán | UI state + danh sách `specifications[]` từ API SQL | Chỉ thấy category có profile READY: hiện 84 flooring, 2 outdoor wall; không có indoor wall từ workbook 1. |
| Sản phẩm | Tên TDSW của dòng spec | API hiện dùng `ProductCostingProfile.productName`; tên catalog nằm ở `SalesProductCatalog.productName` nhưng endpoint không đọc bảng này | Có thể khác label source. `INT_05.4` profile name là “Sàn đế gỗ Thông Thermo + ván lạng Ash Thermo”; catalog name là “Ván sàn kỹ thuật Thermo 02 lớp”. |
| Mã quy cách | `INT_`/`OUT_` code exact | `bomJson.catalogProductCode` → `specifications.productCode` | Có thể hiện `INT_05.4`; đây không phải `profileCode` `WB-...`. |
| Profile/image | Hình đúng mã quy cách | Bundled image manifest theo product code | `INT_05.4` không có entry trong `productReferenceImageManifest.ts`; response mapper cho `imageSrc: null`, UI ghi “Chưa có ảnh”. Không lấy profile image trực tiếp từ file spec trong production endpoint. |
| Chủng loại gỗ | Source label H, như “Gỗ thông Radiata…” | `ProductCostingProfile.woodSpecies` enum/heuristic | Mất chi tiết lớp gỗ/độ dày; không bằng giá trị H trong workbook. |
| Lớp phủ hoàn thiện | Source I | API mapper trả `finishLayer: ""` | Thiếu; UI không có lựa chọn source hợp lệ. |
| Chiều dày | C mm | `ProductCostingProfile.thicknessMm` | Có cho profile được map. |
| Mặt rộng hoàn thiện | D mm | `ProductCostingProfile.widthMm` → `finishedWidthMm` | Có cho profile được map. |
| Chiều rộng tổng | E mm | Mapper luôn `overallWidthMm: null` | Thiếu; UI ẩn dropdown vì không có option. |
| Chiều dài | F (literal/range/step) | Profile `lengthMm`; OUT_01.1 có confirmed range helper | Profile fixed length có thể map; raw range không nằm trong SQL. |
| Hoàn thiện bề mặt | K:N options | Mapper luôn `surfaceOptions: []` | Thiếu; không thể xác thực production surface selection. |
| Công nghệ xử lý | J | Mapper `treatment: ""`; riêng OUT_01.1 có static confirmed mapping | Hầu hết source values chưa được lưu. Static exception không thay thế master data. |
| Ứng dụng | O | Mapper `application: ""` | Thiếu. |
| Có sơn/không sơn | Pricing variant | `ProductCostingProfile.finishType` (`FINISHED` / `NONE`) từ sheet Sơn HT/Không sơn | Giá baseline có hai profile, nhưng đây không phải `finishLayer` từ workbook quy cách. |
| Số lượng/unit | Unit của profile và số lượng Sales | Profile unit trong response; UI TDSW dùng `MOCK_QUANTITY_UNITS = ["m²","thanh","tấm"]` | UI vẫn cho đổi unit dù profile SQL có unit; backend kết quả trả unit profile. Đây là nguy cơ lệch cách hiểu số lượng, không phải nguồn giá mock. |
| Giá/cost | Baseline price/cost và unit | `ProductCostingProfile.baselineUnitPriceVnd`, `baselineCostVnd`, `unit` | Có đủ cho 86 profile imported; profile bị loại không xuất hiện thành giá active. |

## Case `INT_05.4` — điểm dữ liệu bị mất

Source chính xác là `docs/qa/2026_Bang quy cách TD SHIELDWOOD.xlsx`, `TDSW - INTERIOR (new)!A35:O35`:

| Trường nguồn | Giá trị |
|---|---|
| Mã/tên | `INT_05.4` / `Ván sàn kỹ thuật Thermo 02 lớp` |
| C/D/E/F | 15 mm / 115 mm mặt rộng / 120 mm chiều rộng tổng / 1.2, 1.5, 1.8 m |
| H/I | Gỗ thông Radiata ghép kỹ thuật dày 12 mm / Ash Thermo S 3.0 mm |
| K:N | Cào cước và Bắn cát được chọn; tự nhiên/cưa mặt không chọn |
| O | Trống |

SQL có sáu profile chính xác theo catalog code JSON, gồm ba length × FINISHED/NONE. Sample expected:

- 15×115×1200, FINISHED: `WB-D424991C586E8E15`, 1,607,000 VND/M2, cost 860,000.
- 15×115×1200, NONE: `WB-BDD90B07A2E0381A`, 1,264,000 VND/M2, cost 676,000.
- Các chiều dài 1500/1800 cũng có cả hai finish trong SQL.

Nhưng `tdswSpecificationsFromProfiles.ts` chỉ copy `profile.woodSpecies` (ví dụ `ASH`), gán overall width null, và để finish layer/treatment/application rỗng cùng surface array rỗng. UI tính `selectedFinishLayers` từ `finishLayer`; dimension fieldset chỉ hiển thị khi `effectiveSpecificationFinishLayer` có giá trị. Vì vậy endpoint hiện tạo được mã sản phẩm, nhưng luồng UI production không thể mở tiếp quy cách/giá cho `INT_05.4`. Đây là kết luận từ source code, **không phải live API/Playwright observation**.

## Mock, localStorage và Excel runtime

- `newQuotationDemoMode` trong Sales page hiện là `false`; mock treatment/surface/application branch không chạy. Không thấy giá demo 1,000,000 được dùng trong production path hiện tại.
- `tdswFrontendMockSpecifications.json` chỉ được import bởi `tdswProductSpecifications.test.ts`.
- `localStorage` cho `tdh_display_currency` là lựa chọn hiển thị tiền tệ, không phải nguồn baseline price. Module demo quotation storage không được xem là nguồn giá production hiện tại.
- UI quantity dropdown vẫn dùng danh sách mock tĩnh `m²/thanh/tấm` trong flow TDSW, dù unit giá phải lấy từ profile SQL.
- Có mâu thuẫn tài liệu: [`docs/05_API_AND_INTEGRATIONS.md`](./docs/05_API_AND_INTEGRATIONS.md) mô tả DB-first production path; [`docs/06_UI_UX_SPECIFICATION.md`](./docs/06_UI_UX_SPECIFICATION.md) còn mô tả new quotation là demo fixed-price/localStorage. Code hiện tại dùng `newQuotationDemoMode = false`, nên tài liệu 06 không phản ánh đúng code path hiện hành. Không sửa UI/tài liệu trong audit này.

## Trạng thái xác minh

- Code trace: **đã xác minh bằng implementation**.
- SQL source counts và profile sample: **SELECT đã chạy**.
- Live authenticated API: **NOT TESTED**.
- Browser/Playwright với backend thật: **NOT TESTED**.
- Không tạo quotation thật, không gửi email/notification, không gọi mock API để tuyên bố PASS.
