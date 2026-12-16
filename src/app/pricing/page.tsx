"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";
import ResponsiveColumnHeading from "../components/ResponsiveColumnHeading";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { roundPercent } from "../../server/services/mathUtils";
import RfqHistoryTable from "../components/RfqHistoryTable";
import PricingDetailModal from "../components/PricingDetailModal";
import { CostCompositionChart } from "../components/AnalyticsCharts";
import RoleGate from "../components/RoleGate";
import { formatIctDateTime } from "../lib/dateTime";
import { useLiveRefresh, useRfqDeepLink } from "../lib/liveRefresh";
import { useEscapeKey } from "../lib/useEscapeKey";

type Price = { id: string; materialCode: string; materialName: string; unit: string | null; unitPriceVnd: number | null; unitPriceUsd: number | null; priceCurrency: string; materialGroup: string; priceVersion: string; status: string; isActive: boolean };
type Settings = { USD_VND_RATE: number; COST_PRICE_RATIO: number };
type Analytics = { costComposition: { directMaterialVnd: number; laborVnd: number; overheadVnd: number }; kpiSummary: { totalRfqs: number; averageGrossMarginPercent: number; averageEbitPercent: number; averageCostPriceRatioPercent: number } };
type HistoryRow = { id: string; oldUnitPriceVnd: number | null; newUnitPriceVnd: number | null; oldUnitPriceUsd: number | null; newUnitPriceUsd: number | null; oldCurrency: string | null; newCurrency: string | null; oldUnit: string | null; newUnit: string | null; changedAt: string; changedBy: { username: string; fullName: string } };
type PricePage = { items: Price[]; page: number; limit: number; total: number; pageCount: number };

const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
function priceLabel(row: Price) {
  if (row.priceCurrency === "USD" && row.unitPriceUsd !== null) return `$${row.unitPriceUsd.toFixed(2)} USD`;
  if (row.unitPriceVnd !== null) return money.format(row.unitPriceVnd) + " VNĐ";
  return "Chưa có đơn giá";
}
function priceStatusLabel(status: string) {
  if (status === "ACTIVE" || status === "PUBLISHED") return "Đang áp dụng";
  if (status === "DRAFT") return "Bản nháp";
  return status;
}
function historyPrice(row: HistoryRow, old: boolean) {
  const currency = old ? row.oldCurrency : row.newCurrency;
  const usd = old ? row.oldUnitPriceUsd : row.newUnitPriceUsd;
  const vnd = old ? row.oldUnitPriceVnd : row.newUnitPriceVnd;
  const unit = old ? row.oldUnit : row.newUnit;
  const amount = currency === "USD" && usd !== null ? `$${usd.toFixed(2)} USD` : vnd === null ? "—" : `${money.format(vnd)} VND`;
  return `${amount} / ${unit ?? "—"}`;
}
const groups = [
  ["", "Tất cả nhóm"], ["WOOD", "Gỗ phôi"], ["PLYWOOD", "Plywood / Ván lót"], ["GLUE", "Keo"],
  ["PAINT", "Sơn"], ["HARDWARE_VTP", "Kim khí / Khung đà"], ["PACKAGING", "Đóng gói"], ["OTHER", "Khác"],
];

