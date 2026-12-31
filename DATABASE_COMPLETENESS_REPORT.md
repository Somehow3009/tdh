# Database Completeness Report

## Kết luận

**Kết luận tổng thể: C — database đủ để lưu và tra baseline giá của 86 costing profile đã import, nhưng chưa đủ cho toàn bộ danh mục quy cách Sales và các phép tính sheet vật tư thi công.** Nếu tiêu chí là “toàn bộ Excel cần dùng ở Sales phải là dữ liệu có cấu trúc trong SQL”, hiện trạng chưa đạt; xem [`DATABASE_CHANGE_PROPOSAL.md`](./DATABASE_CHANGE_PROPOSAL.md).

Sales baseline hiện lấy giá từ `ProductCostingProfile` trong SQL, không tính trực tiếp workbook tại runtime. Điểm thiếu chính là specification metadata: API tái dựng từ profile rows nhưng không đưa vào các trường finish layer, overall width, treatment, surface options hoặc application. Đây là **lỗi completeness/API mapping**, không phải bằng chứng thiếu các baseline price rows đã import.

## Nguồn và số liệu đã xác minh

Đã chạy SELECT-only trên SQL Server `DTHPortal`; không import, migrate, cập nhật hay tạo quotation.

| Dữ liệu | Kết quả live SQL | Đánh giá |
|---|---:|---|
| `ProductCostingProfile` từ 3 workbook 1225 | 86, tất cả ACTIVE/isActive | Đúng trạng thái tổng đã nêu. |
| Workbook 1 — `1- Van vach trong 1225.xlsx` | 0 profile | Không có profile READY được nhập. |
| Workbook 2 — `2- Van san trong nha 1225.xlsx` | 84 profile | Toàn bộ 84 candidate được xếp READY. |
| Workbook 3 — `3- Van vach ngoai 1225.xlsx` | 2 profile | Hai profile OUT_01.1 được xếp READY. |
| `PriceBank` từ 3 workbook | 296: 112 + 77 + 107 | 290 ACTIVE và 6 DRAFT; mỗi workbook có 2 DRAFT. |
| `ProductCostingProfileAudit` | 86 | Có audit row cho mỗi profile nguồn đã nhập. |
| `TechnicalNorm` | 6 | Có hai phiên bản ACTIVE đồng thời cho `2_LAYER` và `3_LAYER`. |
| `SalesProductCatalog` | 167 rows / 49 distinct `salesSku` | Không phải nguồn selector chính của Sales endpoint hiện tại. |
| `RfqQuotation` / `RfqBomItem` / `RfqCostBreakdown` | 33 / 33 / 33 | Existing quotation/cost snapshots; audit không tạo thêm. |

Tất cả 86 imported profiles có unit và giá thành/giá bán dương theo query đã chạy; BOM/calculation JSON parse được. Không thấy trùng `(profileCode, profileVersion)`. `catalogProductCode` nằm tại `ProductCostingProfile.bomJson.catalogProductCode`, không phải cột có kiểu hoặc khóa ngoại.

### PriceBank

296 rows được phân bổ như sau:

| Workbook | ACTIVE | DRAFT | Tổng |
|---|---:|---:|---:|
| `1- Van vach trong 1225.xlsx` | 112 | 2 | 114 |
| `2- Van san trong nha 1225.xlsx` | 75 | 2 | 77 |
| `3- Van vach ngoai 1225.xlsx` | 103 | 2 | 105 |
| **Tổng** | **290** | **6** | **296** |

Sáu DRAFT là các giá 0 chưa được xác nhận nghiệp vụ: workbook 1 `CSDL!L43` (Sơn mặt B) và `CSDL!J58` (keo); workbook 2 `CSDL!L46`, `CSDL!J60`; workbook 3 `CSDL!L50`, `CSDL!J63`. Chúng không phải giá active. Parser cấp `SRC-...` từ workbook/sheet/cell; không phải mã nguyên liệu gốc.

### Vì sao workbook 1 có 0 profile READY

