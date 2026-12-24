# 01. Yêu cầu điều hành và phạm vi

## 1. Toàn cảnh

Xây dựng lại ứng dụng TDH Fast Estimation để Phòng kinh doanh có thể tạo báo giá TD ShieldWood chính xác, nhanh và có kiểm soát phê duyệt.

Ứng dụng không phải công cụ nhập báo giá thủ công. Hành trình tạo báo giá phải bắt nguồn từ catalog/quy cách được import hoặc nhập từ Excel chính thức. Người dùng chỉ thấy cấu hình hợp lệ và chỉ tính giá khi hệ thống tìm được data/công thức tương ứng.

## 2. Mục tiêu kinh doanh

- Nhân viên kinh doanh tạo báo giá độc lập trong hồ sơ của mình.
- Trưởng team theo dõi và thao tác trên nhân viên thuộc team.
- Phòng Báo giá Mai xem và xử lý báo giá của nhân viên cấp dưới trong phạm vi team/quản lý được giao.
- Chị Dung duyệt theo điều kiện kinh doanh và điều chỉnh hệ số.
- Sếp Hiếu duyệt ngoại lệ lớn hoặc hệ số giảm sâu.
- Trạng thái duyệt và kết quả thương mại là hai loại dữ liệu khác nhau.
- Báo giá đã duyệt tạo thành snapshot chính thức; mọi thay đổi sau đó tạo phiên bản mới.
- PDF/Excel chính thức không được tiết lộ gia vốn và lợi nhuận.

## 3. Phạm vi Phase 1

### Trong phạm vi

- Sản phẩm TDSW trong nhà và ngoài nhà.
- Nhập nhiều hạng mục trong một báo giá.
- Hành trình chọn cascade từ chủng loại, sản phẩm, profile, vật liệu, phủ hoàn thiện, xử lý, quy cách, đơn vị, bề mặt và hoàn thiện.
- Tính giá theo profile và data master đã duyệt.
- Hệ số kinh doanh từng hạng mục và tổng đơn.
- Điều khoản thương mại theo mẫu; chỉ cho phép đổi tỷ lệ tạm ứng/all toán và điều khoản được phép.
- PDF và Excel.
- Quyền theo cấp và team.
- Phê duyệt, trả lại, ghi nhận lý do, lịch sử, audit.
- Thông báo trạng thái chờ xử lý.
- Quản lý tài khoản và đổi quyền linh hoạt.

### Ngoài phạm vi lúc đầu

- Tích hợp ERP/CRM nếu chưa có API chính thức.
- Đặt hàng hoặc thanh toán trực tuyến.
- Carbon footprint.
- Kinh doanh sản phẩm ngoài TDSW.
- Tự suy đoán công thức hoặc tự sửa giá dựa trên workbook không được duyệt.

## 4. Vai trò cao cấp

| Cấp | Vai trò mẫu | Quyền |
|---|---|---|
| Cấp 1 | Sếp Hiếu — Tổng giám đốc | Xem toàn tập đoàn; duyệt ngoại lệ; có dashboard tổng hợp |
| Cấp 1 | Chị Dung — Giám đốc vận hành và kinh doanh | Xem toàn dữ liệu kinh doanh; duyệt/điều chỉnh/ghép/đính chính báo giá |
| Cấp 2 | Trưởng team kinh doanh | Xem/thao tác báo giá của nhân viên thuộc team |
| Cấp 2 | Trưởng phòng Báo giá Mai | Xem/thao tác báo giá thuộc phạm vi phòng mình |
| Cấp 3 | Nhân viên kinh doanh | Tạo/sửa báo giá của chính mình; theo dõi phê duyệt |

Tên vai trò cụ thể không được hardcode trong logic. Hệ thống lưu vai trò, cấp, phòng, team, người quản lý trực tiếp và quyền độc lập để có thể thêm/bớt nhân sự.

## 5. Nguyên tắc bắt buộc

1. Mọi master data đều có `source file`, `version`, `effective date`, `status`, `created by`, `approved by`.
2. Workbook mới chưa approved không được thay dữ liệu đang live.
3. Báo giá cũ giữ snapshot data và công thức khi được tạo.
4. Cấu hình thay đổi không làm thay đổi báo giá đã lưu trừ khi người dùng chủ động tạo revision.
5. Khi cấu hình không đủ để tính giá, UI hiện "Chưa có data" hoặc "Cần hoàn thiện theo quy trình"; không cho đặt giá tưởng tượng.
6. Hệ số:
   - `1.00` = giá gốc.
   - `<1.00` = giảm giá.
   - `>1.00` = tăng giá.
7. Có thể giảm/tăng từng hạng mục hoặc toàn đơn. Thứ tự tính phải được lưu trong audit và ổn định cho mọi revision.
8. Hệ số khác `1.00` luôn có lý do do người nhập cung cấp.
9. Chị Dung có quyền sửa hệ số từng hạng mục và tổng đơn trong giai đoạn duyệt; kết quả sửa là dữ liệu chính thức.
10. Mọi nút thay đổi trạng thái phải kiểm tra quyền ở backend, không chỉ ẩn trên UI.
11. Các file xuất ra phải bám mẫu hiện hữu và thông tin đã duyệt.
12. Không xóa quote final; thay đổi tạo revision hoặc trạng thái audit.

