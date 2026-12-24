# Kịch bản UAT — TDH ShieldWood sau demo

## 1. Mục đích và phạm vi

Hướng dẫn Sales, Sales Manager và Executive tự kiểm thử đủ 23 yêu cầu trong `TDH_ShieldWood_Yeu_cau_sau_demo_20261221.xlsx` trên môi trường UAT.

**Tất cả 23 yêu cầu hiện có trạng thái UAT là “Chưa kiểm thử”**, bao gồm cả BG-03. Trạng thái “Đạt” trong workbook và việc tìm thấy code hoặc test tự động không thay thế cho việc người dùng chạy luồng thật, đối chiếu kết quả và lưu bằng chứng. Chỉ đổi trạng thái sau khi hoàn thành kịch bản tương ứng.

> Dùng môi trường UAT và dữ liệu khách hàng giả lập. Không dùng báo giá khách hàng thật để thử gửi email, duyệt hoặc cập nhật trạng thái.

**BG-07 đang có xung đột yêu cầu cần chủ nghiệp vụ xác nhận trước khi chấm Đạt.** Workbook ghi tạm ứng dưới 40% và chưa chốt cấp duyệt; quy tắc hiện hành trong tài liệu/ứng dụng là dưới 50% và yêu cầu Sales Manager duyệt. Kịch bản sẽ thử đủ các điểm quanh cả hai ngưỡng, ghi nhận hành vi thực tế, nhưng không tự chọn một quy tắc làm chuẩn.

## 2. Danh sách tiêu chí và trạng thái UAT ban đầu

| Mã | Trạng thái trong workbook (tham khảo) | Cần kiểm chứng | Kịch bản | Trạng thái UAT ban đầu |
|---|---|---|---|---|
| BG-01 | Đang triển khai | Hệ số kinh doanh riêng từng hạng mục; hệ số giảm và tăng đều tính đúng. | UAT-01 | **Chưa kiểm thử** |
| BG-02 | Đang triển khai | Ghi chú chung và ghi chú từng hạng mục lưu, hiển thị đúng trên màn hình và file xuất. | UAT-01 | **Chưa kiểm thử** |
| BG-03 | Đạt | Hệ số từng mục tính trước; hệ số tổng đơn tính sau. Đối chiếu số tiền thực tế, không dựa vào trạng thái workbook. | UAT-01 | **Chưa kiểm thử** |
| BG-04 | Đang triển khai | VAT mặc định 8%; đổi 0% và 10% thì VAT và tổng thanh toán thay đổi đúng. | UAT-01 | **Chưa kiểm thử** |
| BG-05 | Đang triển khai | Sales Manager xem lý do, chỉnh đúng hệ số được phép; tiền tính lại và lịch sử lưu đúng. | UAT-04 | **Chưa kiểm thử** |
| BG-06 | Đang triển khai | Ca trùng và không trùng cho kết quả cảnh báo, báo giá đối chiếu và tỷ lệ khớp chính xác. | UAT-05 | **Chưa kiểm thử** |
| BG-07 | Đang triển khai; workbook ghi dưới 40%, cấp duyệt chưa chốt | Kiểm tra 39.99%, 40.00%, 40.01%, 49.99%, 50.00%, 50.01%; chấm Đạt sau khi nghiệp vụ chốt ngưỡng và cấp duyệt. | UAT-03 | **Chưa kiểm thử / Chờ xác nhận** |
| BG-08 | Đang triển khai | So sánh PDF với mẫu: nội dung/cột, ảnh, logo, hướng giấy, header, footer, website và số trang. | UAT-01 | **Chưa kiểm thử** |
| BG-09 | Đang triển khai | Xuất, mở và đối chiếu Excel: dữ liệu, số liệu, ghi chú, điều khoản và ảnh từng dòng. | UAT-01 | **Chưa kiểm thử** |
| BG-10 | Chưa xác nhận | Mặc định VND; kiểm tra tùy chọn thị trường Mỹ, Canada, Úc và xuất báo giá USD theo mẫu được cung cấp. | UAT-11 | **Chưa kiểm thử** |
| BG-11 | Chưa xác nhận | Logo TDH và TD ShieldWood hiển thị đúng trong PDF; kiểm tra logo trong Excel theo yêu cầu. | UAT-01 | **Chưa kiểm thử** |
| BG-12 | Chưa xác nhận | Tạo, lưu, chọn và xuất nội dung điều khoản vận chuyển. | UAT-02 | **Chưa kiểm thử** |
| BG-13 | Chưa xác nhận | Tạo, lưu, chọn và xuất nội dung tiến độ thực hiện/giao hàng. | UAT-02 | **Chưa kiểm thử** |
| BG-14 | Chưa xác nhận | Xác nhận phương thức thanh toán có lựa chọn/mặc định chuyển khoản hay chỉ nhập nội dung. | UAT-02 | **Chưa kiểm thử** |
| BG-15 | Chưa xác nhận | Chỉnh tỷ lệ tạm ứng trên từng báo giá; kiểm tra các đợt và tổng tỷ lệ thanh toán. | UAT-02 | **Chưa kiểm thử** |
| BG-16 | Chưa xác nhận | Kiểm tra hiệu lực mặc định 30 ngày, khả năng điều chỉnh và ngày hết hạn hiển thị/xuất file. | UAT-02 | **Chưa kiểm thử** |
| BG-17 | Chưa xác nhận | Chọn/nhập điều khoản bảo lãnh tạm ứng; kiểm tra nội dung được lưu và xuất đúng. | UAT-02 | **Chưa kiểm thử** |
| BG-18 | Đang triển khai | Cài và sử dụng PWA trên điện thoại; kiểm tra bố cục và thao tác ở nhiều kích thước. | UAT-08 | **Chưa kiểm thử** |
| BG-19 | Đang triển khai | Kích hoạt sự kiện; xác nhận email tức thì, đúng người nhận/người gửi và không gửi trùng. | UAT-09 | **Chưa kiểm thử** |
| BG-20 | Đang triển khai | Sales ghi nhận đánh giá/ghi chú sau duyệt; nếu không tìm thấy chức năng thì ghi nhận không đạt. | UAT-10 | **Chưa kiểm thử** |
| BG-21 | Đang triển khai | Sales chỉ xem dữ liệu của mình; Manager/Executive xem đúng phạm vi và quyền. | UAT-06 | **Chưa kiểm thử** |
| BG-22 | Đang triển khai | Cập nhật Trúng/Chờ/Rớt và ghi chú; trạng thái hiển thị, lưu và khóa sửa đúng. | UAT-07 | **Chưa kiểm thử** |
| BG-23 | Chưa xác nhận | Tạo và nhận báo cáo tháng/quý tự động theo chỉ tiêu, định dạng, người nhận đã chốt. | UAT-10 | **Chưa kiểm thử** |

