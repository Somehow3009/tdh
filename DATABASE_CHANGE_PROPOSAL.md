# Database Change Proposal

## Quyết định

Không cần thay đổi schema để đọc 86 baseline costing profile đã import: `ProductCostingProfile` đã có giá/cost/unit/version/source, `PriceBank` có giá nguyên liệu theo source cell. Nhưng schema hiện tại **không đủ cho danh mục quy cách Sales đầy đủ và mapping được kiểm soát quan hệ**, và không lưu kết quả/cấu phần các sheet vật tư thi công.

**Đề xuất: C + D theo phạm vi.**

- **Không thêm bảng giá baseline mới** và không sửa 86 profile/296 PriceBank rows.
- Thêm một master spec TDSW và mapping profile chính xác có FK, vì các trường UI cần không có trong `SalesProductCatalog`/`ProductCostingProfile` typed columns và API hiện làm rơi chúng.
- Chưa tạo bảng VTP/package costing trước khi Pricing/Sales xác nhận sheet vật tư thi công là nguồn giá runtime có thẩm quyền hay chỉ là tài liệu nội bộ. Nếu yêu cầu lưu mọi đầu ra sheet để sử dụng lại, bổ sung bảng riêng ở phase sau.

## Vì sao `SalesProductCatalog` / JSON hiện tại chưa đủ

`SalesProductCatalog` có SKU, name, category, `defaultCostingProfileId`, units và active flag; không có dimensions, wood label, finish layer, treatment, surface options, application hoặc source row. Trong SQL có 167 rows/49 SKU; các mã INT_05.4/INT_04.4/OUT_01.1 lặp ba lần và mỗi mã chỉ có một `defaultCostingProfileId` distinct. Bảng này không biểu diễn rõ toàn bộ các variant/length/finish.

`ProductCostingProfile.bomJson.catalogProductCode` cho phép query bằng `JSON_VALUE`, nhưng không có FK/typed key. `tdswSpecificationsFromCostingProfiles()` hiện tái dựng spec từ profile rồi gán một số trường rỗng; giữ JSON costing row không khôi phục được cột H:O của workbook spec.

## Schema đề xuất: specification + explicit profile mapping

### `SalesProductSpecification`

Một record cho mỗi source spec row/version; lưu source workbook, sheet, row để truy dấu.

| Cột | Kiểu SQL Server đề xuất | Ghi chú |
|---|---|---|
| `id` | `BIGINT IDENTITY` PK | Không tái sử dụng profileCode làm PK. |
| `productCode` | `NVARCHAR(100)` NOT NULL | `INT_...` / `OUT_...`, từ cột A; không trộn với `WB-...`. |
| `productName` | `NVARCHAR(500)` NOT NULL | Cột B. |
| `productCategory` | `NVARCHAR(100)` NOT NULL | Giá trị chuẩn hóa theo sheet/category hiện hành. |
| `thicknessMm`, `finishedWidthMm`, `overallWidthMm` | nullable numeric (`FLOAT`/`DECIMAL`) | C/D/E; giữ hai loại width riêng. |
| `lengthSpecification` | `NVARCHAR(250)` NOT NULL | Chuỗi nguồn F nguyên trạng; ranges/lists không được biến thành một chiều dài giả. |
| `lengthOptionsJson` | `NVARCHAR(MAX)` nullable | Giá trị allowed được phân giải theo parser/helper đã kiểm thử; vẫn giữ chuỗi nguồn. |
| `woodMaterial`, `finishLayer`, `treatment` | `NVARCHAR(500)` nullable | H/I/J nguyên văn. |
| `surfaceOptionsJson` | `NVARCHAR(MAX)` NOT NULL | Các lựa chọn K:N; validate JSON ở importer/service. |
| `application` | `NVARCHAR(500)` nullable | Cột O. |
| `imageCode` | `NVARCHAR(100)` nullable | Chỉ key asset đã được xác nhận; không giả định ảnh theo tên. |
| `sourceWorkbook`, `sourceWorksheet`, `sourceRow` | provenance columns | Source xác định. |
| `specificationVersion`, `status`, `isActive` | version/status columns | Không thay đổi lịch sử spec cũ. |
| `updatedAt` | `DATETIME2` | Theo convention hiện hành. |

Ràng buộc/index:

- PK `id`.
- Unique source key `(sourceWorkbook, sourceWorksheet, sourceRow, specificationVersion)`.
- Index `(productCode, productCategory, status, isActive)`.
- Có thể thêm unique `(productCode, specificationVersion, sourceWorksheet, sourceRow)` nếu validator xác nhận không có hai row nguồn trùng khóa.

### `SalesProductSpecificationProfile`

