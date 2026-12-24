import ExcelJS from "exceljs";
import { roundVND } from "./mathUtils";
import { getProductReferenceAssets } from "./productReferenceImages";
import { SYSTEM_DEFAULT_SALES_TERMS, legalTermsFromSalesTerms } from "./commercialTerms";
import { calculateCustomerQuotationTotals } from "./customerQuotationTotals";

export type ExportLineItem = {
  id: string; productCode?: string; productFamily: string; productSpec: string; description?: string;
  finishingOption: string; thicknessMm?: number | null; widthMm?: number | null; lengthMm?: number | null;
  quantity: number; quantityUnit: string; baseUnitPrice: number; quotedUnitPrice: number; subtotalAmountVnd: number;
  lineDiscountPercent?: number; lineDiscountAmountVnd?: number; notes?: string;
};

export type CustomerQuotationSpreadsheetInput = {
  rfqCode: string; createdAt: Date; customerName: string; salesOwner: string; productCategory: string; specType: string; woodFaceType: string;
  productCode?: string;
  areaSqm: number; proposedPriceVnd: number; currency: "VND" | "USD" | "AUD" | "CAD"; exchangeRateUsd?: number;
  exchangeRateVndPerUnit?: number; vatRate?: 0 | 0.08 | 0.1;
  items?: ExportLineItem[]; orderDiscountPercent?: number; projectName?: string | null; scope?: string | null; location?: string | null;
  issuedDate?: Date; installationFeeVnd?: number; transportationFeeVnd?: number; approvalStatus?: string; legalTerms?: string[];
  customerNotes?: string | null; quoteValidityDays?: number; incoterm?: string | null; destinationPort?: string | null;
  freightVnd?: number; insuranceVnd?: number; otherCifFeesVnd?: number;
};

const ictDate = (date: Date) => date.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