## 3. Chuẩn bị trước khi chạy

- Có môi trường UAT đã kết nối dữ liệu giá và hồ sơ sản phẩm thử nghiệm.
- Chuẩn bị tài khoản riêng cho Sales A, Sales B, Sales Manager và Executive; không dùng chung phiên đăng nhập.
- Chuẩn bị tên khách hàng giả lập có tiền tố `UAT-` để nhận diện và tìm lại báo giá.
- Chuẩn bị hai hạng mục khác mã sản phẩm, có mã trùng chính xác với cột mã trong file `docs/qa/2026_Bang quy cách TD SHIELDWOOD.xlsx`.
- Trong workbook quy cách có ảnh gắn với mã, ví dụ `INT_01` và `OUT_01.1`. Chỉ dùng các mã này nếu chúng có trong danh mục được phép tạo báo giá ở môi trường UAT; nếu không, chọn mã đang có trong danh mục và đối chiếu đúng mã nguồn.
- Không chụp mật khẩu, token, dữ liệu khách hàng thật hoặc thông tin SMTP vào ảnh bằng chứng.
- Ghi lại mã báo giá UAT ở từng kịch bản để người duyệt có thể mở đúng hồ sơ.
- Với BG-06, người phụ trách nghiệp vụ phải xác nhận cách tính tỷ lệ trùng trước khi chấm Đạt; workbook nêu mức 80% nhưng chưa chỉ rõ mẫu số và cách so khớp fuzzy.
- Với BG-07, chủ nghiệp vụ phải xác nhận bằng văn bản ngưỡng 40% hay 50% và cấp duyệt cần thiết. Hành vi ứng dụng hiện tại không tự quyết định yêu cầu nào được ưu tiên.
- Với BG-10, chuẩn bị tỷ giá UAT đã được Finance xác nhận và mapping thị trường/tiền tệ cần kiểm tra; không tự chọn tỷ giá để kết luận đúng sai.
- Với BG-11, chuẩn bị logo TD ShieldWood được duyệt để đối chiếu; không lấy trạng thái có asset trong source làm bằng chứng logo đã được nghiệp vụ duyệt.
- Với BG-12–BG-17, chuẩn bị nội dung điều khoản và quyết định nghiệp vụ còn thiếu (đặc biệt phương thức chuyển khoản và bảo lãnh tạm ứng); ghi **Bị chặn** nếu chưa có xác nhận.
- Với BG-19, cấu hình SMTP chỉ trong secret/environment của máy chủ UAT. Địa chỉ nhận trong bản hiện tại đang cố định trong code; xác nhận người nhận UAT an toàn trước khi kích hoạt sự kiện. Không gửi email thử đến người nhận thật nếu chưa được cho phép.
- Với BG-23, cần có chỉ tiêu, mẫu báo cáo, lịch chạy và người nhận đã được duyệt; nếu chưa chốt, ghi **Bị chặn - cần xác nhận nghiệp vụ**, không ghi Đạt.

