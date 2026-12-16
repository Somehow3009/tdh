"""Generate the role-based system acceptance workbook for TDH Fast Estimation.

Run from the repository root:
    python scripts/create_tdh_mvp_test_matrix.py

The workbook is a QA execution aid, not a test report. Every test starts as
"Chưa chạy"; testers must record actual results and evidence before sign-off.
No application data or SQLite database is read or changed by this script.
"""

from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.table import Table, TableStyleInfo
from openpyxl.workbook.properties import CalcProperties


ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "docs" / "qa" / "TDH_MVP_Test_Matrix.xlsx"

NAVY = "17365D"
BLUE = "DCEAF7"
PALE = "F4F7FB"
WHITE = "FFFFFF"
INK = "1E293B"
MUTED = "64748B"
LINE = "D6E0EA"
GREEN = "E2F0D9"
AMBER = "FFF2CC"
RED = "FCE4D6"
PURPLE = "E4DFEC"
TEAL = "DDEBF7"
THIN = Side(style="thin", color=LINE)

CASE_HEADERS = [
    "Test Case ID", "Ưu tiên", "Loại kiểm thử", "Module / Req ID",
    "Kịch bản", "Role thực hiện", "Điều kiện tiên quyết", "Các bước thực hiện",
    "Dữ liệu đầu vào", "Kết quả mong đợi", "Trạng thái", "Kết quả thực tế",
    "Bằng chứng / RFQ ID", "Người kiểm thử", "Ngày kiểm thử", "Defect ID / Ghi chú",
]
STATUSES = ["Chưa chạy", "Đạt", "Không đạt", "Bị chặn", "Không áp dụng"]


def c(case_id, title, role, pre, steps, data, expected, ref, priority="P1", layer="E2E thủ công"):
    return [case_id, priority, layer, ref, title, role, pre, steps, data, expected,
            "Chưa chạy", "", "", "", "", ""]


