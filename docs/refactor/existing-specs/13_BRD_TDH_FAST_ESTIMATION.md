# BRD — Hệ thống Báo giá Tự động TDH Fast Estimation

**Phiên bản:** 1.0  
**Ngày lập:** 20/11/2026 (ICT, Asia/Ho_Chi_Minh)  
**Trạng thái:** Bản tổng hợp để rà soát và phê duyệt nghiệp vụ  
**Phạm vi sản phẩm:** Các sản phẩm TD Shieldwood (TDSW)

> Tài liệu này tổng hợp yêu cầu nghiệp vụ, các quyết định đã thống nhất trong dự án, tài liệu nguồn, cấu trúc code/schema hiện tại và kết quả audit lưu trong repository. Đây là BRD để xác nhận phạm vi và quy tắc; không phải chứng nhận toàn bộ tính năng đã hoàn tất hoặc đã vượt qua UAT. Các điểm chưa thống nhất được đánh dấu riêng để chủ nghiệp vụ phê duyệt.

## 1. Tóm tắt điều hành

TDH Fast Estimation là hệ thống nội bộ hỗ trợ Sales lập báo giá TDSW từ dữ liệu sản phẩm, định mức kỹ thuật và đơn giá được Phòng Báo giá/Kỹ thuật cấu hình. Hệ thống tính giá theo profile hoặc workbook nguồn, lưu RFQ và các phiên bản, chuyển hồ sơ qua các công đoạn Sales → Kỹ thuật → Báo giá → cấp duyệt khi cần, rồi xuất tài liệu báo giá cho khách hàng.

Mục tiêu quản trị là tạo kết quả báo giá có thể truy nguyên về dữ liệu và công thức nguồn, hạn chế nhập lại thủ công, kiểm soát quyền xem giá vốn, lưu vết điều chỉnh, theo dõi SLA và bảo đảm đơn ngoại lệ đến đúng người duyệt. Workbook là nguồn cấu hình/đối soát; nhân viên không cần chọn workbook trong luồng bán hàng.

Repository hiện có ứng dụng web, API, schema, các portal, costing engine, quy trình duyệt, nhập/xuất dữ liệu và unit tests. Audit gần nhất trong repository ghi nhận 71 unit tests đạt ngày 18/11/2026; E2E chưa được chạy trên cơ sở dữ liệu local vì test hiện có thể ghi dữ liệu vào SQLite. Còn quyết định nghiệp vụ và kiểm chứng trình duyệt cần hoàn tất trước khi ký nghiệm thu production.

## 2. Bối cảnh, vấn đề và mục tiêu

### 2.1 Bối cảnh

- Báo giá cần phối hợp dữ liệu thương mại của Chị Mai, BOM/định mức của Anh Dũng, thông tin đầu vào từ Sales và chính sách duyệt của quản lý.
- Workbook khác nhau về cấu trúc, đơn vị, tỷ giá baseline, phương án hoàn thiện và công thức.
- Đầu vào khách hàng có thể chứa cấu kiện ngoài danh mục TDSW chuẩn; Phase 1 chỉ xử lý phần TDSW đã nhận diện được, không tự suy diễn đơn giá hoặc BOM cho phần chưa cấu hình.
- Một RFQ có thể có nhiều hạng mục; cùng một khách hàng có thể có nhiều dự án.

### 2.2 Mục tiêu kinh doanh

1. Rút ngắn thời gian lập báo giá bằng cách tái sử dụng profile và dữ liệu master đã được phê duyệt.
2. Tăng tính nhất quán và khả năng đối soát của giá chào, BOM và chi phí.
3. Làm rõ trách nhiệm theo vai trò, công đoạn và điều kiện phê duyệt.
4. Bảo vệ dữ liệu tài chính khỏi vai trò không được phép xem.
5. Duy trì lịch sử phiên bản, người sửa, lý do sửa và quyết định duyệt.
6. Để Sales nhận diện rõ cấu hình có thể tính tự động và cấu hình cần Kỹ thuật/Báo giá thẩm định.

### 2.3 Chỉ số thành công đề xuất

| Chỉ số | Mục tiêu nghiệp vụ đề xuất | Cách đo |
|---|---:|---|
| Thời gian lập báo giá đã cấu hình | Giảm từ nhiều ngày xuống vài phút | Thời gian từ nhập RFQ đến có kết quả tính |
| Tính truy nguyên | 100% RFQ có profile/công thức/version nguồn | Kiểm tra snapshot và audit history |
| Cấu hình thiếu dữ liệu được gắn cờ | 100% | Đối soát trạng thái và danh sách chuyển thẩm định |
| Phân quyền giá vốn | Không có dữ liệu tài chính trong response/UI của Technical và Sales | Kiểm thử API theo role và kiểm tra giao diện |
| Định tuyến phê duyệt | 100% hồ sơ vào đúng nhóm duyệt theo policy đã ký | Bộ test biên và đối soát audit log |
| Phản hồi tính giá | Mục tiêu kỹ thuật dưới 500 ms với profile đã cấu hình | Đo p95 trên môi trường kiểm thử có dữ liệu đại diện |

Các mục tiêu hiệu năng cần được xác nhận trên môi trường triển khai và bộ dữ liệu thực tế; chưa phải SLA production.

## 3. Các bên liên quan và người dùng

| Nhóm | Trách nhiệm chính | Dữ liệu/quyền cần dùng |
|---|---|---|
| Sales Staff | Nhập khách hàng, dự án, hạng mục; tính/gửi RFQ; theo dõi phản hồi; sửa theo yêu cầu; xuất báo giá khi được phép | Hồ sơ theo phạm vi sở hữu, giá chào và trạng thái; không xem bóc tách giá vốn/margin |
| Giám đốc Điều hành và Kinh doanh | Theo dõi RFQ của phòng Sales; duyệt giảm giá trong thẩm quyền; hỗ trợ Sales | RFQ của Sales, dữ liệu cần cho quyết định |
| Technical Staff / Manager | Rà soát quy cách, BOM, yield, keo, sơn và thông số kỹ thuật; phản hồi hoặc yêu cầu bổ sung | BOM và định mức; không xem dữ liệu tài chính |
| Pricing Staff | Rà soát SKU, đơn giá, cấu phần chi phí và hồ sơ báo giá | Chi tiết giá vốn theo nhiệm vụ; không có toàn quyền duyệt/publish nếu chưa được phân vai |
| Pricing Manager | Quản trị Price Bank/System Settings; điều chỉnh cấu hình/giá riêng RFQ; phê duyệt theo thẩm quyền | Dữ liệu master, cost detail, audit và quyền duyệt được cấp |
| Tổng Giám đốc | Theo dõi dashboard và phê duyệt ngoại lệ cấp điều hành | Thông tin cần cho quyết định, bao gồm rủi ro tài chính |
| System Admin | Tạo/khóa tài khoản, import user, reset mật khẩu, gán role/department/manager | Quản trị tài khoản; không mặc nhiên thay quyền duyệt nghiệp vụ |

