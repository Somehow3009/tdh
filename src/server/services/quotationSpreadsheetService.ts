import ExcelJS from "exceljs";
import { roundVND } from "./mathUtils";

export type ExportLineItem = {
  id: string; productCode?: string; productFamily: string; productSpec: string; description?: string;
  finishingOption: string; thicknessMm?: number | null; widthMm?: number | null; lengthMm?: number | null;
  quantity: number; quantityUnit: string; baseUnitPrice: number; quotedUnitPrice: number; subtotalAmountVnd: number; notes?: string;
};

export const FORM_BG_TERMS_12 = [
  "Đơn giá đề xuất được lập dựa trên thông tin kỹ thuật từ khách hàng và chưa bao gồm thuế GTGT.",
  "Trị giá sẽ được cập nhật dựa theo hồ sơ phê duyệt chính thức trước khi sản xuất và khối lượng thực tế thi công tại dự án.",
  "Các chi phí sơ khởi (Pre-lims) được yêu cầu cho các mô hình dự án đặc biệt sẽ được tính toán và bổ sung sau khi khảo sát thực tế.",
  "Sản phẩm mới 100%, có chứng nhận nguồn gốc (CoC/FSC), tiêu chuẩn chất lượng; bao bì theo quy cách Trần Đức Homes, áp dụng cho vận chuyển đường bộ nội địa.",
  "Sản phẩm yêu cầu thực hiện mẫu (mockup) trước khi ký hợp đồng sẽ được tính phí và khấu trừ khi hợp đồng ký kết.",
  "Tạm ứng 50% giá trị hợp đồng (không bao gồm GTGT) ngay sau khi ký duyệt báo giá/hợp đồng.",
  "Thanh toán đợt đến 80% (hoặc 85%) giá trị hàng hóa sau khi hoàn thành nghiệm thu tại nhà máy/giao công trình trước khi xuất xưởng.",
  "Thanh quyết toán giá trị còn lại sau khi hoàn thành bàn giao và ký biên bản nghiệm thu đưa vào sử dụng.",
  "Bảo lãnh bảo hành 5% giá trị hợp đồng trong 24 tháng kể từ khi quyết toán.",
  "Thanh toán bằng chuyển khoản ngân hàng trong vòng 07 ngày làm việc kể từ khi nhận chứng từ yêu cầu thanh toán.",
  "Sản phẩm do Trần Đức Homes sản xuất được bảo hành 24 tháng đối với sự cố kỹ thuật do lỗi gỗ.",
  "Tiến độ đề xuất 10–12 tuần (không bao gồm Lễ, Tết) từ khi nhận đủ tạm ứng và bản vẽ duyệt chính thức; báo giá có hiệu lực 30 ngày kể từ ngày phát hành.",
];

export type CustomerQuotationSpreadsheetInput = {
  rfqCode: string; createdAt: Date; customerName: string; salesOwner: string; productCategory: string; specType: string; woodFaceType: string;
  areaSqm: number; proposedPriceVnd: number; currency: "VND" | "USD"; exchangeRateUsd: number; vatRate?: 0.08 | 0.1;
  items?: ExportLineItem[]; projectName?: string | null; scope?: string | null; location?: string | null;
  issuedDate?: Date; installationFeeVnd?: number; transportationFeeVnd?: number; approvalStatus?: string; legalTerms?: string[];
};

const ictDate = (date: Date) => date.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const ictDateTime = (date: Date) => date.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

