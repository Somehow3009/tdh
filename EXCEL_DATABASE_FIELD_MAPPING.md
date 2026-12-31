# Excel → Database Field Mapping Audit

## Phạm vi và cách đếm

Đã đọc toàn bộ sheet của ba workbook costing 1225 trong `docs/refactor/newdocs/` và workbook quy cách `docs/qa/2026_Bang quy cách TD SHIELDWOOD.xlsx`. Workbook quy cách có bản sao trùng hash trong `docs/refactor/sources/`; các bản trong `docs/refactor/docs/` không cùng hash nên không được dùng làm nguồn runtime.

Ba workbook costing đều có `Bảng giá`, `Bảng tính_Sơn HT`, `Bảng tính_Không sơn`, sheet vật tư thi công, và `CSDL`. Tên sheet vật tư của workbook 3 là `Bảng tính vật tư thi công`; hai workbook còn lại dùng `Bảng tính VT thi công`. Workbook quy cách có `Form 1`, `TDSW - OUTDOOR`, và `TDSW - INTERIOR (new)`.

**Đếm 71 nhóm trường nghiệp vụ** dưới đây: mỗi nhóm cột có cùng ý nghĩa được tính một lần giữa ba workbook costing; các cột bề mặt K:N trong workbook quy cách được tính riêng. Đây là số nhóm dữ liệu, không phải số cell hoặc số công thức.

| Trạng thái | Số nhóm | Ý nghĩa |
|---|---:|---|
| Đầy đủ trong cột có kiểu | 22 | Có trường SQL phù hợp và giá trị tương ứng được lưu có cấu trúc. |
| Chỉ lưu trong JSON | 20 | Có thể đọc từ JSON/provenance nhưng không có cột có kiểu hoặc ràng buộc dữ liệu. |
| Một phần / ngữ nghĩa chưa chuẩn | 8 | Có dữ liệu gần tương đương, nhưng thiếu biến thể, bị suy diễn, hoặc bị lưu dưới kiểu không đúng ý nghĩa. |
| Chưa lưu | 21 | Không được nhập vào SQL hiện tại hoặc chỉ tồn tại ở file/asset khác. |

`bomJson` và `calculationJson` có thể truy vấn bằng SQL Server JSON functions, nhưng không tương đương dữ liệu quan hệ: không có FK, kiểu cột riêng, hay unique constraint theo trường con.

## A. Ba workbook costing — sheet `Bảng giá` (11 nhóm)

| # | Cell/cột nguồn | Ý nghĩa | Database / JSON path | Tình trạng | Sử dụng UI |
|---:|---|---|---|---|---|
| 1 | A11:A… | Mã dòng nguồn/record costing | `ProductCostingProfile.bomJson.sourceCode` | JSON | Dùng để map nguồn, không phải mã sản phẩm Sales. |
| 2 | B11:B… | Mã sản phẩm Sales như `INT_05.4` | `ProductCostingProfile.bomJson.catalogProductCode` | JSON | API đọc JSON này làm `catalogProductCode`. Không phải `profileCode` dạng `WB-...`. |
| 3 | C11:C… | Tên sản phẩm/nhóm | `ProductCostingProfile.productName`; `SalesProductCatalog.productName` | Đầy đủ | API hiện dùng tên từ profile, không lấy tên từ `SalesProductCatalog`. |
| 4 | D11:D… | Mô tả cấu tạo/diễn giải | `ProductCostingProfile.bomJson.catalogProductDescription` | JSON | Không được dùng làm khóa matching. |
| 5 | E11:E… | Chiều dày | `ProductCostingProfile.thicknessMm` | Đầy đủ với profile được map | Selector độ dày hiện lấy từ API profile-derived. |
| 6 | F11:F… | Chiều rộng thành phẩm | `ProductCostingProfile.widthMm` | Đầy đủ với profile được map | API map trường này thành `finishedWidthMm`. |
| 7 | G11:G… | Chiều dài vật lý | `ProductCostingProfile.lengthMm` khi là số literal | Một phần | Công thức `Dài/m²` không được hiểu thành chiều dài; một số giá trị range chỉ có trong helper/manifest. |
| 8 | H11:H… | Đơn vị, ví dụ M2 | `ProductCostingProfile.unit` | Đầy đủ | Backend lấy đơn vị từ profile. |
| 9 | I/J11:J… | Giá ván hoàn thiện/không sơn | `ProductCostingProfile.baselineUnitPriceVnd` (và USD nếu có) từ sheet costing tương ứng | Đầy đủ cho profile đã nhập | Là baseline của báo giá; không phải giá tính lại từ workbook lúc runtime. |
| 10 | K/L11:L… | Giá đã gồm vật tư thi công/gói lắp đặt | Không có bản ghi tổng giá nguồn tương ứng trong các bảng nhập | Chưa lưu | Sales VTP hiện lấy SKU/package từ `PriceBank`, không đọc tổng giá K/L từ `Bảng giá`. |
| 11 | M11:M… | Ghi chú báo giá | Có thể còn trong `bomJson.sourceRecord` của các profile được nhập | JSON | Không phải thuộc tính dropdown/khóa giá. |

