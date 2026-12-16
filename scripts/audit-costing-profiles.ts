/**
 * Read-only costing profile audit. Run with `npm run test:audit`.
 * Writes/replaces docs/audits/COSTING_PROFILE_AUDIT.md; do not run during a read-only audit.
 */
import "dotenv/config";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { PrismaClient } from "@prisma/client";
import { calculateWorkbookProfileQuote } from "../src/server/services/costingWorkbook";

const prisma = new PrismaClient();
const reportPath = path.resolve(process.cwd(), "docs", "audits", "COSTING_PROFILE_AUDIT.md");
const family: Record<string, string> = {
  INDOOR_WALL_CEILING: "Vách/trần trong nhà",
  OUTDOOR_WALL: "Vách ngoài Thermo",
  OUTDOOR_DECKING: "Decking ngoài trời",
  INDOOR_FLOORING: "Ván sàn 2/3 lớp",
  CLT: "CLT Spruce",
  GLT: "GLT",
};
const workbookLabel: Record<string, string> = {
  "5- 0622 Van vach trong.xlsx": "Vách/trần trong nhà",
  "6- 0622 Van vach ngoai Thong Thermo.xlsx": "Vách ngoài Thermo",
  "7- 0618 Decking Thong Thermo.xlsx": "Decking Thông Thermo",
  "8- 0622 Decking Ash Thermo.xlsx": "Decking Ash Thermo",
  "9- 0622 Flooring.xlsx": "Ván sàn 2/3 lớp",
  "CLT - Go Spruce.xlsx": "CLT Spruce",
  "GLT.xlsx": "GLT",
};

type Profile = Awaited<ReturnType<typeof prisma.productCostingProfile.findMany>>[number];
type Cell = { address?: string; formula?: string; result?: unknown };
const parse = <T,>(text: string, fallback: T): T => {
  try { return JSON.parse(text) as T; } catch { return fallback; }
};
const isSellable = (p: Profile) => p.sourceWorkbook.startsWith("CLT")
  ? /^W\d/i.test(p.productName.trim())
  : !/vật tư thi công/i.test(p.productName);
const formatMoney = (n: number | null | undefined, currency = "VND") =>
  n === null || n === undefined || !Number.isFinite(n) ? "—"
    : new Intl.NumberFormat("vi-VN", { maximumFractionDigits: currency === "USD" ? 2 : 0 }).format(n) + " " + currency;
