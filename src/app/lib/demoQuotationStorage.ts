import type { DemoQuotation } from "./demoQuotationWorkflow";

const STORAGE_KEY = "tdh_demo_quotations_v1";
export const DEMO_QUOTATIONS_UPDATED_EVENT = "tdh-demo-quotations-updated";

function isDemoQuotation(value: unknown): value is DemoQuotation {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const quotation = value as Partial<DemoQuotation>;
  return typeof quotation.id === "string"
    && typeof quotation.rfqCode === "string"
    && typeof quotation.createdByUserId === "string"
    && Array.isArray(quotation.items)
    && Array.isArray(quotation.history)
    && ["TEAM_LEAD", "DIRECTOR", "EXECUTIVE", "RETURNED", "APPROVED", "REJECTED"].includes(String(quotation.currentStage));
}

export function readDemoQuotations(): DemoQuotation[] {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw === null) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every(isDemoQuotation)) {
    throw new Error("Dữ liệu báo giá demo trong trình duyệt không hợp lệ. Hãy xóa dữ liệu demo rồi thử lại.");
  }
  return parsed;
}

export function writeDemoQuotations(quotations: DemoQuotation[]): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(quotations));
  window.dispatchEvent(new Event(DEMO_QUOTATIONS_UPDATED_EVENT));
}

export function saveDemoQuotation(quotation: DemoQuotation): void {
  const quotations = readDemoQuotations();
  writeDemoQuotations([quotation, ...quotations.filter((item) => item.id !== quotation.id)]);
}

export function updateDemoQuotation(id: string, update: (quotation: DemoQuotation) => DemoQuotation): DemoQuotation[] {
  const quotations = readDemoQuotations();
  let matched = false;
  const updated = quotations.map((quotation) => {
    if (quotation.id !== id) return quotation;
    matched = true;
    return update(quotation);
  });
  if (!matched) throw new Error("Không tìm thấy báo giá demo cần cập nhật.");
  writeDemoQuotations(updated);
  return updated;
}