Parser đọc các cột A:G của `Bảng giá` để ghép catalog theo mã dòng, mã sản phẩm, hoặc tên+kích thước; chỉ khi khớp mới gắn `catalogProductCode` và mô tả vào BOM JSON. Xem [`catalogRows()` và bước gắn catalog](./src/server/services/costingWorkbook.ts).

## B. Ba workbook costing — sheet `Bảng tính_Sơn HT` / `Bảng tính_Không sơn` (24 nhóm)

| # | Cell/cột nguồn | Ý nghĩa | Database / JSON path | Tình trạng | Sử dụng UI |
|---:|---|---|---|---|---|
| 12 | A4:A… | Mã record nguồn | `bomJson.sourceCode`; `bomJson.sourceRecord` | JSON | Chứng cứ provenance. |
| 13 | B4:B… | Mã sản phẩm catalog | `bomJson.catalogProductCode` nếu ghép được từ `Bảng giá` | JSON | Kết nối logic tới mã `INT_/OUT_`; chưa phải FK. |
| 14 | C4:C… | Tên hồ sơ costing | `ProductCostingProfile.productName` | Đầy đủ | Tên hiện được API trả về cho Sales. |
| 15 | D4:D… | Chiều dày | `ProductCostingProfile.thicknessMm` | Đầy đủ | Có thể lọc exact. |
| 16 | E4:E… | Chiều rộng | `ProductCostingProfile.widthMm` | Đầy đủ | Giá trị profile, không nhất thiết là cả finished width và overall width. |
| 17 | F4:F… | Chiều dài hoặc yield `Dài/m²` | `ProductCostingProfile.lengthMm` khi literal; giá trị/công thức gốc ở JSON | Một phần | Formula yield không được lưu thành `lengthMm`; đúng là không tự điền chiều dài giả. |
| 18 | G4:G… | Đơn vị | `ProductCostingProfile.unit` | Đầy đủ | Backend dùng unit của profile khi trả kết quả. |
| 19 | H4:H… | Số lượng chuẩn của dòng | `bomJson.sourceRecord` / `calculationJson.sourceValues` | JSON | Không có cột định mức riêng. |
| 20 | I4:I… | M3 tinh/đơn vị, định mức thể tích | `bomJson.sourceRecord`; `calculationJson.sourceValues` | JSON | Không query như định mức typed. |
| 21 | J4:J… | Giá nguyên liệu đầu vào USD | `bomJson.sourceRecord` và `formulaCells`; `calculationJson.sourceValues` | JSON | Không phải giá bán; không được cộng lại vào giá baseline khi Sales báo giá. |
| 22 | K4:K… | Hệ số sản xuất/hao hụt | JSON row/formula metadata | JSON | Không có cột norm riêng trong profile. |
| 23 | L4:L… | Keo ghép/norm hoặc chi phí keo | JSON row/formula metadata | JSON | Không có typed link tới `PriceBank` material. |
| 24 | M4:M… | Chi phí xử lý H3 | JSON row/formula metadata | JSON | Không có typed profile option tương ứng. |
| 25 | N4:N… | Sơn hoàn thiện | JSON row/formula metadata | JSON | Chọn sheet `Sơn HT`/`Không sơn` tạo hai hồ sơ giá riêng; công thức sơn không phải lựa chọn finish-layer của workbook quy cách. |
| 26 | O4:O… | Tổng nguyên vật liệu/vật tư USD | `bomJson.sourceRecord` / `calculationJson.sourceValues` | JSON | Lưu chứng cứ tính toán, không phải typed baseline cost. |
| 27 | P4:P… | Giá thành/cost VND | `ProductCostingProfile.baselineCostVnd` | Đầy đủ | Được backend sử dụng làm baseline cost. |
| 28 | Q4:Q… | Giá thành quy đổi theo M3 | JSON row/formula metadata | JSON | Không có cột typed riêng. |
| 29 | R4:S… | Giá bán USD/VND theo profile | `baselineUnitPriceUsd`, `baselineUnitPriceVnd` | Đầy đủ | Backend lấy baseline trực tiếp từ SQL. |
| 30 | T4:T… | Giá bán quy đổi theo M3 | JSON row/formula metadata | JSON | Không có cột typed riêng. |
| 31 | U4:U… | Cost/giá bán | `ProductCostingProfile.baselineCostPriceRatio` | Đầy đủ | Lưu tỷ lệ nguồn; không thay thế giá baseline. |
| 32 | V4:V… | Lợi nhuận gộp | JSON row/formula metadata | JSON | Không có cột typed riêng trên profile. |
| 33 | W4:W… | Lợi nhuận trước thuế/EBIT | `ProductCostingProfile.baselineEbitPercent` | Đầy đủ | Giá trị chuẩn hóa từ giá trị nguồn. |
| 34 | X4:X… | Ghi chú nguồn | `bomJson.sourceRecord` | JSON | Không dùng để matching. |
| 35 | Y4:AF… | Tổng và các tỷ lệ phân bổ chi phí | `bomJson.sourceRecord` và `formulaCells` | JSON | Không có cấu trúc chi tiết trong `RfqCostBreakdown` trước khi tạo quotation. |

