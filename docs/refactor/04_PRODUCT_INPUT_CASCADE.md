# 04. Hành trình nhập dữ liệu và cascade TDSW

## 1. Nguyên tắc source

Nguồn hiện có:

- Các workbook R1, legacy, GLT/CLT, BOM và Price Bank trong `docs/refactor/docs/`.
- Mẫu PDF/Excel.
- Hình ảnh sản phẩm/profile theo catalog.

### Dữ liệu nguồn và lựa chọn Sales

Sales tải danh mục quy cách từ SQL qua API danh mục sản phẩm; các hồ sơ costing/giá SQL là nguồn runtime. Sau khi chọn tên sản phẩm, Sales chọn chính xác `productCode` nguồn (ví dụ `INT_04.7`). Ảnh tại cột Profile chỉ là hình tham chiếu và không thay thế mã quy cách. Xử lý phải là lựa chọn hợp lệ theo danh mục. Bề mặt là lựa chọn tùy chọn; nếu gửi lên thì phải thuộc cùng mã sản phẩm và kích thước, không bắt buộc khớp riêng phương án xử lý và không làm thay đổi mapping hoặc giá. Ứng dụng sản phẩm không thuộc form hay điều kiện tính giá.

Các checkbox mockup cũ không phải dữ liệu giá và không được dùng trong luồng báo giá thương mại. Chúng không thay đổi hợp đồng API hoặc công thức tính giá.

Hệ thống import dữ liệu từ file đã được duyệt vào master catalog, không nhập giá thủ công trên UI. Sales chọn sản phẩm trước; sau khi chọn xong, hệ thống kiểm tra đúng profile, hoàn thiện, đơn vị và master version trước khi trả giá.

Với TDSW trong nhà/ngoài nhà, hành trình bắt đầu từ tên sản phẩm trong workbook quy cách 2026, sau đó chọn đúng mã quy cách nguồn. Các dòng dùng chung một ảnh vẫn giữ mã sản phẩm riêng; vật liệu/lớp phủ và quy cách tiếp theo chỉ lấy từ mã đang chọn. Ảnh được liên kết theo vị trí hình ở cột Profile, kể cả khi một hình phủ nhiều hàng; không thay ảnh thiếu bằng ảnh gần giống.

Sau khi chọn profile quy cách, chỉ hồ sơ giá/BOM có mã catalog tương thích, độ dày/rộng khớp và chiều dài vật lý nằm trong lựa chọn nguồn mới được dùng. Ngoại lệ đã xác nhận: mã gạch decking `OUT_11`–`OUT_15` có cạnh 300/500 mm dù tiêu đề cột ghi mét. Riêng `OUT_01.1`, Sales đã xác nhận profile costing Thermo S giá theo m² áp dụng chung cho dải chiều dài nguồn 2–6 m (bước 1 m); mapping này chỉ áp dụng đúng mã, nhóm Outdoor Wall, độ dày/rộng và dải nguồn đã xác nhận. Với chiều dài không xác minh được ngoài mapping này, profile không được ghép để tính giá. Thiếu liên kết hoặc thiếu giá/BOM phải hiện “Chưa có data để tính” và không được ước giá. GLT/CLT tiếp tục dùng luồng chọn hiện có.

Cascade dữ liệu quy cách TDSW bám theo workbook: Chủng loại Interior/Outdoor → B (Sản phẩm) → A (Mã quy cách) → H (Chủng loại gỗ) → I (Lớp phủ hoàn thiện) → C (Chiều dày) → D (Mặt rộng) → E (Chiều rộng) → F (Chiều dài) → Hoàn thiện. Cột Profile/ảnh chỉ hiển thị hình tham chiếu, không gộp hoặc thay thế các mã quy cách khác nhau. Mỗi cột quy cách chỉ lọc dữ liệu từ các cột đứng trước; cột chỉ có một giá trị được tự chọn, cột có nhiều giá trị yêu cầu Sales chọn một giá trị trước khi mở cột kế tiếp. Giá trị chiều dài dạng khoảng và bước nhảy được khai triển thành từng chiều dài riêng; cột không có dữ liệu thì không sinh lựa chọn giả. Xử lý được kiểm tra theo dữ liệu nguồn; bề mặt tùy chọn, nếu cung cấp thì hợp lệ theo mã/kích thước bất kể xử lý và không tham gia chọn mapping giá. Không yêu cầu ứng dụng sản phẩm.

