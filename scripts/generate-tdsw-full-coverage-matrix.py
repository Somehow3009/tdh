#!/usr/bin/env python
"""Generate a full TDSW Sales UAT workbook from read-only database snapshots."""

import json
import math
import re
import subprocess
import sys
import unicodedata
from collections import Counter
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "out" / "TDSW_Sales_Test_Matrix_20261210.xlsx"

QUERY = r"""
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { TDSW_RUNTIME_WORKBOOKS } from "./src/shared/tdswCatalog";
const prisma = new PrismaClient();
(async () => {
  try {
    const [profiles, settings, accessories, veneerMaterials] = await Promise.all([
      prisma.productCostingProfile.findMany({
        where: { sourceWorkbook: { in: [...TDSW_RUNTIME_WORKBOOKS] }, status: { in: ["ACTIVE", "DRAFT"] } },
        select: {
          profileCode: true, profileVersion: true, productCategory: true, productName: true,
          structureType: true, woodSpecies: true, finishType: true,
          thicknessMm: true, widthMm: true, lengthMm: true, unit: true,
          sourceCurrency: true, sourceExchangeRate: true,
          baselineUnitPriceVnd: true, baselineUnitPriceUsd: true,
          baselineCostVnd: true, baselineCostUsd: true, baselineCostPriceRatio: true,
          sourceWorkbook: true, sourceWorksheet: true, sourceRow: true,
          status: true, isActive: true, bomJson: true,
        },
        orderBy: [
          { productCategory: "asc" }, { sourceWorkbook: "asc" },
          { sourceWorksheet: "asc" }, { sourceRow: "asc" },
        ],
      }),
      prisma.systemSetting.findMany({
        where: { settingKey: { in: [
          "COST_PRICE_RATIO", "USD_VND_RATE", "APPROVAL_MAX_BASELINE_COST_PRICE_RATIO",
          "APPROVAL_EXECUTIVE_MIN_MULTIPLIER", "APPROVAL_EXECUTIVE_MIN_CONTRACT_VND",
        ] } },
        select: { settingKey: true, numberValue: true },
      }),
      prisma.priceBank.findMany({
        where: { materialCode: { in: ["VTP1", "VTP2", "VTP3", "VTP4", "VTP5", "VTP6"] }, status: "ACTIVE", isActive: true },
        select: { materialCode: true, materialName: true, unit: true, unitPriceVnd: true, unitPriceUsd: true },
      }),
      prisma.priceBank.findMany({
        where: { materialName: { contains: "veneer" }, status: "ACTIVE", isActive: true },
        select: { materialCode: true, materialName: true, unit: true, unitPriceVnd: true, unitPriceUsd: true },
        orderBy: { materialName: "asc" },
      }),
    ]);
    process.stdout.write("__TDSW_DATA__" + JSON.stringify({ profiles, settings, accessories, veneerMaterials }));
  } finally {
    await prisma.$disconnect();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
"""

CATEGORY_VI = {
    "INDOOR_FLOORING": "Ván sàn trong nhà",
    "INDOOR_WALL_CEILING": "Vách / trần trong nhà",
    "OUTDOOR_WALL": "Vách / trần ngoài trời",
    "OUTDOOR_DECKING": "Decking ngoài trời",
    "GLT": "Dầm gỗ ghép Glulam",
    "CLT": "Tấm gỗ khối CLT",
}
SPECIES_VI = {
    "ASH": "Ash / Tần bì",
    "OAK": "Oak / Sồi",
    "PINE": "Thông",
    "THERMO_PINE": "Thông Thermo",
    "RADIATA_PINE": "Thông Radiata",
    "SPRUCE": "Spruce / Vân sam",
    "WALNUT": "Walnut / Óc chó",
    "BEECH": "Beech / Dẻ gai",
}
STRUCTURE_VI = {
    "2_LAYER": "2 lớp",
    "3_LAYER": "3 lớp",
    "SOLID": "Gỗ nguyên khối",
    "PLYWOOD": "Plywood / ván ép",
    "GLT": "Glulam / gỗ ghép keo",
    "CLT": "CLT / gỗ ghép chéo",
}
FINISHING = {
    "NONE": ("UNFINISHED", "Ván mộc / không sơn"),
    "FINISHED": ("FINISHED", "Sơn hoàn thiện"),
}
VTP_CODES = [f"VTP{number}" for number in range(1, 7)]
ACTIVE_HEADERS = [
    "Mã test", "Mục đích test", "Ví dụ yêu cầu từ khách hàng",
    "Tên khách hàng nhập", "Loại khách hàng", "Tên dự án nhập",
    "Địa điểm nhập (cần kiểm tra lưu)", "Nhóm sản phẩm (mã UI)",
    "Nhóm sản phẩm (tiếng Việt)", "Gỗ / veneer (mã)", "Cấu trúc (mã)",
    "Cốt / đế (giá trị profile)", "Thermo (tham khảo)",
    "Chế độ quy cách", "Độ dày mm", "Rộng mm", "Dài mm",
    "Số lượng nhập", "Đơn vị", "Hoàn thiện (giá trị UI)",
    "Gói VTP", "SKU phụ kiện + số lượng", "Hệ số kinh doanh",
    "VAT", "Master override", "Profile code kỳ vọng (đối chiếu)",
    "Giá nguồn VND", "Giá nguồn USD", "Tỷ giá nguồn",
    "Đơn giá baseline dự kiến VND", "Cost baseline VND",
    "Cost/Price baseline", "Đơn giá báo giá dự kiến VND",
    "Tạm tính dự kiến VND", "VAT dự kiến VND", "Tổng dự kiến VND",
    "Luồng duyệt dự kiến*", "Kết quả mong đợi khi tính",
    "Workbook nguồn", "Sheet nguồn", "Dòng nguồn", "Phiên bản profile",
    "Kết quả test (PASS/FAIL/BLOCKED)", "Profile thực tế được chọn",
    "Đơn giá thực tế", "Tạm tính thực tế", "VAT thực tế",
    "Tổng thực tế", "Luồng duyệt thực tế", "Link ảnh / RFQ / bằng chứng",
    "Ghi chú sai lệch / defect",
]


