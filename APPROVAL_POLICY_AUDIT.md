# Approval Policy Audit — TD Shieldwood Fast Estimation

**Ngày rà soát:** 09/11/2026 (Asia/Ho_Chi_Minh)  
**Phạm vi:** Quy tắc định tuyến phê duyệt, giải thích lý do trên Sales/Executive UI và handoff trạng thái Executive. Không đọc hoặc sửa CSDL.

## Kết luận

Hàm quyết định trung tâm đã dùng đúng ba điều kiện ưu tiên: Cost/Price baseline, Sales Multiplier và tổng giá trị hợp đồng. Tuy nhiên, phần giải thích ở Executive Detail Modal trước đây tự liệt kê từng điều kiện độc lập. Đơn giảm giá 4% nhưng đồng thời vượt Cost/Price baseline vì thế vừa bị ghi “thuộc thẩm quyền Giám đốc Sales”, vừa được đẩy tới Executive. Ngoài ra, một số RFQ được lưu `PENDING_EXEC` nhưng vẫn mở stage `TECHNICAL`; API duyệt lại yêu cầu stage phải là `EXECUTIVE`, gây lỗi `RFQ must reach Executive before approval`.

## Thẩm quyền chuẩn sau cập nhật

Các điều kiện Executive được xét trước. Chỉ khi không có điều kiện Executive mới xét quyền Sales Manager:

| Điều kiện | Người xử lý / trạng thái |
|---|---|
| Cost/Price baseline `<= 54.0%`, multiplier `>= 1.00`, đơn `< 500 triệu` | Tự động `AUTO_APPROVED` |
| Cost/Price baseline `<= 54.0%`, multiplier `0.95 <= x < 1.00`, đơn `< 500 triệu` | Chị Dung — `PENDING_SALES_MGR` |
| Cost/Price baseline `> 54.0%` **hoặc** multiplier `< 0.95` **hoặc** đơn `>= 500 triệu` | Sếp Hiếu — `PENDING_EXEC` |

Cost/Price được tính bằng giá vốn xưởng chia cho Base Target Price ở multiplier `1.00`; giá sau chiết khấu không dùng để phân cấp.

## Đối soát các trường hợp trong yêu cầu

- **Multiplier 0.96, hợp đồng 243 triệu, baseline 54.00%:** Chị Dung duyệt. Giá chào sau giảm không làm tăng Cost/Price baseline để đẩy đơn lên Executive.
- **Multiplier 0.96, hợp đồng 243 triệu, baseline 54.06%:** Sếp Hiếu duyệt vì baseline vượt 54%. Lý do hiển thị nêu cả chiết khấu 4.0% và rủi ro tài chính 54.06%, sau đó kết luận rõ Executive; không còn câu “thuộc thẩm quyền Giám đốc Sales”.
- **Multiplier 1.18:** tự động duyệt nếu baseline `<=54%` và tổng đơn `<500 triệu`. Executive chỉ đúng khi baseline `>54%` hoặc tổng đơn sau tăng giá đạt `>=500 triệu`.
- **Multiplier 0.94:** Sếp Hiếu duyệt do chiết khấu vượt 5%, kể cả khi baseline đạt chuẩn.

Do đó, con số 54.06% trong Screenshot 719 tự nó chưa đủ để kết luận có lỗi định tuyến: nếu đó là tỷ lệ baseline thì Executive là đúng theo chính sách đã chốt; nếu đó là tỷ lệ chia cho giá sau chiết khấu thì phải bỏ qua tỷ lệ đó khi định tuyến và dùng baseline. Tương tự, multiplier 1.18 ở Screenshot 717 là tự động duyệt trừ khi tổng đơn đạt 500 triệu hoặc baseline vượt 54%.

## Sửa trạng thái và validation

- RFQ mới có trạng thái `PENDING_EXEC` và BOM đã tính được sẽ bắt đầu ở công đoạn Executive.
- Với RFQ cũ đang `PENDING_EXEC` nhưng stage chưa đồng bộ, thao tác duyệt của Executive ghi log handoff sang Executive trong transaction rồi mới chốt quyết định. Handoff được ghi vào `RfqStatusLog`; trạng thái `APPROVED`, thông tin người duyệt và thời điểm duyệt được lưu cùng transaction.
- API xuất PDF/Excel tiếp tục chỉ mở cho `AUTO_APPROVED` hoặc `APPROVED`; khi Executive duyệt thành công, RFQ đạt `APPROVED` nên đủ điều kiện xuất.

## Phạm vi kiểm chứng

Đã bổ sung unit test cho các ngưỡng chính sách và nội dung giải thích khi có đồng thời chiết khấu 4% và baseline 54.06%. Kết quả: **44/44 unit tests đạt trên 8 file**, `npm run server:build` và `npm run build` thành công. Next.js báo cảnh báo không chặn build rằng dữ liệu Browserslist `caniuse-lite` đã cũ.

Unit test không thay thế kiểm thử HTTP trên bản sao CSDL. Lượt này không chạy E2E vì suite hiện tại ghi dữ liệu RFQ vào SQLite; CSDL local được giữ nguyên.