Quy cách hiển thị tất cả tổ hợp dày × rộng × dài có trong dữ liệu sau khi lọc theo các lựa chọn trước đó. Nếu chỉ còn một quy cách, hệ thống tự chọn và hiển thị giá trị; nếu có nhiều quy cách, hiển thị dropdown để người dùng chọn chính xác từng quy cách.

Sau khi đã resolve đủ kích thước, phương án giá (`UNFINISHED` / `FINISHED`) lấy từ các mapping SQL còn hiệu lực. Tự chọn khi chỉ có một phương án; khi có nhiều phương án, yêu cầu Sales chọn rõ “Ván mộc” hoặc “Sơn hoàn thiện”; nếu không có mapping thì chặn tính giá và báo thiếu bảng giá.

## 2. Hành trình nhập

Giao diện tạo báo giá là một biểu mẫu liên tục trên cùng màn hình, không yêu cầu Sales bấm Tiếp tục qua các bước. Thông tin khách hàng, sản phẩm (hỗ trợ nhiều hạng mục), điều khoản và giá được nhập theo thứ tự trên trang. Nhãn ngắn gọn; hướng dẫn bổ sung nằm trong tooltip. Khi một trường chỉ có một lựa chọn hợp lệ, hệ thống tự chọn và hiển thị giá trị thay vì yêu cầu thao tác. Chỉ tính/gửi khi các trường bắt buộc và dữ liệu nguồn cho từng hạng mục hợp lệ. Profile chưa có dữ liệu giá/BOM vẫn được nhận biết nhưng phải báo chưa có data, tuyệt đối không dùng profile gần nhất để ước giá.

Trong danh sách mã quy cách, hiển thị đúng mã dòng nguồn (ví dụ `INT_04.7`); ảnh minh họa và kích thước nguồn được hiển thị kèm sau khi chọn. Không rút gọn mã hàng/quy cách lưu nội bộ hoặc dùng mã ảnh thay cho mã dòng nguồn.

```text
Chủng loại
  -> Trong nhà / Ngoài nhà

Sản phẩm
  -> Tên sản phẩm hợp lệ theo chủng loại

Mã quy cách (cột A)
  -> Chọn chính xác mã sản phẩm trong workbook quy cách
  -> Ảnh profile (cột G) chỉ dùng minh họa
  -> Ghép hồ sơ giá/BOM theo mã và kích thước nguồn

Chủng loại vật liệu (cột H)
  -> Chỉ hiện vật liệu thuộc profile

Lớp phủ hoàn thiện (cột I)
  -> Chỉ hiện option catalog

Xử lý
  -> H3 / Thermo S / Thermo D / H3 + Thermo S / H3 + Thermo D
  -> Có thể chọn để xem, nhưng thiếu dữ liệu thì không được tính giá

Quy cách (theo thứ tự cột nguồn)
  -> C: Độ dày
  -> D: Mặt rộng hoàn thiện
  -> E: Chiều rộng
  -> F: Chiều dài; khoảng có bước nhảy được bung thành từng giá trị riêng
  -> Mỗi cột tự chọn nếu còn một giá trị; nhiều giá trị thì Sales chọn một giá trị

Hoàn thiện (popover chung; click ngoài/Escape để đóng, footer có đếm và Xóa tất cả)
  -> Công nghệ xử lý: H3/chống mối mọt, Thermo S/chống cong vênh, Thermo D/chống cong vênh
  -> Bề mặt: tự nhiên, cào cước, cưa mặt, bắn cát

Đơn vị tính
  -> Hiển thị theo hồ sơ giá khớp chính xác (m² / m / Vỉ)
```

## 3. Quy tắc cascade

- Nếu field chỉ có một lựa chọn hợp lệ: tự động chọn và hiển thị readonly hoặc disabled.
- Nếu field có nhiều lựa chọn: bắt buộc người dùng chọn.
- Không được tự động override lựa chọn hợp lệ của người dùng.
- Thay đổi field cha phải kiểm tra lại field con.
- Nếu selection hiện tại không còn hợp lệ sau khi đổi cha: xóa/mark unresolved và yêu cầu chọn lại.
- Không bao giờ tự đoán vật liệu, xử lý hoặc quy cách.
- Mỗi field cho biết:
  - source;
  - catalog code;
  - effective date;
  - trạng thái.