const formatPct = (n: number | null | undefined) => n === null || n === undefined || !Number.isFinite(n) ? "—" : (n * 100).toFixed(2) + "%";
const row = (cells: Array<string | number>) => "| " + cells.map((cell) => String(cell).replaceAll("|", "\\|").replaceAll("\n", " ")).join(" | ") + " |";
const average = (items: number[]) => items.length ? items.reduce((sum, x) => sum + x, 0) / items.length : null;
const median = (items: number[]) => {
  if (!items.length) return null;
  const sorted = [...items].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

function measure(p: Profile) {
  const start = performance.now();
  const quote = calculateWorkbookProfileQuote({
    baselineUnitPriceVnd: p.baselineUnitPriceVnd,
    baselineUnitPriceUsd: p.baselineUnitPriceUsd,
    baselineCostVnd: p.baselineCostVnd,
    baselineCostUsd: p.baselineCostUsd,
    sourceExchangeRate: p.sourceExchangeRate,
    baselineCostPriceRatio: p.baselineCostPriceRatio,
    salesMultiplier: 1,
    useMasterOverrides: false,
    masterExchangeRate: p.sourceExchangeRate ?? 26100,
    masterCostPriceRatio: 0.54,
  });
  return { quote, ms: performance.now() - start };
}

function missing(p: Profile) {
  const parts: string[] = [];
  const hasPrice = p.baselineUnitPriceVnd !== null || p.baselineUnitPriceUsd !== null;
  const hasCost = p.baselineCostVnd !== null || p.baselineCostUsd !== null;
  const calc = parse<{ priceColumn?: number | null; costUsdColumn?: number | null; costVndColumn?: number | null; sourceValues?: unknown[]; headerLabels?: string[] }>(p.calculationJson, {});
  const bom = parse<{ formulaCells?: Cell[] }>(p.bomJson, {});
  const noCache = (bom.formulaCells ?? []).filter((cell) => cell.formula && (cell.result === null || cell.result === undefined));
  if (!hasPrice) parts.push("Thiếu đơn giá chào baseline (VND/USD) trên profile");
  if (!hasCost) parts.push("Thiếu giá vốn baseline (VND/USD) hoặc kết quả tổng chi phí");
  if ([p.thicknessMm, p.widthMm, p.lengthMm].some((v) => v === null)) parts.push("Thiếu ít nhất một kích thước Dày/Rộng/Dài");
  const missingSourceInputs = (calc.headerLabels ?? []).flatMap((label, index) => {
    const relevant = /don gia|cost|yield|he so|keo|glue|xu ly|h3|h4|thermo|son|paint|fob|ebit|loi nhuan/i.test(label);
    const value = calc.sourceValues?.[index];
    return relevant && (value === null || value === undefined || noCache.some((cell) => cell.address === columnLetter(index + 1) + p.sourceRow))
      ? [columnLetter(index + 1) + ": " + label]
      : [];
  });
  if (noCache.length) parts.push("Công thức Excel chưa có kết quả tại " + noCache.map((c) => c.address).filter(Boolean).join(", "));
  if (missingSourceInputs.length) parts.push("Ô nguồn trống/chưa tính: " + missingSourceInputs.slice(0, 8).join(", "));
  if (!hasPrice && !hasCost && !noCache.length) parts.push("Dòng nguồn đã nhập không có kết quả giá/cost hoặc công thức đầu ra");
  let owner = "P. Kỹ thuật (Anh Dũng) + P. Báo giá (Chị Mai)";
  if (hasCost && !hasPrice) owner = "P. Báo giá (Chị Mai): thiếu liên kết/giá chào baseline";
  else if (hasPrice && !hasCost) owner = "P. Kỹ thuật (Anh Dũng) + P. Báo giá (Chị Mai): BOM/giá vốn";
  else if (p.sourceWorkbook.startsWith("CLT")) owner = "P. Kỹ thuật (Anh Dũng) + P. Báo giá (Chị Mai): công thức CLT và baseline factory cost";
  else if (p.sourceWorkbook === "GLT.xlsx") owner = "P. Báo giá (Chị Mai): thiếu baseline giá chào gắn với mã GLT";
  return {
    text: parts.join("; "),
    owner,
    source: p.sourceWorkbook + " / " + p.sourceWorksheet + " / dòng " + p.sourceRow,
    priceColumn: calc.priceColumn ?? "không ánh xạ",
    costColumns: [calc.costUsdColumn, calc.costVndColumn].filter((v) => v !== null && v !== undefined).join(", ") || "không ánh xạ",
    formulaCount: (bom.formulaCells ?? []).length,
    noCache: noCache.length,
  };
}

function columnLetter(column: number) {
  let value = column;
  let result = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

async function main() {
  const [profiles, priceRows, activePrices, priceCodes, norms, integrity, priceRowsDetail] = await Promise.all([
    prisma.productCostingProfile.findMany({ orderBy: [{ sourceWorkbook: "asc" }, { sourceWorksheet: "asc" }, { sourceRow: "asc" }] }),
    prisma.priceBank.count(),
    prisma.priceBank.count({ where: { isActive: true, status: "ACTIVE" } }),
    prisma.priceBank.groupBy({ by: ["materialCode"] }),
    prisma.technicalNorm.findMany({ orderBy: [{ structureType: "asc" }, { normVersion: "asc" }] }),
    prisma.$queryRawUnsafe<Array<{ integrity_check: string }>>("PRAGMA integrity_check"),
    prisma.priceBank.findMany({ select: { materialCode: true, unit: true, unitPriceVnd: true, unitPriceUsd: true } }),
  ]);
  const incompletePriceRows = priceRowsDetail.filter((p) => p.unitPriceVnd === null && p.unitPriceUsd === null).length;
  const catalog = profiles.filter(isSellable);
  const ready = catalog.filter((p) => p.isActive && p.status === "ACTIVE");
  const incomplete = catalog.filter((p) => !(p.isActive && p.status === "ACTIVE"));
  const auxiliary = profiles.filter((p) => !isSellable(p));
  const metrics = new Map<number, { price: number; usd: number | null; cost: number; ratio: number; gm: number; ms: number }>();
  const measured: number[] = [];
  let priceOnly = 0;
  let noPriceQuote = 0;
  for (const p of catalog) {
    const result = measure(p);
    measured.push(result.ms);
    if (!result.quote.isCalculated) {
      noPriceQuote++;
      continue;
    }
    if (result.quote.costBasisVnd === null) {
      priceOnly++;
      continue;
    }
    const ratio = result.quote.costBasisVnd / result.quote.unitPriceVnd;
    metrics.set(p.id, {
      price: result.quote.unitPriceVnd,
      usd: p.sourceExchangeRate ? result.quote.unitPriceVnd / p.sourceExchangeRate : null,
      cost: result.quote.costBasisVnd,
      ratio,
      gm: 1 - ratio,
      ms: result.ms,
    });
  }

  const familyCounts = new Map<string, { total: number; ready: number; draft: number; auxiliary: number }>();
  for (const p of profiles) {
    const name = family[p.productCategory] ?? p.productCategory;
    const tally = familyCounts.get(name) ?? { total: 0, ready: 0, draft: 0, auxiliary: 0 };
    tally.total++;
    if (!isSellable(p)) tally.auxiliary++;
    else if (p.isActive && p.status === "ACTIVE") tally.ready++;
    else tally.draft++;
    familyCounts.set(name, tally);
  }
  const workbookStats = new Map<string, { ready: number; draft: number; auxiliary: number; latency: number[] }>();
  for (const p of profiles) {
    const stat = workbookStats.get(p.sourceWorkbook) ?? { ready: 0, draft: 0, auxiliary: 0, latency: [] };
    if (!isSellable(p)) stat.auxiliary++;
    else {
      const measuredRow = measure(p);
      stat.latency.push(measuredRow.ms);
      if (p.isActive && p.status === "ACTIVE") stat.ready++;
      else stat.draft++;
    }
    workbookStats.set(p.sourceWorkbook, stat);
  }

  const materials = await prisma.priceBank.findMany({
    where: { isActive: true, status: "ACTIVE" },
    select: { materialName: true, unit: true, unitPriceVnd: true, unitPriceUsd: true },
  });
  const materialTerms: Array<[string, RegExp]> = [
    ["Spruce 6th", /spruce.*6th|spruce.*ww grade 6th/i],
    ["Loctite HB S709", /loctite.*s709/i],
    ["Henkel GT20/GT205", /henkel.*gt20|gt205/i],
    ["Jowat 950.20", /jowat.*950[.]?20/i],
    ["PRF 1711T", /prf.*1711t/i],
    ["Thermo / H3 / H4", /thermo|\bh3\b|\bh4\b/i],
  ];

  const sorted = [...measured].sort((a, b) => a - b);
  const p95 = sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : null;
  const avgRatio = average([...metrics.values()].map((m) => m.ratio));
  const avgGm = average([...metrics.values()].map((m) => m.gm));
  const rawReady = profiles.filter((p) => p.isActive && p.status === "ACTIVE").length;
  const rawDraft = profiles.length - rawReady;
  const auxiliaryReady = auxiliary.filter((p) => p.isActive && p.status === "ACTIVE").length;
  const cltBoardCount = profiles.filter((p) => p.sourceWorkbook.startsWith("CLT") && /^W\d/i.test(p.productName.trim())).length;
  const lines = [
    "# Automated Product Costing Profile Audit",
    "",
    "- Thời điểm quét: " + new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", timeZoneName: "short" }),
    "- Chế độ: chỉ đọc SQLite; không chạy migration, không cập nhật dữ liệu.",
    "- SQLite integrity_check: **" + (integrity[0]?.integrity_check ?? "không đọc được") + "**.",
    "- ProductCostingProfile: **" + profiles.length + " bản ghi DB**; **" + catalog.length + " dòng sản phẩm**; **" + auxiliary.length + " dòng phụ/điều khoản không phải profile**.",
    "- Dòng sản phẩm: **" + ready.length + " CONFIGURED**, **" + incomplete.length + " DRAFT/UNCONFIGURED**. Engine trả đủ giá bán và giá vốn cho " + metrics.size + " dòng; " + priceOnly + " dòng chỉ có thể trả giá bán (không có cost), " + noPriceQuote + " dòng trả UNCONFIGURED.",
    "- PriceBank: **" + priceRows + " bản ghi**, " + priceCodes.length + " giá trị materialCode, " + activePrices + " bản ghi ACTIVE; " + incompletePriceRows + " bản ghi thiếu cả giá VND/USD. TechnicalNorm: **" + norms.length + " bản ghi**, " + norms.filter((n) => n.isActive && n.status === "ACTIVE").length + " ACTIVE.",
    "",
    "> Chênh lệch quan trọng: trạng thái ACTIVE/DRAFT thô trong DB lần lượt là " + rawReady + "/" + rawDraft + ". Sau khi tách " + auxiliary.length + " dòng phụ/điều khoản (" + auxiliaryReady + " ACTIVE, " + (auxiliary.length - auxiliaryReady) + " DRAFT), số sản phẩm thật là " + ready.length + " CONFIGURED + " + incomplete.length + " chưa cấu hình. Trong CLT có " + cltBoardCount + " mã W*; các dòng còn lại là chi phí phụ/điều khoản.",
    "",
    "## Phạm vi và cách đo",
    "",
    "Chạy trực tiếp calculateWorkbookProfileQuote với baseline workbook, multiplier 1.0 và không bật Master override. Đây là thời gian hàm nội bộ, không phải HTTP/network. Giá vốn/giá chào lấy từ baseline profile; ratio = giá vốn / giá chào, gross margin = (giá chào − giá vốn) / giá chào. Không phải phép tính lại toàn BOM Excel: ExcelJS không evaluate công thức; workbook import lưu cached result có sẵn.",
    "",
    "## Tổng hợp theo họ sản phẩm",
    "",
    row(["Họ", "Bản ghi DB", "CONFIGURED", "DRAFT/UNCONFIGURED", "Dòng phụ"]),
    "| --- | ---: | ---: | ---: | ---: |",
    ...[...familyCounts.entries()].map(([name, x]) => row([name, x.total, x.ready, x.draft, x.auxiliary])),
    "",
    "## Thông số và hiệu năng profile đã cấu hình",
    "",
    "- Engine đã chạy trên **" + catalog.length + "/" + catalog.length + "** profile sản phẩm: đủ giá và cost **" + metrics.size + "**, chỉ có giá **" + priceOnly + "**, trả UNCONFIGURED **" + noPriceQuote + "**.",
    "- Engine nội bộ trên mọi profile sản phẩm: trung bình **" + (average(measured)?.toFixed(3) ?? "—") + " ms**, p95 **" + (p95?.toFixed(3) ?? "—") + " ms**.",
    "- Cost/Price trung bình: **" + formatPct(avgRatio) + "**. Gross Margin trung bình: **" + formatPct(avgGm) + "**.",
    "- Không có HTTP request trong phép đo; không coi số này là API latency.",
    "",
    row(["Họ / workbook", "Ready", "Median giá (VND)", "Median quy đổi USD", "Median cost (VND)", "Avg Cost/Price", "Avg GM", "Avg engine ms"]),
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const [workbook, stat] of workbookStats) {
    const list = ready.filter((p) => p.sourceWorkbook === workbook).map((p) => metrics.get(p.id)).filter((m): m is NonNullable<typeof m> => Boolean(m));
    lines.push(row([
      (workbookLabel[workbook] ?? workbook) + " (" + workbook + ")", stat.ready,
      formatMoney(median(list.map((m) => m.price))),
      formatMoney(median(list.map((m) => m.usd).filter((v): v is number => v !== null)), "USD"),
      formatMoney(median(list.map((m) => m.cost))),
      formatPct(average(list.map((m) => m.ratio))),
      formatPct(average(list.map((m) => m.gm))),
      average(stat.latency)?.toFixed(3) ?? "—",
    ]));
  }

  lines.push("", "## 🟢 CONFIGURED — profile chi tiết", "", row(["Họ", "Profile", "Tên / quy cách", "Nguồn", "Giá chào (VND)", "Giá theo FX nguồn (USD)", "Giá vốn (VND)", "Cost/Price", "Gross Margin", "Engine ms"]), "| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const p of ready) {
    const m = metrics.get(p.id);
    if (!m) continue;
    lines.push(row([
      family[p.productCategory] ?? p.productCategory, p.profileCode,
      p.productName + " " + (p.thicknessMm ?? "?") + "×" + (p.widthMm ?? "?") + "×" + (p.lengthMm ?? "?") + " " + (p.unit ?? ""),
      p.sourceWorkbook + " / " + p.sourceWorksheet + " / " + p.sourceRow,
      formatMoney(m.price), formatMoney(m.usd, "USD"), formatMoney(m.cost), formatPct(m.ratio), formatPct(m.gm), m.ms.toFixed(3),
    ]));
  }

  lines.push("", "## ⚠️ DRAFT / UNCONFIGURED — danh sách và thiếu hụt từng dòng", "", "Cột Thiếu phản ánh trường đang trống trong profile đã lưu. Có giá vật tư trong PriceBank chưa đồng nghĩa engine đã có mapping BOM/norm cho profile.", "", row(["Họ", "Profile", "Tên / quy cách", "Nguồn workbook", "Thiếu / chưa ánh xạ", "Cột giá/cost; công thức", "Bộ phận đề xuất"]), "| --- | --- | --- | --- | --- | --- | --- |");
  for (const p of incomplete) {
    const x = missing(p);
    lines.push(row([
      family[p.productCategory] ?? p.productCategory, p.profileCode,
      p.productName + " " + (p.thicknessMm ?? "?") + "×" + (p.widthMm ?? "?") + "×" + (p.lengthMm ?? "?") + " " + (p.unit ?? ""),
      x.source, x.text, "price=" + x.priceColumn + "; cost cols=" + x.costColumns + "; formulas=" + x.formulaCount + ", no cache=" + x.noCache,
      x.owner,
    ]));
  }

  lines.push("", "## Dòng phụ/điều khoản bị loại khỏi catalog sản phẩm", "", row(["Profile code", "Nguồn", "Tên", "Lý do"]), "| --- | --- | --- | --- |");
  for (const p of auxiliary) {
    const reason = p.sourceWorkbook.startsWith("CLT") ? "CLT: dòng phụ/điều khoản, không phải mã sản phẩm W*" : "Vật tư thi công phụ trợ, không phải profile sản phẩm";
    lines.push(row([p.profileCode, p.sourceWorkbook + " / " + p.sourceWorksheet + " / " + p.sourceRow, p.productName, reason]));
  }

  lines.push("", "## Kiểm kê vật tư/định mức liên quan", "", "- PriceBank có " + priceRows + " dòng / " + priceCodes.length + " giá trị materialCode. Nhiều mã SRC-* là mã sinh từ ô nguồn workbook, vì vậy đây không phải số SKU chuẩn hóa/khử trùng lặp; " + incompletePriceRows + " dòng không có đơn giá ở cả hai tiền tệ.", "- TechnicalNorm là model norm tổng quát theo structure/version, không phải TechnicalNormMaster chi tiết theo workbook/profile.", "", row(["Vật tư", "Số kết quả ACTIVE", "Ví dụ đơn giá"]), "| --- | ---: | --- |");
  for (const [name, pattern] of materialTerms) {
    const matches = materials.filter((m) => pattern.test(m.materialName));
    const examples = matches.slice(0, 3).map((m) => m.materialName + " (" + (m.unit ?? "?") + ": " + formatMoney(m.unitPriceUsd, "USD") + " / " + formatMoney(m.unitPriceVnd) + ")").join("; ") || "Không tìm thấy";
    lines.push(row([name, matches.length, examples]));
  }

  lines.push(
    "", "## Ưu tiên bổ sung",
    "",
    "1. **P. Báo giá (Chị Mai):** bổ sung baseline giá chào và gắn đơn giá/currency/version cho vách, decking, flooring chưa có kết quả; 12 dòng GLT draft đã có baseline cost USD nhưng profile chưa có giá chào.",
    "2. **P. Kỹ thuật (Anh Dũng):** hoàn thiện BOM, yield, keo, xử lý H3/H4/Thermo, sơn và phụ kiện theo từng profile. Các profile CLT mã W* có giá EXW VND nhưng chưa có factory cost/ratio để suy ra margin; cần BOM cost/định mức và xác nhận baseline cost.",
    "3. **Data quality:** tách " + auxiliary.length + " dòng phụ/điều khoản hiện lưu nhầm vào ProductCostingProfile; báo cáo không tính chúng là sản phẩm.",
    "4. **Đối soát workbook 1:1:** chạy Excel recalculation/cached results và nạp đủ baseline cost, price, ratio, EBIT cho profile thiếu; sau đó chạy audit lại.",
    "",
    "## Chạy lại",
    "",
    "Chạy lệnh: npm run test:audit",
    "",
    "Lệnh chỉ đọc SQLite, chạy engine trên mọi profile có thể tính, đo thời gian hàm nội bộ và tạo lại file COSTING_PROFILE_AUDIT.md.",
    "",
  );
  await writeFile(reportPath, lines.join("\n"), "utf8");
  console.log("Audit complete: " + profiles.length + " DB rows; " + ready.length + " configured; " + incomplete.length + " incomplete products; " + auxiliary.length + " auxiliary rows. Report: " + reportPath);
}

main().catch((error) => {
  console.error("Product costing audit failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