### 3.1 Vai trò hệ thống hiện có

Schema hiện khai báo tám mã vai trò: **SYSTEM_ADMIN, SALES_STAFF, SALES_MANAGER, TECH_STAFF, TECH_MANAGER, PRICING_STAFF, PRICING_MANAGER, EXECUTIVE**. Tên hiển thị thống nhất trong giao diện và tài liệu là **Giám đốc Điều hành và Kinh doanh** cho `SALES_MANAGER` và **Tổng Giám đốc** cho `EXECUTIVE`; mã vai trò kỹ thuật không thay đổi.

## 4. Phạm vi sản phẩm

### 4.1 Trong phạm vi Phase 1

- Chỉ sản phẩm thuộc danh mục TDSW đã có profile/công thức/dữ liệu đủ điều kiện.
- Bảy họ thương mại: ván sàn trong nhà; ván vách/trần trong nhà; ván vách/trần ngoài trời Thermo; Decking Thông Thermo; Decking Ash Thermo; dầm GLT; tấm CLT.
- Quản lý customer/project metadata và địa điểm công trình.
- Một RFQ có một hoặc nhiều hạng mục; snapshot nhiều hạng mục được serialize JSON trên bản ghi RFQ hiện tại.
- Chọn profile chuẩn hoặc nhập quy cách tùy chỉnh theo guardrail đã cấu hình.
- Tính giá/BOM trên cấu hình có dữ liệu; đánh dấu cấu hình chưa đủ dữ liệu hoặc cần thẩm định.
- Review kỹ thuật, review báo giá, duyệt theo cấp, stage SLA, notification nội bộ, version/audit và export PDF/XLSX.
- Price Bank, Technical Norms, Product Costing Profiles và System Settings được quản lý theo quyền.
- Quản trị tài khoản thủ công hoặc import Excel, cấp mật khẩu tạm, bắt buộc đổi mật khẩu lần đầu và reset qua Admin.

### 4.2 Ngoài phạm vi Phase 1

- Định giá tự động cho sản phẩm không thuộc TDSW hoặc không có profile được duyệt.
- Tự động bóc toàn bộ bản vẽ CAD/BIM/BOQ hoặc nhận dạng mọi cấu kiện ngoài danh mục.
- Tự tạo giá/BOM cho cấu hình thiếu căn cứ; không dùng giá giả, mock hoặc mặc định không có nguồn.
- Tích hợp ERP/kế toán/CRM, chữ ký số, email/SMS hoặc Web Push bên ngoài ứng dụng nếu chưa có thiết kế tích hợp được duyệt.
- Dùng SQLite local làm nền tảng production nhiều người dùng. Môi trường production và chiến lược DB vận hành cần được phê duyệt riêng.
- Báo giá chính thức cho hạng mục ngoài TDSW trong BOQ dự án, trừ khi được tách rõ và chủ nghiệp vụ chấp thuận mở rộng phạm vi.

## 5. Quy trình nghiệp vụ mục tiêu

### 5.1 Báo giá cấu hình chuẩn

1. Sales đăng nhập, chọn loại khách hàng, khách hàng, dự án và địa điểm.
2. Sales thêm một hoặc nhiều hạng mục TDSW; chọn họ sản phẩm, vật liệu/cấu trúc, phương án hoàn thiện, profile/quy cách, số lượng và đơn vị.
3. Hệ thống kiểm tra profile và đầu vào. Nếu cấu hình đầy đủ, engine lấy profile, định mức, đơn giá và baseline phù hợp để tính.
4. Hệ thống hiển thị giá chào, thuế/tổng tiền và cấp duyệt dự kiến; không hiển thị cấu phần cost/margin cho Sales.
5. Sales gửi RFQ. Hệ thống lưu snapshot đầu vào, profile/version nguồn, kết quả tính, người tạo và thời điểm.
6. RFQ chuyển tới cấp duyệt phù hợp hoặc qua Kỹ thuật/Báo giá tùy chính sách được xác nhận cho loại cấu hình.
7. Người phụ trách review, ghi quyết định/ghi chú; hệ thống lưu version, stage timestamps và notification nội bộ.
8. Sau khi đủ điều kiện phát hành, Sales xem trước và tải PDF/XLSX theo mẫu được duyệt.

### 5.2 Cấu hình tùy chỉnh hoặc thiếu dữ liệu

1. Sales nhập quy cách ngoài profile chuẩn hoặc chọn cấu hình chưa đủ master data.
2. Hệ thống không khẳng định đó là giá chính thức. Nếu có quy cách tham chiếu gần nhất theo policy đã duyệt, kết quả được gắn rõ là giá tham khảo; nếu không có căn cứ thì không trả giá giả.
3. RFQ được gắn cờ cần thẩm định và chuyển tới Kỹ thuật/Báo giá.
4. Kỹ thuật xác nhận hoặc điều chỉnh BOM; Báo giá xác nhận đơn giá và tính lại.
5. Thay đổi được lưu vào version/audit; approval policy được chạy lại khi có kết quả hợp lệ.

**Lưu ý mô hình trạng thái:** **CUSTOM_SPEC_PENDING** xuất hiện như trạng thái/cờ nghiệp vụ trong yêu cầu/luồng UI, nhưng không thuộc enum **ApprovalStatus** trong Prisma đã rà soát. Cần chuẩn hóa cách lưu trạng thái này (approval status hay technical/configuration flag) trước khi chốt state machine.

### 5.3 Sửa RFQ và quản lý phiên bản

- Sales được chỉnh sửa hồ sơ theo quyền/trạng thái; nhập lý do khi quy trình yêu cầu.
- Pricing/Technical cập nhật các thông số được phân quyền, kèm audit note.
- Trước khi cập nhật, snapshot bản hiện tại được lưu; phiên bản mới ghi người sửa, thời gian, lý do, giá trước/sau và quyết định duyệt mới.
- Mọi thay đổi ảnh hưởng giá/rủi ro phải chạy lại costing và approval policy.

