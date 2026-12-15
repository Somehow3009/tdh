# Hướng dẫn sử dụng TDH Fast Estimation

**Phiên bản tài liệu:** 1.0  
**Ngày chạy thử:** 07/12/2026  
**Môi trường:** `https://ai.tranduc.info` — SQL Server `DTHPortal`  
**Phạm vi hình ảnh:** Playwright Chromium trên desktop, khung nhìn 1365 × 900. Đây là ảnh từ trình duyệt kiểm thử Chromium, không phải xác nhận trên mọi phiên bản Google Chrome.

Tài liệu này mô tả thao tác thực tế đã chạy trên hệ thống, kèm dữ liệu nhập, kết quả ứng dụng trả về và ảnh minh chứng. Các RFQ kiểm thử đã tạo được **giữ lại trong DTHPortal** để phục vụ đối chiếu; đây không phải dữ liệu demo đã được dọn.

## 1. Ai sử dụng và ai xác nhận

| Vai trò | Công việc trong hướng dẫn | Người/bộ phận xác nhận khi nghiệm thu |
|---|---|---|
| Sales | Nhập khách hàng, sản phẩm, quy cách, số lượng và hệ số kinh doanh; gửi RFQ; theo dõi duyệt; chỉnh sửa khi bị yêu cầu | Sales tạo RFQ và Giám đốc Điều hành và Kinh doanh |
| Giám đốc Điều hành và Kinh doanh | Xem hàng chờ, duyệt hoặc yêu cầu Sales chỉnh sửa | Người được chỉ định có vai trò `SALES_MANAGER` trên RFQ |
| Tổng Giám đốc | Duyệt ngoại lệ và hợp đồng lớn; yêu cầu Sales chỉnh sửa | Tổng Giám đốc có quyền duyệt |
| IT/QA | Xác nhận môi trường, tài khoản, phân công người duyệt, trạng thái và lưu vết dữ liệu | IT/QA hoặc quản trị hệ thống |

Đăng nhập bằng tài khoản được quản trị viên cấp cho đúng vai trò. Tài liệu không ghi lại mật khẩu, mã xác thực hay token.

## 2. Dữ liệu tham khảo đã dùng khi chạy thử

Các trường chung lấy từ workbook `GhiNhanHeThong (1).xlsx`:

- Khách hàng: **Công ty BĐS SunGroup**; dự án: **Biệt thự trung tâm**; địa điểm: **TP HCM**.
- Nhóm sản phẩm: **Ván sàn trong nhà**; gỗ mặt **Ash (Tần bì)**; cấu trúc **ván 3 lớp**.
- Quy cách: **18 × 115 × 1.200 mm**; cốt/đế: **Ván nền H4**.
- Hoàn thiện: **Sơn + VTP**; VTP chọn: **VTP1 – Khung xương Thông H3 23 × 42 mm, pát/vít mạ kẽm**.
- Thuế GTGT: **8%**. Diện tích thay đổi theo tình huống bên dưới.

Trong workbook, một bước ghi hệ số **0,97** nhưng phần góp ý lại ghi “chiết khấu 6%”. Hai giá trị này không tương ứng: **0,97 là giảm 3%**. Khi chạy thử, tài liệu này giữ nguyên input 0,97 và ghi nhận đúng mức giảm 3% mà ứng dụng hiển thị.

## 3. Đăng nhập và mở trang Sales

1. Mở địa chỉ ứng dụng do công ty cấp và đăng nhập bằng tài khoản Sales.
2. Xác nhận thanh đầu trang hiển thị người dùng và vai trò Sales.
3. Mở trang **Báo giá** để bắt đầu RFQ.

![Màn hình đăng nhập](./user-guide-evidence/01-login.png)

![Đăng nhập thành công](./user-guide-evidence/02-login-result.png)

## 4. Tạo RFQ và xem báo giá nhanh

