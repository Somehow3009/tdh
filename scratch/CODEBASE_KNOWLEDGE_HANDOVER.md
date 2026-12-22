# TDH Fast Estimation — Codebase Knowledge Handover

> **Ảnh chụp kiểm tra:** 2026-12-21 · nhánh `16122026` · HEAD `62be34e`
> **Mục đích:** bàn giao bản đồ code, luồng tính giá, workbook, dữ liệu, phân quyền và tình trạng kiểm thử.
> **Cách đọc số liệu:** kết quả đọc code/test được ghi là trạng thái repository tại thời điểm kiểm tra; số liệu SQLite là kiểm tra cục bộ chỉ đọc, không đại diện cho SQL Server production.

> **Cảnh báo về database:** dự án đang dùng SQL Server (MSSQL). Không có truy vấn trực tiếp MSSQL trong lần audit này, nên tài liệu **không đưa ra kết luận về trạng thái dữ liệu database hiện hành**. Các số liệu SQLite bên dưới chỉ là đối chiếu bổ sung với bản SQLite legacy cục bộ.

## Tóm tắt điều hành

- Ứng dụng là hệ thống Next.js/Express dùng Prisma với SQL Server làm provider runtime hiện tại. SQLite xuất hiện trong dữ liệu legacy và cấu hình E2E; PostgreSQL trong một số tài liệu là thiết kế tham khảo cũ.
- Bộ parser hiện nhận diện 11 workbook nguồn runtime, tạo 437 profile (420 active, 17 draft) và 914 dòng giá. Trong bản SQLite legacy cục bộ có thêm 83 profile không thuộc tập parser hiện tại; đây **không phải** kết luận rằng MSSQL đang dư 83 profile. 914 dòng giá nguồn khớp với SQLite legacy theo mã, đơn vị và giá ở lần đối chiếu.
- Giá baseline workbook được lấy từ giá bán nguồn; tỷ lệ 54% là mỏ neo cho đường tính mục tiêu chi phí và một tiêu chí kiểm soát duyệt. Không được mô tả mọi báo giá là luôn được sinh bằng cách chia giá vốn cho 54%: Master override là đường tính ngoại lệ có chủ đích.
- Test costing và test phân quyền được chọn chạy đều đạt. `npx tsc --noEmit` hiện lỗi ở một test fixture. Playwright chưa chạy được do harness yêu cầu SQLite trong khi môi trường hiện dùng SQL Server.
- Chưa xác nhận trực tiếp dữ liệu SQL Server live, chưa chạy migration/import, chưa chứng minh toàn bộ masking bằng E2E. Vì vậy không thể xem các số liệu kiểm tra SQLite là trạng thái production hay công bố production-ready.

## 1. Cấu trúc thư mục và công nghệ

### Công nghệ thực tế

| Thành phần | Công nghệ / vai trò |
|---|---|
| Web | Next.js 14 App Router, React 18, TypeScript strict |
| Giao diện | Tailwind CSS 3.4 |
| API | Express 4.21, TypeScript |
| ORM / database runtime | Prisma 6.19, `provider = "sqlserver"` |
| Xuất tài liệu | PDFKit; ExcelJS cho xử lý Excel |
| E2E | Playwright |
| DB phụ trợ/legacy | SQLite có mặt trong dữ liệu legacy và E2E harness; không phải provider runtime trong Prisma schema hiện tại |

### Sơ đồ luồng tổng quát

```text
Trình duyệt
  -> Next.js App Router (src/app)
  -> proxy/rewrite /api/* tới Express (API_ORIGIN, mặc định local :4000)
  -> middleware xác thực / phân quyền
  -> Express routes (src/server/routes)
  -> services (costing, workbook, quotation, PDF)
  -> Prisma Client
  -> SQL Server
```

