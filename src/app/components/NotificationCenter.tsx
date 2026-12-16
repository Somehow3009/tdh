"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { openRfqFromNotification, useLiveRefresh, type RfqNotificationAction } from "../lib/liveRefresh";
import { formatIctDateTime } from "../lib/dateTime";

type Notice = {
  id: string;
  rfqId: string;
  title: string;
  message: string;
  severity: "warning" | "danger" | "info";
  createdAt: string;
  isRead: boolean;
  isResolved: boolean;
  priority?: boolean;
  action?: RfqNotificationAction;
};
type Position = { x: number; y: number };
type DragState = { pointerId: number; startX: number; startY: number; originX: number; originY: number; moved: boolean };

const bellPositionKey = "tdh_notification_bell_position";
const BELL_SIZE = 52;

function clampPosition(position: Position): Position {
  return {
    x: Math.min(Math.max(8, position.x), Math.max(8, window.innerWidth - BELL_SIZE - 8)),
    y: Math.min(Math.max(8, position.y), Math.max(8, window.innerHeight - BELL_SIZE - 8)),
  };
}

export default function NotificationCenter() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [toast, setToast] = useState<Notice | null>(null);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"unread" | "all">("unread");
  const [visibleCount, setVisibleCount] = useState(10);
  const [unreadCount, setUnreadCount] = useState(0);
  const [allCount, setAllCount] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [actionError, setActionError] = useState("");
  const [position, setPosition] = useState<Position | null>(null);
  const initialized = useRef(false);
  const seen = useRef<Set<string>>(new Set());
  const drag = useRef<DragState | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    try {
      const savedPosition = JSON.parse(localStorage.getItem(bellPositionKey) ?? "null") as Position | null;
      setPosition(savedPosition && Number.isFinite(savedPosition.x) && Number.isFinite(savedPosition.y)
        ? clampPosition(savedPosition) : clampPosition({ x: window.innerWidth - BELL_SIZE - 20, y: 16 }));
    } catch { setPosition(clampPosition({ x: window.innerWidth - BELL_SIZE - 20, y: 16 })); }
    const handleResize = () => setPosition((current) => current ? clampPosition(current) : null);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const refresh = useCallback(async () => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    if (!token) return;
    try {
      const response = await fetch("/api/v1/quotations/notifications", { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không tải được thông báo.");
      const next = (body.notifications ?? []) as Notice[];
      next.sort((a, b) => Number(Boolean(b.priority)) - Number(Boolean(a.priority)) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
      if (!initialized.current) {
        initialized.current = true;
        setNextCursor(typeof body.nextCursor === "string" ? body.nextCursor : null);
        next.forEach((notice) => seen.current.add(notice.id));
      } else {
        const fresh = next.filter((notice) => notice.priority && !seen.current.has(notice.id) && !notice.isRead && !notice.isResolved);
        next.forEach((notice) => seen.current.add(notice.id));
        if (fresh.length) {
          setToast(fresh[0]);
          window.setTimeout(() => setToast(null), 6500);
        }
      }
      setNotices((current) => {
        const merged = new Map(current.map((notice) => [notice.id, notice]));
        next.forEach((notice) => merged.set(notice.id, notice));
        return [...merged.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      });
      setUnreadCount(Number(body.unreadCount ?? 0));
      setAllCount(Number(body.totalCount ?? 0));
      setActionError("");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Không tải được thông báo.");
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useLiveRefresh(refresh, 4_000);

  async function updateNotice(notice: Notice, action: "read" | "handled") {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    try {
      const response = await fetch(`/api/v1/quotations/notifications/${encodeURIComponent(notice.id)}/${action}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không cập nhật được thông báo.");
      const updatedNotice = { ...notice, isRead: true, isResolved: action === "handled" || notice.isResolved };
      setNotices((current) => current.map((item) => item.id === notice.id ? updatedNotice : item));
      if (!notice.isRead && !notice.isResolved) setUnreadCount((count) => Math.max(0, count - 1));
      setActionError("");
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Không cập nhật được thông báo.");
      return false;
    }
  }

  async function openNotice(notice: Notice) {
    if (!notice.isRead && !(await updateNotice(notice, "read"))) return;
    setToast(null);
    setOpen(false);
    openRfqFromNotification(notice.rfqId, notice.action);
  }

  async function loadOlder() {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    if (!token || !nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const response = await fetch(`/api/v1/quotations/notifications?cursor=${encodeURIComponent(nextCursor)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không tải được lịch sử thông báo.");
      const older = (body.notifications ?? []) as Notice[];
      older.forEach((notice) => seen.current.add(notice.id));
      setNotices((current) => {
        const merged = new Map(current.map((notice) => [notice.id, notice]));
        older.forEach((notice) => merged.set(notice.id, notice));
        return [...merged.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      });
      setNextCursor(typeof body.nextCursor === "string" ? body.nextCursor : null);
      setActionError("");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Không tải được lịch sử thông báo.");
    } finally {
      setLoadingOlder(false);
    }
  }

  function startDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !position) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: position.x, originY: position.y, moved: false };
  }

  function moveBell(event: ReactPointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;
    if (!active.moved && Math.hypot(dx, dy) < 5) return;
    active.moved = true;
    setPosition(clampPosition({ x: active.originX + dx, y: active.originY + dy }));
  }

  function endDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    drag.current = null;
    if (active.moved) {
      suppressClick.current = true;
      setPosition((current) => {
        if (!current) return current;
        const next = clampPosition(current);
        try { localStorage.setItem(bellPositionKey, JSON.stringify(next)); } catch { /* position remains for this page session */ }
        return next;
      });
    }
  }

  function togglePanel() {
    if (suppressClick.current) { suppressClick.current = false; return; }
    setOpen((value) => !value);
  }

  const unreadNotices = notices.filter((notice) => !notice.isRead && !notice.isResolved);
  const source = tab === "unread" ? unreadNotices : notices;
  const visibleNotices = source.slice(0, visibleCount);
  const viewportWidth = typeof window === "undefined" ? 1024 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 768 : window.innerHeight;
  const panelLeft = position ? Math.min(Math.max(8, position.x - 300), Math.max(8, viewportWidth - 392)) : 8;
  const panelTop = position ? (position.y > viewportHeight * 0.55
    ? Math.max(8, position.y - Math.min(420, viewportHeight - 24))
    : Math.max(8, Math.min(viewportHeight - 360, position.y + BELL_SIZE + 8))) : 64;
  const toastLeft = position ? Math.min(Math.max(8, position.x - 280), Math.max(8, viewportWidth - 336)) : 8;
  const toastTop = position ? Math.min(Math.max(8, position.y + BELL_SIZE + 8), Math.max(8, viewportHeight - 150)) : 64;

  return <>
    {position && <button type="button" aria-label={`Thông báo chưa đọc ${unreadCount}`} onClick={togglePanel}
      onPointerDown={startDrag} onPointerMove={moveBell} onPointerUp={endDrag} onPointerCancel={endDrag}
      className="fixed z-[70] touch-none select-none rounded-full border border-slate-200 bg-white p-3 shadow-md hover:bg-slate-50 active:cursor-grabbing cursor-grab"
      style={{ left: position.x, top: position.y }}>
      <span aria-hidden="true">🔔</span>
      {unreadCount > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-5 text-white">{unreadCount > 9 ? "9+" : unreadCount}</span>}
    </button>}

    {toast && <button onClick={() => openNotice(toast)} className="fixed z-[71] w-80 rounded-xl border border-tdh-200 bg-white p-3 text-left text-slate-900 shadow-lg" style={{ left: toastLeft, top: toastTop }}>
      <p className="text-sm font-semibold">{toast.title}</p><p className="mt-1 text-xs">{toast.message}</p><span className="mt-2 block text-[10px] font-semibold text-tdh-700">Mở báo giá →</span>
    </button>}

    {open && position && <section aria-label="Thông báo gần đây" className="fixed z-[70] max-h-[65vh] w-[min(24rem,calc(100vw-1rem))] overflow-auto rounded-xl border border-slate-200 bg-white shadow-xl" style={{ left: panelLeft, top: panelTop }}>
      <header className="sticky top-0 flex items-center justify-between border-b bg-white px-4 py-3"><h2 className="text-sm font-semibold">Thông báo · {unreadCount} chưa đọc</h2><button onClick={() => setOpen(false)} className="text-xs text-slate-500">Đóng</button></header>
      <nav className="sticky top-[53px] z-10 flex flex-nowrap gap-2 overflow-x-auto border-b bg-white px-3 py-2">
        <button onClick={() => { setTab("unread"); setVisibleCount(10); }} className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${tab === "unread" ? "bg-tdh-100 text-tdh-800" : "text-slate-500"}`}>🔵 Chưa đọc ({unreadCount})</button>
        <button onClick={() => { setTab("all"); setVisibleCount(10); }} className={`rounded-full px-3 py-1 text-xs font-semibold ${tab === "all" ? "bg-tdh-100 text-tdh-800" : "text-slate-500"}`}>📜 Tất cả ({allCount})</button>
      </nav>
      {visibleNotices.length ? <ul className="divide-y">{visibleNotices.map((notice) => <li key={notice.id} className="p-1">
        <div className={`m-1 rounded-lg border p-3 ${notice.isRead ? "border-slate-200 bg-slate-50 text-slate-600" : "border-tdh-200 bg-white text-slate-900"}`}>
          <button onClick={() => void openNotice(notice)} className="w-full text-left">
            <span className="flex items-start justify-between gap-3"><span className={`text-sm ${notice.isRead ? "font-medium" : "font-bold"}`}>{notice.priority && <span className="mr-1 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-semibold text-amber-800">Cần xử lý</span>}{notice.title}</span>
              <span className={`shrink-0 text-[10px] ${notice.isRead ? "font-normal text-slate-500" : "font-semibold text-tdh-700"}`}>{notice.isResolved ? "Đã xử lý" : notice.isRead ? "Đã đọc" : "Chưa đọc"}</span></span>
            <span className="mt-1 block text-xs">{notice.message}</span>
            <time className="mt-2 block text-[10px] text-slate-500" dateTime={notice.createdAt}>{formatIctDateTime(notice.createdAt)}</time>
          </button>
          {!notice.isResolved && <button onClick={() => void updateNotice(notice, "handled")} className="mt-2 text-xs font-semibold text-slate-600 underline underline-offset-2">Đánh dấu đã xử lý</button>}
        </div>
      </li>)}</ul> : <p className="p-5 text-center text-sm text-slate-500">{tab === "unread" ? "Không còn thông báo chưa đọc." : "Chưa có thông báo."}</p>}
      {(source.length > visibleCount || nextCursor) && <button disabled={loadingOlder} onClick={() => {
        if (source.length > visibleCount) setVisibleCount((count) => count + 10);
        else void loadOlder();
      }} className="w-full border-t px-4 py-3 text-sm font-semibold text-tdh-800 hover:bg-tdh-50 disabled:opacity-50">{loadingOlder ? "Đang tải…" : source.length > visibleCount ? "Xem thêm" : "Xem thông báo cũ hơn"}</button>}
      {actionError && <p role="alert" className="border-t px-4 py-2 text-xs text-rose-700">{actionError}</p>}
    </section>}
  </>;
}