## 4. Kịch bản kiểm thử

### UAT-01 — Tính giá hạng mục, tổng đơn, VAT, ghi chú và xuất file

**Áp dụng:** BG-01, BG-02, BG-03, BG-04, BG-08, BG-09, BG-11

1. Đăng nhập bằng Sales A và mở tạo báo giá.
2. Nhập khách hàng `UAT-SW-<ngày>-01`, thêm hai hạng mục có mã sản phẩm khác nhau.
   - Khi ghi chú còn trống, xác nhận ghi chú chung, ghi chú khách từng hạng mục và ghi chú nội bộ đều thu gọn; mở từng mục, nhập nội dung và thu gọn lại. Xác nhận nội dung không mất sau khi đóng.
   - Lưu báo giá, mở chỉnh sửa; xác nhận các ghi chú đã lưu mở lại đúng nội dung. Với hạng mục thêm, mở sửa hạng mục và kiểm tra tương tự.
   - Mở bản xem trước/chi tiết; ghi chú dài phải bắt đầu thu gọn và chỉ bung nội dung khi chọn xem. Ghi chú nội bộ không được xuất ra PDF/Excel khách hàng.
3. Tính giá với hệ số tất cả hạng mục và hệ số tổng đơn `1.00`; ghi lại giá gốc hệ thống của mỗi hạng mục, số lượng và tổng trước VAT.
4. Đặt hệ số mục thứ nhất `0.90`, mục thứ hai `1.10`. Xác nhận giá từng dòng lần lượt giảm 10% và tăng 10% so với giá gốc; chụp màn hình bảng xem trước.
5. **Kiểm thử BG-03:** trước tiên để hệ số tổng đơn `1.00` và ghi lại tổng sau hệ số từng mục; sau đó đổi riêng hệ số tổng đơn thành `0.95`. Xác nhận tổng trước VAT mới bằng tổng sau hệ số từng mục × `0.95`, không áp dụng nhầm hệ số tổng đơn trước hệ số từng mục hoặc áp dụng hai lần.
6. Đặt VAT `8%` và đối chiếu theo thứ tự:
   - Thành tiền từng mục = đơn giá sau hệ số mục × số lượng.
   - Tiền hàng sau hệ số mục = tổng thành tiền các mục.
   - Tổng đơn trước VAT = tiền hàng sau hệ số mục × `0.95`.
   - VAT = tổng đơn trước VAT × `8%`.
   - Tổng thanh toán = tổng đơn trước VAT + VAT.
7. Đổi VAT lần lượt sang `0%` và `10%`; xác nhận chỉ phần VAT và tổng thanh toán thay đổi.
8. Lưu báo giá, mở PDF và tải Excel.
9. Trong cả hai file, kiểm tra mã, kích thước, đơn vị, số lượng, giá chào, tổng tiền và ghi chú. Đối chiếu từng ảnh với đúng mã trong workbook quy cách; không chấp nhận ảnh của mã khác hoặc ảnh đoán theo tên.
10. Đối chiếu PDF với file `docs/qa/BAANG BAO GIA.pdf`, gồm các cột được chọn, ảnh, logo TDH/TD ShieldWood, hướng giấy A4 dọc theo mẫu, header, website `www.tranduchomes.com` ở footer và số trang góc dưới bên phải. Nếu khác mẫu thì ghi Không đạt, trừ khi có chấp thuận sai khác bằng văn bản.
11. Mở Excel bằng Microsoft Excel hoặc LibreOffice; xác nhận file mở được, ảnh hiện đúng dòng, các số liệu và ghi chú đúng.

**Đạt khi:** số tiền tính đúng theo thứ tự; ảnh đúng mã ở từng dòng; file mở được; không có giá vốn, biên lợi nhuận hoặc ghi chú nội bộ trong file khách hàng.

### UAT-02 — Điều khoản thương mại và tỷ lệ thanh toán

**Áp dụng:** BG-12 đến BG-17

