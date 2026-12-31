# 02. Tổ chức, vai trò và quyền truy cập

## 1. Tầng tổ chức

| Cấp | Người được nêu trong yêu cầu | Quan hệ mẫu |
|---|---|---|
| Cấp 1 | Sếp Hiếu | Tổng giám đốc |
| Cấp 1 | Chị Dung | Giám đốc vận hành và kinh doanh |
| Cấp 2 | Anh Lâm | Trưởng nhóm kinh doanh |
| Cấp 2 | Anh/Bình/Thảo/Tâm | Trưởng nhóm kinh doanh theo cấu trúc thực tế |
| Cấp 3 | Đạt, Hương, Phú, Hoa, Thanh | Nhân viên kinh doanh |
| Phòng hỗ trợ | Chị Mai | Phòng Báo giá |
| Phòng hỗ trợ | Anh Dũng | Phòng Kỹ thuật |

Tên nhân viên chỉ là dữ liệu cấu hình ban đầu. Hệ thống không được hardcode tên người, team hoặc tên role trong tính toán; dùng tenant/department/team/user/approval-assignment.

## 2. Quan hệ linh hoạt

Ứng dụng dùng `User.managerId` hiện có để gán SALES_STAFF cho SALES_TEAM_LEAD; không cần thêm trường mới. SQL Server role check constraint phải cho phép `SALES_TEAM_LEAD` và `SALES_DIRECTOR` để khớp với role của ứng dụng; migration này vẫn giữ `SALES_MANAGER` để tương thích tài khoản cũ. Tạo mới và import nhân viên Sales đều yêu cầu chỉ định một Team Lead đang hoạt động. Quản trị viên có thể đổi Team Lead cho SALES_STAFF hiện có; không cho phép gỡ Team Lead khi cập nhật vì nhân viên chưa được gán sẽ không thể gửi báo giá vào luồng duyệt. Nếu Team Lead ngừng hoạt động, cần gán nhân viên sang một Team Lead đang hoạt động.

Số lượng SALES_STAFF và SALES_TEAM_LEAD có thể tăng giảm theo quản lý tài khoản. Việc đổi Team Lead chỉ áp dụng cho nhân viên SALES_STAFF; không thay đổi người duyệt Director hoặc Executive qua chức năng này. Hệ thống không hardcode tên người hoặc tên nhóm.

## 3. Vai trò

### 3.1 Sales Staff

- Tạo, xem, sửa báo giá do chính mình tạo.
- Chỉ xem quote của mình và các phiên bản được chia sẻ khi hợp lệ.
- Chọn cấu hình, tính giá, lưu draft.
- Gửi trình duyệt.
- Sửa theo yêu cầu trả lại.
- Ghi outcome WIN/LOST khi quyền được phép.
- Xem PDF/Excel bản customer.

### 3.2 Sales Team Lead

- Tạo và xem báo giá của mình cùng báo giá do SALES_STAFF được gán trực tiếp tạo.
- Là bước duyệt đầu tiên cho báo giá do SALES_STAFF trong team gửi lên.
- Có thể duyệt tiếp hoặc gửi trả kèm lý do; không chỉnh hệ số kinh doanh trong bước này.
- Báo giá do chính Team Lead tạo bỏ qua bước duyệt Team Lead.

### 3.3 Sales Director

- Xem toàn bộ báo giá Sales.
- Duyệt các báo giá được phân công và các điều khoản thương mại cần duyệt.
- Có thể điều chỉnh hệ số từng hạng mục hoặc tổng đơn khi duyệt.
- Trả lại quote kèm lý do; kết quả đã duyệt là bản chính thức.

### 3.4 Phòng Báo giá

- Quản lý dữ liệu giá và kiểm tra master data theo quyền `PRICING_STAFF`/`PRICING_MANAGER`.
- Chỉ xem hoặc thao tác trên các báo giá cần xử lý ở công đoạn Pricing.

### 3.5 Sếp Hiếu - Tổng giám đốc

- Xem toàn bộ dữ liệu và dashboard.
- Duyệt đơn >= 500 triệu.
- Duyệt hệ số < 0.95.
- Duyệt các external exception được cấu hình.
- Có thể trả lại quote cho người phụ trách để chỉnh sửa.

### 3.6 Phòng Giá

- Import, chỉnh sửa draft, submit master data.
- Quản lý Price Bank, exchange rate, margin, VTP nếu trong sản phẩm.
- Không thay đổi dữ liệu live nếu chưa có approval.

### 3.7 Phòng Kỹ thuật

- Quản lý profile, BOM, technical norms.
- Xác nhận cấu hình được tính hay chưa có data.
- Có thể return quote để cập nhật kích thước, vật liệu hoặc quy cách.

### 3.8 System Admin

- Quản lý account, role, team, delegation.
- Không được sửa giá hoặc quote nhằm né quy trình audit.
- Không được export mật khẩu.

## 4. Quy tắc visibility

| Vai trò | Xem quote |
|---|---|
| Sales Staff | Quote do mình tạo |
| Sales Team Lead | Quote của mình và SALES_STAFF có `managerId` trỏ tới mình |
| Sales Director | Toàn bộ Sales department |
| Sếp Hiếu | Toàn bộ tổ chức |
| Technical/Pricing | Quote liên quan stage hoặc master data được giao |

Trong nhóm Sales, chỉ cấp các role `SALES_STAFF`, `SALES_TEAM_LEAD`, `SALES_DIRECTOR`. Dữ liệu tài khoản cũ có role `SALES_MANAGER` được chuẩn hóa thành `SALES_DIRECTOR` khi đăng nhập/hiển thị, không cần đổi role trên các bản ghi người dùng hiện có. Role constraint của database phải được cập nhật một lần bằng migration để chấp nhận các role Sales mới.

Visibility không thay đổi ownership. Một người xem hoặc duyệt không tự trở thành người tạo/sửa quote trừ khi hệ thống chuyển ownership bằng business action có audit.

Quản trị tài khoản có thể tạo Sales Staff/Team Lead, nhập danh sách qua mẫu Excel và gán lại Team Lead cho Sales Staff. Quy trình tạo nhân viên gồm tạo/đảm bảo Team Lead trước, sau đó gán nhân viên; Director và Executive hiện hữu không bị thay đổi bởi thao tác gán team.

## 5. Backend authorization

Mọi API bắt buộc:

- Xác thực JWT/session.
- Kiểm tra role + scope.
- Kiểm tra owner/team/department.
- Kiểm tra trạng thái quote và stage.
- Kiểm tra quyền mutation theo từng action.
- Ghi actor vào audit.

Frontend chỉ đóng vai trò UX; không phải control bảo mật.

