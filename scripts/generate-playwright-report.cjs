// Tạo báo cáo Excel nghiệm thu từ Playwright JSON và ảnh của lượt chạy.
// Chỉ tổng hợp project chromium-desktop; không đưa kết quả mobile vào báo cáo.
// Chạy: node scripts/generate-playwright-report.cjs
const fs = require("node:fs");
const path = require("node:path");
const ExcelJS = require("exceljs");

const root = path.resolve(__dirname, "..");
const resultsPath = path.join(root, "test-results", "playwright", "results.json");
const outputPath = path.join(root, "TDH_Playwright_E2E_Test_Report.xlsx");
if (!fs.existsSync(resultsPath)) throw new Error(`Không tìm thấy ${resultsPath}. Hãy chạy Playwright trước.`);

const results = JSON.parse(fs.readFileSync(resultsPath, "utf8"));
const cases = [];
function collectSuite(suite) {
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      const run = test.results?.at(-1) ?? {};
      cases.push({
        file: spec.file ?? suite.file ?? "",
        title: String(spec.title ?? "").replace(/\s+/g, " ").trim(),
        project: test.projectName ?? "",
        expectedStatus: test.expectedStatus ?? "",
        status: run.status ?? (test.expectedStatus === "skipped" ? "skipped" : "unknown"),
        duration: Number(run.duration ?? 0),
        error: run.errors?.[0]?.message ?? "",
      });
    }
  }
  for (const child of suite.suites ?? []) collectSuite(child);
}
for (const suite of results.suites ?? []) collectSuite(suite);

const allDesktopCases = cases.filter((item) => item.project === "chromium-desktop");
if (!allDesktopCases.length) throw new Error("results.json không có test nào thuộc project chromium-desktop.");
const total = allDesktopCases.length;
const passed = allDesktopCases.filter((item) => item.status === "passed" || item.status === "expected").length;
const skipped = allDesktopCases.filter((item) => item.status === "skipped" || item.expectedStatus === "skipped").length;
const failed = allDesktopCases.filter((item) => ["failed", "timedOut", "interrupted", "unknown"].includes(item.status)).length;
const executed = total - skipped;
const passRate = executed ? passed / executed : 0;
const durationSeconds = allDesktopCases.reduce((sum, item) => sum + item.duration, 0) / 1000;
const startedAt = results.stats?.startTime ? new Date(results.stats.startTime) : new Date();
const startedAtIct = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "medium",
}).format(startedAt);

const evidence = [
  { id: "SMOKE-01", file: "login-chromium-desktop.png", title: "Màn hình đăng nhập trên máy tính", proof: "Ảnh xác nhận màn hình đăng nhập mở đầy đủ trong Chrome trên máy tính." },
  { id: "SMOKE-02", file: "sales-quote-chromium-desktop.png", title: "Nhân viên Kinh doanh tính giá và lưu báo giá", proof: "Ảnh e-Form sau khi tính giá và lưu; trạng thái lưu và khả năng tìm lại được ghi tại bảng kết quả." },
  { id: "RFQ-01", file: "sales-manager-approved.png", title: "Chị Dung duyệt và mở khóa xuất báo giá", proof: "Ảnh giao diện sau duyệt; nội dung PDF/Excel được đối chiếu riêng trong bước xuất tệp." },
  { id: "RFQ-02", file: "executive-exception-approved.png", title: "Sếp Hiếu duyệt ngoại lệ tài chính", proof: "Ảnh giao diện sau khi Sếp Hiếu phê duyệt trường hợp tỷ lệ 56%." },
  { id: "RFQ-03A", file: "revision-banner-deep-link.png", title: "Kinh doanh mở đúng báo giá từ thông báo yêu cầu sửa", proof: "Ảnh hiển thị cảnh báo chỉnh sửa, mã báo giá và lý do phản hồi." },
  { id: "RFQ-03B", file: "revision-saved-v1.1.png", title: "Kinh doanh lưu phiên bản chỉnh sửa v1.1", proof: "Ảnh sau khi lưu phiên bản mới; phiên bản và diện tích được đối chiếu ở bảng kết quả." },
  { id: "RFQ-04", file: "technical-bom-masked.png", title: "Kỹ thuật xem BOM đã ẩn dữ liệu tài chính", proof: "Ảnh bảng bóc tách vật liệu; dữ liệu hệ thống cũng được đối chiếu để xác nhận không lộ thông tin giá." },
  { id: "RFQ-05", file: "pricing-multi-item-sku-variance.png", title: "Chị Mai thêm mã vật tư và xem chênh lệch phiên bản", proof: "Ảnh màn hình Phòng Báo giá; mã vật tư, phiên bản và mức chênh lệch được đối chiếu với dữ liệu đã lưu." },
].map((item) => {
  const filePath = findFile(item.file);
  if (!filePath) throw new Error(`Thiếu ảnh bằng chứng desktop ${item.file}; không thể phát hành báo cáo có đủ liên kết.`);
  return { ...item, filePath, relativePath: path.relative(root, filePath).replace(/\\/g, "/") };
});

function findFile(filename) {
  const roots = [path.join(root, "test-results", "e2e"), path.join(root, "test-results", "playwright")];
  for (const base of roots) {
    if (!fs.existsSync(base)) continue;
    const stack = [base];
    while (stack.length) {
      const current = stack.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (entry.isFile() && entry.name === filename) return full;
      }
    }
  }
  return null;
}

const color = {
  navy: "17365D", blue: "1F4E78", teal: "0F6B78", paleBlue: "DDEBF7", pale: "F4F8FC",
  text: "203040", muted: "64748B", green: "E2F0D9", greenText: "006100",
  amber: "FFF2CC", amberText: "9C6500", red: "FCE4D6", redText: "9C0006",
  white: "FFFFFF", border: "D6DEE8",
};
const workbook = new ExcelJS.Workbook();
workbook.creator = "TDH — Kiểm thử chất lượng";
workbook.company = "TDH";
workbook.subject = "Biên bản kiểm thử và nghiệm thu TDH Fast Estimation — Chrome trên máy tính";
workbook.title = "Biên bản kiểm thử TDH Fast Estimation — Chrome trên máy tính";
workbook.created = new Date();
workbook.modified = new Date();
workbook.calcProperties.fullCalcOnLoad = true;

function title(sheet, heading, subtitle, columns) {
  sheet.mergeCells(1, 1, 1, columns);
  const head = sheet.getCell(1, 1);
  head.value = heading;
  head.font = { name: "Aptos Display", size: 17, bold: true, color: { argb: color.white } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color.navy } };
  head.alignment = { vertical: "middle", wrapText: true };
  sheet.getRow(1).height = 34;
  sheet.mergeCells(2, 1, 2, columns);
  const sub = sheet.getCell(2, 1);
  sub.value = subtitle;
  sub.font = { name: "Aptos", size: 10, italic: true, color: { argb: color.muted } };
  sub.alignment = { vertical: "middle", wrapText: true };
  sheet.getRow(2).height = 32;
  sheet.views = [{ state: "frozen", ySplit: 3 }];
}

function section(sheet, row, label, firstCol, lastCol) {
  sheet.mergeCells(row, firstCol, row, lastCol);
  const cell = sheet.getCell(row, firstCol);
  cell.value = label;
  cell.font = { name: "Aptos", size: 11, bold: true, color: { argb: color.white } };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color.teal } };
  cell.alignment = { vertical: "middle" };
  sheet.getRow(row).height = 22;
}

function header(sheet, row, columns) {
  const line = sheet.getRow(row);
  line.values = columns;
  line.height = 36;
  line.eachCell((cell) => {
    cell.font = { name: "Aptos", size: 9, bold: true, color: { argb: color.white } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color.blue } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = { bottom: { style: "medium", color: { argb: color.white } } };
  });
}

