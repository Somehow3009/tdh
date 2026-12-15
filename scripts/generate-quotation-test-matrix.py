#!/usr/bin/env python
"""Generate a quotation test workbook from active ProductCostingProfile rows."""

import json
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

try:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter
except ImportError as error:
    raise SystemExit("Thiếu openpyxl. Cài openpyxl trong môi trường Python rồi chạy lại.") from error


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "out" / "Ma_Tran_Kiem_Thu_Bao_Gia_TDH.xlsx"
SCENARIO_COUNT = 35
QUANTITY_SQM = 1.0
SALES_MULTIPLIER = 1.0

QUERY = r"""
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
(async () => {
  try {
    const rows = await prisma.productCostingProfile.findMany({
      where: { status: "ACTIVE", isActive: true },
      select: {
        profileCode: true, profileVersion: true, productCategory: true, productName: true,
        structureType: true, woodSpecies: true, finishType: true,
        thicknessMm: true, widthMm: true, lengthMm: true, unit: true,
        sourceCurrency: true, sourceExchangeRate: true,
        baselineUnitPriceVnd: true, baselineUnitPriceUsd: true,
        baselineCostVnd: true, baselineCostUsd: true, baselineCostPriceRatio: true,
        sourceWorkbook: true, sourceWorksheet: true, sourceRow: true,
      },
      orderBy: [
        { productCategory: "asc" }, { sourceWorkbook: "asc" },
        { sourceWorksheet: "asc" }, { sourceRow: "asc" },
      ],
    });
    process.stdout.write("__PROFILE_DATA__" + JSON.stringify(rows));
  } finally {
    await prisma.$disconnect();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
"""

SPECIES_VI = {
    "ASH": "Ash (tần bì)",
    "OAK": "Oak (sồi)",
    "PINE": "Thông",
    "RADIATA PINE": "Thông Radiata",
    "SPRUCE": "Spruce (vân sam)",
    "WALNUT": "Walnut (óc chó)",
    "BEECH": "Beech (dẻ gai)",
}
STRUCTURE_VI = {
    "2_LAYER": "2 lớp",
    "3_LAYER": "3 lớp",
    "SOLID": "gỗ nguyên khối",
    "PLYWOOD": "ván ép",
    "GLULAM": "gỗ ghép keo",
    "CLT": "gỗ ghép chéo",
}
FINISH_VI = {
    "FINISHED": "sơn hoàn thiện",
    "NONE": "ván mộc",
    "UNFINISHED": "ván mộc",
    "FINISHED_WITH_ACCESSORIES": "sơn + vật tư phụ",
}
APPROVAL_HEADERS = [
    "Phân luồng duyệt dự kiến",
    "Căn cứ phân luồng",
]


def fetch_active_profiles():
    command = ["node.exe", str(ROOT / "node_modules" / "tsx" / "dist" / "cli.mjs"), "-e", QUERY]
    try:
        result = subprocess.run(
            command, cwd=ROOT, check=True, capture_output=True, text=True, encoding="utf-8"
        )
    except FileNotFoundError as error:
        raise RuntimeError("Không tìm thấy Node.js hoặc dependency tsx; cần cài sẵn trong dự án.") from error
    except subprocess.CalledProcessError as error:
        raise RuntimeError(
            "Không truy vấn được ProductCostingProfile ACTIVE. Kiểm tra cấu hình kết nối "
            "và quyền truy cập cơ sở dữ liệu; chi tiết kết nối không được in ra."
        ) from error
    try:
        marker = "__PROFILE_DATA__"
        payload = result.stdout.split(marker, 1)[1]
        return json.loads(payload)
    except json.JSONDecodeError as error:
        raise RuntimeError("Kết quả truy vấn Prisma không phải JSON hợp lệ.") from error
    except IndexError as error:
        raise RuntimeError("Lệnh Prisma không trả về danh sách profile.") from error


