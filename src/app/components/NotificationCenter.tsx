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
  priority?: boolean;
  action?: RfqNotificationAction;
};
type Position = { x: number; y: number };
type DragState = { pointerId: number; startX: number; startY: number; originX: number; originY: number; moved: boolean };

const readStoragePrefix = "tdh_read_notifications_";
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
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [position, setPosition] = useState<Position | null>(null);
  const initialized = useRef(false);
  const seen = useRef<Set<string>>(new Set());
  const readIdsRef = useRef(readIds);
  const storageKey = useRef(readStoragePrefix + "anonymous");
  const drag = useRef<DragState | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    let userId = "anonymous";
    try { userId = String(JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}").id ?? "anonymous"); } catch { /* keep anonymous read state */ }
    storageKey.current = readStoragePrefix + userId;
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey.current) ?? "[]") as unknown;
      if (Array.isArray(stored)) {
        const ids = new Set(stored.filter((id): id is string => typeof id === "string"));
        readIdsRef.current = ids;
        setReadIds(ids);
      }
    } catch { /* ignore malformed local notification state */ }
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
    const response = await fetch("/api/v1/quotations/notifications", { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    if (!response.ok) return;
    const next = ((body.notifications ?? []) as Array<Omit<Notice, "isRead">>)
      .sort((a, b) => Number(Boolean(b.priority)) - Number(Boolean(a.priority)) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
    if (!initialized.current) {
      initialized.current = true;
      next.forEach((notice) => seen.current.add(notice.id));
    } else {
      // SLA reminders remain visible in the notification center, but do not open a toast on every new session.
      const fresh = next.filter((notice) => !notice.id.startsWith("sla:") && !seen.current.has(notice.id) && !readIdsRef.current.has(notice.id));
      next.forEach((notice) => seen.current.add(notice.id));
      if (fresh.length) {
        setToast({ ...fresh[0], isRead: false });
        window.setTimeout(() => setToast(null), 6500);
      }
    }
    setNotices(next.map((notice) => ({ ...notice, isRead: readIdsRef.current.has(notice.id) })));
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useLiveRefresh(refresh, 4_000);

  function openNotice(notice: Notice) {
    const updated = new Set(readIdsRef.current);
    updated.add(notice.id);
    readIdsRef.current = updated;
    setReadIds(updated);
    try { localStorage.setItem(storageKey.current, JSON.stringify([...updated])); } catch { /* keep read state in memory */ }
    setNotices((current) => current.map((item) => item.id === notice.id ? { ...item, isRead: true } : item));
    setToast(null);
    setOpen(false);
    openRfqFromNotification(notice.rfqId, notice.action);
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

  const unreadCount = notices.reduce((sum, notice) => sum + (notice.isRead ? 0 : 1), 0);
  const allCount = notices.length;
  const unreadNotices = notices.filter((notice) => !notice.isRead);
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

    {toast && <button onClick={() => openNotice(toast)} className="fixed z-[71] w-80 rounded-xl border border-blue-200 bg-white p-3 text-left text-slate-900 shadow-lg" style={{ left: toastLeft, top: toastTop }}>
      <p className="text-sm font-semibold">{toast.title}</p><p className="mt-1 text-xs">{toast.message}</p><span className="mt-2 block text-[10px] font-semibold text-tdh-700">Mở RFQ →</span>
    </button>}

    {open && position && <section aria-label="Thông báo gần đây" className="fixed z-[70] max-h-[65vh] w-[min(24rem,calc(100vw-1rem))] overflow-auto rounded-xl border border-slate-200 bg-white shadow-xl" style={{ left: panelLeft, top: panelTop }}>
      <header className="sticky top-0 flex items-center justify-between border-b bg-white px-4 py-3"><h2 className="text-sm font-semibold">Thông báo · {unreadCount} chưa đọc</h2><button onClick={() => setOpen(false)} className="text-xs text-slate-500">Đóng</button></header>
      <nav className="sticky top-[53px] z-10 flex flex-nowrap gap-2 overflow-x-auto border-b bg-white px-3 py-2">
        <button onClick={() => { setTab("unread"); setVisibleCount(10); }} className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${tab === "unread" ? "bg-tdh-100 text-tdh-800" : "text-slate-500"}`}>🔵 Chưa đọc ({unreadCount})</button>
        <button onClick={() => { setTab("all"); setVisibleCount(10); }} className={`rounded-full px-3 py-1 text-xs font-semibold ${tab === "all" ? "bg-tdh-100 text-tdh-800" : "text-slate-500"}`}>📜 Tất cả ({allCount})</button>
      </nav>
      {visibleNotices.length ? <><ul className="divide-y">{visibleNotices.map((notice) => <li key={notice.id} className="p-1">
        <button onClick={() => openNotice(notice)} className={`m-1 w-[calc(100%-0.5rem)] rounded-lg border p-3 text-left ${notice.isRead ? "border-slate-200 bg-slate-100 text-slate-500" : "border-blue-200 bg-white text-slate-900 shadow-sm"}`}>
          <span className="flex items-start justify-between gap-3"><span className={`text-sm ${notice.isRead ? "font-normal" : "font-bold"}`}>{notice.priority && <span className="mr-1 rounded bg-rose-100 px-1.5 py-0.5 text-[9px] uppercase text-rose-800">Cần duyệt</span>}{notice.title}</span>
            <span className={`shrink-0 text-[10px] ${notice.isRead ? "font-normal text-slate-500" : "font-semibold text-tdh-700"}`}>{notice.isRead ? "✅ Đã đọc" : "🔵 Chưa đọc"}</span></span>
          <span className={`mt-1 block text-xs ${notice.isRead ? "font-normal" : "font-semibold"}`}>{notice.message}</span>
          <time className="mt-2 block text-[10px] text-slate-500" dateTime={notice.createdAt}>{formatIctDateTime(notice.createdAt)}</time>
        </button>
      </li>)}</ul>
      {source.length > visibleCount && <button onClick={() => setVisibleCount((count) => count + 10)} className="w-full border-t px-4 py-3 text-sm font-semibold text-blue-800 hover:bg-blue-50">📜 Xem thông báo cũ hơn</button>}
      </> : <p className="p-5 text-center text-sm text-slate-500">{tab === "unread" ? "Không còn thông báo chưa đọc." : "Chưa có thông báo."}</p>}
    </section>}
  </>;
}
