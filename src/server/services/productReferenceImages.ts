import { readFile } from "node:fs/promises";
import path from "node:path";
import { PRODUCT_REFERENCE_IMAGE_FILES } from "./productReferenceImageManifest";

export type ProductReferenceImage = {
  buffer: Buffer;
  base64: string;
  extension: "png" | "jpeg" | "gif";
};

type ProductReferenceAssets = {
  companyLogo: ProductReferenceImage;
  logo: ProductReferenceImage;
  productsByCode: Map<string, ProductReferenceImage>;
};

let assetsPromise: Promise<ProductReferenceAssets> | undefined;

async function readBundledImage(fileName: string): Promise<ProductReferenceImage> {
  const extension = path.extname(fileName).slice(1);
  if (extension !== "png" && extension !== "jpeg" && extension !== "gif") {
    throw new Error(`Unsupported bundled product image format: ${fileName}`);
  }
  const imagePath = path.resolve(process.cwd(), "public", "product-images", fileName);
  const buffer = await readFile(imagePath);
  return { buffer, base64: buffer.toString("base64"), extension };
}

async function loadProductReferenceAssets(): Promise<ProductReferenceAssets> {
  const [companyLogo, logo, productEntries] = await Promise.all([
    readBundledImage("company.png"),
    readBundledImage("td-shieldwood.png"),
    Promise.all(Object.entries(PRODUCT_REFERENCE_IMAGE_FILES).map(async ([code, fileName]) =>
      [code, await readBundledImage(fileName)] as const)),
  ]);
  return { companyLogo, logo, productsByCode: new Map(productEntries) };
}

export function getProductReferenceAssets(): Promise<ProductReferenceAssets> {
  assetsPromise ??= loadProductReferenceAssets();
  return assetsPromise;
}

export function hasProductReferenceImage(productCode?: string): boolean {
  return Boolean(productCode?.trim()
    && PRODUCT_REFERENCE_IMAGE_FILES[productCode.trim().toLocaleUpperCase("en-US")]);
}

export function resolveProductReferenceCode(productCode?: string, profileCatalogProductCode?: string): string | undefined {
  if (hasProductReferenceImage(productCode)) return productCode;
  if (hasProductReferenceImage(profileCatalogProductCode)) return profileCatalogProductCode;
  return productCode ?? profileCatalogProductCode;
}

export async function getProductReferenceImage(productCode?: string): Promise<ProductReferenceImage | undefined> {
  if (!productCode?.trim()) return undefined;
  const assets = await getProductReferenceAssets();
  return assets.productsByCode.get(productCode.trim().toLocaleUpperCase("en-US"));
}