def unit_price_vnd(profile):
    price_vnd = profile["baselineUnitPriceVnd"]
    if price_vnd is not None and price_vnd > 0:
        return float(price_vnd)
    price_usd = profile["baselineUnitPriceUsd"]
    exchange_rate = profile["sourceExchangeRate"]
    if price_usd is not None and price_usd > 0 and exchange_rate is not None and exchange_rate > 0:
        return float(price_usd) * float(exchange_rate)
    return None


def baseline_cost_vnd(profile):
    cost_vnd = profile["baselineCostVnd"]
    if cost_vnd is not None:
        return float(cost_vnd)
    cost_usd = profile["baselineCostUsd"]
    exchange_rate = profile["sourceExchangeRate"]
    if cost_usd is not None and exchange_rate is not None and exchange_rate > 0:
        return float(cost_usd) * float(exchange_rate)
    return None


def cost_price_ratio(profile, unit_price):
    ratio = profile["baselineCostPriceRatio"]
    if ratio is not None:
        return float(ratio)
    cost_vnd = profile["baselineCostVnd"]
    if cost_vnd is not None and unit_price > 0:
        return float(cost_vnd) / unit_price
    cost_usd = profile["baselineCostUsd"]
    if cost_usd is not None and profile["baselineUnitPriceUsd"]:
        return float(cost_usd) / float(profile["baselineUnitPriceUsd"])
    return None


def is_eligible(profile):
    unit = (profile["unit"] or "").strip().lower().replace("²", "2").replace(" ", "")
    return (
        unit in {"m2", "sqm"}
        and unit_price_vnd(profile) is not None
        and all(profile[key] is not None for key in ("thicknessMm", "widthMm", "lengthMm"))
        and cost_price_ratio(profile, unit_price_vnd(profile)) is not None
    )


def profile_sort_key(profile):
    return (
        profile["sourceWorkbook"] or "",
        profile["sourceWorksheet"] or "",
        profile["sourceRow"] or 0,
        profile["profileCode"],
        profile["profileVersion"],
    )


def select_balanced_profiles(profiles):
    eligible = [profile for profile in profiles if is_eligible(profile)]
    buckets = defaultdict(list)
    for profile in sorted(eligible, key=profile_sort_key):
        buckets[profile["productCategory"]].append(profile)
    selected = []
    categories = sorted(buckets)
    cursor = 0
    while len(selected) < SCENARIO_COUNT:
        progressed = False
        for category in categories:
            if cursor < len(buckets[category]) and len(selected) < SCENARIO_COUNT:
                selected.append(buckets[category][cursor])
                progressed = True
        if not progressed:
            break
        cursor += 1
    if len(selected) != SCENARIO_COUNT:
        raise RuntimeError(
            f"Cần {SCENARIO_COUNT} profile ACTIVE đủ kích thước, đơn giá và Cost/Price theo m²; "
            f"chỉ tìm thấy {len(selected)}."
        )
    codes = [profile["profileCode"] for profile in selected]
    if len(set(codes)) != len(codes):
        raise RuntimeError("Mã profile bị trùng; dừng để tránh xuất kịch bản mơ hồ.")
    return selected


def dimension_text(profile):
    values = (profile["thicknessMm"], profile["widthMm"], profile["lengthMm"])
    if any(value is None for value in values):
        return "Chưa đủ kích thước trong profile"
    return " × ".join(format_dimension(value) for value in values) + " mm"


def format_dimension(value):
    return str(int(value)) if float(value).is_integer() else str(value).replace(".", ",")


def description(profile):
    species = SPECIES_VI.get((profile["woodSpecies"] or "").upper(), profile["woodSpecies"] or "chưa xác định")
    structure = STRUCTURE_VI.get((profile["structureType"] or "").upper(), profile["structureType"] or "theo profile")
    finish = FINISH_VI.get((profile["finishType"] or "").upper(), profile["finishType"] or "theo profile")
    return (
        f'{profile["productName"]} (gỗ/veneer: {species}; cấu trúc: {structure}; '
        f'hoàn thiện: {finish}) - {dimension_text(profile)}'
    )


