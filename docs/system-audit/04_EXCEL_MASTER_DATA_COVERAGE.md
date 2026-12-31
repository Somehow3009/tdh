# 04 — Excel Master Data Coverage

## Workbook inventory và SHA-256

Đã đọc metadata mọi worksheet trong bốn workbook được yêu cầu; không dump giá/khách hàng ra log.

| Source | SHA-256 | Sheets |
|---|---|---|
| `docs/refactor/newdocs/1- Van vach trong 1225.xlsx` | `9df67a3051c1501530a87bbc57ac840e52c35e537812f07fde75ee21008721a3` | Bảng giá; Bảng tính_Sơn HT; Bảng tính_Không sơn; Bảng tính VT thi công; CSDL |
| `docs/refactor/newdocs/2- Van san trong nha 1225.xlsx` | `887c976af71a2534cfbd4bfcf5fe1700a660f453c802033bb1b125e8d9569507` | Bảng giá; Bảng tính_Sơn HT; Bảng tính_Không sơn; Bảng tính VT thi công; CSDL |
| `docs/refactor/newdocs/3- Van vach ngoai 1225.xlsx` | `4c4c417a1ddbc85b09dd8f832e3fe5b5d3f5976b473ab20eae9e19c61b57e384` | Bảng giá; Bảng tính_Sơn HT; Bảng tính_Không sơn; Bảng tính vật tư thi công; CSDL |
| `docs/refactor/sources/2026_Bang quy cách TD SHIELDWOOD.xlsx` | `4c444f891bc92aa7813ba69559315747d3ccf3da2319f65f7927558ada7807e3` | Form 1; TDSW - OUTDOOR; TDSW - INTERIOR (new) |

## Excel → parser → database → runtime

- `scripts/import-costing-workbooks.ts` giới hạn 3 workbook 1225 ở chế độ importer; parser workbook ở `costingWorkbook.ts` đọc catalog/quote/BOM sheets. Unit test xác nhận 128 profile variants parse được từ ba workbook 1225.
- SQL hiện có 86 `workbook_3012` profile: 84 từ workbook ván sàn trong nhà, 2 từ vách ngoài, 0 từ workbook vách trong. Chênh 42 profile với bộ 128 parser variants; database chưa bao phủ đủ các profile parse được. Cần record-level diff trước khi kết luận profile nào chủ đích bị loại.
- `ProductSpecification` có 49 rows, tất cả dùng source workbook `2026_Bang quy cách TD SHIELDWOOD.xlsx`, một SHA duy nhất đúng bằng hash trên. 44 ACTIVE, 5 DRAFT.
- `PriceBank` 3,461 rows (3,450 ACTIVE, 11 DRAFT); `TechnicalNorm` có 6 rows. Database hiện có dữ liệu để tra cứu một phần bảng giá, nhưng không chứng minh rằng mọi công thức/giá trị Excel có thể tái tạo chính xác từ SQL.
- Runtime quote dùng giá baseline lưu trong `ProductCostingProfile`; Excel parser chỉ dành cho import/test. BOM/calculation JSON được giữ trong profile, không có kiểm chứng cell-by-cell rằng toàn bộ Excel formula dependency được lưu và tái lập.

## Phân loại coverage

| Nhóm | Kết quả audit |
|---|---|
| Product/spec catalog | Lưu một phần có provenance; 49 specification và hash đối chiếu được |
| Giá bán baseline | Lưu trong profile, nhưng 42 profile 1225 không xuất hiện trong SQL |
| Material price | Có PriceBank; chưa xác minh toàn bộ Excel Material Master được import |
| BOM/costing calculation | Có JSON/BOM snapshot; tái lập nguyên công thức Excel chưa xác minh |
| Technical norms | Có 6 records; cell-by-cell coverage chưa xác minh |
| Fees, exchange/commercial terms | Có một phần ở SystemSetting/snapshot/input; chưa thể kết luận đầy đủ từ mọi workbook |

**Phân biệt:** tra cứu giá baseline cho các profile có mapping là khả thi; tái tính động từ toàn bộ BOM và tái tạo bảng tính Excel chưa được chứng minh. Không import/reconcile dữ liệu trong audit.
