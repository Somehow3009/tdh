const approvalStatusLabels: Record<string, string> = {
  NEW: "Mới tạo",
  DRAFT: "Bản nháp",
  CALCULATED: "Đã tính giá",
  REVISION: "Đang chỉnh sửa",
  AUTO_APPROVED: "Tự động duyệt",
  PENDING_SALES_MGR: "Chờ Giám đốc Điều hành và Kinh doanh duyệt",
  PENDING_PRICING: "Chờ Phòng Báo giá",
  PENDING_PRICING_MGR: "Chờ Trưởng phòng Báo giá",
  PENDING_EXEC: "Chờ Tổng Giám đốc duyệt",
  PENDING_PRICING_AND_EXEC: "Chờ Báo giá và Tổng Giám đốc duyệt",
  CUSTOM_SPEC_PENDING: "Quy cách ngoài Catalog · Đang thẩm định",
  UNCONFIGURED: "Chưa đủ dữ liệu tính giá",
  APPROVED: "Đã duyệt",
  REJECTED: "Đã từ chối · luồng kết thúc",
  WIN: "Đã chốt hợp đồng",
  LOST: "Không chốt hợp đồng",
  PENDING: "Đang thương lượng",
  WON: "Đã chốt hợp đồng",
};

export function approvalStatusLabel(status: string): string {
  return approvalStatusLabels[status] ?? status.replaceAll("_", " ");
}

export function statusBadgeClass(status: string): string {
  if (["AUTO_APPROVED", "APPROVED", "WON", "GREEN", "COMPLETE"].includes(status)) return "tdh-badge-positive";
  if (["REJECTED", "LOST", "RED", "OVERDUE"].includes(status)) return "tdh-badge-danger";
  if (status.startsWith("PENDING_") || ["DRAFT", "CUSTOM_SPEC_PENDING", "UNCONFIGURED", "YELLOW", "PAUSED"].includes(status)) return "tdh-badge-warning";
  return "border-slate-200 bg-slate-100 text-slate-700";
}

export function departmentLabelVi(department: string | null | undefined): string {
  if (!department) return "Chưa phân công";
  const labels: Record<string, string> = {
    SALES: "Kinh doanh",
    TECHNICAL: "Kỹ thuật",
    PRICING: "Báo giá",
    EXECUTIVE: "Tổng Giám đốc",
    COMPLETE: "Hoàn tất",
  };
  return labels[department] ?? department;
}

export function finishingOptionLabel(value: string): string {
  const labels: Record<string, string> = {
    UNFINISHED: "Ván mộc · Chưa sơn",
    FINISHED: "Sơn hoàn thiện",
    FINISHED_WITH_ACCESSORIES: "Sơn + Vật tư phụ thi công",
  };
  return labels[value] ?? value.replaceAll("_", " ");
}
