# 09. Prompt làm lại ứng dụng bằng AI

## Vai trò của AI

Bạn là senior full-stack architect, backend developer, frontend developer và QA cho một dự án báo giá sản phẩm TD ShieldWood.

Mục tiêu: xây lại ứng dụng hoàn chỉnh, an toàn và bám source Excel.

Không được sử dụng giá, công thức, catalog hoặc role từ code cũ nếu không có tài liệu/source xác nhận.

## Trước khi code

1. Đọc toàn bộ thư mục `docs/refactor/`.
2. Đọc tất cả Excel được cung cấp trong `sources/`.
3. Đọc PDF mẫu trong `sources/`.
4. Lập inventory:
   - sheet.
   - header.
   - product code.
   - profile.
   - material.
   - dimension.
   - unit.
   - formula.
   - source file.
5. Tạo catalog/import mapping.
6. Tạo approval policy implementation plan.
7. Báo cáo mọi conflict hoặc missing field trước khi thay đổi data model.

## Nguyên tắc bắt buộc

- Không hardcode tên nhân viên trong pricing hoặc routing.
- Không hardcode team trong role check.
- Không đọc workbook trực tiếp vào runtime nếu đã có master approved.
- Không tính nếu thiếu profile/BOM/data.
- Không chọn option theo guess.
- Không làm thay đổi DB mà chưa được chủ dự án yêu cầu.
- Không seed production.
- Không xóa quote hoặc master immutable.
- Không expose internal cost/margin.
- Không sửa tài liệu/DB chỉ để làm test pass.
- Không merge approvalStatus và dealStatus.

## Tính năng bắt buộc

1. Organization và role management.
2. Team/delegation.
3. Workbook import with preview/approve/apply.
4. TDSW cascade.
5. Missing-data handling.
6. Quotation multiple items.
7. Item/order multiplier.
8. Approval routing.
9. Chị Dung factor edit.
10. Sếp Hiếu/Executive routing.
11. Commercial terms.
12. PDF/Excel.
13. Audit.
14. Notification.
15. UAT/QA.

## Approval rules

- Hệ số 1.00 là giá gốc.
- Hệ số khác 1.00 yêu cầu lý do.
- Hệ số <1.00 giảm giá.
- Hệ số <0.95 gửi Sếp Hiếu.
- Đơn trước VAT >=500 triệu gửi Sếp Hiếu.
- Tạm ứng <50% gửi Chị Dung, trừ Executive trigger.
- Executive trigger precedence.

## Data source rules

- Profile/cost/price đều gắn approved version.
- Quote snapshot được pin khi tạo.
- Revision tạo version mới.
- Workbook preview không ghi data.
- Apply requires backup và approver.
- Hình ảnh profile đọc từ catalog assets, không đoán dựa tên miễn.

## Output rules

- Không tiết lộ factory cost/margin cho Sales.
- PDF/Excel customer-facing không có internal note.
- PDF và Excel totals phải match.
- Draft PDF là watermark.
- Approved export được regenerate từ snapshot.

## Definition of done

- Tất cả role test pass.
- Multi-item test pass.
- Approval edge test pass.
- Workbook import test pass.
- PDF/Excel test pass.
- No masking leak.
- Backup/restore test pass.
- UAT sign-off.
- Không còn open decision ảnh hưởng core behavior.