Bridge để map một spec row sang một hoặc nhiều costing profiles (ví dụ FINISHED/NONE, nhiều chiều dài) mà không fuzzy-match theo tên:

| Cột | Kiểu đề xuất | Ghi chú |
|---|---|---|
| `id` | `BIGINT IDENTITY` PK |  |
| `salesProductSpecificationId` | `BIGINT` FK → `SalesProductSpecification.id` |  |
| `productCostingProfileId` | `BIGINT` FK → `ProductCostingProfile.id` | Giá/cost/version vẫn chỉ lấy từ profile hiện có. |
| `mappingStatus` | `NVARCHAR(32)` | `PENDING`/`APPROVED`/`INACTIVE`. |
| `lengthMatchPolicy` | `NVARCHAR(32)` | `EXACT` mặc định; `APPROVED_RANGE` chỉ dùng khi được Pricing phê duyệt rõ. |
| `approvedById`, `approvedAt` | nullable FK/`DATETIME2` | Audit business mapping. |
| `sourceMappingNote` | `NVARCHAR(500)` nullable | Chứng cứ/ghi chú phê duyệt. |

Ràng buộc/index:

- FK hai đầu, `ON DELETE NO ACTION`.
- Unique `(salesProductSpecificationId, productCostingProfileId)`.
- Index theo spec ID/status và profile ID/status.
- Service phải đếm matching profile theo spec + exact selected dimensions + finish/version: **0 → UNCONFIGURED; 1 → dùng profile; >1 → AMBIGUOUS_PROFILE**. Không chọn gần nhất.
- `lengthMm IS NULL` không phải wildcard. `APPROVED_RANGE` cần explicit mapping evidence; OUT_01.1 hiện có thể được backfill chỉ theo range 2–6 m/step 1 m đã xác nhận, không thay đổi `lengthMm` của profile.

Unique bridge không cấm nhiều profile cho cùng spec row (các finish/length hợp lệ). Runtime vẫn phải kiểm tra số profile chính xác sau filter finish/dim/version và báo ambiguity nếu có hơn một candidate.

## Installation/VTP sheet: chưa đủ căn cứ chọn nguồn runtime

Parser bỏ hẳn sheet `Bảng tính VT thi công`/`Bảng tính vật tư thi công`; sheet có BOM package, quantity norms, unit cost, cost/price/margin nhưng không được lưu. Sales route hiện giá VTP qua SKU `VTP1..VTP6` trong `PriceBank`, không qua tổng giá từ sheet. Hai nguồn có thể khác ý nghĩa/phạm vi; không tự hợp nhất.

Nếu chủ nghiệp vụ xác nhận sheet này phải làm nguồn giá package, phase bổ sung nên có `InstallationCostingProfile` (package code/name, unit, baseline cost/price, currency, version/status, source workbook/sheet/row) và BOM detail JSON/bảng con có FK; unique key theo package/version. Trước khi thiết kế/migrate cần xác nhận package code ↔ VTP SKU, áp dụng theo m² hay đơn vị khác, xử lý biển/điều kiện môi trường, và nguồn nào có ưu tiên. Hiện không đề xuất thêm bảng ấy vào migration đầu tiên.

## Migration/backfill an toàn (chưa thực hiện)

1. Chốt source workbook/spec version, xử lý unique-key conflict và phê duyệt các mapping trước migration.
2. Tạo migration add-only: tạo hai bảng mới, FK/index; không update/delete profile, PriceBank, quote, BOM hoặc snapshot hiện có.
3. Import spec workbook vào staging/validator trước; kiểm tra count theo source row, JSON validity, source hash, uniqueness, image asset existence.
4. Backfill bridge chỉ cho các mapping exact và READY đã xác minh. Case BLOCKED/NEEDS_CONFIRMATION để PENDING/không có mapping; không tự copy length hoặc giá.
5. So sánh SELECT-only trước/sau: 86 profile/296 PriceBank bất biến, 42 exclusion không đổi, snapshot quote cũ unchanged.
6. Triển khai API đọc SQL mới; chạy tests exact/missing/ambiguous; sau rollout mới xem xét bỏ source-side reconstruction.
7. Không dùng `prisma db push`; migration được review, backup được xác minh theo quy trình vận hành và chỉ chạy khi có phê duyệt riêng.

## Không nằm trong đề xuất

- Không import 42 profile bị loại.
- Không đổi giá, công thức, tỷ giá hay trạng thái của 86 profile/296 PriceBank rows.
- Không ghi chiều dài cho hai profile OUT_01.1.
- Không tạo quotation để kiểm thử.
- Không chạy migration hoặc ghi database trong audit này.