### 5.4 Handoff và SLA

- Quyết định lịch sử: tổng SLA RFQ mặc định 48 giờ calendar; các stage Kỹ thuật và Báo giá có mục tiêu 12 giờ mỗi stage.
- Khi chuyển stage, ghi thời gian vào/ra và duration để đo bottleneck.
- Dashboard ưu tiên hồ sơ gần hạn/quá hạn; quản lý có thể fast-track/override nếu được cấp quyền và có audit.
- Notification trong ứng dụng hướng người nhận tới đúng RFQ; giao diện dùng polling để đồng bộ.

## 6. Quy tắc nghiệp vụ

### 6.1 Danh mục sản phẩm và profile

1. Chỉ profile có đơn giá, định mức, đơn vị, công thức và trạng thái đủ điều kiện mới được tự động tính giá.
2. Profile phải giữ metadata nguồn đủ truy nguyên; Sales không cần chọn workbook.
3. Danh mục runtime giữ bốn workbook R1 (`1- Van vach trong_R1.xlsx`, `2- Van san trong nha_R1.xlsx`, `3- Van vach ngoai_R1.xlsx`, `4- Decking_R1.xlsx`), năm workbook legacy (`5- 0622 Van vach trong.xlsx`, `6- 0622 Van vach ngoai Thong Thermo.xlsx`, `7- 0618 Decking Thong Thermo.xlsx`, `8- 0622 Decking Ash Thermo.xlsx`, `9- 0622 Flooring.xlsx`), cùng `GLT.xlsx` và `CLT - Go Spruce.xlsx`. Legacy được giữ để tính toán và chỉnh sửa RFQ cũ; lựa chọn tạo RFQ Sales mới chỉ gồm R1, GLT và CLT. Mỗi profile phải giữ workbook/sheet/dòng nguồn riêng; nếu giá hoặc cấu hình giữa các nguồn mâu thuẫn, không trộn hoặc ưu tiên ngầm mà phải xin chủ dữ liệu xác nhận.
4. Không suy ra chiều dài vật lý từ công thức `Dài/m2`. Chỉ ghi `lengthMm` từ số đo vật lý dạng literal; trường nguồn trống hoặc công thức yield phải để `NULL`, đồng thời giữ công thức/giá trị nguồn trong metadata để truy nguyên.
5. Import workbook mặc định chỉ chạy dry-run và hiển thị diff; apply chỉ được thực hiện sau khi migration audit đã được duyệt/triển khai và backup có thể khôi phục được xác minh, đồng thời phải dùng `--apply`, tham chiếu backup, actor `SYSTEM_ADMIN`, Pricing Manager và (khi profile đổi) Technical Manager. Mỗi lần đổi profile lưu before/after, batch và người duyệt trong `ProductCostingProfileAudit`. Đây là kiểm soát ở importer; quyền SQL trực tiếp vẫn phải được DBA giới hạn riêng.
   Đối với việc sửa đúng 146 chiều dài yield legacy, chỉ dùng `npm run db:import-costing-workbooks -- --length-fixes-only` để xem diff. Chỉ apply sau backup có thể khôi phục và duyệt đủ hai vai trò: `npm run db:import-costing-workbooks -- --length-fixes-only --apply --backup-reference=<backup-id> --actor=<admin-username> --pricing-approver=<pricing-username> --technical-approver=<technical-username>`.
6. VTP/phụ kiện chỉ được đưa vào costing khi mã, đơn vị, định mức và quy tắc áp dụng được xác nhận. Audit gần nhất ghi nhận một số mapping VTP/Sheet 3 còn thiếu; không giả lập đơn giá.
7. Phạm vi sản phẩm Phase 1 là TDSW; cấu kiện BOQ khác phải được đánh dấu ngoài phạm vi hoặc xử lý qua quy trình riêng.

### 6.2 Cấu hình và BOM

- Input có thể gồm họ sản phẩm, loại gỗ/veneer/cốt, cấu trúc, hoàn thiện, dày/rộng/dài, số lượng, đơn vị, VTP/phụ kiện và multiplier theo hạng mục.
- BOM có thể gồm gỗ/cốt, yield, keo, sơn, xử lý, VTP/phụ kiện và đóng gói, tùy profile.
- Kích thước/khối lượng ngoài dải chỉ là tham khảo nếu policy này được duyệt; Technical phải xác nhận trước phát hành.
- Họ sản phẩm chưa có BOM chi tiết không được hiển thị BOM mẫu giả. Có thể dùng costing baseline riêng nếu workbook đủ dữ liệu và profile đã xác nhận.

### 6.3 Mỏ neo 54% và approval policy

Quyết định nghiệp vụ mới nhất ghi nhận định nghĩa:

**Baseline Cost/Price = Direct Material Cost / Base Target Price**, trước khi áp Sales Multiplier.

| Điều kiện | Kết quả duyệt |
|---|---|
| Baseline Cost/Price > 54% | Tổng Giám đốc |
| Sales Multiplier < 0.95 | Tổng Giám đốc |
| Tổng giá trị hợp đồng >= 500.000.000 VNĐ | Tổng Giám đốc |
| Không có điều kiện Tổng Giám đốc; baseline <= 54%; tổng đơn < 500.000.000; multiplier từ 0.95 đến <1.00 | Giám đốc Điều hành và Kinh doanh |
| Không có điều kiện Tổng Giám đốc; baseline <= 54%; tổng đơn < 500.000.000; multiplier >=1.00 | Tự động duyệt |

Điều kiện Tổng Giám đốc có ưu tiên cao hơn Giám đốc Điều hành và Kinh doanh. Quyết định duyệt dùng baseline trước multiplier; không dùng tỷ lệ tăng lên chỉ do nhân multiplier để đẩy giảm giá nhẹ sang Tổng Giám đốc.

**Cần xác nhận tài chính:** các tài liệu/trao đổi trước đây dùng **Factory Cost / Proposed Price**, Gross Margin, COGS 65%, target margin và 54% theo nhiều nghĩa. BRD này ghi theo định nghĩa mới nhất **Direct Material / Base Target Price**, nhưng Finance/Pricing cần ký xác nhận công thức chuẩn và quan hệ với labor 7.5%, overhead 3.5%, gross margin và EBIT. Mỗi workbook có thể có baseline/tỷ giá/công thức riêng; không chuẩn hóa sai lệch workbook khi đối soát benchmark.

