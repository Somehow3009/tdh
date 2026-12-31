# 05 — Product Specification và Mapping

## Mô hình

- `ProductCode`: mã sản phẩm như `INT_04.4`, nằm trong `ProductSpecification`.
- `ProfileCode`/`profileVersion`: mã hồ sơ costing nằm trong `ProductCostingProfile`.
- `ProductSpecificationCostingProfile`: nối specification + chiều dài vật lý + phương án hoàn thiện + effective profile version tới đúng costing profile.
- Server kiểm tra code, category, thickness, finished width, length, finishing option, embedded catalog code và version; resolver trả `UNCONFIGURED` hoặc `AMBIGUOUS_PROFILE` thay vì nearest match.

## SQL hiện tại

49 specification; 44 ACTIVE, 5 DRAFT; 94 active mappings. 27 specification ACTIVE không có mapping ACTIVE. 0 orphan, 0 mapping ACTIVE tới profile/spec inactive, 0 duplicate matching group ở điều kiện audit.

| ProductCode | Tên | Kích thước / lengths | Linked profiles / status |
|---|---|---|---|
| `INT_04.4` | Ván sàn kỹ thuật 02 lớp | 18×115 mm; 1200/1500/1800 mm | 6 mapping: 3 length × FINISHED/UNFINISHED; ACTIVE |
| `INT_05.4` | Ván sàn kỹ thuật Thermo 02 lớp | 15×115 mm; 1200/1500/1800 mm | 6 mapping: 3 length × FINISHED/UNFINISHED; ACTIVE |
| `OUT_01.1` | Ván trần | 9×92 mm; 2000–6000 mm, bước 1000 | 10 mapping: 5 length × FINISHED/UNFINISHED; ACTIVE; 2 linked profiles sử dụng `APPROVED_LENGTH_INDEPENDENT` |

Các giá baseline VND/m² đọc từ SQL mapping:
- `INT_04.4`: 1,200 mm finished 1,665,000; unfinished 1,321,000. 1,500 mm finished 1,738,000; unfinished 1,394,000. 1,800 mm finished 1,811,000; unfinished 1,467,000.
- `INT_05.4`: 1,200 mm finished 1,607,000; unfinished 1,264,000. 1,500 mm finished 1,673,000; unfinished 1,329,000. 1,800 mm finished 1,736,000; unfinished 1,393,000.
- `OUT_01.1`: finished 726,000; unfinished 412,000, cho năm chiều dài đã phê chuẩn trong mapping.

`INT_04.4`: Radiata pine core 15 mm, Oak tự nhiên 3 mm, length options `[1200,1500,1800]`. `INT_05.4`: Radiata pine core 12 mm, Ash Thermo S 3 mm, treatment Thermo S, bề mặt Cào cước/Bắn cát. `OUT_01.1`: ván trần Radiata, length range 2–6 m bước 1 m, treatment Thermo S, surfaces Tự nhiên/Cào cước/Bắn cát/Cưa mặt. Một số specification fields như structureType/application là NULL; không suy đoán giá trị.

**Rủi ro:** specification ACTIVE không đồng nghĩa có giá bán. UI/API phải xử lý 27 mã thiếu mapping là unavailable; không xem `ACTIVE` như đủ điều kiện bán.
