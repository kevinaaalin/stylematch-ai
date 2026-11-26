import React from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { AuthImage } from "./AuthImagePanel";
import { BodyErrorBoundary, MessageBody } from "./OutputMessageBody";
import {
  featureLabel,
  formatTaipei,
  refundSummary,
  relativeTime,
  senderName,
  STATUS_META,
  toDisplayText,
} from "./outputFormatters";

/**
 * Collapsed/expanded list row for an admin output item with status dot, thumbnail, and 已退點 badge.
 */
export function InboxRow({
  item,
  expanded,
  showInlineBody = true,
  read,
  onToggle,
  rowRef = null,
  index = null,
  totalCount = null,
  onPrev = null,
  onNext = null,
  hasMore = false,
  loadingMore = false,
  onLoadMore = null,
  enqueueImageFetch = null,
  loadPriorityImage = undefined,
  onOpenImage = null,
}) {
  const meta = STATUS_META[item.status_group] || STATUS_META.other;
  const snippet = toDisplayText(item.error || item.prompt_summary || item.style) || "";
  const rel = relativeTime(item.created_at);
  const { charged, refunded } = refundSummary(item);
  const showRefundedBadge = item.status_group !== "completed" && refunded;
  const rowHighlightClass = expanded
    ? showInlineBody
      ? "bg-amber-50/40"
      : "border-l-2 border-l-amber-500 bg-amber-50/70"
    : "";

  return (
    <li ref={rowRef} className={`border-b border-stone-200 last:border-0 ${rowHighlightClass}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-stone-50 sm:px-4 ${read ? "" : "font-semibold"}`}
      >
        {expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />}
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${meta.dot}`} title={`${meta.label}（${item.status}）`} />
        <span className="w-28 shrink-0 truncate text-sm text-stone-900 sm:w-40" title={item.member?.email || ""}>
          {senderName(item.member)}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm">
          <span className="text-stone-900">{featureLabel(item)}</span>
          {item.case_code && <span className="ml-1.5 font-mono text-xs text-stone-500">{item.case_code}</span>}
          {snippet && <span className={`ml-2 hidden font-normal sm:inline ${item.error ? "text-rose-600" : "text-stone-500"}`}>— {snippet}</span>}
        </span>
        <Badge variant="outline" className={`hidden shrink-0 md:inline-flex ${meta.badge}`}>
          {meta.label}
        </Badge>
        <span className="hidden w-24 shrink-0 items-center justify-end gap-1 text-right text-xs font-normal md:flex">
          {showRefundedBadge ? (
            <>
              <span className="text-stone-400 line-through">{charged} 點</span>
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 px-1.5 py-0 text-[10px] font-medium text-emerald-700">
                已退點
              </Badge>
            </>
          ) : (
            <span className="text-amber-800">{charged ? `${charged} 點` : "0 點"}</span>
          )}
        </span>
        {item.thumb_url || item.image_url ? (
          <AuthImage
            path={item.thumb_url || item.image_url}
            alt=""
            enqueueImageFetch={enqueueImageFetch}
            className="hidden h-10 w-14 shrink-0 rounded border border-stone-200 sm:flex"
          />
        ) : (
          <span className="hidden h-10 w-14 shrink-0 sm:block" />
        )}
        <span className="w-24 shrink-0 text-right text-xs font-normal text-stone-500 sm:w-32" title={formatTaipei(item.created_at)}>
          {rel || formatTaipei(item.created_at)}
          {rel && <span className="hidden text-[10px] text-stone-400 sm:block">{formatTaipei(item.created_at)}</span>}
        </span>
      </button>
      {expanded && showInlineBody && (
        <BodyErrorBoundary>
          <MessageBody
            item={item}
            index={index}
            totalCount={totalCount}
            onPrev={onPrev}
            onNext={onNext}
            hasMore={hasMore}
            loadingMore={loadingMore}
            onLoadMore={onLoadMore}
            enqueueImageFetch={enqueueImageFetch}
            loadPriorityImage={loadPriorityImage}
            onOpenImage={onOpenImage}
          />
        </BodyErrorBoundary>
      )}
    </li>
  );
}
