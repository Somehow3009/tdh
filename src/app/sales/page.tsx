"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { roundPercent, roundVND } from "../../server/services/mathUtils";
import { TDSW_RUNTIME_CATEGORY_LABELS, TDSW_RUNTIME_WORKBOOKS } from "../../shared/tdswCatalog";
import RfqHistoryTable from "../components/RfqHistoryTable";
import ExecutiveRfqDetailModal from "../components/ExecutiveRfqDetailModal";
import SalesManagerOverview from "../components/SalesManagerOverview";
import DocumentPreviewModal from "../components/DocumentPreviewModal";
import SalesRfqDetailModal from "../components/SalesRfqDetailModal";
import RoleGate from "../components/RoleGate";
import ActionIcon from "../components/ActionIcon";
import { CurrencySelector, useCurrency } from "../lib/currency";
import { RFQ_OPEN_EVENT, useLiveRefresh } from "../lib/liveRefresh";
import { createIdempotencyKey } from "../lib/idempotency";
import { confirmAction, notifyActionComplete } from "../lib/actionFeedback";
import { formatCompactNumber, formatDimensionMm } from "../lib/numberFormat";
import { getMultiplierNote, multiplierNoteClass } from "../lib/salesMultiplier";
import ResponsiveColumnHeading from "../components/ResponsiveColumnHeading";
import { approvalStatusLabel, finishingOptionLabel } from "../lib/uiLabels";

