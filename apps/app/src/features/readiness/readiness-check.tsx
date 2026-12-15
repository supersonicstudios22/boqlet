"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ApiError } from "@/api/errors";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { finished, readinessClient, UploadFailed, type ReadinessCheck as Check, type ReadinessClient, type ReadinessReport } from "./readiness-api";

/** What the human-check widget gets (another lane builds the widget): report its answer, or null when it expires. */
export interface HumanCheckSlot {
  onChange: (response: string | null) => void;
  /** Changes when the widget must be reset (after a refused or finished check). */
  resetKey: number;
}

export interface ReadinessCheckProps {
  /** The largest file, in MB (decimal), from `BOQLET_READINESS_MAX_MB` on the server; the API's own limit decides. */
  maxMb?: number;
  /** Renders the human-check widget; while it is given, a check starts only with the widget's answer. */
  humanCheck?: (slot: HumanCheckSlot) => ReactNode;
  /** Rendered in the widget's place when the widget reports through other means. */
  children?: ReactNode;
  /** The sign-up link of the call to action. */
  signUpHref?: string;
  /** The link to a guide on the public site by its slug (language-relative, the site redirects to the reader's language). */
  guideHref?: (slug: string) => string;
  /** Test seam. */
  client?: ReadinessClient;
  /** How often a running check is asked for its state. */
  pollMs?: number;
}

type Phase =
  | { kind: "idle" }
  | { kind: "uploading"; share: number }
  | { kind: "checking"; id: string; check: Check }
  | { kind: "done"; check: Check }
  | { kind: "error"; code: string; minutes?: number; maxMb?: number };

/** A message chosen at run time (an error code) with the values its kind needs. */
type Format = (key: string, values?: Record<string, string | number>) => string;

const MB = 1_000_000;
const TRADES = ["structure", "walls", "openings", "finishes"] as const;
const PARTS = ["baseQuantities", "geometry", "materials", "typeNames", "storeys", "questions"] as const;
const CLASS_ROWS = 15;
const ENGINE_ERRORS = new Set(["not_ifc", "too_large", "parse_error", "corrupt_file", "unsupported_schema", "engine_timeout"]);
const START_ERRORS = new Set(["not_ifc", "file_too_large", "human_check_failed", "rate_limited", "readiness_busy", "not_found"]);

/**
 * The free IFC quantity readiness check (docs/product/readiness-check.md): choose one IFC file, pass the human check,
 * see the upload's progress and the check's state, then the report: scores by trade, top fixes, and tables of what the
 * model holds, with a call to create an account. Public: it needs no session. The site mounts it on a page of its own.
 */