def route(profile, expected_total):
    price = unit_price_vnd(profile)
    ratio = cost_price_ratio(profile, price) if price else None
    if any(profile[key] is None for key in ("thicknessMm", "widthMm", "lengthMm")):
        return "Anh Dũng (Technical Manager)", "Thiếu kích thước trên profile; cần xác minh kỹ thuật"
    if expected_total >= 500_000_000 or ratio is not None and ratio > 0.54 or SALES_MULTIPLIER < 0.95:
        triggers = []
        if expected_total >= 500_000_000:
            triggers.append("giá trị đơn hàng ≥ 500 triệu")
        if ratio is not None and ratio > 0.54:
            triggers.append("Cost/Price > 54%")
        if SALES_MULTIPLIER < 0.95:
            triggers.append("Multiplier < 0,95")
        return "Sếp Hiếu (Executive)", "; ".join(triggers)
    if 0.95 <= SALES_MULTIPLIER < 1:
        return "Chị Dung (Sales Manager)", "Multiplier từ 0,95 đến dưới 1,00; đơn hàng dưới 500 triệu"
    return "Auto-approved", "Multiplier ≥ 1,00; đơn hàng dưới 500 triệu; Cost/Price không vượt 54%"


def style_sheet(sheet, widths):
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    sheet.row_dimensions[1].height = 32
    for cell in sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="24476B")
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    for column, width in enumerate(widths, start=1):
        sheet.column_dimensions[get_column_letter(column)].width = width


