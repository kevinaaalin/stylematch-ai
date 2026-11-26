import React from "react";
import { Loader2, RefreshCw, Search } from "lucide-react";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Input } from "@/components/ui/input";
import { DEFAULT_ADMIN_OUTPUTS_FILTERS, KIND_OPTIONS, STATUS_OPTIONS } from "./outputFormatters";

const FILTER_SELECT_CLASS = "h-9 rounded-md border border-stone-300 bg-white px-2 text-sm text-stone-800";

/**
 * Filter bar for AdminOutputs; uses IconTooltipButton for search and refresh actions.
 */
export function AdminOutputsFilterBar({
  filters = DEFAULT_ADMIN_OUTPUTS_FILTERS,
  onFiltersChange = () => {},
  onApplyFilters = () => {},
  onSubmit = () => {},
  onRefresh = () => {},
  loading = false,
  itemCount = 0,
  hasMore = false,
}) {
  return (
    <form
      className="flex flex-wrap items-center gap-2 border-b border-stone-200 px-3 py-3 sm:px-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="relative min-w-[12rem] flex-1">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-stone-400" />
        <Input
          value={filters.q}
          onChange={(e) => onFiltersChange({ q: e.target.value })}
          placeholder="搜尋會員、Prompt、案件編號、ID"
          className="h-9 pl-8"
        />
      </div>
      <Input
        value={filters.user}
        onChange={(e) => onFiltersChange({ user: e.target.value })}
        placeholder="會員 Email / 名稱"
        className="h-9 w-44"
      />
      <select
        aria-label="產出類型"
        className={FILTER_SELECT_CLASS}
        value={filters.kind}
        onChange={(e) => onApplyFilters({ kind: e.target.value })}
      >
        {KIND_OPTIONS.map((o) => (
          <option key={o.value || "all"} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <select
        aria-label="狀態"
        className={FILTER_SELECT_CLASS}
        value={filters.status}
        onChange={(e) => onApplyFilters({ status: e.target.value })}
      >
        {STATUS_OPTIONS.map((o) => (
          <option key={o.value || "all"} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-1 text-xs text-stone-500">
        自
        <input
          type="date"
          className={FILTER_SELECT_CLASS}
          value={filters.from}
          onChange={(e) => onApplyFilters({ from: e.target.value })}
        />
      </label>
      <label className="flex items-center gap-1 text-xs text-stone-500">
        至
        <input
          type="date"
          className={FILTER_SELECT_CLASS}
          value={filters.to}
          onChange={(e) => onApplyFilters({ to: e.target.value })}
        />
      </label>
      <IconTooltipButton
        type="submit"
        variant="default"
        size="icon"
        className="h-9 w-9 bg-stone-900 text-white hover:bg-stone-800"
        label="搜尋"
        data-testid="admin-outputs-search-btn"
        icon={<Search className="h-4 w-4" />}
      />
      <IconTooltipButton
        variant="outline"
        size="icon"
        className="h-9 w-9"
        onClick={onRefresh}
        disabled={loading}
        label="重新整理"
        data-testid="admin-outputs-refresh-btn"
        icon={loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
      />
      <span className="ml-auto text-xs text-stone-500">
        已載入 {itemCount} 筆{hasMore ? "（還有更多）" : ""}
      </span>
    </form>
  );
}