function PricingPortal() {
  const [rows, setRows] = useState<Price[]>([]);
  const [total, setTotal] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [activeView, setActiveView] = useState<"prices" | "rfqs">("rfqs");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [group, setGroup] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [role, setRole] = useState("");
  const [settings, setSettings] = useState<Settings>({ USD_VND_RATE: 26100, COST_PRICE_RATIO: 0.54 });
  const [form, setForm] = useState({ materialCode: "", materialName: "", unit: "m3", unitPrice: "", priceCurrency: "VND", priceVersion: "price_v2026.2", materialGroup: "WOOD" });
  const [editing, setEditing] = useState<{ id: string; unit: string; unitPrice: string; priceCurrency: string } | null>(null);
  const [history, setHistory] = useState<{ code: string; rows: HistoryRow[] } | null>(null);
  const [selectedRfqId, setSelectedRfqId] = useState<string | null>(null);
  useRfqDeepLink(setSelectedRfqId);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [busy, setBusy] = useState(false);
  const [priceExportPreview, setPriceExportPreview] = useState(false);
  const [priceExportBusy, setPriceExportBusy] = useState(false);
  useEscapeKey(() => setPriceExportPreview(false), priceExportPreview);
  useEscapeKey(() => setHistory(null), Boolean(history));

  const api = useCallback(async (path: string, init?: RequestInit) => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    const isForm = typeof FormData !== "undefined" && init?.body instanceof FormData;
    const response = await fetch(path, { ...init, headers: { ...(isForm ? {} : { "Content-Type": "application/json" }), Authorization: `Bearer ${token}`, ...init?.headers } });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Yêu cầu không thành công");
    return payload;
  }, []);

  const refreshManagerData = useCallback(async () => {
    const user = JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}");
    if (user.role !== "PRICING_MANAGER") return;
    const [nextSettings, nextAnalytics] = await Promise.all([
      api("/api/v1/masters/settings") as Promise<Settings>,
      api("/api/v1/analytics/dashboard-summary") as Promise<Analytics>,
    ]);
    setSettings(nextSettings); setAnalytics(nextAnalytics);
  }, [api]);
  const refreshManagerSafely = useCallback(() => refreshManagerData().catch((cause) => setError(friendlyErrorMessage(cause, "Không đồng bộ được dữ liệu Báo giá"))), [refreshManagerData]);
  useLiveRefresh(refreshManagerSafely);

  useEffect(() => {
    const user = JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}");
    setRole(user.role ?? "");
    setActiveView(user.role === "PRICING_STAFF" ? "prices" : "rfqs");
    void Promise.all([
      api("/api/v1/masters/settings").then((next: Settings) => setSettings(next)),
      user.role === "PRICING_MANAGER" ? api("/api/v1/analytics/dashboard-summary").then((data: Analytics) => setAnalytics(data)) : Promise.resolve(),
    ]).catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được cấu hình Báo giá")));
  }, [api]);

  useEffect(() => {
    const timer = window.setTimeout(() => { setDebouncedSearch(search.trim()); setPage(1); }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (debouncedSearch) params.set("search", debouncedSearch);
    if (group) params.set("group", group);
    if (status) params.set("status", status);
    setBusy(true);
    api(`/api/v1/masters/prices?${params}`).then((data: PricePage) => {
      setRows(data.items); setTotal(data.total); setPageCount(data.pageCount);
    }).catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được Price Bank"))).finally(() => setBusy(false));
  }, [api, page, limit, debouncedSearch, group, status]);

  async function savePrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    try {
      await api("/api/v1/masters/prices", { method: "POST", body: JSON.stringify({ ...form, unitPriceVnd: form.priceCurrency === "VND" ? Number(form.unitPrice) : undefined, unitPriceUsd: form.priceCurrency === "USD" ? Number(form.unitPrice) : undefined }) });
      setForm({ materialCode: "", materialName: "", unit: "m3", unitPrice: "", priceCurrency: "VND", priceVersion: "price_v2026.2", materialGroup: "WOOD" });
      setNotice(role === "PRICING_MANAGER" ? "Đã thêm và xuất bản mã vật tư." : "Đã gửi đề xuất mã vật tư cho quản lý duyệt.");
      setPage(1); setDebouncedSearch(""); setSearch("");
      const params = new URLSearchParams({ page: "1", limit: String(limit) });
      const data = await api(`/api/v1/masters/prices?${params}`) as PricePage; setRows(data.items); setTotal(data.total); setPageCount(data.pageCount);
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không lưu được mã vật tư")); }
  }

  async function saveRow(row: Price) {
    if (!editing) return;
    if (!editing.unit.trim() || !editing.unitPrice.trim() || !Number.isFinite(Number(editing.unitPrice)) || Number(editing.unitPrice) < 0) {
      setError("Cần nhập đơn vị tính và đơn giá hợp lệ trước khi lưu."); return;
    }
    setError(""); setNotice("");
    try {
      const updated = await api(`/api/v1/masters/prices/${row.id}`, { method: "PATCH", body: JSON.stringify({ unit: editing.unit, priceCurrency: editing.priceCurrency, ...(editing.priceCurrency === "USD" ? { unitPriceUsd: Number(editing.unitPrice) } : { unitPriceVnd: Number(editing.unitPrice) }) }) }) as Price;
      setRows(current => current.map(item => item.id === updated.id ? updated : item));
      setEditing(null); setNotice(`Đã lưu đơn giá ${row.materialCode}; thay đổi được ghi vào lịch sử.`);
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không lưu được thay đổi")); }
  }

  async function setPublished(row: Price, published: boolean) {
    try {
      const updated = await api(`/api/v1/masters/prices/${row.id}`, { method: "PATCH", body: JSON.stringify({ status: published ? "PUBLISHED" : "DRAFT" }) }) as Price;
      setRows(current => current.map(item => item.id === updated.id ? updated : item));
      setNotice(published ? "Giá đã được xuất bản cho Sales." : "Giá đã chuyển về bản nháp.");
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không đổi được trạng thái")); }
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    try {
      const next = await api("/api/v1/masters/settings", { method: "PUT", body: JSON.stringify({ usdVndRate: settings.USD_VND_RATE, costPriceRatio: settings.COST_PRICE_RATIO }) }) as Settings;
      setSettings(next); window.dispatchEvent(new CustomEvent("tdh-currency-rate-updated", { detail: { rate: next.USD_VND_RATE } })); setNotice("Tham số đã lưu và sẽ áp dụng cho các lần tính giá mới.");
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không lưu được tham số")); }
  }

  async function showHistory(row: Price) {
    try { setHistory({ code: row.materialCode, rows: await api(`/api/v1/masters/prices/${row.id}/history`) }); }
    catch (cause) { setError(friendlyErrorMessage(cause, "Không tải được lịch sử giá")); }
  }

  async function exportExcel() {
    setPriceExportBusy(true);
    try {
      const token = sessionStorage.getItem("tdh_access_token") ?? "";
      const response = await fetch("/api/v1/masters/prices/export.xlsx", { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error("Không xuất được file Excel");
      const blob = await response.blob(); const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = "tdh-price-bank.xlsx"; link.click(); URL.revokeObjectURL(url);
      setNotice("Đã tải xuống toàn bộ ngân hàng giá.");
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không xuất được Excel")); }
    finally { setPriceExportBusy(false); setPriceExportPreview(false); }
  }

  async function importExcel(file?: File) {
    if (!file) return;
    setError(""); setNotice("");
    const data = new FormData(); data.append("file", file);
    try {
      const result = await api("/api/v1/masters/prices/import.xlsx", { method: "POST", body: data }) as { totalRows: number; inserted: number; updated: number; published: number; draftsMissingPriceOrUnit: number };
      setNotice(`Đã xử lý ${money.format(result.totalRows)} SKU: thêm ${money.format(result.inserted)}, cập nhật ${money.format(result.updated)}, xuất bản ${money.format(result.published)}; ${money.format(result.draftsMissingPriceOrUnit)} mã thiếu giá/ĐVT được giữ ở bản nháp.`);
      setPage(1); setGroup(""); setStatus("");
      const next = await api(`/api/v1/masters/prices?page=1&limit=${limit}`) as PricePage; setRows(next.items); setTotal(next.total); setPageCount(next.pageCount);
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không nhập được bảng tính giá")); }
  }

  const isManager = role === "PRICING_MANAGER";

  return <main className="w-full"><div className="w-full">
    <header className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm"><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-tdh-700">Phòng Báo giá · {isManager ? "Trưởng phòng" : "Nhân viên"}</p><h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">{isManager && activeView === "prices" ? "Ngân hàng giá vật tư" : isManager ? "Bàn điều hành báo giá" : "Tra cứu ngân hàng giá"}</h1><p className="mt-1 text-sm text-slate-500">{isManager && activeView === "prices" ? "Tra cứu, cập nhật và xuất bản danh mục giá vật tư." : isManager ? "Ưu tiên báo giá chờ xử lý; thông số và danh mục giá nằm trong phần quản trị." : "Tra cứu SKU, cập nhật bản nháp và gửi đề xuất giá cho quản lý."}</p></div><div className="flex items-center gap-3"><div className="rounded-xl bg-slate-50 px-4 py-2 text-right"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Mã vật tư</p><p className="text-lg font-bold tabular-nums text-slate-900">{money.format(total)}</p></div></div></header>

    {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800">{error}</p>}
    {notice && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">{notice}</p>}

    {isManager && <nav aria-label="Khu vực Phòng Báo giá" className="mb-5 flex flex-nowrap gap-2 overflow-x-auto whitespace-nowrap">
      <button type="button" aria-pressed={activeView === "rfqs"} onClick={() => setActiveView("rfqs")} className={`shrink-0 rounded-lg px-4 py-2.5 text-sm font-semibold ${activeView === "rfqs" ? "bg-tdh-700 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>Bàn điều hành báo giá</button>
      <button type="button" aria-pressed={activeView === "prices"} onClick={() => setActiveView("prices")} className={`rounded-lg px-4 py-2.5 text-sm font-semibold ${activeView === "prices" ? "bg-tdh-700 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>Ngân hàng giá vật tư</button>
    </nav>}

    {isManager && activeView === "rfqs" && analytics && <section aria-label="Chỉ số quản trị giá" className="mb-5 grid gap-3 sm:grid-cols-3">{[["Tỷ lệ NVLVT / Giá xưởng gốc", roundPercent(analytics.kpiSummary.averageCostPriceRatioPercent).toFixed(2) + "%", "Mốc kiểm soát ≤ 54%", analytics.kpiSummary.averageCostPriceRatioPercent <= 54], ["Biên lợi nhuận gộp / Giá chào", roundPercent(analytics.kpiSummary.averageGrossMarginPercent).toFixed(2) + "%", "Mục tiêu 35%", analytics.kpiSummary.averageGrossMarginPercent >= 35], ["Lợi nhuận trước thuế / Giá chào", roundPercent(analytics.kpiSummary.averageEbitPercent).toFixed(2) + "%", "Mục tiêu 18%", analytics.kpiSummary.averageEbitPercent >= 18]].map(([label, value, note, good]) => <article key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-start justify-between gap-2"><p className="text-xs font-medium leading-5 text-slate-500">{label}</p><span className={`mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full ${good ? "bg-emerald-500" : "bg-amber-500"}`} aria-label={good ? "Đạt mục tiêu" : "Cần theo dõi"} /></div><p className="mt-2 text-3xl font-bold tabular-nums tracking-tight text-slate-950">{value}</p><p className="mt-1 text-xs text-slate-500">{note}</p></article>)}</section>}

    {activeView === "prices" && <details className="mb-4 rounded-2xl border bg-white shadow-sm"><summary className="cursor-pointer px-5 py-4 font-semibold">Tham số hệ thống {isManager ? "· Quản lý" : "· Chỉ xem"}<span className="float-right text-sm font-normal text-slate-500">Mở để xem hoặc chỉnh sửa</span></summary><form onSubmit={saveSettings} className="grid gap-4 border-t p-5 md:grid-cols-3"><label className="text-sm font-medium">Tỷ giá USD/VND<input disabled={!isManager} type="number" min="1" step="1" value={settings.USD_VND_RATE} onChange={e => setSettings({ ...settings, USD_VND_RATE: Number(e.target.value) })} className="mt-2 w-full rounded-lg border p-3 disabled:bg-slate-100" /></label><label className="text-sm font-medium">Mỏ neo NVLVT / giá xưởng gốc<input disabled={!isManager} type="number" min="0.01" max="1" step="0.001" value={settings.COST_PRICE_RATIO} onChange={e => setSettings({ ...settings, COST_PRICE_RATIO: Number(e.target.value) })} className="mt-2 w-full rounded-lg border p-3 disabled:bg-slate-100" /></label><button disabled={!isManager} className="self-end rounded-lg bg-slate-900 p-3 font-semibold text-white disabled:opacity-50">Lưu tham số</button></form></details>}

    {isManager && activeView === "prices" && <section className="mb-4 grid gap-3 sm:grid-cols-2"><article className="rounded-xl border bg-white px-4 py-3"><p className="text-xs text-slate-500">Tỷ giá Master</p><p className="mt-1 text-xl font-bold tabular-nums">{money.format(settings.USD_VND_RATE)} <span className="text-sm font-medium text-slate-400">₫ / USD</span></p></article><article className="rounded-xl border bg-white px-4 py-3"><p className="text-xs text-slate-500">Mỏ neo NVLVT / giá xưởng gốc</p><p className="mt-1 text-xl font-bold tabular-nums">{roundPercent(settings.COST_PRICE_RATIO * 100).toFixed(2)}%</p></article></section>}

    {activeView === "prices" && <details className="mb-4 rounded-2xl border bg-white shadow-sm"><summary className="cursor-pointer px-5 py-4 font-semibold">Thêm mã vật tư mới<span className="float-right text-sm font-normal text-slate-500">Mở biểu mẫu</span></summary><form onSubmit={savePrice} className="grid gap-3 border-t p-5 md:grid-cols-6"><p className="text-xs text-slate-500 md:col-span-6">{isManager ? "Quản lý thêm trực tiếp sẽ được xuất bản." : "Nhân viên gửi bản nháp chờ duyệt."}</p><input required placeholder="Mã SKU" value={form.materialCode} onChange={e => setForm({ ...form, materialCode: e.target.value })} className="rounded-lg border p-3" /><input required placeholder="Tên vật tư" value={form.materialName} onChange={e => setForm({ ...form, materialName: e.target.value })} className="rounded-lg border p-3 md:col-span-2" /><input required placeholder="Đơn vị" value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} className="rounded-lg border p-3" /><select value={form.priceCurrency} onChange={e => setForm({ ...form, priceCurrency: e.target.value })} className="rounded-lg border p-3"><option value="VND">VND</option><option value="USD">USD</option></select><input required type="number" min="0" placeholder="Đơn giá" value={form.unitPrice} onChange={e => setForm({ ...form, unitPrice: e.target.value })} className="rounded-lg border p-3" /><select value={form.materialGroup} onChange={e => setForm({ ...form, materialGroup: e.target.value })} className="rounded-lg border p-3">{groups.slice(1).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><input required placeholder="Phiên bản giá" value={form.priceVersion} onChange={e => setForm({ ...form, priceVersion: e.target.value })} className="rounded-lg border p-3" /><button className="rounded-lg bg-tdh-700 p-3 font-semibold text-white md:col-span-6">{isManager ? "Thêm và xuất bản" : "Gửi đề xuất giá"}</button></form></details>}

    {activeView === "prices" && <section className="overflow-hidden rounded-2xl border bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b p-4"><div><h2 className="font-semibold">Danh mục giá vật tư</h2><p className="mt-1 text-xs text-slate-500">Tìm kiếm, lọc và phân trang tại máy chủ.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => setPriceExportPreview(true)} className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50">Xuất Excel</button><label className={`cursor-pointer rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50 ${!isManager ? "pointer-events-none opacity-40" : ""}`}>Cập nhật từ Excel<input disabled={!isManager} type="file" accept=".xlsx" className="hidden" onChange={event => { void importExcel(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label></div></div>
      <div className="grid gap-3 border-b bg-slate-50 p-4 md:grid-cols-4"><input aria-label="Tìm mã hoặc tên vật tư" placeholder="Tìm SKU hoặc tên vật tư..." value={search} onChange={e => setSearch(e.target.value)} className="rounded-lg border bg-white p-2.5 md:col-span-2" /><select value={group} onChange={e => { setGroup(e.target.value); setPage(1); }} className="rounded-lg border bg-white p-2.5">{groups.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }} className="rounded-lg border bg-white p-2.5"><option value="">Mọi trạng thái</option><option value="PUBLISHED">Đã xuất bản</option><option value="DRAFT">Bản nháp</option></select></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm [&_th]:whitespace-nowrap"><thead className="bg-slate-100 text-slate-600"><tr>{[["Mã SKU", "🔖"], ["Tên vật tư", "📦"], ["Nhóm", "🏷️"], ["Đơn vị", "↔"], ["Đơn giá", "💰"], ["Phiên bản", "🗂️"], ["Trạng thái", "●"], ["Thao tác", "⋯"]].map(([label, icon]) => <th key={label} className="px-4 py-3 font-semibold"><ResponsiveColumnHeading label={label} icon={icon}/></th>)}</tr></thead><tbody>
        {rows.map(row => { const canEdit = isManager || (row.status === "DRAFT" && role === "PRICING_STAFF"); return <tr key={row.id} className="border-t hover:bg-slate-50"><td className="whitespace-nowrap px-4 py-3 font-mono">{row.materialCode}</td><td className="px-4 py-3">{row.materialName}</td><td className="px-4 py-3">{groups.find(([key]) => key === row.materialGroup)?.[1] ?? "Khác"}</td><td className="whitespace-nowrap px-4 py-3">{editing?.id === row.id ? <input value={editing.unit} onChange={e => setEditing({ ...editing, unit: e.target.value })} className="w-20 rounded border p-1" /> : row.unit ?? <span className="text-amber-700">Chưa có ĐVT</span>}</td><td className="whitespace-nowrap px-4 py-3 tabular-nums">{editing?.id === row.id ? <><select value={editing.priceCurrency} onChange={e => setEditing({ ...editing, priceCurrency: e.target.value })} className="rounded border p-1"><option value="VND">VND</option><option value="USD">USD</option></select><input type="number" min="0" value={editing.unitPrice} onChange={e => setEditing({ ...editing, unitPrice: e.target.value })} className="w-32 rounded border p-1" /></> : priceLabel(row)}</td><td className="whitespace-nowrap px-4 py-3">{row.priceVersion}</td><td className="whitespace-nowrap px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs ${row.status === "ACTIVE" || row.status === "PUBLISHED" ? "bg-emerald-100 text-emerald-800" : row.status === "DRAFT" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{priceStatusLabel(row.status)}</span></td><td className="px-4 py-3"><div className="flex flex-nowrap gap-2 whitespace-nowrap">{editing?.id === row.id ? <><button onClick={() => void saveRow(row)} className="text-tdh-700">Lưu</button><button onClick={() => setEditing(null)} className="text-slate-500">Hủy</button></> : canEdit && <button onClick={() => setEditing({ id: row.id, unit: row.unit ?? "", priceCurrency: row.priceCurrency ?? "VND", unitPrice: row.priceCurrency === "USD" ? (row.unitPriceUsd === null ? "" : String(row.unitPriceUsd)) : (row.unitPriceVnd === null ? "" : String(row.unitPriceVnd)) })} className="text-tdh-700">Sửa</button>}{isManager && row.status === "DRAFT" && row.unit && (row.unitPriceVnd !== null || row.unitPriceUsd !== null) && <button onClick={() => void setPublished(row, true)} className="text-emerald-700">Xuất bản</button>}{isManager && row.status === "ACTIVE" && <button onClick={() => void setPublished(row, false)} className="text-amber-700">Tạo nháp</button>}<button onClick={() => void showHistory(row)} className="text-slate-600">Lịch sử</button></div></td></tr>; })}
        {!rows.length && <tr><td className="px-4 py-8 text-center text-slate-500" colSpan={8}>{busy ? "Đang tải..." : "Không tìm thấy mã vật tư phù hợp."}</td></tr>}
      </tbody></table></div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm text-slate-600"><label className="flex items-center gap-2">Mỗi trang<select value={limit} onChange={e => { setLimit(Number(e.target.value)); setPage(1); }} className="rounded border p-1"><option value={10}>10</option><option value={20}>20</option><option value={50}>50</option></select></label><span>{pageCount ? `Trang ${page} / ${pageCount} · ${money.format(total)} kết quả` : "0 kết quả"}</span><div className="flex gap-2"><button disabled={page <= 1} onClick={() => setPage(value => value - 1)} className="rounded border px-3 py-1 disabled:opacity-40">Trước</button><button disabled={page >= pageCount} onClick={() => setPage(value => value + 1)} className="rounded border px-3 py-1 disabled:opacity-40">Sau</button></div></footer>
    </section>}

    {activeView === "rfqs" && <RfqHistoryTable detailLabel="Bóc tách chi tiết" onDetail={setSelectedRfqId} />}
    {priceExportPreview && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPriceExportPreview(false); }}><section role="dialog" aria-modal="true" aria-labelledby="price-export-preview-title" className="max-h-[90vh] w-full max-w-4xl overflow-auto rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-center justify-between"><div><h2 id="price-export-preview-title" className="font-semibold">Xem trước Ngân hàng Giá Excel</h2><p className="text-xs text-slate-500">File sẽ chứa toàn bộ {money.format(total)} SKU; bên dưới là các dòng đầu của trang hiện tại.</p></div><button onClick={() => setPriceExportPreview(false)} className="rounded-lg border px-3 py-2">Đóng</button></div><div className="mt-4 overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-slate-100"><tr>{["SKU", "Tên vật tư", "Nhóm", "ĐVT", "Đơn giá VND", "Trạng thái"].map(label => <th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody>{rows.slice(0, 5).map(row => <tr key={row.id} className="border-t"><td className="px-3 py-2 font-mono">{row.materialCode}</td><td className="px-3 py-2">{row.materialName}</td><td className="px-3 py-2">{groups.find(([key]) => key === row.materialGroup)?.[1] ?? row.materialGroup}</td><td className="px-3 py-2">{row.unit ?? "—"}</td><td className="px-3 py-2">{priceLabel(row)}</td><td className="px-3 py-2">{row.status}</td></tr>)}</tbody></table></div><p className="mt-3 text-xs text-slate-500">Xác nhận tải sẽ xuất toàn bộ danh mục giá hiện hành, không chỉ các dòng đang xem.</p><div className="mt-5 flex justify-end gap-2"><button onClick={() => window.print()} className="rounded-lg border px-4 py-2.5 font-medium">In bản xem trước</button><button disabled={priceExportBusy} onClick={() => void exportExcel()} className="rounded-lg bg-tdh-700 px-4 py-2.5 font-semibold text-white disabled:opacity-50">{priceExportBusy ? "Đang chuẩn bị…" : "Xác nhận tải Excel"}</button></div></section></div>}
    {selectedRfqId !== null && <PricingDetailModal quotationId={selectedRfqId} onClose={() => setSelectedRfqId(null)} />}
    {history && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 sm:p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setHistory(null); }}><section role="dialog" aria-modal="true" aria-label={`Lịch sử giá ${history.code}`} className="flex max-h-[calc(100dvh_-_2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white p-5 shadow-2xl"><div className="mb-4 flex shrink-0 items-center justify-between"><div><p className="text-xs uppercase tracking-widest text-slate-500">Lịch sử cập nhật giá</p><h2 className="mt-1 text-xl font-bold">{history.code}</h2></div><button onClick={() => setHistory(null)} className="rounded-lg border px-3 py-1.5">Đóng</button></div>{history.rows.length ? <div className="min-h-0 flex-1 overflow-y-auto"><div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm [&_th]:whitespace-nowrap"><thead className="bg-slate-100"><tr><th className="p-2">Thời điểm</th><th className="p-2">Đơn giá cũ</th><th className="p-2">Đơn giá mới</th><th className="p-2">Người sửa</th></tr></thead><tbody>{history.rows.map(item => <tr key={item.id} className="border-t"><td className="whitespace-nowrap p-2">{formatIctDateTime(item.changedAt)}</td><td className="whitespace-nowrap p-2 tabular-nums">{historyPrice(item, true)}</td><td className="whitespace-nowrap p-2 tabular-nums">{historyPrice(item, false)}</td><td className="p-2">{item.changedBy.fullName} ({item.changedBy.username})</td></tr>)}</tbody></table></div></div> : <p className="rounded-lg bg-slate-50 p-5 text-center text-slate-500">Chưa ghi nhận thay đổi đơn giá hoặc đơn vị.</p>}</section></div>}
  </div></main>;
}

export default function PricingPage() {
  return <RoleGate allowed={["PRICING_STAFF", "PRICING_MANAGER"]}><PricingPortal /></RoleGate>;
}