`profileSheets()` chọn hai sheet costing trên và chủ động loại sheet vật tư thi công. Các cột literal/formula của dòng profile được đưa vào `bomJson`; `calculationJson` lưu source values, header, cột được chọn và một số trường tính toán. Xem [`extractProfile()`](./src/server/services/costingWorkbook.ts).

## C. Ba workbook costing — sheet `Bảng tính VT thi công` / `Bảng tính vật tư thi công` (10 nhóm)

| # | Cell/cột nguồn | Ý nghĩa | Database / JSON path | Tình trạng | Sử dụng UI |
|---:|---|---|---|---|---|
| 36 | A4:B… | Mã/nhóm gói vật tư thi công | Không có profile/import tương ứng | Chưa lưu | Không được nạp thành package catalog từ sheet này. |
| 37 | C4:E… | Kích thước của cấu kiện/định mức | Không có bản ghi tương ứng | Chưa lưu | Không có selector/runtime lookup từ sheet. |
| 38 | F4:F… | Đơn vị dòng vật tư/gói | Không có bản ghi tương ứng | Chưa lưu | Giá VTP của Sales lấy từ SKU riêng trong PriceBank. |
| 39 | G4:G… | Số lượng định mức | Không có bản ghi tương ứng | Chưa lưu | Không tính lại từ sheet lúc runtime. |
| 40 | H4:H… | M3 tinh/đơn vị | Không có bản ghi tương ứng | Chưa lưu | Không có typed norm. |
| 41 | I4:M… | Giá nguyên liệu, hệ số, keo, xử lý, sơn | Không có bản ghi package; một số giá nguồn vật tư có thể xuất hiện riêng trong CSDL/PriceBank | Chưa lưu ở ngữ cảnh package | Không bảo toàn phép tham chiếu/công thức liên kết với gói. |
| 42 | N4:O… | Tổng cost USD/VND | Không có bản ghi package | Chưa lưu | Không phải baseline của profile bán ván. |
| 43 | P4:P… | Cost quy đổi theo M3 | Không có bản ghi package | Chưa lưu | Không dùng bởi endpoint Sales hiện tại. |
| 44 | Q4:S… | Giá bán gói USD/VND/M3 | Không có bản ghi package | Chưa lưu | Không tương đương `PriceBank.VTP1..VTP6`. |
| 45 | T4:AE… | Cost/price ratio, lợi nhuận và phân bổ chi phí | Không có bản ghi package | Chưa lưu | Không có bảng package-costing được truy vấn. |

