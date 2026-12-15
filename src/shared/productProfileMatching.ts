export type ProductProfileAttributes = {
  productCategory: string;
  productName: string;
  structureType?: string | null;
  woodSpecies?: string | null;
  finishType?: string | null;
  thermalProcess?: string | null;
  constructionVariant?: ProfileConstructionVariant | null;
  thicknessMm?: number | null;
  widthMm?: number | null;
  lengthMm?: number | null;
  coreMaterial?: string | null;
  bomJson?: string | null;
  sourceWorkbook?: string | null;
  sourceRecordCode?: string | null;
  catalogProductCode?: string | null;
};

export type ProfileConstructionVariant = "FULL_WIDTH" | "FULL_WIDTH_FINGER" | "SOLID_BOARD" | "FINGER_JOINT" | "VENEER" | "PROFILE";

const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[đĐ]/g, "d").toLowerCase().trim();

export function normalizeProfileAttribute(value: string | null | undefined): string {
  return value ? fold(value).replace(/[\s_-]+/g, " ") : "";
}

export function profileWoodSpecies(profile: ProductProfileAttributes): string {
  if (profile.woodSpecies?.trim()) return normalizeProfileAttribute(profile.woodSpecies).toUpperCase().replaceAll(" ", "_");
  const name = fold(profile.productName);
  const species = ["white ebony", "cherry burl", "mappa burl", "radiata pine", "birdeyes maple", "birdseye maple",
    "sycamore", "bubinga", "walnut", "mahogany", "ebony", "beech", "louro", "oak", "ash", "spruce", "pine"];
  return species.find((value) => name.includes(value))?.toUpperCase().replaceAll(" ", "_") ?? "__UNSPECIFIED__";
}

export function profileBoardStructure(profile: ProductProfileAttributes): string {
  if (profile.structureType?.trim()) return normalizeProfileAttribute(profile.structureType).toUpperCase().replaceAll(" ", "_");
  let catalogDescription = "";
  if (profile.bomJson) {
    try {
      const parsed = JSON.parse(profile.bomJson) as { catalogProductDescription?: unknown };
      if (typeof parsed.catalogProductDescription === "string") catalogDescription = parsed.catalogProductDescription;
    } catch {
      catalogDescription = "";
    }
  }
  const name = fold(`${profile.productName} ${catalogDescription}`);
  if (/\bsolid\b|nguyen khoi|nguyen thanh/.test(name)) return "SOLID";
  if (/3\s*(lop|layer)|3-layer/.test(name)) return "3_LAYER";
  if (/2\s*(lop|layer)|2-layer/.test(name)) return "2_LAYER";
  if (/plywood|van ep/.test(name)) return "PLYWOOD";
  return "PROFILE_BASED";
}

export function profileDisplayName(profile: Pick<ProductProfileAttributes, "productName"> & Partial<Pick<ProductProfileAttributes, "thicknessMm" | "widthMm" | "lengthMm">>): string {
  const { thicknessMm, widthMm, lengthMm } = profile;
  if (typeof thicknessMm !== "number" || typeof widthMm !== "number") return profile.productName;
  const actualDimensions = typeof lengthMm === "number"
    ? `${thicknessMm}x${widthMm}x${lengthMm}mm`
    : `${thicknessMm}x${widthMm}mm`;
  const dimensionPattern = /\b\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?(?:\s*[x×]\s*\d+(?:\.\d+)?)?\s*mm\b/i;
  return dimensionPattern.test(profile.productName)
    ? profile.productName.replace(dimensionPattern, actualDimensions)
    : `${profile.productName} ${actualDimensions}`;
}

export function profileConstructionVariant(profile: Pick<ProductProfileAttributes, "productName" | "bomJson" | "constructionVariant">): ProfileConstructionVariant {
  if (profile.constructionVariant) return profile.constructionVariant;
  let catalogDescription = "";
  if (profile.bomJson) {
    try {
      const bom = JSON.parse(profile.bomJson) as { catalogProductDescription?: unknown; componentRows?: Array<{ values?: unknown[] }> };
      catalogDescription = [bom.catalogProductDescription, ...(bom.componentRows ?? []).flatMap((row) => row.values ?? [])]
        .filter((value): value is string => typeof value === "string").join(" ");
    } catch {
      catalogDescription = "";
    }
  }
  const name = fold(`${profile.productName} ${catalogDescription}`);
  if (/nguyen mat rong/.test(name) && /finger[\s-]*joint|ghep finger/.test(name)) return "FULL_WIDTH_FINGER";
  if (/nguyen mat rong/.test(name)) return "FULL_WIDTH";
  if (/nguyen thanh|solid board/.test(name)) return "SOLID_BOARD";
  if (/finger[\s-]*joint|ghep finger/.test(name)) return "FINGER_JOINT";
  if (/veneer|van lang/.test(name)) return "VENEER";
  return "PROFILE";
}