### 6.4 Costing và làm tròn

- Engine sử dụng Product Costing Profile, Technical Norm, Price Bank và System Settings theo precedence đã xác nhận.
- Workbook có thể tính theo công thức và FX baseline riêng. Runtime override phải được lưu/truy nguyên, không làm thay đổi snapshot lịch sử.
- Engine hiện có thành phần như gỗ, keo, sơn, phụ kiện, nhân công và SXC; mức labor khác nhau theo finishing chỉ được dùng khi profile/rule nguồn được phê duyệt.
- Tiền VND và tỷ lệ phải được làm tròn/hiển thị thống nhất. So sánh threshold dùng giá trị số chưa format, không dùng chuỗi đã làm tròn.
- Rounding báo giá 5.000 VNĐ xuất hiện trong benchmark; cần xác nhận là quy tắc toàn cục hay chỉ áp dụng một số workbook/engine.

### 6.5 VAT và xuất báo giá

- RFQ nhiều hạng mục: subtotal = tổng thành tiền của các item.
- VAT 8%/10% và grand total phải được chọn/lưu theo RFQ. Thuế suất áp dụng cần Finance xác nhận theo thời điểm phát hành và loại hàng hóa/dịch vụ.
- KD-QT01-F03 là mẫu đích được yêu cầu: thông tin công ty/khách hàng/dự án, ngày phát hành, người lập, mã RFQ, bảng danh mục 10 cột, tổng tiền, VAT, điều khoản, chữ ký và watermark.
- Không tuyên bố PDF/XLSX là mẫu chính thức nếu chưa đối chiếu logo, điều khoản, bố cục và ngắt trang với Form BG được duyệt.
- Trạng thái được phép xuất cần thống nhất UI/API. Audit gần nhất phát hiện UI Sales khóa export khi chưa duyệt, còn API có thể tạo draft/watermark. Cần quyết định draft preview có được tải hay chỉ xem trước.

### 6.6 Tài khoản và mật khẩu

- Admin tạo tài khoản hoặc import Excel; validate toàn file trước ghi để tránh import một phần ngoài ý muốn.
- Hệ thống sinh mật khẩu tạm ngẫu nhiên, chỉ hiển thị một lần cho Admin, lưu dạng hash và bắt buộc đổi mật khẩu lần đầu.
- Admin khóa/mở tài khoản và reset mật khẩu; chưa có phục hồi email/SMS cho đến khi tích hợp kênh được duyệt.
- Token/role cần được thu hồi hoặc đối chiếu với quyền hiện tại khi role/tài khoản thay đổi.

## 7. Yêu cầu chức năng

| ID | Yêu cầu |
|---|---|
| BR-001 | Đăng nhập bằng tài khoản được cấp; mật khẩu hash; đổi mật khẩu và reset theo quy trình Admin. |
| BR-002 | Backend kiểm tra role, department và phạm vi dữ liệu ở mọi endpoint; không chỉ ẩn nút trên UI. |
| BR-003 | Sales tạo RFQ với customer type/name, project, location, VAT và một hoặc nhiều item TDSW. |
| BR-004 | UI cung cấp profile chuẩn đã lọc theo họ sản phẩm và lựa chọn tương thích; không bắt Sales chọn workbook. |
| BR-005 | Custom dimensions được kiểm tra guardrail; ngoài dải phải gắn cờ thẩm định và không xem giá tham khảo là giá phát hành. |
| BR-006 | Costing dùng profile đã cấu hình, lưu input/output/provenance/version/FX; thiếu căn cứ thì trả trạng thái chưa cấu hình/thẩm định. |
| BR-007 | Technical review BOM/thông số theo quyền; API/UI của Technical không trả/hiển thị số liệu tài chính. |
| BR-008 | Pricing review xem cost detail; Pricing Staff không duyệt/publish ngoài phân quyền; Pricing Manager override theo quyền. |
| BR-009 | Override theo RFQ tạo version mới, yêu cầu audit note, tính lại và lưu variance. |
| BR-010 | Một approval policy duy nhất dùng cho preview, create, revise, recalculate, handoff và approve. |
| BR-011 | Giám đốc Điều hành và Kinh doanh xử lý hồ sơ thuộc cấp Sales; Tổng Giám đốc xử lý ngoại lệ; mọi quyết định có người thực hiện, thời điểm, ghi chú và dữ liệu áp dụng. |
| BR-012 | Stage handoff ghi timestamps/duration; cảnh báo, ưu tiên và fast-track/override có audit. |
| BR-013 | Notification nội bộ đến đúng người, sắp xếp theo thời gian/ưu tiên, phân biệt đọc/chưa đọc và deep-link RFQ. |
| BR-014 | Dashboard KPI, approval và pipeline/WON/LOST tuân theo phạm vi role; doanh thu thực tế chỉ tính WON. Thời hạn xử lý là dữ liệu vận hành nội bộ, không hiển thị dạng đếm ngược/cảnh báo. |
| BR-015 | Version/audit hiển thị ai sửa, khi nào, lý do, trường thay đổi và variance theo quyền. |
| BR-016 | PDF/XLSX theo trạng thái được phép, hỗ trợ nhiều item/VAT/watermark theo policy. |
| BR-017 | Admin quản lý user thủ công/batch, khóa và reset password; không ghi secrets vào log/file public. |

## 8. Ma trận quyền và dữ liệu

| Dữ liệu/chức năng | Sales | Technical | Pricing Staff | Pricing Manager | Tổng Giám đốc | System Admin |
|---|---|---|---|---|---|---|
| Tạo/sửa RFQ | Có, theo trạng thái | Chỉ review kỹ thuật nếu cấp | Không | Review/override theo policy | Xem/duyệt | Không mặc nhiên |
| Giá chào, khách hàng/dự án | RFQ theo quyền | Chỉ phần thật sự cần; mặc định ẩn tiền tệ | Theo nhiệm vụ | Có | Có | Không mặc nhiên cần |
| BOM/technical norms | Tóm tắt cần thiết | Có | Có để thẩm định cost | Có | Có khi drill-down | Không mặc nhiên |
| Cost/margin/EBIT | Không | Không | Có theo nhiệm vụ | Có | Có | Không mặc nhiên |
| Price Bank edit/publish | Không | Không | Draft theo quyền | Quản trị/duyệt/publish | Đọc nếu được cấp | Không mặc nhiên |
| User administration | Không | Không | Không | Không | Không | Có |
| Duyệt giảm giá Sales | Không | Không | Không | Không thay Giám đốc Điều hành và Kinh doanh nếu chính sách không chỉ định | Theo điều kiện Tổng Giám đốc | Không |
| Duyệt ngoại lệ cấp Tổng Giám đốc | Không | Không | Không | Chỉ phần được chính sách giao | Có | Không |