export async function generateCustomerQuotationSpreadsheet(input: CustomerQuotationSpreadsheetInput): Promise<Buffer> {
  const vatRate = input.vatRate ?? 0.08;
  if (vatRate !== 0.08 && vatRate !== 0.1) throw new RangeError("VAT rate must be 8% or 10%");
  const items = input.items?.length ? input.items : [{ id: "legacy", productFamily: input.productCategory, productSpec: `${input.specType} · ${input.woodFaceType}`,
    description: input.specType, finishingOption: "FINISHED", quantity: input.areaSqm, quantityUnit: "m²", baseUnitPrice: input.proposedPriceVnd,
    quotedUnitPrice: input.proposedPriceVnd, subtotalAmountVnd: input.proposedPriceVnd * input.areaSqm }];
  const installationFee = input.installationFeeVnd ?? 0;
  const transportationFee = input.transportationFeeVnd ?? 0;
  for (const [index, item] of items.entries()) {
    if (![item.quantity, item.quotedUnitPrice, item.subtotalAmountVnd].every((value) => Number.isFinite(value) && value >= 0)) {
      throw new RangeError(`Invalid quote item at index ${index}`);
    }
  }
  const subtotalVnd = roundVND(items.reduce((sum, item) => sum + item.subtotalAmountVnd, 0));
  const beforeVatVnd = roundVND(subtotalVnd + installationFee + transportationFee);
  const vatVnd = roundVND(beforeVatVnd * vatRate);
  const grandTotalVnd = roundVND(beforeVatVnd + vatVnd);
  const rate = input.exchangeRateUsd || 26_100;
  const money = (vnd: number) => input.currency === "USD" ? roundVND(vnd) / rate : roundVND(vnd);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "TD Shieldwood Fast Estimation";
  workbook.created = new Date();
  const sheet = workbook.addWorksheet("KD-QT01-F03", { pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  if (input.approvalStatus !== "APPROVED" && input.approvalStatus !== "AUTO_APPROVED") {
    sheet.headerFooter.oddHeader = "&C&BDỰ THẢO (DRAFT)&B";
  }
  sheet.columns = [{ width: 6 }, { width: 14 }, { width: 22 }, { width: 34 }, { width: 8 }, { width: 8 }, { width: 9 }, { width: 10 }, { width: 12 }, { width: 17 }, { width: 19 }, { width: 26 }];
  sheet.mergeCells("A1:I1"); sheet.getCell("A1").value = "CÔNG TY CỔ PHẦN GIẢI PHÁP XÂY DỰNG XANH TDH (TRẦN ĐỨC HOMES)";
  sheet.getCell("A1").font = { bold: true, size: 14, color: { argb: "FF14532D" } };
  sheet.mergeCells("J1:L1"); sheet.getCell("J1").value = "KD-QT01-F03 | Ngày BH: 01/09/2025 | Phiên bản: 02";
  sheet.getCell("J1").alignment = { horizontal: "right" }; sheet.getCell("J1").font = { bold: true, size: 9 };
  sheet.mergeCells("A2:L2"); sheet.getCell("A2").value = "Văn phòng: Phòng 901, Tòa nhà Waterfront, 01 Tôn Đức Thắng, Phường Bến Nghé, Quận 1, TP. HCM.";
  sheet.mergeCells("A3:L3"); sheet.getCell("A3").value = "Nhà máy: 69/13 Bình Chuẩn 42, P. Bình Chuẩn, TP. Thuận An, Tỉnh Bình Dương. | (+84) 988 897 997 | sales@tranduchomes.com";
  sheet.mergeCells("A5:F5"); sheet.getCell("A5").value = `Kính gửi: ${input.customerName}`;
  sheet.mergeCells("G5:L5"); sheet.getCell("G5").value = `Mã báo giá: ${input.rfqCode}`;
  sheet.mergeCells("A6:F6"); sheet.getCell("A6").value = `Dự án: ${input.projectName || "—"}`;
  sheet.mergeCells("G6:L6"); sheet.getCell("G6").value = `Ngày phát hành: ${ictDate(input.issuedDate ?? input.createdAt)}`;
  sheet.mergeCells("A7:F7"); sheet.getCell("A7").value = `Hạng mục: ${input.scope || "Giải pháp TD Shieldwood"}`;
  sheet.mergeCells("G7:L7"); sheet.getCell("G7").value = `Hiệu lực: 30 ngày | Người lập: ${input.salesOwner}`;
  sheet.mergeCells("A8:F8"); sheet.getCell("A8").value = `Địa điểm: ${input.location || "Theo thông tin dự án"}`;
  sheet.mergeCells("G8:L8"); sheet.getCell("G8").value = `Khách hàng: ${input.customerName}`;
  [5, 6, 7, 8].forEach((row) => { sheet.getRow(row).height = 20; });
  sheet.mergeCells("A10:L11"); sheet.getCell("A10").value = "Xin được trân trọng cảm ơn quý khách hàng quan tâm đến các giải pháp của Trần Đức Homes. Chúng tôi xin trân trọng gửi đến quý khách hàng Bảng chào giá như sau:";
  sheet.getCell("A10").alignment = { wrapText: true, vertical: "middle" };
  sheet.mergeCells("A13:L13"); sheet.getCell("A13").value = "BẢNG CHÀO GIÁ";
  sheet.getCell("A13").font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } }; sheet.getCell("A13").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF166534" } };
  sheet.mergeCells("A14:A15"); sheet.mergeCells("B14:B15"); sheet.mergeCells("C14:C15"); sheet.mergeCells("D14:D15"); sheet.mergeCells("E14:G14");
  sheet.mergeCells("H14:H15"); sheet.mergeCells("I14:I15"); sheet.mergeCells("J14:J15"); sheet.mergeCells("K14:K15"); sheet.mergeCells("L14:L15");
  ["STT", "Code", "Hạng mục", "Mô tả chi tiết", "Kích thước (mm)", "ĐVT", "Số lượng", `Đơn giá (${input.currency})`, `Thành tiền (${input.currency})`, "Ghi chú"].forEach((label, i) => {
    const columns = ["A14", "B14", "C14", "D14", "E14", "H14", "I14", "J14", "K14", "L14"];
    sheet.getCell(columns[i]).value = label;
  });
  for (const cell of ["A14", "B14", "C14", "D14", "E14", "H14", "I14", "J14", "K14", "L14", "E15", "F15", "G15"]) {
    sheet.getCell(cell).font = { bold: true, color: { argb: "FFFFFFFF" }, size: 8 };
    sheet.getCell(cell).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
    sheet.getCell(cell).alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  }
  sheet.getCell("E15").value = "Dày"; sheet.getCell("F15").value = "Rộng"; sheet.getCell("G15").value = "Dài";
  const startRow = 16;
  items.forEach((item, index) => {
    const row = startRow + index;
    const values: Array<string | number | null> = [index + 1, item.productCode ?? "", item.productFamily, item.description ?? `${item.productSpec} · ${item.finishingOption}`,
      item.thicknessMm ?? null, item.widthMm ?? null, item.lengthMm ?? null, item.quantityUnit,
      item.quantity, money(item.quotedUnitPrice), money(item.subtotalAmountVnd), item.notes ?? ""];
    values.forEach((value, column) => { sheet.getCell(row, column + 1).value = value; });
    sheet.getRow(row).height = 30; sheet.getRow(row).alignment = { vertical: "middle", wrapText: true };
    for (let column = 1; column <= 12; column++) sheet.getCell(row, column).border = { bottom: { style: "thin", color: { argb: "FFD1D5DB" } } };
    sheet.getCell(row, 10).numFmt = input.currency === "USD" ? '"$"#,##0.00' : '#,##0 "₫"';
    sheet.getCell(row, 11).numFmt = input.currency === "USD" ? '"$"#,##0.00' : '#,##0 "₫"';
  });
  let row = startRow + items.length + 1;
  const totals: Array<[string, number | string]> = [
    ["CỘNG TIỀN HÀNG (SUB-TOTAL)", money(subtotalVnd)],
    ["Chi phí thi công lắp đặt", installationFee ? money(installationFee) : "Không bao gồm"],
    ["Chi phí vận chuyển", transportationFee ? money(transportationFee) : "Không bao gồm"],
    ["CỘNG TRƯỚC THUẾ (SUB-TOTAL BEFORE VAT)", money(beforeVatVnd)],
    [`Thuế GTGT (VAT ${Math.round(vatRate * 100)}%)`, money(vatVnd)],
    ["TỔNG CỘNG THANH TOÁN (GRAND TOTAL)", money(grandTotalVnd)],
  ];
  for (const [label, value] of totals) {
    sheet.mergeCells(`I${row}:J${row}`); sheet.getCell(`I${row}`).value = label; sheet.mergeCells(`K${row}:L${row}`); sheet.getCell(`K${row}`).value = value;
    sheet.getCell(`I${row}`).font = { bold: true, size: 9 }; sheet.getCell(`K${row}`).font = { bold: label.includes("GRAND"), size: 10 };
    if (typeof value === "number") sheet.getCell(`K${row}`).numFmt = input.currency === "USD" ? '"$"#,##0.00' : '#,##0 "₫"';
    row++;
  }
  row += 1; sheet.mergeCells(`A${row}:L${row}`); sheet.getCell(`A${row}`).value = "ĐIỀU KHOẢN VÀ ĐIỀU KIỆN THƯƠNG MẠI"; sheet.getCell(`A${row}`).font = { bold: true, size: 10 };
  (input.legalTerms ?? FORM_BG_TERMS_12).forEach((term, index) => {
    row++; sheet.mergeCells(`A${row}:L${row}`); sheet.getCell(`A${row}`).value = `${index + 1}. ${term}`;
    sheet.getCell(`A${row}`).alignment = { wrapText: true, vertical: "top" }; sheet.getRow(row).height = 30;
  });
  row += 2;
  sheet.mergeCells(`A${row}:F${row}`); sheet.getCell(`A${row}`).value = "CÔNG TY CỔ PHẦN GIẢI PHÁP XÂY DỰNG XANH TDH";
  sheet.mergeCells(`G${row}:L${row}`); sheet.getCell(`G${row}`).value = "ĐẠI DIỆN KHÁCH HÀNG";
  row++; sheet.mergeCells(`A${row}:F${row}`); sheet.getCell(`A${row}`).value = "Giám đốc Điều hành";
  sheet.mergeCells(`G${row}:L${row}`); sheet.getCell(`G${row}`).value = "Ký và ghi rõ họ tên";
  row += 4; sheet.mergeCells(`A${row}:L${row}`); sheet.getCell(`A${row}`).value = input.approvalStatus === "APPROVED" || input.approvalStatus === "AUTO_APPROVED" ? "" : "DỰ THẢO (DRAFT)";
  sheet.getCell(`A${row}`).font = { bold: true, size: 28, color: { argb: "33B91C1C" } }; sheet.getCell(`A${row}`).alignment = { horizontal: "center" };
  sheet.views = [{ state: "frozen", ySplit: 15 }];
  sheet.autoFilter = { from: { row: 15, column: 1 }, to: { row: 15 + items.length, column: 12 } };
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
