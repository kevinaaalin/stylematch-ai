import React from "react";
import { InboxRow } from "./InboxRow";
import { BodyErrorBoundary, MessageBody } from "./OutputMessageBody";

/**
 * Renders either the desktop pinned-top preview + scrollable list split or the mobile inline accordion list.
 */
export function AdminOutputsBrowser({
  items = [],
  loading = false,
  expandedKey = "",
  isDesktop = false,
  readKeys = null,
  onToggle = () => {},
  onClose = () => {},
  onSelectIndex = () => {},
  hasMore = false,
  onLoadMore = null,
  setRowRef = null,
  listContainerRef = null,
  enqueueImageFetch = null,
  loadPriorityImage = undefined,
  onOpenImage = null,
}) {
  const expandedIndex = expandedKey ? items.findIndex((item) => `${item.kind}:${item.id}` === expandedKey) : -1;
  const expandedItem = expandedIndex >= 0 ? items[expandedIndex] : null;
  const showDesktopPreview = Boolean(isDesktop && expandedItem);

  return (
    <>
      {showDesktopPreview && (
        <section
          aria-label="桌面版產出預覽"
          data-testid="admin-outputs-desktop-preview"
          className="border-b border-stone-200 bg-white shadow-xs lg:sticky lg:top-16 lg:z-20 lg:max-h-[44vh] lg:overflow-y-auto"
        >
          <BodyErrorBoundary key={`${expandedItem.kind}:${expandedItem.id}`}>
            <MessageBody
              item={expandedItem}
              compactDesktop
              index={expandedIndex}
              totalCount={items.length}
              onPrev={() => onSelectIndex(expandedIndex - 1)}
              onNext={() => onSelectIndex(expandedIndex + 1)}
              onClose={onClose}
              hasMore={hasMore}
              loadingMore={loading}
              onLoadMore={onLoadMore}
              enqueueImageFetch={enqueueImageFetch}
              loadPriorityImage={loadPriorityImage}
              onOpenImage={onOpenImage}
            />
          </BodyErrorBoundary>
        </section>
      )}

      {items.length === 0 && !loading ? (
        <p className="px-4 py-12 text-center text-sm text-stone-500">沒有符合條件的產出紀錄。</p>
      ) : (
        <div
          ref={listContainerRef}
          data-testid={showDesktopPreview ? "admin-outputs-desktop-list" : "admin-outputs-list"}
          className={showDesktopPreview ? "lg:max-h-[32vh] lg:min-h-[220px] lg:overflow-y-auto" : ""}
        >
          <ul>
            {items.map((item, index) => {
              const key = `${item.kind}:${item.id}`;
              return (
                <InboxRow
                  key={key}
                  item={item}
                  expanded={expandedKey === key}
                  showInlineBody={!isDesktop}
                  read={readKeys?.has?.(key) ?? false}
                  onToggle={() => onToggle(key)}
                  rowRef={setRowRef ? setRowRef(key) : null}
                  index={index}
                  totalCount={items.length}
                  onPrev={() => onSelectIndex(index - 1)}
                  onNext={() => onSelectIndex(index + 1)}
                  hasMore={hasMore}
                  loadingMore={loading}
                  onLoadMore={onLoadMore}
                  enqueueImageFetch={enqueueImageFetch}
                  loadPriorityImage={loadPriorityImage}
                  onOpenImage={onOpenImage}
                />
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}
