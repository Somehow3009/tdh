export type DemoApprovalStage = "TEAM_LEAD" | "DIRECTOR" | "EXECUTIVE" | "RETURNED" | "APPROVED" | "REJECTED";
export type DemoApproverLevel = "DIRECTOR" | "EXECUTIVE";

export type DemoQuotationItem = {
  id: string;
  productName: string;
  productCode: string;
  profileLabel: string;
  woodMaterial: string;
  finishLayer: string;
  treatments: string[];
  surfaces: string[];
  applications: string[];
  dimensions: string;
  finishingOption: string;
  quantity: number;
  quantityUnit: string;
  baseUnitPriceVnd: number;
  businessMultiplier: number;
};

export type DemoQuotationEvent = {
  action: string;
  actorName: string;
  actorRole: string;
  at: string;
  note?: string;
};

export type DemoQuotation = {
  id: string;
  rfqCode: string;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  createdByName: string;
  createdByRole: "SALES_STAFF" | "SALES_TEAM_LEAD";
  customerName: string;
  customerType?: "INDIVIDUAL" | "COMPANY";
  projectName: string;
  projectLocation?: string;
  productDirection: string;
  quotationCurrency?: "VND" | "USD" | "AUD" | "CAD";
  exchangeRateVndPerUnit?: number | null;
  items: DemoQuotationItem[];
  quotationFeesVnd: number;
  orderMultiplier: number;
  vatRate: number;
  depositPercent: number;
  discountReason: string;
  paymentTermsReason: string;
  directorAdjustmentChanged?: boolean;
  directorAdjustmentReason?: string;
  currentStage: DemoApprovalStage;
  returnedFromStage?: "TEAM_LEAD" | "DIRECTOR" | "EXECUTIVE";
  returnReason?: string;
  history: DemoQuotationEvent[];
};

export type DemoQuotationTotals = {
  listSubtotalVnd: number;
  lineSubtotalVnd: number;
  preVatTotalVnd: number;
  vatVnd: number;
  grandTotalVnd: number;
  effectiveMultiplier: number;
  requiresExecutive: boolean;
  requiresDirector: boolean;
};

export const DEMO_BASE_UNIT_PRICE_VND = 1_000_000;

function roundVnd(value: number): number {
  return Math.round(value);
}

export function calculateDemoQuotationTotals(quotation: Pick<DemoQuotation,
  "items" | "quotationFeesVnd" | "orderMultiplier" | "vatRate" | "depositPercent">): DemoQuotationTotals {
  const listSubtotalVnd = roundVnd(quotation.items.reduce((total, item) =>
    total + item.baseUnitPriceVnd * item.quantity, 0));
  const lineSubtotalVnd = roundVnd(quotation.items.reduce((total, item) =>
    total + item.baseUnitPriceVnd * item.quantity * item.businessMultiplier, 0));
  const preVatTotalVnd = roundVnd((lineSubtotalVnd + quotation.quotationFeesVnd) * quotation.orderMultiplier);
  const denominator = listSubtotalVnd + quotation.quotationFeesVnd;
  const effectiveMultiplier = denominator > 0
    ? preVatTotalVnd / denominator
    : quotation.orderMultiplier;
  const anyLineBelowBase = quotation.items.some((item) => item.businessMultiplier < 1);
  const requiresExecutive = preVatTotalVnd >= 500_000_000 || effectiveMultiplier < 0.95;
  const requiresDirector = requiresExecutive
    || anyLineBelowBase
    || quotation.orderMultiplier < 1
    || effectiveMultiplier < 1
    || quotation.depositPercent < 50;
  const vatVnd = roundVnd(preVatTotalVnd * quotation.vatRate);

  return {
    listSubtotalVnd,
    lineSubtotalVnd,
    preVatTotalVnd,
    vatVnd,
    grandTotalVnd: preVatTotalVnd + vatVnd,
    effectiveMultiplier,
    requiresExecutive,
    requiresDirector,
  };
}

export function nextDemoApprover(quotation: Pick<DemoQuotation,
  "items" | "quotationFeesVnd" | "orderMultiplier" | "vatRate" | "depositPercent">): DemoApproverLevel {
  return calculateDemoQuotationTotals(quotation).requiresExecutive ? "EXECUTIVE" : "DIRECTOR";
}

export function demoStageLabel(stage: DemoApprovalStage): string {
  const labels: Record<DemoApprovalStage, string> = {
    TEAM_LEAD: "Chờ Trưởng nhóm",
    DIRECTOR: "Chờ Giám đốc Điều hành và Kinh doanh",
    EXECUTIVE: "Chờ Tổng Giám đốc",
    RETURNED: "Đã trả về Sales để cập nhật",
    APPROVED: "Đã duyệt",
    REJECTED: "Đã từ chối",
  };
  return labels[stage];
}