Ma trận là yêu cầu nghiệp vụ. Integration tests cần xác nhận dữ liệu đã bị loại khỏi server response, không chỉ che bằng CSS.

## 9. Dữ liệu và mô hình khái niệm

### 9.1 Master data

- **User:** username, họ tên, role, phòng ban, cấp bậc, manager, trạng thái, password hash và cờ đổi mật khẩu lần đầu.
- **PriceBank / PriceHistory:** mã, tên, đơn vị, giá, trạng thái draft/published, lịch sử giá và người cập nhật.
- **TechnicalNorm:** yield/keo/sơn/xử lý và trạng thái/version.
- **ProductCostingProfile:** họ sản phẩm, lựa chọn, dimensions, formula/source, currency/FX baseline, BOM components, configured status và version.
- **SystemSetting:** FX runtime, cost-price settings và tham số toàn cục được Pricing Manager quản trị.

### 9.2 Giao dịch RFQ

- **RfqQuotation:** mã RFQ, customer/project, người tạo, summary, approval status, SLA, version và snapshot.
- **Multi-item payload:** danh sách items lưu JSON trên RFQ; không có bảng RfqItem theo quyết định hiện tại.
- **RfqBomItem / RfqCostBreakdown:** BOM và cơ cấu chi phí nếu được tạo cho RFQ/profile.
- **RfqVersionHistory:** snapshot, lý do, người sửa và thời điểm.
- **RfqStatusLog:** lịch sử chuyển stage/status và duration.
- **Notification:** hiện được dựng từ log/trạng thái và polling; read state có phần lưu local. Cần xác nhận server-side persistence nếu cần đồng bộ đa thiết bị.

### 9.3 Master data và override theo đơn

Kiến trúc hiện phân biệt master data với một phần dữ liệu RFQ-specific (snapshot, cost breakdown, BOM, version history). Mọi override theo đơn phải được lưu riêng, không ghi đè master trừ thao tác publish có quyền. Cần regression test xác nhận override một RFQ không làm đổi giá dùng cho RFQ khác.

## 10. Trạng thái và chuyển tiếp

### 10.1 ApprovalStatus hiện có trong schema

**DRAFT, AUTO_APPROVED, PENDING_SALES_MGR, PENDING_PRICING_AND_EXEC, PENDING_PRICING, PENDING_EXEC, APPROVED, REJECTED, WON, LOST.**

Audit gần nhất gọi **PENDING_PRICING_AND_EXEC** là legacy; yêu cầu gần đây ưu tiên **PENDING_PRICING** và **PENDING_EXEC**. Cần thống nhất mapping và xử lý dữ liệu cũ trước khi bỏ enum legacy.

### 10.2 Các trạng thái phải tách biệt

- **Approval status:** ai cần duyệt/đã duyệt/đơn thắng hoặc thua.
- **Giai đoạn/phòng ban hiện tại:** hồ sơ đang ở Sales, Technical, Pricing hoặc Tổng Giám đốc.
- **Configuration/BOM status:** đã cấu hình, cần thẩm định, đang chờ BOM.
- **Thời hạn công đoạn:** dữ liệu vận hành nội bộ phục vụ điều phối và nhắc việc trung tính; không biểu diễn bằng đếm ngược hoặc trạng thái đèn màu trên giao diện.

Không nên dùng một enum để biểu diễn đồng thời mọi khái niệm. Mỗi trạng thái cần owner, transition, điều kiện hoàn tất và quyền thao tác.

### 10.3 Luồng duyệt tối thiểu

Sales gửi → Kỹ thuật thẩm định nếu cần → Báo giá rà soát nếu cần → bộ định tuyến duyệt → Giám đốc Điều hành và Kinh doanh hoặc Tổng Giám đốc → Đã duyệt → phát hành. **WON/LOST** là kết quả kinh doanh sau báo giá, không thay trạng thái duyệt. Bỏ qua giai đoạn chỉ khi hồ sơ đủ BOM/giá và được ghi audit.

## 11. API và giao diện hiện có

### 11.1 Nhóm API

- **GET /api/health**
- **/api/v1/auth:** login, change-password.
- **/api/v1/admin/users:** danh sách/template/tạo/import/khóa/reset.
- **/api/v1/masters:** settings, Price Bank CRUD/history/import/export/approval, Technical Norm CRUD/approval.
- **/api/v1/quotations:** notifications, currency-rate, profiles, customers, sales users, list/detail, costing detail, financial override, materials, versions/revision, costing report, BOM recalc, stage completion/fast-track/override, PDF/XLSX export, approve/decision, deal status, calculate/create/revise.
- **/api/v1/analytics/dashboard-summary** và **/api/v1/executive/summary**.

Danh sách trên là endpoint groups được rà soát trong code; contract chính thức, request/response schemas, error codes và compatibility cần được duy trì bằng OpenAPI hoặc tài liệu tương đương.

### 11.2 Portal

- **/login**
- **/sales** — form RFQ, lịch sử, kết quả và export theo quyền/trạng thái.
- **/technical** — hàng đợi review/BOM.
- **/pricing** — review cost, Price Bank/settings và override.
- **/executive** — KPI, duyệt ngoại lệ và drill-down.
- **/admin/users** — quản trị người dùng.

UI cần progressive disclosure: danh sách/KPI gọn, chi tiết trong drawer/modal/tabs. Phần trăm phải có nhãn nghĩa, tiền tệ/đơn vị rõ, dữ liệu ngoài chuẩn cần cảnh báo dễ hiểu.

## 12. Yêu cầu phi chức năng