1. Mở **Điều khoản thương mại** bằng Sales A, tạo mẫu `UAT-Điều khoản-01`.
2. Nhập nội dung vận chuyển, tiến độ, phương thức/điều kiện thanh toán, hiệu lực và bảo lãnh tạm ứng; lưu mẫu.
3. Tạo báo giá mới, chọn mẫu vừa tạo. Xác nhận nội dung được dùng trong báo giá và xuất hiện đúng trong PDF/Excel.
4. Xác nhận tỷ lệ thanh toán được chỉnh trên chính báo giá, mặc định `50% / 50%`; đổi tạm ứng sang `55%` và kiểm tra phần còn lại thành `45%`.
5. Thử sửa tỷ lệ của báo giá khác; xác nhận không làm thay đổi tỷ lệ của báo giá trước hoặc nội dung mẫu.
6. Kiểm tra có hay không tùy chọn phương thức thanh toán riêng và mặc định chuyển khoản. Nếu không có, ghi BG-14 là chưa đạt theo yêu cầu này; hiện chỉ có nội dung phương thức/điều kiện dạng văn bản.

**Đạt khi:** mẫu chỉ tái sử dụng nội dung điều khoản; tỷ lệ thanh toán vẫn thuộc từng báo giá và luôn có hai đợt theo phạm vi hiện tại.

### UAT-03 — Ngưỡng và tuyến duyệt tạm ứng (chờ chốt BG-07)

**Áp dụng:** BG-07

1. Trước khi chấm, lấy quyết định bằng văn bản của chủ nghiệp vụ về ngưỡng (dưới 40% hay dưới 50%) và cấp duyệt. Nếu chưa có quyết định, tiếp tục các bước để thu thập hành vi nhưng đánh dấu **Bị chặn**, không đánh dấu Đạt/Không đạt theo một ngưỡng tự chọn.
2. Tạo sáu báo giá UAT với cùng dữ liệu, không có giảm giá hay điều kiện duyệt khác; đặt tạm ứng lần lượt `39.99%`, `40.00%`, `40.01%`, `49.99%`, `50.00%`, `50.01%`.
3. Với mỗi tỷ lệ, thử gửi khi để trống lý do. Ghi riêng việc form cho gửi hay chặn và thông báo hiển thị; không tự xem yêu cầu lý do là bằng chứng ngưỡng duyệt đúng nếu workbook chưa nêu rõ yêu cầu này.
4. Nhập lý do nếu form yêu cầu rồi gửi. Ghi trạng thái, tuyến duyệt và người nhận thông báo cho từng tỷ lệ; không tạo thêm điều kiện Cost/Price, hệ số hoặc tổng tiền để tránh lẫn nguyên nhân.
5. Đăng nhập vai trò người duyệt được xác nhận, mở từng báo giá và kiểm tra tỷ lệ tạm ứng/lý do được hiển thị chính xác.
6. Chạy riêng một báo giá có điều kiện Executive đã biết; xác nhận thứ tự ưu tiên tuyến duyệt theo quyết định nghiệp vụ và ghi rõ lý do.

**Đạt khi:** kết quả tại cả sáu điểm đúng với quyết định ngưỡng/cấp duyệt đã ký xác nhận; các điểm đúng bằng ngưỡng (`40.00%` hoặc `50.00%`) không bị xử lý như “dưới ngưỡng”. Nếu chưa chốt quy tắc thì trạng thái là **Bị chặn**.

### UAT-04 — Sales Manager xem và điều chỉnh hệ số

**Áp dụng:** BG-05

1. Sales A tạo báo giá nhiều hạng mục có ít nhất một hệ số khác `1.00` và ghi lý do điều chỉnh.
2. Đăng nhập Sales Manager, mở báo giá trong danh sách chờ duyệt.
3. Xác nhận phần đầu nêu khách hàng, số lượng, tổng giá trị, trạng thái và lý do cần duyệt; sau đó mới đến chi tiết từng mục.
4. Kiểm tra dữ liệu Sales nhập, giá gốc do hệ thống tính, hệ số và chênh lệch; xác nhận mục nào sửa được và mục nào chỉ xem.
5. Sửa hệ số một hạng mục và hệ số tổng đơn, nhập lý do nếu được yêu cầu, rồi duyệt.
6. Đăng nhập Sales Staff và kiểm tra phiên bản/lịch sử thay đổi; xác nhận tổng tiền được tính lại và có thể chuyển cấp duyệt cao hơn nếu chạm điều kiện.

**Đạt khi:** quyền sửa chỉ có ở Sales Manager trong đúng luồng; phép tính và lịch sử thể hiện chính xác; Sales Staff không thể sửa thay Manager.

### UAT-05 — Cảnh báo báo giá trùng

**Áp dụng:** BG-06

