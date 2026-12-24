"use client";

import { useEffect, useState } from "react";

type ImageState = { code: string; status: "loading" | "ready" | "missing" | "error"; url?: string };

export default function ProductReferenceImage({
  productCode,
  token,
  className = "",
}: {
  productCode?: string | null;
  token: string;
  className?: string;
}) {
  const code = productCode?.trim() ?? "";
  const [image, setImage] = useState<ImageState | null>(null);

  useEffect(() => {
    if (!code || !token) {
      setImage(null);
      return;
    }

    const controller = new AbortController();
    let imageUrl: string | undefined;
    setImage({ code, status: "loading" });
    void fetch(`/api/v1/quotations/product-profile-image?code=${encodeURIComponent(code)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).then(async (response) => {
      if (response.status === 404 || response.status === 204) {
        setImage({ code, status: "missing" });
        return;
      }
      if (!response.ok) throw new Error(`Image request failed: ${response.status}`);
      imageUrl = URL.createObjectURL(await response.blob());
      setImage({ code, status: "ready", url: imageUrl });
    }).catch(() => {
      if (!controller.signal.aborted) setImage({ code, status: "error" });
    });

    return () => {
      controller.abort();
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [code, token]);

  if (!code || image?.code !== code) return null;
  if (image.status === "error") {
    return <span role="alert" className="text-xs font-normal text-rose-700">Không tải được ảnh sản phẩm.</span>;
  }
  if (image.status === "loading") {
    return <span role="status" className="text-xs font-normal text-slate-500">Đang tải ảnh sản phẩm…</span>;
  }
  if (image.status === "missing") {
    return <span role="status" className="text-center text-xs font-normal text-slate-500">Chưa có ảnh minh họa cho nhóm sản phẩm này.</span>;
  }
  if (!image.url) return null;

  return <img
    src={image.url}
    alt={`Ảnh minh họa đại diện nhóm sản phẩm ${code}`}
    className={`shrink-0 rounded-md border border-slate-200 bg-white object-contain ${className}`}
  />;
}