export function profileConstructionVariantLabel(variant: ProfileConstructionVariant): string {
  switch (variant) {
    case "FULL_WIDTH": return "Nguyên mặt rộng";
    case "FULL_WIDTH_FINGER": return "Nguyên mặt rộng ghép finger-joint";
    case "SOLID_BOARD": return "Nguyên thanh";
    case "FINGER_JOINT": return "Ghép nối răng lược (finger-joint)";
    case "VENEER": return "Dán ván lạng / veneer";
    case "PROFILE": return "Theo cấu hình sản phẩm";
  }
}

export function profileThermalProcess(profile: Pick<ProductProfileAttributes, "productName" | "bomJson" | "thermalProcess">): string {
  if (profile.thermalProcess === "THERMO_S" || profile.thermalProcess === "THERMO_D") return profile.thermalProcess;
  const thermalMatch = fold(`${profile.productName} ${profile.bomJson ?? ""}`).match(/\bthermo\s*[-]?\s*([sd])\b/);
  return thermalMatch ? `THERMO_${thermalMatch[1].toUpperCase()}` : "NOT_SPECIFIED";
}

export function profileCoreMaterial(profile: ProductProfileAttributes): string {
  if (profile.coreMaterial?.trim()) return profile.coreMaterial;
  if (!profile.bomJson) return "";
  try {
    const parsed = JSON.parse(profile.bomJson) as { componentRows?: Array<{ values?: unknown[] }> };
    const rows = (parsed.componentRows ?? []).map((row) => row.values?.[1])
      .filter((name): name is string => typeof name === "string" && name.trim().length > 0);
    const coreRows = rows.filter((name) => /van nen|de go|cot|plywood|\bh[34]\b/i.test(fold(name)));
    return coreRows.length ? [...new Set(coreRows)].join(" + ") : "Không tách cốt trong dòng BOM nguồn";
  } catch {
    return "Không tách cốt trong dòng BOM nguồn";
  }
}

function sourceIdentity(profile: ProductProfileAttributes): string {
  if (profile.catalogProductCode?.trim()) return normalizeProfileAttribute(profile.catalogProductCode);
  if (profile.sourceRecordCode?.trim()) return normalizeProfileAttribute(profile.sourceRecordCode);
  if (!profile.bomJson) return "";
  try {
    const parsed = JSON.parse(profile.bomJson) as { catalogProductCode?: unknown; sourceCode?: unknown };
    const code = typeof parsed.catalogProductCode === "string" ? parsed.catalogProductCode
      : typeof parsed.sourceCode === "string" ? parsed.sourceCode : "";
    return normalizeProfileAttribute(code);
  } catch {
    return "";
  }
}

/** Match finish-sheet variants without crossing product, core, or source-workbook boundaries. */
export function sameProductProfileFamily(left: ProductProfileAttributes, right: ProductProfileAttributes): boolean {
  if (normalizeProfileAttribute(left.productCategory) !== normalizeProfileAttribute(right.productCategory)
    || normalizeProfileAttribute(left.productName) !== normalizeProfileAttribute(right.productName)
    || normalizeProfileAttribute(left.sourceWorkbook) !== normalizeProfileAttribute(right.sourceWorkbook)
    || profileBoardStructure(left) !== profileBoardStructure(right)
    || profileWoodSpecies(left) !== profileWoodSpecies(right)
    || profileConstructionVariant(left) !== profileConstructionVariant(right)
    || profileThermalProcess(left) !== profileThermalProcess(right)
    || normalizeProfileAttribute(profileCoreMaterial(left)) !== normalizeProfileAttribute(profileCoreMaterial(right))) return false;
  const leftIdentity = sourceIdentity(left);
  const rightIdentity = sourceIdentity(right);
  return !leftIdentity || !rightIdentity || leftIdentity === rightIdentity;
}

export function normalizedFinishType(value: string | null | undefined): string {
  const finish = normalizeProfileAttribute(value);
  if (finish === "none" || finish === "unfinished") return "UNFINISHED";
  if (finish === "finished" || finish === "finished with accessories") return "FINISHED";
  return finish.toUpperCase().replaceAll(" ", "_");
}