`src/server/index.ts` khởi tạo Express và mount các route, trong đó có kiểm tra health. Next.js xử lý giao diện và chuyển tiếp `/api/*`; vì vậy không nhất thiết có thư mục `api/` ở gốc dự án để endpoint như `/api/v1/quotations/create` tồn tại. Endpoint được khai báo/mount trong server routes và được gọi qua proxy của Next.js.

### Bản đồ thư mục để tìm code

| Đường dẫn | Nội dung / điểm bắt đầu |
|---|---|
| [`src/app/`](../src/app/) | Giao diện App Router; các trang portal, layout, component và client-side API |
| [`src/app/sales/page.tsx`](../src/app/sales/page.tsx) | Form tạo báo giá Sales, thông tin khách hàng/dự án, sản phẩm và modal chi tiết dòng |
| [`src/app/components/AppShell.tsx`](../src/app/components/AppShell.tsx) | Navigation, shell và nhãn vai trò hiển thị |
| [`src/server/index.ts`](../src/server/index.ts) | Điểm khởi động Express, middleware chung và mount API routes |
| [`src/server/routes/`](../src/server/routes/) | Các endpoint HTTP; bắt đầu tra ở đây khi tìm URL API |
| [`src/server/routes/quotations.ts`](../src/server/routes/quotations.ts) | Luồng tạo/đọc/cập nhật báo giá, định tuyến duyệt và phối hợp costing |
| [`src/server/services/costingEngine.ts`](../src/server/services/costingEngine.ts) | Engine tính giá. Đây là **một file**, không phải thư mục `costingEngine/` |
| [`src/server/services/costingWorkbook.ts`](../src/server/services/costingWorkbook.ts) | Đọc/chuẩn hóa profile và giá từ workbook, chọn baseline hoặc trạng thái chưa cấu hình |
| [`src/server/services/`](../src/server/services/) | Nghiệp vụ dùng chung: costing, workbook, PDF, Excel, matching và các service khác |
| [`src/server/middleware/auth.ts`](../src/server/middleware/auth.ts) | Xác thực/role permission và bộ lọc dữ liệu tài chính theo vai trò |
| [`src/shared/tdswCatalog.ts`](../src/shared/tdswCatalog.ts) | Danh mục 11 workbook runtime và quy tắc workbook được chọn khi tạo báo giá mới |
| [`prisma/schema.prisma`](../prisma/schema.prisma) | Schema Prisma hiện tại, gồm các model báo giá, profile giá vốn và PriceBank |
| [`prisma/`](../prisma/) | Schema, migrations và dữ liệu seed; không tự chạy migration/import trên DB dùng chung |
| [`scripts/`](../scripts/) | Script kiểm tra, nạp dữ liệu, chuẩn bị test DB và tiện ích vận hành |
| [`playwright.config.ts`](../playwright.config.ts) | Cấu hình Playwright và các web server phục vụ E2E |
| [`docs/`](../docs/) | Đặc tả, business logic, dữ liệu, API, triển khai và kiểm thử; một số tài liệu phản ánh thiết kế cũ |

### Năm portal và route giao diện

“Portal” là vùng giao diện theo nghiệp vụ, không phải năm ứng dụng deploy độc lập:

- **Sales:** `/sales`; quản lý kinh doanh có route riêng `/sales-manager`.
- **Technical:** `/technical`; quản lý kỹ thuật `/technical-manager`.
- **Pricing:** `/pricing`; quản lý định giá `/pricing-manager`.
- **Executive:** `/executive`.
- **Admin:** `/admin/users`, `/admin/settings`.

Các vai trò được khai báo trong code gồm `SYSTEM_ADMIN`, `SALES_STAFF`, `SALES_MANAGER`, `TECH_STAFF`, `TECH_MANAGER`, `PRICING_STAFF`, `PRICING_MANAGER`, `EXECUTIVE` (tám role). Đối chiếu danh sách này với tài liệu cũ nếu tài liệu chỉ nêu bảy role.

### Database và các model cần biết