def fetch_database_snapshot():
    command = ["node.exe", str(ROOT / "node_modules" / "tsx" / "dist" / "cli.mjs"), "-e", QUERY]
    try:
        result = subprocess.run(
            command, cwd=ROOT, check=True, capture_output=True, text=True, encoding="utf-8"
        )
    except FileNotFoundError as error:
        raise RuntimeError("Không tìm thấy Node.js hoặc dependency tsx trong dự án.") from error
    except subprocess.CalledProcessError as error:
        raise RuntimeError(
            "Không truy vấn được snapshot read-only ProductCostingProfile / PriceBank. "
            "Kiểm tra .env và quyền kết nối; script không in thông tin kết nối."
        ) from error
    try:
        return json.loads(result.stdout.split("__TDSW_DATA__", 1)[1])
    except (IndexError, json.JSONDecodeError) as error:
        raise RuntimeError("Database query không trả về dữ liệu JSON hợp lệ.") from error


def number(value):
    return float(value) if value is not None else None


def source_price_vnd(profile):
    vnd = number(profile["baselineUnitPriceVnd"])
    if vnd is not None and vnd > 0:
        return vnd
    usd = number(profile["baselineUnitPriceUsd"])
    fx = number(profile["sourceExchangeRate"])
    return usd * fx if usd is not None and usd > 0 and fx is not None and fx > 0 else None


def source_cost_vnd(profile):
    vnd = number(profile["baselineCostVnd"])
    if vnd is not None and vnd > 0:
        return vnd
    usd = number(profile["baselineCostUsd"])
    fx = number(profile["sourceExchangeRate"])
    return usd * fx if usd is not None and usd > 0 and fx is not None and fx > 0 else None


def cost_price_ratio(profile, price):
    ratio = number(profile["baselineCostPriceRatio"])
    if ratio is not None:
        return ratio
    cost = source_cost_vnd(profile)
    return cost / price if cost is not None and price and price > 0 else None


def profile_core(profile):
    try:
        bom = json.loads(profile["bomJson"] or "{}")
    except json.JSONDecodeError:
        return "Không đọc được BOM nguồn"
    names = []
    for row in bom.get("componentRows", []):
        values = row.get("values") or []
        name = values[1] if len(values) > 1 else None
        if not isinstance(name, str) or not name.strip():
            continue
        folded = name.casefold()
        if any(token in folded for token in ("ván nền", "đế gỗ", "cốt", "plywood", "h3", "h4")):
            names.append(name.strip())
    return " + ".join(dict.fromkeys(names)) if names else "Theo cấu tạo profile (không tách cốt)"

def fold_label(value):
    value = value.casefold().replace("đ", "d")
    return "".join(
        character for character in unicodedata.normalize("NFD", value)
        if unicodedata.category(character) != "Mn"
    )


def profile_structure(profile):
    if profile["structureType"]:
        return profile["structureType"]
    try:
        bom = json.loads(profile["bomJson"] or "{}")
    except json.JSONDecodeError:
        bom = {}
    description = bom.get("catalogProductDescription", "")
    name = fold_label(f'{profile["productName"]} {description}')
    if re.search(r"\bsolid\b|nguyen khoi|nguyen thanh", name):
        return "SOLID"
    if re.search(r"\b3\s*(lop|layer)\b|3-layer", name):
        return "3_LAYER"
    if re.search(r"\b2\s*(lop|layer)\b|2-layer", name):
        return "2_LAYER"
    if "plywood" in name or "van ep" in name:
        return "PLYWOOD"
    return "PROFILE_BASED"


def profile_display_name(profile):
    dimensions = (profile["thicknessMm"], profile["widthMm"], profile["lengthMm"])
    if any(value is None or not math.isfinite(float(value)) or float(value) <= 0 for value in dimensions):
        return profile["productName"]

    def label(value):
        numeric = float(value)
        return str(int(numeric)) if numeric.is_integer() else str(numeric)

    size = "x".join(label(value) for value in dimensions) + "mm"
    return re.sub(
        r"\b\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?\s*mm\b",
        size,
        profile["productName"],
        count=1,
        flags=re.IGNORECASE,
    )