| Nhóm | Yêu cầu |
|---|---|
| Bảo mật | HTTPS khi triển khai; hash mật khẩu; JWT secret ngoài source; kiểm role/department ở server; không lộ cost qua API/log; kiểm soát session và brute force. |
| Audit | Lưu actor, timestamp, action, before/after, reason và source version cho thay đổi giá/BOM/approval. |
| Toàn vẹn | Bảo toàn snapshot; cập nhật RFQ/version/log cần transaction phù hợp; import validate trước khi ghi. |
| Hiệu năng | Đo p95 theo KPI mục 2.3; phân trang server-side; chỉ tính profile cần thiết. |
| Khả dụng | Có backup/restore được kiểm chứng; health endpoint; log có correlation/RFQ ID nhưng không chứa secrets. |
| Usability | Tiếng Việt UTF-8; nhãn ngắn; đơn vị/phần trăm có diễn giải; ưu tiên desktop, responsive theo môi trường dùng. |
| Mở rộng | Thêm family qua cấu hình được kiểm soát; không hardcode giả định cho mọi sản phẩm. |
| Tương thích | Next.js 14/React/Node/Prisma theo cấu hình hiện có; pin version và kiểm tra trong deploy pipeline. |
| Dữ liệu | Workbook nguồn/DB backup được hạn chế quyền; không commit .env, mật khẩu hoặc dữ liệu khách hàng thật. |

## 13. Tiêu chí nghiệm thu

1. Sales tạo RFQ một hoặc nhiều item TDSW đã cấu hình, kết quả giá/thuế chính xác theo quy tắc được ký.
2. Profile thiếu dữ liệu hoặc ngoài guardrail được gắn cờ; không trả giá chính thức giả.
3. Costing truy nguyên về profile, master version, workbook/sheet/công thức và FX baseline/override.
4. Sales và Technical không nhận cost/margin/EBIT trong API hoặc UI.
5. Pricing Manager override tạo snapshot, audit reason, variance và recalc; không sửa master trừ thao tác publish có quyền.
6. Approval matrix đúng các biên: ratio 54.00%/trên 54%; multiplier 0.95/dưới 0.95/1.00; total 499,999,999/500,000,000.
7. Handoff ghi stage timestamps/duration, notification đúng người và dashboard cập nhật theo polling đã định.
8. Doanh thu thực tế của Tổng Giám đốc chỉ tính WON; hồ sơ đã duyệt/đang chờ là pipeline theo KPI đã duyệt.
9. PDF/XLSX khớp Form BG được duyệt, thể hiện nhiều item/VAT/điều khoản/watermark và đúng export gate.
10. Admin tạo/import user, buộc đổi mật khẩu lần đầu, khóa và reset; token cũ mất quyền sau thu hồi.
11. Unit, API integration và E2E chạy trên DB test riêng; bằng chứng được lưu, không làm đổi SQLite local.

## 14. Trạng thái triển khai theo audit repository

| Module | Trạng thái theo bằng chứng | Còn cần để nghiệm thu |
|---|---|---|
| Web/API/auth/role structure | Nền tảng đã triển khai | Integration tests theo role, thu hồi session, bảo mật production |
| Sales RFQ + multi-item snapshot | Form và JSON items đã có theo audit | Browser E2E tạo/sửa/export và xác thực toàn bộ items |
| Product costing profiles | Loader/profile và benchmark tests có | Audit coverage tất cả profile; provenance và trạng thái duyệt từng profile |
| BOM/Technical review | Modal/API và masking có theo audit | Xác nhận BOM từng family; VTP mapping và API masking tests |
| Pricing master/override | Price Bank, settings, history, override có | Đối soát từng trường workbook; xác minh override không đổi master |
| Approval policy | Helper/tests và audit policy có | Một policy mọi code path; test tích hợp các biên; Finance sign-off |
| SLA/notifications | Stage logging, polling và deep-link nền tảng có | Browser E2E liên vai trò; read-state đa thiết bị; SLA/state machine sign-off |
| Phân tích Tổng Giám đốc/WON-LOST | Tóm tắt/dashboard và truy vấn KPI có | Đối soát KPI với DB, phân quyền và integration tests |
| PDF/XLSX | Service/format tests và yêu cầu Form BG có | So sánh visual với Form BG, ngắt trang/logo/terms, export gate nhất quán |
| Admin provisioning | API/UI/import/reset workflow có theo tài liệu | UAT user thật, kênh cấp mật khẩu nếu cần, reset/revoke tests |
| Deploy/operations | Có hướng dẫn dev/local | Production DB, secrets, backup/restore, TLS, logging, monitoring, CI/CD, runbook |

### 14.1 Bằng chứng kiểm thử hiện có

- **docs/audits/FLOWCHART_ALIGNMENT_AUDIT.md** ghi nhận 71 unit tests pass ngày 18/11/2026.
- E2E chưa được chạy trong audit đó do suite có thể ghi vào SQLite local. Unit pass không chứng minh E2E hoặc production readiness.
- **docs/qa/TDH_MVP_Test_Matrix.xlsx** có 137 test cases trên 14 sheet theo deliverable gần nhất; test case được viết không đồng nghĩa đã chạy/pass.
- Lượt lập BRD này chỉ tổng hợp tài liệu, không chạy lại build/unit/E2E.

## 15. Rủi ro và quyết định còn mở

| ID | Cần quyết định | Tác động | Chủ sở hữu đề xuất |
|---|---|---|---|
| OQ-01 | Ký định nghĩa 54%: Direct Material/Base Target Price hay Factory Cost/Quoted Price; quan hệ với GM/EBIT và labor/overhead | Sai giá và sai cấp duyệt | Finance, Pricing Manager, Tổng Giám đốc |
| OQ-02 | Baseline từng workbook, precedence so với Master FX/ratio và dữ liệu snapshot | Không tái lập/đối soát được giá | Pricing Manager |
| OQ-03 | Ngưỡng thời hạn công đoạn và toàn RFQ cần được xác nhận cho vận hành nội bộ; giao diện không hiển thị đếm ngược/cảnh báo màu | Quy tắc điều phối nội bộ cần được Process Owner xác nhận | Process Owner |
| OQ-04 | State machine cuối cùng: PENDING_PRICING, PENDING_EXEC, PENDING_PRICING_AND_EXEC, CUSTOM_SPEC_PENDING | RFQ kẹt hoặc đi sai người duyệt | Sales, Technical, Pricing, Tổng Giám đốc |
| OQ-05 | Family nào bắt buộc Technical BOM/Pricing review và family nào dùng baseline | Handoff/SLA không rõ | Technical + Pricing |
| OQ-06 | VTP/Sheet 3, lắp đặt, vận chuyển, đóng gói và phụ kiện nào đủ mã/đơn vị/định mức/giá | Thiếu hoặc bịa cost | Technical + Pricing |
| OQ-07 | Nearest standard: thuật toán, giới hạn sai khác, trường hợp không được trả giá tham khảo | Nhầm giá tham khảo với giá chính thức | Technical + Pricing |
| OQ-08 | Draft PDF tải hay chỉ preview; trạng thái export; Form BG logo/12 điều khoản/hiệu lực 30 hay 90 ngày | Phát hành sai tài liệu | Sales, Legal, Tổng Giám đốc |
| OQ-09 | VAT 8%/10%, điều kiện áp dụng và hiệu lực | Sai tổng tiền/tuân thủ | Finance/Tax |
| OQ-10 | Notification read state server-side/đa thiết bị; có cần email/Web Push không | Bỏ sót phê duyệt | IT + Process Owner |
| OQ-11 | DB production, hosting, backup retention, recovery objectives, dữ liệu cá nhân và thời hạn audit | Rủi ro vận hành/pháp lý | IT/Security/Management |
| OQ-12 | Danh sách role/department chính thức (7 hay 8 role) và người/chức danh mapping | Nhầm quyền/người duyệt | HR/Admin + Management |
| OQ-13 | Rounding tiền, làm tròn 5.000, precision so sánh và currency conversion | Lệch benchmark/ngưỡng | Finance + Pricing |
| OQ-14 | Xử lý phần ngoài TDSW trong BOQ dự án | Sai phạm vi báo giá | Sales + Management |
| OQ-15 | Ngưỡng 500 triệu tính trên subtotal trước VAT hay grand total sau VAT; FX/currency nào là cơ sở so sánh | Khác cấp duyệt ở biên ngưỡng | Finance + Pricing + Tổng Giám đốc |

