# Báo cáo kiểm thử độ phủ sản phẩm và quy cách TD Shieldwood

**Ngày kiểm tra:** 2026-12-07  
**Phiên bản repository:** `d155b73`  
**Ảnh chụp dữ liệu:** `DTHPortal` (chỉ truy vấn đọc; không thay đổi dữ liệu)  
**Phạm vi:** Costing Engine và luồng profile từ workbook, `prisma/seed.ts`, các dòng PriceBank, cùng các dòng `ProductCostingProfile` ACTIVE/DRAFT.

> Đường dẫn yêu cầu `/workspace/scratch/...` không tồn tại trong workspace Windows này. Báo cáo được lưu tại `scratch/TDSW_Product_Coverage_Audit.md` trong repository.  
> “Profile hoạt động” nghĩa là `status = ACTIVE AND isActive = 1`. Điều đó chỉ xác nhận hệ thống có thể chọn cấu hình; không chứng minh mọi SKU/quy cách/BOM đã được nhà máy kiểm chứng hoặc phê duyệt.

## Tóm tắt kết quả

- **Chưa có đủ bằng chứng để xác nhận bất kỳ họ sản phẩm nào được hỗ trợ 100%.** Hệ thống có thể tính giá dựa trên một số profile đã cấu hình, nhưng số lượng profile không chứng minh toàn bộ SKU, quy cách, BOM và phương án hoàn thiện đều được hỗ trợ.
- `ProductCostingProfile` có **403 profile hoạt động** trong sáu nhóm có dữ liệu hoạt động: Ván sàn trong nhà 168, Ván vách/trần trong nhà 136, Ván vách ngoài trời 54, Decking ngoài trời 41, GLT 4 và CLT 0. Các profile hoạt động của năm nhóm đầu có giá vốn/giá bán cơ sở; tuy nhiên, một số kích thước và nhãn profile cần được chủ sở hữu dữ liệu xác minh.
- `PriceBank` có **2.815 dòng**: 2.806 ACTIVE và 9 DRAFT. Không tìm thấy dòng PriceBank khớp mã `TD_SW_B01–B13`, `TD_SW_P07–P11`, cũng không thấy mã profile/tham chiếu BOM tương ứng.
- CLT có 50 profile, tất cả DRAFT; không có profile hoạt động. Không tìm thấy profile CLT 100 mm trong dữ liệu đã kiểm tra.
- Luồng quy cách tùy chỉnh có thể lấy giá tham khảo từ profile hoạt động gần nhất và đánh dấu yêu cầu để Kỹ thuật thẩm định. Đây **không phải** BOM/giá cuối cùng đã xác nhận.
- Mã nguồn có mức nhân công 7,5% khi hoàn thiện, 6,0% khi không sơn và SXC 3,5%. Tuy nhiên, cơ sở áp dụng các tỷ lệ chưa thống nhất giữa tài liệu business logic cũ và code/BRD hiện tại; cần Finance/Pricing ký xác nhận.

## 1. Ma trận độ phủ sản phẩm

