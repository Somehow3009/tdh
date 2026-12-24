import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import {
  productReferenceImageGroupLabel,
  productReferenceImagesForCategory,
} from "./productReferenceImageManifest";

test("indoor sales categories show bundled INT images without needing a catalog profile", () => {
  const flooringImages = productReferenceImagesForCategory("INDOOR_FLOORING");
  const wallImages = productReferenceImagesForCategory("INDOOR_WALL_CEILING");

  assert.equal(flooringImages.length, 11);
  assert.deepEqual(wallImages, flooringImages);
  assert.ok(flooringImages.every((image) => image.src.startsWith("/product-images/INT_")));
  assert.equal(productReferenceImageGroupLabel("INDOOR_FLOORING"), "sản phẩm trong nhà");
});

test("outdoor sales categories show bundled OUT images and unsupported groups stay empty", () => {
  const deckingImages = productReferenceImagesForCategory("OUTDOOR_DECKING");
  const wallImages = productReferenceImagesForCategory("OUTDOOR_WALL");

  assert.equal(deckingImages.length, 16);
  assert.deepEqual(wallImages, deckingImages);
  assert.ok(deckingImages.every((image) => image.src.startsWith("/product-images/OUT_")));
  assert.equal(productReferenceImagesForCategory("GLT").length, 0);
  assert.equal(productReferenceImageGroupLabel("OUTDOOR_DECKING"), "sản phẩm ngoài trời");
});

test("every category image points to an asset bundled in public", () => {
  const images = [
    ...productReferenceImagesForCategory("INDOOR_FLOORING"),
    ...productReferenceImagesForCategory("OUTDOOR_DECKING"),
  ];

  assert.ok(images.every((image) => existsSync(resolve(process.cwd(), "public", image.src.replace(/^\/+/, "")))));
});
