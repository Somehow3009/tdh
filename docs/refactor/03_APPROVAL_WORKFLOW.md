# 03. Luồng tạo và phê duyệt báo giá

## 1. Bước tạo

1. Sales chọn loại trong nhà hoặc ngoài nhà.
2. Chọn sản phẩm/profile.
3. Chọn chủng loại vật liệu theo data.
4. Chọn lớp phủ hoàn thiện.
5. Chọn xử lý nếu dữ liệu có: H3, Thermo S, Thermo D hoặc các xử lý khác.
6. Chọn quy cách/dimension.
7. Chọn đơn vị tính được công nhận: m², m, Vỉ hoặc đơn vị trong workbook.
8. Chọn bề mặt và hoàn thiện.
9. Nhập số lượng và các thông tin bắt buộc.
10. Hệ thống tính giá ngay.
11. Sales nhập điều khoản/market/currency nếu được phép.
12. Thêm hạng mục hoặc lưu draft.

Một hạng mục chỉ được tính giá khi profile, dimension, vật liệu, xử lý, finish, unit và business rule đều resolve duy nhất hoặc có lựa chọn hợp lệ.

## 2. Trạng thái quote

Mỗi quote có hai nhóm trạng thái riêng:

### ApprovalStatus

- `DRAFT`
- `PENDING_PRICING`
- `PENDING_TECHNICAL`
- `PENDING_SALES_MGR` (trạng thái API hiện có cho phê duyệt Sales; người duyệt đích là Director)
- `PENDING_EXEC` (người duyệt đích là Executive)
- `APPROVED`
- `REJECTED`
- `REVISION_REQUIRED`

### DealStatus

- `PENDING`
- `WIN`
- `LOST`

Không để `LOST` thay cho trạng thái từ chối hoặc ngược lại.

## 3. Luồng báo giá theo vai trò

```text
SALES_STAFF tạo/gửi
 -> Team Lead được gán (User.managerId) kiểm tra
 -> Director hoặc Executive theo trạng thái/điều kiện chính sách
 -> Bản chính thức

SALES_TEAM_LEAD tạo/gửi
 -> Director hoặc Executive theo trạng thái/điều kiện chính sách
```

Khi Team Lead duyệt yêu cầu của nhân viên, hệ thống chuyển cùng approval status và giao tiếp cho người duyệt cấp 1 tương ứng. Team Lead chỉ có thể thao tác với yêu cầu được gán cho chính họ; Director/Executive chỉ được thao tác khi đến stage và được giao. Nếu trả lại, phải ghi lý do và báo giá quay về người phụ trách để cập nhật. SALES_STAFF chưa được gán Team Lead sẽ bị chặn khi tạo luồng duyệt, không tự chuyển sang approver khác.

Technical và Pricing vẫn giữ các stage chuyên môn trước phê duyệt Sales. Sau khi hoàn tất Pricing, báo giá được chuyển tới Team Lead trước (nếu owner là SALES_STAFF), hoặc tới người duyệt cấp 1 tương ứng (nếu owner là Team Lead).

## 4. Luồng approval

### Quy tắc cấp phê duyệt sau Team Lead

| Điều kiện/approval status | Người duyệt cấp 1 |
|---|---|
| `PENDING_EXEC`: đơn đạt ngưỡng giá trị, hệ số dưới ngưỡng Executive hoặc trigger Executive khác | Executive (Sếp Hiếu) |
| `PENDING_SALES_MGR`: bao gồm giảm giá thông thường hoặc báo giá bình thường cần Director review | Sales Director (Chị Dung) |

Ngưỡng mặc định của policy hiện hành: tổng đơn từ 500 triệu VND hoặc hệ số dưới 0.95 sẽ vào `PENDING_EXEC`. Các giá trị cấu hình policy hiện hành vẫn được áp dụng; không hardcode người duyệt theo tên. Quy trình Sales mới không tự kết thúc ở `AUTO_APPROVED`: trạng thái được chuyển vào approval để Team Lead (nếu là báo giá nhân viên) và cấp 1 duyệt.

Điều khoản thanh toán mặc định 50% tạm ứng/50% tất toán. Tạm ứng dưới 50% bắt buộc có lý do và, nếu không có trigger ưu tiên Executive, sẽ chuyển thành `PENDING_SALES_MGR`; mức từ 50% trở lên không phát sinh trigger riêng. Trigger thanh toán được áp dụng trong luồng tạo mới, gửi lại và tính lại báo giá.

## 5. Thứ tự routing

1. Dữ liệu chưa đủ hoặc cần thẩm định Technical: chuyển stage chuyên môn tương ứng.
2. Pricing hoàn tất và owner là SALES_STAFF: giao cho Team Lead được gán.
3. Sau khi Team Lead duyệt, hoặc khi owner là Team Lead: giữ nguyên trạng thái trigger và giao cho Director hoặc Executive tương ứng.
4. Executive trigger ưu tiên Executive; không hiển thị Director là người duyệt cuối nếu `PENDING_EXEC`.

Các request không được coi là hoàn tất chỉ bởi thao tác hoàn tất Technical/Pricing; Sales approval dùng endpoint quyết định approval.

## 6. Hành động của approver

Approver có thể:

- Xem bảng hạng mục.
- Xem hệ số gốc, hệ số đề xuất, chênh lệch và tổng đơn.
- Sửa từng hệ số hoặc tổng đơn.
- Nhập lý do chỉnh sửa.
- Đồng ý.
- Từ chối.
- Trả lại để Sales sửa.
- Ghi nhận quyết định và comment.

Approval do Chị Dung sửa:

- Hệ số sửa là dữ liệu chính thức của quote.
- Hệ số không được đổi sau khi quote đã approved mà không tạo revision.
- Sếp Hiếu xem giá trị đã sửa.
- Mọi revision giữ giá trị trước/sau.

## 7. Notification

- Không spam.
- Notification gắn recipient thực tế.
- Deduplicate theo quote/action/event.
- Giữ notification sau khi đã đọc.
- Trạng thái read/handled persist.
- Nội dung neutral, không dùng countdown hay traffic badge.

