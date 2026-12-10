"use client";

import { StatusTag } from "@/components/ui/status-tag";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { Download, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Param } from "@ifc-boq/types";
import { saveFile } from "@/api/hooks/exports";
import { publicExport, usePublicLine, usePublicLines, usePublicShare } from "@/api/hooks/shares";
import type { RunLine } from "@/api/hooks/sheet";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Wordmark } from "@/components/shell/logo";
import { PublicHeader } from "@/components/shell/public-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LineDetailBody } from "@/features/boq-sheet/line-detail";
import { lexicon } from "@/features/library/lib/readable";
import { LazyModelViewer } from "@/features/viewer/lazy-viewer";
import { BoqFormatProvider, useBoqFormat, type BoqFormatSettings } from "@/i18n/boq-format";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { codeSystemOf, GROUP_STOREY, groupPath, isBuiltInGrouping, MANUAL_LINES, SEVERAL_STOREYS, storeysOf } from "@/features/boq-sheet/model";
import { ShareTable, type ShareGroup } from "./share-table";
import { isApiError } from "@/api/errors";
import { usePageTitle } from "@/lib/page-title";
import { safeFileName } from "@/lib/file-name";

/** The line's text in the grouping system (P14 item text), else the rule set's. */
const textOf = (l: RunLine, system: string | undefined) => (system ? l.codes[system]?.text : undefined) ?? l.description;

/**
 * S35 `/s/{token}` (F18 §2): a share link opened with no account. The firm, project, BoQ, version and run
 * date (WORKING unless it is a saved version), the sheet read-only with grouping and search, the line
 * detail and the 3D view and the Excel as the link includes. Nothing else of the firm's (BR-56).
 */
