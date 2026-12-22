import ExcelJS from "exceljs";
import path from "node:path";

export type ProductReferenceImage = {
  buffer: Buffer;
  base64: string;
  extension: "png" | "jpeg" | "gif";
};

type ProductReferenceAssets = {
  logo: ProductReferenceImage;
  productsByCode: Map<string, ProductReferenceImage>;
};

let assetsPromise: Promise<ProductReferenceAssets> | undefined;

function getImage(workbook: ExcelJS.Workbook, imageId: number): ProductReferenceImage {
  const image = workbook.getImage(imageId);
  if (!image.buffer || !["png", "jpeg", "gif"].includes(image.extension)) {
    throw new Error(`Unsupported product reference image ${imageId}`);
  }
  const buffer = Buffer.from(image.buffer);
  return { buffer, base64: buffer.toString("base64"), extension: image.extension };
}

function cellText(value: ExcelJS.CellValue): string {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (value && typeof value === "object" && "richText" in value) {
    return value.richText.map((part) => part.text).join("").trim();
  }
  return "";
}

async function loadProductReferenceAssets(): Promise<ProductReferenceAssets> {
  const workbookPath = path.resolve(process.cwd(), "docs", "qa", "2026_Bang quy cách TD SHIELDWOOD.xlsx");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(workbookPath);
  const outdoorSheet = workbook.getWorksheet("TDSW - OUTDOOR");
  const interiorSheet = workbook.getWorksheet("TDSW - INTERIOR (new)");
  if (!outdoorSheet || !interiorSheet) {
    throw new Error("Required product reference sheets are missing from the specification workbook");
  }

  const logoAnchor = outdoorSheet.getImages().find((image) =>
    image.range.tl.nativeRow < 3 && image.range.tl.nativeCol === 0);
  if (!logoAnchor) throw new Error("TD Shieldwood logo was not found in the specification workbook");
  const logo = getImage(workbook, Number(logoAnchor.imageId));

  const productsByCode = new Map<string, ProductReferenceImage>();
  const ambiguousCodes = new Set<string>();
  for (const sheet of [outdoorSheet, interiorSheet]) {
    for (const anchor of sheet.getImages()) {
      if (anchor.range.tl.nativeCol !== 6) continue;
      const code = cellText(sheet.getCell(anchor.range.tl.nativeRow + 1, 1).value).toLocaleUpperCase("en-US");
      if (!code) continue;
      const image = getImage(workbook, Number(anchor.imageId));
      const existing = productsByCode.get(code);
      if (existing && !existing.buffer.equals(image.buffer)) {
        productsByCode.delete(code);
        ambiguousCodes.add(code);
      } else if (!ambiguousCodes.has(code)) {
        productsByCode.set(code, image);
      }
    }
  }

  return { logo, productsByCode };
}

export function getProductReferenceAssets(): Promise<ProductReferenceAssets> {
  assetsPromise ??= loadProductReferenceAssets();
  return assetsPromise;
}

export async function getProductReferenceImage(productCode?: string): Promise<ProductReferenceImage | undefined> {
  if (!productCode?.trim()) return undefined;
  const assets = await getProductReferenceAssets();
  return assets.productsByCode.get(productCode.trim().toLocaleUpperCase("en-US"));
}
