"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Run } from "@/api/hooks/boqs";
import { useLog, type LogFilters } from "@/api/hooks/sheet";
import { NativeSelect } from "@/components/native-select";
import { Input } from "@/components/ui/input";
import { useEngineMessage } from "@/i18n/engine-message";
import { cn } from "@/lib/utils";
import { InlineError } from "@/components/errors/inline-error";
import { VirtualRows } from "@/components/virtual-rows";

const STAGES = ["parse", "names", "measure", "match", "quantity", "derived", "manual", "classify", "decision", "summary"] as const;
const LEVELS = ["info", "detail", "warning"] as const;
const LOG_GRID = "grid grid-cols-[3.5rem_7rem_minmax(0,1fr)_12rem] gap-2 px-1";

/** S12e: the run's calculation log, paged and filtered on the server (F06 §9). */
export function LogTab({ run }: { run: Run | undefined }) {
  const t = useTranslations("boqs.log");
  const engineMessage = useEngineMessage();
  const [filters, setFilters] = useState<LogFilters>({});
  const log = useLog(run?.id, filters);
  const set = (key: keyof LogFilters, value: string) => setFilters((f) => ({ ...f, [key]: value.trim() || undefined }));
  if (!run) return <p className="text-muted-foreground">{t("noRun")}</p>;
  const items = log.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="flex flex-col gap-4" data-testid="log-tab">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="label-caps text-muted-foreground">{t("stage")}</span>
          <NativeSelect value={filters.stage ?? ""} onChange={(e) => set("stage", e.target.value)} data-testid="log-stage">
            <option value="">{t("all")}</option>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {t(`stages.${s}`)}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-muted-foreground">{t("level")}</span>
          <NativeSelect value={filters.level ?? ""} onChange={(e) => set("level", e.target.value)} data-testid="log-level">
            <option value="">{t("all")}</option>
            {LEVELS.map((s) => (
              <option key={s} value={s}>
                {t(`levels.${s}`)}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-muted-foreground">{t("filterLine")}</span>
          <Input defaultValue="" onBlur={(e) => set("lineKey", e.target.value)} onKeyDown={(e) => e.key === "Enter" && set("lineKey", e.currentTarget.value)} data-testid="log-line" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-muted-foreground">{t("filterGuid")}</span>
          <Input defaultValue="" onBlur={(e) => set("guid", e.target.value)} onKeyDown={(e) => e.key === "Enter" && set("guid", e.currentTarget.value)} />
        </label>
      </div>
      {log.isError && (
        <InlineError error={log.error} onRetry={() => log.refetch()} />
      )}
      {log.data && items.length === 0 && <p className="text-muted-foreground">{t("empty")}</p>}
      {/* Review C-57: the log is a virtual list as tall as the window, its header sticky, more pages as you scroll. */}
      {items.length > 0 && (
        <VirtualRows
          testId="log-table"
          items={items}
          rowKey={(e) => e.seq}
          hasMore={log.hasNextPage}
          loadingMore={log.isFetchingNextPage}
          onMore={() => void log.fetchNextPage()}
          header={
            <div className={cn(LOG_GRID, "label-caps py-1 text-muted-foreground")}>
              <span role="columnheader" className="text-right">{t("seq")}</span>
              <span role="columnheader">{t("stage")}</span>
              <span role="columnheader">{t("message")}</span>
              <span role="columnheader">{t("lineKey")}</span>
            </div>
          }
          renderRow={(e) => (
            <div className={cn(LOG_GRID, "border-b border-border py-1")} data-testid="log-entry">
              <span role="cell" className="text-right tabular-nums text-muted-foreground">{e.seq}</span>
              <span role="cell">{t.has(`stages.${e.stage}`) ? t(`stages.${e.stage}`) : e.stage}</span>
              <span role="cell" className={cn(e.level === "warning" && "border-l-2 border-[var(--status-attention)] pl-2", e.level === "detail" && "text-muted-foreground")}>{engineMessage(e).text}</span>
              <span role="cell" className="truncate text-muted-foreground" title={e.guid}>{e.lineKey ?? e.ruleId ?? ""}</span>
            </div>
          )}
        />
      )}
    </div>
  );
}