export function PublicSharePage({ token }: { token: string }) {
  const t = useTranslations("shares.public");
  const tl = useTranslations("library");
  const message = useErrorMessage();
  const share = usePublicShare(token);
  // BoQ values and the run date in the firm's format (TF-021, `PublicShare.numberFormat` / `dateFormat`;
  // optional: the defaults where the API doesn't send them). The line detail inside gets them too.
  const firm = share.data;
  usePageTitle(1, firm?.boqName, firm?.firmName);
  const formats = useMemo<BoqFormatSettings | null>(
    () => (firm ? { numberFormat: firm.numberFormat ?? undefined, dateFormat: firm.dateFormat ?? undefined } : null),
    [firm],
  );
  const format = useBoqFormat(formats ?? undefined);
  const shown = !!share.data?.revisionLabel;
  const lines = usePublicLines(token, shown);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const detail = usePublicLine(token, share.data?.include.lineDetail ? selected : null);
  // TF-158: each line opens by keyboard (a button in its description cell); focus goes into the detail
  // when a line is opened from the sheet, and back to that line when the detail closes.
  const lineButtons = useRef(new Map<string, HTMLButtonElement>());
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const focusDetail = useRef(false);
  const selectedLine = selected ? lines.data?.find((l) => l.key === selected) : undefined;
  const detailShown = !!(selected && (detail.data || (detail.isError && selectedLine)));
  useEffect(() => {
    if (detailShown && focusDetail.current) {
      focusDetail.current = false;
      detailHeading.current?.focus();
    }
  }, [detailShown, selected]);
  const openLine = (key: string) => {
    focusDetail.current = true;
    setSelected(key);
  };
  const closeDetail = () => {
    const key = selected;
    setSelected(null);
    if (key) lineButtons.current.get(key)?.focus();
  };
  // Escape closes the detail, as on the app's sheet (QA BUG-093); not while typing in a field (the search).
  useEffect(() => {
    if (!detailShown || !selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || (e.target instanceof HTMLElement && e.target.closest("input, select, textarea"))) return;
      setSelected(null);
      lineButtons.current.get(selected)?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [detailShown, selected]);
  const excel = useMutation({ mutationFn: async () => saveFile(await publicExport(token), safeFileName(`${share.data?.boqName ?? "boq"}_${share.data?.revisionLabel ?? ""}.xlsx`)), onError: () => {} });
  // The grouping: the link's (a classification, or review E-28's `~storey` / `~rule`), else the run's first
  // classification, else by storey when the lines have storeys, as the app's sheet (review C-07).
  const hasStoreys = useMemo(() => (lines.data ?? []).some((l) => storeysOf(l.location).length > 0), [lines.data]);
  const grouping = share.data?.include.groupBy ?? share.data?.systems?.[0]?.id ?? (hasStoreys ? GROUP_STOREY : undefined);
  // Codes and item texts come from a classification: the grouping one, or the first under a built-in grouping.
  const system = codeSystemOf(grouping ?? null, share.data?.systems ?? []) ?? undefined;
  const ruleLabels = useMemo(() => new Map(Object.entries(share.data?.ruleLabels ?? {})), [share.data?.ruleLabels]);
  // Review C-25: the run's setting labels and model names, so the detail reads like the app's (never ids).
  // The share sends no setting values: a step's value comes from the line's trace.
  const slots = useMemo(() => Object.fromEntries(Object.entries(share.data?.slots ?? {}).map(([k, v]) => [k, { ...v, value: undefined } as unknown as Param])), [share.data?.slots]);
  const lex = useMemo(() => lexicon(slots, (name) => (tl.has(`names.${name}.label`) ? tl(`names.${name}.label`) : name)), [slots, tl]);
  // Review E-28: a model is its place in the share ("1", "2", …), as the traces' `elements[].model` name it.
  const modelNames = useMemo(() => new Map((share.data?.models ?? []).map((m) => [String(m.model), m.name])), [share.data?.models]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (lines.data ?? []).filter((l) => !term || textOf(l, system).toLowerCase().includes(term) || l.description.toLowerCase().includes(term) || Object.values(l.codes).some((c) => c.code.toLowerCase().includes(term)) || !!l.positionNo?.toLowerCase().includes(term));
  }, [lines.data, q, system]);
  const groups = useMemo(() => {
    const out = new Map<string, ShareGroup>();
    const builtIn = isBuiltInGrouping(grouping);
    for (const l of filtered) {
      const top = grouping ? groupPath(l, grouping, ruleLabels)[0] : undefined;
      const key = top?.code ?? "";
      // Review E-28: a storey or rule section is named, not numbered; the built-in sections say what they are.
      const label = !builtIn
        ? undefined
        : key === ""
          ? (grouping === GROUP_STOREY ? t("noStorey") : "—")
          : key === SEVERAL_STOREYS
            ? t("severalStoreys")
            : key === MANUAL_LINES
              ? t("manualLines")
              : (top?.title ?? key);
      const g = out.get(key) ?? { code: key, title: top?.title ?? "", label, lines: [] };
      g.lines.push(l);
      out.set(key, g);
    }
    return [...out.values()];
  }, [filtered, grouping, ruleLabels, t]);
  const models = useMemo(
    () =>
      (share.data?.include.viewer ? (share.data?.models ?? []) : []).map((m) => ({
        versionId: String(m.model),
        traceId: String(m.model),
        label: m.name || t("viewerModel", { n: m.model }),
      })),
    [share.data?.include.viewer, share.data?.models, t],
  );

  // A link revoked, expired or never made answers 404: "no longer available". Anything else (the
  // network, a rate limit, the server) is not the link's fault: say so and offer to try again (TF-017).
  if (share.isError && !(isApiError(share.error) && (share.error.status === 404 || share.error.status === 410))) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col justify-center gap-3 p-8" data-testid="share-error">
        <InlineError error={share.error} onRetry={() => share.refetch()} />
      </main>
    );
  }
  if (share.isError) {
    return (
      <>
        <PublicHeader />
        <main className="mx-auto flex min-h-[60vh] w-full max-w-3xl flex-col justify-center gap-3 px-6 py-8" data-testid="share-gone">
          <h1 className="display text-[28px] leading-[1.1]">{t("gone")}</h1>
          <p className="max-w-[60ch] text-muted-foreground">{t("goneHint")}</p>
        </main>
      </>
    );
  }
  if (!share.data) return <LoadingLines className="mx-auto max-w-[1400px] p-6" />;
  const s = share.data;
  const working = s.revisionStatus !== null && s.revisionStatus !== "issued";

  return (
    <BoqFormatProvider settings={formats}>
    <main id="main" className="mx-auto flex max-w-[1400px] flex-col gap-6 p-4 sm:p-6" data-testid="public-share" data-working={working ? "true" : "false"}>
      {/* The share page's header (review C-27, P66): the wordmark, the firm and project in a mono label, the BoQ
          in display type; below it the calm sheet. The signed-out pages' fixed light look, no colour block. */}
      <header className="flex flex-wrap items-stretch gap-x-6 gap-y-4 border-b border-border pb-5" data-testid="share-header">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Wordmark className="self-start text-[20px]" />
          <span className="label-caps text-muted-foreground">
            {s.firmName} · {s.projectName}
          </span>
          <h1 className="display text-[28px] leading-[1.1] break-words sm:text-[36px]" data-testid="share-title">
            {s.boqName}
          </h1>
          {shown && (
            <p className="flex flex-wrap items-center gap-2">
              <span className="label-caps rounded-[var(--radius)] border border-foreground px-1" data-testid="share-version">
                {t("saved", { label: s.revisionLabel! })}
              </span>
              {s.runAt && <span className="text-muted-foreground">{t("run", { date: format.dateTime(new Date(s.runAt), { dateStyle: "medium", timeStyle: "short" }) })}</span>}
            </p>
          )}
        </div>
        {shown && s.include.excel && (
          <Button variant="outline" className="self-end" onClick={() => excel.mutate()} disabled={excel.isPending} data-testid="share-excel">
            <Download aria-hidden />
            {t("excel")}
          </Button>
        )}
      </header>
      {excel.error ? (
        <p role="alert" className="text-error">
          {message(excel.error)}
        </p>
      ) : null}

      {!shown ? (
        <p className="relative z-10 text-muted-foreground" data-testid="share-nothing">
          {t("nothingSaved")}
        </p>
      ) : (
        <>
          {/* A working version says so once, in words, above the sheet: no watermark under the line detail (review C-27). */}
          {working && (
            <p role="note" className="flex flex-wrap items-baseline gap-x-2 rounded-[var(--radius)] border border-[var(--status-attention)] px-3 py-2" data-testid="share-working">
              <StatusTag kind="working">{t("working")}</StatusTag>
              <span>{t("workingBanner")}</span>
            </p>
          )}
          <p className="max-w-3xl text-muted-foreground">{t("readOnly")}</p>
          <div className="flex flex-col gap-4 lg:flex-row">
            <section className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="flex items-center gap-3">
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} aria-label={t("search")} className="max-w-sm" data-testid="share-search" />
                <span className="text-muted-foreground tabular-nums">{t("lines", { count: filtered.length })}</span>
              </div>
              {lines.data && filtered.length === 0 && <p className="text-muted-foreground">{t("noLines")}</p>}
              {filtered.length > 0 && (
                <ShareTable
                  groups={groups}
                  grouped={!!grouping}
                  textOf={(l) => textOf(l, system)}
                  lineDetail={!!s.include.lineDetail}
                  selected={selected}
                  onOpen={(key, focus) => (focus ? openLine(key) : setSelected(key))}
                  lineButtons={lineButtons}
                />
              )}
            </section>
            {s.include.lineDetail && detailShown && (
              <aside id="share-detail" aria-label={t("detail")} className="flex w-full flex-col gap-4 border-l border-border pl-5 lg:w-[440px] lg:shrink-0" data-testid="share-detail">
                <div className="flex items-start gap-2">
                  <h2 ref={detailHeading} tabIndex={-1} className="text-title flex-1 outline-none">
                    {textOf((detail.data ?? selectedLine)!, system)}
                  </h2>
                  <Button variant="ghost" aria-label={t("close")} onClick={closeDetail}>
                    <X aria-hidden />
                  </Button>
                </div>
                {/* A line the link explains nothing of (an edited line without edit marks, review C-27). */}
                {!detail.data && (
                  <p className="text-muted-foreground" data-testid="share-no-detail">
                    {t("noDetail")}
                  </p>
                )}
                {detail.data && <LineDetailBody
                  line={detail.data}
                  groupBy={system}
                  slots={slots}
                  lex={lex}
                  libraryHref={null}
                  modelNames={modelNames}
                  showRawFormula={false}
                  systemNames={new Map((s.systems ?? []).map((x) => [x.id, x.name]))}
                  describe={(key) => lines.data?.find((l) => l.key === key)?.description}
                  onSelect={setSelected}
                  showLog={s.include.log === true}
                />}
              </aside>
            )}
          </div>
          {s.include.viewer && models.length > 0 && (
            <section className="flex min-w-0 max-w-full flex-col gap-2">
              <h2 className="label-caps">{t("viewer")}</h2>
              {/* Loaded when a link that includes the 3D view is drawn, as in the workspace: not part of every link's first load. */}
              <LazyModelViewer models={models} lines={lines.data ?? []} publicToken={token} focusLine={selected} onOpenLine={(key) => setSelected(key)} className="h-[560px]" />
            </section>
          )}
        </>
      )}

      {/* The wordmark is in the header; the footer carries the free plan's badge (F18 §5). */}
      {s.madeWithBadge && (
        <footer className="flex items-center gap-3 border-t border-border pt-4 text-muted-foreground">
          <span data-testid="share-badge">{t("madeWith")}</span>
          <Link href="/sign-up" className="text-link hover:underline">
            {t("madeWithCta")}
          </Link>
        </footer>
      )}
    </main>
    </BoqFormatProvider>
  );
}
