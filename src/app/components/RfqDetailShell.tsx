"use client";

import { ReactNode } from "react";
import MasterVersionBadges, { MasterVersions } from "./MasterVersionBadges";
import { approvalStatusLabel, slaStatusLabel } from "../lib/uiLabels";

export type RfqDetailTab = "overview" | "breakdown" | "history";

const tabs: Array<{ id: RfqDetailTab; label: string }> = [
  { id: "overview", label: "Tổng quan" },
  { id: "breakdown", label: "Bóc tách" },
  { id: "history", label: "Lịch sử" },
];

export default function RfqDetailShell({
  title,
  subtitle,
  version,
  status,
  sla,
  activeTab,
  onTabChange,
  onClose,
  footer,
  children,
  label,
  availableTabs = tabs.map((tab) => tab.id),
  masterVersions,
}: {
  title: string;
  subtitle: string;
  version?: string;
  status?: string;
  sla?: string;
  activeTab: RfqDetailTab;
  onTabChange: (tab: RfqDetailTab) => void;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
  label: string;
  availableTabs?: RfqDetailTab[];
  masterVersions?: MasterVersions;
}) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label={label} className="flex h-full w-full max-w-5xl flex-col bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold text-slate-950">{title}</p>
            <p className="mt-1 truncate text-sm text-slate-500">{subtitle}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              {version && <span className="rounded-full bg-blue-50 px-2.5 py-1 font-medium text-blue-800">{version}</span>}
              {status && <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700">{approvalStatusLabel(status)}</span>}
              {sla && <span className="rounded-full border border-tdh-200 bg-tdh-50 px-2.5 py-1 font-medium text-tdh-800">Thời hạn xử lý · {slaStatusLabel(sla)}</span>}
            </div>
            <MasterVersionBadges versions={masterVersions} />
          </div>
          <button onClick={onClose} aria-label="Đóng" className="shrink-0 rounded-lg border px-3 py-2 text-sm">Đóng</button>
        </header>
        <nav role="tablist" aria-label="Chi tiết RFQ" className="flex flex-nowrap gap-1 overflow-x-auto border-b px-4 whitespace-nowrap sm:px-5">
          {tabs.filter((tab) => availableTabs.includes(tab.id)).map((tab) => <button key={tab.id} role="tab" aria-selected={activeTab === tab.id} onClick={() => onTabChange(tab.id)} className={`shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium ${activeTab === tab.id ? "border-blue-700 text-blue-800" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{tab.label}</button>)}
        </nav>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">{children}</div>
        {footer && <footer className="sticky bottom-0 z-10 border-t bg-white/95 px-4 py-3 backdrop-blur sm:px-5">{footer}</footer>}
      </section>
    </div>
  );
}
