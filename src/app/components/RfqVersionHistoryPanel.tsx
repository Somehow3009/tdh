"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { useCallback, useEffect, useState } from "react";
import { formatIctDateTime } from "../lib/dateTime";
import { useLiveRefresh } from "../lib/liveRefresh";
import { roundPercent } from "../../server/services/mathUtils";
import { formatBusinessMultiplier, getMultiplierNote } from "../lib/salesMultiplier";

type HistoryEntry = { id: string; version: string; snapshotJson: string; changeNote: string | null; createdAt: string; changedBy: { fullName: string; username: string } };

function flatten(value: unknown, prefix = "", result: Record<string, string> = {}): Record<string, string> {
  if (Array.isArray(value)) { value.forEach((item, index) => flatten(item, `${prefix}[${index}]`, result)); return result; }
  if (value && typeof value === "object") { Object.entries(value as Record<string, unknown>).forEach(([key, nested]) => flatten(nested, prefix ? `${prefix}.${key}` : key, result)); return result; }
  if (prefix) result[prefix] = value === null || value === undefined ? "—" : String(value);
  return result;
}

function readable(key: string): string {
  const labels: Record<string, string> = {
    "quotation.customerName": "Khách hàng", "quotation.productCategory": "Dòng sản phẩm",
    "quotation.specType": "Cấu trúc", "quotation.woodFaceType": "Loại gỗ",
    "quotation.areaSqm": "Hệ số kinh doanh toàn đơn",
    "quotation.calculatedFactoryCost": "Giá vốn xưởng", "quotation.proposedPriceVnd": "Giá chào",
    "quotation.approvalStatus": "Trạng thái duyệt", "quotation.quoteVersion": "Phiên bản",
    "costBreakdown.totalFactoryCostVnd": "Tổng giá vốn xưởng", "costBreakdown.proposedPriceVnd": "Giá chào",
  };
  if (labels[key]) return labels[key];
  const leaf = key.split(".").pop() ?? key;
  if (/yieldFactor/i.test(leaf)) return `Hệ số phôi · ${leaf.match(/\[(\d+)\]/)?.[1] ?? "BOM"}`;
  if (/grossMarginPercent/i.test(leaf)) return "Biên lợi nhuận gộp";
  return key.replace(/^quotation\./, "").replaceAll(".", " · ").replaceAll(/([A-Z])/g, " $1").replaceAll("_", " ").trim();
}

function displayValue(key: string, value: string): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return value.replaceAll("_", " ");
  if (/areaSqm/i.test(key)) return `${number.toLocaleString("vi-VN")} m²`;
  if (/salesMultiplier/i.test(key)) return `${formatBusinessMultiplier(number)} · ${getMultiplierNote(number).label}`;
  if (/Percent/i.test(key)) return `${roundPercent(number > 1 ? number : number * 100).toFixed(2)}%`;
  if (/(?:Price|Cost)Vnd$/i.test(key)) return `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(number)} ₫`;
  return value;
}

export default function RfqVersionHistoryPanel({ quotationId }: { quotationId: string }) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const response = await fetch(`/api/v1/quotations/${quotationId}/versions`, { headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Không tải được lịch sử phiên bản");
    setEntries(body.versions ?? []); setError("");
  }, [quotationId]);
  useEffect(() => { void refresh().catch((cause: unknown) => setError(friendlyErrorMessage(cause, "Không tải được lịch sử phiên bản"))); }, [refresh]);
  useLiveRefresh(() => refresh().catch((cause: unknown) => setError(friendlyErrorMessage(cause, "Không tải được lịch sử phiên bản"))));
  const parsed = entries.map((entry) => ({ ...entry, snapshot: (() => { try { return flatten(JSON.parse(entry.snapshotJson)); } catch { return {}; } })() }));
  return <section className="rounded-xl border bg-white"><header className="border-b px-4 py-3"><h3 className="font-semibold">Lịch sử phiên bản và thay đổi</h3><p className="text-xs text-slate-500">Bản lưu được giữ nguyên tại mỗi lần cập nhật</p></header>{error ? <p role="alert" className="p-4 text-sm text-rose-700">{error}</p> : !parsed.length ? <p className="p-4 text-sm text-slate-500">Chưa có lịch sử phiên bản cho báo giá này.</p> : <ol className="divide-y">{parsed.map((entry, index) => {
    const newer = parsed[index - 1]; const keys = new Set([...Object.keys(entry.snapshot), ...Object.keys(newer?.snapshot ?? {})]);
    const preferred = ["quotation.customerName", "quotation.productCategory", "quotation.specType", "quotation.woodFaceType", "quotation.areaSqm", "quotation.salesMultiplier", "quotation.calculatedFactoryCost", "quotation.proposedPriceVnd", "costBreakdown.totalFactoryCostVnd", "costBreakdown.proposedPriceVnd"];
    const changes = newer ? [...new Set([...preferred, ...keys])].filter((key) => entry.snapshot[key] !== newer.snapshot[key]).slice(0, 12) : [];
    return <li key={entry.id} className="p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{entry.version}</span><span className="ml-2 text-sm font-medium">{entry.changedBy.fullName} <span className="text-xs text-slate-500">({entry.changedBy.username})</span></span></div><time className="text-xs text-slate-500">{formatIctDateTime(entry.createdAt)}</time></div>{entry.changeNote && <p className="mt-2 text-xs text-slate-600">{entry.changeNote}</p>}{newer && <div className="mt-3 space-y-1.5">{changes.length ? changes.map((key) => <div key={key} className="grid gap-1 rounded-lg bg-slate-50 p-2 text-xs sm:grid-cols-[170px_1fr]"><span className="font-medium text-slate-600">{readable(key)}</span><span><span className="text-rose-700">{displayValue(key, entry.snapshot[key] ?? "—")}</span><span className="px-2 text-slate-400">→</span><span className="text-emerald-700">{displayValue(key, newer.snapshot[key] ?? "—")}</span></span></div>) : <p className="text-xs text-slate-500">Chưa có thay đổi dữ liệu để so sánh.</p>}</div>}</li>;
  })}</ol>}</section>;
}
