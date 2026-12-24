import assert from "node:assert/strict";
import test from "node:test";
import { getProductReferenceAssets } from "../services/productReferenceImages";
import { generateQuotationPdf, type QuotationPdfData } from "../services/pdfService";

function quotationData(productCode?: string, productFamily = "INDOOR_FLOORING"): QuotationPdfData {
  return {
    rfqCode: "TDSW-2026-TEST",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    customerName: "Công ty An Phát",
    salesOwner: "Sales",
    slaDeadline: null,
    productCategory: productFamily,
    specType: "2_LAYER",
    woodFaceType: "OAK",
    subFramePackage: null,
    areaSqm: 12,
    proposedPriceVnd: 100_000,
    productCode,
    currency: "VND",
    approvalStatus: "APPROVED",
    items: [{
      id: "line-1",
      productCode,
      productFamily,
      productSpec: "13 × 100 × 1200 mm",
      description: "Ván sàn Oak",
      finishingOption: "FINISHED",
      thicknessMm: 13,
      widthMm: 100,
      lengthMm: 1200,
      quantity: 12,
      quantityUnit: "m²",
      baseUnitPrice: 100_000,
      quotedUnitPrice: 100_000,
      subtotalAmountVnd: 1_200_000,
    }],
  };
}

function embeddedImageCount(pdf: Buffer): number {
  return (pdf.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length;
}

test("quotation PDF uses portrait A4 and shows an exact or representative group image in Profile", async () => {
  const assets = await getProductReferenceAssets();
  const productCode = [...assets.productsByCode.keys()][0];
  assert.ok(productCode);

  const [withExactImage, withGroupFallback, withoutGroupImage] = await Promise.all([
    generateQuotationPdf(quotationData(productCode)),
    generateQuotationPdf(quotationData("UNMAPPED-TEST-CODE", "INDOOR_FLOORING")),
    generateQuotationPdf(quotationData("UNMAPPED-TEST-CODE", "GLT")),
  ]);
  const pdfSource = withExactImage.toString("latin1");

  assert.match(pdfSource, /\/MediaBox \[0 0 595\.28 841\.89\]/);
  assert.equal(embeddedImageCount(withExactImage), embeddedImageCount(withGroupFallback));
  assert.ok(embeddedImageCount(withGroupFallback) > embeddedImageCount(withoutGroupImage));
});
