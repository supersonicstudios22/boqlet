"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/**
 * A long list that renders only the rows in view (review C-57): its own scroll container, as tall as the viewport
 * below `offsetTop`, a sticky header, "N entries" (and "loading more" while the next page comes), and the next
 * page asked for as the end comes into view. Rows are measured, so a wrapped message takes the room it needs.
 */
export function VirtualRows<T>({ items, rowKey, header, renderRow, estimate = 32, hasMore, loadingMore, onMore, className, testId }: {
  items: T[];
  rowKey: (item: T, index: number) => string | number;
  header?: ReactNode;
  renderRow: (item: T) => ReactNode;
  estimate?: number;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  className?: string;
  testId?: string;
}) {
  const t = useTranslations("common.virtualRows");
  const scroller = useRef<HTMLDivElement>(null);
  // Like TanStack Table, the virtualizer returns functions the React Compiler can't memoise (as in the sheet).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({ count: items.length, getScrollElement: () => scroller.current, estimateSize: () => estimate, overscan: 12 });
  const rows = virtualizer.getVirtualItems();
  const last = rows.at(-1)?.index ?? -1;
  useEffect(() => {
    if (hasMore && !loadingMore && last >= items.length - 20) onMore?.();
  }, [last, items.length, hasMore, loadingMore, onMore]);
  return (
    <div className={cn("flex min-h-0 flex-col gap-1", className)} data-testid={testId}>
      <div ref={scroller} tabIndex={0} role="region" aria-label={t("label")} className="max-h-[calc(100dvh-14rem)] min-h-48 overflow-y-auto border-y border-border">
        {header && <div className="sticky top-0 z-10 border-b border-border bg-background">{header}</div>}
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {rows.map((v) => (
            <div key={rowKey(items[v.index]!, v.index)} ref={virtualizer.measureElement} data-index={v.index} className="absolute left-0 top-0 w-full" style={{ transform: `translateY(${v.start}px)` }}>
              {renderRow(items[v.index]!)}
            </div>
          ))}
        </div>
      </div>
      <p className="text-muted-foreground tabular-nums" data-testid={testId ? `${testId}-count` : undefined}>
        {hasMore ? t("loadedSoFar", { n: items.length }) : t("all", { n: items.length })}
        {loadingMore ? ` ${t("loadingMore")}` : ""}
      </p>
    </div>
  );
}
