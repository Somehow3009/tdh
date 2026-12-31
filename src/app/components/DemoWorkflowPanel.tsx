"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  calculateDemoQuotationTotals,
  demoStageLabel,
  nextDemoApprover,
  type DemoApprovalStage,
  type DemoQuotation,
} from "../lib/demoQuotationWorkflow";
import {
  DEMO_QUOTATIONS_UPDATED_EVENT,
  readDemoQuotations,
  updateDemoQuotation,
} from "../lib/demoQuotationStorage";
import { readSessionUser } from "../lib/authSession";

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });
const roleLabels: Record<string, string> = {
  SALES_STAFF: "Nhân viên kinh doanh",
  SALES_TEAM_LEAD: "Trưởng nhóm kinh doanh",
  SALES_DIRECTOR: "Giám đốc Điều hành và Kinh doanh",
  EXECUTIVE: "Tổng Giám đốc",
};

function actorRoleLabel(role: string): string {
  return roleLabels[role] ?? role;
}

function currentApprovalStage(role: string): DemoApprovalStage | null {
  if (role === "SALES_TEAM_LEAD") return "TEAM_LEAD";
  if (role === "SALES_DIRECTOR") return "DIRECTOR";
  if (role === "EXECUTIVE") return "EXECUTIVE";
  return null;
}

function appendHistory(quotation: DemoQuotation, actorName: string, actorRole: string, action: string, note?: string): DemoQuotation {
  return {
    ...quotation,
    updatedAt: new Date().toISOString(),
    history: [...quotation.history, {
      action,
      actorName,
      actorRole: actorRoleLabel(actorRole),
      at: new Date().toISOString(),
      ...(note ? { note } : {}),
    }],
  };
}

