# PROJECT HEALTH CHECK — TD Shieldwood Fast Estimation

**Ngày rà soát:** 07/11/2026 (ICT, Asia/Ho_Chi_Minh)  
**Phạm vi:** Dọn output build đã xác định, rà soát dead code, chuẩn hóa approval policy và stage status; chạy type check, unit/benchmark tests và production build. Không đọc, sửa hay migrate SQLite; không chạy E2E vì flow hiện tại ghi dữ liệu vào DB.

## 1. Kết luận

Các luồng phê duyệt mới hiện dùng chung một policy ở preview, tạo RFQ, cập nhật BOM và Sales revision. Technical handoff ghi `PENDING_PRICING`; Pricing completion phân tuyến theo policy. Dọn các output Next/server build, bytecode Python và temp do lượt này tạo. Type check, backend build, production build và toàn bộ 38 unit/benchmark tests đều đạt.

Ứng dụng chưa được sign-off hoàn toàn cho demo nghiệp vụ: SQLite hiện tại chưa được đồng bộ với schema mới; E2E/API integration cho RBAC, masking và stage transitions chưa chạy. Production build còn cảnh báo Browserslist về `caniuse-lite` cũ.

## 2. Compliance Matrix

| Hạng mục | Kết quả | Bằng chứng / giới hạn |
|---|---|---|
| Approval preview và trạng thái lưu | **Đạt** | Dùng `resolveRfqApprovalStatus()` chung theo Cost/Price, multiplier và giá trị đơn; test mốc 54%, 0.95, 1.00 và 500 triệu. |
| Áp dụng policy khi tạo RFQ, sửa BOM và Sales revision | **Đạt theo mã nguồn** | Các luồng gọi cùng resolver. Unit test bao phủ resolver và revision; chưa có HTTP integration test chạy trên DB riêng. |
| Stage status Phòng Báo giá | **Đạt theo mã nguồn** | Schema/API dùng `PENDING_PRICING`; Technical hoàn tất handoff tới Pricing. Pricing dùng cùng policy: auto route hoàn tất, Sales Manager route chuyển Sales, Executive route chuyển Executive. |
| Legacy approval statuses | **Tương thích có giới hạn** | `PENDING_PRICING_AND_EXEC` vẫn được hỗ trợ cho RFQ cũ. Bộ lọc/dashboard còn đọc `PENDING_PRICING_MGR` cũ; code mới không ghi trạng thái này. Chưa chuyển đổi các bản ghi SQLite cũ. |
| Financial masking và RBAC | **Không thay đổi trong đợt này** | Không có test tích hợp mới cho Technical masking, quyền Pricing Staff/Manager, hoặc thu hồi JWT role. Xem kết quả rà soát trước trong phần lịch sử bên dưới. |
| Sales multiplier gate và cascading form | **Không thay đổi trong đợt này** | Type check/build thành công; không chạy kiểm thử trình duyệt trong task cleanup. |
| Script audit/import | **Đạt một phần** | Hai script đã ở đúng `/scripts`; thêm comment chỉ rõ cách chạy và việc script audit ghi đè báo cáo / importer ghi DB. Các script ghi DB không được chạy. |
| Dead code / unused locals | **Đạt** | `tsc --noUnusedLocals --noUnusedParameters` không còn báo unused import/variable. Loại bỏ state hiển thị chi tiết inline không được kích hoạt và biến approval không dùng. |
| Output build tạm | **Đạt trong phạm vi đã xác định** | Đã xóa `.next`, `.next-build-verify`, `dist`, `scripts/__pycache__`, thư mục temp tạo trong lượt này và output build xác minh. Không tìm thấy `out-temp`. Các thư mục `.tmp` có từ trước khác được giữ nguyên. |
| SQLite / dữ liệu thật | **Không thay đổi** | Không chạy `db push`, seed, import, E2E hay lệnh ghi DB. Schema Prisma/Client mới chưa được đồng bộ vào SQLite local. |

## 3. Approval Policy đã chuẩn hóa

