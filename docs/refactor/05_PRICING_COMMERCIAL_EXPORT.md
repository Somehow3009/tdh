# 05. Tính giá, điều khoản thương mại và xuất báo giá

## 1. Hệ số kinh doanh

Hệ số được lưu theo tỉ lệ:

- `1.00`: giá gốc.
- `0.90`: giảm 10%.
- `1.10`: tăng 10%.
- `0.9999`: giảm 0.01% và vẫn là giá trị dưới 1.00.

Quy tắc:

- Có hệ số hạng mục.
- Có hệ số tổng đơn.
- Áp dụng hệ số hạng mục trước, sau đó hệ số tổng đơn.
- VAT tính sau các hệ số và phí được xác nhận.
- Lý do bắt buộc khi hệ số khác `1.00`.
- UI hiển thị giá gốc, tăng/giảm chính xác và thành tiền.
- Không dùng chênh lệch làm tròn để che trigger.

## 2. Thứ tự tính

```text
Gia goc tung hang muc
  x he so hạng mục
  = gia hạng mục sau điều chỉnh

Tong tat ca hang muc sau he so hạng mục
  x he so toàn đơn
  = tien truoc VAT/fee

Tien truoc VAT/fee
  + CIF/fee ho tro neu co
  = substrate VAT

Substrate VAT
  x VAT
  = tong thanh toan
```

Không cộng phụ phí vào giá vốn hoặc approval routing. Phụ phí được lưu riêng để xuất.

## 3. VAT

- Dùng VAT do Phòng Giá cấu hình/quote market xác nhận.
- UI không được mặc định một giá trị sai.
- Mức VAT hiện có: 0%, 8%, 10% theo policy/data source.
- VAT không làm thay đổi approval threshold based on pre-VAT order value.

## 4. Điều khoản thương mại

Báo giá dùng mẫu điều khoản chính thức đã được TDH duyệt.

Các điều khoản gồm:

1. Điều khoản báo giá.
2. Hạn hiệu lực.
3. Điều khoản thanh toán.
4. Phương thức giao hàng/vận chuyển.
5. Bảo hành/other approved clauses.

Clause thanh toán gồm hai đợt:

- Tạm ứng: mặc định 50%.
- Tất toán: phần còn lại = 100% - tạm ứng.
- Không tạo đợt thứ ba.

Nếu tạm ứng:

- `>=50%`: không tạo approval riêng.
- `<50%`: cần lý do và Chị Dung duyệt.
- Hệ số <0.95 hoặc đơn >=500 triệu: vẫn route Sếp Hiếu.

Sales chỉ được phép đổi trường:

- Tỷ lệ tạm ứng.
- Tỷ lệ tất toán (tự động bù).
- Nội dung vận chuyển khi mẫu cho phép.
- Nội dung commercial-term nếu user được gán quyền cho template.

Không cho Sales xóa hoặc ẩn clause bắt buộc.

## 5. Ngôn ngữ và currency

- Customer market/customer currency được lưu riêng với internal display currency.
- Hiện tại cần hỗ trợ VND là mặc định.
- USD/CAD/AUD chỉ được thêm theo dữ liệu tỷ giá duyệt.
- Không được đổi internal costing vì changing customer presentation.
- Công thức USD/CAD/AUD phải lưu source rate.

## 6. PDF

PDF customer-facing bắt buộc:

- Logo TDH và TD ShieldWood nếu mẫu được xác nhận.
- Bảng hạng mục.
- STT.
- Tên hạng mục.
- Mô tả/profile.
- Kích thước.
- Finish.
- Quantity và unit riêng.
- Đơn giá final.
- Thành tiền final.
- VAT.
- Tổng thanh toán.
- Điều khoản.
- Hiệu lực.
- Ngày, người lập, người nhận.
- Hình ảnh profile nếu catalog có.
- Footer trang.

PDF không được hiển thị:

- Gia vốn.
- Margin.
- Hệ số nội bộ nếu mẫu không cho phép.
- Ghi chú nội bộ.

## 7. Excel

Excel customer-facing:

- Xuất cùng dữ liệu và totals như PDF.
- Có thể giữ breakdown hạng mục.
- Không chứa gia vốn/margin/internal notes.
- Hình ảnh/profile phải lấy catalog asset.
- Unit, quantity, VAT, fee và totals phải nhất quán.

## 8. Draft PDF

Nếu có tính năng xem bản thảo PDF:

- Hiển thị watermark `BẢN THẢO`.
- Dùng dữ liệu calculation hiện tại.
- Không tạo quote record.
- Chỉ cho authenticated Sales.
- Không thay thế quote export chính thức.

## 9. Approved snapshot

Khi approved:

- Lưu giá trị từng hạng mục.
- Lưu hệ số từng hạng mục và tổng đơn.
- Lưu VAT/fee/rate.
- Lưu điều khoản.
- Lưu catalog/profile/price/technical version.
- Lưu người duyệt và thời gian.
- Bản export đọc snapshot, không tính lại.

