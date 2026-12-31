# 14 — Roadmap đề xuất

## P0 — Quyết định và đối soát (không ghi DB)

1. Product owner/Finance xác nhận profile sources được phép chọn, 54% ratio, 1.05 default, signed adjustment mapping, và rounding rule (nearest VND vs 5,000).
2. Sales owner xác nhận `SALES_STAFF → SALES_TEAM_LEAD → SALES_DIRECTOR` hay route khác; giải quyết unit test đang trái implementation.
3. Kỹ thuật/Pricing đối soát 128 profile parse với 86 SQL rows và 27 specification ACTIVE thiếu mapping; tạo discrepancy list theo workbook/sheet/sourceRow/hash.
4. DBA xác nhận `DTHPortal` là test hay production và trạng thái backup; không chạy import/migration cho tới khi target và rollback path rõ.

## P1 — Kiểm thử và quản trị schema

5. Sau quyết định nghiệp vụ, cập nhật test trước/đồng thời với implementation; golden tests cover current exact product/profile, both finish paths, adjustment boundaries and approval thresholds.
6. Đồng bộ migration history bằng quy trình DBA được duyệt; so sánh physical schema, Prisma schema và migration state tại từng môi trường.
7. Thêm coverage kiểm tra: active specification phải có mapping hoặc trạng thái saleability rõ; constraint metadata và order multiplier extremes.

## P2 — Runtime reliability

8. Kiểm thử live chỉ trên database/test account cô lập; khóa email/outbox hoặc mock delivery; không tạo báo giá trên DTHPortal hoạt động.
9. Kiểm thử idempotency qua restart/two instances nếu deployment có nhiều worker; đánh giá persist key storage.
10. Kiểm thử workflow, PDF/XLSX export, masking, notification recipients và SLA end-to-end bằng dữ liệu fixture an toàn.

## P3 — Maintainability

11. Xác định engine chuẩn theo use case; chỉ xóa/đóng legacy sau khi xác nhận không có integration sử dụng.
12. Chuẩn hóa tài liệu business/API/schema, ghi trạng thái `CODE EXISTS`, `DB EXISTS`, `OFFLINE TESTED`, `LIVE TESTED`, `BUSINESS APPROVED` riêng biệt.

Các bước là đề xuất, không phải hành động đã thực hiện.
