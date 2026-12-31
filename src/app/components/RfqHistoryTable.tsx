"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import DocumentPreviewModal from "./DocumentPreviewModal";
import RfqVersionHistoryPanel from "./RfqVersionHistoryPanel";
import { defaultIctDateRange, formatIctDate } from "../lib/dateTime";
import RfqDetailShell from "./RfqDetailShell";
import { notifyRfqUpdated, useLiveRefresh, useRfqDeepLink } from "../lib/liveRefresh";
import type { MasterVersions } from "./MasterVersionBadges";
import { roundVND } from "../../server/services/mathUtils";
import { canSalesApproverAct } from "../../server/services/approvalPolicy";
import { canReviseQuotationStatus, isClosedQuotationStatus } from "../../server/services/quotationPermissions";
import { formatRfqHistoryQuantity } from "../lib/rfqHistoryFormat";
import { confirmAction, notifyActionComplete, requestTextInput } from "../lib/actionFeedback";
import ActionIcon from "./ActionIcon";
import { createIdempotencyKey } from "../lib/idempotency";
import { approvalStatusLabel, departmentLabelVi, statusBadgeClass } from "../lib/uiLabels";
import ResponsiveColumnHeading from "./ResponsiveColumnHeading";
import { formatBusinessMultiplier, getMultiplierNote } from "../lib/salesMultiplier";