SHEETS = [
    ("1_Sales", "Sales e-Form & vòng đời RFQ", [
        c("SA-001", "Đăng nhập và vào đúng Sales Portal", "SALES_STAFF", "Tài khoản Sales đang hoạt động.", "1) Đăng nhập. 2) Mở /sales.", "Tài khoản Sales hợp lệ", "Đăng nhập thành công; chỉ thấy chức năng Sales; không có trường Bearer token.", "FR-001, FR-003", "P0"),
        c("SA-002", "Nhập khách hàng doanh nghiệp và metadata dự án", "SALES_STAFF", "Đã đăng nhập Sales.", "1) Chọn Doanh nghiệp. 2) Chọn/gõ khách hàng. 3) Nhập dự án, địa điểm.", "Tên khách hàng mới; projectName; địa điểm", "Form giữ đúng customerType, customerName, projectName, địa điểm qua preview và RFQ đã lưu.", "FR-003"),
        c("SA-003", "Chọn khách hàng cá nhân cũ bằng autocomplete", "SALES_STAFF", "Có lịch sử khách hàng trong DB test.", "1) Chọn Cá nhân. 2) Gõ một phần tên. 3) Chọn kết quả.", "Tên một khách hàng có sẵn", "Gợi ý đúng; chọn được hoặc nhập tên mới; không tự ghi đè projectName.", "FR-003"),
        c("SA-004", "Chọn đủ 7 họ sản phẩm TDSW", "SALES_STAFF", "Catalog đã được nạp; ghi lại cấu hình catalog đang dùng.", "1) Mở danh sách nhóm sản phẩm. 2) Chọn lần lượt các họ.", "Flooring, indoor wall/ceiling, thermo outdoor wall, pine decking, ash decking, GLT, CLT", "Chỉ hiện họ sản phẩm có trong runtime catalog; lựa chọn tương thích và profile thiếu cấu hình được đánh dấu rõ.", "FR-003, Catalog"),
        c("SA-005", "Cascading bộ lọc gỗ, cấu trúc và profile", "SALES_STAFF", "Mỗi họ có profile test tương ứng.", "1) Chọn họ. 2) Chọn veneer/gỗ. 3) Kiểm tra cấu trúc và quy cách.", "Một profile CONFIGURED và một DRAFT", "Mỗi danh sách chỉ chứa lựa chọn liên quan; không hiển thị nhãn nguồn workbook rối; phân biệt profile trùng kích thước bằng thuộc tính thật.", "FR-003, UX"),
        c("SA-006", "Chọn mức hoàn thiện và xác nhận thay đổi costing", "SALES_STAFF", "Có profile đủ dữ liệu sơn và vật tư phụ.", "1) Chọn Ván mộc. 2) Tính. 3) Chọn Sơn hoàn thiện. 4) Chọn Sơn + VTP.", "UNFINISHED / FINISHED / FINISHED_WITH_ACCESSORIES", "Chưa sơn bỏ chi phí sơn và dùng labor 6%; hoàn thiện dùng labor 7.5%; VTP chỉ tính khi profile/giá thực có cấu hình.", "Costing R1, finishing"),
        c("SA-007", "Quy cách tiêu chuẩn hiển thị gọn và không trùng mơ hồ", "SALES_STAFF", "Catalog có nhiều phương án cùng kích thước.", "1) Chọn họ và gỗ. 2) Mở dropdown quy cách. 3) So sánh các nhãn.", "Danh sách có dimension trùng, core/finish khác", "Lựa chọn phân biệt được bằng thông tin cấu tạo có ý nghĩa; không lặp các dòng hoàn toàn giống nhau.", "UX, Catalog"),
        c("SA-008", "Tùy chỉnh Dày × Rộng × Dài trong dải", "SALES_STAFF", "Có guardrails/profile nguồn.", "1) Bật tùy chỉnh. 2) Nhập dimension hợp lệ. 3) Tính giá.", "Dimension thuộc dải; area > 0", "Kết quả dùng spec nhập; hiển thị đúng số lượng/đơn vị và feasibility; không đổi ngầm về profile khác.", "FR-003, Feasibility"),
        c("SA-009", "Tùy chỉnh ngoài chuẩn tạo giá tham khảo có cờ", "SALES_STAFF", "Có profile gần nhất đã cấu hình.", "1) Nhập dimension ngoài dải. 2) Tính. 3) Thử gửi/xuất.", "Dimension ngoài dải workbook", "Giá tham khảo được gắn nhãn tạm; trạng thái CUSTOM_SPEC_PENDING; cần Technical thẩm định; khóa xuất báo giá chính thức; không phát sinh giá giả.", "Feasibility, FR-003", "P0"),
        c("SA-010", "Kiểm tra đầu vào dimension và số lượng không hợp lệ", "SALES_STAFF", "Đã mở form.", "1) Nhập số âm, 0, chữ hoặc bỏ trống bắt buộc. 2) Tính/gửi.", "Area=0; dimension âm; multiplier không hợp lệ", "Client/API từ chối dữ liệu không hợp lệ bằng thông báo rõ; không tạo RFQ rác.", "NFR-003", "P0", "Negative"),
        c("SA-011", "Multiplier bị khóa trước khi tính giá", "SALES_STAFF", "Form mới, chưa có kết quả.", "1) Quan sát form trước tính. 2) Tính thành công. 3) Quan sát lại.", "Profile đã cấu hình", "Multiplier ẩn/disabled trước khi có base target; sau tính mới mở và mặc định 1.00.", "UX, Sales Multiplier", "P0"),
        c("SA-012", "Preview cấp duyệt với multiplier 1.00", "SALES_STAFF", "Profile baseline ≤54%, đơn <500M.", "1) Tính giá. 2) Để multiplier=1.00.", "Baseline ≤54%; multiplier 1.00; grand total <500M", "Preview AUTO_APPROVED khớp policy server và không lộ chi tiết giá vốn.", "FR-004", "P0"),
        c("SA-013", "Preview giảm giá nhẹ", "SALES_STAFF", "Profile baseline ≤54%, đơn <500M.", "1) Tính. 2) Nhập multiplier 0.95 rồi 0.97.", "Multiplier 0.95 và 0.97", "Preview ghi PENDING_SALES_MGR/Chị Dung; không báo Executive nếu không có trigger khác.", "FR-004", "P0"),
        c("SA-014", "Preview giảm giá sâu", "SALES_STAFF", "Có profile baseline đạt chuẩn.", "1) Tính. 2) Nhập multiplier 0.94.", "Multiplier 0.94", "Preview ghi PENDING_EXEC và giải thích chiết khấu sâu.", "FR-004", "P0"),
        c("SA-015", "Nhiều hạng mục bình đẳng trên cùng báo giá", "SALES_STAFF", "Có ít nhất hai profile cấu hình.", "1) Nhập hạng mục 1. 2) Thêm hạng mục 2 qua popup. 3) Sửa/xóa/thêm tiếp.", "Hai nhóm/gỗ/spec khác nhau; quantity và multiplier riêng", "Từng item hiển thị cùng cấp; form popup prefill khi sửa; tổng hợp không bỏ sót item và thao tác không làm đổi item khác.", "Multi-item lifecycle"),
        c("SA-016", "VAT và tổng tiền nhiều hạng mục", "SALES_STAFF", "RFQ có từ hai hạng mục.", "1) Tính. 2) Chọn VAT 8%. 3) Chuyển 10%. 4) Đối chiếu phép tính.", "Subtotal; VAT 8%/10%", "Subtotal = tổng thành tiền item; VAT tính đúng trên subtotal; grand total = subtotal + VAT; làm tròn VND nhất quán.", "Quotation totals", "P0"),
        c("SA-017", "Lưu RFQ giữ multiplier, cấu hình và snapshot", "SALES_STAFF", "Preview hợp lệ; test DB được phép ghi.", "1) Gửi RFQ. 2) Đọc lại detail/API. 3) So sánh input.", "Multiplier 0.97; customer/project; nhiều items", "Giá trị multiplier/item/customer/project đúng như gửi; version ban đầu và SLA được ghi; không bị reset về 1.00.", "FR-003, FR-006", "P0", "E2E + DB"),
        c("SA-018", "Tạo RFQ mới reset sạch trạng thái", "SALES_STAFF", "Đã có dữ liệu preview hoặc đang sửa RFQ.", "1) Bấm Tạo RFQ Mới. 2) Kiểm tra toàn bộ form và kết quả.", "RFQ cũ đã có customer, items, multiplier", "Form reset về trạng thái mới; không còn kết quả, khách hàng, item hoặc id cũ; không cần reload.", "Sales lifecycle"),
        c("SA-019", "Sửa RFQ cũ prefill và bắt buộc audit note", "SALES_STAFF", "Có RFQ được phép sửa.", "1) Bấm Sửa. 2) So sánh mọi field. 3) Bỏ trống lý do rồi lưu. 4) Nhập lý do và lưu.", "Thay area hoặc cấu trúc; audit note", "Form prefill 100%; thiếu lý do thì chặn; lưu tạo version/snapshot mới và chạy lại costing/approval.", "FR-006, Revision", "P0"),
        c("SA-020", "Sales masking trên e-Form và detail", "SALES_STAFF", "Có RFQ với costing details.", "1) Tính. 2) Mở detail. 3) Dùng DevTools xem payload API.", "RFQ có BOM/cost breakdown", "UI và JSON Sales không chứa chi phí NVL, labor, overhead, factory cost, margin, EBIT hoặc yield; chỉ hiện thông tin được phép.", "FR-001, FR-002", "P0", "Security"),
        c("SA-021", "Xuất PDF/Excel chỉ sau trạng thái được phép", "SALES_STAFF", "Có RFQ pending và RFQ approved/auto-approved.", "1) Mở từng RFQ. 2) Kiểm tra nút. 3) Thử endpoint trực tiếp.", "PENDING_EXEC; AUTO_APPROVED/APPROVED; CUSTOM_SPEC_PENDING", "Pending/custom bị khóa cả UI và server; trạng thái được phép xuất được file hợp lệ.", "FR-007", "P0", "Security + E2E"),
        c("SA-022", "Chốt/thua deal và bắt buộc lý do LOST", "SALES_STAFF", "RFQ đã được duyệt.", "1) Chốt WON. 2) Tạo RFQ khác và chọn LOST, bỏ lý do rồi nhập lý do.", "WON; LOST + lý do", "Chỉ RFQ approved được cập nhật; LOST không lưu nếu thiếu lý do; doanh thu thực nhận chỉ cộng WON.", "Win/Loss tracking"),
    ]),
    ("2_Technical", "Kỹ thuật & BOM Inspector", [
        c("TE-001", "Hàng đợi hiển thị RFQ ở công đoạn Kỹ thuật", "TECH_STAFF / TECH_MANAGER", "Có RFQ đang ở stage TECHNICAL.", "1) Mở Technical Portal. 2) Tìm RFQ theo mã.", "RFQ stage TECHNICAL", "RFQ xuất hiện đúng queue, ưu tiên quá hạn/sắp trễ; không hiện dữ liệu ngoài scope.", "FR-005, Stage SLA"),
        c("TE-002", "BOM lấy dữ liệu của đúng RFQ, không dùng mock", "TECH_STAFF", "RFQ có nhiều spec khác nhau.", "1) Mở BOM từng RFQ. 2) Đối chiếu dimensions, area, species, core, finish.", "Hai RFQ có cấu hình khác nhau", "BOM hiển thị đúng snapshot từng RFQ; không tái sử dụng dữ liệu của RFQ khác hoặc hardcode mẫu.", "FR-003, BOM" ,"P0"),
        c("TE-003", "Kiểm tra thể tích gỗ tinh/thô và Yield", "TECH_STAFF", "BOM flooring chi tiết có dimensions.", "1) Mở tab Phôi gỗ. 2) Tính lại thủ công từ công thức hiển thị.", "Area, thickness, yield từ snapshot", "Net volume = area × thickness/1000 theo unit convention; gross = net × yield; đơn vị m³ và số làm tròn đúng.", "BOM formula"),
        c("TE-004", "Kiểm tra keo, sơn, xử lý và VTP", "TECH_STAFF", "Profile có các cấu phần tương ứng.", "1) Mở các tab keo/sơn/phụ kiện. 2) Đối chiếu định mức và lượng.", "Glue norm, paint coverage/layers, treatment, VTP", "Tổng kg keo, diện tích/lớp sơn, H3/H4/Thermo và phụ kiện chỉ lấy từ dữ liệu BOM/profile thực; phần thiếu ghi rõ chưa cấu hình.", "BOM, source profiles", "P0"),
        c("TE-005", "Sáu họ chưa có BOM chi tiết không bị bịa", "TECH_STAFF", "Có RFQ thuộc họ chưa hỗ trợ BOM chi tiết.", "1) Mở BOM detail. 2) So sánh với costing snapshot.", "Indoor wall, outdoor wall, decking, GLT, CLT theo dữ liệu hiện có", "Hiện thông báo đang cập nhật BOM chi tiết; không sinh component/yield giả; giá tham khảo không bị trình bày như BOM đã xác nhận.", "BOM coverage", "P0"),
        c("TE-006", "Override yield/keo/sơn có preview trước khi lưu", "TECH_MANAGER", "RFQ cho phép chỉnh BOM; baseline snapshot tồn tại.", "1) Đổi yield/norm. 2) Xem delta. 3) Lưu phiên bản.", "Yield từ 3.20 thành 3.50; audit note nếu form yêu cầu", "Preview phản ánh đúng thay đổi; chỉ role được phép lưu; phiên bản/audit log ghi actor, thời gian, giá trị trước-sau; workflow được đánh giá lại.", "FR-006, Technical override", "P0"),
        c("TE-007", "Hoàn tất stage Kỹ thuật và handoff", "TECH_MANAGER", "RFQ ở stage TECHNICAL.", "1) Bấm Hoàn tất công đoạn. 2) Kiểm tra RFQ, log, notification.", "RFQ technical pending", "Đóng stage TECHNICAL, ghi duration/status log, chuyển PRICING và tạo thông báo cho Pricing; nút không lặp gây double handoff.", "FR-005, Stage handoff", "P0"),
        c("TE-008", "Kỹ thuật bị mask tài chính tại mọi API/UI", "TECH_STAFF / TECH_MANAGER", "Có RFQ tài chính đầy đủ.", "1) Gọi list/detail/costing/BOM/version API. 2) Mở UI và xem response JSON.", "RFQ đã tính giá", "Không trả/hiện giá bán, giá vốn, labor, overhead, margin, EBIT, currency amounts; chỉ dữ liệu kỹ thuật cần thiết.", "FR-001, security", "P0", "Security"),
        c("TE-009", "Technical role không thể sửa master hoặc duyệt tài chính trái quyền", "TECH_STAFF / TECH_MANAGER", "Tài khoản từng role.", "1) Thử gọi financial override, PriceBank write, approval và export.", "Token Technical", "Server trả 403/404 theo chính sách; không có thay đổi DB.", "RBAC", "P0", "Negative/API"),
        c("TE-010", "Theo dõi version history thay đổi BOM", "TECH_MANAGER", "RFQ đã được chỉnh tối thiểu một lần.", "1) Mở tab lịch sử. 2) So sánh phiên bản cũ/mới.", "v1.0 và v1.1", "Actor, thời điểm, note, field diff và BOM snapshot đúng; viewer không được sửa lịch sử.", "FR-006"),
    ]),
    ("3_Pricing", "Pricing Portal, Price Bank & financial override", [
        c("PR-001", "Pricing xem RFQ và bóc tách tài chính đầy đủ", "PRICING_STAFF", "RFQ đã qua Technical/handover.", "1) Mở RFQ detail. 2) Đối chiếu breakdown với saved snapshot.", "Costing profile có đầy đủ components", "Hiển thị các item, direct material, labor, overhead, factory cost, anchor ratio và giá chào đúng role; không sửa quyền Manager.", "Pricing detail"),
        c("PR-002", "Bóc tách phẳng công bằng cho tất cả item", "PRICING_MANAGER", "RFQ có ít nhất 2 items.", "1) Mở từng tab item. 2) Đối chiếu chi phí và tổng hợp.", "Items có cấu trúc/finishing khác nhau", "Mỗi item có breakdown riêng; tổng chân modal bằng tổng các item; không chỉ dùng item đầu.", "Multi-item costing", "P0"),
        c("PR-003", "Baseline 54% dùng đúng định nghĩa và giá gốc", "PRICING_MANAGER", "RFQ có direct material và base target price.", "1) Đọc detail. 2) Tính direct material/base target ×100.", "NVLVT direct; base target; multiplier bất kỳ", "Label giải thích đúng; tỷ lệ baseline không dùng giá đã nhân multiplier; giá trị raw và hiển thị làm tròn nhất quán.", "Business policy 54%", "P0"),
        c("PR-004", "Override yêu cầu audit note và tạo snapshot", "PRICING_MANAGER", "RFQ detail mở được.", "1) Sửa labor/SXC/FX/base unit cost. 2) Lưu trống note. 3) Lưu với note.", "Thông số override; note mô tả lý do", "Lưu trống bị chặn; lưu hợp lệ tạo version mới và snapshot; chỉ thay RFQ đó, không ghi đè Master Data.", "FR-006, Override", "P0"),
        c("PR-005", "Variance card đối chiếu trước/sau", "PRICING_MANAGER", "Có tối thiểu 2 version.", "1) Mở variance. 2) Tính chênh lệch VNĐ và % thủ công.", "Factory/base v1.0 và v1.1", "Delta có đúng dấu, đúng mẫu số, phản ánh tác động approval; không làm tròn trước khi quyết định.", "Financial override"),
        c("PR-006", "Override tài chính đánh giá lại đúng luồng duyệt", "PRICING_MANAGER", "RFQ dưới 500M và có route tests.", "1) Lưu override baseline đạt. 2) Lưu override vượt 54%. 3) Quan sát status/queue.", "Baseline ≤54 và >54; audit note", "≤54 giữ route phù hợp chính sách; >54 chuyển Executive; notification đúng người; preview và persisted status trùng nhau.", "FR-004, Approval policy", "P0"),
        c("PR-007", "Thêm SKU tùy chỉnh vào đúng item", "PRICING_MANAGER", "RFQ multi-item; SKU thật có trong PriceBank.", "1) Chọn item. 2) Thêm SKU/số lượng. 3) Tính lại.", "SKU tồn tại và SKU không tồn tại", "SKU hợp lệ cập nhật direct cost/base/variance/status và version; mã không tồn tại bị từ chối, không tự tạo đơn giá.", "PriceBank, Override", "P0"),
        c("PR-008", "Pricing hoàn tất stage và phát sinh route chính xác", "PRICING_MANAGER", "RFQ ở stage PRICING.", "1) Complete stage với ratio đạt. 2) Lặp với ratio vượt chuẩn/trigger khác.", "Baseline ratio ≤54 / >54; order totals", "Dừng stage Pricing; route Auto/ Sales Manager/Executive khớp policy dùng chung; log và notification đầy đủ.", "FR-004, Stage SLA", "P0"),
        c("PR-009", "Price Bank tìm kiếm, lọc nhóm và phân trang", "PRICING_STAFF", "PriceBank có dữ liệu đa nhóm.", "1) Search SKU/tên. 2) Filter nhóm. 3) Chuyển trang.", "SKU cụ thể; keyword; materialGroup", "Kết quả đúng filter, paging server-side không trùng/mất dòng; dữ liệu hiển thị đúng đơn vị/tiền tệ.", "FR-002, Price Bank"),
        c("PR-010", "Pricing Staff draft; Manager duyệt/publish", "PRICING_STAFF + PRICING_MANAGER", "Tài khoản hai cấp; SKU thử nghiệm.", "1) Staff tạo/sửa đề xuất. 2) Manager kiểm tra và duyệt. 3) Sales lookup.", "Giá vật tư test; trạng thái DRAFT/PENDING_APPROVAL", "Staff không tự publish; manager publish; Sales chỉ lookup giá ACTIVE/PUBLISHED; draft không ảnh hưởng tính giá.", "FR-002", "P0"),
        c("PR-011", "Price audit history lưu người sửa và giá cũ/mới", "PRICING_MANAGER", "SKU có lịch sử.", "1) Sửa giá. 2) Mở history. 3) So actor/time/value.", "Giá cũ và mới", "PriceHistory ghi user, timestamp, currency, unit và giá cũ/mới; không mất lịch sử khi cập nhật tiếp.", "Audit trail"),
        c("PR-012", "Import/export Excel Price Bank", "PRICING_MANAGER", "Có file test hợp lệ và file lỗi.", "1) Export và mở file. 2) Import file valid. 3) Import file malformed.", "XLSX có SKU; duplicate/thiếu cột", "Export mở được; import báo số dòng kết quả; duplicate/invalid được báo rõ, không âm thầm cập nhật sai; audit trail tạo theo quy định.", "FR-002, masters API"),
        c("PR-013", "Cập nhật Master FX và Cost/Price ratio", "PRICING_MANAGER", "System settings có giá trị hiện tại.", "1) Đọc settings. 2) Sửa FX/ratio. 3) Lưu. 4) Preview RFQ mới.", "FX và cost/price ratio hợp lệ/không hợp lệ", "Role Manager mới được lưu; validation chặn <=0/ngoài miền; cấu hình mới áp dụng quote mới, snapshot cũ không đổi.", "FR-002, SystemSetting", "P0"),
        c("PR-014", "Pricing export báo cáo costing theo item", "PRICING_MANAGER", "RFQ có multi-item và BOM/cost.", "1) Xem preview. 2) Export report. 3) Mở từng sheet.", "Một RFQ nhiều items", "Báo cáo chứa toàn bộ item và số liệu đối soát; file mở không lỗi; chỉ role được quyền nhận breakdown tài chính.", "Cost report"),
        c("PR-015", "Notification sau override tới đúng Sales tạo RFQ", "PRICING_MANAGER", "RFQ do Sales khác tạo.", "1) Lưu version override. 2) Đăng nhập Sales creator. 3) Mở notification.", "RFQ id, giá xưởng mới", "Thông báo tới đúng owner, mới nhất sắp xếp đúng; deep-link mở detail đã mask; Sales không thấy cost/margin.", "Notification, masking", "P0"),
        c("PR-016", "Pricing Staff không có quyền manager-only", "PRICING_STAFF", "Tài khoản staff.", "1) Gọi override, publish, settings update, approve exception.", "JWT PRICING_STAFF", "Các API manager-only trả 403; read access đúng thiết kế; không ghi thay đổi.", "RBAC", "P0", "Negative/API"),
    ]),
    ("4_Sales_Manager", "Sales Manager Dashboard & phê duyệt", [
        c("SM-001", "Xem toàn bộ RFQ Sales trong phạm vi phòng", "SALES_MANAGER", "RFQ do nhiều Sales tạo.", "1) Mở /sales-manager. 2) So danh sách với seed data.", "RFQ của Sales A/B và phòng khác", "Thấy RFQ Sales cùng phòng; không thấy dữ liệu phòng khác ngoài quyền; có thể xem detail.", "FR-001", "P0", "RBAC + UI"),
        c("SM-002", "Duyệt discount 5% đến dưới 1.00", "SALES_MANAGER", "RFQ PENDING_SALES_MGR, baseline đạt, <500M.", "1) Mở detail. 2) Duyệt. 3) Xem trạng thái/audit/export.", "Multiplier=0.95 và 0.97 ở các lần chạy", "Duyệt thành công; lưu actor/time; RFQ chuyển Approved theo workflow; Sales nhận trạng thái và được xuất khi đủ điều kiện.", "FR-004", "P0"),
        c("SM-003", "Từ chối hoặc yêu cầu sửa có lý do", "SALES_MANAGER", "RFQ PENDING_SALES_MGR.", "1) Từ chối trống lý do. 2) Nhập lý do và gửi.", "Rejection note", "Thiếu lý do bị chặn nếu policy yêu cầu; hợp lệ đổi status, log và notify đúng Sales creator; deep-link hỗ trợ sửa.", "FR-004, notifications"),
        c("SM-004", "Không thể duyệt RFQ thuộc Executive", "SALES_MANAGER", "RFQ PENDING_EXEC.", "1) Gọi approve API. 2) Kiểm tra UI action.", "Multiplier<0.95 hoặc baseline>54 hoặc ≥500M", "Không có quyền duyệt Executive case; API từ chối dù gọi trực tiếp.", "FR-004", "P0", "Negative/API"),
        c("SM-005", "Dashboard KPI/ranking team khớp RFQ dataset", "SALES_MANAGER", "Có RFQ nhiều owner/status.", "1) Mở dashboard. 2) Đối chiếu từng KPI với list/filter.", "Khoảng thời gian đã thống nhất", "Tổng, ranking, pending, SLA và win/loss được tính từ đúng phạm vi và mẫu số; không cộng duplicate.", "FR-008"),
        c("SM-006", "Bộ lọc, sort mới nhất và phân trang", "SALES_MANAGER", "Có trên một trang RFQ.", "1) Search, lọc status/date/SLA/Sales. 2) Sort createdAt DESC. 3) Chuyển trang.", "Search/code; filters; page/limit", "Server-side filter/sort đúng; mặc định mới nhất trước; không mất/nhân đôi dòng.", "RFQ history"),
        c("SM-007", "Hối thúc RFQ sắp trễ/quá hạn", "SALES_MANAGER", "RFQ stage SLA YELLOW/RED trong scope.", "1) Bấm Fast-Track. 2) Kiểm tra ưu tiên/log/notification.", "YELLOW và RED cases", "Action chỉ hiện khi điều kiện; flag priority và audit log cập nhật; nhân sự phụ trách nhận cảnh báo.", "SLA action"),
        c("SM-008", "Quản lý Sales ghi nhận WON/LOST", "SALES_MANAGER", "RFQ approved trong phòng.", "1) Ghi WON. 2) Ghi LOST thiếu và đủ lý do.", "WON; LOST reason", "Chỉ approved RFQ; LOST yêu cầu lý do; pipeline/recognized revenue cập nhật theo định nghĩa.", "Win/Loss"),
    ]),
    ("5_Executive", "Executive Dashboard & ngoại lệ", [
        c("EX-001", "Dashboard nhìn thấy RFQ mới ở mọi trạng thái", "EXECUTIVE", "Có RFQ mới hôm nay và từ các ngày trước.", "1) Mở /executive. 2) Chuyển tab All/Pending/Approved/WON/LOST.", "RFQ ở nhiều status và ngày", "Không bị bộ lọc ngày ẩn làm mất RFQ; tab và chi tiết status đúng; polling cập nhật mà không reload.", "FR-008, realtime", "P0"),
        c("EX-002", "KPI doanh thu thực nhận chỉ cộng WON", "EXECUTIVE", "Có WON, LOST, Approved và Pending RFQ.", "1) Đối chiếu summary API với danh sách. 2) Tính tổng thủ công.", "Nhiều trạng thái, nhiều giá trị", "Recognized Revenue = WON; Pipeline = approved/pending theo định nghĩa; Win Rate = WON/(WON+LOST), chú thích mẫu số.", "Analytics", "P0"),
        c("EX-003", "KPI, charts và filters đối soát nhau", "EXECUTIVE", "Có dữ liệu qua nhiều tháng/họ/status.", "1) Đối chiếu API summary và chart. 2) Lọc RFQ rồi kiểm tra drilldown.", "Revenue/status/SLA/monthly trends", "Biểu đồ và KPI dùng cùng nguồn/phạm vi; đơn vị/nhãn rõ; filter drilldown chính xác.", "FR-008"),
        c("EX-004", "Mở detail 360 và thấy lý do ngoại lệ chính xác", "EXECUTIVE", "RFQ có từng trigger approval.", "1) Click RFQ. 2) Kiểm tra trigger reason và metrics.", "0.97; 0.94; baseline>54; total≥500M", "Hiển thị các trigger thực tế, không gán nhầm quyền Sales Manager khi có trigger Executive; giá gốc/đề xuất/discount/ratio khớp snapshot.", "FR-004", "P0"),
        c("EX-005", "Duyệt Executive pending thành công", "EXECUTIVE", "RFQ PENDING_EXEC đang ở stage Executive.", "1) Approve. 2) Kiểm tra status, audit, notification, export.", "RFQ ngoại lệ pending", "Status APPROVED; actor/time lưu; Sales nhận notification; PDF/XLSX mở khóa theo policy; không còn validation lỗi state.", "FR-004", "P0"),
        c("EX-006", "Từ chối Executive và thông báo Sales", "EXECUTIVE", "RFQ PENDING_EXEC.", "1) Từ chối với note. 2) Đăng nhập Sales creator.", "Rejection note", "Status REJECTED, lý do/log đúng, Sales nhận thông báo và revision deep-link.", "FR-004, notification"),
        c("EX-007", "Executive xem full audit/version và cost detail", "EXECUTIVE", "RFQ có nhiều version và override.", "1) Mở tabs BOM, costing, history. 2) So dữ liệu snapshot.", "v1.0 và v1.1+", "Được xem đúng dữ liệu theo role; actor, time, diff, approval history nhất quán.", "FR-006"),
        c("EX-008", "Executive không duyệt ngoài ngưỡng pending", "EXECUTIVE", "RFQ AUTO_APPROVED/APPROVED/REJECTED.", "1) Gọi approve endpoint trực tiếp. 2) Kiểm tra UI.", "RFQ không PENDING_EXEC", "Server từ chối transition không hợp lệ; không ghi audit approval giả.", "State machine", "P0", "Negative/API"),
    ]),
    ("6_Admin_Auth", "Quản trị người dùng & xác thực", [
        c("AD-001", "Login hợp lệ theo role và chuyển đúng portal", "Tất cả 8 role", "Seed/deployment accounts sẵn sàng; credentials cấp riêng, không ghi vào workbook.", "1) Đăng nhập mỗi role. 2) Quan sát menu/route.", "SYSTEM_ADMIN, SALES_STAFF/MANAGER, TECH_STAFF/MANAGER, PRICING_STAFF/MANAGER, EXECUTIVE", "Mỗi role được route đúng; menu chỉ hiển thị chức năng được phép.", "FR-001, NFR-002", "P0"),
        c("AD-002", "Từ chối username/password sai và tài khoản khóa", "Tất cả role", "Có user active, inactive và thông tin login.", "1) Nhập sai mật khẩu. 2) Đăng nhập user disabled.", "Sai password; inactive user", "Không cấp JWT; lỗi thân thiện; không để lộ user tồn tại hay hash mật khẩu.", "NFR-002", "P0", "Negative"),
        c("AD-003", "First login bắt đổi mật khẩu", "User mới", "Admin tạo user có mustChangePassword.", "1) Đăng nhập bằng mật khẩu tạm. 2) Thử mở portal. 3) Đổi mật khẩu.", "Mật khẩu tạm và mật khẩu mới đạt policy", "Bắt buộc đổi trước khi dùng chức năng; password mới hoạt động; mật khẩu tạm hết hiệu lực.", "User provisioning", "P0"),
        c("AD-004", "Đổi mật khẩu yêu cầu current password và validate", "User đăng nhập", "Tài khoản không ở trạng thái reset.", "1) Gửi current password sai. 2) Gửi password yếu. 3) Đổi hợp lệ.", "Các bộ dữ liệu hợp lệ/không hợp lệ", "Sai/không đạt policy bị chặn; hash cập nhật; session behavior theo thiết kế.", "NFR-002"),
        c("AD-005", "Admin chỉ xem danh sách user phân trang/lọc", "SYSTEM_ADMIN", "Có user nhiều role/department/status.", "1) Mở /admin/users. 2) Lọc phòng ban, role, status. 3) Paginate.", "Page/limit/filter", "Danh sách và count khớp; không lộ passwordHash; filters server-side.", "Admin users"),
        c("AD-006", "Tạo user thủ công với role/manager hợp lệ", "SYSTEM_ADMIN", "Admin đang đăng nhập.", "1) Tạo user. 2) Đăng nhập bằng credential tạm trả về.", "Username, fullName, role, department, managerId", "Tạo đúng liên kết department/position/manager; mật khẩu tạm được cấp theo flow; mustChangePassword=true.", "User provisioning", "P0"),
        c("AD-007", "Chặn username trùng và dữ liệu role sai", "SYSTEM_ADMIN", "Đã có username test.", "1) Tạo duplicate. 2) Gửi role/dept mismatch. 3) Kiểm tra DB/API.", "Duplicate username; role không hợp lệ", "Validation rõ; không tạo bản ghi thứ hai hoặc phân quyền không khớp.", "Admin API", "P0", "Negative/API"),
        c("AD-008", "Tải template và import user Excel hợp lệ", "SYSTEM_ADMIN", "File template hiện hành tải được.", "1) Tải template. 2) Điền nhiều user. 3) Import.", "Rows có username/name/role/manager", "Template mở được; kết quả báo tổng thành công/thất bại từng dòng; không tiết lộ mật khẩu lâu dài.", "User Excel import"),
        c("AD-009", "Import user Excel từ chối file sai schema/độc hại", "SYSTEM_ADMIN", "Có bộ file malformed và quá dung lượng.", "1) Import file sai định dạng/thiếu cột/trùng dòng. 2) Quan sát phản hồi.", "CSV/EXE/empty/bad XLSX; duplicate", "Từ chối an toàn, không crash; không tạo partial users trái quy tắc; thông báo lỗi có thể xử lý.", "NFR-003", "P0", "Negative/Security"),
        c("AD-010", "Admin reset password và user dùng mật khẩu mới", "SYSTEM_ADMIN + User", "Tài khoản user có thể reset.", "1) Reset. 2) Dùng credential tạm. 3) Đổi password. 4) Thử credential cũ.", "Reset target user", "Credential tạm dùng được một lần theo chính sách; bắt đổi; password cũ không còn dùng; audit reset actor/time.", "User provisioning", "P0"),
        c("AD-011", "Khóa/mở khóa tài khoản", "SYSTEM_ADMIN", "Có user active và inactive.", "1) Khóa user. 2) Thử token/API và login. 3) Mở lại.", "User status active/disabled", "Tài khoản khóa không đăng nhập/truy cập tiếp; mở lại đúng quyền; không thể khóa Admin cuối cùng nếu policy ngăn.", "Admin API, auth", "P0"),
        c("AD-012", "Role thay đổi thu hồi quyền từ token cũ", "SYSTEM_ADMIN + user test", "Có token đăng nhập trước khi đổi role.", "1) Đổi role/department hoặc disable. 2) Gọi API bằng JWT cũ.", "JWT trước cập nhật user", "Server kiểm tra role hiện tại/trạng thái trong DB; token cũ không giữ quyền cũ sau thay đổi theo chính sách triển khai.", "NFR-002, auth middleware", "P0", "Security"),
        c("AD-013", "Non-admin bị chặn trang và API Admin", "SALES_STAFF / TECH_STAFF", "Đang có session non-admin.", "1) Truy cập /admin/users. 2) Gọi GET/POST/PATCH admin endpoints.", "JWT non-admin", "UI guard và server cùng từ chối; không sửa dữ liệu qua gọi thẳng API.", "RBAC", "P0", "Negative/Security"),
    ]),
    ("7_Workflow_SLA", "Workflow liên phòng ban, SLA & thông báo", [
        c("WF-001", "Stage SLA bắt đầu khi tạo RFQ", "SALES_STAFF", "Test env có clock UTC/ICT rõ ràng.", "1) Tạo RFQ. 2) Đối chiếu timestamps.", "createdAt, SLA tổng 48h, stage 12h", "deadline tính theo calendar hours đã chốt; stage TECHNICAL bắt đầu; timestamps ISO nhất quán và UI hiển thị ICT đúng.", "FR-005, stageSla", "P0"),
        c("WF-002", "Biên stage SLA 12h", "QA / Kỹ thuật", "Có unit/seed clock control hoặc test fixture.", "1) Kiểm tra còn đúng 12h, dưới 12h, 0h, quá hạn.", "12h; 11h59m; 0; negative remaining", "GREEN khi còn ≥12h; YELLOW khi còn >0 và <12h; RED khi ≤0; COMPLETE sau đóng stage.", "Stage SLA policy", "P0", "Boundary"),
        c("WF-003", "Handoff Technical sang Pricing dừng/khởi tạo đúng clock", "TECH_MANAGER", "RFQ ở Technical stage.", "1) Hoàn tất Technical. 2) Đối chiếu log và stage deadline.", "Một RFQ test", "Stage Technical có exit/duration; Pricing entry/start/deadline mới 12h; global 48h không reset; chỉ một handoff log.", "Stage handoff", "P0"),
        c("WF-004", "Pricing hoàn tất route theo approval policy", "PRICING_MANAGER", "RFQ ở Pricing stage và chuẩn bị đủ route cases.", "1) Complete lần lượt Auto, Sales Manager, Executive cases.", "Baseline/multiplier/total theo decision table", "Route/status và stage destination đúng từng trigger; không bỏ qua approval do stage completion.", "FR-004", "P0"),
        c("WF-005", "Chuyển Sales Manager rồi quay lại Sales/complete", "SALES_MANAGER", "RFQ PENDING_SALES_MGR.", "1) Duyệt. 2) Kiểm tra queue, log, stage SLA.", "Discount nhẹ", "Handoff tới đúng bộ phận; stage log/duration ghi đủ; export chỉ mở khi đã approved.", "Approval workflow"),
        c("WF-006", "Executive exception stage handoff và freeze khi hoàn tất", "EXECUTIVE", "RFQ PENDING_EXEC.", "1) Approve. 2) Kiểm tra completedAt, totalDuration, clock.", "Executive pending RFQ", "Approval đạt; stage hoàn tất; SLA không tiếp tục chạy; elapsed tổng từ RFQ start được lưu.", "FR-005", "P0"),
        c("WF-007", "Status log lưu transition và duration đúng", "Manager roles", "Một RFQ có nhiều lần handoff.", "1) Lấy status logs. 2) Tính exit-entry và so durationMinutes.", "RFQ stage history", "from/to department, entry/exit, duration và actor/note khớp thao tác; không có duration âm.", "RfqStatusLog"),
        c("WF-008", "Fast-track chỉ bật đúng điều kiện SLA", "Manager roles", "Có GREEN/YELLOW/RED fixtures.", "1) Thử fast-track từng status. 2) Gọi API trái điều kiện.", "GREEN; YELLOW; RED", "Action chỉ khả dụng khi gần hạn/quá hạn; audit/priority flag có; không đổi deadline giả nếu business không cho phép.", "SLA actions"),
        c("WF-009", "Executive override có role, lý do và log", "PRICING_MANAGER / EXECUTIVE", "Stage bị nghẽn và quá hạn.", "1) Thử bằng allowed/disallowed role. 2) Thử note trống/đủ. 3) Kiểm tra log.", "Overdue TECHNICAL/PRICING", "Chỉ role được phép; lý do theo policy; audit ghi actor/time; stage kết thúc/handoff đúng; không bỏ qua kiểm tra an toàn.", "SLA override", "P0"),
        c("WF-010", "Approval notification ưu tiên trên SLA alerts", "SALES_MANAGER / EXECUTIVE", "Có notifications approval và SLA cùng thời điểm.", "1) Mở notification center. 2) Sort và kiểm tra 10 item đầu.", "Approval + SLA alerts nhiều thời điểm", "Approval request được ưu tiên; thời gian mới nhất đúng trong nhóm; list giới hạn và tải thêm đúng.", "Notification UX"),
        c("WF-011", "Notification tabs, unread/read, timestamp", "Tất cả role", "Có read/unread notification.", "1) Chuyển Chưa đọc/Tất cả. 2) Đọc timestamp. 3) Đánh dấu đã đọc.", "Notifications nhiều ngày", "Unread count đúng; read vẫn còn ở lịch sử; nội dung human-readable; hiển thị thời gian ICT/relative rõ.", "Notification Center"),
        c("WF-012", "Deep-link mở RFQ đúng và đánh dấu đã đọc", "Tất cả role", "Có notification chứa rfqId.", "1) Click notification. 2) Theo dõi URL/modal và read state.", "Hai RFQ khác nhau", "Mở đúng detail RFQ; trạng thái read đổi; data masking vẫn theo role; không mở nhầm RFQ.", "Deep-link, RBAC", "P0"),
        c("WF-013", "Polling cập nhật UI không reload", "Sales/Managers/Executive", "Hai session hoặc hai trình duyệt cùng môi trường test.", "1) Tạo/cập nhật ở session A. 2) Chờ tối đa một chu kỳ polling. 3) Quan sát session B.", "Create, BOM save, approval", "Danh sách, badge và notification tự cập nhật; không trắng màn hình hoặc window.location.reload; không duplicate rows.", "Realtime UI"),
        c("WF-014", "Luồng từ Sales qua các phòng ban end-to-end", "Sales → Technical → Pricing → approver", "Môi trường QA/DB fixture tách biệt; account mỗi role.", "1) Sales tạo. 2) Technical hoàn tất. 3) Pricing rà soát/hoàn tất. 4) Approver quyết định. 5) Sales export.", "Một case AUTO và một case exception", "Mỗi bước đổi stage/status/version, notification và SLA đúng; cuối flow có export hợp lệ; không bỏ bước.", "E2E acceptance", "P0", "E2E"),
        c("WF-015", "Revision từ Sales chạy lại costing, approval và SLA", "SALES_STAFF", "RFQ REJECTED/DRAFT hoặc chỉnh được; history có.", "1) Deep-link/revise. 2) Prefill. 3) Nhập reason. 4) Save. 5) Đối chiếu snapshot.", "Thay spec/quantity/discount", "Version tăng đúng; snapshot cũ nguyên vẹn; policy tính lại; stage SLA reset đúng stage theo workflow; notify liên quan.", "FR-006, Revision", "P0", "E2E"),
    ]),
    ("8_Costing_Data", "Costing, profile data & feasibility", [
        c("CO-001", "Benchmark TC-001 flooring Oak 2-layer", "QA / Pricing", "PriceBank và costing profile đúng benchmark được import.", "1) Tính case. 2) So direct/factory/proposed với fixture chuẩn.", "13×100×600; poplar core; 150m²; benchmark TC-001", "So khớp expected trong docs/test fixture và rounding 5,000 VND; sai lệch ghi chính xác từng component.", "TC-001, FR-003", "P0", "Benchmark"),
        c("CO-002", "Benchmark TC-002 Ash 2-layer", "QA / Pricing", "Fixture benchmark TC-002 sẵn.", "Chạy calculation và đối chiếu số nguồn.", "12×100×1200; Thermo core; 150m²", "Direct/factory/proposed khớp benchmark; không dùng số ước lượng khi fixture không xác nhận.", "TC-002", "P0", "Benchmark"),
        c("CO-003", "Benchmark TC-003 Ash 3-layer", "QA / Pricing", "Fixture benchmark TC-003 sẵn.", "Chạy calculation và đối chiếu số nguồn.", "18×120×1200; Pine core; 150m²", "Kết quả khớp dữ liệu benchmark, nêu tolerance 0% nếu nguồn yêu cầu exact.", "TC-003", "P0", "Benchmark"),
        c("CO-004", "Benchmark TC-004 Solid Ash Thermo", "QA / Pricing", "Fixture benchmark TC-004 sẵn.", "Chạy calculation và đối chiếu số nguồn.", "12×90×1200; 150m²", "Cost/price khớp benchmark; công thức yield/thermo/sơn đối soát được.", "TC-004", "P0", "Benchmark"),
        c("CO-005", "Benchmark TC-005 Decking + VTP", "QA / Pricing", "Fixture source/price bank sẵn.", "Chạy calculation và so EXW, FX, phụ kiện, tổng.", "Decking Thermo 27mm + VTP1", "FX và VTP cộng đúng một lần; kết quả khớp workbook fixture.", "TC-005", "P0", "Benchmark"),
        c("CO-006", "Đối soát source profile với workbook R1", "Pricing/Technical", "4 workbook R1 import sẵn; lưu source worksheet/row.", "1) Chọn đại diện mỗi họ. 2) Đối chiếu input/output/line formula.", "4 R1 + GLT/CLT nếu đang bật runtime", "Giá, unit, currency, dims và baseline trace về đúng nguồn; ghi mọi profile thiếu dữ liệu thay vì gán giá.", "Workbook import"),
        c("CO-007", "Cốt/đế thay đổi thì direct cost thay đổi", "QA / Pricing", "Hai profile chỉ khác core/underlay có cấu hình.", "1) Tính không cốt/cốt H3/H4/Thermo/Plywood. 2) So BOM và direct cost.", "Giữ nguyên mặt, kích thước, area, finish", "Cốt được chọn làm thay đổi thành phần BOM/giá theo unit/yield thật; nếu thiếu giá thì UNCONFIGURED; không giữ giá không đổi âm thầm.", "Costing requirements", "P0"),
        c("CO-008", "Multi-item weighted cost, VAT và approval worst-case", "QA / Pricing", "Có hai item với risk khác nhau.", "1) Tính RFQ. 2) Đối chiếu subtotal, ratio, policy.", "Một item multiplier<0.95 hoặc baseline>54; total dưới/ngang 500M", "Tổng tiền cộng đủ; bất kỳ trigger cấp cao nào route toàn RFQ theo policy; không bỏ risk của item sau.", "Multi-item approval", "P0"),
        c("CO-009", "Baseline ratio boundary không bị làm tròn sai", "QA / Pricing", "Có fixture test sát ngưỡng.", "1) Tính ratio raw sát 54%. 2) Kiểm tra policy. 3) Kiểm tra UI hiển thị.", "53.999…%, 54.000…%, >54% nhỏ hơn một đơn vị hiển thị", "Quyết định dùng raw precision/epsilon nghiệp vụ đã chốt; làm tròn chỉ để hiển thị; không chuyển duyệt chỉ vì format thành 54.07 hoặc làm tròn lệch.", "Financial policy", "P0", "Boundary"),
        c("CO-010", "Rounding tiền, phần trăm và đa tiền tệ", "QA / Pricing", "Có currency rate Master và profile USD.", "1) Tính VND. 2) Đổi USD. 3) So roundVND/roundPercent.", "FX hiện hành; giá có phần thập phân", "Không lộ float noise; tiền VND là số nguyên theo rule; ratio 2 decimals; conversion rate đúng snapshot/master policy.", "mathUtils, currency"),
        c("CO-011", "Profile DRAFT/thiếu giá trả UNCONFIGURED an toàn", "SALES_STAFF", "Có profile thiếu ít nhất một component.", "1) Chọn profile. 2) Tính. 3) Kiểm tra UI/API và submit.", "Profile DRAFT/UNCONFIGURED", "Không crash; status rõ; chỉ rõ missing components; không tự bịa hay hiển thị kết quả như đã xác nhận.", "FR-003", "P0"),
        c("CO-012", "Feasibility trả A/B/C không giả giá", "SALES_STAFF + TECH_STAFF", "Catalog có profile gần nhất; có/không có plywood profile.", "1) Nhập out-of-spec. 2) Kiểm tra từng option A/B/C.", "A nearest standard; B engineered alternative; C custom request", "A chỉ giá từ profile thật; B priceable chỉ có nguồn phù hợp; C luôn chờ kỹ thuật; không tự nhân wastage không có nguồn.", "Feasibility engine", "P0"),
        c("CO-013", "Giá nguồn theo workbook giữ currency/rate riêng", "PRICING_MANAGER", "Có profile source USD và VND.", "1) Đọc profile snapshot. 2) Tính với baseline. 3) Thay Master FX cho RFQ mới.", "Source baseline FX và Master FX khác nhau", "Đối soát profile theo baseline workbook; runtime override chỉ dùng khi policy chọn; snapshot cũ không bị đổi ngược.", "ProductCostingProfile"),
    ]),
    ("9_API_Security", "API, RBAC, masking & data isolation", [
        c("API-001", "Health endpoint và server availability", "QA / Ops", "API server đang chạy.", "Gọi GET /api/health.", "Không cần token", "Trả status ok và không lộ cấu hình bí mật.", "NFR-003", "P1", "API"),
        c("API-002", "Login API success/failure và JWT claims", "QA", "Auth seed fixture có sẵn.", "1) POST /api/v1/auth/login hợp lệ. 2) Sai password. 3) Kiểm tra claims.", "Username/password test; tuyệt đối không ghi credential vào evidence", "Token hợp lệ có user/role/department/position cần thiết; password sai bị từ chối; response không trả hash.", "NFR-002", "P0", "API/Security"),
        c("API-003", "API từ chối token thiếu/sai/hết hạn", "QA", "Có protected endpoint.", "Gọi quotations/masters/users bằng no token, malformed, expired token.", "Bearer invalid/expired", "Trả 401 có JSON ổn định; không trả HTML stack trace hoặc thông báo lỗi parse JSON.", "NFR-002", "P0", "Negative/API"),
        c("API-004", "RBAC route matrix và write permissions", "QA", "Có token đủ role.", "Thử route theo permission matrix ở Overview: read/write/approve/export cho từng role.", "8 roles × nhóm endpoint", "Mỗi API theo allowlist; UI guard không được coi là lớp bảo mật duy nhất; forbidden trả 403.", "FR-001, API spec", "P0", "Security/API"),
        c("API-005", "Sales Staff chỉ đọc RFQ của mình", "SALES_STAFF", "Có RFQ của hai Sales users.", "1) GET list. 2) GET detail/version/cost detail id người khác.", "User A/B records", "List chỉ owner; record người khác trả 404/403 theo API policy; không leak qua search/export/revision.", "FR-001", "P0", "Security"),
        c("API-006", "Sales Manager chỉ đọc RFQ Sales department", "SALES_MANAGER", "Có RFQ thuộc Sales và phòng khác.", "Gọi list/detail/version bằng id các phòng.", "RFQ cross department", "Sales scope đúng; không mở record ngoài department.", "FR-001", "P0", "Security"),
        c("API-007", "Sales masking áp dụng trên mọi payload", "SALES_STAFF / SALES_MANAGER", "RFQ nhiều financial fields.", "Gọi list, detail, revisions, notification, export metadata, calculate/create response.", "Inspect raw JSON recursively", "Không có financial keys/values cấm; server-side mask được áp dụng, không chỉ ẩn CSS/UI.", "FR-001", "P0", "Security"),
        c("API-008", "Technical masking áp dụng trên mọi payload", "TECH_STAFF / TECH_MANAGER", "RFQ có financial data và BOM.", "Gọi list, detail, costing/BOM, versions, currency/settings API.", "Inspect nested JSON", "Không lộ giá bán, factory/direct costs, margin/EBIT, FX theo chính sách; BOM kỹ thuật cần thiết vẫn có.", "FR-001", "P0", "Security"),
        c("API-009", "Pricing Staff đọc cost nhưng không manager write", "PRICING_STAFF", "Có token staff.", "Gọi costing detail; sau đó override/settings/publish/approve.", "PRICING_STAFF JWT", "Read cost được; manager-only writes bị chặn.", "Pricing RBAC", "P0", "Security"),
        c("API-010", "Input validation và enum validation", "QA", "API hoạt động.", "Gửi invalid category/status/negative values/oversized payload.", "Malformed JSON, invalid fields", "400 JSON có field-level message; không 500, không ghi DB.", "NFR-003", "P0", "Negative/API"),
        c("API-011", "List filters, sort và paging server-side", "Manager/Executive", "Có fixture dataset đã biết.", "Gọi page/limit/search/status/SLA/date/price/sales filters và orderBy.", "Các query parameter độc lập và kết hợp", "Tổng/count/page/sort chính xác; giới hạn max limit; injection strings an toàn.", "API quotations list", "P1", "API/Security"),
        c("API-012", "Approval endpoint kiểm tra state và role", "QA", "Có pending từng cấp và non-pending.", "Approve bằng đúng/sai role; duplicate approve; state cũ.", "PENDING_EXEC/PENDING_SALES_MGR/APPROVED", "Chỉ đúng role + trạng thái + stage được duyệt; cập nhật atomic; duplicate/conflict không tạo audit giả.", "FR-004", "P0", "Security/API"),
        c("API-013", "Rate/error response không làm frontend parse crash", "QA", "API và frontend local.", "Gây backend unavailable/500/timeout. 2) Thử thao tác UI.", "ECONNREFUSED và JSON error", "UI báo lỗi tiếng Việt có thể xử lý; không hiện Unexpected token Internal S; retry không nhân bản mutation.", "Reliability", "P1", "Integration"),
        c("API-014", "Password hash, secret và log không bị lộ", "QA / Admin", "Có access log và response trace test.", "1) Kiểm tra API response/log. 2) Tìm password/JWT_SECRET/DATABASE_URL.", "Tài khoản test; secret giả lập không dùng production", "Không trả passwordHash, temp password cũ, JWT secret hoặc env; log không ghi plaintext credentials.", "NFR-002", "P0", "Security"),
    ]),
    ("10_Exports", "PDF / Excel Form BG & document preview", [
        c("EXD-001", "PDF preview hiển thị đúng trước khi tải", "SALES_STAFF", "RFQ approved và có data khách hàng.", "1) Bấm Xuất PDF. 2) Kiểm tra preview. 3) Xác nhận tải.", "RFQ approved", "Preview đúng RFQ/customer/items/price/status; tải chỉ sau confirm; không tải ngay khi mở preview.", "FR-007"),
        c("EXD-002", "PDF draft watermark và chặn export pending", "SALES_STAFF", "Có pending và approved RFQ.", "1) Thử export pending. 2) Preview draft nếu được phép. 3) Export approved.", "PENDING_*; AUTO_APPROVED/APPROVED", "Pending bị khóa theo policy hoặc watermark DRAFT nếu preview cho phép; bản official chỉ khi status cho phép; không bỏ qua server guard.", "FR-007", "P0"),
        c("EXD-003", "PDF Form BG header, customer/project, issuer", "SALES_STAFF", "Dữ liệu metadata đầy đủ.", "Xuất/mở PDF và đối chiếu header, mã form, ngày, khách hàng, dự án, Sales.", "RFQ metadata, KD-QT01-F03", "Thông tin đúng theo phiên bản Form BG được duyệt; ngày/hiệu lực/người lập không sai; Unicode hiển thị đúng.", "FR-007"),
        c("EXD-004", "PDF nhiều item, 10 cột và thông số Thk/W/L", "SALES_STAFF", "RFQ nhiều sản phẩm.", "Xuất PDF; đối chiếu từng item, quantity, unit price, subtotal.", "2+ items; dimensions; qty", "Đủ tất cả hạng mục; subtotal/VAT/grand total đúng; bảng không tràn lề/vỡ dòng.", "Form BG, multi-item", "P0"),
        c("EXD-005", "PDF thương mại, terms và chữ ký", "SALES_STAFF", "Có bản nội dung chính thức được phê duyệt.", "Kiểm tra từng trang và footer.", "12 điều khoản; chữ ký; watermark state", "Nội dung khớp bản chính thức được quản trị; không tự thêm điều khoản chưa duyệt; pagination/Unicode đạt.", "Form BG approval", "P0"),
        c("EXD-006", "Customer PDF không chứa costing nội bộ", "QA / Sales", "RFQ có cost breakdown.", "1) Xuất PDF. 2) Trích text/metadata và tìm financial fields.", "Factory cost, BOM costs, margin, EBIT", "Không có giá vốn, direct material, labor, overhead, margin, EBIT, FX nội bộ trong PDF khách hàng.", "FR-001, FR-007", "P0", "Security"),
        c("EXD-007", "Excel quote đa hạng mục và VAT", "SALES_STAFF", "RFQ có multi-item; trạng thái export được.", "Export XLSX, mở workbook, kiểm tra sheets/cells/formulas/values.", "Items; VAT 8% hoặc 10%; currency", "Workbook mở được; item values/totals chính xác; không lỗi công thức hoặc hiển thị float rác.", "FR-007", "P0"),
        c("EXD-008", "Excel currency và data masking đúng role", "SALES_STAFF / PRICING_MANAGER", "Có RFQ với VND/USD và cost data.", "Xuất customer quote và pricing costing report bằng role phù hợp.", "VND/USD; role Sales/Pricing", "Sales file chỉ có giá khách; Pricing report có chi tiết hợp quyền; tỷ giá và định dạng rõ; file không nhầm đơn vị.", "FR-001, FR-007", "P0", "Security"),
    ]),
    ("11_Release_NFR", "Release readiness, vận hành & trải nghiệm", [
        c("RL-001", "Cài đặt sạch từ lockfile", "QA / DevOps", "Clone QA sạch; không dùng node_modules cũ.", "1) npm ci. 2) prisma generate theo môi trường. 3) kiểm tra exit code.", "Lockfile commit; env QA mẫu không secret", "Dependencies cài xác định; không cần .env cá nhân; không sửa DB production.", "NFR-003", "P0", "Release"),
        c("RL-002", "TypeScript check và production build", "QA / DevOps", "Build env đủ biến cấu hình test.", "Chạy npx tsc --noEmit và npm run build; lưu log.", "Commit SHA + Node version", "Cả hai exit code 0; không lỗi compilation/route; warnings được ghi lại, không gọi là clean nếu còn warning.", "NFR-001", "P0", "Release"),
        c("RL-003", "Toàn bộ unit/benchmark tests", "QA", "DB fixture phù hợp; test command hiện hành.", "Chạy toàn bộ src/server/tests và ghi tổng pass/fail/skipped.", "TC-001–TC-005, services, security helpers", "Không có fail; test count/log được đính kèm; tách unit pass khỏi E2E acceptance.", "Testing strategy", "P0", "Automated"),
        c("RL-004", "E2E chạy trên DB riêng, không phá dữ liệu local", "QA / DevOps", "Có disposable test DB và seeded users.", "1) Xác nhận DATABASE_URL test. 2) Chạy E2E. 3) xác minh DB test dọn/restore.", "Database riêng, account QA", "Không chạy E2E trên DB người dùng/production; ghi browser, URL, screenshots, kết quả từng flow.", "NFR-003", "P0", "E2E/Release"),
        c("RL-005", "Khởi động API/Next và proxy ổn định", "QA / DevOps", "Port 4000 và 3000 khả dụng.", "1) Start server. 2) health check. 3) mở login/portal. 4) stop đúng process.", "API_PORT, Next dev/prod", "Không EADDRINUSE/ECONNRESET; frontend không parse HTML error thành JSON; port ownership rõ.", "Ops"),
        c("RL-006", "Backup/restore và SQLite integrity rehearsal", "DBA / QA", "Chỉ trên bản copy/QA DB; được phép thao tác.", "1) Backup. 2) integrity_check. 3) restore sang file test. 4) kiểm tra counts.", "DB copy, không phải production", "Backup đọc được; integrity_check=ok trước/sau; restore proof ghi nhận; tuyệt đối không chạy destructive ops trên DB gốc.", "NFR-003", "P0", "Release/Safety"),
        c("RL-007", "Kiểm tra cấu hình/secret và Git ignore", "QA / DevOps", "Working tree chuẩn bị deploy.", "1) Kiểm tra .env không tracked. 2) quét secret. 3) kiểm tra sample data ignore.", "Git status, .gitignore, env example", "Không có secret, DB/workbooks dữ liệu khách hàng ngoài ý muốn; tài liệu triển khai chỉ hướng dẫn secret manager.", "Security/Deployment", "P0", "Security"),
        c("RL-008", "Responsive, keyboard và ngôn ngữ", "QA", "Browser desktop/tablet; login đủ role.", "1) Test viewport. 2) đi form bằng keyboard. 3) kiểm tra label/focus/contrast/tiếng Việt.", "Sales, Pricing, Technical, Executive, Admin", "Không overflow gây mất thao tác; focus order hợp lý; nút có label; tiếng Việt UTF-8; status không chỉ dựa màu.", "NFR-001, UX"),
        c("RL-009", "Đo hiệu năng calculation/API/export", "QA / DevOps", "Staging có dữ liệu gần thực tế.", "1) Chạy tối thiểu 30 lần calculate/list. 2) ghi p50/p95 và error rate. 3) xuất PDF.", "Profile đã cấu hình; nhiều RFQ/SKU", "Báo cáo sample size, p50/p95 và lỗi; so mục tiêu engine <100ms, API <500ms, PDF <2s; không khẳng định pass nếu chưa đủ mẫu.", "NFR-001", "P1", "Performance"),
        c("RL-010", "Quan sát lỗi và recovery sau API/backend restart", "QA / Ops", "Staging và log được bật.", "1) Mô phỏng API restart/timeout. 2) Khôi phục server. 3) thử lại flow.", "Không dùng dữ liệu production", "UI thông báo lỗi, không mất dữ liệu đã lưu; polling phục hồi; retry mutation an toàn; log có request context nhưng không có secret.", "NFR-003", "P1", "Resilience"),
    ]),
]