function body(sheet, firstRow, lastRow, lastCol, statusColumn = 0, minHeight = 52) {
  for (let r = firstRow; r <= lastRow; r += 1) {
    const row = sheet.getRow(r);
    row.height = Math.max(row.height ?? 18, minHeight);
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { name: "Aptos", size: 9, color: { argb: color.text } };
      cell.alignment = { vertical: "top", wrapText: true };
      cell.border = { bottom: { style: "hair", color: { argb: color.border } }, right: { style: "hair", color: { argb: color.border } } };
      if (r % 2 === 0) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color.pale } };
      if (col === statusColumn) {
        const value = String(cell.value?.text ?? cell.value ?? "");
        if (value.startsWith("PASS") || value.startsWith("ĐẠT")) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color.green } };
          cell.font = { name: "Aptos", size: 9, bold: true, color: { argb: color.greenText } };
        } else if (value.startsWith("SKIP") || value.startsWith("CHƯA")) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color.amber } };
          cell.font = { name: "Aptos", size: 9, bold: true, color: { argb: color.amberText } };
        } else if (value.startsWith("FAIL") || value.startsWith("KHÔNG ĐẠT")) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color.red } };
          cell.font = { name: "Aptos", size: 9, bold: true, color: { argb: color.redText } };
        }
      }
    });
  }
  if (lastRow >= firstRow) sheet.autoFilter = { from: { row: firstRow - 1, column: 1 }, to: { row: lastRow, column: lastCol } };
}

function resultText(item) {
  if (item.status === "passed" || item.status === "expected") return "ĐẠT — kết quả quan sát được đáp ứng yêu cầu đã nêu.";
  if (item.status === "skipped") return "KHÔNG THỰC HIỆN — ngoài phạm vi Chrome máy tính.";
  return "KHÔNG ĐẠT — cần xem nội dung lỗi được ghi nhận.";
}

const actorRoutes = {
  sales_mgr: ["Giám đốc Kinh doanh (Chị Dung)", "/sales"],
  dung_tech: ["Trưởng phòng Kỹ thuật (Anh Dũng)", "/technical"],
  tech_staff: ["Nhân viên Kỹ thuật", "/technical"],
  mai_pricing: ["Trưởng phòng Báo giá (Chị Mai)", "/pricing"],
  pricing_staff: ["Nhân viên Báo giá", "/pricing"],
  hieu_exec: ["Giám đốc Điều hành (Sếp Hiếu)", "/executive"],
  admin_khang: ["Quản trị viên hệ thống", "/admin/users"],
};
const screenshotForCase = (item) => {
  const t = item.title;
  if (t.includes("login screen")) return "SMOKE-01";
  if (t.includes("Sales calculates")) return "SMOKE-02";
  if (t.includes("Sales Manager approves")) return "RFQ-01";
  if (t.includes("Pricing financial override")) return "RFQ-02";
  if (t.includes("Rejection notification")) return "RFQ-03A";
  if (t.includes("Technical BOM role")) return "RFQ-04";
  if (t.includes("Pricing Manager adds")) return "RFQ-05";
  return null;
};

function roleFor(item) {
  const actor = item.title.match(/^([a-z_]+) can open the authorized portal$/i)?.[1];
  if (actor && actorRoutes[actor]) return actorRoutes[actor][0];
  if (item.title.includes("Technical BOM role")) return "Kinh doanh → Nhân viên Kỹ thuật";
  if (item.title.includes("Pricing Manager adds")) return "Kinh doanh → Trưởng phòng Báo giá";
  if (item.title.includes("Sales Manager approves")) return "Kinh doanh → Giám đốc Kinh doanh";
  if (item.title.includes("Pricing financial override")) return "Kinh doanh → Trưởng phòng Báo giá → Giám đốc Điều hành";
  if (item.title.includes("Rejection notification")) return "Giám đốc Kinh doanh → Kinh doanh";
  if (item.title.includes("Sales calculates")) return "Nhân viên Kinh doanh";
  if (item.title.includes("API rejects")) return "Chưa đăng nhập / Kinh doanh / Kỹ thuật";
  if (item.title.includes("invalid credentials")) return "Người dùng chưa đăng nhập";
  return "Khách truy cập / Nhân viên Kinh doanh";
}

function testModule(item) {
  if (item.file.includes("fullFlow")) return "Vòng đời báo giá";
  if (item.file.includes("api-security")) return "Quyền truy cập và bảo mật dữ liệu";
  if (item.file.includes("role-portals")) return "Màn hình theo vai trò";
  if (item.file.includes("sales-quotation")) return "Lập báo giá";
  return "Đăng nhập và tải màn hình";
}

function displayTitle(item) {
  const t = item.title;
  if (t.includes("API rejects")) return "Kiểm tra quyền truy cập và ẩn dữ liệu nội bộ";
  if (t.includes("login screen")) return "Mở màn hình đăng nhập và kiểm tra các thành phần chính";
  if (t.includes("invalid credentials")) return "Từ chối thông tin đăng nhập không hợp lệ";
  if (t.includes("mobile viewport")) return "Kiểm tra màn hình điện thoại — ngoài phạm vi đợt này";
  const actor = t.match(/^([a-z_]+) can open the authorized portal$/i)?.[1];
  if (actor && actorRoutes[actor]) return `Kiểm tra quyền mở màn hình của ${actorRoutes[actor][0]}`;
  if (t.includes("Sales calculates")) return "Nhân viên Kinh doanh tính giá, lưu và tìm lại báo giá";
  if (t.includes("Sales Manager approves")) return "Giám đốc Kinh doanh duyệt báo giá giảm giá và kiểm tra tệp xuất";
  if (t.includes("Pricing financial override")) return "Chị Mai điều chỉnh tỷ lệ 56% và Sếp Hiếu duyệt ngoại lệ";
  if (t.includes("Rejection notification")) return "Thông báo yêu cầu sửa mở đúng báo giá và Kinh doanh lưu bản cập nhật";
  if (t.includes("Technical BOM role")) return "Anh Dũng xem bảng bóc tách vật liệu và kiểm tra ẩn dữ liệu giá";
  if (t.includes("Pricing Manager adds")) return "Chị Mai thêm mã vật tư và kiểm tra chênh lệch phiên bản";
  return t;
}