1. Nhập khách hàng, dự án và địa điểm công trình.
2. Trong **Hạng mục 1**, chọn Ván sàn trong nhà, Ash, ván 3 lớp, cốt/đế H4 và quy cách 18 × 115 × 1.200 mm.
3. Chọn mức hoàn thiện và gói vật tư phụ theo yêu cầu báo giá. Nhập diện tích của đơn.
4. Chọn hệ số kinh doanh. Với **1,00**, đơn kiểm thử được gắn trạng thái `AUTO_APPROVED`.
5. Bấm **Tính giá nhanh** và đối chiếu bảng giá trước khi lưu/gửi.
6. Bấm **Lưu RFQ/Gửi trình duyệt** theo trạng thái hiển thị trên trang. Ghi lại mã RFQ sau khi hệ thống báo lưu thành công.

### Ví dụ đã chạy: hệ số 1,00; diện tích 150 m²

| Chỉ số | Kết quả ứng dụng |
|---|---:|
| Đơn giá chào | 1.750.000 VNĐ/m² |
| Cộng tiền hàng | 262.500.000 VNĐ |
| VAT 8% | 21.000.000 VNĐ |
| Tổng thanh toán | 283.500.000 VNĐ |
| RFQ | `TDSW-2026-D8BB4650` |
| Trạng thái lưu | `AUTO_APPROVED` |

![Dữ liệu nhập vào Sales e-Form](./user-guide-evidence/02-sales-form-input.png)

![Bảng giá nhanh hiển thị trước khi gửi](./user-guide-evidence/03-sales-price-preview.png)

![RFQ sau khi lưu](./user-guide-evidence/04-sales-rfq-created.png)

### Tải PDF

Sau khi RFQ được lưu, dùng nút tải PDF nếu trạng thái cho phép. Đã kiểm chứng trình duyệt nhận được tệp PDF tải xuống. Khung xem PDF nhúng trong trình duyệt kiểm thử không hiển thị nội dung, vì vậy lần chạy này chỉ xác nhận tải tệp thành công; chưa xác nhận trực quan đầy đủ mẫu biểu, watermark hoặc điều khoản trong PDF.

![Khung xem PDF trong trình duyệt kiểm thử](./user-guide-evidence/05-sales-pdf-preview.png)

![Tệp PDF đã được tải xuống](./user-guide-evidence/06-sales-pdf-downloaded.png)

## 5. Luồng duyệt của Giám đốc Điều hành và Kinh doanh — hệ số 0,96

1. Sales nhập cùng cấu hình sản phẩm, diện tích **150 m²**, VAT **8%**, hệ số **0,96**.
2. Kiểm tra bảng giá: mức giảm là **4%** và cấp duyệt dự kiến là Giám đốc Điều hành và Kinh doanh.
3. Lưu/gửi RFQ và ghi lại mã cùng trạng thái.
4. Giám đốc Điều hành và Kinh doanh đăng nhập bằng **đúng tài khoản được phân công cho RFQ**; mở hàng chờ duyệt, mở chi tiết và chọn duyệt hoặc yêu cầu chỉnh sửa.

### Kết quả quan sát

RFQ `TDSW-2026-1D498BBC` được tạo ở trạng thái `PENDING_SALES_MGR`. Đơn giá sau hệ số tương ứng subtotal **252.000.000 VNĐ**, VAT **20.160.000 VNĐ**, tổng **272.160.000 VNĐ**.

Trong lần chạy này, hàng chờ của tài khoản Giám đốc Điều hành và Kinh doanh kiểm thử hiển thị **0 hồ sơ**, trong khi RFQ được giao cho một người duyệt khác cùng vai trò. Vì thế, lần kiểm thử **không xác nhận được thao tác duyệt**. Không thay đổi người được giao và không sửa dữ liệu để ép luồng chạy qua. Khi dùng thật, quản trị viên cần cấp/đăng nhập đúng tài khoản người duyệt đang gán cho RFQ.

![RFQ hệ số 0,96 trước khi gửi](./user-guide-evidence/10-sales-manager-route-preview.png)

![RFQ ở trạng thái chờ Giám đốc Điều hành và Kinh doanh](./user-guide-evidence/11-rfq-pending-sales-manager.png)

![Hàng chờ của tài khoản Giám đốc Điều hành và Kinh doanh kiểm thử không có hồ sơ](./user-guide-evidence/12-sales-manager-queue.png)