| Điều kiện | Trạng thái |
|---|---|
| Cost/Price <= 54%, multiplier >= 1.00, tổng đơn < 500.000.000 VND | `AUTO_APPROVED` |
| Cost/Price <= 54%, multiplier >= 0.95 và < 1.00, tổng đơn < 500.000.000 VND | `PENDING_SALES_MGR` |
| Cost/Price > 54%, hoặc multiplier < 0.95, hoặc tổng đơn >= 500.000.000 VND | `PENDING_EXEC` |

Resolver tập trung ở `src/server/services/costingEngine.ts`; `approvalLevelPreview()` chỉ ánh xạ kết quả của resolver thành badge UI. `src/server/services/salesRevision.ts` cũng gọi cùng resolver. Tài liệu `docs/01_REQUIREMENTS.md`, `docs/02_BUSINESS_LOGIC.md` và enum ở `docs/04_DATA_MODEL.md` được cập nhật.

## 4. Cleanup và thay đổi

- `scripts/audit-costing-profiles.ts` và `scripts/import-costing-workbooks.ts` đã ở `/scripts`; thêm chú thích thao tác và tác động dữ liệu.
- Xóa hai biến chết được phát hiện khi bật kiểm tra `noUnusedLocals`/`noUnusedParameters`.
- Gỡ đoạn hiển thị inline trùng lặp trong bảng RFQ, giữ lại Drawer tóm tắt hiện có.
- Bỏ include `.next-build-verify/types/**/*.ts` khỏi `tsconfig.json` cùng output Next cũ tương ứng.
- Không xóa `.env`, database, backup, screenshots hay thư mục `.tmp` tồn tại trước lượt này.

## 5. Kiểm thử và build

| Kiểm tra | Kết quả |
|---|---|
| `npx prisma generate` | **Đạt** — Prisma Client 6.19.3. Có cảnh báo cấu hình `package.json#prisma` sẽ bị loại bỏ ở Prisma 7. |
| `npx tsc --noEmit --noUnusedLocals --noUnusedParameters -p tsconfig.json` | **Đạt** |
| Toàn bộ `src/server/tests/*.test.ts` | **38 passed, 0 failed, 0 skipped** |
| `npm run server:build` | **Đạt** — TypeScript backend biên dịch thành công; `dist/` sau đó được dọn. |
| `npm run build` | **Đạt** — 13 trang tĩnh được tạo; output cô lập đã được dọn. Có cảnh báo Browserslist: `caniuse-lite` outdated. |
| E2E | **Không chạy** — suite hiện tạo/sửa RFQ, BOM và dữ liệu khác trong SQLite local. |
| SQLite integrity / schema sync | **Không chạy** — không đọc/ghi DB trong lượt cleanup; chưa chạy `db push`. |

## 6. Điểm còn cần xử lý

1. **Đồng bộ DB có kiểm soát:** tạo backup, sau đó phê duyệt riêng bước `prisma db push`; rà soát và chuyển các RFQ `PENDING_PRICING_MGR` cũ sang trạng thái tương ứng trước khi bỏ hẳn compatibility.
2. **Workflow integration tests:** dùng SQLite test riêng để xác minh HTTP preview-vs-persist, stage handoff, Executive/Sales Manager approval và trạng thái cũ.
3. **Security regression tests:** bổ sung test API cho Technical masking, Pricing Staff vs Manager, Sales data isolation và JWT role change.
4. **Dependency hygiene:** cập nhật `caniuse-lite` theo quy trình dependency đã duyệt; chuyển Prisma seed config khỏi `package.json#prisma` trước Prisma 7.

## 7. Tham chiếu mã nguồn

- `src/server/services/costingEngine.ts` — policy duyệt duy nhất.
- `src/server/services/salesRevision.ts` — version/re-approval dùng policy chung.
- `src/server/routes/quotations.ts` — approval preview, create, BOM recalculate, stage handoff, legacy status handling.
- `prisma/schema.prisma` — `PENDING_PRICING` thay thế enum `PENDING_PRICING_MGR`.
- `src/server/tests/costingEngine.test.ts`, `src/server/tests/salesRevision.test.ts` — ngưỡng policy.