TRACEABILITY = [
    ["FR-001", "RBAC, scope isolation, server-side masking", "01_REQUIREMENTS; 03_SYSTEM_ARCHITECTURE", "SA-020; TE-008; SM-001; AD-013; API-004–009; EXD-006/008", "P0"],
    ["FR-002", "Draft/approval/publish cho Master Data", "01_REQUIREMENTS; 02_BUSINESS_LOGIC", "PR-009–013; API-009; AD-005", "P0"],
    ["FR-003", "Sales e-form và costing parametric", "01_REQUIREMENTS; 02_BUSINESS_LOGIC", "SA-002–018; CO-001–013", "P0"],
    ["FR-004", "Unified approval policy và role approvals", "01_REQUIREMENTS; 02_BUSINESS_LOGIC", "SA-012–014; PR-003–008; SM-002–004; EX-004–006; WF-004–006; API-012", "P0"],
    ["FR-005", "SLA countdown, stage handoff, action", "00_PROJECT_BRIEF; 01_REQUIREMENTS", "TE-007; SM-007; WF-001–009; EX-003", "P0"],
    ["FR-006", "RFQ/master versioning và audit", "01_REQUIREMENTS; 04_DATA_MODEL", "SA-019; TE-006/010; PR-004/005; EX-007; WF-015", "P0"],
    ["FR-007", "PDF/Excel customer export", "01_REQUIREMENTS; 05_API_AND_INTEGRATIONS", "SA-021; EXD-001–008", "P0"],
    ["FR-008", "Portals, analytics, dashboards", "01_REQUIREMENTS; 06_UI_UX_SPECIFICATION", "SM-005/006; EX-001–003; PR-014; AD-005", "P1"],
    ["NFR-001", "Latency, responsive and availability", "01_REQUIREMENTS; 03_SYSTEM_ARCHITECTURE", "RL-005; RL-008/009/010; SA-011", "P1"],
    ["NFR-002", "Password, JWT, secrets, access control", "01_REQUIREMENTS", "AD-001–004/010–013; API-002–004/014; RL-007", "P0"],
    ["NFR-003", "Validation, database integrity, auditability", "01_REQUIREMENTS; 04_DATA_MODEL", "SA-010/017/019; AD-007–009; API-010/012; WF-007; RL-001/004/006", "P0"],
    ["Cost profiles", "Source workbook fidelity, currency, real data only", "08_TESTING_AND_ACCEPTANCE; import scripts", "CO-001–013; TE-002–005", "P0"],
]


