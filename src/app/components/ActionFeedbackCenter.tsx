"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import ActionIcon from "./ActionIcon";
import { ACTION_DIALOG_EVENT, ACTION_FEEDBACK_EVENT, type ActionDialogRequest } from "../lib/actionFeedback";
import { useEscapeKey } from "../lib/useEscapeKey";

export default function ActionFeedbackCenter() {
  const [message, setMessage] = useState("");
  const [dialog, setDialog] = useState<ActionDialogRequest | null>(null);
  const [inputValue, setInputValue] = useState("");
  const toastTimer = useRef<number | null>(null);
  const dialogRef = useRef<ActionDialogRequest | null>(null);

  useEffect(() => {
    const onFeedback = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      if (!detail?.message) return;
      setMessage(detail.message);
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => setMessage(""), 4200);
    };
    const onDialog = (event: Event) => {
      const detail = (event as CustomEvent<ActionDialogRequest>).detail;
      if (!detail) return;
      dialogRef.current?.resolve(null);
      dialogRef.current = detail;
      setInputValue("");
      setDialog(detail);
    };
    window.addEventListener(ACTION_FEEDBACK_EVENT, onFeedback);
    window.addEventListener(ACTION_DIALOG_EVENT, onDialog);
    return () => {
      window.removeEventListener(ACTION_FEEDBACK_EVENT, onFeedback);
      window.removeEventListener(ACTION_DIALOG_EVENT, onDialog);
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    };
  }, []);

  function finishDialog(value: boolean | string | null) {
    const activeDialog = dialogRef.current;
    if (!activeDialog) return;
    dialogRef.current = null;
    activeDialog.resolve(value);
    setDialog(null);
    setInputValue("");
  }

  useEscapeKey(() => finishDialog(null), Boolean(dialog));

  function submitInput(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dialog?.kind !== "input") return;
    finishDialog(inputValue.trim());
  }

  return <>
    {message && <div role="status" aria-live="polite" className="fixed bottom-5 right-5 z-[100] flex max-w-[min(28rem,calc(100vw-2rem))] items-start gap-2.5 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm font-semibold text-emerald-900 shadow-xl">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><ActionIcon name="check" className="h-3.5 w-3.5" /></span>
      <span>{message}</span>
    </div>}

    {dialog && <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/45 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) finishDialog(null); }}>
      <section role={dialog.kind === "confirm" ? "alertdialog" : "dialog"} aria-modal="true" aria-labelledby="action-dialog-title" aria-describedby="action-dialog-message" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-start gap-3">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${dialog.danger ? "bg-rose-50 text-rose-700" : "bg-tdh-50 text-tdh-700"}`}>
            {dialog.danger ? <ActionIcon name="close" className="h-5 w-5" /> : dialog.kind === "confirm" ? <ActionIcon name="check" className="h-5 w-5" /> : <ActionIcon name="edit" className="h-5 w-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="action-dialog-title" className="text-base font-bold text-slate-900">{dialog.title}</h2>
            <p id="action-dialog-message" className="mt-1.5 whitespace-pre-line text-sm leading-6 text-slate-600">{dialog.message}</p>
          </div>
          <button type="button" aria-label="Đóng" onClick={() => finishDialog(null)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"><ActionIcon name="close" /></button>
        </div>
        {dialog.kind === "input" ? <form onSubmit={submitInput}>
          {dialog.multiline
            ? <textarea autoFocus value={inputValue} onChange={(event) => setInputValue(event.target.value)} placeholder={dialog.placeholder} rows={4} className="mt-4 w-full resize-y rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-tdh-500 focus:ring-2 focus:ring-orange-100" />
            : <input autoFocus value={inputValue} onChange={(event) => setInputValue(event.target.value)} placeholder={dialog.placeholder} className="mt-4 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-tdh-500 focus:ring-2 focus:ring-orange-100" />}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => finishDialog(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">{dialog.cancelLabel ?? "Hủy"}</button>
            <button type="submit" disabled={dialog.required !== false && !inputValue.trim()} className="rounded-xl bg-tdh-700 px-4 py-2 text-sm font-semibold text-white hover:bg-tdh-800 disabled:cursor-not-allowed disabled:opacity-50">{dialog.confirmLabel ?? "Tiếp tục"}</button>
          </div>
        </form> : <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => finishDialog(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">{dialog.cancelLabel ?? "Hủy"}</button>
          <button type="button" autoFocus onClick={() => finishDialog(true)} className={`rounded-xl px-4 py-2 text-sm font-semibold text-white ${dialog.danger ? "bg-rose-700 hover:bg-rose-800" : "bg-tdh-700 hover:bg-tdh-800"}`}>{dialog.confirmLabel ?? "Xác nhận"}</button>
        </div>}
      </section>
    </div>}
  </>;
}