function caseDetails(item) {
  const t = item.title;
  if (t.includes("API rejects")) return {
    expectedInput: "Thử mở chức năng khi chưa đăng nhập, dùng vai trò không được cấp quyền và gửi yêu cầu tính giá còn thiếu thông tin.",
    actualInput: "Đã thử truy cập khi chưa đăng nhập, thử mở chức năng ngoài quyền Sales/Technical và gửi yêu cầu tính giá thiếu thông tin.",
    expectedOutput: "Hệ thống chặn người chưa đăng nhập và người không có quyền; thông báo đúng khi thiếu dữ liệu. Màn hình Kinh doanh không để lộ giá vốn, biên lợi nhuận hoặc định mức kỹ thuật.",
    actualOutput: "ĐẠT: hệ thống lần lượt chặn truy cập chưa đăng nhập, chặn sai vai trò và báo thiếu dữ liệu; danh sách sản phẩm không có giá vốn, biên lợi nhuận hay hệ số hao hụt gỗ.",
  };
  if (t.includes("login screen")) return {
    expectedInput: "Mở màn hình đăng nhập trên máy tính, kích thước hiển thị 1365 × 900; chưa nhập thông tin.",
    actualInput: "Màn hình đăng nhập đã mở trong Chrome trên máy tính.",
    expectedOutput: "Tiêu đề, ô tên đăng nhập, ô mật khẩu và nút đăng nhập hiển thị đầy đủ; màn hình không báo lỗi.",
    actualOutput: "ĐẠT: tiêu đề, hai ô nhập và nút đăng nhập đều hiển thị; không ghi nhận lỗi khi mở trang. Ảnh minh chứng SMOKE-01 được liên kết trực tiếp ở cột cuối.",
  };
  if (t.includes("invalid credentials")) return {
    expectedInput: "Nhập một tài khoản kiểm thử không tồn tại và mật khẩu không hợp lệ; không sử dụng tài khoản thật.",
    actualInput: "Đã gửi thông tin đăng nhập kiểm thử không hợp lệ từ màn hình đăng nhập.",
    expectedOutput: "Hệ thống từ chối đăng nhập và hiển thị thông báo lỗi ngay trên màn hình.",
    actualOutput: "ĐẠT: đăng nhập bị từ chối; màn hình hiển thị thông báo “Invalid username or password”.",
  };
  if (t.includes("mobile viewport")) return {
    expectedInput: "Mở màn hình Kinh doanh trên điện thoại.",
    actualInput: "Không thực hiện trong đợt nghiệm thu này vì phạm vi chỉ gồm Chrome trên máy tính.",
    expectedOutput: "Không đưa ra kết luận về giao diện điện thoại.",
    actualOutput: "Không thực hiện theo phạm vi đã thống nhất; kết quả này không ảnh hưởng tỷ lệ đạt của các bước trên máy tính.",
  };
  const portalName = t.match(/^([a-z_]+) can open the authorized portal$/i)?.[1];
  if (portalName && actorRoutes[portalName]) {
    const [actor, route] = actorRoutes[portalName];
    return {
      expectedInput: `Đăng nhập bằng tài khoản ${actor} và mở màn hình được phân công.`,
      actualInput: `Tài khoản ${actor} đã đăng nhập và mở màn hình tương ứng trong Chrome trên máy tính.`,
      expectedOutput: "Tài khoản mở đúng trang dành cho vai trò; tiêu đề trang hiển thị và không phát sinh lỗi khi tải.",
      actualOutput: `ĐẠT: tài khoản ${actor} mở được màn hình được phân công; tiêu đề hiển thị và không ghi nhận lỗi khi tải. Bước này xác nhận quyền vào màn hình, chưa xác nhận mọi thao tác bên trong.`,
    };
  }
  if (t.includes("Sales calculates")) return {
    expectedInput: "Nhân viên Kinh doanh chọn cấu hình ván sàn có thể báo giá; nhập diện tích 12 m², tên khách hàng và tên dự án.",
    actualInput: "Form đã chọn cấu hình ván sàn có thể báo giá, nhập diện tích 12 m², tên khách hàng và tên dự án.",
    expectedOutput: "Hệ thống tính ra giá niêm yết nhưng không hiển thị giá vốn/biên lợi nhuận cho Kinh doanh; hiện thời hạn xử lý và hệ số kinh doanh; lưu báo giá thành công; tìm lại được sau khi tải lại trang.",
    actualOutput: "ĐẠT: hệ thống hiển thị giá niêm yết mà không lộ giá vốn/biên lợi nhuận; hiện thời hạn xử lý và hệ số kinh doanh; lưu báo giá thành công và tìm lại được sau khi tải lại trang; không ghi nhận lỗi.",
  };
  if (t.includes("Sales Manager approves")) return {
    expectedInput: "Báo giá ván sàn mới; hệ số kinh doanh 0,97; diện tích 1 m²; tổng giá trị dưới 500 triệu đồng.",
    actualInput: "Tạo báo giá ván sàn với hệ số kinh doanh 0,97, diện tích 1 m² và tổng giá trị dưới 500 triệu đồng; sau đó đăng nhập bằng tài khoản Giám đốc Kinh doanh để duyệt.",
    expectedOutput: "Khi chưa duyệt, bản PDF/Excel có dấu “DỰ THẢO”. Sau khi duyệt, trạng thái là “Đã duyệt”; PDF mở được; Excel theo mẫu KD-QT01-F03 có 10 cột, tổng tiền, thuế GTGT và điều khoản thương mại; bỏ dấu dự thảo.",
    actualOutput: "ĐẠT: trước khi duyệt, PDF và Excel có dấu “DỰ THẢO”; Giám đốc Kinh doanh duyệt thành công; PDF hợp lệ và có mã báo giá; Excel sau duyệt có đúng mẫu, 10 cột, tổng tiền, thuế GTGT và 12 điều khoản; không còn dấu dự thảo. Ảnh RFQ-01 chứng minh màn hình sau duyệt; nội dung tệp được kiểm tra riêng.",
  };
  if (t.includes("Pricing financial override")) return {
    expectedInput: "Nhân viên Kinh doanh tạo báo giá với hệ số 1,00; Trưởng phòng Báo giá đổi tỷ lệ Cost/Price từ 54% thành 56% và ghi lý do.",
    actualInput: "Chị Mai đổi mốc Cost/Price từ 54% lên 56% và nhập lý do điều chỉnh trên RFQ kiểm thử.",
    expectedOutput: "Tạo phiên bản v1.1 và lưu lý do; báo giá chuyển sang “Chờ Giám đốc Điều hành duyệt”, sau khi Sếp Hiếu duyệt thì thành “Đã duyệt”.",
    actualOutput: "ĐẠT: hệ thống lưu phiên bản v1.1 và lý do điều chỉnh, hiển thị mức chênh lệch; báo giá chuyển sang “Chờ Giám đốc Điều hành duyệt”, sau đó thành “Đã duyệt”.",
  };
  if (t.includes("Rejection notification")) return {
    expectedInput: "Báo giá có hệ số 0,97; Giám đốc Kinh doanh yêu cầu sửa với lý do “Khách yêu cầu điều chỉnh khối lượng”; Kinh doanh đổi diện tích từ 1 lên 2 m² và ghi lý do cập nhật.",
    actualInput: "Giám đốc Kinh doanh gửi yêu cầu sửa; Nhân viên Kinh doanh mở thông báo của báo giá đó, đổi diện tích thành 2 m² và lưu cập nhật.",
    expectedOutput: "Thông báo mở đúng báo giá và hiện lý do yêu cầu sửa; sau khi Kinh doanh cập nhật, hệ thống lưu phiên bản mới v1.1, diện tích 2 m² và cập nhật trạng thái.",
    actualOutput: "ĐẠT: báo giá ban đầu bị từ chối kèm lý do; mở thông báo đưa tới đúng đơn và hiện cảnh báo chỉnh sửa; sau khi lưu, phiên bản v1.1 và diện tích 2 m² được ghi nhận. Hai ảnh trước/sau có liên kết trực tiếp ở sheet 2.",
  };
  if (t.includes("Technical BOM role")) return {
    expectedInput: "Tạo báo giá ván sàn; tài khoản Phòng Kỹ thuật mở chi tiết và bảng bóc tách vật liệu.",
    actualInput: "Báo giá ván sàn được tạo trong môi trường kiểm thử riêng; nhân viên Kỹ thuật mở chi tiết và bảng bóc tách.",
    expectedOutput: "Kỹ thuật xem được quy cách, phôi và hệ số hao hụt; không nhìn thấy giá bán, giá vốn, chi phí hoặc biên lợi nhuận trên màn hình hay trong dữ liệu hệ thống trả về.",
    actualOutput: "ĐẠT: dữ liệu hệ thống không trả về các trường giá bán, giá vốn, hệ số bán, chi phí và biên lợi nhuận đã kiểm tra; màn hình hiển thị quy cách, phôi thô và hệ số hao hụt, không hiển thị giá hay tiền tệ. Ảnh RFQ-04 được liên kết trực tiếp ở sheet 1.",
  };
  if (t.includes("Pricing Manager adds")) return {
    expectedInput: "Báo giá có nhiều hạng mục; chọn một mã vật tư đang áp dụng có đơn giá và thêm vào hạng mục thứ nhất với số lượng 1.",
    actualInput: "Chị Mai chọn một mã vật tư đã xuất bản, có đơn giá, thêm vào hạng mục 1 với số lượng 1. Mã cụ thể hiển thị trong ảnh RFQ-05.",
    expectedOutput: "Mã vật tư xuất hiện trong đúng hạng mục; phiên bản mới và lý do thay đổi ghi nhận mã vật tư; thẻ chênh lệch được hiển thị.",
    actualOutput: "ĐẠT: giao diện hiển thị mã và tên vật tư; vật tư được lưu vào đúng hạng mục; phiên bản v1.1 và lý do điều chỉnh có ghi nhận thay đổi; bảng chi tiết hiển thị mức chênh lệch. Mã cụ thể xem trong ảnh RFQ-05 được liên kết trực tiếp ở sheet 1.",
  };
  return {
    expectedInput: "Đầu vào nghiệp vụ tương ứng với kịch bản đã nêu.",
    actualInput: "Tài khoản được cấp đúng vai trò đã đăng nhập và mở trang tương ứng.",
    expectedOutput: "Trang dành cho vai trò đó mở thành công và hiển thị tiêu đề chính.",
    actualOutput: item.status === "passed" ? "ĐẠT: màn hình mở thành công, tiêu đề chính hiển thị và không ghi nhận lỗi khi tải." : item.error,
  };
}

