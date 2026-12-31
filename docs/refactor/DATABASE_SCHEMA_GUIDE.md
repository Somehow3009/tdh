# Hướng dẫn cấu trúc database TDH Fast Estimation

## 1. Phạm vi và nguồn chính xác

Tài liệu này mô tả schema SQL Server `DTHPortal` đã được kiểm tra ngày 25/12/2026. Schema ứng dụng chuẩn nằm tại `prisma/schema.prisma`; các thay đổi cấu trúc được quản lý bằng thư mục `prisma/migrations/`.

Database hiện có 16 bảng nghiệp vụ do Prisma quản lý và một bảng kỹ thuật `_prisma_migrations`. Tài liệu `docs/04_DATA_MODEL.md` còn chứa DDL PostgreSQL đời cũ; không chạy DDL đó trên SQL Server. Danh sách khái niệm trong `docs/refactor/06_DATA_MODEL_API.md` cũng có một số bảng mục tiêu chưa tồn tại trong ứng dụng hiện tại, ví dụ `Team`, `Delegation`, `Product`, và `QuotationItem`.

## 2. Bức tranh tổng thể

```text
User ──< RfqQuotation (người tạo / người được giao / người duyệt)
  │              ├──< RfqBomItem             BOM và chi phí thành phần
  │              ├──── RfqCostBreakdown      tổng hợp chi phí, quan hệ 1:1
  │              ├──< RfqStatusLog           các chặng và hành động
  │              ├──< RfqVersionHistory      snapshot từng phiên bản
  │              ├──< RfqDiscountAudit       lịch sử điều chỉnh giá
  │              └──< RfqNotification ───── NotificationEmailOutbox
  │
  ├──< PriceBank ──< PriceHistory
  ├──< TechnicalNorm
  ├──< ProductCostingProfile ──< ProductCostingProfileAudit
  └──< SalesTermsPreset ──< RfqQuotation

SystemSetting lưu các cấu hình số dùng chung.
```

`BIGINT` được dùng cho primary key/foreign key. API trả ID dưới dạng chuỗi thập phân; không ép sang JavaScript `Number` vì có thể mất độ chính xác.

## 3. Danh sách toàn bộ bảng hiện có

