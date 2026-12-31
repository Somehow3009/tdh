# 01 — Tóm tắt điều hành

## Phạm vi và trạng thái

Đây là đánh giá AS-IS trên worktree hiện có và database SQL Server `DTHPortal`. Chỉ tạo tài liệu audit; không sửa source, migration hay dữ liệu, không tạo báo giá, không chạy email/thông báo, không commit/push. Worktree đang có nhiều thay đổi chưa commit, vì vậy báo cáo mô tả code đang có trong workspace, không khẳng định đó là bản đang deploy.

Không thể xác minh runtime live: tab browser ghi nhận `ERR_CONNECTION_REFUSED` cho request localhost; health check frontend cũng timeout. Phân loại database là production/test và tình trạng backup chưa xác minh.

## Kết luận chính

1. **Kiến trúc:** Next.js 14 frontend và Express/TypeScript API chạy tách tiến trình; Next rewrite `/api/*` tới `API_ORIGIN` (mặc định port 4000). Prisma kết nối SQL Server. Runtime Sales hiện lấy profile, specification và mapping từ SQL, không đọc Excel khi tính giá.
2. **Master data thiếu coverage:** parser/unit tests nhận 128 profile biến thể từ ba workbook 1225, trong khi SQL có 86 profile `workbook_3012`: 84 từ workbook flooring, 2 từ outdoor wall và 0 từ workbook indoor wall. Chênh 42 profile cần đối soát trước khi xem danh mục mới là đầy đủ.
3. **Mapping:** SQL có 49 ProductSpecification (44 ACTIVE, 5 DRAFT) và 94 mapping ACTIVE; 27/44 specification ACTIVE không có mapping ACTIVE. Không phát hiện orphan mapping, mapping tới profile/spec inactive hoặc khóa match trùng trong các phép kiểm tra đã chạy.
4. **Constraint:** SQL hiện có `RfqQuotation_orderDiscountPercent_ck = orderDiscountPercent < 100`; giá trị âm được phép để biểu diễn markup. Migration cùng tên có trong repo nhưng chưa có bản ghi trong `_prisma_migrations` (15 thư mục, 14 applied, 1 rolled back, migration constraint chưa ghi nhận). Không có thay đổi database trong audit.
5. **Pricing:** có nhánh công thức BOM theo PriceBank/TechnicalNorm và nhánh profile-baseline từ workbook. Sales multi-item hiện gọi nhánh workbook profile; không tái tính nguyên workbook theo từng ô ở runtime. Nhánh baseline làm tròn tới VND, khác với nhánh costing legacy làm tròn 5.000 VND và yêu cầu cũ trong handoff.
6. **Kiểm thử:** API quotation mock 14/14 PASS. Bộ unit được chọn 73/74 PASS; một test approval-policy thất bại vì kỳ vọng `salesSubmissionNeedsTeamLead("SALES_STAFF") === false` trong khi implementation trả `true`. Không chạy E2E hoặc thao tác live.

## Rủi ro cần quyết định trước

- Đối soát 42 profile không hiện diện trong SQL và 27 specification chưa có mapping.
- Xác nhận chính sách làm tròn và ý nghĩa/default 1.05 so với quy tắc 54%, ngưỡng duyệt và ngưỡng 5.000 VND.
- Xác nhận quy tắc Sales Staff phải đi qua Team Lead; test hiện tại và code hiện tại không thống nhất.
- Đồng bộ trạng thái migration sau khi được DBA phê duyệt; không chạy migration trong audit.
- Khôi phục/kiểm tra runtime trên môi trường được xác định rõ trước khi tuyên bố live-tested.

## Bằng chứng chi tiết

- [02_SYSTEM_ARCHITECTURE.md](./02_SYSTEM_ARCHITECTURE.md)
- [03_DATABASE_AS_IS.md](./03_DATABASE_AS_IS.md)
- [04_EXCEL_MASTER_DATA_COVERAGE.md](./04_EXCEL_MASTER_DATA_COVERAGE.md)
- [07_PRICING_ENGINE_AND_FORMULAS.md](./07_PRICING_ENGINE_AND_FORMULAS.md)
- [12_TEST_COVERAGE.md](./12_TEST_COVERAGE.md)
- [13_RISKS_AND_TECHNICAL_DEBT.md](./13_RISKS_AND_TECHNICAL_DEBT.md)
- [15_EVIDENCE_INDEX.md](./15_EVIDENCE_INDEX.md)