def nearest_active_profile(profiles, category, dimensions, preferred_species):
    candidates = [
        profile for profile in profiles
        if profile["productCategory"] == category
        and profile["finishType"] in ("FINISHED", "NONE")
        and profile["thicknessMm"] is not None
        and profile["widthMm"] is not None
        and source_price_vnd(profile) is not None
        and source_cost_vnd(profile) is not None
    ]
    if not candidates:
        return None

    def score(profile):
        profile_dimensions = (
            profile["thicknessMm"], profile["widthMm"], profile["lengthMm"]
        )
        distance = sum(
            1 if actual is None else abs(actual - requested) / requested
            for actual, requested in zip(profile_dimensions, dimensions)
        )
        species_penalty = 0 if (profile["woodSpecies"] or "").casefold() == preferred_species.casefold() else 1
        return species_penalty, distance

    return min(candidates, key=score)


def thermo_label(profile):
    name = f'{profile["productName"]} {profile["sourceWorkbook"]}'.casefold()
    if "thermo s" in name:
        return "THERMO_S"
    if "thermo d" in name:
        return "THERMO_D"
    return "Không ghi rõ trong tên profile"


def normalized_settings(rows):
    values = {row["settingKey"]: float(row["numberValue"]) for row in rows if row["numberValue"] is not None}
    return {
        "ratio": values.get("APPROVAL_MAX_BASELINE_COST_PRICE_RATIO", values.get("COST_PRICE_RATIO", 0.54)),
        "executive_multiplier": values.get("APPROVAL_EXECUTIVE_MIN_MULTIPLIER", 0.95),
        "executive_contract": values.get("APPROVAL_EXECUTIVE_MIN_CONTRACT_VND", 500_000_000),
        "exchange_rate": values.get("USD_VND_RATE", 26_100),
    }


def approval_route(ratio, multiplier, grand_total, settings):
    if (
        ratio is None
        or ratio > settings["ratio"]
        or multiplier < settings["executive_multiplier"]
        or grand_total >= settings["executive_contract"]
    ):
        return "Tổng Giám đốc"
    if multiplier < 1:
        return "Quản lý Kinh doanh"
    return "Tự động duyệt"


def expected_totals(unit_price, quantity, vat_rate):
    quoted_unit = math.floor(unit_price + 0.5)
    subtotal = math.floor(quoted_unit * quantity + 0.5)
    vat = math.floor(subtotal * vat_rate + 0.5)
    return quoted_unit, subtotal, vat, math.floor(subtotal + vat + 0.5)


def standard_finishing(profile):
    return FINISHING.get(profile["finishType"], ("FINISHED", "Sơn hoàn thiện (profile không tách sheet)"))


def make_profile_row(profile, index, settings):
    base_price = source_price_vnd(profile)
    cost = source_cost_vnd(profile)
    ratio = cost_price_ratio(profile, base_price) if base_price else None
    unit = profile["unit"] or "Chưa có đơn vị"
    quantity = 1
    vat_rate = 0.08
    multiplier = 1.0
    if base_price is not None:
        quoted, subtotal, vat, grand_total = expected_totals(base_price, quantity, vat_rate)
        route = approval_route(ratio, multiplier, subtotal + subtotal * vat_rate, settings)
        expected = "CALCULATED; chọn đúng profile ACTIVE, không phải quy cách ướm."
    else:
        quoted = subtotal = vat = grand_total = None
        route = "Chưa xác định"
        expected = "UNCONFIGURED; active profile thiếu giá bán nguồn hoặc FX hợp lệ."
    finish_code, finish_label = standard_finishing(profile)
    dimensions = (profile["thicknessMm"], profile["widthMm"], profile["lengthMm"])
    dimension_text = " × ".join(str(value) if value is not None else "?" for value in dimensions) + " mm"
    core = profile_core(profile)
    wood_code = profile["woodSpecies"] or "Không xác định trong profile"
    request = (
        f'Nhờ báo giá {profile_display_name(profile)}, quy cách {dimension_text}, '
        f'{finish_label.lower()}, số lượng 1 {unit}.'
    )
    spec_warning = (
        "Thiếu một hoặc nhiều kích thước trên profile; kiểm tra UI cho phép theo đơn vị "
        "hay phải chuyển kỹ thuật."
        if any(value is None for value in dimensions)
        else ""
    )
    result_note = " " + spec_warning if spec_warning else ""
    return [
        f"ACTIVE-{index:04d}", "Kiểm tra từng profile đang được phép tính báo giá", request,
        "CÔNG TY TEST TDH - KHÔNG GỬI KHÁCH THẬT", "COMPANY",
        "UAT TDSW 2026-12-10", "TP. Hồ Chí Minh (UI có trường; hiện payload chưa gửi trường này)",
        profile["productCategory"], CATEGORY_VI.get(profile["productCategory"], profile["productCategory"]),
        wood_code, profile_structure(profile), core,
        thermo_label(profile), "STANDARD", *dimensions, quantity, unit, finish_code,
        "NONE", "", multiplier, vat_rate, "FALSE", profile["profileCode"],
        number(profile["baselineUnitPriceVnd"]), number(profile["baselineUnitPriceUsd"]),
        number(profile["sourceExchangeRate"]), round(base_price) if base_price is not None else None,
        round(cost) if cost is not None else None, ratio, quoted, subtotal, vat, grand_total,
        route, expected + result_note, profile["sourceWorkbook"], profile["sourceWorksheet"],
        profile["sourceRow"], profile["profileVersion"], "", "", "", "", "", "", "", "",
        "",
    ]


