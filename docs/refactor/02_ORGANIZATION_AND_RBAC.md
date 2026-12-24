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

Mỗi account lưu:

- `role`: quyền nghiệp vụ.
- `authorityLevel`: mức cấp 1/2/3 hoặc cấp nội bộ khác.
- `departmentId`: phòng/khu vực tổ chức.
- `teamId`: team trưởng phụ trách.
- `managerUserId`: người quản lý trực tiếp.
- `allowedTeamIds`: danh sách team được xem nếu có delegation.
- `allowedDepartments`: phạm vi phòng được xem.
- `delegatedBy`, `delegatedTo`, `effectiveFrom`, `effectiveTo`: quyền được giao tạm thời.
- `active`: trạng thái tài khoản.

Cho phép:

- Nhân viên đổi trưởng team.
- Trưởng team đổi team/department.
- Giao quyền quản lý tạm thời.
- Có nhiều trưởng, nhiều nhóm hoặc chia sẻ báo giá.
- Thêm vai trò mới hoặc chức danh mới mà không sửa code.

Không cho phép cấp 2 có quyền tạo báo giá nếu chính sách không gán quyền. Không cho phép cấp 2 sửa báo giá của cấp 3 trừ chính sách workflow cho phép.

## 3. Vai trò đề xuất

### 3.1 Sales Staff

- Tạo, xem, sửa báo giá do chính mình tạo.
- Chỉ xem quote của mình và các phiên bản được chia sẻ khi hợp lệ.
- Chọn cấu hình, tính giá, lưu draft.
- Gửi trình duyệt.
- Sửa theo yêu cầu trả lại.
- Ghi outcome WIN/LOST khi quyền được phép.
- Xem PDF/Excel bản customer.

### 3.2 Sales Team Lead

- Xem toàn bộ quote của team mình, kể cả nhân viên chưa báo cáo trực tiếp nếu chính sách team đặt như vậy.
- Xem trạng thái, nhận/routing, gửi yêu cầu chỉnh sửa.
- Không tự làm thay owner quote trừ trường hợp được owner nhượng quyền rõ ràng.
- Duyệt ở mức nhóm nếu cấu hình policy giao.

### 3.3 Trưởng phòng Báo giá

- Xem quote của nhân viên thuộc phạm vi phòng/team được giao.
- Kiểm tra tính chính xác master data, công thức và output.
- Trả lại quote kèm lý do.
- Gửi lên cấp duyệt tiếp theo.
- Không được xem dữ liệu của nhóm không thuộc quyền.

### 3.4 Chị Dung - Giám đốc vận hành và kinh doanh

- Xem toàn bộ dữ liệu kinh doanh.
- Duyệt các báo giá:
  - hệ số >= 0.95;
  - tạm ứng dưới 50% nếu đây là policy cuối cùng;
  - các đơn không thuộc ngoại lệ Sếp Hiếu.
- Điều chỉnh hệ số từng hạng mục hoặc tổng đơn.
- Kết quả điều chỉnh tạo thành báo giá chính thức.
- Có thể từ chối/trả lại yêu cầu chỉnh sửa.

### 3.5 Sếp Hiếu - Tổng giám đốc

- Xem toàn bộ dữ liệu và dashboard.
- Duyệt đơn >= 500 triệu.
- Duyệt hệ số < 0.95.
- Duyệt các external exception được cấu hình.
- Có thể trả lại về Sales Manager hoặc Sales Staff.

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
| Sales Team Lead | Quote của team mình |
| Trưởng phòng Báo giá | Quote thuộc phạm vi phòng/team được giao |
| Chị Dung | Toàn bộ Sales department |
| Sếp Hiếu | Toàn bộ tổ chức |
| Technical/Pricing | Quote liên quan stage hoặc master data được giao |

Visibility không thay đổi ownership. Một người xem hoặc duyệt không tự trở thành người tạo/sửa quote trừ khi hệ thống chuyển ownership bằng business action có audit.

## 5. Backend authorization

Mọi API bắt buộc:

- Xác thực JWT/session.
- Kiểm tra role + scope.
- Kiểm tra owner/team/department.
- Kiểm tra trạng thái quote và stage.
- Kiểm tra quyền mutation theo từng action.
- Ghi actor vào audit.

Frontend chỉ đóng vai trò UX; không phải control bảo mật.

