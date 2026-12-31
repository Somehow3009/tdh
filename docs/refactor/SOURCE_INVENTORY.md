# Source inventory

## File đã có trong repo

| File | Vai tro |
|---|---|
| `docs/refactor/newdocs/1- Van vach trong 1225.xlsx` | Bộ workbook 3012 hiện hành cho vách/trần trong nhà |
| `docs/refactor/newdocs/2- Van san trong nha 1225.xlsx` | Bộ workbook 3012 hiện hành cho ván sàn trong nhà |
| `docs/refactor/newdocs/3- Van vach ngoai 1225.xlsx` | Bộ workbook 3012 hiện hành cho vách/trần ngoài nhà |
| `docs/refactor/newdocs/4- Decking + Gach go 1225.xlsx` | Bộ workbook 3012 hiện hành cho decking |
| `docs/refactor/docs/1- Van vach trong_R1.xlsx` | Workbook vách/trần trong nhà R1 |
| `docs/refactor/docs/2- Van san trong nha_R1.xlsx` | Workbook ván sàn trong nhà R1 |
| `docs/refactor/docs/3- Van vach ngoai_R1.xlsx` | Workbook vách/trần ngoài nhà R1 |
| `docs/refactor/docs/4- Decking_R1.xlsx` | Workbook decking R1 |
| `docs/refactor/docs/5-` đến `9-` workbook | Workbook legacy để tham chiếu quote cũ |
| `docs/refactor/docs/BOM Van san trong nha.xlsx` | BOM tham chiếu ván sàn |
| `docs/refactor/docs/Ma vat tu + Don gia.xlsx` | Price Bank |
| `docs/refactor/docs/GLT.xlsx`, `CLT - Go Spruce.xlsx` | Dòng GLT/CLT riêng |
| `docs/refactor/docs/Form BG.xlsx  -  Read-Only.pdf` | Mẫu báo giá |
| `docs/refactor/docs/TD ShieldWood Interior & Outdoor_Update Sep 2026.pdf` | Catalog/specification tham khảo |
| `docs/qa/2026_Bang quy cách TD SHIELDWOOD.xlsx` | Quy cách/TDSW catalog bổ sung |
| `docs/qa/BAANG BAO GIA.pdf` | Mẫu báo giá hiện có để đối chiếu |
| `TDH_ShieldWood_Yeu_cau_sau_demo_20261221.xlsx` | Yêu cầu sau demo và xung đột 40/50 |
| `docs/13_BRD_TDH_FAST_ESTIMATION.md` | BRD hiện có |
| `docs/01_REQUIREMENTS.md` | Functional/NFR hiện có |
| `docs/02_BUSINESS_LOGIC.md` | Công thức và policy hiện có |
| `docs/04_DATA_MODEL.md` | Data model tham khảo |
| `docs/05_API_AND_INTEGRATIONS.md` | API specification tham khảo |
| `docs/06_UI_UX_SPECIFICATION.md` | UI specification tham khảo |
| `docs/08_TESTING_AND_ACCEPTANCE.md` | Test/acceptance tham khảo |
| `docs/12_USER_PROVISIONING_AND_DEPLOYMENT.md` | Tài khoản và triển khai tham khảo |
| `docs/DEPLOYMENT_PACKAGE.md` | Ranh giới deployment |

## File cần cung cấp tiếp

### 1. Dữ liệu giá

- Workbook giá nguyên vật liệu.
- Workbook Price Bank.
- Công thức BOM.
- Danh mục exchange rate.
- Margin/overhead/labor.
- Quy tắc packing/transport nếu có.

### 2. Dữ liệu catalog

- Bộ workbook 3012 đã được chỉ định làm nguồn selectable hiện hành; xác nhận/ghi nhận phê duyệt và ngày hiệu lực trước khi apply vào database.
- Danh sách profile code.
- Hình ảnh/galleries.
- Quy tắc tên sản phẩm và profile.
- Quy tắc material/finish/treatment/surface.
- Version/effective date.

### 3. Mẫu output

- PDF mẫu chính thức.
- Excel mẫu chính thức.
- Logo TDH và TDSW.
- Font tiếng Việt.
- Mẫu USD/CAD/AUD nếu dùng.

### 4. Organizational data

- Danh sách account, role, team, cấp.
- Phạm vi trưởng team.
- Nguồn duyệt Chị Dung/Sếp Hiếu.
- Danh sách người thay thế/delegation.

## Quy tắc dùng các workbook mới

- Mặc định tooling đọc workbooks từ `docs/refactor/docs/`.
- Bộ 3012 được đọc từ `docs/refactor/newdocs/`; R1 vẫn được giữ cho RFQ lịch sử nhưng không selectable cho báo giá mới.
- Workbook mới chỉ thành runtime master sau quy trình preview, xác minh backup và phê duyệt.
- Profile có trong workbook nhưng chưa có đủ giá/định mức vẫn có thể hiện trong catalog; phải báo "Chưa có data để tính", không dùng dòng gần nhất để ước giá.

### 5. Business approval

- Policy chính thức về 500 triệu.
- Policy chính thức về 0.95.
- Threshold 50/40.
- Quy tắc Trưởng team/Trưởng phòng.
- Quy tắc VAT/VTP/fee.