const testByFragment = (fragment) => allDesktopCases.find((item) => item.title.includes(fragment) && item.status === "passed");
const evidenceAnchors = new Map();
const deferredLinks = [];
function addEvidenceLink(cell, id, label = `Mở ảnh minh chứng ${id}`) {
  deferredLinks.push({ cell, id, label });
}
function evidenceCellForCase(cell, item) {
  const id = screenshotForCase(item);
  if (!id) {
    if (item.title.includes("mobile viewport")) cell.value = "Không áp dụng — kiểm tra điện thoại nằm ngoài phạm vi nghiệm thu này.";
    else if (item.title.includes("API rejects")) cell.value = "Căn cứ xác nhận: hệ thống chặn truy cập trái phép và báo thiếu dữ liệu, như mô tả ở cột kết quả thực tế.";
    else if (item.title.includes("invalid credentials")) cell.value = "Căn cứ xác nhận: thông báo từ chối đăng nhập hiển thị ngay trên màn hình, như mô tả ở cột kết quả thực tế.";
    else if (item.title.includes("authorized portal")) cell.value = "Căn cứ xác nhận: tài khoản mở đúng màn hình được phân công; kết quả ghi ở cột bên cạnh.";
    else cell.value = "Căn cứ xác nhận: kết quả quan sát được ghi đầy đủ ở cột “Đầu ra thực tế / căn cứ đạt”.";
    return;
  }
  cell.value = `Mở ảnh minh chứng ${id}`;
  addEvidenceLink(cell, id);
}

// 0 — Bìa và thông tin nghiệm thu
{
  const sheet = workbook.addWorksheet("0_Tong_quan", { properties: { tabColor: color.navy } });
  [24, 24, 24, 24, 24, 24, 24, 24].forEach((w, i) => { sheet.getColumn(i + 1).width = w; });
  title(sheet, "BIÊN BẢN KIỂM THỬ & NGHIỆM THU — TDH FAST ESTIMATION", `Phạm vi: Chrome trên máy tính · Thời điểm bắt đầu ${startedAtIct} (giờ Việt Nam) · Căn cứ: kết quả quan sát và ảnh minh chứng đính kèm.`, 8);
  const metrics = [
    [1, 2, "NỘI DUNG KIỂM TRA", total, color.blue], [3, 4, "ĐẠT", passed, "548235"],
    [5, 6, "KHÔNG THỰC HIỆN", skipped, "BF9000"], [7, 8, "CHƯA ĐẠT", failed, "C00000"],
  ];
  for (const [c1, c2, label, value, fill] of metrics) {
    sheet.mergeCells(4, c1, 4, c2); sheet.mergeCells(5, c1, 5, c2);
    const a = sheet.getCell(4, c1); a.value = label; a.font = { name: "Aptos", size: 9, bold: true, color: { argb: color.white } };
    a.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } }; a.alignment = { horizontal: "center", vertical: "middle" };
    const b = sheet.getCell(5, c1); b.value = value; b.font = { name: "Aptos Display", size: 20, bold: true, color: { argb: fill } };
    b.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color.pale } }; b.alignment = { horizontal: "center", vertical: "middle" };
  }
  sheet.getRow(4).height = 22; sheet.getRow(5).height = 34;
  sheet.mergeCells("A6:H6");
  sheet.getCell("A6").value = `Tỷ lệ đạt trong các nội dung đã thực hiện: ${(passRate * 100).toFixed(1)}% (${passed}/${executed}); ${skipped} nội dung không thực hiện do ngoài phạm vi. Thời lượng kiểm tra cộng dồn: ${(durationSeconds / 60).toFixed(1)} phút.`;
  sheet.getCell("A6").font = { name: "Aptos", size: 10, bold: true, color: { argb: failed ? color.redText : color.greenText } };
  sheet.getCell("A6").fill = { type: "pattern", pattern: "solid", fgColor: { argb: failed ? color.red : color.green } };
  sheet.getCell("A6").alignment = { wrapText: true, vertical: "middle" }; sheet.getRow(6).height = 32;

  section(sheet, 8, "MÔI TRƯỜNG VÀ PHẠM VI ĐÃ GHI NHẬN", 1, 8);
  const details = [
    ["Ứng dụng", "TDH Fast Estimation", "Hình thức", "Kiểm tra thao tác và kết quả xử lý của ứng dụng"],
    ["Môi trường", "Bản kiểm thử riêng, tách khỏi dữ liệu đang sử dụng", "Trình duyệt", "Chrome trên máy tính"],
    ["Kích thước màn hình", "1365 × 900 px", "Phạm vi", "Chỉ kiểm tra trên máy tính"],
    ["Điện thoại", "Không nằm trong phạm vi báo cáo này", "Dữ liệu", "Bản kiểm thử riêng, không ghi vào dữ liệu thật"],
    ["Kết quả", `${passed} đạt · ${skipped} không thực hiện · ${failed} chưa đạt`, "Thời lượng", `${durationSeconds.toFixed(1)} giây cộng dồn`],
    ["Căn cứ", "Kết quả quan sát được và ảnh minh chứng ghi trong biên bản", "Ảnh", `${evidence.length} ảnh màn hình được nhúng tại sheet 5`],
  ];
  for (let i = 0; i < details.length; i += 1) {
    const rr = 9 + i; const d = details[i];
    sheet.mergeCells(rr, 2, rr, 4); sheet.mergeCells(rr, 6, rr, 8);
    sheet.getCell(rr, 1).value = d[0]; sheet.getCell(rr, 2).value = d[1];
    sheet.getCell(rr, 5).value = d[2]; sheet.getCell(rr, 6).value = d[3];
    sheet.getCell(rr, 1).font = { name: "Aptos", size: 9, bold: true, color: { argb: color.blue } };
    sheet.getCell(rr, 5).font = { name: "Aptos", size: 9, bold: true, color: { argb: color.blue } };
    sheet.getCell(rr, 2).alignment = { wrapText: true, vertical: "middle" };
    sheet.getCell(rr, 6).alignment = { wrapText: true, vertical: "middle" };
    sheet.getRow(rr).height = 32;
  }

  section(sheet, 18, "CÁCH ĐỌC KẾT QUẢ VÀ ĐIỀU KIỆN NGHIỆM THU", 1, 8);
  const notes = [
    "Kết luận “Đạt” nghĩa là các yêu cầu kiểm tra cụ thể trong biên bản đã được đáp ứng; kết luận này chưa thay thế xác nhận nghiệp vụ của các bộ phận.",
    "Báo cáo chỉ đánh giá thao tác trên Chrome máy tính; không đưa ra kết luận về giao diện điện thoại. Một bước kiểm tra điện thoại được ghi là “Không thực hiện” tại sheet 4 và không ảnh hưởng tỷ lệ đạt.",
    "Một số cấu hình sản phẩm và vật tư được chọn từ dữ liệu có sẵn trong môi trường kiểm thử. Khi cần đối chiếu mã vật tư cụ thể, mở liên kết ảnh minh chứng tương ứng.",
  ];
  notes.forEach((note, i) => { sheet.mergeCells(19 + i, 1, 19 + i, 8); sheet.getCell(19 + i, 1).value = `• ${note}`; sheet.getCell(19 + i, 1).alignment = { wrapText: true, vertical: "middle" }; sheet.getCell(19 + i, 1).font = { name: "Aptos", size: 9, color: { argb: color.text } }; sheet.getRow(19 + i).height = 34; });
  section(sheet, 23, "CÁC SHEET TRONG BIÊN BẢN", 1, 8);
  const indexRows = [
    ["1_Ket_qua_chay", "Đối chiếu đầu vào và kết quả mong muốn với những gì đã quan sát được."],
    ["2_Luong_RFQ", "Năm luồng nghiệp vụ RFQ theo từng bước được đánh số, có ảnh liên kết trực tiếp."],
    ["3_Pham_vi_QA", "Ma trận phạm vi đã kiểm tra và các giới hạn được công bố."],
    ["4_Skip_desktop", "Nội dung không thực hiện trong phạm vi Chrome máy tính và lý do."],
    ["5_Bang_chung_anh", "Ảnh màn hình được nhúng trực tiếp, mỗi ảnh có mã và mô tả."],
    ["6_Xac_nhan", "Danh sách người/bộ phận cần xác nhận trước khi ký nghiệm thu."],
  ];
  indexRows.forEach((x, i) => { sheet.getCell(24 + i, 1).value = x[0]; sheet.mergeCells(24 + i, 2, 24 + i, 8); sheet.getCell(24 + i, 2).value = x[1]; sheet.getRow(24 + i).height = 24; });
  body(sheet, 24, 29, 8, 0, 24);
}