export function ReadinessCheck({
  maxMb = 50,
  humanCheck,
  children,
  signUpHref = "/sign-up?ref=readiness",
  guideHref = (slug) => `/blog/${slug}`,
  client = readinessClient,
  pollMs = 2500,
}: ReadinessCheckProps) {
  const t = useTranslations("readiness");
  const inputId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [response, setResponse] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const needsHuman = humanCheck !== undefined;
  const busy = phase.kind === "uploading" || phase.kind === "checking";

  const fail = useCallback((error: unknown) => {
    if (!alive.current) return;
    if (error instanceof ApiError) {
      const seconds = Number(error.details?.retryAfterSeconds);
      const limit = Number(error.details?.maxMb);
      setPhase({
        kind: "error",
        code: START_ERRORS.has(error.code) ? error.code : "generic",
        ...(Number.isFinite(seconds) && seconds > 0 ? { minutes: Math.max(1, Math.ceil(seconds / 60)) } : {}),
        ...(Number.isFinite(limit) && limit > 0 ? { maxMb: limit } : {}),
      });
    } else {
      setPhase({ kind: "error", code: error instanceof UploadFailed ? "upload" : "generic" });
    }
    setResetKey((k) => k + 1);
    setResponse(null);
  }, []);

  async function run() {
    if (!file) return;
    if (!/\.ifc$/i.test(file.name)) return setPhase({ kind: "error", code: "not_ifc" });
    if (file.size > maxMb * MB) return setPhase({ kind: "error", code: "file_too_large", maxMb });
    setPhase({ kind: "uploading", share: 0 });
    try {
      const started = await client.start({ name: file.name, size: file.size }, response ?? undefined);
      await client.upload(started.upload, file, (share) => alive.current && setPhase({ kind: "uploading", share }));
      const check = await client.complete(started.id);
      if (!alive.current) return;
      setPhase(finished(check) ? { kind: "done", check } : { kind: "checking", id: started.id, check });
      setResetKey((k) => k + 1);
      setResponse(null);
    } catch (error) {
      fail(error);
    }
  }

  // Poll a running check until it ends.
  const checkingId = phase.kind === "checking" ? phase.id : null;
  useEffect(() => {
    if (!checkingId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const check = await client.get(checkingId);
        if (!alive.current) return;
        if (finished(check)) setPhase({ kind: "done", check });
        else {
          setPhase({ kind: "checking", id: checkingId, check });
          timer = setTimeout(tick, pollMs);
        }
      } catch (error) {
        fail(error);
      }
    };
    timer = setTimeout(tick, pollMs);
    return () => clearTimeout(timer);
  }, [checkingId, client, pollMs, fail]);

  const report = phase.kind === "done" && phase.check.status === "succeeded" ? phase.check.report : undefined;
  const engineError = phase.kind === "done" && phase.check.status === "failed" ? phase.check.error?.code ?? "generic" : null;

  return (
    <section aria-labelledby={`${inputId}-title`} className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h2 id={`${inputId}-title`} className="text-xl font-semibold">{t("title")}</h2>
        <p className="text-muted-foreground">{t("intro")}</p>
      </header>

      <form
        className="flex flex-col gap-3 rounded-md border border-border p-4"
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <label htmlFor={inputId} className="font-medium">{t("upload.label")}</label>
        <input
          id={inputId}
          type="file"
          accept=".ifc"
          disabled={busy}
          aria-describedby={`${inputId}-hint`}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            if (phase.kind === "error" || phase.kind === "done") setPhase({ kind: "idle" });
          }}
        />
        <p id={`${inputId}-hint`} className="text-sm text-muted-foreground">{t("upload.hint", { maxMb })}</p>
        {(humanCheck || children) && (
          <div role="group" aria-label={t("humanCheck.label")}>
            {humanCheck ? humanCheck({ onChange: setResponse, resetKey }) : children}
          </div>
        )}
        {needsHuman && file && !response && !busy && <p className="text-sm text-muted-foreground">{t("humanCheck.needed")}</p>}
        <div>
          <Button type="submit" disabled={!file || busy || (needsHuman && !response)}>
            {phase.kind === "done" ? t("upload.again") : t("upload.start")}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">{t("privacy")}</p>
      </form>

      <div aria-live="polite" aria-label={t("status.live")}>
        {phase.kind === "uploading" && (
          <div className="flex flex-col gap-1">
            <p>{t("upload.uploading", { pct: phase.share })}</p>
            <progress className="w-full" max={100} value={Math.round(phase.share * 100)} aria-label={t("upload.progressLabel")} />
          </div>
        )}
        {phase.kind === "checking" && <Progress check={phase.check} />}
        {phase.kind === "error" && (
          <p role="alert" className="text-destructive">
            {(t as unknown as Format)(`errors.${phase.code}`, { maxMb: phase.maxMb ?? maxMb, minutes: phase.minutes ?? 60 })}
          </p>
        )}
        {engineError && (
          <p role="alert" className="text-destructive">{t(`errors.${ENGINE_ERRORS.has(engineError) ? engineError : "generic"}` as never)}</p>
        )}
      </div>

      {report && phase.kind === "done" && (
        <Report report={report} check={phase.check} guideHref={guideHref} />
      )}

      {(report || engineError) && (
        <aside className="flex flex-col gap-2 rounded-md border border-border p-4">
          <h3 className="text-lg font-semibold">{t("cta.heading")}</h3>
          <p>{t("cta.body")}</p>
          <p>
            <a className="font-medium text-link underline" href={signUpHref}>{t("cta.action")}</a>
          </p>
        </aside>
      )}
    </section>
  );
}

function Progress({ check }: { check: Check }) {
  const t = useTranslations("readiness");
  const stage = check.progress?.stage;
  return (
    <div className="flex flex-col gap-1">
      <p>
        {check.status === "queued" && check.position
          ? t("status.queuedAhead", { count: check.position })
          : check.status === "processing" && stage && t.has(`status.stages.${stage}` as never)
            ? t("status.stage", { stage: t(`status.stages.${stage}` as never) })
            : t(`status.${check.status}` as never)}
      </p>
      {check.status === "processing" && typeof check.progress?.pct === "number" ? (
        <progress className="w-full" max={100} value={check.progress.pct} aria-label={t("status.processing")} />
      ) : (
        <progress className="w-full" aria-label={t("status.processing")} />
      )}
      {check.status === "queued" && <p className="text-sm text-muted-foreground">{t("status.busyNote")}</p>}
    </div>
  );
}

function useFormat() {
  const locale = useLocale();
  return {
    number: (n: number, digits = 0) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n),
    percent: (share: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(share),
    size: (bytes: number) => `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / MB)} MB`,
    time: (iso: string) => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso)),
  };
}

const cell = "border-b border-border px-2 py-1 text-left align-top";
const numeric = "border-b border-border px-2 py-1 text-right tabular-nums align-top";