Manifest 128 ứng viên ghi rõ: workbook 1 có **16 BLOCKED** và **8 NEEDS_BUSINESS_CONFIRMATION**:

- 16 dòng có profile không có chiều dài vật lý, trong khi spec workbook cho nhiều chiều dài và chưa có xác nhận rằng giá M2 không phụ thuộc chiều dài.
- 8 dòng có một chiều dài candidate, nhưng Pricing chưa xác nhận dòng costing M2 áp dụng cho chiều dài đó; manifest không tự chép chiều dài vào profile.
- Do đó không được nhập 24 dòng này như 24 cấu hình READY. Không có import thêm 42 profile bị loại: tổng manifest là 34 BLOCKED + 8 cần xác nhận; workbook 3 có 15 case BLOCKED vì thiếu mapping chiều dài và 3 case không có exact code/thickness/width match.

Manifest nói rõ `READY` chỉ chứng minh mapping cơ bản/biến thể costing, không chứng nhận treatment, surface, application hoặc live Sales/API mapping. Vì vậy không dùng `86 READY` để kết luận toàn bộ specification đã sẵn sàng.

### Hai `OUT_01.1` có `lengthMm = NULL`

SQL có hai profile `OUT_01.1`: FINISHED `WB-2580E94098893CB5` và NONE `WB-0506ACCA187D58D0`. Cả hai lưu chiều dày 9, rộng profile 92, unit M2, nhưng `lengthMm = NULL`. Nguồn `F5` là công thức `1000000/E5` (yield/SL per m²), không phải chiều dài sản phẩm. Workbook quy cách ghi 2–6 m theo bước 1 m; code có mapping xác nhận rõ cho range này. Không điền chiều dài giả vào database.

## Mẫu Excel → parser → SQL profile → API source mapping → UI/giá kỳ vọng

Giá dưới đây được đối chiếu từ workbook/parser evidence và live SQL profile rows. **Không gọi live authenticated API và không chạy Playwright**, vì không có phiên đăng nhập/API test an toàn trong phiên audit. Giá API nêu là giá dự kiến theo code path nếu request chọn đúng profile; không tuyên bố API response đã PASS.

| Sản phẩm/biến thể | Workbook row / source formula | Profile SQL (code/version, giá VND; cost VND; unit) | API/UI đánh giá |
|---|---|---|---|
| `INT_05.4`, 15×115×1200, FINISHED | `Bảng tính_Sơn HT!174`, giá `S174`, cost `P174` | `WB-D424991C586E8E15`; 1,607,000 / 860,000 / M2 | Giá SQL đã có; UI mapper không trả finish layer nên không tới dropdown dimensions. |
| `INT_05.4`, 15×115×1200, UNFINISHED | `Bảng tính_Không sơn!174` | `WB-BDD90B07A2E0381A`; 1,264,000 / 676,000 / M2 | Giá SQL đã có; production UI vẫn thiếu source finish-layer metadata. |
| `INT_04.4`, 18×115×1500, FINISHED | `Bảng tính_Sơn HT!57` | `WB-2D535A0C7D3774E4`; 1,738,000 / 930,000 / M2 | Giá/profile khớp chính xác. |
| `INT_04.4`, 18×115×1500, UNFINISHED | `Bảng tính_Không sơn!57` | `WB-2D11D69FF9E9FD0E`; 1,394,000 / 746,000 / M2 | Giá/profile khớp chính xác. |
| `OUT_01.1`, 9×92, FINISHED, chiều dài spec 2–6 m/step 1 m | `Bảng tính_Sơn HT!5`, `F5=1000000/E5`, `S5=726000`, `P5=389000` | `WB-2580E94098893CB5`; 726,000 / 389,000 / M2; length NULL | NULL đúng về mặt dữ liệu nguồn; helper có exact approved range. |
| `OUT_01.1`, 9×92, UNFINISHED, cùng range | `Bảng tính_Không sơn!5`, `S5=412000`, `P5=220000` | `WB-0506ACCA187D58D0`; 412,000 / 220,000 / M2; length NULL | Giá đã có; không suy diễn thành một chiều dài cụ thể. |