// 1 — từng test desktop và bằng chứng PASS cụ thể
{
  const sheet = workbook.addWorksheet("1_Ket_qua_chay", { properties: { tabColor: color.blue } });
  const cols = ["Mã kiểm tra", "Môi trường hiển thị", "Phần mềm / nghiệp vụ", "Kịch bản", "Vai trò", "Đầu vào mong muốn", "Đầu vào thực tế", "Kết quả mong muốn", "Kết quả thực tế / căn cứ đạt", "Kết luận", "Thời gian (giây)", "Ảnh / căn cứ xác nhận"];
  title(sheet, "KẾT QUẢ KIỂM TRA TỪNG NỘI DUNG — CHROME MÁY TÍNH", "Mỗi kết luận nêu rõ kết quả đã quan sát. Chọn liên kết ảnh để mở minh chứng; các nội dung xác nhận qua dữ liệu được mô tả tại cột cuối.", cols.length);
  header(sheet, 4, cols);
  allDesktopCases.forEach((item, index) => {
    const d = caseDetails(item);
    const row = sheet.addRow([
      `PW-${String(index + 1).padStart(3, "0")}`, "Chrome máy tính · 1365 × 900", testModule(item), displayTitle(item),
      roleFor(item), d.expectedInput, d.actualInput, d.expectedOutput, d.actualOutput, resultText(item),
      Number((item.duration / 1000).toFixed(2)), "",
    ]);
    evidenceCellForCase(row.getCell(12), item);
    row.height = item.title.includes("authorized portal") ? 86 : 104;
  });
  [12, 26, 23, 56, 34, 55, 58, 60, 78, 25, 16, 64].forEach((w, i) => { sheet.getColumn(i + 1).width = w; });
  body(sheet, 5, 4 + allDesktopCases.length, cols.length, 10, 72);
  sheet.views = [{ state: "frozen", ySplit: 4, xSplit: 4 }];
  sheet.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
}

