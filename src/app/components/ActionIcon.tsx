import type { ReactNode, SVGProps } from "react";

export type ActionIconName = "download" | "print" | "save" | "plus" | "edit" | "trash" | "check" | "close" | "bolt" | "eye" | "clock" | "lock" | "unlock" | "refresh" | "arrowRight" | "trendDown" | "scale" | "trendUp";

const iconPaths: Record<ActionIconName, ReactNode> = {
  download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/></>,
  print: <><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/></>,
  save: <><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/></>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  edit: <><path d="m16 4 4 4L8 20l-5 1 1-5Z"/><path d="m14 6 4 4"/></>,
  trash: <><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6"/><path d="M10 11v5m4-5v5"/></>,
  check: <><path d="m5 12 4 4L19 6"/></>,
  close: <><path d="m18 6-12 12M6 6l12 12"/></>,
  bolt: <><path d="m13 2-3 8h7l-6 12 1-9H5l8-11Z"/></>,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/></>,
  unlock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2"/></>,
  refresh: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.5-3"/></>,
  arrowRight: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
  trendDown: <><path d="M3 7l6 6 4-4 8 8"/><path d="M15 17h6v-6"/></>,
  scale: <><path d="M12 3v18M5 7h14M7 7l-4 5h8L7 7Zm10 0-4 5h8l-4-5ZM5 21h14"/></>,
  trendUp: <><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></>,
};

export default function ActionIcon({ name, className = "h-4 w-4", ...props }: SVGProps<SVGSVGElement> & { name: ActionIconName }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} {...props}>{iconPaths[name]}</svg>;
}
