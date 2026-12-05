"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { useCallback, useEffect, useRef, useState } from "react";
import RfqVersionHistoryPanel from "./RfqVersionHistoryPanel";
import RfqDetailShell, { RfqDetailTab } from "./RfqDetailShell";
import { notifyRfqUpdated, useLiveRefresh } from "../lib/liveRefresh";
import { confirmAction, notifyActionComplete } from "../lib/actionFeedback";
import ActionIcon from "./ActionIcon";
import ResponsiveColumnHeading from "./ResponsiveColumnHeading";
import type { MasterVersions } from "./MasterVersionBadges";
import { formatCompactNumber, formatDimensionMm } from "../lib/numberFormat";
import { createIdempotencyKey } from "../lib/idempotency";

type BomItem = {
  id: string;
  componentCode: string | null;
  componentName: string;
  costCategory: string;
  thicknessMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
  quantityPerSqm: number;
  yieldFactor: number;
  netVolumeM3: number | null;
  grossVolumeM3: number | null;
  chemicalTreatment: string | null;
  glueType: string | null;
  glueNormKgM2: number | null;
  paintType: string | null;
  paintAreaM2: number | null;
};
type Details = {
  rfqCode: string;
  customerName: string;
  productCategory: string;
  specType: string;
  woodFaceType: string;
  subFramePackage: string | null;
  quoteVersion: string;
  areaSqm: number;
  approvalStatus: string;
  slaStatus: string;
  detailedBomAvailable: boolean;
  masterVersions?: MasterVersions;
  bomItems: BomItem[];
};
type Edit = { yieldFactor?: number; glueNormKgM2?: number; paintAreaM2?: number };

const decimal = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 4 });
const woodCategories = ["WOOD_FACE", "PLYWOOD", "THERMO_CORE"];
const categoryLabels: Record<string, string> = {
  FLOORING: "Ván sàn",
  WALL_CEILING: "Vách / trần",
  DECKING: "Decking",
  BOARD: "Tấm",
};

