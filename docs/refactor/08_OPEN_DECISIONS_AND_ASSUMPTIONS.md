# 08. Điểm chưa chốt và giả định

## 1. Chưa chốt: tỷ lệ tạm ứng

- Yêu cầu mới nêu rõ: tạm ứng dưới 50% gửi Chị Dung duyệt.
- Workbook sau demo ghi: dưới 40% gửi duyệt.
- Existing docs hiện có ghi: dưới 50%.

**Quyết định cần chốt trước implement:** use 50%/50% hoặc 40%.

Biểu hiện trong tài liệu này: 50%. Không implement 40% cho đến khi người duyệt xác nhận.

## 2. Cần chốt: ai là approver mặc định sau tạo quote

Yêu cầu mới nêu:

- Nhân viên gửi cho trưởng phòng/nhóm kiểm tra.
- Chị Dung duyệt nhóm một số case.
- Sếp Hiếu duyệt ngoại lệ.

Policy cụ thể cho team/cấp 2 và trường hợp không giảm giá chưa nêu đầy đủ. Cần sơ đồ approver:

- Trưởng team có duyệt nội bộ hay chỉ review/forward.
- Trưởng phòng Báo giá Mai có phải duyệt tất cả quote không.
- Chị Dung có nhận quote cấp 2 hay quote team/cấp 3.
- Quote cấp 2 đi thẳng Chị Dung hay qua Mai.

## 3. Cần chốt: tên team và mapping

Cần danh sách:

- tên team.
- trưởng team.
- nhân viên.
- phòng.
- người quản lý.
- trường hợp nhân viên thuộc nhiều team.

Không hardcode danh sách này vào source code.

## 4. Cần chốt: đơn vị, công thức và workbook

AI không được tính công thức cho đến khi nhận:

- workbook quy cách chính thức;
- workbook giá chính thức;
- mẫu PDF;
- mẫu Excel;
- master data cho USD/CAD/AUD;
- quy tắc VAT;
- quy tắc fee/CIF nếu có.

## 5. Cần chốt: mẫu PDF/Excel

Cần send:

- mẫu PDF mới.
- mẫu Excel.
- mẫu USD nếu cần.
- logo TDSW.
- commercial term approved.

## 6. Cần chốt: vai trò kỹ thuật và giá

Ai approval:

- Thay đổi profile technical.
- Thay đổi BOM.
- Thay đổi price bank.
- Thay đổi margin.
- Rollback/publish.

## 7. Giả định tạm

Tài liệu này giả định:

- SQL Server là database approved.
- Next.js/Express là baseline kỹ thuật hiện có.
- 50% là threshold chính thức.
- Cấp 1 xem toàn hệ thống theo scope tài khoản.
- Cấp 2 xem team.
- Cấp 3 chỉ xem quote mình.

Các giả định này không được biến thành code trước khi BRD approval.