## 6. Luồng Tổng Giám đốc duyệt ngoại lệ

### 6.1. Ngoại lệ do hệ số 0,90

1. Sales nhập diện tích **150 m²**, hệ số **0,90** và tính giá.
2. Kiểm tra mức giảm **10%** và cấp duyệt Tổng Giám đốc.
3. Gửi RFQ. Tổng Giám đốc mở dashboard, vào danh sách/hàng chờ RFQ và mở đúng hồ sơ.
4. Chọn **Phê duyệt**, xem nội dung xác nhận và xác nhận thao tác.
5. Kiểm tra trạng thái `APPROVED` và thông báo hoàn tất.
6. Sales mở thông báo của mình để vào đúng RFQ; tải PDF khi trạng thái cho phép.

### Kết quả đã chạy

RFQ `TDSW-2026-012B6F9E`: `PENDING_EXEC` → `APPROVED`. Subtotal **236.250.000 VNĐ**, VAT **18.900.000 VNĐ**, tổng thanh toán **255.150.000 VNĐ**. API duyệt trả HTTP 200; trang hiện thông báo thành công. Thông báo đến Sales đã mở đúng chi tiết RFQ.

![RFQ 0,90 trước khi gửi](./user-guide-evidence/20-sales-executive-route-preview.png)

![RFQ chờ Tổng Giám đốc](./user-guide-evidence/21-rfq-pending-executive.png)

![Danh sách chờ Tổng Giám đốc](./user-guide-evidence/22-executive-queue.png)

![Chi tiết RFQ dành cho Tổng Giám đốc](./user-guide-evidence/24-executive-review-detail.png)

![Xác nhận thao tác phê duyệt](./user-guide-evidence/25-executive-approval-confirmation.png)

![RFQ sau khi Tổng Giám đốc duyệt](./user-guide-evidence/26-executive-approved.png)

![Thông báo đã duyệt trên tài khoản Sales](./user-guide-evidence/27-sales-notifications-after-approval.png)

![Mở chi tiết RFQ từ thông báo](./user-guide-evidence/28-sales-detail-from-notification.png)

![Tệp PDF đã tải sau khi duyệt](./user-guide-evidence/30-sales-approved-pdf-downloaded.png)

### 6.2. Ngoại lệ do giá trị hợp đồng từ 500 triệu VNĐ

1. Sales nhập cấu hình tham khảo, diện tích **300 m²**, đơn giá cơ sở **1.750.000 VNĐ/m²**, hệ số **1,75**.
2. Tổng trước VAT đạt **525.000.000 VNĐ**; VAT 8% là **42.000.000 VNĐ**; tổng thanh toán **567.000.000 VNĐ**.
3. Gửi RFQ và kiểm tra trạng thái `PENDING_EXEC`.
4. Tổng Giám đốc mở hồ sơ, xác nhận giá trị hợp đồng, bấm duyệt và xác nhận hành động.
5. Kiểm tra trạng thái `APPROVED`.

RFQ thực tế: `TDSW-2026-C179D8FA`. Luồng chờ Tổng Giám đốc → duyệt thành công đã chạy; không có lỗi trang được quan sát trong thao tác này.

![Bảng giá RFQ giá trị lớn](./user-guide-evidence/31-sales-over-500m-preview.png)

![RFQ giá trị lớn chờ Tổng Giám đốc](./user-guide-evidence/32-rfq-over-500m-pending-exec.png)

![Chi tiết Tổng Giám đốc của RFQ giá trị lớn](./user-guide-evidence/34-executive-over-500m-detail.png)

![Xác nhận duyệt RFQ giá trị lớn](./user-guide-evidence/35-executive-over-500m-confirm.png)

![RFQ giá trị lớn sau khi duyệt](./user-guide-evidence/36-executive-over-500m-approved.png)

## 7. Tổng Giám đốc yêu cầu chỉnh sửa và Sales gửi lại

