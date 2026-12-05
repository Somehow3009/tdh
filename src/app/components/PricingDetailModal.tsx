"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import CostPriceRatioBadge from "./CostPriceRatioBadge";
import ManufacturingProcessPipeline from "./ManufacturingProcessPipeline";
import DocumentPreviewModal from "./DocumentPreviewModal";
import RfqVersionHistoryPanel from "./RfqVersionHistoryPanel";
import RfqDetailShell from "./RfqDetailShell";
import { notifyRfqUpdated, useLiveRefresh } from "../lib/liveRefresh";
import { CurrencySelector, useCurrency } from "../lib/currency";
import { confirmAction, notifyActionComplete } from "../lib/actionFeedback";
import ActionIcon from "./ActionIcon";
import ResponsiveColumnHeading from "./ResponsiveColumnHeading";
import type { MasterVersions } from "./MasterVersionBadges";
import { roundPercent, roundVND } from "../../server/services/mathUtils";
import { formatCompactNumber, formatDimensionMm, formatVolumeM3 } from "../lib/numberFormat";
import { createIdempotencyKey } from "../lib/idempotency";

type BomRow = {
  id: string; componentCode: string | null; componentName: string; costCategory: string;
  thicknessMm: number | null; widthMm: number | null; lengthMm: number | null; yieldFactor: number;
  netVolumeM3: number | null; grossVolumeM3: number | null; glueType: string | null; glueNormKgM2: number | null;
  paintType: string | null; paintAreaM2: number | null; unitCostVnd: number; totalCostVnd: number;
};
type QuoteItem = {
  id: string; productCode?: string; profileVersion?: string; sourceWorkbook?: string; sourceWorksheet?: string; productFamily: string; productSpec: string; finishingOption: string;
  quantity: number; quantityUnit: string; baseUnitPrice: number; quotedUnitPrice: number; subtotalAmountVnd: number;
  directMaterialCostVnd?: number; factoryCostVnd?: number; laborRatePercent?: number; overheadRatePercent?: number;
  baselineCostPriceRatio?: number; customSpecPending?: boolean; bomItems?: BomRow[];
  accessoryItems?: Array<{ skuCode: string; itemName: string; unit: string; quantity: number; unitPriceVnd: number; totalCostVnd: number }>;
};
type WorkbookCell = { address: string; formula?: string; result?: unknown; value?: unknown };
type WorkbookComponentRow = { sourceRow: number; values?: unknown[]; cells?: WorkbookCell[] };
type WorkbookSnapshot = {
  bom?: { sourceCode?: string; sourceRecord?: WorkbookCell[]; formulaCells?: WorkbookCell[]; componentRows?: WorkbookComponentRow[] };
  calculation?: { headerLabels?: string[]; sourceValues?: unknown[]; baselineFormulaAvailable?: boolean };
};
type CostingSource = {
  workbook: string | null; worksheet: string | null; row: number | null; profileVersion: string | null;
  unit?: string | null; sourceCurrency?: string | null; sourceExchangeRate?: number | null;
  baselineCostVnd?: number | null; baselineCostUsd?: number | null;
  baselineUnitPriceVnd?: number | null; baselineUnitPriceUsd?: number | null;
  workbookCostPriceRatio?: number | null; workbookEbitPercent?: number | null; profile?: WorkbookSnapshot;
};
type Detail = {
  id: string; rfqCode: string; customerName: string; productCategory: string; specType: string; woodFaceType: string;
  areaSqm: number; proposedPriceVnd: number; calculatedFactoryCost: number; costBreakdown: Record<string, number> | null;
  quoteVersion: string; approvalStatus: string; workflowStatus?: string; slaStatus: string; baseTargetPriceVnd?: number;
  baselineCostPriceRatio?: number; bomItems?: BomRow[]; items?: QuoteItem[]; subtotalVnd?: number;
  vatRate?: 0.08 | 0.1; vatVnd?: number; grandTotalVnd?: number; masterVersions?: MasterVersions;
  costingSource?: CostingSource;
  processSteps?: Array<{ id: string; title: string; description: string; amountVnd: number; amountKind: "stage-cost" | "cumulative-checkpoint" | "quote-price"; details: string[] }>;
  ratioAssessment?: { ratioPercent: number; thresholdPercent: number; compliant: boolean; drivers: string[] };
  financialOverride?: { directMaterialCostVnd?: number; costPriceRatio?: number; exchangeRateUsd?: number; laborRatePercent?: number; overheadRatePercent?: number };
};
type Version = { version: string; snapshotJson: string; changeNote: string | null };
type Price = { id: string; materialCode: string; materialName: string; unit: string | null };

