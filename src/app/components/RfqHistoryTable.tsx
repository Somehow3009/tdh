"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { Fragment, useCallback, useEffect, useState } from "react";
import DocumentPreviewModal from "./DocumentPreviewModal";
import RfqVersionHistoryPanel from "./RfqVersionHistoryPanel";
import { formatIctDate } from "../lib/dateTime";
import RfqDetailShell from "./RfqDetailShell";
import { notifyRfqUpdated, useLiveRefresh, useRfqDeepLink } from "../lib/liveRefresh";
import type { MasterVersions } from "./MasterVersionBadges";
import { roundPercent, roundVND } from "../../server/services/mathUtils";
import { formatQuantity } from "../lib/numberFormat";
import { confirmAction, notifyActionComplete, requestTextInput } from "../lib/actionFeedback";
import ActionIcon from "./ActionIcon";
import { createIdempotencyKey } from "../lib/idempotency";
import { approvalStatusLabel, departmentLabelVi, statusBadgeClass } from "../lib/uiLabels";
import ResponsiveColumnHeading from "./ResponsiveColumnHeading";

type Quotation = {
  id: string; rfqCode: string; customerName: string; customerType?: "INDIVIDUAL" | "COMPANY"; projectName?: string | null; masterVersions?: MasterVersions; costingProfileCode?: string | null; productCategory: string; specType: string;
  items?: Array<{ quantity: number; quantityUnit: string }>;
  woodFaceType: string; areaSqm: number; proposedPriceVnd?: number; baseTargetPriceVnd?: number; salesMultiplier?: number;
  discountPercent?: number; discountAmountVnd?: number; proposedTotalVnd?: number; approvalStatus: string; quoteVersion: string; slaDeadline?: string | null;
  isLocked?: boolean; lockedAt?: string | null; lockedByUserId?: string | null;
  slaStatus: string; createdAt: string; rejectionReason?: string | null; dealLossReason?: string | null;
  pricingApprovedAt?: string | null; executiveApprovedAt?: string | null;
  currentStageDepartment?: string | null; stageDeadline?: string | null; completedAt?: string | null;
  totalDurationMinutes?: number | null; elapsedMinutes?: number | null; stageSlaStatus?: string; isPriority?: boolean;
  workflowStatus?: string; isCustomSpecPending?: boolean;
  createdBy?: { fullName?: string };
};
type UserOption = { id: string; fullName: string; username: string };
const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const apiHeaders = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` });
function rowQuantityLabel(row: Quotation): string {
  if (!row.items?.length) return `${formatQuantity(row.areaSqm)} m²`;
  const totals = new Map<string, number>();
  for (const item of row.items) totals.set(item.quantityUnit, (totals.get(item.quantityUnit) ?? 0) + item.quantity);
  return [...totals].map(([unit, quantity]) => `${formatQuantity(quantity)} ${unit}`).join(" · ");
}

function compactApprovalLabel(status: string) {
  const labels: Record<string, string> = {
    CUSTOM_SPEC_PENDING: "Chờ kỹ thuật",
    PENDING_SALES_MGR: "Chờ duyệt Sales",
    PENDING_PRICING: "Chờ Báo giá",
    PENDING_EXEC: "Chờ Tổng Giám đốc",
    PENDING_PRICING_AND_EXEC: "Chờ nhiều cấp",
    REJECTED: "Cần chỉnh sửa",
    AUTO_APPROVED: "Tự động duyệt",
    APPROVED: "Đã duyệt",
    WON: "Đã chốt",
    LOST: "Không chốt",
  };
  return labels[status] ?? approvalStatusLabel(status);
}

export default function RfqHistoryTable({ onDetail, onRevise, detailLabel = "Mở chi tiết", largeOrPending = false, approvalStatusOverride, compactFilters = false }: {
  onDetail?: (id: string) => void; onRevise?: (id: string) => void; detailLabel?: string; largeOrPending?: boolean; approvalStatusOverride?: string; compactFilters?: boolean;
} = {}) {
  const [rows, setRows] = useState<Quotation[]>([]);
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [summaryId, setSummaryId] = useState<string | null>(null);
  const [summaryDetail, setSummaryDetail] = useState<Quotation | null>(null);
  const [salesUsers, setSalesUsers] = useState<UserOption[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [documentPreview, setDocumentPreview] = useState<{ id: string; code: string; kind: "pdf"; details: { customerName: string; productCategory: string; specType: string; woodFaceType: string; areaSqm: number; proposedPriceVnd?: number } } | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [repricingId, setRepricingId] = useState<string | null>(null);
  const [filters, setFilters] = useState({ search: "", productCategory: "", approvalStatus: "", startDate: "", endDate: "", minPrice: "", maxPrice: "", salesUserId: "", sortBy: "createdAt", sortOrder: "desc", limit: "10" });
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
      if (!response.ok) throw new Error(body.error ?? "Không mở được RFQ từ thông báo");
      setSummaryDetail(body as Quotation);
    }).catch((cause: unknown) => setError(friendlyErrorMessage(cause, "Không mở được RFQ từ thông báo")));
  });

  const reload = useCallback(async (page = 1) => {
    const user = JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}");
    setRole(user.role ?? "");
    const params = new URLSearchParams({ page: String(page), limit: filters.limit });
    Object.entries(filters).forEach(([key, value]) => { if (value && key !== "limit") params.set(key, value); });
    if (largeOrPending) params.set("largeOrPending", "true");
    const response = await fetch(`/api/v1/quotations?${params}`, { headers: apiHeaders() });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Không tải được lịch sử báo giá");
    setRows(body.quotations as Quotation[]);
    setPagination(body.pagination);
  }, [filters, largeOrPending]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void reload(1).catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được lịch sử"))); }, 250);
    return () => window.clearTimeout(timer);
  }, [reload]);
  useLiveRefresh(() => reload(pagination.page).catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được lịch sử"))));
  useEffect(() => {
    if (!["EXECUTIVE", "SALES_MANAGER", "PRICING_MANAGER", "TECH_MANAGER", "SYSTEM_ADMIN"].includes(role)) return;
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
      else if (previous.approvalStatus === "PENDING_SALES_MGR") next.approvalStatus = "APPROVED";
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
      if (!response.ok) throw new Error(body.error ?? "Không cập nhật được trạng thái RFQ");
      setRows((current) => current.map((row) => row.id === id ? { ...row, ...body } : row));
      notifyRfqUpdated();
      notifyActionComplete(decision === "APPROVE" ? `Đã phê duyệt RFQ ${previous?.rfqCode ?? id}; trạng thái: ${approvalStatusLabel(body.approvalStatus ?? "APPROVED")}.` : `Đã gửi yêu cầu chỉnh sửa RFQ ${previous?.rfqCode ?? id}.`);
    } catch (cause) {
      if (previous) setRows((current) => current.map((row) => row.id === id ? previous : row));
      setError(friendlyErrorMessage(cause, "Không cập nhật được trạng thái RFQ"));
    }
  }

  async function stageAction(id: string, action: "stage/complete" | "lock" | "unlock") {
    setError("");
    const labels: Record<typeof action, string> = { "stage/complete": "Hoàn tất công đoạn", lock: "Khóa RFQ", unlock: "Mở khóa RFQ" };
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

  async function recordDeal(id: string, status: "WON" | "LOST") {
    const choices = ["Giá cao so với đối thủ", "Trễ tiến độ báo giá", "Khách hủy dự án", "Khách đổi phương án"];
    const answer = status === "LOST" ? (await requestTextInput(`Chọn số 1–4 hoặc nhập lý do khác:\n${choices.map((choice, index) => `${index + 1}. ${choice}`).join("\n")}`, {
      title: "Lý do thua thầu", confirmLabel: "Tiếp tục", placeholder: "Nhập số hoặc lý do", multiline: true,
    }))?.trim() : undefined;
    const reason = answer && /^[1-4]$/.test(answer) ? choices[Number(answer) - 1] : answer;
    if (status === "LOST" && !reason) return;
    const previous = rows.find((row) => row.id === id);
    if (!await confirmAction(status === "WON" ? `Ghi nhận ${previous?.rfqCode ?? "RFQ"} đã chốt thành công?` : `Ghi nhận ${previous?.rfqCode ?? "RFQ"} thua thầu?\nLý do: ${reason}`, {
      title: status === "WON" ? "Chốt deal" : "Ghi nhận thua thầu", confirmLabel: "Xác nhận", danger: status === "LOST",
    })) return;
    setRows((current) => current.map((row) => row.id === id ? { ...row, approvalStatus: status, dealLossReason: reason ?? null } : row));
    try {
      const response = await fetch(`/api/v1/quotations/${id}/deal`, { method: "POST", headers: apiHeaders(), body: JSON.stringify({ status, ...(reason ? { reason } : {}) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không cập nhật được kết quả deal");
      notifyRfqUpdated();
      notifyActionComplete(status === "WON" ? "Đã ghi nhận kết quả WON." : "Đã ghi nhận kết quả LOST.");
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
      if (!response.ok) throw new Error(body.error ?? "Không tính lại được RFQ theo giá mới.");
      notifyRfqUpdated();
      notifyActionComplete(`Đã tạo phiên bản ${body.quotation?.quoteVersion ?? "mới"} cho ${row.rfqCode}; trạng thái: ${approvalStatusLabel(body.approvalStatus ?? row.approvalStatus)}.`);
      await reload(pagination.page);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không tính lại được RFQ theo giá mới."));
    } finally {
      setRepricingId(null);
    }
  }

  function changeFilter(key: keyof typeof filters, value: string) { setFilters((current) => ({ ...current, [key]: value })); }
  const showFinancials = role !== "TECH_STAFF" && role !== "TECH_MANAGER";
  const columnCount = showFinancials ? 9 : 7;
  const selectClass = "rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-tdh-500 focus:ring-2 focus:ring-orange-100";
  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5"><div className="min-w-0"><h2 className="truncate text-base font-semibold text-slate-900">{largeOrPending ? "Đơn hàng lớn & chờ duyệt" : "Lịch sử RFQ"}</h2><p className="mt-1 text-xs text-slate-500">{pagination.total.toLocaleString("vi-VN")} hồ sơ</p></div>{!compactFilters && <label className="shrink-0 text-xs font-medium text-slate-500">Hiển thị<select aria-label="Số dòng mỗi trang" className={`${selectClass} ml-2`} value={filters.limit} onChange={(event) => changeFilter("limit", event.target.value)}><option value="10">10</option><option value="20">20</option><option value="50">50</option></select></label>}</div>
    <div className={`flex flex-wrap items-center gap-2 border-b border-slate-100 bg-white ${compactFilters ? "p-3" : "p-3 sm:p-4"}`}>
      <input aria-label="Tìm RFQ hoặc khách hàng" placeholder="Tìm RFQ, khách hàng" className={`${selectClass} min-w-[180px] flex-1`} value={filters.search} onChange={(event) => changeFilter("search", event.target.value)} />
      <select aria-label="Trạng thái duyệt" className={`${selectClass} min-w-[140px] flex-1 sm:flex-none`} value={filters.approvalStatus} onChange={(event) => changeFilter("approvalStatus", event.target.value)}><option value="">Mọi trạng thái</option>{["CUSTOM_SPEC_PENDING", "AUTO_APPROVED", "PENDING_SALES_MGR", "PENDING_PRICING", "PENDING_EXEC", "PENDING_PRICING_AND_EXEC", "APPROVED", "REJECTED", "WON", "LOST"].map((status) => <option key={status} value={status}>{compactFilters ? compactApprovalLabel(status) : approvalStatusLabel(status)}</option>)}</select>
      <details className="relative">
        <summary className="cursor-pointer list-none rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Bộ lọc</summary>
        <div className="absolute right-0 z-20 mt-2 grid w-[min(90vw,36rem)] gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2">
          <select aria-label="Nhóm sản phẩm" className={selectClass} value={filters.productCategory} onChange={(event) => changeFilter("productCategory", event.target.value)}><option value="">Tất cả sản phẩm</option><option value="INDOOR_FLOORING">Ván sàn trong nhà</option><option value="INDOOR_WALL_CEILING">Vách / trần trong nhà</option><option value="OUTDOOR_WALL">Vách / trần ngoài nhà Thermo</option><option value="OUTDOOR_DECKING">Decking ngoài trời</option></select>
          {salesUsers.length > 0 && <select aria-label="Sales phụ trách" className={selectClass} value={filters.salesUserId} onChange={(event) => changeFilter("salesUserId", event.target.value)}><option value="">Tất cả Sales</option>{salesUsers.map((user) => <option key={user.id} value={user.id}>{user.fullName} · {user.username}</option>)}</select>}
          <label className="text-xs text-slate-500">Từ ngày<input aria-label="Từ ngày" type="date" className={`${selectClass} mt-1 block w-full`} value={filters.startDate} onChange={(event) => changeFilter("startDate", event.target.value)} /></label>
          <label className="text-xs text-slate-500">Đến ngày<input aria-label="Đến ngày" type="date" className={`${selectClass} mt-1 block w-full`} value={filters.endDate} onChange={(event) => changeFilter("endDate", event.target.value)} /></label>
          {!compactFilters && <>
            <input aria-label="Giá trị đơn hàng tối thiểu" type="number" min="0" placeholder="Giá trị đơn từ (₫)" className={selectClass} value={filters.minPrice} onChange={(event) => changeFilter("minPrice", event.target.value)} />
            <input aria-label="Giá trị đơn hàng tối đa" type="number" min="0" placeholder="Giá trị đơn đến (₫)" className={selectClass} value={filters.maxPrice} onChange={(event) => changeFilter("maxPrice", event.target.value)} />
            <select aria-label="Sắp xếp theo" className={selectClass} value={filters.sortBy} onChange={(event) => changeFilter("sortBy", event.target.value)}><option value="createdAt">Ngày tạo</option><option value="rfqCode">Mã RFQ</option><option value="customerName">Khách hàng</option><option value="proposedPriceVnd">Đơn giá</option><option value="areaSqm">Diện tích</option><option value="approvalStatus">Trạng thái duyệt</option></select>
            <select aria-label="Thứ tự sắp xếp" className={selectClass} value={filters.sortOrder} onChange={(event) => changeFilter("sortOrder", event.target.value)}><option value="desc">Mới trước / giảm dần</option><option value="asc">Cũ trước / tăng dần</option></select>
          </>}
        </div>
      </details>
    </div>
    {error && <p role="alert" className="m-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <div className="max-h-[68vh] overflow-auto"><table className="w-full min-w-[920px] text-left text-sm [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2"><thead className="sticky top-0 z-10 bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>{[
      { label: "Mã RFQ", icon: "🔖" }, { label: "Khách hàng / Sales", icon: "👥" }, { label: "Sản phẩm", icon: "📦" }, { label: "Diện tích / số lượng", icon: "∑" },
      ...(showFinancials ? [{ label: "Đơn giá / tổng hàng", icon: "💰" }, { label: "Giá trị đơn", icon: "🧾" }] : []),
      { label: "Giai đoạn", icon: "→" }, { label: "Trạng thái", icon: "✓" }, { label: "Ngày tạo", icon: "📅" }, { label: role === "EXECUTIVE" ? "Chi tiết" : "Thao tác", icon: "⋯" },
    ].map(({ label, icon }) => <th key={label}><ResponsiveColumnHeading label={label} icon={icon}/></th>)}</tr></thead>
      <tbody>{rows.map((row) => {
        const canDecide = (role === "SALES_MANAGER" && row.approvalStatus === "PENDING_SALES_MGR") || (role === "EXECUTIVE" && ((row.approvalStatus === "PENDING_PRICING_AND_EXEC" && !row.executiveApprovedAt) || row.approvalStatus === "PENDING_EXEC")) || (role === "PRICING_MANAGER" && row.approvalStatus === "PENDING_PRICING_AND_EXEC" && !row.pricingApprovedAt);
        const value = row.proposedPriceVnd === undefined ? null : row.proposedTotalVnd ?? row.proposedPriceVnd * row.areaSqm;
        const canCompleteStage = (role === "TECH_MANAGER" && row.currentStageDepartment === "TECHNICAL") || (role === "PRICING_MANAGER" && row.currentStageDepartment === "PRICING") || (role === "SALES_MANAGER" && row.currentStageDepartment === "SALES");
        const canTrackDeal = ["SALES_STAFF", "SALES_MANAGER"].includes(role) && ["APPROVED", "AUTO_APPROVED"].includes(row.approvalStatus);
        const canViewHistory = ["SALES_STAFF", "SALES_MANAGER", "TECH_STAFF", "TECH_MANAGER", "EXECUTIVE"].includes(role);
        const canRevise = ["SALES_STAFF", "SALES_MANAGER"].includes(role) && Boolean(onRevise) && !row.isLocked;
        const canManageLock = role === "PRICING_MANAGER";
        const canDecideInMenu = canDecide && role !== "SALES_MANAGER";
        const canExportInMenu = role === "SALES_MANAGER" && ["AUTO_APPROVED", "APPROVED"].includes(row.approvalStatus);
        const canReprice = ["PRICING_MANAGER", "SYSTEM_ADMIN"].includes(role) && row.approvalStatus !== "UNCONFIGURED"
          && !row.isLocked && !row.isCustomSpecPending
          && (Boolean(row.costingProfileCode) || row.productCategory === "MULTI_ITEM")
          && !["WON", "LOST", "REJECTED"].includes(row.approvalStatus);
        const hasSecondaryActions = role !== "EXECUTIVE" && (canViewHistory || canRevise || canDecideInMenu || canTrackDeal || canExportInMenu || canCompleteStage || canManageLock || canReprice);
        return <Fragment key={row.id}>
          <tr className="border-t border-slate-100 hover:bg-slate-50">
            <td className="px-4 py-3 font-mono font-medium text-slate-800">{row.rfqCode}{row.isLocked && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-700">Đã khóa</span>}</td>
            <td className="px-4 py-3"><div className="font-medium text-slate-800">{row.customerName}</div>{row.projectName && <div className="mt-0.5 text-xs text-tdh-700">{row.projectName}</div>}<div className="mt-0.5 text-xs text-slate-500">{row.createdBy?.fullName ?? "Sales"}</div></td>
            <td className="px-4 py-3"><div>{row.productCategory.replaceAll("_", " ")}</div><div className="text-xs text-slate-500">{row.specType} · {row.woodFaceType}</div></td>
            <td className="px-4 py-3">{rowQuantityLabel(row)}</td>
            {showFinancials && <><td className="px-4 py-3">{row.approvalStatus === "UNCONFIGURED" ? "Chưa tính" : row.proposedPriceVnd === undefined ? "—" : row.productCategory === "MULTI_ITEM" ? `${money.format(roundVND(row.proposedPriceVnd))} ₫ toàn đơn` : `${money.format(roundVND(row.proposedPriceVnd))} ₫/m²`}</td><td className="px-4 py-3 font-medium">{row.approvalStatus === "UNCONFIGURED" ? "Chưa tính" : value === null ? "—" : `${money.format(roundVND(value))} ₫`}</td></>}
            <td className="px-4 py-3 text-xs text-slate-600">{row.completedAt ? "Hoàn tất" : departmentLabelVi(row.currentStageDepartment)}</td>
            <td className="px-4 py-3 text-xs font-medium"><span className={`inline-flex rounded-full border px-2.5 py-1 ${statusBadgeClass(row.workflowStatus ?? row.approvalStatus)}`}>{approvalStatusLabel(row.workflowStatus ?? row.approvalStatus)}</span>{row.dealLossReason && <div className="mt-1 text-[11px] text-rose-700">{row.dealLossReason}</div>}</td>
            <td className="px-4 py-3 text-xs text-slate-500">{formatIctDate(row.createdAt)}</td>
            <td className="px-4 py-3"><div className="flex flex-wrap items-start gap-2">
              {onDetail ? <button onClick={() => onDetail(row.id)} className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"><ActionIcon name="eye" className="h-3.5 w-3.5"/>{detailLabel}</button> : <button onClick={() => { setSummaryId(row.id); setSummaryDetail(row); }} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50"><ActionIcon name="eye" className="h-3.5 w-3.5"/>{summaryId === row.id ? "Đang xem" : "Chi tiết"}</button>}
              {hasSecondaryActions && <details className="min-w-24">
                <summary className="cursor-pointer list-none rounded-md border border-slate-200 px-2.5 py-1.5 text-center text-xs font-medium text-slate-700 hover:bg-slate-50">Thao tác</summary>
                <div className="mt-2 flex min-w-48 flex-wrap gap-2 rounded-lg border border-slate-200 bg-white p-2 shadow-sm">
                  {canViewHistory && <button onClick={() => setHistoryId(row.id)} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"><ActionIcon name="clock" className="h-3.5 w-3.5"/>Lịch sử</button>}
                  {canRevise && <button onClick={() => onRevise?.(row.id)} className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-emerald-800"><ActionIcon name="edit" className="h-3.5 w-3.5"/>Sửa</button>}
                  {canManageLock && <button onClick={() => void stageAction(row.id, row.isLocked ? "unlock" : "lock")} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-800"><ActionIcon name={row.isLocked ? "unlock" : "lock"} className="h-3.5 w-3.5"/>{row.isLocked ? "Mở khóa" : "Khóa"}</button>}
                  {canReprice && <button disabled={repricingId === row.id} onClick={() => void repriceFromCurrentMaster(row)} className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 disabled:opacity-50"><ActionIcon name="refresh" className="h-3.5 w-3.5"/>{repricingId === row.id ? "Đang tính…" : "Tính lại giá"}</button>}
                  {canDecideInMenu && <><button onClick={() => void decide(row.id, "APPROVE")} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white"><ActionIcon name="check" className="h-3.5 w-3.5"/>Duyệt</button><button onClick={() => void decide(row.id, "REJECT")} className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700"><ActionIcon name="close" className="h-3.5 w-3.5"/>Từ chối</button></>}
                  {canTrackDeal && <><button onClick={() => void recordDeal(row.id, "WON")} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white"><ActionIcon name="check" className="h-3.5 w-3.5"/>Chốt deal</button><button onClick={() => void recordDeal(row.id, "LOST")} className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700"><ActionIcon name="close" className="h-3.5 w-3.5"/>Thua deal</button></>}
                  {canExportInMenu && <button onClick={() => setDocumentPreview({ id: row.id, code: row.rfqCode, kind: "pdf", details: { customerName: row.customerName, productCategory: row.productCategory, specType: row.specType, woodFaceType: row.woodFaceType, areaSqm: row.areaSqm, proposedPriceVnd: row.proposedPriceVnd } })} className="inline-flex items-center gap-1.5 rounded-md bg-tdh-700 px-2.5 py-1.5 text-xs font-semibold text-white"><ActionIcon name="eye" className="h-3.5 w-3.5"/>Xem PDF</button>}
                  {canCompleteStage && <button onClick={() => void stageAction(row.id, "stage/complete")} className="inline-flex items-center gap-1.5 rounded-md bg-tdh-700 px-2.5 py-1.5 text-xs font-semibold text-white"><ActionIcon name="check" className="h-3.5 w-3.5"/>Hoàn tất</button>}
                </div>
              </details>}
            </div></td>
          </tr>
        </Fragment>;
      })}{rows.length === 0 && !error && <tr><td colSpan={columnCount} className="px-5 py-12 text-center text-slate-500">Không tìm thấy báo giá phù hợp với bộ lọc.</td></tr>}</tbody>
    </table></div>
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 text-sm"><span className="text-slate-500">Trang {pagination.page} / {pagination.pages} · {pagination.total.toLocaleString("vi-VN")} kết quả</span><div className="flex gap-2"><button disabled={pagination.page <= 1} onClick={() => void reload(pagination.page - 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Trước</button><button disabled={pagination.page >= pagination.pages} onClick={() => void reload(pagination.page + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Tiếp</button></div></footer>
    {documentPreview && <DocumentPreviewModal kind={documentPreview.kind} quotationId={documentPreview.id} rfqCode={documentPreview.code} details={documentPreview.details} onClose={() => setDocumentPreview(null)} />}
    {summaryId !== null && (() => { const row = summaryDetail?.id === summaryId ? summaryDetail : rows.find((item) => item.id === summaryId); if (!row) return null;
      const isSales = role === "SALES_STAFF" || role === "SALES_MANAGER";
      const canExport = isSales && ["AUTO_APPROVED", "APPROVED"].includes(row.approvalStatus);
      const canShowPending = isSales && (row.approvalStatus.startsWith("PENDING_") || row.approvalStatus === "CUSTOM_SPEC_PENDING");
       return <RfqDetailShell label={`Tổng quan RFQ ${row.rfqCode}`} title={`${row.rfqCode} · Tổng quan`} subtitle={row.customerName} version={row.quoteVersion} status={row.approvalStatus} masterVersions={row.masterVersions} activeTab="overview" onTabChange={() => undefined} availableTabs={["overview"]} onClose={() => { setSummaryId(null); setSummaryDetail(null); }}
        footer={isSales ? <div className="flex flex-wrap items-center justify-end gap-2">{canExport ? <button onClick={() => setDocumentPreview({ id: row.id, code: row.rfqCode, kind: "pdf", details: { customerName: row.customerName, productCategory: row.productCategory, specType: row.specType, woodFaceType: row.woodFaceType, areaSqm: row.areaSqm, proposedPriceVnd: row.proposedPriceVnd } })} className="inline-flex items-center gap-2 rounded-lg bg-tdh-700 px-4 py-2.5 text-sm font-semibold text-white"><ActionIcon name="eye"/>Xem PDF</button> : row.approvalStatus === "UNCONFIGURED" ? <span className="text-sm font-medium text-amber-800">Đang xử lý thủ công; chưa có giá để xuất</span> : canShowPending ? <span className="text-sm font-medium text-amber-800">Chờ hoàn tất phê duyệt để xuất Báo giá</span> : null}</div> : undefined}>
         <div className="grid gap-3 sm:grid-cols-2"><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Sản phẩm</p><p className="mt-1 font-medium">{row.productCategory.replaceAll("_", " ")} · {row.specType} · {row.woodFaceType}</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Loại khách hàng</p><p className="mt-1 font-medium">{row.customerType === "INDIVIDUAL" ? "Cá nhân" : "Doanh nghiệp"}</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Diện tích / số lượng</p><p className="mt-1 font-medium">{rowQuantityLabel(row)}</p></article>
        {showFinancials && row.proposedPriceVnd !== undefined && <><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">{row.productCategory === "MULTI_ITEM" ? "Giá chào toàn đơn" : "Giá chào / m²"}</p><p className="mt-1 font-semibold">{money.format(roundVND(row.proposedPriceVnd))} ₫</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">{row.productCategory === "MULTI_ITEM" ? "Giá niêm yết gốc toàn đơn" : "Giá niêm yết gốc / m²"}</p><p className="mt-1 font-semibold">{money.format(roundVND(row.baseTargetPriceVnd ?? (row.salesMultiplier ? row.proposedPriceVnd / row.salesMultiplier : row.proposedPriceVnd)))} ₫</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Hệ số kinh doanh · Chiết khấu</p><p className="mt-1 font-semibold">×{(row.salesMultiplier ?? 1).toFixed(2)} · {roundPercent(row.discountPercent ?? Math.max(0, (1 - (row.salesMultiplier ?? 1)) * 100)).toFixed(2)}%</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Giảm giá toàn đơn · Tổng giá trị</p><p className="mt-1 font-semibold">{money.format(roundVND(row.discountAmountVnd ?? 0))} ₫ · {money.format(roundVND(row.proposedTotalVnd ?? row.proposedPriceVnd * row.areaSqm))} ₫</p></article></>}
         <article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Đang xử lý tại</p><p className="mt-1 font-medium">{row.completedAt ? "Hoàn tất" : departmentLabelVi(row.currentStageDepartment)}</p></article>{row.rejectionReason && <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800 sm:col-span-2">Lý do phản hồi: {row.rejectionReason}</p>}</div>
      </RfqDetailShell>;
    })()}
     {historyId !== null && (() => { const historyRow = rows.find((row) => row.id === historyId); return <RfqDetailShell label={`Lịch sử phiên bản RFQ ${historyRow?.rfqCode ?? "RFQ"}`} title={`${historyRow?.rfqCode ?? "RFQ"} · Lịch sử thay đổi`} subtitle={historyRow?.customerName ?? "Nhật ký báo giá"} version={historyRow?.quoteVersion} status={historyRow?.approvalStatus} masterVersions={historyRow?.masterVersions} activeTab="history" onTabChange={() => undefined} availableTabs={["history"]} onClose={() => setHistoryId(null)}><RfqVersionHistoryPanel quotationId={historyId} /></RfqDetailShell>; })()}
  </section>;
}
