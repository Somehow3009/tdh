import React from "react";
import {
  productReferenceImageGroupLabel,
  productReferenceImagesForCategory,
} from "../../shared/productReferenceImageManifest";

export default function ProductReferenceGallery({
  productCategory,
  compact = false,
  representativeProductCode,
  representativeImageLabel,
  representativeImageIsExact = false,
}: {
  productCategory: string;
  compact?: boolean;
  representativeProductCode?: string;
  representativeImageLabel?: string;
  representativeImageIsExact?: boolean;
}) {
  const images = productReferenceImagesForCategory(productCategory);
  const representativeImage = images.find((image) =>
    image.catalogCode.toLocaleUpperCase("en-US") === representativeProductCode?.trim().toLocaleUpperCase("en-US"));
  const displayedImage = representativeImage ?? images[0];
  const groupLabel = productReferenceImageGroupLabel(productCategory);
  const galleryLabel = groupLabel ? `Ảnh minh họa ${groupLabel}` : "Ảnh minh họa nhóm sản phẩm";
  const imageLabel = representativeImage && representativeImageIsExact
    ? `✓ ${representativeImage.catalogCode}`
    : "";
  const accessibleImageLabel = representativeImage ? representativeImageLabel ?? imageLabel : imageLabel;

  if (!images.length) {
    return compact
      ? <div className="grid h-14 w-14 shrink-0 place-items-center rounded-md border border-slate-200 bg-white px-1 text-center text-[9px] leading-tight text-slate-500"
        aria-label={galleryLabel} title={galleryLabel}>Không có ảnh</div>
      : <div className="rounded-lg border border-dashed border-slate-200 bg-white p-3 text-sm text-slate-500" role="status">
        Chưa có ảnh minh họa trong nguồn cho nhóm sản phẩm này.
      </div>;
  }

  return <div className="min-w-0">
    <div className={`overflow-hidden rounded-lg border border-slate-200 bg-white ${compact ? "w-14 p-1" : "w-full max-w-sm p-2"}`}>
      <div className={`grid place-items-center ${compact ? "h-12" : "h-40"}`}>
        <img src={displayedImage.src} alt={accessibleImageLabel}
          className="h-full w-full object-contain"/>
      </div>
    </div>
    <p className={`mt-1 text-slate-600 ${compact ? "w-14 text-center text-[9px] leading-tight" : "text-xs"}`}
      title={accessibleImageLabel}>{imageLabel}</p>
  </div>;
}