1. Sales tạo RFQ có hệ số **0,93** (giảm 7%) để vào luồng Tổng Giám đốc.
2. Tổng Giám đốc mở RFQ, nhập lý do cụ thể vào ô ghi chú, ví dụ **“Chỉ giảm được 6%”**, bấm từ chối/yêu cầu chỉnh sửa và xác nhận.
3. Sales mở Notification Center. Chọn thông báo có đúng mã RFQ và lý do; hệ thống điều hướng đến form sửa của chính RFQ đó.
4. Đọc banner và góp ý của quản lý trước khi thay đổi. Cập nhật hệ số theo thống nhất rồi bấm tính giá để kiểm tra lại tổng tiền và cấp duyệt.
5. Gửi cập nhật. Kiểm tra toast báo đã gửi và trạng thái mới.

### Kết quả đã chạy với hệ số 0,97

RFQ `TDSW-2026-CB134615` được Tổng Giám đốc chuyển sang **Yêu cầu chỉnh sửa**. Sales nhận thông báo có lý do, nhấn vào và mở đúng form đã nạp lại khách hàng, dự án, cấu hình và diện tích **150 m²**. Sales nhập **0,97**; bảng tính hiện giảm **3%**, đơn giá **1.700.000 VNĐ/m²**, subtotal **255.000.000 VNĐ**, VAT **20.400.000 VNĐ**, tổng **275.400.000 VNĐ**. Cập nhật lưu thành phiên bản `v1.1`, trạng thái `PENDING_SALES_MGR`; API trả HTTP 200.

Phần workbook ghi “0,97” đồng thời ghi góp ý “chiết khấu 6%”; ứng dụng tính 0,97 thành giảm 3%, đúng phép tính. Cần chủ dữ liệu thống nhất lại input mong muốn trước khi dùng case này làm tiêu chuẩn nghiệp vụ.

![Tổng Giám đốc mở chi tiết RFQ bị yêu cầu sửa](./user-guide-evidence/42-executive-rejection-detail.png)

![Tổng Giám đốc nhập lý do yêu cầu sửa](./user-guide-evidence/43-executive-rejection-confirmation.png)

![Yêu cầu chỉnh sửa đã gửi](./user-guide-evidence/44-executive-rejection-sent.png)

![Thông báo yêu cầu chỉnh sửa cho Sales](./user-guide-evidence/46-sales-revision-notification.png)

![Form sửa mở từ thông báo, có góp ý quản lý và dữ liệu RFQ](./user-guide-evidence/47-sales-revision-form-opened-from-notification.png)

![RFQ đã được nạp để chỉnh sửa](./user-guide-evidence/48-sales-revision-loaded.png)

![Kết quả tính lại hệ số 0,97](./user-guide-evidence/49-sales-revision-097-preview.png)

## 8. Những điểm cần xử lý trước khi coi là nghiệm thu hoàn chỉnh

Các mục sau được xác nhận khi chạy thử; đây không phải suy đoán:

| Mức độ | Phát hiện | Tác động / xử lý đề nghị |
|---|---|---|
| Cao | Sau gửi lại RFQ 0,97, phần tóm tắt Sales hiển thị đơn vị **LOT**, số lượng **150 LOT** và giảm giá **1.125.000.000 VNĐ**. Trong hộp tính giá ngay trước đó, số liệu là **150 m²**, giảm 3%; DB có `areaSqm=0` ở cột cấp RFQ trong khi snapshot item chứa diện tích. | Không dùng số giảm giá/số lượng ở phần tóm tắt sau gửi làm số liệu xác nhận với khách. Cần sửa mapping đơn vị và công thức/tổng hợp số tiền giảm; kiểm tra lưu diện tích tại cấp RFQ và item snapshot. Ảnh: [sau gửi lại](./user-guide-evidence/50-sales-revision-submitted.png). |
| Cao | Chọn VTP1 cùng mức “Sơn + VTP”, nhưng một mô tả tóm tắt trên kết quả tính vẫn báo vật tư phụ chưa cấu hình. | Chưa thể khẳng định đơn giá đã bao gồm VTP1. Pricing cần đối chiếu chi tiết cost breakdown/profile trước khi phát hành báo giá chính thức. |
| Trung bình | Tài khoản Giám đốc Điều hành và Kinh doanh kiểm thử không thấy RFQ 0,96 trong hàng chờ vì không phải người được giao RFQ. | Xác nhận cơ chế gán đúng người duyệt và thực hiện lại bằng tài khoản được phân công. Không nên chỉ nghiệm thu bằng vai trò chung. |
| Trung bình | Tệp PDF tải được, nhưng nội dung PDF không hiển thị trong khung xem của Chromium kiểm thử. | Mở tệp đã tải trong trình đọc PDF và xác nhận mẫu KD-QT01-F03, số liệu, watermark, điều khoản và chữ ký trước khi nghiệm thu mẫu in. |
| Trung bình | `GhiNhanHeThong` ghép hệ số 0,97 với góp ý “chiết khấu 6%”. | Chủ nghiệp vụ cần xác nhận đầu vào đúng là 0,94 nếu muốn giảm 6%, hoặc sửa ghi chú nếu muốn 0,97/giảm 3%. |