`sourcePriceRows()` chỉ đọc sheet `CSDL` hoặc sheet có `GVT`; `profileSheets()` bỏ sheet có `vật tư`/`thi công`. Vì vậy các kết quả package như `Bảng tính VT thi công!O5/R5` không được nhập trực tiếp vào `ProductCostingProfile` hoặc `PriceBank`.

## D. Ba workbook costing — sheet `CSDL` (11 nhóm)

| # | Cell/cột nguồn | Ý nghĩa | Database / JSON path | Tình trạng | Sử dụng UI |
|---:|---|---|---|---|---|
| 46 | B6:B… | Tên nguyên liệu/đầu vào | `PriceBank.materialName` (gộp tên và nhãn cột) | Đầy đủ | Truy vấn được theo tên, nhưng không nhất thiết là mã nguyên liệu gốc. |
| 47 | C6:C… | Đơn vị | `PriceBank.unit` | Đầy đủ | Có kiểu SQL, không liên kết BOM bằng FK. |
| 48 | D6:D… | Giá nguyên liệu | `PriceBank.unitPriceUsd`/`unitPriceVnd` | Đầy đủ | Mỗi nguồn cell thành một dòng price. |
| 49 | E6:E… | Hao hụt/yield Thermo | `PriceBank.unitPrice*` với tên nhãn cột trong `materialName` | Một phần | Giá trị có mặt nhưng bị lưu theo kiểu giá tiền thay vì norm/hệ số riêng. |
| 50 | F6:I… | Phí xử lý/lợi nhuận xử lý | `PriceBank.unitPrice*` và nhãn cột ghép vào tên | Một phần | Ngữ nghĩa xử lý và tỷ lệ chưa có cột riêng. |
| 51 | J6:J… | Giá/norm keo | `PriceBank.unitPrice*` | Đầy đủ như giá trị nguồn | Không có FK tới thành phần trong BOM JSON. |
| 52 | K6:L… | Sơn mặt A/B | `PriceBank.unitPrice*` | Đầy đủ như giá trị nguồn | Hai phương án được phân biệt bằng nhãn nguồn. |
| 53 | M6:M… | Hệ số bán | `PriceBank.unitPrice*` kèm nhãn | Một phần | Không được lưu như multiplier/ratio có kiểu. |
| 54 | Nguồn workbook/sheet/cell | Provenance cho từng giá | `PriceBank.sourceWorkbook`, `sourceWorksheet`, `sourceCell` | Đầy đủ | Truy vết được cell nguồn. |
| 55 | Cột mã nguyên liệu nguồn (nếu có) | Mã vật tư gốc | Tạo `SRC-<hash>` từ workbook/sheet/cell; mã gốc trống không được phục hồi | Một phần | Mã `SRC-...` là định danh importer, không phải mã vật tư nghiệp vụ. |
| 56 | Ô công thức CSDL | Biểu thức công thức gốc | Chỉ giá trị cache được đưa vào PriceBank; không có formula JSON ở PriceBank | Chưa lưu | Không thể tái tính CSDL từ biểu thức Excel trong SQL. |

`PriceBank` nhận giá trị số từ cột CSDL, nhãn currency, tên nguyên liệu và source cell. Parser đọc cached result của formula, nhưng `PriceBank` không có trường lưu nguyên biểu thức formula. Sáu giá 0 được để `DRAFT`, không được nâng thành giá active.

## E. Workbook quy cách TDSW — sheet `TDSW - OUTDOOR`, `TDSW - INTERIOR (new)` (15 nhóm)

Nguồn cột: header dòng 10–11, dữ liệu bắt đầu dòng 12. `Form 1` chủ yếu là trình bày quotation; không phải danh mục hay nguồn giá.