type Quotation = {
  id: string; rfqCode: string; customerName: string; customerType?: "INDIVIDUAL" | "COMPANY"; projectName?: string | null; masterVersions?: MasterVersions; costingProfileCode?: string | null; productCategory: string; specType: string;
  items?: Array<{ quantity: number; quantityUnit: string; productFamily?: string; productSpec?: string }>;
  woodFaceType: string; areaSqm: number; proposedPriceVnd?: number; baseTargetPriceVnd?: number; salesMultiplier?: number;
  discountPercent?: number; discountAmountVnd?: number; proposedTotalVnd?: number; approvalStatus: string; dealStatus?: "PENDING" | "WIN" | "LOST" | null; lostReason?: string | null; quoteVersion: string; slaDeadline?: string | null;
  isLocked?: boolean; lockedAt?: string | null; lockedByUserId?: string | null;
  slaStatus: string; createdAt: string; rejectionReason?: string | null; dealLossReason?: string | null;
  pricingApprovedAt?: string | null; executiveApprovedAt?: string | null;
  currentStageDepartment?: string | null; stageDeadline?: string | null; completedAt?: string | null;
  assignedManagerId?: string | null;
  totalDurationMinutes?: number | null; elapsedMinutes?: number | null; stageSlaStatus?: string; isPriority?: boolean;
  workflowStatus?: string; isCustomSpecPending?: boolean;
  createdBy?: { fullName?: string };
};
type UserOption = { id: string; fullName: string; username: string };
const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
function priceDifferenceLabel(amount: number) {
  if (amount > 0) return `−${money.format(roundVND(amount))} ₫`;
  if (amount < 0) return `+${money.format(roundVND(Math.abs(amount)))} ₫`;
  return `${money.format(0)} ₫`;
}
const apiHeaders = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` });
function rowQuantityLabel(row: Quotation): string {
  return formatRfqHistoryQuantity(row.productCategory, row.items, row.areaSqm);
}

function rowProductLabel(row: Quotation): string {
  if (row.productCategory === "MULTI_ITEM") return row.items?.length ? `${row.items.length} hạng mục` : "Nhiều hạng mục";
  return `${row.productCategory.replaceAll("_", " ")} · ${row.specType} · ${row.woodFaceType}`;
}

function compactApprovalLabel(status: string) {
  const labels: Record<string, string> = {
    CUSTOM_SPEC_PENDING: "Chờ kỹ thuật",
    TEAM_LEAD_REVIEW: "Chờ Trưởng nhóm",
    SALES_DIRECTOR_REVIEW: "Chờ Giám đốc",
    PENDING_SALES_MGR: "Chờ duyệt Sales",
    PENDING_PRICING: "Chờ Báo giá",
    PENDING_EXEC: "Chờ Tổng Giám đốc",
    PENDING_PRICING_AND_EXEC: "Chờ nhiều cấp",
    REJECTED: "Đã từ chối",
    AUTO_APPROVED: "Tự động duyệt",
    APPROVED: "Đã duyệt",
    WON: "Đã chốt",
    LOST: "Không chốt",
    PENDING: "Đang thương lượng",
    WIN: "Đã chốt",
  };
  return labels[status] ?? approvalStatusLabel(status);
}

function approvalLabelForViewer(row: Quotation, role: string, actorUserId: string): string {
  if (row.currentStageDepartment === "SALES") {
    if (role === "SALES_TEAM_LEAD" && row.assignedManagerId === actorUserId) return "TEAM_LEAD_REVIEW";
    if (role === "SALES_DIRECTOR" && row.assignedManagerId === actorUserId) return "SALES_DIRECTOR_REVIEW";
    if (role === "SALES_TEAM_LEAD" && row.approvalStatus === "PENDING_SALES_MGR" && row.assignedManagerId !== actorUserId) {
      return "SALES_DIRECTOR_REVIEW";
    }
  }
  return row.workflowStatus ?? row.approvalStatus;
}

export default function RfqHistoryTable({ onDetail, onRevise, detailLabel = "Mở chi tiết", largeOrPending = false, approvalStatusOverride, compactFilters = false, headerTitle, onAnalyze }: {
  onDetail?: (id: string) => void; onRevise?: (id: string) => void; detailLabel?: string; largeOrPending?: boolean; approvalStatusOverride?: string; compactFilters?: boolean;
  headerTitle?: string; onAnalyze?: () => void;
} = {}) {
  const [rows, setRows] = useState<Quotation[]>([]);
  const [role, setRole] = useState("");
  const [actorUserId, setActorUserId] = useState("");
  const [error, setError] = useState("");
  const [summaryId, setSummaryId] = useState<string | null>(null);
  const [summaryDetail, setSummaryDetail] = useState<Quotation | null>(null);
  const [salesUsers, setSalesUsers] = useState<UserOption[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [documentPreview, setDocumentPreview] = useState<{ id: string; code: string; kind: "pdf"; details: { customerName: string; productCategory: string; specType: string; woodFaceType: string; areaSqm: number; proposedPriceVnd?: number } } | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [repricingId, setRepricingId] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const hasLoadedRef = useRef(false);
  const [filters, setFilters] = useState(() => ({ search: "", productCategory: "", approvalStatus: "", dealStatus: "", ...defaultIctDateRange(), minPrice: "", maxPrice: "", salesUserId: "", sortBy: "createdAt", sortOrder: "desc", limit: "10" }));
  useEffect(() => { setFilters((current) => current.approvalStatus === (approvalStatusOverride ?? "") ? current : { ...current, approvalStatus: approvalStatusOverride ?? "" }); }, [approvalStatusOverride]);
  useRfqDeepLink((id, action) => {
    if (action === "REVISION" || action === "DETAIL") return;
    if (onDetail) { onDetail(id); return; }
    setSummaryId(id);
    const listed = rows.find((row) => row.id === id);
    if (listed) { setSummaryDetail(listed); return; }
    setSummaryDetail(null);
    fetch(`/api/v1/quotations/${id}`, { headers: apiHeaders() }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không mở được báo giá từ thông báo");
      setSummaryDetail(body as Quotation);
    }).catch((cause: unknown) => setError(friendlyErrorMessage(cause, "Không mở được báo giá từ thông báo")));
  });

  const reload = useCallback(async (page = 1) => {
    if (!hasLoadedRef.current) setInitialLoading(true);
    const user = JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}");
    setRole(user.role ?? "");
    setActorUserId(typeof user.id === "string" ? user.id : "");
    const params = new URLSearchParams({ page: String(page), limit: filters.limit });
    Object.entries(filters).forEach(([key, value]) => { if (value && key !== "limit") params.set(key, value); });
    if (largeOrPending) params.set("largeOrPending", "true");
    const response = await fetch(`/api/v1/quotations?${params}`, { headers: apiHeaders() });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Không tải được lịch sử báo giá");
    setRows(body.quotations as Quotation[]);
    setPagination(body.pagination);
    setError("");
    setLastUpdated(new Date());
    hasLoadedRef.current = true;
  }, [filters, largeOrPending]);

  async function refreshNow() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await reload(pagination.page);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không làm mới được danh sách báo giá"));
    } finally {
      setInitialLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void reload(1).catch((cause) => { setError(friendlyErrorMessage(cause, "Không tải được lịch sử")); setInitialLoading(false); }); }, 250);
    return () => window.clearTimeout(timer);
  }, [reload]);
  useLiveRefresh(() => reload(pagination.page).catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được lịch sử"))));
  useEffect(() => {
    if (!["EXECUTIVE", "SALES_DIRECTOR", "PRICING_MANAGER", "TECH_MANAGER", "SYSTEM_ADMIN"].includes(role)) return;
    fetch("/api/v1/quotations/sales-users", { headers: apiHeaders() }).then((response) => response.json()).then((body) => setSalesUsers(body.users ?? [])).catch(() => setSalesUsers([]));
  }, [role]);

  async function decide(id: string, decision: "APPROVE" | "REJECT") {
    setError("");
    const enteredReason = decision === "REJECT" ? await requestTextInput("Nhập nội dung cần Sales cập nhật.", {
      title: "Yêu cầu chỉnh sửa", confirmLabel: "Tiếp tục", placeholder: "Lý do phản hồi", multiline: true,
    }) : null;
    const reason = enteredReason?.trim() || undefined;
    if (decision === "REJECT" && !reason) return;
    const previous = rows.find((row) => row.id === id);
    const rfqCode = previous?.rfqCode ?? id;
    if (!await confirmAction(decision === "APPROVE" ? `Phê duyệt báo giá ${rfqCode}?` : `Gửi yêu cầu chỉnh sửa ${rfqCode} cho Sales?`, {
      title: decision === "APPROVE" ? "Phê duyệt báo giá" : "Yêu cầu chỉnh sửa",
      confirmLabel: decision === "APPROVE" ? "Phê duyệt" : "Gửi yêu cầu",
      danger: decision === "REJECT",
    })) return;
    if (previous) {
      const now = new Date().toISOString();
      const next = { ...previous };
      if (decision === "REJECT") next.approvalStatus = "REJECTED";
      else if (previous.approvalStatus === "PENDING_SALES_MGR" && role === "SALES_DIRECTOR") next.approvalStatus = "APPROVED";
      else if (role === "PRICING_MANAGER") {
        next.pricingApprovedAt = now;
        if (previous.executiveApprovedAt) next.approvalStatus = "APPROVED";
      } else if (role === "EXECUTIVE") {
        next.executiveApprovedAt = now;
        if (previous.pricingApprovedAt) next.approvalStatus = "APPROVED";
      }
      setRows((current) => current.map((row) => row.id === id ? next : row));
    }
    try {
      const response = await fetch(`/api/v1/quotations/${id}/approve`, { method: "POST", headers: apiHeaders(), body: JSON.stringify({ decision, ...(reason ? { reason } : {}) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không cập nhật được trạng thái báo giá");
      setRows((current) => current.map((row) => row.id === id ? { ...row, ...body } : row));
      notifyRfqUpdated();
      notifyActionComplete(decision === "APPROVE" ? `Đã phê duyệt báo giá ${previous?.rfqCode ?? id}; trạng thái: ${approvalStatusLabel(body.approvalStatus ?? "APPROVED")}.` : `Đã gửi yêu cầu chỉnh sửa báo giá ${previous?.rfqCode ?? id}.`);
    } catch (cause) {
      if (previous) setRows((current) => current.map((row) => row.id === id ? previous : row));
      setError(friendlyErrorMessage(cause, "Không cập nhật được trạng thái báo giá"));
    }
  }

  async function stageAction(id: string, action: "stage/complete" | "lock" | "unlock") {
    setError("");
    const labels: Record<typeof action, string> = { "stage/complete": "Hoàn tất công đoạn", lock: "Khóa báo giá", unlock: "Mở khóa báo giá" };
    const quote = rows.find((row) => row.id === id);
    if (!await confirmAction(`${labels[action]}${quote ? ` cho ${quote.rfqCode}` : ""}?`, {
      title: labels[action], confirmLabel: labels[action], danger: action === "lock",
    })) return;
    const previous = rows.find((row) => row.id === id);
    if (previous) {
      const now = new Date().toISOString();
      const optimistic = action === "lock" ? { ...previous, isLocked: true, lockedAt: now }
        : action === "unlock" ? { ...previous, isLocked: false, lockedAt: null, lockedByUserId: null }
        : { ...previous, completedAt: now, currentStageDepartment: null };
      setRows((current) => current.map((row) => row.id === id ? optimistic : row));
    }
    try {
      const response = await fetch(`/api/v1/quotations/${id}/${action}`, { method: "POST", headers: apiHeaders(), body: JSON.stringify({}) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không cập nhật được hồ sơ");
      if (body.quotation) setRows((current) => current.map((row) => row.id === id ? { ...row, ...body.quotation } : row));
      notifyRfqUpdated();
      notifyActionComplete(`${labels[action]} thành công.`);
    } catch (cause) {
      if (previous) setRows((current) => current.map((row) => row.id === id ? previous : row));
      setError(friendlyErrorMessage(cause, "Không cập nhật được hồ sơ"));
    }
  }

  async function recordDeal(id: string, status: "WIN" | "LOST") {
    const choices = ["Giá cao so với đối thủ", "Trễ tiến độ báo giá", "Khách hủy dự án", "Khách đổi phương án"];
    const answer = status === "LOST" ? (await requestTextInput(`Chọn số 1–4 hoặc nhập lý do khác:\n${choices.map((choice, index) => `${index + 1}. ${choice}`).join("\n")}`, {
      title: "Lý do thua thầu", confirmLabel: "Tiếp tục", placeholder: "Nhập số hoặc lý do", multiline: true,
    }))?.trim() : undefined;
    const reason = answer && /^[1-4]$/.test(answer) ? choices[Number(answer) - 1] : answer;
    if (status === "LOST" && !reason) return;
    const previous = rows.find((row) => row.id === id);
    if (!await confirmAction(status === "WIN" ? `Ghi nhận báo giá ${previous?.rfqCode ?? ""} đã chốt thành công?` : `Ghi nhận báo giá ${previous?.rfqCode ?? ""} chưa chốt?\nLý do: ${reason}`, {
      title: status === "WIN" ? "Chốt deal" : "Ghi nhận thua thầu", confirmLabel: "Xác nhận", danger: status === "LOST",
    })) return;
    setRows((current) => current.map((row) => row.id === id ? { ...row, dealStatus: status, lostReason: reason ?? null } : row));
    try {
      const response = await fetch(`/api/v1/quotations/${id}/deal`, { method: "POST", headers: apiHeaders(), body: JSON.stringify({ status, ...(reason ? { reason } : {}) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không cập nhật được kết quả deal");
      notifyRfqUpdated();
      notifyActionComplete(status === "WIN" ? "Đã ghi nhận kết quả WIN." : "Đã ghi nhận kết quả LOST.");
    } catch (cause) {
      if (previous) setRows((current) => current.map((row) => row.id === id ? previous : row));
      setError(friendlyErrorMessage(cause, "Không cập nhật được kết quả deal"));
    }
  }

  async function repriceFromCurrentMaster(row: Quotation) {
    const reason = (await requestTextInput(`Nhập lý do tính lại ${row.rfqCode} theo bảng giá hiện hành.`, {
      title: "Tính lại theo giá mới", confirmLabel: "Tiếp tục", placeholder: "Lý do", multiline: true,
    }))?.trim();
    if (!reason || reason.length < 5) return;
    if (!await confirmAction(`Thao tác sẽ tạo phiên bản mới và có thể chuyển hồ sơ sang luồng duyệt.`, {
      title: `Tính lại ${row.rfqCode}?`, confirmLabel: "Tính lại",
    })) return;
    setRepricingId(row.id);
    setError("");
    try {
      const response = await fetch(`/api/v1/quotations/${row.id}/reprice-latest`, {
        method: "POST",
        headers: { ...apiHeaders(), "x-idempotency-key": createIdempotencyKey() },
        body: JSON.stringify({ reason }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không tính lại được báo giá theo giá mới.");
      notifyRfqUpdated();
      notifyActionComplete(`Đã tạo phiên bản ${body.quotation?.quoteVersion ?? "mới"} cho báo giá ${row.rfqCode}; trạng thái: ${approvalStatusLabel(body.approvalStatus ?? row.approvalStatus)}.`);
      await reload(pagination.page);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không tính lại được báo giá theo giá mới."));
    } finally {
      setRepricingId(null);
    }
  }

  function changeFilter(key: keyof typeof filters, value: string) { setFilters((current) => ({ ...current, [key]: value })); }
  const showFinancials = role !== "TECH_STAFF" && role !== "TECH_MANAGER";
  const columnCount = showFinancials ? 7 : 6;
  const selectClass = "h-9 rounded-lg border border-slate-200/70 bg-white px-3 text-sm text-slate-700 outline-none focus:border-tdh-500";
  const dateLabel = (value: string) => {
    const [year, month, day] = value.split("-");
    return `${day}/${month}/${year}`;
  };
  const dateRange = `Từ ${filters.startDate ? dateLabel(filters.startDate) : "không giới hạn"} đến ${filters.endDate ? dateLabel(filters.endDate) : "không giới hạn"}`;
  const updateLabel = refreshing ? "Đang làm mới…" : lastUpdated ? `Cập nhật lúc ${lastUpdated.toLocaleTimeString("vi-VN")}` : "";
  return <section className="board-ui-dashboard overflow-hidden rounded-xl border border-slate-200/70 bg-white">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 px-4 py-3 sm:px-5">
      <div className="min-w-0">
        <h2 className="truncate text-sm font-semibold text-slate-900">{headerTitle ?? (largeOrPending ? "Đơn hàng lớn và chờ duyệt" : "Lịch sử báo giá")}</h2>
        <p className="mt-1 text-[11px] text-slate-500" aria-live="polite">{pagination.total.toLocaleString("vi-VN")} hồ sơ{updateLabel ? ` · ${updateLabel}` : ""}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {onAnalyze && <button type="button" aria-label="Mở phân tích" title="Phân tích" onClick={onAnalyze} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"><ActionIcon name="chart"/></button>}
        <button type="button" aria-label="Làm mới danh sách báo giá" title="Làm mới" onClick={() => void refreshNow()} disabled={refreshing} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50"><ActionIcon name="refresh" className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}/></button>
        <label className="shrink-0 text-xs font-medium text-slate-500">Hiển thị<select aria-label="Số dòng mỗi trang" className={`${selectClass} ml-2`} value={filters.limit} onChange={(event) => changeFilter("limit", event.target.value)}><option value="10">10</option><option value="20">20</option><option value="50">50</option></select></label>
      </div>
    </div>
    <div className={`flex flex-wrap items-center gap-2 border-b border-slate-200/70 bg-white ${compactFilters ? "p-3" : "p-3"}`}>
      <input aria-label="Tìm mã báo giá hoặc khách hàng" placeholder="Tìm mã báo giá, khách hàng" className={`${selectClass} min-w-[180px] flex-1`} value={filters.search} onChange={(event) => changeFilter("search", event.target.value)} />
      <select aria-label="Trạng thái duyệt" className={`${selectClass} min-w-[140px] flex-1 sm:flex-none`} value={filters.approvalStatus} onChange={(event) => changeFilter("approvalStatus", event.target.value)}><option value="">Mọi trạng thái duyệt</option>{["CUSTOM_SPEC_PENDING", "AUTO_APPROVED", "PENDING_SALES_MGR", "PENDING_PRICING", "PENDING_EXEC", "PENDING_PRICING_AND_EXEC", "APPROVED", "REJECTED"].map((status) => <option key={status} value={status}>{compactFilters ? compactApprovalLabel(status) : approvalStatusLabel(status)}</option>)}</select>
      <select aria-label="Tình trạng đơn hàng" className={`${selectClass} min-w-[140px] flex-1 sm:flex-none`} value={filters.dealStatus} onChange={(event) => changeFilter("dealStatus", event.target.value)}><option value="">Mọi tình trạng đơn</option>{["PENDING", "WIN", "LOST"].map((status) => <option key={status} value={status}>{compactApprovalLabel(status)}</option>)}</select>
      <details className="relative">
        <summary aria-label="Mở bộ lọc" title="Bộ lọc" className="grid h-10 w-10 cursor-pointer list-none place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"><ActionIcon name="filter"/></summary>
        <div className="absolute right-0 z-20 mt-2 grid w-[min(90vw,36rem)] gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2">
          <select aria-label="Nhóm sản phẩm" className={selectClass} value={filters.productCategory} onChange={(event) => changeFilter("productCategory", event.target.value)}><option value="">Tất cả sản phẩm</option><option value="INDOOR_FLOORING">Ván sàn trong nhà</option><option value="INDOOR_WALL_CEILING">Vách / trần trong nhà</option><option value="OUTDOOR_WALL">Vách / trần ngoài nhà Thermo</option><option value="OUTDOOR_DECKING">Decking ngoài trời</option></select>
          {salesUsers.length > 0 && <select aria-label="Sales phụ trách" className={selectClass} value={filters.salesUserId} onChange={(event) => changeFilter("salesUserId", event.target.value)}><option value="">Tất cả Sales</option>{salesUsers.map((user) => <option key={user.id} value={user.id}>{user.fullName} · {user.username}</option>)}</select>}
          <label className="text-xs text-slate-500">Từ ngày<input aria-label="Từ ngày" type="date" className={`${selectClass} mt-1 block w-full`} value={filters.startDate} onChange={(event) => changeFilter("startDate", event.target.value)} /></label>
          <label className="text-xs text-slate-500">Đến ngày<input aria-label="Đến ngày" type="date" className={`${selectClass} mt-1 block w-full`} value={filters.endDate} onChange={(event) => changeFilter("endDate", event.target.value)} /></label>
          {!compactFilters && <>
            <input aria-label="Giá trị đơn hàng tối thiểu" type="number" min="0" placeholder="Giá trị đơn từ (₫)" className={selectClass} value={filters.minPrice} onChange={(event) => changeFilter("minPrice", event.target.value)} />
            <input aria-label="Giá trị đơn hàng tối đa" type="number" min="0" placeholder="Giá trị đơn đến (₫)" className={selectClass} value={filters.maxPrice} onChange={(event) => changeFilter("maxPrice", event.target.value)} />
            <select aria-label="Sắp xếp theo" className={selectClass} value={filters.sortBy} onChange={(event) => changeFilter("sortBy", event.target.value)}><option value="createdAt">Ngày tạo</option><option value="rfqCode">Mã báo giá</option><option value="customerName">Khách hàng</option><option value="proposedPriceVnd">Đơn giá</option><option value="areaSqm">Diện tích</option><option value="approvalStatus">Trạng thái duyệt</option></select>
            <select aria-label="Thứ tự sắp xếp" className={selectClass} value={filters.sortOrder} onChange={(event) => changeFilter("sortOrder", event.target.value)}><option value="desc">Mới trước / giảm dần</option><option value="asc">Cũ trước / tăng dần</option></select>
          </>}
        </div>
      </details>
    </div>
    {error && <p role="alert" className="m-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <div className="overflow-x-auto xl:overflow-x-visible"><table className="w-full min-w-[880px] table-fixed text-left text-sm xl:min-w-0 [&_th]:px-2 [&_th]:py-2">
      <colgroup>{showFinancials
        ? <><col style={{ width: "12%" }}/><col style={{ width: "20%" }}/><col style={{ width: "20%" }}/><col style={{ width: "15%" }}/><col style={{ width: "17%" }}/><col style={{ width: "8%" }}/><col style={{ width: "8%" }}/></>
        : <><col style={{ width: "14%" }}/><col style={{ width: "24%" }}/><col style={{ width: "24%" }}/><col style={{ width: "20%" }}/><col style={{ width: "10%" }}/><col style={{ width: "8%" }}/></>}
      </colgroup>
      <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>{[
        { label: "Mã báo giá", icon: "🔖" }, { label: "Khách hàng / Sales", icon: "👥" }, { label: "Hạng mục / số lượng", icon: "📦" },
        ...(showFinancials ? [{ label: "Giá trị báo giá", icon: "💰" }] : []),
        { label: "Trạng thái", icon: "✓" }, { label: "Ngày tạo", icon: "📅" }, { label: "Thao tác", icon: "↗" },
      ].map(({ label, icon }) => <th key={label}><ResponsiveColumnHeading label={label} icon={icon}/></th>)}</tr></thead>
      <tbody>      {rows.map((row) => {
        const isClosed = isClosedQuotationStatus(row.approvalStatus, row.dealStatus);
        const approvalLabel = approvalLabelForViewer(row, role, actorUserId);
        const canDecide = !isClosed && (canSalesApproverAct(role, row.approvalStatus, row.currentStageDepartment,
          row.assignedManagerId, actorUserId) || (role === "EXECUTIVE" && ((row.approvalStatus === "PENDING_PRICING_AND_EXEC" && !row.executiveApprovedAt) || row.approvalStatus === "PENDING_EXEC")) || (role === "PRICING_MANAGER" && row.approvalStatus === "PENDING_PRICING_AND_EXEC" && !row.pricingApprovedAt));
        const value = row.proposedPriceVnd === undefined ? null : row.proposedTotalVnd ?? row.proposedPriceVnd * row.areaSqm;
        const canCompleteStage = !isClosed && ((role === "TECH_MANAGER" && row.currentStageDepartment === "TECHNICAL") || (role === "PRICING_MANAGER" && row.currentStageDepartment === "PRICING"));
        const canTrackDeal = !isClosed && role === "SALES_STAFF" && ["APPROVED", "AUTO_APPROVED"].includes(row.approvalStatus) && (row.dealStatus ?? "PENDING") === "PENDING";
        const canViewHistory = ["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR", "TECH_STAFF", "TECH_MANAGER"].includes(role);
        const canRevise = role === "SALES_STAFF" && Boolean(onRevise) && !row.isLocked && canReviseQuotationStatus(row.approvalStatus, row.dealStatus);
        const canManageLock = role === "PRICING_MANAGER" && !isClosed;
        const canDecideInMenu = canDecide && role !== "SALES_DIRECTOR";
        const canExportInMenu = role === "SALES_DIRECTOR" && ["AUTO_APPROVED", "APPROVED"].includes(row.approvalStatus);
        const canReprice = ["PRICING_MANAGER", "SYSTEM_ADMIN"].includes(role) && row.approvalStatus !== "UNCONFIGURED"
          && !row.isLocked && !row.isCustomSpecPending
          && (Boolean(row.costingProfileCode) || row.productCategory === "MULTI_ITEM")
          && !["WON", "LOST", "REJECTED"].includes(row.approvalStatus) && !["WIN", "LOST"].includes(row.dealStatus ?? "");
        return <Fragment key={row.id}>
          <tr className="border-t border-slate-100 hover:bg-slate-50">
            <td className="whitespace-nowrap px-2 py-2 font-mono text-xs font-medium text-slate-800"><div className="flex min-w-0 items-center gap-1"><span className="min-w-0 flex-1 truncate" title={row.rfqCode}>{row.rfqCode}</span>{row.isLocked && <span className="inline-flex shrink-0 rounded-full bg-slate-100 p-1 text-slate-700" title="Đã khóa"><ActionIcon name="lock" className="h-3 w-3"/></span>}</div></td>
            <td className="px-2 py-2"><div title={row.customerName} className="truncate font-medium text-slate-800">{row.customerName}</div>{row.projectName && <div title={row.projectName} className="mt-0.5 truncate text-xs text-tdh-700">{row.projectName}</div>}<div title={row.createdBy?.fullName ?? "Sales"} className="mt-0.5 truncate text-xs text-slate-500">{row.createdBy?.fullName ?? "Sales"}</div></td>
            <td className="px-2 py-2"><div title={rowProductLabel(row)} className="truncate font-medium">{rowProductLabel(row)}</div><div title={rowQuantityLabel(row)} className="mt-0.5 truncate whitespace-nowrap text-xs tabular-nums text-slate-500">{rowQuantityLabel(row)}</div></td>
            {showFinancials && <td className="whitespace-nowrap px-2 py-2 text-xs font-medium tabular-nums">{row.approvalStatus === "UNCONFIGURED" ? "Chưa tính" : value === null ? "—" : `${money.format(roundVND(value))} ₫`}</td>}
            <td className="px-2 py-2 text-xs font-medium"><span title={compactApprovalLabel(approvalLabel)} className={`inline-flex max-w-full items-center whitespace-nowrap rounded-full border px-2 py-1 text-[11px] leading-4 ${statusBadgeClass(row.workflowStatus ?? row.approvalStatus)}`}>{compactApprovalLabel(approvalLabel)}</span>{row.dealStatus && <div className="mt-1 text-[10px] text-slate-600">{compactApprovalLabel(row.dealStatus)}</div>}{row.dealStatus === "LOST" && row.lostReason && <div className="mt-1 truncate text-[10px] leading-4 text-rose-700" title={row.lostReason}>{row.lostReason}</div>}</td>
            <td className="whitespace-nowrap px-2 py-2 text-[11px] text-slate-500">{formatIctDate(row.createdAt)}</td>
            <td className="px-1 py-2"><div className="flex flex-wrap items-center gap-1">
              {onDetail ? <button type="button" aria-label={`${detailLabel} báo giá ${row.rfqCode}`} title={detailLabel} onClick={() => onDetail(row.id)} className="grid h-8 w-8 place-items-center rounded-md border border-indigo-200 text-indigo-800 hover:bg-indigo-50"><ActionIcon name="eye" className="h-3.5 w-3.5"/></button> : <button type="button" aria-label={`Xem chi tiết báo giá ${row.rfqCode}`} title="Chi tiết" onClick={() => { setSummaryId(row.id); setSummaryDetail(row); }} className="grid h-8 w-8 place-items-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50"><ActionIcon name="eye" className="h-3.5 w-3.5"/></button>}
              {canViewHistory && <button type="button" aria-label={`Xem lịch sử báo giá ${row.rfqCode}`} title="Lịch sử" onClick={() => setHistoryId(row.id)} className="grid h-8 w-8 place-items-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50"><ActionIcon name="clock" className="h-3.5 w-3.5"/></button>}
              {canRevise && <button type="button" aria-label={`Sửa báo giá ${row.rfqCode}`} title="Sửa" onClick={() => onRevise?.(row.id)} className="grid h-8 w-8 place-items-center rounded-md border border-emerald-200 text-emerald-800"><ActionIcon name="edit" className="h-3.5 w-3.5"/></button>}
              {canManageLock && <button type="button" aria-label={`${row.isLocked ? "Mở khóa" : "Khóa"} báo giá ${row.rfqCode}`} title={row.isLocked ? "Mở khóa" : "Khóa"} onClick={() => void stageAction(row.id, row.isLocked ? "unlock" : "lock")} className="grid h-8 w-8 place-items-center rounded-md border border-slate-300 text-slate-800"><ActionIcon name={row.isLocked ? "unlock" : "lock"} className="h-3.5 w-3.5"/></button>}
              {canReprice && <button type="button" aria-label={`Tính lại giá báo giá ${row.rfqCode}`} title={repricingId === row.id ? "Đang tính lại giá" : "Tính lại giá"} disabled={repricingId === row.id} onClick={() => void repriceFromCurrentMaster(row)} className="grid h-8 w-8 place-items-center rounded-md border border-indigo-200 text-indigo-800 disabled:opacity-50"><ActionIcon name="refresh" className={`h-3.5 w-3.5 ${repricingId === row.id ? "animate-spin" : ""}`}/></button>}
              {canDecideInMenu && <><button type="button" aria-label={`Duyệt báo giá ${row.rfqCode}`} title="Duyệt" onClick={() => void decide(row.id, "APPROVE")} className="grid h-8 w-8 place-items-center rounded-md bg-emerald-700 text-white"><ActionIcon name="check" className="h-3.5 w-3.5"/></button><button type="button" aria-label={`Yêu cầu chỉnh sửa báo giá ${row.rfqCode}`} title="Yêu cầu chỉnh sửa" onClick={() => void decide(row.id, "REJECT")} className="grid h-8 w-8 place-items-center rounded-md border border-rose-200 text-rose-700"><ActionIcon name="close" className="h-3.5 w-3.5"/></button></>}
              {canTrackDeal && <><button type="button" aria-label={`Ghi nhận báo giá ${row.rfqCode} đã chốt`} title="Đã chốt" onClick={() => void recordDeal(row.id, "WIN")} className="grid h-8 w-8 place-items-center rounded-md bg-emerald-700 text-white"><ActionIcon name="check" className="h-3.5 w-3.5"/></button><button type="button" aria-label={`Ghi nhận báo giá ${row.rfqCode} chưa chốt`} title="Chưa chốt" onClick={() => void recordDeal(row.id, "LOST")} className="grid h-8 w-8 place-items-center rounded-md border border-rose-200 text-rose-700"><ActionIcon name="close" className="h-3.5 w-3.5"/></button></>}
              {canExportInMenu && <button type="button" aria-label={`Xem PDF báo giá ${row.rfqCode}`} title="Xem PDF" onClick={() => setDocumentPreview({ id: row.id, code: row.rfqCode, kind: "pdf", details: { customerName: row.customerName, productCategory: row.productCategory, specType: row.specType, woodFaceType: row.woodFaceType, areaSqm: row.areaSqm, proposedPriceVnd: row.proposedPriceVnd } })} className="grid h-8 w-8 place-items-center rounded-md bg-tdh-700 text-white"><ActionIcon name="pdf" className="h-4 w-4"/></button>}
              {canCompleteStage && <button type="button" aria-label={`Hoàn tất công đoạn của báo giá ${row.rfqCode}`} title="Hoàn tất công đoạn" onClick={() => void stageAction(row.id, "stage/complete")} className="grid h-8 w-8 place-items-center rounded-md bg-tdh-700 text-white"><ActionIcon name="check" className="h-3.5 w-3.5"/></button>}
            </div></td>
          </tr>
        </Fragment>;
      })}{rows.length === 0 && !error && <tr><td colSpan={columnCount} className="px-5 py-12 text-center text-slate-500">{initialLoading ? <span role="status" className="inline-flex items-center gap-2"><ActionIcon name="refresh" className="h-4 w-4 animate-spin"/>Đang tải danh sách báo giá…</span> : "Không tìm thấy báo giá phù hợp với bộ lọc."}</td></tr>}</tbody>
    </table></div>
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 text-sm"><span className="text-slate-500">Trang {pagination.page} / {pagination.pages} · {pagination.total.toLocaleString("vi-VN")} kết quả</span><div className="flex gap-2"><button type="button" aria-label="Trang trước" title="Trang trước" disabled={pagination.page <= 1} onClick={() => void reload(pagination.page - 1)} className="grid h-9 w-9 place-items-center rounded-lg border px-2 disabled:opacity-40"><ActionIcon name="chevronLeft"/></button><button type="button" aria-label="Trang tiếp theo" title="Trang tiếp theo" disabled={pagination.page >= pagination.pages} onClick={() => void reload(pagination.page + 1)} className="grid h-9 w-9 place-items-center rounded-lg border px-2 disabled:opacity-40"><ActionIcon name="chevronRight"/></button></div></footer>
    {documentPreview && <DocumentPreviewModal kind={documentPreview.kind} quotationId={documentPreview.id} rfqCode={documentPreview.code} details={documentPreview.details} onClose={() => setDocumentPreview(null)} />}
    {summaryId !== null && (() => { const row = summaryDetail?.id === summaryId ? summaryDetail : rows.find((item) => item.id === summaryId); if (!row) return null;
      const isSales = ["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(role);
      const canExport = isSales && ["AUTO_APPROVED", "APPROVED"].includes(row.approvalStatus);
      const canShowPending = isSales && (row.approvalStatus.startsWith("PENDING_") || row.approvalStatus === "CUSTOM_SPEC_PENDING");
       return <RfqDetailShell label={`Tổng quan báo giá ${row.rfqCode}`} title={`${row.rfqCode} · Tổng quan`} subtitle={row.customerName} version={row.quoteVersion} status={row.approvalStatus} masterVersions={row.masterVersions} activeTab="overview" onTabChange={() => undefined} availableTabs={["overview"]} onClose={() => { setSummaryId(null); setSummaryDetail(null); }}
        footer={isSales ? <div className="flex flex-wrap items-center justify-end gap-2">{canExport ? <button onClick={() => setDocumentPreview({ id: row.id, code: row.rfqCode, kind: "pdf", details: { customerName: row.customerName, productCategory: row.productCategory, specType: row.specType, woodFaceType: row.woodFaceType, areaSqm: row.areaSqm, proposedPriceVnd: row.proposedPriceVnd } })} className="inline-flex items-center gap-2 rounded-lg bg-tdh-700 px-4 py-2.5 text-sm font-semibold text-white"><ActionIcon name="pdf"/>Xem PDF</button> : row.approvalStatus === "UNCONFIGURED" ? <span className="text-sm font-medium text-amber-800">Đang xử lý thủ công; chưa có giá để xuất</span> : canShowPending ? <span className="text-sm font-medium text-amber-800">Chờ hoàn tất phê duyệt để xuất Báo giá</span> : null}</div> : undefined}>
         <div className="grid gap-3 sm:grid-cols-2"><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Hạng mục</p><p className="mt-1 font-medium">{rowProductLabel(row)}</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Loại khách hàng</p><p className="mt-1 font-medium">{row.customerType === "INDIVIDUAL" ? "Cá nhân" : "Doanh nghiệp"}</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Số lượng / ĐVT</p><p className="mt-1 font-medium">{rowQuantityLabel(row)}</p></article>
        {showFinancials && row.proposedPriceVnd !== undefined && <><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">{row.productCategory === "MULTI_ITEM" ? "Giá chào toàn đơn" : "Giá chào / m²"}</p><p className="mt-1 whitespace-nowrap font-semibold tabular-nums">{money.format(roundVND(row.proposedPriceVnd))} ₫</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">{row.productCategory === "MULTI_ITEM" ? "Giá niêm yết gốc toàn đơn" : "Giá niêm yết gốc / m²"}</p><p className="mt-1 whitespace-nowrap font-semibold tabular-nums">{money.format(roundVND(row.baseTargetPriceVnd ?? (row.salesMultiplier ? row.proposedPriceVnd / row.salesMultiplier : row.proposedPriceVnd)))} ₫</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Hệ số kinh doanh toàn đơn</p><p className="mt-1 font-semibold tabular-nums">{formatBusinessMultiplier(row.salesMultiplier ?? 1)}</p><p className="mt-1 text-xs text-slate-500">{getMultiplierNote(row.salesMultiplier ?? 1).label}</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Chênh lệch so với giá gốc · Tổng giá trị</p><p className="mt-1 whitespace-nowrap font-semibold tabular-nums">{priceDifferenceLabel(row.discountAmountVnd ?? 0)} · {money.format(roundVND(row.proposedTotalVnd ?? row.proposedPriceVnd * row.areaSqm))} ₫</p></article></>}
         <article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Đang xử lý tại</p><p className="mt-1 font-medium">{row.completedAt ? "Hoàn tất" : departmentLabelVi(row.currentStageDepartment)}</p></article>{row.rejectionReason && <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800 sm:col-span-2">Lý do phản hồi: {row.rejectionReason}</p>}</div>
      </RfqDetailShell>;
    })()}
     {historyId !== null && (() => { const historyRow = rows.find((row) => row.id === historyId); return <RfqDetailShell label={`Lịch sử phiên bản báo giá ${historyRow?.rfqCode ?? ""}`} title={`${historyRow?.rfqCode ?? ""} · Lịch sử thay đổi`} subtitle={historyRow?.customerName ?? "Nhật ký báo giá"} version={historyRow?.quoteVersion} status={historyRow?.approvalStatus} masterVersions={historyRow?.masterVersions} activeTab="history" onTabChange={() => undefined} availableTabs={["history"]} onClose={() => setHistoryId(null)}><RfqVersionHistoryPanel quotationId={historyId} /></RfqDetailShell>; })()}
  </section>;
}
