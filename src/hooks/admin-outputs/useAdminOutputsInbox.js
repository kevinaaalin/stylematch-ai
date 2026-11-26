import { useCallback, useEffect, useRef, useState } from "react";
import { listAdminOutputs } from "../../api/adminOutputsApi.js";
import { DEFAULT_ADMIN_OUTPUTS_FILTERS } from "../../components/admin-outputs/outputFormatters.js";
import { scrollRowIntoContainer } from "./useIsDesktop.js";

export { DEFAULT_ADMIN_OUTPUTS_FILTERS };

export const ADMIN_OUTPUTS_PAGE_SIZE = 50;

/**
 * State & keyboard navigation hook for the AdminOutputs inbox (filters, cursor paging, selection).
 */
export function useAdminOutputsInbox({
  isAuthenticated = false,
  isAdmin = false,
  isDesktop = false,
  initialFilters = DEFAULT_ADMIN_OUTPUTS_FILTERS,
  pageSize = ADMIN_OUTPUTS_PAGE_SIZE,
} = {}) {
  const [filters, setFilters] = useState(initialFilters);
  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expandedKey, setExpandedKey] = useState("");
  const [readKeys, setReadKeys] = useState(() => new Set());
  const rowRefs = useRef(new Map());
  const listContainerRef = useRef(null);
  const pendingScrollKeyRef = useRef("");
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const setRowRef = useCallback(
    (key) => (el) => {
      if (el) rowRefs.current.set(key, el);
      else rowRefs.current.delete(key);
    },
    [],
  );

  const load = useCallback(
    async ({ append = false, cursor = null, activeFilters } = {}) => {
      setLoading(true);
      setError("");
      try {
        const data = await listAdminOutputs({
          ...(activeFilters || filtersRef.current),
          limit: pageSize,
          cursor: cursor || "",
        });
        const rows = Array.isArray(data?.items) ? data.items : [];
        setItems((prev) => (append ? [...prev, ...rows] : rows));
        setNextCursor(data?.next_cursor || null);
        if (!append) setExpandedKey("");
      } catch (err) {
        setError(err?.message || "載入產出紀錄失敗");
      } finally {
        setLoading(false);
      }
    },
    [pageSize],
  );

  useEffect(() => {
    if (isAuthenticated && isAdmin) {
      load({ activeFilters: filtersRef.current });
    }
    // Initial load only; filters apply on submit / select change.
  }, [isAuthenticated, isAdmin, load]);

  const updateFilters = useCallback((patch) => {
    setFilters((prev) => {
      const next = { ...prev, ...patch };
      filtersRef.current = next;
      return next;
    });
  }, []);

  const applyFilters = useCallback(
    (patch) => {
      const next = { ...filtersRef.current, ...patch };
      filtersRef.current = next;
      setFilters(next);
      load({ activeFilters: next });
    },
    [load],
  );

  const submitFilters = useCallback(() => load({ activeFilters: filtersRef.current }), [load]);

  const refresh = useCallback(() => load({ activeFilters: filtersRef.current }), [load]);

  const loadMore = useCallback(
    () => load({ append: true, cursor: nextCursor, activeFilters: filtersRef.current }),
    [load, nextCursor],
  );

  const toggle = useCallback(
    (key) => {
      setExpandedKey((prev) => {
        const nextKey = prev === key ? "" : key;
        if (nextKey && isDesktop) pendingScrollKeyRef.current = nextKey;
        return nextKey;
      });
      setReadKeys((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));
    },
    [isDesktop],
  );

  const closePreview = useCallback(() => {
    pendingScrollKeyRef.current = "";
    setExpandedKey("");
  }, []);

  const openByIndex = useCallback(
    (targetIndex) => {
      if (targetIndex < 0 || targetIndex >= items.length) return;
      const target = items[targetIndex];
      const targetKey = `${target.kind}:${target.id}`;
      pendingScrollKeyRef.current = targetKey;
      setExpandedKey(targetKey);
      setReadKeys((prev) => (prev.has(targetKey) ? prev : new Set(prev).add(targetKey)));
    },
    [items],
  );

  useEffect(() => {
    if (!expandedKey || pendingScrollKeyRef.current !== expandedKey) return;
    pendingScrollKeyRef.current = "";
    const rowEl = rowRefs.current.get(expandedKey);
    if (!rowEl) return;
    if (isDesktop && listContainerRef.current) {
      scrollRowIntoContainer(listContainerRef.current, rowEl);
    } else {
      rowEl.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }
  }, [expandedKey, isDesktop]);

  useEffect(() => {
    if (!expandedKey || typeof window === "undefined") return undefined;
    const handleKeyDown = (event) => {
      if ((event.defaultPrevented && !event.__iconTooltipDismissed) || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const tag = event.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || event.target?.isContentEditable) return;
      if (event.key === "Escape") {
        if (typeof document !== "undefined" && document.fullscreenElement) return;
        event.preventDefault();
        closePreview();
        return;
      }
      const currentIndex = items.findIndex((item) => `${item.kind}:${item.id}` === expandedKey);
      if (currentIndex < 0) return;
      if (event.key === "ArrowLeft" && currentIndex > 0) {
        event.preventDefault();
        openByIndex(currentIndex - 1);
      } else if (event.key === "ArrowRight" && currentIndex < items.length - 1) {
        event.preventDefault();
        openByIndex(currentIndex + 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [expandedKey, items, openByIndex, closePreview]);

  return {
    filters,
    items,
    nextCursor,
    hasMore: Boolean(nextCursor),
    loading,
    error,
    expandedKey,
    readKeys,
    listContainerRef,
    setRowRef,
    load,
    updateFilters,
    applyFilters,
    submitFilters,
    refresh,
    loadMore,
    toggle,
    closePreview,
    openByIndex,
  };
}