export function Report({ report, check, guideHref }: { report: ReadinessReport; check: Check; guideHref: (slug: string) => string }) {
  const t = useTranslations("readiness.report");
  const f = useFormat();
  const [allClasses, setAllClasses] = useState(false);
  const classes = allClasses ? report.elements.byClass : report.elements.byClass.slice(0, CLASS_ROWS);
  const share = (count: number, value?: number) => (value === undefined ? f.number(count) : t("findings.countShare", { count: f.number(count), share: value }));
  const findings: [string, string][] = [
    [t("findings.baseQuantities"), share(report.baseQuantities.elements, report.baseQuantities.share)],
    [t("findings.proxies"), share(report.proxies.count, report.proxies.share)],
    [t("findings.materials"), t("findings.countOf", { count: f.number(report.materials.missing), total: f.number(report.materials.checked) })],
    [t("findings.typeNames"), share(report.typeNames.missing, report.typeNames.share)],
    [t("findings.names"), t("findings.countOf", { count: f.number(report.names.unrecognised), total: f.number(report.names.distinct) })],
    [t("findings.storeys"), f.number(report.storeys.count)],
    [t("findings.withoutStorey"), f.number(report.storeys.elementsWithoutStorey)],
    [t("findings.questions"), f.number(report.questions.total)],
    [t("findings.openings"), f.number(report.openings.total)],
    [t("findings.openingsWithoutHost"), f.number(report.openings.withoutHost)],
    [t("findings.openingsWithoutFilling"), f.number(report.openings.withoutFilling)],
    [t("findings.unhosted"), t("findings.countOf", { count: f.number(report.openings.doorsAndWindowsWithoutOpening), total: f.number(report.openings.doorsAndWindows) })],
  ];

  return (
    <article aria-labelledby="readiness-report-title" className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h3 id="readiness-report-title" className="text-lg font-semibold">{t("heading")}</h3>
        {check.fileName && <p className="font-medium">{t("file", { name: check.fileName })}</p>}
        <p className="text-muted-foreground">
          {t("summary", {
            schema: report.header.ifcSchema,
            app: report.header.authoringApp ?? t("unknownApp"),
            elements: report.elements.total,
            size: f.size(report.header.sizeBytes),
          })}
        </p>
        <p className="text-sm text-muted-foreground">{t("expires", { time: f.time(check.expiresAt) })}</p>
      </header>

      <section aria-labelledby="readiness-trades" className="flex flex-col gap-3">
        <h4 id="readiness-trades" className="font-semibold">{t("trades.heading")}</h4>
        <p className="text-sm text-muted-foreground">{t("trades.intro")}</p>
        <ul className="flex flex-col gap-3">
          {TRADES.map((trade) => {
            const score = report.trades.find((s) => s.trade === trade);
            const name = t(`trades.${trade}`);
            return (
              <li key={trade} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{name}</span>
                  <span className="tabular-nums">
                    {score?.score === undefined ? t("trades.noElements") : `${t("trades.score", { score: score.score })} · ${t(`trades.bands.${score.band ?? "poor"}`)}`}
                  </span>
                </div>
                {score?.score !== undefined && (
                  <>
                    <div
                      role="meter"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={score.score}
                      aria-label={t("trades.meter", { trade: name, score: score.score, band: t(`trades.bands.${score.band ?? "poor"}`) })}
                      className="h-2 w-full overflow-hidden rounded bg-muted"
                    >
                      <div
                        className={cn("h-full", score.band === "good" ? "bg-link" : score.band === "fair" ? "bg-warning" : "bg-error")}
                        style={{ width: `${score.score}%` }}
                      />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {t("trades.elements", { count: score.elements })}
                      {" · "}
                      {PARTS.filter((p) => score.parts?.[p] !== undefined)
                        .map((p) => `${t(`trades.parts.${p}`)} ${f.percent(score.parts![p]!)}`)
                        .join(" · ")}
                    </p>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="readiness-fixes" className="flex flex-col gap-3">
        <h4 id="readiness-fixes" className="font-semibold">{t("fixes.heading")}</h4>
        {report.fixes.length === 0 ? (
          <p>{t("fixes.none")}</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {report.fixes.map((fix) => (
              <li key={fix.code} className="flex flex-col gap-1 rounded-md border border-border p-3">
                <p className="flex items-baseline gap-2">
                  <span className={cn("rounded px-1.5 text-xs font-semibold uppercase", fix.severity === "high" ? "bg-error/15" : fix.severity === "medium" ? "bg-warning/15" : "bg-muted")}>
                    {t(`fixes.severity.${fix.severity}`)}
                  </span>
                  <span className="font-medium">{t(`fixes.${fix.code}.title`)}</span>
                </p>
                <p>{t(`fixes.${fix.code}.body`, { count: fix.count })}</p>
                {fix.links.length > 0 && (
                  <ul className="flex flex-wrap gap-x-4">
                    {fix.links.map((slug) => (
                      <li key={slug}>
                        <a className="text-link underline" href={guideHref(slug)}>
                          {t.has(`guides.${slug}` as never) ? t(`guides.${slug}` as never) : slug}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="readiness-findings" className="flex flex-col gap-2">
        <h4 id="readiness-findings" className="font-semibold">{t("findings.heading")}</h4>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className={cell}>{t("findings.finding")}</th>
              <th scope="col" className={numeric}>{t("findings.value")}</th>
            </tr>
          </thead>
          <tbody>
            {findings.map(([label, value]) => (
              <tr key={label}>
                <th scope="row" className={cn(cell, "font-normal")}>{label}</th>
                <td className={numeric}>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="readiness-classes" className="flex flex-col gap-2">
        <h4 id="readiness-classes" className="font-semibold">{t("classes.heading")}</h4>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className={cell}>{t("classes.class")}</th>
              <th scope="col" className={numeric}>{t("classes.count")}</th>
              <th scope="col" className={numeric}>{t("classes.withBase")}</th>
            </tr>
          </thead>
          <tbody>
            {classes.map((row) => (
              <tr key={row.ifcClass}>
                <th scope="row" className={cn(cell, "font-mono font-normal")}>{row.ifcClass}</th>
                <td className={numeric}>{f.number(row.count)}</td>
                <td className={numeric}>{f.percent(row.baseQuantityShare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!allClasses && report.elements.byClass.length > CLASS_ROWS && (
          <div>
            <Button type="button" variant="outline" onClick={() => setAllClasses(true)}>
              {t("classes.more", { count: report.elements.byClass.length })}
            </Button>
          </div>
        )}
      </section>

      {report.names.top.length > 0 && (
        <section aria-labelledby="readiness-names" className="flex flex-col gap-2">
          <h4 id="readiness-names" className="font-semibold">{t("names.heading")}</h4>
          <p className="text-sm text-muted-foreground">{t("names.intro")}</p>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={cell}>{t("names.field")}</th>
                <th scope="col" className={cell}>{t("names.name")}</th>
                <th scope="col" className={numeric}>{t("names.count")}</th>
                <th scope="col" className={cell}>{t("names.readByRules")}</th>
              </tr>
            </thead>
            <tbody>
              {report.names.top.map((name) => (
                <tr key={`${name.field}:${name.name}`}>
                  <td className={cell}>{t.has(`names.fields.${name.field}` as never) ? t(`names.fields.${name.field}` as never) : name.field}</td>
                  <th scope="row" className={cn(cell, "font-normal")}>{name.name}</th>
                  <td className={numeric}>{f.number(name.count)}</td>
                  <td className={cell}>{name.readByRules ? t("names.yes") : t("names.no")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {report.questions.byKind.length > 0 && (
        <section aria-labelledby="readiness-questions" className="flex flex-col gap-2">
          <h4 id="readiness-questions" className="font-semibold">{t("questions.heading")}</h4>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={cell}>{t("questions.kind")}</th>
                <th scope="col" className={numeric}>{t("questions.count")}</th>
              </tr>
            </thead>
            <tbody>
              {report.questions.byKind.map((row) => (
                <tr key={row.kind}>
                  <th scope="row" className={cn(cell, "font-normal")}>
                    {t.has(`questions.kinds.${row.kind}` as never) ? t(`questions.kinds.${row.kind}` as never) : row.kind}
                  </th>
                  <td className={numeric}>{f.number(row.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {report.questions.blocking > 0 && <p className="text-sm">{t("questions.blocking", { count: report.questions.blocking })}</p>}
        </section>
      )}

      {report.storeys.list.length > 0 && (
        <section aria-labelledby="readiness-storeys" className="flex flex-col gap-2">
          <h4 id="readiness-storeys" className="font-semibold">{t("storeys.heading")}</h4>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={cell}>{t("storeys.name")}</th>
                <th scope="col" className={numeric}>{t("storeys.elevation")}</th>
                <th scope="col" className={numeric}>{t("storeys.elements")}</th>
              </tr>
            </thead>
            <tbody>
              {report.storeys.list.map((storey, index) => (
                <tr key={`${storey.name ?? ""}:${index}`}>
                  <th scope="row" className={cn(cell, "font-normal")}>{storey.name ?? t("storeys.unnamed")}</th>
                  <td className={numeric}>{storey.elevation === undefined ? "" : f.number(storey.elevation, 2)}</td>
                  <td className={numeric}>{f.number(storey.elements)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </article>
  );
}
