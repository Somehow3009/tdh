import { PRODUCT_REFERENCE_IMAGE_FILES } from "../../shared/productReferenceImageManifest";
import { confirmedTdswLengthRange, type TdswProductSpecification } from "../../shared/tdswProductSpecifications";

type CostingProfileSpecificationSource = {
  productCategory: string;
  productName: string;
  thicknessMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
  woodSpecies: string | null;
  sourceWorkbook: string;
  sourceWorksheet: string;
  sourceRow: number;
  bomJson: string;
};

export function tdswSpecificationsFromCostingProfiles(
  profiles: CostingProfileSpecificationSource[],
): TdswProductSpecification[] {
  const specifications = new Map<string, TdswProductSpecification>();
  for (const profile of profiles) {
    let catalogProductCode: unknown;
    try {
      const metadata = JSON.parse(profile.bomJson) as { catalogProductCode?: unknown };
      catalogProductCode = metadata.catalogProductCode;
    } catch {
      continue;
    }
    if (typeof catalogProductCode !== "string" || !/^(INT|OUT)_\d+(?:\.\d+)?$/i.test(catalogProductCode.trim())) continue;

    const productCode = catalogProductCode.trim().toLocaleUpperCase("en-US");
    const key = [productCode, profile.productCategory, profile.thicknessMm, profile.widthMm, profile.lengthMm,
      profile.woodSpecies ?? "", profile.productName].join("|");
    if (specifications.has(key)) continue;

    const imageCode = PRODUCT_REFERENCE_IMAGE_FILES[productCode] ? productCode : null;
    specifications.set(key, {
      productCode,
      productName: profile.productName,
      productCategory: profile.productCategory,
      thicknessMm: profile.thicknessMm,
      finishedWidthMm: profile.widthMm,
      overallWidthMm: null,
      lengthSpecification: profile.lengthMm === null
        ? confirmedTdswLengthRange(productCode, profile.productCategory)
        : String(profile.lengthMm / 1_000),
      woodMaterial: profile.woodSpecies ?? "",
      finishLayer: "",
      treatment: "",
      surfaceOptions: [],
      imageCode,
      imageSrc: imageCode ? `/product-images/${PRODUCT_REFERENCE_IMAGE_FILES[imageCode]}` : null,
      sourceWorksheet: profile.sourceWorksheet,
      sourceRow: profile.sourceRow,
    });
  }
  return [...specifications.values()];
}