- Runtime Prisma schema hiện chỉ rõ SQL Server. PostgreSQL trong [`docs/04_DATA_MODEL.md`](../docs/04_DATA_MODEL.md) là tài liệu tham khảo cũ, không nên dùng làm mô tả provider runtime.
- `ProductCostingProfile`: profile sản phẩm/nguồn, mã, nhóm, workbook, trạng thái và dữ liệu phục vụ tính giá.
- `PriceBank`: ngân hàng đơn giá vật tư/phụ kiện theo mã, đơn vị, nguồn và trạng thái.
- `RfqQuotation`: header báo giá, thông tin khách hàng/dự án, tổng tiền và trạng thái duyệt.
- `RfqBomItem`: các dòng vật tư/BOM thuộc báo giá; có `quantityPerSqm` nhưng không có trường đơn vị định mức riêng. Đơn vị vật tư cần đối chiếu với `PriceBank.unit`; không nên suy ra rằng mọi phụ kiện được tự động cấu thành BOM đầy đủ theo nhóm.
- SQLite legacy được audit trong tài liệu này chỉ ở chế độ chỉ đọc. Không có thao tác migration, import hoặc ghi dữ liệu.

## 2. Thuật toán và cơ chế bóc tách tài chính

### Baseline 54%

Trong [`src/server/services/costingEngine.ts`](../src/server/services/costingEngine.ts), engine tính giá sử dụng tỷ lệ `Direct Material Cost / Base Target Price` với mặc định **54%**. Dạng suy ra giá mục tiêu cơ sở:

```text
Base Target Price = Direct Material Cost / Cost Price Ratio
```

Khi dùng mặc định 54%, giá mục tiêu cơ sở được tính bằng `Direct Material Cost / 0.54`. Engine áp dụng làm tròn theo quy tắc hiện hành (bước 5.000 VND). Đây là cơ chế trong engine tính giá, không đồng nghĩa mọi profile workbook đều được định giá bằng công thức này.

### Lao động, sản xuất chung và chi phí

- Tỷ lệ lao động trực tiếp mặc định: **7,5%** cho đường hoàn thiện `FINISHED`; **6,0%** cho sản phẩm không sơn/unfinished (nguồn có thể biểu diễn dạng `NONE`).
- Sản xuất chung (`SXC`): mặc định **3,5%**.
- Trong engine, các tỷ lệ lao động và SXC được tính dựa trên giá mục tiêu cơ sở; không nên đọc chúng như tỷ lệ nhân trực tiếp với riêng nguyên vật liệu.
- Engine có các trường hợp hoàn thiện tương ứng `UNFINISHED`, `FINISHED`, `FINISHED_WITH_ACCESSORIES`. Mapping giá trị giữa workbook/API và enum nội bộ cần được xem trong service/route thay vì giả định tên trong Excel trùng enum.
- Các khoản này tham gia tính giá thành/giá bán và kiểm tra cost/price. Giá hiển thị cuối còn chịu ảnh hưởng của hệ số Sales, cấu hình profile và quy tắc làm tròn.

### Workbook baseline khác với Master override

Đường báo giá profile workbook mặc định lấy giá bán xưởng/giá bán nguồn trong workbook rồi áp dụng hệ số Sales. Nếu profile thiếu giá bán nguồn, profile được giữ ở trạng thái `UNCONFIGURED` thay vì tự tạo giá bán từ giá vốn. Thiếu dữ liệu bắt buộc khác cũng có thể khiến profile không đủ điều kiện báo giá.

Có nhánh **Master override**: khi được bật và có cấu hình phù hợp, hệ thống có thể tính lại giá từ giá vốn theo tỷ lệ được cấu hình. Đây là một ngoại lệ có kiểm soát; do đó nguyên tắc chính xác là “không tự sinh giá trong đường baseline khi thiếu giá bán nguồn”, không phải “code tuyệt đối không bao giờ tính giá từ giá vốn”.

