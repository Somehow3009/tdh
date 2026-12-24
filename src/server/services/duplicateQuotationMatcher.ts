export const DUPLICATE_CUSTOMER_SIMILARITY_THRESHOLD = 0.85;
const ITEM_SIMILARITY_THRESHOLD = 0.85;
const ITEM_COVERAGE_THRESHOLD = 0.8;

export type DuplicateQuotationCandidate = {
  id: string;
  rfqCode: string;
  customerName: string;
  items: readonly unknown[];
  fallbackProfileCode?: string | null;
  dealStatus?: string | null;
};

export type DuplicateQuotationMatch = {
  rfqId: string;
  rfqCode: string;
  matchPercent: number;
  customerSimilarity: number;
  itemMatches: DuplicateItemComparison[];
};

export type DuplicateItemComparison = {
  requestedProductCode: string;
  requestedDescription: string;
  requestedQuantity: number | null;
  requestedQuantityUnit: string;
  matchedProductCode?: string;
  matchedDescription?: string;
  matchedQuantity?: number | null;
  matchedQuantityUnit?: string;
  similarity?: number;
};

function normalizedText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d").toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function editSimilarity(left: string, right: string): number {
  const a = left.replace(/\s/g, "");
  const b = right.replace(/\s/g, "");
  if (a === b) return 1;
  if (!a || !b) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let row = 1; row <= a.length; row++) {
    const current = [row];
    for (let column = 1; column <= b.length; column++) {
      current[column] = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + (a[row - 1] === b[column - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return 1 - previous[b.length] / Math.max(a.length, b.length);
}

export function fuzzyStringSimilarity(left: string, right: string): number {
  const normalizedLeft = normalizedText(left);
  const normalizedRight = normalizedText(right);
  if (!normalizedLeft || !normalizedRight) return 0;
  if (normalizedLeft === normalizedRight) return 1;
  const leftTokens = new Set(normalizedLeft.split(" "));
  const rightTokens = new Set(normalizedRight.split(" "));
  const sharedTokens = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  const tokenDice = 2 * sharedTokens / (leftTokens.size + rightTokens.size);
  return Math.max(editSimilarity(normalizedLeft, normalizedRight), tokenDice);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textValue(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function itemDimensions(item: Record<string, unknown>): [number, number, number] | null {
  const thickness = item.thicknessMm;
  const width = item.widthMm;
  const length = item.lengthMm;
  if (typeof thickness === "number" && Number.isFinite(thickness)
    && typeof width === "number" && Number.isFinite(width)
    && typeof length === "number" && Number.isFinite(length)) {
    return [thickness, width, length];
  }
  const description = [item.productSpec, item.description].map(textValue).join(" ");
  const match = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i.exec(description);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

type ProductHardAttributes = { category: string; finishing: string; wood: string };

function itemIdentity(item: unknown): {
  key: string;
  candidates: string[];
  dimensions: [number, number, number] | null;
  hardAttributes: ProductHardAttributes;
  productCode: string;
  displayDescription: string;
  quantity: number | null;
  quantityUnit: string;
} | null {
  if (!isRecord(item)) return null;
  const code = [item.productCode, item.profileCode, item.skuCode]
    .map(textValue).find(Boolean) ?? "";
  const description = [
    item.productFamily, item.productCategory, item.productSpec, item.description,
    item.finishingOption, item.structureType, item.woodSpecies,
    item.thicknessMm, item.widthMm, item.lengthMm,
  ].map(textValue).filter(Boolean).join(" ");
  const displayDescription = [item.productSpec, item.description].map(textValue).filter(Boolean).join(" · ");
  const candidates = [code, description].filter(Boolean);
  const key = normalizedText(code || description);
  return key ? {
    key,
    candidates,
    dimensions: itemDimensions(item),
    hardAttributes: {
      category: normalizedText(textValue(item.productCategory)),
      finishing: normalizedText(textValue(item.finishingOption)),
      wood: normalizedText(textValue(item.woodSpecies ?? item.woodFaceType)),
    },
    productCode: code || displayDescription,
    displayDescription,
    quantity: typeof item.quantity === "number" && Number.isFinite(item.quantity) ? item.quantity : null,
    quantityUnit: textValue(item.quantityUnit),
  } : null;
}

function distinctItemIdentities(items: readonly unknown[], fallbackProfileCode?: string | null) {
  const identities = new Map<string, NonNullable<ReturnType<typeof itemIdentity>>>();
  for (const item of items) {
    const identity = itemIdentity(item);
    if (identity) identities.set(identity.key, identity);
  }
  if (identities.size === 0 && fallbackProfileCode?.trim()) {
    const code = fallbackProfileCode.trim();
    identities.set(normalizedText(code), {
      key: normalizedText(code), candidates: [code], dimensions: null,
      hardAttributes: { category: "", finishing: "", wood: "" },
      productCode: code, displayDescription: "", quantity: null, quantityUnit: "",
    });
  }
  return [...identities.values()];
}

function itemSimilarity(
  left: NonNullable<ReturnType<typeof itemIdentity>>,
  right: NonNullable<ReturnType<typeof itemIdentity>>,
): number {
  const leftDimensions = left.dimensions;
  const rightDimensions = right.dimensions;
  if (leftDimensions && rightDimensions && leftDimensions.some((value, index) => value !== rightDimensions[index])) return 0;
  for (const key of ["category", "finishing", "wood"] as const) {
    if (left.hardAttributes[key] && right.hardAttributes[key] && left.hardAttributes[key] !== right.hardAttributes[key]) return 0;
  }
  let best = 0;
  for (const leftValue of left.candidates) {
    for (const rightValue of right.candidates) {
      best = Math.max(best, fuzzyStringSimilarity(leftValue, rightValue));
      if (best === 1) return best;
    }
  }
  return best;
}

function matchDistinctItems(requested: ReturnType<typeof distinctItemIdentities>, existing: ReturnType<typeof distinctItemIdentities>) {
  const edges = requested.flatMap((item, requestedIndex) => existing.flatMap((candidate, existingIndex) => {
    const similarity = itemSimilarity(item, candidate);
    return similarity >= ITEM_SIMILARITY_THRESHOLD ? [{ requestedItem: item, existingItem: candidate, requestedIndex, existingIndex, similarity }] : [];
  })).sort((left, right) => right.similarity - left.similarity);
  const matchedRequested = new Set<number>();
  const matchedExisting = new Set<number>();
  const matched = new Map<number, typeof edges[number]>();
  for (const edge of edges) {
    if (matchedRequested.has(edge.requestedIndex) || matchedExisting.has(edge.existingIndex)) continue;
    matchedRequested.add(edge.requestedIndex);
    matchedExisting.add(edge.existingIndex);
    matched.set(edge.requestedIndex, edge);
  }
  return requested.map((item, requestedIndex): DuplicateItemComparison => {
    const match = matched.get(requestedIndex);
    return {
      requestedProductCode: item.productCode,
      requestedDescription: item.displayDescription,
      requestedQuantity: item.quantity,
      requestedQuantityUnit: item.quantityUnit,
      ...(match ? {
        matchedProductCode: match.existingItem.productCode,
        matchedDescription: match.existingItem.displayDescription,
        matchedQuantity: match.existingItem.quantity,
        matchedQuantityUnit: match.existingItem.quantityUnit,
        similarity: match.similarity,
      } : {}),
    };
  });
}

export function findBestDuplicateQuotation(
  customerName: string,
  items: readonly unknown[],
  candidates: readonly DuplicateQuotationCandidate[],
): DuplicateQuotationMatch | null {
  const requestedItems = distinctItemIdentities(items);
  if (!customerName.trim() || requestedItems.length === 0) return null;
  let bestMatch: DuplicateQuotationMatch | null = null;
  for (const candidate of candidates) {
    if (candidate.dealStatus === "WIN" || candidate.dealStatus === "LOST") continue;
    const customerSimilarity = fuzzyStringSimilarity(customerName, candidate.customerName);
    if (customerSimilarity < DUPLICATE_CUSTOMER_SIMILARITY_THRESHOLD) continue;
    const existingItems = distinctItemIdentities(candidate.items, candidate.fallbackProfileCode);
    if (existingItems.length === 0) continue;
    const itemMatches = matchDistinctItems(requestedItems, existingItems);
    const matchPercent = itemMatches.filter((item) => typeof item.similarity === "number").length / requestedItems.length;
    if (matchPercent < ITEM_COVERAGE_THRESHOLD) continue;
    if (!bestMatch || matchPercent > bestMatch.matchPercent
      || (matchPercent === bestMatch.matchPercent && customerSimilarity > bestMatch.customerSimilarity)) {
      bestMatch = { rfqId: candidate.id, rfqCode: candidate.rfqCode, matchPercent, customerSimilarity, itemMatches };
    }
  }
  return bestMatch;
}