def style_sheet(sheet, widths, table_name=None):
    sheet.freeze_panes = "A2"
    sheet.sheet_view.showGridLines = False
    sheet.row_dimensions[1].height = 38
    for cell in sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="24476B")
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    for column, width in enumerate(widths, start=1):
        sheet.column_dimensions[get_column_letter(column)].width = width
    if sheet.max_row > 1 and sheet.max_column > 1:
        if table_name:
            table = Table(displayName=table_name, ref=sheet.dimensions)
            table.tableStyleInfo = TableStyleInfo(
                name="TableStyleMedium2", showFirstColumn=False,
                showLastColumn=False, showRowStripes=True, showColumnStripes=False,
            )
            sheet.add_table(table)
        else:
            sheet.auto_filter.ref = sheet.dimensions


def write_active_profiles(workbook, profiles, settings):
    sheet = workbook.create_sheet("Profiles ACTIVE")
    sheet.append(ACTIVE_HEADERS)
    counts = Counter()
    eligible_count = 0
    active = [p for p in profiles if p["status"] == "ACTIVE" and p["isActive"]]
    for index, profile in enumerate(active, start=1):
        sheet.append(make_profile_row(profile, index, settings))
        counts[profile["productCategory"]] += 1
        if source_price_vnd(profile) and source_cost_vnd(profile):
            eligible_count += 1
    widths = [
        16, 30, 58, 34, 18, 30, 54, 25, 30, 25, 24, 48, 28, 18, 14, 14, 14,
        16, 16, 28, 14, 28, 18, 12, 18, 24, 20, 20, 20, 26, 24, 20, 25, 24,
        22, 24, 26, 65, 36, 28, 14, 18, 28, 24, 22, 22, 20, 22, 26, 38, 42,
    ]
    style_sheet(sheet, widths, "ActiveProfiles")
    for row in sheet.iter_rows(min_row=2):
        for column in (23, 24, 25, 32):
            row[column - 1].number_format = "0.00%"
        for column in (27, 28, 29, 30, 31, 33, 34, 35, 36):
            row[column - 1].number_format = '#,##0.00'
    return active, counts, eligible_count


def write_draft_profiles(workbook, profiles):
    sheet = workbook.create_sheet("Profiles DRAFT")
    headers = [
        "Mã test", "Nhóm sản phẩm", "Tên sản phẩm theo profile", "Gỗ/veneer",
        "Cấu trúc", "Hoàn thiện", "Dày mm", "Rộng mm", "Dài mm", "Đơn vị",
        "Giá nguồn VND", "Giá nguồn USD", "Cost VND", "Cost USD",
        "Status", "isActive", "Kết quả kỳ vọng trong Sales",
        "Workbook nguồn", "Sheet nguồn", "Dòng nguồn", "Profile code",
        "Kết quả test thực tế", "Ghi chú",
    ]
    sheet.append(headers)
    drafts = [p for p in profiles if p["status"] == "DRAFT" or not p["isActive"]]
    for index, profile in enumerate(drafts, start=1):
        sheet.append([
            f"DRAFT-{index:04d}", CATEGORY_VI.get(profile["productCategory"], profile["productCategory"]),
            profile_display_name(profile), profile["woodSpecies"], profile_structure(profile), profile["finishType"],
            profile["thicknessMm"], profile["widthMm"], profile["lengthMm"], profile["unit"],
            number(profile["baselineUnitPriceVnd"]), number(profile["baselineUnitPriceUsd"]),
            number(profile["baselineCostVnd"]), number(profile["baselineCostUsd"]),
            profile["status"], profile["isActive"],
            "Không xuất hiện như profile tính được; không được tự chọn/quote từ DRAFT. "
            "Xác nhận API/UI chặn hoặc hiển thị chưa cấu hình.",
            profile["sourceWorkbook"], profile["sourceWorksheet"], profile["sourceRow"],
            profile["profileCode"], "", "Không publish profile để làm bài test.",
        ])
    style_sheet(sheet, [16, 28, 58, 22, 20, 20, 12, 12, 12, 16, 22, 22, 22, 22, 16, 14, 64, 36, 28, 14, 24, 26, 38], "DraftProfiles")
    return drafts