Một số công thức trong [`docs/02_BUSINESS_LOGIC.md`](../docs/02_BUSINESS_LOGIC.md) là mô tả/đề xuất cũ. Khi giải thích cách ứng dụng đang chạy, ưu tiên code hiện tại trong `costingEngine.ts`, `costingWorkbook.ts` và routes; ghi rõ sai khác thay vì coi tài liệu cũ là implementation.

### VTP / phụ kiện thi công

- Có ba lựa chọn hoàn thiện ở trên; tên `FINISHED_WITH_ACCESSORIES` không có nghĩa hệ thống tự suy ra đầy đủ BOM phụ kiện từ tên nhóm sản phẩm.
- Vật tư có thể được chỉ định tường minh theo SKU và số lượng; phụ kiện/sub-frame package cũng cần lựa chọn hoặc mapping cụ thể. Không nên áp một định mức vật tư chung cho mọi nhóm nếu workbook không chỉ định như vậy.
- Các gói VTP có đơn giá theo m² và định mức vật tư rời là hai dạng dữ liệu khác nhau. Mã nguồn hiện không chứng minh rằng mọi dòng vật tư trong workbook VTP đều được nạp thành BOM tự động cho từng sản phẩm.
- `RfqBomItem.quantityPerSqm` thể hiện quan hệ định mức theo diện tích, còn đơn vị vật tư tra từ PriceBank. Schema hiện không lưu đơn vị định mức riêng trên BOM; đây là điểm cần lưu ý khi kiểm tra/ mở rộng dữ liệu. Khi tính toán, phải giữ riêng đơn vị bán sản phẩm, đơn vị định mức và đơn vị vật tư.
- Workbook parser loại các sheet vật tư thi công khi tạo profile sản phẩm. Đừng diễn giải việc “workbook được parse” thành “đã nạp đầy đủ quan hệ VTP -> nhóm sản phẩm -> định mức tiêu hao”.

## 3. Trạng thái 11 workbook nguồn và đối chiếu database

### Danh mục runtime

[`src/shared/tdswCatalog.ts`](../src/shared/tdswCatalog.ts) phân nhóm 11 workbook runtime:

- **R1:** 4 workbook.
- **Legacy 5–9:** 5 workbook, giữ hỗ trợ tương thích và các báo giá/dữ liệu cũ.
- **GLT:** 1 workbook.
- **CLT:** 1 workbook.

R1, GLT và CLT nằm trong danh sách dùng cho báo giá mới; nhóm legacy được giữ để đối chiếu/tương thích theo cấu hình catalog. Parser nằm trong [`src/server/services/costingWorkbook.ts`](../src/server/services/costingWorkbook.ts). Giá vật tư còn có luồng nạp riêng qua [`scripts/import-price-bank.ts`](../scripts/import-price-bank.ts).

Parser đọc các giá trị workbook đã lưu/cache, không thay thế Excel để tính lại công thức. Nếu file nguồn thay công thức nhưng cache chưa được cập nhật, cần mở/tính lại và lưu workbook trước khi xem kết quả parse là dữ liệu mới nhất.

### Snapshot parser và đối chiếu tham khảo SQLite legacy

Các số bên dưới là kết quả parse workbook hiện có và so sánh **read-only** với SQLite cục bộ `tdh_quotation.db`. Bảng này chỉ mô tả quan hệ giữa workbook hiện có và bản SQLite legacy; không được dùng làm số liệu của MSSQL hoặc báo cáo hiện trạng database đang vận hành:

| Nhóm | Profile parser | Trạng thái parser | Profile SQLite legacy | Ghi chú |
|---|---:|---|---:|---|
| R1 | 140 | 140 active | 140 | Khớp theo key trong audit |
| Legacy 5–9 | 240 | 236 active, 4 draft | 314 | SQLite có profile cũ/khác với parser hiện tại |
| GLT | 16 | 4 active, 12 draft | 16 | Parser nhận diện 4 active |
| CLT | 41 | 40 active, 1 draft | 50 | Cả 50 dòng SQLite đang draft; cần đối soát trạng thái |
| **Tổng** | **437** | **420 active, 17 draft** | **520** | SQLite có 83 profile không nằm trong tập parser hiện tại |