const costInSnapshot = (json: string): number | null => {
  try {
    const snapshot = JSON.parse(json);
    const value = snapshot.quotation?.calculatedFactoryCost ?? snapshot.costBreakdown?.totalFactoryCostVnd;
    return typeof value === "number" ? value : null;
  } catch { return null; }
};
const displayValue = (value: unknown) => {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return formatCompactNumber(value, 4);
  return String(value);
};
const cellText = (cell: WorkbookCell) => cell.formula ? `=${cell.formula}` : displayValue(cell.value);
const columnName = (index: number) => {
  let value = index + 1;
  let result = "";
  while (value > 0) { const remainder = (value - 1) % 26; result = String.fromCharCode(65 + remainder) + result; value = Math.floor((value - 1) / 26); }
  return result;
};
const labelForCell = (address: string, labels: string[] = []) => {
  const letters = /^[A-Z]+/.exec(address)?.[0] ?? "";
  let index = 0;
  for (const char of letters) index = index * 26 + char.charCodeAt(0) - 64;
  return labels[index - 1] || `Cột ${letters}`;
};
const formatVnd = (value: number) => `${roundVND(value).toLocaleString("vi-VN")} ₫`;

export default function PricingDetailModal({ quotationId, onClose }: { quotationId: string; onClose: () => void }) {
  const { format: money } = useCurrency();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [role, setRole] = useState("");
  const [versions, setVersions] = useState<Version[]>([]);
  const [prices, setPrices] = useState<Price[]>([]);
  const [tab, setTab] = useState<"overview" | "breakdown" | "history">("overview");
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [skuSearch, setSkuSearch] = useState("");
  const [material, setMaterial] = useState<Record<string, { skuCode: string; quantity: string }>>({});
  const [form, setForm] = useState({ direct: "", ratio: "54", fx: "26100", labor: "7.5", overhead: "3.5", reason: "" });
  const versionRef = useRef("");
  const mutationKeyRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    const headers = { Authorization: `Bearer ${token}` };
    const response = await fetch(`/api/v1/quotations/${quotationId}/costing-details`, { headers });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Không tải được chi tiết RFQ");
    const current = payload as Detail;
    setDetail(current);
    if (versionRef.current !== current.quoteVersion) {
      versionRef.current = current.quoteVersion;
      setForm({
        direct: String(current.financialOverride?.directMaterialCostVnd ?? current.costBreakdown?.totalDirectMaterialCostVnd ?? ""),
        ratio: String((current.financialOverride?.costPriceRatio ?? current.baselineCostPriceRatio ?? 0.54) * 100),
        fx: String(current.financialOverride?.exchangeRateUsd ?? current.costBreakdown?.exchangeRateUsd ?? 26100),
        labor: String(current.financialOverride?.laborRatePercent ?? 7.5),
        overhead: String(current.financialOverride?.overheadRatePercent ?? 3.5), reason: "",
      });
    }
    const historyResponse = await fetch(`/api/v1/quotations/${quotationId}/versions`, { headers });
    if (historyResponse.ok) setVersions((await historyResponse.json()).versions ?? []);
    setError("");
  }, [quotationId]);

  useEffect(() => {
    try { setRole(JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}").role ?? ""); } catch { setRole(""); }
    void refresh().catch((reason) => setError(reason instanceof Error ? reason.message : "Không tải được dữ liệu"));
  }, [refresh]);
  useLiveRefresh(() => refresh().catch((reason) => setError(reason instanceof Error ? reason.message : "Không tải được dữ liệu")));

  useEffect(() => {
    if (role !== "PRICING_MANAGER") return;
    let active = true;
    const timer = window.setTimeout(() => {
      void fetch(`/api/v1/masters/prices?status=PUBLISHED&limit=100&page=1&search=${encodeURIComponent(skuSearch)}`, {
        headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` },
      }).then((response) => response.ok ? response.json() : { items: [] })
        .then((payload) => { if (active) setPrices(payload.items ?? []); })
        .catch(() => { if (active) setPrices([]); });
    }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [role, skuSearch]);

  async function submit(url: string, data: unknown) {
    if (busy) return;
    const isFinancialOverride = url.includes("financial-override");
    if (!await confirmAction(isFinancialOverride ? "Lưu điều chỉnh tài chính và tạo phiên bản RFQ mới?" : "Thêm dòng vật tư và tạo phiên bản RFQ mới?", {
      title: isFinancialOverride ? "Lưu điều chỉnh" : "Thêm vật tư",
      confirmLabel: "Lưu phiên bản mới",
    })) return;
    const requestKey = mutationKeyRef.current ?? (mutationKeyRef.current = createIdempotencyKey());
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "POST", headers: {
        "Content-Type": "application/json", Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}`, "x-idempotency-key": requestKey,
      }, body: JSON.stringify(data) });
      const payload = await response.json();
      if (response.ok) mutationKeyRef.current = null;
      if (!response.ok) throw new Error(payload.error ?? "Không lưu được thay đổi");
      notifyRfqUpdated();
      await refresh();
      notifyActionComplete(isFinancialOverride ? "Đã lưu điều chỉnh tài chính và tạo phiên bản mới." : "Đã thêm vật tư và tạo phiên bản mới.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không lưu được thay đổi"); }
    finally { setBusy(false); }
  }

  const orderedVersions = [...versions].reverse();
  const firstFactoryCost = orderedVersions.length > 1 ? costInSnapshot(orderedVersions[0].snapshotJson) : null;
  const latestFactoryCost = orderedVersions.length > 1 ? costInSnapshot(orderedVersions[orderedVersions.length - 1].snapshotJson) : null;
  const source = detail?.costingSource;
  const snapshot = source?.profile;
  const headers = snapshot?.calculation?.headerLabels ?? [];
  const sourceCells = snapshot?.bom?.sourceRecord ?? [];
  const formulaCells = snapshot?.bom?.formulaCells ?? [];
  const componentRows = snapshot?.bom?.componentRows ?? [];
  const directMaterial = Number(form.direct);
  const ratio = Number(form.ratio) / 100;
  const laborRate = Number(form.labor) / 100;
  const overheadRate = Number(form.overhead) / 100;
  const previewBase = directMaterial > 0 && ratio > 0 ? directMaterial / ratio : 0;
  const previewFactory = previewBase * (1 + laborRate + overheadRate);
  const previewMargin = previewBase > 0 ? (previewBase - previewFactory) / previewBase * 100 : 0;
  const approvalTone = detail?.approvalStatus === "APPROVED" || detail?.approvalStatus === "AUTO_APPROVED"
    ? "bg-emerald-50 text-emerald-800"
    : detail?.approvalStatus === "REJECTED"
      ? "bg-rose-50 text-rose-800"
      : "bg-amber-50 text-amber-800";

  return <>
    <RfqDetailShell label="Chi tiết báo giá" title={`${detail?.rfqCode ?? "RFQ"} · Bóc tách`} subtitle={detail?.customerName ?? "Phòng Báo giá"}
      version={detail?.quoteVersion} status={detail?.workflowStatus ?? detail?.approvalStatus} sla={detail?.slaStatus}
      masterVersions={detail?.masterVersions} activeTab={tab} onTabChange={setTab} onClose={onClose}
      footer={<div className="flex flex-wrap justify-between gap-2"><CurrencySelector />
        <button disabled={!detail?.costBreakdown} onClick={() => setPreview(true)} className="inline-flex items-center gap-2 rounded-lg bg-tdh-700 px-4 py-2 font-semibold text-white disabled:opacity-50"><ActionIcon name="eye"/>Xem Excel</button>
      </div>}>
      {error && <p role="alert" className="rounded bg-rose-50 p-3 text-rose-700">{error}</p>}
      {!detail && <p>Đang tải dữ liệu…</p>}

      {detail && tab === "history" && <RfqVersionHistoryPanel quotationId={quotationId} />}

      {detail && tab === "overview" && <div className="space-y-4">
        {source?.workbook && <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm">
          <div><strong>Nguồn tính:</strong> {source.workbook} · {source.worksheet} · dòng {source.row}</div>
          <div className="text-slate-600">Profile {source.profileVersion ?? "—"} · ĐVT {source.unit ?? "—"} · FX nguồn {source.sourceExchangeRate?.toLocaleString("vi-VN") ?? "—"}</div>
        </section>}
        <section className="grid gap-3 lg:grid-cols-[1.35fr_1fr]" aria-label="Tóm tắt tài chính RFQ">
          <article className="rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50 to-white p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-800">Giá chào khách / đơn vị</p>
            <p className="mt-2 break-words text-3xl font-bold tabular-nums tracking-tight text-slate-950 sm:text-4xl">{money(roundVND(detail.proposedPriceVnd))}</p>
            <p className="mt-2 text-xs text-slate-500">Tổng RFQ: <strong className="text-sm text-slate-800">{money(roundVND(detail.grandTotalVnd ?? detail.subtotalVnd ?? detail.proposedPriceVnd * detail.areaSqm))}</strong> · {formatCompactNumber(detail.areaSqm, 2)} m²</p>
          </article>
          <div className="grid gap-3 sm:grid-cols-2">
            <article className="rounded-xl border bg-white p-4"><p className="text-xs font-medium text-slate-500">Giá xưởng gốc / đơn vị</p><p className="mt-2 text-xl font-bold tabular-nums text-slate-900">{money(roundVND(detail.baseTargetPriceVnd ?? 0))}</p><p className="mt-1 text-[11px] text-slate-500">Mỏ neo NVLVT / giá xưởng gốc</p></article>
            <article className="rounded-xl border bg-white p-4"><p className="text-xs font-medium text-slate-500">Tỷ lệ NVLVT / Giá xưởng gốc</p><p className="mt-2 text-xl font-bold tabular-nums text-slate-900">{roundPercent((detail.baselineCostPriceRatio ?? 0.54) * 100).toFixed(2)}%</p><div className="mt-2"><CostPriceRatioBadge assessment={detail.ratioAssessment} /></div></article>
            <article className="rounded-xl border bg-white p-4 sm:col-span-2"><p className="text-xs font-medium text-slate-500">Trạng thái phê duyệt</p><p className="mt-2"><span className={`inline-flex rounded-full px-3 py-1.5 text-sm font-semibold ${approvalTone}`}>{detail.approvalStatus.replaceAll("_", " ")}</span></p></article>
          </div>
        </section>
        <ManufacturingProcessPipeline steps={detail.processSteps} />
        {detail.costBreakdown && <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2"><div><h3 className="font-semibold text-slate-900">Cơ cấu giá vốn xưởng</h3><p className="mt-1 text-xs text-slate-500">Các khoản được lưu tại thời điểm tạo hoặc cập nhật RFQ.</p></div><p className="text-lg font-bold tabular-nums text-slate-950">{money(roundVND(detail.costBreakdown.totalFactoryCostVnd ?? 0))}</p></div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["NVL trực tiếp", detail.costBreakdown.totalDirectMaterialCostVnd],
              ["Nhân công", detail.costBreakdown.directLaborCostVnd],
              ["Sản xuất chung", detail.costBreakdown.factoryOverheadCostVnd],
              ["Tổng giá vốn xưởng", detail.costBreakdown.totalFactoryCostVnd],
            ].map(([label, value]) => <Metric key={String(label)} label={String(label)} value={money(roundVND(Number(value ?? 0)))} />)}
          </div>
        </section>}

        {detail.items?.length ? <section className="space-y-2">
          <h3 className="font-semibold">Bóc tách theo từng hạng mục</h3>
          {detail.items.map((item, index) => <details key={item.id} className="rounded-xl border bg-white">
            <summary className="cursor-pointer px-4 py-3 font-medium">Hạng mục {index + 1} · {item.productCode ?? item.productFamily} · {item.productSpec}</summary>
            <div className="grid gap-3 border-t p-3 md:grid-cols-3">
              <article className="rounded-lg bg-slate-50 p-3"><h4 className="text-sm font-semibold">Vật tư trực tiếp</h4>
                <p className="mt-2">NVLVT / đơn vị: <b>{money(roundVND(item.directMaterialCostVnd ?? 0))}</b></p>
                <p className="text-xs text-slate-500">Hoàn thiện: {item.finishingOption}</p>
                <p className="text-[11px] text-slate-500">Nguồn: {item.sourceWorkbook ?? "—"} · {item.sourceWorksheet ?? "—"} · {item.profileVersion ?? "—"}</p>
                {item.bomItems?.map((row) => <p key={row.id} className="border-t py-1 text-xs">{row.componentName} · {money(roundVND(row.totalCostVnd))}</p>)}
                {item.accessoryItems?.map((row) => <p key={row.skuCode} className="border-t py-1 text-xs"><span className="font-medium">{row.skuCode}</span> · {row.itemName} · {money(roundVND(row.totalCostVnd))}</p>)}
                {role === "PRICING_MANAGER" && <div className="mt-3 grid grid-cols-[1fr_5rem_auto] gap-1 border-t pt-3">
                  <input aria-label={`Tìm SKU vật tư hạng mục ${index + 1}`} list={`material-skus-${index}`} value={material[item.id]?.skuCode ?? ""}
                    onChange={(event) => { setSkuSearch(event.target.value); setMaterial((current) => ({ ...current, [item.id]: { skuCode: event.target.value, quantity: current[item.id]?.quantity ?? "1" } })); }}
                    placeholder="Mã hoặc tên SKU" className="min-w-0 rounded border bg-white px-2 py-1 text-xs" />
                  <datalist id={`material-skus-${index}`}>{prices.map((price) => <option key={price.id} value={price.materialCode}>{price.materialName}</option>)}</datalist>
                  <input aria-label={`Số lượng SKU hạng mục ${index + 1}`} type="number" min="0.001" step="0.001" value={material[item.id]?.quantity ?? "1"}
                    onChange={(event) => setMaterial((current) => ({ ...current, [item.id]: { skuCode: current[item.id]?.skuCode ?? "", quantity: event.target.value } }))}
                    className="rounded border px-1 py-1 text-xs" />
                  <button type="button" disabled={busy || !prices.some((price) => price.materialCode === material[item.id]?.skuCode)}
                    onClick={() => void submit(`/api/v1/quotations/${quotationId}/items/${item.id}/materials`, { skuCode: material[item.id]?.skuCode, quantity: Number(material[item.id]?.quantity ?? 1) })}
                    className="rounded bg-tdh-700 px-2 py-1 text-xs font-semibold text-white disabled:opacity-50">Thêm SKU</button>
                </div>}
              </article>
              <article className="rounded-lg bg-slate-50 p-3"><h4 className="text-sm font-semibold">Chi phí sản xuất</h4>
                <p className="mt-2">Nhân công / giá xưởng: <b>{roundPercent(item.laborRatePercent ?? 7.5).toFixed(2)}%</b></p>
                <p>SXC / giá xưởng: <b>{roundPercent(item.overheadRatePercent ?? 3.5).toFixed(2)}%</b></p>
                <p className="mt-2">Giá vốn xưởng: <b>{money(roundVND(item.factoryCostVnd ?? 0))}</b></p>
              </article>
              <article className="rounded-lg bg-slate-50 p-3"><h4 className="text-sm font-semibold">Giá bán</h4>
                <p className="mt-2">NVLVT / giá xưởng: <b>{roundPercent((item.baselineCostPriceRatio ?? 0.54) * 100).toFixed(2)}%</b></p>
                <p className="text-xs text-slate-500">Giá xưởng gốc / đơn vị</p><p className="font-semibold">{money(roundVND(item.baseUnitPrice))}</p>
                {item.customSpecPending && <span className="mt-2 inline-flex rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-800">Chờ kỹ thuật xác nhận quy cách</span>}
              </article>
            </div>
          </details>)}
          <section className="grid gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm sm:grid-cols-3">
            <p>Tổng NVLVT: <b>{money(roundVND(detail.items.reduce((sum, item) => sum + (item.directMaterialCostVnd ?? 0) * item.quantity, 0)))}</b></p>
            <p>Cộng tiền hàng: <b>{money(roundVND(detail.subtotalVnd ?? detail.items.reduce((sum, item) => sum + item.subtotalAmountVnd, 0)))}</b></p>
            <p>Tổng thanh toán: <b>{money(roundVND(detail.grandTotalVnd ?? detail.subtotalVnd ?? 0))}</b></p>
          </section>
        </section> : null}

        {firstFactoryCost !== null && latestFactoryCost !== null && <section className="rounded border p-3">
          <h3 className="font-semibold">Chênh lệch giá vốn giữa các phiên bản</h3>
          <p className="mt-1">{orderedVersions[0].version}: {money(roundVND(firstFactoryCost))} → {orderedVersions[orderedVersions.length - 1].version}: {money(roundVND(latestFactoryCost))}
            <span className="ml-2 font-semibold">Δ {money(roundVND(latestFactoryCost - firstFactoryCost))}</span></p>
        </section>}

        {role === "PRICING_MANAGER" && detail.costBreakdown && <section className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
          <div><h3 className="font-semibold">Điều chỉnh tham số tài chính cho RFQ</h3>
            <p className="text-xs text-slate-600">Mỏ neo = NVLVT / giá xưởng gốc. Nhân công và SXC tính theo giá xưởng gốc.</p></div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {([ ["direct", "NVLVT / đơn vị (VNĐ)"], ["ratio", "Mỏ neo NVLVT / giá xưởng (%)"], ["fx", "Tỷ giá nguồn (VNĐ/USD)"], ["labor", "Nhân công / giá xưởng (%)"], ["overhead", "SXC / giá xưởng (%)"] ] as const).map(([key, label]) =>
              <label key={key} className="text-xs font-medium">{label}<input className="mt-1 w-full rounded border bg-white p-2 text-sm" type="number" min="0" step="any" value={form[key]}
                onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))} /></label>)}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <Metric label="Giá xưởng gốc (xem trước)" value={formatVnd(previewBase)} />
            <Metric label="Tổng giá vốn xưởng (xem trước)" value={formatVnd(previewFactory)} />
            <Metric label="Biên lợi nhuận gộp (ước tính)" value={`${roundPercent(previewMargin).toFixed(2)}%`} />
          </div>
          <label className="block text-xs font-medium">Lý do điều chỉnh (ghi vào lịch sử)
            <textarea className="mt-1 w-full rounded border bg-white p-2 text-sm" required maxLength={1000} placeholder="Nêu rõ căn cứ thay đổi và tham số được điều chỉnh"
              value={form.reason} onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))} />
          </label>
          <button disabled={busy || !form.reason.trim() || previewBase <= 0 || previewFactory <= 0} className="inline-flex items-center gap-2 rounded bg-indigo-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
            onClick={() => void submit(`/api/v1/quotations/${quotationId}/financial-override`, {
              directMaterialCostVnd: directMaterial, costPriceRatio: ratio, exchangeRateUsd: Number(form.fx),
              laborRatePercent: Number(form.labor), overheadRatePercent: Number(form.overhead), reason: form.reason,
            })}><ActionIcon name="save"/>{busy ? "Đang lưu…" : "Lưu phiên bản"}</button>
        </section>}
      </div>}

      {detail && tab === "breakdown" && <div className="space-y-4">
        <section className="rounded-xl border p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h3 className="font-semibold">Thông tin từ bảng tính mẫu</h3>
              <p className="text-xs text-slate-600">{source?.workbook ?? "Không có bảng tính giá nguồn gắn với RFQ"} · {source?.worksheet ?? "—"} · dòng {source?.row ?? "—"}</p></div>
            {source && <p className="text-xs text-slate-600">Đơn giá nguồn: {source.baselineUnitPriceUsd !== null && source.baselineUnitPriceUsd !== undefined ? `${formatCompactNumber(source.baselineUnitPriceUsd, 4)} USD` : "—"}
              {source.baselineUnitPriceVnd !== null && source.baselineUnitPriceVnd !== undefined ? ` / ${formatVnd(source.baselineUnitPriceVnd)}` : ""} · Cost nguồn: {source.baselineCostUsd !== null && source.baselineCostUsd !== undefined ? `${formatCompactNumber(source.baselineCostUsd, 4)} USD` : "—"}
              {source.baselineCostVnd !== null && source.baselineCostVnd !== undefined ? ` / ${formatVnd(source.baselineCostVnd)}` : ""}</p>}
          </div>
          {!snapshot && <p className="mt-3 rounded bg-amber-50 p-3 text-sm text-amber-900">RFQ này chưa lưu dữ liệu bóc tách chi tiết từ bảng tính giá nguồn.</p>}
          {snapshot && <>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Metric label="Mã dòng nguồn" value={snapshot.bom?.sourceCode ?? "—"} />
              <Metric label="Tỷ giá trong tài liệu nguồn" value={source?.sourceExchangeRate?.toLocaleString("vi-VN") ?? "—"} />
              <Metric label="Tỷ lệ NVLVT / giá xưởng trong tài liệu nguồn" value={source?.workbookCostPriceRatio == null ? "—" : `${roundPercent(source.workbookCostPriceRatio * 100).toFixed(2)}%`} />
              <Metric label="Lợi nhuận trước thuế trong tài liệu nguồn" value={source?.workbookEbitPercent == null ? "—" : `${roundPercent(source.workbookEbitPercent).toFixed(2)}%`} />
            </div>
            <p className="mt-2 text-xs text-slate-500">Tỷ lệ trong tài liệu nguồn chỉ dùng để đối chiếu. Phân luồng duyệt dùng mốc chuẩn đã lưu trong RFQ, trước khi làm tròn đơn giá.</p>
            <h4 className="mb-1 mt-4 text-sm font-semibold">Các giá trị trên dòng sản phẩm gốc</h4>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {sourceCells.filter((cell) => cell.value !== null && cell.value !== undefined && cell.value !== "" || cell.formula).map((cell) =>
                <div key={cell.address} className="min-w-0 rounded-lg border bg-white p-2 text-xs">
                  <div className="font-medium text-slate-700">{labelForCell(cell.address, headers)} <span className="text-slate-400">{cell.address}</span></div>
                  {cell.formula && <div className="mt-1 break-all font-mono text-[10px] text-blue-800">{cellText(cell)}</div>}
                  <div className="mt-1 break-words font-semibold">{displayValue(cell.formula ? cell.result : cell.value)}</div>
                </div>)}
            </div>
            <details className="mt-3 rounded-lg border bg-slate-50">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Công thức Excel gốc ({formulaCells.length})</summary>
              <div className="max-h-72 overflow-auto p-2">
                {formulaCells.map((cell) => <div key={cell.address} className="grid gap-1 border-b py-2 text-xs md:grid-cols-[5rem_1fr_12rem]">
                  <b>{cell.address}</b><code className="break-all text-blue-900">={cell.formula}</code><span>Kết quả lưu trong bảng tính nguồn: {displayValue(cell.result)}</span>
                </div>)}
                {!formulaCells.length && <p className="text-xs text-slate-500">Bản chụp không có công thức Excel cho dòng này.</p>}
              </div>
            </details>
          </>}
        </section>

        {componentRows.length > 0 && <section className="space-y-2 rounded-xl border p-3">
          <h3 className="font-semibold">Các dòng vật tư và công đoạn trong tài liệu nguồn ({componentRows.length})</h3>
          <p className="text-xs text-slate-600">Giá trị và công thức được giữ nguyên theo dữ liệu đã nhập; màn hình này không tính lại công thức bảng tính.</p>
          {componentRows.map((row) => {
            const cells = (row.cells ?? []).filter((cell) => cell.value !== null && cell.value !== undefined && cell.value !== "" || cell.formula);
            const name = row.values?.find((value) => typeof value === "string" && value.trim()) ?? `Dòng ${row.sourceRow}`;
            return <details key={row.sourceRow} className="rounded-lg border bg-white">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Dòng {row.sourceRow} · {String(name)}</summary>
              <div className="grid gap-2 border-t p-2 sm:grid-cols-2 lg:grid-cols-4">
                {cells.map((cell) => <div key={cell.address} className="min-w-0 rounded bg-slate-50 p-2 text-xs">
                  <div className="font-medium">{labelForCell(cell.address, headers)} <span className="text-slate-400">{cell.address}</span></div>
                  {cell.formula && <code className="mt-1 block break-all text-[10px] text-blue-800">{cellText(cell)}</code>}
                  <div className="mt-1 font-semibold">{displayValue(cell.formula ? cell.result : cell.value)}</div>
                </div>)}
              </div>
            </details>;
          })}
        </section>}

        {detail.bomItems?.length ? <section className="overflow-auto rounded-xl border">
          <h3 className="bg-slate-100 p-3 font-semibold">BOM đã lưu theo RFQ</h3>
          <table className="w-full min-w-[850px] text-xs"><thead className="sticky top-0 bg-slate-50"><tr>
            {[["Thành phần", "📦"], ["Nhóm", "🏷️"], ["Quy cách (mm)", "📐"], ["m³ tinh / thô", "🪵"], ["Hệ số phôi", "↕"], ["Keo / Sơn", "🧪"], ["Đơn giá", "💰"], ["Thành tiền", "∑"]].map(([heading, icon]) => <th className="p-2 text-left" key={heading}><ResponsiveColumnHeading label={heading} icon={icon}/></th>)}
          </tr></thead><tbody>{detail.bomItems.map((row) => <tr className="border-t" key={row.id}>
            <td className="p-2">{row.componentName} · {row.componentCode ?? "—"}</td><td className="p-2">{row.costCategory}</td>
            <td className="p-2">{[row.thicknessMm, row.widthMm, row.lengthMm].map(formatDimensionMm).join(" × ")}</td>
            <td className="p-2">{formatVolumeM3(row.netVolumeM3)} / {formatVolumeM3(row.grossVolumeM3)}</td>
            <td className="p-2">{formatCompactNumber(row.yieldFactor, 2)}</td><td className="p-2">{row.glueType ?? row.paintType ?? "—"}</td>
            <td className="p-2">{money(roundVND(row.unitCostVnd))}</td><td className="p-2">{money(roundVND(row.totalCostVnd))}</td>
          </tr>)}</tbody></table>
        </section> : null}
        {detail.costBreakdown && <section className="rounded-xl border p-3"><h3 className="font-semibold">Cơ cấu chi phí đã lưu</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(detail.costBreakdown).filter(([, value]) => typeof value === "number")
            .map(([key, value]) => <Metric key={key} label={key} value={money(roundVND(value))} />)}</div>
        </section>}
      </div>}
    </RfqDetailShell>
    {preview && detail && <DocumentPreviewModal kind="excel" quotationId={quotationId} rfqCode={detail.rfqCode} details={detail} onClose={() => setPreview(false)} />}
  </>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border bg-white p-3"><div className="text-xs text-slate-500">{label}</div><div className="mt-1 break-words font-semibold text-slate-900">{value}</div></div>;
}
