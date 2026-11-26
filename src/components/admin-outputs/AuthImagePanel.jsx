import React, { useEffect, useRef, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import IconTooltipButton from "@/components/IconTooltipButton";

// Admin images need the bearer header, so they stream as blobs into object URLs (never public URLs).
// `lazy`: wait until the element scrolls into view before fetching.
export function AuthImage({ path, alt, className, lazy = true, enqueueImageFetch = null }) {
  const holderRef = useRef(null);
  const [visible, setVisible] = useState(!lazy);
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (visible || !holderRef.current) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(holderRef.current);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || !path || typeof enqueueImageFetch !== "function") return undefined;
    let revoked = false;
    let objectUrl = "";
    setSrc("");
    setError("");
    const job = enqueueImageFetch(path, { priority: !lazy });
    job.promise
      .then((url) => {
        if (revoked) URL.revokeObjectURL(url);
        else {
          objectUrl = url;
          setSrc(url);
        }
      })
      .catch((err) => {
        if (!revoked) setError(err?.message || "圖片載入失敗");
      });
    return () => {
      revoked = true;
      job.cancel();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [visible, path, lazy, enqueueImageFetch]);

  return (
    <div ref={holderRef} className={`flex items-center justify-center overflow-hidden bg-stone-100 ${className || ""}`}>
      {src ? (
        <img src={src} alt={alt} loading={lazy ? "lazy" : "eager"} decoding="async" className="h-full w-full object-contain" />
      ) : error ? (
        <span className="px-1 text-center text-[10px] text-rose-600">{error}</span>
      ) : visible ? (
        <Loader2 className="h-4 w-4 animate-spin text-stone-400" />
      ) : null}
    </div>
  );
}

/** Before/After authenticated image panel with an icon-only "open in new tab" trigger. */
export function ImagePanel({
  title,
  path,
  alt,
  compact = false,
  enqueueImageFetch = null,
  onOpenImage = null,
}) {
  return (
    <figure className="space-y-1.5">
      <figcaption className="flex items-center justify-between text-xs font-semibold text-stone-600">
        <span>{title}</span>
        <IconTooltipButton
          variant="ghost"
          size="icon"
          onClick={() => onOpenImage?.(path)}
          label="開新分頁看原圖"
          className="h-7 w-7 text-amber-700 hover:bg-amber-50 hover:text-amber-800"
          icon={<ExternalLink className="h-3.5 w-3.5" />}
        />
      </figcaption>
      <AuthImage
        path={path}
        alt={alt}
        lazy={false}
        enqueueImageFetch={enqueueImageFetch}
        className={`w-full rounded-md border border-stone-200 ${compact ? "h-[24vh] min-h-[170px] max-h-[240px]" : "aspect-[4/3]"}`}
      />
    </figure>
  );
}