def fill_title(ws, title, subtitle, last_col):
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=last_col)
    cell = ws.cell(1, 1, title)
    cell.fill = PatternFill("solid", fgColor=NAVY)
    cell.font = Font(name="Aptos Display", size=16, bold=True, color=WHITE)
    cell.alignment = Alignment(vertical="center")
    ws.row_dimensions[1].height = 32
    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=last_col)
    sub = ws.cell(2, 1, subtitle)
    sub.font = Font(name="Aptos", size=10, italic=True, color=MUTED)
    sub.alignment = Alignment(wrap_text=True, vertical="center")
    ws.row_dimensions[2].height = 32


def set_sheet_print(ws):
    ws.sheet_view.showGridLines = False
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_title_rows = "1:4"
    ws.page_margins.left = 0.25
    ws.page_margins.right = 0.25
    ws.page_margins.top = 0.5
    ws.page_margins.bottom = 0.5


def add_table(ws, name, ref, style="TableStyleMedium2"):
    table = Table(displayName=name, ref=ref)
    table.tableStyleInfo = TableStyleInfo(name=style, showFirstColumn=False,
                                          showLastColumn=False, showRowStripes=True,
                                          showColumnStripes=False)
    ws.add_table(table)


def make_case_sheet(wb, sheet_name, title, cases):
    ws = wb.create_sheet(sheet_name)
    fill_title(ws, title,
               "Chạy trên môi trường QA. Trạng thái mặc định là Chưa chạy; ghi kết quả, ảnh/log và Defect ID sau khi thực thi.",
               len(CASE_HEADERS))
    header_row = 4
    for col, label in enumerate(CASE_HEADERS, 1):
        cell = ws.cell(header_row, col, label)
        cell.fill = PatternFill("solid", fgColor=NAVY)
        cell.font = Font(name="Aptos", bold=True, color=WHITE, size=10)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = Border(bottom=THIN)
    ws.row_dimensions[header_row].height = 42
    for row_idx, case in enumerate(cases, header_row + 1):
        for col_idx, value in enumerate(case, 1):
            cell = ws.cell(row_idx, col_idx, value)
            cell.font = Font(name="Aptos", size=9, color=INK)
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.border = Border(bottom=THIN)
            if row_idx % 2 == 0:
                cell.fill = PatternFill("solid", fgColor=PALE)
        ws.row_dimensions[row_idx].height = 76
        ws.cell(row_idx, 1).font = Font(name="Aptos", size=9, bold=True, color=NAVY)
        ws.cell(row_idx, 2).alignment = Alignment(horizontal="center", vertical="top")
        ws.cell(row_idx, 11).fill = PatternFill("solid", fgColor=AMBER)
        ws.cell(row_idx, 15).number_format = "dd/mm/yyyy"
    end_row = header_row + len(cases)
    add_table(ws, "T_" + sheet_name.replace("_", ""), f"A{header_row}:P{end_row}")
    status_dv = DataValidation(type="list", formula1='"' + ",".join(STATUSES) + '"', allow_blank=False)
    status_dv.error = "Chọn một trạng thái trong danh sách."
    status_dv.errorTitle = "Trạng thái không hợp lệ"
    status_dv.prompt = "Chỉ chọn Đạt sau khi có kết quả và bằng chứng."
    status_dv.promptTitle = "Cập nhật kết quả QA"
    ws.add_data_validation(status_dv)
    status_dv.add(f"K{header_row + 1}:K{end_row}")
    for status, color in [("Đạt", GREEN), ("Không đạt", RED), ("Bị chặn", PURPLE), ("Không áp dụng", BLUE)]:
        ws.conditional_formatting.add(
            f"K{header_row + 1}:K{end_row}",
            FormulaRule(formula=[f'$K{header_row + 1}="{status}"'], fill=PatternFill("solid", fgColor=color)),
        )
    widths = [15, 10, 17, 22, 34, 23, 38, 46, 38, 52, 16, 40, 28, 20, 15, 30]
    for col, width in enumerate(widths, 1):
        ws.column_dimensions[ws.cell(header_row, col).column_letter].width = width
    ws.freeze_panes = "A5"
    ws.auto_filter.ref = f"A{header_row}:P{end_row}"
    set_sheet_print(ws)
    return ws


