"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { legalTermsFromSalesTerms, salesTermsForQuotation } from "../../server/services/commercialTerms";
import { roundPercent, roundVND } from "../../server/services/mathUtils";
import { TDSW_RUNTIME_CATEGORY_LABELS } from "../../shared/tdswCatalog";
import {
  costingProfileMatchesSpecification,
  normalizeTdswSourceLabel,
  tdswSpecificationImageKey,
  tdswSpecificationLengthChoices,
  tdswTreatmentDisplayLabel,
  tdswSupportedTreatments,
  uniqueTdswProductSpecifications,
  type TdswProductSpecification,
} from "../../shared/tdswProductSpecifications";
import {
  profileBoardStructure,
  profileConstructionVariant,
  profileConstructionVariantLabel,
  profileDisplayName,
  profileThermalProcess,
  profileWoodSpecies,
  type ProfileConstructionVariant,
  sameProductProfileFamily,
} from "../../shared/productProfileMatching";
import RfqHistoryTable from "../components/RfqHistoryTable";
import ExecutiveRfqDetailModal from "../components/ExecutiveRfqDetailModal";
import SalesManagerOverview from "../components/SalesManagerOverview";
import DocumentPreviewModal, { type DraftQuotationPdfInput } from "../components/DocumentPreviewModal";
import SalesRfqDetailModal from "../components/SalesRfqDetailModal";
import RoleGate from "../components/RoleGate";
import ActionIcon from "../components/ActionIcon";
import HelpTooltip from "../components/HelpTooltip";
import ProductReferenceGallery from "../components/ProductReferenceGallery";
import { CurrencySelector, useCurrency } from "../lib/currency";
import { RFQ_OPEN_EVENT, SALES_SECTION_EVENT, selectSalesSection, useLiveRefresh, type SalesSection } from "../lib/liveRefresh";
import { createIdempotencyKey } from "../lib/idempotency";
import { confirmAction, notifyActionComplete } from "../lib/actionFeedback";
import { formatCompactNumber, formatDimensionMm } from "../lib/numberFormat";
import { salesQuantityInputPresentation, salesQuantityUnitLabel } from "../lib/salesQuantityPresentation";
import { uniqueOptionDefault, uniqueValueDefault } from "../lib/salesSelectorDefaults";
import { formatBusinessMultiplier, getMultiplierNote, multiplierNoteClass } from "../lib/salesMultiplier";
import ResponsiveColumnHeading from "../components/ResponsiveColumnHeading";
import { approvalStatusLabel, finishingOptionLabel } from "../lib/uiLabels";
import { useEscapeKey } from "../lib/useEscapeKey";
import { readApiJson } from "../lib/apiResponse";
import { readSessionUser } from "../lib/authSession";
import {
  blankWidthReference,
  formatTdswSalesQuantity,
  isDeckingTileProduct,
  isValidTdswSalesQuantity,
  recommendedVtpPackages,
  salesLengthStepHint,
  salesQuantityPresentationForTdswProduct,
  salesUnitForTdswProduct,
} from "../lib/salesProductPresentation";
import { DEMO_BASE_UNIT_PRICE_VND, type DemoQuotation, type DemoQuotationItem } from "../lib/demoQuotationWorkflow";
import { saveDemoQuotation } from "../lib/demoQuotationStorage";

function SalesMultiplierBadge({ value }: { value: string | number }) {
  const note = getMultiplierNote(value);
  return <span className={`inline-flex whitespace-nowrap items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${multiplierNoteClass(note.tone)}`}>
    <ActionIcon name={note.icon} className="h-3 w-3" />{note.label}
  </span>;
}

function FieldHint({ text }: { text: string }) {
  return <button type="button" title={text} aria-label={`Thông tin: ${text}`} className="ml-1 inline-grid h-4 w-4 place-items-center rounded-full border border-slate-300 text-[10px] font-semibold leading-none text-slate-500">i</button>;
}

function RequiredMark() {
  return <><span aria-hidden="true" className="ml-1 text-rose-600">*</span><span className="sr-only"> trường bắt buộc</span></>;
}

function SpecificationProfilePhoto({ specification, compact = false }: {
  specification: TdswProductSpecification;
  compact?: boolean;
}) {
  return <figure className={`shrink-0 ${compact ? "w-14" : "w-24"}`}>
    <div className={`grid place-items-center overflow-hidden rounded-lg border border-slate-200 bg-white text-center text-xs text-slate-500 ${compact ? "h-14" : "h-24"}`}>
      {specification.imageSrc ? <img src={specification.imageSrc} alt={`Profile ${specification.productCode}`} className="h-full w-full object-contain"/> : "Chưa có ảnh"}
    </div>
    {!compact && <figcaption className="mt-1 text-center text-xs text-slate-600">{specification.productCode}</figcaption>}
  </figure>;
}

type QuoteResult = {
  proposedPriceVnd?: number;
  baseTargetPriceVnd?: number;
  vatVnd?: number;
  grandTotalVnd?: number;
  baselineCostPriceRatio?: number;
  approvalLevelPreview?: "AUTO_APPROVED" | "SALES_DIRECTOR" | "EXECUTIVE";
  approvalReasonPreview?: string;
  salesMultiplier?: number;
  isCalculated?: boolean;
  isDemo?: boolean;
  status?: string;
  message?: string;
  error?: string;
  rfqCode?: string;
  approvalStatus?: string;
  isProvisional?: boolean;
  matchedProfile?: { profileCode: string; productName: string };
  id?: string;
  success?: boolean;
  completedAt?: string | null;
  productProfile?: { profileCode: string; productName: string; unit: string | null };
  quantityUnit?: string;
  isWithinStandardRange?: boolean;
  wastageAdjustmentApplied?: boolean;
  dimensionGuardrails?: {
    thicknessMm: { min: number; max: number; values: number[]; steps: number[] } | null;
    widthMm: { min: number; max: number; values: number[]; steps: number[] } | null;
    lengthMm: { min: number; max: number; values: number[]; steps: number[] } | null;
  };
  items?: Array<{ id: string; productFamily: string; productSpec: string; profileCode?: string; productCode?: string;
    specificationCode?: string; treatmentOption?: string; surfaceFinish?: string; thicknessMm?: number | null;
    widthMm?: number | null; lengthMm?: number | null; finishingOption: string; quantity: number; quantityUnit: string;
    baseUnitPrice: number; quotedUnitPrice: number; subtotalAmountVnd: number; lineDiscountPercent?: number;
    lineDiscountAmountVnd?: number; customerNotes?: string; notes?: string; customSpecPending?: boolean }>;
  subtotalVnd?: number;
  vatRate?: 0 | 0.08 | 0.1;
  estimateSlaDeadline?: string | null;
};

type SalesTerms = {
  transportTerms: string; progressTerms: string; paymentTerms: string;
  deposit1Percent: number | null; deposit2Percent: number | null; deposit3Percent: number | null;
  quoteValidityDays: number; advanceGuaranteeTerms: string; otherTerms: string[]; paymentTermsEnabled: boolean;
};
type QuoteCurrency = "VND" | "USD" | "AUD" | "CAD";
type SalesQuotationType = "COMMERCIAL" | "MOCKUP";
const MOCKUP_CUSTOMER_NOTE = "Chi phí hàng mẫu sẽ được khấu trừ khi ký hợp đồng chính thức";

function quotationTypeFactor(type: SalesQuotationType): number {
  return type === "MOCKUP" ? 2 : 1;
}
const quotationMarketLabels: Record<QuoteCurrency, string> = {
  VND: "Việt Nam · VND",
  USD: "Mỹ · USD",
  CAD: "Canada · CAD",
  AUD: "Úc · AUD",
};
type QuotationExportPresentation = {
  currency: QuoteCurrency; exchangeRateVndPerUnit: number | null; incoterm: string; destinationPort: string;
  freightVnd: number; insuranceVnd: number; otherCifFeesVnd: number;
};
type SalesTermsPreset = { id: string; name: string; terms: SalesTerms; isPreferred?: boolean };

type AdditionalQuoteItem = { id: string; profileCode: string; profileVersion?: string; productDirection?: string; specificationCode?: string; specificationProductName?: string; specificationFinishedWidthMm?: string; treatmentOption?: string; surfaceFinish?: string; productApplication?: string; mockupTreatments?: string[]; mockupSurfaces?: string[]; mockupApplications?: string[]; productCategory: string; woodSpecies: string; structureType: string; coreMaterial: string; thermalProcess?: string; constructionVariant?: ProfileConstructionVariant; customDimensions: boolean; thicknessMm: string; widthMm: string; lengthMm: string; quantity: string; quantityUnit: string; finishingOption: "UNFINISHED" | "FINISHED" | "FINISHED_WITH_ACCESSORIES"; subFramePackage: string; accessories?: Array<{ skuCode: string; quantity: number }>; businessMultiplier: string; notes?: string; internalNotes?: string; coastalEnvironment?: boolean; collapsed?: boolean };
type AdditionalQuoteItemDraft = Omit<AdditionalQuoteItem, "finishingOption"> & {
  finishingOption: AdditionalQuoteItem["finishingOption"] | "";
};

const MOCK_QUANTITY_UNITS = ["m²", "thanh", "tấm"] as const;