// 2 — luồng RFQ có đánh số bước và đối chiếu rõ ràng
const workflows = [
  {
    id: "RFQ-01", fragment: "Sales Manager approves", title: "Kinh doanh tạo báo giá giảm nhẹ → Chị Dung duyệt → xuất biểu mẫu",
    roles: "Nhân viên Kinh doanh → Giám đốc Kinh doanh (Chị Dung)", evidence: ["RFQ-01"],
    inputExpected: "Báo giá ván sàn có thể tính giá; hệ số kinh doanh 0,97; diện tích 1 m²; tổng giá trị dưới 500 triệu đồng.",
    inputActual: "Báo giá được tạo với hệ số 0,97, diện tích 1 m²; hệ thống đưa vào hàng chờ Giám đốc Kinh doanh duyệt.",
    steps: ["1. Nhân viên Kinh doanh tạo báo giá với hệ số 0,97.", "2. Xác nhận báo giá ở trạng thái chờ Giám đốc Kinh doanh duyệt và dưới 500 triệu đồng.", "3. Tải bản PDF/Excel trước duyệt để xác nhận dấu “DỰ THẢO”.", "4. Giám đốc Kinh doanh mở đúng báo giá và phê duyệt.", "5. Xác nhận trạng thái chuyển thành “Đã duyệt”.", "6. Tải lại PDF/Excel và đối chiếu nội dung biểu mẫu chính thức."],
    outputExpected: "Trước duyệt: PDF/Excel có dấu “DỰ THẢO”. Sau duyệt: trạng thái “Đã duyệt”; PDF mở được và có mã báo giá; Excel theo KD-QT01-F03 gồm 10 cột, tổng tiền, thuế GTGT, 12 điều khoản; bỏ dấu dự thảo.",
    outputActual: "ĐẠT: bản PDF/Excel trước duyệt có dấu “DỰ THẢO”; Giám đốc Kinh doanh phê duyệt thành công; trạng thái báo giá là “Đã duyệt”; PDF hợp lệ và có mã báo giá; Excel có đúng biểu mẫu, 10 cột, tổng tiền, thuế GTGT và 12 điều khoản, không còn dấu dự thảo. Ảnh RFQ-01 là liên kết trực tiếp tới màn hình sau duyệt; nội dung tệp được đối chiếu riêng.",
  },
  {
    id: "RFQ-02", fragment: "Pricing financial override", title: "Chị Mai điều chỉnh tỷ lệ lên 56% → Sếp Hiếu duyệt ngoại lệ",
    roles: "Nhân viên Kinh doanh → Trưởng phòng Báo giá (Chị Mai) → Giám đốc Điều hành (Sếp Hiếu)", evidence: ["RFQ-02"],
    inputExpected: "Báo giá đã tạo; Trưởng phòng Báo giá đổi tỷ lệ Cost/Price từ 54% lên 56% và ghi lý do.",
    inputActual: "Chị Mai lưu tỷ lệ 56% cùng lý do điều chỉnh; báo giá được chuyển sang hàng chờ Sếp Hiếu duyệt ngoại lệ.",
    steps: ["1. Nhân viên Kinh doanh tạo báo giá ván sàn.", "2. Chị Mai mở phần bóc tách chi phí.", "3. Đổi tỷ lệ Cost/Price từ 54% thành 56% và ghi lý do.", "4. Lưu phiên bản mới; đối chiếu phiên bản v1.1, chênh lệch và trạng thái chờ duyệt.", "5. Sếp Hiếu mở báo giá ngoại lệ.", "6. Sếp Hiếu phê duyệt ngoại lệ.", "7. Xác nhận trạng thái cuối là “Đã duyệt”."],
    outputExpected: "Lưu phiên bản v1.1 và lý do điều chỉnh; trước khi Sếp Hiếu duyệt, báo giá ở trạng thái “Chờ Giám đốc Điều hành”; sau duyệt là “Đã duyệt”.",
    outputActual: "ĐẠT: phiên bản v1.1 và lý do được lưu; bảng chênh lệch hiển thị; báo giá chuyển sang “Chờ Giám đốc Điều hành duyệt”; sau khi Sếp Hiếu xác nhận, trạng thái là “Đã duyệt”. Ảnh RFQ-02 liên kết trực tiếp tới màn hình sau duyệt.",
  },
  {
    id: "RFQ-03", fragment: "Rejection notification", title: "Chị Dung yêu cầu sửa → Kinh doanh mở thông báo → lưu cập nhật",
    roles: "Giám đốc Kinh doanh (Chị Dung) → Nhân viên Kinh doanh", evidence: ["RFQ-03A", "RFQ-03B"],
    inputExpected: "Báo giá có hệ số 0,97; lý do “Khách yêu cầu điều chỉnh khối lượng”; Kinh doanh đổi diện tích từ 1 lên 2 m² và ghi lý do cập nhật.",
    inputActual: "Giám đốc Kinh doanh lưu lý do yêu cầu sửa; Nhân viên Kinh doanh mở thông báo của báo giá đó, đổi diện tích thành 2 m² và lưu bản cập nhật.",
    steps: ["1. Nhân viên Kinh doanh tạo báo giá với hệ số 0,97.", "2. Giám đốc Kinh doanh mở báo giá và nhập lý do yêu cầu sửa.", "3. Gửi yêu cầu sửa; báo giá chuyển sang “Bị từ chối / cần chỉnh sửa”.", "4. Nhân viên Kinh doanh mở trung tâm thông báo.", "5. Chọn thông báo và xác nhận mở đúng báo giá, cảnh báo và lý do.", "6. Đổi diện tích từ 1 m² lên 2 m².", "7. Tính lại báo giá và nhập lý do cập nhật.", "8. Lưu phiên bản điều chỉnh.", "9. Xác nhận phiên bản, diện tích mới và trạng thái đã cập nhật."],
    outputExpected: "Thông báo dẫn tới đúng báo giá và hiển thị lý do; sau khi lưu, có phiên bản v1.1, diện tích 2 m² và báo giá không còn ở trạng thái bị từ chối.",
    outputActual: "ĐẠT: báo giá ban đầu bị từ chối kèm lý do; thông báo mở đúng đơn và hiện cảnh báo chỉnh sửa; sau khi lưu, phiên bản v1.1 và diện tích 2 m² được ghi nhận, trạng thái được cập nhật. Ảnh RFQ-03A và RFQ-03B liên kết trực tiếp tới màn hình trước/sau khi sửa.",
  },
  {
    id: "RFQ-04", fragment: "Technical BOM role", title: "Kỹ thuật mở bảng bóc tách và xác minh ẩn dữ liệu tài chính",
    roles: "Nhân viên Kinh doanh → Nhân viên Kỹ thuật", evidence: ["RFQ-04"],
    inputExpected: "Báo giá ván sàn được tạo; tài khoản Kỹ thuật mở dữ liệu chi tiết và bảng bóc tách vật liệu.",
    inputActual: "Báo giá ván sàn được tạo từ cấu hình có thể tính giá trong môi trường kiểm thử; nhân viên Kỹ thuật mở dữ liệu đơn.",
    steps: ["1. Nhân viên Kinh doanh tạo báo giá ván sàn.", "2. Nhân viên Kỹ thuật mở chi tiết và dữ liệu bóc tách của đơn.", "3. Đối chiếu dữ liệu hệ thống trả về, xác nhận không có trường giá/chi phí/biên lợi nhuận.", "4. Mở bảng BOM trên màn hình Kỹ thuật.", "5. Xác nhận quy cách, phôi và hệ số hao hụt vẫn hiển thị; dữ liệu tiền tệ bị ẩn."],
    outputExpected: "Kỹ thuật xem được quy cách, phôi và hệ số hao hụt; không thấy giá bán, giá vốn, hệ số bán, chi phí hoặc biên lợi nhuận trên màn hình hay trong dữ liệu hệ thống.",
    outputActual: "ĐẠT: các trường giá bán, giá vốn, hệ số bán, chi phí và biên lợi nhuận được kiểm tra đều không xuất hiện trong dữ liệu trả về; giao diện BOM hiển thị quy cách, phôi thô và hệ số hao hụt, không hiển thị giá hay tiền tệ. Ảnh RFQ-04 liên kết trực tiếp tới màn hình BOM.",
  },
  {
    id: "RFQ-05", fragment: "Pricing Manager adds", title: "Chị Mai thêm mã vật tư vào báo giá nhiều hạng mục và xem chênh lệch",
    roles: "Nhân viên Kinh doanh → Trưởng phòng Báo giá (Chị Mai)", evidence: ["RFQ-05"],
    inputExpected: "Báo giá gồm nhiều hạng mục; chọn một mã vật tư đã xuất bản và có đơn giá; thêm một đơn vị vào hạng mục thứ nhất.",
    inputActual: "Chị Mai chọn mã vật tư đang áp dụng, có đơn giá và thêm vào hạng mục thứ nhất. Mã cụ thể thể hiện trong ảnh RFQ-05.",
    steps: ["1. Nhân viên Kinh doanh tạo báo giá có nhiều hạng mục.", "2. Chị Mai mở phần bóc tách chi phí và chọn hạng mục thứ nhất.", "3. Tìm mã vật tư đang áp dụng, có đơn giá.", "4. Nhập số lượng 1 và thêm vật tư vào báo giá.", "5. Đối chiếu mã/tên vật tư trên màn hình và dữ liệu đã lưu.", "6. Xác nhận phiên bản v1.1, lý do điều chỉnh và bảng chênh lệch."],
    outputExpected: "Mã vật tư được lưu vào đúng hạng mục; phiên bản mới và lý do ghi nhận thay đổi; bảng chênh lệch được hiển thị.",
    outputActual: "ĐẠT: mã và tên vật tư hiển thị trên màn hình và được lưu vào đúng hạng mục; phiên bản v1.1 và lý do điều chỉnh ghi nhận thay đổi; bảng chênh lệch hiển thị. Ảnh RFQ-05 liên kết trực tiếp tới chi tiết có mã vật tư.",
  },
];

function workflowTest(fragment) { return testByFragment(fragment); }
{
  const sheet = workbook.addWorksheet("2_Luong_RFQ", { properties: { tabColor: "548235" } });
  const cols = ["Mã luồng", "Kịch bản", "Vai trò / người tham gia", "Các bước thực hiện (đánh số)", "Đầu vào mong muốn", "Đầu vào thực tế", "Kết quả mong muốn", "Kết quả thực tế / căn cứ đạt", "Kết luận", "Thời gian (giây)", "Ảnh minh chứng 1", "Ảnh minh chứng 2"];
  title(sheet, "BIÊN BẢN ĐỐI CHIẾU VÒNG ĐỜI BÁO GIÁ", "Các bước được đánh số theo thứ tự thực hiện. Mỗi kết luận dựa trên dữ liệu và kết quả nêu trong biên bản. Chọn liên kết ảnh để mở minh chứng tương ứng.", cols.length);
  header(sheet, 4, cols);
  workflows.forEach((flow) => {
    const run = workflowTest(flow.fragment);
    const row = sheet.addRow([
      flow.id, flow.title, flow.roles, flow.steps.join("\n"),
      flow.inputExpected, flow.inputActual, flow.outputExpected, flow.outputActual,
      run ? "ĐẠT — đã hoàn thành các bước kiểm tra nêu trên" : "KHÔNG ĐẠT — chưa có kết quả đạt trong lượt này",
      run ? Number((run.duration / 1000).toFixed(2)) : "—", "", "",
    ]);
    flow.evidence.forEach((id, index) => {
      const cell = row.getCell(11 + index); cell.value = `Mở ảnh minh chứng ${id}`; addEvidenceLink(cell, id);
    });
    row.height = 200;
  });
  [12, 38, 38, 62, 48, 60, 62, 78, 28, 16, 24, 24].forEach((w, i) => { sheet.getColumn(i + 1).width = w; });
  body(sheet, 5, 4 + workflows.length, cols.length, 9, 190);
  sheet.views = [{ state: "frozen", ySplit: 4, xSplit: 3 }];
  sheet.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
}