def create_workbook(profiles, all_active_profiles):
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "35 profile ACTIVE"
    headers = [
        "STT", "Mã profile", "Phiên bản profile", "Nhóm sản phẩm", "Mô tả sản phẩm",
        "Gỗ/Veneer (DB)", "Cấu trúc (DB)", "Hoàn thiện (DB)",
        "Độ dày (mm)", "Bản rộng (mm)", "Chiều dài (mm)", "Đơn vị DB",
        "Đơn giá nguồn VND", "Đơn giá nguồn USD", "Tỷ giá nguồn (VND/USD)",
        "Đơn giá baseline quy đổi (VND/m²)", "Cost xưởng baseline (VND/m²)",
        "Số lượng (m²)", "Sales Multiplier",
        "Tổng tiền dự kiến (VND)", *APPROVAL_HEADERS,
        "Tỷ lệ Cost/Price (DB)", "Workbook nguồn", "Sheet nguồn", "Dòng nguồn",
    ]
    sheet.append(headers)
    counts = Counter()
    for index, profile in enumerate(profiles, start=1):
        price = unit_price_vnd(profile)
        expected_total = price * QUANTITY_SQM * SALES_MULTIPLIER
        approval, reason = route(profile, expected_total)
        ratio = cost_price_ratio(profile, price)
        sheet.append([
            index, profile["profileCode"], profile["profileVersion"], profile["productCategory"],
            description(profile), profile["woodSpecies"], profile["structureType"], profile["finishType"],
            profile["thicknessMm"], profile["widthMm"], profile["lengthMm"], profile["unit"],
            profile["baselineUnitPriceVnd"], profile["baselineUnitPriceUsd"], profile["sourceExchangeRate"],
            price, baseline_cost_vnd(profile), QUANTITY_SQM, SALES_MULTIPLIER, expected_total, approval, reason,
            ratio, profile["sourceWorkbook"], profile["sourceWorksheet"], profile["sourceRow"],
        ])
        counts[profile["productCategory"]] += 1
    style_sheet(sheet, [
        7, 22, 18, 24, 58, 20, 20, 22, 14, 14, 14, 14, 22, 22, 24, 26, 26, 16, 18, 25, 30, 58, 22, 36, 28, 14,
    ])
    for row in sheet.iter_rows(min_row=2):
        for col in (16, 17, 20):
            row[col - 1].number_format = '#,##0.00'
        row[17].number_format = "0.00"
        row[18].number_format = "0.00"
        if isinstance(row[22].value, (float, int)):
            row[22].number_format = "0.00%"

    exceptions = workbook.create_sheet("Ngoài profile ACTIVE")
    exceptions.append([
        "Mã tình huống", "Yêu cầu đầu vào", "Kết quả kỳ vọng", "Người xử lý",
        "Ghi chú dữ liệu",
    ])
    exceptions.append([
        "CUSTOM-WALL-220", "Vách rộng 220 mm, ngoài quy cách profile chuẩn",
        "CUSTOM_SPEC_PENDING; giá ướm từ profile cùng họ gần nhất nếu có",
        "Anh Dũng (Technical Manager)", "Không thay đổi thông số profile nguồn",
    ])
    exceptions.append([
        "CUSTOM-FLOOR-25", "Sàn dày 25 mm, ngoài quy cách profile chuẩn",
        "CUSTOM_SPEC_PENDING; giá ướm từ profile cùng họ gần nhất nếu có",
        "Anh Dũng (Technical Manager)", "Không thay đổi thông số profile nguồn",
    ])
    exceptions.append([
        "NO-ACTIVE-CLT", "Chọn sản phẩm CLT hiện không có profile ACTIVE",
        "Chặn tính giá; hiển thị: Sản phẩm chưa được cấu hình giá sản xuất",
        "Chờ cấu hình profile", "Dữ liệu hiện tại có profile CLT ở trạng thái không ACTIVE",
    ])
    exceptions.append([
        "NO-ACTIVE-TD-SW-B01-B13", "Chọn mã tấm TD_SW_B01 đến TD_SW_B13 không có profile ACTIVE",
        "Chặn tính giá; hiển thị: Sản phẩm chưa được cấu hình giá sản xuất",
        "Chờ cấu hình profile", "Các mã catalog không được đưa vào 35 dòng profile thật",
    ])
    glt_profiles = [
        profile for profile in all_active_profiles
        if profile["productCategory"] == "GLT" and (profile["unit"] or "").strip().lower() == "m"
    ]
    if glt_profiles:
        codes = ", ".join(sorted({profile["profileCode"] for profile in glt_profiles}))
        exceptions.append([
            "ACTIVE-GLT-UNIT-M",
            f'{len(glt_profiles)} profile GLT ACTIVE (đơn vị m): {codes}',
            "Không đưa vào 35 kịch bản m²; cần bộ test riêng theo đúng đơn vị profile",
            "Phòng Báo giá", "Giữ nguyên đơn vị đo trong CSDL, không quy đổi ngầm sang m²",
        ])
    style_sheet(exceptions, [30, 48, 72, 32, 58])
    workbook.save(OUTPUT)
    return counts


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    profiles = fetch_active_profiles()
    selected = select_balanced_profiles(profiles)
    eligible_count = sum(is_eligible(profile) for profile in profiles)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    counts = create_workbook(selected, profiles)
    print(f"Profile ACTIVE truy vấn được: {len(profiles)}")
    print(f"Profile ACTIVE đủ giá, Cost/Price và kích thước m²: {eligible_count}")
    print(f"Kịch bản profile thật xuất ra: {len(selected)}")
    print(f"File Excel: {OUTPUT}")
    print("\nMa trận phân bố theo nhóm:")
    print(f"{'Nhóm sản phẩm':<30} {'Số kịch bản':>12}")
    for category, count in sorted(counts.items()):
        print(f"{category:<30} {count:>12}")
    print(f"{'Tổng':<30} {sum(counts.values()):>12}")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError) as error:
        print(f"Lỗi tạo ma trận: {error}", file=sys.stderr)
        raise SystemExit(1) from error