| Bảng | Lưu gì | Quan hệ/chú ý |
|---|---|---|
| `User` | Tài khoản, role, phòng ban, cấp bậc, trạng thái hoạt động, thông tin đổi mật khẩu | `managerId` trỏ lại `User` để gán Sales Staff cho Team Lead. Role và department là chuỗi có CHECK constraint; chưa có bảng `Team` hoặc `Department`. |
| `PriceBank` | Đơn giá vật tư, đơn vị, tiền tệ, nguồn và phiên bản giá | `createdById`, `approvedById` trỏ đến User. Có nhiều dòng lịch sử trong `PriceHistory`. |
| `PriceHistory` | Giá cũ/mới, đơn vị/tiền tệ cũ/mới, người và thời điểm đổi | Mỗi dòng thuộc một `PriceBank`; dùng để tra cứu thay đổi giá. |
| `TechnicalNorm` | Định mức kỹ thuật như yield factor, keo, phiên bản và trạng thái | Có người tạo/duyệt. Schema hiện tại không có bảng lịch sử riêng cho từng thay đổi định mức. |
| `ProductCostingProfile` | Profile tính giá nhập từ workbook: mã, nhóm, quy cách, đơn vị, giá/giá vốn nền, nguồn Excel và JSON BOM/công thức | `RfqQuotation.costingProfileId` có thể trỏ tới profile được dùng. Unique theo `profileCode + profileVersion`. |
| `ProductCostingProfileAudit` | Trước/sau khi nhập hoặc thay đổi profile, batch, workbook, backup reference, actor và hai approver | Trỏ tới profile, người thao tác, Technical approver và Pricing approver. |
| `RfqQuotation` | Bản ghi gốc của một báo giá: khách hàng, người tạo, giá/tổng, phiên bản, điều khoản, trạng thái duyệt, stage hiện tại và người được giao | Bảng trung tâm. Có thể liên kết profile, terms preset và các bảng con bên dưới. `approvalStatus` khác `dealStatus`. |
| `RfqBomItem` | Các thành phần BOM/chi phí phục vụ tính giá và thẩm định | Nhiều dòng thuộc một báo giá. Đây là BOM nội bộ, **không phải** bảng hạng mục thương mại riêng của khách hàng. |
| `RfqCostBreakdown` | Tổng hợp chi phí vật liệu, nhân công, overhead, giá vốn, tỷ lệ và giá đề xuất | Quan hệ 1:1 với báo giá qua `rfqQuotationId` unique; dữ liệu tài chính nhạy cảm, API phải mask theo role. |
| `RfqStatusLog` | Lịch sử từng stage: phòng đi/đến, thời gian vào/ra, hành động, ghi chú và actor | Nhiều log thuộc một RFQ; là lịch sử quy trình, không thay thế trạng thái hiện tại trên `RfqQuotation`. |
| `RfqVersionHistory` | Snapshot JSON bất biến theo phiên bản báo giá và lý do thay đổi | Mỗi dòng thuộc RFQ và có người ghi nhận; unique theo `quotationId + version`. |
| `RfqDiscountAudit` | Actor/role, điều chỉnh hệ số theo dòng/đơn, lý do và thời điểm | Gắn với RFQ; dùng để audit thay đổi giá trong phê duyệt và chỉnh sửa. |
| `SalesTermsPreset` | Mẫu điều khoản thương mại cá nhân của Sales: giao hàng, tiến độ, thanh toán, bảo hành, hiệu lực | Có chủ sở hữu User; User có thể đánh dấu preset ưa thích; báo giá có thể tham chiếu một preset. Payment percentage thực tế được lưu trong snapshot báo giá. |
| `RfqNotification` | Thông báo theo người nhận, RFQ/sự kiện, ưu tiên, trạng thái đã đọc/đã xử lý | Unique theo `recipientUserId + eventKey`; có thể có email outbox tương ứng. |
| `NotificationEmailOutbox` | Hàng đợi gửi email: recipient, event key, trạng thái, retry, lease, thời điểm gửi/lỗi | Quan hệ 1:1 với notification; không phải bảng lịch sử thông báo giao diện. |
| `SystemSetting` | Cặp `settingKey` và `numberValue` cho tỷ giá, ngưỡng, ID người duyệt và các thiết lập số | Bảng cấu hình key/value; không lưu danh sách user/team hoặc dữ liệu báo giá. |
| `_prisma_migrations` | Tên migration, thời điểm bắt đầu/kết thúc, trạng thái và log áp dụng | Bảng kỹ thuật do Prisma quản lý; không chỉnh sửa thủ công. |

## 4. Báo giá được lưu như thế nào?

`RfqQuotation` là bản ghi gốc, nhưng không gom mọi dữ liệu vào các cột của một bảng:

1. Thông tin chung và trạng thái hiện tại nằm ở `RfqQuotation`.
2. Cấu hình profile và dữ liệu tính giá tại thời điểm tạo được chụp vào `costingProfileSnapshotJson`. Với báo giá nhiều hạng mục, danh sách sản phẩm thương mại và tổng từng dòng cũng nằm trong snapshot JSON này; hiện không có bảng `QuotationItem`.
3. Các thành phần BOM nội bộ nằm thành nhiều dòng trong `RfqBomItem`; tổng hợp tài chính nằm ở `RfqCostBreakdown`.
4. Mỗi lần thay đổi phiên bản tạo snapshot trong `RfqVersionHistory`; thay đổi hệ số được ghi thêm trong `RfqDiscountAudit`.
5. Hành trình duyệt lưu trạng thái hiện tại ở `RfqQuotation` và các sự kiện đã xảy ra ở `RfqStatusLog`.
6. Notification theo recipient nằm ở `RfqNotification`; email có thể được xếp hàng riêng trong `NotificationEmailOutbox`.

