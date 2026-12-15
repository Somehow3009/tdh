import { useEffect, useRef } from "react";

export const RFQ_UPDATED_EVENT = "tdh-rfq-updated";
export const RFQ_OPEN_EVENT = "tdh-open-rfq-detail";
export const EXECUTIVE_SECTION_EVENT = "tdh-executive-section";
export const SALES_SECTION_EVENT = "tdh-sales-section";

export type ExecutiveSection = "overview" | "analytics" | "rfqs";
export type SalesSection = "overview" | "create" | "rfqs";

export function selectExecutiveSection(section: ExecutiveSection) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EXECUTIVE_SECTION_EVENT, { detail: section }));
}

export function selectSalesSection(section: SalesSection) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SALES_SECTION_EVENT, { detail: section }));
}

export function notifyRfqUpdated() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(RFQ_UPDATED_EVENT));
}

export type RfqNotificationAction = "REVISION" | "DETAIL" | "APPROVAL";

export function openRfqFromNotification(rfqId: string, action?: RfqNotificationAction) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(RFQ_OPEN_EVENT, { detail: { rfqId, action } }));
}

export function useRfqDeepLink(open: (rfqId: string, action?: RfqNotificationAction) => void) {
  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; }, [open]);
  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<{ rfqId?: unknown; action?: unknown }>).detail;
      const rfqId = detail?.rfqId;
      const action = detail?.action;
      const parsedId = typeof rfqId === "string" && /^[1-9]\d*$/.test(rfqId)
        ? rfqId
        : typeof rfqId === "number" && Number.isSafeInteger(rfqId) && rfqId > 0 ? String(rfqId) : null;
      if (parsedId !== null) {
        openRef.current(parsedId, action === "REVISION" || action === "DETAIL" || action === "APPROVAL" ? action : undefined);
      }
    };
    window.addEventListener(RFQ_OPEN_EVENT, handle);
    return () => window.removeEventListener(RFQ_OPEN_EVENT, handle);
  }, []);
}

export function useLiveRefresh(refresh: () => void | Promise<void>, intervalMs = 4_000, enabled = true) {
  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);
  useEffect(() => {
    if (!enabled) return;
    let inFlight = false;
    const run = () => {
      if (document.visibilityState !== "visible" || inFlight) return;
      inFlight = true;
      Promise.resolve(refreshRef.current()).catch(() => undefined).finally(() => { inFlight = false; });
    };
    const timer = window.setInterval(run, intervalMs);
    window.addEventListener(RFQ_UPDATED_EVENT, run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(RFQ_UPDATED_EVENT, run);
    };
  }, [intervalMs, enabled]);
}