1. Trước khi chạy, xác nhận với người phụ trách nghiệp vụ cách tính tỷ lệ trùng (mẫu số, xử lý số lượng và so khớp fuzzy). Nếu chưa thống nhất, chạy để thu thập kết quả nhưng không kết luận Đạt.
2. Sales A tạo báo giá cho khách hàng UAT với năm hạng mục phân biệt.
3. Sales B tạo báo giá cùng khách hàng với bốn trong năm hạng mục tương đồng theo cách tính đã chốt (ca dương tính 80%); tạo thêm ca âm tính chỉ có ba trong năm hạng mục tương đồng (60%).
4. Đăng nhập Sales Manager; mở thông báo và chi tiết các báo giá đối chiếu.
5. Xác nhận cảnh báo ca dương tính nêu đúng mã báo giá gốc, độ tương đồng khách hàng và tỷ lệ hạng mục khớp; mở được báo giá gốc.
6. Xác nhận ca âm tính không tạo cảnh báo trùng sai; cảnh báo không tự thay đổi trạng thái duyệt. Tạo thêm ca đối chiếu với báo giá cùng khách đã chốt `WIN` hoặc `LOST`; xác nhận báo giá đã chốt không được dùng làm ứng viên trùng.
7. Với báo giá trùng ở trạng thái `AUTO_APPROVED` và chưa chốt WIN/LOST, dùng Sales Manager chọn **Gửi nhắc người tạo**. Xác nhận hộp thoại ghi rõ chỉ gửi in-app; người tạo thấy một thông báo, mở được chi tiết, và trạng thái duyệt/trạng thái thương mại không đổi. Thử bấm lại; xác nhận không tạo thông báo thứ hai.

**Đạt khi:** ca 80% có cảnh báo, ca 60% không cảnh báo theo công thức đã duyệt; phần trăm và báo giá đối chiếu chính xác, cảnh báo không tự duyệt/chuyển tuyến. Lưu lại công thức đã thống nhất cùng kết quả.

### UAT-06 — Phân quyền dữ liệu Sales

**Áp dụng:** BG-21

1. Sales A tạo một báo giá UAT; Sales B tạo một báo giá khác.
2. Sales A mở lịch sử và tìm mã của Sales B. Thử mở liên kết trực tiếp nếu có; không được xem dữ liệu của Sales B.
3. Sales Manager mở danh sách Sales; xác nhận xem được cả hai hồ sơ thuộc phạm vi phòng Sales.
4. Kiểm tra quyền xem chi tiết và duyệt theo phân công; thử mở endpoint báo giá không thuộc phạm vi bằng tài khoản không đủ quyền.
5. Trong phản hồi API của Sales Staff và Sales Manager, xác nhận không có trường giá vốn, chi phí nhà máy hoặc biên lợi nhuận từng báo giá.

**Đạt khi:** quyền được chặn ở API, không chỉ ẩn nút trên giao diện; dữ liệu tài chính nội bộ không lộ cho Sales.

### UAT-07 — Trạng thái kết quả báo giá

**Áp dụng:** BG-22

1. Dùng ba báo giá đã duyệt khác nhau, cập nhật kết quả **Chờ**, **Trúng** và **Rớt**; xác nhận mỗi kết quả có chỗ nhập ghi chú, lưu lại và hiển thị đúng trên lịch sử.
2. Với trạng thái **Rớt**, thử bỏ trống lý do/ghi chú nếu hệ thống yêu cầu; xác nhận kiểm tra bắt buộc hoạt động.
3. Thử sửa kết quả đã lưu theo vai trò Sales, Sales Manager và Executive; ghi nhận đúng quyền, lịch sử và khả năng cập nhật.

**Đạt khi:** ba kết quả Trúng/Chờ/Rớt và ghi chú được lưu, hiển thị và cập nhật đúng theo quyền. Trạng thái kết quả phải phân biệt rõ với trạng thái phê duyệt.

### UAT-08 — Cài đặt và dùng trên điện thoại

**Áp dụng:** BG-18

1. Mở ứng dụng UAT bằng Chrome trên điện thoại Android; kiểm tra đề nghị/cơ chế cài ứng dụng và cài lên màn hình chính.
2. Mở ứng dụng từ biểu tượng; đăng nhập và thử xem danh sách, tạo/xem báo giá, mở chi tiết duyệt theo tài khoản tương ứng.
3. Kiểm tra ở chiều dọc và ngang: không bị tràn ngang toàn trang, nút thao tác không bị che, bảng chỉ cuộn trong vùng bảng khi cần.
4. Kiểm tra trên iPhone/Safari nếu thuộc phạm vi thiết bị sử dụng; ghi nhận khác biệt cài PWA.
5. Sau khi đăng nhập, kiểm tra offline không hiển thị dữ liệu đã cache và không cho tạo báo giá ngoại tuyến.

**Đạt khi:** cài/mở được theo nền tảng được hỗ trợ, giao diện thao tác được ở kích thước điện thoại; không cache API hoặc dữ liệu đăng nhập.