function QuantityInputGroup({ quantity, unit, units, step, unitDisabled, onQuantityChange, onUnitChange }: {
  quantity: string;
  unit: string;
  units: readonly string[];
  step: number;
  unitDisabled: boolean;
  onQuantityChange: (value: string) => void;
  onUnitChange: (value: string) => void;
}) {
  return <span className="mt-2 flex h-11 w-[190px] overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:ring-2 focus-within:ring-orange-200">
    <input required min="0" step={step} type="number" value={quantity} onChange={(event) => onQuantityChange(event.target.value)}
      className="h-full w-[60%] min-w-0 border-0 bg-transparent px-3 text-right tabular-nums outline-none focus:ring-0"/>
    <span className="relative flex w-[40%] items-center border-l border-slate-300 bg-slate-50">
      <select aria-label="Đơn vị tính số lượng" value={unit} disabled={unitDisabled}
        onChange={(event) => {
          const selectedUnit = units.find((option) => option === event.target.value);
          if (selectedUnit) onUnitChange(selectedUnit);
        }}
        className="h-full w-full appearance-none bg-transparent pl-2 pr-7 text-center text-sm text-slate-700 disabled:cursor-default">
        {units.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="pointer-events-none absolute right-2 h-4 w-4 text-slate-500">
        <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </span>
  </span>;
}

function formatQuantityWithUnit(quantity: number, unit: string): string {
  const formatted = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(quantity);
  const displayUnit = salesQuantityUnitLabel(unit) || unit;
  return displayUnit ? `${formatted} ${displayUnit}` : formatted;
}

type QuotePreviewItem = NonNullable<QuoteResult["items"]>[number];

function QuoteLinePriceTable({ items, getBusinessMultiplier, onMultiplierChange, formatMoney }: {
  items: QuotePreviewItem[];
  getBusinessMultiplier: (item: QuotePreviewItem) => string;
  onMultiplierChange: (itemId: string, value: string) => void;
  formatMoney: (amountVnd: number) => string;
}) {
  return <div className="overflow-x-auto rounded-xl border">
    <table className="w-full min-w-[900px] table-fixed text-left text-sm">
      <colgroup>
        <col className="w-[25%]"/><col className="w-[7%]"/><col className="w-[6%]"/>
        <col className="w-[14%]"/><col className="w-[14%]"/><col className="w-[15%]"/><col className="w-[19%]"/>
      </colgroup>
      <thead className="bg-slate-50 text-xs text-slate-500">
        <tr>{["Hạng mục / quy cách", "SL", "ĐVT", "Giá gốc", "Hệ số",
          "Chênh lệch", "Giá chào · đơn giá / tiền"].map((label, index) =>
          <th key={label} className={`px-3 py-3 ${index === 0 ? "text-left" : index === 2 ? "text-center" : "text-right"}`}>{label}</th>)}</tr>
      </thead>
      <tbody>{items.map((item, index) => {
        const linePriceChangeVnd = item.lineDiscountAmountVnd
          ?? roundVND(item.baseUnitPrice * item.quantity - item.subtotalAmountVnd);
        return <tr key={item.id} className="border-t">
          <td className="whitespace-normal px-3 py-3 font-medium">
            <span>{salesDisplayCategory(item.productFamily)} · {item.productSpec}</span>
            <span className="mt-1 block text-xs font-normal text-slate-600">{finishingOptionLabel(item.finishingOption)}</span>
          </td>
          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatCompactNumber(item.quantity, 2)}</td>
          <td className="whitespace-nowrap px-3 py-3 text-center">{salesQuantityUnitLabel(item.quantityUnit)}</td>
          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatMoney(item.baseUnitPrice)}</td>
          <td className="px-3 py-2">
            <label className="sr-only" htmlFor={`quote-line-discount-${item.id}`}>Hệ số kinh doanh hạng mục {index + 1}</label>
            <div className="flex flex-col items-end gap-1">
              <input id={`quote-line-discount-${item.id}`} aria-label={`Hệ số kinh doanh hạng mục ${index + 1}`} type="number"
                min="0.001" step="0.001" value={getBusinessMultiplier(item)}
                onChange={(event) => onMultiplierChange(item.id, event.target.value)}
                className="w-[4.75rem] rounded-lg border border-slate-300 px-1.5 py-1.5 text-right tabular-nums"/>
              <SalesMultiplierBadge value={getBusinessMultiplier(item)}/>
            </div>
          </td>
          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatSignedPriceDifference(linePriceChangeVnd, formatMoney)}</td>
          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
            <span className="block text-xs text-slate-500">Đơn giá: {formatMoney(item.quotedUnitPrice)}</span>
            <span className="mt-1 block font-semibold">Thành tiền: {formatMoney(item.subtotalAmountVnd)}</span>
          </td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function QuoteLinePriceCards({ items, getBusinessMultiplier, onMultiplierChange, formatMoney }: {
  items: QuotePreviewItem[];
  getBusinessMultiplier: (item: QuotePreviewItem) => string;
  onMultiplierChange: (itemId: string, value: string) => void;
  formatMoney: (amountVnd: number) => string;
}) {
  return <div className="space-y-3">
    {items.map((item, index) => {
      const linePriceChangeVnd = item.lineDiscountAmountVnd
        ?? roundVND(item.baseUnitPrice * item.quantity - item.subtotalAmountVnd);
      return <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold">{index + 1}. {salesDisplayCategory(item.productFamily)} · {item.productSpec}</p>
            <p className="mt-1 text-xs text-slate-500">{finishingOptionLabel(item.finishingOption)} · {formatCompactNumber(item.quantity, 2)} {salesQuantityUnitLabel(item.quantityUnit)}</p>
          </div>
          <p className="whitespace-nowrap text-right text-sm font-semibold tabular-nums">{formatMoney(item.subtotalAmountVnd)}</p>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-lg bg-slate-50 p-2">
            <dt className="text-xs text-slate-500">Đơn giá gốc hệ thống</dt>
            <dd className="mt-1 font-medium tabular-nums">{formatMoney(item.baseUnitPrice)}</dd>
          </div>
          <div className="rounded-lg bg-slate-50 p-2">
            <dt className="text-xs text-slate-500">Hệ số kinh doanh</dt>
            <dd className="mt-1 flex items-center gap-2">
              <label className="sr-only" htmlFor={`quote-line-card-discount-${item.id}`}>Hệ số kinh doanh hạng mục {index + 1}</label>
              <input id={`quote-line-card-discount-${item.id}`} aria-label={`Hệ số kinh doanh hạng mục ${index + 1}`} type="number"
                min="0.001" step="0.001" value={getBusinessMultiplier(item)}
                onChange={(event) => onMultiplierChange(item.id, event.target.value)}
                className="w-[4.75rem] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right tabular-nums"/>
            </dd>
            <dd className="mt-1"><SalesMultiplierBadge value={getBusinessMultiplier(item)}/></dd>
          </div>
          <div className="rounded-lg bg-slate-50 p-2">
            <dt className="text-xs text-slate-500">Chênh lệch so với giá gốc</dt>
            <dd className="mt-1 font-medium tabular-nums">{formatSignedPriceDifference(linePriceChangeVnd, formatMoney)}</dd>
          </div>
          <div className="rounded-lg bg-slate-50 p-2">
            <dt className="text-xs text-slate-500">Đơn giá chào</dt>
            <dd className="mt-1 font-medium tabular-nums">{formatMoney(item.quotedUnitPrice)}</dd>
          </div>
          <div className="col-span-2 rounded-lg border border-tdh-100 bg-tdh-50/60 p-2">
            <dt className="text-xs text-slate-600">Thành tiền</dt>
            <dd className="mt-1 font-semibold tabular-nums">{formatMoney(item.subtotalAmountVnd)}</dd>
          </div>
        </dl>
      </article>;
    })}
  </div>;
}

function QuotePriceSummary({ listSubtotalVnd, lineDiscountAmountVnd, lineDiscountedSubtotalVnd,
  orderBusinessMultiplier, onMultiplierChange, orderDiscountAmountVnd, subtotalVnd, deliveryFeesVnd,
  vatRate, vatVnd, grandTotalVnd, formatMoney, discountReason, onDiscountReasonChange,
  discountReasonRequired }: {
  listSubtotalVnd: number; lineDiscountAmountVnd: number; lineDiscountedSubtotalVnd: number;
  orderBusinessMultiplier: string; onMultiplierChange: (value: string) => void; orderDiscountAmountVnd: number;
  subtotalVnd: number; deliveryFeesVnd: number; vatRate: number; vatVnd: number; grandTotalVnd: number;
  formatMoney: (amountVnd: number) => string; discountReason: string; onDiscountReasonChange: (value: string) => void;
  discountReasonRequired: boolean;
}) {
  return <section className="space-y-3 rounded-xl border border-tdh-100 bg-tdh-50/60 p-4">
    <dl className="grid gap-x-5 gap-y-2 text-sm sm:grid-cols-2">
      <div className="flex justify-between gap-3"><dt>Tổng giá gốc</dt><dd className="whitespace-nowrap font-medium tabular-nums">{formatMoney(listSubtotalVnd)}</dd></div>
      <div className="flex justify-between gap-3"><dt>Chênh lệch các hạng mục</dt><dd className="whitespace-nowrap font-medium tabular-nums">{formatSignedPriceDifference(lineDiscountAmountVnd, formatMoney)}</dd></div>
      <div className="flex justify-between gap-3"><dt>Tiền hàng sau hệ số từng hạng mục</dt><dd className="whitespace-nowrap font-medium tabular-nums">{formatMoney(lineDiscountedSubtotalVnd)}</dd></div>
      <div className="grid gap-3 rounded-lg bg-white p-3 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div>
          <label htmlFor="order-business-multiplier" className="flex items-center gap-1 font-medium">Hệ số kinh doanh toàn đơn<HelpTooltip text="Mặc định 1.05 để áp dụng +5% trên tổng đơn. Dưới 1.05 là giảm so với mức mặc định; 1.05 trở lên là Sales xuất ngay."/></label>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <input id="order-business-multiplier" aria-label="Hệ số kinh doanh toàn đơn" type="number" min="0.001" step="0.001"
              value={orderBusinessMultiplier} onChange={(event) => onMultiplierChange(event.target.value)}
              className="w-20 rounded-lg border border-slate-300 px-2 py-1.5 text-right tabular-nums"/>
            <SalesMultiplierBadge value={orderBusinessMultiplier}/>
          </div>
        </div>
        <div className="sm:text-right">
          <p className="text-xs text-slate-500">Chênh lệch toàn đơn</p>
          <strong className="mt-1 block whitespace-nowrap tabular-nums">{formatSignedPriceDifference(orderDiscountAmountVnd, formatMoney)}</strong>
        </div>
      </div>
      {deliveryFeesVnd > 0 && <div className="flex justify-between gap-3"><dt>Phụ phí (tạm tính) sau hệ số toàn đơn</dt><dd className="whitespace-nowrap font-medium tabular-nums">{formatMoney(roundVND(deliveryFeesVnd * Number(orderBusinessMultiplier)))}</dd></div>}
      <div className="flex justify-between gap-3"><dt>Tổng hàng và phụ phí sau hệ số toàn đơn</dt><dd className="whitespace-nowrap font-semibold tabular-nums">{formatMoney(subtotalVnd)}</dd></div>
      <div className="flex justify-between gap-3"><dt>Thuế GTGT ({roundPercent(vatRate * 100)}%)</dt><dd className="whitespace-nowrap font-medium tabular-nums">{formatMoney(vatVnd)}</dd></div>
      <div className="flex justify-between gap-3 border-t border-tdh-100 pt-2 text-base sm:col-span-2"><dt className="font-semibold">Tổng thanh toán</dt><dd className="whitespace-nowrap font-bold tabular-nums">{formatMoney(grandTotalVnd)}</dd></div>
    </dl>
    {discountReasonRequired && <label className="block border-t border-tdh-100 pt-3 text-sm font-medium">Lý do đề nghị điều chỉnh giá<RequiredMark/><HelpTooltip className="ml-1" text="Quản lý sẽ xem lý do này cùng hệ số kinh doanh."/>
      <textarea maxLength={500} rows={2} value={discountReason} onChange={(event) => onDiscountReasonChange(event.target.value)}
        placeholder="Nêu ngắn gọn lý do thương mại"
        className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2.5"/>
    </label>}
  </section>;
}

function formatSignedPriceDifference(amount: number, formatMoney: (amountVnd: number) => string): string {
  if (amount > 0) return `−${formatMoney(amount)}`;
  if (amount < 0) return `+${formatMoney(Math.abs(amount))}`;
  return formatMoney(0);
}

function orderDiscountPercentForRequest(multiplier: string | number): number {
  const numericMultiplier = Number(multiplier);
  if (!Number.isFinite(numericMultiplier) || numericMultiplier <= 0) return 0;
  return Math.round((100 - numericMultiplier * 100) * 10) / 10;
}

function additionalItemPricingInput(item: AdditionalQuoteItem) {
  return {
    profileCode: item.profileCode, profileVersion: item.profileVersion, specificationCode: item.specificationCode, productCategory: item.productCategory, woodSpecies: item.woodSpecies,
    treatmentOption: item.treatmentOption, surfaceFinish: item.surfaceFinish,
    structureType: item.structureType, coreMaterial: item.coreMaterial, thermalProcess: item.thermalProcess,
    constructionVariant: item.constructionVariant, customDimensions: item.customDimensions,
    thicknessMm: item.thicknessMm, widthMm: item.widthMm, lengthMm: item.lengthMm,
    quantity: item.quantity, quantityUnit: item.quantityUnit, finishingOption: item.finishingOption, subFramePackage: item.subFramePackage,
    accessories: item.accessories, businessMultiplier: item.businessMultiplier,
  };
}

type ProductProfileOption = {
  id: string;
  profileCode: string;
  profileVersion?: string;
  productCategory: string;
  productName: string;
  coreMaterial: string;
  structureType: string | null;
  woodSpecies: string | null;
  finishType: string | null;
  thicknessMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
  unit: string | null;
  baselineUnitPriceVnd: number | null;
  status: "ACTIVE" | "DRAFT";
  isConfigured: boolean;
  isSelectable: boolean;
  sourceWorkbook: string;
  sourceWorksheet: string;
  sourceRow: number;
  sourceRecordCode: string | null;
  catalogProductCode?: string | null;
  blankWidthMm?: number | null;
  thermalProcess?: string;
  constructionVariant?: ProfileConstructionVariant;
};

type RevisionInfo = {
  rfqCode: string;
  customerName: string;
  projectName: string | null;
  customerNotes: string | null;
  currentVersion: string;
  nextVersion: string;
  note: string | null;
  approvalStatus: string;
  salesMultiplier: number;
  proposedPriceVnd: number;
  baseTargetPriceVnd: number;
  currentQuantity: number;
  currentQuantityUnit: string;
  currentTotalVnd: number;
  quotationExportPresentation?: QuotationExportPresentation;
  items: Array<{ id: string; productCode?: string; profileCode?: string; specificationCode?: string;
    treatmentOption?: string; surfaceFinish?: string; productApplication?: string; productFamily: string; productCategory?: string;
    productSpec: string; finishingOption: "UNFINISHED" | "FINISHED" | "FINISHED_WITH_ACCESSORIES"; woodSpecies?: string;
    structureType?: string; coreMaterial?: string; customDimensions?: { thicknessMm: number; widthMm: number; lengthMm: number };
    thicknessMm?: number; widthMm?: number; lengthMm?: number; subFramePackage?: string; quantity: number; quantityUnit: string;
    baseUnitPrice: number; quotedUnitPrice: number; subtotalAmountVnd: number;
    accessoryItems?: Array<{ skuCode: string; itemName?: string; unit?: string; quantity: number }>; notes?: string;
    customerNotes?: string; internalNotes?: string; lineDiscountPercent?: number }>;
};

type RevisionDetailsResponse = {
  error?: string;
  rfqCode: string;
  customerName: string;
  projectName?: string | null;
  customerNotes?: string | null;
  quoteVersion: string;
  nextVersion: string;
  rejectionReason?: string | null;
  approvalStatus?: string;
  salesMultiplier?: number;
  proposedPriceVnd?: number;
  baseTargetPriceVnd?: number;
  currentQuantity?: number;
  areaSqm: number;
  currentQuantityUnit?: string;
  currentTotalVnd?: number;
  quotationExportPresentation?: QuotationExportPresentation;
  items?: RevisionInfo["items"];
  customerType?: string;
  salesTerms?: SalesTerms;
  salesTermsPresetId?: string;
  paymentTermsReason?: string;
  discountReason?: string;
  orderDiscountPercent?: number;
  internalNotes?: string;
  productCategory: string;
  structureType: string;
  woodFaceCode: string;
  thicknessMm?: number;
  widthMm?: number | null;
  lengthMm?: number | null;
  finishType?: string;
  profileCode?: string;
  coreMaterial?: string;
  subFramePackage: string;
  solidThicknessM: number;
  vatRate?: 0 | 0.08 | 0.1;
};

function revisionStatusLabel(status: string) {
  return approvalStatusLabel(status);
}

type ProfileDimensionGroup = { key: string; profiles: ProductProfileOption[] };

const VTP_OPTIONS = [
  ["VTP1", "Khung xương Thông H3 23 × 42 mm · pát/vít mạ kẽm"],
  ["VTP2", "Khung xương Thông H3 23 × 42 mm · pát/vít Inox 304"],
  ["VTP3", "Khung xương Thông H3 30 × 30 mm · pát/vít mạ kẽm"],
  ["VTP4", "Khung xương Thông H3 30 × 30 mm · pát/vít Inox 304"],
  ["VTP5", "Trần thả ±500 mm · xương Thông H3 30 × 30 mm · pát/vít mạ kẽm"],
  ["VTP6", "Trần thả ±500 mm · xương Thông H3 30 × 30 mm · pát/vít Inox 304"],
] as const;

function VtpPackageChoices({ value, coastal, name, onChange }: {
  value: string;
  coastal: boolean;
  name: string;
  onChange: (value: string) => void;
}) {
  const recommended = new Set(recommendedVtpPackages(coastal));
  return <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Chọn gói vật tư phụ">
    {VTP_OPTIONS.map(([code, label]) => {
      const isRecommended = recommended.has(code);
      return <label key={code} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm transition ${
        value === code ? "border-tdh-500 bg-tdh-50 ring-1 ring-tdh-300"
          : isRecommended ? "border-emerald-300 bg-emerald-50/70"
            : "border-slate-200 bg-white hover:bg-slate-50"}`}>
        <input type="radio" name={name} value={code} checked={value === code}
          onChange={() => onChange(code)} className="mt-1"/>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2 font-semibold">{code}
            {isRecommended && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
              {coastal ? "Gợi ý · Inox 304" : "Gợi ý · mạ kẽm"}
            </span>}
          </span>
          <span className="mt-1 block text-xs font-normal text-slate-600">{label}</span>
        </span>
      </label>;
    })}
  </div>;
}

function matchingFinishProfiles(profiles: ProductProfileOption[], option: AdditionalQuoteItem["finishingOption"] | "") {
  if (!option) return profiles;
  const hasFinishSheets = profiles.some((profile) => profile.finishType === "NONE" || profile.finishType === "FINISHED");
  if (!hasFinishSheets) return option === "UNFINISHED" ? [] : profiles.filter((profile) => profile.finishType === null);
  const requestedSheet = option === "UNFINISHED" ? "NONE" : "FINISHED";
  return profiles.filter((profile) => profile.finishType === requestedSheet);
}

const FINISHING_OPTION_VALUES: readonly AdditionalQuoteItem["finishingOption"][] = [
  "UNFINISHED", "FINISHED", "FINISHED_WITH_ACCESSORIES",
];

function availableFinishingOptions(profiles: ProductProfileOption[]) {
  return FINISHING_OPTION_VALUES.filter((option) => matchingFinishProfiles(profiles, option).length > 0);
}

function profileDimensionKey(profile: ProductProfileOption) {
  return JSON.stringify([profile.thicknessMm, profile.widthMm, profile.lengthMm]);
}

function groupProfilesByDimensions(profiles: ProductProfileOption[]): ProfileDimensionGroup[] {
  const groups = new Map<string, ProductProfileOption[]>();
  for (const profile of profiles) {
    const key = profileDimensionKey(profile);
    groups.set(key, [...(groups.get(key) ?? []), profile]);
  }
  return [...groups].map(([key, groupedProfiles]) => ({ key, profiles: groupedProfiles }));
}

function hasStandardDimensions(profile: ProductProfileOption) {
  const requiredDimensions = [profile.thicknessMm, profile.widthMm];
  const validRequiredDimensions = requiredDimensions.every((value) => typeof value === "number" && Number.isFinite(value) && value > 0);
  const validLength = profile.lengthMm === null
    || (typeof profile.lengthMm === "number" && Number.isFinite(profile.lengthMm) && profile.lengthMm > 0);
  return validRequiredDimensions && validLength;
}

function groupProfilesByDimensionsForFinish(profiles: ProductProfileOption[], finishingOption: AdditionalQuoteItem["finishingOption"] | "") {
  const dimensionedProfiles = profiles.filter(hasStandardDimensions);
  return groupProfilesByDimensions(dimensionedProfiles).filter((group) => matchingFinishProfiles(group.profiles, finishingOption).length > 0);
}

function profileDimensionLabel(group: ProfileDimensionGroup) {
  const profile = group.profiles[0];
  const dimensions = [profile.thicknessMm, profile.widthMm].map(formatDimensionMm).join("×");
  const label = profile.lengthMm === null
    ? `${dimensions} mm · tính theo ${salesQuantityUnitLabel(profile.unit) || "đơn vị sản phẩm"}`
    : `${dimensions} × ${formatDimensionMm(profile.lengthMm)} mm`;
  const alternatives = new Set(group.profiles.map((variant) => `${variant.productName}|${variant.coreMaterial}`));
  return `${label}${alternatives.size > 1 ? ` · ${alternatives.size} phương án` : ""}`;
}

function profileVariantBaseLabel(profile: ProductProfileOption) {
  const core = coreMaterialLabel(profile.coreMaterial);
  const thermalProcess = profile.thermalProcess ?? profileThermalProcess({ productName: profile.productName });
  const thermalLabel = thermalProcess === "THERMO_S" ? "Thermo S"
    : thermalProcess === "THERMO_D" ? "Thermo D" : "";
  const construction = profileConstructionVariant(profile);
  const constructionLabel = construction === "PROFILE" ? "" : ` · ${profileConstructionVariantLabel(construction)}`;
  return [salesDisplayProductName(profileDisplayName(profile)), thermalLabel, core, constructionLabel.replace(/^ · /, "")]
    .filter(Boolean).join(" · ");
}

function profileThermalLabel(value: string) {
  if (value === "THERMO_S") return "Thermo S";
  if (value === "THERMO_D") return "Thermo D";
  return "Nguồn dữ liệu chưa ghi rõ S/D";
}

function profileThermalSummary(profile: ProductProfileOption) {
  const process = profile.thermalProcess ?? profileThermalProcess({ productName: profile.productName });
  return process === "THERMO_S" || process === "THERMO_D" ? profileThermalLabel(process) : "";
}

function constructionVariants(profiles: ProductProfileOption[]) {
  return [...new Set(profiles.map(profileConstructionVariant))];
}

function profileVariantLabel(profile: ProductProfileOption, variants: ProductProfileOption[] = []) {
  const base = profileVariantBaseLabel(profile);
  const sameLabel = variants.filter((other) => profileVariantBaseLabel(other) === base);
  if (sameLabel.length < 2) return base;
  const catalogCode = profile.catalogProductCode?.trim();
  if (catalogCode && sameLabel.filter((other) => other.catalogProductCode === catalogCode).length === 1) {
    return `${base} · Mã ${catalogCode}`;
  }
  const sourceCode = profile.sourceRecordCode?.trim();
  if (sourceCode && sameLabel.filter((other) => other.sourceRecordCode === sourceCode).length === 1) {
    return `${base} · Mã hàng ${sourceCode}`;
  }
  return `${base} · Phương án ${profile.sourceRow}`;
}

function profileWoodChoiceKey(profile: ProductProfileOption) {
  return profileWoodOption(profile);
}

function profileWoodChoiceLabel(profile: ProductProfileOption) {
  const species = profileWoodOption(profile);
  if (species === "__UNSPECIFIED__") {
    return foldProfileLabel(profile.productName).includes("ghep thanh")
      ? "Gỗ ghép thanh"
      : "Chưa xác định loài gỗ";
  }
  const labels: Record<string, string> = {
    ASH: 'Ash (Tần bì)', OAK: 'Oak (Sồi Mỹ)', PINE: 'Thông', THERMO_PINE: 'Thông Thermo',
    RADIATA_PINE: 'Thông Radiata', WALNUT: 'Walnut (Óc chó)', SPRUCE: 'Spruce',
  };
  return labels[species] ?? salesDisplayWoodName(species);
}

function profileWoodChoices(profiles: ProductProfileOption[]) {
  const choices = new Map<string, string>();
  for (const profile of profiles) choices.set(profileWoodChoiceKey(profile), profileWoodChoiceLabel(profile));
  return [...choices].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "vi"));
}
function structureChoiceLabel(structure: string) {
  const labels: Record<string, string> = {
    SOLID: 'Gỗ nguyên thanh · không ghép lớp',
    '2_LAYER': 'Ván 2 lớp · mặt + nền',
    '3_LAYER': 'Ván 3 lớp · mặt + lõi + đế',
    PLYWOOD: 'Ván ép (Plywood)',
    PROFILE_BASED: 'Theo cấu tạo sản phẩm',
  };
  return labels[structure] ?? structure.replaceAll("_", " ");
}

function compareProfilesByDimensions(left: ProductProfileOption, right: ProductProfileOption) {
  return (left.thicknessMm ?? Number.POSITIVE_INFINITY) - (right.thicknessMm ?? Number.POSITIVE_INFINITY)
    || (left.widthMm ?? Number.POSITIVE_INFINITY) - (right.widthMm ?? Number.POSITIVE_INFINITY)
    || (left.lengthMm ?? Number.POSITIVE_INFINITY) - (right.lengthMm ?? Number.POSITIVE_INFINITY)
    || left.productName.localeCompare(right.productName, "vi")
    || left.sourceRow - right.sourceRow;
}

function profileDimensionSummary(profile: ProductProfileOption) {
  const dimensions = [profile.thicknessMm, profile.widthMm].map(formatDimensionMm).join("×");
  if (profile.lengthMm === null) {
    return `${dimensions} mm · tính theo ${salesQuantityUnitLabel(profile.unit) || "đơn vị sản phẩm"}`;
  }
  return `${dimensions} × ${formatDimensionMm(profile.lengthMm)} mm`;
}

function specificationLengthLabel(specification: TdswProductSpecification) {
  const length = specification.lengthSpecification.trim();
  if (/^OUT_(?:11|12|13|14|15)$/.test(specification.productCode) && /^(?:300|500)$/.test(length)) {
    return `${length} mm`;
  }
  return /^(?:\d+(?:[.,]\d+)?)(?:\s*[•·]\s*\d+(?:[.,]\d+)?)*$/.test(length) ? `${length} m` : length;
}

function specificationLengthChoiceLabel(lengthMm: number, specification: TdswProductSpecification) {
  if (/^OUT_(?:11|12|13|14|15)$/.test(specification.productCode)) return `${lengthMm} mm`;
  return `${(lengthMm / 1_000).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 3 })} m`;
}

function specificationImageLabel(specification: TdswProductSpecification) {
  return specification.imageCode ?? specification.productCode;
}

function specificationDimensionLabel(specification: TdswProductSpecification, selectedLengthMm?: number) {
  const dimensions: string[] = [];
  if (specification.thicknessMm !== null) dimensions.push(`Dày ${formatDimensionMm(specification.thicknessMm)} mm`);
  if (specification.finishedWidthMm !== null && specification.overallWidthMm !== null
    && specification.finishedWidthMm !== specification.overallWidthMm) {
    dimensions.push(`Rộng hoàn thiện ${formatDimensionMm(specification.finishedWidthMm)} mm · tổng thể ${formatDimensionMm(specification.overallWidthMm)} mm`);
  } else {
    const width = specification.finishedWidthMm ?? specification.overallWidthMm;
    if (width !== null) dimensions.push(`Rộng ${formatDimensionMm(width)} mm`);
  }
  const length = selectedLengthMm === undefined
    ? specificationLengthLabel(specification)
    : specificationLengthChoiceLabel(selectedLengthMm, specification);
  if (length) dimensions.push(`Dài ${length}`);
  return dimensions.join(" · ") || `Chưa khai báo kích thước · ${specification.productCode}`;
}

function SingleChoiceValue({ value }: { value: string }) {
  return <span className="mt-1.5 flex min-h-11 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800">{value || "—"}</span>;
}

function SpecificationChoiceField({ label, options, value, placeholder, onChange }: {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  if (options.length === 0) return null;
  return <label className="text-sm font-medium">{label}<RequiredMark/>
    {options.length === 1
      ? <SingleChoiceValue value={options[0].label}/>
      : <select value={value} onChange={(event) => onChange(event.target.value)}
          className="mt-1.5 h-10 w-full rounded-lg border border-slate-200/70 bg-white px-3 text-sm text-slate-900">
          <option value="" disabled hidden>{placeholder ?? ""}</option>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>}
  </label>;
}

const TDSW_MOCK_TREATMENT_CHOICES = [
  "H3 · Chống mối mọt",
  "Thermo S · Chống cong vênh",
  "Thermo D · Chống cong vênh",
] as const;

const TDSW_MOCK_SURFACE_CHOICES = ["Tự nhiên", "Cào cước", "Cưa mặt", "Bắn cát"] as const;

const TDSW_MOCK_APPLICATION_CHOICES = [
  "Sản phẩm sử dụng trong điều kiện không trực tiếp với nắng mưa",
  "Độ bền bề mặt phù hợp với khu vực sử dụng mật độ cao",
  "Sản phẩm sử dụng trong điều kiện trực tiếp với nắng mưa",
  "Khả năng kháng ẩm tốt phù hợp với khu vực có độ ẩm cao",
] as const;

function toggleMockupChoice(selected: string[], choice: string): string[] {
  return selected.includes(choice)
    ? selected.filter((item) => item !== choice)
    : [...selected, choice];
}

function GroupedMultiSelectPopover({
  treatments,
  surfaces,
  applications,
  selectedTreatments,
  selectedSurfaces,
  selectedApplications,
  onToggleTreatment,
  onToggleSurface,
  onToggleApplication,
  onClear,
}: {
  treatments: readonly string[];
  surfaces: readonly string[];
  applications: readonly string[];
  selectedTreatments: string[];
  selectedSurfaces: string[];
  selectedApplications: string[];
  onToggleTreatment: (choice: string) => void;
  onToggleSurface: (choice: string) => void;
  onToggleApplication: (choice: string) => void;
  onClear: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const selectedCount = selectedTreatments.length + selectedSurfaces.length + selectedApplications.length;

  useEffect(() => {
    if (!isOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setIsOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isOpen]);

  function renderGroup(title: string, choices: readonly string[], selected: string[], onToggle: (choice: string) => void,
    dividerClassName = "") {
    return <fieldset className={`min-w-0 px-5 py-3 ${dividerClassName}`}>
      <legend className="mb-2 text-sm font-semibold text-slate-800">{title}</legend>
      <div className="space-y-2">
        {choices.map((choice) => {
          return <label key={choice} className="flex cursor-pointer items-start gap-2 rounded-md py-1 text-sm text-slate-700 hover:bg-slate-50">
            <input type="checkbox" checked={selected.includes(choice)} onChange={() => onToggle(choice)} className="mt-0.5 shrink-0 accent-tdh-700"/>
            <span className="min-w-0 break-words">{choice}</span>
          </label>;
        })}
      </div>
    </fieldset>;
  }

  return <div ref={containerRef} className="relative w-fit max-w-full">
    <button ref={triggerRef} type="button" aria-expanded={isOpen} aria-haspopup="dialog" aria-controls={popoverId}
      onClick={() => setIsOpen((open) => !open)}
      className={`inline-flex min-h-11 w-fit items-center justify-between gap-3 rounded-xl border bg-white px-3 py-2.5 text-sm font-semibold ${isOpen ? "border-tdh-500 ring-2 ring-tdh-100" : "border-slate-300 hover:bg-slate-50"}`}>
      <span>Hoàn thiện{selectedCount > 0 ? ` (${selectedCount})` : ""}</span>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
        strokeLinecap="round" strokeLinejoin="round"
        className={`h-4 w-4 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}>
        <path d="m6 9 6 6 6-6"/>
      </svg>
    </button>
    {isOpen && <div id={popoverId} role="dialog" aria-label="Tiêu chí hoàn thiện"
      className="absolute left-0 top-full z-50 mt-2 flex max-h-[min(70vh,36rem)] w-[min(820px,calc(100vw-2rem))] min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
      <div className="grid min-h-0 grid-cols-1 gap-0 overflow-y-auto md:grid-cols-[210px_180px_minmax(0,1fr)]">
        {renderGroup("Công nghệ xử lý", treatments, selectedTreatments, onToggleTreatment,
          "border-b border-slate-300 md:col-span-1 md:border-b-0 md:border-r")}
        {renderGroup("Bề mặt hoàn thiện", surfaces, selectedSurfaces, onToggleSurface,
          "border-b border-slate-300 md:col-span-1 md:border-b-0 md:border-r")}
        {renderGroup("Ứng dụng sản phẩm", applications, selectedApplications, onToggleApplication, "md:col-span-1")}
      </div>
      <footer className="flex min-h-16 shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 leading-6">
        <span aria-live="polite" className="whitespace-nowrap text-sm leading-6 text-slate-600">{selectedCount} tiêu chí đã chọn</span>
        <button type="button" disabled={selectedCount === 0} onClick={onClear}
          className="inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-md px-3 py-2 text-sm font-semibold leading-5 text-tdh-700 hover:bg-tdh-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent">
          Xóa tất cả
        </button>
      </footer>
    </div>}
  </div>;
}

const NO_SEPARATE_CORE_PREFIX = "Không tách cốt trong dòng BOM nguồn";
const WORKBOOK_SPECIFICATION_CATEGORIES = new Set([
  "INDOOR_FLOORING", "INDOOR_WALL_CEILING", "OUTDOOR_DECKING", "OUTDOOR_WALL",
]);

function coreMaterialLabel(coreMaterial: string) {
  return coreMaterial.startsWith(NO_SEPARATE_CORE_PREFIX)
    ? "Không tách cốt riêng"
    : coreMaterial;
}

function hasSeparateCoreChoice(coreMaterial: string) {
  return !coreMaterial.startsWith(NO_SEPARATE_CORE_PREFIX);
}

function unspecifiedWoodNote(profile: ProductProfileOption | undefined) {
  if (!profile || profileWoodOption(profile) !== "__UNSPECIFIED__") return null;
  return foldProfileLabel(profile.productName).includes("ghep thanh")
    ? "Phương án này chưa xác định loài gỗ; cần Kỹ thuật xác nhận trước khi báo giá."
    : "Chưa có thông tin loài gỗ cho phương án này; cần Kỹ thuật xác nhận trước khi báo giá.";
}

type ItemDetailModalProps = {
  itemNumber: number;
  profiles: ProductProfileOption[];
  specifications: TdswProductSpecification[];
  apiToken: string;
  initialItem: AdditionalQuoteItem | null;
  defaultItem: AdditionalQuoteItemDraft | null;
  onSave: (item: AdditionalQuoteItem) => void;
  onClose: () => void;
};

function ItemDetailModal({ itemNumber, profiles, specifications, apiToken, initialItem, defaultItem, onSave, onClose }: ItemDetailModalProps) {
  const categoryOptions = [...new Set(profiles.map((profile) => profile.productCategory))];
  const sourceItem = initialItem ?? defaultItem;
  const initialProfile = profiles.find((profile) => profile.profileCode === sourceItem?.profileCode);
  const inferredSpecifications = initialProfile ? specifications.filter((specification) =>
    specification.productCategory === initialProfile.productCategory
      && costingProfileMatchesSpecification(initialProfile, specification)) : [];
  const inferredSourceSpecifications = inferredSpecifications.filter((specification) =>
    specification.productCode === sourceItem?.specificationCode);
  const initialSpecification = sourceItem?.specificationCode
    ? specifications.find((specification) =>
      specification.productCode === sourceItem.specificationCode
      && specification.productCategory === sourceItem.productCategory
      && specification.thicknessMm === Number(sourceItem.thicknessMm)
      && specification.finishedWidthMm === Number(sourceItem.specificationFinishedWidthMm)
      && specification.overallWidthMm === Number(sourceItem.widthMm)
      && tdswSpecificationLengthChoices(specification).includes(Number(sourceItem.lengthMm)))
      ?? (inferredSourceSpecifications.length === 1 ? inferredSourceSpecifications[0] : undefined)
    : inferredSpecifications.length === 1 ? inferredSpecifications[0] : undefined;
  const [draft, setDraft] = useState<AdditionalQuoteItemDraft>(() => sourceItem ? {
    ...sourceItem,
    productDirection: sourceItem.productDirection ?? (sourceItem.productCategory.startsWith("INDOOR_") ? "INDOOR"
      : sourceItem.productCategory.startsWith("OUTDOOR_") ? "OUTDOOR" : "STRUCTURAL"),
    specificationCode: sourceItem.specificationCode ?? initialSpecification?.productCode,
    specificationProductName: sourceItem.specificationProductName ?? initialSpecification?.productName,
    specificationFinishedWidthMm: sourceItem.specificationFinishedWidthMm
      ?? (initialSpecification ? String(initialSpecification.finishedWidthMm ?? "") : ""),
    productApplication: sourceItem.productApplication ?? "",
  } : {
    id: `item-${Date.now()}`, profileCode: "", productDirection: "", productCategory: "", woodSpecies: "", structureType: "", coreMaterial: "",
    specificationCode: initialSpecification?.productCode ?? "",
    specificationProductName: initialSpecification?.productName ?? "",
    specificationFinishedWidthMm: "",
    productApplication: "", customDimensions: false, thicknessMm: "", widthMm: "", lengthMm: "", quantity: "1", quantityUnit: "m²",
    finishingOption: "FINISHED", subFramePackage: "NONE", businessMultiplier: "1.00", notes: "", internalNotes: "", coastalEnvironment: false,
  });
  const [selectedSourceWoodMaterial, setSelectedSourceWoodMaterial] = useState(() =>
    initialSpecification ? normalizeTdswSourceLabel(initialSpecification.woodMaterial) : "");
  const [selectedSourceFinishLayer, setSelectedSourceFinishLayer] = useState(() =>
    initialSpecification ? normalizeTdswSourceLabel(initialSpecification.finishLayer) : "");
  useEscapeKey(onClose);

  const isTdswDirection = draft.productDirection === "INDOOR" || draft.productDirection === "OUTDOOR";
  const categorySpecifications = specifications.filter((specification) => isTdswDirection
    ? specification.productCategory.startsWith(`${draft.productDirection}_`)
    : specification.productCategory === draft.productCategory);
  const specificationNames = [...new Set(categorySpecifications.map((specification) => specification.productName))];
  const effectiveSpecificationProductName = uniqueOptionDefault(specificationNames, draft.specificationProductName) ?? "";
  const productSpecificationProfiles = categorySpecifications.filter((specification) =>
    specification.productName === effectiveSpecificationProductName);
  const specificationCodeProfiles = uniqueTdswProductSpecifications(productSpecificationProfiles);
  const effectiveSpecificationCode = uniqueOptionDefault(
    specificationCodeProfiles.map((specification) => specification.productCode),
    draft.specificationCode ?? "",
  ) ?? "";
  const selectedSpecificationAnchor = productSpecificationProfiles.find((specification) =>
    specification.productCode === effectiveSpecificationCode);
  const allCategoryProfiles = profiles.filter((profile) => profile.productCategory ===
    (isTdswDirection ? selectedSpecificationAnchor?.productCategory ?? draft.productCategory : draft.productCategory));
  const selectedSpecificationImageProfiles = selectedSpecificationAnchor
    ? productSpecificationProfiles.filter((specification) =>
      specification.productCode === selectedSpecificationAnchor.productCode)
    : [];
  const sourceWoodMaterials = [...new Set(selectedSpecificationImageProfiles
    .map((specification) => normalizeTdswSourceLabel(specification.woodMaterial)).filter(Boolean))];
  const effectiveSourceWoodMaterial = uniqueOptionDefault(sourceWoodMaterials, selectedSourceWoodMaterial);
  const sourceFinishLayers = [...new Set(selectedSpecificationImageProfiles
    .filter((specification) => !effectiveSourceWoodMaterial
      || normalizeTdswSourceLabel(specification.woodMaterial) === effectiveSourceWoodMaterial)
    .map((specification) => normalizeTdswSourceLabel(specification.finishLayer)).filter(Boolean))];
  const effectiveSourceFinishLayer = uniqueOptionDefault(sourceFinishLayers, selectedSourceFinishLayer);
  const sourceVariantProfiles = selectedSpecificationImageProfiles.filter((specification) =>
    (!effectiveSourceWoodMaterial || normalizeTdswSourceLabel(specification.woodMaterial) === effectiveSourceWoodMaterial)
    && (!effectiveSourceFinishLayer || normalizeTdswSourceLabel(specification.finishLayer) === effectiveSourceFinishLayer));
  const selectedTreatmentOptions = [...new Set(sourceVariantProfiles.flatMap(tdswSupportedTreatments))];
  const effectiveTreatment = uniqueOptionDefault(selectedTreatmentOptions, draft.treatmentOption ?? "");
  const sourceThicknessOptions = [...new Set(sourceVariantProfiles.flatMap((specification) =>
    specification.thicknessMm === null ? [] : [String(specification.thicknessMm)]))]
    .sort((left, right) => Number(left) - Number(right));
  const effectiveSourceThickness = uniqueOptionDefault(sourceThicknessOptions,
    draft.thicknessMm && sourceThicknessOptions.includes(draft.thicknessMm) ? draft.thicknessMm : "");
  const sourceProfilesAfterThickness = effectiveSourceThickness
    ? sourceVariantProfiles.filter((specification) => String(specification.thicknessMm) === effectiveSourceThickness)
    : [];
  const sourceFinishedWidthOptions = [...new Set(sourceProfilesAfterThickness.flatMap((specification) =>
    specification.finishedWidthMm === null ? [] : [String(specification.finishedWidthMm)]))]
    .sort((left, right) => Number(left) - Number(right));
  const effectiveSourceFinishedWidth = uniqueOptionDefault(sourceFinishedWidthOptions,
    draft.specificationFinishedWidthMm && sourceFinishedWidthOptions.includes(draft.specificationFinishedWidthMm)
      ? draft.specificationFinishedWidthMm : "");
  const sourceProfilesAfterFinishedWidth = effectiveSourceFinishedWidth
    ? sourceProfilesAfterThickness.filter((specification) => String(specification.finishedWidthMm) === effectiveSourceFinishedWidth)
    : [];
  const sourceOverallWidthOptions = [...new Set(sourceProfilesAfterFinishedWidth.flatMap((specification) =>
    specification.overallWidthMm === null ? [] : [String(specification.overallWidthMm)]))]
    .sort((left, right) => Number(left) - Number(right));
  const effectiveSourceOverallWidth = uniqueOptionDefault(sourceOverallWidthOptions,
    draft.widthMm && sourceOverallWidthOptions.includes(draft.widthMm) ? draft.widthMm : "");
  const sourceProfilesAfterOverallWidth = effectiveSourceOverallWidth
    ? sourceProfilesAfterFinishedWidth.filter((specification) => String(specification.overallWidthMm) === effectiveSourceOverallWidth)
    : [];
  const sourceLengthOptions = [...new Set(sourceProfilesAfterOverallWidth.flatMap((specification) =>
    tdswSpecificationLengthChoices(specification).map(String)))]
    .sort((left, right) => Number(left) - Number(right));
  const effectiveSourceLength = uniqueOptionDefault(sourceLengthOptions,
    draft.lengthMm && sourceLengthOptions.includes(draft.lengthMm) ? draft.lengthMm : "");
  const resolvedDimensionProfiles = effectiveSourceLength
    ? sourceProfilesAfterOverallWidth.filter((specification) =>
      tdswSpecificationLengthChoices(specification).includes(Number(effectiveSourceLength)))
    : [];
  const selectedSurfaceOptions = [...new Set(resolvedDimensionProfiles.flatMap((specification) =>
    specification.surfaceOptions.map(normalizeTdswSourceLabel)).filter(Boolean))];
  const effectiveSurfaceFinish = uniqueOptionDefault(selectedSurfaceOptions, draft.surfaceFinish ?? "");
  const resolvedSourceProfiles = resolvedDimensionProfiles;
  const databaseFinishingOptions = [...new Set(resolvedDimensionProfiles.flatMap((specification) =>
    (specification.costingProfiles ?? [])
      .filter((mapping) => mapping.mappedLengthMm === Number(effectiveSourceLength))
      .map((mapping) => mapping.finishingOption)))];
  const requestedDatabaseFinishing = draft.finishingOption === "UNFINISHED" ? "UNFINISHED"
    : draft.finishingOption ? "FINISHED" : "";
  const effectiveDatabaseFinishing = uniqueOptionDefault(databaseFinishingOptions, requestedDatabaseFinishing);
  const mappedSpecificationProfiles = allCategoryProfiles.filter((profile) =>
    resolvedDimensionProfiles.some((specification) => (specification.costingProfiles ?? []).some((mapping) =>
      mapping.profileCode === profile.profileCode
      && mapping.profileVersion === profile.profileVersion
      && mapping.mappedLengthMm === Number(effectiveSourceLength)
      && mapping.finishingOption === effectiveDatabaseFinishing)));
  const selectedCostingProfile = profiles.find((profile) => profile.profileCode === draft.profileCode);
  const selectedSpecification = resolvedSourceProfiles.find((specification) =>
    selectedCostingProfile && costingProfileMatchesSpecification(selectedCostingProfile, specification))
    ?? resolvedSourceProfiles.find((specification) => specification.productCode === effectiveSpecificationCode)
    ?? (resolvedSourceProfiles.length === 1 ? resolvedSourceProfiles[0] : undefined);
  const categoryProfiles = isTdswDirection
    ? mappedSpecificationProfiles
    : selectedSpecificationImageProfiles.length
      ? allCategoryProfiles.filter((profile) => resolvedSourceProfiles.some((specification) =>
        costingProfileMatchesSpecification(profile, specification)))
      : allCategoryProfiles;
  const selectedProfile = profiles.find((profile) => profile.profileCode === draft.profileCode);
  const unchangedUnmappedLegacyItem = Boolean(initialItem && !draft.specificationCode
    && draft.profileCode === initialItem.profileCode && draft.productCategory === initialItem.productCategory);
  const requiresTdswSourceSelection = isTdswDirection && !unchangedUnmappedLegacyItem;
  const representativeProfile = resolveRepresentativeProfileCode({
    selectedProfile,
    productProfiles: categoryProfiles,
    productCategory: draft.productCategory,
    woodSpecies: draft.woodSpecies,
    structureType: draft.structureType,
  });
  const quantityProfile = selectedProfile ?? categoryProfiles[0] ?? null;
  const quantityPresentation = salesQuantityPresentationForTdswProduct(quantityProfile);
  const quantityUnit = isTdswDirection
    ? selectedProfile?.unit ?? categoryProfiles[0]?.unit ?? ""
    : salesUnitForTdswProduct(quantityProfile) || "m²";
  const quantityUnitOptions = [quantityUnit];
  const woodOptions = profileWoodChoices(categoryProfiles);
  const selectedWoodChoice = selectedProfile ? profileWoodChoiceKey(selectedProfile)
    : uniqueOptionDefault(woodOptions.map((option) => option.value), draft.woodSpecies);
  const woodProfiles = categoryProfiles.filter((profile) => profileWoodChoiceKey(profile) === selectedWoodChoice);
  const unknownWoodProfile = woodProfiles.find((profile) => profileWoodOption(profile) === "__UNSPECIFIED__");
  const structureOptions = [...new Set(woodProfiles.map(profileStructureOption))];
  const effectiveStructure = uniqueOptionDefault(structureOptions, draft.structureType);
  const structureProfiles = woodProfiles.filter((profile) => profileStructureOption(profile) === effectiveStructure);
  const coreOptions = [...new Set(structureProfiles.map((profile) => profile.coreMaterial))];
  const hasSelectableCore = coreOptions.some(hasSeparateCoreChoice);
  const separateCoreOptions = coreOptions.filter(hasSeparateCoreChoice);
  const selectedCoreMaterial = selectedProfile
    ? selectedProfile.coreMaterial
    : uniqueOptionDefault(coreOptions, draft.coreMaterial);
  const coreProfiles = structureProfiles.filter((profile) => profile.coreMaterial === selectedCoreMaterial);
  const constructionOptions = constructionVariants(coreProfiles);
  const selectedConstruction = selectedProfile ? profileConstructionVariant(selectedProfile)
    : uniqueOptionDefault(constructionOptions, draft.constructionVariant);
  const constructionProfiles = coreProfiles.filter((profile) => profileConstructionVariant(profile) === selectedConstruction);
  const thermalOptions = [...new Set(constructionProfiles.map((profile) => profile.thermalProcess
    ?? profileThermalProcess({ productName: profile.productName })))].sort();
  const effectiveThermalProcess = selectedProfile
    ? selectedProfile.thermalProcess ?? profileThermalProcess({ productName: selectedProfile.productName })
    : uniqueOptionDefault(thermalOptions, draft.thermalProcess);
  const dimensionsProfiles = constructionProfiles.filter((profile) => (profile.thermalProcess
    ?? profileThermalProcess({ productName: profile.productName })) === effectiveThermalProcess).slice().sort(compareProfilesByDimensions);
  const dimensionGroups = groupProfilesByDimensionsForFinish(dimensionsProfiles, "");
  const standardDimensionProfiles = dimensionsProfiles.filter(hasStandardDimensions);
  const selectedThickness = selectedProfile?.thicknessMm ?? (Number(draft.thicknessMm) || null);
  const selectedWidth = selectedProfile?.widthMm ?? (Number(draft.widthMm) || null);
  const thicknessOptions = [...new Set(standardDimensionProfiles.filter((profile) =>
    (selectedWidth === null || profile.widthMm === selectedWidth)
      && (draft.lengthMm === "" || profile.lengthMm === (Number(draft.lengthMm) || null)))
    .map((profile) => profile.thicknessMm).filter((value): value is number => value !== null))].sort((a, b) => a - b);
  const effectiveThickness = uniqueValueDefault(thicknessOptions, selectedThickness);
  const widthOptions = [...new Set(standardDimensionProfiles.filter((profile) => (effectiveThickness === undefined || profile.thicknessMm === effectiveThickness)
    && (draft.lengthMm === "" || profile.lengthMm === (Number(draft.lengthMm) || null)))
    .map((profile) => profile.widthMm).filter((value): value is number => value !== null))].sort((a, b) => a - b);
  const effectiveWidth = uniqueValueDefault(widthOptions, selectedWidth);
  const lengthOptions = [...new Set(standardDimensionProfiles.filter((profile) => (effectiveThickness === undefined || profile.thicknessMm === effectiveThickness)
    && (effectiveWidth === undefined || profile.widthMm === effectiveWidth))
    .map((profile) => profile.lengthMm))].sort((a, b) => (a ?? 0) - (b ?? 0));
  const lengthOptionValues = lengthOptions.map((value) => value === null ? "__PER_UNIT__" : String(value));
  const effectiveLengthOption = uniqueOptionDefault(lengthOptionValues, draft.lengthMm);
  const effectiveLength = effectiveLengthOption === "__PER_UNIT__"
    ? null
    : effectiveLengthOption ? Number(effectiveLengthOption) : undefined;
  const selectedDimensionGroup = dimensionGroups.find((group) => group.profiles.some((profile) =>
    effectiveLengthOption !== ""
      && profile.thicknessMm === effectiveThickness && profile.widthMm === effectiveWidth
      && profile.lengthMm === effectiveLength)) ?? null;
  const dimensionFinishScope = draft.thicknessMm && draft.widthMm && draft.lengthMm !== ""
    ? dimensionsProfiles.filter((profile) => profile.thicknessMm === Number(draft.thicknessMm)
      && profile.widthMm === Number(draft.widthMm)
      && profile.lengthMm === (draft.lengthMm === "__PER_UNIT__" ? null : Number(draft.lengthMm)))
    : dimensionsProfiles;
  const supportedFinishingOptions = isTdswDirection
    ? databaseFinishingOptions.flatMap((option) => option === "FINISHED"
      ? ["FINISHED", "FINISHED_WITH_ACCESSORIES"] as const
      : ["UNFINISHED"] as const)
    : availableFinishingOptions(dimensionFinishScope);
  const itemLengthHint = salesLengthStepHint(selectedProfile ?? dimensionFinishScope[0] ?? quantityProfile);

  useEffect(() => {
    if (!requiresTdswSourceSelection) return;
    const configuredProfiles = categoryProfiles.filter((profile) => profile.isConfigured);
    if (configuredProfiles.length === 1) {
      const profile = configuredProfiles[0];
      if (draft.profileCode !== profile.profileCode || draft.profileVersion !== profile.profileVersion) {
        setDraft((item) => ({
          ...item,
          profileCode: profile.profileCode,
          profileVersion: profile.profileVersion,
          specificationFinishedWidthMm: effectiveSourceFinishedWidth,
          quantityUnit: profile.unit ?? "",
        }));
      }
    }
  }, [requiresTdswSourceSelection, draft.profileCode, draft.profileVersion, categoryProfiles.map((profile) =>
    `${profile.profileCode}@${profile.profileVersion}`).join("|"), effectiveSourceFinishedWidth]);

  function useProfile(profile: ProductProfileOption, finishingOption?: AdditionalQuoteItem["finishingOption"],
    sourceSpecifications = resolvedSourceProfiles) {
    const sourceSpecification = sourceSpecifications.find((specification) =>
      costingProfileMatchesSpecification(profile, specification));
    setDraft((item) => ({
      ...item,
      profileCode: profile.profileCode,
      ...(sourceSpecification ? { specificationCode: sourceSpecification.productCode } : {}),
      productCategory: profile.productCategory,
      woodSpecies: profileWoodOption(profile),
      structureType: profileStructureOption(profile),
      coreMaterial: profile.coreMaterial,
      thermalProcess: profile.thermalProcess ?? profileThermalProcess({ productName: profile.productName }),
      constructionVariant: profileConstructionVariant(profile),
      thicknessMm: String(profile.thicknessMm ?? ""),
      widthMm: String(profile.widthMm ?? ""),
      lengthMm: String(profile.lengthMm ?? ""),
      customDimensions: false,
      quantityUnit: salesUnitForTdswProduct(profile) || item.quantityUnit || "m²",
      ...(finishingOption ? { finishingOption }
        : profile.finishType === "NONE" ? { finishingOption: "UNFINISHED" as const }
          : profile.finishType === "FINISHED" ? { finishingOption: "FINISHED" as const } : {}),
      ...(finishingOption && finishingOption !== "FINISHED_WITH_ACCESSORIES"
        ? { subFramePackage: "NONE", coastalEnvironment: false } : {}),
    }));
  }

  function chooseSpecification(productCode: string) {
    const specification = specificationCodeProfiles.find((entry) => entry.productCode === productCode);
    if (!specification) return;
    const sourceProfiles = productSpecificationProfiles.filter((entry) =>
      entry.productCode === productCode);
    const sourceTreatments = [...new Set(sourceProfiles.flatMap(tdswSupportedTreatments))];
    const sourceSurfaces = [...new Set(sourceProfiles.flatMap((entry) =>
      entry.surfaceOptions.map(normalizeTdswSourceLabel)).filter(Boolean))];
    setDraft((item) => ({
      ...item,
      specificationCode: specification.productCode,
      specificationProductName: specification.productName,
      productApplication: "",
      productCategory: specification.productCategory,
      profileCode: "",
      treatmentOption: uniqueOptionDefault(sourceTreatments, item.treatmentOption ?? ""),
      surfaceFinish: uniqueOptionDefault(sourceSurfaces, item.surfaceFinish ?? ""),
      thicknessMm: "",
      widthMm: "",
      specificationFinishedWidthMm: "",
      lengthMm: "",
      finishingOption: "",
      subFramePackage: "NONE",
    }));
    setSelectedSourceWoodMaterial("");
    setSelectedSourceFinishLayer("");
  }

  function changeFinishing(option: AdditionalQuoteItem["finishingOption"]) {
    if (isTdswDirection) {
      const databaseOption = option === "UNFINISHED" ? "UNFINISHED" : "FINISHED";
      if (!databaseFinishingOptions.includes(databaseOption)) return;
      setDraft((item) => ({ ...item, finishingOption: option,
        subFramePackage: option === "FINISHED_WITH_ACCESSORIES" ? item.subFramePackage : "NONE" }));
      return;
    }
    const candidates = dimensionFinishScope;
    const matching = matchingFinishProfiles(candidates, option);
    if (matching.length === 0) return;
    const exact = draft.thicknessMm && draft.widthMm && draft.lengthMm !== ""
      ? matching.find((profile) => profile.thicknessMm === Number(draft.thicknessMm)
        && profile.widthMm === Number(draft.widthMm)
        && profile.lengthMm === (draft.lengthMm === "__PER_UNIT__" ? null : Number(draft.lengthMm)))
      : undefined;
    if (exact) useProfile(exact, option);
    else setDraft((item) => ({ ...item, profileCode: "", finishingOption: option,
      subFramePackage: option === "FINISHED_WITH_ACCESSORIES" ? item.subFramePackage : "NONE",
      coastalEnvironment: option === "FINISHED_WITH_ACCESSORIES" ? item.coastalEnvironment : false }));
  }

  function changeCategory(category: string) {
    const nextProfiles = profiles.filter((profile) => profile.productCategory === category);
    if (!nextProfiles.length) return;
    setSelectedSourceWoodMaterial("");
    setSelectedSourceFinishLayer("");
    setDraft((item) => ({ ...item, productDirection: "STRUCTURAL", profileCode: "", specificationCode: "", specificationProductName: "", productApplication: "", productCategory: category, woodSpecies: "", structureType: "", coreMaterial: "", thermalProcess: "",
      thicknessMm: "", widthMm: "", lengthMm: "", customDimensions: false,
      specificationFinishedWidthMm: "",
      constructionVariant: undefined,
      finishingOption: "", subFramePackage: "NONE", coastalEnvironment: false }));
  }

  function changeDirection(direction: string) {
    setSelectedSourceWoodMaterial("");
    setSelectedSourceFinishLayer("");
    setDraft((item) => ({ ...item, productDirection: direction, productCategory: "", specificationCode: "", specificationProductName: "", productApplication: "",
      treatmentOption: "", surfaceFinish: "", profileCode: "", woodSpecies: "", structureType: "", coreMaterial: "", thermalProcess: "",
      thicknessMm: "", widthMm: "", lengthMm: "", customDimensions: false, constructionVariant: undefined,
      specificationFinishedWidthMm: "",
      finishingOption: "", subFramePackage: "NONE", coastalEnvironment: false }));
  }

  function clearDimensionChoice(patch: Partial<AdditionalQuoteItem>) {
    setDraft((item) => ({ ...item, ...patch, profileCode: "" }));
  }

  function selectLength(value: string) {
    const nextLength = value;
    const hasConfirmedDimensions = Boolean(draft.thicknessMm && draft.widthMm);
    const exactProfiles = hasConfirmedDimensions
      ? standardDimensionProfiles.filter((profile) => profile.thicknessMm === Number(draft.thicknessMm)
        && profile.widthMm === Number(draft.widthMm)
        && profile.lengthMm === (nextLength === "__PER_UNIT__" ? null : Number(nextLength)))
      : [];
    const nextFinishingOption = hasConfirmedDimensions
      ? uniqueOptionDefault(availableFinishingOptions(exactProfiles), draft.finishingOption)
      : draft.finishingOption;
    setDraft((item) => ({
      ...item,
      lengthMm: nextLength,
      profileCode: "",
      finishingOption: nextFinishingOption,
      subFramePackage: nextFinishingOption === "FINISHED_WITH_ACCESSORIES" ? item.subFramePackage : "NONE",
    }));
    if (!nextFinishingOption) return;
    const matching = matchingFinishProfiles(exactProfiles, nextFinishingOption);
    const profile = matching.find((candidate) => candidate.isConfigured) ?? matching[0];
    if (profile) useProfile(profile, nextFinishingOption);
  }

  const thicknessOptionsKey = JSON.stringify(thicknessOptions);
  const widthOptionsKey = JSON.stringify(widthOptions);
  const lengthOptionsKey = JSON.stringify(lengthOptionValues);
  useEffect(() => {
    if (!isTdswDirection) return;
    const selectedProductStillValid = specificationNames.includes(draft.specificationProductName ?? "");
    if (!selectedProductStillValid && specificationNames.length === 1) {
      setDraft((item) => ({ ...item, specificationProductName: specificationNames[0], specificationCode: "" }));
      return;
    }
    if (draft.specificationProductName && !selectedProductStillValid) {
      setDraft((item) => ({ ...item, specificationProductName: "", specificationCode: "", profileCode: "" }));
      return;
    }
    const codes = productSpecificationProfiles.map((specification) => specification.productCode);
    if (!codes.includes(draft.specificationCode ?? "") && specificationCodeProfiles.length === 1) {
      chooseSpecification(specificationCodeProfiles[0].productCode);
    } else if (draft.specificationCode && !codes.includes(draft.specificationCode)) {
      setDraft((item) => ({ ...item, specificationCode: "", profileCode: "" }));
    }
  }, [isTdswDirection, draft.productCategory, draft.productDirection, draft.specificationProductName, draft.specificationCode,
    specificationNames.join("|"), productSpecificationProfiles.map((specification) => specification.productCode).join("|"),
    specificationCodeProfiles.map((specification) => specification.productCode).join("|")]);

  useEffect(() => {
    if (draft.customDimensions || selectedProfile) return;

    const nextThickness = uniqueValueDefault(thicknessOptions, selectedThickness);
    if (nextThickness !== undefined && nextThickness !== selectedThickness) {
      setDraft((item) => ({ ...item, thicknessMm: String(nextThickness), widthMm: "", lengthMm: "", profileCode: "" }));
      return;
    }

    const nextWidth = uniqueValueDefault(widthOptions, selectedWidth);
    if (nextWidth !== undefined && nextWidth !== selectedWidth) {
      setDraft((item) => ({ ...item, widthMm: String(nextWidth), lengthMm: "", profileCode: "" }));
      return;
    }

    const nextLength = uniqueOptionDefault(lengthOptionValues, draft.lengthMm);
    if (nextLength && nextLength !== draft.lengthMm) selectLength(nextLength);
  }, [draft.customDimensions, draft.thicknessMm, draft.widthMm, draft.lengthMm, draft.finishingOption,
    selectedProfile?.profileCode, selectedThickness, selectedWidth, thicknessOptionsKey, widthOptionsKey, lengthOptionsKey]);

  useEffect(() => {
    if (draft.finishingOption && supportedFinishingOptions.includes(draft.finishingOption)) return;
    if (supportedFinishingOptions.length === 1) changeFinishing(supportedFinishingOptions[0]);
  }, [draft.finishingOption, draft.thicknessMm, draft.widthMm, draft.lengthMm, draft.customDimensions,
    supportedFinishingOptions.join("|")]);

  useEffect(() => {
    const treatmentOption = uniqueOptionDefault(selectedTreatmentOptions, draft.treatmentOption ?? "") ?? "";
    const surfaceFinish = uniqueOptionDefault(selectedSurfaceOptions, draft.surfaceFinish ?? "") ?? "";
    if (treatmentOption !== (draft.treatmentOption ?? "") || surfaceFinish !== (draft.surfaceFinish ?? "")) {
      setDraft((item) => ({ ...item, treatmentOption, surfaceFinish }));
    }
  }, [selectedTreatmentOptions.join("|"), selectedSurfaceOptions.join("|"), draft.treatmentOption, draft.surfaceFinish]);

  function save() {
    const finishingOption = draft.finishingOption || effectiveDatabaseFinishing || "FINISHED";
    const resolvedProfile = selectedProfile
      ?? (mappedSpecificationProfiles.filter((profile) => profile.isConfigured).length === 1
        ? mappedSpecificationProfiles.find((profile) => profile.isConfigured)
        : undefined);
    if (!resolvedProfile?.profileCode && !draft.profileCode) return;
    if (!isValidTdswSalesQuantity(Number(draft.quantity), quantityProfile ?? resolvedProfile)) return;
    if (requiresTdswSourceSelection && (!selectedSpecification || !effectiveDatabaseFinishing
      || (selectedTreatmentOptions.length > 0 && !selectedTreatmentOptions.includes(effectiveTreatment)))) return;
    if (WORKBOOK_SPECIFICATION_CATEGORIES.has(draft.productCategory) && !draft.specificationCode && !unchangedUnmappedLegacyItem) return;
    if (draft.finishingOption === "FINISHED_WITH_ACCESSORIES" && draft.subFramePackage === "NONE") return;
    if (draft.customDimensions && [draft.thicknessMm, draft.widthMm, draft.lengthMm].some((value) => !Number.isFinite(Number(value)) || Number(value) <= 0)) return;
    onSave({ ...draft,
      profileCode: resolvedProfile?.profileCode || draft.profileCode,
      profileVersion: resolvedProfile?.profileVersion,
      productCategory: selectedSpecification?.productCategory ?? draft.productCategory,
      specificationProductName: selectedSpecification?.productName ?? draft.specificationProductName,
      specificationCode: selectedSpecification?.productCode ?? draft.specificationCode,
      specificationFinishedWidthMm: requiresTdswSourceSelection
        ? effectiveSourceFinishedWidth : draft.specificationFinishedWidthMm,
      productApplication: undefined,
      treatmentOption: requiresTdswSourceSelection ? effectiveTreatment : draft.treatmentOption,
      surfaceFinish: requiresTdswSourceSelection ? effectiveSurfaceFinish : draft.surfaceFinish,
      quantityUnit,
      notes: draft.notes?.trim() ?? "", internalNotes: draft.internalNotes?.trim() ?? "", finishingOption });
  }

  const finishingOptions = [
    ["UNFINISHED", "Ván mộc", "Không tính chi phí sơn"],
    ["FINISHED", "Sơn hoàn thiện", ""],
    ["FINISHED_WITH_ACCESSORIES", "Sơn + vật tư phụ", "Kèm gói thi công"],
  ] as const;
  const resolvedProfileForSave = selectedProfile
    ?? (mappedSpecificationProfiles.filter((profile) => profile.isConfigured).length === 1
      ? mappedSpecificationProfiles.find((profile) => profile.isConfigured)
      : undefined);
  const canSaveTdswItem = Boolean(requiresTdswSourceSelection && selectedSpecification
    && effectiveDatabaseFinishing
    && (resolvedProfileForSave?.profileCode || draft.profileCode)
    && (selectedTreatmentOptions.length === 0 || selectedTreatmentOptions.includes(effectiveTreatment))
    && isValidTdswSalesQuantity(Number(draft.quantity), resolvedProfileForSave));

  return <div className="sales-form fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/40 p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="item-detail-title" className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="app-modal-header">
        <h2 id="item-detail-title" className="font-semibold text-slate-900">{initialItem ? "Chỉnh sửa hạng mục" : `Thêm hạng mục ${itemNumber}`}</h2>
        <button type="button" onClick={onClose} aria-label="Đóng" title="Đóng" className="rounded-lg border p-2"><ActionIcon name="close"/></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
          <label className="text-sm font-medium sm:col-span-2"><span className="inline-flex items-center gap-1">Chủng loại<RequiredMark/><HelpTooltip text="Chọn trong nhà hoặc ngoài nhà theo yêu cầu khách hàng."/></span><select value={draft.productDirection ?? ""} onChange={(event) => changeDirection(event.target.value)} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${draft.productDirection ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn chủng loại</option><option value="INDOOR">Interior · Trong nhà</option><option value="OUTDOOR">Outdoor · Ngoài nhà</option>{draft.productDirection === "STRUCTURAL" && <option value="STRUCTURAL">Cấu kiện gỗ</option>}</select></label>
          {draft.productDirection === "STRUCTURAL" && <label className="text-sm font-medium sm:col-span-2">Dòng sản phẩm<RequiredMark/><select value={draft.productCategory} onChange={(event) => changeCategory(event.target.value)} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${draft.productCategory ? "text-slate-900" : "text-slate-400"}`}><option value="">Chọn dòng sản phẩm</option>{categoryOptions.filter((category) => !WORKBOOK_SPECIFICATION_CATEGORIES.has(category)).map((category) => <option key={category} value={category}>{salesDisplayCategory(category)}</option>)}</select></label>}
          {isTdswDirection && <section className="sm:col-span-2 rounded-lg border border-sky-100 bg-sky-50/30 p-3">
            <label className="block text-sm font-medium"><span className="inline-flex items-center gap-1">Sản phẩm<RequiredMark/><HelpTooltip text="Chỉ hiện sản phẩm thuộc chủng loại đã chọn."/></span>
              {specificationNames.length === 1
                ? <SingleChoiceValue value={specificationNames[0]}/>
                : <select value={draft.specificationProductName ?? ""} onChange={(event) => {
                    setSelectedSourceWoodMaterial("");
                    setSelectedSourceFinishLayer("");
                    setDraft((item) => ({ ...item, specificationProductName: event.target.value, specificationCode: "", treatmentOption: "", surfaceFinish: "", productApplication: "", profileCode: "" }));
                  }} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                    <option value="" disabled hidden>Chọn sản phẩm</option>
                    {specificationNames.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>}
            </label>
            {effectiveSpecificationProductName && <label className="mt-3 block text-sm font-medium"><span className="inline-flex items-center gap-1">Mã quy cách<RequiredMark/><HelpTooltip text="Chọn đúng mã sản phẩm trong danh mục quy cách đã lưu trong database."/></span>
              {specificationCodeProfiles.length === 1
                ? <SingleChoiceValue value={specificationCodeProfiles[0].productCode}/>
                : <select aria-label="Mã quy cách" value={selectedSpecificationAnchor?.productCode ?? ""} onChange={(event) => chooseSpecification(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                    <option value="" disabled hidden>Chọn mã quy cách</option>
                    {specificationCodeProfiles.map((specification) => <option key={specification.productCode} value={specification.productCode}>{specification.productCode}</option>)}
                  </select>}
            </label>}
            {selectedSpecificationImageProfiles[0] && <div className="mt-3 flex min-h-20 w-full max-w-md items-center justify-center overflow-hidden rounded border border-slate-200 bg-white p-2 text-center text-xs text-slate-500">
              {selectedSpecificationImageProfiles[0].imageSrc
                ? <img src={selectedSpecificationImageProfiles[0].imageSrc} alt={`Profile ${specificationImageLabel(selectedSpecificationImageProfiles[0])}`} className="max-h-32 w-full object-contain"/>
                : "Chưa có ảnh"}
            </div>}
            {!requiresTdswSourceSelection && draft.specificationCode && !categoryProfiles.length && <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Chưa có hồ sơ giá/BOM được liên kết chính xác với mã profile này. Không thể tính giá.</p>}
            {requiresTdswSourceSelection && effectiveSourceLength && databaseFinishingOptions.length === 0
              && <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Chưa có bảng giá SQL cho quy cách này.</p>}
            {requiresTdswSourceSelection && effectiveSourceLength && databaseFinishingOptions.length > 1
              && !effectiveDatabaseFinishing
              && <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Cần xác nhận một trong các phương án giá khả dụng.</p>}
            {requiresTdswSourceSelection && mappedSpecificationProfiles.length > 1
              && <p role="status" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">Có nhiều hồ sơ giá khớp quy cách. Cần xử lý ánh xạ trước khi báo giá.</p>}
            {requiresTdswSourceSelection && effectiveSourceLength && effectiveDatabaseFinishing && mappedSpecificationProfiles.length === 0
              && <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Mã quy cách này chưa có hồ sơ giá trong database khớp quy cách và phương án hoàn thiện; không thể tính giá.</p>}
            {requiresTdswSourceSelection && resolvedProfileForSave?.isConfigured
              && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">Đã có dữ liệu giá trong database cho {resolvedProfileForSave.catalogProductCode ?? resolvedProfileForSave.profileCode}; hạng mục có thể lưu và tính giá.</p>}
            {selectedSpecificationImageProfiles.length > 0 && <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium"><span className="inline-flex items-center gap-1">Chủng loại gỗ<RequiredMark/><HelpTooltip text="Chỉ hiện vật liệu thuộc mã ảnh đã chọn."/></span>
                {sourceWoodMaterials.length === 1
                  ? <SingleChoiceValue value={sourceWoodMaterials[0]}/>
                  : sourceWoodMaterials.length > 1
                    ? <select value={effectiveSourceWoodMaterial ?? ""} onChange={(event) => {
                        setSelectedSourceWoodMaterial(event.target.value);
                        setSelectedSourceFinishLayer("");
                        setDraft((item) => ({ ...item, profileCode: "", treatmentOption: "", surfaceFinish: "", productApplication: "", thicknessMm: "", widthMm: "", specificationFinishedWidthMm: "", lengthMm: "" }));
                      }} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                        <option value="" disabled hidden>Chọn chủng loại gỗ</option>
                        {sourceWoodMaterials.map((material) => <option key={material} value={material}>{material}</option>)}
                      </select>
                    : <span className="mt-1.5 block text-sm text-slate-500">Chưa có lựa chọn chủng loại gỗ.</span>}
              </label>
              {effectiveSourceWoodMaterial && <label className="text-sm font-medium"><span className="inline-flex items-center gap-1">Lớp phủ hoàn thiện<RequiredMark/><HelpTooltip text="Danh sách theo vật liệu gỗ và mã ảnh đã chọn."/></span>
                {sourceFinishLayers.length === 1
                  ? <SingleChoiceValue value={sourceFinishLayers[0]}/>
                  : sourceFinishLayers.length > 1
                    ? <select value={effectiveSourceFinishLayer ?? ""} onChange={(event) => {
                        setSelectedSourceFinishLayer(event.target.value);
                        setDraft((item) => ({ ...item, profileCode: "", treatmentOption: "", surfaceFinish: "", productApplication: "", thicknessMm: "", widthMm: "", specificationFinishedWidthMm: "", lengthMm: "" }));
                      }} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                        <option value="" disabled hidden>Chọn lớp phủ hoàn thiện</option>
                        {sourceFinishLayers.map((layer) => <option key={layer} value={layer}>{layer}</option>)}
                      </select>
                    : <span className="mt-1.5 block text-sm text-slate-500">Chưa có lựa chọn lớp phủ.</span>}
              </label>}
              {selectedSpecificationImageProfiles.length > 0 && <fieldset className="mt-3 rounded-lg border border-slate-200 bg-white p-3 sm:col-span-2">
                <legend className="px-1 text-sm font-semibold">Quy cách</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <SpecificationChoiceField label="Độ dày (mm)"
                    options={sourceThicknessOptions.map((value) => ({ value, label: `${formatDimensionMm(Number(value))} mm` }))}
                    value={effectiveSourceThickness} placeholder="Chọn độ dày"
                    onChange={(value) => setDraft((item) => ({ ...item, thicknessMm: value, widthMm: "", specificationFinishedWidthMm: "", lengthMm: "", profileCode: "" }))}/>
                  {effectiveSourceThickness && <SpecificationChoiceField label="Mặt rộng (mm)"
                    options={sourceFinishedWidthOptions.map((value) => ({ value, label: `${formatDimensionMm(Number(value))} mm` }))}
                    value={effectiveSourceFinishedWidth} placeholder="Chọn mặt rộng"
                    onChange={(value) => setDraft((item) => ({ ...item, widthMm: "", specificationFinishedWidthMm: value, lengthMm: "", profileCode: "" }))}/>}
                  {effectiveSourceFinishedWidth && <SpecificationChoiceField label="Chiều rộng (mm)"
                    options={sourceOverallWidthOptions.map((value) => ({ value, label: `${formatDimensionMm(Number(value))} mm` }))}
                    value={effectiveSourceOverallWidth} placeholder="Chọn chiều rộng"
                    onChange={(value) => setDraft((item) => ({ ...item, widthMm: value, lengthMm: "", profileCode: "" }))}/>}
                  {effectiveSourceOverallWidth && <SpecificationChoiceField label="Chiều dài (m)"
                    options={sourceLengthOptions.map((value) => ({
                      value,
                      label: `${(Number(value) / 1000).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 3 })} m`,
                    }))}
                    value={effectiveSourceLength}
                    onChange={(value) => setDraft((item) => ({ ...item, lengthMm: value, profileCode: "" }))}/>}
                </div>
              </fieldset>}
            </div>}
            {requiresTdswSourceSelection && effectiveSourceLength && <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {selectedTreatmentOptions.length > 0 && <label className="block text-sm font-medium">
                <span className="inline-flex items-center gap-1">Hoàn thiện · Xử lý<RequiredMark/><HelpTooltip text="Công nghệ xử lý áp dụng cho hạng mục này."/></span>
                {selectedTreatmentOptions.length === 1
                  ? <SingleChoiceValue value={tdswTreatmentDisplayLabel(selectedTreatmentOptions[0])}/>
                  : <select value={effectiveTreatment ?? ""} onChange={(event) => setDraft((item) => ({
                      ...item,
                      treatmentOption: event.target.value,
                      surfaceFinish: "",
                      productApplication: "",
                    }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                    <option value="" disabled hidden>Chọn phương án xử lý</option>
                    {selectedTreatmentOptions.map((option) => <option key={option} value={option}>{tdswTreatmentDisplayLabel(option)}</option>)}
                  </select>}
              </label>}
              {selectedSurfaceOptions.length > 0 && <label className="block text-sm font-medium">
                <span className="inline-flex items-center gap-1">Hoàn thiện · Bề mặt<HelpTooltip text="Tùy chọn; không ảnh hưởng mapping hoặc giá. Nếu chọn, hãy dùng giá trị trong danh mục."/></span>
                {selectedSurfaceOptions.length === 1
                  ? <SingleChoiceValue value={selectedSurfaceOptions[0]}/>
                  : <select value={effectiveSurfaceFinish ?? ""} onChange={(event) => setDraft((item) => ({
                      ...item,
                      surfaceFinish: event.target.value,
                      productApplication: "",
                    }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                    {selectedSurfaceOptions.map((surface) => <option key={surface} value={surface}>{surface}</option>)}
                  </select>}
              </label>}

            </div>}
            {!requiresTdswSourceSelection && selectedSpecification && (!selectedTreatmentOptions.includes(effectiveTreatment) || !selectedSurfaceOptions.includes(effectiveSurfaceFinish)) && <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Quy cách nguồn chưa có đủ dữ liệu để tính giá cho công nghệ hoặc bề mặt đã chọn.</p>}
          </section>}
          {!isTdswDirection && woodOptions.length > 1 && <label className="text-sm font-medium">Gỗ mặt<RequiredMark/><select value={selectedWoodChoice} onChange={(event) => clearDimensionChoice({ woodSpecies: event.target.value, structureType: "", coreMaterial: "", thermalProcess: "", constructionVariant: undefined, thicknessMm: "", widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${selectedWoodChoice ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn gỗ mặt</option>{woodOptions.filter((wood) => wood.value !== "__UNSPECIFIED__").map((wood) => <option key={wood.value} value={wood.value}>{wood.label}</option>)}</select>          {unknownWoodProfile && <FieldHint text={unspecifiedWoodNote(unknownWoodProfile) ?? "Cần xác nhận loài gỗ với Kỹ thuật."} />}</label>}
          {!isTdswDirection && structureOptions.length > 1 && <label className="text-sm font-medium">Kết cấu<RequiredMark/><select value={effectiveStructure} onChange={(event) => clearDimensionChoice({ structureType: event.target.value, coreMaterial: "", thermalProcess: "", constructionVariant: undefined, thicknessMm: "", widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${effectiveStructure ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn kết cấu</option>{structureOptions.map((structure) => <option key={structure} value={structure}>{structureChoiceLabel(structure)}</option>)}</select></label>}
          {!isTdswDirection && hasSelectableCore && coreOptions.length > 1 && <label className="text-sm font-medium">Lớp nền / cốt<RequiredMark/><select value={selectedCoreMaterial} onChange={(event) => clearDimensionChoice({ coreMaterial: event.target.value, thermalProcess: "", constructionVariant: undefined, thicknessMm: "", widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${selectedCoreMaterial ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn lớp nền</option>{coreOptions.map((core) => <option key={core} value={core}>{coreMaterialLabel(core)}</option>)}</select></label>}
          {!isTdswDirection && constructionOptions.length > 1 && <label className="text-sm font-medium">Kiểu ghép<RequiredMark/><select value={selectedConstruction} onChange={(event) => clearDimensionChoice({ constructionVariant: event.target.value as ProfileConstructionVariant, thermalProcess: "", thicknessMm: "", widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${selectedConstruction ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn kiểu ghép</option>{constructionOptions.map((variant) => <option key={variant} value={variant}>{profileConstructionVariantLabel(variant)}</option>)}</select></label>}
          {!isTdswDirection && thermalOptions.length > 1 && <label className="text-sm font-medium">Xử lý Thermo<RequiredMark/><FieldHint text="Nếu khách không nêu rõ S/D, xác nhận lựa chọn với Kỹ thuật."/><select value={effectiveThermalProcess} onChange={(event) => clearDimensionChoice({ thermalProcess: event.target.value, thicknessMm: "", widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${effectiveThermalProcess ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn kiểu Thermo</option>{thermalOptions.map((process) => <option key={process} value={process}>{profileThermalLabel(process)}</option>)}</select></label>}
          {!requiresTdswSourceSelection && <div className="sm:col-span-2">
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={!draft.customDimensions} onClick={() => setDraft((item) => ({ ...item, customDimensions: false, ...(selectedProfile ? { thicknessMm: String(selectedProfile.thicknessMm ?? ""), widthMm: String(selectedProfile.widthMm ?? ""), lengthMm: String(selectedProfile.lengthMm ?? "") } : {}) }))} className={`rounded-lg border px-3 py-2 text-sm ${!draft.customDimensions ? "border-orange-300 bg-orange-50 text-orange-800" : "border-slate-200"}`}>Quy cách tiêu chuẩn</button>
              <button type="button" aria-pressed={draft.customDimensions} onClick={() => setDraft((item) => ({ ...item, customDimensions: true }))} className={`rounded-lg border px-3 py-2 text-sm ${draft.customDimensions ? "border-orange-300 bg-orange-50 text-orange-800" : "border-slate-200"}`}>Tùy chỉnh kích thước</button>
            </div>
            {draft.customDimensions ? <fieldset className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3"><legend className="text-sm font-semibold">Chiều dày × Mặt rộng × Chiều dài (mm) · bước 0,1 mm<RequiredMark/></legend>{([["thicknessMm", "Chiều dày"], ["widthMm", "Mặt rộng"], ["lengthMm", "Chiều dài"]] as const).map(([key, label]) => <label key={key} className="text-sm">{label}<RequiredMark/><input type="number" min="0.1" step="0.1" value={draft[key]} onChange={(event) => setDraft((item) => ({ ...item, [key]: event.target.value }))} className="mt-1 w-full rounded-lg border px-3 py-2.5"/></label>)}</fieldset>
              : <div className="mt-3 space-y-3">              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-sm font-medium">Độ dày (mm)<RequiredMark/>{thicknessOptions.length === 1
                  ? <SingleChoiceValue value={formatDimensionMm(thicknessOptions[0])}/>
                  : <select value={selectedProfile?.thicknessMm ?? effectiveThickness ?? ""} onChange={(event) => clearDimensionChoice({ thicknessMm: event.target.value, widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${selectedProfile?.thicknessMm ?? effectiveThickness ? "text-slate-900" : "text-slate-400"}`}><option value="">—</option>{thicknessOptions.map((value) => <option key={value} value={value}>{formatDimensionMm(value)}</option>)}</select>}</label>
                <label className="block text-sm font-medium">Mặt rộng (mm)<RequiredMark/>{widthOptions.length === 1
                  ? <SingleChoiceValue value={formatDimensionMm(widthOptions[0])}/>
                  : <select value={selectedProfile?.widthMm ?? effectiveWidth ?? ""} onChange={(event) => clearDimensionChoice({ widthMm: event.target.value, lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${selectedProfile?.widthMm ?? effectiveWidth ? "text-slate-900" : "text-slate-400"}`}><option value="">—</option>{widthOptions.map((value) => <option key={value} value={value}>{formatDimensionMm(value)}</option>)}</select>}</label>
                <label className="block text-sm font-medium">Chiều dài (mm)<RequiredMark/>{lengthOptions.length === 1
                  ? <SingleChoiceValue value={lengthOptions[0] === null ? `Theo ${selectedProfile?.unit ?? "đơn vị sản phẩm"}` : formatDimensionMm(lengthOptions[0])}/>
                  : <select value={selectedProfile ? (selectedProfile.lengthMm === null ? "__PER_UNIT__" : String(selectedProfile.lengthMm)) : effectiveLengthOption} onChange={(event) => selectLength(event.target.value)} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${effectiveLengthOption ? "text-slate-900" : "text-slate-400"}`}><option value="">—</option>{lengthOptions.map((value) => <option key={value ?? "PER_UNIT"} value={value ?? "__PER_UNIT__"}>{value === null ? `Theo ${selectedProfile?.unit ?? "đơn vị sản phẩm"}` : formatDimensionMm(value)}</option>)}</select>}</label>
              </div>
                {itemLengthHint && <p className="text-xs text-slate-600">{itemLengthHint}</p>}
                {blankWidthReference(selectedProfile ?? dimensionFinishScope[0]) && <p className="text-xs text-slate-600">Mặt rộng phôi gỗ · {blankWidthReference(selectedProfile ?? dimensionFinishScope[0])}</p>}
                {draft.finishingOption && selectedDimensionGroup && matchingFinishProfiles(selectedDimensionGroup.profiles, draft.finishingOption).length > 1 && <label className="block text-sm font-medium">Phương án khác cùng quy cách<FieldHint text="Chỉ đổi phương án khi khách yêu cầu đúng cấu tạo hoặc mã hàng."/><select value={selectedProfile?.profileCode ?? ""} onChange={(event) => { const profile = matchingFinishProfiles(selectedDimensionGroup.profiles, draft.finishingOption).find((candidate) => candidate.profileCode === event.target.value); if (profile) useProfile(profile, draft.finishingOption || undefined); }} className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 text-slate-900">{matchingFinishProfiles(selectedDimensionGroup.profiles, draft.finishingOption).map((profile, _, variants) => <option key={profile.profileCode} value={profile.profileCode}>{profileVariantLabel(profile, variants)}</option>)}</select></label>}
              </div>}
            {draft.productCategory && !isTdswDirection && <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <ProductReferenceGallery productCategory={draft.productCategory}
                representativeProductCode={representativeProfile.productCode}
                representativeImageLabel={representativeProfile.label}
                representativeImageIsExact={representativeProfile.isExact}/>
            </div>}
            {/* <p role="note" className="mt-3 text-xs text-slate-500">Chọn đúng kích thước khách yêu cầu.<FieldHint text="Tên sản phẩm và kích thước khách yêu cầu khác nhau, xác nhận khi tính giá." /></p> */}
          </div>}
          {requiresTdswSourceSelection
            ? <div className="sm:col-span-2">
              <label className="block text-sm font-medium">
                <span className="inline-flex items-center gap-1">Phương án có bảng giá<RequiredMark/><HelpTooltip text="Chọn phương án giá đang có trong database, giống hạng mục chính."/></span>
                {databaseFinishingOptions.length === 1
                  ? <SingleChoiceValue value={finishingOptionLabel(databaseFinishingOptions[0])}/>
                  : <select aria-label="Phương án có bảng giá" value={effectiveDatabaseFinishing ?? ""}
                      onChange={(event) => {
                        const option = databaseFinishingOptions.find((candidate) => candidate === event.target.value);
                        if (!option) return;
                        setDraft((item) => ({
                          ...item,
                          finishingOption: option,
                          subFramePackage: option === "FINISHED" ? item.subFramePackage : "NONE",
                          coastalEnvironment: option === "FINISHED" ? item.coastalEnvironment : false,
                        }));
                      }} className="mt-1.5 h-9 w-full rounded-lg border border-slate-200/70 bg-white px-3 text-sm text-slate-900">
                      <option value="" disabled hidden></option>
                      {databaseFinishingOptions.map((option) => <option key={option} value={option}>{finishingOptionLabel(option)}</option>)}
                    </select>}
              </label>
              {effectiveDatabaseFinishing === "FINISHED" && <label className="mt-3 flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm font-medium">
                <input type="checkbox" checked={draft.finishingOption === "FINISHED_WITH_ACCESSORIES"}
                  onChange={(event) => setDraft((item) => ({
                    ...item,
                    finishingOption: event.target.checked ? "FINISHED_WITH_ACCESSORIES" : "FINISHED",
                    subFramePackage: event.target.checked ? item.subFramePackage : "NONE",
                    coastalEnvironment: event.target.checked ? item.coastalEnvironment : false,
                  }))} className="h-4 w-4 accent-tdh-700"/>
                Kèm vật tư thi công (gói VTP)
              </label>}
            </div>
            : <div className="sm:col-span-2">
              <label className="block text-sm font-medium"><span className="inline-flex items-center gap-1">Hoàn thiện<RequiredMark/><HelpTooltip text="Chọn có sơn hoàn thiện hay chưa bao gồm sơn."/></span>{supportedFinishingOptions.length === 1
                ? <SingleChoiceValue value={finishingOptions.find(([value]) => value === supportedFinishingOptions[0])?.[1] ?? supportedFinishingOptions[0]}/>
                : <select value={draft.finishingOption || "FINISHED"} onChange={(event) => changeFinishing(event.target.value as AdditionalQuoteItem["finishingOption"])} className="mt-1.5 h-9 w-full rounded-lg border border-slate-200/70 bg-white px-3 text-sm text-slate-900">{finishingOptions.map(([value, label]) => <option key={value} value={value} disabled={!supportedFinishingOptions.includes(value)}>{label}</option>)}</select>}</label>
            </div>}
            {draft.finishingOption === "FINISHED_WITH_ACCESSORIES" && <>
              <label className="mt-3 flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm font-medium">
                <input type="checkbox" checked={draft.coastalEnvironment ?? false}
                  onChange={(event) => setDraft((item) => ({ ...item, coastalEnvironment: event.target.checked }))}
                  className="h-4 w-4 accent-tdh-700"/>
                Công trình vùng sát biển / Môi trường khắc nghiệt
              </label>
              <div className="mt-3 text-sm font-medium">Gói vật tư thi công<RequiredMark/>
                <VtpPackageChoices name={`vtp-package-${draft.id}`} value={draft.subFramePackage === "NONE" ? "" : draft.subFramePackage}
                  coastal={draft.coastalEnvironment ?? false}
                  onChange={(value) => setDraft((item) => ({ ...item, subFramePackage: value }))}/>
              </div>
            </>}
            {draft.finishingOption === "FINISHED_WITH_ACCESSORIES" && draft.subFramePackage === "NONE" && <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">Chọn một gói VTP để tiếp tục.</p>}
          <label className="block text-sm font-medium">Số lượng<RequiredMark/>
            <QuantityInputGroup quantity={draft.quantity} unit={quantityUnit} units={quantityUnitOptions}
              step={quantityPresentation.step}
              unitDisabled
              onQuantityChange={(value) => setDraft((item) => ({ ...item, quantity: value }))}
              onUnitChange={(value) => setDraft((item) => ({ ...item, quantityUnit: value }))}/>
            {quantityPresentation.hint && <span className="mt-1 block text-xs font-normal text-slate-500">{quantityPresentation.hint}</span>}
          </label>
          <label className="block text-sm font-medium">Hệ số kinh doanh
            <input type="number" min="0.001" step="0.001" value={draft.businessMultiplier} onChange={(event) => setDraft((item) => ({ ...item, businessMultiplier: event.target.value }))} className="mt-1.5 w-20 rounded-lg border px-2 py-2.5 text-right tabular-nums"/>
            <span className="mt-1 block"><SalesMultiplierBadge value={draft.businessMultiplier}/></span>
          </label>
        </div>
      </div>
      <footer className="app-modal-footer"><button type="button" onClick={onClose} className="tdh-secondary-button">Hủy</button><button type="button" onClick={save} disabled={requiresTdswSourceSelection ? !canSaveTdswItem : !draft.profileCode || (WORKBOOK_SPECIFICATION_CATEGORIES.has(draft.productCategory) && !draft.specificationCode && !unchangedUnmappedLegacyItem) || !isValidTdswSalesQuantity(Number(draft.quantity), quantityProfile) || (draft.finishingOption === "FINISHED_WITH_ACCESSORIES" && draft.subFramePackage === "NONE") || (draft.customDimensions && [draft.thicknessMm, draft.widthMm, draft.lengthMm].some((value) => Number(value) <= 0))} className="tdh-primary-button"><ActionIcon name="save"/>Lưu hạng mục</button></footer>
    </section>
  </div>;
}
function foldProfileLabel(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
}

function salesDisplayProductName(value: string) {
  return value
    .replace(/^Decking\s*Thông\b/i, "Sàn ngoài trời Thông")
    .replace(/^Decking\b/i, "Sàn ngoài trời")
    .replace(/\bEngineer\b/gi, "kỹ thuật")
    .replace(/\bsolid\b/gi, "nguyên khối")
    .replace(/\bguyên\b/gi, "nguyên")
    .replace(/\bThemro\b/gi, "Thermo")
    .replace(/\bAsh\b/g, "Ash (Tần bì)")
    .replace(/\bOak\b/g, "Oak (Sồi Mỹ)");
}

function salesDisplayCategory(value: string) {
  const labels: Record<string, string> = {
    ...TDSW_RUNTIME_CATEGORY_LABELS,
    OUTDOOR_WALL: "Vách / trần ngoài trời (Thermo)",
    OUTDOOR_DECKING_PINE: "Sàn ngoài trời Thông Thermo",
    OUTDOOR_DECKING_ASH: "Sàn ngoài trời Ash Thermo (Tần bì)",
  };
  return labels[value] ?? value.replaceAll("_", " ");
}

function salesDisplayWoodName(species: string) {
  const labels: Record<string, string> = {
    ASH: "Ash (Tần bì)", OAK: "Oak (Sồi Mỹ)", PINE: "Thông", THERMO_PINE: "Thông Thermo",
    RADIATA_PINE: "Thông Radiata", WALNUT: "Walnut (Óc chó)", SPRUCE: "Spruce (Vân sam)",
    BEECH: "Beech (Dẻ gai)", BIRDEYES_MAPLE: "Gỗ phong vân mắt chim", CHERRY_BURL: "Gỗ nu anh đào",
    MAHOGANY: "Gỗ gụ", EBONY: "Gỗ mun", LOURO: "Louro", OKOUME: "Okoume",
    SYCAMORE: "Sycamore", MAPPA_BURL: "Gỗ nu Mappa",
  };
  return labels[species] ?? species.replaceAll("_", " ");
}

function profileWoodOption(profile: ProductProfileOption) {
  return profileWoodSpecies(profile);
}

function profileStructureOption(profile: ProductProfileOption) {
  return profileBoardStructure(profile);
}

function resolveRepresentativeProfileCode(params: {
  selectedProfile?: ProductProfileOption | null;
  customProfilesForGuardrails?: ProductProfileOption[];
  productProfiles?: ProductProfileOption[];
  productCategory?: string;
  woodSpecies?: string;
  structureType?: string;
}): { productCode: string | undefined; isExact: boolean; label: string } {
  const { selectedProfile, customProfilesForGuardrails = [], productProfiles = [], woodSpecies, structureType } = params;
  if (selectedProfile?.catalogProductCode) {
    return {
      productCode: selectedProfile.catalogProductCode,
      isExact: true,
      label: `Mã quy cách: ${selectedProfile.catalogProductCode}`,
    };
  }

  const candidates = customProfilesForGuardrails.length > 0 ? customProfilesForGuardrails : productProfiles;
  const matchedCandidate = candidates.find((profile) =>
    (!woodSpecies || profileWoodOption(profile) === woodSpecies)
    && (!structureType || profileStructureOption(profile) === structureType)
    && Boolean(profile.catalogProductCode))
    ?? candidates.find((profile) => Boolean(profile.catalogProductCode));

  if (matchedCandidate?.catalogProductCode) {
    return {
      productCode: matchedCandidate.catalogProductCode,
      isExact: false,
      label: `Hình ảnh tham khảo quy cách gần nhất (${matchedCandidate.catalogProductCode})`,
    };
  }
  return { productCode: undefined, isExact: false, label: "Chưa có hình ảnh minh họa" };
}

function SalesPortal() {
  const { format: formatMoney } = useCurrency();
  const [section, setSection] = useState<SalesSection>("overview");
  const [inputMode, setInputMode] = useState<"STANDARD" | "CUSTOM">("STANDARD");
  const [approvalDetailId, setApprovalDetailId] = useState<string | null>(null);
  const [salesDetailId, setSalesDetailId] = useState<string | null>(null);
  const [historyPdfPreview, setHistoryPdfPreview] = useState<{ id: string; code: string } | null>(null);
  const [specType, setSpecType] = useState("");
  const [productCategory, setProductCategory] = useState("");
  const [productFamily, setProductFamily] = useState("");
  const [salesProductDirection, setSalesProductDirection] = useState<"INDOOR" | "OUTDOOR" | "STRUCTURAL" | "">("");
  const [thicknessMm, setThicknessMm] = useState("");
  const [widthMm, setWidthMm] = useState("");
  const [lengthMm, setLengthMm] = useState("");
  const [lengthSelectionIsPerUnit, setLengthSelectionIsPerUnit] = useState(false);
  const [woodFaceType, setWoodFaceType] = useState("");
  const [finishType, setFinishType] = useState("");
  const [areaSqm, setAreaSqm] = useState("");
  const [mockQuantityUnit, setMockQuantityUnit] = useState<(typeof MOCK_QUANTITY_UNITS)[number]>("m²");
  const [lineBusinessMultiplier, setLineBusinessMultiplier] = useState("1.00");
  const [orderBusinessMultiplier, setOrderBusinessMultiplier] = useState("1.05");
  const [discountReason, setDiscountReason] = useState("");
  const [woodFaceCode, setWoodFaceCode] = useState("");
  const [subFramePackage, setSubFramePackage] = useState("NONE");
  const [catalogProfiles, setCatalogProfiles] = useState<ProductProfileOption[]>([]);
  const [productSpecifications, setProductSpecifications] = useState<TdswProductSpecification[]>([]);
  const [selectedSpecificationProductName, setSelectedSpecificationProductName] = useState("");
  const [selectedSpecificationCode, setSelectedSpecificationCode] = useState("");
  const [selectedSpecificationThickness, setSelectedSpecificationThickness] = useState("");
  const [selectedSpecificationFinishedWidth, setSelectedSpecificationFinishedWidth] = useState("");
  const [selectedSpecificationOverallWidth, setSelectedSpecificationOverallWidth] = useState("");
  const [selectedSpecificationLength, setSelectedSpecificationLength] = useState("");
  const [selectedSpecificationWoodMaterial, setSelectedSpecificationWoodMaterial] = useState("");
  const [selectedSpecificationFinishLayer, setSelectedSpecificationFinishLayer] = useState("");
  const [selectedSpecificationFinishingOption, setSelectedSpecificationFinishingOption] = useState<"UNFINISHED" | "FINISHED" | "">("");
  const [selectedTreatment, setSelectedTreatment] = useState("");
  const [selectedSurfaceFinish, setSelectedSurfaceFinish] = useState("");
  const [mockupTreatments, setMockupTreatments] = useState<string[]>([]);
  const [mockupSurfaces, setMockupSurfaces] = useState<string[]>([]);
  const [mockupApplications, setMockupApplications] = useState<string[]>([]);
  const [catalogProfilesLoading, setCatalogProfilesLoading] = useState(false);
  const [catalogProfilesError, setCatalogProfilesError] = useState("");
  const [additionalItems, setAdditionalItems] = useState<AdditionalQuoteItem[]>([]);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingAdditionalItemId, setEditingAdditionalItemId] = useState<string | null>(null);
  const [firstFinishingOption, setFirstFinishingOption] = useState<AdditionalQuoteItem["finishingOption"] | "">("");
  const [coastalEnvironment, setCoastalEnvironment] = useState(false);
  const [quotationType, setQuotationType] = useState<SalesQuotationType>("COMMERCIAL");
  const [vatRate, setVatRate] = useState(0.08);
  const [selectedProfileCode, setSelectedProfileCode] = useState("");
  const [editingRfqId, setEditingRfqId] = useState<string | null>(null);
  const [revisionInfo, setRevisionInfo] = useState<RevisionInfo | null>(null);
  const [selectorWoodSpecies, setSelectorWoodSpecies] = useState("");
  const [selectorStructure, setSelectorStructure] = useState("");
  const [selectorCoreMaterial, setSelectorCoreMaterial] = useState("");
  const [selectorConstructionVariant, setSelectorConstructionVariant] = useState<ProfileConstructionVariant | "">("");
  const [selectorThermalProcess, setSelectorThermalProcess] = useState("");
  const profilesLoading = catalogProfilesLoading;
  const profilesError = catalogProfilesError;
  const revisionProfileCodes = new Set(editingRfqId
    ? [selectedProfileCode, ...additionalItems.map((item) => item.profileCode),
      ...(revisionInfo?.items.map((item) => item.profileCode ?? "") ?? [])].filter(Boolean)
    : []);
  const salesSelectableProfiles = catalogProfiles.filter((profile) => profile.isSelectable || revisionProfileCodes.has(profile.profileCode));
  const databaseSpecificationSelectionRequired = editingRfqId === null
    && (salesProductDirection === "INDOOR" || salesProductDirection === "OUTDOOR");
  const newQuotationDemoMode = false;
  const categorySpecifications = productSpecifications.filter((specification) => databaseSpecificationSelectionRequired
    ? specification.productCategory.startsWith(`${salesProductDirection}_`)
    : specification.productCategory === productCategory);
  const specificationProductNames = [...new Set(categorySpecifications.map((specification) => specification.productName))];
  const productSpecificationProfiles = categorySpecifications.filter((specification) =>
    specification.productName === selectedSpecificationProductName);
  const specificationCodeProfiles = uniqueTdswProductSpecifications(productSpecificationProfiles);
  const selectedSpecificationAnchor = productSpecificationProfiles.find((specification) =>
    specification.productCode === selectedSpecificationCode);
  const selectedSpecificationImageProfiles = selectedSpecificationAnchor
    ? productSpecificationProfiles.filter((specification) =>
      specification.productCode === selectedSpecificationAnchor.productCode)
    : [];
  const selectedWoodMaterials = [...new Set(selectedSpecificationImageProfiles
    .map((specification) => normalizeTdswSourceLabel(specification.woodMaterial)).filter(Boolean))];
  const effectiveSpecificationWoodMaterial = uniqueOptionDefault(selectedWoodMaterials, selectedSpecificationWoodMaterial);
  const selectedFinishLayers = [...new Set(selectedSpecificationImageProfiles
    .filter((specification) => !effectiveSpecificationWoodMaterial
      || normalizeTdswSourceLabel(specification.woodMaterial) === effectiveSpecificationWoodMaterial)
    .map((specification) => normalizeTdswSourceLabel(specification.finishLayer)).filter(Boolean))];
  const effectiveSpecificationFinishLayer = uniqueOptionDefault(selectedFinishLayers, selectedSpecificationFinishLayer);
  const sourceVariantProfiles = selectedSpecificationImageProfiles.filter((specification) =>
    (!effectiveSpecificationWoodMaterial || normalizeTdswSourceLabel(specification.woodMaterial) === effectiveSpecificationWoodMaterial)
    && (!effectiveSpecificationFinishLayer || normalizeTdswSourceLabel(specification.finishLayer) === effectiveSpecificationFinishLayer));
  const supportedTreatmentOptions = [...new Set(sourceVariantProfiles.flatMap(tdswSupportedTreatments))];
  const effectiveTreatment = uniqueOptionDefault(supportedTreatmentOptions, selectedTreatment);
  const specificationThicknessOptions = [...new Set(sourceVariantProfiles.flatMap((specification) =>
    specification.thicknessMm === null ? [] : [String(specification.thicknessMm)]))]
    .sort((left, right) => Number(left) - Number(right));
  const effectiveSpecificationThickness = uniqueOptionDefault(specificationThicknessOptions, selectedSpecificationThickness);
  const specificationsAfterThickness = specificationThicknessOptions.length === 0
    ? sourceVariantProfiles
    : effectiveSpecificationThickness
      ? sourceVariantProfiles.filter((specification) => String(specification.thicknessMm) === effectiveSpecificationThickness)
      : [];
  const specificationFinishedWidthOptions = [...new Set(specificationsAfterThickness.flatMap((specification) =>
    specification.finishedWidthMm === null ? [] : [String(specification.finishedWidthMm)]))]
    .sort((left, right) => Number(left) - Number(right));
  const effectiveSpecificationFinishedWidth = uniqueOptionDefault(
    specificationFinishedWidthOptions,
    selectedSpecificationFinishedWidth,
  );
  const specificationsAfterFinishedWidth = specificationFinishedWidthOptions.length === 0
    ? specificationsAfterThickness
    : effectiveSpecificationFinishedWidth
      ? specificationsAfterThickness.filter((specification) =>
        String(specification.finishedWidthMm) === effectiveSpecificationFinishedWidth)
      : [];
  const specificationOverallWidthOptions = [...new Set(specificationsAfterFinishedWidth.flatMap((specification) =>
    specification.overallWidthMm === null ? [] : [String(specification.overallWidthMm)]))]
    .sort((left, right) => Number(left) - Number(right));
  const effectiveSpecificationOverallWidth = uniqueOptionDefault(
    specificationOverallWidthOptions,
    selectedSpecificationOverallWidth,
  );
  const specificationsAfterOverallWidth = specificationOverallWidthOptions.length === 0
    ? specificationsAfterFinishedWidth
    : effectiveSpecificationOverallWidth
      ? specificationsAfterFinishedWidth.filter((specification) =>
        String(specification.overallWidthMm) === effectiveSpecificationOverallWidth)
      : [];
  const specificationLengthOptions = [...new Set(specificationsAfterOverallWidth.flatMap((specification) =>
    tdswSpecificationLengthChoices(specification).map(String)))].sort((left, right) => Number(left) - Number(right));
  const effectiveSpecificationLength = uniqueOptionDefault(specificationLengthOptions, selectedSpecificationLength);
  const hasSourceLengthValues = specificationsAfterOverallWidth.some((specification) =>
    Boolean(normalizeTdswSourceLabel(specification.lengthSpecification)));
  const dimensionFilteredSpecifications = specificationLengthOptions.length === 0
    ? hasSourceLengthValues ? [] : specificationsAfterOverallWidth
    : effectiveSpecificationLength
      ? specificationsAfterOverallWidth.filter((specification) =>
        tdswSpecificationLengthChoices(specification).includes(Number(effectiveSpecificationLength)))
      : [];
  const thicknessSelectionResolved = specificationThicknessOptions.length === 0 || Boolean(effectiveSpecificationThickness);
  const finishedWidthSelectionResolved = thicknessSelectionResolved
    && (specificationFinishedWidthOptions.length === 0 || Boolean(effectiveSpecificationFinishedWidth));
  const overallWidthSelectionResolved = finishedWidthSelectionResolved
    && (specificationOverallWidthOptions.length === 0 || Boolean(effectiveSpecificationOverallWidth));
  const lengthSelectionResolved = overallWidthSelectionResolved
    && (specificationLengthOptions.length > 0
      ? Boolean(effectiveSpecificationLength)
      : !hasSourceLengthValues);
  const specificationDimensionsResolved = lengthSelectionResolved && dimensionFilteredSpecifications.length > 0;
  const specificationThicknessChoices = specificationThicknessOptions.map((value) => ({
    value,
    label: `${formatDimensionMm(Number(value))} mm`,
  }));
  const specificationFinishedWidthChoices = specificationFinishedWidthOptions.map((value) => ({
    value,
    label: `${formatDimensionMm(Number(value))} mm`,
  }));
  const specificationOverallWidthChoices = specificationOverallWidthOptions.map((value) => ({
    value,
    label: `${formatDimensionMm(Number(value))} mm`,
  }));
  const specificationLengthChoices = specificationLengthOptions.map((value) => {
    const lengthMm = Number(value);
    const specification = specificationsAfterOverallWidth.find((entry) =>
      tdswSpecificationLengthChoices(entry).includes(lengthMm));
    return { value, label: specification ? specificationLengthChoiceLabel(lengthMm, specification) : value };
  });
  const selectedSurfaceOptions = [...new Set(dimensionFilteredSpecifications.flatMap((specification) =>
    specification.surfaceOptions.map(normalizeTdswSourceLabel)).filter(Boolean))];
  const effectiveSurfaceFinish = uniqueOptionDefault(selectedSurfaceOptions, selectedSurfaceFinish);
  const resolvedSourceProfiles = dimensionFilteredSpecifications;
  const databaseFinishingOptions = [...new Set(resolvedSourceProfiles.flatMap((specification) =>
    (specification.costingProfiles ?? [])
      .filter((mapping) => mapping.mappedLengthMm === Number(effectiveSpecificationLength))
      .map((mapping) => mapping.finishingOption)))];
  const effectiveDatabaseFinishingOption = uniqueOptionDefault(
    databaseFinishingOptions,
    selectedSpecificationFinishingOption,
  );
  const selectedCostingProfile = salesSelectableProfiles.find((profile) => profile.profileCode === selectedProfileCode);
  const selectedSpecification = resolvedSourceProfiles.find((specification) =>
    selectedCostingProfile && costingProfileMatchesSpecification(selectedCostingProfile, specification))
    ?? resolvedSourceProfiles.find((specification) => specification.productCode === selectedSpecificationCode)
    ?? (resolvedSourceProfiles.length === 1 ? resolvedSourceProfiles[0] : undefined);
  const selectedSpecificationPricingProfiles = salesSelectableProfiles.filter((profile) =>
    resolvedSourceProfiles.some((specification) => profile.productCategory === specification.productCategory
      && (specification.costingProfiles ?? []).some((mapping) =>
        mapping.profileCode === profile.profileCode
        && mapping.profileVersion === profile.profileVersion
        && mapping.mappedLengthMm === Number(effectiveSpecificationLength)
        && mapping.finishingOption === effectiveDatabaseFinishingOption)));
  const selectedSpecificationDimension = specificationDimensionsResolved ? dimensionFilteredSpecifications[0] : undefined;
  const productProfiles = salesSelectableProfiles.filter((profile) => profile.productCategory ===
    (selectedSpecification?.productCategory ?? selectedSpecificationImageProfiles[0]?.productCategory ?? productCategory)
    && (!databaseSpecificationSelectionRequired || resolvedSourceProfiles.some((specification) =>
      costingProfileMatchesSpecification(profile, specification)))
    && (productFamily === "OUTDOOR_DECKING_PINE" ? profileWoodOption(profile).includes("PINE")
      : productFamily === "OUTDOOR_DECKING_ASH" ? profileWoodOption(profile) === "ASH"
        : true));
  const structuralCategoryOptions = Object.entries(TDSW_RUNTIME_CATEGORY_LABELS)
    .filter(([category]) => category === "GLT" || category === "CLT");
  const useMasterOverrides = false;
  const [solidThicknessM, setSolidThicknessM] = useState("0.012");
  const [apiToken, setApiToken] = useState("");
  const [role, setRole] = useState("");
  const [result, setResult] = useState<QuoteResult | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerNotes, setCustomerNotes] = useState("");
  const [primaryItemNotes, setPrimaryItemNotes] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [primaryItemInternalNotes, setPrimaryItemInternalNotes] = useState("");
  const [selectedProductApplication, setSelectedProductApplication] = useState("");
  const [salesTerms, setSalesTerms] = useState<SalesTerms | null>(null);
  const [systemDefaultSalesTerms, setSystemDefaultSalesTerms] = useState<SalesTerms | null>(null);
  const [personalTermsPresets, setPersonalTermsPresets] = useState<SalesTermsPreset[]>([]);
  const [salesTermsPresetId, setSalesTermsPresetId] = useState("SYSTEM_DEFAULT");
  const [paymentTermsReason, setPaymentTermsReason] = useState("");
  const salesTermsPresetSelectionTouched = useRef(false);
  const [quotationCurrency, setQuotationCurrency] = useState<QuoteCurrency>("VND");
  const [exchangeRateVndPerUnit, setExchangeRateVndPerUnit] = useState("");
  const [usdExchangeRate, setUsdExchangeRate] = useState<number | null>(null);
  const [usdExchangeRateError, setUsdExchangeRateError] = useState("");
  const [incoterm, setIncoterm] = useState("");
  const [destinationPort, setDestinationPort] = useState("");
  const [freightVnd, setFreightVnd] = useState("");
  const [insuranceVnd, setInsuranceVnd] = useState("");
  const [otherCifFeesVnd, setOtherCifFeesVnd] = useState("");
  const [deliveryDetailsExpanded, setDeliveryDetailsExpanded] = useState(false);
  const [customerType, setCustomerType] = useState<"INDIVIDUAL" | "COMPANY">("COMPANY");
  const [projectName, setProjectName] = useState("");
  const [projectLocation, setProjectLocation] = useState("");
  const [customerSuggestions, setCustomerSuggestions] = useState<string[]>([]);
  const [calculatedSignature, setCalculatedSignature] = useState("");
  const [calculatedInputSignature, setCalculatedInputSignature] = useState("");
  const [savedRfq, setSavedRfq] = useState<QuoteResult | null>(null);
  const [revisionReason, setRevisionReason] = useState("");
  const [revisionReasonDialogOpen, setRevisionReasonDialogOpen] = useState(false);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [draftPdfPreviewOpen, setDraftPdfPreviewOpen] = useState(false);
  const [draftPdfData, setDraftPdfData] = useState<DraftQuotationPdfInput | null>(null);
  const [quotePreviewOpen, setQuotePreviewOpen] = useState(false);
  useEscapeKey(() => setQuotePreviewOpen(false), quotePreviewOpen);
  useEscapeKey(() => setRevisionReasonDialogOpen(false), revisionReasonDialogOpen);
  const quotePreviewDialogRef = useRef<HTMLElement | null>(null);
  const quoteResultSectionRef = useRef<HTMLElement | null>(null);
  const quotePreviewWasOpen = useRef(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saveIdempotencyKey = useRef<string | null>(null);

  function updateSalesTerms<K extends keyof SalesTerms>(key: K, value: SalesTerms[K]) {
    salesTermsPresetSelectionTouched.current = true;
    setSalesTerms((current) => current ? { ...current, [key]: value } : current);
    setSalesTermsPresetId("CUSTOM");
  }

  function customerNotesForQuotation() {
    const note = customerNotes.trim();
    if (quotationType !== "MOCKUP") return note;
    const userNote = note.split(/\r?\n/)
      .filter((line) => line.trim() !== MOCKUP_CUSTOMER_NOTE).join("\n").trim();
    return [userNote, MOCKUP_CUSTOMER_NOTE].filter(Boolean).join("\n");
  }

  function quotationPriceAdjustmentReason() {
    return discountReason.trim() || (quotationType === "MOCKUP"
      ? "Báo giá hàng mẫu: áp dụng 200% đơn giá chuẩn."
      : "");
  }

  useEffect(() => {
    if (quotePreviewOpen) {
      quotePreviewWasOpen.current = true;
      quotePreviewDialogRef.current?.focus({ preventScroll: true });
      return;
    }
    if (quotePreviewWasOpen.current) {
      quotePreviewWasOpen.current = false;
      window.requestAnimationFrame(() => {
        quoteResultSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        quoteResultSectionRef.current?.focus({ preventScroll: true });
      });
    }
  }, [quotePreviewOpen]);

  const editingAdditionalItem = additionalItems.find((item) => item.id === editingAdditionalItemId) ?? null;

  function openAddItemModal() {
    setEditingAdditionalItemId(null);
    setItemModalOpen(true);
  }

  function saveAdditionalItem(item: AdditionalQuoteItem) {
    const previousItem = editingAdditionalItemId
      ? additionalItems.find((row) => row.id === editingAdditionalItemId) : undefined;
    const pricingChanged = !previousItem
      || JSON.stringify(additionalItemPricingInput(previousItem)) !== JSON.stringify(additionalItemPricingInput(item));
    setAdditionalItems((rows) => editingAdditionalItemId
      ? rows.map((row) => row.id === editingAdditionalItemId ? { ...item, id: row.id } : row)
      : [...rows, { ...item, id: `item-${Date.now()}-${rows.length}` }]);
    setItemModalOpen(false);
    setEditingAdditionalItemId(null);
    if (pricingChanged) {
      setResult(null);
      setCalculatedSignature("");
      setCalculatedInputSignature("");
    }
  }

  useLiveRefresh(async () => {
    if (!savedRfq?.id || savedRfq.isDemo) return;
    const response = await fetch(`/api/v1/quotations/${savedRfq.id}`, {
      headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? apiToken}` },
    });
    if (!response.ok) return;
    const latest = await readApiJson<QuoteResult>(response);
    setSavedRfq((previous) => previous?.id === latest.id ? { ...previous, ...latest } : previous);
  }, 4_000, Boolean(savedRfq?.id && !savedRfq.isDemo));

  function applyProfileCascade(profile: ProductProfileOption) {
    const wood = profileWoodOption(profile);
    const structure = profileStructureOption(profile);
    setSelectorWoodSpecies(profileWoodChoiceKey(profile));
    setSelectorStructure(structure);
    setSelectorCoreMaterial(profile.coreMaterial);
    setSelectorConstructionVariant(profileConstructionVariant(profile));
    setSelectorThermalProcess(profile.thermalProcess ?? profileThermalProcess({ productName: profile.productName }));
    setSpecType(structure);
    setThicknessMm(profile.thicknessMm === null ? "" : String(profile.thicknessMm));
    setWidthMm(profile.widthMm === null ? "" : String(profile.widthMm));
    setLengthMm(profile.lengthMm === null ? "" : String(profile.lengthMm));
    setLengthSelectionIsPerUnit(profile.lengthMm === null);
    setWoodFaceType(wood === "__UNSPECIFIED__" ? "" : wood);
    setFinishType(profile.finishType ?? "");
    const speciesCode = ({ ASH: "201-0000013", OAK: "201-0000124", THERMO_PINE: "201-0000003" } as Record<string, string>)[profile.woodSpecies ?? ""];
    if (speciesCode) setWoodFaceCode(speciesCode);
    setResult(null);
    setSavedRfq(null);
    setCalculatedSignature("");
  }

  function clearSelectedSpecificationDimensions() {
    setSelectedSpecificationThickness("");
    setSelectedSpecificationFinishedWidth("");
    setSelectedSpecificationOverallWidth("");
    setSelectedSpecificationLength("");
    setSelectedSpecificationFinishingOption("");
  }

  function changeProductCategory(family: string) {
    const category = family.startsWith("OUTDOOR_DECKING_") ? "OUTDOOR_DECKING" : family;
    setSalesProductDirection(category === "GLT" || category === "CLT"
      ? "STRUCTURAL" : category.startsWith("OUTDOOR_") ? "OUTDOOR" : "INDOOR");
    setProductFamily(family);
    setProductCategory(category);
    setSelectedSpecificationProductName("");
    setSelectedSpecificationCode("");
    clearSelectedSpecificationDimensions();
    setSelectedSpecificationWoodMaterial("");
    setSelectedSpecificationFinishLayer("");
    setSelectedTreatment("");
    setSelectedSurfaceFinish("");
    setMockupTreatments([]);
    setMockupSurfaces([]);
    setMockupApplications([]);
    setSelectedProfileCode("");
    setSelectorWoodSpecies("");
    setSelectorStructure("");
    setSelectorCoreMaterial("");
    setSelectorConstructionVariant("");
    setSelectorThermalProcess("");
    setFirstFinishingOption("");
    setSpecType("");
    setThicknessMm("");
    setWidthMm("");
    setLengthMm("");
    setLengthSelectionIsPerUnit(false);
    setWoodFaceType("");
    setFinishType("");
    setSubFramePackage("NONE");
    setCoastalEnvironment(false);
    setWoodFaceCode("");
    setResult(null);
    setSavedRfq(null);
    setCalculatedSignature("");
  }

  function changeSalesProductDirection(direction: "INDOOR" | "OUTDOOR" | "STRUCTURAL" | "") {
    setSalesProductDirection(direction);
    setProductFamily("");
    setProductCategory("");
    setSelectedSpecificationProductName("");
    setSelectedSpecificationCode("");
    clearSelectedSpecificationDimensions();
    setSelectedSpecificationWoodMaterial("");
    setSelectedSpecificationFinishLayer("");
    setSelectedTreatment("");
    setSelectedSurfaceFinish("");
    setSelectedProductApplication("");
    setMockupTreatments([]);
    setMockupSurfaces([]);
    setMockupApplications([]);
    setSelectedProfileCode("");
    setSelectorWoodSpecies("");
    setSelectorStructure("");
    setSelectorCoreMaterial("");
    setSelectorConstructionVariant("");
    setSelectorThermalProcess("");
    setFirstFinishingOption("");
    setSpecType("");
    setThicknessMm("");
    setWidthMm("");
    setLengthMm("");
    setLengthSelectionIsPerUnit(false);
    setWoodFaceType("");
    setFinishType("");
    setSubFramePackage("NONE");
    setCoastalEnvironment(false);
    setInputMode("STANDARD");
    setResult(null);
    setSavedRfq(null);
    setCalculatedSignature("");
    setCalculatedInputSignature("");
  }

  function chooseTdswProductName(productName: string) {
    const direction = salesProductDirection || (productCategory.startsWith("INDOOR_") ? "INDOOR"
      : productCategory.startsWith("OUTDOOR_") ? "OUTDOOR" : "");
    const specifications = productSpecifications.filter((specification) =>
      specification.productCategory.startsWith(`${direction}_`)
      && specification.productName === productName);
    const category = specifications[0]?.productCategory ?? "";
    const productCodes = uniqueTdswProductSpecifications(specifications);
    setSelectedSpecificationProductName(productName);
    setSelectedSpecificationCode(productCodes.length === 1 ? productCodes[0].productCode : "");
    clearSelectedSpecificationDimensions();
    setSelectedSpecificationWoodMaterial("");
    setSelectedSpecificationFinishLayer("");
    setProductCategory(category);
    setProductFamily(category);
    setSelectedTreatment("");
    setSelectedSurfaceFinish("");
    setSelectedProductApplication("");
    setMockupTreatments([]);
    setMockupSurfaces([]);
    setMockupApplications([]);
    setSelectedProfileCode("");
    setThicknessMm("");
    setWidthMm("");
    setLengthMm("");
    setLengthSelectionIsPerUnit(false);
    setFirstFinishingOption("");
    setResult(null);
    setSavedRfq(null);
    setCalculatedSignature("");
    setCalculatedInputSignature("");
  }

  useEffect(() => {
    if (!databaseSpecificationSelectionRequired) return;
    if (!selectedSpecificationProductName && specificationProductNames.length === 1) {
      const onlyProduct = categorySpecifications.find((specification) => specification.productName === specificationProductNames[0]);
      setSelectedSpecificationProductName(specificationProductNames[0]);
      if (onlyProduct) {
        setProductCategory(onlyProduct.productCategory);
        setProductFamily(onlyProduct.productCategory);
      }
      return;
    }
    if (selectedSpecificationProductName && !specificationProductNames.includes(selectedSpecificationProductName)) {
      setSelectedSpecificationProductName("");
      setSelectedSpecificationCode("");
      clearSelectedSpecificationDimensions();
      setSelectedProfileCode("");
    }
  }, [databaseSpecificationSelectionRequired, selectedSpecificationProductName, specificationProductNames.join("|")]);

  useEffect(() => {
    if (!databaseSpecificationSelectionRequired || !selectedSpecificationProductName) return;
    const codes = productSpecificationProfiles.map((specification) => specification.productCode);
    if (!codes.includes(selectedSpecificationCode) && specificationCodeProfiles.length === 1) {
      setSelectedSpecificationCode(specificationCodeProfiles[0].productCode);
      return;
    }
    if (selectedSpecificationCode && !codes.includes(selectedSpecificationCode)) {
      setSelectedSpecificationCode("");
      setSelectedProfileCode("");
    }
  }, [databaseSpecificationSelectionRequired, selectedSpecificationProductName, selectedSpecificationCode,
    productSpecificationProfiles.map((specification) => specification.productCode).join("|"),
    specificationCodeProfiles.map((specification) => specification.productCode).join("|")]);

  useEffect(() => {
    if (!databaseSpecificationSelectionRequired || !selectedCostingProfile) return;
    const exactSourceProfile = resolvedSourceProfiles.find((specification) =>
      costingProfileMatchesSpecification(selectedCostingProfile, specification));
    if (exactSourceProfile && exactSourceProfile.productCode !== selectedSpecificationCode) {
      setSelectedSpecificationCode(exactSourceProfile.productCode);
    }
  }, [databaseSpecificationSelectionRequired, selectedCostingProfile?.profileCode,
    selectedSpecificationCode, resolvedSourceProfiles.map((specification) => specification.productCode).join("|")]);

  useEffect(() => {
    if (!databaseSpecificationSelectionRequired || !selectedSpecification) return;
    if (selectedSpecificationPricingProfiles.length === 1) {
      const profile = selectedSpecificationPricingProfiles[0];
      if (profile.profileCode !== selectedProfileCode) {
        setSelectedProfileCode(profile.profileCode);
        applyProfileCascade(profile);
      }
      return;
    }
    if (selectedProfileCode && !selectedSpecificationPricingProfiles.some((profile) => profile.profileCode === selectedProfileCode)) {
      setSelectedProfileCode("");
    }
  }, [databaseSpecificationSelectionRequired, selectedSpecification?.productCode, selectedProfileCode,
    selectedSpecificationPricingProfiles.map((profile) => profile.profileCode).join("|")]);

  useEffect(() => {
    if (!selectedSpecificationImageProfiles.length) {
      setSelectedTreatment("");
      setSelectedSpecificationThickness("");
      setSelectedSpecificationFinishedWidth("");
      setSelectedSpecificationOverallWidth("");
      setSelectedSpecificationLength("");
      setSelectedSurfaceFinish("");
      return;
    }
    setSelectedTreatment((current) => supportedTreatmentOptions.includes(current)
      ? current : supportedTreatmentOptions.length === 1 ? supportedTreatmentOptions[0] : "");
    setSelectedSpecificationThickness((current) =>
      uniqueOptionDefault(specificationThicknessOptions, current));
    setSelectedSpecificationFinishedWidth((current) =>
      uniqueOptionDefault(specificationFinishedWidthOptions, current));
    setSelectedSpecificationOverallWidth((current) =>
      uniqueOptionDefault(specificationOverallWidthOptions, current));
    setSelectedSpecificationLength((current) =>
      uniqueOptionDefault(specificationLengthOptions, current));
    setSelectedSurfaceFinish((current) => uniqueOptionDefault(selectedSurfaceOptions, current) ?? "");
  }, [selectedSpecificationImageProfiles.map((specification) => specification.productCode).join("|"),
    selectedWoodMaterials.join("|"), selectedFinishLayers.join("|"), supportedTreatmentOptions.join("|"),
    specificationThicknessOptions.join("|"), specificationFinishedWidthOptions.join("|"),
    specificationOverallWidthOptions.join("|"), specificationLengthOptions.join("|"), selectedSurfaceOptions.join("|")]);

  useEffect(() => {
    setApiToken(sessionStorage.getItem("tdh_access_token") ?? "");
    try {
      const currentRole = JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}").role ?? "";
      setRole(currentRole);
      setSection(currentRole === "SALES_DIRECTOR" ? "overview" : "create");
    } catch { setRole(""); setSection("create"); }
  }, []);

  useEffect(() => {
    const handleSectionChange = (event: Event) => {
      const next = (event as CustomEvent<SalesSection>).detail;
      if (next === "create" && role === "SALES_DIRECTOR" && editingRfqId === null) {
        setSection("overview");
        return;
      }
      if (next === "overview" || next === "create" || next === "rfqs") setSection(next);
    };
    window.addEventListener(SALES_SECTION_EVENT, handleSectionChange);
    return () => window.removeEventListener(SALES_SECTION_EVENT, handleSectionChange);
  }, [editingRfqId, role]);

  const reloadReferenceData = useCallback(async () => {
    if (!apiToken) return;
    setCatalogProfilesLoading(true);
    setCatalogProfilesError("");
    try {
      const [profilesResponse, termsResponse] = await Promise.all([
        fetch("/api/v1/quotations/product-profiles", { headers: { Authorization: `Bearer ${apiToken}` } }),
        fetch("/api/v1/quotations/terms-presets", { headers: { Authorization: `Bearer ${apiToken}` } }),
      ]);
      if (profilesResponse.ok) {
        const payload = await readApiJson<{ profiles?: ProductProfileOption[]; specifications?: TdswProductSpecification[] }>(profilesResponse);
        setCatalogProfiles(payload.profiles ?? []);
        setProductSpecifications(payload.specifications ?? []);
      }
      if (termsResponse.ok) {
        const payload = await readApiJson<{ systemDefault: SalesTermsPreset; personalPresets?: SalesTermsPreset[]; preferredPresetId?: string | null }>(termsResponse);
        const personalPresets = Array.isArray(payload.personalPresets) ? payload.personalPresets : [];
        setSystemDefaultSalesTerms(payload.systemDefault.terms);
        setPersonalTermsPresets(personalPresets);
        if (salesTermsPresetId !== "SYSTEM_DEFAULT" && salesTermsPresetId !== "CUSTOM"
          && !personalPresets.some((preset) => preset.id === salesTermsPresetId)) {
          salesTermsPresetSelectionTouched.current = true;
          setSalesTermsPresetId("SYSTEM_DEFAULT");
          setSalesTerms(salesTermsForQuotation(payload.systemDefault.terms));
        }
      }
      setError("");
      setResult((previous) => previous ? { ...previous, status: previous.status === "UNCONFIGURED" ? "UNCONFIGURED" : previous.status } : previous);
      notifyActionComplete("Đã tải lại danh mục profile, quy cách và điều khoản.");
    } catch (cause) {
      setCatalogProfilesError(friendlyErrorMessage(cause, "Không tải lại được dữ liệu tham chiếu."));
    } finally {
      setCatalogProfilesLoading(false);
    }
  }, [apiToken, salesTermsPresetId]);

  useEffect(() => {
    if (!apiToken) {
      setCatalogProfiles([]);
      setProductSpecifications([]);
      setCatalogProfilesLoading(false);
      setCatalogProfilesError("");
      return;
    }
    setCatalogProfilesLoading(true);
    setCatalogProfilesError("");
    void fetch("/api/v1/quotations/product-profiles", { headers: { Authorization: `Bearer ${apiToken}` } })
      .then(async (response) => {
        if (!response.ok) throw new Error("Không tải được danh mục sản phẩm. Kiểm tra đăng nhập và kết nối máy chủ.");
        const payload = await readApiJson<{ profiles?: ProductProfileOption[]; specifications?: TdswProductSpecification[] }>(response);
        setCatalogProfiles(payload.profiles ?? []);
        setProductSpecifications(payload.specifications ?? []);
      }).catch((cause) => {
        setCatalogProfiles([]);
        setProductSpecifications([]);
        setCatalogProfilesError(friendlyErrorMessage(cause, "Không tải được danh mục sản phẩm."));
      }).finally(() => {
        setCatalogProfilesLoading(false);
      });
  }, [apiToken, role]);

  const isMultiItem = additionalItems.length > 0;
  const getQuoteLineBusinessMultiplier = (item: QuotePreviewItem) => item.id === "item-1"
    ? lineBusinessMultiplier
    : additionalItems.find((additionalItem) => additionalItem.id === item.id)?.businessMultiplier
      ?? String(1 - (item.lineDiscountPercent ?? 0) / 100);
  const updateQuoteLineMultiplier = (itemId: string, value: string) => {
    if (itemId === "item-1") {
      setLineBusinessMultiplier(value);
      return;
    }
    setAdditionalItems((items) => items.map((item) => item.id === itemId ? { ...item, businessMultiplier: value } : item));
  };
  const buildMultiItems = () => {
    const rows: Array<Record<string, unknown> & { id: string; quantity: number; quantityUnit: string; multiplier: number; finishingOption: string; accessories?: Array<{ skuCode: string; quantity: number }> }> = [];
    const typeFactor = quotationTypeFactor(quotationType);
    const primaryFactor = Number(lineBusinessMultiplier) * typeFactor;
    const configuredSpecificationProfiles = selectedSpecificationPricingProfiles
      .filter((profile) => profile.isConfigured);
    const selectedSpecificationProfile = configuredSpecificationProfiles.find((profile) =>
      profile.profileCode === selectedProfileCode)
      ?? (configuredSpecificationProfiles.length === 1 ? configuredSpecificationProfiles[0] : undefined);
    const rootProfile = databaseSpecificationSelectionRequired
      ? selectedSpecificationProfile?.profileCode ?? ""
      : selectedProfileCode || (inputMode === "CUSTOM"
        ? productProfiles.find((profile) => profile.productCategory === productCategory
          && profileWoodOption(profile) === effectiveCustomWoodFaceType && profileStructureOption(profile) === effectiveCustomStructure
          && profileThermalProcess(profile) === effectiveCustomThermalProcess
          && (customCoreMaterials.length <= 1
            ? profile.coreMaterial === effectiveCustomCoreMaterial
            : Boolean(effectiveCustomCoreMaterial) && profile.coreMaterial === effectiveCustomCoreMaterial))?.profileCode ?? ""
        : "");
    const rootProfileRow = catalogProfiles.find((profile) => profile.profileCode === rootProfile);
    const rootQuantityUnit = databaseSpecificationSelectionRequired
      ? selectedSpecificationProfile?.unit ?? ""
      : salesUnitForTdswProduct(rootProfileRow) || "m²";
    const rootCustom = inputMode === "CUSTOM";
    const previousPrimary = revisionInfo?.items[0];
    const primaryAccessories = previousPrimary?.profileCode === rootProfile
      ? previousPrimary.accessoryItems?.filter((accessory) => accessory.skuCode !== subFramePackage).map(({ skuCode, quantity }) => ({ skuCode, quantity }))
      : undefined;
    if (!isValidTdswSalesQuantity(Number(areaSqm), rootProfileRow)) {
      throw new Error(isDeckingTileProduct(rootProfileRow)
        ? "Tấm gỗ vỉ yêu cầu nhập số nguyên theo đơn vị Vỉ."
        : "Với GLT dài 1 m, vui lòng nhập số lượng nguyên theo mét.");
    }
    rows.push({ id: "item-1", profileCode: rootProfile, profileVersion: rootProfileRow?.profileVersion,
      productCategory,
      specificationCode: selectedSpecification?.productCode ?? undefined,
      treatmentOption: selectedTreatment || (supportedTreatmentOptions.length === 1 ? supportedTreatmentOptions[0] : undefined),
      surfaceFinish: effectiveSurfaceFinish || (selectedSurfaceOptions.length === 1 ? selectedSurfaceOptions[0] : undefined),
      woodSpecies: rootCustom ? effectiveCustomWoodFaceType : woodFaceType,
      structureType: rootCustom ? effectiveCustomStructure : specType,
      coreMaterial: rootCustom ? effectiveCustomCoreMaterial : selectorCoreMaterial,
      productCode: rootProfileRow?.catalogProductCode ?? selectedSpecification?.productCode ?? undefined,
      ...(rootCustom ? { customDimensions: { thicknessMm: Number(thicknessMm), widthMm: Number(widthMm), lengthMm: Number(lengthMm) } } : {}),
      quantity: Number(areaSqm), quantityUnit: rootQuantityUnit, multiplier: primaryFactor, lineDiscountPercent: 100 - primaryFactor * 100,
      finishingOption: databaseSpecificationSelectionRequired
        ? effectiveDatabaseFinishingOption || ""
        : firstFinishingOption || "FINISHED",
      ...(databaseSpecificationSelectionRequired && selectedSpecificationDimension && effectiveSpecificationLength
        ? { specificationDimensions: {
          thicknessMm: Number(effectiveSpecificationThickness),
          widthMm: Number(effectiveSpecificationFinishedWidth),
          lengthMm: Number(effectiveSpecificationLength),
        } }
        : {}),
      subFramePackage, customerNotes: primaryItemNotes.trim(),
      internalNotes: primaryItemInternalNotes.trim(),
      ...(primaryAccessories?.length ? { accessories: primaryAccessories } : {}),
      ...(firstFinishingOption === "FINISHED_WITH_ACCESSORIES" && subFramePackage !== "NONE" && !primaryAccessories?.length ? { accessories: [] } : {}) });
    for (const item of additionalItems) {
      const itemProfile = catalogProfiles.find((profile) => profile.profileCode === item.profileCode) ?? null;
      if (!isValidTdswSalesQuantity(Number(item.quantity), itemProfile)) {
        throw new Error(isDeckingTileProduct(itemProfile)
          ? "Tấm gỗ vỉ yêu cầu nhập số nguyên theo đơn vị Vỉ."
          : "Với GLT dài 1 m, vui lòng nhập số lượng nguyên theo mét.");
      }
      rows.push({ id: item.id, profileCode: item.profileCode || "", profileVersion: item.profileVersion,
        productCategory: item.productCategory,
        specificationCode: item.specificationCode, treatmentOption: item.treatmentOption, surfaceFinish: item.surfaceFinish,
        woodSpecies: item.woodSpecies, structureType: item.structureType, coreMaterial: item.coreMaterial,
        productCode: itemProfile?.catalogProductCode ?? item.specificationCode ?? undefined,
        ...(item.specificationCode && WORKBOOK_SPECIFICATION_CATEGORIES.has(item.productCategory) ? {
          specificationDimensions: {
            thicknessMm: Number(item.thicknessMm),
            widthMm: Number(item.specificationFinishedWidthMm),
            lengthMm: Number(item.lengthMm),
          },
        } : {}),
        ...(item.customDimensions ? { customDimensions: { thicknessMm: Number(item.thicknessMm), widthMm: Number(item.widthMm), lengthMm: Number(item.lengthMm) } } : {}),
        quantity: Number(item.quantity), quantityUnit: item.quantityUnit || salesUnitForTdswProduct(itemProfile) || "m²",
        multiplier: Number(item.businessMultiplier) * typeFactor,
        lineDiscountPercent: 100 - Number(item.businessMultiplier) * typeFactor * 100, finishingOption: item.finishingOption, subFramePackage: item.subFramePackage,
        customerNotes: item.notes?.trim() ?? "", internalNotes: item.internalNotes?.trim() ?? "",
        ...(item.accessories?.length ? { accessories: item.accessories.filter((accessory) => accessory.skuCode !== item.subFramePackage) } : {}),
        ...(item.finishingOption === "FINISHED_WITH_ACCESSORIES" && item.subFramePackage !== "NONE" && !item.accessories?.length ? { accessories: [] } : {}) });
    }
    if (rows.some((item) => (!item.profileCode && !item.customDimensions && !item.specificationCode) || !Number.isFinite(item.quantity) || item.quantity <= 0
      || !Number.isFinite(item.multiplier) || item.multiplier <= 0 || !Number.isFinite(Number(item.lineDiscountPercent))
      || Number(item.lineDiscountPercent) >= 100)) {
      throw new Error("Hệ số kinh doanh từng hạng mục phải lớn hơn 0.");
    }
    return rows;
  };

  useEffect(() => {
    if (!apiToken) return;
    const controller = new AbortController();
    void fetch("/api/v1/quotations/customers", {
      headers: { Authorization: `Bearer ${apiToken}` }, signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) return;
      const payload = await readApiJson<{ customers?: string[] }>(response);
      setCustomerSuggestions(payload.customers ?? []);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [apiToken, role]);

  useEffect(() => {
    if (!apiToken || !["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"].includes(role)) return;
    const controller = new AbortController();
    void fetch("/api/v1/quotations/terms-presets", { headers: { Authorization: `Bearer ${apiToken}` }, signal: controller.signal })
      .then(async (response) => {
        const payload = await readApiJson<{ systemDefault: SalesTermsPreset; personalPresets?: SalesTermsPreset[]; preferredPresetId?: string | null; error?: string }>(response);
        if (!response.ok) throw new Error(payload.error ?? "Không tải được mẫu điều khoản");
        const systemDefault = payload.systemDefault as SalesTermsPreset;
        const personalPresets = Array.isArray(payload.personalPresets) ? payload.personalPresets as SalesTermsPreset[] : [];
        const preferredPreset = personalPresets.find((preset) => preset.id === payload.preferredPresetId)
          ?? personalPresets.find((preset) => preset.isPreferred);
        setSystemDefaultSalesTerms(systemDefault.terms);
        setPersonalTermsPresets(personalPresets);
        if (!salesTermsPresetSelectionTouched.current) {
          setSalesTerms(salesTermsForQuotation(preferredPreset?.terms ?? systemDefault.terms));
          setSalesTermsPresetId(preferredPreset?.id ?? "SYSTEM_DEFAULT");
        }
      }).catch((cause) => {
        if (!controller.signal.aborted) setError(friendlyErrorMessage(cause, "Không tải được mẫu điều khoản thương mại."));
      });
    return () => controller.abort();
  }, [apiToken, role]);

  useEffect(() => {
    if (!apiToken) return;
    const controller = new AbortController();
    void fetch("/api/v1/quotations/currency-rate", {
      headers: { Authorization: `Bearer ${apiToken}` }, signal: controller.signal,
    }).then(async (response) => {
      const payload = await readApiJson<{ exchangeRateUsd?: number; error?: string }>(response);
      if (!response.ok || typeof payload.exchangeRateUsd !== "number" || !Number.isFinite(payload.exchangeRateUsd) || payload.exchangeRateUsd <= 0) {
        throw new Error(payload.error ?? "Tỷ giá USD chưa được cấu hình.");
      }
      setUsdExchangeRate(payload.exchangeRateUsd);
      setUsdExchangeRateError("");
    }).catch((cause) => {
      if (!controller.signal.aborted) setUsdExchangeRateError(friendlyErrorMessage(cause, "Không tải được tỷ giá USD từ Phòng Báo giá."));
    });
    return () => controller.abort();
  }, [apiToken]);

  useEffect(() => {
    const openHistory = (event: Event) => {
      const detail = (event as CustomEvent<{ rfqId?: unknown; action?: string }>).detail;
      if (typeof detail?.rfqId !== "string" || !/^[1-9]\d*$/.test(detail.rfqId)) return;
      if (detail.action === "REVISION") {
        selectSalesSection("create");
        void startRevision(detail.rfqId);
      } else if (detail.action === "DETAIL") {
        selectSalesSection("rfqs");
        setSalesDetailId(detail.rfqId);
      } else if (detail.action === "APPROVAL" && ["SALES_DIRECTOR", "SALES_TEAM_LEAD"].includes(role)) {
        selectSalesSection("overview");
        setApprovalDetailId(detail.rfqId);
      } else {
        selectSalesSection("rfqs");
        if (role === "SALES_DIRECTOR") setApprovalDetailId(detail.rfqId);
        else setSalesDetailId(detail.rfqId);
      }
    };
    window.addEventListener(RFQ_OPEN_EVENT, openHistory);
    return () => window.removeEventListener(RFQ_OPEN_EVENT, openHistory);
  }, [apiToken, role]);

  const areaPerBoardSqm = Number(widthMm) * Number(lengthMm) / 1_000_000;
  const estimatedBoardCount = areaPerBoardSqm > 0 && Number(areaSqm) > 0 ? Math.ceil(Number(areaSqm) / areaPerBoardSqm) : 0;
  const netWoodVolumeM3 = Number(areaSqm) * Number(thicknessMm) / 1000;
  const physicsWarning = Number(widthMm) >= 140 && ["SOLID", "2_LAYER"].includes(specType);
  const currentInputSignature = () => JSON.stringify([inputMode, salesProductDirection, specType, productCategory,
    selectedSpecificationProductName, selectedSpecificationCode, selectedSpecificationWoodMaterial,
    selectedSpecificationFinishLayer, selectedSpecificationThickness, selectedSpecificationFinishedWidth,
    selectedSpecificationOverallWidth, selectedSpecificationLength, selectedSpecificationFinishingOption,
    selectedTreatment, selectedSurfaceFinish,
    selectedProductApplication, mockupTreatments, mockupSurfaces, mockupApplications, thicknessMm, widthMm,
    lengthMm, lengthSelectionIsPerUnit, woodFaceCode, woodFaceType, selectorCoreMaterial,
    selectorConstructionVariant, selectorThermalProcess, finishType, areaSqm, mockQuantityUnit, subFramePackage,
    solidThicknessM, selectedProfileCode, useMasterOverrides, additionalItems.map(additionalItemPricingInput),
    firstFinishingOption, quotationType, orderBusinessMultiplier, otherCifFeesVnd, vatRate]);
  const currentSignature = () => JSON.stringify([currentInputSignature(), lineBusinessMultiplier]);
  const buildDemoItems = (): DemoQuotationItem[] => {
    const additional = additionalItems.map((item): DemoQuotationItem => ({
      id: item.id,
      productName: item.specificationProductName || salesDisplayCategory(item.productCategory),
      productCode: item.specificationCode || item.profileCode || "DEMO",
      profileLabel: item.specificationCode || item.profileCode || "Profile demo",
      woodMaterial: item.woodSpecies || "Chưa chọn",
      finishLayer: item.finishingOption,
      treatments: item.mockupTreatments?.length ? item.mockupTreatments : (item.treatmentOption ? [item.treatmentOption] : []),
      surfaces: item.mockupSurfaces?.length ? item.mockupSurfaces : (item.surfaceFinish ? [item.surfaceFinish] : []),
      applications: item.mockupApplications?.length ? item.mockupApplications : (item.productApplication ? [item.productApplication] : []),
      dimensions: [item.thicknessMm, item.widthMm, item.lengthMm].filter(Boolean).join(" × ") || "Quy cách demo",
      finishingOption: item.finishingOption,
      quantity: Number(item.quantity),
      quantityUnit: item.quantityUnit || "m²",
      baseUnitPriceVnd: DEMO_BASE_UNIT_PRICE_VND,
      businessMultiplier: Number(item.businessMultiplier) * quotationTypeFactor(quotationType),
    }));
    if (!databaseSpecificationSelectionRequired) {
      const selectedDemoProfile = salesSelectableProfiles.find((profile) => profile.profileCode === selectedProfileCode)
        ?? salesSelectableProfiles.find((profile) => profile.productCategory === productCategory);
      const genericPrimary: DemoQuotationItem = {
        id: "item-1",
        productName: selectedDemoProfile?.productName || salesDisplayCategory(productCategory),
        productCode: selectedDemoProfile?.catalogProductCode || selectedProfileCode || productCategory || "PRODUCT-DEMO",
        profileLabel: selectedDemoProfile ? profileDimensionSummary(selectedDemoProfile) : "Cấu hình giao diện demo",
        woodMaterial: selectorWoodSpecies || woodFaceType || "Chưa chọn",
        finishLayer: selectorCoreMaterial || finishType || "Theo lựa chọn giao diện",
        treatments: [selectorThermalProcess, selectedTreatment].filter(Boolean),
        surfaces: [finishType, selectedSurfaceFinish].filter(Boolean),
        applications: selectedProductApplication ? [selectedProductApplication] : [],
        dimensions: inputMode === "CUSTOM"
          ? [thicknessMm, widthMm, lengthMm].filter(Boolean).join(" × ") || "Quy cách tùy chỉnh demo"
          : selectedDemoProfile ? profileDimensionSummary(selectedDemoProfile) : "Quy cách theo lựa chọn giao diện",
        finishingOption: firstFinishingOption || "Hoàn thiện demo",
        quantity: Number(areaSqm),
        quantityUnit: salesUnitForTdswProduct(selectedDemoProfile) || "m²",
        baseUnitPriceVnd: DEMO_BASE_UNIT_PRICE_VND,
        businessMultiplier: Number(lineBusinessMultiplier) * quotationTypeFactor(quotationType),
      };
      return [genericPrimary, ...additional];
    }
    const sourceSpecification = selectedSpecification ?? selectedSpecificationDimension
      ?? selectedSpecificationAnchor ?? selectedSpecificationImageProfiles[0];
    const selectedLengthMm = Number(effectiveSpecificationLength);
    const dimensions = sourceSpecification
      ? specificationDimensionLabel(sourceSpecification, Number.isFinite(selectedLengthMm) && selectedLengthMm > 0 ? selectedLengthMm : undefined)
      : "Chưa chọn quy cách";
    const primaryMultiplier = Number(lineBusinessMultiplier) * quotationTypeFactor(quotationType);
    const primary: DemoQuotationItem = {
      id: "item-1",
      productName: selectedSpecificationProductName || sourceSpecification?.productName || "Sản phẩm TDSW",
      productCode: sourceSpecification?.productCode ?? (selectedSpecificationCode || "TDSW-DEMO"),
      profileLabel: selectedSpecificationImageProfiles[0]
        ? specificationImageLabel(selectedSpecificationImageProfiles[0]) : "Profile demo",
      woodMaterial: effectiveSpecificationWoodMaterial || "Chưa chọn",
      finishLayer: effectiveSpecificationFinishLayer || "Chưa chọn",
      treatments: mockupTreatments,
      surfaces: mockupSurfaces.length ? mockupSurfaces : (effectiveSurfaceFinish ? [effectiveSurfaceFinish] : []),
      applications: mockupApplications.length ? mockupApplications : (selectedProductApplication ? [selectedProductApplication] : []),
      dimensions,
      finishingOption: firstFinishingOption || "Hoàn thiện demo",
      quantity: Number(areaSqm),
      quantityUnit: mockQuantityUnit,
      baseUnitPriceVnd: DEMO_BASE_UNIT_PRICE_VND,
      businessMultiplier: primaryMultiplier,
    };
    return [primary, ...additional];
  };
  const buildDemoResult = (): QuoteResult => {
    const demoItems = buildDemoItems();
    const listSubtotal = roundVND(demoItems.reduce((sum, item) => sum + item.baseUnitPriceVnd * item.quantity, 0));
    const lineSubtotal = roundVND(demoItems.reduce((sum, item) =>
      sum + item.baseUnitPriceVnd * item.quantity * item.businessMultiplier, 0));
    const beforeVat = roundVND((lineSubtotal + deliveryFeesVnd) * Number(orderBusinessMultiplier));
    const vat = roundVND(beforeVat * vatRate);
    const effectiveMultiplier = (listSubtotal + deliveryFeesVnd) > 0
      ? beforeVat / (listSubtotal + deliveryFeesVnd) : Number(orderBusinessMultiplier);
    const executiveRoute = beforeVat >= 500_000_000 || effectiveMultiplier < 0.95;
    const demoResultItems = demoItems.map((item) => {
      const quotedUnitPrice = roundVND(item.baseUnitPriceVnd * item.businessMultiplier);
      return {
        id: item.id,
        productFamily: item.id === "item-1"
          ? productCategory
          : additionalItems.find((additionalItem) => additionalItem.id === item.id)?.productCategory ?? productCategory,
        productSpec: `${item.productName} · ${item.profileLabel} · ${item.dimensions}`,
        profileCode: item.productCode,
        productCode: item.productCode,
        specificationCode: item.productCode,
        treatmentOption: item.treatments.join(", "),
        surfaceFinish: item.surfaces.join(", "),
        productApplication: item.applications.join(", "),
        finishingOption: "FINISHED" as const,
        quantity: item.quantity,
        quantityUnit: item.quantityUnit,
        baseUnitPrice: item.baseUnitPriceVnd,
        quotedUnitPrice,
        subtotalAmountVnd: roundVND(quotedUnitPrice * item.quantity),
        lineDiscountPercent: 100 - item.businessMultiplier * 100,
      };
    });
    const approvalReason = executiveRoute
      ? beforeVat >= 500_000_000 ? "Giá trị trước VAT đạt ngưỡng demo 500 triệu VND." : "Hệ số hiệu lực demo thấp hơn 0,95."
      : demoItems.some((item) => item.businessMultiplier < 1) || Number(orderBusinessMultiplier) < 1
        ? ""
        : paymentDepositPercent < 50 ? "Tạm ứng dưới 50%; cần Giám đốc duyệt."
          : "Luồng demo luôn đi qua cấp duyệt để kiểm thử workflow.";
    return {
      isCalculated: true,
      isDemo: true,
      status: "DEMO_CALCULATED",
      approvalStatus: "PENDING_TEAM_LEAD",
      approvalLevelPreview: executiveRoute ? "EXECUTIVE" : "SALES_DIRECTOR",
      approvalReasonPreview: approvalReason,
      proposedPriceVnd: demoResultItems[0]?.quotedUnitPrice ?? DEMO_BASE_UNIT_PRICE_VND,
      baseTargetPriceVnd: DEMO_BASE_UNIT_PRICE_VND,
      subtotalVnd: beforeVat,
      vatVnd: vat,
      grandTotalVnd: beforeVat + vat,
      salesMultiplier: Number(lineBusinessMultiplier),
      vatRate: vatRate as 0 | 0.08 | 0.1,
      items: demoResultItems,
    };
  };
  const paymentDepositPercent = salesTerms?.deposit1Percent ?? 50;
  const paymentApprovalRequired = Boolean(salesTerms && paymentDepositPercent < 50);
  const effectiveApprovalLevelPreview = paymentApprovalRequired && result?.approvalLevelPreview === "AUTO_APPROVED"
    ? "SALES_DIRECTOR" : result?.approvalLevelPreview;
  const paymentApprovalReasonPreview = `Tạm ứng ${paymentDepositPercent}% dưới ngưỡng 50%; cần nhập lý do.`;
  const effectiveApprovalReasonPreview = result?.isDemo
    ? `${role === "SALES_STAFF" ? "Luồng demo: Sales → Trưởng nhóm → " : "Luồng demo: Trưởng nhóm → "}${result.approvalLevelPreview === "EXECUTIVE" ? "Tổng Giám đốc." : "Giám đốc Điều hành và Kinh doanh."} ${result.approvalReasonPreview ?? ""}`
    : !paymentApprovalRequired
      ? result?.approvalReasonPreview
      : result?.approvalLevelPreview === "AUTO_APPROVED"
        ? `${paymentApprovalReasonPreview} Báo giá sẽ trình Giám đốc Kinh doanh duyệt.`
        : [result?.approvalReasonPreview, result?.approvalLevelPreview === "EXECUTIVE"
          ? `${paymentApprovalReasonPreview} Tuyến Tổng Giám đốc được giữ nguyên.`
          : `${paymentApprovalReasonPreview} Lý do tạm ứng sẽ được gửi kèm.`]
          .filter(Boolean).join(" ");
  const selectedProfile = productProfiles.find((profile) => profile.profileCode === selectedProfileCode) ?? null;
  const availableWoodChoices = profileWoodChoices(productProfiles);
  const effectiveWoodSpecies = uniqueOptionDefault(availableWoodChoices.map((choice) => choice.value), selectorWoodSpecies);
  const woodFilteredProfiles = productProfiles.filter((profile) => profileWoodChoiceKey(profile) === effectiveWoodSpecies);
  const unknownWoodProfile = woodFilteredProfiles.find((profile) => profileWoodOption(profile) === "__UNSPECIFIED__");
  const availableStructures = Array.from(new Set(woodFilteredProfiles.map(profileStructureOption)));
  const effectiveStructure = uniqueOptionDefault(availableStructures, selectorStructure);
  const structureProfiles = woodFilteredProfiles.filter((profile) => profileStructureOption(profile) === effectiveStructure);
  const availableCoreMaterials = Array.from(new Set(structureProfiles.map((profile) => profile.coreMaterial)));
  const hasSelectableCore = availableCoreMaterials.some(hasSeparateCoreChoice);
  const effectiveCoreMaterial = uniqueOptionDefault(availableCoreMaterials, selectorCoreMaterial);
  const coreProfiles = structureProfiles.filter((profile) => profile.coreMaterial === effectiveCoreMaterial);
  const availableConstructionVariants = constructionVariants(coreProfiles);
  const effectiveConstructionVariant = uniqueOptionDefault(availableConstructionVariants, selectorConstructionVariant);
  const constructionProfiles = coreProfiles.filter((profile) => profileConstructionVariant(profile) === effectiveConstructionVariant);
  const thermalProcessOptions = [...new Set(constructionProfiles.map((profile) => profile.thermalProcess
    ?? profileThermalProcess({ productName: profile.productName })))].sort();
  const effectiveThermalProcess = uniqueOptionDefault(thermalProcessOptions, selectorThermalProcess);
  const dimensionProfiles = constructionProfiles.filter((profile) => (profile.thermalProcess
    ?? profileThermalProcess({ productName: profile.productName })) === effectiveThermalProcess)
    .sort(compareProfilesByDimensions);
  const dimensionGroups = groupProfilesByDimensions(dimensionProfiles.filter(hasStandardDimensions));
  const standardDimensionProfiles = dimensionProfiles.filter(hasStandardDimensions);
  const selectedThickness = Number(thicknessMm) || null;
  const selectedWidth = Number(widthMm) || null;
  const standardThicknessOptions = [...new Set(standardDimensionProfiles.filter((profile) =>
    (selectedWidth === null || profile.widthMm === selectedWidth)
      && (lengthSelectionIsPerUnit ? profile.lengthMm === null
        : lengthMm === "" || profile.lengthMm === (Number(lengthMm) || null)))
    .map((profile) => profile.thicknessMm).filter((value): value is number => value !== null))].sort((a, b) => a - b);
  const effectiveThickness = uniqueValueDefault(standardThicknessOptions, selectedThickness);
  const standardWidthOptions = [...new Set(standardDimensionProfiles.filter((profile) => (effectiveThickness === undefined || profile.thicknessMm === effectiveThickness)
    && (lengthSelectionIsPerUnit ? profile.lengthMm === null
      : lengthMm === "" || profile.lengthMm === (Number(lengthMm) || null)))
    .map((profile) => profile.widthMm).filter((value): value is number => value !== null))].sort((a, b) => a - b);
  const effectiveWidth = uniqueValueDefault(standardWidthOptions, selectedWidth);
  const standardLengthOptions = [...new Set(standardDimensionProfiles.filter((profile) => (effectiveThickness === undefined || profile.thicknessMm === effectiveThickness)
    && (effectiveWidth === undefined || profile.widthMm === effectiveWidth))
    .map((profile) => profile.lengthMm))].sort((a, b) => (a ?? 0) - (b ?? 0));
  const lengthOptionValues = standardLengthOptions.map((value) => value === null ? "__PER_UNIT__" : String(value));
  const effectiveLengthOption = uniqueOptionDefault(lengthOptionValues, lengthSelectionIsPerUnit ? "__PER_UNIT__" : lengthMm);
  const effectiveLength = effectiveLengthOption === "__PER_UNIT__"
    ? null
    : effectiveLengthOption ? Number(effectiveLengthOption) : undefined;
  const standardLengthUnit = standardDimensionProfiles.find((profile) => profile.lengthMm === null)?.unit;
  const selectedDimensionGroup = effectiveLengthOption
    ? dimensionGroups.find((group) => group.profiles.some((profile) =>
      profile.thicknessMm === effectiveThickness && profile.widthMm === effectiveWidth
      && profile.lengthMm === effectiveLength)) ?? null
    : null;
  const customWoodChoices = profileWoodChoices(productProfiles);
  const effectiveCustomWoodFaceType = uniqueOptionDefault(customWoodChoices.map((choice) => choice.value), woodFaceType);
  const customWoodProfiles = productProfiles.filter((profile) => profileWoodOption(profile) === effectiveCustomWoodFaceType);
  const customAvailableStructures = Array.from(new Set(customWoodProfiles.map(profileStructureOption)));
  const effectiveCustomStructure = uniqueOptionDefault(customAvailableStructures, specType);
  const customCoreProfiles = customWoodProfiles.filter((profile) => profileStructureOption(profile) === effectiveCustomStructure);
  const customCoreMaterials = Array.from(new Set(customCoreProfiles.map((profile) => profile.coreMaterial)));
  const customHasSelectableCore = customCoreMaterials.some(hasSeparateCoreChoice);
  const effectiveCustomCoreMaterial = uniqueOptionDefault(customCoreMaterials, selectorCoreMaterial);
  const customThermalOptions = [...new Set(customCoreProfiles.map(profileThermalProcess))].sort();
  const effectiveCustomThermalProcess = uniqueOptionDefault(customThermalOptions, selectorThermalProcess);
  const customProfilesForConfiguration = customCoreProfiles.filter((profile) =>
    (customCoreMaterials.length <= 1 ? profile.coreMaterial === effectiveCustomCoreMaterial
      : Boolean(effectiveCustomCoreMaterial) && profile.coreMaterial === effectiveCustomCoreMaterial)
    && profileThermalProcess(profile) === effectiveCustomThermalProcess);
  const availableFinishes = [...new Set(customProfilesForConfiguration
    .map((profile) => profile.finishType).filter((value): value is string => Boolean(value)))];
  const uniqueAvailableFinish = uniqueOptionDefault(availableFinishes, finishType);
  const customProfilesForGuardrails = customProfilesForConfiguration.filter((profile) =>
    !finishType || profile.finishType === finishType);
  const customDimensionRanges = (key: "thicknessMm" | "widthMm" | "lengthMm") => {
    const values = [...new Set(customProfilesForGuardrails.map((profile) => profile[key]).filter((value): value is number => typeof value === "number"))].sort((a, b) => a - b);
    return values.length ? { min: values[0], max: values[values.length - 1], values,
      steps: [...new Set(values.slice(1).map((value, index) => value - values[index]))].sort((a, b) => a - b) } : null;
  };
  const customGuardrails = { thicknessMm: customDimensionRanges("thicknessMm"), widthMm: customDimensionRanges("widthMm"), lengthMm: customDimensionRanges("lengthMm") };
  const primaryReferenceProfile = selectedProfile
    ?? (inputMode === "CUSTOM" ? customProfilesForGuardrails[0] : standardDimensionProfiles[0])
    ?? productProfiles[0] ?? null;
  const primaryRepresentativeProfile = resolveRepresentativeProfileCode({
    selectedProfile: inputMode === "STANDARD" ? selectedProfile : null,
    customProfilesForGuardrails: inputMode === "CUSTOM" ? customProfilesForGuardrails : [],
    productProfiles,
    productCategory,
    woodSpecies: inputMode === "CUSTOM" ? effectiveCustomWoodFaceType : effectiveWoodSpecies,
    structureType: inputMode === "CUSTOM" ? effectiveCustomStructure : effectiveStructure,
  });
  const mappedSpecificationProfile = selectedSpecificationPricingProfiles.find((profile) => profile.isConfigured) ?? null;
  const primaryQuantityProfile = databaseSpecificationSelectionRequired
    ? mappedSpecificationProfile
    : primaryReferenceProfile ?? productProfiles.find((profile) => profile.productCategory === productCategory) ?? null;
  const primaryQuantityPresentation = databaseSpecificationSelectionRequired
    ? salesQuantityPresentationForTdswProduct(primaryQuantityProfile)
    : salesQuantityPresentationForTdswProduct(primaryQuantityProfile);
  const primaryQuantityUnit = databaseSpecificationSelectionRequired
    ? primaryQuantityProfile?.unit ?? ""
    : salesUnitForTdswProduct(primaryQuantityProfile) || "m²";
  const primaryQuantityLabel = databaseSpecificationSelectionRequired
    ? formatQuantityWithUnit(Number(areaSqm || 0), primaryQuantityUnit)
    : formatTdswSalesQuantity(Number(areaSqm || 0), primaryQuantityProfile);
  const primaryMockSummary = [
    selectedSpecificationCode,
    effectiveSpecificationWoodMaterial,
    effectiveSpecificationFinishLayer,
    effectiveTreatment,
    selectedSpecificationDimension && effectiveSpecificationLength
      ? specificationDimensionLabel(selectedSpecificationDimension, Number(effectiveSpecificationLength))
      : "",
    effectiveSurfaceFinish,
    selectedProductApplication,
  ].filter(Boolean).join(" · ");
  const primaryFinishingProfiles = selectedDimensionGroup?.profiles ?? dimensionProfiles;
  const primaryFinishingOptions = availableFinishingOptions(primaryFinishingProfiles);
  const effectiveFirstFinishingOption = uniqueOptionDefault(primaryFinishingOptions, firstFinishingOption);
  const primaryLengthHintProfile = primaryReferenceProfile ?? standardDimensionProfiles[0] ?? productProfiles[0] ?? null;
  const primaryLengthHint = salesLengthStepHint(primaryLengthHintProfile);
  const primaryBlankWidthHint = inputMode === "STANDARD"
    ? selectedProfile ? blankWidthReference(selectedProfile) : ""
    : primaryReferenceProfile && primaryReferenceProfile.widthMm === Number(widthMm)
      ? blankWidthReference(primaryReferenceProfile) : "";
  const profileForQuoteItem = (itemId: string) => {
    if (itemId === "item-1") return primaryReferenceProfile;
    const item = additionalItems.find((candidate) => candidate.id === itemId);
    return item ? catalogProfiles.find((profile) => profile.profileCode === item.profileCode) ?? null : null;
  };
  const customExactConfiguredProfile = customProfilesForConfiguration.some((profile) =>
    profile.isConfigured
    && profile.thicknessMm === Number(thicknessMm)
    && profile.widthMm === Number(widthMm)
    && profile.lengthMm === Number(lengthMm)
    && (!finishType || profile.finishType === finishType));
  const sourceSelectionsHaveData = !databaseSpecificationSelectionRequired
    || Boolean(selectedSpecification
      && effectiveDatabaseFinishingOption
      && (supportedTreatmentOptions.length === 0 || supportedTreatmentOptions.includes(effectiveTreatment)));
  const canCalculatePrimary = inputMode === "STANDARD"
    ? sourceSelectionsHaveData
    : Boolean(effectiveCustomWoodFaceType && effectiveCustomStructure && effectiveCustomCoreMaterial
      && effectiveCustomThermalProcess && [thicknessMm, widthMm, lengthMm].every((value) => Number.isFinite(Number(value)) && Number(value) > 0)
      && customExactConfiguredProfile);
  const rawQuotePreviewItems: QuotePreviewItem[] = result?.items?.length ? result.items
    : result?.isCalculated && typeof result.proposedPriceVnd === "number" ? [{
      id: "item-1", productFamily: productCategory, productSpec: selectedProfile ? profileDimensionSummary(selectedProfile) : specType,
      finishingOption: firstFinishingOption || "FINISHED", quantity: Number(areaSqm),
      quantityUnit: salesUnitForTdswProduct(primaryQuantityProfile) || result.quantityUnit || "m²",
      baseUnitPrice: result.baseTargetPriceVnd ?? result.proposedPriceVnd, quotedUnitPrice: result.proposedPriceVnd,
      subtotalAmountVnd: roundVND(result.proposedPriceVnd * Number(areaSqm)), lineDiscountPercent: 100 - Number(lineBusinessMultiplier) * 100,
    }] : [];
  const quotePreviewItems = rawQuotePreviewItems.map((item) => ({
    ...item,
    quantityUnit: salesUnitForTdswProduct(profileForQuoteItem(item.id)) || item.quantityUnit,
  }));
  const resultListSubtotalVnd = roundVND(quotePreviewItems.reduce((total, item) => total + item.baseUnitPrice * item.quantity, 0));
  const resultLineDiscountedSubtotalVnd = roundVND(quotePreviewItems.reduce((total, item) => total + item.subtotalAmountVnd, 0));
  const resultLineDiscountAmountVnd = roundVND(quotePreviewItems.reduce((total, item) => total
    + (item.lineDiscountAmountVnd ?? roundVND(item.baseUnitPrice * item.quantity - item.subtotalAmountVnd)), 0));
  const resultSubtotalVnd = result?.subtotalVnd ?? resultLineDiscountedSubtotalVnd;
  const requiresPriceAdjustmentReason = quotationType === "MOCKUP"
    || Number(lineBusinessMultiplier) !== 1 || Number(orderBusinessMultiplier) !== 1
    || additionalItems.some((item) => Number(item.businessMultiplier) !== 1);
  const deliveryFeesVnd = Number(otherCifFeesVnd) > 0 ? Number(otherCifFeesVnd) : 0;
  const resultOrderDiscountAmountVnd = roundVND(resultLineDiscountedSubtotalVnd + deliveryFeesVnd - resultSubtotalVnd);
  const resultVatVnd = result?.vatVnd ?? roundVND(resultSubtotalVnd * vatRate);
  const resultGrandTotalVnd = result?.grandTotalVnd ?? roundVND(resultSubtotalVnd + resultVatVnd);
  const presentationExchangeRate = quotationCurrency === "VND" ? 1
    : quotationCurrency === "USD" ? usdExchangeRate : Number(exchangeRateVndPerUnit);
  const formatPresentationMoney = (amountVnd: number) => presentationExchangeRate && presentationExchangeRate > 0
    ? new Intl.NumberFormat(quotationCurrency === "VND" ? "vi-VN" : "en-US", {
      style: "currency", currency: quotationCurrency, maximumFractionDigits: quotationCurrency === "VND" ? 0 : 2,
    }).format(roundVND(amountVnd) / presentationExchangeRate)
    : "—";
  function buildDraftPdfInput(): DraftQuotationPdfInput {
    if (!result?.isCalculated || calculatedSignature !== currentSignature()) {
      throw new Error("Hãy đợi giá được cập nhật trước khi xem bản nháp.");
    }
    const customerNote = customerNotesForQuotation();
    if (customerNote.length > 500) {
      throw new Error("Ghi chú chung vượt quá 500 ký tự sau khi thêm ghi chú báo giá hàng mẫu.");
    }
    if (!quotePreviewItems.length) throw new Error("Không có hạng mục giá để đưa vào bản nháp PDF.");
    if (quotationCurrency !== "VND" && (!presentationExchangeRate || presentationExchangeRate <= 0)) {
      throw new Error(`Không có tỷ giá hợp lệ để xem bản nháp bằng ${quotationCurrency}.`);
    }
    const selectedTerms = salesTerms ?? systemDefaultSalesTerms;
    const terms = salesTermsForQuotation(selectedTerms);
    const legalTerms = legalTermsFromSalesTerms({
      ...terms,
      progressTerms: selectedTerms?.progressTerms.trim()
        ? terms.progressTerms : "Tiến độ giao hàng dự kiến: 10-12 tuần kể từ khi xác nhận triển khai.",
      advanceGuaranteeTerms: selectedTerms?.advanceGuaranteeTerms.trim()
        ? terms.advanceGuaranteeTerms : "Bảo hành 24 tháng theo chính sách bảo hành của Trần Đức Homes.",
    });
    const items = quotePreviewItems.map((item) => {
      const profile = profileForQuoteItem(item.id);
      const additionalItem = additionalItems.find((candidate) => candidate.id === item.id);
      const customDimensions = item.id === "item-1" && inputMode === "CUSTOM"
        ? { thicknessMm: Number(thicknessMm), widthMm: Number(widthMm), lengthMm: Number(lengthMm) }
        : additionalItem?.customDimensions
          ? { thicknessMm: Number(additionalItem.thicknessMm), widthMm: Number(additionalItem.widthMm), lengthMm: Number(additionalItem.lengthMm) }
          : undefined;
      const productCode = profile?.catalogProductCode ?? item.productCode;
      return {
        id: item.id,
        productCode: productCode ?? undefined,
        productFamily: item.productFamily || "TDH",
        productSpec: item.productSpec || "Quy cách cần xác nhận",
        description: profile ? profileDisplayName(profile) : item.productSpec || "Quy cách cần xác nhận",
        finishingOption: item.finishingOption || "FINISHED",
        thicknessMm: customDimensions?.thicknessMm ?? item.thicknessMm ?? profile?.thicknessMm,
        widthMm: customDimensions?.widthMm ?? item.widthMm ?? profile?.widthMm,
        lengthMm: customDimensions?.lengthMm ?? item.lengthMm ?? profile?.lengthMm,
        quantity: item.quantity,
        quantityUnit: item.quantityUnit || "m²",
        baseUnitPrice: item.baseUnitPrice,
        quotedUnitPrice: item.quotedUnitPrice,
        subtotalAmountVnd: item.subtotalAmountVnd,
        lineDiscountPercent: item.lineDiscountPercent,
        lineDiscountAmountVnd: item.lineDiscountAmountVnd,
        notes: item.customerNotes ?? item.notes ?? (item.id === "item-1" ? primaryItemNotes : additionalItem?.notes) ?? "",
      };
    });
    const firstItem = items[0];
    return {
      customerName: customerName.trim(),
      projectName: projectName.trim(),
      location: projectLocation.trim(),
      customerNotes: customerNote,
      productCategory: firstItem.productFamily || "TDH",
      specType: specType || "Quy cách cần xác nhận",
      woodFaceType: woodFaceType || "Chưa chọn",
      subFramePackage,
      areaSqm: items.reduce((sum, item) => sum
        + (salesUnitForTdswProduct(profileForQuoteItem(item.id)) === "m²" ? item.quantity : 0), 0),
      rfqCode: "BẢN NHÁP",
      proposedPriceVnd: resultSubtotalVnd,
      currency: quotationCurrency,
      ...(presentationExchangeRate ? { exchangeRateVndPerUnit: presentationExchangeRate } : {}),
      vatRate: vatRate === 0 || vatRate === 0.08 || vatRate === 0.1 ? vatRate : 0.08,
      items,
      orderDiscountPercent: orderDiscountPercentForRequest(orderBusinessMultiplier),
      legalTerms,
      quoteValidityDays: terms.quoteValidityDays,
      incoterm: incoterm.trim(),
      destinationPort: destinationPort.trim(),
      freightVnd: 0,
      insuranceVnd: 0,
      otherCifFeesVnd: deliveryFeesVnd,
    };
  }
  function openDraftPdfPreview() {
    try {
      setError("");
      setDraftPdfData(buildDraftPdfInput());
      setDraftPdfPreviewOpen(true);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không thể tạo bản nháp PDF."));
    }
  }

  useEffect(() => {
    if (inputMode !== "CUSTOM" || finishType === uniqueAvailableFinish) return;
    setFinishType(uniqueAvailableFinish);
  }, [inputMode, finishType, uniqueAvailableFinish]);

  function chooseCompatibleProfile(profiles: ProductProfileOption[], finishOption = firstFinishingOption) {
    const matchingFinish = matchingFinishProfiles(profiles, finishOption);
    const profile = matchingFinish.find((item) => item.isConfigured && hasStandardDimensions(item))
      ?? matchingFinish.find(hasStandardDimensions)
      ?? matchingFinish[0];
    if (!profile) { setSelectedProfileCode(""); return; }
    setSelectedProfileCode(profile.profileCode);
    applyProfileCascade(profile);
    setResult(profile.isConfigured ? null : {
      success: true,
      isCalculated: false,
      status: "UNCONFIGURED",
      message: "Sản phẩm đã có trong danh mục nhưng chưa có đủ dữ liệu giá và định mức đã duyệt để tính. Vui lòng liên hệ Phòng Báo giá/Kỹ thuật.",
    });
    setCalculatedSignature("");
    setCalculatedInputSignature("");
  }

  function clearStandardProfileSelection() {
    setSelectedProfileCode("");
    setThicknessMm("");
    setWidthMm("");
    setLengthMm("");
    setLengthSelectionIsPerUnit(false);
    setResult(null);
    setSavedRfq(null);
    setCalculatedSignature("");
    setCalculatedInputSignature("");
  }

  function chooseStandardDimension(profiles: ProductProfileOption[], finishOption = firstFinishingOption) {
    if (!finishOption) {
      setSelectedProfileCode("");
      setResult(null);
      setSavedRfq(null);
      setCalculatedSignature("");
      setCalculatedInputSignature("");
      return;
    }
    const finishChoices = matchingFinishProfiles(profiles, finishOption);
    if (!finishChoices.length) {
      setSelectedProfileCode("");
      setResult(null);
      setSavedRfq(null);
      setCalculatedSignature("");
      setCalculatedInputSignature("");
      return;
    }
    const exactVariant = finishChoices.find((profile) => profile.profileCode === selectedProfileCode);
    chooseCompatibleProfile(exactVariant ? [exactVariant] : finishChoices);
  }

  function changeStandardThickness(value: string) {
    setThicknessMm(value); setWidthMm(""); setLengthMm(""); setSelectedProfileCode("");
    setLengthSelectionIsPerUnit(false);
    setResult(null); setSavedRfq(null); setCalculatedSignature(""); setCalculatedInputSignature("");
  }

  function changeStandardWidth(value: string) {
    setWidthMm(value); setLengthMm(""); setSelectedProfileCode("");
    setLengthSelectionIsPerUnit(false);
    setResult(null); setSavedRfq(null); setCalculatedSignature(""); setCalculatedInputSignature("");
  }

  function changeStandardLength(value: string) {
    const length = value === "__PER_UNIT__" ? null : Number(value);
    const exactProfiles = standardDimensionProfiles.filter((profile) =>
      (selectedThickness === null || profile.thicknessMm === selectedThickness)
        && (selectedWidth === null || profile.widthMm === selectedWidth)
        && profile.lengthMm === length);
    const hasConfirmedDimensions = selectedThickness !== null && selectedWidth !== null;
    if (!hasConfirmedDimensions) {
      setLengthSelectionIsPerUnit(length === null);
      setLengthMm(length === null ? "" : String(length));
      setSelectedProfileCode("");
      setResult(null);
      setSavedRfq(null);
      setCalculatedSignature("");
      setCalculatedInputSignature("");
      return;
    }
    const nextFinishingOption = uniqueOptionDefault(availableFinishingOptions(exactProfiles), firstFinishingOption);
    setLengthSelectionIsPerUnit(length === null);
    setLengthMm(length === null ? "" : String(length));
    setFirstFinishingOption(nextFinishingOption);
    chooseStandardDimension(exactProfiles, nextFinishingOption);
  }

  const standardThicknessOptionsKey = JSON.stringify(standardThicknessOptions);
  const standardWidthOptionsKey = JSON.stringify(standardWidthOptions);
  const standardLengthOptionsKey = JSON.stringify(lengthOptionValues);
  useEffect(() => {
    if (inputMode !== "STANDARD" || selectedProfileCode) return;

    const nextThickness = uniqueValueDefault(standardThicknessOptions, selectedThickness);
    if (nextThickness !== undefined && nextThickness !== selectedThickness) {
      changeStandardThickness(String(nextThickness));
      return;
    }

    const nextWidth = uniqueValueDefault(standardWidthOptions, selectedWidth);
    if (nextWidth !== undefined && nextWidth !== selectedWidth) {
      changeStandardWidth(String(nextWidth));
      return;
    }

    const currentLengthOption = lengthSelectionIsPerUnit ? "__PER_UNIT__" : lengthMm;
    const nextLength = uniqueOptionDefault(lengthOptionValues, currentLengthOption);
    if (nextLength && nextLength !== currentLengthOption) changeStandardLength(nextLength);
  }, [inputMode, selectedProfileCode, thicknessMm, widthMm, lengthMm, lengthSelectionIsPerUnit,
    firstFinishingOption, selectedThickness, selectedWidth, standardThicknessOptionsKey, standardWidthOptionsKey, standardLengthOptionsKey]);

  useEffect(() => {
    const next = uniqueOptionDefault(primaryFinishingOptions, firstFinishingOption);
    if (next && next !== firstFinishingOption) setFirstFinishingOption(next);
  }, [primaryFinishingOptions.join("|"), firstFinishingOption]);

  function changePrimaryFinishing(option: AdditionalQuoteItem["finishingOption"]) {
    if (!selectedProfile) {
      setFirstFinishingOption(option);
      if (option !== "FINISHED_WITH_ACCESSORIES") {
        setSubFramePackage("NONE");
        setCoastalEnvironment(false);
      }
      if (thicknessMm && widthMm && (lengthMm || lengthSelectionIsPerUnit)) {
        const selectedLength = lengthSelectionIsPerUnit ? null : Number(lengthMm);
        const candidates = dimensionProfiles.filter((profile) => profile.thicknessMm === Number(thicknessMm)
          && profile.widthMm === Number(widthMm) && profile.lengthMm === selectedLength);
        const finishingProfiles = matchingFinishProfiles(candidates, option);
        if (finishingProfiles.length) chooseCompatibleProfile(finishingProfiles, option);
      }
      return;
    }
    const matching = matchingFinishProfiles(dimensionProfiles, option);
    const profile = matching.find((candidate) => sameProductProfileFamily(selectedProfile, candidate)
      && candidate.thicknessMm === selectedProfile.thicknessMm
      && candidate.widthMm === selectedProfile.widthMm && candidate.lengthMm === selectedProfile.lengthMm);
    if (!profile) return;
    const keepCustom = inputMode === "CUSTOM";
    const customValues = { thicknessMm, widthMm, lengthMm };
    setSelectedProfileCode(profile.profileCode);
    applyProfileCascade(profile);
    setFirstFinishingOption(option);
    if (option !== "FINISHED_WITH_ACCESSORIES") {
      setSubFramePackage("NONE");
      setCoastalEnvironment(false);
    }
    if (keepCustom) {
      setThicknessMm(customValues.thicknessMm);
      setWidthMm(customValues.widthMm);
      setLengthMm(customValues.lengthMm);
      setLengthSelectionIsPerUnit(false);
    }
  }

  function changeInputMode(mode: "STANDARD" | "CUSTOM") {
    if (mode === inputMode) return;
    const current = selectedProfile;
    setInputMode(mode);
    setSelectedProfileCode("");
    setResult(null); setSavedRfq(null); setCalculatedSignature(""); setCalculatedInputSignature("");
    if (current) applyProfileCascade(current);
    else {
      setThicknessMm(""); setWidthMm(""); setLengthMm("");
      setLengthSelectionIsPerUnit(false);
      setSelectorWoodSpecies(""); setSelectorStructure(""); setSelectorCoreMaterial("");
      setSelectorConstructionVariant(""); setSelectorThermalProcess("");
    }
    if (mode === "CUSTOM") setLengthSelectionIsPerUnit(false);
  }

  async function calculateQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newQuotationDemoMode) {
      if (!customerName.trim()) {
        setError("Nhập tên khách hàng trước khi tính giá demo.");
        return;
      }
      if (databaseSpecificationSelectionRequired
        && (!selectedSpecificationProductName || selectedSpecificationImageProfiles.length === 0)) {
        setError("Chọn chủng loại, sản phẩm và profile trước khi tính giá demo.");
        return;
      }
      if (!databaseSpecificationSelectionRequired && !productCategory) {
        setError("Chọn sản phẩm trước khi tính giá demo.");
        return;
      }
      if (!Number.isFinite(Number(areaSqm)) || Number(areaSqm) <= 0) {
        setError("Số lượng demo phải lớn hơn 0.");
        return;
      }
      setBusy(true);
      setError("");
      try {
        const demoResult = buildDemoResult();
        setResult(demoResult);
        setSavedRfq(null);
        setCalculatedSignature(currentSignature());
        setCalculatedInputSignature(currentInputSignature());
        setQuotePreviewOpen(true);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!customerName.trim()) {
      setError("Nhập tên khách hàng trước khi tính giá.");
      return;
    }
    if (!canCalculatePrimary) {
      if (databaseSpecificationSelectionRequired) {
        const sourceSelectionError = !selectedSpecification
          ? "Chọn sản phẩm, mã quy cách và đủ kích thước từ dữ liệu nguồn."
          : supportedTreatmentOptions.length > 0 && !supportedTreatmentOptions.includes(effectiveTreatment)
              ? "Chọn phương án xử lý bề mặt hợp lệ."
              : databaseFinishingOptions.length === 0
                ? "Quy cách nguồn chưa có phương án hoàn thiện có bảng giá trong database."
              : !effectiveDatabaseFinishingOption
                ? "Cần xác nhận một trong các phương án giá khả dụng."
                : "Quy cách nguồn chưa đủ dữ liệu để tính giá.";
        setError(sourceSelectionError);
        return;
      }
      setError(inputMode === "STANDARD"
        ? "Chọn loại gỗ, cấu tạo, xử lý nhiệt (nếu có) và quy cách nguồn trước khi tính giá."
        : "Chọn loại gỗ, cấu tạo, cốt và nhập đủ kích thước trước khi tính giá.");
      return;
    }
    if (!isValidTdswSalesQuantity(Number(areaSqm), primaryQuantityProfile)) {
      setError(isDeckingTileProduct(primaryQuantityProfile)
        ? "Tấm gỗ vỉ yêu cầu nhập số nguyên theo đơn vị Vỉ."
        : "Nhập số lượng hợp lệ lớn hơn 0 theo đơn vị tính của sản phẩm.");
      return;
    }
    if (firstFinishingOption === "FINISHED_WITH_ACCESSORIES" && subFramePackage === "NONE") {
      setError("Chọn gói vật tư phụ trước khi tính giá.");
      return;
    }
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const calculationBody: Record<string, unknown> = {
        items: buildMultiItems(), salesMultiplier: 1, orderDiscountPercent: orderDiscountPercentForRequest(orderBusinessMultiplier),
        quotationFeesVnd: deliveryFeesVnd, vatRate, useMasterOverrides,
      };
      const response = await fetch("/api/v1/quotations/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}) },
        body: JSON.stringify(calculationBody),
      });
      const payload = await readApiJson<QuoteResult & { quotation?: QuoteResult; items?: QuoteResult["items"]; status?: string; error?: string; customSpecPending?: boolean; proposedTotalVnd?: number; approvalStatus?: string }>(response);
      if (!response.ok && payload.status !== "UNCONFIGURED") throw new Error(payload.error ?? "Không thể tính báo giá. Kiểm tra đăng nhập và API.");
      if (payload.status === "UNCONFIGURED") {
        setResult({ ...payload, isDemo: false, status: "UNCONFIGURED", isCalculated: false } as QuoteResult);
        setSavedRfq(null);
        setCalculatedSignature(currentSignature());
        setCalculatedInputSignature(currentInputSignature());
        setQuotePreviewOpen(false);
        setError("");
        return;
      }
      const quoteResult = payload as QuoteResult;
      const primaryQuoteItem = quoteResult.items?.[0];
      if (!isMultiItem && primaryQuoteItem) {
        quoteResult.proposedPriceVnd = primaryQuoteItem.quotedUnitPrice;
        quoteResult.baseTargetPriceVnd = primaryQuoteItem.baseUnitPrice;
        quoteResult.salesMultiplier = Number(lineBusinessMultiplier);
      }
      setResult(quoteResult);
      setSavedRfq(null);
      setCalculatedSignature(currentSignature());
      setCalculatedInputSignature(currentInputSignature());
      setQuotePreviewOpen(Boolean(quoteResult.isCalculated));
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không thể kết nối API báo giá."));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!result?.isDemo || !calculatedSignature || calculatedSignature === currentSignature()) return;
    setResult(buildDemoResult());
    setCalculatedSignature(currentSignature());
    setCalculatedInputSignature(currentInputSignature());
  // The signature covers all selectable mockup values and business factors.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result?.isDemo, calculatedSignature, currentSignature()]);

  useEffect(() => {
    const lineMultiplier = Number(lineBusinessMultiplier);
    const orderMultiplier = Number(orderBusinessMultiplier);
    if (!result?.isCalculated || result.isDemo || !calculatedSignature || calculatedSignature === currentSignature() || !apiToken
      || !Number.isFinite(lineMultiplier) || lineMultiplier <= 0
      || !Number.isFinite(orderMultiplier) || orderMultiplier <= 0) return;
    const signature = currentSignature();
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const body = { items: buildMultiItems(), salesMultiplier: 1, orderDiscountPercent: orderDiscountPercentForRequest(orderMultiplier),
            quotationFeesVnd: deliveryFeesVnd, vatRate, useMasterOverrides };
          const response = await fetch("/api/v1/quotations/calculate", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiToken}` }, body: JSON.stringify(body) });
          const payload = await readApiJson<QuoteResult & { error?: string }>(response);
          if (!response.ok || payload.status !== "CALCULATED" || payload.isCalculated !== true) {
            if (!cancelled) {
              setResult(null);
              setCalculatedSignature("");
              setCalculatedInputSignature("");
              setQuotePreviewOpen(false);
              setError(payload.message ?? payload.error ?? "Không thể cập nhật giá theo hệ số bán.");
            }
            return;
          }
          if (!cancelled) {
            const primaryQuoteItem = payload.items?.[0];
            if (!isMultiItem && primaryQuoteItem) {
              payload.proposedPriceVnd = primaryQuoteItem.quotedUnitPrice;
              payload.baseTargetPriceVnd = primaryQuoteItem.baseUnitPrice;
            }
            setResult(payload); setCalculatedSignature(signature); setCalculatedInputSignature(currentInputSignature());
          }
        } catch (cause) {
          if (!cancelled) {
            setResult(null);
            setCalculatedSignature("");
            setCalculatedInputSignature("");
            setQuotePreviewOpen(false);
            setError(friendlyErrorMessage(cause, "Không thể cập nhật giá theo hệ số bán."));
          }
        }
      })();
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  // VAT changes only the order totals; it does not change product pricing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineBusinessMultiplier, orderBusinessMultiplier, areaSqm, thicknessMm, widthMm, lengthMm, specType, productCategory, woodFaceType, woodFaceCode, finishType, subFramePackage, solidThicknessM, selectedProfileCode, useMasterOverrides, additionalItems, firstFinishingOption, quotationType, otherCifFeesVnd, vatRate]);

  async function saveQuotation() {
    if (busy) return;
    if (role === "SALES_DIRECTOR" && editingRfqId === null) {
      setError("Giám đốc Điều hành và Kinh doanh không có quyền tạo báo giá mới.");
      return;
    }
    if (!result?.isCalculated || calculatedSignature !== currentSignature()) {
      setError("Hãy tính lại báo giá sau thay đổi gần nhất trước khi lưu.");
      return;
    }
    if (result.isDemo || result.status !== "CALCULATED") {
      setError("Chỉ có thể lưu báo giá sau khi API tính giá thật xác nhận trạng thái CALCULATED.");
      return;
    }
    if (customerNotesForQuotation().length > 500) {
      setError("Ghi chú chung vượt quá 500 ký tự sau khi thêm ghi chú bắt buộc cho báo giá hàng mẫu.");
      return;
    }
    const lineMultiplier = Number(lineBusinessMultiplier);
    const orderMultiplier = Number(orderBusinessMultiplier);
    if (!Number.isFinite(lineMultiplier) || lineMultiplier <= 0
      || !Number.isFinite(orderMultiplier) || orderMultiplier <= 0
      || additionalItems.some((item) => !Number.isFinite(Number(item.businessMultiplier)) || Number(item.businessMultiplier) <= 0)) {
      setError("Hệ số kinh doanh của từng hạng mục và toàn đơn phải lớn hơn 0.");
      return;
    }
    const requiresPriceAdjustmentReason = lineMultiplier < 1 || orderMultiplier < 1.05
      || additionalItems.some((item) => Number(item.businessMultiplier) < 1);
    if (requiresPriceAdjustmentReason && !quotationPriceAdjustmentReason().trim()) {
      setError("Vui lòng nhập lý do điều chỉnh giá trước khi gửi duyệt.");
      return;
    }
    if (salesTerms && (salesTerms.deposit1Percent ?? 50) < 50 && !paymentTermsReason.trim()) {
      setError("Vui lòng nhập lý do khi tạm ứng dưới 50%; báo giá sẽ gửi Chị Dung (GĐ Điều hành & Kinh doanh) duyệt.");
      return;
    }
    if (editingRfqId !== null && !revisionReason.trim()) {
      setError("Vui lòng nhập lý do cập nhật đơn hàng.");
      return;
    }
    const feeValue = otherCifFeesVnd.trim() ? Number(otherCifFeesVnd) : 0;
    if (!Number.isFinite(feeValue) || feeValue < 0 || feeValue > 1_000_000_000_000) {
      setError("Phụ phí (tạm tính) phải là số VND không âm.");
      return;
    }
    const customRate = Number(exchangeRateVndPerUnit);
    if (!result.isDemo && (quotationCurrency === "AUD" || quotationCurrency === "CAD")
      && (!Number.isFinite(customRate) || customRate <= 0)) {
      setError(`Vui lòng nhập tỷ giá hợp lệ: 1 ${quotationCurrency} = bao nhiêu VND.`);
      return;
    }
    if (!result.isDemo && quotationCurrency === "USD" && usdExchangeRate === null) {
      setError(usdExchangeRateError || "Tỷ giá USD/VND chưa được Phòng Báo giá cấu hình.");
      return;
    }
    const exportPresentation: QuotationExportPresentation = {
      currency: quotationCurrency,
      exchangeRateVndPerUnit: quotationCurrency === "AUD" || quotationCurrency === "CAD" ? customRate : null,
      incoterm: incoterm.trim(), destinationPort: destinationPort.trim(),
      freightVnd: 0, insuranceVnd: 0, otherCifFeesVnd: feeValue,
    };
    if (result.isDemo) {
      if (editingRfqId !== null || (role !== "SALES_STAFF" && role !== "SALES_TEAM_LEAD")) {
        // setError("Luồng báo giá demo chỉ dành cho Nhân viên và Trưởng nhóm kinh doanh.");
        return;
      }
      const creator = readSessionUser();
      if (!creator) {
        setError("Không đọc được người dùng hiện tại để tạo báo giá demo.");
        return;
      }
      const demoResult = buildDemoResult();
      const demoItems = buildDemoItems();
      const now = new Date().toISOString();
      const id = window.crypto.randomUUID();
      const rfqCode = `DEMO-${now.slice(0, 10).replaceAll("-", "")}-${id.slice(0, 6).toUpperCase()}`;
      const executiveRouteRequired = demoResult.approvalLevelPreview === "EXECUTIVE";
      const currentStage = role === "SALES_STAFF"
        ? "TEAM_LEAD" as const
        : executiveRouteRequired ? "EXECUTIVE" as const : "DIRECTOR" as const;
      const demoQuotation: DemoQuotation = {
        id,
        rfqCode,
        createdAt: now,
        updatedAt: now,
        createdByUserId: creator.id,
        createdByName: creator.fullName,
        createdByRole: role,
        customerName: customerName.trim(),
        customerType,
        projectName: projectName.trim(),
        projectLocation: projectLocation.trim(),
        productDirection: salesProductDirection,
        quotationCurrency,
        exchangeRateVndPerUnit: quotationCurrency === "AUD" || quotationCurrency === "CAD"
          ? Number.isFinite(customRate) && customRate > 0 ? customRate : null
          : quotationCurrency === "USD" ? usdExchangeRate : null,
        items: demoItems,
        quotationFeesVnd: deliveryFeesVnd,
        orderMultiplier,
        vatRate,
        depositPercent: paymentDepositPercent,
        discountReason: quotationPriceAdjustmentReason().trim(),
        paymentTermsReason: paymentTermsReason.trim(),
        currentStage,
        history: [{
          action: "Sales tạo báo giá demo và gửi trình duyệt",
          actorName: creator.fullName,
          actorRole: role,
          at: now,
          note: "Giá minh họa; dữ liệu chỉ được lưu trong trình duyệt.",
        }],
      };
      try {
        saveDemoQuotation(demoQuotation);
        const approvalStatus = currentStage === "TEAM_LEAD" ? "PENDING_TEAM_LEAD"
          : currentStage === "EXECUTIVE" ? "PENDING_EXEC" : "PENDING_SALES_MGR";
        setSavedRfq({ ...demoResult, id, rfqCode, status: approvalStatus, approvalStatus });
        setQuotePreviewOpen(false);
        setError("");
        notifyActionComplete(`Đã tạo báo giá demo ${rfqCode}; không ghi vào database.`);
      } catch (cause) {
        setError(friendlyErrorMessage(cause, "Không lưu được báo giá demo trong trình duyệt."));
      }
      return;
    }
    setBusy(true); setError("");
    try {
      const revisionId = editingRfqId;
      const requestKey = saveIdempotencyKey.current ?? (saveIdempotencyKey.current = createIdempotencyKey());
      const response = await fetch(revisionId ? `/api/v1/quotations/${revisionId}/revise` : "/api/v1/quotations/create", {
        method: "POST", headers: { "Content-Type": "application/json", "x-idempotency-key": requestKey, ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}) },
        body: JSON.stringify(editingRfqId === null ? {
          customerName, customerNotes: customerNotesForQuotation(), internalNotes, customerType, projectName, salesTerms, paymentTermsReason, salesTermsPresetId, quotationExportPresentation: exportPresentation, salesMultiplier: 1,
          orderDiscountPercent: orderDiscountPercentForRequest(orderMultiplier), discountReason: quotationPriceAdjustmentReason(), items: buildMultiItems(), vatRate, useMasterOverrides,
        } : revisionInfo?.items.length ? {
          customerName, customerNotes: customerNotesForQuotation(), internalNotes, customerType, projectName, salesTerms, paymentTermsReason, salesTermsPresetId, quotationExportPresentation: exportPresentation, salesMultiplier: 1,
          orderDiscountPercent: orderDiscountPercentForRequest(orderMultiplier), discountReason: quotationPriceAdjustmentReason(), items: buildMultiItems(),
          vatRate, useMasterOverrides, revisionReason,
        } : inputMode === "STANDARD" && selectedProfileCode && editingRfqId === null ? {
          customerName, customerNotes, internalNotes, salesTerms, paymentTermsReason, salesTermsPresetId, quotationExportPresentation: exportPresentation, customerType, projectName, productProfileCode: selectedProfileCode, quantity: Number(areaSqm), areaSqm: Number(areaSqm),
          salesMultiplier: lineMultiplier, discountReason, vatRate, useMasterOverrides,
        } : inputMode === "CUSTOM" && editingRfqId === null ? {
          customerName, customerNotes, internalNotes, salesTerms, paymentTermsReason, salesTermsPresetId, quotationExportPresentation: exportPresentation, customerType, projectName, customSpec: true, productCategory, structureType: effectiveCustomStructure, woodSpecies: effectiveCustomWoodFaceType, coreMaterial: effectiveCustomCoreMaterial, finishType,
          thicknessMm: Number(thicknessMm), widthMm: Number(widthMm), lengthMm: Number(lengthMm),
          quantity: Number(areaSqm), areaSqm: Number(areaSqm), salesMultiplier: lineMultiplier, discountReason, vatRate,
          subFramePackage, useMasterOverrides,
        } : { customerName, customerNotes, internalNotes, salesTerms, paymentTermsReason, salesTermsPresetId, quotationExportPresentation: exportPresentation, customerType, projectName, productCategory, specType, woodFaceType, woodFaceCode,
          structureType: specType, thicknessMm: Number(thicknessMm), widthMm: Number(widthMm), lengthMm: Number(lengthMm), subFramePackage, areaSqm: Number(areaSqm), salesMultiplier: lineMultiplier, discountReason,
          solidThicknessM: specType === "SOLID" ? Number(solidThicknessM) : undefined, lookupFromCatalog: true, vatRate,
          ...(editingRfqId ? { revisionReason } : {}) }),
      });
      const payload = await readApiJson<QuoteResult & { quotation?: QuoteResult; error?: string; customSpecPending?: boolean; proposedTotalVnd?: number; approvalStatus?: string }>(response);
      if (response.ok) saveIdempotencyKey.current = null;
      if (payload.status === "UNCONFIGURED") {
        setResult({ ...payload, isDemo: false, status: "UNCONFIGURED", isCalculated: false } as QuoteResult);
        setSavedRfq(null);
        setQuotePreviewOpen(false);
        return;
      }
      if (!response.ok) throw new Error(payload.error ?? "Không lưu được báo giá");
      const saved = revisionId ? payload.quotation : payload;
      const savedPrimaryItem = Array.isArray(payload.items) ? payload.items[0] as { multiplier?: number; lineDiscountPercent?: number; quotedUnitPrice?: number; baseUnitPrice?: number; quantityUnit?: string } | undefined : undefined;
      if (typeof savedPrimaryItem?.lineDiscountPercent === "number" && Math.abs(savedPrimaryItem.lineDiscountPercent - (100 - lineMultiplier * 100)) > 0.0001) {
        throw new Error("Hệ số kinh doanh của hạng mục đã lưu không khớp dữ liệu đã gửi.");
      }
      if (!savedPrimaryItem && typeof saved?.salesMultiplier === "number" && Math.abs(saved.salesMultiplier - lineMultiplier) > 0.0001) {
        throw new Error("Hệ số kinh doanh trả về không khớp dữ liệu đã gửi. Vui lòng kiểm tra lịch sử báo giá trước khi gửi lại.");
      }
      const savedRfqResult = (revisionId && Array.isArray(payload.items)
        ? { ...payload.quotation, items: payload.items, subtotalVnd: payload.subtotalVnd, vatRate: payload.vatRate,
          vatVnd: payload.vatVnd, grandTotalVnd: payload.grandTotalVnd, proposedTotalVnd: payload.proposedTotalVnd,
          baseTargetPriceVnd: payload.baseTargetPriceVnd, proposedPriceVnd: payload.proposedPriceVnd,
          ...(payload.items.length === 1 && savedPrimaryItem?.quantityUnit ? { quantityUnit: savedPrimaryItem.quantityUnit } : {}),
          approvalStatus: payload.approvalStatus, salesMultiplier: payload.salesMultiplier ?? 1 }
        : revisionId ? { ...payload.quotation, proposedPriceVnd: payload.proposedPriceVnd, approvalStatus: payload.approvalStatus }
        : payload.quotation && savedPrimaryItem
          ? { ...payload.quotation, ...payload, proposedPriceVnd: savedPrimaryItem.quotedUnitPrice, baseTargetPriceVnd: savedPrimaryItem.baseUnitPrice, salesMultiplier: lineMultiplier }
          : payload) as QuoteResult;
      setSavedRfq(savedRfqResult);
      setEditingRfqId(null);
      setRevisionReason("");
      setRevisionReasonDialogOpen(false);
      setRevisionInfo(null);
      if (revisionId && Array.isArray(payload.items)) setResult({ ...savedRfqResult, isCalculated: true, status: payload.customSpecPending ? "CUSTOM_SPEC_PENDING" : payload.approvalStatus } as QuoteResult);
      window.dispatchEvent(new Event("tdh-rfq-updated"));
      const savedCode = savedRfqResult.rfqCode ? ` ${savedRfqResult.rfqCode}` : "";
      notifyActionComplete(editingRfqId !== null
        ? `Đã cập nhật báo giá${savedCode} và gửi duyệt lại.`
        : `Đã lưu báo giá${savedCode} và chuyển xử lý.`);
    } catch (cause) {
      const message = friendlyErrorMessage(cause, "Không lưu được báo giá");
      saveIdempotencyKey.current = null;
      if (/Phiên đăng nhập đã hết hạn|tài khoản không còn hoạt động|Invalid or expired token|Invalid token claims|Account permissions changed|Thông tin đăng nhập đã thay đổi|Mật khẩu đã được thay đổi/i.test(message)) {
        try { sessionStorage.clear(); } catch {}
      }
      setError(message);
    }
    finally { setBusy(false); }
  }

  async function saveManualReviewRequest() {
    if (role === "SALES_DIRECTOR") {
      setError("Giám đốc Điều hành và Kinh doanh không có quyền tạo báo giá mới.");
      return;
    }
    if (busy || savedRfq?.id || result?.status !== "UNCONFIGURED" || !customerName.trim()) return;
    if (salesTerms && (salesTerms.deposit1Percent ?? 50) < 50 && !paymentTermsReason.trim()) {
      setError("Vui lòng nhập lý do khi tạm ứng dưới 50%; báo giá sẽ gửi Chị Dung (GĐ Điều hành & Kinh doanh) duyệt.");
      return;
    }
    const manualRate = Number(exchangeRateVndPerUnit);
    if ((quotationCurrency === "AUD" || quotationCurrency === "CAD")
      && (!Number.isFinite(manualRate) || manualRate <= 0)) {
      setError(`Vui lòng nhập tỷ giá hợp lệ: 1 ${quotationCurrency} = bao nhiêu VND.`);
      return;
    }
    if (quotationCurrency === "USD" && usdExchangeRate === null) {
      setError(usdExchangeRateError || "Tỷ giá USD/VND chưa được Phòng Báo giá cấu hình.");
      return;
    }
    if (!await confirmAction("Hệ thống sẽ lưu thông tin sản phẩm và chuyển yêu cầu tới Phòng Kỹ thuật, không tạo giá tự động.", {
      title: "Gửi yêu cầu xử lý thủ công?", confirmLabel: "Gửi yêu cầu",
    })) return;
    setBusy(true);
    setError("");
    try {
      const rows = buildMultiItems().map((item, index) => {
        const profile = catalogProfiles.find((candidate) => candidate.profileCode === item.profileCode);
        const dimensions = (item.customDimensions as { thicknessMm?: number; widthMm?: number; lengthMm?: number } | undefined)
          ?? { thicknessMm: profile?.thicknessMm, widthMm: profile?.widthMm, lengthMm: profile?.lengthMm };
        const dimensionText = [dimensions.thicknessMm, dimensions.widthMm, dimensions.lengthMm].every((value) => typeof value === "number")
          ? `${dimensions.thicknessMm} x ${dimensions.widthMm} x ${dimensions.lengthMm} mm` : "Quy cách cần xác nhận";
        return { ...item, id: String(item.id ?? `item-${index + 1}`), productFamily: String(item.productCategory ?? productCategory),
          productSpec: dimensionText, woodFaceType: String(item.woodSpecies ?? woodFaceType), structureType: String(item.structureType ?? specType),
          thicknessMm: dimensions.thicknessMm, widthMm: dimensions.widthMm, lengthMm: dimensions.lengthMm,
          quantityUnit: String(item.quantityUnit ?? profile?.unit ?? "m²") };
      });
      const response = await fetch("/api/v1/quotations/create", { method: "POST",
        headers: { "Content-Type": "application/json", "x-idempotency-key": saveIdempotencyKey.current ?? (saveIdempotencyKey.current = createIdempotencyKey()),
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}) },
        body: JSON.stringify({ manualReviewRequest: true, customerName, customerNotes: customerNotesForQuotation(), internalNotes, customerType, projectName, paymentTermsReason,
          quotationExportPresentation: {
            currency: quotationCurrency, exchangeRateVndPerUnit: quotationCurrency === "AUD" || quotationCurrency === "CAD" ? manualRate : null,
            incoterm: incoterm.trim(), destinationPort: destinationPort.trim(),
            freightVnd: Number(freightVnd) || 0, insuranceVnd: Number(insuranceVnd) || 0, otherCifFeesVnd: Number(otherCifFeesVnd) || 0,
          },
          salesMultiplier: 1, orderDiscountPercent: orderDiscountPercentForRequest(orderBusinessMultiplier), discountReason: quotationPriceAdjustmentReason(), salesTerms, salesTermsPresetId, items: rows }),
      });
      const payload = await readApiJson<QuoteResult>(response);
      if (!response.ok) throw new Error(payload.error ?? "Không gửi được yêu cầu xử lý thủ công.");
      saveIdempotencyKey.current = null;
      setSavedRfq(payload as QuoteResult);
      window.dispatchEvent(new Event("tdh-rfq-updated"));
      notifyActionComplete(`Đã gửi ${payload.rfqCode ?? "yêu cầu"} tới Phòng Kỹ thuật; hệ thống chưa tạo giá.`);
    } catch (cause) {
      saveIdempotencyKey.current = null;
      setError(friendlyErrorMessage(cause, "Không gửi được yêu cầu xử lý thủ công."));
    } finally { setBusy(false); }
  }

  async function startRevision(id: string) {
    selectSalesSection("create");
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/v1/quotations/${id}/revision-details`, { headers: { Authorization: `Bearer ${apiToken}` } });
      const payload = await readApiJson<RevisionDetailsResponse>(response);
      if (!response.ok) throw new Error(payload.error ?? "Không tải được báo giá để sửa");
      setEditingRfqId(id);
      setRevisionInfo({ rfqCode: payload.rfqCode, customerName: payload.customerName, projectName: payload.projectName ?? null,
        customerNotes: payload.customerNotes ?? null,
        currentVersion: payload.quoteVersion, nextVersion: payload.nextVersion,
        note: payload.rejectionReason ?? null, approvalStatus: payload.approvalStatus ?? "",
        salesMultiplier: Number(payload.salesMultiplier ?? 1), proposedPriceVnd: Number(payload.proposedPriceVnd ?? 0),
        baseTargetPriceVnd: Number(payload.baseTargetPriceVnd ?? payload.proposedPriceVnd ?? 0),
        currentQuantity: Number(payload.currentQuantity ?? payload.areaSqm ?? 0), currentQuantityUnit: String(payload.currentQuantityUnit ?? "đơn vị"),
        currentTotalVnd: Number(payload.currentTotalVnd ?? 0),
        quotationExportPresentation: payload.quotationExportPresentation,
        items: Array.isArray(payload.items) ? payload.items : [] });
      if (payload.quotationExportPresentation) {
        const presentation = payload.quotationExportPresentation as QuotationExportPresentation;
        setQuotationCurrency(presentation.currency);
        setExchangeRateVndPerUnit(presentation.exchangeRateVndPerUnit === null ? "" : String(presentation.exchangeRateVndPerUnit));
        setIncoterm(presentation.incoterm); setDestinationPort(presentation.destinationPort);
        setFreightVnd(""); setInsuranceVnd("");
        const savedFees = presentation.freightVnd + presentation.insuranceVnd + presentation.otherCifFeesVnd;
        setOtherCifFeesVnd(savedFees ? String(savedFees) : "");
        setDeliveryDetailsExpanded(Boolean(presentation.incoterm || presentation.destinationPort
          || savedFees));
      }
      const savedItems = Array.isArray(payload.items) ? payload.items as RevisionInfo["items"] : [];
      const firstSavedItem = savedItems[0];
      const isMockupQuotation = (payload.customerNotes ?? "").split(/\r?\n/).some((note) => note.trim() === MOCKUP_CUSTOMER_NOTE);
      const savedCustomerNotes = (payload.customerNotes ?? "").split(/\r?\n/)
        .filter((note) => note.trim() !== MOCKUP_CUSTOMER_NOTE).join("\n").trim();
      const multiplierTypeFactor = isMockupQuotation ? quotationTypeFactor("MOCKUP") : 1;
      const restoreSavedMultiplier = (discountPercent: number | undefined) => {
        const multiplier = (1 - (discountPercent ?? 0) / 100) / multiplierTypeFactor;
        return isMockupQuotation ? multiplier.toFixed(4) : formatBusinessMultiplier(multiplier);
      };
      setQuotationType(isMockupQuotation ? "MOCKUP" : "COMMERCIAL");
      setCustomerName(payload.customerName); setCustomerType(payload.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY");
      setCustomerNotes(savedCustomerNotes);
      setProjectName(payload.projectName ?? "");
      if (payload.salesTerms) setSalesTerms(salesTermsForQuotation(payload.salesTerms));
      setPaymentTermsReason(payload.paymentTermsReason ?? "");
      salesTermsPresetSelectionTouched.current = true;
      setSalesTermsPresetId(payload.salesTermsPresetId ?? "SYSTEM_DEFAULT");
      setLineBusinessMultiplier(restoreSavedMultiplier(firstSavedItem?.lineDiscountPercent));
      setOrderBusinessMultiplier(formatBusinessMultiplier(1 - (payload.orderDiscountPercent ?? 0) / 100));
      setDiscountReason(payload.discountReason ?? "");
      setInternalNotes(payload.internalNotes ?? "");
      if (firstSavedItem) {
        const category = firstSavedItem.productCategory ?? payload.productCategory ?? "INDOOR_FLOORING";
        const woodSpecies = firstSavedItem.woodSpecies ?? "ASH";
        const profile = catalogProfiles.find((candidate) => candidate.profileCode === firstSavedItem.profileCode);
        const dimensions = firstSavedItem.customDimensions;
        const woodFaceCode = ({ ASH: "201-0000013", OAK: "201-0000124", THERMO_PINE: "201-0000003", "THERMO PINE": "201-0000003" } as Record<string, string>)[woodSpecies.toUpperCase()] ?? "201-0000013";
        setInputMode(dimensions ? "CUSTOM" : "STANDARD");
        setSalesProductDirection(category.startsWith("INDOOR_") ? "INDOOR" : category.startsWith("OUTDOOR_") ? "OUTDOOR" : "STRUCTURAL");
        setSelectedProfileCode(firstSavedItem.profileCode ?? "");
        setProductCategory(category); setSpecType(firstSavedItem.structureType ?? payload.structureType ?? "2_LAYER");
        setProductFamily(category === "OUTDOOR_DECKING" ? woodSpecies.toUpperCase().includes("ASH") ? "OUTDOOR_DECKING_ASH" : "OUTDOOR_DECKING_PINE" : category);
        setSelectorWoodSpecies(profile ? profileWoodChoiceKey(profile) : woodSpecies);
        const structure = firstSavedItem.structureType ?? (profile ? profileStructureOption(profile) : "2_LAYER");
        setSelectorStructure(structure);
        setSelectorCoreMaterial(firstSavedItem.coreMaterial ?? "");
        setThicknessMm(String(dimensions?.thicknessMm ?? firstSavedItem.thicknessMm ?? payload.thicknessMm ?? ""));
        setWidthMm(String(dimensions?.widthMm ?? firstSavedItem.widthMm ?? payload.widthMm ?? ""));
        setLengthMm(String(dimensions?.lengthMm ?? firstSavedItem.lengthMm ?? payload.lengthMm ?? ""));
        setLengthSelectionIsPerUnit(!dimensions && profile?.lengthMm === null);
        setWoodFaceCode(woodFaceCode); setWoodFaceType(woodSpecies);
        setFinishType(profile?.finishType ?? payload.finishType ?? "");
        setAreaSqm(String(firstSavedItem.quantity));
        setFirstFinishingOption(firstSavedItem.finishingOption ?? "FINISHED");
        setSelectedTreatment(firstSavedItem.treatmentOption ?? "");
        setSelectedSurfaceFinish(firstSavedItem.surfaceFinish ?? "");
        setSelectedProductApplication(firstSavedItem.productApplication ?? "");
        setSubFramePackage(firstSavedItem.subFramePackage ?? "NONE"); setSolidThicknessM(String((dimensions?.thicknessMm ?? firstSavedItem.thicknessMm ?? 12) / 1000));
        setAdditionalItems(savedItems.slice(1).map((item) => ({
          id: item.id, profileCode: item.profileCode ?? "", productCategory: item.productCategory ?? item.productFamily,
          specificationCode: item.specificationCode, treatmentOption: item.treatmentOption, surfaceFinish: item.surfaceFinish,
          productApplication: item.productApplication,
          woodSpecies: item.woodSpecies ?? "", structureType: item.structureType ?? "2_LAYER", coreMaterial: item.coreMaterial ?? "",
          customDimensions: Boolean(item.customDimensions), thicknessMm: String(item.customDimensions?.thicknessMm ?? item.thicknessMm ?? ""),
          widthMm: String(item.customDimensions?.widthMm ?? item.widthMm ?? ""), lengthMm: String(item.customDimensions?.lengthMm ?? item.lengthMm ?? ""),
          quantity: String(item.quantity), quantityUnit: item.quantityUnit || "m²",
          finishingOption: item.finishingOption, subFramePackage: item.subFramePackage ?? "NONE",
          accessories: item.accessoryItems?.filter((accessory) => accessory.skuCode !== (item.subFramePackage ?? "NONE")).map(({ skuCode, quantity }) => ({ skuCode, quantity })),
          businessMultiplier: restoreSavedMultiplier(item.lineDiscountPercent), notes: item.customerNotes ?? item.notes ?? "", internalNotes: item.internalNotes ?? "",
        })));
        setPrimaryItemNotes(firstSavedItem.customerNotes ?? firstSavedItem.notes ?? "");
        setPrimaryItemInternalNotes(firstSavedItem.internalNotes ?? "");
      } else {
        setInputMode("CUSTOM"); setProductCategory(payload.productCategory); setSpecType(payload.structureType);
        setSalesProductDirection(payload.productCategory.startsWith("INDOOR_") ? "INDOOR"
          : payload.productCategory.startsWith("OUTDOOR_") ? "OUTDOOR" : "STRUCTURAL");
        setProductFamily(payload.productCategory === "OUTDOOR_DECKING"
          ? payload.woodFaceCode === "201-0000013" ? "OUTDOOR_DECKING_ASH" : "OUTDOOR_DECKING_PINE"
          : payload.productCategory);
        setSelectedProfileCode(payload.profileCode ?? ""); setAdditionalItems([]);
        setPrimaryItemNotes(""); setPrimaryItemInternalNotes("");
        setThicknessMm(String(payload.thicknessMm)); setWoodFaceCode(payload.woodFaceCode);
        setWidthMm(payload.widthMm == null ? "" : String(payload.widthMm)); setLengthMm(payload.lengthMm == null ? "" : String(payload.lengthMm));
        setLengthSelectionIsPerUnit(false);
        setSelectorCoreMaterial(typeof payload.coreMaterial === "string" ? payload.coreMaterial : "");
        setFinishType(typeof payload.finishType === "string" ? payload.finishType : "");
        setWoodFaceType(({ "201-0000013": "ASH", "201-0000124": "OAK", "201-0000003": "THERMO_PINE" } as Record<string, string>)[payload.woodFaceCode] ?? "ASH");
        setAreaSqm(String(payload.areaSqm)); setSubFramePackage(payload.subFramePackage); setSolidThicknessM(String(payload.solidThicknessM));
      }
      if (payload.vatRate === 0 || payload.vatRate === 0.08 || payload.vatRate === 0.1) setVatRate(payload.vatRate);
      setResult(null); setSavedRfq(null); setCalculatedSignature(""); setCalculatedInputSignature(""); setRevisionReason("");
      setRevisionReasonDialogOpen(false);
      document.querySelector("form")?.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không tải được báo giá để sửa")); }
    finally { setBusy(false); }
  }

  function startNewRfq() {
    setItemModalOpen(false); setEditingAdditionalItemId(null);
    setAdditionalItems([]); setFirstFinishingOption("");
    setCoastalEnvironment(false); setQuotationType("COMMERCIAL");
    setInputMode("STANDARD");
    setProductFamily(""); setProductCategory("");
    setSalesProductDirection("");
    setSelectedSpecificationProductName(""); setSelectedSpecificationCode(""); clearSelectedSpecificationDimensions();
    setSelectedSpecificationWoodMaterial(""); setSelectedSpecificationFinishLayer("");
    setSelectedTreatment(""); setSelectedSurfaceFinish(""); setSelectedProductApplication("");
    setMockupTreatments([]); setMockupSurfaces([]); setMockupApplications([]);
    setSpecType(""); setThicknessMm(""); setWidthMm(""); setLengthMm(""); setLengthSelectionIsPerUnit(false);
    setWoodFaceType(""); setWoodFaceCode(""); setFinishType(""); setSubFramePackage("NONE");
    setAreaSqm(""); setMockQuantityUnit("m²"); setLineBusinessMultiplier("1.00"); setOrderBusinessMultiplier("1.05"); setDiscountReason(""); setSolidThicknessM("0.012");
    setPaymentTermsReason("");
    setQuotationCurrency("VND"); setExchangeRateVndPerUnit("");
    setIncoterm(""); setDestinationPort(""); setFreightVnd(""); setInsuranceVnd(""); setOtherCifFeesVnd("");
    setDeliveryDetailsExpanded(false);
    setVatRate(0.08);
    setSelectedProfileCode("");
    setSelectorWoodSpecies(""); setSelectorStructure(""); setSelectorCoreMaterial("");
    setSelectorConstructionVariant(""); setSelectorThermalProcess("");
    setCustomerName(""); setCustomerNotes(""); setInternalNotes(""); setPrimaryItemNotes(""); setPrimaryItemInternalNotes(""); setCustomerType("COMPANY"); setProjectName(""); setProjectLocation("");
    const preferredTermsPreset = personalTermsPresets.find((preset) => preset.isPreferred);
    salesTermsPresetSelectionTouched.current = false;
    setSalesTermsPresetId(preferredTermsPreset?.id ?? "SYSTEM_DEFAULT");
    setSalesTerms(salesTermsForQuotation(preferredTermsPreset?.terms ?? systemDefaultSalesTerms));
    setCalculatedSignature(""); setCalculatedInputSignature(""); setResult(null); setSavedRfq(null);
    setEditingRfqId(null); setRevisionInfo(null); setRevisionReason(""); setError("");
    setRevisionReasonDialogOpen(false);
    setPdfPreviewOpen(false);
    setDraftPdfPreviewOpen(false);
    setApprovalDetailId(null); setSalesDetailId(null);
    window.dispatchEvent(new Event("tdh-rfq-updated"));
  }

  async function createNewRfq() {
    if (role === "SALES_DIRECTOR") return;
    if (editingRfqId !== null) return;
    const hasDraftContent = Boolean(result || savedRfq || customerName.trim() || customerNotes.trim() || primaryItemNotes.trim() || projectName.trim() || projectLocation.trim()
      || additionalItems.length || Boolean(productCategory || selectedSpecificationProductName || selectedSpecificationCode || specType || thicknessMm || widthMm || lengthMm
        || woodFaceType || selectorWoodSpecies || selectorStructure || selectorCoreMaterial
        || selectorConstructionVariant || selectorThermalProcess)
      || Boolean(areaSqm) || Number(lineBusinessMultiplier) !== 1 || Number(orderBusinessMultiplier) !== 1 || vatRate !== 0.08 || finishType !== ""
      || Boolean(firstFinishingOption) || subFramePackage !== "NONE" || quotationCurrency !== "VND" || quotationType !== "COMMERCIAL"
      || Boolean(incoterm.trim() || destinationPort.trim() || freightVnd || insuranceVnd || otherCifFeesVnd));
    if (hasDraftContent && !await confirmAction("Biểu mẫu hiện tại sẽ được xóa để bắt đầu báo giá mới.", {
      title: "Tạo báo giá mới?", confirmLabel: "Tạo mới", danger: true,
    })) return;
    startNewRfq();
  }

  async function cancelRevision() {
    if (editingRfqId === null) return;
    const quotationLabel = revisionInfo?.rfqCode ? ` ${revisionInfo.rfqCode}` : " này";
    if (!await confirmAction(`Các thay đổi chưa lưu của báo giá${quotationLabel} sẽ bị bỏ.`, {
      title: "Hủy chỉnh sửa?", confirmLabel: "Hủy chỉnh sửa", danger: true,
    })) return;
    startNewRfq();
  }

  function removePrimaryItem() {
    const [next, ...remaining] = additionalItems;
    if (!next) return;
    const profile = catalogProfiles.find((entry) => entry.profileCode === next.profileCode);
    setProductCategory(next.productCategory);
    setSelectedSpecificationProductName(next.specificationProductName ?? "");
    setSelectedSpecificationCode(next.specificationCode ?? "");
    setProductFamily(next.productCategory === "OUTDOOR_DECKING"
      ? next.woodSpecies.includes("ASH") ? "OUTDOOR_DECKING_ASH" : "OUTDOOR_DECKING_PINE"
      : next.productCategory);
    setSelectedProfileCode(next.profileCode);
    setInputMode(next.customDimensions ? "CUSTOM" : "STANDARD");
    if (profile) applyProfileCascade(profile);
    setSpecType(next.structureType); setSelectorWoodSpecies(next.woodSpecies); setSelectorStructure(next.structureType);
    setThicknessMm(next.thicknessMm); setWidthMm(next.widthMm); setLengthMm(next.lengthMm);
    setLengthSelectionIsPerUnit(!next.customDimensions && profile?.lengthMm === null);
    setWoodFaceType(next.woodSpecies); setAreaSqm(next.quantity);
    setFirstFinishingOption(next.finishingOption); setSubFramePackage(next.subFramePackage); setPrimaryItemNotes(next.notes ?? "");
    setSelectedProductApplication(next.productApplication ?? "");
    setPrimaryItemInternalNotes(next.internalNotes ?? "");
    setLineBusinessMultiplier(next.businessMultiplier);
    setAdditionalItems(remaining);
    setResult(null); setSavedRfq(null); setCalculatedSignature(""); setCalculatedInputSignature("");
  }

  return (
    <main className="board-ui-dashboard w-full text-slate-900">
      <div className="w-full">
        {role !== "SALES_DIRECTOR" && section !== "rfqs" && <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Kinh doanh</p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{section === "overview" ? "Tổng quan" : "Báo giá"}</h1>
          </div>
          {/* {section === "create" && <button type="button" onClick={() => setRfqQuotationFormOpen(true)} className="tdh-secondary-button">Mở form RFQ Quotation</button>} */}
        </header>}
        {role === "SALES_STAFF" && section === "rfqs" && <h1 className="sr-only">Báo giá của tôi</h1>}
        {role === "SALES_DIRECTOR" && section === "overview" && <SalesManagerOverview onOpenApproval={setApprovalDetailId} />}

        {section === "create" && <div className="grid items-start gap-6 lg:grid-cols-12">
          <form noValidate onSubmit={calculateQuote} className="sales-form tdh-card p-4 md:p-6 lg:col-span-7">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
              <h2 className="text-xl font-semibold">Thông tin báo giá</h2>
              <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${editingRfqId !== null ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 bg-slate-50 text-slate-600"}`}>{revisionStatusLabel(editingRfqId !== null ? "REVISION" : !savedRfq && !result ? "NEW" : savedRfq?.approvalStatus ?? "CALCULATED")}</span>{editingRfqId === null && role !== "SALES_DIRECTOR" && <button type="button" aria-label="Tạo báo giá mới" title="Tạo báo giá mới" onClick={createNewRfq} className="grid h-10 w-10 place-items-center rounded-xl border border-tdh-200 bg-tdh-50 text-tdh-800"><ActionIcon name="plus"/></button>}</div>
            </div>
            {revisionInfo && <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <div className="flex flex-wrap items-center justify-between gap-3"><p className="font-bold">Đang chỉnh sửa báo giá {revisionInfo.rfqCode} · phiên bản {revisionInfo.currentVersion} → {revisionInfo.nextVersion}</p><button type="button" aria-label="Hủy sửa báo giá" title="Hủy sửa" onClick={cancelRevision} className="grid h-9 w-9 place-items-center rounded-lg border border-amber-400 bg-white text-amber-900"><ActionIcon name="close" className="h-3.5 w-3.5"/></button></div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <p><span className="font-semibold">Khách hàng:</span> {revisionInfo.customerName}</p>
                <p><span className="font-semibold">Dự án:</span> {revisionInfo.projectName || "Chưa nhập"}</p>
                <p><span className="font-semibold">Trạng thái hiện tại:</span> {revisionStatusLabel(revisionInfo.approvalStatus)}</p>
                <p><span className="font-semibold">Hệ số kinh doanh:</span> {formatBusinessMultiplier(revisionInfo.salesMultiplier)} · {getMultiplierNote(revisionInfo.salesMultiplier).label}</p>
                {revisionInfo.items.length === 0 && <><p><span className="font-semibold">Giá xưởng gốc:</span> {formatMoney(roundVND(revisionInfo.baseTargetPriceVnd))} / {revisionInfo.currentQuantityUnit}</p><p><span className="font-semibold">Giá chào hiện tại:</span> {formatMoney(roundVND(revisionInfo.proposedPriceVnd))} / {revisionInfo.currentQuantityUnit}</p><p><span className="font-semibold">Số lượng:</span> {formatCompactNumber(revisionInfo.currentQuantity, 2)} {revisionInfo.currentQuantityUnit}</p></>}
                <p className="font-semibold"><span>Tổng giá trị hiện tại:</span> {formatMoney(roundVND(revisionInfo.currentTotalVnd))}</p>
              </div>
              {revisionInfo.items.length > 0 && <div className="mt-3 overflow-x-auto rounded-lg border border-amber-200 bg-white"><table className="w-full min-w-[640px] text-left text-xs"><thead className="bg-amber-100/70"><tr>{["Hạng mục hiện tại", "Số lượng", "ĐVT", "Đơn giá chào", "Thành tiền"].map((label) => <th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody>{revisionInfo.items.map((item) => <tr key={item.id} className="border-t border-amber-100"><td className="px-3 py-2"><span className="font-semibold">{item.productCode ?? item.productFamily}</span><span className="block text-amber-900/75">{item.productSpec} · {item.finishingOption}</span></td><td className="px-3 py-2">{formatCompactNumber(item.quantity, 2)}</td><td className="px-3 py-2">{salesQuantityUnitLabel(item.quantityUnit)}</td><td className="px-3 py-2">{formatMoney(roundVND(item.quotedUnitPrice))}</td><td className="px-3 py-2 font-semibold">{formatMoney(roundVND(item.subtotalAmountVnd))}</td></tr>)}</tbody></table></div>}
              {revisionInfo.note && <details className="mt-2"><summary className="cursor-pointer font-semibold">Xem góp ý của quản lý</summary><p className="mt-1 whitespace-pre-wrap">{revisionInfo.note}</p></details>}
            </div>}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 md:p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <h2 className="sm:col-span-2 text-base font-semibold text-slate-900">Khách hàng và công trình</h2>
              <label className="text-sm font-medium">Phân loại khách hàng
                    <select value={customerType} onChange={(event) => setCustomerType(event.target.value as "INDIVIDUAL" | "COMPANY")} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                  <option value="COMPANY">Doanh nghiệp</option><option value="INDIVIDUAL">Cá nhân</option>
                </select>
              </label>
              <label className="text-sm font-medium">Tên khách hàng<RequiredMark/>
                <input required list="sales-customer-suggestions" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Chọn hoặc nhập tên" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" />
                <datalist id="sales-customer-suggestions">{customerSuggestions.map((name) => <option key={name} value={name} />)}</datalist>
              </label>
              <label className="text-sm font-medium">Tên dự án hoặc hạng mục
                <input maxLength={200} value={projectName} onChange={(event) => setProjectName(event.target.value)} placeholder="Ví dụ: Ecopark - Biệt thự A1" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" />
              </label>
              <label className="text-sm font-medium">Địa điểm công trình
                <input maxLength={200} value={projectLocation} onChange={(event) => setProjectLocation(event.target.value)} placeholder="Tỉnh / thành phố" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" />
              </label>
              <fieldset className="sm:col-span-2">
                <legend className="text-sm font-semibold">Loại báo giá</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className={`cursor-pointer rounded-lg border p-3 text-sm ${quotationType === "COMMERCIAL" ? "border-tdh-300 bg-white ring-1 ring-tdh-200" : "border-slate-200 bg-white/70"}`}>
                    <input type="radio" name="quotation-type" value="COMMERCIAL" checked={quotationType === "COMMERCIAL"}
                      onChange={() => setQuotationType("COMMERCIAL")} className="mr-2"/>
                    <span className="font-semibold">Báo giá Thương mại</span>
                    <span className="mt-1 block text-xs text-slate-600">100% đơn giá chuẩn</span>
                  </label>
                  <label className={`cursor-pointer rounded-lg border p-3 text-sm ${quotationType === "MOCKUP" ? "border-amber-400 bg-amber-50 ring-1 ring-amber-200" : "border-slate-200 bg-white/70"}`}>
                    <input type="radio" name="quotation-type" value="MOCKUP" checked={quotationType === "MOCKUP"}
                      onChange={() => setQuotationType("MOCKUP")} className="mr-2"/>
                    <span className="font-semibold">Báo giá Hàng mẫu / Mockup</span>
                    <span className="mt-1 block text-xs text-slate-600">Áp dụng thêm hệ số 2.00× đơn giá chuẩn.</span>
                  </label>
                </div>
              </fieldset>
            </div>
            </div>
            <div className="mt-5">
              <div className="grid gap-5 sm:grid-cols-2">
              <h2 className="sm:col-span-2 text-base font-semibold text-slate-900">Sản phẩm và hạng mục</h2>
              <section className="sm:col-span-2 rounded-2xl border border-sky-100 bg-sky-50/30 p-4 md:p-5">
              <div className="grid gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <h3 className="text-sm font-semibold">Sản phẩm & chủng loại</h3>
                <div className="mt-3 grid items-start gap-3 sm:grid-cols-2">
                  <label className="text-sm font-medium">Chủng loại<RequiredMark/>
                    <select value={salesProductDirection || (productCategory.startsWith("INDOOR_") ? "INDOOR"
                      : productCategory.startsWith("OUTDOOR_") ? "OUTDOOR"
                        : productCategory ? "STRUCTURAL" : "")}
                      onChange={(event) => changeSalesProductDirection(event.target.value as "INDOOR" | "OUTDOOR" | "STRUCTURAL" | "")}
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                      <option value="" disabled hidden>Chọn chủng loại</option>
                      <option value="INDOOR">Interior · Trong nhà</option>
                      <option value="OUTDOOR">Outdoor · Ngoài nhà</option>
                      {editingRfqId !== null && salesProductDirection === "STRUCTURAL" && <option value="STRUCTURAL">Cấu kiện gỗ</option>}
                    </select>
                  </label>
                  {(salesProductDirection === "INDOOR" || salesProductDirection === "OUTDOOR"
                    || (editingRfqId !== null && WORKBOOK_SPECIFICATION_CATEGORIES.has(productCategory))) && <label className="text-sm font-medium">Sản phẩm<RequiredMark/>
                    {specificationProductNames.length === 1
                      ? <SingleChoiceValue value={specificationProductNames[0]}/>
                      : <select value={selectedSpecificationProductName} onChange={(event) => chooseTdswProductName(event.target.value)}
                          className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                          <option value="" disabled hidden>Chọn sản phẩm</option>
                          {specificationProductNames.map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>}
                  </label>}
                  {salesProductDirection === "STRUCTURAL" && <label className="text-sm font-medium">Sản phẩm<RequiredMark/><HelpTooltip className="ml-1" text="Chọn dòng sản phẩm để tải cấu hình và kích thước có giá."/>
                    <select value={productCategory} onChange={(event) => changeProductCategory(event.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                      <option value="">—</option>
                      {structuralCategoryOptions.map(([category, label]) => <option key={category} value={category}>{label}</option>)}
                    </select>
                  </label>}
                </div>
                {!databaseSpecificationSelectionRequired && catalogProfilesLoading && <p role="status" className="mt-3 text-sm text-slate-500">Đang tải danh mục sản phẩm…</p>}
              </div>
              {!databaseSpecificationSelectionRequired && catalogProfilesError && <p role="alert" className="sm:col-span-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{catalogProfilesError}</p>}
              {!databaseSpecificationSelectionRequired && !catalogProfilesLoading && !catalogProfilesError && catalogProfiles.length === 0 && <p role="status" className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Nhóm này chưa có cấu hình giá. Vui lòng liên hệ Phòng Báo giá để cập nhật.</p>}
              {databaseSpecificationSelectionRequired && <section className="sm:col-span-2 rounded-xl border border-sky-100 bg-sky-50/30 p-4">
                {catalogProfilesLoading && <p role="status" className="mb-3 text-sm text-slate-500">Đang tải danh mục sản phẩm…</p>}
                {catalogProfilesError && <p role="alert" className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{catalogProfilesError}</p>}
                {!catalogProfilesLoading && !catalogProfilesError && productSpecifications.length === 0 && <p role="status" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Danh mục quy cách chưa có dữ liệu.</p>}
                {specificationDimensionsResolved && databaseFinishingOptions.length === 0
                  && <p role="status" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Chưa có bảng giá cho quy cách đã chọn.</p>}
                <label className="block text-sm font-semibold"><span className="inline-flex items-center gap-1">Mã quy cách<RequiredMark/><HelpTooltip className="ml-1" text="Chọn đúng mã sản phẩm trong danh mục quy cách đã lưu trong database."/></span>
                  {specificationCodeProfiles.length === 1
                    ? <SingleChoiceValue value={specificationCodeProfiles[0].productCode}/>
                    : specificationCodeProfiles.length > 1
                      ? <select aria-label="Mã quy cách" value={selectedSpecificationAnchor?.productCode ?? ""} onChange={(event) => {
                          const specification = specificationCodeProfiles.find((entry) => entry.productCode === event.target.value);
                          if (!specification) return;
                          setSelectedSpecificationCode(specification.productCode);
                          clearSelectedSpecificationDimensions();
                          setSelectedSpecificationWoodMaterial("");
                          setSelectedSpecificationFinishLayer("");
                          setMockupTreatments([]);
                          setMockupSurfaces([]);
                          setMockupApplications([]);
                          setProductCategory(specification.productCategory);
                          setProductFamily(specification.productCategory);
                          setSelectedProfileCode("");
                          setSelectedTreatment("");
                          setSelectedSurfaceFinish("");
                          setSelectedProductApplication("");
                          setThicknessMm("");
                          setWidthMm("");
                          setLengthMm("");
                          setResult(null);
                          setCalculatedSignature("");
                          setCalculatedInputSignature("");
                        }} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-slate-900">
                        <option value="" disabled hidden>Chọn mã quy cách</option>
                        {specificationCodeProfiles.map((specification) => <option key={specification.productCode} value={specification.productCode}>
                          {specification.productCode}
                        </option>)}
                      </select>
                      : <p className="mt-1.5 rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm text-slate-500">Chưa có mã quy cách trong danh mục.</p>}
                </label>
                {selectedSpecificationImageProfiles[0] && <div className="mt-3 flex min-h-20 w-full max-w-md items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-2">
                  {selectedSpecificationImageProfiles[0].imageSrc
                    ? <img src={selectedSpecificationImageProfiles[0].imageSrc} alt={`Profile ${specificationImageLabel(selectedSpecificationImageProfiles[0])}`} className="max-h-40 w-full object-contain"/>
                    : <span className="text-xs text-slate-500">Chưa có ảnh</span>}
                </div>}
                {selectedSpecificationImageProfiles.length > 0 && <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="text-sm font-medium"><span className="inline-flex items-center gap-1">Chủng loại gỗ<RequiredMark/><HelpTooltip text="Danh sách được lọc theo profile đã chọn."/></span>
                    {selectedWoodMaterials.length === 1
                      ? <SingleChoiceValue value={selectedWoodMaterials[0]}/>
                      : selectedWoodMaterials.length > 1
                        ? <select value={effectiveSpecificationWoodMaterial ?? ""} onChange={(event) => {
                            setSelectedSpecificationWoodMaterial(event.target.value);
                            setSelectedSpecificationFinishLayer("");
                            clearSelectedSpecificationDimensions();
                            setSelectedTreatment("");
                            setSelectedSurfaceFinish("");
                            setSelectedProductApplication("");
                            setMockupTreatments([]);
                            setMockupSurfaces([]);
                            setMockupApplications([]);
                          }} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                            <option value="" disabled hidden>Chọn chủng loại gỗ</option>
                            {selectedWoodMaterials.map((material) => <option key={material} value={material}>{material}</option>)}
                          </select>
                        : <span className="mt-1.5 block text-sm text-slate-500">Chưa có lựa chọn chủng loại gỗ.</span>}
                  </label>
                  {effectiveSpecificationWoodMaterial && <label className="text-sm font-medium"><span className="inline-flex items-center gap-1">Lớp phủ hoàn thiện<RequiredMark/><HelpTooltip text="Danh sách được lọc theo profile và chủng loại gỗ."/></span>
                    {selectedFinishLayers.length === 1
                      ? <SingleChoiceValue value={selectedFinishLayers[0]}/>
                      : selectedFinishLayers.length > 1
                        ? <select value={effectiveSpecificationFinishLayer ?? ""} onChange={(event) => {
                            setSelectedSpecificationFinishLayer(event.target.value);
                            clearSelectedSpecificationDimensions();
                            setSelectedTreatment("");
                            setSelectedSurfaceFinish("");
                            setSelectedProductApplication("");
                            setMockupTreatments([]);
                            setMockupSurfaces([]);
                            setMockupApplications([]);
                          }} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                            <option value="" disabled hidden>Chọn lớp phủ hoàn thiện</option>
                            {selectedFinishLayers.map((layer) => <option key={layer} value={layer}>{layer}</option>)}
                          </select>
                        : <span className="mt-1.5 block text-sm text-slate-500">Chưa có lựa chọn lớp phủ.</span>}
                  </label>}
                </div>}
                {effectiveSpecificationFinishLayer && <fieldset className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
                  <legend className="px-1 text-sm font-semibold">Quy cách</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SpecificationChoiceField label="Độ dày (mm)" options={specificationThicknessChoices}
                      value={effectiveSpecificationThickness} placeholder="Chọn độ dày"
                      onChange={(value) => {
                        setSelectedSpecificationThickness(value);
                        setSelectedSpecificationFinishedWidth("");
                        setSelectedSpecificationOverallWidth("");
                        setSelectedSpecificationLength("");
                        setSelectedSurfaceFinish("");
                        setMockupTreatments([]);
                        setMockupSurfaces([]);
                        setMockupApplications([]);
                        setResult(null);
                        setCalculatedSignature("");
                      }}/>
                    {thicknessSelectionResolved && <SpecificationChoiceField label="Mặt rộng (mm)"
                      options={specificationFinishedWidthChoices} value={effectiveSpecificationFinishedWidth}
                      placeholder="Chọn mặt rộng" onChange={(value) => {
                        setSelectedSpecificationFinishedWidth(value);
                        setSelectedSpecificationOverallWidth("");
                        setSelectedSpecificationLength("");
                        setSelectedSurfaceFinish("");
                        setMockupTreatments([]);
                        setMockupSurfaces([]);
                        setMockupApplications([]);
                        setResult(null);
                        setCalculatedSignature("");
                      }}/>}
                    {finishedWidthSelectionResolved && <SpecificationChoiceField label="Chiều rộng (mm)"
                      options={specificationOverallWidthChoices} value={effectiveSpecificationOverallWidth}
                      placeholder="Chọn chiều rộng" onChange={(value) => {
                        setSelectedSpecificationOverallWidth(value);
                        setSelectedSpecificationLength("");
                        setSelectedSurfaceFinish("");
                        setMockupTreatments([]);
                        setMockupSurfaces([]);
                        setMockupApplications([]);
                        setResult(null);
                        setCalculatedSignature("");
                      }}/>}
                    {overallWidthSelectionResolved && <SpecificationChoiceField label="Chiều dài (m)"
                      options={specificationLengthChoices} value={effectiveSpecificationLength}
                      onChange={(value) => {
                        setSelectedSpecificationLength(value);
                        setSelectedSurfaceFinish("");
                        setMockupTreatments([]);
                        setMockupSurfaces([]);
                        setMockupApplications([]);
                        setResult(null);
                        setCalculatedSignature("");
                      }}/>}
                  </div>
                </fieldset>}
                {newQuotationDemoMode && effectiveSpecificationFinishLayer && specificationDimensionsResolved && <GroupedMultiSelectPopover
                  treatments={TDSW_MOCK_TREATMENT_CHOICES}
                  surfaces={TDSW_MOCK_SURFACE_CHOICES}
                  applications={TDSW_MOCK_APPLICATION_CHOICES}
                  selectedTreatments={mockupTreatments}
                  selectedSurfaces={mockupSurfaces}
                  selectedApplications={mockupApplications}
                  onToggleTreatment={(choice) => setMockupTreatments((items) => toggleMockupChoice(items, choice))}
                  onToggleSurface={(choice) => setMockupSurfaces((items) => toggleMockupChoice(items, choice))}
                  onToggleApplication={(choice) => setMockupApplications((items) => toggleMockupChoice(items, choice))}
                  onClear={() => {
                    setMockupTreatments([]);
                    setMockupSurfaces([]);
                    setMockupApplications([]);
                  }}/>}
              </section>}
              {productCategory && !WORKBOOK_SPECIFICATION_CATEGORIES.has(productCategory) && <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-white p-3">
                <p className="mb-3 text-sm font-semibold">Ảnh minh họa nhóm · {salesDisplayCategory(productCategory)}</p>
                <ProductReferenceGallery productCategory={productCategory}
                  representativeProductCode={primaryRepresentativeProfile.productCode}
                  representativeImageLabel={primaryRepresentativeProfile.label}
                  representativeImageIsExact={primaryRepresentativeProfile.isExact}/>
                <p className="mt-2 text-xs text-slate-500">Ảnh minh họa nhóm sản phẩm, không thay thế bản vẽ hoặc xác nhận cấu hình kỹ thuật.</p>
              </div>}
              {!databaseSpecificationSelectionRequired && <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5" role="group" aria-label="Chế độ nhập quy cách">
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" aria-pressed={inputMode === "STANDARD"} onClick={() => changeInputMode("STANDARD")} className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${inputMode === "STANDARD" ? "bg-white text-tdh-800 shadow-sm" : "text-slate-600 hover:bg-white/70"}`}>⚡ Quy cách tiêu chuẩn</button>
                  <button type="button" aria-pressed={inputMode === "CUSTOM"} onClick={() => changeInputMode("CUSTOM")} className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${inputMode === "CUSTOM" ? "bg-white text-tdh-800 shadow-sm" : "text-slate-600 hover:bg-white/70"}`}>🛠️ Tùy chỉnh quy cách</button>
                </div>
              </div>}
              {!databaseSpecificationSelectionRequired && (inputMode === "STANDARD" ? <>
              {!databaseSpecificationSelectionRequired && availableWoodChoices.length > 1 && <label className="text-sm font-medium">Loại gỗ mặt<RequiredMark/>
                <select value={selectorWoodSpecies} disabled={profilesLoading || availableWoodChoices.length === 0} onChange={(event) => {
                  setSelectorWoodSpecies(event.target.value);
                  setSelectorStructure(""); setSelectorCoreMaterial(""); setSelectorConstructionVariant(""); setSelectorThermalProcess("");
                  setFirstFinishingOption("");
                  clearStandardProfileSelection();
                }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectorWoodSpecies ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn gỗ mặt</option>{availableWoodChoices.map((wood) => <option key={wood.value} value={wood.value}>{wood.label}</option>)}</select>
                {unknownWoodProfile && <FieldHint text={unspecifiedWoodNote(unknownWoodProfile) ?? "Cần xác nhận loài gỗ với Kỹ thuật."} />}
              </label>}
              {!databaseSpecificationSelectionRequired && availableStructures.length > 1 && <label className="text-sm font-medium">Kết cấu ván<RequiredMark/>
                <select value={selectorStructure || (availableStructures.length === 1 ? availableStructures[0] : "")} disabled={!effectiveWoodSpecies || availableStructures.length === 0} onChange={(event) => {
                  setSelectorStructure(event.target.value);
                  setSelectorCoreMaterial(""); setSelectorConstructionVariant(""); setSelectorThermalProcess("");
                  setFirstFinishingOption("");
                  clearStandardProfileSelection();
                }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${effectiveStructure ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn kết cấu</option>{availableStructures.map((structure) => <option key={structure} value={structure}>{structureChoiceLabel(structure)}</option>)}
                </select>
              </label>}
              {!databaseSpecificationSelectionRequired && effectiveStructure && hasSelectableCore && availableCoreMaterials.length > 1 && <label className="text-sm font-medium">Lớp nền / cốt gỗ<RequiredMark/>
                <select value={selectorCoreMaterial} disabled={!effectiveStructure} onChange={(event) => {
                  setSelectorCoreMaterial(event.target.value);
                  setSelectorConstructionVariant(""); setSelectorThermalProcess("");
                  setFirstFinishingOption("");
                  clearStandardProfileSelection();
                }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectorCoreMaterial ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn lớp nền / cốt</option>{availableCoreMaterials.map((core) => <option key={core} value={core}>{coreMaterialLabel(core)}</option>)}
                </select>
                {/* <FieldHint text="Chọn lớp gỗ nằm bên dưới bề mặt." /> */}
              </label>}
              {!databaseSpecificationSelectionRequired && availableConstructionVariants.length > 1 && <label className="text-sm font-medium">Kiểu ghép<RequiredMark/>
                <select value={selectorConstructionVariant} onChange={(event) => {
                  setSelectorConstructionVariant(event.target.value as ProfileConstructionVariant);
                  setSelectorThermalProcess("");
                  setFirstFinishingOption("");
                  clearStandardProfileSelection();
                }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectorConstructionVariant ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn kiểu ghép</option>{availableConstructionVariants.map((variant) => <option key={variant} value={variant}>{profileConstructionVariantLabel(variant)}</option>)}
                </select>
              </label>}
              {!databaseSpecificationSelectionRequired && thermalProcessOptions.length > 1 && <label className="text-sm font-medium">Xử lý Thermo<RequiredMark/><FieldHint text="Nếu khách không nêu rõ S/D, xác nhận lựa chọn với Kỹ thuật." />
                <select value={selectorThermalProcess} onChange={(event) => {
                  setSelectorThermalProcess(event.target.value);
                  setFirstFinishingOption("");
                  clearStandardProfileSelection();
                }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectorThermalProcess ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn kiểu Thermo</option>{thermalProcessOptions.map((process) => <option key={process} value={process}>{profileThermalLabel(process)}</option>)}
                </select>
              </label>}
              <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
                <label className="text-sm font-medium"><span className="inline-flex items-center gap-1">Độ dày (mm)<RequiredMark/><HelpTooltip text="Kích thước theo hồ sơ giá được liên kết với profile."/></span>
                  {standardThicknessOptions.length === 1
                    ? <SingleChoiceValue value={formatDimensionMm(standardThicknessOptions[0])}/>
                    : <select value={selectedProfile?.thicknessMm ?? effectiveThickness ?? ""} disabled={standardThicknessOptions.length === 0} onChange={(event) => changeStandardThickness(event.target.value)} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectedProfile?.thicknessMm ?? effectiveThickness ? "text-slate-900" : "text-slate-400"}`}>
                        <option value="">—</option>{standardThicknessOptions.map((value) => <option key={value} value={value}>{formatDimensionMm(value)}</option>)}
                      </select>}
                </label>
                <label className="text-sm font-medium"><span className="inline-flex items-center gap-1">Mặt rộng (mm)<RequiredMark/><HelpTooltip text="Mặt rộng dùng trong hồ sơ tính giá; có thể khác với chiều rộng tổng thể trên bảng quy cách."/></span>
                  {standardWidthOptions.length === 1
                    ? <SingleChoiceValue value={formatDimensionMm(standardWidthOptions[0])}/>
                    : <select value={selectedProfile?.widthMm ?? effectiveWidth ?? ""} disabled={standardWidthOptions.length === 0} onChange={(event) => changeStandardWidth(event.target.value)} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectedProfile?.widthMm ?? effectiveWidth ? "text-slate-900" : "text-slate-400"}`}>
                        <option value="">—</option>{standardWidthOptions.map((value) => <option key={value} value={value}>{formatDimensionMm(value)}</option>)}
                      </select>}
                  {primaryBlankWidthHint && <span className="mt-1 block text-xs font-normal text-slate-500">{primaryBlankWidthHint}</span>}
                </label>
                <label className="text-sm font-medium"><span className="inline-flex items-center gap-1">Chiều dài (mm)<RequiredMark/><HelpTooltip text="Chọn chiều dài phù hợp với yêu cầu khách hàng."/></span>
                  {standardLengthOptions.length === 1
                    ? <SingleChoiceValue value={standardLengthOptions[0] === null ? `Theo ${salesQuantityUnitLabel(selectedProfile?.unit ?? standardLengthUnit) || "đơn vị sản phẩm"}` : formatDimensionMm(standardLengthOptions[0])}/>
                    : <select value={selectedProfile ? (selectedProfile.lengthMm === null ? "__PER_UNIT__" : String(selectedProfile.lengthMm)) : effectiveLengthOption} disabled={standardLengthOptions.length === 0} onChange={(event) => changeStandardLength(event.target.value)} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${effectiveLengthOption ? "text-slate-900" : "text-slate-400"}`}>
                        <option value="">—</option>{standardLengthOptions.map((value) => <option key={value ?? "PER_UNIT"} value={value ?? "__PER_UNIT__"}>{value === null ? `Theo ${salesQuantityUnitLabel(selectedProfile?.unit ?? standardLengthUnit) || "đơn vị sản phẩm"}` : formatDimensionMm(value)}</option>)}
                      </select>}
                  {primaryLengthHint && <span role="note" className="mt-1 block text-xs font-normal text-slate-500">{primaryLengthHint}</span>}
                </label>
              </div>
              {/* <p role="note" className="sm:col-span-2 text-xs text-slate-500">Chọn đúng kích thước khách yêu cầu.<FieldHint text="Tên sản phẩm và kích thước khách yêu cầu khác nhau, xác nhận trước khi tính giá." /></p> */}
              {firstFinishingOption && selectedDimensionGroup && matchingFinishProfiles(selectedDimensionGroup.profiles, firstFinishingOption).length > 1 && <div className="block text-sm font-medium sm:col-span-2">Phương án khác cùng quy cách<FieldHint text="Chỉ đổi phương án khi khách yêu cầu đúng cấu tạo, lớp nền hoặc mã hàng."/><select aria-label="Phương án khác cùng quy cách" value={selectedProfile?.profileCode ?? ""} onChange={(event) => { const profile = matchingFinishProfiles(selectedDimensionGroup.profiles, firstFinishingOption).find((candidate) => candidate.profileCode === event.target.value); if (profile) chooseCompatibleProfile([profile]); }} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-slate-900">{matchingFinishProfiles(selectedDimensionGroup.profiles, firstFinishingOption).map((profile, _, variants) => <option key={profile.profileCode} value={profile.profileCode}>{profileVariantLabel(profile, variants)}</option>)}</select></div>}
              {selectedDimensionGroup && matchingFinishProfiles(selectedDimensionGroup.profiles, firstFinishingOption).length === 0 && <p role="status" className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Quy cách này chưa có profile cho lựa chọn hoàn thiện đang chọn. Chọn kiểu hoàn thiện khác hoặc yêu cầu Phòng Báo giá cấu hình; hệ thống sẽ không tự đổi sang chiều dài khác.</p>}
              {selectedProfile && <p role="status" className={`sm:col-span-2 rounded-xl border p-3 text-sm ${selectedProfile.isConfigured ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
                {newQuotationDemoMode
                  ? `Đã chọn cấu hình ${selectedProfile.catalogProductCode ?? selectedProfile.profileCode}; báo giá mới sẽ dùng giá minh họa demo, không phụ thuộc dữ liệu giá thật.`
                  : selectedProfile.isConfigured
                  ? `Đã có dữ liệu giá cho ${selectedProfile.catalogProductCode ?? selectedProfile.profileCode}; có thể tính theo quy cách và hoàn thiện đã chọn.`
                  : `Chưa có đủ dữ liệu để tính ${selectedProfile.catalogProductCode ?? selectedProfile.profileCode}. Hệ thống sẽ không ước giá; Phòng Báo giá/Kỹ thuật cần bổ sung dữ liệu.`}
              </p>}
              {/* {profilesError && <p role="alert" className="sm:col-span-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{profilesError}</p>}
              {!profilesLoading && productProfiles.length === 0 && <p role="status" className={`sm:col-span-2 rounded-xl border p-3 text-sm ${newQuotationDemoMode ? "border-violet-200 bg-violet-50 text-violet-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
                {newQuotationDemoMode ? "Chế độ demo vẫn cho phép kiểm thử luồng tạo và duyệt dù chưa có dữ liệu giá thật." : "Sản phẩm chưa được cấu hình giá sản xuất. Vui lòng liên hệ Phòng Báo giá."}
              </p>} */}
              </> : <>
              {customWoodChoices.length > 1 && <label className="text-sm font-medium">Loại gỗ mặt<RequiredMark/>
                <select required value={woodFaceType} onChange={(e) => { const wood = e.target.value; setWoodFaceType(wood); setSpecType(""); setSelectorCoreMaterial(""); setSelectorThermalProcess(""); }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${woodFaceType ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn gỗ mặt</option>{customWoodChoices.filter((wood) => wood.value !== "__UNSPECIFIED__").map((wood) => <option key={wood.value} value={wood.value}>{wood.label}</option>)}
                </select>
              </label>}
              {customAvailableStructures.length > 1 && <label className="text-sm font-medium">Kết cấu ván<RequiredMark/>
                <select value={specType} onChange={(e) => { const structure = e.target.value; setSpecType(structure); const nextCore = customWoodProfiles.find((profile) => profileStructureOption(profile) === structure)?.coreMaterial; setSelectorCoreMaterial(nextCore ?? ""); setSelectorThermalProcess(""); }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${specType ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn kết cấu</option>{customAvailableStructures.map((structure) => <option key={structure} value={structure}>{structureChoiceLabel(structure)}</option>)}
                </select>
              </label>}
              {customHasSelectableCore && customCoreMaterials.length > 1 && <label className="text-sm font-medium">Lớp nền / cốt gỗ<RequiredMark/><FieldHint text="Lớp gỗ nằm bên dưới bề mặt." />
                <select value={selectorCoreMaterial} onChange={(event) => { setSelectorCoreMaterial(event.target.value); setSelectorThermalProcess(""); }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectorCoreMaterial ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn lớp nền / cốt</option>{customCoreMaterials.map((core) => <option key={core} value={core}>{coreMaterialLabel(core)}</option>)}
                </select>
              </label>}
              {customThermalOptions.length > 1 && <label className="text-sm font-medium">Xử lý Thermo<RequiredMark/><FieldHint text="Nếu khách không nêu rõ S/D, xác nhận lựa chọn với Kỹ thuật." />
                <select value={selectorThermalProcess} onChange={(event) => setSelectorThermalProcess(event.target.value)} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectorThermalProcess ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn kiểu Thermo</option>{customThermalOptions.map((process) => <option key={process} value={process}>{profileThermalLabel(process)}</option>)}
                </select>
              </label>}
              <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
                <label className="text-sm font-medium">Độ dày (mm)<RequiredMark/><input required min="1" step="0.1" type="number" value={thicknessMm} onChange={(event) => { setThicknessMm(event.target.value); if (specType === "SOLID") setSolidThicknessM(String(Number(event.target.value) / 1000)); }} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" /></label>
                <label className="text-sm font-medium">Mặt rộng (mm)<RequiredMark/><input required min="1" step="0.1" type="number" value={widthMm} onChange={(event) => setWidthMm(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" />{primaryBlankWidthHint && <span className="mt-1 block text-xs font-normal text-slate-500">{primaryBlankWidthHint}</span>}</label>
                <label className="text-sm font-medium">Chiều dài (mm)<RequiredMark/><input required min="1" step="0.1" type="number" value={lengthMm} onChange={(event) => setLengthMm(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" />{primaryLengthHint && <span role="note" className="mt-1 block text-xs font-normal text-slate-500">Gợi ý: {primaryLengthHint}</span>}</label>
              </div>
              {productCategory !== "GLT" && <div className="sm:col-span-2 rounded-xl bg-orange-50 p-3 text-sm text-slate-700">
                <span>Diện tích/thanh: {formatCompactNumber(areaPerBoardSqm, 4)} m²</span><span className="mx-3">·</span><span>Số thanh dự kiến: {formatCompactNumber(estimatedBoardCount, 0)}</span><span className="mx-3">·</span><span>Gỗ tinh: {formatCompactNumber(netWoodVolumeM3, 4)} m³</span>
              </div>}
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">Phạm vi quy cách · Dày {customGuardrails.thicknessMm?.min ?? "—"}–{customGuardrails.thicknessMm?.max ?? "—"} mm (bước {customGuardrails.thicknessMm?.steps.join("/") || "—"}) · Rộng {customGuardrails.widthMm?.min ?? "—"}–{customGuardrails.widthMm?.max ?? "—"} mm (bước {customGuardrails.widthMm?.steps.join("/") || "—"}) · Dài {customGuardrails.lengthMm?.min ?? "—"}–{customGuardrails.lengthMm?.max ?? "—"} mm (bước {customGuardrails.lengthMm?.steps.join("/") || "—"})</div>
              {physicsWarning && <p role="alert" className="sm:col-span-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Mặt rộng từ 140 mm: khuyến nghị cấu trúc 3 lớp để hạn chế cong vênh.</p>}
              </>)}
              </div>
              </section>
              <section className="sm:col-span-2 rounded-2xl border border-emerald-100 bg-emerald-50/30 p-4 md:p-5">
              {databaseSpecificationSelectionRequired && <div className="grid gap-3 sm:grid-cols-2">
                <h3 className="sm:col-span-2 text-sm font-semibold text-slate-900">Hoàn thiện áp dụng cho báo giá</h3>
                {specificationDimensionsResolved && databaseFinishingOptions.length > 0 && <label className="block text-sm font-medium sm:col-span-2">
                  <span className="inline-flex items-center gap-1">Phương án có bảng giá<RequiredMark/><HelpTooltip className="ml-1" text="Chọn giữa giá ván mộc và giá sơn hoàn thiện theo đúng phương án có trong database."/></span>
                  {databaseFinishingOptions.length === 1
                    ? <SingleChoiceValue value={finishingOptionLabel(databaseFinishingOptions[0])}/>
                    : <select aria-label="Phương án có bảng giá" value={effectiveDatabaseFinishingOption ?? ""}
                        onChange={(event) => {
                          const option = databaseFinishingOptions.find((candidate) => candidate === event.target.value);
                          if (!option) return;
                          setSelectedSpecificationFinishingOption(option);
                          setResult(null);
                          setSavedRfq(null);
                          setCalculatedSignature("");
                          setCalculatedInputSignature("");
                        }} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                        <option value="" disabled hidden></option>
                        {databaseFinishingOptions.map((option) => <option key={option} value={option}>
                          {finishingOptionLabel(option)}
                        </option>)}
                      </select>}
                </label>}
                {supportedTreatmentOptions.length > 0 && <label className="block text-sm font-medium">Hoàn thiện · Xử lý<RequiredMark/>
                  {supportedTreatmentOptions.length === 1
                    ? <SingleChoiceValue value={supportedTreatmentOptions[0]}/>
                    : <select value={effectiveTreatment} disabled={!selectedSpecification}
                        onChange={(event) => {
                          setSelectedTreatment(event.target.value);
                          setResult(null);
                          setCalculatedSignature("");
                        }} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 disabled:text-slate-500">
                        <option value="">Chọn phương án xử lý</option>
                        {supportedTreatmentOptions.map((option) => <option key={option} value={option}>{tdswTreatmentDisplayLabel(option)}</option>)}
                      </select>}
                </label>}
                {selectedSurfaceOptions.length > 0 && <label className="block text-sm font-medium">Hoàn thiện · Bề mặt
                  {selectedSurfaceOptions.length === 1
                    ? <SingleChoiceValue value={selectedSurfaceOptions[0]}/>
                    : <select value={effectiveSurfaceFinish ?? ""} disabled={!selectedSpecification || selectedSurfaceOptions.length === 0}
                        onChange={(event) => {
                          setSelectedSurfaceFinish(event.target.value);
                          setResult(null);
                          setCalculatedSignature("");
                        }} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 disabled:text-slate-500">
                        {selectedSurfaceOptions.map((surface) => <option key={surface} value={surface}>{surface}</option>)}
                      </select>}
                </label>}
              </div>}
              {!databaseSpecificationSelectionRequired && <>
              <h3 className="mb-4 text-base font-semibold text-slate-900">Hoàn thiện, hệ sơn và vật tư phụ</h3>
              {inputMode === "CUSTOM" && <label className="mb-4 block max-w-md text-sm font-medium">Hệ sơn
                <select value={finishType || uniqueAvailableFinish} onChange={(e) => setFinishType(e.target.value)} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${finishType || uniqueAvailableFinish ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn hệ sơn</option>{availableFinishes.map((finish) => <option key={finish} value={finish}>{finish}</option>)}
                </select>
              </label>}
              <fieldset className="sm:col-span-2 rounded-xl border border-slate-200 bg-white p-3">
                <legend className="inline-flex items-center gap-1 px-1 text-sm font-semibold">Hoàn thiện sản phẩm<RequiredMark/><HelpTooltip text="Chọn có sơn hoàn thiện hay chưa bao gồm sơn."/></legend>
                {primaryFinishingOptions.length === 1
                  ? <SingleChoiceValue value={primaryFinishingOptions[0] === "UNFINISHED" ? "Chưa bao gồm sơn" : primaryFinishingOptions[0] === "FINISHED" ? "Có sơn hoàn thiện" : "Có sơn + vật tư phụ"}/>
                  : <label className="block text-sm font-medium">
                      <select value={effectiveFirstFinishingOption ?? ""} disabled={!selectedProfile && !selectedDimensionGroup}
                        onChange={(event) => changePrimaryFinishing(event.target.value as AdditionalQuoteItem["finishingOption"])}
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                        <option value="">—</option>
                        {([
                          ["UNFINISHED", "Chưa bao gồm sơn"],
                          ["FINISHED", "Có sơn hoàn thiện"],
                          ["FINISHED_WITH_ACCESSORIES", "Có sơn + vật tư phụ"],
                        ] as const).map(([value, label]) => <option key={value} value={value}
                          disabled={!primaryFinishingOptions.includes(value)}>{label}</option>)}
                      </select>
                    </label>}
                {firstFinishingOption === "FINISHED_WITH_ACCESSORIES" && <div className="mt-3 space-y-3">
                  <label className="inline-flex items-start gap-2 text-sm font-medium">
                    <input type="checkbox" checked={coastalEnvironment} onChange={(event) => setCoastalEnvironment(event.target.checked)} className="mt-1"/>
                    <span>Công trình vùng sát biển / môi trường khắc nghiệt<span className="mt-0.5 block text-xs font-normal text-slate-500">Chỉ gợi ý phụ kiện phù hợp; gói VTP vẫn do Sales chọn.</span></span>
                  </label>
                  <VtpPackageChoices value={subFramePackage} coastal={coastalEnvironment} name="primary-vtp"
                    onChange={setSubFramePackage}/>
                </div>}
                {firstFinishingOption === "FINISHED_WITH_ACCESSORIES" && subFramePackage === "NONE" && <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">Chọn một gói VTP để tiếp tục.</p>}
              </fieldset>
              </>}
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium">Số lượng<RequiredMark/>
                <QuantityInputGroup quantity={areaSqm} unit={primaryQuantityUnit}
                  units={[primaryQuantityUnit]}
                  step={primaryQuantityPresentation.step}
                  unitDisabled
                  onQuantityChange={setAreaSqm}
                  onUnitChange={() => undefined}/>
                {primaryQuantityPresentation.hint && <span className="mt-1 block max-w-md text-xs font-normal text-slate-500">{primaryQuantityPresentation.hint}</span>}
              </label>
              <label className="block text-sm font-medium">Hệ số kinh doanh
                <span className="mt-1.5 flex flex-wrap items-center gap-2">
                  <input type="number" min="0.001" step="0.001" value={lineBusinessMultiplier} onChange={(event) => setLineBusinessMultiplier(event.target.value)} className="w-20 rounded-xl border border-slate-300 px-2 py-2.5 text-right tabular-nums"/>
                  <SalesMultiplierBadge value={lineBusinessMultiplier}/>
                </span>
                {/* <span className="mt-1 block text-xs font-normal text-slate-500">Hệ số kinh doanh hạng mục</span> */}
              </label>
              </div>
              </section>
            </div>
            <section className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h3 className="font-semibold text-slate-900">Danh sách hạng mục</h3></div>
                <button type="button" disabled={!databaseSpecificationSelectionRequired && catalogProfiles.length === 0} onClick={openAddItemModal} className="inline-flex items-center gap-2 rounded-lg border border-tdh-300 bg-white px-3 py-2 text-sm font-semibold text-tdh-800 disabled:opacity-50"><ActionIcon name="plus"/>Thêm hạng mục</button>
              </div>
              <div className="mt-4 space-y-3">
                <article className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex min-w-0 items-center gap-3">
                    {databaseSpecificationSelectionRequired && selectedSpecificationImageProfiles[0]
                      ? <SpecificationProfilePhoto compact specification={selectedSpecificationImageProfiles[0]}/>
                      : selectedSpecification ? <SpecificationProfilePhoto compact specification={selectedSpecification}/>
                      : productCategory && !WORKBOOK_SPECIFICATION_CATEGORIES.has(productCategory) && <ProductReferenceGallery compact productCategory={productCategory}
                        representativeProductCode={primaryRepresentativeProfile.productCode}
                        representativeImageLabel={primaryRepresentativeProfile.label}
                        representativeImageIsExact={primaryRepresentativeProfile.isExact}/>}
                    <div className="min-w-0">
                      <p className="font-semibold">Hạng mục #1 · {databaseSpecificationSelectionRequired
                        ? selectedSpecificationProductName || "Chưa chọn sản phẩm"
                        : selectedProfile ? salesDisplayProductName(profileDisplayName(selectedProfile)) : `${salesDisplayCategory(productFamily)} · ${salesDisplayWoodName(woodFaceType)}`}</p>
                      <p className="mt-1 text-sm text-slate-500">{databaseSpecificationSelectionRequired
                        ? `${primaryMockSummary || "Chưa chọn quy cách"} · ${primaryQuantityLabel}`
                        : `${inputMode === "CUSTOM" ? `${formatDimensionMm(Number(thicknessMm))} × ${formatDimensionMm(Number(widthMm))} × ${formatDimensionMm(Number(lengthMm))} mm · tùy chỉnh` : selectedProfile ? profileDimensionSummary(selectedProfile) : "Chưa chọn quy cách"} · ${coreMaterialLabel(selectedProfile?.coreMaterial ?? selectorCoreMaterial)} · ${primaryQuantityLabel} · ${firstFinishingOption === "UNFINISHED" ? "Ván mộc" : firstFinishingOption === "FINISHED" ? "Sơn hoàn thiện" : "Sơn + VTP"}`}</p>
                    </div>
                  </div>
                  {additionalItems.length > 0 && <button type="button" aria-label="Xóa hạng mục 1" title="Xóa hạng mục" onClick={removePrimaryItem} className="shrink-0 rounded-lg border border-rose-200 p-2 text-rose-700 hover:bg-rose-50"><ActionIcon name="trash"/></button>}
                </article>
                {additionalItems.map((item, index) => {
                  const profile = catalogProfiles.find((candidate) => candidate.profileCode === item.profileCode);
                  const itemSpecification = productSpecifications.find((specification) => specification.productCode === item.specificationCode);
                  const itemRepresentativeProfile = resolveRepresentativeProfileCode({
                    selectedProfile: profile,
                    productProfiles: catalogProfiles.filter((candidate) => candidate.productCategory === item.productCategory),
                    productCategory: item.productCategory,
                    woodSpecies: item.woodSpecies,
                    structureType: item.structureType,
                  });
                  const familyName = itemSpecification?.productName ?? salesDisplayCategory(item.productCategory);
                  const itemMockSummary = itemSpecification ? [
                    specificationImageLabel(itemSpecification),
                    item.woodSpecies,
                    item.treatmentOption ? tdswTreatmentDisplayLabel(item.treatmentOption) : "",
                    specificationDimensionLabel(itemSpecification),
                    item.surfaceFinish,
                  ].filter(Boolean).join(" · ") : "";
                  const itemQuantityProfile = profile ?? {
                    productCategory: item.productCategory,
                    unit: /^OUT_(?:11|12|13|14|15)$/.test(itemSpecification?.productCode ?? "") ? "Vỉ" : "m²",
                  };
                  const finishingLabel = item.finishingOption === "UNFINISHED" ? "Ván mộc" : item.finishingOption === "FINISHED" ? "Sơn hoàn thiện" : "Sơn + VTP";
                  return <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
                    <div className="flex min-w-0 items-center gap-3">
                      {itemSpecification ? <SpecificationProfilePhoto compact specification={itemSpecification}/>
                        : WORKBOOK_SPECIFICATION_CATEGORIES.has(item.productCategory) ? <span className="grid h-14 w-14 shrink-0 place-items-center rounded-md border border-slate-200 bg-white px-1 text-center text-[9px] leading-tight text-slate-500">Chưa có ảnh</span>
                          : <ProductReferenceGallery compact productCategory={item.productCategory}
                            representativeProductCode={itemRepresentativeProfile.productCode}
                            representativeImageLabel={itemRepresentativeProfile.label}
                            representativeImageIsExact={itemRepresentativeProfile.isExact}/>}
                      <div className="min-w-0"><p className="font-semibold">Hạng mục #{index + 2} · {profile ? salesDisplayProductName(profileDisplayName(profile)) : familyName}</p><p className="mt-1 text-sm text-slate-500">{itemSpecification
                        ? `${itemMockSummary} · ${formatQuantityWithUnit(Number(item.quantity), item.quantityUnit)}`
                        : `${item.customDimensions ? `${formatDimensionMm(Number(item.thicknessMm))} × ${formatDimensionMm(Number(item.widthMm))} × ${formatDimensionMm(Number(item.lengthMm))} mm · tùy chỉnh` : profile ? profileDimensionSummary(profile) : "Chưa chọn quy cách"} · ${coreMaterialLabel(item.coreMaterial)} · ${formatTdswSalesQuantity(Number(item.quantity), itemQuantityProfile)} · ${finishingLabel}`}</p></div>
                    </div>
                    <div className="flex shrink-0 gap-2"><button type="button" aria-label={`Sửa hạng mục ${index + 2}`} title="Sửa hạng mục" onClick={() => { setEditingAdditionalItemId(item.id); setItemModalOpen(true); }} className="rounded-lg border p-2 text-slate-700 hover:bg-slate-50"><ActionIcon name="edit"/></button><button type="button" aria-label={`Xóa hạng mục ${index + 2}`} title="Xóa hạng mục" onClick={() => { setAdditionalItems((rows) => rows.filter((row) => row.id !== item.id)); setResult(null); setCalculatedSignature(""); }} className="rounded-lg border border-rose-200 p-2 text-rose-700 hover:bg-rose-50"><ActionIcon name="trash"/></button></div>
                  </article>;
                })}
              </div>
            </section>
            </div>
            <div className="mt-5 grid gap-5">
              {salesTerms && <details className="rounded-xl border border-slate-200 bg-white p-4">
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                  <span className="inline-flex items-center gap-2">Điều khoản và thanh toán<HelpTooltip text="Chọn nội dung điều khoản đã lưu; tỷ lệ thanh toán được nhập riêng cho báo giá này."/></span>
                  <span className="text-xs font-normal text-slate-500">
                    {salesTermsPresetId === "CUSTOM" ? "Tùy chỉnh báo giá"
                      : salesTermsPresetId === "SYSTEM_DEFAULT" ? "Mẫu chuẩn"
                        : personalTermsPresets.find((preset) => preset.id === salesTermsPresetId)?.name ?? "Mẫu điều khoản"}
                    {" · "}
                    {`${salesTerms?.deposit1Percent ?? 50}% / ${100 - (salesTerms?.deposit1Percent ?? 50)}%`}
                  </span>
                </summary>
                <div className="mt-4 space-y-4">
                  <label className="block text-sm font-medium">Mẫu điều khoản thương mại
                    <select value={salesTermsPresetId} onChange={(event) => {
                      const nextId = event.target.value;
                      salesTermsPresetSelectionTouched.current = true;
                      setSalesTermsPresetId(nextId);
                      const preset = nextId === "SYSTEM_DEFAULT" ? null : personalTermsPresets.find((entry) => entry.id === nextId);
                      const nextTerms = preset?.terms ?? systemDefaultSalesTerms;
                      if (nextTerms) {
                        const deposit1Percent = salesTerms?.deposit1Percent ?? 50;
                        setSalesTerms({ ...salesTermsForQuotation(nextTerms), deposit1Percent, deposit2Percent: 100 - deposit1Percent });
                      }
                    }} className="mt-2 w-full max-w-xl rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                      <option value="SYSTEM_DEFAULT">Dùng mẫu chuẩn</option>
                      <option value="CUSTOM">Giữ nội dung hiện tại</option>
                      {personalTermsPresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
                    </select>
                  </label>
                  <a href="/sales/terms" className="inline-flex text-sm font-medium text-orange-800 underline underline-offset-2">Quản lý mẫu điều khoản</a>
                  <section className="rounded-lg border border-slate-200 p-3">
                    <p className="text-sm font-semibold">Tỷ lệ thanh toán</p>
                    <div className="mt-3 space-y-3">
                      <div className="flex flex-wrap gap-2" role="group" aria-label="Chọn tỷ lệ tạm ứng nhanh">
                        {[50, 60, 70].map((percent) => <button key={percent} type="button"
                          aria-pressed={salesTerms.deposit1Percent === percent}
                          onClick={() => { updateSalesTerms("deposit1Percent", percent); updateSalesTerms("deposit2Percent", 100 - percent); }}
                          className={`rounded-lg border px-3 py-2 text-sm font-medium ${salesTerms.deposit1Percent === percent ? "border-orange-300 bg-orange-50 text-orange-800" : "border-slate-200 text-slate-700"}`}>
                          {percent}/{100 - percent}
                        </button>)}
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-sm font-medium">Tạm ứng khi ký hợp đồng (%)
                          <input required type="number" min="0" max="100" step="0.1" value={salesTerms.deposit1Percent ?? ""}
                            onChange={(event) => {
                              const percent = event.target.value === "" ? null : Number(event.target.value);
                              updateSalesTerms("deposit1Percent", percent);
                              updateSalesTerms("deposit2Percent", percent === null ? null : 100 - percent);
                            }} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"/>
                        </label>
                        <div className="rounded-lg bg-slate-50 p-3 text-sm">
                          <p className="text-xs font-medium text-slate-500">Còn lại trước khi giao hàng</p>
                          <p className="mt-1 font-semibold">{salesTerms.deposit1Percent === null ? "—" : `${100 - salesTerms.deposit1Percent}%`}</p>
                        </div>
                      </div>
                      {(salesTerms.deposit1Percent ?? 50) < 50
                        ? <label className="block text-sm font-medium text-amber-900">Lý do tạm ứng dưới 50%<RequiredMark/><HelpTooltip className="ml-1" text="Bắt buộc khi tạm ứng dưới ngưỡng 50%; các điều kiện duyệt giá khác vẫn áp dụng."/>
                          <textarea maxLength={500} rows={2} value={paymentTermsReason} onChange={(event) => setPaymentTermsReason(event.target.value)}
                            placeholder="Nêu lý do áp dụng tỷ lệ tạm ứng này" className="mt-1.5 w-full rounded-lg border border-amber-300 px-3 py-2.5"/>
                        </label>
                        : <p className="flex items-center gap-2 text-xs text-slate-600">Không cần duyệt riêng về điều khoản.<HelpTooltip text="Các ngưỡng duyệt giá khác vẫn áp dụng."/></p>}
                    </div>
                  </section>
                </div>
              </details>}
              <section id="quotation-market-settings" className="rounded-2xl border border-violet-100 bg-violet-50/30 p-4">
                <h3 className="text-base font-semibold text-slate-900">Điều khoản thanh toán và thị trường</h3>
                <label className="mt-3 block max-w-md text-sm font-medium">Thị trường / tiền tệ báo giá
                  <select value={quotationCurrency} onChange={(event) => {
                    const nextCurrency = event.target.value as QuoteCurrency;
                    if (nextCurrency !== quotationCurrency) setExchangeRateVndPerUnit("");
                    setQuotationCurrency(nextCurrency);
                  }} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 font-semibold text-slate-900">
                    <option value="VND">Việt Nam · VND</option><option value="USD">Mỹ · USD</option>
                    <option value="CAD">Canada · CAD</option><option value="AUD">Úc · AUD</option>
                  </select>
                </label>
                <p className="mt-2 text-xs text-slate-600">Tỷ giá, điều kiện giao hàng và phí CIF đang được trình bày trong phần tóm tắt báo giá.</p>
              </section>
            <div className="mt-2 flex justify-end">
              {/* {newQuotationDemoMode && <p role="status" className="mb-2 rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm text-violet-900">Chế độ demo cho báo giá mới: giá minh họa để kiểm thử luồng, không phải giá bán thật và không ghi database.</p>} */}
              <button disabled={busy} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-tdh-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-tdh-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto">
                <ActionIcon name="bolt"/>{busy ? "Đang tính…" : newQuotationDemoMode ? "Tính giá demo" : "Tính giá nhanh"}
              </button>
            </div>
            </div>
            {error && <div role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">
              <p>{error}</p>
              {/đã thay đổi|không còn tồn tại|không còn hợp lệ|hết hiệu lực|tải lại/i.test(error) &&
                <button type="button" disabled={catalogProfilesLoading} onClick={() => void reloadReferenceData()} className="mt-2 inline-flex items-center rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs font-semibold text-rose-800 disabled:opacity-50">
                  {catalogProfilesLoading ? "Đang tải lại…" : "Tải lại dữ liệu tham chiếu"}
                </button>}
            </div>}
          </form>

          <section ref={quoteResultSectionRef} tabIndex={-1} className="tdh-card self-start p-4 outline-none focus-visible:ring-2 focus-visible:ring-tdh-600 md:p-6 lg:col-span-5 lg:sticky lg:top-24" aria-live="polite">
            <h2 className="text-base font-semibold text-slate-900">Tóm tắt báo giá</h2>
            <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="quotation-presentation-title">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 id="quotation-presentation-title" className="text-sm font-semibold text-slate-900">Thị trường báo giá</h3>
                  <HelpTooltip text="Chọn thị trường để xem giá phù hợp"/>
                </div>
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">
                  {quotationMarketLabels[quotationCurrency]}{quotationCurrency === "VND" && <span className="ml-1 text-xs font-medium text-slate-500">· Mặc định</span>}
                </span>
              </div>
              <a href="#quotation-market-settings" className="mt-2 inline-flex text-xs font-medium text-tdh-800 underline underline-offset-2">Thay đổi tại Điều khoản và thị trường</a>
              {quotationCurrency === "USD" && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {usdExchangeRate !== null ? `1 USD = ${usdExchangeRate.toLocaleString("vi-VN")} VND` : usdExchangeRateError || "Đang tải tỷ giá USD…"}
                <HelpTooltip className="ml-2" text="Dùng tỷ giá USD/VND do Phòng Báo giá quản lý. Tỷ giá này không chỉnh sửa tại đây."/>
              </p>}
              {(quotationCurrency === "AUD" || quotationCurrency === "CAD") && <label className="mt-3 block text-sm font-medium">
                Tỷ giá quy đổi <span className="text-rose-700">*</span>
                <HelpTooltip className="ml-1" text="Nhập tỷ giá dùng riêng cho báo giá này. Tỷ giá không làm thay đổi Price Bank."/>
                <span className="mt-1 flex items-center gap-2">
                  <span className="shrink-0 text-xs text-slate-500">1 {quotationCurrency} =</span>
                  <input type="number" min="0.000001" step="any" inputMode="decimal" value={exchangeRateVndPerUnit}
                    onChange={(event) => setExchangeRateVndPerUnit(event.target.value)} aria-label={`Số VND cho 1 ${quotationCurrency}`}
                    placeholder="Nhập số VND" className="w-full rounded-lg border border-slate-300 px-3 py-2.5 tabular-nums" />
                  <span className="shrink-0 text-xs text-slate-500">VND</span>
                </span>
              </label>}
              <button type="button" aria-expanded={deliveryDetailsExpanded}
                onClick={() => setDeliveryDetailsExpanded((expanded) => !expanded)}
                className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-tdh-800 hover:text-tdh-900">
                {deliveryDetailsExpanded ? "Ẩn điều kiện giao hàng" : "Điều kiện giao hàng"}
                <HelpTooltip text="Phụ phí là số tiền Sales nhập theo mẫu báo giá; hệ thống không tự tính thành phần phụ phí."/>
                {deliveryFeesVnd > 0 && <span className="text-xs text-slate-500">Đã nhập phụ phí</span>}
              </button>
              {(deliveryDetailsExpanded || deliveryFeesVnd > 0) && <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                <label className="text-sm font-medium sm:col-span-2">Điều kiện Incoterms
                  <input maxLength={80} value={incoterm} onChange={(event) => setIncoterm(event.target.value)}
                    placeholder="Ví dụ: CIF Incoterms 2020" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
                </label>
                <label className="text-sm font-medium sm:col-span-2">Cảng đến
                  <input maxLength={120} value={destinationPort} onChange={(event) => setDestinationPort(event.target.value)}
                    placeholder="Ví dụ: Vancouver, Canada" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
                </label>
                <label className="text-sm font-medium sm:col-span-2">Phụ phí (tạm tính) · VND
                  <input type="number" min="0" step="1" inputMode="decimal" value={otherCifFeesVnd}
                    onChange={(event) => setOtherCifFeesVnd(event.target.value)} placeholder="0"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 tabular-nums" />
                </label>
              </div>}
            </section>
            {result?.isCalculated && typeof result.proposedPriceVnd === "number" ? <>
              {/* {result.isDemo && <div role="status" className="mt-4 rounded-xl border border-violet-300 bg-violet-50 p-3 text-sm text-violet-950"><strong>GIÁ DEMO — KHÔNG DÙNG CHÀO KHÁCH.</strong> Mọi hạng mục dùng đơn giá giả lập 1.000.000 VND/đơn vị. Báo giá chỉ lưu trên trình duyệt này; không gọi API lưu/duyệt và không ghi database.</div>} */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <span className="text-sm font-medium text-slate-700">Thuế GTGT</span>
                <select aria-label="Thuế GTGT" value={vatRate} onChange={(event) => setVatRate(Number(event.target.value))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"><option value={0}>0%</option><option value={0.08}>8%</option><option value={0.1}>10%</option></select>
              </div>
              {result.status === "CUSTOM_SPEC_PENDING" && <div role="status" className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><p className="font-semibold">⚠️ {result.isWithinStandardRange === false ? "Quy cách ngoài dải tiêu chuẩn — cần Kỹ thuật xác nhận" : "Quy cách cần Kỹ thuật xác nhận"}</p><p className="mt-1">{result.message}</p>{result.dimensionGuardrails && <p className="mt-2 text-xs">Phạm vi cấu hình tham chiếu: Dày {result.dimensionGuardrails.thicknessMm?.min ?? "—"}–{result.dimensionGuardrails.thicknessMm?.max ?? "—"} · Rộng {result.dimensionGuardrails.widthMm?.min ?? "—"}–{result.dimensionGuardrails.widthMm?.max ?? "—"} · Dài {result.dimensionGuardrails.lengthMm?.min ?? "—"}–{result.dimensionGuardrails.lengthMm?.max ?? "—"} mm</p>}{result.productProfile && <p className="mt-2 text-xs">Hồ sơ giá đã khớp: {result.productProfile.productName}</p>}<p className="mt-2 text-xs font-semibold">Báo giá chuyển tới Phòng Kỹ thuật để xác nhận BOM; chưa thể xuất báo giá chính thức.</p></div>}
              {quotePreviewItems.length > 0 && <section className="mt-5 space-y-3">
                <h3 className="font-semibold text-slate-900">Bảng giá chi tiết</h3>
                <QuoteLinePriceCards items={quotePreviewItems} getBusinessMultiplier={getQuoteLineBusinessMultiplier}
                  onMultiplierChange={updateQuoteLineMultiplier} formatMoney={formatPresentationMoney}/>
                {quotationCurrency !== "VND" && <p className="text-xs text-slate-500">Tỷ giá trình bày: 1 {quotationCurrency} = {presentationExchangeRate?.toLocaleString("vi-VN")} VND.</p>}
                {deliveryFeesVnd > 0 && <p className="text-xs text-slate-500">Phụ phí được nhập thủ công; hệ số toàn đơn áp dụng sau khi cộng tiền hàng và phụ phí.</p>}
              </section>}
              <QuotePriceSummary
                listSubtotalVnd={resultListSubtotalVnd}
                lineDiscountAmountVnd={resultLineDiscountAmountVnd}
                lineDiscountedSubtotalVnd={resultLineDiscountedSubtotalVnd}
                orderBusinessMultiplier={orderBusinessMultiplier}
                onMultiplierChange={setOrderBusinessMultiplier}
                orderDiscountAmountVnd={resultOrderDiscountAmountVnd}
                subtotalVnd={resultSubtotalVnd}
                deliveryFeesVnd={deliveryFeesVnd}
                vatRate={vatRate}
                vatVnd={resultVatVnd}
                grandTotalVnd={resultGrandTotalVnd}
                formatMoney={formatPresentationMoney}
                discountReason={discountReason}
                onDiscountReasonChange={setDiscountReason}
                discountReasonRequired={requiresPriceAdjustmentReason}/>
              {!result.isDemo && result.isCalculated && <button type="button" onClick={openDraftPdfPreview} disabled={calculatedSignature !== currentSignature() || quotePreviewItems.length === 0}
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-tdh-300 bg-white px-4 py-3 text-sm font-semibold text-tdh-800 hover:bg-tdh-50 disabled:cursor-not-allowed disabled:opacity-50">
                <ActionIcon name="pdf"/>Xem bản nháp
              </button>}
              {typeof result.baselineCostPriceRatio === "number" && <p className="mt-2 text-xs text-slate-500">Tỷ lệ NVLVT trên giá xưởng gốc: {roundPercent(result.baselineCostPriceRatio * 100).toFixed(2)}% (mốc 54%).</p>}
              {effectiveApprovalLevelPreview && <div className="mt-4">
                <span className={`inline-flex rounded-full border px-3 py-1 text-sm font-semibold ${effectiveApprovalLevelPreview === "AUTO_APPROVED" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : effectiveApprovalLevelPreview === "SALES_DIRECTOR" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>
                  {effectiveApprovalLevelPreview === "AUTO_APPROVED" ? "Tự động duyệt" : effectiveApprovalLevelPreview === "SALES_DIRECTOR" ? "Trình duyệt: Giám đốc Điều hành và Kinh doanh" : "Trình duyệt: Tổng Giám đốc"}
                </span>
                {effectiveApprovalReasonPreview && effectiveApprovalLevelPreview !== "AUTO_APPROVED" && <p role="status" className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{effectiveApprovalReasonPreview}</p>}
              </div>}
              {savedRfq?.rfqCode ? <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm">Báo giá {savedRfq.rfqCode} · {savedRfq.status ?? savedRfq.approvalStatus}
                {savedRfq.isDemo ? <p className="mt-2 text-xs font-semibold text-violet-800">Đã lưu cục bộ để kiểm thử. Mở đúng tài khoản demo ở bước tiếp theo để duyệt.</p>
                  : savedRfq.approvalStatus && ["AUTO_APPROVED", "APPROVED"].includes(savedRfq.approvalStatus) ? <button onClick={() => setPdfPreviewOpen(true)} className="ml-3 inline-flex items-center gap-2 rounded bg-tdh-700 px-3 py-2 font-semibold text-white"><ActionIcon name="pdf"/>Xem PDF</button> : savedRfq.approvalStatus === "UNCONFIGURED" ? <p className="mt-2 text-xs font-medium text-amber-800">Đã chuyển xử lý thủ công; hệ thống chưa tính hoặc phát hành giá.</p> : <p className="mt-2 text-xs font-medium text-amber-800">Chờ hoàn tất phê duyệt để xuất Báo giá</p>}
              </div> : result.isCalculated && <><button disabled={busy || !customerName.trim() || calculatedSignature !== currentSignature()} onClick={() => editingRfqId !== null ? setRevisionReasonDialogOpen(true) : void saveQuotation()} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 font-semibold text-white disabled:opacity-50"><ActionIcon name="save"/>{busy ? "Đang lưu…" : result.isDemo ? "Lưu demo & trình duyệt" : result.status === "CUSTOM_SPEC_PENDING" ? "Gửi yêu cầu" : editingRfqId !== null ? "Cập nhật báo giá" : "Lưu báo giá"}</button></>}
            </> : result?.status === "UNCONFIGURED" ? <div role="status" className="mt-8 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 sm:p-6"><p className="text-lg font-semibold">Chưa có dữ liệu tính giá</p><p className="mt-2 text-sm">{result.message}</p>{!savedRfq?.id && <button type="button" disabled={busy || !customerName.trim()} onClick={() => void saveManualReviewRequest()} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-amber-800 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><ActionIcon name="arrowRight"/>Gửi yêu cầu thủ công</button>}</div> : <div className="mt-8 rounded-2xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 sm:p-8">Kết quả báo giá sẽ hiển thị ở đây.</div>}
          </section>
        </div>}
        {section === "rfqs" && <div>
          <div className="mb-3 flex justify-end"><CurrencySelector/></div>
          <RfqHistoryTable compactFilters headerTitle={role === "SALES_DIRECTOR" ? "Danh sách báo giá Sales" : role === "SALES_TEAM_LEAD" ? "Báo giá của nhóm" : "Báo giá của tôi"} detailLabel={role === "SALES_DIRECTOR" ? "Mở" : "Chi tiết"} onDetail={role === "SALES_DIRECTOR" ? setApprovalDetailId : setSalesDetailId} onRevise={startRevision} />
        </div>}
      </div>
      {quotePreviewOpen && result?.isCalculated && <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setQuotePreviewOpen(false); }}>
        <section ref={quotePreviewDialogRef} role="dialog" aria-modal="true" aria-labelledby="sales-quote-preview-title" tabIndex={-1} className="flex max-h-[92vh] w-[96vw] max-w-7xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl outline-none">
          <header className="flex items-center justify-between gap-3 border-b px-5 py-4"><div><p className="text-xs font-semibold uppercase tracking-wider text-tdh-700">{result.isDemo ? "Bản demo · giá giả lập" : "Báo giá chào khách"}</p><h2 id="sales-quote-preview-title" className="mt-1 text-lg font-bold text-slate-900">Bảng giá nhanh{savedRfq?.rfqCode ? ` · ${savedRfq.rfqCode}` : " · Bản xem trước"}</h2></div><button type="button" onClick={() => setQuotePreviewOpen(false)} className="rounded-lg border px-3 py-2 text-sm font-medium">Đóng</button></header>
          <div className="min-h-0 flex-1 overflow-auto p-5">
            {result.isDemo && <div role="status" className="mb-4 rounded-xl border border-violet-300 bg-violet-50 p-3 text-sm text-violet-950"><strong>Chỉ dùng demo:</strong> giá minh họa, không có giá trị chào khách. Lưu sẽ chỉ ghi vào localStorage của trình duyệt.</div>}
            {result.status === "CUSTOM_SPEC_PENDING" && <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><strong>Quy cách cần thẩm định:</strong> giá dưới đây chỉ là giá tham khảo; chưa phát hành báo giá chính thức.</div>}
            {quotePreviewItems.length > 0 && <QuoteLinePriceTable items={quotePreviewItems}
              getBusinessMultiplier={getQuoteLineBusinessMultiplier} onMultiplierChange={updateQuoteLineMultiplier}
              formatMoney={formatPresentationMoney}/>}
            <div className="mt-4">
              <article className="max-w-xs rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <label className="block text-sm font-semibold text-slate-800">Thuế GTGT
                  <select aria-label="Thuế GTGT trong bảng giá nhanh" value={vatRate} onChange={(event) => setVatRate(Number(event.target.value))} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base"><option value={0}>0%</option><option value={0.08}>8%</option><option value={0.1}>10%</option></select>
                </label>
              </article>
            </div>
            <QuotePriceSummary
              listSubtotalVnd={resultListSubtotalVnd}
              lineDiscountAmountVnd={resultLineDiscountAmountVnd}
              lineDiscountedSubtotalVnd={resultLineDiscountedSubtotalVnd}
              orderBusinessMultiplier={orderBusinessMultiplier}
              onMultiplierChange={setOrderBusinessMultiplier}
              orderDiscountAmountVnd={resultOrderDiscountAmountVnd}
              subtotalVnd={resultSubtotalVnd}
              deliveryFeesVnd={deliveryFeesVnd}
              vatRate={vatRate}
              vatVnd={resultVatVnd}
              grandTotalVnd={resultGrandTotalVnd}
              formatMoney={formatPresentationMoney}
              discountReason={discountReason}
              onDiscountReasonChange={setDiscountReason}
              discountReasonRequired={requiresPriceAdjustmentReason}/>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className={`inline-flex rounded-full border px-3 py-1.5 text-sm font-semibold ${effectiveApprovalLevelPreview === "AUTO_APPROVED" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : effectiveApprovalLevelPreview === "SALES_DIRECTOR" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>
                {effectiveApprovalLevelPreview === "AUTO_APPROVED" ? "Tự động duyệt" : effectiveApprovalLevelPreview === "SALES_DIRECTOR" ? "Chờ Giám đốc Điều hành và Kinh doanh duyệt" : effectiveApprovalLevelPreview === "EXECUTIVE" ? "Chờ Tổng Giám đốc duyệt ngoại lệ" : "Cần thẩm định"}
              </div>
              {calculatedSignature !== currentSignature() && <span role="status" className="text-sm text-amber-800">Đang cập nhật giá…</span>}
            </div>
          </div>
          <footer className="flex flex-wrap justify-end gap-2 border-t bg-slate-50 px-5 py-4">
            <button type="button" onClick={() => setQuotePreviewOpen(false)} className="tdh-secondary-button">Đóng</button>
            {!savedRfq?.id && <button type="button" disabled={busy || !customerName.trim() || calculatedSignature !== currentSignature()} onClick={() => {
              setQuotePreviewOpen(false);
              if (editingRfqId !== null) setRevisionReasonDialogOpen(true);
              else void saveQuotation();
            }} className="tdh-primary-button"><ActionIcon name="save"/>{busy ? "Đang lưu…" : result.isDemo ? "Tạo báo giá demo" : result.status === "CUSTOM_SPEC_PENDING" ? "Gửi yêu cầu thẩm định" : editingRfqId !== null ? "Cập nhật báo giá" : "Gửi báo giá trình duyệt"}</button>}
          </footer>
        </section>
      </div>}
      {pdfPreviewOpen && savedRfq?.id && <DocumentPreviewModal kind="pdf" quotationId={savedRfq.id} rfqCode={savedRfq.rfqCode ?? "Báo giá"} onClose={() => setPdfPreviewOpen(false)} />}
      {historyPdfPreview && <DocumentPreviewModal kind="pdf" quotationId={historyPdfPreview.id} rfqCode={historyPdfPreview.code} onClose={() => setHistoryPdfPreview(null)} />}
      {draftPdfPreviewOpen && draftPdfData && <DocumentPreviewModal kind="pdf" rfqCode="BẢN NHÁP"
        draftData={draftPdfData} onClose={() => setDraftPdfPreviewOpen(false)}/>}
      {salesDetailId !== null && <SalesRfqDetailModal quotationId={salesDetailId} onClose={() => setSalesDetailId(null)} onPreviewPdf={(code) => { setSalesDetailId(null); setHistoryPdfPreview({ id: salesDetailId, code }); }} />}
      {itemModalOpen && <ItemDetailModal key={editingAdditionalItem?.id ?? `new-${additionalItems.length}`} itemNumber={editingAdditionalItem ? additionalItems.findIndex((item) => item.id === editingAdditionalItem.id) + 2 : additionalItems.length + 2} profiles={salesSelectableProfiles} specifications={productSpecifications} apiToken={apiToken} initialItem={editingAdditionalItem}
        defaultItem={editingAdditionalItem ? null : databaseSpecificationSelectionRequired ? {
          id: `item-${Date.now()}`,
          profileCode: selectedProfile?.profileCode
            ?? (selectedSpecificationPricingProfiles.length === 1 ? selectedSpecificationPricingProfiles[0].profileCode : selectedProfileCode),
          profileVersion: selectedProfile?.profileVersion
            ?? (selectedSpecificationPricingProfiles.length === 1 ? selectedSpecificationPricingProfiles[0].profileVersion : undefined),
          productDirection: salesProductDirection || "INDOOR",
          productCategory: selectedSpecification?.productCategory ?? productCategory,
          specificationCode: selectedSpecification?.productCode ?? selectedSpecificationCode,
          specificationProductName: selectedSpecification?.productName ?? selectedSpecificationProductName,
          specificationFinishedWidthMm: selectedSpecificationFinishedWidth,
          treatmentOption: effectiveTreatment,
          surfaceFinish: effectiveSurfaceFinish,
          woodSpecies: woodFaceType,
          structureType: specType,
          coreMaterial: selectorCoreMaterial,
          thermalProcess: effectiveThermalProcess,
          customDimensions: false,
          thicknessMm: effectiveSpecificationThickness,
          widthMm: selectedSpecificationOverallWidth,
          lengthMm: effectiveSpecificationLength,
          quantity: areaSqm || "1",
          quantityUnit: primaryQuantityUnit,
          finishingOption: effectiveDatabaseFinishingOption ?? "",
          subFramePackage: subFramePackage,
          businessMultiplier: "1.00",
          notes: "",
          internalNotes: "",
          coastalEnvironment,
        } : null}
        onSave={saveAdditionalItem} onClose={() => { setItemModalOpen(false); setEditingAdditionalItemId(null); }} />}
      {revisionReasonDialogOpen && <div className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/40 p-4"><section role="dialog" aria-modal="true" aria-labelledby="revision-reason-title" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"><h2 id="revision-reason-title" className="text-lg font-bold">Lý do cập nhật đơn hàng<RequiredMark/></h2><p className="mt-1 text-sm text-slate-500">Ghi chú này sẽ được lưu trong lịch sử phiên bản báo giá.</p><textarea autoFocus required value={revisionReason} onChange={(event) => setRevisionReason(event.target.value)} className="mt-4 w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder="Ví dụ: Khách đổi khối lượng hoặc quy cách"/><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setRevisionReasonDialogOpen(false)} className="rounded-lg border px-4 py-2 text-sm">Hủy</button><button type="button" disabled={!revisionReason.trim() || busy} onClick={() => { setRevisionReasonDialogOpen(false); void saveQuotation(); }} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Lưu cập nhật</button></div></section></div>}
      {["SALES_DIRECTOR", "SALES_TEAM_LEAD"].includes(role) && approvalDetailId !== null && <ExecutiveRfqDetailModal quotationId={approvalDetailId} onClose={() => setApprovalDetailId(null)} />}
    </main>
  );
}

export default function SalesPage() {
  return <RoleGate allowed={["SALES_STAFF", "SALES_TEAM_LEAD", "SALES_DIRECTOR"]}><SalesPortal /></RoleGate>;
}