Không có cảnh báo parser trong lần kiểm tra được ghi nhận. Trong SQLite legacy, không thiếu key nào trong 437 profile parser, nhưng có thêm 83 profile cũ/không còn được parser hiện tại nhận diện. Riêng CLT có khác biệt trạng thái giữa parser và SQLite legacy: parser nhận 40 active trong khi toàn bộ 50 profile CLT ở SQLite đang draft. Các khác biệt này **chỉ là tín hiệu cần kiểm tra**, không khẳng định dữ liệu MSSQL giống SQLite; không đồng bộ/import dựa trên số liệu này nếu chưa truy vấn SQL Server thực tế.

Về `PriceBank`, 914 dòng giá được parse có mã/đơn vị/giá khớp với SQLite legacy trong sai số số thực tại lần đối chiếu. Bản SQLite này có tổng 2.815 dòng PriceBank; 1.901 dòng không có `sourceWorkbook`, tức không thể quy nguồn trực tiếp về 11 workbook runtime chỉ từ trường này. Các con số 2.815/1.901 chỉ mô tả SQLite legacy, **không phải** số lượng hoặc nguồn gốc PriceBank trên MSSQL; sự khớp của 914 dòng cũng không xác nhận dữ liệu live giống SQLite.

### Bảo vệ dữ liệu giá

- Đường baseline không nên tạo giá bán từ giá vốn nếu thiếu đơn giá bán nguồn; trạng thái thiếu cấu hình cần biểu diễn là `UNCONFIGURED`.
- Master override là nhánh ngoại lệ rõ ràng, chỉ hoạt động khi được cấu hình/cho phép; cần phân biệt với fallback âm thầm.
- `scripts/import-costing-workbooks.ts` hỗ trợ dry-run mặc định; thao tác apply cần điều kiện/ủy quyền và phải theo quy trình backup của dự án.
- `scripts/import-price-bank.ts` không có cùng cơ chế dry-run như importer costing. Không chạy script này trên database dùng chung nếu chưa xác nhận đích, backup và tác động.
- Các con số SQLite trong tài liệu này không thay thế đối soát backup, môi trường SQL Server hoặc trạng thái production.

## 4. Luồng thao tác Sales e-Form

Thứ tự thao tác chính trong [`src/app/sales/page.tsx`](../src/app/sales/page.tsx):

1. Nhập/chọn **Thông tin khách hàng và dự án**.
2. Thêm **Thông tin sản phẩm**.
3. Mở `ItemDetailModal` để nhập/chọn thông số chi tiết cho từng sản phẩm; báo giá có thể có nhiều hạng mục.
4. Kiểm tra đơn vị, số lượng, kích thước, tùy chọn hoàn thiện/phụ kiện và tổng tiền trước khi gửi luồng tiếp theo.

`ItemDetailModal` giúp gom thông số của một dòng hàng; không đồng nghĩa dữ liệu vật tư phụ được suy ra tự động nếu chưa có profile/mapping. Trường đơn vị sản phẩm, đơn vị định mức và đơn vị vật tư có ý nghĩa riêng, đặc biệt khi sản phẩm bán theo mét hoặc theo diện tích.

Tên vai trò hiển thị cần lấy theo UI hiện hành trong [`src/app/components/AppShell.tsx`](../src/app/components/AppShell.tsx), không tự rút gọn theo tên role nội bộ. Ví dụ, UI có danh xưng **“Giám đốc Điều hành và Kinh doanh”** và **“Tổng Giám đốc”**; không thay đồng loạt bằng “Quản lý Kinh doanh” nếu chưa có quyết định nghiệp vụ/UI mới.

