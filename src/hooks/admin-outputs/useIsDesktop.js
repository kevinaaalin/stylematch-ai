import { useEffect, useState } from "react";

const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";

function readIsDesktop() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return Boolean(window.matchMedia(DESKTOP_MEDIA_QUERY)?.matches);
}

/**
 * Tracks whether the viewport meets the desktop (`>= 1024px`) breakpoint; safe in SSR/Node tests.
 */
export function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(readIsDesktop);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const media = window.matchMedia(DESKTOP_MEDIA_QUERY);
    if (!media) return undefined;
    const update = () => setIsDesktop(Boolean(media.matches));
    update();
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    }
    media.addListener?.(update);
    return () => media.removeListener?.(update);
  }, []);

  return isDesktop;
}

/**
 * Scroll `rowEl` into view inside `container` without scrolling the outer document.
 */
export function scrollRowIntoContainer(container, rowEl) {
  if (!container || !rowEl) return;
  const containerRect = container.getBoundingClientRect();
  const rowRect = rowEl.getBoundingClientRect();
  if (rowRect.top < containerRect.top) {
    container.scrollTop -= containerRect.top - rowRect.top;
  } else if (rowRect.bottom > containerRect.bottom) {
    container.scrollTop += rowRect.bottom - containerRect.bottom;
  }
}