function SalesMultiplierBadge({ value }: { value: string | number }) {
  const note = getMultiplierNote(value);
  return <span className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${multiplierNoteClass(note.tone)}`}>
    <ActionIcon name={note.icon} className="h-3.5 w-3.5" />{note.label}
  </span>;
}

type QuoteResult = {
  proposedPriceVnd?: number;
  baseTargetPriceVnd?: number;
  baselineCostPriceRatio?: number;
  approvalLevelPreview?: "AUTO_APPROVED" | "SALES_MANAGER" | "EXECUTIVE";
  approvalReasonPreview?: string;
  salesMultiplier?: number;
  isCalculated?: boolean;
  status?: string;
  message?: string;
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
  items?: Array<{ id: string; productFamily: string; productSpec: string; finishingOption: string; quantity: number; quantityUnit: string; baseUnitPrice: number; quotedUnitPrice: number; subtotalAmountVnd: number; customSpecPending?: boolean }>;
  subtotalVnd?: number;
  vatRate?: 0.08 | 0.1;
  estimateSlaDeadline?: string | null;
  vatVnd?: number;
  grandTotalVnd?: number;
};

type AdditionalQuoteItem = { id: string; profileCode: string; productCategory: string; woodSpecies: string; structureType: string; coreMaterial: string; customDimensions: boolean; thicknessMm: string; widthMm: string; lengthMm: string; quantity: string; finishingOption: "UNFINISHED" | "FINISHED" | "FINISHED_WITH_ACCESSORIES"; subFramePackage: string; accessories?: Array<{ skuCode: string; quantity: number }>; collapsed?: boolean };

type ProductProfileOption = {
  id: string;
  profileCode: string;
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
  sourceWorkbook: string;
  sourceWorksheet: string;
  sourceRow: number;
  sourceRecordCode: string | null;
  catalogProductCode?: string | null;
};

type RevisionInfo = {
  rfqCode: string;
  customerName: string;
  projectName: string | null;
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
  items: Array<{ id: string; productCode?: string; profileCode?: string; productFamily: string; productCategory?: string;
    productSpec: string; finishingOption: "UNFINISHED" | "FINISHED" | "FINISHED_WITH_ACCESSORIES"; woodSpecies?: string;
    structureType?: string; coreMaterial?: string; customDimensions?: { thicknessMm: number; widthMm: number; lengthMm: number };
    thicknessMm?: number; widthMm?: number; lengthMm?: number; subFramePackage?: string; quantity: number; quantityUnit: string;
    baseUnitPrice: number; quotedUnitPrice: number; subtotalAmountVnd: number;
    accessoryItems?: Array<{ skuCode: string; itemName?: string; unit?: string; quantity: number }> }>;
};

function revisionStatusLabel(status: string) {
  return approvalStatusLabel(status);
}

type ProfileDimensionGroup = { key: string; profiles: ProductProfileOption[] };

// Sales can quote configured profiles from R1 and the imported GLT/CLT workbooks.
const currentTdswWorkbooks = new Set<string>(TDSW_RUNTIME_WORKBOOKS);
const VTP_OPTIONS = [
  ["VTP1", "Khung xương Thông H3 23 × 42 mm · pát/vít mạ kẽm"],
  ["VTP2", "Khung xương Thông H3 23 × 42 mm · pát/vít Inox 304"],
  ["VTP3", "Khung xương Thông H3 30 × 30 mm · pát/vít mạ kẽm"],
  ["VTP4", "Khung xương Thông H3 30 × 30 mm · pát/vít Inox 304"],
  ["VTP5", "Trần thả ±500 mm · xương Thông H3 30 × 30 mm · pát/vít mạ kẽm"],
  ["VTP6", "Trần thả ±500 mm · xương Thông H3 30 × 30 mm · pát/vít Inox 304"],
] as const;

function matchingFinishProfiles(profiles: ProductProfileOption[], option: AdditionalQuoteItem["finishingOption"]) {
  const hasFinishSheets = profiles.some((profile) => profile.finishType === "NONE" || profile.finishType === "FINISHED");
  if (!hasFinishSheets) return option === "UNFINISHED" ? [] : profiles.filter((profile) => profile.finishType === null);
  const requestedSheet = option === "UNFINISHED" ? "NONE" : "FINISHED";
  return profiles.filter((profile) => profile.finishType === requestedSheet);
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

function groupProfilesByDimensionsForFinish(profiles: ProductProfileOption[], finishingOption: AdditionalQuoteItem["finishingOption"]) {
  const dimensionedProfiles = profiles.filter(hasStandardDimensions);
  return groupProfilesByDimensions(dimensionedProfiles).filter((group) => matchingFinishProfiles(group.profiles, finishingOption).length > 0);
}

function profileDimensionLabel(group: ProfileDimensionGroup) {
  const profile = group.profiles[0];
  const dimensions = [profile.thicknessMm, profile.widthMm].map(formatDimensionMm).join("×");
  const label = profile.lengthMm === null
    ? `${dimensions} mm · tính theo ${profile.unit?.toLowerCase() === "m2" ? "m²" : profile.unit ?? "đơn vị sản phẩm"}`
    : `${dimensions} × ${formatDimensionMm(profile.lengthMm)} mm`;
  const alternatives = new Set(group.profiles.map((variant) => `${variant.productName}|${variant.coreMaterial}`));
  return `${label}${alternatives.size > 1 ? ` · ${alternatives.size} phương án` : ""}`;
}

function profileVariantBaseLabel(profile: ProductProfileOption) {
  const core = coreMaterialLabel(profile.coreMaterial);
  return `${salesDisplayProductName(profile.productName)} · ${core}`;
}

function profileVariantLabel(profile: ProductProfileOption, variants: ProductProfileOption[] = []) {
  const base = profileVariantBaseLabel(profile);
  const sameLabel = variants.filter((other) => profileVariantBaseLabel(other) === base);
  if (sameLabel.length < 2) return base;
  const catalogCode = profile.catalogProductCode?.trim();
  if (catalogCode && sameLabel.filter((other) => other.catalogProductCode === catalogCode).length === 1) {
    return `${base} · ${catalogCode}`;
  }
  const sourceCode = profile.sourceRecordCode?.trim();
  if (sourceCode && sameLabel.filter((other) => other.sourceRecordCode === sourceCode).length === 1) {
    return `${base} · Mã hàng ${sourceCode}`;
  }
  return `${base} · Mã cấu hình ${profile.profileCode}`;
}

function profileWoodChoiceKey(profile: ProductProfileOption) {
  return profileWoodOption(profile);
}

function profileWoodChoiceLabel(profile: ProductProfileOption) {
  const species = profileWoodOption(profile);
  if (species === "__UNSPECIFIED__") {
    return foldProfileLabel(profile.productName).includes("ghep thanh")
      ? "Gỗ ghép thanh · chưa rõ loài"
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
    SOLID: 'Gỗ nguyên khối',
    '2_LAYER': 'Ván 2 lớp',
    '3_LAYER': 'Ván 3 lớp',
    PLYWOOD: 'Plywood',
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
    return `${dimensions} mm · tính theo ${profile.unit?.toLowerCase() === "m2" ? "m²" : profile.unit ?? "đơn vị sản phẩm"}`;
  }
  return `${dimensions} × ${formatDimensionMm(profile.lengthMm)} mm`;
}

const NO_SEPARATE_CORE_PREFIX = "Không tách cốt trong dòng BOM nguồn";

function coreMaterialLabel(coreMaterial: string) {
  return coreMaterial.startsWith(NO_SEPARATE_CORE_PREFIX)
    ? "Theo cấu tạo sản phẩm (không tách cốt riêng)"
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
  initialItem: AdditionalQuoteItem | null;
  onSave: (item: AdditionalQuoteItem) => void;
  onClose: () => void;
};

function ItemDetailModal({ itemNumber, profiles, initialItem, onSave, onClose }: ItemDetailModalProps) {
  const configuredProfiles = profiles.filter((profile) => profile.isConfigured);
  const standardProfiles = configuredProfiles.filter(hasStandardDimensions);
  const defaultProfile = standardProfiles.find((profile) => profileWoodOption(profile) !== "__UNSPECIFIED__") ?? standardProfiles[0] ?? configuredProfiles[0] ?? profiles[0];
  const [draft, setDraft] = useState<AdditionalQuoteItem>(() => initialItem ?? (defaultProfile ? {
    id: `item-${Date.now()}`,
    profileCode: defaultProfile.profileCode,
    productCategory: defaultProfile.productCategory,
    woodSpecies: profileWoodOption(defaultProfile),
    structureType: profileStructureOption(defaultProfile),
    coreMaterial: defaultProfile.coreMaterial,
    customDimensions: false,
    thicknessMm: String(defaultProfile.thicknessMm ?? ""),
    widthMm: String(defaultProfile.widthMm ?? ""),
    lengthMm: String(defaultProfile.lengthMm ?? ""),
    quantity: "1",
    finishingOption: "FINISHED",
    subFramePackage: "NONE",
  } : {
    id: `item-${Date.now()}`, profileCode: "", productCategory: "", woodSpecies: "", structureType: "", coreMaterial: "",
    customDimensions: false, thicknessMm: "", widthMm: "", lengthMm: "", quantity: "1",
    finishingOption: "FINISHED", subFramePackage: "NONE",
  }));

  const categoryProfiles = profiles.filter((profile) => profile.productCategory === draft.productCategory);
  const selectedProfile = profiles.find((profile) => profile.profileCode === draft.profileCode);
  const selectedWoodChoice = selectedProfile
    ? profileWoodChoiceKey(selectedProfile)
    : categoryProfiles.find((profile) => profileWoodOption(profile) === draft.woodSpecies)
      ? profileWoodChoiceKey(categoryProfiles.find((profile) => profileWoodOption(profile) === draft.woodSpecies)!)
      : "";
  const woodOptions = profileWoodChoices(categoryProfiles);
  const woodProfiles = categoryProfiles.filter((profile) => profileWoodChoiceKey(profile) === selectedWoodChoice);
  const unknownWoodProfile = woodProfiles.find((profile) => profileWoodOption(profile) === "__UNSPECIFIED__");
  const structureOptions = [...new Set(woodProfiles.map(profileStructureOption))];
  const structureProfiles = woodProfiles.filter((profile) => profileStructureOption(profile) === draft.structureType);
  const coreOptions = [...new Set(structureProfiles.map((profile) => profile.coreMaterial))];
  const separateCoreOptions = coreOptions.filter(hasSeparateCoreChoice);
  const selectedCoreMaterial = selectedProfile?.coreMaterial ?? draft.coreMaterial;
  const dimensionsProfiles = structureProfiles.filter((profile) => profile.coreMaterial === selectedCoreMaterial).slice().sort(compareProfilesByDimensions);
  const dimensionGroups = groupProfilesByDimensionsForFinish(dimensionsProfiles, draft.finishingOption);
  const selectedDimensionGroup = selectedProfile
    ? dimensionGroups.find((group) => group.key === profileDimensionKey(selectedProfile)) ?? null
    : null;

  function useProfile(profile: ProductProfileOption) {
    setDraft((item) => ({
      ...item,
      profileCode: profile.profileCode,
      productCategory: profile.productCategory,
      woodSpecies: profileWoodOption(profile),
      structureType: profileStructureOption(profile),
      coreMaterial: profile.coreMaterial,
      thicknessMm: String(profile.thicknessMm ?? ""),
      widthMm: String(profile.widthMm ?? ""),
      lengthMm: String(profile.lengthMm ?? ""),
      customDimensions: false,
      ...(profile.finishType === "NONE" ? { finishingOption: "UNFINISHED" as const }
        : profile.finishType === "FINISHED" ? { finishingOption: "FINISHED" as const } : {}),
    }));
  }

  function changeFinishing(option: AdditionalQuoteItem["finishingOption"]) {
    const eligible = matchingFinishProfiles(dimensionsProfiles, option);
    const matching = selectedProfile && eligible.find((profile) => profile.thicknessMm === selectedProfile.thicknessMm
      && profile.widthMm === selectedProfile.widthMm && profile.lengthMm === selectedProfile.lengthMm);
    const next = matching ?? eligible.find((profile) => profile.isConfigured);
    if (!next) return;
    const keepCustom = draft.customDimensions;
    const customValues = { thicknessMm: draft.thicknessMm, widthMm: draft.widthMm, lengthMm: draft.lengthMm };
    useProfile(next);
    setDraft((item) => ({ ...item, finishingOption: option, customDimensions: keepCustom,
      ...(keepCustom ? customValues : {}) }));
  }

  function changeCategory(category: string) {
    const nextProfiles = profiles.filter((profile) => profile.productCategory === category);
    const next = nextProfiles.find((profile) => profile.isConfigured && hasStandardDimensions(profile) && profileWoodOption(profile) !== "__UNSPECIFIED__")
      ?? nextProfiles.find((profile) => profile.isConfigured && hasStandardDimensions(profile))
      ?? nextProfiles.find((profile) => profile.isConfigured)
      ?? nextProfiles[0];
    if (!next) return;
    useProfile(next);
    setDraft((item) => ({ ...item, subFramePackage: "NONE" }));
  }

  function selectDimensionGroup(key: string) {
    const group = dimensionGroups.find((candidate) => candidate.key === key);
    const variants = group ? matchingFinishProfiles(group.profiles, draft.finishingOption) : [];
    const next = variants.find((profile) => profile.isConfigured) ?? variants[0];
    if (next) useProfile(next);
  }

  function save() {
    if (!draft.profileCode || !Number.isFinite(Number(draft.quantity)) || Number(draft.quantity) <= 0) return;
    if (draft.finishingOption === "FINISHED_WITH_ACCESSORIES" && draft.subFramePackage === "NONE") return;
    if (draft.customDimensions && [draft.thicknessMm, draft.widthMm, draft.lengthMm].some((value) => !Number.isFinite(Number(value)) || Number(value) <= 0)) return;
    onSave(draft);
  }

  const finishingOptions = [
    ["UNFINISHED", "Ván mộc", "Không tính chi phí sơn"],
    ["FINISHED", "Sơn hoàn thiện", "Theo giá cơ sở đã cấu hình"],
    ["FINISHED_WITH_ACCESSORIES", "Sơn + vật tư phụ", "Kèm gói thi công"],
  ] as const;

  return <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="item-detail-title" className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
      <header className="flex items-center justify-between border-b px-5 py-4">
        <div><h2 id="item-detail-title" className="text-lg font-bold">Hạng mục #{itemNumber}</h2><p className="text-xs text-slate-500">Chọn sản phẩm, hoàn thiện, quy cách và số lượng</p></div>
        <button type="button" onClick={onClose} aria-label="Đóng" title="Đóng" className="rounded-lg border p-2"><ActionIcon name="close"/></button>
      </header>
      <div className="grid gap-4 overflow-y-auto p-5 sm:grid-cols-2">
        <label className="text-sm font-medium sm:col-span-2">Nhóm sản phẩm<select value={draft.productCategory} onChange={(event) => changeCategory(event.target.value)} className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5">{[...new Set(profiles.map((profile) => profile.productCategory))].map((category) => <option key={category} value={category}>{salesDisplayCategory(category)}</option>)}</select></label>
        <label className="text-sm font-medium">Gỗ mặt / veneer<select value={selectedWoodChoice} onChange={(event) => { const candidates = categoryProfiles.filter((profile) => profileWoodChoiceKey(profile) === event.target.value); const next = candidates.find((profile) => profile.isConfigured && hasStandardDimensions(profile)) ?? candidates.find((profile) => profile.isConfigured) ?? candidates[0]; if (next) useProfile(next); }} className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5">{woodOptions.map((wood) => <option key={wood.value} value={wood.value}>{wood.label}</option>)}</select>{unknownWoodProfile && <span className="mt-1 block text-xs font-normal text-amber-800">{unspecifiedWoodNote(unknownWoodProfile)}</span>}</label>
        <label className="text-sm font-medium">Cấu trúc ván<select value={draft.structureType} onChange={(event) => { const next = woodProfiles.find((profile) => profileStructureOption(profile) === event.target.value && profile.isConfigured && hasStandardDimensions(profile)) ?? woodProfiles.find((profile) => profileStructureOption(profile) === event.target.value); if (next) useProfile(next); }} className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5">{structureOptions.map((structure) => <option key={structure} value={structure}>{structureChoiceLabel(structure)}</option>)}</select></label>
        <label className="text-sm font-medium">Cốt / đế gỗ{separateCoreOptions.length > 0 ? <select value={selectedCoreMaterial} onChange={(event) => { const next = structureProfiles.find((profile) => profile.coreMaterial === event.target.value && profile.isConfigured && hasStandardDimensions(profile)) ?? structureProfiles.find((profile) => profile.coreMaterial === event.target.value); if (next) useProfile(next); }} className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5">{coreOptions.map((core) => <option key={core} value={core}>{coreMaterialLabel(core)}</option>)}</select> : coreOptions.length > 0 ? <span className="mt-1 block rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-700">Theo cấu tạo sản phẩm</span> : <span className="mt-1 block rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-500">Chọn gỗ và cấu trúc trước</span>}<span className="mt-1 block text-xs font-normal text-slate-500">Chỉ chọn cốt khi có nhiều phương án.</span></label>
        <fieldset className="sm:col-span-2"><legend className="text-sm font-semibold">Mức hoàn thiện</legend><div className="mt-2 grid gap-2 sm:grid-cols-3">{finishingOptions.map(([value, label, hint]) => { const available = matchingFinishProfiles(dimensionsProfiles, value).length > 0; return <label key={value} className={`rounded-lg border p-3 text-sm ${available ? "cursor-pointer" : "cursor-not-allowed opacity-50"} ${draft.finishingOption === value ? "border-blue-400 bg-blue-50" : "border-slate-200"}`}><input type="radio" name={`modal-finish-${draft.id}`} checked={draft.finishingOption === value} disabled={!available} onChange={() => changeFinishing(value)} className="mr-2"/><span className="font-medium">{label}</span><span className="mt-1 block text-xs text-slate-500">{hint}</span></label>; })}</div>
          <label className="mt-3 block text-sm font-medium">Gói vật tư phụ<select value={draft.subFramePackage} onChange={(event) => setDraft((item) => ({ ...item, subFramePackage: event.target.value }))} className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5"><option value="NONE">Không chọn VTP · chi phí VTP = 0</option>{VTP_OPTIONS.map(([code, label]) => <option key={code} value={code}>{code} · {label}</option>)}</select></label>
          {draft.subFramePackage === "NONE" && <p className="mt-1 text-xs text-slate-500">Chưa chọn VTP nên giá không cộng vật tư phụ.</p>}
          {draft.finishingOption === "FINISHED_WITH_ACCESSORIES" && draft.subFramePackage === "NONE" && <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">Chọn một gói VTP để tiếp tục.</p>}
        </fieldset>
        <div className="sm:col-span-2"><div className="flex flex-wrap gap-2"><button type="button" aria-pressed={!draft.customDimensions} onClick={() => setDraft((item) => ({ ...item, customDimensions: false, ...(selectedProfile ? { thicknessMm: String(selectedProfile.thicknessMm ?? ""), widthMm: String(selectedProfile.widthMm ?? ""), lengthMm: String(selectedProfile.lengthMm ?? "") } : {}) }))} className={`rounded-lg border px-3 py-2 text-sm ${!draft.customDimensions ? "border-blue-400 bg-blue-50 text-blue-800" : "border-slate-200"}`}>Quy cách tiêu chuẩn</button><button type="button" aria-pressed={draft.customDimensions} onClick={() => setDraft((item) => ({ ...item, customDimensions: true }))} className={`rounded-lg border px-3 py-2 text-sm ${draft.customDimensions ? "border-blue-400 bg-blue-50 text-blue-800" : "border-slate-200"}`}>✏ Tùy chỉnh kích thước</button></div>
          {draft.customDimensions ? <fieldset className="mt-3 grid grid-cols-3 gap-3"><legend className="text-sm font-semibold">Dày × Rộng × Dài (mm) · bước 0,1 mm</legend>{([ ["thicknessMm", "Độ dày"], ["widthMm", "Bản rộng"], ["lengthMm", "Chiều dài"] ] as const).map(([key, label]) => <label key={key} className="text-sm">{label}<input type="number" min="0.1" step="0.1" value={draft[key]} onChange={(event) => setDraft((item) => ({ ...item, [key]: event.target.value }))} className="mt-1 w-full rounded-lg border px-3 py-2.5"/></label>)}</fieldset> : <div className="mt-3 space-y-3"><label className="block text-sm font-medium">Quy cách tiêu chuẩn<select value={selectedDimensionGroup?.key ?? ""} onChange={(event) => selectDimensionGroup(event.target.value)} className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5"><option value="">Chọn kích thước</option>{dimensionGroups.map((group) => <option key={group.key} value={group.key}>{profileDimensionLabel(group)}</option>)}</select></label>{selectedDimensionGroup && matchingFinishProfiles(selectedDimensionGroup.profiles, draft.finishingOption).length > 1 && <label className="block text-sm font-medium">Cấu hình cho cùng kích thước<select value={selectedProfile?.profileCode ?? ""} onChange={(event) => { const profile = matchingFinishProfiles(selectedDimensionGroup.profiles, draft.finishingOption).find((candidate) => candidate.profileCode === event.target.value); if (profile) useProfile(profile); }} className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5">{matchingFinishProfiles(selectedDimensionGroup.profiles, draft.finishingOption).map((profile, _, variants) => <option key={profile.profileCode} value={profile.profileCode}>{profileVariantLabel(profile, variants)}</option>)}</select><span className="mt-1 block text-xs font-normal text-slate-500">Cùng kích thước, nhưng có thể khác tên sản phẩm hoặc cấu tạo và giá cơ sở.</span></label>}</div>}
        </div>
        <label className="text-sm font-medium">Diện tích / số lượng của hạng mục ({selectedProfile?.unit ?? "m²"})<input type="number" min="0.01" step="0.01" value={draft.quantity} onChange={(event) => setDraft((item) => ({ ...item, quantity: event.target.value }))} className="mt-1.5 w-full rounded-lg border px-3 py-2.5"/></label>
      </div>
      <footer className="flex justify-end gap-2 border-t bg-slate-50 px-5 py-4"><button type="button" onClick={onClose} className="rounded-lg border bg-white px-4 py-2.5 text-sm">Hủy</button><button type="button" onClick={save} disabled={!draft.profileCode || Number(draft.quantity) <= 0 || (draft.finishingOption === "FINISHED_WITH_ACCESSORIES" && draft.subFramePackage === "NONE") || (draft.customDimensions && [draft.thicknessMm, draft.widthMm, draft.lengthMm].some((value) => Number(value) <= 0))} className="inline-flex items-center gap-2 rounded-lg bg-tdh-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><ActionIcon name="save"/>Lưu hạng mục</button></footer>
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
  if (profile.woodSpecies) return profile.woodSpecies;
  const name = foldProfileLabel(profile.productName);
  const veneer = ["white ebony", "cherry burl", "mappa burl", "radiata pine", "sycamore", "bubinga", "walnut", "mahogany", "ebony", "beech", "louro", "oak", "ash", "spruce", "pine"];
  return veneer.find((species) => name.includes(species.replaceAll("_", " ")))?.toUpperCase().replaceAll(" ", "_") ?? "__UNSPECIFIED__";
}

function profileStructureOption(profile: ProductProfileOption) {
  if (profile.structureType) return profile.structureType;
  const name = foldProfileLabel(profile.productName);
  if (/\bsolid\b|nguyen khoi/.test(name)) return "SOLID";
  if (/3\s*(lop|layer)|3-layer/.test(name)) return "3_LAYER";
  if (/2\s*(lop|layer)|2-layer/.test(name)) return "2_LAYER";
  if (/plywood|van ep/.test(name)) return "PLYWOOD";
  if (profile.productCategory === "INDOOR_FLOORING") {
    // R1 flooring profiles named as a wood core/base plus veneer are two-layer builds.
    if (/(de go|de van ep)/.test(name) && /van lang/.test(name)) return "2_LAYER";
    if (profile.thicknessMm === 18) return "3_LAYER";
    if (profile.thicknessMm === 12 || profile.thicknessMm === 13) return "2_LAYER";
  }
  return "PROFILE_BASED";
}

function SalesPortal() {
  const { format: formatMoney } = useCurrency();
  const [inputMode, setInputMode] = useState<"STANDARD" | "CUSTOM">("STANDARD");
  const [approvalDetailId, setApprovalDetailId] = useState<string | null>(null);
  const [salesDetailId, setSalesDetailId] = useState<string | null>(null);
  const [specType, setSpecType] = useState("2_LAYER");
  const [productCategory, setProductCategory] = useState("INDOOR_FLOORING");
  const [productFamily, setProductFamily] = useState("INDOOR_FLOORING");
  const [thicknessMm, setThicknessMm] = useState("12");
  const [widthMm, setWidthMm] = useState("100");
  const [lengthMm, setLengthMm] = useState("1200");
  const [woodFaceType, setWoodFaceType] = useState("ASH");
  const [finishType, setFinishType] = useState("");
  const [areaSqm, setAreaSqm] = useState("150");
  const [salesMultiplier, setSalesMultiplier] = useState("1.00");
  const [woodFaceCode, setWoodFaceCode] = useState("201-0000013");
  const [subFramePackage, setSubFramePackage] = useState("NONE");
  const [catalogProfiles, setCatalogProfiles] = useState<ProductProfileOption[]>([]);
  const [catalogProfilesLoading, setCatalogProfilesLoading] = useState(false);
  const [catalogProfilesError, setCatalogProfilesError] = useState("");
  const [additionalItems, setAdditionalItems] = useState<AdditionalQuoteItem[]>([]);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingAdditionalItemId, setEditingAdditionalItemId] = useState<string | null>(null);
  const [firstFinishingOption, setFirstFinishingOption] = useState<AdditionalQuoteItem["finishingOption"]>("FINISHED");
  const [vatRate, setVatRate] = useState(0.08);
  const [selectedProfileCode, setSelectedProfileCode] = useState("");
  const [selectorWoodSpecies, setSelectorWoodSpecies] = useState("");
  const [selectorStructure, setSelectorStructure] = useState("");
  const [selectorCoreMaterial, setSelectorCoreMaterial] = useState("");
  const profilesLoading = catalogProfilesLoading;
  const profilesError = catalogProfilesError;
  const productProfiles = catalogProfiles.filter((profile) => profile.productCategory === productCategory
    && profile.isConfigured
    && currentTdswWorkbooks.has(profile.sourceWorkbook)
    && (productFamily === "OUTDOOR_DECKING_PINE" ? profileWoodOption(profile).includes("PINE")
      : productFamily === "OUTDOOR_DECKING_ASH" ? profileWoodOption(profile) === "ASH"
        : true));
  // Sales quotes use workbook baselines; Master pricing overrides are managed by Pricing.
  const useMasterOverrides = true;
  const [solidThicknessM, setSolidThicknessM] = useState("0.012");
  const [apiToken, setApiToken] = useState("");
  const [role, setRole] = useState("");
  const [result, setResult] = useState<QuoteResult | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerType, setCustomerType] = useState<"INDIVIDUAL" | "COMPANY">("COMPANY");
  const [projectName, setProjectName] = useState("");
  const [projectLocation, setProjectLocation] = useState("");
  const [customerSuggestions, setCustomerSuggestions] = useState<string[]>([]);
  const [calculatedSignature, setCalculatedSignature] = useState("");
  const [calculatedInputSignature, setCalculatedInputSignature] = useState("");
  const [savedRfq, setSavedRfq] = useState<QuoteResult | null>(null);
  const [editingRfqId, setEditingRfqId] = useState<string | null>(null);
  const [revisionReason, setRevisionReason] = useState("");
  const [revisionReasonDialogOpen, setRevisionReasonDialogOpen] = useState(false);
  const [revisionInfo, setRevisionInfo] = useState<RevisionInfo | null>(null);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [quotePreviewOpen, setQuotePreviewOpen] = useState(false);
  const quotePreviewDialogRef = useRef<HTMLElement | null>(null);
  const quoteResultSectionRef = useRef<HTMLElement | null>(null);
  const quotePreviewWasOpen = useRef(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saveIdempotencyKey = useRef<string | null>(null);
  const [estimateSlaDeadline, setEstimateSlaDeadline] = useState<string | null>(null);
  const [clockMs, setClockMs] = useState(() => Date.now());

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
    setAdditionalItems((rows) => editingAdditionalItemId
      ? rows.map((row) => row.id === editingAdditionalItemId ? { ...item, id: row.id } : row)
      : [...rows, { ...item, id: `item-${Date.now()}-${rows.length}` }]);
    setItemModalOpen(false);
    setEditingAdditionalItemId(null);
    setResult(null);
    setCalculatedSignature("");
    setCalculatedInputSignature("");
  }

  useLiveRefresh(async () => {
    if (!savedRfq?.id) return;
    const response = await fetch(`/api/v1/quotations/${savedRfq.id}`, {
      headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? apiToken}` },
    });
    if (!response.ok) return;
    const latest = await response.json() as QuoteResult;
    setSavedRfq((previous) => previous?.id === latest.id ? { ...previous, ...latest } : previous);
  }, 4_000, Boolean(savedRfq?.id));

  function applyProfileCascade(profile: ProductProfileOption) {
    const wood = profileWoodOption(profile);
    const structure = profileStructureOption(profile);
    setSelectorWoodSpecies(profileWoodChoiceKey(profile));
    setSelectorStructure(structure);
    setSelectorCoreMaterial(profile.coreMaterial);
    setSpecType(structure);
    setThicknessMm(profile.thicknessMm === null ? "" : String(profile.thicknessMm));
    setWidthMm(profile.widthMm === null ? "" : String(profile.widthMm));
    setLengthMm(profile.lengthMm === null ? "" : String(profile.lengthMm));
    setWoodFaceType(wood === "__UNSPECIFIED__" ? "" : wood);
    setFinishType(profile.finishType ?? "");
    const speciesCode = ({ ASH: "201-0000013", OAK: "201-0000124", THERMO_PINE: "201-0000003" } as Record<string, string>)[profile.woodSpecies ?? ""];
    if (speciesCode) setWoodFaceCode(speciesCode);
    setResult(null);
    setSavedRfq(null);
    setCalculatedSignature("");
    setEstimateSlaDeadline(null);
  }

  function changeProductCategory(family: string) {
    const category = family.startsWith("OUTDOOR_DECKING_") ? "OUTDOOR_DECKING" : family;
    setProductFamily(family);
    setProductCategory(category);
    setSelectedProfileCode("");
    setSelectorWoodSpecies("");
    setSelectorStructure("");
    setSelectorCoreMaterial("");
    setSpecType("2_LAYER");
    setThicknessMm("");
    setWidthMm("");
    setLengthMm("");
    setWoodFaceType("");
    setFinishType("");
    setSubFramePackage("NONE");
    setWoodFaceCode("");
    setResult(null);
    setSavedRfq(null);
    setCalculatedSignature("");
    setEstimateSlaDeadline(null);
  }

  useEffect(() => {
    setApiToken(sessionStorage.getItem("tdh_access_token") ?? "");
    try { setRole(JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}").role ?? ""); } catch { setRole(""); }
  }, []);

  useEffect(() => {
    if (!apiToken) {
      setCatalogProfiles([]);
      setCatalogProfilesLoading(false);
      setCatalogProfilesError("");
      return;
    }
    setCatalogProfilesLoading(true);
    setCatalogProfilesError("");
    void fetch("/api/v1/quotations/product-profiles", { headers: { Authorization: `Bearer ${apiToken}` } })
      .then(async (response) => {
        if (!response.ok) throw new Error("Không tải được danh mục sản phẩm. Kiểm tra đăng nhập và kết nối máy chủ.");
        const payload = await response.json() as { profiles?: ProductProfileOption[] };
        setCatalogProfiles((payload.profiles ?? []).filter((profile) => profile.isConfigured && currentTdswWorkbooks.has(profile.sourceWorkbook)));
      }).catch((cause) => {
        setCatalogProfiles([]);
        setCatalogProfilesError(friendlyErrorMessage(cause, "Không tải được danh mục sản phẩm."));
      }).finally(() => {
        setCatalogProfilesLoading(false);
      });
  }, [apiToken, role]);

  const isMultiItem = additionalItems.length > 0;
  const buildMultiItems = (rfqMultiplier = Number(salesMultiplier)) => {
    const rows: Array<Record<string, unknown> & { id: string; quantity: number; multiplier: number; finishingOption: string; accessories?: Array<{ skuCode: string; quantity: number }> }> = [];
    const rootProfile = selectedProfileCode || catalogProfiles.find((profile) => profile.productCategory === productCategory && profileWoodOption(profile) === woodFaceType && profileStructureOption(profile) === specType)?.profileCode || "";
    const rootProfileRow = catalogProfiles.find((profile) => profile.profileCode === rootProfile);
    const rootCustom = inputMode === "CUSTOM";
    const previousPrimary = revisionInfo?.items[0];
    const primaryAccessories = previousPrimary?.profileCode === rootProfile
      ? previousPrimary.accessoryItems?.filter((accessory) => accessory.skuCode !== subFramePackage).map(({ skuCode, quantity }) => ({ skuCode, quantity }))
      : undefined;
    if (!rootProfile) throw new Error("Chưa có profile cấu hình để làm giá tham khảo cho hạng mục đầu tiên.");
    rows.push({ id: "item-1", profileCode: rootProfile, productCategory, woodSpecies: woodFaceType, structureType: specType, coreMaterial: selectorCoreMaterial,
      productCode: rootProfileRow?.catalogProductCode ?? undefined,
      ...(rootCustom ? { customDimensions: { thicknessMm: Number(thicknessMm), widthMm: Number(widthMm), lengthMm: Number(lengthMm) } } : {}),
      quantity: Number(areaSqm), multiplier: rfqMultiplier, finishingOption: firstFinishingOption, subFramePackage,
      ...(primaryAccessories?.length ? { accessories: primaryAccessories } : {}),
      ...(firstFinishingOption === "FINISHED_WITH_ACCESSORIES" && subFramePackage !== "NONE" && !primaryAccessories?.length ? { accessories: [] } : {}) });
    for (const item of additionalItems) {
      const fallback = catalogProfiles.find((profile) => profile.productCategory === item.productCategory && profileWoodOption(profile) === item.woodSpecies && profileStructureOption(profile) === item.structureType);
      const itemProfile = catalogProfiles.find((profile) => profile.profileCode === item.profileCode) ?? fallback;
      rows.push({ id: item.id, profileCode: item.profileCode || fallback?.profileCode || "", productCategory: item.productCategory, woodSpecies: item.woodSpecies, structureType: item.structureType, coreMaterial: item.coreMaterial,
        productCode: itemProfile?.catalogProductCode ?? undefined,
        ...(item.customDimensions ? { customDimensions: { thicknessMm: Number(item.thicknessMm), widthMm: Number(item.widthMm), lengthMm: Number(item.lengthMm) } } : {}),
        quantity: Number(item.quantity), multiplier: rfqMultiplier, finishingOption: item.finishingOption, subFramePackage: item.subFramePackage,
        ...(item.accessories?.length ? { accessories: item.accessories.filter((accessory) => accessory.skuCode !== item.subFramePackage) } : {}),
        ...(item.finishingOption === "FINISHED_WITH_ACCESSORIES" && item.subFramePackage !== "NONE" && !item.accessories?.length ? { accessories: [] } : {}) });
    }
    if (rows.some((item) => (!item.profileCode && !item.customDimensions) || !Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.multiplier) || item.multiplier <= 0)) {
      throw new Error("Complete each product line with a profile, positive quantity, and multiplier.");
    }
    return rows;
  };

  useEffect(() => {
    if (editingRfqId !== null || inputMode !== "STANDARD" || selectedProfileCode || productProfiles.length === 0) return;
    const firstConfigured = productProfiles.find((profile) => profileWoodOption(profile) !== "__UNSPECIFIED__") ?? productProfiles[0];
    setSelectedProfileCode(firstConfigured.profileCode);
    applyProfileCascade(firstConfigured);
  }, [productProfiles, editingRfqId, inputMode, selectedProfileCode]);

  useEffect(() => {
    if (!apiToken) return;
    const controller = new AbortController();
    void fetch("/api/v1/quotations/customers", {
      headers: { Authorization: `Bearer ${apiToken}` }, signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) return;
      const payload = await response.json() as { customers?: string[] };
      setCustomerSuggestions(payload.customers ?? []);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [apiToken, role]);

  useEffect(() => {
    const openHistory = (event: Event) => {
      document.getElementById("sales-rfq-history")?.setAttribute("open", "");
      const detail = (event as CustomEvent<{ rfqId?: unknown; action?: string }>).detail;
      if (typeof detail?.rfqId !== "string" || !/^[1-9]\d*$/.test(detail.rfqId)) return;
      if (detail.action === "REVISION") void startRevision(detail.rfqId);
      else if (detail.action === "DETAIL") setSalesDetailId(detail.rfqId);
      else if (detail.action === "APPROVAL" && role === "SALES_MANAGER") setApprovalDetailId(detail.rfqId);
    };
    window.addEventListener(RFQ_OPEN_EVENT, openHistory);
    return () => window.removeEventListener(RFQ_OPEN_EVENT, openHistory);
  }, [apiToken, role]);

  useEffect(() => {
    if (!estimateSlaDeadline) return;
    const timer = window.setInterval(() => setClockMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [estimateSlaDeadline]);

  const secondsLeft = estimateSlaDeadline
    ? Math.max(0, Math.ceil((Date.parse(estimateSlaDeadline) - clockMs) / 1000))
    : 0;
  const hasQuoteTimer = Boolean(estimateSlaDeadline && Number.isFinite(Date.parse(estimateSlaDeadline)));
  const sla = useMemo(() => {
    if (secondsLeft <= 0) return { label: "Quá hạn", color: "border-rose-200 bg-rose-50 text-rose-700", icon: "🔴" };
    if (secondsLeft <= 5 * 60) return { label: "Còn dưới 5 phút", color: "border-amber-200 bg-amber-50 text-amber-800", icon: "🟡" };
    return { label: "Còn trong SLA", color: "border-emerald-200 bg-emerald-50 text-emerald-800", icon: "🟢" };
  }, [secondsLeft]);

  const countdown = `${Math.floor(secondsLeft / 60).toString().padStart(2, "0")}:${(secondsLeft % 60).toString().padStart(2, "0")}`;
  const areaPerBoardSqm = Number(widthMm) * Number(lengthMm) / 1_000_000;
  const estimatedBoardCount = areaPerBoardSqm > 0 && Number(areaSqm) > 0 ? Math.ceil(Number(areaSqm) / areaPerBoardSqm) : 0;
  const netWoodVolumeM3 = Number(areaSqm) * Number(thicknessMm) / 1000;
  const physicsWarning = Number(widthMm) >= 140 && ["SOLID", "2_LAYER"].includes(specType);
  const currentInputSignature = () => JSON.stringify([inputMode, specType, productCategory, thicknessMm, widthMm, lengthMm, woodFaceCode, woodFaceType, selectorCoreMaterial, finishType, areaSqm, subFramePackage, solidThicknessM, selectedProfileCode, useMasterOverrides, additionalItems, firstFinishingOption]);
  const currentSignature = (multiplier = salesMultiplier) => JSON.stringify([currentInputSignature(), multiplier]);
  const selectedProfile = productProfiles.find((profile) => profile.profileCode === selectedProfileCode) ?? null;
  const availableWoodChoices = profileWoodChoices(productProfiles);
  const woodFilteredProfiles = productProfiles.filter((profile) => profileWoodChoiceKey(profile) === selectorWoodSpecies);
  const unknownWoodProfile = woodFilteredProfiles.find((profile) => profileWoodOption(profile) === "__UNSPECIFIED__");
  const availableStructures = Array.from(new Set(woodFilteredProfiles.map(profileStructureOption)));
  const structureProfiles = woodFilteredProfiles.filter((profile) => profileStructureOption(profile) === selectorStructure);
  const availableCoreMaterials = Array.from(new Set(structureProfiles.map((profile) => profile.coreMaterial)));
  const hasSelectableCore = availableCoreMaterials.some(hasSeparateCoreChoice);
  const dimensionProfiles = structureProfiles.filter((profile) => profile.coreMaterial === selectorCoreMaterial).sort(compareProfilesByDimensions);
  const dimensionGroups = groupProfilesByDimensionsForFinish(dimensionProfiles, firstFinishingOption);
  const selectedDimensionGroup = selectedProfile
    ? dimensionGroups.find((group) => group.key === profileDimensionKey(selectedProfile)) ?? null
    : null;
  const customAvailableStructures = Array.from(new Set(productProfiles.map(profileStructureOption)));
  const availableFinishes = Array.from(new Set(productProfiles.map((profile) => profile.finishType).filter((value): value is string => Boolean(value))));
  const customCoreProfiles = productProfiles.filter((profile) => profileWoodOption(profile) === woodFaceType && profileStructureOption(profile) === specType);
  const customCoreMaterials = Array.from(new Set(customCoreProfiles.map((profile) => profile.coreMaterial)));
  const customHasSelectableCore = customCoreMaterials.some(hasSeparateCoreChoice);
  const customProfilesForGuardrails = customCoreProfiles.filter((profile) => profile.isConfigured
    && profile.coreMaterial === selectorCoreMaterial && (!finishType || profile.finishType === finishType));
  const customDimensionRanges = (key: "thicknessMm" | "widthMm" | "lengthMm") => {
    const values = [...new Set(customProfilesForGuardrails.map((profile) => profile[key]).filter((value): value is number => typeof value === "number"))].sort((a, b) => a - b);
    return values.length ? { min: values[0], max: values[values.length - 1], values,
      steps: [...new Set(values.slice(1).map((value, index) => value - values[index]))].sort((a, b) => a - b) } : null;
  };
  const customGuardrails = { thicknessMm: customDimensionRanges("thicknessMm"), widthMm: customDimensionRanges("widthMm"), lengthMm: customDimensionRanges("lengthMm") };
  const resultSubtotalVnd = result?.subtotalVnd ?? result?.items?.reduce((total, item) => total + item.subtotalAmountVnd, 0) ?? (result?.proposedPriceVnd ?? 0) * Number(areaSqm);
  const resultVatVnd = roundVND(resultSubtotalVnd * vatRate);
  const resultGrandTotalVnd = roundVND(resultSubtotalVnd + resultVatVnd);

  function chooseCompatibleProfile(profiles: ProductProfileOption[]) {
    const matchingFinish = matchingFinishProfiles(profiles, firstFinishingOption);
    const profile = matchingFinish.find((item) => item.isConfigured && hasStandardDimensions(item))
      ?? matchingFinish.find((item) => item.isConfigured)
      ?? matchingFinish[0];
    if (!profile) { setSelectedProfileCode(""); return; }
    setSelectedProfileCode(profile.profileCode);
    applyProfileCascade(profile);
    if (!profile.isConfigured) setResult({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Cấu hình chưa có đủ định mức hoặc đơn giá." });
  }

  function changePrimaryFinishing(option: AdditionalQuoteItem["finishingOption"]) {
    const matching = matchingFinishProfiles(dimensionProfiles, option);
    const profile = matching.find((candidate) => candidate.profileCode === selectedProfileCode)
      ?? matching.find((candidate) => candidate.isConfigured) ?? matching[0];
    if (!profile) return;
    const keepCustom = inputMode === "CUSTOM";
    const customValues = { thicknessMm, widthMm, lengthMm };
    setSelectedProfileCode(profile.profileCode);
    applyProfileCascade(profile);
    setFirstFinishingOption(option);
    if (keepCustom) {
      setThicknessMm(customValues.thicknessMm);
      setWidthMm(customValues.widthMm);
      setLengthMm(customValues.lengthMm);
    }
  }

  function changeInputMode(mode: "STANDARD" | "CUSTOM") {
    if (mode === inputMode) return;
    const current = selectedProfile ?? productProfiles.find((profile) => profile.isConfigured) ?? null;
    setInputMode(mode);
    setSelectedProfileCode("");
    setResult(null); setSavedRfq(null); setCalculatedSignature(""); setCalculatedInputSignature(""); setEstimateSlaDeadline(null);
    if (current) applyProfileCascade(current);
  }

  async function calculateQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (firstFinishingOption === "FINISHED_WITH_ACCESSORIES" && subFramePackage === "NONE") {
      setError("Chọn gói vật tư phụ trước khi tính giá.");
      return;
    }
    // Start every new quote calculation from the undiscounted list price.
    setSalesMultiplier("1.00");
    setBusy(true);
    setError("");
    setResult(null);
    setEstimateSlaDeadline(null);
    try {
      const calculationBody: Record<string, unknown> = {
        items: buildMultiItems(1).map((item) => ({ ...item, salesMultiplier: 1 })),
        salesMultiplier: 1, vatRate, useMasterOverrides,
      };
      const response = await fetch("/api/v1/quotations/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}) },
        body: JSON.stringify(calculationBody),
      });
      const payload = await response.json();
      if (!response.ok && payload.status !== "UNCONFIGURED") throw new Error(payload.error ?? "Không thể tính báo giá. Kiểm tra đăng nhập và API.");
      const quoteResult = payload as QuoteResult;
      const primaryQuoteItem = quoteResult.items?.[0];
      if (!isMultiItem && primaryQuoteItem) {
        quoteResult.proposedPriceVnd = primaryQuoteItem.quotedUnitPrice;
        quoteResult.baseTargetPriceVnd = primaryQuoteItem.baseUnitPrice;
        quoteResult.salesMultiplier = 1;
      }
      setResult(quoteResult);
      setSavedRfq(null);
      setEstimateSlaDeadline(quoteResult.estimateSlaDeadline ?? null);
      setCalculatedSignature(currentSignature("1.00"));
      setCalculatedInputSignature(currentInputSignature());
      setQuotePreviewOpen(Boolean(quoteResult.isCalculated));
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không thể kết nối API báo giá."));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const multiplierValue = Number(salesMultiplier);
    if (!result?.isCalculated || !calculatedSignature || calculatedSignature === currentSignature() || !apiToken
      || !Number.isFinite(multiplierValue) || multiplierValue <= 0 || multiplierValue > 2) return;
    const signature = currentSignature();
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        setBusy(true);
        try {
          const body = { items: buildMultiItems(multiplierValue).map((item) => ({ ...item, salesMultiplier: multiplierValue })), salesMultiplier: multiplierValue, vatRate, useMasterOverrides };
          const response = await fetch("/api/v1/quotations/calculate", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiToken}` }, body: JSON.stringify(body) });
          const payload = await response.json() as QuoteResult;
          if (!response.ok) throw new Error("Không thể cập nhật giá theo hệ số bán.");
          if (!cancelled) {
            const primaryQuoteItem = payload.items?.[0];
            if (!isMultiItem && primaryQuoteItem) {
              payload.proposedPriceVnd = primaryQuoteItem.quotedUnitPrice;
              payload.baseTargetPriceVnd = primaryQuoteItem.baseUnitPrice;
            }
            setResult(payload); setCalculatedSignature(signature); setCalculatedInputSignature(currentInputSignature());
          }
        } catch (cause) { if (!cancelled) setError(friendlyErrorMessage(cause, "Không thể cập nhật giá theo hệ số bán.")); }
        finally { if (!cancelled) setBusy(false); }
      })();
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  // VAT changes only the order totals; it does not change product pricing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salesMultiplier, areaSqm, thicknessMm, widthMm, lengthMm, specType, productCategory, woodFaceType, woodFaceCode, finishType, subFramePackage, solidThicknessM, selectedProfileCode, useMasterOverrides, additionalItems, firstFinishingOption]);

  async function saveQuotation() {
    if (busy) return;
    if (!result?.isCalculated || calculatedSignature !== currentSignature()) {
      setError("Hãy tính lại báo giá sau thay đổi gần nhất trước khi lưu.");
      return;
    }
    const requestedMultiplier = Number(salesMultiplier);
    if (!Number.isFinite(requestedMultiplier) || requestedMultiplier <= 0) {
      setError("Hệ số kinh doanh phải lớn hơn 0.");
      return;
    }
    if (editingRfqId !== null && !revisionReason.trim()) {
      setError("Vui lòng nhập lý do cập nhật đơn hàng.");
      return;
    }
    setBusy(true); setError("");
    try {
      const revisionId = editingRfqId;
      const requestKey = saveIdempotencyKey.current ?? (saveIdempotencyKey.current = createIdempotencyKey());
      const response = await fetch(revisionId ? `/api/v1/quotations/${revisionId}/revise` : "/api/v1/quotations/create", {
        method: "POST", headers: { "Content-Type": "application/json", "x-idempotency-key": requestKey, ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}) },
        body: JSON.stringify(editingRfqId === null ? {
          customerName, customerType, projectName, salesMultiplier: requestedMultiplier,
          items: buildMultiItems(requestedMultiplier).map((item) => ({ ...item, salesMultiplier: requestedMultiplier })), vatRate, useMasterOverrides,
        } : revisionInfo?.items.length ? {
          customerName, customerType, projectName, salesMultiplier: requestedMultiplier,
          items: buildMultiItems(requestedMultiplier).map((item) => ({ ...item, salesMultiplier: requestedMultiplier })),
          vatRate, useMasterOverrides, revisionReason,
        } : inputMode === "STANDARD" && selectedProfileCode && editingRfqId === null ? {
          customerName, customerType, projectName, productProfileCode: selectedProfileCode, quantity: Number(areaSqm), areaSqm: Number(areaSqm),
          salesMultiplier: Number(salesMultiplier), vatRate, useMasterOverrides,
        } : inputMode === "CUSTOM" && editingRfqId === null ? {
          customerName, customerType, projectName, customSpec: true, productCategory, structureType: specType, woodSpecies: woodFaceType, coreMaterial: selectorCoreMaterial, finishType,
          thicknessMm: Number(thicknessMm), widthMm: Number(widthMm), lengthMm: Number(lengthMm),
          quantity: Number(areaSqm), areaSqm: Number(areaSqm), salesMultiplier: Number(salesMultiplier), vatRate,
          subFramePackage, useMasterOverrides,
        } : { customerName, customerType, projectName, productCategory, specType, woodFaceType, woodFaceCode,
          structureType: specType, thicknessMm: Number(thicknessMm), widthMm: Number(widthMm), lengthMm: Number(lengthMm), subFramePackage, areaSqm: Number(areaSqm), salesMultiplier: Number(salesMultiplier),
          solidThicknessM: specType === "SOLID" ? Number(solidThicknessM) : undefined, lookupFromCatalog: true, vatRate,
          ...(editingRfqId ? { revisionReason } : {}) }),
      });
      const payload = await response.json();
      if (response.ok) saveIdempotencyKey.current = null;
      if (payload.status === "UNCONFIGURED") { setResult(payload as QuoteResult); return; }
      if (!response.ok) throw new Error(payload.error ?? "Không lưu được báo giá");
      const saved = revisionId ? payload.quotation : payload;
      const savedPrimaryItem = Array.isArray(payload.items) ? payload.items[0] as { multiplier?: number; quotedUnitPrice?: number; baseUnitPrice?: number } | undefined : undefined;
      if (typeof savedPrimaryItem?.multiplier === "number" && savedPrimaryItem.multiplier !== requestedMultiplier) {
        throw new Error("Hệ số kinh doanh lưu trong dòng sản phẩm không khớp dữ liệu đã gửi.");
      }
      if (!savedPrimaryItem && typeof saved?.salesMultiplier === "number" && saved.salesMultiplier !== requestedMultiplier) {
        throw new Error("Hệ số kinh doanh trả về không khớp với giá trị đã gửi. Vui lòng kiểm tra lịch sử RFQ trước khi gửi lại.");
      }
      const savedRfqResult = (revisionId && Array.isArray(payload.items)
        ? { ...payload.quotation, items: payload.items, subtotalVnd: payload.subtotalVnd, vatRate: payload.vatRate,
          vatVnd: payload.vatVnd, grandTotalVnd: payload.grandTotalVnd, proposedTotalVnd: payload.proposedTotalVnd,
          baseTargetPriceVnd: payload.baseTargetPriceVnd, proposedPriceVnd: payload.proposedPriceVnd,
          approvalStatus: payload.approvalStatus, salesMultiplier: requestedMultiplier }
        : revisionId ? { ...payload.quotation, proposedPriceVnd: payload.proposedPriceVnd, approvalStatus: payload.approvalStatus }
        : payload.quotation && savedPrimaryItem
          ? { ...payload.quotation, ...payload, proposedPriceVnd: savedPrimaryItem.quotedUnitPrice, baseTargetPriceVnd: savedPrimaryItem.baseUnitPrice, salesMultiplier: requestedMultiplier }
          : payload) as QuoteResult;
      setSavedRfq(savedRfqResult);
      setEstimateSlaDeadline(savedRfqResult.estimateSlaDeadline ?? null);
      setEditingRfqId(null);
      setRevisionReason("");
      setRevisionReasonDialogOpen(false);
      setRevisionInfo(null);
      if (revisionId && Array.isArray(payload.items)) setResult({ ...savedRfqResult, isCalculated: true, status: payload.customSpecPending ? "CUSTOM_SPEC_PENDING" : payload.approvalStatus } as QuoteResult);
      window.dispatchEvent(new Event("tdh-rfq-updated"));
      const savedCode = savedRfqResult.rfqCode ? ` ${savedRfqResult.rfqCode}` : "";
      notifyActionComplete(editingRfqId !== null
        ? `Đã cập nhật RFQ${savedCode} và gửi duyệt lại.`
        : result.status === "CUSTOM_SPEC_PENDING"
          ? `Đã chuyển RFQ${savedCode} đến Phòng Kỹ thuật thẩm định.`
          : `Đã lưu RFQ${savedCode} và chuyển xử lý.`);
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không lưu được báo giá")); }
    finally { setBusy(false); }
  }

  async function saveManualReviewRequest() {
    if (busy || savedRfq?.id || result?.status !== "UNCONFIGURED" || !customerName.trim()) return;
    if (!await confirmAction("Hệ thống sẽ lưu thông tin sản phẩm và chuyển yêu cầu tới Phòng Kỹ thuật, không tạo giá tự động.", {
      title: "Gửi yêu cầu xử lý thủ công?", confirmLabel: "Gửi yêu cầu",
    })) return;
    setBusy(true);
    setError("");
    try {
      const rows = buildMultiItems(1).map((item, index) => {
        const profile = catalogProfiles.find((candidate) => candidate.profileCode === item.profileCode);
        const dimensions = (item.customDimensions as { thicknessMm?: number; widthMm?: number; lengthMm?: number } | undefined)
          ?? { thicknessMm: profile?.thicknessMm, widthMm: profile?.widthMm, lengthMm: profile?.lengthMm };
        const dimensionText = [dimensions.thicknessMm, dimensions.widthMm, dimensions.lengthMm].every((value) => typeof value === "number")
          ? `${dimensions.thicknessMm} x ${dimensions.widthMm} x ${dimensions.lengthMm} mm` : "Quy cách cần xác nhận";
        return { ...item, id: String(item.id ?? `item-${index + 1}`), productFamily: String(item.productCategory ?? productCategory),
          productSpec: dimensionText, woodFaceType: String(item.woodSpecies ?? woodFaceType), structureType: String(item.structureType ?? specType),
          thicknessMm: dimensions.thicknessMm, widthMm: dimensions.widthMm, lengthMm: dimensions.lengthMm,
          quantityUnit: profile?.unit ?? "m²" };
      });
      const response = await fetch("/api/v1/quotations/create", { method: "POST",
        headers: { "Content-Type": "application/json", "x-idempotency-key": saveIdempotencyKey.current ?? (saveIdempotencyKey.current = createIdempotencyKey()),
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}) },
        body: JSON.stringify({ manualReviewRequest: true, customerName, customerType, projectName, salesMultiplier: Number(salesMultiplier), items: rows }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Không gửi được yêu cầu xử lý thủ công.");
      saveIdempotencyKey.current = null;
      setSavedRfq(payload as QuoteResult);
      setEstimateSlaDeadline(payload.estimateSlaDeadline ?? null);
      window.dispatchEvent(new Event("tdh-rfq-updated"));
      notifyActionComplete(`Đã gửi ${payload.rfqCode ?? "yêu cầu"} tới Phòng Kỹ thuật; hệ thống chưa tạo giá.`);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không gửi được yêu cầu xử lý thủ công."));
    } finally { setBusy(false); }
  }

  async function startRevision(id: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/v1/quotations/${id}/revision-details`, { headers: { Authorization: `Bearer ${apiToken}` } });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Không tải được RFQ để sửa");
      setEditingRfqId(id);
      setRevisionInfo({ rfqCode: payload.rfqCode, customerName: payload.customerName, projectName: payload.projectName ?? null,
        currentVersion: payload.quoteVersion, nextVersion: payload.nextVersion,
        note: payload.rejectionReason ?? null, approvalStatus: payload.approvalStatus ?? "",
        salesMultiplier: Number(payload.salesMultiplier ?? 1), proposedPriceVnd: Number(payload.proposedPriceVnd ?? 0),
        baseTargetPriceVnd: Number(payload.baseTargetPriceVnd ?? payload.proposedPriceVnd ?? 0),
        currentQuantity: Number(payload.currentQuantity ?? payload.areaSqm ?? 0), currentQuantityUnit: String(payload.currentQuantityUnit ?? "đơn vị"),
        currentTotalVnd: Number(payload.currentTotalVnd ?? 0),
        items: Array.isArray(payload.items) ? payload.items : [] });
      const savedItems = Array.isArray(payload.items) ? payload.items as RevisionInfo["items"] : [];
      const firstSavedItem = savedItems[0];
      setCustomerName(payload.customerName); setCustomerType(payload.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY");
      setProjectName(payload.projectName ?? "");
      setSalesMultiplier(String(payload.salesMultiplier));
      if (firstSavedItem) {
        const category = firstSavedItem.productCategory ?? payload.productCategory ?? "INDOOR_FLOORING";
        const woodSpecies = firstSavedItem.woodSpecies ?? "ASH";
        const profile = catalogProfiles.find((candidate) => candidate.profileCode === firstSavedItem.profileCode);
        const dimensions = firstSavedItem.customDimensions;
        const woodFaceCode = ({ ASH: "201-0000013", OAK: "201-0000124", THERMO_PINE: "201-0000003", "THERMO PINE": "201-0000003" } as Record<string, string>)[woodSpecies.toUpperCase()] ?? "201-0000013";
        setInputMode(dimensions ? "CUSTOM" : "STANDARD");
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
        setWoodFaceCode(woodFaceCode); setWoodFaceType(woodSpecies);
        setFinishType(profile?.finishType ?? payload.finishType ?? "");
        setAreaSqm(String(firstSavedItem.quantity));
        setFirstFinishingOption(firstSavedItem.finishingOption ?? "FINISHED");
        setSubFramePackage(firstSavedItem.subFramePackage ?? "NONE"); setSolidThicknessM(String((dimensions?.thicknessMm ?? firstSavedItem.thicknessMm ?? 12) / 1000));
        setAdditionalItems(savedItems.slice(1).map((item) => ({
          id: item.id, profileCode: item.profileCode ?? "", productCategory: item.productCategory ?? item.productFamily,
          woodSpecies: item.woodSpecies ?? "", structureType: item.structureType ?? "2_LAYER", coreMaterial: item.coreMaterial ?? "",
          customDimensions: Boolean(item.customDimensions), thicknessMm: String(item.customDimensions?.thicknessMm ?? item.thicknessMm ?? ""),
          widthMm: String(item.customDimensions?.widthMm ?? item.widthMm ?? ""), lengthMm: String(item.customDimensions?.lengthMm ?? item.lengthMm ?? ""),
          quantity: String(item.quantity), finishingOption: item.finishingOption, subFramePackage: item.subFramePackage ?? "NONE",
          accessories: item.accessoryItems?.filter((accessory) => accessory.skuCode !== (item.subFramePackage ?? "NONE")).map(({ skuCode, quantity }) => ({ skuCode, quantity })),
        })));
      } else {
        setInputMode("CUSTOM"); setProductCategory(payload.productCategory); setSpecType(payload.structureType);
        setProductFamily(payload.productCategory === "OUTDOOR_DECKING"
          ? payload.woodFaceCode === "201-0000013" ? "OUTDOOR_DECKING_ASH" : "OUTDOOR_DECKING_PINE"
          : payload.productCategory);
        setSelectedProfileCode(payload.profileCode ?? ""); setAdditionalItems([]);
        setThicknessMm(String(payload.thicknessMm)); setWoodFaceCode(payload.woodFaceCode);
        setWidthMm(payload.widthMm == null ? "" : String(payload.widthMm)); setLengthMm(payload.lengthMm == null ? "" : String(payload.lengthMm));
        setSelectorCoreMaterial(typeof payload.coreMaterial === "string" ? payload.coreMaterial : "");
        setFinishType(typeof payload.finishType === "string" ? payload.finishType : "");
        setWoodFaceType(({ "201-0000013": "ASH", "201-0000124": "OAK", "201-0000003": "THERMO_PINE" } as Record<string, string>)[payload.woodFaceCode] ?? "ASH");
        setAreaSqm(String(payload.areaSqm)); setSubFramePackage(payload.subFramePackage); setSolidThicknessM(String(payload.solidThicknessM));
      }
      if (payload.vatRate === 0.08 || payload.vatRate === 0.1) setVatRate(payload.vatRate);
      setResult(null); setSavedRfq(null); setCalculatedSignature(""); setCalculatedInputSignature(""); setEstimateSlaDeadline(null); setRevisionReason("");
      setRevisionReasonDialogOpen(false);
      document.querySelector("form")?.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không tải được RFQ để sửa")); }
    finally { setBusy(false); }
  }

  function startNewRfq() {
    setItemModalOpen(false); setEditingAdditionalItemId(null);
    setAdditionalItems([]); setFirstFinishingOption("FINISHED");
    setInputMode("STANDARD");
    setProductFamily("INDOOR_FLOORING"); setProductCategory("INDOOR_FLOORING");
    setSpecType("2_LAYER"); setThicknessMm("12"); setWidthMm("100"); setLengthMm("1200");
    setWoodFaceType("ASH"); setWoodFaceCode("201-0000013"); setFinishType(""); setSubFramePackage("NONE");
    setAreaSqm("150"); setSalesMultiplier("1.00"); setSolidThicknessM("0.012");
    setVatRate(0.08);
    const defaultProfile = productProfiles.find((profile) => profile.productCategory === "INDOOR_FLOORING" && profile.isConfigured && hasStandardDimensions(profile));
    if (defaultProfile) { setSelectedProfileCode(defaultProfile.profileCode); applyProfileCascade(defaultProfile); }
    else { setSelectedProfileCode(""); setSelectorWoodSpecies(""); setSelectorStructure(""); }
    setCustomerName(""); setCustomerType("COMPANY"); setProjectName(""); setProjectLocation("");
    setCalculatedSignature(""); setCalculatedInputSignature(""); setResult(null); setSavedRfq(null);
    setEditingRfqId(null); setRevisionInfo(null); setRevisionReason(""); setError("");
    setRevisionReasonDialogOpen(false);
    setEstimateSlaDeadline(null); setPdfPreviewOpen(false);
    setApprovalDetailId(null); setSalesDetailId(null);
    window.dispatchEvent(new Event("tdh-rfq-updated"));
  }

  async function createNewRfq() {
    if (editingRfqId !== null) return;
    const hasDraftContent = Boolean(result || savedRfq || customerName.trim() || projectName.trim() || projectLocation.trim()
      || additionalItems.length || Number(areaSqm) !== 150 || productCategory !== "INDOOR_FLOORING"
      || specType !== "2_LAYER" || thicknessMm !== "12" || widthMm !== "100" || lengthMm !== "1200"
      || woodFaceType !== "ASH" || salesMultiplier !== "1.00" || vatRate !== 0.08 || finishType !== ""
      || firstFinishingOption !== "FINISHED" || subFramePackage !== "NONE");
    if (hasDraftContent && !await confirmAction("Biểu mẫu hiện tại sẽ được xóa để bắt đầu RFQ mới.", {
      title: "Tạo RFQ mới?", confirmLabel: "Tạo mới", danger: true,
    })) return;
    startNewRfq();
  }

  async function cancelRevision() {
    if (editingRfqId === null) return;
    const rfqLabel = revisionInfo?.rfqCode ? ` ${revisionInfo.rfqCode}` : " này";
    if (!await confirmAction(`Các thay đổi chưa lưu của RFQ${rfqLabel} sẽ bị bỏ.`, {
      title: "Hủy chỉnh sửa?", confirmLabel: "Hủy chỉnh sửa", danger: true,
    })) return;
    startNewRfq();
  }

  function removePrimaryItem() {
    const [next, ...remaining] = additionalItems;
    if (!next) return;
    const profile = catalogProfiles.find((entry) => entry.profileCode === next.profileCode);
    setProductCategory(next.productCategory);
    setProductFamily(next.productCategory === "OUTDOOR_DECKING"
      ? next.woodSpecies.includes("ASH") ? "OUTDOOR_DECKING_ASH" : "OUTDOOR_DECKING_PINE"
      : next.productCategory);
    setSelectedProfileCode(next.profileCode);
    setInputMode(next.customDimensions ? "CUSTOM" : "STANDARD");
    if (profile) applyProfileCascade(profile);
    setSpecType(next.structureType); setSelectorWoodSpecies(next.woodSpecies); setSelectorStructure(next.structureType);
    setThicknessMm(next.thicknessMm); setWidthMm(next.widthMm); setLengthMm(next.lengthMm);
    setWoodFaceType(next.woodSpecies); setAreaSqm(next.quantity);
    setFirstFinishingOption(next.finishingOption); setSubFramePackage(next.subFramePackage);
    setAdditionalItems(remaining);
    setResult(null); setSavedRfq(null); setCalculatedSignature(""); setCalculatedInputSignature("");
  }

  return (
    <main className="min-h-screen bg-[#f4f7fb] px-4 py-8 text-slate-900 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-tdh-700">TD Shieldwood · {role === "SALES_MANAGER" ? "Quản lý Kinh doanh" : "Nhân viên Kinh doanh"}</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{role === "SALES_MANAGER" ? "Điều hành báo giá Sales" : "Báo giá nhanh"}</h1>
            <p className="mt-2 text-slate-500">{role === "SALES_MANAGER" ? "Theo dõi pipeline nhóm, SLA và các yêu cầu cần duyệt." : "Tạo báo giá cá nhân"}</p>
          </div>
          <div className={`rounded-2xl border px-5 py-3 ${hasQuoteTimer ? sla.color : "border-slate-200 bg-white text-slate-600"}`} aria-live="polite">
            <div className="font-semibold">{hasQuoteTimer ? sla.icon : "⏱️"} {hasQuoteTimer ? sla.label : "SLA dự kiến"}</div>
            <div className="mt-1 font-mono text-sm">{hasQuoteTimer ? `SLA ${countdown}` : "Bắt đầu sau khi tính giá"}</div>
          </div>
        </header>

        {role === "SALES_MANAGER" && <SalesManagerOverview onOpenApproval={setApprovalDetailId} />}

        <details open={role !== "SALES_MANAGER"} className="mb-5 rounded-2xl border bg-white shadow-sm"><summary className="cursor-pointer list-none px-5 py-4 font-semibold">{role === "SALES_MANAGER" ? "Tạo báo giá mới" : "Mở form tạo báo giá"}<span className="float-right text-sm font-normal text-slate-500">Mở / thu gọn</span></summary><div className="grid gap-6 border-t p-4 lg:grid-cols-[1.25fr_0.75fr]">
          <form onSubmit={calculateQuote} className="tdh-card p-4 md:p-6">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="text-xl font-semibold">Thông tin sản phẩm</h2><p className="mt-1 text-sm text-slate-500">Giá vốn và định mức nội bộ không hiển thị trên portal Sales.</p></div>
              <div className="flex flex-wrap items-center gap-2"><CurrencySelector /><span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${editingRfqId !== null ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 bg-slate-50 text-slate-600"}`}>{revisionStatusLabel(editingRfqId !== null ? "REVISION" : !savedRfq && !result ? "NEW" : savedRfq?.approvalStatus ?? "CALCULATED")}</span>{editingRfqId === null && <button type="button" onClick={createNewRfq} className="inline-flex items-center gap-2 rounded-xl border border-tdh-200 bg-tdh-50 px-4 py-2.5 text-sm font-semibold text-tdh-800"><ActionIcon name="plus"/>Tạo RFQ mới</button>}</div>
            </div>
            {revisionInfo && <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <div className="flex flex-wrap items-center justify-between gap-3"><p className="font-bold">📝 ĐANG CHỈNH SỬA RFQ #{revisionInfo.rfqCode} (Phiên bản {revisionInfo.currentVersion} ➔ {revisionInfo.nextVersion})</p><button type="button" onClick={cancelRevision} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900"><ActionIcon name="close" className="h-3.5 w-3.5"/>Hủy sửa</button></div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <p><span className="font-semibold">Khách hàng:</span> {revisionInfo.customerName}</p>
                <p><span className="font-semibold">Dự án:</span> {revisionInfo.projectName || "Chưa nhập"}</p>
                <p><span className="font-semibold">Trạng thái hiện tại:</span> {revisionStatusLabel(revisionInfo.approvalStatus)}</p>
                <p><span className="font-semibold">Hệ số kinh doanh:</span> ×{revisionInfo.salesMultiplier.toFixed(2)}</p>
                {revisionInfo.items.length === 0 && <><p><span className="font-semibold">Giá xưởng gốc:</span> {formatMoney(roundVND(revisionInfo.baseTargetPriceVnd))} / {revisionInfo.currentQuantityUnit}</p><p><span className="font-semibold">Giá chào hiện tại:</span> {formatMoney(roundVND(revisionInfo.proposedPriceVnd))} / {revisionInfo.currentQuantityUnit}</p><p><span className="font-semibold">Số lượng:</span> {formatCompactNumber(revisionInfo.currentQuantity, 2)} {revisionInfo.currentQuantityUnit}</p></>}
                <p className="font-semibold"><span>Tổng giá trị hiện tại:</span> {formatMoney(roundVND(revisionInfo.currentTotalVnd))}</p>
              </div>
              {revisionInfo.items.length > 0 && <div className="mt-3 overflow-x-auto rounded-lg border border-amber-200 bg-white"><table className="w-full min-w-[560px] text-left text-xs"><thead className="bg-amber-100/70"><tr>{["Hạng mục hiện tại", "Số lượng", "Đơn giá chào", "Thành tiền"].map((label) => <th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody>{revisionInfo.items.map((item) => <tr key={item.id} className="border-t border-amber-100"><td className="px-3 py-2"><span className="font-semibold">{item.productCode ?? item.productFamily}</span><span className="block text-amber-900/75">{item.productSpec} · {item.finishingOption}</span></td><td className="px-3 py-2">{formatCompactNumber(item.quantity, 2)} {item.quantityUnit}</td><td className="px-3 py-2">{formatMoney(roundVND(item.quotedUnitPrice))}</td><td className="px-3 py-2 font-semibold">{formatMoney(roundVND(item.subtotalAmountVnd))}</td></tr>)}</tbody></table></div>}
              {revisionInfo.note && <p className="mt-2"><span className="font-semibold">Góp ý của quản lý:</span> {revisionInfo.note}</p>}
            </div>}
            <div className="grid gap-5 sm:grid-cols-2">
              <p className="order-0 sm:col-span-2 text-xs font-bold uppercase tracking-wide text-slate-500">1. Khách hàng &amp; dự án</p>
              <p className="order-6 sm:col-span-2 border-t pt-4 text-xs font-bold uppercase tracking-wide text-slate-500">2. Hạng mục #1 · Sản phẩm</p>
              <label className="order-7 text-sm font-medium sm:col-span-2">Nhóm sản phẩm
                <select value={productCategory} onChange={(e) => changeProductCategory(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                  <option value="">{catalogProfilesLoading ? "Đang tải nhóm sản phẩm…" : "Chọn nhóm sản phẩm"}</option>{Object.entries(TDSW_RUNTIME_CATEGORY_LABELS).filter(([category]) => catalogProfiles.some((profile) => profile.productCategory === category)).map(([category, label]) => <option key={category} value={category}>{label}</option>)}
                </select>
              </label>
              {catalogProfilesError && <p role="alert" className="order-7 sm:col-span-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{catalogProfilesError}</p>}
              {!catalogProfilesLoading && !catalogProfilesError && catalogProfiles.length === 0 && <p role="status" className="order-7 sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Nhóm này chưa có cấu hình giá. Vui lòng liên hệ Phòng Báo giá để cập nhật.</p>}
              <label className="order-2 text-sm font-medium">Tên khách hàng
                <input required list="sales-customer-suggestions" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Chọn hoặc nhập khách hàng" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" />
                <datalist id="sales-customer-suggestions">{customerSuggestions.map((name) => <option key={name} value={name} />)}</datalist>
              </label>
              <label className="order-1 text-sm font-medium">Phân loại khách hàng
                <select value={customerType} onChange={(event) => setCustomerType(event.target.value as "INDIVIDUAL" | "COMPANY")} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                  <option value="COMPANY">Doanh nghiệp</option><option value="INDIVIDUAL">Cá nhân</option>
                </select>
              </label>
              <label className="order-3 text-sm font-medium">Tên dự án / hạng mục <span className="font-normal text-slate-400">(tùy chọn)</span>
                <input maxLength={200} value={projectName} onChange={(event) => setProjectName(event.target.value)} placeholder="VD: Ecopark - Biệt thự A1" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" />
              </label>
              <label className="order-4 text-sm font-medium">Địa điểm công trình
                <input maxLength={200} value={projectLocation} onChange={(event) => setProjectLocation(event.target.value)} placeholder="Tỉnh / thành phố" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" />
              </label>
              <div className="order-8 sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5" role="group" aria-label="Chế độ nhập quy cách">
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" aria-pressed={inputMode === "STANDARD"} onClick={() => changeInputMode("STANDARD")} className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${inputMode === "STANDARD" ? "bg-white text-blue-800 shadow-sm" : "text-slate-600 hover:bg-white/70"}`}>⚡ Quy cách tiêu chuẩn</button>
                  <button type="button" aria-pressed={inputMode === "CUSTOM"} onClick={() => changeInputMode("CUSTOM")} className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${inputMode === "CUSTOM" ? "bg-white text-blue-800 shadow-sm" : "text-slate-600 hover:bg-white/70"}`}>🛠️ Tùy chỉnh quy cách</button>
                </div>
              </div>
              {inputMode === "STANDARD" ? <>
              <label className="order-9 text-sm font-medium">Gỗ mặt / veneer
                <select value={selectorWoodSpecies} disabled={profilesLoading || availableWoodChoices.length === 0} onChange={(event) => { const choice = event.target.value; setSelectorWoodSpecies(choice); const candidates = productProfiles.filter((profile) => profileWoodChoiceKey(profile) === choice); const structures = candidates.filter((profile) => profileStructureOption(profile) === selectorStructure); chooseCompatibleProfile(structures.length ? structures : candidates); }} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3"><option value="">{profilesLoading ? "Đang tải..." : "Chọn gỗ mặt / veneer"}</option>{availableWoodChoices.map((wood) => <option key={wood.value} value={wood.value}>{wood.label}</option>)}</select>
                {unknownWoodProfile && <span className="mt-1 block text-xs font-normal text-amber-800">{unspecifiedWoodNote(unknownWoodProfile)}</span>}
              </label>
              <label className="order-10 text-sm font-medium">Cấu trúc ván
                <select value={selectorStructure} disabled={!selectorWoodSpecies || availableStructures.length === 0} onChange={(event) => { const structure = event.target.value; setSelectorStructure(structure); chooseCompatibleProfile(woodFilteredProfiles.filter((profile) => profileStructureOption(profile) === structure)); }} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                  <option value="">Chọn cấu trúc</option>{availableStructures.map((structure) => <option key={structure} value={structure}>{structureChoiceLabel(structure)}</option>)}
                </select>
              </label>
              <label className="order-11 text-sm font-medium">Cốt / đế gỗ
                {hasSelectableCore ? <select value={selectorCoreMaterial} disabled={!selectorStructure} onChange={(event) => { const core = event.target.value; setSelectorCoreMaterial(core); chooseCompatibleProfile(structureProfiles.filter((profile) => profile.coreMaterial === core)); }} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                  <option value="">Chọn cốt / đế gỗ</option>{availableCoreMaterials.map((core) => <option key={core} value={core}>{coreMaterialLabel(core)}</option>)}
                </select> : availableCoreMaterials.length > 0 ? <span className="mt-2 block rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-normal text-slate-700">Theo cấu tạo sản phẩm (không tách cốt riêng)</span> : <span className="mt-2 block rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-normal text-slate-500">Chọn gỗ và cấu trúc trước</span>}
                <span className="mt-1 block text-xs font-normal text-slate-500">Chỉ cần chọn cốt/đế khi có nhiều lựa chọn áp dụng.</span>
              </label>
              <label className="order-12 text-sm font-medium sm:col-span-2">Quy cách tiêu chuẩn
                <select value={selectedDimensionGroup?.key ?? ""} disabled={!selectorStructure || dimensionGroups.length === 0} onChange={(event) => { const group = dimensionGroups.find((candidate) => candidate.key === event.target.value); if (group) chooseCompatibleProfile(group.profiles); }} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                  <option value="">Chọn kích thước</option>{dimensionGroups.map((group) => <option key={group.key} value={group.key}>{profileDimensionLabel(group)}</option>)}
                </select>
                {selectedDimensionGroup && matchingFinishProfiles(selectedDimensionGroup.profiles, firstFinishingOption).length > 1 && <div className="mt-3 block text-sm font-medium">Cấu hình sản phẩm cùng kích thước<select value={selectedProfile?.profileCode ?? ""} onChange={(event) => { const profile = matchingFinishProfiles(selectedDimensionGroup.profiles, firstFinishingOption).find((candidate) => candidate.profileCode === event.target.value); if (profile) chooseCompatibleProfile([profile]); }} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">{matchingFinishProfiles(selectedDimensionGroup.profiles, firstFinishingOption).map((profile, _, variants) => <option key={profile.profileCode} value={profile.profileCode}>{profileVariantLabel(profile, variants)}</option>)}</select><span className="mt-1 block text-xs font-normal text-slate-500">Cùng kích thước nhưng có thể khác cấu tạo, BOM và giá cơ sở. Chọn theo yêu cầu khách.</span></div>}
              </label>
              {profilesError && <p role="alert" className="order-11 sm:col-span-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{profilesError}</p>}
              {!profilesLoading && productProfiles.length === 0 && <p role="status" className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Nhóm này chưa đủ dữ liệu để tính giá tự động.</p>}
              {selectedProfileCode && <div className="order-12 sm:col-span-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                {selectedProfile ? <><strong>{salesDisplayProductName(selectedProfile.productName)}</strong><div className="mt-2 text-xs">Quy cách: {profileDimensionSummary(selectedProfile)} · Cấu trúc: {structureChoiceLabel(profileStructureOption(selectedProfile))} · Mặt: {profileWoodChoiceLabel(selectedProfile)} · Cốt/đế: {coreMaterialLabel(selectedProfile.coreMaterial)} · Sơn: {selectedProfile.finishType ?? "—"} · Vật tư phụ: chưa cấu hình</div>{!selectedProfile.isConfigured && <div className="mt-2 font-semibold text-amber-800">⚠️ Chờ P. Kỹ thuật & Báo giá</div>}</> : "Đang tải sản phẩm…"}
              </div>}
              </> : <>
              <label className="order-11 text-sm font-medium">Cốt / đế gỗ
                {customHasSelectableCore ? <select value={selectorCoreMaterial} onChange={(event) => setSelectorCoreMaterial(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                  <option value="">Chọn cốt / đế gỗ</option>{customCoreMaterials.map((core) => <option key={core} value={core}>{coreMaterialLabel(core)}</option>)}
                </select> : customCoreMaterials.length > 0 ? <span className="mt-2 block rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-normal text-slate-700">Theo cấu tạo sản phẩm (không tách cốt riêng)</span> : <span className="mt-2 block rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-normal text-slate-500">Chọn gỗ và cấu trúc trước</span>}
                <span className="mt-1 block text-xs font-normal text-slate-500">Chỉ hiển thị cấu tạo áp dụng cho nhóm sản phẩm đã chọn.</span>
              </label>
              <div className="order-12 grid grid-cols-3 gap-3 sm:col-span-2">
                <label className="text-sm font-medium">Độ dày (mm)<input required min="1" step="0.1" type="number" value={thicknessMm} onChange={(event) => { setThicknessMm(event.target.value); if (specType === "SOLID") setSolidThicknessM(String(Number(event.target.value) / 1000)); }} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" /></label>
                <label className="text-sm font-medium">Bản rộng (mm)<input required min="1" step="0.1" type="number" value={widthMm} onChange={(event) => setWidthMm(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" /></label>
                <label className="text-sm font-medium">Chiều dài (mm)<input required min="1" step="0.1" type="number" value={lengthMm} onChange={(event) => setLengthMm(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" /></label>
              </div>
              <div className="order-12 sm:col-span-2 rounded-xl bg-blue-50 p-3 text-sm text-blue-900">
                <span>Diện tích/thanh: {formatCompactNumber(areaPerBoardSqm, 4)} m²</span><span className="mx-3">·</span><span>Số thanh dự kiến: {formatCompactNumber(estimatedBoardCount, 0)}</span><span className="mx-3">·</span><span>Gỗ tinh: {formatCompactNumber(netWoodVolumeM3, 4)} m³</span>
              </div>
              <div className="order-12 sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">Phạm vi quy cách · Dày {customGuardrails.thicknessMm?.min ?? "—"}–{customGuardrails.thicknessMm?.max ?? "—"} mm (bước {customGuardrails.thicknessMm?.steps.join("/") || "—"}) · Rộng {customGuardrails.widthMm?.min ?? "—"}–{customGuardrails.widthMm?.max ?? "—"} mm (bước {customGuardrails.widthMm?.steps.join("/") || "—"}) · Dài {customGuardrails.lengthMm?.min ?? "—"}–{customGuardrails.lengthMm?.max ?? "—"} mm (bước {customGuardrails.lengthMm?.steps.join("/") || "—"})</div>
              {physicsWarning && <p role="alert" className="order-11 sm:col-span-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Bản rộng từ 140 mm: khuyến nghị cấu trúc 3 lớp để hạn chế cong vênh.</p>}
              <label className="order-9 text-sm font-medium">Cấu trúc ván
                <select value={specType} onChange={(e) => { const structure = e.target.value; setSpecType(structure); const nextCore = productProfiles.find((profile) => profileWoodOption(profile) === woodFaceType && profileStructureOption(profile) === structure)?.coreMaterial; setSelectorCoreMaterial(nextCore ?? ""); }} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                  <option value="">Chọn cấu trúc</option>{customAvailableStructures.map((structure) => <option key={structure} value={structure}>{structureChoiceLabel(structure)}</option>)}
                </select>
              </label>
              <label className="order-8 text-sm font-medium">Gỗ mặt / veneer
                <select required value={woodFaceType} onChange={(e) => { const wood = e.target.value; setWoodFaceType(wood); const nextCore = productProfiles.find((profile) => profileWoodOption(profile) === wood && profileStructureOption(profile) === specType)?.coreMaterial; setSelectorCoreMaterial(nextCore ?? ""); }} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                  <option value="">Chọn loại gỗ</option>{availableWoodChoices.filter((wood) => wood.value !== "__UNSPECIFIED__").map((wood) => <option key={wood.value} value={wood.value}>{wood.label}</option>)}
                </select>
              </label>
              <label className="order-13 text-sm font-medium">Hệ sơn
                <select value={finishType} onChange={(e) => setFinishType(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3">
                  <option value="">Không chỉ định</option>{availableFinishes.map((finish) => <option key={finish} value={finish}>{finish}</option>)}
                </select>
              </label>
              <p className="order-15 sm:col-span-2 text-xs text-slate-500">Hệ thống tìm profile gần nhất trong nhóm đã chọn. Nếu quy cách không khớp profile, giá chỉ mang tính tham khảo và RFQ sẽ chờ P. Kỹ thuật &amp; P. Báo giá.</p>
              </>}
              <fieldset className="order-11 sm:col-span-2 rounded-xl border border-slate-200 bg-white p-3">
                <legend className="px-1 text-sm font-semibold">Mức độ hoàn thiện</legend>
                <div className="grid gap-2 sm:grid-cols-3">{([
                  ["UNFINISHED", "Ván mộc (chưa sơn)", "Không tính chi phí sơn"],
                  ["FINISHED", "Sơn hoàn thiện", "Theo baseline sơn đã cấu hình"],
                  ["FINISHED_WITH_ACCESSORIES", "Sơn + VTP", "Chọn thêm gói thi công"],
                ] as const).map(([value, label, hint]) => <label key={value} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${firstFinishingOption === value ? "border-blue-400 bg-blue-50" : "border-slate-200"}`}><input type="radio" name="primary-finishing" value={value} checked={firstFinishingOption === value} disabled={matchingFinishProfiles(dimensionProfiles, value).length === 0} onChange={() => changePrimaryFinishing(value)} className="mt-1"/><span><span className="block font-medium">{label}</span><span className="text-xs text-slate-500">{hint}</span></span></label>)}</div>
                <label className="mt-3 block text-sm font-medium">Gói vật tư phụ<select value={subFramePackage} onChange={(event) => setSubFramePackage(event.target.value)} className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5"><option value="NONE">Không chọn VTP · chi phí VTP = 0</option>{VTP_OPTIONS.map(([code, label]) => <option key={code} value={code}>{code} · {label}</option>)}</select></label>
                {subFramePackage === "NONE" && <p className="mt-1 text-xs text-slate-500">Chưa chọn VTP nên giá không cộng vật tư phụ.</p>}
                {firstFinishingOption === "FINISHED_WITH_ACCESSORIES" && subFramePackage === "NONE" && <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">Chọn một gói VTP để tiếp tục.</p>}
              </fieldset>
              <label className="order-10 text-sm font-medium">Diện tích ({selectedProfile?.unit ?? "m²"})
                <input required min="0.01" step="0.01" type="number" value={areaSqm} onChange={(e) => setAreaSqm(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" />
              </label>
            </div>
            <section className="mt-6 rounded-2xl border border-blue-200 bg-blue-50/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h3 className="font-semibold text-slate-900">Danh sách hạng mục trong đơn</h3><p className="text-xs text-slate-500">Mỗi hạng mục có diện tích / số lượng riêng; tổng đơn được tính từ từng hạng mục.</p></div>
                <button type="button" disabled={catalogProfiles.length === 0} onClick={openAddItemModal} className="inline-flex items-center gap-2 rounded-lg border border-blue-300 bg-white px-3 py-2 text-sm font-semibold text-blue-800 disabled:opacity-50"><ActionIcon name="plus"/>Thêm hạng mục</button>
              </div>
              <div className="mt-4 space-y-3">
                <article className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-white p-4">
                  <div className="min-w-0"><p className="font-semibold">Hạng mục #1 · {selectedProfile ? salesDisplayProductName(selectedProfile.productName) : `${salesDisplayCategory(productFamily)} · ${salesDisplayWoodName(woodFaceType)}`}</p><p className="mt-1 text-sm text-slate-500">{inputMode === "CUSTOM" ? `${formatDimensionMm(Number(thicknessMm))} × ${formatDimensionMm(Number(widthMm))} × ${formatDimensionMm(Number(lengthMm))} mm · tùy chỉnh` : selectedProfile ? profileDimensionSummary(selectedProfile) : "Chưa chọn quy cách"} · {coreMaterialLabel(selectedProfile?.coreMaterial ?? selectorCoreMaterial)} · {formatCompactNumber(Number(areaSqm || 0), 2)} {selectedProfile?.unit ?? "m²"} · {firstFinishingOption === "UNFINISHED" ? "Ván mộc" : firstFinishingOption === "FINISHED" ? "Sơn hoàn thiện" : "Sơn + VTP"}</p></div>
                  {additionalItems.length > 0 && <button type="button" aria-label="Xóa hạng mục 1" title="Xóa hạng mục" onClick={removePrimaryItem} className="shrink-0 rounded-lg border border-rose-200 p-2 text-rose-700 hover:bg-rose-50"><ActionIcon name="trash"/></button>}
                </article>
                {additionalItems.map((item, index) => {
                  const profile = catalogProfiles.find((candidate) => candidate.profileCode === item.profileCode);
                  const familyName = salesDisplayCategory(item.productCategory);
                  const finishingLabel = item.finishingOption === "UNFINISHED" ? "Ván mộc" : item.finishingOption === "FINISHED" ? "Sơn hoàn thiện" : "Sơn + VTP";
                  return <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
                    <div className="min-w-0"><p className="font-semibold">Hạng mục #{index + 2} · {profile ? salesDisplayProductName(profile.productName) : familyName}</p><p className="mt-1 text-sm text-slate-500">{item.customDimensions ? `${formatDimensionMm(Number(item.thicknessMm))} × ${formatDimensionMm(Number(item.widthMm))} × ${formatDimensionMm(Number(item.lengthMm))} mm · tùy chỉnh` : profile ? profileDimensionSummary(profile) : "Chưa chọn quy cách"} · {coreMaterialLabel(item.coreMaterial)} · {formatCompactNumber(Number(item.quantity), 2)} {profile?.unit ?? "m²"} · {finishingLabel}</p></div>
                    <div className="flex shrink-0 gap-2"><button type="button" aria-label={`Sửa hạng mục ${index + 2}`} title="Sửa hạng mục" onClick={() => { setEditingAdditionalItemId(item.id); setItemModalOpen(true); }} className="rounded-lg border p-2 text-slate-700 hover:bg-slate-50"><ActionIcon name="edit"/></button><button type="button" aria-label={`Xóa hạng mục ${index + 2}`} title="Xóa hạng mục" onClick={() => { setAdditionalItems((rows) => rows.filter((row) => row.id !== item.id)); setResult(null); setCalculatedSignature(""); }} className="rounded-lg border border-rose-200 p-2 text-rose-700 hover:bg-rose-50"><ActionIcon name="trash"/></button></div>
                  </article>;
                })}
              </div>
            </section>
            <button disabled={busy} className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-tdh-700 px-5 py-3.5 font-semibold text-white transition hover:bg-tdh-800 disabled:cursor-wait disabled:opacity-60">
              <ActionIcon name="bolt"/>{busy ? "Đang tính…" : "Tính giá nhanh"}
            </button>
            {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          </form>

          <section ref={quoteResultSectionRef} tabIndex={-1} className="tdh-card p-4 md:p-6 outline-none focus-visible:ring-2 focus-visible:ring-tdh-600" aria-live="polite">
            <p className="text-sm font-semibold uppercase tracking-wider text-slate-500">Báo giá chào khách</p>
            {result?.isCalculated && typeof result.proposedPriceVnd === "number" ? <>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <span className="text-sm font-medium text-slate-700">Thuế GTGT</span>
                <select aria-label="Thuế GTGT" value={vatRate} onChange={(event) => setVatRate(Number(event.target.value))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"><option value={0.08}>8%</option><option value={0.1}>10%</option></select>
              </div>
              {result.status === "CUSTOM_SPEC_PENDING" && <div role="status" className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><p className="font-semibold">⚠️ {result.isWithinStandardRange === false ? "Quy cách ngoài dải tiêu chuẩn — Giá xưởng ướm tham khảo" : "Quy cách cần Kỹ thuật xác nhận"}</p><p className="mt-1">{result.message}</p>{result.dimensionGuardrails && <p className="mt-2 text-xs">Phạm vi tiêu chuẩn gần nhất: Dày {result.dimensionGuardrails.thicknessMm?.min ?? "—"}–{result.dimensionGuardrails.thicknessMm?.max ?? "—"} · Rộng {result.dimensionGuardrails.widthMm?.min ?? "—"}–{result.dimensionGuardrails.widthMm?.max ?? "—"} · Dài {result.dimensionGuardrails.lengthMm?.min ?? "—"}–{result.dimensionGuardrails.lengthMm?.max ?? "—"} mm</p>}{result.productProfile && <p className="mt-2 text-xs">Sản phẩm dùng làm giá tham khảo: {result.productProfile.productName}</p>}<p className="mt-2 text-xs font-semibold">RFQ chuyển tới P. Kỹ thuật để xác nhận BOM; chưa thể xuất báo giá chính thức.</p></div>}
              {isMultiItem && result.items && <section className="mt-5 overflow-hidden rounded-xl border">
                <h3 className="bg-slate-100 px-4 py-3 font-semibold">Tổng hợp hạng mục</h3>
                <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-left text-sm"><thead><tr className="border-b text-xs text-slate-500">{[["Sản phẩm", "📦"], ["Hoàn thiện", "✨"], ["Số lượng", "∑"], ["Đơn giá", "💰"], ["Thành tiền", "🧾"]].map(([label, icon]) => <th key={label} className="px-3 py-2"><ResponsiveColumnHeading label={label} icon={icon}/></th>)}</tr></thead><tbody>{result.items.map((item) => <tr key={item.id} className="border-b"><td className="px-3 py-2">{salesDisplayCategory(item.productFamily)} · {item.productSpec}</td><td className="px-3 py-2">{finishingOptionLabel(item.finishingOption)}{item.customSpecPending && <span className="ml-2 rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-800">Quy cách ngoài Catalog · Đang thẩm định</span>}</td><td className="px-3 py-2">{item.quantity.toLocaleString("vi-VN")} {item.quantityUnit}</td><td className="px-3 py-2">{formatMoney(roundVND(item.quotedUnitPrice))}</td><td className="px-3 py-2 font-semibold">{formatMoney(roundVND(item.subtotalAmountVnd))}</td></tr>)}</tbody></table></div>
              <div className="border-t bg-tdh-50/70 p-4"><label className="block max-w-xs text-sm font-medium">Hệ số kinh doanh<input aria-label="Hệ số kinh doanh" required min="0.01" max="2" step="0.01" type="number" value={salesMultiplier} onChange={(event) => setSalesMultiplier(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"/></label><SalesMultiplierBadge value={salesMultiplier}/></div>
                <div className="space-y-2 p-4 text-sm"><p className="flex justify-between"><span>Cộng tiền hàng</span><strong>{formatMoney(roundVND(resultSubtotalVnd))}</strong></p><p className="flex justify-between"><span>Thuế GTGT ({roundPercent(vatRate * 100)}%)</span><strong>{formatMoney(resultVatVnd)}</strong></p><p className="flex justify-between border-t pt-2 text-base"><span>Tổng cộng thanh toán</span><strong>{formatMoney(resultGrandTotalVnd)}</strong></p></div>
              </section>}
              {!isMultiItem && <>
              <p className="mt-8 text-sm text-slate-500">{result.isProvisional ? "Giá tham chiếu (tạm tính)" : "Giá niêm yết gốc / m²"}</p>
              {typeof result.baseTargetPriceVnd === "number" && <p className="mt-2 text-4xl font-bold tracking-tight text-blue-800">{formatMoney(roundVND(result.baseTargetPriceVnd))}<span className="ml-1 text-base font-medium text-slate-500">/ {result.quantityUnit ?? "m²"}</span></p>}
              {result.baseTargetPriceVnd !== undefined && <p className="mt-1 text-xs text-slate-500">Tổng giá niêm yết: {formatMoney(roundVND(result.baseTargetPriceVnd * Number(areaSqm)))}</p>}
              {typeof result.baselineCostPriceRatio === "number" && <p className="mt-1 text-xs text-slate-500">Baseline {roundPercent(result.baselineCostPriceRatio * 100).toFixed(2)}% = NVLVT / Giá xưởng gốc (mốc chuẩn 54.0%).</p>}
              {typeof result.baseTargetPriceVnd === "number" && calculatedInputSignature === currentInputSignature() && <div className="mt-5 rounded-2xl border border-blue-200 bg-blue-50/70 p-4">
                <h3 className="font-semibold text-slate-900">Hệ số kinh doanh</h3>
                <label className="mt-3 block text-sm font-medium">
                  <input aria-label="Hệ số kinh doanh" required min="0.01" max="2" step="0.01" type="number" value={salesMultiplier} onChange={(e) => setSalesMultiplier(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3" />
                </label>
                <SalesMultiplierBadge value={salesMultiplier}/>
                {result.approvalLevelPreview !== "AUTO_APPROVED" && result.approvalReasonPreview && <p role="status" className={`mt-3 rounded-xl border p-3 text-sm font-medium ${result.approvalLevelPreview === "SALES_MANAGER" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>{result.approvalLevelPreview === "SALES_MANAGER" ? "⚠️ " : "🚨 "}{result.approvalReasonPreview}</p>}
              </div>}
              <p className="mt-6 text-xs font-medium text-slate-500">Giá chào cuối cùng</p>
              <p className="mt-2 text-4xl font-bold tracking-tight text-blue-800">{formatMoney(roundVND(result.proposedPriceVnd))}<span className="ml-1 text-base font-medium text-slate-500">/ {result.quantityUnit ?? "m²"}</span></p>
              {typeof result.baseTargetPriceVnd === "number" && Number(salesMultiplier) !== 1 && <p className="mt-1 text-sm text-slate-600">Giảm toàn đơn: {formatMoney(roundVND(Math.max(0, (result.baseTargetPriceVnd - result.proposedPriceVnd) * Number(areaSqm))))} · hệ số ×{Number(salesMultiplier).toFixed(2)}</p>}
              {result.approvalLevelPreview && <span className={`mt-3 inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${result.approvalLevelPreview === "AUTO_APPROVED" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : result.approvalLevelPreview === "SALES_MANAGER" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{result.approvalLevelPreview === "AUTO_APPROVED" ? "Tự động duyệt" : result.approvalLevelPreview === "SALES_MANAGER" ? "Trình duyệt: Chị Dung (Quản lý Kinh doanh)" : "Trình duyệt ngoại lệ: Sếp Hiếu (Ban Điều hành)"}</span>}
              <div className="mt-7 space-y-3 rounded-2xl bg-slate-50 p-4 text-sm">
                <div className="flex justify-between gap-3"><span>Số lượng</span><strong>{Number(areaSqm).toLocaleString("vi-VN")} {result.quantityUnit ?? "m²"}</strong></div>
                <div className="flex justify-between gap-3"><span>Cấu hình</span><strong>{specType.replace("_", " ")} · {woodFaceType.replace("_", " ")}</strong></div>
                <p className="flex justify-between gap-3"><span>Cộng tiền hàng</span><strong>{formatMoney(roundVND(resultSubtotalVnd))}</strong></p>
                <p className="flex justify-between gap-3"><span>Thuế GTGT ({roundPercent(vatRate * 100)}%)</span><strong>{formatMoney(resultVatVnd)}</strong></p>
                <p className="flex justify-between gap-3 border-t pt-2 text-base"><span>Tổng cộng thanh toán</span><strong>{formatMoney(resultGrandTotalVnd)}</strong></p>
              </div>
              <div className={`mt-5 rounded-xl border p-4 text-sm ${sla.color}`}>{sla.icon} {sla.label} · {countdown}</div>
              </>}
              {savedRfq?.rfqCode ? <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm">RFQ {savedRfq.rfqCode} · {savedRfq.status ?? savedRfq.approvalStatus}
                {savedRfq.approvalStatus && ["AUTO_APPROVED", "APPROVED"].includes(savedRfq.approvalStatus) ? <button onClick={() => setPdfPreviewOpen(true)} className="ml-3 inline-flex items-center gap-2 rounded bg-tdh-700 px-3 py-2 font-semibold text-white"><ActionIcon name="eye"/>Xem PDF</button> : savedRfq.approvalStatus === "UNCONFIGURED" ? <p className="mt-2 text-xs font-medium text-amber-800">Đã chuyển xử lý thủ công; hệ thống chưa tính hoặc phát hành giá.</p> : <p className="mt-2 text-xs font-medium text-amber-800">Chờ hoàn tất phê duyệt để xuất Báo giá</p>}
              </div> : result.isCalculated && <><button disabled={busy || !customerName.trim() || calculatedSignature !== currentSignature()} onClick={() => editingRfqId !== null ? setRevisionReasonDialogOpen(true) : void saveQuotation()} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 font-semibold text-white disabled:opacity-50"><ActionIcon name="save"/>{busy ? "Đang lưu…" : result.status === "CUSTOM_SPEC_PENDING" ? "Gửi yêu cầu" : editingRfqId !== null ? "Cập nhật RFQ" : "Lưu RFQ"}</button></>}
              <p className="mt-5 text-xs text-slate-400">Giá vốn, tỷ lệ hao hụt và biên lợi nhuận được ẩn khỏi kết quả Sales.</p>
            </> : result?.status === "UNCONFIGURED" ? <div role="status" className="mt-8 rounded-2xl border border-amber-300 bg-amber-50 p-6 text-amber-950"><p className="text-lg font-semibold">⚠️ Phương án này chưa có đủ dữ liệu để tính giá tự động</p><p className="mt-2 text-sm">{result.message}</p>{!savedRfq?.id && <button type="button" disabled={busy || !customerName.trim()} onClick={() => void saveManualReviewRequest()} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-amber-800 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><ActionIcon name="arrowRight"/>Gửi yêu cầu thủ công</button>}</div> : <div className="mt-8 rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Kết quả báo giá sẽ hiển thị ở đây.</div>}
          </section>
        </div></details>
        {role === "SALES_MANAGER" ? <RfqHistoryTable detailLabel="Chi tiết" onDetail={setApprovalDetailId} onRevise={startRevision} /> : <details id="sales-rfq-history" className="rounded-2xl border bg-white shadow-sm"><summary className="cursor-pointer px-5 py-4 font-semibold">RFQ cá nhân của tôi</summary><div className="border-t px-4 pb-4"><RfqHistoryTable onRevise={startRevision} /></div></details>}
      </div>
      {quotePreviewOpen && result?.isCalculated && <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setQuotePreviewOpen(false); }}>
        <section ref={quotePreviewDialogRef} role="dialog" aria-modal="true" aria-labelledby="sales-quote-preview-title" tabIndex={-1} className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl outline-none">
          <header className="flex items-center justify-between gap-3 border-b px-5 py-4"><div><p className="text-xs font-semibold uppercase tracking-wider text-tdh-700">Báo giá chào khách</p><h2 id="sales-quote-preview-title" className="mt-1 text-lg font-bold text-slate-900">Bảng giá nhanh{savedRfq?.rfqCode ? ` · ${savedRfq.rfqCode}` : " · Bản xem trước"}</h2></div><button type="button" onClick={() => setQuotePreviewOpen(false)} className="rounded-lg border px-3 py-2 text-sm font-medium">Đóng</button></header>
          <div className="min-h-0 flex-1 overflow-auto p-5">
            {result.status === "CUSTOM_SPEC_PENDING" && <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><strong>Quy cách cần thẩm định:</strong> giá dưới đây chỉ là giá tham khảo; chưa phát hành báo giá chính thức.</div>}
            <div className="overflow-x-auto rounded-xl border"><table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{[["Hạng mục", "📦"], ["Quy cách", "📐"], ["Số lượng", "∑"], ["Đơn giá chào", "💰"], ["Thành tiền", "🧾"]].map(([label, icon]) => <th key={label} className="px-3 py-3"><ResponsiveColumnHeading label={label} icon={icon}/></th>)}</tr></thead><tbody>
              {result.items?.length ? result.items.map((item) => <tr key={item.id} className="border-t"><td className="px-3 py-3 font-medium">{salesDisplayCategory(item.productFamily)}</td><td className="px-3 py-3">{item.productSpec}</td><td className="px-3 py-3">{item.quantity.toLocaleString("vi-VN")} {item.quantityUnit}</td><td className="px-3 py-3">{formatMoney(roundVND(item.quotedUnitPrice))}</td><td className="px-3 py-3 font-semibold">{formatMoney(roundVND(item.subtotalAmountVnd))}</td></tr>)
                : <tr className="border-t"><td className="px-3 py-3 font-medium">{salesDisplayCategory(productFamily)}</td><td className="px-3 py-3">{formatDimensionMm(Number(thicknessMm))} × {formatDimensionMm(Number(widthMm))} × {formatDimensionMm(Number(lengthMm))} mm</td><td className="px-3 py-3">{Number(areaSqm).toLocaleString("vi-VN")} {result.quantityUnit ?? "m²"}</td><td className="px-3 py-3">{formatMoney(roundVND(result.proposedPriceVnd ?? 0))}</td><td className="px-3 py-3 font-semibold">{formatMoney(roundVND(resultSubtotalVnd))}</td></tr>}
            </tbody></table></div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <label className="block text-sm font-semibold text-slate-800">Hệ số kinh doanh
                  <input aria-label="Hệ số kinh doanh trong bảng giá nhanh" type="number" min="0.01" max="2" step="0.01" value={salesMultiplier} onChange={(event) => setSalesMultiplier(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base" />
                </label>
                <SalesMultiplierBadge value={salesMultiplier}/>
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <label className="block text-sm font-semibold text-slate-800">Thuế GTGT
                  <select aria-label="Thuế GTGT trong bảng giá nhanh" value={vatRate} onChange={(event) => setVatRate(Number(event.target.value))} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base"><option value={0.08}>8%</option><option value={0.1}>10%</option></select>
                </label>
              </article>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className={`inline-flex rounded-full border px-3 py-1.5 text-sm font-semibold ${result.approvalLevelPreview === "AUTO_APPROVED" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : result.approvalLevelPreview === "SALES_MANAGER" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>
                {result.approvalLevelPreview === "AUTO_APPROVED" ? "Tự động duyệt" : result.approvalLevelPreview === "SALES_MANAGER" ? "Chờ Chị Dung (Quản lý Kinh doanh) duyệt" : result.approvalLevelPreview === "EXECUTIVE" ? "Chờ Sếp Hiếu (Ban Điều hành) duyệt ngoại lệ" : "Cần thẩm định"}
              </div>
              {calculatedSignature !== currentSignature() && <span role="status" className="text-sm text-amber-800">Đang cập nhật giá…</span>}
            </div>
            <div className="mt-4 ml-auto max-w-md space-y-2 rounded-xl border border-tdh-100 bg-tdh-50 p-4 text-sm"><p className="flex justify-between"><span>Cộng tiền hàng</span><strong>{formatMoney(roundVND(resultSubtotalVnd))}</strong></p><p className="flex justify-between"><span>Thuế GTGT ({roundPercent(vatRate * 100)}%)</span><strong>{formatMoney(resultVatVnd)}</strong></p><p className="flex justify-between border-t border-tdh-200 pt-2 text-base"><span>Tổng thanh toán</span><strong>{formatMoney(resultGrandTotalVnd)}</strong></p></div>
          </div>
          <footer className="flex flex-wrap justify-end gap-2 border-t bg-slate-50 px-5 py-4">
            <button type="button" onClick={() => setQuotePreviewOpen(false)} className="tdh-secondary-button">Đóng</button>
            {!savedRfq?.id && <button type="button" disabled={busy || !customerName.trim() || calculatedSignature !== currentSignature() || Number(salesMultiplier) <= 0} onClick={() => {
              setQuotePreviewOpen(false);
              if (editingRfqId !== null) setRevisionReasonDialogOpen(true);
              else void saveQuotation();
            }} className="tdh-primary-button"><ActionIcon name="save"/>{busy ? "Đang lưu…" : result.status === "CUSTOM_SPEC_PENDING" ? "Gửi yêu cầu thẩm định" : editingRfqId !== null ? "Cập nhật RFQ" : "Gửi báo giá trình duyệt"}</button>}
          </footer>
        </section>
      </div>}
      {pdfPreviewOpen && savedRfq?.id && <DocumentPreviewModal kind="pdf" quotationId={savedRfq.id} rfqCode={savedRfq.rfqCode ?? "RFQ"} onClose={() => setPdfPreviewOpen(false)} />}
      {salesDetailId !== null && <SalesRfqDetailModal quotationId={salesDetailId} onClose={() => setSalesDetailId(null)} />}
      {itemModalOpen && <ItemDetailModal key={editingAdditionalItem?.id ?? `new-${additionalItems.length}`} itemNumber={editingAdditionalItem ? additionalItems.findIndex((item) => item.id === editingAdditionalItem.id) + 2 : additionalItems.length + 2} profiles={catalogProfiles} initialItem={editingAdditionalItem} onSave={saveAdditionalItem} onClose={() => { setItemModalOpen(false); setEditingAdditionalItemId(null); }} />}
      {revisionReasonDialogOpen && <div className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/40 p-4"><section role="dialog" aria-modal="true" aria-labelledby="revision-reason-title" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"><h2 id="revision-reason-title" className="text-lg font-bold">Lý do cập nhật đơn hàng</h2><p className="mt-1 text-sm text-slate-500">Ghi chú này sẽ được lưu trong lịch sử phiên bản RFQ.</p><textarea autoFocus required value={revisionReason} onChange={(event) => setRevisionReason(event.target.value)} className="mt-4 w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder="Ví dụ: Khách đổi khối lượng hoặc quy cách"/><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setRevisionReasonDialogOpen(false)} className="rounded-lg border px-4 py-2 text-sm">Hủy</button><button type="button" disabled={!revisionReason.trim() || busy} onClick={() => { setRevisionReasonDialogOpen(false); void saveQuotation(); }} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Lưu cập nhật</button></div></section></div>}
      {role === "SALES_MANAGER" && approvalDetailId !== null && <ExecutiveRfqDetailModal quotationId={approvalDetailId} onClose={() => setApprovalDetailId(null)} />}
    </main>
  );
}

export default function SalesPage() {
  return <RoleGate allowed={["SALES_STAFF", "SALES_MANAGER"]}><SalesPortal /></RoleGate>;
}