def make_overview(wb, total_cases):
    ws = wb.active
    ws.title = "0_Tong_quan"
    fill_title(ws, "TDH Fast Estimation — Ma trận nghiệm thu toàn hệ thống",
               "Phạm vi TDSW; gồm kiểm thử nghiệp vụ, phân quyền, bảo mật, costing, liên phòng ban, export và release. Đây là biểu mẫu thực thi, chưa phải kết quả nghiệm thu.", 7)
    for col, width in {"A": 27, "B": 33, "C": 62, "D": 25, "E": 25, "F": 25, "G": 18}.items():
        ws.column_dimensions[col].width = width
    headers = ["Mục", "Thông tin", "Hướng dẫn / tiêu chí", "Kết quả", "Người phụ trách", "Bằng chứng / ghi chú"]
    for col, value in enumerate(headers, 1):
        cell = ws.cell(4, col, value)
        cell.fill = PatternFill("solid", fgColor=NAVY)
        cell.font = Font(name="Aptos", bold=True, color=WHITE)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    rows = [
        ["Phạm vi", "Hệ thống TDH Fast Estimation", "Sales e-Form; 7 họ TDSW; Technical; Pricing & Price Bank; Sales Manager; Executive; Admin; API/RBAC; SLA/notifications; costing; PDF/Excel; deployment.", "", "", ""],
        ["Vai trò", "SYSTEM_ADMIN", "Quản trị user, import Excel, trạng thái tài khoản; không ghi mật khẩu thật vào workbook.", "", "", ""],
        ["Vai trò", "SALES_STAFF / SALES_MANAGER", "Sales Staff làm RFQ của mình; Sales Manager xem phạm vi Sales, phê duyệt giảm giá nhẹ và theo dõi team.", "", "", ""],
        ["Vai trò", "TECH_STAFF / TECH_MANAGER", "Xem BOM kỹ thuật; Manager được quyền override/hoàn tất stage theo policy. Kỹ thuật không được xem tài chính.", "", "", ""],
        ["Vai trò", "PRICING_STAFF / PRICING_MANAGER", "Staff thẩm định costing theo quyền; Manager quản lý Master Data, override RFQ, publish/duyệt.", "", "", ""],
        ["Vai trò", "EXECUTIVE", "Dashboard toàn hệ thống, xem ngoại lệ và duyệt/từ chối theo policy.", "", "", ""],
        ["Môi trường", "QA URL / API URL", "Điền URL của môi trường nghiệm thu. Không dùng production DB cho test ghi dữ liệu.", "", "", ""],
        ["Môi trường", "Commit / build / browser", "Ghi commit SHA, phiên bản build, browser/OS và thời điểm chạy.", "", "", ""],
        ["Môi trường", "DB test / seed", "Ghi đường dẫn DB disposable và phiên bản fixture; không ghi DATABASE_URL có secret.", "", "", ""],
        ["Tài khoản", "Tài khoản kiểm thử", "Dùng account QA theo từng role; credential trao đổi ngoài file này; không chụp/đính kèm password/token.", "", "", ""],
        ["Trạng thái", "Chưa chạy / Đạt / Không đạt / Bị chặn / Không áp dụng", "Chỉ chọn Đạt khi đã thực thi, có Actual Result và bằng chứng. Không suy ra pass từ unit tests.", "", "", ""],
    ]
    for i, row in enumerate(rows, 5):
        for j, value in enumerate(row, 1):
            cell = ws.cell(i, j, value)
            cell.font = Font(name="Aptos", size=10, bold=(j == 1), color=INK)
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.border = Border(bottom=THIN)
            if i % 2 == 0:
                cell.fill = PatternFill("solid", fgColor=PALE)
        ws.row_dimensions[i].height = 42 if i not in range(16, 20) else 30
    # Live counters by test sheet. D=count; E=not run; F=passed; G=failed+blocked.
    for row, (sheet_name, _, cases) in enumerate(SHEETS, 18):
        escaped = "'" + sheet_name + "'"
        last = 4 + len(cases)
        ws.cell(row, 1, sheet_name.replace("_", " "))
        ws.cell(row, 2, len(cases))
        ws.cell(row, 3, "Sheet test cases")
        ws.cell(row, 4, f"=COUNTA({escaped}!A5:A{last})")
        ws.cell(row, 5, f'=COUNTIF({escaped}!K5:K{last},"Chưa chạy")')
        ws.cell(row, 6, f'=COUNTIF({escaped}!K5:K{last},"Đạt")')
        ws.cell(row, 7, f'=COUNTIF({escaped}!K5:K{last},"Không đạt")+COUNTIF({escaped}!K5:K{last},"Bị chặn")')
    # Keep detailed live-counter rows compact and visible below the guidance section.
    ws.cell(17, 1, "Bảng đếm theo sheet")
    for col, value in enumerate(["Sheet", "Số case", "Loại", "Tổng", "Chưa chạy", "Đạt", "Fail/Block"], 1):
        ws.cell(17, col, value)
        ws.cell(17, col).fill = PatternFill("solid", fgColor=NAVY)
        ws.cell(17, col).font = Font(name="Aptos", bold=True, color=WHITE)
    ws.row_dimensions[17].height = 28
    add_table(ws, "T_OverviewCounts", f"A17:G{17 + len(SHEETS)}")
    summary_header = 30
    ws.cell(summary_header, 1, "TỔNG HỢP NGHIỆM THU")
    ws.merge_cells(start_row=summary_header, start_column=1, end_row=summary_header, end_column=3)
    ws.cell(summary_header, 1).fill = PatternFill("solid", fgColor=NAVY)
    ws.cell(summary_header, 1).font = Font(name="Aptos", bold=True, color=WHITE)
    summary = [
        ["Tổng số ca", f"=SUM(D18:D{17 + len(SHEETS)})"],
        ["Chưa chạy", f"=SUM(E18:E{17 + len(SHEETS)})"],
        ["Đạt", f"=SUM(F18:F{17 + len(SHEETS)})"],
        ["Không đạt / Bị chặn", f"=SUM(G18:G{17 + len(SHEETS)})"],
    ]
    for r, (label, formula) in enumerate(summary, summary_header + 1):
        ws.cell(r, 1, label)
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=3)
        ws.cell(r, 4, formula)
        ws.cell(r, 4).number_format = "0"
        for col in (1, 4):
            ws.cell(r, col).font = Font(name="Aptos", bold=True, color=INK)
            ws.cell(r, col).alignment = Alignment(vertical="center")
            ws.cell(r, col).border = Border(bottom=THIN)
    # Workbook-wide policy baselines and known sign-off dependencies.
    policy_start = 36
    ws.merge_cells(start_row=policy_start, start_column=1, end_row=policy_start, end_column=6)
    ws.cell(policy_start, 1, "CÁC MỐC NGHIỆP VỤ VÀ ĐIỀU KIỆN TRƯỚC KHI SIGN-OFF")
    ws.cell(policy_start, 1).fill = PatternFill("solid", fgColor=NAVY)
    ws.cell(policy_start, 1).font = Font(name="Aptos", bold=True, color=WHITE)
    notes = [
        ["Approval anchor", "Baseline Cost/Price = Direct Material Cost / Base Target Price, trước Sales Multiplier. Tất cả Preview, create, revise, override và handoff phải cùng một policy.", "Ngưỡng: ≤54%; multiplier ≥1.00 auto (trừ đơn ≥500M); 0.95≤multiplier<1.00 Sales Manager; <0.95, baseline >54% hoặc total ≥500M Executive."],
        ["SLA", "SLA tổng 48 giờ liên tục; mỗi stage 12 giờ. Stage xanh khi còn ≥12h, vàng khi còn >0 và <12h, đỏ khi ≤0; hoàn tất thì freeze.", "Nếu doanh nghiệp phê duyệt ngưỡng global khác, cập nhật trước khi sign-off; docs cũ có mô tả đèn 24h/12h chưa hoàn toàn đồng nhất."],
        ["Costing scope", "Chỉ dùng TDSW profile có dữ liệu nguồn đã cấu hình; thiếu thành phần thì UNCONFIGURED hoặc provisional, không tự tạo giá.", "Đối chiếu các benchmark TC-001…TC-005 bằng fixture/workbook nguồn có version."],
        ["Official form", "Xác minh Form BG KD-QT01-F03, 12 điều khoản, hiệu lực 30/90 ngày, người ký và watermark với bản được phê duyệt hiện hành.", "Không coi điều khoản chưa xác nhận là nội dung chính thức."],
        ["Seed & user count", "Kiểm tra đủ coverage role theo môi trường; số account seed không phải tiêu chí production cố định.", "Không đưa password mặc định vào workbook hoặc screenshots."],
        ["Approval gate", "Release sign-off chỉ khi mọi P0 pass hoặc có chấp thuận ngoại lệ bằng văn bản; không có lỗi Sev-1/Sev-2 về cost, privacy, approval hoặc data loss.", "Ca Bị chặn phải có owner, ngày xử lý và quyết định."],
    ]
    for i, row in enumerate(notes, policy_start + 1):
        ws.cell(i, 1, row[0])
        ws.merge_cells(start_row=i, start_column=2, end_row=i, end_column=4)
        ws.cell(i, 2, row[1])
        ws.merge_cells(start_row=i, start_column=5, end_row=i, end_column=6)
        ws.cell(i, 5, row[2])
        for col in (1, 2, 5):
            cell = ws.cell(i, col)
            cell.font = Font(name="Aptos", size=10, bold=(col == 1), color=INK)
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.border = Border(bottom=THIN)
            if i % 2:
                cell.fill = PatternFill("solid", fgColor=PALE)
        ws.row_dimensions[i].height = 56
    signoff_row = 44
    ws.merge_cells(start_row=signoff_row, start_column=1, end_row=signoff_row, end_column=6)
    ws.cell(signoff_row, 1, "KÝ XÁC NHẬN NGHIỆM THU")
    ws.cell(signoff_row, 1).fill = PatternFill("solid", fgColor=NAVY)
    ws.cell(signoff_row, 1).font = Font(name="Aptos", bold=True, color=WHITE)
    signers = ["Đại diện Sales", "Trưởng phòng Kỹ thuật", "Trưởng phòng Báo giá", "Sales Manager", "Executive", "System Admin / IT"]
    for i, label in enumerate(signers, signoff_row + 1):
        ws.cell(i, 1, label)
        ws.cell(i, 2, "Họ tên:")
        ws.merge_cells(start_row=i, start_column=3, end_row=i, end_column=4)
        ws.cell(i, 3, "")
        ws.cell(i, 5, "Ngày / chữ ký:")
        ws.cell(i, 6, "")
        for col in range(1, 7):
            ws.cell(i, col).alignment = Alignment(vertical="center", wrap_text=True)
            ws.cell(i, col).border = Border(bottom=THIN)
        ws.row_dimensions[i].height = 27
    ws.freeze_panes = "A5"
    set_sheet_print(ws)