export default function TechnicalBomModal({ quotationId, onClose }: { quotationId: string; onClose: () => void }) {
  const [details, setDetails] = useState<Details | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [role, setRole] = useState("");
  const [tab, setTab] = useState<RfqDetailTab>("overview");
  const [bomTab, setBomTab] = useState<"wood" | "chemistry" | "accessories">("wood");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [changeReason, setChangeReason] = useState("");
  const mutationKeyRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    const response = await fetch(`/api/v1/quotations/${quotationId}/costing-details`, { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Không tải được BOM");
    setDetails(body as Details);
    setError("");
  }, [quotationId]);

  useEffect(() => {
    const user = JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}");
    setRole(user.role ?? "");
    let cancelled = false;
    load().catch((cause: unknown) => {
      if (!cancelled) setError(friendlyErrorMessage(cause, "Không tải được BOM"));
    });
    return () => { cancelled = true; };
  }, [quotationId, load]);
  useLiveRefresh(() => load().catch((cause: unknown) => setError(friendlyErrorMessage(cause, "Không tải được BOM"))));

  function setEdit(item: BomItem, field: keyof Edit, value: string) {
    const parsed = Number(value);
    setEdits((current) => ({ ...current, [item.id]: { ...current[item.id], [field]: value.trim() ? parsed : undefined } }));
  }

  const items = details?.bomItems ?? [];
  const visibleItems = items.filter((item) => bomTab === "wood" ? woodCategories.includes(item.costCategory)
    : bomTab === "chemistry" ? ["GLUE", "PAINT", "H3"].includes(item.costCategory) : ["PACKAGING", "ACCESSORY"].includes(item.costCategory));
  const productDimensions = items.find((item) => item.costCategory === "PRODUCT_DIMENSION");
  const areaSqm = details?.areaSqm ?? 0;
  const profileArea = productDimensions?.widthMm && productDimensions.lengthMm
    ? productDimensions.widthMm * productDimensions.lengthMm / 1_000_000 : null;
  const boardCount = productDimensions && profileArea
    ? Math.ceil((productDimensions.quantityPerSqm || (areaSqm / profileArea)) * areaSqm) : null;
  const finishedVolume = productDimensions?.thicknessMm
    ? areaSqm * productDimensions.thicknessMm / 1000 : null;
  const woodItems = items.filter((item) => woodCategories.includes(item.costCategory));
  const totalNetWood = woodItems.reduce((sum, item) => sum + (item.netVolumeM3 ?? 0) * areaSqm, 0);
  const totalRawWood = woodItems.reduce((sum, item) => {
    const editedYield = edits[item.id]?.yieldFactor ?? item.yieldFactor;
    return sum + (item.netVolumeM3 ?? 0) * editedYield * areaSqm;
  }, 0);
  const glueItems = items.filter((item) => item.costCategory === "GLUE");
  const totalGlueKg = glueItems.reduce((sum, item) => sum + (edits[item.id]?.glueNormKgM2 ?? item.glueNormKgM2 ?? 0) * areaSqm, 0);
  const paintItems = items.filter((item) => item.costCategory === "PAINT");
  const totalPaintArea = paintItems.reduce((sum, item) => sum + (edits[item.id]?.paintAreaM2 ?? item.paintAreaM2 ?? 0) * areaSqm, 0);
  const accessoryItems = items.filter((item) => ["PACKAGING", "ACCESSORY"].includes(item.costCategory));

  async function save() {
    if (saving) return;
    const changes = Object.entries(edits).filter(([, edit]) => Object.keys(edit).length > 0).map(([id, edit]) => ({ id, ...edit }));
    if (!changes.length) { setError("Nhập thông số cần cập nhật."); return; }
    if (!changeReason.trim()) { setError("Nhập lý do điều chỉnh BOM trước khi lưu."); return; }
    if (!await confirmAction("Lưu điều chỉnh BOM và tạo phiên bản RFQ mới?", {
      title: "Lưu BOM", confirmLabel: "Lưu phiên bản mới",
    })) return;
    const previous = details;
    setDetails((current) => current ? { ...current, bomItems: current.bomItems.map((item) => {
      const edit = edits[item.id];
      if (!edit) return item;
      const yieldFactor = edit.yieldFactor ?? item.yieldFactor;
      return { ...item, yieldFactor, glueNormKgM2: edit.glueNormKgM2 ?? item.glueNormKgM2,
        paintAreaM2: edit.paintAreaM2 ?? item.paintAreaM2,
        grossVolumeM3: woodCategories.includes(item.costCategory) ? (item.netVolumeM3 ?? 0) * yieldFactor : item.grossVolumeM3 };
    }) } : current);
    setSaving(true);
    setError("");
    try {
      const requestKey = mutationKeyRef.current ?? (mutationKeyRef.current = createIdempotencyKey());
      const response = await fetch(`/api/v1/quotations/${quotationId}/bom/recalculate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}`, "x-idempotency-key": requestKey },
        body: JSON.stringify({ changes, reason: changeReason.trim() }),
      });
      const body = await response.json();
      if (response.ok) mutationKeyRef.current = null;
      if (!response.ok) throw new Error(body.error ?? "Không tính lại được BOM");
      setEdits({});
      setChangeReason("");
      await load();
      notifyRfqUpdated();
      notifyActionComplete("Đã lưu BOM và tạo phiên bản RFQ mới.");
    } catch (cause) {
      if (previous) setDetails(previous);
      setError(friendlyErrorMessage(cause, "Không tính lại được BOM"));
    } finally {
      setSaving(false);
    }
  }

  const canEdit = role === "TECH_MANAGER" && details?.detailedBomAvailable === true;
  const profile = productDimensions
    ? [productDimensions.thicknessMm, productDimensions.widthMm, productDimensions.lengthMm].map(formatDimensionMm).join(" × ")
    : "Chưa có bản lưu quy cách";

  return <RfqDetailShell
    label="Chi tiết BOM kỹ thuật"
    title={`${details?.rfqCode ?? "RFQ"} · BOM`}
    subtitle={`${details?.customerName ?? "Đang tải hồ sơ"} · ${categoryLabels[details?.productCategory ?? ""] ?? details?.productCategory ?? "Kỹ thuật"}`}
    version={details?.quoteVersion}
    status={details?.approvalStatus}
    sla={details?.slaStatus}
    masterVersions={details?.masterVersions}
    availableTabs={details?.detailedBomAvailable ? undefined : ["overview", "history"]}
    activeTab={tab}
    onTabChange={setTab}
    onClose={onClose}
    footer={canEdit && details?.bomItems.length ? <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-3"><span className="shrink-0 text-sm text-slate-600">{Object.keys(edits).length} thay đổi</span><input aria-label="Lý do điều chỉnh BOM" value={changeReason} onChange={(event) => setChangeReason(event.target.value)} placeholder="Lý do điều chỉnh (bắt buộc)" className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm" /></div>
      <button disabled={saving || !Object.keys(edits).length || !changeReason.trim()} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><ActionIcon name="save"/>{saving ? "Đang lưu…" : "Lưu BOM"}</button>
    </div> : undefined}
  >
    {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
    {!details ? <p className="text-sm text-slate-500">Đang tải dữ liệu…</p>
      : tab === "history" ? <RfqVersionHistoryPanel quotationId={quotationId} />
        : !details.detailedBomAvailable ? <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-5 text-sm font-medium text-amber-900">⚠️ Đang cập nhật BOM Kỹ thuật chi tiết</div>
        : tab === "overview" ? <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Kpi label="Diện tích" value={`${decimal.format(areaSqm)} m²`} />
            <Kpi label="Cấu trúc" value={details.specType.replaceAll("_", " ")} />
            <Kpi label="Mặt gỗ" value={details.woodFaceType} />
            <Kpi label="Gói VTP" value={details.subFramePackage || "Không dùng"} />
          </div>
          <section className="rounded-xl border border-blue-100 bg-blue-50/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="text-xs text-slate-500">Quy cách · Dày × Rộng × Dài</p><p className="text-lg font-semibold text-slate-900">{profile} {productDimensions ? "mm" : ""}</p></div>
              <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-blue-800">{items.length} dòng BOM đã lưu</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Metric label="m² / thanh" value={profileArea === null ? "—" : `${decimal.format(profileArea)} m²`} />
              <Metric label="Số thanh" value={boardCount === null ? "—" : boardCount.toLocaleString("vi-VN")} />
              <Metric label="Gỗ tinh" value={finishedVolume === null ? "—" : `${decimal.format(finishedVolume)} m³`} />
              <Metric label="Gỗ tinh · BOM" value={`${decimal.format(totalNetWood)} m³`} />
            </div>
          </section>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Kpi label="Tổng m³ phôi thô" value={`${decimal.format(totalRawWood)} m³`} />
            <Kpi label="Keo · tổng lượng" value={glueItems.length ? `${decimal.format(totalGlueKg)} kg` : "Chưa có dữ liệu"} detail={glueItems.map((item) => item.glueType ?? item.componentName).join(" · ")} />
            <Kpi label="Sơn · diện tích phủ" value={paintItems.length ? `${decimal.format(totalPaintArea)} m²` : "Chưa có dữ liệu"} detail={paintItems.map((item) => item.paintType ?? item.componentName).join(" · ")} />
            <Kpi label="Phụ kiện / đóng gói" value={accessoryItems.length ? `${accessoryItems.length} dòng` : "Chưa có dữ liệu"} detail={accessoryItems.map((item) => item.componentName).join(" · ")} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {woodItems.map((item) => <span key={item.id} title={`${item.componentName}: ${formatCompactNumber(item.yieldFactor, 2)} m³ phôi thô / m³ gỗ tinh`} className="rounded-full border bg-white px-2.5 py-1">Hệ số phôi {item.componentName}: {formatCompactNumber(item.yieldFactor, 2)}</span>)}
            {details.bomItems.length === 0 && <span className="rounded-lg border border-dashed px-3 py-2">RFQ này chưa có bản lưu BOM.</span>}
          </div>
        </div>
        : <div className="space-y-3">
          <div role="tablist" aria-label="Nhóm BOM" className="flex flex-nowrap gap-2 overflow-x-auto whitespace-nowrap">
            {([["wood", "Gỗ"], ["chemistry", "Keo & sơn"], ["accessories", "Phụ kiện"]] as const).map(([id, label]) => <button key={id} role="tab" aria-selected={bomTab === id} onClick={() => setBomTab(id)} className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium ${bomTab === id ? "bg-tdh-700 text-white" : "border text-slate-700"}`}>{label}</button>)}
          </div>
          <div className="max-h-[58vh] overflow-auto rounded-xl border">
            <table className="w-full min-w-[850px] text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] text-slate-600"><tr>{[["Thành phần", "📦"], ["Quy cách mm", "📐"], ["Định mức / m²", "⚖️"], ["m³ tinh / đơn", "🪵"], ["Hệ số phôi", "↕"], ["m³ thô / đơn", "🪓"], ["Keo / sơn", "🧪"], ["Xử lý", "♨️"]].map(([label, icon]) => <th key={label} className="whitespace-nowrap px-2 py-2"><ResponsiveColumnHeading label={label} icon={icon}/></th>)}</tr></thead>
              <tbody>{visibleItems.map((item) => {
                const edit = edits[item.id] ?? {};
                const isWood = woodCategories.includes(item.costCategory);
                const yieldFactor = edit.yieldFactor ?? item.yieldFactor;
                const net = item.netVolumeM3 ?? 0;
                const gross = net * yieldFactor;
                const glueNorm = edit.glueNormKgM2 ?? item.glueNormKgM2;
                const paintArea = edit.paintAreaM2 ?? item.paintAreaM2;
                return <tr key={item.id} className="border-t align-top hover:bg-slate-50">
                  <td className="px-2 py-2"><strong>{item.componentName}</strong><div className="font-mono text-[10px] text-slate-500">{item.componentCode ?? item.costCategory}</div></td>
                  <td className="whitespace-nowrap px-2 py-2">{[item.thicknessMm, item.widthMm, item.lengthMm].map(formatDimensionMm).join(" × ")}</td>
                  <td className="px-2 py-2">{decimal.format(item.quantityPerSqm)}</td>
                  <td className="whitespace-nowrap px-2 py-2">{isWood && item.netVolumeM3 !== null ? `${decimal.format(net * areaSqm)} m³` : "—"}</td>
                  <td className="px-2 py-2">{isWood && canEdit ? <input aria-label={`${item.componentName}: Hệ số phôi`} type="number" min="0" step="0.01" value={yieldFactor} onChange={(event) => setEdit(item, "yieldFactor", event.target.value)} className="w-16 rounded border px-1.5 py-1" /> : isWood ? formatCompactNumber(yieldFactor, 2) : "—"}</td>
                  <td className="whitespace-nowrap px-2 py-2">{isWood ? `${decimal.format(gross * areaSqm)} m³` : "—"}</td>
                  <td className="px-2 py-2">{item.glueType ? <>{item.glueType}{canEdit ? <input aria-label={`${item.componentName}: định mức keo kg/m²`} type="number" min="0" step="0.01" value={glueNorm ?? ""} onChange={(event) => setEdit(item, "glueNormKgM2", event.target.value)} className="mt-1 block w-20 rounded border px-1.5 py-1" /> : <span className="block">{glueNorm ?? "—"} kg/m² · {decimal.format((glueNorm ?? 0) * areaSqm)} kg</span>}</> : item.paintType ? <>{item.paintType}{canEdit ? <input aria-label={`${item.componentName}: diện tích sơn/m²`} type="number" min="0" step="0.01" value={paintArea ?? ""} onChange={(event) => setEdit(item, "paintAreaM2", event.target.value)} className="mt-1 block w-20 rounded border px-1.5 py-1" /> : <span className="block">{paintArea ?? "—"} m²/m²</span>}</> : "—"}</td>
                  <td className="px-2 py-2">{item.chemicalTreatment ?? "—"}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          {!visibleItems.length && <p className="rounded-lg border border-dashed p-4 text-center text-sm text-slate-500">Không có thành phần đã lưu trong nhóm này.</p>}
          <p className="text-[11px] text-slate-500" title="Gỗ thô = gỗ tinh × hệ số phôi. Keo tổng = định mức × diện tích RFQ. Sơn tổng = diện tích phủ trên m² × diện tích RFQ.">Công thức: gỗ thô = gỗ tinh × hệ số phôi · keo / sơn = định mức × diện tích RFQ</p>
        </div>}
  </RfqDetailShell>;
}

function Kpi({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <article title={detail || label} className="min-w-0 rounded-lg border bg-slate-50 px-3 py-2.5">
    <p className="truncate text-[11px] text-slate-500">{label}</p>
    <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">{value}</p>
    {detail && <p className="mt-0.5 truncate text-[10px] text-slate-500">{detail}</p>}
  </article>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border border-white/80 bg-white px-2.5 py-2">
    <p className="text-[10px] text-slate-500">{label}</p><p className="text-sm font-semibold text-slate-900">{value}</p>
  </div>;
}
