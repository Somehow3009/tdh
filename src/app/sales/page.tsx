"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { FormEvent, useEffect, useRef, useState } from "react";
import { roundPercent, roundVND } from "../../server/services/mathUtils";
import { TDSW_RUNTIME_CATEGORY_LABELS, TDSW_SALES_SELECTABLE_WORKBOOKS } from "../../shared/tdswCatalog";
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
import DocumentPreviewModal from "../components/DocumentPreviewModal";
import SalesRfqDetailModal from "../components/SalesRfqDetailModal";
import RoleGate from "../components/RoleGate";
import ActionIcon from "../components/ActionIcon";
import { CurrencySelector, useCurrency } from "../lib/currency";
import { RFQ_OPEN_EVENT, SALES_SECTION_EVENT, selectSalesSection, useLiveRefresh, type SalesSection } from "../lib/liveRefresh";
import { createIdempotencyKey } from "../lib/idempotency";
import { confirmAction, notifyActionComplete } from "../lib/actionFeedback";
import { formatCompactNumber, formatDimensionMm } from "../lib/numberFormat";
import { formatSalesQuantity, isValidSalesQuantity, salesQuantityInputPresentation, salesQuantityUnitLabel } from "../lib/salesQuantityPresentation";
import { uniqueOptionDefault, uniqueValueDefault } from "../lib/salesSelectorDefaults";
import { getMultiplierNote, multiplierNoteClass } from "../lib/salesMultiplier";
import ResponsiveColumnHeading from "../components/ResponsiveColumnHeading";
import { approvalStatusLabel, finishingOptionLabel } from "../lib/uiLabels";
import { useEscapeKey } from "../lib/useEscapeKey";