| Họ sản phẩm / danh mục | Trạng thái | Bằng chứng và nguồn |
|---|---|---|
| Ván sàn trong nhà: Ash/Oak 2–3 lớp; Ash Thermo S; Solid Ash Thermo S | **Có profile tính giá; chưa xác nhận phủ 100%** | 168/193 profile ACTIVE, có giá vốn và giá bán cơ sở. Có profile FINISHED và NONE. Bộ phân giải tổng quát trong [costingEngine.ts](../src/server/services/costingEngine.ts) hẹp hơn luồng profile workbook; không thể suy ra mọi loại gỗ/kết cấu đều được hỗ trợ chỉ từ số lượng profile của nhóm. |
| Ván vách/trần trong nhà: Radiata Pine finger, veneer Ash/Oak/Walnut, Ash Thermo S 2 mm, plywood dán veneer | **Có profile tính giá; chưa xác nhận phủ 100%** | 136/149 profile ACTIVE, có giá vốn và giá bán; có 62 profile FINISHED và 62 profile NONE đang hoạt động. Một số dòng profile/BOM hoạt động có nhắc đến tên veneer đặc thù, nhưng chưa chứng minh từng kết cấu có BOM đầy đủ và được phê duyệt. |
| Ván vách/trần Thermo ngoài trời: Pine/Ash Thermo S/D | **Có profile tính giá; chưa xác nhận phủ 100%** | 54/63 profile Outdoor Wall ACTIVE, có giá vốn và giá bán; có 25 profile FINISHED và 25 profile NONE hoạt động. Dữ liệu chiều dài quan sát được khá lớn (6.369–10.869 mm), cần xác minh nguồn và đơn vị. |
| Decking Pine Thermo D: 27×90 và 27×95 mm | **Có profile; cần xác minh dữ liệu kích thước** | Có profile hoạt động cho 27×90 và 27×95. Chiều dài được ghi trong dữ liệu decking khá lớn (toàn nhóm khoảng 8.130–10.753 mm); cần đối chiếu cột/đơn vị trong workbook gốc trước khi xem là quy cách chuẩn đã duyệt. |
| Decking Ash Thermo D: 21×100/110/120 mm; decking kỹ thuật 21×85 mm | **Có một phần profile; 21×85 chưa đầy đủ** | Có profile hoạt động cho 21×100, 21×110 và 21×120. Bốn dòng profile 21×85 không có giá trị chiều dài. Vì vậy chưa thể xác nhận 21×85 là quy cách tiêu chuẩn đầy đủ. |
| Dầm GLT: COL, GL8, GL10, GL12 | **Có một số profile cơ sở; chưa xác minh mã cấp gỗ/BOM** | 4/16 profile GLT ACTIVE, có giá vốn và giá bán. Tên trong database ở dạng chung (“Đà …”), kích thước gồm 70×235, 70×280, 95×210 và 95×245; các dòng hoạt động chưa chứng minh profile nào tương ứng COL/GL8/GL10/GL12. Chiều dài ghi 1.000 mm, đơn vị M; cần xác minh cách ánh xạ và ý nghĩa đơn vị. |
| Tấm CLT: Spruce 3–5 lớp, dày 100 mm | **Chờ phê duyệt profile/BOM** | Có 50 profile CLT DRAFT, 0 ACTIVE; không tìm thấy profile 100 mm. Runtime nhận diện được nhóm workbook CLT, nhưng luồng chỉ lấy profile ACTIVE nên không thể chọn profile DRAFT để tính giá sản xuất. |
| Ván tấm khổ lớn `TD_SW_B01`–`TD_SW_B13`, 1220×2440 mm | **Chờ cấu hình sản phẩm** | Không có dòng PriceBank khớp mã và không có tham chiếu mã trong profile/BOM. Giá nguyên liệu thô (nếu tồn tại dưới mã khác) không phải giá bán/BOM của tấm thành phẩm. |
| Ván vách ghép một/hai lớp cán vân `TD_SW_P07`–`TD_SW_P11` | **Chờ cấu hình sản phẩm** | Không có dòng PriceBank khớp mã và không có tham chiếu mã trong profile/BOM. |
| Ván veneer đặc thù: Beech sọc Fig, Birdseye Maple, Cherry Burl, Ebony, Sycamore, v.v. | **Có một phần dữ liệu vật tư/profile; chưa xác minh độ phủ sản phẩm và BOM** | PriceBank có các dòng vật tư veneer ACTIVE được nhập từ nguồn (thường mã `SRC-*`, USD, đơn vị m²); có 48 dòng profile Indoor Wall/Ceiling ACTIVE có từ khóa veneer đặc thù trong tên sản phẩm/BOM. Tuy nhiên, không thấy mã sản phẩm B/P tương ứng. Cần xác minh mapping veneer–cốt ván, keo, hao hụt, sơn và giá bán trước khi coi là sản phẩm hoàn chỉnh. |

### Ảnh chụp PriceBank

- Tổng số dòng: **2.815**; ACTIVE: **2.806** (868 USD, 1.938 VND); DRAFT: **9**.
- Mã chính xác `TD_SW_B01–B13` và `TD_SW_P07–P11`: **0 dòng**.
- Có thể tồn tại dòng vật tư ACTIVE mang mã `SRC-*` hoặc tên nhập từ workbook. Đây là dữ liệu giá nguyên liệu, không chứng minh sản phẩm có profile/BOM đã được duyệt.
- [prisma/seed.ts](../prisma/seed.ts) là dữ liệu seed/demo (có vật tư cơ bản và các gói VTP), không phải danh mục sản xuất đầy đủ hoặc BOM định lượng phụ kiện theo từng họ sản phẩm. Seed không bổ sung mapping sản phẩm B/P còn thiếu.