PDF được dựng ở [`src/server/services/pdfService.ts`](../src/server/services/pdfService.ts). PDF hiển thị số lượng/đơn vị của dòng sản phẩm theo dữ liệu báo giá; việc hiển thị định mức/BOM phụ thuộc dữ liệu được lưu và nội dung template PDF, không nên mặc định rằng mọi dòng BOM nội bộ đều in cho khách.

## 5. Approval Policy Router và Data Masking

### Luồng duyệt

Policy mặc định nằm trong [`src/server/services/approvalPolicy.ts`](../src/server/services/approvalPolicy.ts) và được áp dụng trong luồng báo giá:

- **Cost/Price vượt 54,0%:** là một điều kiện cần đưa vào kiểm soát/duyệt theo policy; 54% cũng là baseline, không phải ngưỡng duyệt duy nhất.
- **Sales Multiplier dưới 0,95:** chuyển cấp duyệt cao hơn theo policy mặc định.
- **Tổng giá trị báo giá từ 500.000.000 VND:** chuyển cấp Executive theo policy mặc định.
- **Giá vốn tăng hơn 5%:** code còn có điều kiện chuyển cấp Executive trong trường hợp này.

Một số ngưỡng có thể được cấu hình qua settings/database. Vì vậy, các con số trên mô tả default trong code, không đảm bảo là cấu hình đang bật tại SQL Server production. Luồng quyết định cuối nằm trong route báo giá và approval service; cần xem trạng thái settings thực tế khi vận hành.

### Masking theo role

[`src/server/middleware/auth.ts`](../src/server/middleware/auth.ts) chứa `salesDataMask` và `technicalDataMask` để loại các trường tài chính nhạy cảm trong dữ liệu trả về cho Sales/Kỹ thuật, gồm các nhóm giá vốn, margin và chi phí vật tư. Có test unit cho masking/approval/quotation permissions đạt 12/12.

Đây là kết quả test của các trường hợp được bao phủ, không phải chứng minh E2E rằng “100% mọi endpoint và mọi trường tương lai” đã được che. Trước khi tuyên bố bảo vệ toàn diện, cần E2E theo từng role, rà soát payload của mọi route và kiểm tra trường mới có được mask đệ quy hay không. Pricing/Executive/Admin là các vai trò nghiệp vụ có quyền tài chính khác nhau theo RBAC; không áp dụng chung quy tắc mask của Sales cho mọi vai trò.

## 6. Kiểm thử, trạng thái hệ thống và điều kiện trước Production

### Kiểm thử đã chạy

| Lệnh / phạm vi | Kết quả | Diễn giải |
|---|---|---|
| `npm run test:costing-workbooks` | **12/12 đạt** | Không phải 9/9 như con số được nêu ban đầu |
| `npm run test:costing` | **29/29 đạt** | Bộ test engine costing |
| `npx tsx --test` cho `productProfileMatching`, `feasibilityEngine`, `fullCosting` | **15/15 đạt** | Không tìm thấy bộ riêng đúng tên “matching & custom-spec 7/7” |
| `npx tsx --test` cho masking, approval policy, quotation permissions | **12/12 đạt** | Các test unit chọn lọc |
| `npx tsc --noEmit` | **Thất bại** | Fixture tại `src/server/tests/quotationSpreadsheet.test.ts:89` thiếu `slaDeadline` và `subFramePackage` theo `QuotationPdfData` |
| Playwright | **Chưa chạy test** | Đã liệt kê 30 test trong 5 file; runner dừng ở bước khởi động API vì harness yêu cầu SQLite nhưng cấu hình môi trường dùng SQL Server |

Không ghi Playwright là pass: trong lần chạy này không có E2E test nào thực thi. Lỗi TypeScript là lỗi fixture/test hiện hữu; chưa sửa vì yêu cầu hiện tại là tài liệu bàn giao.