### UAT-09 — Email thông báo Sales Manager

**Áp dụng:** BG-19

1. Chỉ chạy trên UAT sau khi IT đặt `SMTP_HOST=smtp.office365.com`, `SMTP_PORT=587`, `SMTP_USER` và `SMTP_PASS` trong secret của máy chủ. `SMTP_HOST` chỉ nhận hostname, không thêm `https://`; port 587 phải dùng STARTTLS. Không chép mật khẩu vào tài liệu, log hoặc ảnh; nếu thông tin đăng nhập đã được chia sẻ qua chat thì dùng credential mới đã được đổi.
2. Xác nhận người nhận UAT an toàn trước khi tạo sự kiện. Phiên bản hiện tại dùng địa chỉ người nhận cố định trong code; nếu địa chỉ đó là hộp thư thật và chưa có chấp thuận gửi thử, đánh dấu **Bị chặn** và không kích hoạt.
3. Dùng một hộp thư Sales Manager UAT đã được phê duyệt. Đóng/đăng xuất mọi phiên Sales Manager để phân biệt email gửi bởi worker với thao tác người dùng. Xác nhận log khởi động ghi SMTP verify thành công; ghi giờ máy chủ và giờ hộp thư đồng bộ.
4. Tạo một sự kiện thông báo duyệt UAT, ghi mã báo giá và thời điểm phát sinh. Không mở feed; chờ tối đa 30 giây để worker quét (chu kỳ 15 giây) và kiểm tra notification cùng outbox được tạo, sau đó email đến đúng hộp thư.
5. Mở feed đúng một lần; xác nhận notification in-app đã được tạo trước đó và vẫn xuất hiện. Kiểm tra người gửi khớp `SMTP_USER`, người nhận đã duyệt, subject/message đúng mã báo giá và không chứa dữ liệu nhạy cảm.
6. Refresh feed nhiều lần; xác nhận không tạo thêm notification/email cùng event. Ghi riêng số notification và số email nhận.
7. Lặp lại với cảnh báo báo giá trùng; xác nhận email được gửi độc lập với lần mở feed, đúng mã báo giá đối chiếu và người nhận.
8. Mở email trên Outlook và một client khác nếu có; xác nhận logo công ty hiển thị inline. Nếu ảnh không hiện, kiểm tra MIME source có attachment `company.png` mã hóa base64, `Content-ID` khớp `cid` trong HTML và alt text; không chụp/lưu mật khẩu.
9. Gây lỗi SMTP có kiểm soát trong UAT; ghi nhận mã lỗi và trạng thái `RETRY`, xác nhận có lịch thử lại, thông báo in-app không mất và luồng báo giá vẫn chạy. Khôi phục SMTP; xác nhận lần retry chuyển trạng thái sang `SENT`. Không kết luận thư đã vào Inbox chỉ dựa trên SMTP acceptance.

**Đạt khi:** thông báo log-derived được tạo bởi worker dù Manager không mở feed, outbox được tạo bền vững cùng thông báo, email được gửi không phụ thuộc feed, SMTP lỗi được retry, sender/người nhận/nội dung/logo đúng và không có sự kiện bị bỏ âm thầm. SMTP chỉ xác nhận tiếp nhận, không bảo đảm Inbox; ghi nhận khả năng gửi lặp nếu tiến trình dừng sau khi SMTP chấp nhận nhưng trước khi lưu trạng thái. Nếu chưa có SMTP secret/recipient UAT an toàn thì là **Bị chặn**, không được đánh dấu Đạt bằng unit test.

### UAT-10 — Đánh giá sau duyệt và báo cáo tự động

**Áp dụng:** BG-20, BG-23

1. Mở báo giá đã duyệt bằng Sales Staff; tìm và thực hiện thao tác ghi đánh giá/ghi chú sau duyệt. Xác nhận lưu được, xem lại được và đúng quyền.
2. Nếu không tìm thấy thao tác sau duyệt, chụp các màn hình liên quan và ghi **Không đạt/không tìm thấy chức năng**; không thay bằng ghi chú khách hàng/nội bộ.
3. Trước khi kiểm tra tự động, xác nhận bộ chỉ tiêu, mẫu/định dạng, lịch tháng/quý và người nhận đã được phê duyệt.
4. Cấu hình hoặc yêu cầu chạy thử một kỳ tháng và một kỳ quý; kiểm tra hệ thống tự tạo đúng kỳ, số liệu khớp nguồn, đúng định dạng và tự gửi/xuất tới đúng người nhận.
5. Nếu chỉ có dashboard hoặc phải bấm xuất/gửi thủ công, ghi **Không đạt tiêu chí tự động**. Nếu các thông số nghiệp vụ ở bước 3 chưa chốt, ghi **Bị chặn**, không ghi Đạt.