| # | Cell/cột nguồn | Ý nghĩa | Database / JSON path | Tình trạng | Sử dụng UI |
|---:|---|---|---|---|---|
| 57 | A12:A… | Mã quy cách (`INT_`/`OUT_`) | `ProductCostingProfile.bomJson.catalogProductCode` | JSON | API hiện dùng để tạo `specifications[]`; chưa có cột/FK. |
| 58 | B12:B… | Tên sản phẩm TDSW | `SalesProductCatalog.productName` có tên catalog; API hiện trả `ProductCostingProfile.productName` | Đầy đủ trong catalog, không dùng ở endpoint này | Có thể hiện tên khác giữa Sales catalog và profile costing. |
| 59 | C12:C… | Chiều dày | `ProductCostingProfile.thicknessMm` | Đầy đủ cho profile được map | API dùng giá trị profile. |
| 60 | D12:D… | Mặt rộng thành phẩm | `ProductCostingProfile.widthMm` → `finishedWidthMm` | Đầy đủ cho profile được map | API map đúng mặt rộng profile, không đủ để tái tạo chiều rộng tổng. |
| 61 | E12:E… | Chiều rộng tổng | Không có cột typed; mapper hiện đặt `overallWidthMm: null` | Chưa lưu | Dropdown “Chiều rộng (mm)” không có lựa chọn từ API. |
| 62 | F12:F… | Danh sách/range chiều dài | Các profile literal có `lengthMm`; range OUT_01.1 đang được xác nhận bằng helper code | Một phần | Raw chuỗi range và mọi allowed length không được lưu thành SQL master. |
| 63 | G12:G… | Hình/profile minh họa | Không có trường trong DB; mapping asset tĩnh theo code | Chưa lưu trong DB | `INT_05.4` không có entry trong image manifest hiện hành. |
| 64 | H12:H… | Chủng loại gỗ đầy đủ | `ProductCostingProfile.woodSpecies` là enum/heuristic, không phải source label | Một phần | UI không nhận nguyên văn loại gỗ/lớp gỗ nguồn. |
| 65 | I12:I… | Lớp phủ hoàn thiện | Không có cột; API mapper đặt chuỗi rỗng | Chưa lưu | UI không có lựa chọn lớp phủ hợp lệ. |
| 66 | J12:J… | Công nghệ xử lý | Không có cột; API mapper đặt chuỗi rỗng | Chưa lưu | UI không có lựa chọn xử lý từ dữ liệu production. |
| 67 | K12:K… | Bề mặt tự nhiên | Không có cột; API mapper trả `surfaceOptions: []` | Chưa lưu | Không thể xác thực lựa chọn này từ production API. |
| 68 | L12:L… | Bề mặt cào cước | Không có cột; API mapper trả `surfaceOptions: []` | Chưa lưu | Như trên. |
| 69 | M12:M… | Bề mặt bắn cát | Không có cột; API mapper trả `surfaceOptions: []` | Chưa lưu | Như trên. |
| 70 | N12:N… | Bề mặt cưa mặt | Không có cột; API mapper trả `surfaceOptions: []` | Chưa lưu | Như trên. |
| 71 | O12:O… | Ứng dụng sản phẩm | Không có cột; API mapper đặt chuỗi rỗng | Chưa lưu | Không có production selector/validation data từ API. |

Workbook spec được đọc bởi [`tdswProductSpecifications.ts`](./src/server/services/tdswProductSpecifications.ts), nhưng hiện chỉ được gọi trong test; API production tạo specification rút gọn từ SQL bằng [`tdswSpecificationsFromProfiles.ts`](./src/server/services/tdswSpecificationsFromProfiles.ts). JSON mock [`tdswFrontendMockSpecifications.json`](./src/shared/tdswFrontendMockSpecifications.json) chỉ được import trong test.

## Công thức, dữ liệu trình bày và lifecycle

- Parser `parseCostingWorkbooks()` là import-time; nó đọc ba workbook qua `sourceWorkbookPath()` trong [`import-costing-workbooks.ts`](./scripts/import-costing-workbooks.ts). Không chạy import trong audit này.
- `bomJson` lưu source row, formula cell (của sheet profile) và component rows; `calculationJson` lưu source values/header labels/cột được chọn. Đây là evidence JSON, không phải bản tính có thể thực thi lại.
- `CSDL` được nhập sang `PriceBank` với mã `SRC-...` duy nhất theo source cell; data không phải ánh xạ quan hệ giữa nguyên liệu CSDL và component BOM.
- `Form 1`, header/branding, ghi chú chào giá và hình ảnh là nội dung trình bày; chỉ một phần lưu trong snapshot/asset. Chúng không phải baseline pricing data.
- Không có file Excel nào được đổi tên/di chuyển; không có dữ liệu database nào được ghi.