## 16. Lộ trình đề xuất

### Bước 1 — Chốt chính sách và dữ liệu nguồn

- Chủ nghiệp vụ ký OQ-01 đến OQ-08 và OQ-12 đến OQ-14.
- Lập danh mục profile ready/draft theo family, owner và bằng chứng nguồn.
- Chốt state machine, approval precedence, stage ownership, SLA clock và export gate.

### Bước 2 — Khóa tích hợp, bảo mật và vận hành

- Bổ sung integration tests cho RBAC/masking, approval, stage handoff, revision, price override và export API.
- Chạy E2E trên SQLite test copy/DB test riêng; không ghi DB local thật.
- Chốt production DB, secrets, backup/restore, logging, monitoring, deploy pipeline và runbook.

### Bước 3 — UAT và sign-off

- Các nhóm Sales, Technical, Pricing, Tổng Giám đốc và Admin chạy ma trận 137 test cases với dữ liệu UAT được kiểm soát.
- Đối soát benchmark costing theo đúng workbook revision/FX/baseline đã ký.
- So sánh PDF/XLSX với Form BG chính thức và lưu bằng chứng.
- Ghi defect, xử lý blocker và ký nghiệm thu theo role trước khi xác nhận readiness/deploy.

## 17. Thuật ngữ

| Thuật ngữ | Nghĩa |
|---|---|
| RFQ | Hồ sơ/yêu cầu báo giá cho khách hàng |
| Product Costing Profile | Cấu hình sản phẩm, BOM/công thức, nguồn và baseline dùng tính giá |
| Price Bank | Danh mục đơn giá vật tư/SKU |
| Technical Norm | Định mức và thông số kỹ thuật sản xuất |
| Direct Material Cost | Chi phí vật liệu trực tiếp theo cấu hình/profile |
| Base Target Price | Giá chào cơ sở trước Sales Multiplier |
| Baseline Cost/Price | Theo quyết định mới nhất: Direct Material Cost chia Base Target Price |
| Sales Multiplier | Hệ số điều chỉnh giá bán do Sales đề xuất trên từng hạng mục |
| Stage SLA | Thời hạn xử lý của một công đoạn/phòng ban |
| Snapshot/Version | Bản chụp RFQ tại một lần tính hoặc chỉnh sửa |
| Data Masking | Loại bỏ dữ liệu không được phép khỏi response/UI theo role |

## 18. Tài liệu tham chiếu