def make_traceability(wb):
    ws = wb.create_sheet("12_Traceability")
    headers = ["Req ID", "Yêu cầu", "Tài liệu nguồn", "Test Case ID liên quan", "Ưu tiên nghiệm thu", "Trạng thái coverage"]
    fill_title(ws, "Requirement Traceability — từ yêu cầu đến bằng chứng", "Dùng để nhận diện yêu cầu chưa có test và giữ liên kết giữa tài liệu, ca kiểm thử và sign-off.", len(headers))
    for col, value in enumerate(headers, 1):
        cell = ws.cell(4, col, value)
        cell.fill = PatternFill("solid", fgColor=NAVY)
        cell.font = Font(name="Aptos", bold=True, color=WHITE)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    for row_idx, row in enumerate(TRACEABILITY, 5):
        for col_idx, value in enumerate(row, 1):
            cell = ws.cell(row_idx, col_idx, value)
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.border = Border(bottom=THIN)
            if row_idx % 2 == 0:
                cell.fill = PatternFill("solid", fgColor=PALE)
        ws.cell(row_idx, 6, "Có test ID — chờ thực thi")
        ws.row_dimensions[row_idx].height = 54
    end = 4 + len(TRACEABILITY)
    add_table(ws, "T_Traceability", f"A4:F{end}")
    for col, width in enumerate([18, 42, 40, 58, 20, 28], 1):
        ws.column_dimensions[ws.cell(4, col).column_letter].width = width
    ws.freeze_panes = "A5"
    set_sheet_print(ws)