Ảnh ghi nhận sai lệch phần tóm tắt sau gửi:

![Tóm tắt sau gửi hiển thị sai đơn vị và số tiền giảm](./user-guide-evidence/50-sales-revision-submitted.png)

## 9. Bảng kết quả chạy thử

| Luồng | RFQ | Kết quả kiểm tra |
|---|---|---|
| Sales tạo RFQ hệ số 1,00 | `TDSW-2026-D8BB4650` | Tạo thành công, `AUTO_APPROVED`; giá và VAT khớp phép tính hiển thị; PDF tải được, nội dung PDF chưa được kiểm tra trực quan. |
| Sales tạo RFQ hệ số 0,96 | `TDSW-2026-1D498BBC` | Định tuyến `PENDING_SALES_MGR`; thao tác duyệt chưa kiểm tra được do lệch tài khoản được giao. |
| Tổng Giám đốc duyệt chiết khấu 10% | `TDSW-2026-012B6F9E` | `PENDING_EXEC` → `APPROVED`; xác nhận, thông báo cho Sales, deep link và tải PDF đều chạy. |
| Tổng Giám đốc duyệt hợp đồng trên 500 triệu | `TDSW-2026-C179D8FA` | Tổng 567 triệu gồm VAT; `PENDING_EXEC` → `APPROVED`. |
| Tổng Giám đốc yêu cầu sửa, Sales gửi lại 0,97 | `TDSW-2026-CB134615` | Từ chối/yêu cầu sửa, notification/deep link và gửi bản `v1.1` thành công; có lỗi số lượng/đơn vị/giảm giá trong tóm tắt sau gửi. Duyệt tiếp bởi Giám đốc Điều hành và Kinh doanh chưa xác nhận do sai người được giao. |

## 10. Xác nhận trước khi triển khai sử dụng

- [ ] Sales xác nhận lựa chọn Ash / 3 lớp / H4 / quy cách 18 × 115 × 1.200 mm và diện tích đại diện cho đơn hàng.
- [ ] Pricing xác nhận giá gỗ, sơn, keo và việc VTP1 có được cộng vào giá hay chưa.
- [ ] Giám đốc Điều hành và Kinh doanh xác nhận tài khoản được phân công thực sự nhận RFQ và có thể duyệt/yêu cầu sửa.
- [ ] Tổng Giám đốc xác nhận hai luồng ngoại lệ: hệ số dưới 0,95 và hợp đồng từ 500 triệu.
- [ ] IT/QA xử lý sai lệch diện tích/đơn vị/số tiền giảm trên tóm tắt sau khi sửa RFQ.
- [ ] Sales/Pricing mở PDF đã tải và ký xác nhận nội dung biểu mẫu chính thức.
- [ ] Chủ nghiệp vụ thống nhất lại case 0,97 và “chiết khấu 6%” trong workbook.

**Giới hạn nghiệm thu:** Đây là hướng dẫn dựa trên các luồng đã thao tác trực tiếp bằng Playwright Chromium trên desktop. Kết quả không xác nhận kiểm thử mọi vai trò/tài khoản, trình duyệt, kích thước màn hình, nội dung PDF bên trong, hay tính đúng của các định mức vật tư chưa được Pricing đối chiếu.