## 2. Đối soát quy cách và biên kích thước

### Cách xử lý trong mã nguồn

- [productDimensions.ts](../src/server/services/productDimensions.ts) tính giới hạn kích thước từ profile đang hoạt động. Đây là khoảng giá trị suy ra từ dữ liệu, không phải ma trận quy cách sản phẩm đã được phê duyệt độc lập.
- [feasibilityEngine.ts](../src/server/services/feasibilityEngine.ts) phân loại yêu cầu thành `IN_SPEC`, `NON_STANDARD_WITHIN_RANGE`, `OUT_OF_SPEC` hoặc `UNCONFIGURED`. Quy cách không trùng chính xác cần Kỹ thuật thẩm định; gợi ý profile thay thế gần nhất chỉ được trả về cho trường hợp ngoài dải.
- [quotations.ts](../src/server/routes/quotations.ts) có logic tìm profile đang hoạt động gần nhất. Luồng báo giá nhiều dòng và luồng quy cách tùy chỉnh đánh dấu kích thước không trùng profile là `CUSTOM_SPEC_PENDING`, có thể tính giá tham khảo từ profile gần nhất, rồi chuyển RFQ sang bộ phận Kỹ thuật. Approval status được lưu là `PENDING_PRICING`; trạng thái API/hiển thị và status log có dấu `CUSTOM_SPEC_PENDING`.
- Nếu không có profile hoạt động phù hợp thì không có cơ sở an toàn để đưa ra giá gần đúng. Profile DRAFT không được dùng trong tìm kiếm profile hoạt động.

### Khoảng kích thước quan sát được trong profile hoạt động

Các giá trị dưới đây là **cực trị quan sát trong database**, không phải dung sai sản xuất đã duyệt hoặc mọi tổ hợp kích thước hợp lệ:

| Nhóm | Dày (mm) | Rộng (mm) | Dài (mm) | Ghi chú kiểm tra |
|---|---:|---:|---:|---|
| Ván sàn trong nhà | 12–18 | 92–195 | 1.200–1.800 | Chỉ là khoảng tổng quát; cần kiểm tra từng kết cấu/loại gỗ/hoàn thiện. |
| Ván vách/trần trong nhà | 9–11 | 97–200 | 5.128–10.869 | Cần xác minh nguồn và đơn vị của chiều dài. |
| Ván vách ngoài trời | 9–18 | 92–195 | 6.369–10.869 | Cần xác minh nguồn và đơn vị của chiều dài. |
| Decking ngoài trời | 21–27 | 85–120 | 8.130–10.753 | Dòng 21×85 thiếu chiều dài; các giá trị chiều dài khác cũng cần đối chiếu nguồn. |
| GLT | 70–95 | 210–280 | 1.000 | Chỉ có bốn profile hoạt động; chưa chứng minh mapping mã cấp gỗ/đơn vị. |
| CLT | Không có kích thước hoạt động | Không có kích thước hoạt động | Không có kích thước hoạt động | Cả 50 profile đều DRAFT; không có profile hoạt động 100 mm. |

**Hai trường hợp biên được yêu cầu**

- **Ván vách rộng 220 mm:** vượt giới hạn hoạt động quan sát được là 200 mm. Route có thể lấy profile gần nhất làm giá tham khảo và đánh dấu RFQ cần Kỹ thuật thẩm định; đây không phải giá sản xuất đã xác nhận.
- **Ván sàn dày 25 mm:** vượt giới hạn hoạt động quan sát được là 18 mm. Cách xử lý tương tự chỉ khi có profile hoạt động trong nhóm đó; nếu không có profile, kết quả phải là chưa cấu hình thay vì tự tạo giá.
- Mã nguồn không chứng minh mọi kết quả “gần nhất” đều là quy cách chuẩn hợp lý đã được duyệt. Việc khớp hiện dựa trên profile và khoảng dữ liệu theo nhóm; cần xác nhận profile cùng ngưỡng sai lệch chấp nhận được cho từng họ sản phẩm.

## 3. Đối soát hoàn thiện và vật tư thi công

### Logic hoàn thiện