export async function generateCustomerQuotationSpreadsheet(input: CustomerQuotationSpreadsheetInput): Promise<Buffer> {
  const vatRate = input.vatRate ?? 0.08;
  if (vatRate !== 0 && vatRate !== 0.08 && vatRate !== 0.1) throw new RangeError("VAT rate must be 0%, 8%, or 10%");
  const rateCandidate = input.currency === "VND" ? 1
    : input.exchangeRateVndPerUnit ?? (input.currency === "USD" ? input.exchangeRateUsd : undefined);
  if (typeof rateCandidate !== "number" || !Number.isFinite(rateCandidate) || rateCandidate <= 0) {
    throw new RangeError("A positive VND-per-currency-unit exchange rate is required");
  }
  const rate = rateCandidate;
  const items = input.items?.length ? input.items : [{ id: "legacy", productFamily: input.productCategory, productSpec: `${input.specType} · ${input.woodFaceType}`,
    productCode: input.productCode,
    description: input.specType, finishingOption: "FINISHED", quantity: input.areaSqm, quantityUnit: "m²", baseUnitPrice: input.proposedPriceVnd,
    quotedUnitPrice: input.proposedPriceVnd, subtotalAmountVnd: input.proposedPriceVnd * input.areaSqm }];
  const installationFee = input.installationFeeVnd ?? 0;
  const transportationFee = input.transportationFeeVnd ?? 0;
  const freight = input.freightVnd ?? 0;
  const insurance = input.insuranceVnd ?? 0;
  const otherCifFees = input.otherCifFeesVnd ?? 0;
  for (const [label, value] of [["freight", freight], ["insurance", insurance], ["other CIF fees", otherCifFees]] as const) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label} must be a non-negative finite VND amount`);
  }
  for (const [index, item] of items.entries()) {
    if (![item.quantity, item.quotedUnitPrice, item.subtotalAmountVnd].every((value) => Number.isFinite(value) && value >= 0)) {
      throw new RangeError(`Invalid quote item at index ${index}`);
    }
  }
  const quoteTotals = calculateCustomerQuotationTotals({
    items, orderDiscountPercent: input.orderDiscountPercent ?? 0, vatRate,
    installationFeeVnd: installationFee, transportationFeeVnd: transportationFee,
    freightVnd: freight, insuranceVnd: insurance, otherCifFeesVnd: otherCifFees,
  });
  const money = (vnd: number) => input.currency === "VND" ? roundVND(vnd) : roundVND(vnd) / rate;
  const currencyFormat = input.currency === "VND" ? '#,##0 "₫"'
    : input.currency === "AUD" ? '"A$"#,##0.00'
      : input.currency === "CAD" ? '"C$"#,##0.00' : '"$"#,##0.00';
  const assets = await getProductReferenceAssets();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "TD Shieldwood Fast Estimation";
  workbook.created = new Date();
  const sheet = workbook.addWorksheet("KD-QT01-F03", { pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  if (input.approvalStatus !== "APPROVED" && input.approvalStatus !== "AUTO_APPROVED") {
    sheet.headerFooter.oddHeader = "&C&BDỰ THẢO (DRAFT)&B";
  }
  sheet.columns = [{ width: 5 }, { width: 10 }, { width: 14 }, { width: 18 }, { width: 30 }, { width: 18 },
    { width: 10 }, { width: 10 }, { width: 10 }, { width: 9 }, { width: 10 }, { width: 16 },
    { width: 11 }, { width: 16 }, { width: 16 }, { width: 18 }, { width: 28 }];
  sheet.mergeCells("C1:N1"); sheet.getCell("C1").value = "CÔNG TY CỔ PHẦN GIẢI PHÁP XÂY DỰNG XANH TDH (TRẦN ĐỨC HOMES)";
  sheet.getCell("C1").font = { bold: true, size: 14, color: { argb: "FF14532D" } };
  sheet.mergeCells("O1:Q1"); sheet.getCell("O1").value = "KD-QT01-F03 | Ngày BH: 01/09/2025 | Phiên bản: 02";
  sheet.getCell("O1").alignment = { horizontal: "right" }; sheet.getCell("O1").font = { bold: true, size: 9 };
  sheet.addImage(workbook.addImage({ base64: assets.logo.base64, extension: assets.logo.extension }), {
    tl: { col: 0, row: 0 }, ext: { width: 86, height: 20 },
  });
  sheet.mergeCells("A2:Q2"); sheet.getCell("A2").value = "Văn phòng: Phòng 901, Tòa nhà Waterfront, 01 Tôn Đức Thắng, Phường Bến Nghé, Quận 1, TP. HCM.";
  sheet.mergeCells("A3:Q3"); sheet.getCell("A3").value = "Nhà máy: 69/13 Bình Chuẩn 42, P. Bình Chuẩn, TP. Thuận An, Tỉnh Bình Dương. | (+84) 988 897 997 | sales@tranduchomes.com";
  sheet.mergeCells("A5:I5"); sheet.getCell("A5").value = `Kính gửi: ${input.customerName}`;
  sheet.mergeCells("J5:Q5"); sheet.getCell("J5").value = `Mã báo giá: ${input.rfqCode}`;
  sheet.mergeCells("A6:I6"); sheet.getCell("A6").value = `Dự án: ${input.projectName || "—"}`;
  sheet.mergeCells("J6:Q6"); sheet.getCell("J6").value = `Ngày phát hành: ${ictDate(input.issuedDate ?? input.createdAt)}`;
  sheet.mergeCells("A7:I7"); sheet.getCell("A7").value = `Hạng mục: ${input.scope || "Giải pháp TD Shieldwood"}`;
  sheet.mergeCells("J7:Q7"); sheet.getCell("J7").value = `Hiệu lực: ${input.quoteValidityDays ?? 30} ngày | Người lập: ${input.salesOwner}`;
  sheet.mergeCells("A8:I8"); sheet.getCell("A8").value = `Địa điểm: ${input.location || "Theo thông tin dự án"}`;
  sheet.mergeCells("J8:Q8"); sheet.getCell("J8").value = `Khách hàng: ${input.customerName}`;
  if (input.incoterm?.trim()) {
    sheet.mergeCells("A9:Q9");
    sheet.getCell("A9").value = `Điều kiện giao hàng: ${input.incoterm.trim()}${input.destinationPort?.trim() ? ` · Cảng đến: ${input.destinationPort.trim()}` : ""}`;
  }
  [5, 6, 7, 8].forEach((row) => { sheet.getRow(row).height = 20; });
  sheet.mergeCells("A10:Q11"); sheet.getCell("A10").value = "Xin được trân trọng cảm ơn quý khách hàng quan tâm đến các giải pháp của Trần Đức Homes. Chúng tôi xin trân trọng gửi đến quý khách hàng Bảng chào giá như sau:";
  sheet.getCell("A10").alignment = { wrapText: true, vertical: "middle" };
  sheet.mergeCells("A13:Q13"); sheet.getCell("A13").value = "BẢNG CHÀO GIÁ";
  sheet.getCell("A13").font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } }; sheet.getCell("A13").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF166534" } };
  for (const column of ["A", "B", "C", "D", "E", "F", "J", "K", "L", "M", "N", "O", "P", "Q"]) {
    sheet.mergeCells(`${column}14:${column}15`);
  }
  sheet.mergeCells("G14:I14");
  const headings: Array<[string, string]> = [
    ["A14", "STT"], ["B14", "Ảnh"], ["C14", "Mã SP"], ["D14", "Profile"], ["E14", "Mô tả sản phẩm"],
    ["F14", "Bề mặt hoàn thiện"], ["G14", "Kích thước"], ["J14", "Đơn vị"], ["K14", "Số lượng"],
    ["L14", `Đơn giá gốc (${input.currency})`], ["M14", "Hệ số kinh doanh (%)"], ["N14", `Chênh lệch giá (${input.currency})`],
    ["O14", `Đơn giá chào (${input.currency})`], ["P14", `Thành tiền (${input.currency})`], ["Q14", "Ghi chú"],
  ];
  headings.forEach(([cell, value]) => { sheet.getCell(cell).value = value; });
  for (const cell of ["G14", "H15", "G15", "I15", ...headings.map(([cell]) => cell)]) {
    sheet.getCell(cell).font = { bold: true, color: { argb: "FFFFFFFF" }, size: 8 };
    sheet.getCell(cell).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
    sheet.getCell(cell).alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  }
  sheet.getCell("G15").value = "Chiều dày (mm)"; sheet.getCell("H15").value = "Chiều rộng (mm)"; sheet.getCell("I15").value = "Chiều dài (m)";
  for (const cell of ["G15", "H15", "I15"]) {
    sheet.getCell(cell).font = { bold: true, color: { argb: "FFFFFFFF" }, size: 8 };
    sheet.getCell(cell).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
    sheet.getCell(cell).alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  }
  const startRow = 16;
  items.forEach((item, index) => {
    const row = startRow + index;
    const lineDiscountPercent = item.lineDiscountPercent
      ?? (item.baseUnitPrice > 0 ? (1 - item.quotedUnitPrice / item.baseUnitPrice) * 100 : 0);
    const lineDiscountAmountVnd = item.lineDiscountAmountVnd
      ?? roundVND(item.baseUnitPrice * item.quantity - item.subtotalAmountVnd);
    const finishLabels: Record<string, string> = {
      UNFINISHED: "Ván mộc", FINISHED: "Sơn hoàn thiện", FINISHED_WITH_ACCESSORIES: "Sơn + VTP",
    };
    const values: Array<string | number | null> = [
      index + 1, null, item.productCode ?? "", item.productFamily, item.description ?? item.productSpec,
      finishLabels[item.finishingOption] ?? item.finishingOption, item.thicknessMm ?? null, item.widthMm ?? null,
      item.lengthMm == null ? null : item.lengthMm / 1_000, item.quantityUnit, item.quantity, money(item.baseUnitPrice),
      1 - lineDiscountPercent / 100, money(lineDiscountAmountVnd), money(item.quotedUnitPrice), money(item.subtotalAmountVnd), item.notes ?? "",
    ];
    values.forEach((value, column) => { sheet.getCell(row, column + 1).value = value; });
    sheet.getRow(row).height = 32; sheet.getRow(row).alignment = { vertical: "middle", wrapText: true };
    for (let column = 1; column <= 17; column++) sheet.getCell(row, column).border = { bottom: { style: "thin", color: { argb: "FFD1D5DB" } } };
    for (const column of [12, 14, 15, 16]) sheet.getCell(row, column).numFmt = currencyFormat;
    sheet.getCell(row, 13).numFmt = "0.0%";
    const productImage = item.productCode
      ? assets.productsByCode.get(item.productCode.trim().toLocaleUpperCase("en-US")) : undefined;
    if (productImage) {
      sheet.addImage(workbook.addImage({ base64: productImage.base64, extension: productImage.extension }), {
        tl: { col: 1, row: row - 1 }, ext: { width: 28, height: 24 },
      });
    }
  });
  let row = startRow + items.length + 1;
  if (input.customerNotes?.trim()) {
    sheet.mergeCells(`A${row}:Q${row}`);
    sheet.getCell(`A${row}`).value = `Ghi chú chung: ${input.customerNotes.trim()}`;
    sheet.getCell(`A${row}`).alignment = { wrapText: true, vertical: "middle" };
    sheet.getRow(row).height = 30;
    row += 1;
  }
  const totalRows: Array<[string, number | string]> = [
    ["TỔNG GIÁ GỐC", money(quoteTotals.listSubtotalVnd)],
    ["Chênh lệch các hạng mục", money(quoteTotals.lineDiscountAmountVnd)],
    ["Tiền hàng sau hệ số từng hạng mục", money(quoteTotals.lineDiscountedSubtotalVnd)],
    [`Hệ số kinh doanh toàn đơn (${(100 - quoteTotals.orderDiscountPercent).toFixed(2)}%)`, money(quoteTotals.orderDiscountAmountVnd)],
    ["TỔNG TIỀN HÀNG", money(quoteTotals.subtotalVnd)],
    ["Chi phí thi công lắp đặt", installationFee ? money(installationFee) : "Không bao gồm"],
    ["Chi phí vận chuyển", transportationFee ? money(transportationFee) : "Không bao gồm"],
    ...(input.incoterm?.trim() ? [
      [`Cước vận chuyển ${input.incoterm.trim()}`, freight ? money(freight) : "Không bao gồm"] as [string, number | string],
      ["Bảo hiểm", insurance ? money(insurance) : "Không bao gồm"] as [string, number | string],
      ["Phí CIF khác", otherCifFees ? money(otherCifFees) : "Không bao gồm"] as [string, number | string],
    ] : []),
    ["CỘNG TRƯỚC THUẾ (SUB-TOTAL BEFORE VAT)", money(quoteTotals.beforeVatVnd)],
    [`Thuế GTGT (VAT ${Math.round(vatRate * 100)}%)`, money(quoteTotals.vatVnd)],
    ["TỔNG CỘNG THANH TOÁN (GRAND TOTAL)", money(quoteTotals.grandTotalVnd)],
  ];
  for (const [label, value] of totalRows) {
    sheet.mergeCells(`K${row}:O${row}`); sheet.getCell(`K${row}`).value = label; sheet.mergeCells(`P${row}:Q${row}`); sheet.getCell(`P${row}`).value = value;
    sheet.getCell(`K${row}`).font = { bold: true, size: 9 }; sheet.getCell(`P${row}`).font = { bold: label.includes("GRAND"), size: 10 };
    if (typeof value === "number") sheet.getCell(`P${row}`).numFmt = currencyFormat;
    row++;
  }
  if (input.currency !== "VND") {
    row++;
    sheet.mergeCells(`A${row}:Q${row}`);
    sheet.getCell(`A${row}`).value = `Tỷ giá trình bày: 1 ${input.currency} = ${rate.toLocaleString("vi-VN")} VND`;
  }
  row += 1; sheet.mergeCells(`A${row}:Q${row}`); sheet.getCell(`A${row}`).value = "ĐIỀU KHOẢN VÀ ĐIỀU KIỆN THƯƠNG MẠI"; sheet.getCell(`A${row}`).font = { bold: true, size: 10 };
  (input.legalTerms ?? legalTermsFromSalesTerms(SYSTEM_DEFAULT_SALES_TERMS)).forEach((term, index) => {
    row++; sheet.mergeCells(`A${row}:Q${row}`); sheet.getCell(`A${row}`).value = `${index + 1}. ${term}`;
    sheet.getCell(`A${row}`).alignment = { wrapText: true, vertical: "top" }; sheet.getRow(row).height = 30;
  });
  row += 2;
  sheet.mergeCells(`A${row}:I${row}`); sheet.getCell(`A${row}`).value = "CÔNG TY CỔ PHẦN GIẢI PHÁP XÂY DỰNG XANH TDH";
  sheet.mergeCells(`J${row}:Q${row}`); sheet.getCell(`J${row}`).value = "ĐẠI DIỆN KHÁCH HÀNG";
  row++; sheet.mergeCells(`A${row}:I${row}`); sheet.getCell(`A${row}`).value = "Tổng Giám đốc";
  sheet.mergeCells(`J${row}:Q${row}`); sheet.getCell(`J${row}`).value = "Ký và ghi rõ họ tên";
  row += 4; sheet.mergeCells(`A${row}:Q${row}`); sheet.getCell(`A${row}`).value = input.approvalStatus === "APPROVED" || input.approvalStatus === "AUTO_APPROVED" ? "" : "DỰ THẢO (DRAFT)";
  sheet.getCell(`A${row}`).font = { bold: true, size: 28, color: { argb: "33B91C1C" } }; sheet.getCell(`A${row}`).alignment = { horizontal: "center" };
  sheet.views = [{ state: "frozen", ySplit: 15 }];
  sheet.autoFilter = { from: { row: 15, column: 1 }, to: { row: 15 + items.length, column: 17 } };
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
