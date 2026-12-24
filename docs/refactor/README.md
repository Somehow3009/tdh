# Bo tai lieu refactor - He thong bao gia TD ShieldWood

Tai lieu nay la bo source of truth de xay lai toan bo ung dung bao gia TDH Fast Estimation. Bo tai lieu uu tien yeu cau thuc te cua kinh doanh va lay du lieu bang Excel lam nguon tinh gia; khong duoc keo phien ban dang chay hien tai vao phien ban moi neu no trai voi source of truth nay.

## 1. Muc tieu

- Rút thời gian tạo báo giá
- Tính đúng giá theo dữ liệu chính thức do Phòng Báo giá cung cấp.
- Hoàn toàn theo quyền tổ chức, không dựa vào phím tắt UI hoặc vai trò tự khai báo.
- Cho phép Sales tạo nhiều hạng mục trong một đơn hàng.
- Cho phép điều chỉnh hệ số kinh doanh nhưng luôn có kiểm soát và audit.
- Xuất PDF/Excel theo mẫu duyệt sử dụng, ẩn gia vốn trong output của Sales.
- Không làm mất dữ liệu, snapshot hoặc lịch sử khi cấu hình master data thay đổi.

## 2. So do khai niem

```text
Excel quy cach / bang gia
        |
        v
Nhap du lieu master, kiem tra va phê duyệt
        |
        v
Sales chọn cấu hình qua cascade
        |
        v
He thong tính gia, VAT, tong don va approval route
        |
        v
Trưởng team / Trưởng phòng Báo giá / Chị Dung / Sếp Hiếu
        |
        v
PDF / Excel chính thức + trao đổi / lịch sử / audit
```

## 3. Cau truc thu muc

| Thu muc/file | Noi dung |
|---|---|
| `01_EXECUTIVE_REQUIREMENTS.md` | Toàn cảnh, mục tiêu, phạm vi, nguyên tắc bắt buộc |
| `02_ORGANIZATION_AND_RBAC.md` | Nhân sự, cấp, team, quyền, delegation |
| `03_APPROVAL_WORKFLOW.md` | Luồng tạo, trả lại, duyệt, escalation |
| `04_PRODUCT_INPUT_CASCADE.md` | Hành trình nhập dữ liệu TDSW theo nguồn Excel |
| `05_PRICING_COMMERCIAL_EXPORT.md` | Hệ số, VAT, điều khoản, PDF/Excel |
| `06_DATA_MODEL_API.md` | Dữ liệu, API, version, audit |
| `07_SECURITY_NFR_TESTING.md` | Security, NFR, testing, UAT |
| `08_OPEN_DECISIONS_AND_ASSUMPTIONS.md` | Các điểm chưa chốt nhưng không được tự suy đoán |
| `09_AI_REBUILD_PROMPT.md` | Prompt/rules để AI rebuild đúng phạm vi |
| `sources/` | Workbook/PDF nguồn cần gửi thêm và tài liệu đã thu thập |
| `existing-specs/` | Các tài liệu hiện có để đối chiếu, không được dùng thay cho nguồn mới |

## 4. Nguon uu tien

1. File Excel quy cách và giá do Phòng Báo giá Mai xác nhận.
2. Mẫu PDF/Excel báo giá do TDH xác nhận.
3. Danh sach vai tro va luong phe duyet cua nguoi dung.
4. Tai lieu ky thuat nay.
5. Mã ứng dụng hiện tại chỉ là tài liệu tham khảo và không phải nguồn để tạo lại sai logic.

Nếu tài liệu mâu thuẫn với Excel: Excel nguồn phải được cấp theo logic `Master data approved` trước khi triển khai. Không tự sửa công thức trong code.