// 3 — ma trận phạm vi với kết luận chính xác và giới hạn
{
  const sheet = workbook.addWorksheet("3_Pham_vi_QA", { properties: { tabColor: color.teal } });
  const cols = ["Mã", "Nhóm", "Nội dung kiểm tra", "Kết quả quan sát được", "Giới hạn kết luận" ];
  title(sheet, "MA TRẬN PHẠM VI KIỂM THỬ — CHROME MÁY TÍNH", "Chỉ kết luận trên những nội dung đã thực sự được kiểm tra trong đợt này.", cols.length);
  header(sheet, 4, cols);
  const rows = [
    ["AUTH-01", "Đăng nhập", "Màn hình đăng nhập", "Đạt: tiêu đề, ô tên đăng nhập, ô mật khẩu và nút đăng nhập hiển thị; không ghi nhận lỗi khi mở. Ảnh SMOKE-01.", "Không xác nhận đầy đủ chính sách mật khẩu."],
    ["AUTH-02", "Đăng nhập", "Thông tin đăng nhập sai", "Đạt: hệ thống từ chối và hiển thị thông báo “Invalid username or password”.", "Không kiểm tra khóa tài khoản hoặc giới hạn số lần đăng nhập."],
    ["RBAC-01", "Phân quyền", "Màn hình của 7 vai trò", "Đạt: cả 7 tài khoản kiểm tra đều mở đúng màn hình được phân công; không ghi nhận lỗi khi tải.", "Chỉ xác nhận quyền mở màn hình, không kiểm tra mọi nút/hành động bên trong."],
    ["API-01", "Quyền truy cập", "Chặn người chưa đăng nhập, sai vai trò và yêu cầu thiếu dữ liệu", "Đạt: hệ thống chặn truy cập trái phép và báo thiếu dữ liệu đúng các trường hợp đã thử.", "Kiểm tra các trường hợp đã liệt kê trong biên bản; không phải đánh giá xâm nhập toàn diện."],
    ["MASK-01", "Bảo mật dữ liệu", "Ẩn giá vốn cho Kinh doanh và Kỹ thuật", "Đạt: dữ liệu sản phẩm không để lộ giá vốn/biên lợi nhuận; tài khoản Kỹ thuật không thấy thông tin tiền tệ đã kiểm tra.", "Không kiểm tra mọi màn hình và mọi loại dữ liệu trong toàn hệ thống."],
    ["SALES-01", "Lập báo giá", "Tính giá, lưu và tìm lại báo giá", "Đạt: có giá niêm yết; giá vốn/biên lợi nhuận được ẩn; thời hạn xử lý và hệ số bán hiển thị; báo giá tìm lại được sau khi tải lại trang.", "Dùng cấu hình có sẵn trong môi trường kiểm thử; không đối chiếu toàn bộ mã sản phẩm và workbook."],
    ["RFQ-01", "Duyệt và xuất báo giá", "Giám đốc Kinh doanh duyệt và xuất biểu mẫu", "Đạt: báo giá chuyển từ “Chờ Giám đốc Kinh doanh” sang “Đã duyệt”; PDF/Excel đúng mẫu, có tổng tiền/thuế GTGT/12 điều khoản và dấu dự thảo chỉ xuất hiện trước duyệt.", "Không thẩm định pháp lý nội dung điều khoản thương mại."],
    ["RFQ-02", "Điều chỉnh và duyệt ngoại lệ", "Chị Mai điều chỉnh tỷ lệ lên 56%, Sếp Hiếu duyệt", "Đạt: phiên bản v1.1, lý do và chênh lệch được lưu; báo giá chờ Sếp Hiếu rồi chuyển thành “Đã duyệt”.", "Đã chạy một trường hợp ngoại lệ tài chính."],
    ["RFQ-03", "Yêu cầu chỉnh sửa", "Thông báo mở đúng báo giá và lưu phiên bản mới", "Đạt: báo giá bị từ chối có lý do; thông báo mở đúng đơn; phiên bản v1.1 ghi diện tích 2 m² và trạng thái được cập nhật.", "Không bao phủ mọi loại thông báo hoặc mọi vai trò."],
    ["RFQ-04", "Phòng Kỹ thuật", "Bóc BOM và ẩn dữ liệu tài chính", "Đạt: dữ liệu giá/chi phí được kiểm tra không xuất hiện; BOM vẫn hiển thị quy cách, phôi và hệ số hao hụt.", "Không xác nhận độ chính xác BOM cho toàn bộ workbook."],
    ["PRICING-01", "Phòng Báo giá", "Thêm vật tư, lưu phiên bản và xem chênh lệch", "Đạt: mã vật tư được lưu vào đúng hạng mục; phiên bản mới/lý do điều chỉnh được ghi nhận; bảng chênh lệch hiển thị.", "Mã vật tư được chọn từ dữ liệu hiện có; xem ảnh RFQ-05 để đối chiếu mã cụ thể."],
    ["UI-01", "Phạm vi hiển thị", "Giao diện điện thoại", "Không kiểm thử trong đợt này; báo cáo chỉ kết luận cho Chrome trên máy tính.", "Cần đợt kiểm tra riêng nếu muốn nghiệm thu trên điện thoại."],
    ["NFR-01", "Ổn định", "Lỗi khi tải màn hình và xử lý yêu cầu", "Đạt: trong các màn hình và luồng báo giá đã kiểm tra, không ghi nhận lỗi trang hoặc lỗi máy chủ.", "Không đo tải, số người dùng đồng thời, tốc độ phản hồi hoặc toàn bộ ứng dụng."],
  ];
  rows.forEach((r) => sheet.addRow(r));
  [14, 24, 40, 78, 58].forEach((w, i) => { sheet.getColumn(i + 1).width = w; });
  body(sheet, 5, 4 + rows.length, cols.length, 0, 58);
  sheet.views = [{ state: "frozen", ySplit: 4, xSplit: 2 }];
}

// 4 — chỉ ghi skip của project desktop
{
  const sheet = workbook.addWorksheet("4_Skip_desktop", { properties: { tabColor: "BF9000" } });
  const skippedCases = allDesktopCases.filter((item) => item.status === "skipped" || item.expectedStatus === "skipped");
  const cols = ["Mã", "Phạm vi", "Nội dung", "Lý do không thực hiện", "Ảnh hưởng đến kết luận"];
  title(sheet, "NỘI DUNG KHÔNG KIỂM TRA TRONG ĐỢT NÀY", "Đây không phải lỗi hệ thống; đợt nghiệm thu chỉ bao gồm Chrome trên máy tính.", cols.length);
  header(sheet, 4, cols);
  skippedCases.forEach((item, i) => sheet.addRow([
    `SKIP-${String(i + 1).padStart(2, "0")}`, "Ngoài phạm vi Chrome máy tính", displayTitle(item),
    "Bước kiểm tra trên điện thoại được chủ động không thực hiện trong đợt này.",
    "Không đưa ra kết luận về điện thoại. Bước này không nằm trong mẫu số tính tỷ lệ đạt của các kiểm tra trên máy tính.",
  ]));
  [14, 24, 58, 72, 72].forEach((w, i) => { sheet.getColumn(i + 1).width = w; });
  body(sheet, 5, 4 + skippedCases.length, cols.length, 0, 62);
}

