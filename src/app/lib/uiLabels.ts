const approvalStatusLabels: Record<string, string> = {
  NEW: "Mới tạo",
  DRAFT: "Bản nháp",
  CALCULATED: "Đã tính giá",
  REVISION: "Đang chỉnh sửa",
  AUTO_APPROVED: "Tự động duyệt",
  PENDING_SALES_MGR: "Chờ Chị Dung duyệt",
  PENDING_PRICING: "Chờ Phòng Báo giá",
  PENDING_PRICING_MGR: "Chờ Trưởng phòng Báo giá",
  PENDING_EXEC: "Chờ Sếp Hiếu duyệt",
  PENDING_PRICING_AND_EXEC: "Chờ Báo giá và Điều hành duyệt",
  CUSTOM_SPEC_PENDING: "Quy cách ngoài Catalog · Đang thẩm định",
  UNCONFIGURED: "Chưa đủ dữ liệu tính giá",
  APPROVED: "Đã duyệt",
  REJECTED: "Yêu cầu chỉnh sửa",
  WON: "Đã chốt hợp đồng",
  LOST: "Không chốt hợp đồng",
};

export function approvalStatusLabel(status: string): string {
  return approvalStatusLabels[status] ?? status.replaceAll("_", " ");
}

export function slaStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    GREEN: "Trong hạn",
    YELLOW: "Sắp trễ",
    RED: "Quá hạn",
    COMPLETE: "Hoàn tất",
    PAUSED: "Tạm dừng",
  };
  return labels[status] ?? status;
}

export function departmentLabelVi(department: string | null | undefined): string {
  if (!department) return "Chưa phân công";
  const labels: Record<string, string> = {
    SALES: "Kinh doanh",
    TECHNICAL: "Kỹ thuật",
    PRICING: "Báo giá",
    EXECUTIVE: "Ban Điều hành",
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