## Kiểm tra cấu trúc và quan hệ theo bảng

| Bảng | Dữ liệu / giới hạn liên quan |
|---|---|
| `ProductCostingProfile` | Cột typed cho category/name/finish/dimensions/unit/cost/price/version/source; `bomJson` và `calculationJson` giữ evidence. Unique `(profileCode, profileVersion)` nhưng không có typed catalog product code hoặc FK đến specification master. |
| `PriceBank` | Unit price, currency, source workbook/sheet/cell, material group/version/status; unique `(materialCode, priceVersion)`. 296 rows là giá trị nguồn theo cell, không phải mapping FK tới component rows. |
| `TechnicalNorm` | 6 norms; cả `norm_v2026.1` và `norm_v2026.2` đều ACTIVE cho `2_LAYER` và `3_LAYER`. Query chỉ theo structure type có thể mơ hồ; cần quy tắc pin version trước khi dùng bảng này làm công thức runtime. |
| `SalesProductCatalog` | Có SKU/name/category/default profile ID/units nhưng không có thickness, finished/overall width, chiều dài, finish layer, treatment, surface/application. `INT_05.4`, `INT_04.4`, `OUT_01.1` mỗi mã có 3 catalog rows; mỗi nhóm chỉ có 1 `defaultCostingProfileId` distinct. Prisma model không khai báo FK cho trường default profile hoặc unique `salesSku`. |
| `ProductCostingProfileAudit` | 86 rows theo source profile; audit trail không thay thế source specification master. |
| `RfqQuotation` | 33 quotes hiện có snapshot JSON; query thấy 0 `costingProfileId` được set cho các quote này, nên FK code-mismatch count 0 không chứng minh snapshot từng item khớp profile. |
| `RfqBomItem` | 33 rows, lưu BOM snapshot của quotation; không phải import danh mục BOM từ ba workbook. |
| `RfqCostBreakdown` | 33 rows, lưu kết quả tổng hợp quotation; không phải bảng lưu công thức Excel hoặc profile pricing source. |

## Integrity gaps được xác nhận

1. **Danh mục quy cách chưa được lưu đầy đủ trong SQL.** `SalesProductCatalog` thiếu các cột spec; endpoint production cũng không dùng bảng này để tạo selector.
2. **API mapper làm rơi trường TDSW.** Từ SQL profile, mapper gán `overallWidthMm: null`, `finishLayer/treatment/application` rỗng và `surfaceOptions: []`; `woodMaterial` chỉ là enum `woodSpecies`.
3. **`INT_05.4` được nhận diện nhưng không sử dụng được đầy đủ trên UI.** Code nằm trong JSON và có sáu profile; API tạo tên/profile từ SQL nhưng không có finish layer. UI chỉ render khối dimension sau khi có finish layer, do đó dimensions không được mở trong luồng này. Image manifest cũng không có `INT_05.4`.
4. **`Bảng tính VT thi công` không nhập.** Các giá gói/vật tư và BOM package từ các sheet này không có record tương ứng; `PriceBank.VTP1..VTP6` là SKU khác, không chứng minh các giá trong sheet đã nhập.
5. **Formula fidelity chỉ một phần.** Formula cells của dòng profile giữ trong `bomJson`; công thức CSDL được nhập theo cached result và source cell, không lưu biểu thức. Không thể tái dựng đầy đủ tính toán từ SQL.
6. **Norm version có nhiều ACTIVE.** Cần chọn version theo phê duyệt thay vì mặc định lấy một dòng.

## Trạng thái kiểm thử

- Database: **SELECT-only đã chạy**; xác nhận counts và các profile đại diện nêu trên.
- API live: **NOT TESTED**; không có response authenticated để đối chiếu.
- Sales UI/Playwright: **NOT TESTED**; code path cho thấy selector issue, nhưng không tuyên bố đã nhìn thấy live UI.
- DB/schema writes, migrations, imports, quotations: **không thực hiện**.