**Đạt khi:** Sales lưu và xem lại được đánh giá sau duyệt; báo cáo tháng/quý tự chạy, đúng số liệu/định dạng/người nhận đã phê duyệt.

### UAT-11 — Thị trường nước ngoài và tiền tệ báo giá

**Áp dụng:** BG-10

1. Tạo báo giá khách hàng trong nước mới; xác nhận tiền tệ mặc định là VND và người dùng không bị buộc phải chọn thị trường nước ngoài.
2. Bật tùy chọn khách hàng/thị trường nước ngoài; kiểm tra có thể chọn Mỹ, Canada và Úc, sau đó ghi lại tiền tệ hiển thị cho từng thị trường. Đối chiếu mapping với quy tắc đã được nghiệp vụ xác nhận; không tự giả định mapping nếu chưa chốt.
3. Với thị trường Mỹ và tiền tệ USD, tạo báo giá UAT có ít nhất hai hạng mục. Dùng tỷ giá thử nghiệm đã được Finance xác nhận; so sánh giá từng dòng, tổng, VAT, phí vận chuyển (nếu có) và tỷ giá giữa màn hình, PDF và Excel.
4. Đối chiếu bố cục PDF USD với mẫu USD TDSW đã được cung cấp. Nếu chỉ có mẫu VND hoặc sản phẩm khác, ghi nhận chưa đạt yêu cầu mẫu USD riêng.
5. Tạo báo giá mới sau đó; xác nhận lựa chọn thị trường/tiền tệ của báo giá nước ngoài không làm thay đổi mặc định VND hoặc dữ liệu báo giá khác.

**Đạt khi:** báo giá mới mặc định VND; chọn thị trường nước ngoài là tùy chọn; các thị trường và tiền tệ đúng mapping đã duyệt; giá/tỷ giá nhất quán trên giao diện, PDF và Excel; mẫu PDF USD đúng mẫu TDSW được duyệt.

## 5. Bằng chứng nên lưu

Lưu ảnh chụp/file xuất trong thư mục UAT, dùng mã báo giá giả lập và tên tệp không chứa dữ liệu nhạy cảm:

| Tên gợi ý | Bằng chứng |
|---|---|
| `UAT-01-sales-price-preview.png` | Giá gốc, hệ số từng mục, hệ số tổng, VAT và tổng thanh toán |
| `UAT-01-quotation.pdf` | PDF có ảnh, kích thước, logo, điều khoản, footer và số trang |
| `UAT-01-quotation.xlsx` | Excel có ảnh theo từng mã sản phẩm và bảng giá |
| `UAT-02-commercial-terms.png` | Mẫu điều khoản và tỷ lệ được chỉnh riêng trên báo giá |
| `UAT-03-deposit-threshold-matrix.xlsx` | Sáu tỷ lệ BG-07, trạng thái gửi, lý do và tuyến duyệt; kèm văn bản chốt ngưỡng |
| `UAT-04-manager-review.png` | Tóm tắt, lý do, trường được sửa và kết quả duyệt |
| `UAT-05-duplicate-warning.png` | Mã báo giá đối chiếu và các tỷ lệ khớp |
| `UAT-06-sales-scope.png` | Sales chỉ xem hồ sơ của mình; Manager xem đúng phạm vi |
| `UAT-07-deal-status.png` | Trúng/Chờ/Rớt, ghi chú và lịch sử cập nhật |
| `UAT-08-mobile-pwa.png` | Màn hình cài/mở ứng dụng trên thiết bị |
| `UAT-09-manager-email.png` / `.eml` | Email tới đúng mailbox UAT; logo inline/CID; che thông tin nhạy cảm và không lưu credential |
| `UAT-10-post-approval-report.png` | Đánh giá sau duyệt và kết quả chạy báo cáo tháng/quý |
| `UAT-11-market-currency.png` / `UAT-11-quotation-usd.pdf` | Thị trường, tiền tệ, tỷ giá và PDF USD |

Mỗi dòng bằng chứng nên kèm mã báo giá, vai trò đăng nhập, ngày giờ, kết quả **Đạt/Không đạt**, và mô tả ngắn nếu sai khác. Không chụp token, mật khẩu hoặc dữ liệu khách hàng thật.

## 6. Điều kiện kết thúc UAT

