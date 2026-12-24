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
- `PENDING_TEAM`
- `PENDING_PRICING`
- `PENDING_TECHNICAL`
- `PENDING_SALES_MANAGER`
- `PENDING_EXECUTIVE`
- `APPROVED`
- `REJECTED`
- `REVISION_REQUIRED`

### DealStatus

- `PENDING`
- `WIN`
- `LOST`

Không để `LOST` thay cho trạng thái từ chối hoặc ngược lại.

## 3. Luồng sales staff

```text
Tao/Sua draft
 -> Submit
 -> Chon approver theo scope va routing policy
 -> Phê duyệt
 -> Bản chính thức

Tao/Sua draft
 -> Submit
 -> Approver tra lai
 -> Sales sua
 -> Submit lai
 -> Approver tiep tuc tu stage da duoc reset
```

Sales Staff chỉ gửi cho phê duyệt khi tất cả hạng mục đã có giá hợp lệ.

## 4. Luồng approval

### Trường hợp giá bình thường

- Giá <= policy cost/price.
- Hệ số >= 1.00.
- Tổng đơn < 500 triệu.
- Tạm ứng >= 50%.
- Không có trigger ngoại lệ.

Kết quả: auto approved hoặc chỉ cần Trưởng team/Phòng Báo giá tùy cấu hình cuối cùng. Trường hợp này không được tự động gửi Sếp Hiếu.

### Trường hợp giảm giá

- Hệ số < 1.00 phải có lý do.
- Trưởng team/Phòng Báo giá phải xem.
- Chị Dung duyệt nếu hệ số >= 0.95 và không có ngoại lệ.
- Sếp Hiếu duyệt nếu hệ số < 0.95.

### Trường hợp đơn lớn

- Tổng đơn >= 500 triệu trước VAT: gửi Sếp Hiếu.
- Sếp Hiếu xem toàn bộ quote và có thể duyệt hoặc trả lại.

### Trường hợp tạm ứng

- 50%/50% là mặc định.
- Tạm ứng > 50%: không tạo approval riêng chỉ vì tỷ lệ cao hơn.
- Tạm ứng < 50%: gửi Chị Dung duyệt, trừ trigger Executive giá trị lớn hoặc hệ số < 0.95 thì Executive được ưu tiên.
- Quy trình chính thức chỉ dùng **50%**. Yêu cầu demo trước đây ghi 40% là chưa thống nhất và phải được khóa lại.

## 5. Thứ tự routing

Thứ tự routing ưu tiên:

1. Data chưa đủ hoặc Technical chưa duyệt.
2. Hệ số < 0.95.
3. Tổng đơn >= 500 triệu.
4. Cost/price vượt policy.
5. Hệ số < 1.00 hoặc <threshold cấu hình.
6. Tạm ứng < 50%.
7. Team scope / trưởng phòng review.
8. Auto-approved.

Executive trigger luôn ưu tiên route Executive. Sales Manager không được thể hiện là người duyệt cuối nếu Executive đã được kích hoạt.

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