- **docs/00_PROJECT_BRIEF.md** — bối cảnh và tóm tắt sản phẩm.
- **docs/01_REQUIREMENTS.md** — yêu cầu nghiệp vụ ban đầu.
- **docs/02_BUSINESS_LOGIC.md** — logic nghiệp vụ và costing.
- **docs/03_SYSTEM_ARCHITECTURE.md** — kiến trúc hệ thống.
- **docs/04_DATA_MODEL.md** — mô hình dữ liệu.
- **docs/05_API_AND_INTEGRATIONS.md** — API và tích hợp.
- **docs/06_UI_UX_SPECIFICATION.md** — quy chuẩn giao diện.
- **docs/07_IMPLEMENTATION_PLAN.md** — kế hoạch triển khai.
- **docs/08_TESTING_AND_ACCEPTANCE.md** — kiểm thử và nghiệm thu.
- **docs/09_RISKS_AND_OPEN_QUESTIONS.md** — rủi ro/câu hỏi mở.
- **docs/10_OPENCODE_HANDOFF.md** — handoff dự án.
- **docs/11_REQUIREMENTS_TRACEABILITY.md** — truy vết yêu cầu.
- **docs/12_PRICE_BANK_ADMIN.md** — quản trị Price Bank.
- **docs/12_USER_PROVISIONING_AND_DEPLOYMENT.md** — cấp tài khoản và triển khai.
- **docs/audits/FLOWCHART_ALIGNMENT_AUDIT.md** — audit đối chiếu flowchart gần nhất.
- **docs/audits/APPROVAL_POLICY_AUDIT.md** — audit logic phê duyệt.
- **docs/qa/TDH_MVP_Test_Matrix.xlsx** — ma trận test; phân biệt test được viết với test đã chạy.
- Prisma schema, routes/services, portal pages và costing tests trong **prisma/**, **src/** — bằng chứng triển khai hiện tại.

## 19. Bối cảnh kiến trúc hiện tại

Phần này mô tả codebase hiện có để đội dự án hiểu bối cảnh triển khai; đây không phải yêu cầu bắt buộc phải giữ nguyên kiến trúc khi thiết kế production.

| Lớp | Công nghệ hiện tại | Vai trò |
|---|---|---|
| Frontend | Next.js 14 App Router, React 18, TypeScript, Tailwind CSS, Recharts | Cổng Sales, Kỹ thuật, Báo giá, Tổng Giám đốc và Admin |
| Backend | Node.js 20, Express, TypeScript | REST API, auth, costing orchestration, approval, notification, export |
| ORM/database | Prisma 6, SQLite cho local development hiện tại | Persistence của user, master data, RFQ, BOM, version và status log |
| Authentication | bcrypt password hashing, JWT | Login, role claims và xác thực API; production session/revocation cần hoàn thiện theo security decision |
| Import/export | ExcelJS và PDFKit | Price Bank/profile spreadsheets, Excel costing/quotation và PDF |
| Legacy files | `../tdh-fast-estimation-local-data/legacy/python-prototype/` | Bản lưu cục bộ các tệp Python đời đầu; không phải luồng web hiện hành |

### 19.1 Ranh giới dữ liệu và triển khai

- Workbook giá/BOM và dữ liệu khách hàng thật là tài liệu nội bộ; cần lưu trong kho có phân quyền và không đưa vào Git công khai.
- SQLite phù hợp local/dev hoặc test nhỏ; lựa chọn DB production, migration strategy, backup, restore, connection management và concurrent workload còn phải thiết kế.
- Dịch vụ API chạy riêng với Next.js trong cấu hình hiện tại; môi trường dev cần cả frontend và backend hoặc proxy tương ứng.
- Secret JWT, database credentials và tài khoản/mật khẩu seed phải đến từ secret management/environment, không ghi trong repository.
- API hiện được tổ chức theo nhóm route mục 11.1; schema contract công khai và versioning cần được hoàn thiện trước khi tích hợp hệ thống ngoài.

## 20. Ma trận truy vết yêu cầu đến nguồn và bằng chứng

Ma trận này kết nối yêu cầu BRD với nguồn nghiệp vụ và trạng thái implementation được ghi trong audit gần nhất. “Có bằng chứng” không thay thế UAT, test tích hợp hoặc phê duyệt nghiệp vụ.

| Nhóm BRD | Nguồn nghiệp vụ chính | Thành phần code/schema liên quan | Trạng thái theo audit gần nhất | Bằng chứng còn cần |
|---|---|---|---|---|
| BR-001, BR-017 — Auth và Admin user | docs/01, docs/12_USER_PROVISIONING_AND_DEPLOYMENT | auth routes, users routes, User model, Admin UI | Nền tảng đã triển khai theo tài liệu | Test login/change/reset/import, policy thu hồi JWT và UAT Admin |
| BR-002, BR-007 — RBAC và masking | docs/03, docs/04, docs/05, docs/09 | auth middleware, role guards, technicalDataMask, quotation APIs | Có middleware/mask theo các đợt audit; còn cần integration verification | HTTP tests cho mỗi role; assert response không chứa field tài chính |
| BR-003 đến BR-006 — Sales input và costing | docs/01, docs/02, workbook R1, GLT/CLT, catalog | Sales page, ProductCostingProfile, costingEngine, workbook parser | Flow chuẩn/custom phần lớn có; 71 unit tests theo audit 18/11 | Đối soát toàn bộ profile và test browser trên DB riêng |
| BR-005 — Feasibility/custom spec | Quyết định nghiệp vụ custom-spec, docs/09 | profile matching, guardrail, CUSTOM_SPEC_PENDING flow | Có giá tham khảo theo profile gần nhất và cờ thẩm định theo audit | Chốt nearest-profile distance/limits và test biên theo từng family |
| BR-007 — BOM Technical | BOM Van san trong nha và workbook family | RfqBomItem, Technical Norm, BOM modal/API | Technical review/mask có; độ sâu khác nhau theo family | Xác nhận nguồn BOM cho từng family; không dùng mock; VTP mapping còn thiếu |
| BR-008, BR-009 — Pricing và override | Workbook giá của Chị Mai, docs/12_PRICE_BANK_ADMIN | PriceBank, PriceHistory, TechnicalNorm, financial override, version history | Master/override/version có theo audit | Verify per-RFQ override isolation, publish workflow và variance snapshot |
| BR-010, BR-011 — Approval | docs/01, docs/02, docs/audits/APPROVAL_POLICY_AUDIT.md | approval helper, quotation routes, ApprovalStatus enum | Policy precedence được audit; legacy status còn tồn tại | API integration cho mọi ngưỡng, route/state consistency và sign-off định nghĩa 54% |
| BR-012 — thời hạn công đoạn | docs/02, docs/04, docs/audits/FLOWCHART_ALIGNMENT_AUDIT.md | RfqStatusLog, stage completion/fast-track/override | Stage logs/polling có theo audit | Xác nhận ngưỡng nội bộ; E2E handoff theo role; UI dùng nhắc việc trung tính |
| BR-013 — Notification | docs/05, flowchart, quyết định deep-link | notification route/center, polling, RFQ links | Deep-link/in-app notification có theo code audit | Test role recipients, persistent read-state và cross-device behavior |
| BR-014 — Phân tích/WON-LOST | docs/01, docs/02, flowchart | analytics routes, dashboard Tổng Giám đốc, trạng thái báo giá | Truy vấn KPI và trạng thái có theo audit | Kiểm thử dựa trên DB cho doanh thu/pipeline và phạm vi dữ liệu |
| BR-016 — PDF/XLSX | Form BG KD-QT01-F03, docs/05, docs/08 | PDF/spreadsheet services, quotation export routes | Service/format tests có; UI/API draft gate chưa thống nhất | Visual comparison với bản Form BG được ký và export policy sign-off |

### 20.1 Quy tắc dùng ma trận nghiệm thu

- Với mỗi test case trong **docs/qa/TDH_MVP_Test_Matrix.xlsx**, ghi kết quả thực chạy, build/commit, môi trường, dữ liệu test, người chạy, bằng chứng và defect ID.
- Không đánh dấu PASS chỉ vì có component/API hoặc unit helper; cần chạy đúng kịch bản theo role và điều kiện dữ liệu.
- Chạy E2E trên DB riêng/test fixture. Không chạy suite ghi RFQ, BOM, PriceHistory hoặc audit vào SQLite local dùng thật.
- Test costing phải lưu phiên bản workbook, sheet/option, FX baseline, dimensions, finishing, expected/actual và sai số cho phép.
- Các mục liên quan tới OQ chưa được phê duyệt phải ghi **Blocked / Pending Business Decision**, không đánh dấu Pass/Fail theo giả định.

---

**Trạng thái phê duyệt BRD:** Chưa ký. Sau khi các quyết định mở ở mục 15 được xác nhận, cập nhật phiên bản và dùng tài liệu này làm baseline cho SRS, API contract, test cases và kế hoạch UAT.