Vì vậy, xem riêng `RfqQuotation` không đủ để dựng lại toàn bộ lịch sử hoặc chi tiết BOM của một báo giá.

## 5. Excel, hình ảnh và dữ liệu trong database

- Workbook quy cách TDSW được đọc tại runtime để tạo lựa chọn cascade; danh mục quy cách và hình ảnh không có bảng riêng trong schema hiện tại.
- Profile có giá/giá vốn được nhập vào `ProductCostingProfile`, có nguồn workbook/sheet/row và snapshot BOM/công thức riêng.
- `PriceBank` và `TechnicalNorm` là các bảng master vật tư/định mức của ứng dụng; không đồng nghĩa với toàn bộ profile giá lấy từ workbook.
- Hình ảnh sản phẩm là asset trong `public/product-images/`, không lưu blob ảnh trong SQL Server.
- PDF/Excel báo giá được tạo từ dữ liệu và snapshot; không có bảng `ExportDocument` trong schema hiện tại.

## 6. Các quan hệ chính

```text
User.managerId ───────────────> User.id
User ──< RfqQuotation.createdByUserId
User ──< RfqQuotation.assignedManagerId
User ──< RfqQuotation approver/locker fields

ProductCostingProfile ────────< RfqQuotation
ProductCostingProfile ────────< ProductCostingProfileAudit
PriceBank ────────────────────< PriceHistory
User ──< PriceBank / PriceHistory / TechnicalNorm / ProductCostingProfileAudit

RfqQuotation ────────────────< RfqBomItem
RfqQuotation ───────────────── RfqCostBreakdown (1:1)
RfqQuotation ────────────────< RfqStatusLog
RfqQuotation ────────────────< RfqVersionHistory
RfqQuotation ────────────────< RfqDiscountAudit
RfqQuotation ────────────────< RfqNotification ── NotificationEmailOutbox (0:1)
SalesTermsPreset ─────────────< RfqQuotation
```

Các quan hệ bắt buộc và `onDelete` được định nghĩa trong Prisma schema/migration. Không xóa trực tiếp record cha để dọn dữ liệu demo nếu chưa kiểm tra các bảng con và chính sách lưu lịch sử.

## 7. Gợi ý đọc dữ liệu cho một báo giá

Để tra một RFQ theo mã `rfqCode`, đọc theo trình tự:

1. `RfqQuotation`: trạng thái, người tạo/người duyệt, profile code, tổng và snapshot.
2. `RfqVersionHistory`: các phiên bản và snapshot từng lần cập nhật.
3. `RfqStatusLog`: ai chuyển stage, chuyển từ đâu tới đâu, lúc nào.
4. `RfqBomItem` và `RfqCostBreakdown`: dữ liệu BOM/tài chính nội bộ theo quyền.
5. `RfqDiscountAudit`: thay đổi hệ số và lý do.
6. `RfqNotification` (và nếu cần `NotificationEmailOutbox`): thông báo được gửi tới ai và trạng thái giao email.

Khi tìm dữ liệu giá đầu vào, theo `costingProfileId`/`costingProfileCode` tới `ProductCostingProfile`; dùng `sourceWorkbook`, `sourceWorksheet`, `sourceRow` để truy về Excel gốc. Không giả định profile đang active hôm nay chính là profile snapshot đã dùng cho RFQ cũ.

## 8. Kiểm tra schema trên môi trường khác

- Đọc model/field/foreign key: `prisma/schema.prisma`.
- Kiểm tra migration đã áp dụng: `npx prisma migrate status`.
- Không chạy PostgreSQL DDL trong `docs/04_DATA_MODEL.md` trên SQL Server.
- Không chạy `prisma db push` hoặc sửa trực tiếp CHECK constraint để tạo dữ liệu mẫu; thay đổi schema phải đi qua migration đã duyệt.
- Chỉ dùng database được xác nhận là test/demo; không ghi/xóa dữ liệu sản xuất khi chưa có phê duyệt riêng.
