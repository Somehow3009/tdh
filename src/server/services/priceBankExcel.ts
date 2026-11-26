import ExcelJS from "exceljs";

export const PRICE_BANK_GROUPS = ["WOOD", "PLYWOOD", "GLUE", "PAINT", "HARDWARE_VTP", "PACKAGING", "OTHER"] as const;
export type PriceBankGroup = typeof PRICE_BANK_GROUPS[number];

export interface PriceBankImportRow {
  materialCode: string;
  materialName: string;
  unit: string | null;
  unitPriceVnd: number | null;
  materialGroup: PriceBankGroup;
  rowNumber: number;
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") return value.text.trim();
    if ("richText" in value && Array.isArray(value.richText)) return value.richText.map((part) => part.text).join("").trim();
    if ("result" in value) return String(value.result ?? "").trim();
  }
  return String(value).trim();
}

function numberValue(value: ExcelJS.CellValue): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = cellText(value).replace(/\s/g, "");
  if (!text) return null;
  const parsed = Number(text.replace(/[.,]/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

export function inferMaterialGroup(materialCode: string, materialName: string): PriceBankGroup {
  const code = normalize(materialCode);
  const name = normalize(materialName);
  if (code.startsWith("205") || /plywood|vanlot|cotde/.test(name)) return "PLYWOOD";
  if (code.startsWith("222") || /keo|glue|adhesive/.test(name)) return "GLUE";
  if (code.startsWith("221") || /son|paint|coating|finish/.test(name)) return "PAINT";
  if (code.startsWith("241") || code.startsWith("243") || /vtp|khungda|kimkhi|hardware|screw|nail|vit|bulong|dinhvit/.test(`${code}${name}`)) return "HARDWARE_VTP";
  if (/baobi|donggoi|packaging|carton/.test(name)) return "PACKAGING";
  if (code.startsWith("201") || /go|wood|timber|veneer|ash|oak|pine/.test(name)) return "WOOD";
  return "OTHER";
}

export async function parsePriceBankWorkbook(buffer: Buffer): Promise<PriceBankImportRow[]> {
  const workbook = new ExcelJS.Workbook();
  const arrayBuffer = new Uint8Array(buffer.byteLength);
  arrayBuffer.set(buffer);
  await workbook.xlsx.load(arrayBuffer.buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error("Workbook has no worksheet");
  const header = sheet.getRow(1);
  const columns = new Map<string, number>();
  header.eachCell((cell, column) => columns.set(normalize(cellText(cell.value)), column));
  const locate = (...names: string[]) => names.map(normalize).map((name) => columns.get(name)).find((column) => column !== undefined);
  const codeColumn = locate("Mã vật tư", "itemCode", "materialCode", "Mã SKU");
  const nameColumn = locate("Tên vật tư", "itemName", "materialName");
  const unitColumn = locate("Đơn vị tính", "unit", "ĐVT");
  const priceColumn = locate("Đơn giá", "unitPriceVnd", "unitPrice");
  if (!codeColumn || !nameColumn || !unitColumn || !priceColumn) {
    throw new Error("Required columns not found: material code, material name, unit, unit price");
  }

  const rows: PriceBankImportRow[] = [];
  const seenCodes = new Set<string>();
  const errors: string[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const materialCode = cellText(row.getCell(codeColumn).value);
    const materialName = cellText(row.getCell(nameColumn).value);
    const unit = cellText(row.getCell(unitColumn).value);
    const rawPrice = row.getCell(priceColumn).value;
    if (!materialCode && !materialName && !unit && !cellText(rawPrice)) return;
    const unitPriceVnd = numberValue(rawPrice);
    if (!materialCode || !materialName || (unitPriceVnd !== null && unitPriceVnd < 0)) {
      errors.push(`row ${rowNumber}: missing code/name or invalid price`);
      return;
    }
    if (seenCodes.has(materialCode)) {
      errors.push(`row ${rowNumber}: duplicate material code ${materialCode}`);
      return;
    }
    seenCodes.add(materialCode);
    rows.push({ materialCode, materialName, unit: unit || null, unitPriceVnd, materialGroup: inferMaterialGroup(materialCode, materialName), rowNumber });
  });
  if (errors.length) throw new Error(`Workbook validation failed (${errors.length} issue(s)): ${errors.slice(0, 10).join("; ")}`);
  if (!rows.length) throw new Error("Workbook contains no material rows");
  return rows;
}

export function buildPriceBankWorkbook(rows: Array<{ materialCode: string; materialName: string; unit: string | null; unitPriceVnd: number | null; unitPriceUsd?: number | null; priceCurrency?: string; sourceWorkbook?: string | null; materialGroup: string; status: string; priceVersion: string; updatedAt: Date }>): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "TDH Fast Estimation";
  const sheet = workbook.addWorksheet("Price Bank");
  sheet.columns = [
    { header: "Mã vật tư", key: "materialCode", width: 22 },
    { header: "Tên vật tư", key: "materialName", width: 48 },
    { header: "Đơn vị tính", key: "unit", width: 16 },
    { header: "Đơn giá", key: "unitPriceVnd", width: 18, style: { numFmt: "#,##0" } },
    { header: "USD price", key: "unitPriceUsd", width: 18, style: { numFmt: "0.00" } },
    { header: "Currency", key: "priceCurrency", width: 12 },
    { header: "Source workbook", key: "sourceWorkbook", width: 42 },
    { header: "Nhóm vật tư", key: "materialGroup", width: 20 },
    { header: "Trạng thái", key: "status", width: 18 },
    { header: "Phiên bản", key: "priceVersion", width: 20 },
    { header: "Cập nhật lúc", key: "updatedAt", width: 24 },
  ];
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } };
  for (const row of rows) sheet.addRow({ ...row, updatedAt: row.updatedAt.toISOString() });
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = { from: "A1", to: `K${Math.max(1, sheet.rowCount)}` };
  return workbook;
}
