# 07. Security, hiệu suất, kiểm thử và UAT

## 1. Security

- Password hash bằng bcrypt hoặc tiêu chuẩn tương đương mạnh hơn.
- JWT secret inject từ secret manager.
- Không commit `.env`, password hoặc database backup.
- Password policy tối thiểu 12 ký tự, mật khẩu tạm, bắt buộc đổi lần đầu.
- Session cũ bị vô hiệu hóa khi đổi mật khẩu.
- MFA/SSO là bổ sung nếu hạ tầng công ty hỗ trợ.
- RBAC server-side.
- Data masking cho Sales.
- CSRF, XSS, SQL injection và file upload controls.
- Antivirus/malware scan cho workbook upload nếu triển khai.
- Audit log không ghi secret.
- Export không chứa dữ liệu nội bộ.

## 2. Non-functional

- Calculate: dưới 500ms cho hầu hết case.
- API: dưới 500ms, trừ import/export có timeout riêng.
- PDF: dưới 2 giây cho quote thông thường.
- Lịch sử quote không giới hạn chiều cao table.
- Mobile/narrow viewport vẫn dùng được form và dialog.
- Quote nhiều hạng mục không làm mất thông tin.
- Import không làm thay master live trong lúc import.

## 3. Reliability

- Database transaction cho quote creation/version/status.
- Import batch transaction hoặc staging trước khi apply.
- Backup trước khi workbook apply.
- Restore test được duyệt.
- Không xóa quote final.
- Notification at-least-once, dedupe recipient.
- Retry SMTP không làm lỗi quote workflow.

## 4. Test categories

### Unit

- Cast cascade.
- Tính giá.
- Hệ số hạng mục.
- Hệ số tổng đơn.
- VAT.
- 500 triệu.
- 0.95.
- 1.00.
- 50% payment.
- Missing data.

### Integration

- Import workbook.
- Publish version.
- Create quote.
- Submit.
- Return.
- Approve.
- Reject.
- Revision.
- WIN/LOST.
- PDF/Excel.
- Notification.

### RBAC

- Sales staff chỉ xem quote mình.
- Team lead chỉ xem team.
- Chị Dung xem toàn Sales.
- Sếp Hiếu xem toàn tổ chức.
- Approver không xem out-of-scope.
- Mutations bị chặn ở backend.

### Workbook acceptance

- So source row với imported master.
- Không đổi giá nếu chưa apply.
- Preview có before/after.
- Publish có backup và approver.
- Không apply workbook chứa data không xác định.

### Export acceptance

- PDF bám mẫu.
- PDF/Excel totals giống nhau.
- Không có gia vốn/margin.
- Logo và hình profile đúng.
- Unit/quantity đúng.
- Clause 3/advance/complementary payment đúng.

## 5. UAT

Phải có sign-off theo vai trò:

- Sales Staff.
- Trưởng team.
- Chị Dung.
- Sếp Hiếu.
- Phòng Báo giá Mai.
- Phòng Kỹ thuật Dũng.
- IT/Security.

UAT evidence:

- Bảng test.
- Screenshot.
- PDF/Excel output.
- API/network payload.
- Audit log.
- Lỗi và quyết định fix.

## 6. Go-live criteria

Không go-live nếu:

- Workbook source chưa được xác nhận.
- Data/công thức thiếu.
- Tỷ lệ tạm ứng chưa khóa 50/40.
- Approval routing chưa duyệt.
- Masking chưa pass.
- Backup/restore chưa pass.
- PDF/Excel chưa được Sales/Manager ký.
- Account/team/role chưa được load chính xác.