function SalesMultiplierBadge({ value }: { value: string | number }) {
  const note = getMultiplierNote(value);
  return <span className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${multiplierNoteClass(note.tone)}`}>
    <ActionIcon name={note.icon} className="h-3.5 w-3.5" />{note.label}
  </span>;
}

function FieldHint({ text }: { text: string }) {
  return <button type="button" title={text} aria-label={`Thông tin: ${text}`} className="ml-1 inline-grid h-4 w-4 place-items-center rounded-full border border-slate-300 text-[10px] font-semibold leading-none text-slate-500">i</button>;
}

function RequiredMark() {
  return <><span aria-hidden="true" className="ml-1 text-rose-600">*</span><span className="sr-only"> trường bắt buộc</span></>;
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
  items?: Array<{ id: string; productFamily: string; productSpec: string; lengthMm?: number | null; finishingOption: string; quantity: number; quantityUnit: string; baseUnitPrice: number; quotedUnitPrice: number; subtotalAmountVnd: number; lineDiscountPercent?: number; customerNotes?: string; notes?: string; customSpecPending?: boolean }>;
  subtotalVnd?: number;
  vatRate?: 0 | 0.08 | 0.1;
  estimateSlaDeadline?: string | null;
  vatVnd?: number;
  grandTotalVnd?: number;
};

type SalesTerms = {
  transportTerms: string; progressTerms: string; paymentTerms: string;
  deposit1Percent: number | null; deposit2Percent: number | null; deposit3Percent: number | null;
  quoteValidityDays: number; advanceGuaranteeTerms: string; otherTerms: string[]; paymentTermsEnabled: boolean;
};
type QuoteCurrency = "VND" | "USD" | "AUD" | "CAD";
type QuotationExportPresentation = {
  currency: QuoteCurrency; exchangeRateVndPerUnit: number | null; incoterm: string; destinationPort: string;
  freightVnd: number; insuranceVnd: number; otherCifFeesVnd: number;
};
type SalesTermsPreset = { id: string; name: string; terms: SalesTerms; isPreferred?: boolean };

type AdditionalQuoteItem = { id: string; profileCode: string; productCategory: string; woodSpecies: string; structureType: string; coreMaterial: string; thermalProcess?: string; constructionVariant?: ProfileConstructionVariant; customDimensions: boolean; thicknessMm: string; widthMm: string; lengthMm: string; quantity: string; finishingOption: "UNFINISHED" | "FINISHED" | "FINISHED_WITH_ACCESSORIES"; subFramePackage: string; accessories?: Array<{ skuCode: string; quantity: number }>; lineDiscountPercent: string; notes?: string; internalNotes?: string; collapsed?: boolean };
type AdditionalQuoteItemDraft = Omit<AdditionalQuoteItem, "finishingOption"> & {
  finishingOption: AdditionalQuoteItem["finishingOption"] | "";
};

function additionalItemPricingInput(item: AdditionalQuoteItem) {
  return {
    profileCode: item.profileCode, productCategory: item.productCategory, woodSpecies: item.woodSpecies,
    structureType: item.structureType, coreMaterial: item.coreMaterial, thermalProcess: item.thermalProcess,
    constructionVariant: item.constructionVariant, customDimensions: item.customDimensions,
    thicknessMm: item.thicknessMm, widthMm: item.widthMm, lengthMm: item.lengthMm,
    quantity: item.quantity, finishingOption: item.finishingOption, subFramePackage: item.subFramePackage,
    accessories: item.accessories, lineDiscountPercent: item.lineDiscountPercent,
  };
}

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
  isSelectable: boolean;
  sourceWorkbook: string;
  sourceWorksheet: string;
  sourceRow: number;
  sourceRecordCode: string | null;
  catalogProductCode?: string | null;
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
  items: Array<{ id: string; productCode?: string; profileCode?: string; productFamily: string; productCategory?: string;
    productSpec: string; finishingOption: "UNFINISHED" | "FINISHED" | "FINISHED_WITH_ACCESSORIES"; woodSpecies?: string;
    structureType?: string; coreMaterial?: string; customDimensions?: { thicknessMm: number; widthMm: number; lengthMm: number };
    thicknessMm?: number; widthMm?: number; lengthMm?: number; subFramePackage?: string; quantity: number; quantityUnit: string;
    baseUnitPrice: number; quotedUnitPrice: number; subtotalAmountVnd: number;
    accessoryItems?: Array<{ skuCode: string; itemName?: string; unit?: string; quantity: number }>; notes?: string;
    customerNotes?: string; internalNotes?: string; lineDiscountPercent?: number }>;
};

function revisionStatusLabel(status: string) {
  return approvalStatusLabel(status);
}

type ProfileDimensionGroup = { key: string; profiles: ProductProfileOption[] };

const salesSelectableWorkbooks = new Set<string>(TDSW_SALES_SELECTABLE_WORKBOOKS);
const VTP_OPTIONS = [
  ["VTP1", "Khung xương Thông H3 23 × 42 mm · pát/vít mạ kẽm"],
  ["VTP2", "Khung xương Thông H3 23 × 42 mm · pát/vít Inox 304"],
  ["VTP3", "Khung xương Thông H3 30 × 30 mm · pát/vít mạ kẽm"],
  ["VTP4", "Khung xương Thông H3 30 × 30 mm · pát/vít Inox 304"],
  ["VTP5", "Trần thả ±500 mm · xương Thông H3 30 × 30 mm · pát/vít mạ kẽm"],
  ["VTP6", "Trần thả ±500 mm · xương Thông H3 30 × 30 mm · pát/vít Inox 304"],
] as const;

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
  return "Tài liệu chưa ghi rõ S/D";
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

const NO_SEPARATE_CORE_PREFIX = "Không tách cốt trong dòng BOM nguồn";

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
  initialItem: AdditionalQuoteItem | null;
  onSave: (item: AdditionalQuoteItem) => void;
  onClose: () => void;
};

function ItemDetailModal({ itemNumber, profiles, initialItem, onSave, onClose }: ItemDetailModalProps) {
  const categoryOptions = [...new Set(profiles.map((profile) => profile.productCategory))];
  const [draft, setDraft] = useState<AdditionalQuoteItemDraft>(() => initialItem ?? {
    id: `item-${Date.now()}`, profileCode: "", productCategory: uniqueOptionDefault(categoryOptions, ""), woodSpecies: "", structureType: "", coreMaterial: "",
    customDimensions: false, thicknessMm: "", widthMm: "", lengthMm: "", quantity: "1",
    finishingOption: "", subFramePackage: "NONE", lineDiscountPercent: "0", notes: "", internalNotes: "",
  });
  useEscapeKey(onClose);

  const categoryProfiles = profiles.filter((profile) => profile.productCategory === draft.productCategory);
  const selectedProfile = profiles.find((profile) => profile.profileCode === draft.profileCode);
  const quantityProfile = selectedProfile ?? categoryProfiles[0];
  const quantityPresentation = salesQuantityInputPresentation(quantityProfile);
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

  function useProfile(profile: ProductProfileOption, finishingOption?: AdditionalQuoteItem["finishingOption"]) {
    setDraft((item) => ({
      ...item,
      profileCode: profile.profileCode,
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
      ...(finishingOption ? { finishingOption }
        : profile.finishType === "NONE" ? { finishingOption: "UNFINISHED" as const }
          : profile.finishType === "FINISHED" ? { finishingOption: "FINISHED" as const } : {}),
    }));
  }

  function changeFinishing(option: AdditionalQuoteItem["finishingOption"]) {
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
      subFramePackage: option === "FINISHED_WITH_ACCESSORIES" ? item.subFramePackage : "NONE" }));
  }

  function changeCategory(category: string) {
    const nextProfiles = profiles.filter((profile) => profile.productCategory === category);
    if (!nextProfiles.length) return;
    setDraft((item) => ({ ...item, profileCode: "", productCategory: category, woodSpecies: "", structureType: "", coreMaterial: "", thermalProcess: "",
      thicknessMm: "", widthMm: "", lengthMm: "", customDimensions: false,
      constructionVariant: undefined,
      finishingOption: "", subFramePackage: "NONE" }));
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

  function save() {
    const finishingOption = draft.finishingOption;
    if (!draft.profileCode || !finishingOption || !isValidSalesQuantity(Number(draft.quantity), selectedProfile)) return;
    if (draft.finishingOption === "FINISHED_WITH_ACCESSORIES" && draft.subFramePackage === "NONE") return;
    if (draft.customDimensions && [draft.thicknessMm, draft.widthMm, draft.lengthMm].some((value) => !Number.isFinite(Number(value)) || Number(value) <= 0)) return;
    onSave({ ...draft, notes: draft.notes?.trim() ?? "", internalNotes: draft.internalNotes?.trim() ?? "", finishingOption });
  }

  const finishingOptions = [
    ["UNFINISHED", "Ván mộc", "Không tính chi phí sơn"],
    ["FINISHED", "Sơn hoàn thiện", "Theo giá cơ sở đã cấu hình"],
    ["FINISHED_WITH_ACCESSORIES", "Sơn + vật tư phụ", "Kèm gói thi công"],
  ] as const;

  return <div className="sales-form fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/40 p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="item-detail-title" className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="app-modal-header">
        <button type="button" onClick={onClose} aria-label="Đóng" title="Đóng" className="rounded-lg border p-2"><ActionIcon name="close"/></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium sm:col-span-2">Dòng sản phẩm<RequiredMark/><select value={draft.productCategory} onChange={(event) => changeCategory(event.target.value)} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${draft.productCategory ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn dòng sản phẩm</option>{categoryOptions.map((category) => <option key={category} value={category}>{salesDisplayCategory(category)}</option>)}</select></label>
          {woodOptions.length > 1 && <label className="text-sm font-medium">Gỗ mặt<RequiredMark/><select value={selectedWoodChoice} onChange={(event) => clearDimensionChoice({ woodSpecies: event.target.value, structureType: "", coreMaterial: "", thermalProcess: "", constructionVariant: undefined, thicknessMm: "", widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${selectedWoodChoice ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn gỗ mặt</option>{woodOptions.filter((wood) => wood.value !== "__UNSPECIFIED__").map((wood) => <option key={wood.value} value={wood.value}>{wood.label}</option>)}</select>          {unknownWoodProfile && <FieldHint text={unspecifiedWoodNote(unknownWoodProfile) ?? "Cần xác nhận loài gỗ với Kỹ thuật."} />}</label>}
          {structureOptions.length > 1 && <label className="text-sm font-medium">Kết cấu<RequiredMark/><select value={effectiveStructure} onChange={(event) => clearDimensionChoice({ structureType: event.target.value, coreMaterial: "", thermalProcess: "", constructionVariant: undefined, thicknessMm: "", widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${effectiveStructure ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn kết cấu</option>{structureOptions.map((structure) => <option key={structure} value={structure}>{structureChoiceLabel(structure)}</option>)}</select></label>}
          {hasSelectableCore && coreOptions.length > 1 && <label className="text-sm font-medium">Lớp nền / cốt<RequiredMark/><select value={selectedCoreMaterial} onChange={(event) => clearDimensionChoice({ coreMaterial: event.target.value, thermalProcess: "", constructionVariant: undefined, thicknessMm: "", widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${selectedCoreMaterial ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn lớp nền</option>{coreOptions.map((core) => <option key={core} value={core}>{coreMaterialLabel(core)}</option>)}</select></label>}
          {constructionOptions.length > 1 && <label className="text-sm font-medium">Kiểu ghép<RequiredMark/><select value={selectedConstruction} onChange={(event) => clearDimensionChoice({ constructionVariant: event.target.value as ProfileConstructionVariant, thermalProcess: "", thicknessMm: "", widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${selectedConstruction ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn kiểu ghép</option>{constructionOptions.map((variant) => <option key={variant} value={variant}>{profileConstructionVariantLabel(variant)}</option>)}</select></label>}
          {thermalOptions.length > 1 && <label className="text-sm font-medium">Xử lý Thermo<RequiredMark/><FieldHint text="Nếu khách không nêu rõ S/D, xác nhận lựa chọn với Kỹ thuật."/><select value={effectiveThermalProcess} onChange={(event) => clearDimensionChoice({ thermalProcess: event.target.value, thicknessMm: "", widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${effectiveThermalProcess ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn kiểu Thermo</option>{thermalOptions.map((process) => <option key={process} value={process}>{profileThermalLabel(process)}</option>)}</select></label>}
          <div className="sm:col-span-2">
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={!draft.customDimensions} onClick={() => setDraft((item) => ({ ...item, customDimensions: false, ...(selectedProfile ? { thicknessMm: String(selectedProfile.thicknessMm ?? ""), widthMm: String(selectedProfile.widthMm ?? ""), lengthMm: String(selectedProfile.lengthMm ?? "") } : {}) }))} className={`rounded-lg border px-3 py-2 text-sm ${!draft.customDimensions ? "border-orange-300 bg-orange-50 text-orange-800" : "border-slate-200"}`}>Quy cách tiêu chuẩn</button>
              <button type="button" aria-pressed={draft.customDimensions} onClick={() => setDraft((item) => ({ ...item, customDimensions: true }))} className={`rounded-lg border px-3 py-2 text-sm ${draft.customDimensions ? "border-orange-300 bg-orange-50 text-orange-800" : "border-slate-200"}`}>Tùy chỉnh kích thước</button>
            </div>
            {draft.customDimensions ? <fieldset className="mt-3 grid grid-cols-3 gap-3"><legend className="text-sm font-semibold">Dày × Rộng × Dài (mm) · bước 0,1 mm<RequiredMark/></legend>{([["thicknessMm", "Độ dày"], ["widthMm", "Bản rộng"], ["lengthMm", "Chiều dài"]] as const).map(([key, label]) => <label key={key} className="text-sm">{label}<RequiredMark/><input type="number" min="0.1" step="0.1" value={draft[key]} onChange={(event) => setDraft((item) => ({ ...item, [key]: event.target.value }))} className="mt-1 w-full rounded-lg border px-3 py-2.5"/></label>)}</fieldset>
              : <div className="mt-3 space-y-3"><div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-sm font-medium">Độ dày (mm)<RequiredMark/><select value={selectedProfile?.thicknessMm ?? effectiveThickness ?? ""} onChange={(event) => clearDimensionChoice({ thicknessMm: event.target.value, widthMm: "", lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${selectedProfile?.thicknessMm ?? effectiveThickness ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn độ dày</option>{thicknessOptions.map((value) => <option key={value} value={value}>{formatDimensionMm(value)}</option>)}</select></label>
                <label className="block text-sm font-medium">Bản rộng (mm)<RequiredMark/><select value={selectedProfile?.widthMm ?? effectiveWidth ?? ""} onChange={(event) => clearDimensionChoice({ widthMm: event.target.value, lengthMm: "" })} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${selectedProfile?.widthMm ?? effectiveWidth ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn bản rộng</option>{widthOptions.map((value) => <option key={value} value={value}>{formatDimensionMm(value)}</option>)}</select></label>
                <label className="block text-sm font-medium">Chiều dài (mm)<RequiredMark/><select value={selectedProfile ? (selectedProfile.lengthMm === null ? "__PER_UNIT__" : String(selectedProfile.lengthMm)) : effectiveLengthOption} onChange={(event) => selectLength(event.target.value)} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${effectiveLengthOption ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn chiều dài</option>{lengthOptions.map((value) => <option key={value ?? "PER_UNIT"} value={value ?? "__PER_UNIT__"}>{value === null ? `Theo ${selectedProfile?.unit ?? "đơn vị sản phẩm"}` : formatDimensionMm(value)}</option>)}</select></label>
              </div>
                {draft.finishingOption && selectedDimensionGroup && matchingFinishProfiles(selectedDimensionGroup.profiles, draft.finishingOption).length > 1 && <label className="block text-sm font-medium">Phương án khác cùng quy cách<FieldHint text="Chỉ đổi phương án khi khách yêu cầu đúng cấu tạo hoặc mã hàng."/><select value={selectedProfile?.profileCode ?? ""} onChange={(event) => { const profile = matchingFinishProfiles(selectedDimensionGroup.profiles, draft.finishingOption).find((candidate) => candidate.profileCode === event.target.value); if (profile) useProfile(profile, draft.finishingOption || undefined); }} className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 text-slate-900">{matchingFinishProfiles(selectedDimensionGroup.profiles, draft.finishingOption).map((profile, _, variants) => <option key={profile.profileCode} value={profile.profileCode}>{profileVariantLabel(profile, variants)}</option>)}</select></label>}
              </div>}
            <p role="note" className="mt-3 text-xs text-slate-500">Chọn đúng kích thước khách yêu cầu.<FieldHint text="Tên sản phẩm và kích thước khách yêu cầu khác nhau, xác nhận khi tính giá." /></p>
          </div>
          <fieldset className="sm:col-span-2"><legend className="text-sm font-semibold">Hoàn thiện<RequiredMark/></legend><div className="mt-2 grid gap-2 sm:grid-cols-3">{finishingOptions.map(([value, label, hint]) => { const available = matchingFinishProfiles(dimensionFinishScope, value).length > 0; return <label key={value} className={`rounded-lg border p-3 text-sm ${available ? "cursor-pointer" : "cursor-not-allowed opacity-50"} ${draft.finishingOption === value ? "border-orange-300 bg-orange-50" : "border-slate-200"}`}><input type="radio" name={`modal-finish-${draft.id}`} checked={draft.finishingOption === value} disabled={!available} onChange={() => changeFinishing(value)} className="mr-2"/><span className="font-medium">{label}</span><span className="mt-1 block text-xs text-slate-500">{hint}</span></label>; })}</div>
            {draft.finishingOption === "FINISHED_WITH_ACCESSORIES" && <label className="mt-3 block text-sm font-medium">Gói vật tư thi công<RequiredMark/><select value={draft.subFramePackage === "NONE" ? "" : draft.subFramePackage} onChange={(event) => setDraft((item) => ({ ...item, subFramePackage: event.target.value || "NONE" }))} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${draft.subFramePackage === "NONE" ? "text-slate-400" : "text-slate-900"}`}><option value="" disabled hidden>Chọn gói vật tư</option>{VTP_OPTIONS.map(([code, label]) => <option key={code} value={code}>{code} · {label}</option>)}</select></label>}
            {draft.finishingOption === "FINISHED_WITH_ACCESSORIES" && draft.subFramePackage === "NONE" && <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">Chọn một gói VTP để tiếp tục.</p>}
          </fieldset>
          <label className="text-sm font-medium">{quantityPresentation.label}<RequiredMark/><input type="number" min={quantityPresentation.min} step={quantityPresentation.step} value={draft.quantity} onChange={(event) => setDraft((item) => ({ ...item, quantity: event.target.value }))} className="mt-1.5 w-full rounded-lg border px-3 py-2.5"/>{quantityPresentation.hint && <span className="mt-1 block text-xs font-normal text-slate-500">{quantityPresentation.hint}</span>}</label>
          <label className="text-sm font-medium">Chiết khấu dòng (%)<input type="number" min="0" max="99" step="0.1" value={draft.lineDiscountPercent} onChange={(event) => setDraft((item) => ({ ...item, lineDiscountPercent: event.target.value }))} className="mt-1.5 w-full rounded-lg border px-3 py-2.5"/></label>
          <label className="sm:col-span-2 text-sm font-medium">Ghi chú cho khách · Hạng mục #{itemNumber}
            <textarea maxLength={500} rows={3} value={draft.notes ?? ""} onChange={(event) => setDraft((item) => ({ ...item, notes: event.target.value }))} placeholder="Ghi chú riêng về quy cách hoặc yêu cầu của hạng mục" className="mt-1.5 w-full resize-y rounded-lg border px-3 py-2.5" />
          </label>
          <label className="sm:col-span-2 text-sm font-medium">Ghi chú nội bộ · Hạng mục #{itemNumber}
            <textarea maxLength={1000} rows={3} value={draft.internalNotes ?? ""} onChange={(event) => setDraft((item) => ({ ...item, internalNotes: event.target.value }))} placeholder="Chỉ dùng trong nội bộ, không xuất ra báo giá gửi khách" className="mt-1.5 w-full resize-y rounded-lg border px-3 py-2.5" />
          </label>
        </div>
      </div>
      <footer className="app-modal-footer"><button type="button" onClick={onClose} className="tdh-secondary-button">Hủy</button><button type="button" onClick={save} disabled={!draft.profileCode || !draft.finishingOption || !isValidSalesQuantity(Number(draft.quantity), selectedProfile) || (draft.finishingOption === "FINISHED_WITH_ACCESSORIES" && draft.subFramePackage === "NONE") || (draft.customDimensions && [draft.thicknessMm, draft.widthMm, draft.lengthMm].some((value) => Number(value) <= 0))} className="tdh-primary-button"><ActionIcon name="save"/>Lưu hạng mục</button></footer>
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
  const [thicknessMm, setThicknessMm] = useState("");
  const [widthMm, setWidthMm] = useState("");
  const [lengthMm, setLengthMm] = useState("");
  const [lengthSelectionIsPerUnit, setLengthSelectionIsPerUnit] = useState(false);
  const [woodFaceType, setWoodFaceType] = useState("");
  const [finishType, setFinishType] = useState("");
  const [areaSqm, setAreaSqm] = useState("");
  const [salesMultiplier, setSalesMultiplier] = useState("0");
  const [orderDiscountPercent, setOrderDiscountPercent] = useState("0");
  const [discountReason, setDiscountReason] = useState("");
  const [woodFaceCode, setWoodFaceCode] = useState("");
  const [subFramePackage, setSubFramePackage] = useState("NONE");
  const [catalogProfiles, setCatalogProfiles] = useState<ProductProfileOption[]>([]);
  const [catalogProfilesLoading, setCatalogProfilesLoading] = useState(false);
  const [catalogProfilesError, setCatalogProfilesError] = useState("");
  const [additionalItems, setAdditionalItems] = useState<AdditionalQuoteItem[]>([]);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingAdditionalItemId, setEditingAdditionalItemId] = useState<string | null>(null);
  const [firstFinishingOption, setFirstFinishingOption] = useState<AdditionalQuoteItem["finishingOption"] | "">("");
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
  const productProfiles = salesSelectableProfiles.filter((profile) => profile.productCategory === productCategory
    && profile.isConfigured
    && (salesSelectableWorkbooks.has(profile.sourceWorkbook) || revisionProfileCodes.has(profile.profileCode))
    && (productFamily === "OUTDOOR_DECKING_PINE" ? profileWoodOption(profile).includes("PINE")
      : productFamily === "OUTDOOR_DECKING_ASH" ? profileWoodOption(profile) === "ASH"
        : true));
  const useMasterOverrides = false;
  const [solidThicknessM, setSolidThicknessM] = useState("0.012");
  const [apiToken, setApiToken] = useState("");
  const [role, setRole] = useState("");
  const [result, setResult] = useState<QuoteResult | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerNotes, setCustomerNotes] = useState("");
  const [customerNotesExpanded, setCustomerNotesExpanded] = useState(false);
  const [primaryItemNotes, setPrimaryItemNotes] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [primaryItemInternalNotes, setPrimaryItemInternalNotes] = useState("");
  const [salesTerms, setSalesTerms] = useState<SalesTerms | null>(null);
  const [systemDefaultSalesTerms, setSystemDefaultSalesTerms] = useState<SalesTerms | null>(null);
  const [personalTermsPresets, setPersonalTermsPresets] = useState<SalesTermsPreset[]>([]);
  const [salesTermsPresetId, setSalesTermsPresetId] = useState("SYSTEM_DEFAULT");
  const [newTermsPresetName, setNewTermsPresetName] = useState("");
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

  async function saveSalesTermsPreset() {
    const name = newTermsPresetName.trim();
    if (!name || !salesTerms) return;
    const response = await fetch("/api/v1/quotations/terms-presets", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiToken}`, "x-idempotency-key": createIdempotencyKey() },
      body: JSON.stringify({ name, terms: { ...salesTerms, paymentTermsEnabled: true } }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Không lưu được mẫu điều khoản");
    const saved = payload.preset as SalesTermsPreset;
    salesTermsPresetSelectionTouched.current = true;
    setPersonalTermsPresets((previous) => [saved, ...previous.filter((preset) => preset.id !== saved.id)]
      .map((preset) => ({ ...preset, isPreferred: saved.isPreferred ? preset.id === saved.id : preset.isPreferred })));
    setSalesTermsPresetId(saved.id);
    setNewTermsPresetName("");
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

  function changeProductCategory(family: string) {
    const category = family.startsWith("OUTDOOR_DECKING_") ? "OUTDOOR_DECKING" : family;
    setProductFamily(family);
    setProductCategory(category);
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
    setWoodFaceCode("");
    setResult(null);
    setSavedRfq(null);
    setCalculatedSignature("");
  }

  useEffect(() => {
    setApiToken(sessionStorage.getItem("tdh_access_token") ?? "");
    try {
      const currentRole = JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}").role ?? "";
      setRole(currentRole);
      setSection(currentRole === "SALES_MANAGER" ? "overview" : "create");
    } catch { setRole(""); setSection("create"); }
  }, []);

  useEffect(() => {
    const handleSectionChange = (event: Event) => {
      const next = (event as CustomEvent<SalesSection>).detail;
      if (next === "create" && role === "SALES_MANAGER" && editingRfqId === null) {
        setSection("overview");
        return;
      }
      if (next === "overview" || next === "create" || next === "rfqs") setSection(next);
    };
    window.addEventListener(SALES_SECTION_EVENT, handleSectionChange);
    return () => window.removeEventListener(SALES_SECTION_EVENT, handleSectionChange);
  }, [editingRfqId, role]);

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
        setCatalogProfiles((payload.profiles ?? []).filter((profile) => profile.isConfigured));
      }).catch((cause) => {
        setCatalogProfiles([]);
        setCatalogProfilesError(friendlyErrorMessage(cause, "Không tải được danh mục sản phẩm."));
      }).finally(() => {
        setCatalogProfilesLoading(false);
      });
  }, [apiToken, role]);

  const isMultiItem = additionalItems.length > 0;
  const buildMultiItems = () => {
    const rows: Array<Record<string, unknown> & { id: string; quantity: number; multiplier: number; finishingOption: string; accessories?: Array<{ skuCode: string; quantity: number }> }> = [];
    const primaryDiscount = Number(salesMultiplier);
    const rootProfile = selectedProfileCode || (inputMode === "CUSTOM"
      ? salesSelectableProfiles.find((profile) => profile.productCategory === productCategory
        && profileWoodOption(profile) === effectiveCustomWoodFaceType && profileStructureOption(profile) === effectiveCustomStructure
        && profileThermalProcess(profile) === effectiveCustomThermalProcess
        && (customCoreMaterials.length <= 1
          ? profile.coreMaterial === effectiveCustomCoreMaterial
          : Boolean(effectiveCustomCoreMaterial) && profile.coreMaterial === effectiveCustomCoreMaterial))?.profileCode ?? ""
      : "");
    const rootProfileRow = catalogProfiles.find((profile) => profile.profileCode === rootProfile);
    const rootCustom = inputMode === "CUSTOM";
    const previousPrimary = revisionInfo?.items[0];
    const primaryAccessories = previousPrimary?.profileCode === rootProfile
      ? previousPrimary.accessoryItems?.filter((accessory) => accessory.skuCode !== subFramePackage).map(({ skuCode, quantity }) => ({ skuCode, quantity }))
      : undefined;
    if (!rootProfile) throw new Error("Sản phẩm chưa được cấu hình giá sản xuất.");
    if (!isValidSalesQuantity(Number(areaSqm), rootProfileRow)) {
      throw new Error("Với GLT dài 1 m, vui lòng nhập số lượng nguyên theo mét.");
    }
    rows.push({ id: "item-1", profileCode: rootProfile, productCategory,
      woodSpecies: rootCustom ? effectiveCustomWoodFaceType : woodFaceType,
      structureType: rootCustom ? effectiveCustomStructure : specType,
      coreMaterial: rootCustom ? effectiveCustomCoreMaterial : selectorCoreMaterial,
      productCode: rootProfileRow?.catalogProductCode ?? undefined,
      ...(rootCustom ? { customDimensions: { thicknessMm: Number(thicknessMm), widthMm: Number(widthMm), lengthMm: Number(lengthMm) } } : {}),
      quantity: Number(areaSqm), multiplier: 1 - primaryDiscount / 100, lineDiscountPercent: primaryDiscount,
      finishingOption: firstFinishingOption, subFramePackage, customerNotes: primaryItemNotes.trim(),
      internalNotes: primaryItemInternalNotes.trim(),
      ...(primaryAccessories?.length ? { accessories: primaryAccessories } : {}),
      ...(firstFinishingOption === "FINISHED_WITH_ACCESSORIES" && subFramePackage !== "NONE" && !primaryAccessories?.length ? { accessories: [] } : {}) });
    for (const item of additionalItems) {
      const fallback = salesSelectableProfiles.find((profile) => profile.productCategory === item.productCategory && profileWoodOption(profile) === item.woodSpecies && profileStructureOption(profile) === item.structureType);
      const itemProfile = catalogProfiles.find((profile) => profile.profileCode === item.profileCode) ?? fallback;
      if (!isValidSalesQuantity(Number(item.quantity), itemProfile)) {
        throw new Error("Với GLT dài 1 m, vui lòng nhập số lượng nguyên theo mét.");
      }
      rows.push({ id: item.id, profileCode: item.profileCode || fallback?.profileCode || "", productCategory: item.productCategory, woodSpecies: item.woodSpecies, structureType: item.structureType, coreMaterial: item.coreMaterial,
        productCode: itemProfile?.catalogProductCode ?? undefined,
        ...(item.customDimensions ? { customDimensions: { thicknessMm: Number(item.thicknessMm), widthMm: Number(item.widthMm), lengthMm: Number(item.lengthMm) } } : {}),
        quantity: Number(item.quantity), multiplier: 1 - Number(item.lineDiscountPercent) / 100,
        lineDiscountPercent: Number(item.lineDiscountPercent), finishingOption: item.finishingOption, subFramePackage: item.subFramePackage,
        customerNotes: item.notes?.trim() ?? "", internalNotes: item.internalNotes?.trim() ?? "",
        ...(item.accessories?.length ? { accessories: item.accessories.filter((accessory) => accessory.skuCode !== item.subFramePackage) } : {}),
        ...(item.finishingOption === "FINISHED_WITH_ACCESSORIES" && item.subFramePackage !== "NONE" && !item.accessories?.length ? { accessories: [] } : {}) });
    }
    if (rows.some((item) => (!item.profileCode && !item.customDimensions) || !Number.isFinite(item.quantity) || item.quantity <= 0
      || !Number.isFinite(item.multiplier) || item.multiplier <= 0 || !Number.isFinite(Number(item.lineDiscountPercent))
      || Number(item.lineDiscountPercent) < 0 || Number(item.lineDiscountPercent) > 99)) {
      throw new Error("Hoàn tất sản phẩm, số lượng và chiết khấu dòng từ 0% đến 99%.");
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
      const payload = await response.json() as { customers?: string[] };
      setCustomerSuggestions(payload.customers ?? []);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [apiToken, role]);

  useEffect(() => {
    if (!apiToken || !["SALES_STAFF", "SALES_MANAGER"].includes(role)) return;
    const controller = new AbortController();
    void fetch("/api/v1/quotations/terms-presets", { headers: { Authorization: `Bearer ${apiToken}` }, signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? "Không tải được mẫu điều khoản");
        const systemDefault = payload.systemDefault as SalesTermsPreset;
        const personalPresets = Array.isArray(payload.personalPresets) ? payload.personalPresets as SalesTermsPreset[] : [];
        const preferredPreset = personalPresets.find((preset) => preset.id === payload.preferredPresetId)
          ?? personalPresets.find((preset) => preset.isPreferred);
        setSystemDefaultSalesTerms(systemDefault.terms);
        setPersonalTermsPresets(personalPresets);
        if (!salesTermsPresetSelectionTouched.current) {
          setSalesTerms(preferredPreset?.terms ?? systemDefault.terms);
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
      const payload = await response.json() as { exchangeRateUsd?: number; error?: string };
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
      } else if (detail.action === "APPROVAL" && role === "SALES_MANAGER") {
        selectSalesSection("overview");
        setApprovalDetailId(detail.rfqId);
      } else {
        selectSalesSection("rfqs");
        if (role === "SALES_MANAGER") setApprovalDetailId(detail.rfqId);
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
  const currentInputSignature = () => JSON.stringify([inputMode, specType, productCategory, thicknessMm, widthMm, lengthMm, lengthSelectionIsPerUnit, woodFaceCode, woodFaceType, selectorCoreMaterial, selectorConstructionVariant, selectorThermalProcess, finishType, areaSqm, subFramePackage, solidThicknessM, selectedProfileCode, useMasterOverrides, additionalItems.map(additionalItemPricingInput), firstFinishingOption, internalNotes, primaryItemInternalNotes, primaryItemNotes, orderDiscountPercent, discountReason]);
  const currentSignature = () => JSON.stringify([currentInputSignature(), salesMultiplier]);
  const changedSalesTermsCount = systemDefaultSalesTerms && salesTerms
    ? Number(systemDefaultSalesTerms.deposit1Percent !== salesTerms.deposit1Percent
      || systemDefaultSalesTerms.paymentTermsEnabled !== salesTerms.paymentTermsEnabled)
    : 0;
  const paymentApprovalRequired = Boolean(salesTerms?.paymentTermsEnabled && (salesTerms.deposit1Percent ?? 50) < 40);
  const effectiveApprovalLevelPreview = paymentApprovalRequired && result?.approvalLevelPreview === "AUTO_APPROVED"
    ? "SALES_MANAGER" : result?.approvalLevelPreview;
  const effectiveApprovalReasonPreview = paymentApprovalRequired
    ? "Tạm ứng dưới 40% cần Sales Manager phê duyệt; lý do đã nhập sẽ được đính kèm."
    : result?.approvalReasonPreview;
  const selectedProfile = productProfiles.find((profile) => profile.profileCode === selectedProfileCode) ?? null;
  const primaryQuantityProfile = selectedProfile ?? productProfiles.find((profile) => profile.productCategory === productCategory) ?? null;
  const primaryQuantityPresentation = salesQuantityInputPresentation(primaryQuantityProfile);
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
  const customProfilesForConfiguration = customCoreProfiles.filter((profile) => profile.isConfigured
    && (customCoreMaterials.length <= 1 ? profile.coreMaterial === effectiveCustomCoreMaterial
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
  const canCalculatePrimary = inputMode === "STANDARD"
    ? Boolean(selectedProfile?.isConfigured)
    : Boolean(effectiveCustomWoodFaceType && effectiveCustomStructure && effectiveCustomCoreMaterial
      && effectiveCustomThermalProcess && [thicknessMm, widthMm, lengthMm].every((value) => Number.isFinite(Number(value)) && Number(value) > 0)
      && customCoreProfiles.some((profile) => profile.isConfigured
        && profile.coreMaterial === effectiveCustomCoreMaterial
        && profileThermalProcess(profile) === effectiveCustomThermalProcess));
  const resultSubtotalVnd = result?.subtotalVnd ?? result?.items?.reduce((total, item) => total + item.subtotalAmountVnd, 0) ?? (result?.proposedPriceVnd ?? 0) * Number(areaSqm);
  const deliveryFeesVnd = [freightVnd, insuranceVnd, otherCifFeesVnd].reduce((sum, value) => {
    const amount = Number(value);
    return sum + (Number.isFinite(amount) && amount > 0 ? amount : 0);
  }, 0);
  const resultVatVnd = roundVND((resultSubtotalVnd + deliveryFeesVnd) * vatRate);
  const resultGrandTotalVnd = roundVND(resultSubtotalVnd + deliveryFeesVnd + resultVatVnd);
  const presentationExchangeRate = quotationCurrency === "VND" ? 1
    : quotationCurrency === "USD" ? usdExchangeRate : Number(exchangeRateVndPerUnit);
  const formatPresentationMoney = (amountVnd: number) => presentationExchangeRate && presentationExchangeRate > 0
    ? new Intl.NumberFormat(quotationCurrency === "VND" ? "vi-VN" : "en-US", {
      style: "currency", currency: quotationCurrency, maximumFractionDigits: quotationCurrency === "VND" ? 0 : 2,
    }).format(roundVND(amountVnd) / presentationExchangeRate)
    : "—";

  useEffect(() => {
    if (inputMode !== "CUSTOM" || finishType === uniqueAvailableFinish) return;
    setFinishType(uniqueAvailableFinish);
  }, [inputMode, finishType, uniqueAvailableFinish]);

  function chooseCompatibleProfile(profiles: ProductProfileOption[], finishOption = firstFinishingOption) {
    const matchingFinish = matchingFinishProfiles(profiles, finishOption);
    const profile = matchingFinish.find((item) => item.isConfigured && hasStandardDimensions(item))
      ?? matchingFinish.find((item) => item.isConfigured);
    if (!profile) { setSelectedProfileCode(""); return; }
    setSelectedProfileCode(profile.profileCode);
    applyProfileCascade(profile);
    if (!profile.isConfigured) setResult({ success: true, isCalculated: false, status: "UNCONFIGURED", message: "Cấu hình chưa có đủ định mức hoặc đơn giá." });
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

  function changePrimaryFinishing(option: AdditionalQuoteItem["finishingOption"]) {
    if (!selectedProfile) {
      setFirstFinishingOption(option);
      if (option !== "FINISHED_WITH_ACCESSORIES") setSubFramePackage("NONE");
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
    if (option !== "FINISHED_WITH_ACCESSORIES") setSubFramePackage("NONE");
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
    if (!firstFinishingOption) {
      setError("Chọn mức độ hoàn thiện trước khi tính giá.");
      return;
    }
    if (!canCalculatePrimary) {
      setError(inputMode === "STANDARD"
        ? "Chọn loại gỗ, cấu tạo, xử lý nhiệt (nếu có) và quy cách có giá trước khi tính giá."
        : "Chọn loại gỗ, cấu tạo, cốt và nhập đủ kích thước trước khi tính giá.");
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
        items: buildMultiItems(), salesMultiplier: 1, orderDiscountPercent: Number(orderDiscountPercent), vatRate, useMasterOverrides,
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
        quoteResult.salesMultiplier = 1 - Number(salesMultiplier) / 100;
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
    const discountPercent = Number(salesMultiplier);
    const orderDiscount = Number(orderDiscountPercent);
    if (!result?.isCalculated || !calculatedSignature || calculatedSignature === currentSignature() || !apiToken
      || !Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 99
      || !Number.isFinite(orderDiscount) || orderDiscount < 0 || orderDiscount > 99) return;
    const signature = currentSignature();
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        setBusy(true);
        try {
          const body = { items: buildMultiItems(), salesMultiplier: 1, orderDiscountPercent: orderDiscount, vatRate, useMasterOverrides };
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
  }, [salesMultiplier, orderDiscountPercent, areaSqm, thicknessMm, widthMm, lengthMm, specType, productCategory, woodFaceType, woodFaceCode, finishType, subFramePackage, solidThicknessM, selectedProfileCode, useMasterOverrides, additionalItems, firstFinishingOption]);

  async function saveQuotation() {
    if (busy) return;
    if (role === "SALES_MANAGER" && editingRfqId === null) {
      setError("Giám đốc Điều hành và Kinh doanh không có quyền tạo báo giá mới.");
      return;
    }
    if (!result?.isCalculated || calculatedSignature !== currentSignature()) {
      setError("Hãy tính lại báo giá sau thay đổi gần nhất trước khi lưu.");
      return;
    }
    const lineDiscountPercent = Number(salesMultiplier);
    const orderDiscount = Number(orderDiscountPercent);
    if (!Number.isFinite(lineDiscountPercent) || lineDiscountPercent < 0 || lineDiscountPercent > 99
      || !Number.isFinite(orderDiscount) || orderDiscount < 0 || orderDiscount > 99) {
      setError("Chiết khấu từng dòng và toàn đơn phải nằm trong khoảng 0% đến 99%.");
      return;
    }
    if ((lineDiscountPercent > 0 || orderDiscount > 0
      || additionalItems.some((item) => Number(item.lineDiscountPercent) > 0)) && !discountReason.trim()) {
      setError("Vui lòng nhập lý do xin chiết khấu trước khi gửi duyệt.");
      return;
    }
    if (salesTerms?.paymentTermsEnabled && (salesTerms.deposit1Percent ?? 50) < 40 && !paymentTermsReason.trim()) {
      setError("Vui lòng nhập lý do thanh toán để Sales Manager phê duyệt khi tạm ứng dưới 40%.");
      return;
    }
    if (editingRfqId !== null && !revisionReason.trim()) {
      setError("Vui lòng nhập lý do cập nhật đơn hàng.");
      return;
    }
    const feeValues = [freightVnd, insuranceVnd, otherCifFeesVnd].map((value) => value.trim() ? Number(value) : 0);
    if (feeValues.some((value) => !Number.isFinite(value) || value < 0 || value > 1_000_000_000_000)) {
      setError("Phí vận chuyển, bảo hiểm và phí CIF khác phải là số VND không âm.");
      return;
    }
    const customRate = Number(exchangeRateVndPerUnit);
    if ((quotationCurrency === "AUD" || quotationCurrency === "CAD")
      && (!Number.isFinite(customRate) || customRate <= 0)) {
      setError(`Vui lòng nhập tỷ giá hợp lệ: 1 ${quotationCurrency} = bao nhiêu VND.`);
      return;
    }
    if (quotationCurrency === "USD" && usdExchangeRate === null) {
      setError(usdExchangeRateError || "Tỷ giá USD/VND chưa được Phòng Báo giá cấu hình.");
      return;
    }
    if (feeValues.some((value) => value > 0) && !incoterm.trim()) {
      setError("Vui lòng nhập điều kiện Incoterms khi có phí giao hàng quốc tế.");
      return;
    }
    const exportPresentation: QuotationExportPresentation = {
      currency: quotationCurrency,
      exchangeRateVndPerUnit: quotationCurrency === "AUD" || quotationCurrency === "CAD" ? customRate : null,
      incoterm: incoterm.trim(), destinationPort: destinationPort.trim(),
      freightVnd: feeValues[0], insuranceVnd: feeValues[1], otherCifFeesVnd: feeValues[2],
    };
    setBusy(true); setError("");
    try {
      const revisionId = editingRfqId;
      const requestKey = saveIdempotencyKey.current ?? (saveIdempotencyKey.current = createIdempotencyKey());
      const response = await fetch(revisionId ? `/api/v1/quotations/${revisionId}/revise` : "/api/v1/quotations/create", {
        method: "POST", headers: { "Content-Type": "application/json", "x-idempotency-key": requestKey, ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}) },
        body: JSON.stringify(editingRfqId === null ? {
          customerName, customerNotes, internalNotes, customerType, projectName, salesTerms, paymentTermsReason, salesTermsPresetId, quotationExportPresentation: exportPresentation, salesMultiplier: 1,
          orderDiscountPercent: orderDiscount, discountReason, items: buildMultiItems(), vatRate, useMasterOverrides,
        } : revisionInfo?.items.length ? {
          customerName, customerNotes, internalNotes, customerType, projectName, salesTerms, paymentTermsReason, salesTermsPresetId, quotationExportPresentation: exportPresentation, salesMultiplier: 1,
          orderDiscountPercent: orderDiscount, discountReason, items: buildMultiItems(),
          vatRate, useMasterOverrides, revisionReason,
        } : inputMode === "STANDARD" && selectedProfileCode && editingRfqId === null ? {
          customerName, customerNotes, internalNotes, salesTerms, paymentTermsReason, salesTermsPresetId, quotationExportPresentation: exportPresentation, customerType, projectName, productProfileCode: selectedProfileCode, quantity: Number(areaSqm), areaSqm: Number(areaSqm),
          salesMultiplier: 1 - lineDiscountPercent / 100, discountReason, vatRate, useMasterOverrides,
        } : inputMode === "CUSTOM" && editingRfqId === null ? {
          customerName, customerNotes, internalNotes, salesTerms, paymentTermsReason, salesTermsPresetId, quotationExportPresentation: exportPresentation, customerType, projectName, customSpec: true, productCategory, structureType: effectiveCustomStructure, woodSpecies: effectiveCustomWoodFaceType, coreMaterial: effectiveCustomCoreMaterial, finishType,
          thicknessMm: Number(thicknessMm), widthMm: Number(widthMm), lengthMm: Number(lengthMm),
          quantity: Number(areaSqm), areaSqm: Number(areaSqm), salesMultiplier: 1 - lineDiscountPercent / 100, discountReason, vatRate,
          subFramePackage, useMasterOverrides,
        } : { customerName, customerNotes, internalNotes, salesTerms, paymentTermsReason, salesTermsPresetId, quotationExportPresentation: exportPresentation, customerType, projectName, productCategory, specType, woodFaceType, woodFaceCode,
          structureType: specType, thicknessMm: Number(thicknessMm), widthMm: Number(widthMm), lengthMm: Number(lengthMm), subFramePackage, areaSqm: Number(areaSqm), salesMultiplier: 1 - lineDiscountPercent / 100, discountReason,
          solidThicknessM: specType === "SOLID" ? Number(solidThicknessM) : undefined, lookupFromCatalog: true, vatRate,
          ...(editingRfqId ? { revisionReason } : {}) }),
      });
      const payload = await response.json();
      if (response.ok) saveIdempotencyKey.current = null;
      if (payload.status === "UNCONFIGURED") { setResult(payload as QuoteResult); return; }
      if (!response.ok) throw new Error(payload.error ?? "Không lưu được báo giá");
      const saved = revisionId ? payload.quotation : payload;
      const savedPrimaryItem = Array.isArray(payload.items) ? payload.items[0] as { multiplier?: number; lineDiscountPercent?: number; quotedUnitPrice?: number; baseUnitPrice?: number; quantityUnit?: string } | undefined : undefined;
      if (typeof savedPrimaryItem?.lineDiscountPercent === "number" && Math.abs(savedPrimaryItem.lineDiscountPercent - lineDiscountPercent) > 0.0001) {
        throw new Error("Chiết khấu dòng được lưu không khớp dữ liệu đã gửi.");
      }
      if (!savedPrimaryItem && typeof saved?.salesMultiplier === "number" && Math.abs(saved.salesMultiplier - (1 - lineDiscountPercent / 100)) > 0.0001) {
        throw new Error("Chiết khấu dòng trả về không khớp dữ liệu đã gửi. Vui lòng kiểm tra lịch sử báo giá trước khi gửi lại.");
      }
      const savedRfqResult = (revisionId && Array.isArray(payload.items)
        ? { ...payload.quotation, items: payload.items, subtotalVnd: payload.subtotalVnd, vatRate: payload.vatRate,
          vatVnd: payload.vatVnd, grandTotalVnd: payload.grandTotalVnd, proposedTotalVnd: payload.proposedTotalVnd,
          baseTargetPriceVnd: payload.baseTargetPriceVnd, proposedPriceVnd: payload.proposedPriceVnd,
          ...(payload.items.length === 1 && savedPrimaryItem?.quantityUnit ? { quantityUnit: savedPrimaryItem.quantityUnit } : {}),
          approvalStatus: payload.approvalStatus, salesMultiplier: payload.salesMultiplier ?? 1 }
        : revisionId ? { ...payload.quotation, proposedPriceVnd: payload.proposedPriceVnd, approvalStatus: payload.approvalStatus }
        : payload.quotation && savedPrimaryItem
          ? { ...payload.quotation, ...payload, proposedPriceVnd: savedPrimaryItem.quotedUnitPrice, baseTargetPriceVnd: savedPrimaryItem.baseUnitPrice, salesMultiplier: 1 - lineDiscountPercent / 100 }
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
        : result.status === "CUSTOM_SPEC_PENDING"
          ? `Đã chuyển báo giá${savedCode} đến Phòng Kỹ thuật thẩm định.`
          : `Đã lưu báo giá${savedCode} và chuyển xử lý.`);
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không lưu được báo giá")); }
    finally { setBusy(false); }
  }

  async function saveManualReviewRequest() {
    if (role === "SALES_MANAGER") {
      setError("Giám đốc Điều hành và Kinh doanh không có quyền tạo báo giá mới.");
      return;
    }
    if (busy || savedRfq?.id || result?.status !== "UNCONFIGURED" || !customerName.trim()) return;
    if (salesTerms?.paymentTermsEnabled && (salesTerms.deposit1Percent ?? 50) < 40 && !paymentTermsReason.trim()) {
      setError("Vui lòng nhập lý do thanh toán để Sales Manager phê duyệt khi tạm ứng dưới 40%.");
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
          quantityUnit: profile?.unit ?? "m²" };
      });
      const response = await fetch("/api/v1/quotations/create", { method: "POST",
        headers: { "Content-Type": "application/json", "x-idempotency-key": saveIdempotencyKey.current ?? (saveIdempotencyKey.current = createIdempotencyKey()),
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}) },
        body: JSON.stringify({ manualReviewRequest: true, customerName, customerNotes, internalNotes, customerType, projectName, paymentTermsReason,
          quotationExportPresentation: {
            currency: quotationCurrency, exchangeRateVndPerUnit: quotationCurrency === "AUD" || quotationCurrency === "CAD" ? manualRate : null,
            incoterm: incoterm.trim(), destinationPort: destinationPort.trim(),
            freightVnd: Number(freightVnd) || 0, insuranceVnd: Number(insuranceVnd) || 0, otherCifFeesVnd: Number(otherCifFeesVnd) || 0,
          },
          salesMultiplier: 1, orderDiscountPercent: Number(orderDiscountPercent), discountReason, salesTerms, salesTermsPresetId, items: rows }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Không gửi được yêu cầu xử lý thủ công.");
      saveIdempotencyKey.current = null;
      setSavedRfq(payload as QuoteResult);
      window.dispatchEvent(new Event("tdh-rfq-updated"));
      notifyActionComplete(`Đã gửi ${payload.rfqCode ?? "yêu cầu"} tới Phòng Kỹ thuật; hệ thống chưa tạo giá.`);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không gửi được yêu cầu xử lý thủ công."));
    } finally { setBusy(false); }
  }

  async function startRevision(id: string) {
    selectSalesSection("create");
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/v1/quotations/${id}/revision-details`, { headers: { Authorization: `Bearer ${apiToken}` } });
      const payload = await response.json();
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
        setFreightVnd(presentation.freightVnd ? String(presentation.freightVnd) : "");
        setInsuranceVnd(presentation.insuranceVnd ? String(presentation.insuranceVnd) : "");
        setOtherCifFeesVnd(presentation.otherCifFeesVnd ? String(presentation.otherCifFeesVnd) : "");
        setDeliveryDetailsExpanded(presentation.currency !== "VND" || Boolean(presentation.incoterm));
      }
      const savedItems = Array.isArray(payload.items) ? payload.items as RevisionInfo["items"] : [];
      const firstSavedItem = savedItems[0];
      setCustomerName(payload.customerName); setCustomerType(payload.customerType === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY");
      setCustomerNotes(payload.customerNotes ?? "");
      setCustomerNotesExpanded(Boolean(payload.customerNotes?.trim()));
      setProjectName(payload.projectName ?? "");
      if (payload.salesTerms) setSalesTerms(payload.salesTerms);
      setPaymentTermsReason(payload.paymentTermsReason ?? "");
      salesTermsPresetSelectionTouched.current = true;
      setSalesTermsPresetId(payload.salesTermsPresetId ?? "SYSTEM_DEFAULT");
      setSalesMultiplier(String(firstSavedItem?.lineDiscountPercent ?? 0));
      setOrderDiscountPercent(String(payload.orderDiscountPercent ?? 0));
      setDiscountReason(payload.discountReason ?? "");
      setInternalNotes(payload.internalNotes ?? "");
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
        setLengthSelectionIsPerUnit(!dimensions && profile?.lengthMm === null);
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
          lineDiscountPercent: String(item.lineDiscountPercent ?? 0), notes: item.customerNotes ?? item.notes ?? "", internalNotes: item.internalNotes ?? "",
        })));
        setPrimaryItemNotes(firstSavedItem.customerNotes ?? firstSavedItem.notes ?? "");
        setPrimaryItemInternalNotes(firstSavedItem.internalNotes ?? "");
      } else {
        setInputMode("CUSTOM"); setProductCategory(payload.productCategory); setSpecType(payload.structureType);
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
    setInputMode("STANDARD");
    setProductFamily(""); setProductCategory("");
    setSpecType(""); setThicknessMm(""); setWidthMm(""); setLengthMm(""); setLengthSelectionIsPerUnit(false);
    setWoodFaceType(""); setWoodFaceCode(""); setFinishType(""); setSubFramePackage("NONE");
    setAreaSqm(""); setSalesMultiplier("0"); setOrderDiscountPercent("0"); setDiscountReason(""); setSolidThicknessM("0.012");
    setPaymentTermsReason("");
    setVatRate(0.08);
    setSelectedProfileCode("");
    setSelectorWoodSpecies(""); setSelectorStructure(""); setSelectorCoreMaterial("");
    setSelectorConstructionVariant(""); setSelectorThermalProcess("");
    setCustomerName(""); setCustomerNotes(""); setInternalNotes(""); setCustomerNotesExpanded(false); setPrimaryItemNotes(""); setPrimaryItemInternalNotes(""); setCustomerType("COMPANY"); setProjectName(""); setProjectLocation("");
    const preferredTermsPreset = personalTermsPresets.find((preset) => preset.isPreferred);
    salesTermsPresetSelectionTouched.current = false;
    setSalesTermsPresetId(preferredTermsPreset?.id ?? "SYSTEM_DEFAULT");
    setSalesTerms(preferredTermsPreset?.terms ?? systemDefaultSalesTerms);
    setCalculatedSignature(""); setCalculatedInputSignature(""); setResult(null); setSavedRfq(null);
    setEditingRfqId(null); setRevisionInfo(null); setRevisionReason(""); setError("");
    setRevisionReasonDialogOpen(false);
    setPdfPreviewOpen(false);
    setApprovalDetailId(null); setSalesDetailId(null);
    window.dispatchEvent(new Event("tdh-rfq-updated"));
  }

  async function createNewRfq() {
    if (role === "SALES_MANAGER") return;
    if (editingRfqId !== null) return;
    const hasDraftContent = Boolean(result || savedRfq || customerName.trim() || customerNotes.trim() || primaryItemNotes.trim() || projectName.trim() || projectLocation.trim()
      || additionalItems.length || Boolean(productCategory || specType || thicknessMm || widthMm || lengthMm
        || woodFaceType || selectorWoodSpecies || selectorStructure || selectorCoreMaterial
        || selectorConstructionVariant || selectorThermalProcess)
      || Boolean(areaSqm) || salesMultiplier !== "0" || orderDiscountPercent !== "0" || vatRate !== 0.08 || finishType !== ""
      || Boolean(firstFinishingOption) || subFramePackage !== "NONE");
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
    setPrimaryItemInternalNotes(next.internalNotes ?? ""); setSalesMultiplier(next.lineDiscountPercent);
    setAdditionalItems(remaining);
    setResult(null); setSavedRfq(null); setCalculatedSignature(""); setCalculatedInputSignature("");
  }

  return (
    <main className="w-full text-slate-900">
      <div className="w-full">
        {role !== "SALES_MANAGER" && section !== "rfqs" && <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-tdh-700">Kinh doanh</p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{section === "overview" ? "Tổng quan" : "Tạo báo giá"}</h1>
          </div>
        </header>}
        {role === "SALES_STAFF" && section === "rfqs" && <h1 className="sr-only">Báo giá của tôi</h1>}

        {role === "SALES_MANAGER" && section === "overview" && <SalesManagerOverview onOpenApproval={setApprovalDetailId} />}

        {section === "create" && <div className="grid items-start gap-6 lg:grid-cols-12">
          <form onSubmit={calculateQuote} className="sales-form tdh-card p-4 md:p-6 lg:col-span-7">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
              <h2 className="text-xl font-semibold">Thông tin báo giá</h2>
              <div className="flex flex-wrap items-center gap-2"><CurrencySelector /><span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${editingRfqId !== null ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 bg-slate-50 text-slate-600"}`}>{revisionStatusLabel(editingRfqId !== null ? "REVISION" : !savedRfq && !result ? "NEW" : savedRfq?.approvalStatus ?? "CALCULATED")}</span>{editingRfqId === null && role !== "SALES_MANAGER" && <button type="button" aria-label="Tạo báo giá mới" title="Tạo báo giá mới" onClick={createNewRfq} className="grid h-10 w-10 place-items-center rounded-xl border border-tdh-200 bg-tdh-50 text-tdh-800"><ActionIcon name="plus"/></button>}</div>
            </div>
            {revisionInfo && <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <div className="flex flex-wrap items-center justify-between gap-3"><p className="font-bold">Đang chỉnh sửa báo giá {revisionInfo.rfqCode} · phiên bản {revisionInfo.currentVersion} → {revisionInfo.nextVersion}</p><button type="button" aria-label="Hủy sửa báo giá" title="Hủy sửa" onClick={cancelRevision} className="grid h-9 w-9 place-items-center rounded-lg border border-amber-400 bg-white text-amber-900"><ActionIcon name="close" className="h-3.5 w-3.5"/></button></div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <p><span className="font-semibold">Khách hàng:</span> {revisionInfo.customerName}</p>
                <p><span className="font-semibold">Dự án:</span> {revisionInfo.projectName || "Chưa nhập"}</p>
                <p><span className="font-semibold">Trạng thái hiện tại:</span> {revisionStatusLabel(revisionInfo.approvalStatus)}</p>
                <p><span className="font-semibold">Hệ số kinh doanh:</span> ×{revisionInfo.salesMultiplier.toFixed(2)}</p>
                {revisionInfo.items.length === 0 && <><p><span className="font-semibold">Giá xưởng gốc:</span> {formatMoney(roundVND(revisionInfo.baseTargetPriceVnd))} / {revisionInfo.currentQuantityUnit}</p><p><span className="font-semibold">Giá chào hiện tại:</span> {formatMoney(roundVND(revisionInfo.proposedPriceVnd))} / {revisionInfo.currentQuantityUnit}</p><p><span className="font-semibold">Số lượng:</span> {formatCompactNumber(revisionInfo.currentQuantity, 2)} {revisionInfo.currentQuantityUnit}</p></>}
                <p className="font-semibold"><span>Tổng giá trị hiện tại:</span> {formatMoney(roundVND(revisionInfo.currentTotalVnd))}</p>
              </div>
              {revisionInfo.items.length > 0 && <div className="mt-3 overflow-x-auto rounded-lg border border-amber-200 bg-white"><table className="w-full min-w-[640px] text-left text-xs"><thead className="bg-amber-100/70"><tr>{["Hạng mục hiện tại", "Số lượng", "ĐVT", "Đơn giá chào", "Thành tiền"].map((label) => <th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody>{revisionInfo.items.map((item) => <tr key={item.id} className="border-t border-amber-100"><td className="px-3 py-2"><span className="font-semibold">{item.productCode ?? item.productFamily}</span><span className="block text-amber-900/75">{item.productSpec} · {item.finishingOption}</span>{item.notes?.trim() && <span className="mt-1 block text-amber-900">Ghi chú: {item.notes}</span>}</td><td className="px-3 py-2">{formatCompactNumber(item.quantity, 2)}</td><td className="px-3 py-2">{salesQuantityUnitLabel(item.quantityUnit)}</td><td className="px-3 py-2">{formatMoney(roundVND(item.quotedUnitPrice))}</td><td className="px-3 py-2 font-semibold">{formatMoney(roundVND(item.subtotalAmountVnd))}</td></tr>)}</tbody></table></div>}
              {revisionInfo.note && <p className="mt-2"><span className="font-semibold">Góp ý của quản lý:</span> {revisionInfo.note}</p>}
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
              <div className="sm:col-span-2">
                <button type="button" aria-expanded={customerNotesExpanded} onClick={() => setCustomerNotesExpanded((expanded) => !expanded)} className="inline-flex items-center gap-2 text-sm font-medium text-tdh-800 hover:text-tdh-900">
                  {customerNotesExpanded ? "Ẩn ghi chú chung" : customerNotes.trim() ? "Chỉnh sửa ghi chú" : "Thêm ghi chú"}
                  {!customerNotesExpanded && customerNotes.trim() && <span className="text-xs font-normal text-slate-500">Đã có ghi chú</span>}
                </button>
                {customerNotesExpanded && <label className="mt-3 block text-sm font-medium">Ghi chú chung cho khách hàng
                  <textarea maxLength={500} rows={3} value={customerNotes} onChange={(event) => setCustomerNotes(event.target.value)} placeholder="Thông tin áp dụng cho toàn bộ đơn hàng" className="mt-2 w-full resize-y rounded-xl border border-slate-300 px-3 py-3" />
                  <span className="mt-1 block text-xs font-normal text-slate-500">Ghi chú sẽ được lưu cùng báo giá và hiển thị trong PDF gửi khách.</span>
                </label>}
              </div>
              <label className="sm:col-span-2 text-sm font-medium">Ghi chú nội bộ cho toàn báo giá
                <textarea maxLength={1000} rows={2} value={internalNotes} onChange={(event) => setInternalNotes(event.target.value)} placeholder="Chỉ dành cho Sales và người duyệt nội bộ; không xuất ra PDF/Excel gửi khách" className="mt-2 w-full resize-y rounded-xl border border-slate-300 px-3 py-3" />
              </label>
              <details className="sm:col-span-2 rounded-xl border border-slate-200 bg-white p-4">
                <summary className="cursor-pointer text-sm font-semibold">
                  Điều khoản và điều kiện thương mại · theo mẫu BẢNG BÁO GIÁ
                  <span className="ml-2 text-xs font-normal text-slate-500">
                    {salesTermsPresetId === "CUSTOM" ? "Tùy chỉnh riêng cho báo giá này"
                      : salesTermsPresetId === "SYSTEM_DEFAULT" ? "Mẫu chuẩn Công ty"
                        : personalTermsPresets.find((preset) => preset.id === salesTermsPresetId)?.name ?? "Mẫu cá nhân"}
                    {changedSalesTermsCount > 0 ? " · tỷ lệ thanh toán đã tùy chỉnh" : ""}
                  </span>
                </summary>
                <div className="mt-4 space-y-4">
                  <label className="block text-sm font-medium">Mẫu tỷ lệ thanh toán
                    <select value={salesTermsPresetId} onChange={(event) => {
                      const nextId = event.target.value;
                      salesTermsPresetSelectionTouched.current = true;
                      setSalesTermsPresetId(nextId);
                      const preset = nextId === "SYSTEM_DEFAULT" ? null : personalTermsPresets.find((entry) => entry.id === nextId);
                      const nextTerms = preset?.terms ?? systemDefaultSalesTerms;
                      if (nextTerms) setSalesTerms({ ...nextTerms, otherTerms: [...nextTerms.otherTerms] });
                    }} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                      <option value="SYSTEM_DEFAULT">Dùng Mẫu chuẩn Công ty</option>
                      <option value="CUSTOM">Tùy chỉnh tỷ lệ riêng cho báo giá này</option>
                      {personalTermsPresets.map((preset) => <option key={preset.id} value={preset.id}>Dùng Mẫu cá nhân · {preset.name}</option>)}
                    </select>
                  </label>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Điều khoản cố định theo mẫu công ty</p>
                    <ol className="mt-2 list-inside list-decimal space-y-1.5 text-sm text-slate-700">
                      <li>{systemDefaultSalesTerms?.transportTerms}</li>
                      <li>{systemDefaultSalesTerms?.otherTerms[0]}</li>
                      {salesTerms?.paymentTermsEnabled && <li>
                        Điều kiện thanh toán: tạm ứng {salesTerms.deposit1Percent ?? 50}% giá trị hợp đồng (không bao gồm thuế GTGT) ngay sau khi ký hợp đồng; thanh toán phần giá trị còn lại trước khi giao hàng.
                      </li>}
                      <li>{systemDefaultSalesTerms?.advanceGuaranteeTerms}</li>
                      <li>{systemDefaultSalesTerms?.progressTerms}</li>
                    </ol>
                    <p className="mt-2 text-xs text-slate-500">Các điều khoản ngoài điều khoản số 3 không thể chỉnh sửa. Hiệu lực báo giá 30 ngày được thể hiện ở phần đầu file báo giá.</p>
                  </div>
                  <section className="rounded-lg border border-slate-200 p-3">
                    <label className="flex items-start gap-2 text-sm font-semibold">
                      <input type="checkbox" checked={salesTerms?.paymentTermsEnabled ?? true}
                        onChange={(event) => updateSalesTerms("paymentTermsEnabled", event.target.checked)} className="mt-0.5"/>
                      <span>Áp dụng điều khoản số 3 · Điều kiện thanh toán</span>
                    </label>
                    {salesTerms?.paymentTermsEnabled && <div className="mt-3 space-y-3">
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
                          <input type="number" min="0" max="100" step="0.1" value={salesTerms.deposit1Percent ?? ""}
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
                      {(salesTerms.deposit1Percent ?? 50) < 40
                        ? <label className="block text-sm font-medium text-amber-900">Lý do xin tạm ứng dưới 40%<RequiredMark/>
                          <textarea maxLength={500} rows={2} value={paymentTermsReason} onChange={(event) => setPaymentTermsReason(event.target.value)}
                            placeholder="Nhập lý do để Sales Manager xem xét" className="mt-1.5 w-full rounded-lg border border-amber-300 px-3 py-2.5"/>
                          <span className="mt-1 block text-xs font-normal">Tỷ lệ này cần Sales Manager phê duyệt; lý do được gửi kèm hồ sơ.</span>
                        </label>
                        : <p className="text-xs text-slate-600">Tỷ lệ tạm ứng từ 40% không cần Sales Manager duyệt riêng vì điều khoản thanh toán; các ngưỡng duyệt giá khác vẫn áp dụng.</p>}
                    </div>}
                  </section>
                  <div className="flex flex-wrap gap-2 sm:col-span-2">
                    <input value={newTermsPresetName} maxLength={100} onChange={(event) => setNewTermsPresetName(event.target.value)} placeholder="Tên mẫu của tôi" className="min-w-48 flex-1 rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
                    <button type="button" disabled={!newTermsPresetName.trim() || !salesTerms} onClick={() => void saveSalesTermsPreset().catch((cause) => setError(friendlyErrorMessage(cause, "Không lưu được mẫu điều khoản")))} className="rounded-lg border border-tdh-300 px-4 py-2.5 text-sm font-semibold text-tdh-800 disabled:opacity-50">Lưu mẫu tỷ lệ thanh toán</button>
                  </div>
                </div>
              </details>
            </div>
            </div>
            <div className="mt-6 border-t border-slate-200 pt-5">
              <div className="grid gap-5 sm:grid-cols-2">
              <h2 className="sm:col-span-2 text-base font-semibold text-slate-900">Sản phẩm và hạng mục</h2>
              <label className="text-sm font-medium sm:col-span-2">Dòng sản phẩm<RequiredMark/>
                <select required value={productCategory} onChange={(e) => changeProductCategory(e.target.value)} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${productCategory ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>{catalogProfilesLoading ? "Đang tải sản phẩm…" : "Chọn dòng sản phẩm"}</option>{Object.entries(TDSW_RUNTIME_CATEGORY_LABELS).map(([category, label]) => <option key={category} value={category}>{category === "OUTDOOR_WALL" ? "Vách / trần ngoài trời (Thermo)" : label}</option>)}
                </select>
              </label>
              {catalogProfilesError && <p role="alert" className="sm:col-span-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{catalogProfilesError}</p>}
              {!catalogProfilesLoading && !catalogProfilesError && catalogProfiles.length === 0 && <p role="status" className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Nhóm này chưa có cấu hình giá. Vui lòng liên hệ Phòng Báo giá để cập nhật.</p>}
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5" role="group" aria-label="Chế độ nhập quy cách">
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" aria-pressed={inputMode === "STANDARD"} onClick={() => changeInputMode("STANDARD")} className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${inputMode === "STANDARD" ? "bg-white text-tdh-800 shadow-sm" : "text-slate-600 hover:bg-white/70"}`}>⚡ Quy cách tiêu chuẩn</button>
                  <button type="button" aria-pressed={inputMode === "CUSTOM"} onClick={() => changeInputMode("CUSTOM")} className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${inputMode === "CUSTOM" ? "bg-white text-tdh-800 shadow-sm" : "text-slate-600 hover:bg-white/70"}`}>🛠️ Tùy chỉnh quy cách</button>
                </div>
              </div>
              {inputMode === "STANDARD" ? <>
              {availableWoodChoices.length > 1 && <label className="text-sm font-medium">Loại gỗ mặt<RequiredMark/>
                <select value={selectorWoodSpecies} disabled={profilesLoading || availableWoodChoices.length === 0} onChange={(event) => {
                  setSelectorWoodSpecies(event.target.value);
                  setSelectorStructure(""); setSelectorCoreMaterial(""); setSelectorConstructionVariant(""); setSelectorThermalProcess("");
                  setFirstFinishingOption("");
                  clearStandardProfileSelection();
                }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectorWoodSpecies ? "text-slate-900" : "text-slate-400"}`}><option value="" disabled hidden>Chọn gỗ mặt</option>{availableWoodChoices.map((wood) => <option key={wood.value} value={wood.value}>{wood.label}</option>)}</select>
                {unknownWoodProfile && <FieldHint text={unspecifiedWoodNote(unknownWoodProfile) ?? "Cần xác nhận loài gỗ với Kỹ thuật."} />}
              </label>}
              {availableStructures.length > 1 && <label className="text-sm font-medium">Kết cấu ván<RequiredMark/>
                <select value={selectorStructure || (availableStructures.length === 1 ? availableStructures[0] : "")} disabled={!effectiveWoodSpecies || availableStructures.length === 0} onChange={(event) => {
                  setSelectorStructure(event.target.value);
                  setSelectorCoreMaterial(""); setSelectorConstructionVariant(""); setSelectorThermalProcess("");
                  setFirstFinishingOption("");
                  clearStandardProfileSelection();
                }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${effectiveStructure ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn kết cấu</option>{availableStructures.map((structure) => <option key={structure} value={structure}>{structureChoiceLabel(structure)}</option>)}
                </select>
              </label>}
              {effectiveStructure && hasSelectableCore && availableCoreMaterials.length > 1 && <label className="text-sm font-medium">Lớp nền / cốt gỗ<RequiredMark/>
                <select value={selectorCoreMaterial} disabled={!effectiveStructure} onChange={(event) => {
                  setSelectorCoreMaterial(event.target.value);
                  setSelectorConstructionVariant(""); setSelectorThermalProcess("");
                  setFirstFinishingOption("");
                  clearStandardProfileSelection();
                }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectorCoreMaterial ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn lớp nền / cốt</option>{availableCoreMaterials.map((core) => <option key={core} value={core}>{coreMaterialLabel(core)}</option>)}
                </select>
                <FieldHint text="Chọn lớp gỗ nằm bên dưới bề mặt." />
              </label>}
              {availableConstructionVariants.length > 1 && <label className="text-sm font-medium">Kiểu ghép<RequiredMark/>
                <select value={selectorConstructionVariant} onChange={(event) => {
                  setSelectorConstructionVariant(event.target.value as ProfileConstructionVariant);
                  setSelectorThermalProcess("");
                  setFirstFinishingOption("");
                  clearStandardProfileSelection();
                }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectorConstructionVariant ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn kiểu ghép</option>{availableConstructionVariants.map((variant) => <option key={variant} value={variant}>{profileConstructionVariantLabel(variant)}</option>)}
                </select>
              </label>}
              {thermalProcessOptions.length > 1 && <label className="text-sm font-medium">Xử lý Thermo<RequiredMark/><FieldHint text="Nếu khách không nêu rõ S/D, xác nhận lựa chọn với Kỹ thuật." />
                <select value={selectorThermalProcess} onChange={(event) => {
                  setSelectorThermalProcess(event.target.value);
                  setFirstFinishingOption("");
                  clearStandardProfileSelection();
                }} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectorThermalProcess ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn kiểu Thermo</option>{thermalProcessOptions.map((process) => <option key={process} value={process}>{profileThermalLabel(process)}</option>)}
                </select>
              </label>}
              <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
                <label className="text-sm font-medium">Độ dày (mm)<RequiredMark/>
                  <select value={selectedProfile?.thicknessMm ?? effectiveThickness ?? ""} disabled={standardThicknessOptions.length === 0} onChange={(event) => changeStandardThickness(event.target.value)} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectedProfile?.thicknessMm ?? effectiveThickness ? "text-slate-900" : "text-slate-400"}`}>
                    <option value="" disabled hidden>Chọn độ dày</option>{standardThicknessOptions.map((value) => <option key={value} value={value}>{formatDimensionMm(value)}</option>)}
                  </select>
                </label>
                <label className="text-sm font-medium">Bản rộng (mm)<RequiredMark/>
                  <select value={selectedProfile?.widthMm ?? effectiveWidth ?? ""} disabled={standardWidthOptions.length === 0} onChange={(event) => changeStandardWidth(event.target.value)} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${selectedProfile?.widthMm ?? effectiveWidth ? "text-slate-900" : "text-slate-400"}`}>
                    <option value="" disabled hidden>Chọn bản rộng</option>{standardWidthOptions.map((value) => <option key={value} value={value}>{formatDimensionMm(value)}</option>)}
                  </select>
                </label>
                <label className="text-sm font-medium">Chiều dài (mm)<RequiredMark/>
                  <select value={selectedProfile ? (selectedProfile.lengthMm === null ? "__PER_UNIT__" : String(selectedProfile.lengthMm)) : effectiveLengthOption} disabled={standardLengthOptions.length === 0} onChange={(event) => changeStandardLength(event.target.value)} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${effectiveLengthOption ? "text-slate-900" : "text-slate-400"}`}>
                    <option value="" disabled hidden>Chọn chiều dài nếu sản phẩm có</option>{standardLengthOptions.map((value) => <option key={value ?? "PER_UNIT"} value={value ?? "__PER_UNIT__"}>{value === null ? `Theo ${salesQuantityUnitLabel(selectedProfile?.unit ?? standardLengthUnit) || "đơn vị sản phẩm"}` : formatDimensionMm(value)}</option>)}
                  </select>
                </label>
              </div>
              <p role="note" className="sm:col-span-2 text-xs text-slate-500">Chọn đúng kích thước khách yêu cầu.<FieldHint text="Tên sản phẩm và kích thước khách yêu cầu khác nhau, xác nhận trước khi tính giá." /></p>
              {firstFinishingOption && selectedDimensionGroup && matchingFinishProfiles(selectedDimensionGroup.profiles, firstFinishingOption).length > 1 && <div className="block text-sm font-medium sm:col-span-2">Phương án khác cùng quy cách<FieldHint text="Chỉ đổi phương án khi khách yêu cầu đúng cấu tạo, lớp nền hoặc mã hàng."/><select aria-label="Phương án khác cùng quy cách" value={selectedProfile?.profileCode ?? ""} onChange={(event) => { const profile = matchingFinishProfiles(selectedDimensionGroup.profiles, firstFinishingOption).find((candidate) => candidate.profileCode === event.target.value); if (profile) chooseCompatibleProfile([profile]); }} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-slate-900">{matchingFinishProfiles(selectedDimensionGroup.profiles, firstFinishingOption).map((profile, _, variants) => <option key={profile.profileCode} value={profile.profileCode}>{profileVariantLabel(profile, variants)}</option>)}</select></div>}
              {selectedDimensionGroup && matchingFinishProfiles(selectedDimensionGroup.profiles, firstFinishingOption).length === 0 && <p role="status" className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Quy cách này chưa có profile cho lựa chọn hoàn thiện đang chọn. Chọn kiểu hoàn thiện khác hoặc yêu cầu Phòng Báo giá cấu hình; hệ thống sẽ không tự đổi sang chiều dài khác.</p>}
              {profilesError && <p role="alert" className="sm:col-span-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{profilesError}</p>}
              {!profilesLoading && productProfiles.length === 0 && <p role="status" className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Sản phẩm chưa được cấu hình giá sản xuất. Vui lòng liên hệ Phòng Báo giá.</p>}
              {selectedProfileCode && <div className="sm:col-span-2 rounded-xl border border-tdh-200 bg-tdh-50 p-3 text-sm text-slate-800">
                {selectedProfile ? <><strong>{salesDisplayProductName(profileDisplayName(selectedProfile))}</strong><div className="mt-2 text-xs">{[
                  profileDimensionSummary(selectedProfile),
                  profileStructureOption(selectedProfile) === "PROFILE_BASED" ? "" : structureChoiceLabel(profileStructureOption(selectedProfile)),
                  profileWoodChoiceLabel(selectedProfile),
                  selectedProfile.coreMaterial ? coreMaterialLabel(selectedProfile.coreMaterial) : "",
                  profileConstructionVariant(selectedProfile) === "PROFILE" ? "" : profileConstructionVariantLabel(profileConstructionVariant(selectedProfile)),
                  profileThermalSummary(selectedProfile),
                  selectedProfile.finishType === "NONE" ? "Ván mộc" : selectedProfile.finishType === "FINISHED" ? "Sơn hoàn thiện" : "Theo yêu cầu",
                ].filter(Boolean).join(" · ")}</div>{!selectedProfile.isConfigured && <div className="mt-2 font-semibold text-amber-800">⚠️ Chờ P. Kỹ thuật & Báo giá</div>}</> : "Đang tải sản phẩm…"}
              </div>}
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
              <div className="grid grid-cols-3 gap-3 sm:col-span-2">
                <label className="text-sm font-medium">Độ dày (mm)<RequiredMark/><input required min="1" step="0.1" type="number" value={thicknessMm} onChange={(event) => { setThicknessMm(event.target.value); if (specType === "SOLID") setSolidThicknessM(String(Number(event.target.value) / 1000)); }} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" /></label>
                <label className="text-sm font-medium">Bản rộng (mm)<RequiredMark/><input required min="1" step="0.1" type="number" value={widthMm} onChange={(event) => setWidthMm(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" /></label>
                <label className="text-sm font-medium">Chiều dài (mm)<RequiredMark/><input required min="1" step="0.1" type="number" value={lengthMm} onChange={(event) => setLengthMm(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" /></label>
              </div>
              {productCategory !== "GLT" && <div className="sm:col-span-2 rounded-xl bg-orange-50 p-3 text-sm text-slate-700">
                <span>Diện tích/thanh: {formatCompactNumber(areaPerBoardSqm, 4)} m²</span><span className="mx-3">·</span><span>Số thanh dự kiến: {formatCompactNumber(estimatedBoardCount, 0)}</span><span className="mx-3">·</span><span>Gỗ tinh: {formatCompactNumber(netWoodVolumeM3, 4)} m³</span>
              </div>}
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">Phạm vi quy cách · Dày {customGuardrails.thicknessMm?.min ?? "—"}–{customGuardrails.thicknessMm?.max ?? "—"} mm (bước {customGuardrails.thicknessMm?.steps.join("/") || "—"}) · Rộng {customGuardrails.widthMm?.min ?? "—"}–{customGuardrails.widthMm?.max ?? "—"} mm (bước {customGuardrails.widthMm?.steps.join("/") || "—"}) · Dài {customGuardrails.lengthMm?.min ?? "—"}–{customGuardrails.lengthMm?.max ?? "—"} mm (bước {customGuardrails.lengthMm?.steps.join("/") || "—"})</div>
              {physicsWarning && <p role="alert" className="sm:col-span-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Bản rộng từ 140 mm: khuyến nghị cấu trúc 3 lớp để hạn chế cong vênh.</p>}
              <label className="text-sm font-medium">Hệ sơn
                <select value={finishType || uniqueAvailableFinish} onChange={(e) => setFinishType(e.target.value)} className={`mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 ${finishType || uniqueAvailableFinish ? "text-slate-900" : "text-slate-400"}`}>
                  <option value="" disabled hidden>Chọn hệ sơn</option>{availableFinishes.map((finish) => <option key={finish} value={finish}>{finish}</option>)}
                </select>
              </label>
              </>}
              <fieldset className="sm:col-span-2 rounded-xl border border-slate-200 bg-white p-3">
                <legend className="px-1 text-sm font-semibold">Hoàn thiện sản phẩm<RequiredMark/></legend>
                <div className="grid gap-2 sm:grid-cols-3">{([
                  ["UNFINISHED", "Ván mộc (chưa sơn)", "Không tính chi phí sơn"],
                  ["FINISHED", "Sơn hoàn thiện", "Theo giá cơ sở sơn đã cấu hình"],
                  ["FINISHED_WITH_ACCESSORIES", "Sơn + VTP", "Chọn thêm gói thi công"],
                ] as const).map(([value, label, hint]) => <label key={value} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${firstFinishingOption === value ? "border-tdh-300 bg-tdh-50" : "border-slate-200"}`}><input type="radio" name="primary-finishing" value={value} checked={firstFinishingOption === value} disabled={matchingFinishProfiles(selectedDimensionGroup?.profiles ?? dimensionProfiles, value).length === 0} onChange={() => changePrimaryFinishing(value)} className="mt-1"/><span><span className="block font-medium">{label}</span><span className="text-xs text-slate-500">{hint}</span></span></label>)}</div>
                {!firstFinishingOption && <p className="mt-2 text-xs text-amber-800">Chọn sơn hoàn thiện hoặc ván mộc trước khi tính giá.</p>}
                {firstFinishingOption === "FINISHED_WITH_ACCESSORIES" && <label className="mt-3 block text-sm font-medium">Gói vật tư thi công<RequiredMark/><select value={subFramePackage === "NONE" ? "" : subFramePackage} onChange={(event) => setSubFramePackage(event.target.value || "NONE")} className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 ${subFramePackage === "NONE" ? "text-slate-400" : "text-slate-900"}`}><option value="" disabled hidden>Chọn gói vật tư</option>{VTP_OPTIONS.map(([code, label]) => <option key={code} value={code}>{code} · {label}</option>)}</select></label>}
                {firstFinishingOption === "FINISHED_WITH_ACCESSORIES" && subFramePackage === "NONE" && <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">Chọn một gói VTP để tiếp tục.</p>}
              </fieldset>
              <label className="text-sm font-medium">{primaryQuantityPresentation.label}<RequiredMark/>
                <input required min={primaryQuantityPresentation.min} step={primaryQuantityPresentation.step} type="number" value={areaSqm} onChange={(e) => setAreaSqm(e.target.value)} className="mt-2 w-full max-w-[16rem] rounded-xl border border-slate-300 px-3 py-3" />
                {primaryQuantityPresentation.hint && <span className="mt-1 block max-w-md text-xs font-normal text-slate-500">{primaryQuantityPresentation.hint}</span>}
              </label>
              <label className="text-sm font-medium">Chiết khấu dòng #1 (%)<input type="number" min="0" max="99" step="0.1" value={salesMultiplier} onChange={(event) => setSalesMultiplier(event.target.value)} className="mt-2 w-full max-w-[16rem] rounded-xl border border-slate-300 px-3 py-3" /></label>
              <label className="sm:col-span-2 text-sm font-medium">Ghi chú cho khách · Hạng mục #1
                <textarea maxLength={500} rows={2} value={primaryItemNotes} onChange={(event) => setPrimaryItemNotes(event.target.value)} placeholder="Ví dụ: Sản phẩm cần theo quy cách đã thống nhất" className="mt-2 w-full resize-y rounded-xl border border-slate-300 px-3 py-3" />
              </label>
              <label className="sm:col-span-2 text-sm font-medium">Ghi chú nội bộ · Hạng mục #1
                <textarea maxLength={1000} rows={2} value={primaryItemInternalNotes} onChange={(event) => setPrimaryItemInternalNotes(event.target.value)} placeholder="Chỉ dùng nội bộ, không gửi khách hàng" className="mt-2 w-full resize-y rounded-xl border border-slate-300 px-3 py-3" />
              </label>
            </div>
            <section className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h3 className="font-semibold text-slate-900">Danh sách hạng mục trong đơn</h3><p className="text-xs text-slate-500">Mỗi hạng mục nhập theo đơn vị bán của sản phẩm: m² hoặc m.</p></div>
                <button type="button" disabled={catalogProfiles.length === 0} onClick={openAddItemModal} className="inline-flex items-center gap-2 rounded-lg border border-tdh-300 bg-white px-3 py-2 text-sm font-semibold text-tdh-800 disabled:opacity-50"><ActionIcon name="plus"/>Thêm hạng mục</button>
              </div>
              <div className="mt-4 space-y-3">
                <article className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="min-w-0"><p className="font-semibold">Hạng mục #1 · {selectedProfile ? salesDisplayProductName(profileDisplayName(selectedProfile)) : `${salesDisplayCategory(productFamily)} · ${salesDisplayWoodName(woodFaceType)}`}</p><p className="mt-1 text-sm text-slate-500">{inputMode === "CUSTOM" ? `${formatDimensionMm(Number(thicknessMm))} × ${formatDimensionMm(Number(widthMm))} × ${formatDimensionMm(Number(lengthMm))} mm · tùy chỉnh` : selectedProfile ? profileDimensionSummary(selectedProfile) : "Chưa chọn quy cách"} · {coreMaterialLabel(selectedProfile?.coreMaterial ?? selectorCoreMaterial)} · {formatSalesQuantity(Number(areaSqm || 0), selectedProfile ?? { unit: "m²" })} · {firstFinishingOption === "UNFINISHED" ? "Ván mộc" : firstFinishingOption === "FINISHED" ? "Sơn hoàn thiện" : "Sơn + VTP"}</p>{primaryItemNotes.trim() && <p className="mt-1 text-sm text-slate-700">Ghi chú: {primaryItemNotes}</p>}</div>
                  {additionalItems.length > 0 && <button type="button" aria-label="Xóa hạng mục 1" title="Xóa hạng mục" onClick={removePrimaryItem} className="shrink-0 rounded-lg border border-rose-200 p-2 text-rose-700 hover:bg-rose-50"><ActionIcon name="trash"/></button>}
                </article>
                {additionalItems.map((item, index) => {
                  const profile = catalogProfiles.find((candidate) => candidate.profileCode === item.profileCode);
                  const familyName = salesDisplayCategory(item.productCategory);
                  const finishingLabel = item.finishingOption === "UNFINISHED" ? "Ván mộc" : item.finishingOption === "FINISHED" ? "Sơn hoàn thiện" : "Sơn + VTP";
                  return <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
                    <div className="min-w-0"><p className="font-semibold">Hạng mục #{index + 2} · {profile ? salesDisplayProductName(profileDisplayName(profile)) : familyName}</p><p className="mt-1 text-sm text-slate-500">{item.customDimensions ? `${formatDimensionMm(Number(item.thicknessMm))} × ${formatDimensionMm(Number(item.widthMm))} × ${formatDimensionMm(Number(item.lengthMm))} mm · tùy chỉnh` : profile ? profileDimensionSummary(profile) : "Chưa chọn quy cách"} · {coreMaterialLabel(item.coreMaterial)} · {formatSalesQuantity(Number(item.quantity), profile ?? { unit: "m²" })} · {finishingLabel}</p>{item.notes?.trim() && <p className="mt-1 text-sm text-slate-700">Ghi chú: {item.notes}</p>}</div>
                    <div className="flex shrink-0 gap-2"><button type="button" aria-label={`Sửa hạng mục ${index + 2}`} title="Sửa hạng mục" onClick={() => { setEditingAdditionalItemId(item.id); setItemModalOpen(true); }} className="rounded-lg border p-2 text-slate-700 hover:bg-slate-50"><ActionIcon name="edit"/></button><button type="button" aria-label={`Xóa hạng mục ${index + 2}`} title="Xóa hạng mục" onClick={() => { setAdditionalItems((rows) => rows.filter((row) => row.id !== item.id)); setResult(null); setCalculatedSignature(""); }} className="rounded-lg border border-rose-200 p-2 text-rose-700 hover:bg-rose-50"><ActionIcon name="trash"/></button></div>
                  </article>;
                })}
              </div>
            </section>
              </div>
            <div className="mt-7 flex justify-end">
              <button disabled={busy} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-tdh-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-tdh-800 disabled:cursor-wait disabled:opacity-60 sm:w-auto">
                <ActionIcon name="bolt"/>{busy ? "Đang tính…" : "Tính giá nhanh"}
              </button>
            </div>
            {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          </form>

          <section ref={quoteResultSectionRef} tabIndex={-1} className="tdh-card self-start p-4 outline-none focus-visible:ring-2 focus-visible:ring-tdh-600 md:p-6 lg:col-span-5 lg:sticky lg:top-24" aria-live="polite">
            <h2 className="text-base font-semibold text-slate-900">Tóm tắt báo giá</h2>
            <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="quotation-presentation-title">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 id="quotation-presentation-title" className="text-sm font-semibold text-slate-900">Tiền tệ trình bày cho khách</h3>
                  <p className="mt-1 text-xs text-slate-500">Giá nội bộ và Price Bank vẫn được giữ bằng VND/USD.</p>
                </div>
                <label className="text-xs font-medium text-slate-700">Tiền tệ
                  <select value={quotationCurrency} onChange={(event) => {
                    const nextCurrency = event.target.value as QuoteCurrency;
                    setQuotationCurrency(nextCurrency);
                    if (nextCurrency !== "VND") {
                      setDeliveryDetailsExpanded(true);
                      setIncoterm((current) => current || "CIF Incoterms 2020");
                    }
                  }} className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900">
                    <option value="VND">VND · Việt Nam đồng</option><option value="USD">USD · Đô la Mỹ</option>
                    <option value="AUD">AUD · Đô la Úc</option><option value="CAD">CAD · Đô la Canada</option>
                  </select>
                </label>
              </div>
              {quotationCurrency === "USD" && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {usdExchangeRate !== null ? `Tỷ giá Phòng Báo giá: 1 USD = ${usdExchangeRate.toLocaleString("vi-VN")} VND` : usdExchangeRateError || "Đang tải tỷ giá USD từ Phòng Báo giá…"}
              </p>}
              {(quotationCurrency === "AUD" || quotationCurrency === "CAD") && <label className="mt-3 block text-sm font-medium">
                Tỷ giá quy đổi <span className="text-rose-700">*</span>
                <span className="ml-1 cursor-help text-slate-400" title="Sales nhập tỷ giá tham khảo cho riêng báo giá này. Hệ thống không cập nhật Price Bank.">ⓘ</span>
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
                {deliveryDetailsExpanded ? "Ẩn điều kiện giao hàng" : "Thêm điều kiện giao hàng quốc tế"}
                {(Number(freightVnd) > 0 || Number(insuranceVnd) > 0 || Number(otherCifFeesVnd) > 0) && <span className="text-xs text-slate-500">Đã nhập phí</span>}
              </button>
              {(deliveryDetailsExpanded || quotationCurrency !== "VND" || deliveryFeesVnd > 0) && <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                <label className="text-sm font-medium sm:col-span-2">Điều kiện Incoterms
                  <input maxLength={80} value={incoterm} onChange={(event) => setIncoterm(event.target.value)}
                    placeholder="Ví dụ: CIF Incoterms 2020" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
                </label>
                <label className="text-sm font-medium sm:col-span-2">Cảng đến
                  <input maxLength={120} value={destinationPort} onChange={(event) => setDestinationPort(event.target.value)}
                    placeholder="Ví dụ: Vancouver, Canada" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
                </label>
                {([
                  ["Cước vận chuyển (VND)", freightVnd, setFreightVnd],
                  ["Bảo hiểm (VND)", insuranceVnd, setInsuranceVnd],
                  ["Phí giao hàng khác (VND)", otherCifFeesVnd, setOtherCifFeesVnd],
                ] as const).map(([label, value, setter]) => <label key={label} className="text-sm font-medium">
                  {label}
                  <input type="number" min="0" step="1" inputMode="decimal" value={value}
                    onChange={(event) => setter(event.target.value)} placeholder="0"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 tabular-nums" />
                </label>)}
                <p className="text-xs leading-5 text-slate-500 sm:col-span-2">Các khoản giao hàng được nhập bằng VND, quy đổi theo tỷ giá trình bày và xuất thành dòng phí riêng. Không phân bổ vào đơn giá sản phẩm hoặc ngưỡng duyệt.</p>
              </div>}
            </section>
            {result?.isCalculated && typeof result.proposedPriceVnd === "number" ? <>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <span className="text-sm font-medium text-slate-700">Thuế GTGT</span>
                <select aria-label="Thuế GTGT" value={vatRate} onChange={(event) => setVatRate(Number(event.target.value))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"><option value={0}>0%</option><option value={0.08}>8%</option><option value={0.1}>10%</option></select>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium">Chiết khấu tổng đơn (%)
                  <input aria-label="Chiết khấu tổng đơn" type="number" min="0" max="99" step="0.01" value={orderDiscountPercent} onChange={(event) => setOrderDiscountPercent(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5" />
                </label>
                <label className="text-sm font-medium sm:col-span-2">Lý do xin chiết khấu{(Number(salesMultiplier) > 0 || Number(orderDiscountPercent) > 0 || additionalItems.some((item) => Number(item.lineDiscountPercent) > 0)) && <RequiredMark/>}
                  <textarea maxLength={500} rows={2} value={discountReason} onChange={(event) => setDiscountReason(event.target.value)} placeholder="Bắt buộc nếu có chiết khấu dòng hoặc chiết khấu toàn đơn" className="mt-2 w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2.5" />
                </label>
              </div>
              {result.status === "CUSTOM_SPEC_PENDING" && <div role="status" className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><p className="font-semibold">⚠️ {result.isWithinStandardRange === false ? "Quy cách ngoài dải tiêu chuẩn — Giá xưởng ướm tham khảo" : "Quy cách cần Kỹ thuật xác nhận"}</p><p className="mt-1">{result.message}</p>{result.dimensionGuardrails && <p className="mt-2 text-xs">Phạm vi tiêu chuẩn gần nhất: Dày {result.dimensionGuardrails.thicknessMm?.min ?? "—"}–{result.dimensionGuardrails.thicknessMm?.max ?? "—"} · Rộng {result.dimensionGuardrails.widthMm?.min ?? "—"}–{result.dimensionGuardrails.widthMm?.max ?? "—"} · Dài {result.dimensionGuardrails.lengthMm?.min ?? "—"}–{result.dimensionGuardrails.lengthMm?.max ?? "—"} mm</p>}{result.productProfile && <p className="mt-2 text-xs">Sản phẩm dùng làm giá tham khảo: {result.productProfile.productName}</p>}<p className="mt-2 text-xs font-semibold">Báo giá chuyển tới Phòng Kỹ thuật để xác nhận BOM; chưa thể xuất báo giá chính thức.</p></div>}
              {isMultiItem && result.items && <section className="mt-5 overflow-hidden rounded-xl border">
                <h3 className="bg-slate-100 px-4 py-3 font-semibold">Tổng hợp hạng mục</h3>
                <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead><tr className="border-b text-xs text-slate-500">{[["Sản phẩm", "📦"], ["Hoàn thiện", "✨"], ["Số lượng", "∑"], ["ĐVT", "⚖"], ["Đơn giá", "💰"], ["Thành tiền", "🧾"]].map(([label, icon]) => <th key={label} className="px-3 py-2"><ResponsiveColumnHeading label={label} icon={icon}/></th>)}</tr></thead><tbody>{result.items.map((item) => <tr key={item.id} className="border-b"><td className="px-3 py-2">{salesDisplayCategory(item.productFamily)} · {item.productSpec}{item.notes?.trim() && <span className="mt-1 block text-xs text-slate-600">Ghi chú: {item.notes}</span>}</td><td className="px-3 py-2">{finishingOptionLabel(item.finishingOption)}{item.customSpecPending && <span className="ml-2 rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-800">Quy cách ngoài Catalog · Đang thẩm định</span>}</td><td className="px-3 py-2">{formatCompactNumber(item.quantity, 2)}</td><td className="px-3 py-2">{salesQuantityUnitLabel(item.quantityUnit)}</td><td className="px-3 py-2">{formatPresentationMoney(item.quotedUnitPrice)}</td><td className="px-3 py-2 font-semibold">{formatPresentationMoney(item.subtotalAmountVnd)}</td></tr>)}</tbody></table></div>
              <div className="border-t bg-tdh-50/70 p-4"><p className="text-sm font-medium">Chiết khấu áp dụng theo từng dòng sản phẩm</p><p className="mt-1 text-xs text-slate-500">Chỉnh trong từng hạng mục; chiết khấu dòng #1 nhập ở biểu mẫu bên trái.</p></div>
                <div className="space-y-2 p-4 text-sm">
                  <p className="flex justify-between gap-3"><span>Tiền hàng</span><strong className="text-right tabular-nums">{formatPresentationMoney(resultSubtotalVnd)}</strong></p>
                  {Number(freightVnd) > 0 && <p className="flex justify-between gap-3"><span>Cước vận chuyển</span><strong className="text-right tabular-nums">{formatPresentationMoney(Number(freightVnd))}</strong></p>}
                  {Number(insuranceVnd) > 0 && <p className="flex justify-between gap-3"><span>Bảo hiểm</span><strong className="text-right tabular-nums">{formatPresentationMoney(Number(insuranceVnd))}</strong></p>}
                  {Number(otherCifFeesVnd) > 0 && <p className="flex justify-between gap-3"><span>Phí giao hàng khác</span><strong className="text-right tabular-nums">{formatPresentationMoney(Number(otherCifFeesVnd))}</strong></p>}
                  <p className="flex justify-between gap-3"><span>Thuế GTGT ({roundPercent(vatRate * 100)}%)</span><strong className="text-right tabular-nums">{formatPresentationMoney(resultVatVnd)}</strong></p>
                  <p className="flex justify-between gap-3 border-t pt-2 text-base"><span>Tổng thanh toán · {quotationCurrency}</span><strong className="text-right tabular-nums">{formatPresentationMoney(resultGrandTotalVnd)}</strong></p>
                  {(quotationCurrency !== "VND" || deliveryFeesVnd > 0) && <p className="text-xs text-slate-500">Tỷ giá trình bày; phí giao hàng không phân bổ vào đơn giá và không làm thay đổi ngưỡng duyệt.</p>}
                </div>
              </section>}
              {!isMultiItem && <>
              <p className="mt-8 text-sm text-slate-500">{result.isProvisional ? "Giá tham chiếu (tạm tính)" : `Giá niêm yết gốc / ${salesQuantityUnitLabel(result.quantityUnit ?? "m²")}`}</p>
              {typeof result.baseTargetPriceVnd === "number" && <p className="mt-2 text-2xl font-bold tracking-tight text-tdh-800 sm:text-3xl">{formatMoney(roundVND(result.baseTargetPriceVnd))}<span className="ml-1 text-base font-medium text-slate-500">/ {salesQuantityUnitLabel(result.quantityUnit ?? "m²")}</span></p>}
              {result.baseTargetPriceVnd !== undefined && <p className="mt-1 text-xs text-slate-500">Tổng giá niêm yết: {formatMoney(roundVND(result.baseTargetPriceVnd * Number(areaSqm)))}</p>}
              {typeof result.baselineCostPriceRatio === "number" && <p className="mt-1 text-xs text-slate-500">Tỷ lệ NVLVT trên giá xưởng gốc: {roundPercent(result.baselineCostPriceRatio * 100).toFixed(2)}% (mốc 54%).</p>}
              {typeof result.baseTargetPriceVnd === "number" && calculatedInputSignature === currentInputSignature() && <div className="mt-5 rounded-2xl border border-tdh-200 bg-tdh-50 p-4">
                <h3 className="font-semibold text-slate-900">Chiết khấu dòng #1</h3>
                <label className="mt-3 block text-sm font-medium">
                  <input aria-label="Chiết khấu dòng số 1" min="0" max="99" step="0.1" type="number" value={salesMultiplier} onChange={(e) => setSalesMultiplier(e.target.value)} className="mt-2 w-full max-w-[12rem] rounded-xl border border-slate-300 bg-white px-3 py-3" />
                </label>
                {effectiveApprovalLevelPreview !== "AUTO_APPROVED" && effectiveApprovalReasonPreview && <p role="status" className={`mt-3 rounded-xl border p-3 text-sm font-medium ${effectiveApprovalLevelPreview === "SALES_MANAGER" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>{effectiveApprovalLevelPreview === "SALES_MANAGER" ? "⚠️ " : "🚨 "}{effectiveApprovalReasonPreview}</p>}
              </div>}
              <p className="mt-6 text-xs font-medium text-slate-500">Giá chào cuối cùng</p>
              <p className="mt-2 text-2xl font-bold tracking-tight text-tdh-800 sm:text-3xl">{formatPresentationMoney(result.proposedPriceVnd)}<span className="ml-1 text-base font-medium text-slate-500">/ {salesQuantityUnitLabel(result.quantityUnit ?? "m²")}</span></p>
              {Number(salesMultiplier) > 0 && <p className="mt-1 text-sm text-slate-600">Chiết khấu dòng #1: {Number(salesMultiplier).toFixed(1)}%</p>}
              {effectiveApprovalLevelPreview && <span className={`mt-3 inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${effectiveApprovalLevelPreview === "AUTO_APPROVED" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : effectiveApprovalLevelPreview === "SALES_MANAGER" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{effectiveApprovalLevelPreview === "AUTO_APPROVED" ? "Tự động duyệt" : effectiveApprovalLevelPreview === "SALES_MANAGER" ? "Trình duyệt: Giám đốc Điều hành và Kinh doanh" : "Trình duyệt: Tổng Giám đốc"}</span>}
              <div className="mt-7 space-y-3 rounded-2xl bg-slate-50 p-4 text-sm">
                <div className="flex justify-between gap-3"><span>{primaryQuantityPresentation.label}</span><strong>{formatSalesQuantity(Number(areaSqm), primaryQuantityProfile ?? { unit: result.quantityUnit ?? "m²" })}</strong></div>
                <div className="flex justify-between gap-3"><span>Cấu hình</span><strong>{specType.replace("_", " ")} · {woodFaceType.replace("_", " ")}</strong></div>
                <p className="flex justify-between gap-3"><span>Tiền hàng</span><strong>{formatPresentationMoney(resultSubtotalVnd)}</strong></p>
                {deliveryFeesVnd > 0 && <p className="flex justify-between gap-3"><span>Phí giao hàng / CIF</span><strong>{formatPresentationMoney(deliveryFeesVnd)}</strong></p>}
                <p className="flex justify-between gap-3"><span>Thuế GTGT ({roundPercent(vatRate * 100)}%)</span><strong>{formatPresentationMoney(resultVatVnd)}</strong></p>
                <p className="flex justify-between gap-3 border-t pt-2 text-base"><span>Tổng thanh toán · {quotationCurrency}</span><strong>{formatPresentationMoney(resultGrandTotalVnd)}</strong></p>
              </div>
              </>}
              {savedRfq?.rfqCode ? <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm">Báo giá {savedRfq.rfqCode} · {savedRfq.status ?? savedRfq.approvalStatus}
                {savedRfq.approvalStatus && ["AUTO_APPROVED", "APPROVED"].includes(savedRfq.approvalStatus) ? <button onClick={() => setPdfPreviewOpen(true)} className="ml-3 inline-flex items-center gap-2 rounded bg-tdh-700 px-3 py-2 font-semibold text-white"><ActionIcon name="pdf"/>Xem PDF</button> : savedRfq.approvalStatus === "UNCONFIGURED" ? <p className="mt-2 text-xs font-medium text-amber-800">Đã chuyển xử lý thủ công; hệ thống chưa tính hoặc phát hành giá.</p> : <p className="mt-2 text-xs font-medium text-amber-800">Chờ hoàn tất phê duyệt để xuất Báo giá</p>}
              </div> : result.isCalculated && <><button disabled={busy || !customerName.trim() || calculatedSignature !== currentSignature()} onClick={() => editingRfqId !== null ? setRevisionReasonDialogOpen(true) : void saveQuotation()} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 font-semibold text-white disabled:opacity-50"><ActionIcon name="save"/>{busy ? "Đang lưu…" : result.status === "CUSTOM_SPEC_PENDING" ? "Gửi yêu cầu" : editingRfqId !== null ? "Cập nhật báo giá" : "Lưu báo giá"}</button></>}
            </> : result?.status === "UNCONFIGURED" ? <div role="status" className="mt-8 rounded-2xl border border-amber-300 bg-amber-50 p-6 text-amber-950"><p className="text-lg font-semibold">⚠️ Phương án này chưa có đủ dữ liệu để tính giá tự động</p><p className="mt-2 text-sm">{result.message}</p>{!savedRfq?.id && <button type="button" disabled={busy || !customerName.trim()} onClick={() => void saveManualReviewRequest()} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-amber-800 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><ActionIcon name="arrowRight"/>Gửi yêu cầu thủ công</button>}</div> : <div className="mt-8 rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Kết quả báo giá sẽ hiển thị ở đây.</div>}
          </section>
        </div>}
        {section === "rfqs" && <RfqHistoryTable compactFilters headerTitle={role === "SALES_MANAGER" ? "Danh sách báo giá" : "Báo giá của tôi"} detailLabel={role === "SALES_MANAGER" ? "Mở" : "Chi tiết"} onDetail={role === "SALES_MANAGER" ? setApprovalDetailId : setSalesDetailId} onRevise={startRevision} />}
      </div>
      {quotePreviewOpen && result?.isCalculated && <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setQuotePreviewOpen(false); }}>
        <section ref={quotePreviewDialogRef} role="dialog" aria-modal="true" aria-labelledby="sales-quote-preview-title" tabIndex={-1} className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl outline-none">
          <header className="flex items-center justify-between gap-3 border-b px-5 py-4"><div><p className="text-xs font-semibold uppercase tracking-wider text-tdh-700">Báo giá chào khách</p><h2 id="sales-quote-preview-title" className="mt-1 text-lg font-bold text-slate-900">Bảng giá nhanh{savedRfq?.rfqCode ? ` · ${savedRfq.rfqCode}` : " · Bản xem trước"}</h2></div><button type="button" onClick={() => setQuotePreviewOpen(false)} className="rounded-lg border px-3 py-2 text-sm font-medium">Đóng</button></header>
          <div className="min-h-0 flex-1 overflow-auto p-5">
            {result.status === "CUSTOM_SPEC_PENDING" && <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><strong>Quy cách cần thẩm định:</strong> giá dưới đây chỉ là giá tham khảo; chưa phát hành báo giá chính thức.</div>}
            <div className="overflow-x-auto rounded-xl border"><table className="w-full min-w-[700px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{[["Hạng mục", "📦"], ["Quy cách", "📐"], ["Số lượng", "∑"], ["ĐVT", "⚖"], ["Đơn giá chào", "💰"], ["Thành tiền", "🧾"]].map(([label, icon]) => <th key={label} className="px-3 py-3"><ResponsiveColumnHeading label={label} icon={icon}/></th>)}</tr></thead><tbody>
              {result.items?.length ? result.items.map((item) => <tr key={item.id} className="border-t"><td className="px-3 py-3 font-medium">{salesDisplayCategory(item.productFamily)}</td><td className="px-3 py-3">{item.productSpec}{item.notes?.trim() && <span className="mt-1 block text-xs font-normal text-slate-600">Ghi chú: {item.notes}</span>}</td><td className="px-3 py-3">{formatCompactNumber(item.quantity, 2)}</td><td className="px-3 py-3">{salesQuantityUnitLabel(item.quantityUnit)}</td><td className="px-3 py-3">{formatPresentationMoney(item.quotedUnitPrice)}</td><td className="px-3 py-3 font-semibold">{formatPresentationMoney(item.subtotalAmountVnd)}</td></tr>)
                : <tr className="border-t"><td className="px-3 py-3 font-medium">{salesDisplayCategory(productFamily)}</td><td className="px-3 py-3">{formatDimensionMm(selectedProfile?.thicknessMm ?? Number(thicknessMm))} × {formatDimensionMm(selectedProfile?.widthMm ?? Number(widthMm))}{selectedProfile?.lengthMm === null || lengthSelectionIsPerUnit ? ` mm · theo ${salesQuantityUnitLabel(selectedProfile?.unit) || "đơn vị sản phẩm"}` : ` × ${formatDimensionMm(selectedProfile?.lengthMm ?? Number(lengthMm))} mm`}</td><td className="px-3 py-3">{formatCompactNumber(Number(areaSqm), 2)}</td><td className="px-3 py-3">{salesQuantityUnitLabel(primaryQuantityProfile?.unit ?? result.quantityUnit)}</td><td className="px-3 py-3">{formatPresentationMoney(result.proposedPriceVnd ?? 0)}</td><td className="px-3 py-3 font-semibold">{formatPresentationMoney(resultSubtotalVnd)}</td></tr>}
            </tbody></table></div>
            {customerNotes.trim() && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm"><strong>Ghi chú chung:</strong> {customerNotes}</p>}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <label className="block text-sm font-semibold text-slate-800">Chiết khấu dòng #1 (%)
                  <input aria-label="Chiết khấu dòng số 1 trong bảng giá nhanh" type="number" min="0" max="99" step="0.1" value={salesMultiplier} onChange={(event) => setSalesMultiplier(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base" />
                </label>
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <label className="block text-sm font-semibold text-slate-800">Thuế GTGT
                  <select aria-label="Thuế GTGT trong bảng giá nhanh" value={vatRate} onChange={(event) => setVatRate(Number(event.target.value))} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base"><option value={0}>0%</option><option value={0.08}>8%</option><option value={0.1}>10%</option></select>
                </label>
              </article>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className={`inline-flex rounded-full border px-3 py-1.5 text-sm font-semibold ${effectiveApprovalLevelPreview === "AUTO_APPROVED" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : effectiveApprovalLevelPreview === "SALES_MANAGER" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>
                {effectiveApprovalLevelPreview === "AUTO_APPROVED" ? "Tự động duyệt" : effectiveApprovalLevelPreview === "SALES_MANAGER" ? "Chờ Giám đốc Điều hành và Kinh doanh duyệt" : effectiveApprovalLevelPreview === "EXECUTIVE" ? "Chờ Tổng Giám đốc duyệt ngoại lệ" : "Cần thẩm định"}
              </div>
              {calculatedSignature !== currentSignature() && <span role="status" className="text-sm text-amber-800">Đang cập nhật giá…</span>}
            </div>
            <div className="mt-4 ml-auto max-w-md space-y-2 rounded-xl border border-tdh-100 bg-tdh-50 p-4 text-sm"><p className="flex justify-between"><span>Tiền hàng</span><strong>{formatPresentationMoney(resultSubtotalVnd)}</strong></p>{deliveryFeesVnd > 0 && <p className="flex justify-between"><span>Phí giao hàng / CIF</span><strong>{formatPresentationMoney(deliveryFeesVnd)}</strong></p>}<p className="flex justify-between"><span>Thuế GTGT ({roundPercent(vatRate * 100)}%)</span><strong>{formatPresentationMoney(resultVatVnd)}</strong></p><p className="flex justify-between border-t border-tdh-200 pt-2 text-base"><span>Tổng thanh toán · {quotationCurrency}</span><strong>{formatPresentationMoney(resultGrandTotalVnd)}</strong></p></div>
          </div>
          <footer className="flex flex-wrap justify-end gap-2 border-t bg-slate-50 px-5 py-4">
            <button type="button" onClick={() => setQuotePreviewOpen(false)} className="tdh-secondary-button">Đóng</button>
            {!savedRfq?.id && <button type="button" disabled={busy || !customerName.trim() || calculatedSignature !== currentSignature() || Number(salesMultiplier) <= 0} onClick={() => {
              setQuotePreviewOpen(false);
              if (editingRfqId !== null) setRevisionReasonDialogOpen(true);
              else void saveQuotation();
            }} className="tdh-primary-button"><ActionIcon name="save"/>{busy ? "Đang lưu…" : result.status === "CUSTOM_SPEC_PENDING" ? "Gửi yêu cầu thẩm định" : editingRfqId !== null ? "Cập nhật báo giá" : "Gửi báo giá trình duyệt"}</button>}
          </footer>
        </section>
      </div>}
      {pdfPreviewOpen && savedRfq?.id && <DocumentPreviewModal kind="pdf" quotationId={savedRfq.id} rfqCode={savedRfq.rfqCode ?? "Báo giá"} onClose={() => setPdfPreviewOpen(false)} />}
      {historyPdfPreview && <DocumentPreviewModal kind="pdf" quotationId={historyPdfPreview.id} rfqCode={historyPdfPreview.code} onClose={() => setHistoryPdfPreview(null)} />}
      {salesDetailId !== null && <SalesRfqDetailModal quotationId={salesDetailId} onClose={() => setSalesDetailId(null)} onPreviewPdf={(code) => { setSalesDetailId(null); setHistoryPdfPreview({ id: salesDetailId, code }); }} />}
      {itemModalOpen && <ItemDetailModal key={editingAdditionalItem?.id ?? `new-${additionalItems.length}`} itemNumber={editingAdditionalItem ? additionalItems.findIndex((item) => item.id === editingAdditionalItem.id) + 2 : additionalItems.length + 2} profiles={salesSelectableProfiles} initialItem={editingAdditionalItem} onSave={saveAdditionalItem} onClose={() => { setItemModalOpen(false); setEditingAdditionalItemId(null); }} />}
      {revisionReasonDialogOpen && <div className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/40 p-4"><section role="dialog" aria-modal="true" aria-labelledby="revision-reason-title" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"><h2 id="revision-reason-title" className="text-lg font-bold">Lý do cập nhật đơn hàng<RequiredMark/></h2><p className="mt-1 text-sm text-slate-500">Ghi chú này sẽ được lưu trong lịch sử phiên bản báo giá.</p><textarea autoFocus required value={revisionReason} onChange={(event) => setRevisionReason(event.target.value)} className="mt-4 w-full rounded-xl border border-slate-300 p-3 text-sm" rows={3} placeholder="Ví dụ: Khách đổi khối lượng hoặc quy cách"/><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setRevisionReasonDialogOpen(false)} className="rounded-lg border px-4 py-2 text-sm">Hủy</button><button type="button" disabled={!revisionReason.trim() || busy} onClick={() => { setRevisionReasonDialogOpen(false); void saveQuotation(); }} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Lưu cập nhật</button></div></section></div>}
      {role === "SALES_MANAGER" && approvalDetailId !== null && <ExecutiveRfqDetailModal quotationId={approvalDetailId} onClose={() => setApprovalDetailId(null)} />}
    </main>
  );
}

export default function SalesPage() {
  return <RoleGate allowed={["SALES_STAFF", "SALES_MANAGER"]}><SalesPortal /></RoleGate>;
}