- [`applyFinishingOption`](../src/server/services/costingEngine.ts#L137) với `"UNFINISHED"` đặt chi phí sơn bằng 0 và nhân công còn **6,0%**.
- Lựa chọn có hoàn thiện dùng nhân công **7,5%**; luồng tính báo giá dùng SXC **3,5%**.
- Luồng profile workbook chọn profile FINISHED cho lựa chọn có sơn và NONE cho lựa chọn không sơn. Database có cặp profile FINISHED/NONE đang hoạt động cho: Ván sàn (83 mỗi loại), Ván vách/trần trong nhà (62 mỗi loại), Decking ngoài trời (18 mỗi loại), Ván vách ngoài trời (25 mỗi loại).
- GLT có bốn profile hoạt động nhưng `finishType` để trống, không có biến thể NONE hoạt động; điều đó không chứng minh GLT có đủ lựa chọn có sơn/không sơn. CLT không có profile hoàn thiện hoạt động.
- `FINISHED_WITH_ACCESSORIES` cộng phụ kiện khi có mã SKU/số lượng được gửi tường minh; đây không phải BOM thi công được tự suy luận.

### Chênh lệch công thức cần ký xác nhận

[`calculateQuotationCosting`](../src/server/services/costingEngine.ts#L242) có các tỷ lệ nhân công 6,0%, 7,5% và SXC 3,5%, tính theo cơ sở giá mục tiêu trong phép tính hiện tại. Tài liệu cũ [02_BUSINESS_LOGIC.md](../docs/02_BUSINESS_LOGIC.md) mô tả nhân công và SXC là tỷ lệ trên gỗ + keo + sơn. BRD mới hơn ([13_BRD_TDH_FAST_ESTIMATION.md](../docs/13_BRD_TDH_FAST_ESTIMATION.md), OQ-01) ghi nhận Finance/Pricing cần phê duyệt định nghĩa 54% và mối liên hệ với nhân công, SXC, lợi nhuận gộp và EBIT. Vì vậy, các tỷ lệ đã có trong code nhưng chưa thể kết luận toàn bộ công thức yêu cầu đã được nghiệp vụ xác nhận.

### Dữ liệu phụ kiện

- PriceBank có các gói VTP hoạt động, trong đó VTP1/VTP2 gồm khung 23×42 mm cùng pát/vít inox 304; VTP3/VTP4 là gói 30×30 mm; VTP5/VTP6 là gói trần thả. Mã gói phải được gửi tường minh; engine không tự tính số lượng từ kích thước sản phẩm hoặc BOM theo từng họ.
- Có vật tư foam 3 mm hoạt động (`261-0000002`, đơn vị M); các dòng nhập nguồn khác cũng xuất hiện với đơn vị/tiền tệ khác. Cần cung cấp và xác nhận số lượng cũng như quy đổi đơn vị.
- Có vật tư Pát V và vít trong dữ liệu hoạt động, nhưng truy vấn theo tên không tìm thấy dòng PriceBank hoạt động cho khung 26×42 mm, len tường hoặc tắc kê/anchor. Không thể xem mô tả gói phụ kiện là phép tính số lượng độc lập.
- Route tra cứu/kiểm tra mã phụ kiện do người dùng gửi. Route không tự động thêm đầy đủ khung, pát, tắc kê, vít, foam và len vào mọi báo giá sản phẩm.

## 4. Các khoảng trống cần xử lý

1. **Mã sản phẩm catalog:** chưa có mapping giá/profile cho `TD_SW_B01–B13` và `TD_SW_P07–P11`.
2. **CLT:** tạo/duyệt profile 100 mm, gồm cấu tạo Spruce 3–5 lớp, BOM, cơ sở giá và chính sách hoàn thiện.
3. **GLT:** ánh xạ profile hoạt động sang COL/GL8/GL10/GL12; xác nhận ý nghĩa chiều dài 1.000 và đơn vị M; hoàn thiện các quy cách/BOM còn thiếu.
4. **Decking 21×85:** bổ sung/xác nhận chiều dài; kiểm tra chiều dài và đơn vị nguồn cho toàn bộ decking.
5. **Chiều dài vách/cladding:** đối chiếu giá trị lớn với cột workbook gốc và đơn vị mm dự kiến.
6. **Hoàn thiện:** thiết lập biến thể FINISHED/NONE hoạt động cho từng họ, đặc biệt GLT và CLT; xác nhận BOM hệ sơn UV/PU/ngoài trời.
7. **Phụ kiện:** lập BOM và định mức đã duyệt theo họ/quy cách (bao gồm 23×42 so với 26×42, pát, tắc kê, vít inox, foam và len tường) kèm quy đổi đơn vị. Tách rõ tra cứu SKU với tính BOM tự động.
8. **Công thức tài chính:** thống nhất cơ sở tỷ lệ trong [02_BUSINESS_LOGIC.md](../docs/02_BUSINESS_LOGIC.md) với code và OQ-01 trong BRD; phê duyệt định nghĩa Cost/Price cơ sở, nhân công, SXC và biên lợi nhuận.
9. **Ma trận quy cách:** công bố kích thước rời rạc cho phép và dung sai theo từng họ. Cực trị profile hiện tại chưa phải ma trận Thk×W×L đã được xác nhận.
10. **Kiểm thử nghiệm thu:** bổ sung test tích hợp/fixture đã xác minh cho từng họ và lựa chọn hoàn thiện; sự tồn tại của code/profile không đủ làm bằng chứng nghiệm thu.

## 5. Các test case đề xuất

Đây là test case đề xuất nghiệm thu, **chưa chạy trong đợt audit này**. Dùng database/fixture cô lập và ghi lại revision workbook/profile, tiền tệ/FX, giá trị kỳ vọng/thực tế và sai số cho phép.

| # | Trường hợp | Đầu vào | Kết quả kỳ vọng |
|---:|---|---|---|
| 1 | Ván sàn trong nhà chuẩn, có sơn | Chọn profile Ash/Oak 2 lớp ACTIVE chính xác từ fixture, dùng đúng kích thước lưu trong profile; FINISHED; số lượng xác định | Chọn đúng profile; không có cờ custom; có BOM hoàn thiện/sơn; nhân công 7,5% và SXC 3,5% theo cơ sở đã duyệt; hiển thị nguồn/revision profile. |
| 2 | Decking Pine chuẩn | Profile 27×90 ACTIVE chính xác với chiều dài đã xác nhận từ nguồn; FINISHED | Chọn đúng profile; không có cờ custom; dùng đúng baseline và phương án hoàn thiện. Chưa nghiệm thu nếu chiều dài/đơn vị nguồn chưa được đối chiếu. |
| 3 | Ván vách ngoài trời chuẩn | Chọn profile Pine/Ash Thermo S/D ACTIVE chính xác từ fixture; dùng kích thước lưu trong profile và lựa chọn hoàn thiện ngoài trời đã duyệt | Chọn đúng profile; dùng đúng profile hoàn thiện ngoài trời và baseline; kết quả có thể tái lập từ revision workbook/profile đã duyệt. |
| 4 | Ván vách ngoài dải | Rộng 220 mm, dày 9 mm, chiều dài hợp lệ khác và có profile tham chiếu hoạt động | Không khớp chính xác; có thể trả giá tham khảo từ profile gần nhất; bật `CUSTOM_SPEC_PENDING`/cờ provisional; RFQ chuyển Kỹ thuật, không phát hành như giá chuẩn. |
| 5 | Thiếu profile/sản phẩm chưa hỗ trợ | CLT Spruce 100 mm, 3 lớp; hoặc mã catalog `TD_SW_B01` | Không tự tạo giá từ vật tư thô hoặc profile DRAFT; trả trạng thái chưa cấu hình/bị chặn rõ ràng và yêu cầu bổ sung profile/BOM được duyệt. |

## 6. Tóm tắt ma trận

| Phạm vi | Kết quả database |
|---|---|
| Profile tính giá đang hoạt động | Tổng 403 trong sáu nhóm đã kiểm tra; CLT có 0 |
| PriceBank ACTIVE / DRAFT | 2.806 / 9 |
| Mã sản phẩm B01–B13 và P07–P11 khớp chính xác | 0 |
| Nhóm sản phẩm có đủ bằng chứng hỗ trợ 100% | 0 |
| Giá tham khảo gần nhất cho quy cách tùy chỉnh + thẩm định Kỹ thuật | Có trong code; giá chỉ mang tính tham khảo |
| Tự động tính đầy đủ BOM phụ kiện | Chưa có; cần cung cấp SKU/số lượng tường minh |