- Cả 23 mục bắt đầu ở trạng thái **Chưa kiểm thử**. BG-03 cũng phải chạy và đối chiếu số tiền như mọi mục khác; không lấy trạng thái “Đạt” cũ trong workbook làm kết quả UAT.
- Chỉ chuyển sang **Đạt** khi hoàn thành tiêu chí, lưu bằng chứng và người kiểm thử ghi mã báo giá, vai trò, thời điểm, môi trường và kết quả. Dùng **Không đạt** khi thao tác chạy nhưng kết quả sai; dùng **Bị chặn** khi thiếu dữ liệu hoặc quyết định nghiệp vụ.
- BG-07 chỉ được chấm Đạt sau khi chủ nghiệp vụ chốt mâu thuẫn 40%/50% và cấp duyệt. Chạy đủ sáu mức trong UAT-03; ghi Bị chặn nếu chưa có xác nhận.
- BG-06 cần chốt công thức tính tỷ lệ trùng trước khi kết luận; BG-10 cần chốt mapping tiền tệ/tỷ giá; BG-14 cần chốt lựa chọn và mặc định chuyển khoản; BG-23 cần chốt chỉ tiêu, mẫu, lịch và người nhận.
- BG-19 cần có SMTP secret mới trong môi trường UAT và người nhận thử đã được duyệt. Xác nhận migration outbox đã được DBA áp dụng trước khi chạy UAT; đánh giá độ trễ worker, retry và tình trạng SMTP bằng thời điểm thực tế, không dùng unit test thay thế.
- BG-08 phải đối chiếu với mẫu PDF, trong đó hướng giấy tham khảo là A4 dọc; nếu khác thì ghi nhận sai khác, không tự đánh dấu đạt.
- Không cập nhật trạng thái nghiệm thu trong workbook chỉ dựa vào việc tìm thấy code, tự động test hoặc trạng thái cũ; chỉ cập nhật sau UAT có bằng chứng.

### Sổ ghi kết quả UAT

Tạo một dòng cho mỗi BG; nếu một UAT bao phủ nhiều BG, ghi kết quả riêng cho từng BG. Không đánh dấu tất cả cùng một trạng thái chỉ vì kịch bản tổng thể chạy xong.

| BG | UAT | Người kiểm thử / vai trò | Ngày giờ / môi trường | Mã báo giá hoặc event | Kết quả (Chưa chạy/Đạt/Không đạt/Bị chặn) | Bằng chứng / sai khác / người xác nhận |
|---|---|---|---|---|---|---|
| BG-01 | UAT-01 |  |  |  | Chưa chạy |  |
| BG-02 | UAT-01 |  |  |  | Chưa chạy |  |
| BG-03 | UAT-01 |  |  |  | Chưa chạy |  |
| BG-04 | UAT-01 |  |  |  | Chưa chạy |  |
| BG-05 | UAT-04 |  |  |  | Chưa chạy |  |
| BG-06 | UAT-05 |  |  |  | Chưa chạy |  |
| BG-07 | UAT-03 |  |  |  | Bị chặn nếu chưa chốt ngưỡng |  |
| BG-08 | UAT-01 |  |  |  | Chưa chạy |  |
| BG-09 | UAT-01 |  |  |  | Chưa chạy |  |
| BG-10 | UAT-11 |  |  |  | Bị chặn nếu chưa có mẫu/tỷ giá |  |
| BG-11 | UAT-01 |  |  |  | Bị chặn nếu chưa duyệt logo |  |
| BG-12 | UAT-02 |  |  |  | Bị chặn nếu thiếu nội dung đã duyệt |  |
| BG-13 | UAT-02 |  |  |  | Bị chặn nếu thiếu nội dung đã duyệt |  |
| BG-14 | UAT-02 |  |  |  | Bị chặn nếu chưa chốt phương thức |  |
| BG-15 | UAT-02 |  |  |  | Chưa chạy |  |
| BG-16 | UAT-02 |  |  |  | Chưa chạy |  |
| BG-17 | UAT-02 |  |  |  | Bị chặn nếu chưa chốt bảo lãnh |  |
| BG-18 | UAT-08 |  |  |  | Chưa chạy |  |
| BG-19 | UAT-09 |  |  |  | Bị chặn nếu thiếu SMTP/recipient UAT |  |
| BG-20 | UAT-10 |  |  |  | Chưa chạy |  |
| BG-21 | UAT-06 |  |  |  | Chưa chạy |  |
| BG-22 | UAT-07 |  |  |  | Chưa chạy |  |
| BG-23 | UAT-10 |  |  |  | Bị chặn nếu chưa chốt yêu cầu báo cáo |  |

**Quy tắc chấm:** Đạt = toàn bộ expected result đã xác nhận và có bằng chứng; Không đạt = đã chạy nhưng hành vi thực tế sai; Bị chặn = thiếu quyền, dữ liệu, SMTP, mẫu hoặc quyết định nghiệp vụ. Với Bị chặn, ghi rõ người cần xác nhận và điều kiện mở chặn.