def write_unconfigured_cases(workbook, profiles, veneer_materials):
    sheet = workbook.create_sheet("Catalog chưa cấu hình")
    headers = [
        "Mã test", "Yêu cầu từ khách hàng", "Tên khách hàng nhập", "Loại khách hàng",
        "Dự án", "Nhóm sản phẩm thử", "Mã sản phẩm catalog", "Gỗ/veneer",
        "Cấu trúc", "Dày mm", "Rộng mm", "Dài mm", "Số lượng", "Đơn vị",
        "Hoàn thiện", "VTP", "Hệ số", "VAT", "Kết quả kỳ vọng",
        "Vì sao chưa tính được / giới hạn", "Kết quả thực tế", "Bằng chứng / defect",
    ]
    sheet.append(headers)
    for code_number in range(1, 14):
        code = f"TD_SW_B{code_number:02d}"
        sheet.append([
            f"GAP-{code}", f"Khách hỏi giá tấm gỗ khổ lớn mã {code}, khổ 1220 × 2440 mm.",
            "CÔNG TY TEST TDH - KHÔNG GỬI KHÁCH THẬT", "COMPANY", "UAT TDSW 2026-12-10",
            "Chưa có nhóm/profile active riêng", code, "", "", "", 1220, 2440, 1, "tấm",
            "FINISHED", "NONE", 1.0, 0.08,
            "Không có profile/giá thành phẩm active; không trả giá giả. Báo rõ chưa cấu hình.",
            "Mã B01–B13 không có mapping PriceBank/profile đã xác nhận. Độ dày chưa có trong yêu cầu nguồn.",
            "", "",
        ])
    for code_number in range(7, 12):
        code = f"TD_SW_P{code_number:02d}"
        sheet.append([
            f"GAP-{code}", f"Khách hỏi giá ván vách ghép cán vân mã {code} (1–2 lớp).",
            "CÔNG TY TEST TDH - KHÔNG GỬI KHÁCH THẬT", "COMPANY", "UAT TDSW 2026-12-10",
            "Vách / trần trong nhà", code, "", "1–2 lớp", "", "", "", 1, "m²",
            "FINISHED", "NONE", 1.0, 0.08,
            "Không có mapping profile/giá active theo mã; yêu cầu cấu hình, không suy giá từ vật tư.",
            "Chưa có quy cách chi tiết dày/rộng/dài cho P07–P11 trong dữ liệu đối soát.",
            "", "",
        ])
    sheet.append([
        "GAP-CLT-100-3L", "Khách hỏi CLT Spruce 3 lớp dày 100 mm.",
        "CÔNG TY TEST TDH - KHÔNG GỬI KHÁCH THẬT", "COMPANY", "UAT TDSW 2026-12-10",
        "CLT", "", "SPRUCE", "CLT 3 lớp", 100, "", "", 1, "m²",
        "FINISHED", "NONE", 1.0, 0.08,
        "Không tính; hiển thị sản phẩm chưa cấu hình giá sản xuất.",
        "DB có profile CLT DRAFT, không có profile CLT ACTIVE; rộng/dài cần chủ dữ liệu bổ sung.",
        "", "",
    ])
    specialties = [
        ("VENEER-BEECH-FIG", "Beech sọc Fig", "beech"),
        ("VENEER-BIRDSEYE-MAPLE", "Birdeyes Maple sọc", "birdeyes maple"),
        ("VENEER-CHERRY-BURL", "Cherry burl", "cherry burl"),
        ("VENEER-EBONY", "Ebony sọc", "ebony"),
        ("VENEER-SYCAMORE", "Sycamore sọc Fig", "sycamore"),
    ]
    for code, label, keyword in specialties:
        has_active_profile = any(
            profile["status"] == "ACTIVE" and profile["isActive"]
            and keyword in f'{profile["productName"]} {profile["woodSpecies"]}'.casefold()
            for profile in profiles
        )
        if has_active_profile:
            continue
        materials = [
            row for row in veneer_materials
            if keyword in row["materialName"].casefold()
        ]
        material_note = "; ".join(
            f'{row["materialCode"]}: {row["materialName"]} ({row["unit"]}, '
            f'VND={row["unitPriceVnd"]}, USD={row["unitPriceUsd"]})'
            for row in materials[:4]
        ) or "Không thấy nguyên liệu veneer tương ứng trong PriceBank ACTIVE."
        sheet.append([
            f"GAP-{code}", f"Khách hỏi ván vách dán veneer {label}, ví dụ 9 × 145 × 3000 mm.",
            "CÔNG TY TEST TDH - KHÔNG GỬI KHÁCH THẬT", "COMPANY", "UAT TDSW 2026-12-10",
            "Vách / trần trong nhà", code, label, "Plywood dán veneer", 9, 145, 3000, 1, "m²",
            "FINISHED", "NONE", 1.0, 0.08,
            "Chưa có profile ACTIVE thành phẩm; không lấy đơn giá veneer nguyên liệu làm giá báo thành phẩm.",
            material_note if not has_active_profile else "Có profile ACTIVE tương ứng.",
            "", "",
        ])
    style_sheet(sheet, [20, 56, 34, 18, 28, 32, 24, 22, 22, 12, 12, 12, 14, 14, 20, 14, 14, 12, 64, 58, 24, 38], "UnconfiguredCatalog")
    return sheet.max_row - 1


