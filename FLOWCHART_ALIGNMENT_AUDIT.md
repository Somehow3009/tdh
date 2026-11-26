# Flowchart Alignment Audit — TD Shieldwood Fast Estimation

**Ngày kiểm tra:** 18/11/2026  
**Phạm vi:** Đối chiếu `e-Form Sales Pricing Approval Flow.pdf` với tài liệu trong `docs/`, mã frontend/backend và các unit test. Không ghi hoặc thay đổi SQLite.  
**Kết quả kiểm tra:** 71 unit tests passed; TypeScript `npx tsc --noEmit --incremental false` passed. Playwright E2E không chạy vì suite ghi dữ liệu vào SQLite local và tạo PriceHistory/audit records.

## Kết luận

Luồng nền tảng từ Sales nhập RFQ, tính giá theo profile, duyệt theo ngưỡng, review/override, lưu version, thông báo và xuất biểu mẫu đã được triển khai phần lớn. Chưa thể xác nhận hệ thống khớp 100% flowchart: luồng Sheet 3/vật tư thi công chưa dùng được từ Sales do thiếu mapping vật tư nguồn; export draft có khác biệt giữa UI và API; E2E hiện tại chứa assertion trạng thái legacy.

## Ma trận đối chiếu

| Luồng trong flowchart | Kết quả | Bằng chứng / giới hạn |
|---|---|---|
| Sales nhập khách hàng, dự án và hạng mục 1 trên form chính | Đạt | `src/app/sales/page.tsx` có thông tin khách hàng/dự án, form hạng mục đầu tiên và tạo RFQ mới. |
| Thêm hạng mục qua popup, lưu thành thẻ tóm tắt | Đạt | `ItemDetailModal` được định nghĩa trong `sales/page.tsx`; hạng mục bổ sung được lưu/sửa/xóa và gửi trong snapshot JSON. |
| Ba phương án: hoàn thiện, ván mộc, vật tư thi công | Chưa đạt | Form chỉ hiển thị `UNFINISHED` và `FINISHED`. UI ghi rõ chưa có mapping vật tư phụ. Backend yêu cầu SKU/phân bổ số lượng cụ thể và trả lỗi nếu chỉ chọn gói VTP chung. Không có căn cứ để báo giá VTP tự động. |
| Định mức theo 4 workbook R1 và làm tròn | Đạt theo unit tests | Bộ test hiện tại bao gồm parser/workbook, costing, multi-item totals, approval, rounding và export. Kết quả 71/71. Đây là xác nhận logic test, không thay thế đối soát mọi profile với workbook gốc. |
| Quy cách ngoài chuẩn → giá tham khảo + chờ Kỹ thuật | Đạt | Backend nhận diện profile không khớp, đánh dấu `CUSTOM_SPEC_PENDING`, chọn profile nguồn gần nhất và trả thông báo giá tham khảo; Sales UI khóa xuất chính thức. |
| Approval: Auto / Sales Manager / Executive | Đạt theo unit tests, có legacy state | API dùng `PENDING_SALES_MGR` và `PENDING_EXEC`. Một số truy vấn/route vẫn giữ `PENDING_PRICING_AND_EXEC` để tương thích dữ liệu cũ. E2E còn assert trạng thái legacy này nên chưa đồng bộ. |
| Pricing/Technical review, override, version và audit note | Đạt theo unit tests | Có snapshot/version, financial override, variance/approval logic và audit log. Technical response được mask tài chính theo test. |
| Thông báo về Sales sau override | Đạt theo kiểm tra code | Route tạo sự kiện/log cho override và Notification Center dựng thông báo/deep-link. Cần E2E trên DB test riêng để xác nhận trải nghiệm trình duyệt toàn chuỗi. |
| Xuất PDF/Excel sau duyệt | Đạt ở UI, cần thống nhất API policy | Sales UI chỉ mở preview khi `AUTO_APPROVED` hoặc `APPROVED`. API export hiện vẫn có thể tạo file ở trạng thái pending/draft; PDF/Excel gắn watermark `DỰ THẢO (DRAFT)`. Cần quyết định giữ khả năng tải bản nháp trực tiếp hay khóa cả API đến khi duyệt. |
| Form BG nhiều hạng mục, VAT và watermark | Đạt theo unit tests | Services nhận snapshot items, tính subtotal/VAT/grand total và thêm watermark cho trạng thái chưa duyệt. Chưa chạy kiểm tra hình ảnh PDF/XLSX trên trình duyệt trong lượt này. |

## Điểm cần xử lý trước khi coi là khớp flowchart

1. **Vật tư thi công/VTP:** Cần mapping chính thức theo product family cho mã SKU, số lượng/định mức, đơn vị, giá và cách tính gói. Hiện chưa bật lựa chọn tính tự động trong Sales; đây là trạng thái an toàn để không bịa giá. Khi có bảng nguồn đã xác nhận, bổ sung mapping rồi mở lựa chọn thứ ba ở form.
2. **Quy tắc export:** Chốt một trong hai chính sách: chỉ được tải sau duyệt (kể cả API trả 409 trước duyệt), hoặc cho phép tải bản draft có watermark. Hiện UI theo chính sách thứ nhất còn service/API theo thứ hai.
3. **E2E:** Chuyển Playwright sang SQLite test riêng/fixture. Cập nhật assertion lớn-đơn từ `PENDING_PRICING_AND_EXEC` sang trạng thái hiện hành `PENDING_EXEC`, rồi mới chạy toàn bộ flow mà không ghi vào DB vận hành.
4. **Phê duyệt override:** Flowchart mô tả tăng giá xưởng ≤5% vào Sales Manager, >5% Executive; rà soát unit logic đã có, nhưng cần tích hợp E2E để xác minh notification, quyền bấm duyệt và trạng thái sau duyệt trong cùng chuỗi.

## Kiểm tra đã chạy

```text
Unit tests: 71 passed, 0 failed
TypeScript: npx tsc --noEmit --incremental false — passed
Playwright E2E: not run — current suite writes RFQs, BOM/version history and PriceHistory to local SQLite
SQLite: not opened for write; no schema/database changes
```

## Tham chiếu

- `e-Form Sales Pricing Approval Flow.pdf`
- `src/app/sales/page.tsx`
- `src/server/routes/quotations.ts`
- `src/server/services/costingWorkbook.ts`
- `src/server/services/pdfService.ts`
- `src/server/services/quotationSpreadsheetService.ts`
- `tests/e2e/fullFlow.spec.ts`
- `playwright.config.ts`