## 4. Chủng loại

Hai nhóm bắt buộc:

- Trong nhà.
- Ngoài nhà.

Ngoài sheet `/form`, hệ thống chỉ hiển thị profile thuộc nhóm đã chọn.

## 5. Sản phẩm và profile

Profile phải có:

- `profileId`.
- `catalogCode`.
- `indoorOrOutdoor`.
- `productName`.
- `profileName`.
- `baseDescription`.
- `dimension ranges`.
- `allowedMaterials`.
- `allowedTreatments`.
- `allowedFinishLayers`.
- `surfaceOptions`.
- `finishPaintOption`.
- `unitOfMeasure`.
- `imageAssets`.
- `sourceReference`.
- `active status`.

Khi một mã ảnh phủ nhiều dòng quy cách, UI chỉ hiển thị một lựa chọn ảnh; không tạo các mục profile trùng tên. Những biến thể khác nhau về vật liệu, lớp phủ hoặc kích thước vẫn phải giữ nguyên và được phân biệt ở các trường cascade sau.

Nếu catalog chưa có profile, báo "Chưa có data để tính", không cho tính.
Nếu profile có trong catalog nhưng thiếu giá hoặc định mức đã duyệt, vẫn hiển thị lựa chọn để Sales biết sản phẩm có trong danh mục; hiện trạng thái "Chưa có data để tính" và không trả giá tham khảo.

## 6. Vật liệu

Chỉ hiển thị vật liệu thực có trong BOM profile.

Nếu sản phẩm/profile yêu cầu vật liệu mà workbook không có data, hệ thống hiển thị:

- Không có data hiện hành.
- Phòng Báo giá/Phòng Kỹ thuật cần bổ sung.
- Không được tạo giá customer-facing.
- Có thể lưu draft hoặc gửi Technical review, tùy policy.

## 7. Quy cách

Dimension bắt buộc resolve:

- Thickness (mm).
- Width (mm).
- Length (mm).
- Surface width nếu workbook tách width mặt hoàn thiện và width vật liệu.

Quy tắc:

- Không lấy chiều dài từ công thức Dài/m² nếu không có chiều dài vật lý.
- Không hiển thị chiều dài nếu workbook chỉ chứa công thức.
- Cho phép giá trị literal như 1200 mm.
- Không sinh width/length không có trong source.
- Không sử dụng profile gần nhất để ước giá cho dimensions hoặc cấu hình không khớp chính xác.
- Đơn vị tính giữ theo hồ sơ giá khớp chính xác: m², m hoặc Vỉ; không cho tự đổi đơn vị làm thay đổi phép tính.

## 8. Đơn vị tính

UI phải hiển thị một cột đơn vị tính riêng:

- `m²` cho hồ sơ sản phẩm trong nhà/ngoài nhà tính theo diện tích.
- `m` cho profile lineal/GLT khi chiều dài vật lý được xác nhận.
- `Vỉ` cho decking tile khi catalog yêu cầu.

Không cho người dùng nhập sai loại quantity:

- Tính Vỉ: số lượng phải là số nguyên.
- Tính m: chỉ nhận số hợp lệ theo quy cách.
- Tính m²: nhận diện tích hợp lệ.

## 9. Hạng mục

Mỗi hạng mục gồm:

- Cấu hình sản phẩm.
- Quantity/unit.
- Lịch sử input.
- Giá gốc hệ thống.
- Hệ số kinh doanh.
- Giá trị tăng/giảm.
- Thành tiền hạng mục.
- Ghi chú customer/internal cũ vẫn được giữ khi sửa báo giá; các ô ghi chú được ẩn khỏi form Sales hiện tại.
- Trạng thái missing data.

Một quote có thể nhiều hạng mục.

## 10. Kết quả khi chưa đủ data

- Không hiển thị 0 hoặc giá ước lượng không xác định.
- Không cho submit thành customer quote.
- Cho lưu draft.
- Gửi Technical/Pricing nếu quyền cho phép.
- Ghi note nguyên nhân thiếu data.
- Không bao giờ "sửa" công thức để giải quyết tạm ở UI.