### Việc cần xử lý trước khi tuyên bố sẵn sàng Production

1. **Sửa lỗi type-check:** cập nhật fixture `quotationSpreadsheet.test.ts` theo `QuotationPdfData`, rồi chạy lại `npx tsc --noEmit` và test liên quan.
2. **Làm cho E2E khớp database runtime:** chọn một chiến lược có chủ đích (SQLite test schema được hỗ trợ đầy đủ hoặc SQL Server test DB cô lập), rồi chạy thật các test; không đổi cấu hình production chỉ để làm E2E xanh.
3. **Đối soát dữ liệu trên SQL Server:** truy vấn MSSQL theo chế độ chỉ đọc để lấy profile/PriceBank thực tế, rồi mới so sánh với 437 profile và 914 dòng giá từ parser. Không coi 83 profile hoặc trạng thái CLT trong SQLite legacy là chênh lệch của MSSQL.
4. **Rà soát nguồn giá trên MSSQL:** xác minh số lượng, nguồn, trạng thái và quyền dùng trực tiếp từ SQL Server. Không dùng con số 1.901 dòng thiếu `sourceWorkbook` của SQLite legacy làm kết luận về PriceBank trên MSSQL.
5. **Kiểm chứng approval và masking end-to-end:** xác nhận settings thật, ngưỡng thực tế, role matrix và payload từng endpoint.
6. **Đối chiếu tài liệu nghiệp vụ:** cập nhật các chỗ legacy trong business logic/data model để không nhầm PostgreSQL, công thức cũ hoặc trạng thái test với implementation hiện tại.
7. **Hoàn tất vận hành production:** xác nhận quy trình backup/restore SQL Server, secrets/deployment config, giám sát, quy trình rollback và acceptance trên môi trường triển khai. README/deployment docs hiện còn ghi nhận công việc restore/acceptance pending; repository chưa có Dockerfile/Compose hoặc deployment workflow được xác nhận trong lần audit.
8. **Kiểm soát import:** bảo đảm backup và xác nhận đích trước mọi import; đặc biệt không chạy `import-price-bank.ts` trên DB dùng chung khi chưa đánh giá tác động.

### Lối tra cứu nhanh theo câu hỏi

| Muốn tìm… | Bắt đầu ở… |
|---|---|
| URL API báo giá | `src/server/index.ts` để xem mount, rồi `src/server/routes/quotations.ts` |
| Công thức giá thành/giá bán | `src/server/services/costingEngine.ts` |
| Parse workbook và trạng thái profile | `src/server/services/costingWorkbook.ts`, `src/shared/tdswCatalog.ts` |
| Cấu trúc bảng/model database | `prisma/schema.prisma` |
| Phân quyền và che dữ liệu | `src/server/middleware/auth.ts`, routes tương ứng |
| Form Sales và modal chi tiết | `src/app/sales/page.tsx` và component `ItemDetailModal` |
| PDF báo giá | `src/server/services/pdfService.ts` |
| Nhập costing / PriceBank | `scripts/import-costing-workbooks.ts`, `scripts/import-price-bank.ts` |
| Cách chạy test và giới hạn E2E | `package.json`, `playwright.config.ts`, `scripts/e2e/` |

## Phạm vi và giới hạn của bản bàn giao

- Đây là ảnh chụp code và kiểm tra cục bộ tại commit ghi đầu tài liệu; thay đổi sau commit có thể làm số liệu khác đi.
- Database SQLite được mở/đối chiếu chỉ đọc. Không chạy migration, importer, ghi dữ liệu, deploy hoặc thao tác với database production.
- Không có kết nối trực tiếp SQL Server live trong lần audit này. Không thể xác nhận trạng thái hiện thời của các bảng trên SQL Server.
- Các tên thư mục, file và endpoint là điểm bắt đầu điều hướng; route thực tế có thể chịu ảnh hưởng bởi mount prefix, proxy và middleware.