export default function DemoWorkflowPanel({ role }: { role: string }) {
  const [quotations, setQuotations] = useState<DemoQuotation[]>([]);
  const [actor, setActor] = useState<{ id: string; fullName: string } | null>(null);
  const [returnReasons, setReturnReasons] = useState<Record<string, string>>({});
  const [resubmitNotes, setResubmitNotes] = useState<Record<string, string>>({});
  const [factorDrafts, setFactorDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  const reload = useCallback(() => {
    try {
      setQuotations(readDemoQuotations());
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không đọc được dữ liệu báo giá demo.");
    }
  }, []);

  useEffect(() => {
    const user = readSessionUser();
    setActor(user ? { id: user.id, fullName: user.fullName } : null);
    reload();
    window.addEventListener(DEMO_QUOTATIONS_UPDATED_EVENT, reload);
    window.addEventListener("storage", reload);
    return () => {
      window.removeEventListener(DEMO_QUOTATIONS_UPDATED_EVENT, reload);
      window.removeEventListener("storage", reload);
    };
  }, [reload]);

  const visibleQuotations = useMemo(() => {
    if (role === "SALES_STAFF") return quotations.filter((quotation) => quotation.createdByUserId === actor?.id);
    if (role === "SALES_TEAM_LEAD") return quotations.filter((quotation) =>
      quotation.currentStage === "TEAM_LEAD"
      || (quotation.createdByUserId === actor?.id && quotation.createdByRole === "SALES_TEAM_LEAD"));
    if (role === "SALES_DIRECTOR" || role === "EXECUTIVE") return quotations;
    return [];
  }, [actor?.id, quotations, role]);

  function applyUpdate(id: string, update: (quotation: DemoQuotation) => DemoQuotation) {
    try {
      setQuotations(updateDemoQuotation(id, update));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không cập nhật được báo giá demo.");
    }
  }

  function changeLineMultiplier(quotation: DemoQuotation, itemId: string, value: string) {
    const multiplier = Number(value);
    if (!Number.isFinite(multiplier) || multiplier <= 0) return;
    applyUpdate(quotation.id, (current) => {
      if (current.currentStage !== "DIRECTOR") throw new Error("Báo giá demo không còn ở bước duyệt của Giám đốc.");
      return {
        ...current,
        updatedAt: new Date().toISOString(),
        directorAdjustmentChanged: current.directorAdjustmentChanged || multiplier !== current.items.find((item) => item.id === itemId)?.businessMultiplier,
        items: current.items.map((item) => item.id === itemId ? { ...item, businessMultiplier: multiplier } : item),
      };
    });
  }

  function changeOrderMultiplier(quotation: DemoQuotation, value: string) {
    const multiplier = Number(value);
    if (!Number.isFinite(multiplier) || multiplier <= 0) return;
    applyUpdate(quotation.id, (current) => {
      if (current.currentStage !== "DIRECTOR") throw new Error("Báo giá demo không còn ở bước duyệt của Giám đốc.");
      return {
        ...current,
        updatedAt: new Date().toISOString(),
        directorAdjustmentChanged: current.directorAdjustmentChanged || multiplier !== current.orderMultiplier,
        orderMultiplier: multiplier,
      };
    });
  }

  function changeAdjustmentReason(quotation: DemoQuotation, reason: string) {
    applyUpdate(quotation.id, (current) => {
      if (current.currentStage !== "DIRECTOR") throw new Error("Báo giá demo không còn ở bước duyệt của Giám đốc.");
      return { ...current, updatedAt: new Date().toISOString(), directorAdjustmentReason: reason };
    });
  }

  function updateReturnedQuotation(quotation: DemoQuotation, update: (current: DemoQuotation) => DemoQuotation) {
    applyUpdate(quotation.id, (current) => {
      if (current.currentStage !== "RETURNED" || current.createdByUserId !== actor?.id
        || current.createdByRole !== role) {
        throw new Error("Chỉ người tạo mới có thể sửa báo giá demo đã được trả lại.");
      }
      return { ...update(current), updatedAt: new Date().toISOString() };
    });
  }

  function changeReturnedQuantity(quotation: DemoQuotation, itemId: string, value: string) {
    const quantity = Number(value);
    if (!Number.isFinite(quantity) || quantity <= 0) return;
    updateReturnedQuotation(quotation, (current) => ({
      ...current,
      items: current.items.map((item) => item.id === itemId ? { ...item, quantity } : item),
    }));
  }

  function changeReturnedLineMultiplier(quotation: DemoQuotation, itemId: string, value: string) {
    const multiplier = Number(value);
    if (!Number.isFinite(multiplier) || multiplier <= 0) return;
    updateReturnedQuotation(quotation, (current) => ({
      ...current,
      items: current.items.map((item) => item.id === itemId ? { ...item, businessMultiplier: multiplier } : item),
    }));
  }

  function changeReturnedOrderMultiplier(quotation: DemoQuotation, value: string) {
    const multiplier = Number(value);
    if (!Number.isFinite(multiplier) || multiplier <= 0) return;
    updateReturnedQuotation(quotation, (current) => ({ ...current, orderMultiplier: multiplier }));
  }

  function changeReturnedDiscountReason(quotation: DemoQuotation, reason: string) {
    updateReturnedQuotation(quotation, (current) => ({ ...current, discountReason: reason }));
  }

  function decide(quotation: DemoQuotation, decision: "APPROVE" | "RETURN" | "REJECT") {
    const reason = returnReasons[quotation.id]?.trim() ?? "";
    if (decision === "APPROVE" && role === "SALES_DIRECTOR"
      && quotation.directorAdjustmentChanged && !quotation.directorAdjustmentReason?.trim()) {
      setError("Nhập lý do cho hệ số điều chỉnh trước khi phê duyệt.");
      return;
    }
    if (decision !== "APPROVE" && !reason) {
      setError("Nhập lý do trước khi trả lại hoặc từ chối báo giá demo.");
      return;
    }
    if (!actor) {
      setError("Không đọc được người dùng hiện tại để ghi lịch sử duyệt demo.");
      return;
    }
    applyUpdate(quotation.id, (current) => {
      const currentStage = current.currentStage;
      if (currentStage !== currentApprovalStage(role)) {
        throw new Error("Báo giá demo đã được xử lý hoặc không còn thuộc bước duyệt của tài khoản này.");
      }
      if (decision === "RETURN") {
        return {
          ...appendHistory(current, actor.fullName, role, "Trả lại Sales để cập nhật", reason),
          currentStage: "RETURNED",
          returnedFromStage: currentStage === "TEAM_LEAD" || currentStage === "DIRECTOR" || currentStage === "EXECUTIVE"
            ? currentStage : undefined,
          returnReason: reason,
        };
      }
      if (decision === "REJECT") {
        return {
          ...appendHistory(current, actor.fullName, role, "Từ chối báo giá", reason),
          currentStage: "REJECTED",
          returnReason: reason,
        };
      }

      const nextStage = currentStage === "TEAM_LEAD"
        ? nextDemoApprover(current)
        : currentStage === "DIRECTOR"
          ? calculateDemoQuotationTotals(current).requiresExecutive ? "EXECUTIVE" : "APPROVED"
          : currentStage === "EXECUTIVE" ? "APPROVED" : currentStage;
      const approvalNote = role === "SALES_DIRECTOR" && current.directorAdjustmentChanged
        ? current.directorAdjustmentReason?.trim() : undefined;
      return {
        ...appendHistory(current, actor.fullName, role, nextStage === "APPROVED" ? "Phê duyệt hoàn tất" : "Phê duyệt chuyển cấp", approvalNote),
        currentStage: nextStage,
        returnedFromStage: undefined,
        returnReason: undefined,
      };
    });
    setReturnReasons((current) => ({ ...current, [quotation.id]: "" }));
  }

  function resubmit(quotation: DemoQuotation) {
    const note = resubmitNotes[quotation.id]?.trim() ?? "";
    if (!note) {
      setError("Mô tả ngắn nội dung đã cập nhật trước khi gửi lại.");
      return;
    }
    if ((quotation.items.some((item) => item.businessMultiplier !== 1) || quotation.orderMultiplier !== 1)
      && !quotation.discountReason.trim()) {
      setError("Nhập lý do điều chỉnh giá trước khi gửi lại báo giá demo.");
      return;
    }
    if (!actor) {
      setError("Không đọc được người dùng hiện tại để ghi lịch sử gửi lại.");
      return;
    }
    applyUpdate(quotation.id, (current) => {
      if (current.currentStage !== "RETURNED" || current.createdByUserId !== actor.id) {
        throw new Error("Báo giá demo không còn ở trạng thái có thể gửi lại bởi tài khoản này.");
      }
      const currentStage = current.createdByRole === "SALES_STAFF" ? "TEAM_LEAD" : nextDemoApprover(current);
      return {
        ...appendHistory(current, actor.fullName, role, "Sales gửi lại sau khi cập nhật", note),
        currentStage,
        returnedFromStage: undefined,
        returnReason: undefined,
      };
    });
    setResubmitNotes((current) => ({ ...current, [quotation.id]: "" }));
  }

  if (!["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR", "EXECUTIVE"].includes(role)) return null;

  return <section aria-label="Luồng báo giá demo" className="mb-6 rounded-2xl border border-violet-200 bg-white shadow-sm">
    <header className="border-b border-violet-100 bg-violet-50/70 px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">Luồng báo giá demo</h2>
            {/* <span className="rounded-full bg-violet-100 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-violet-800">Không ghi database</span> */}
          </div>
          {/* <p className="mt-1 text-sm text-slate-600">Giá minh họa, không phải giá bán. Báo giá và lịch sử chỉ lưu trong trình duyệt này.</p> */}
        </div>
        <span className="rounded-lg border border-violet-200 bg-white px-3 py-1.5 text-xs font-semibold text-violet-900">{actorRoleLabel(role)}</span>
      </div>
    </header>
    {error && <p role="alert" className="mx-4 mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 sm:mx-5">{error}</p>}
    <div className="divide-y divide-slate-100">
      {visibleQuotations.map((quotation) => {
        const totals = calculateDemoQuotationTotals(quotation);
        const activeStage = currentApprovalStage(role);
        const canAct = activeStage !== null && quotation.currentStage === activeStage;
        const isOwner = quotation.createdByUserId === actor?.id && role === quotation.createdByRole;
        const canResubmit = isOwner && quotation.currentStage === "RETURNED";
        return <article key={quotation.id} className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-sm font-bold text-slate-900">{quotation.rfqCode}</p>
              <p className="mt-1 text-sm font-semibold text-slate-800">{quotation.customerName}{quotation.projectName ? ` · ${quotation.projectName}` : ""}</p>
              <p className="mt-1 text-xs text-slate-500">Người tạo: {quotation.createdByName} · {actorRoleLabel(quotation.createdByRole)}</p>
              <p className="mt-1 text-xs text-slate-500">Thị trường đã chọn: {quotation.quotationCurrency ?? "VND"} · Giá minh họa luôn tính bằng VND.</p>
            </div>
            <div className="w-full text-left sm:w-auto sm:text-right">
              <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                quotation.currentStage === "APPROVED" ? "bg-emerald-100 text-emerald-800"
                  : quotation.currentStage === "REJECTED" ? "bg-rose-100 text-rose-800"
                    : quotation.currentStage === "RETURNED" ? "bg-amber-100 text-amber-900"
                      : "bg-sky-100 text-sky-900"}`}>{demoStageLabel(quotation.currentStage)}</span>
              <p className="mt-2 text-sm font-bold tabular-nums text-slate-900">{money.format(totals.grandTotalVnd)}</p>
              <p className="text-[11px] text-slate-500">Tổng demo gồm VAT</p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="bg-slate-50 text-slate-500"><tr>
                <th className="px-3 py-2">Hạng mục / cấu hình đã chọn</th><th className="px-3 py-2 text-right">Số lượng</th>
                <th className="px-3 py-2 text-right">Đơn giá demo</th><th className="px-3 py-2 text-right">Hệ số</th>
                <th className="px-3 py-2 text-right">Thành tiền demo</th>
              </tr></thead>
              <tbody>{quotation.items.map((item) => {
                const lineTotal = Math.round(item.baseUnitPriceVnd * item.quantity * item.businessMultiplier);
                return <tr key={item.id} className="border-t border-slate-100 align-top">
                  <td className="max-w-[360px] px-3 py-2">
                    <p className="font-semibold text-slate-800">{item.productName} · {item.productCode}</p>
                    <p className="mt-1 text-slate-600">{item.profileLabel} · {item.woodMaterial} · {item.finishLayer}</p>
                    <p className="mt-1 text-slate-500">{item.dimensions} · {item.finishingOption}</p>
                    {[item.treatments, item.surfaces, item.applications].filter((values) => values.length > 0)
                      .map((values, index) => <p key={`${item.id}-feature-${index}`} className="mt-1 text-slate-500">{values.join(" · ")}</p>)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{item.quantity.toLocaleString("vi-VN")} {item.quantityUnit}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money.format(item.baseUnitPriceVnd)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    {role === "SALES_DIRECTOR" && canAct
                      ? <input aria-label={`Hệ số duyệt ${item.productCode}`} type="number" min="0.001" step="0.001"
                          value={factorDrafts[`${quotation.id}:${item.id}`] ?? String(item.businessMultiplier)}
                          onChange={(event) => setFactorDrafts((current) => ({ ...current, [`${quotation.id}:${item.id}`]: event.target.value }))}
                          onBlur={(event) => {
                            changeLineMultiplier(quotation, item.id, event.target.value);
                            setFactorDrafts((current) => {
                              const next = { ...current };
                              delete next[`${quotation.id}:${item.id}`];
                              return next;
                            });
                          }}
                          className="w-24 rounded-md border border-slate-300 px-2 py-1 text-right"/>
                      : item.businessMultiplier.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{money.format(lineTotal)}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>

          <div className="grid gap-3 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <p><span className="text-xs text-slate-500">Hệ số toàn đơn</span><br/>
              {role === "SALES_DIRECTOR" && canAct
                ? <input aria-label="Hệ số duyệt toàn đơn" type="number" min="0.001" step="0.001"
                    value={factorDrafts[`${quotation.id}:order`] ?? String(quotation.orderMultiplier)}
                    onChange={(event) => setFactorDrafts((current) => ({ ...current, [`${quotation.id}:order`]: event.target.value }))}
                    onBlur={(event) => {
                      changeOrderMultiplier(quotation, event.target.value);
                      setFactorDrafts((current) => {
                        const next = { ...current };
                        delete next[`${quotation.id}:order`];
                        return next;
                      });
                    }}
                    className="mt-1 w-24 rounded-md border border-slate-300 px-2 py-1 text-right"/>
                : <strong>{quotation.orderMultiplier.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}</strong>}
            </p>
            <p><span className="text-xs text-slate-500">Trước VAT · gồm phụ phí</span><br/><strong>{money.format(totals.preVatTotalVnd)}</strong></p>
            <p><span className="text-xs text-slate-500">VAT ({Math.round(quotation.vatRate * 100)}%)</span><br/><strong>{money.format(totals.vatVnd)}</strong></p>
            <p><span className="text-xs text-slate-500">Tạm ứng / tất toán</span><br/><strong>{quotation.depositPercent}% / {100 - quotation.depositPercent}%</strong></p>
          </div>

          {role === "SALES_DIRECTOR" && canAct && quotation.directorAdjustmentChanged && <label className="block text-sm font-medium">Lý do điều chỉnh hệ số <span className="text-rose-600">*</span>
            <textarea value={quotation.directorAdjustmentReason ?? ""} onChange={(event) =>
              changeAdjustmentReason(quotation, event.target.value)}
              rows={2} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2"
              placeholder="Nêu lý do điều chỉnh hệ số kinh doanh"/>
          </label>}

          {quotation.currentStage === "RETURNED" && quotation.returnReason && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <p className="font-semibold">Yêu cầu cập nhật từ {quotation.returnedFromStage ? demoStageLabel(quotation.returnedFromStage) : "cấp duyệt"}</p>
            <p className="mt-1 whitespace-pre-wrap">{quotation.returnReason}</p>
          </div>}

          {canResubmit && <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
            <h3 className="text-sm font-semibold text-slate-800">Cập nhật báo giá demo</h3>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {quotation.items.map((item) => <fieldset key={`${quotation.id}-${item.id}`} className="rounded-lg border border-amber-200 bg-white p-3">
                <legend className="px-1 text-xs font-semibold">{item.productName}</legend>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs font-medium">Số lượng
                    <input type="number" min="0.01" step="0.01"
                      value={factorDrafts[`${quotation.id}:${item.id}:quantity`] ?? String(item.quantity)}
                      onChange={(event) => setFactorDrafts((current) => ({ ...current, [`${quotation.id}:${item.id}:quantity`]: event.target.value }))}
                      onBlur={(event) => {
                        changeReturnedQuantity(quotation, item.id, event.target.value);
                        setFactorDrafts((current) => {
                          const next = { ...current };
                          delete next[`${quotation.id}:${item.id}:quantity`];
                          return next;
                        });
                      }}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-right"/>
                  </label>
                  <label className="text-xs font-medium">Hệ số hạng mục
                    <input type="number" min="0.001" step="0.001"
                      value={factorDrafts[`${quotation.id}:${item.id}:return-multiplier`] ?? String(item.businessMultiplier)}
                      onChange={(event) => setFactorDrafts((current) => ({ ...current, [`${quotation.id}:${item.id}:return-multiplier`]: event.target.value }))}
                      onBlur={(event) => {
                        changeReturnedLineMultiplier(quotation, item.id, event.target.value);
                        setFactorDrafts((current) => {
                          const next = { ...current };
                          delete next[`${quotation.id}:${item.id}:return-multiplier`];
                          return next;
                        });
                      }}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-right"/>
                  </label>
                </div>
              </fieldset>)}
              <label className="text-xs font-medium">Hệ số toàn đơn
                <input type="number" min="0.001" step="0.001"
                  value={factorDrafts[`${quotation.id}:return-order`] ?? String(quotation.orderMultiplier)}
                  onChange={(event) => setFactorDrafts((current) => ({ ...current, [`${quotation.id}:return-order`]: event.target.value }))}
                  onBlur={(event) => {
                    changeReturnedOrderMultiplier(quotation, event.target.value);
                    setFactorDrafts((current) => {
                      const next = { ...current };
                      delete next[`${quotation.id}:return-order`];
                      return next;
                    });
                  }}
                  className="mt-1 w-full max-w-40 rounded-md border border-slate-300 px-2 py-1.5 text-right"/>
              </label>
            </div>
            {(quotation.items.some((item) => item.businessMultiplier !== 1) || quotation.orderMultiplier !== 1)
              && <label className="mt-3 block text-xs font-medium">Lý do điều chỉnh giá
                <textarea value={quotation.discountReason} onChange={(event) => changeReturnedDiscountReason(quotation, event.target.value)}
                  rows={2} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2"/>
              </label>}
            <label className="mt-3 block text-sm font-medium">Nội dung đã cập nhật
              <textarea value={resubmitNotes[quotation.id] ?? ""} onChange={(event) =>
                setResubmitNotes((current) => ({ ...current, [quotation.id]: event.target.value }))}
                rows={2} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                placeholder="Mô tả nội dung đã chỉnh sửa để gửi lại"/>
            </label>
            <button type="button" onClick={() => resubmit(quotation)}
              className="mt-2 rounded-lg bg-tdh-700 px-3 py-2 text-sm font-semibold text-white">Xác nhận cập nhật và gửi lại</button>
          </div>}

          {canAct && <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3">
            {role === "SALES_DIRECTOR" && <p className="mb-2 text-xs text-sky-900">Có thể điều chỉnh hệ số từng hạng mục hoặc toàn đơn. Nếu sau điều chỉnh chạm ngưỡng Executive, hồ sơ sẽ chuyển lên Tổng Giám đốc.</p>}
            <label className="block text-sm font-medium">Ghi chú khi trả lại hoặc từ chối
              <textarea value={returnReasons[quotation.id] ?? ""} onChange={(event) =>
                setReturnReasons((current) => ({ ...current, [quotation.id]: event.target.value }))}
                rows={2} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                placeholder="Nêu rõ yêu cầu cần xử lý"/>
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => decide(quotation, "APPROVE")}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">
                {quotation.currentStage === "TEAM_LEAD" ? "Duyệt và chuyển cấp" : "Phê duyệt"}
              </button>
              <button type="button" onClick={() => decide(quotation, "RETURN")}
                className="rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-900">Trả lại Sales</button>
              <button type="button" onClick={() => decide(quotation, "REJECT")}
                className="rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-semibold text-rose-800">Từ chối</button>
            </div>
            {quotation.currentStage === "TEAM_LEAD" && <p className="mt-2 text-xs text-slate-600">Sau bước Trưởng nhóm, điều kiện duyệt cấp 1: {totals.requiresExecutive ? "Tổng Giám đốc" : "Giám đốc Điều hành và Kinh doanh"}.</p>}
          </div>}

          <details className="rounded-lg border border-slate-200 px-3 py-2">
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">Lịch sử luồng demo ({quotation.history.length})</summary>
            <ol className="mt-2 space-y-2 border-l border-slate-200 pl-4">
              {quotation.history.map((event, index) => <li key={`${quotation.id}-${index}`} className="text-xs text-slate-600">
                <p className="font-semibold text-slate-800">{event.action} · {event.actorName} ({event.actorRole})</p>
                <p>{new Date(event.at).toLocaleString("vi-VN")}{event.note ? ` · ${event.note}` : ""}</p>
              </li>)}
            </ol>
          </details>
        </article>;
      })}
      {visibleQuotations.length === 0 && <p className="px-4 py-5 text-sm text-slate-500 sm:px-5">
        {role === "SALES_STAFF" ? "Chưa có báo giá demo của bạn. Tạo một báo giá mới để bắt đầu kiểm thử."
          : role === "SALES_TEAM_LEAD" ? "Chưa có báo giá demo chờ Trưởng nhóm."
            : "Chưa có báo giá demo trong trình duyệt này."}
      </p>}
    </div>
  </section>;
}