def write_workflow_cases(workbook, active_profiles, accessories, settings):
    sheet = workbook.create_sheet("Custom VTP multi-item")
    headers = [
        "Mã test", "Mục tiêu", "Yêu cầu khách hàng", "Dữ liệu khách hàng / dự án",
        "Hạng mục 1: profile code", "Nhóm", "Gỗ", "Cấu trúc", "Cốt / đế",
        "Chế độ quy cách", "Dày mm", "Rộng mm", "Dài mm", "Số lượng", "Đơn vị", "Hoàn thiện",
        "VTP / accessories", "Hệ số", "VAT", "Đơn giá dự kiến VND",
        "Tạm tính dự kiến VND", "VAT dự kiến VND", "Tổng dự kiến VND",
        "Luồng duyệt dự kiến*", "Kết quả kỳ vọng",
        "Đơn giá thực tế", "Tổng thực tế", "Kết quả", "Bằng chứng / defect",
    ]
    sheet.append(headers)
    sample = next((
        p for p in active_profiles
        if p["productCategory"] == "INDOOR_FLOORING"
        and p["finishType"] == "FINISHED"
        and p["unit"] and p["thicknessMm"] is not None and p["widthMm"] is not None and p["lengthMm"] is not None
        and source_price_vnd(p) is not None and source_cost_vnd(p) is not None
    ), None)

    def append_case(
        case_id, goal, request, profile, quantity, finishing, vtp, multiplier,
        extra="", dimension_override=None,
    ):
        if profile is None:
            sheet.append([case_id, goal, request, "CÔNG TY TEST TDH / UAT TDSW 2026-12-10",
                          "", "", "", "", "", "", "", "", "", quantity, "m²", finishing, vtp,
                          multiplier, 0.08, None, None, None, None, "Chưa xác định",
                          "BLOCKED: không tìm thấy profile mẫu ACTIVE đủ điều kiện.", None, None, "BLOCKED", extra])
            return
        price = source_price_vnd(profile)
        ratio = cost_price_ratio(profile, price)
        accessory = next((row for row in accessories if row["materialCode"] == vtp), None) if vtp != "NONE" else None
        accessory_price = None
        if accessory:
            accessory_price = number(accessory["unitPriceVnd"])
            if accessory_price is None and accessory["unitPriceUsd"] is not None:
                accessory_price = float(accessory["unitPriceUsd"]) * settings["exchange_rate"]
        if vtp != "NONE" and (
            accessory is None or accessory["unit"] != "m2" or accessory_price is None or ratio is None or ratio <= 0
        ):
            expected_unit = subtotal = vat = grand = None
            expected_route = "Không tính"
            note = f"BLOCKED: thiếu giá VTP active m² hoặc Cost/Price; {extra}"
        else:
            base = math.floor(price + 0.5) + (accessory_price / ratio if accessory_price is not None else 0)
            expected_unit, subtotal, vat, grand = expected_totals(base * multiplier, quantity, 0.08)
            expected_route = (
                "Kỹ thuật thẩm định (CUSTOM_SPEC_PENDING)"
                if case_id.startswith("CUSTOM-")
                else approval_route(ratio, multiplier, subtotal + subtotal * 0.08, settings)
            )
            note = (
                "CUSTOM_SPEC_PENDING; giá ướm chỉ để tham khảo, chờ Kỹ thuật. " + extra
                if case_id.startswith("CUSTOM-")
                else "CALCULATED; xác minh unit price, totals và luồng duyệt từ API/UI. " + extra
            )
        dimensions = dimension_override or (
            profile["thicknessMm"], profile["widthMm"], profile["lengthMm"]
        )
        sheet.append([
            case_id, goal, request, "CÔNG TY TEST TDH / UAT TDSW 2026-12-10",
            profile["profileCode"], CATEGORY_VI.get(profile["productCategory"], profile["productCategory"]),
            profile["woodSpecies"], profile_structure(profile), profile_core(profile),
            "CUSTOM" if case_id.startswith("CUSTOM-") else "STANDARD",
            dimensions[0], dimensions[1], dimensions[2], quantity,
            profile["unit"], finishing, vtp, multiplier, 0.08, expected_unit, subtotal, vat, grand,
            expected_route, note, None, None, "", "",
        ])

    append_case(
        "CUSTOM-WALL-220", "Quy cách custom ngoài dải, nearest profile + handoff",
        "Báo giá ván vách Ash mộc 9 × 220 × 3000 mm; không phát hành giá tham khảo như giá chuẩn.",
        nearest_active_profile(active_profiles, "INDOOR_WALL_CEILING", (9, 220, 3000), "ASH"),
        1, "UNFINISHED", "NONE", 1.0,
        "Nhập CUSTOM 9 × 220 × 3000 mm; đối chiếu profile gần nhất, CUSTOM_SPEC_PENDING và chờ Kỹ thuật.",
        (9, 220, 3000),
    )
    append_case(
        "CUSTOM-FLOOR-25", "Quy cách custom ngoài dải, nearest profile + handoff",
        "Báo giá ván sàn Ash 25 × 115 × 1500 mm; không coi giá ướm là giá chuẩn.",
        nearest_active_profile(active_profiles, "INDOOR_FLOORING", (25, 115, 1500), "ASH"),
        1, "FINISHED", "NONE", 1.0,
        "Nhập CUSTOM 25 × 115 × 1500 mm; đối chiếu profile gần nhất, CUSTOM_SPEC_PENDING và chờ Kỹ thuật.",
        (25, 115, 1500),
    )
    for vtp in VTP_CODES:
        item = next((row for row in accessories if row["materialCode"] == vtp), None)
        detail = (
            f'{item["materialName"]}; {item["unit"]}; PriceBank {item["unitPriceVnd"]} VND'
            if item else "Không có dòng PriceBank ACTIVE."
        )
        append_case(
            f"VTP-{vtp}", "Sơn hoàn thiện + gói vật tư thi công",
            f"Khách cần ván sàn có sơn và gói thi công {vtp}.",
            sample, 1, "FINISHED_WITH_ACCESSORIES", vtp, 1.0, detail,
        )

    first_two = [
        p for p in active_profiles
        if p["productCategory"] in ("INDOOR_FLOORING", "INDOOR_WALL_CEILING")
        and p["finishType"] == "FINISHED" and source_price_vnd(p) is not None
        and source_cost_vnd(p) is not None and p["unit"] == "m2"
    ]
    if len(first_two) >= 2:
        unit_prices = [round(source_price_vnd(p)) for p in first_two[:2]]
        subtotal = sum(unit_prices)
        vat = round(subtotal * 0.08)
        grand = round(subtotal + subtotal * 0.08)
        ratios = [cost_price_ratio(p, source_price_vnd(p)) for p in first_two[:2]]
        route = approval_route(max(r for r in ratios if r is not None), 1.0, subtotal + subtotal * 0.08, settings)
        sheet.append([
            "MULTI-ITEM-2", "Một RFQ gồm 2 hạng mục, tổng tiền và VAT",
            "Báo giá một hạng mục sàn và một hạng mục vách trong cùng dự án.",
            "CÔNG TY TEST TDH / UAT TDSW 2026-12-10",
            f'{first_two[0]["profileCode"]} + {first_two[1]["profileCode"]}',
            "INDOOR_FLOORING + INDOOR_WALL_CEILING", "Theo từng profile", "Theo từng profile",
            "Theo từng profile", "STANDARD", "", "", "", "1 + 1", "m² mỗi hạng mục", "FINISHED",
            "NONE", 1.0, 0.08, sum(unit_prices), subtotal, vat, grand, route,
            "Thêm hạng mục thứ hai; kiểm tra từng item, subtotal = tổng 2 item; VAT 8%; grand total đúng.",
            None, None, "", "",
        ])
    else:
        sheet.append(["MULTI-ITEM-2", "Một RFQ gồm 2 hạng mục", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", None, None, None, None, "", "BLOCKED: thiếu hai profile m² phù hợp.", None, None, "BLOCKED", ""])
    if sample:
        for case_id, multiplier in [("APPROVAL-MULT-097", 0.97), ("APPROVAL-MULT-090", 0.90)]:
            append_case(
                case_id, "Luồng duyệt theo hệ số Sales",
                f"Khách yêu cầu báo giá profile mẫu với hệ số {multiplier:.2f}.",
                sample, 1, "FINISHED", "NONE", multiplier,
                "Mong đợi 0.97 chuyển Quản lý Kinh doanh; 0.90 chuyển Tổng Giám đốc, trừ khi điều kiện giá trị/Cost-Price có mức ưu tiên cao hơn.",
            )
    veneer_cases = [
        ("VENEER-BEECH-FIG", "beech", "Beech sọc Fig"),
        ("VENEER-BIRDSEYE-MAPLE", "birdseye maple", "Birdseye Maple"),
        ("VENEER-CHERRY-BURL", "cherry burl", "Cherry Burl"),
        ("VENEER-EBONY", "ebony", "Ebony"),
        ("VENEER-SYCAMORE", "sycamore", "Sycamore"),
    ]
    for case_id, keyword, label in veneer_cases:
        profile = next((
            p for p in active_profiles
            if keyword in p["productName"].casefold()
            and p["finishType"] in ("FINISHED", "NONE")
            and source_price_vnd(p) is not None and source_cost_vnd(p) is not None
        ), None)
        if profile:
            finishing, display = standard_finishing(profile)
            append_case(
                case_id, "Đối soát veneer đặc thù đã có profile ACTIVE",
                f"Khách hỏi phương án veneer {label}; chọn profile nguồn đúng cấu hình, không ghép giá từ vật tư khác.",
                profile, 1, finishing, "NONE", 1.0,
                f"Veneer đặc thù có profile active; cần xác minh đúng tên/option trong dropdown. {display}.",
            )
    style_sheet(sheet, [22, 36, 56, 40, 30, 30, 20, 22, 42, 18, 12, 12, 12, 18, 18, 28, 22, 14, 12, 24, 24, 22, 24, 26, 70, 24, 24, 20, 38], "WorkflowCases")
    return sheet.max_row - 1


def write_overview(workbook, profiles, active, drafts, counts, eligible_count, gaps, workflows, settings, accessories):
    sheet = workbook.create_sheet("Tổng quan", 0)
    rows = [
        ["MA TRẬN UAT BÁO GIÁ SALES — TD SHIELDWOOD", "Dữ liệu chụp từ ProductCostingProfile / PriceBank; chỉ truy vấn đọc."],
        ["Ngày tạo", datetime.now().strftime("%Y-%m-%d %H:%M")],
        ["Database snapshot", "Cấu hình từ .env hiện tại; kiểm tra môi trường DB trước khi dùng."],
        ["Số profile runtime ACTIVE", len(active)],
        ["ACTIVE có cả giá bán và giá vốn", eligible_count],
        ["Số profile DRAFT / inactive", len(drafts)],
        ["Số profile truy vấn từ 11 workbook runtime", len(profiles)],
        ["Mã catalog không có profile giá", gaps],
        ["Tình huống bổ sung", workflows],
        ["PriceBank VTP active", len(accessories)],
        ["Tỷ lệ Cost/Price duyệt Executive", settings["ratio"]],
        ["Hệ số dưới ngưỡng Executive", settings["executive_multiplier"]],
        ["Ngưỡng hợp đồng Tổng Giám đốc (VND)", settings["executive_contract"]],
        ["FX USD/VND dùng cho quy đổi test", settings["exchange_rate"]],
        ["Cách đọc số lượng", "Mỗi dòng ACTIVE = một profile cấu hình, không phải một SKU duy nhất."],
        ["Giá tham chiếu", "Dùng giá baseline trong profile; USD được quy đổi theo FX ghi trên profile; Master override = FALSE."],
        ["Quy trình chạy", "Dùng trước nút Tính giá; chỉ lưu/gửi RFQ trên UAT được duyệt, không tạo 403 RFQ ở production."],
        ["Các trường khách hàng", "Tên KH, loại KH, dự án; địa điểm có trên UI nhưng payload create hiện chưa gửi projectLocation."],
        ["Các trường hạng mục", "Nhóm, gỗ/veneer, cấu trúc, cốt, quy cách, số lượng/đơn vị, hoàn thiện, VTP/accessories, hệ số, VAT."],
        ["Profile code", "Chỉ dùng đối chiếu; Sales chọn qua dropdown. Nếu dropdown không thể chọn profile tương ứng, ghi FAIL và bằng chứng."],
        ["Quy cách custom", "Dùng tab Custom VTP multi-item; giá gần nhất chỉ là giá ướm, kỳ vọng gắn CUSTOM_SPEC_PENDING và chờ Kỹ thuật."],
        ["Mã chưa hỗ trợ", "B01–B13, P07–P11 và CLT hiện không có profile ACTIVE tương ứng; kỳ vọng không tính giá giả."],
        ["DRAFT", "Tab Profiles DRAFT liệt kê toàn bộ dòng chưa được phép tính; không publish/activate để chạy test."],
        ["Cách ghi kết quả", "Điền cột thực tế, PASS/FAIL/BLOCKED, RFQ/bằng chứng và defect; so sánh cả profile, giá, VAT, tổng và approval."],
        ["Giới hạn", "ACTIVE có giá/cost không chứng minh quy cách/BOM/hoàn thiện đã được nhà máy và Finance phê duyệt 100%."],
        ["Sản phẩm trong DB theo nhóm", " / ".join(f'{CATEGORY_VI.get(k, k)}: {v}' for k, v in sorted(counts.items()))],
        ["Luồng duyệt*", "Luồng dự kiến theo setting snapshot khi tạo file; hệ thống live có thể thay đổi settings."],
    ]
    for row in rows:
        sheet.append(row)
    sheet.column_dimensions["A"].width = 38
    sheet.column_dimensions["B"].width = 120
    sheet.sheet_view.showGridLines = False
    sheet.freeze_panes = "A2"
    sheet.row_dimensions[1].height = 30
    sheet["A1"].font = Font(bold=True, color="FFFFFF", size=14)
    sheet["A1"].fill = PatternFill("solid", fgColor="24476B")
    sheet["B1"].fill = PatternFill("solid", fgColor="24476B")
    sheet["B1"].font = Font(bold=True, color="FFFFFF")
    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
        row[0].font = Font(bold=True, color="24476B")
    sheet["B11"].number_format = "0.00%"
    sheet["B12"].number_format = "0.00"
    sheet["B13"].number_format = '#,##0'
    sheet["B14"].number_format = '#,##0'


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    snapshot = fetch_database_snapshot()
    profiles = snapshot["profiles"]
    settings = normalized_settings(snapshot["settings"])
    accessories = snapshot["accessories"]
    workbook = Workbook()
    workbook.remove(workbook.active)
    active, counts, eligible_count = write_active_profiles(workbook, profiles, settings)
    drafts = write_draft_profiles(workbook, profiles)
    gap_count = write_unconfigured_cases(workbook, profiles, snapshot["veneerMaterials"])
    workflow_count = write_workflow_cases(workbook, active, accessories, settings)
    write_overview(workbook, profiles, active, drafts, counts, eligible_count, gap_count, workflow_count, settings, accessories)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    workbook.save(OUTPUT)
    print(f"Workbook nguồn runtime: 11")
    print(f"Profile records: {len(profiles)}")
    print(f"Profile ACTIVE: {len(active)}; có giá và cost: {eligible_count}")
    print(f"Profile DRAFT/inactive: {len(drafts)}")
    print(f"Mã catalog chưa cấu hình: {gap_count}")
    print(f"Tình huống custom/VTP/multi-item/approval: {workflow_count}")
    print(f"File Excel: {OUTPUT}")
    print("\nMa trận profile ACTIVE theo nhóm:")
    print(f"{'Nhóm sản phẩm':<34} {'Số profile':>12}")
    for category, count in sorted(counts.items()):
        print(f"{CATEGORY_VI.get(category, category):<34} {count:>12}")
    print(f"{'Tổng':<34} {sum(counts.values()):>12}")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError) as error:
        print(f"Lỗi tạo ma trận: {error}", file=sys.stderr)
        raise SystemExit(1) from error