def make_defect_log(wb):
    ws = wb.create_sheet("13_Defects_Signoff")
    headers = ["Defect ID", "Test Case ID", "Severity", "Mô tả lỗi", "Bước tái hiện", "Kết quả mong đợi", "Kết quả thực tế", "Owner", "Trạng thái", "Ngày mở", "Ngày đóng", "Bằng chứng / Link"]
    fill_title(ws, "Defect Log & quyết định sign-off", "Ghi mọi lỗi phát hiện trong nghiệm thu. Không xóa lỗi đã đóng; cập nhật trạng thái và bằng chứng retest.", len(headers))
    for col, value in enumerate(headers, 1):
        cell = ws.cell(4, col, value)
        cell.fill = PatternFill("solid", fgColor=NAVY)
        cell.font = Font(name="Aptos", bold=True, color=WHITE)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    for row in range(5, 25):
        for col in range(1, len(headers) + 1):
            ws.cell(row, col).border = Border(bottom=THIN)
            ws.cell(row, col).alignment = Alignment(vertical="top", wrap_text=True)
            if row % 2 == 0:
                ws.cell(row, col).fill = PatternFill("solid", fgColor=PALE)
    add_table(ws, "T_DefectLog", "A4:L24")
    severity = DataValidation(type="list", formula1='"Sev-1,Sev-2,Sev-3,Sev-4"', allow_blank=True)
    status = DataValidation(type="list", formula1='"Open,In Progress,Ready for Retest,Closed,Accepted Risk"', allow_blank=True)
    ws.add_data_validation(severity)
    ws.add_data_validation(status)
    severity.add("C5:C24")
    status.add("I5:I24")
    for col, width in enumerate([15, 18, 14, 46, 40, 38, 42, 20, 20, 15, 15, 34], 1):
        ws.column_dimensions[ws.cell(4, col).column_letter].width = width
    ws.freeze_panes = "A5"
    set_sheet_print(ws)


