# 04. Hành trình nhập dữ liệu và cascade TDSW

## 1. Nguyên tắc source

Nguồn hiện có:

- `docs/qa/2026_Bang quy cách TD SHIELDWOOD.xlsx`
- Các workbook tính giá/price bank sẽ được cung cấp thêm.
- Mẫu PDF/Excel.
- Hình ảnh sản phẩm/profile theo catalog.

Hệ thống phải lấy dữ liệu từ file approved thay vì nhập dữ liệu miễn trong UI.

## 2. Hành trình nhập

```text
Chủng loại
  -> Trong nhà / Ngoài nhà

Sản phẩm
  -> Tên sản phẩm hợp lệ theo chủng loại

Profile
  -> Ảnh đại diện + catalog code + BOM/profile

Chủng loại vật liệu
  -> Chỉ hiện vật liệu thuộc profile

Lớp phủ hoàn thiện
  -> Chỉ hiện option catalog

Xử lý
  -> H3 / Thermo S / Thermo D hoặc lựa chọn trong source

Quy cách
  -> Dày × Rộng × Dài / quy cách xuất hiện trong source

Đơn vị tính
  -> m² / m / Vỉ / theo unit source

Bề mặt hoàn thiện
  -> Tự nhiên / Cào cước / Bắn cát / Cưa mặt / theo source

Hoàn thiện
  -> Có sơn / Chưa sơn / option catalog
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

Nếu catalog chưa có profile, báo "Chưa có data để tính", không cho tính.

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
- Unit quantity giữ theo data: m² hoặc m.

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
- Ghi chú customer.
- Ghi chú nội bộ.
- Trạng thái missing data.

Một quote có thể nhiều hạng mục.

## 10. Kết quả khi chưa đủ data

- Không hiển thị 0 hoặc giá ước lượng không xác định.
- Không cho submit thành customer quote.
- Cho lưu draft.
- Gửi Technical/Pricing nếu quyền cho phép.
- Ghi note nguyên nhân thiếu data.
- Không bao giờ "sửa" công thức để giải quyết tạm ở UI.

