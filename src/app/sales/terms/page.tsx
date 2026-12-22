"use client";

import { type FormEvent, useEffect, useState } from "react";
import ActionIcon from "../../components/ActionIcon";
import RoleGate from "../../components/RoleGate";
import { confirmAction, notifyActionComplete } from "../../lib/actionFeedback";
import { createIdempotencyKey } from "../../lib/idempotency";

type SalesTerms = {
  transportTerms: string;
  progressTerms: string;
  paymentTerms: string;
  deposit1Percent: number | null;
  deposit2Percent: number | null;
  deposit3Percent: number | null;
  quoteValidityDays: number;
  advanceGuaranteeTerms: string;
  otherTerms: string[];
  paymentTermsEnabled: boolean;
};

type TermsPreset = { id: string; name: string; terms: SalesTerms; isPreferred?: boolean };
type PresetPayload = { systemDefault: TermsPreset; personalPresets: TermsPreset[]; preferredPresetId: string | null };

function getToken() {
  return sessionStorage.getItem("tdh_access_token") ?? "";
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { Authorization: `Bearer ${getToken()}`, ...(init?.headers ?? {}) },
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? "Không thể hoàn tất thao tác.");
  return payload as T;
}

function SalesTermsManager() {
  const [apiToken, setApiToken] = useState("");
  const [data, setData] = useState<PresetPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [deposit1Percent, setDeposit1Percent] = useState(50);

  useEffect(() => setApiToken(getToken()), []);

  async function loadPresets() {
    setLoading(true);
    setError("");
    try {
      setData(await requestJson<PresetPayload>("/api/v1/quotations/terms-presets"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không tải được danh sách điều khoản.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (apiToken) void loadPresets();
  }, [apiToken]);

  function startCreate() {
    setEditingId(null);
    setEditorOpen(true);
    setPresetName("");
    setDeposit1Percent(50);
    setError("");
  }

  function startEdit(preset: TermsPreset) {
    setEditingId(preset.id);
    setEditorOpen(true);
    setPresetName(preset.name);
    setDeposit1Percent(preset.terms.deposit1Percent ?? 50);
    setError("");
  }

  async function savePreset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = presetName.trim();
    if (!name || !Number.isFinite(deposit1Percent) || deposit1Percent < 0 || deposit1Percent > 100) return;
    setBusy(true);
    setError("");
    try {
      const path = editingId
        ? `/api/v1/quotations/terms-presets/${encodeURIComponent(editingId)}`
        : "/api/v1/quotations/terms-presets";
      await requestJson(path, {
        method: editingId ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          ...(editingId ? {} : { "x-idempotency-key": createIdempotencyKey() }),
        },
        body: JSON.stringify({
          name,
          terms: {
            ...data?.systemDefault.terms,
            deposit1Percent,
            deposit2Percent: 100 - deposit1Percent,
            deposit3Percent: null,
            paymentTermsEnabled: true,
          },
        }),
      });
      setEditorOpen(false);
      setEditingId(null);
      await loadPresets();
      notifyActionComplete(editingId ? "Đã cập nhật mẫu tỷ lệ thanh toán." : "Đã lưu mẫu tỷ lệ thanh toán.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không lưu được mẫu tỷ lệ thanh toán.");
    } finally {
      setBusy(false);
    }
  }

  async function makePreferred(preset: TermsPreset) {
    setBusy(true);
    setError("");
    try {
      await requestJson(`/api/v1/quotations/terms-presets/${encodeURIComponent(preset.id)}/prefer`, { method: "POST" });
      await loadPresets();
      notifyActionComplete(`“${preset.name}” sẽ được chọn mặc định trên e-form.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không đặt được mẫu ưu tiên.");
    } finally {
      setBusy(false);
    }
  }

  async function deletePreset(preset: TermsPreset) {
    if (!await confirmAction(`Xóa mẫu “${preset.name}”? Báo giá đã lưu vẫn giữ nguyên điều khoản tại thời điểm lập.`, {
      title: "Xóa mẫu tỷ lệ thanh toán?", confirmLabel: "Xóa mẫu", danger: true,
    })) return;
    setBusy(true);
    setError("");
    try {
      await requestJson(`/api/v1/quotations/terms-presets/${encodeURIComponent(preset.id)}`, { method: "DELETE" });
      await loadPresets();
      if (editingId === preset.id) {
        setEditingId(null);
        setEditorOpen(false);
      }
      notifyActionComplete("Đã xóa mẫu tỷ lệ thanh toán.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không xóa được mẫu tỷ lệ thanh toán.");
    } finally {
      setBusy(false);
    }
  }

  const personalPresets = data?.personalPresets ?? [];
  const companyTerms = data?.systemDefault.terms;

  return <main className="space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-orange-700">Không gian Kinh doanh</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950">Điều khoản thương mại</h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">
          Mẫu công ty được cố định theo file BẢNG BÁO GIÁ. Tại đây chỉ tạo và lưu mẫu tỷ lệ tạm ứng / thanh toán; điều khoản số 3 có thể bật hoặc bỏ riêng trên từng báo giá.
        </p>
      </div>
      <button type="button" onClick={startCreate} disabled={busy || loading}
        className="inline-flex items-center gap-2 rounded-xl bg-orange-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-800 disabled:opacity-50">
        <ActionIcon name="plus" className="h-4 w-4"/>Tạo mẫu tỷ lệ thanh toán
      </button>
    </header>

    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

    {companyTerms && <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-slate-950">Điều khoản chuẩn Công ty</h2>
          <p className="mt-1 text-sm text-slate-600">Bốn điều khoản cố định; điều khoản 3 mặc định là tạm ứng 50% / phần còn lại trước khi giao hàng.</p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">Chỉ điều khoản 3 tùy chọn trên báo giá</span>
      </div>
      <ol className="mt-4 list-inside list-decimal space-y-2 border-t border-slate-100 pt-4 text-sm text-slate-800">
        <li>{companyTerms.transportTerms}</li>
        <li>{companyTerms.otherTerms[0]}</li>
        <li>Điều kiện thanh toán: tạm ứng {companyTerms.deposit1Percent ?? 50}% giá trị hợp đồng (không bao gồm thuế GTGT) ngay sau khi ký hợp đồng; thanh toán phần giá trị còn lại trước khi giao hàng.</li>
        <li>{companyTerms.advanceGuaranteeTerms}</li>
        <li>{companyTerms.progressTerms}</li>
      </ol>
      <p className="mt-3 text-xs text-slate-500">Hiệu lực báo giá 30 ngày hiển thị ở phần đầu file xuất.</p>
    </section>}

    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div><h2 className="text-lg font-semibold text-slate-950">Mẫu tỷ lệ cá nhân</h2>
          <p className="mt-1 text-sm text-slate-600">Mẫu ưu tiên được nạp sẵn trên e-form; bạn vẫn có thể đổi tỷ lệ cho từng báo giá.</p></div>
        <span className="text-sm tabular-nums text-slate-500">{personalPresets.length} mẫu</span>
      </div>
      {loading ? <p role="status" className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Đang tải mẫu…</p>
        : personalPresets.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">Chưa có mẫu cá nhân. Tạo một tỷ lệ để dùng lại trên các báo giá tiếp theo.</p>
          : <div className="grid gap-3 xl:grid-cols-2">{personalPresets.map((preset) => <article key={preset.id} className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold text-slate-950">{preset.name}</h3>
                {preset.isPreferred && <span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-800">Mẫu ưu tiên</span>}</div>
                <p className="mt-2 text-sm text-slate-700">Tạm ứng {preset.terms.deposit1Percent ?? 50}% · còn lại {100 - (preset.terms.deposit1Percent ?? 50)}% trước khi giao hàng</p>
                <p className="mt-1 text-xs text-slate-500">{(preset.terms.deposit1Percent ?? 50) < 40
                  ? "Cần Sales Manager duyệt và nêu lý do trên từng báo giá."
                  : "Không cần Sales Manager duyệt riêng do tỷ lệ tạm ứng."}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {!preset.isPreferred && <button type="button" disabled={busy} onClick={() => void makePreferred(preset)}
                  className="rounded-lg border border-orange-200 px-3 py-2 text-xs font-semibold text-orange-800 hover:bg-orange-50 disabled:opacity-50">Đặt làm ưu tiên</button>}
                <button type="button" disabled={busy} onClick={() => startEdit(preset)} aria-label={`Sửa mẫu ${preset.name}`}
                  className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"><ActionIcon name="edit" className="h-4 w-4"/></button>
                <button type="button" disabled={busy} onClick={() => void deletePreset(preset)} aria-label={`Xóa mẫu ${preset.name}`}
                  className="grid h-9 w-9 place-items-center rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50"><ActionIcon name="trash" className="h-4 w-4"/></button>
              </div>
            </div>
          </article>)}</div>}
    </section>

    {editorOpen && <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-semibold text-slate-950">{editingId ? "Chỉnh sửa mẫu tỷ lệ" : "Tạo mẫu tỷ lệ"}</h2>
          <p className="mt-1 text-sm text-slate-600">Mẫu gồm hai đợt: tạm ứng khi ký và thanh toán phần còn lại trước khi giao hàng.</p></div>
        <button type="button" onClick={() => { setEditingId(null); setEditorOpen(false); setError(""); }}
          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Đóng biểu mẫu"><ActionIcon name="close"/></button>
      </div>
      <form onSubmit={(event) => void savePreset(event)} className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium sm:col-span-2">Tên mẫu<sup className="ml-1 text-rose-600">*</sup>
          <input required maxLength={100} value={presetName} onChange={(event) => setPresetName(event.target.value)}
            placeholder="Ví dụ: Tạm ứng 60%" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"/>
        </label>
        <label className="text-sm font-medium">Tạm ứng khi ký hợp đồng (%)
          <input required type="number" min="0" max="100" step="0.1" value={deposit1Percent}
            onChange={(event) => setDeposit1Percent(Number(event.target.value))}
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"/>
        </label>
        <div className="rounded-lg bg-slate-50 p-3 text-sm">
          <p className="text-xs font-medium text-slate-500">Thanh toán phần còn lại trước khi giao hàng</p>
          <p className="mt-1 font-semibold">{100 - deposit1Percent}%</p>
        </div>
        <p className={`rounded-lg p-3 text-sm sm:col-span-2 ${deposit1Percent < 40 ? "bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-700"}`}>
          {deposit1Percent < 40
            ? "Tỷ lệ dưới 40% cần Sales Manager phê duyệt; Sales phải nhập lý do trong từng báo giá."
            : "Tỷ lệ từ 40% không cần Sales Manager duyệt riêng do điều khoản thanh toán."}
        </p>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" disabled={busy} onClick={() => { setEditingId(null); setEditorOpen(false); setError(""); }}
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700">Hủy</button>
          <button type="submit" disabled={busy || !presetName.trim() || !Number.isFinite(deposit1Percent) || deposit1Percent < 0 || deposit1Percent > 100}
            className="inline-flex items-center gap-2 rounded-lg bg-orange-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-800 disabled:opacity-50">
            <ActionIcon name="save" className="h-4 w-4"/>{busy ? "Đang lưu…" : "Lưu mẫu"}
          </button>
        </div>
      </form>
    </section>}
  </main>;
}

export default function SalesTermsPage() {
  return <RoleGate allowed={["SALES_STAFF", "SALES_MANAGER"]}><SalesTermsManager/></RoleGate>;
}