def main():
    wb = Workbook()
    total_cases = sum(len(cases) for _, _, cases in SHEETS)
    make_overview(wb, total_cases)
    for sheet_name, title, cases in SHEETS:
        make_case_sheet(wb, sheet_name, title, cases)
    make_traceability(wb)
    make_defect_log(wb)
    wb.properties.title = "TDH Fast Estimation — System Acceptance Test Matrix"
    wb.properties.subject = "Comprehensive role-based system acceptance test workbook"
    wb.properties.creator = "TDH QA"
    wb.properties.description = "Executable QA matrix. All cases start as Chưa chạy; results must be supported by evidence."
    wb.calculation = CalcProperties(calcMode="auto", fullCalcOnLoad=True, forceFullCalc=True)
    wb.save(OUTPUT)

    # Re-open the generated file to catch invalid workbook structures early.
    check = load_workbook(OUTPUT, read_only=False, data_only=False)
    generated_cases = sum(check[name].max_row - 4 for name, _, _ in SHEETS)
    assert generated_cases == total_cases, (generated_cases, total_cases)
    assert check.sheetnames[0] == "0_Tong_quan"
    assert all(check[name].cell(row, 11).value == "Chưa chạy"
               for name, _, cases in SHEETS
               for row in range(5, 5 + len(cases)))
    print(f"Created: {OUTPUT}")
    print(f"Sheets: {len(check.sheetnames)} ({', '.join(check.sheetnames)})")
    print(f"Acceptance cases: {total_cases}")
    print("Initial case status: Not Run (Chua chay)")


if __name__ == "__main__":
    main()
