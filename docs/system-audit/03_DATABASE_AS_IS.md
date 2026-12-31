# 03 — Database AS-IS

## Phương pháp

Kết nối SQL Server database `DTHPortal`; chỉ chạy `SELECT` trên catalog/system views và aggregate dữ liệu. Không đọc mật khẩu, token, tên khách hàng hoặc chi tiết báo giá. Môi trường (production hay test) và backup không thể xác minh từ quyền audit hiện có.

## Inventory

Database có schema `dbo`, 22 bảng; số cột và row count dưới đây lấy từ `sys.tables`, `sys.columns`, `sys.dm_db_partition_stats` đã aggregate theo `object_id` để tránh nhân row count theo số cột.

| Table | Cột | Rows |
|---|---:|---:|
| `_prisma_migrations` | 8 | 15 |
| `NotificationEmailOutbox` | 14 | 87 |
| `PriceBank` | 17 | 3,461 |
| `PriceHistory` | 13 | 202 |
| `ProductCostingProfile` | 29 | 606 |
| `ProductCostingProfileAudit` | 16 | 86 |
| `ProductSpecification` | 27 | 49 |
| `ProductSpecificationCostingProfile` | 11 | 94 |
| `RfqBomItem` | 23 | 37 |
| `RfqCostBreakdown` | 24 | 35 |
| `RfqDiscountAudit` | 8 | 17 |
| `RfqNotification` | 13 | 100 |
| `RfqQuotation` | 49 | 35 |
| `RfqStatusLog` | 10 | 68 |
| `RfqVersionHistory` | 7 | 36 |
| `SalesProductCatalog` | 7 | 167 |
| `SalesTermsPreset` | 15 | 1 |
| `SurfaceOperationPrice` | 6 | 5 |
| `SystemSetting` | 3 | 11 |
| `TechnicalNorm` | 13 | 6 |
| `User` | 19 | 22 |
| `UserAccountAudit` | 8 | 18 |

## Constraints và quan hệ

- Catalog: 22 PK constraints, 38 FK constraints, 9 unique constraints, 4 standalone unique indexes.
- Không có FK hoặc CHECK constraint bị disable/untrusted trong catalog. Với các mapping đã kiểm tra: 0 orphan; 0 mapping ACTIVE trỏ spec/profile inactive; 0 nhóm key match trùng.
- Cascade delete được khai báo cho `RfqQuotation → RfqBomItem`, `RfqCostBreakdown`, `RfqStatusLog`, `RfqVersionHistory`, `RfqDiscountAudit`. Notification và nhiều quan hệ User dùng `NO_ACTION`.
- `ProductSpecification` dùng `nvarchar(max)` JSON cho length/treatment/surface options, có `ISJSON` checks; `RfqQuotation` và version snapshots cũng chứa JSON dạng string. Kiểu cột vật lý được lấy từ `sys.types`; IDs là `BIGINT`, đa số text `NVARCHAR`, tiền/ratio trong schema là `Float`/SQL `float`.
- `RfqCostBreakdown.rfqQuotationId` là unique (quan hệ 1–1); notification event key duy nhất theo recipient; profile code/version và mapping có unique constraints trong Prisma.

## Dữ liệu master / RFQ

- ProductCostingProfile: 606, đều ở trạng thái ACTIVE trong group-by hiện tại.
- PriceBank: 3,450 ACTIVE + 11 DRAFT.
- ProductSpecification: 44 ACTIVE + 5 DRAFT; 94 active mappings.
- RfqQuotation: 35; RfqBomItem 37; CostBreakdown 35; StatusLog 68; VersionHistory 36; Notification 100; Outbox 87, trạng thái hiện tại đều `SENT`.
- User: 22 account; DB có thêm `SALES_TEAM_LEAD`, `SALES_DIRECTOR`, `SYSTEM_ADMIN`, và role cũ `SALES_MANAGER`. Source còn hỗ trợ `EXECUTIVE_APPROVER`; không thấy role này trong grouping DB.

## CHECK constraint adjustment

SQL Server thực tế có `RfqQuotation_orderDiscountPercent_ck` với định nghĩa `[orderDiscountPercent] < 100`. Do không có lower bound, giá trị âm hợp lệ (markup). API cũng từ chối adjustment `>=100`; UI chuyển hệ số `m` thành `(1-m) × 100`. Điều này khác schema Prisma thuần vì Prisma không biểu diễn CHECK constraints.

## Schema và migration history

`schema.prisma` có 21 domain models; SQL thêm `_prisma_migrations`. Có 15 migration directories; `_prisma_migrations` có 15 rows, 14 succeeded, 1 rolled back, 0 incomplete. Migration `20261231000000_fix_order_discount_percent_check` có file nhưng chưa có record trong history, dù constraint vật lý đã có định nghĩa mới. Đây là schema/history drift cần DBA xử lý theo quy trình; audit không chạy migration.

## Giới hạn

Đã lấy full table/column counts, FK/PK/unique/check metadata và spot-check kiểu dữ liệu/nullable cho các bảng chính; chưa xuất bảng dictionary đầy đủ từng cột vào report. Không kiểm tra backup/restore, grants ở database, SQL Server version/HA, hay mọi trường JSON trong từng báo giá.
