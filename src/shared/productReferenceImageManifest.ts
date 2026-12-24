export const PRODUCT_REFERENCE_IMAGE_FILES: Readonly<Record<string, string>> = Object.freeze({
  INT_01: "INT_01.png",
  "INT_02.3": "INT_02.3.png",
  "INT_03.2": "INT_03.2.png",
  "INT_03.5": "INT_03.5.png",
  "INT_04.2": "INT_04.2.png",
  "INT_04.5": "INT_04.5.png",
  "INT_04.8": "INT_04.8.png",
  "INT_05.2": "INT_05.2.png",
  "INT_05.5": "INT_05.5.png",
  "INT_06.1": "INT_06.1.png",
  "INT_06.2": "INT_06.2.png",
  "OUT_01.1": "OUT_01.1.png",
  "OUT_01.2": "OUT_01.2.png",
  "OUT_02.1": "OUT_02.1.png",
  "OUT_03.1": "OUT_03.1.png",
  "OUT_04.1": "OUT_04.1.png",
  "OUT_05.1": "OUT_05.1.png",
  "OUT_06.1": "OUT_06.1.png",
  OUT_07: "OUT_07.png",
  OUT_08: "OUT_08.png",
  "OUT_09.1": "OUT_09.1.png",
  "OUT_10.1": "OUT_10.1.png",
  OUT_11: "OUT_11.png",
  OUT_12: "OUT_12.png",
  OUT_13: "OUT_13.png",
  OUT_14: "OUT_14.png",
  OUT_15: "OUT_15.png",
});

export type ProductReferenceImageAsset = {
  catalogCode: string;
  src: string;
};

export function productReferenceImagesForCategory(category: string): ProductReferenceImageAsset[] {
  const normalizedCategory = category.trim().toLocaleUpperCase("en-US");
  const prefix = normalizedCategory.startsWith("INDOOR_") ? "INT_"
    : normalizedCategory.startsWith("OUTDOOR_") ? "OUT_" : "";
  if (!prefix) return [];

  return Object.entries(PRODUCT_REFERENCE_IMAGE_FILES)
    .filter(([catalogCode]) => catalogCode.startsWith(prefix))
    .map(([catalogCode, fileName]) => ({ catalogCode, src: `/product-images/${fileName}` }));
}

export function productReferenceImageGroupLabel(category: string): string {
  const normalizedCategory = category.trim().toLocaleUpperCase("en-US");
  if (normalizedCategory.startsWith("INDOOR_")) return "sản phẩm trong nhà";
  if (normalizedCategory.startsWith("OUTDOOR_")) return "sản phẩm ngoài trời";
  return "";
}