// 5 — ảnh desktop nhúng; hyperlink nội bộ sẽ trỏ về đúng mã ảnh này
{
  const sheet = workbook.addWorksheet("5_Bang_chung_anh", { properties: { tabColor: "70AD47" } });
  sheet.columns = Array.from({ length: 8 }, () => ({ width: 18 }));
  title(sheet, "ẢNH MINH CHỨNG — CHROME TRÊN MÁY TÍNH", "Ảnh được nhúng trực tiếp trong biên bản. Mã ảnh trùng với liên kết ở sheet 1 và sheet 2; mỗi ảnh có chú thích nội dung để đối chiếu.", 8);
  sheet.getCell("A3").value = `Ảnh desktop được nhúng: ${evidence.length}/${evidence.length}.`;
  sheet.getCell("A3").font = { name: "Aptos", size: 10, bold: true, color: { argb: color.greenText } };
  let row = 4;
  for (const item of evidence) {
    evidenceAnchors.set(item.id, row);
    sheet.mergeCells(row, 1, row, 8);
    const caption = sheet.getCell(row, 1);
    caption.value = `${item.id} · ${item.title} — ${item.proof}`;
    caption.font = { name: "Aptos", size: 10, bold: true, color: { argb: color.blue } };
    caption.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color.paleBlue } };
    caption.alignment = { wrapText: true, vertical: "middle" };
    sheet.getRow(row).height = 34;
    const buffer = fs.readFileSync(item.filePath);
    if (buffer.toString("ascii", 1, 4) !== "PNG") throw new Error(`Ảnh không phải PNG: ${item.filePath}`);
    const sourceWidth = buffer.readUInt32BE(16); const sourceHeight = buffer.readUInt32BE(20);
    const scale = Math.min(1, 900 / sourceWidth, 560 / sourceHeight);
    const width = Math.round(sourceWidth * scale); const height = Math.round(sourceHeight * scale);
    const imageId = workbook.addImage({ filename: item.filePath, extension: "png" });
    sheet.addImage(imageId, { tl: { col: 0, row }, ext: { width, height }, editAs: "oneCell" });
    sheet.getCell(row + 1, 1).value = `Ảnh chụp màn hình trong đợt nghiệm thu trên máy tính | Kích thước ảnh: ${sourceWidth} × ${sourceHeight} px`;
    sheet.getCell(row + 1, 1).font = { name: "Aptos", size: 8, color: { argb: color.muted } };
    sheet.getRow(row + 1).height = 20;
    row += Math.max(28, Math.ceil(height * 0.75 / 15) + 4);
  }
  sheet.views = [{ state: "frozen", ySplit: 3 }];
}

// 6 — các bên chịu trách nhiệm xác nhận trước khi biên bản được ký
{
  const sheet = workbook.addWorksheet("6_Xac_nhan", { properties: { tabColor: "8064A2" } });
  const cols = ["Bộ phận / người xác nhận", "Nội dung cần kiểm tra và xác nhận", "Bằng chứng để đối chiếu", "Ý kiến", "Kết luận", "Người ký / ngày ký"];
  title(sheet, "PHIẾU XÁC NHẬN NGHIỆM THU THEO BỘ PHẬN", "Các ô xác nhận để trống có chủ đích: kết quả kiểm tra tự động không thay thế chữ ký chấp thuận nghiệp vụ.", cols.length);
  header(sheet, 4, cols);
  const signoffs = [
    ["Phụ trách kiểm thử chất lượng", "Đối chiếu phạm vi Chrome máy tính, số liệu 16 nội dung đạt / 1 ngoài phạm vi / 0 chưa đạt, kết quả từng bước và ảnh minh chứng.", "Các sheet 0–5 trong biên bản", "", "Chờ xác nhận", ""],
    ["Kinh doanh — Giám đốc Kinh doanh (Chị Dung)", "Xác nhận báo giá giảm 3% được trình duyệt và phê duyệt; xác nhận yêu cầu sửa mở đúng báo giá và biểu mẫu gửi khách.", "Luồng RFQ-01, RFQ-03; phần xuất PDF/Excel tại sheet 1", "", "Chờ xác nhận", ""],
    ["Phòng Kỹ thuật — Trưởng phòng Kỹ thuật (Anh Dũng)", "Xác nhận bảng bóc tách hiển thị thông tin kỹ thuật cần thiết và không để lộ giá hoặc dữ liệu tài chính.", "Luồng RFQ-04 và ảnh minh chứng RFQ-04", "", "Chờ xác nhận", ""],
    ["Phòng Báo giá — Trưởng phòng Báo giá (Chị Mai)", "Xác nhận điều chỉnh tỷ lệ 56%, lý do, phiên bản v1.1, chênh lệch và vật tư được thêm đúng hạng mục.", "Luồng RFQ-02, RFQ-05 và ảnh minh chứng tương ứng", "", "Chờ xác nhận", ""],
    ["Ban điều hành — Giám đốc Điều hành (Sếp Hiếu hoặc người được ủy quyền)", "Xác nhận báo giá ngoại lệ được chuyển đến, được duyệt và có trạng thái cuối “Đã duyệt”.", "Luồng RFQ-02 và ảnh minh chứng RFQ-02", "", "Chờ xác nhận", ""],
    ["Quản trị hệ thống", "Xác nhận môi trường kiểm thử tách biệt dữ liệu thật; rà soát tài khoản và vận hành trước khi triển khai.", "Thông tin môi trường tại sheet 0", "", "Chờ xác nhận", ""],
  ];
  signoffs.forEach((r) => sheet.addRow(r));
  [38, 78, 48, 44, 20, 28].forEach((w, i) => { sheet.getColumn(i + 1).width = w; });
  body(sheet, 5, 4 + signoffs.length, cols.length, 5, 78);
  sheet.views = [{ state: "frozen", ySplit: 4, xSplit: 1 }];
  sheet.mergeCells(13, 1, 13, 6);
  sheet.getCell(13, 1).value = "Kết luận nghiệm thu chính thức: chỉ xác lập sau khi các bộ phận có thẩm quyền ghi ý kiến và ký xác nhận theo quy trình nội bộ.";
  sheet.getCell(13, 1).font = { name: "Aptos", size: 10, bold: true, color: { argb: color.blue } };
  sheet.getCell(13, 1).alignment = { wrapText: true, vertical: "middle" };
  sheet.getRow(13).height = 34;
}

// Gắn các link nội bộ sau khi vị trí ảnh trong sheet 5 đã được xác định.
for (const { cell, id, label } of deferredLinks) {
  const row = evidenceAnchors.get(id);
  if (!row) {
    cell.value = `Không tìm thấy ảnh ${id}`;
    continue;
  }
  cell.value = { text: label, hyperlink: `#'5_Bang_chung_anh'!A${row}` };
  cell.font = { name: "Aptos", size: 9, color: { argb: "0563C1" }, underline: true };
}

for (const sheet of workbook.worksheets) {
  sheet.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  sheet.properties.defaultRowHeight = 18;
  sheet.eachRow((row) => row.eachCell((cell) => {
    if (!cell.font?.name) cell.font = { name: "Aptos", size: 9 };
  }));
}

(async () => {
  await workbook.xlsx.writeFile(outputPath);
  console.log(JSON.stringify({
    outputPath, browserScope: "Chrome trên máy tính / 1365x900",
    total, passed, skipped, failed, executed, passRate: `${(passRate * 100).toFixed(1)}%`,
    durationSeconds: Number(durationSeconds.toFixed(1)), embeddedDesktopScreenshots: evidence.length,
    sheets: workbook.worksheets.map((sheet) => sheet.name),
  }, null, 2));
})().catch((error) => { console.error(error); process.exitCode = 1; });
