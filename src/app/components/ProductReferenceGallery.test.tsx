import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProductReferenceGallery from "./ProductReferenceGallery";

test("renders only the selected product image and its code label", () => {
  const markup = renderToStaticMarkup(createElement(ProductReferenceGallery, {
    productCategory: "INDOOR_FLOORING",
    representativeProductCode: "INT_03.2",
    representativeImageLabel: "Mã quy cách: INT_03.2",
    representativeImageIsExact: true,
  }));

  assert.equal((markup.match(/<img\b/g) ?? []).length, 1);
  assert.match(markup, /INT_03\.2\.png/);
  assert.match(markup, /✓ INT_03\.2/);
});

test("renders one category representative when the requested code has no image", () => {
  const markup = renderToStaticMarkup(createElement(ProductReferenceGallery, {
    productCategory: "INDOOR_FLOORING",
    representativeProductCode: "OUT_02.1",
  }));

  assert.equal((markup.match(/<img\b/g) ?? []).length, 1);
  assert.match(markup, /INT_01\.png/);
});
