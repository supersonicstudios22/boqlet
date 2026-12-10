"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useBoqFormat } from "@/i18n/boq-format";
import { usePreview, type Preset, type PreviewResult } from "@/api/hooks/library";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { PanelHeading } from "@/components/ui/panel";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ModelVersionPicker, type PickedModelVersion } from "./model-version-picker";

type Line = PreviewResult["lines"][number];
type Change = PreviewResult["changes"][number];

const PICK_KEY = "boqlet-preview-model";

/**
 * The preview beside the editor (F10 §6, EN-005 fake): the draft's BoQ lines on a chosen model
 * version, and what changed against the published version. It runs again after each save of the
 * draft when "Follow my changes" is on. No run is stored; previews count as processing (BR-62).
 */
export function PreviewPanel({ preset, saves, onResult, fixed, otherInputs }: {
  preset: Preset;
  saves: number;
  onResult?: (result: PreviewResult | null) => void;
  /** A model chosen elsewhere (the setup wizard's): no picker then. */
  fixed?: PickedModelVersion | null;
  /** The other presets to run with (the wizard's drafts); else the model's project defaults. */
  otherInputs?: Record<string, unknown>;
}) {
  const t = useTranslations("library.preview");
  const message = useErrorMessage();
  // Quantities in the firm's number format (TF-021).
  const boqFormat = useBoqFormat();
  const [chosen, setPicked] = useState<PickedModelVersion | null>(() => {
    try {
      const raw = window.localStorage.getItem(PICK_KEY);
      const v = raw ? (JSON.parse(raw) as PickedModelVersion) : null;
      return v && (!preset.projectId || v.projectId === preset.projectId) ? v : null;
    } catch {
      return null;
    }
  });
  // A model given by the caller (the setup wizard's) wins over the one picked here.
  const picked = fixed !== undefined ? fixed : chosen;
  const [follow, setFollow] = useState(true);
  const [onlyChanged, setOnlyChanged] = useState(false);
  const preview = usePreview(preset.id, onResult);
  const run = (v: PickedModelVersion | null = picked) => v && preview.mutate({ modelVersionIds: [v.versionId], ...(otherInputs ? { otherInputs } : {}) });

  // A model given by the caller runs at once (and again when it changes).
  const lastFixed = useRef<string | null>(null);
  useEffect(() => {
    if (!fixed || fixed.versionId === lastFixed.current) return;
    lastFixed.current = fixed.versionId;
    preview.mutate({ modelVersionIds: [fixed.versionId], ...(otherInputs ? { otherInputs } : {}) });
  }, [fixed, preview, otherInputs]);

  // Re-run after each save while following, one at a time: a save during a run gets one more run
  // when that one ends (TF-134: the last answer was never previewed).
  const lastSaves = useRef(saves);
  const behind = useRef(false);
  const pending = preview.isPending;
  const mutate = preview.mutate;
  useEffect(() => {
    if (saves === lastSaves.current) return;
    lastSaves.current = saves;
    if (!follow || !picked) return;
    if (pending) behind.current = true;
    else mutate({ modelVersionIds: [picked.versionId], ...(otherInputs ? { otherInputs } : {}) });
  }, [saves, follow, picked, pending, mutate, otherInputs]);
  useEffect(() => {
    if (pending || !behind.current) return;
    behind.current = false;
    if (follow && picked) mutate({ modelVersionIds: [picked.versionId], ...(otherInputs ? { otherInputs } : {}) });
  }, [pending, follow, picked, mutate, otherInputs]);

  const choose = (v: PickedModelVersion | null) => {
    setPicked(v);
    try {
      if (v) window.localStorage.setItem(PICK_KEY, JSON.stringify(v));
    } catch {
      /* storage blocked */
    }
    if (v) run(v);
  };

  const data = preview.data?.result;
  const changes = new Map((data?.changes ?? []).map((c) => [c.key, c]));
  const removed = (data?.changes ?? []).filter((c) => c.change === "removed");
  const rows: { line: Line; change?: Change }[] = [
    ...(data?.lines ?? []).map((line) => ({ line, change: changes.get(line.key) })),
    ...removed.map((c) => ({ line: c.before!, change: c })),
  ].filter((r) => !onlyChanged || r.change);
  const qty = (q: number | null) => (q === null ? t("toConfirm") : boqFormat.quantity(q));

  return (
    // P64: the editor's right panel, beside the document; its heading carries Run.
    <aside className="flex min-w-0 flex-col gap-3 self-start border border-border bg-panel pb-3 xl:sticky xl:top-0 [&>*:not(.panel-heading)]:mx-3" data-testid="preview-panel" data-state={preview.isPending ? "running" : data ? "done" : "idle"}>
      <PanelHeading
        end={
          <Button variant="outline" disabled={!picked || preview.isPending} loading={preview.isPending} reason={!picked && t("runNeeded")} onClick={() => run()} data-testid="preview-run">
            {preview.isPending ? t("running") : t("run")}
          </Button>
        }
      >
        {t("title")}
      </PanelHeading>
      {fixed === undefined && <ModelVersionPicker projectId={preset.projectId} value={picked} onChange={choose} />}
      {!picked && <p className="text-muted-foreground" data-testid="preview-reason">{t("needsModel")}</p>}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} data-testid="preview-follow" />
        {t("follow")}
      </label>
      {preview.isError && (
        <p role="alert" className="text-error">
          {message(preview.error)}
        </p>
      )}
      {!picked && <p className="text-muted-foreground">{t("hint")}</p>}
      {data && (
        <>
          <p data-testid="preview-summary">
            {t("summary", { lines: data.lines.length, questions: data.questions })}{" "}
            {data.compare
              ? data.compare.presetName
                ? t("changedAgainst", { added: data.compare.added, removed: data.compare.removed, changed: data.compare.changed, name: data.compare.presetName })
                : t("changed", { added: data.compare.added, removed: data.compare.removed, changed: data.compare.changed, n: data.compare.versionNumber })
              : t("noCompare")}
          </p>
          {data.changes.length > 0 && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} data-testid="preview-only-changed" />
              {t("onlyChanged")}
            </label>
          )}
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full border-collapse text-ui" data-testid="preview-lines">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="py-1 text-left font-medium">{t("description")}</th>
                  <th className="py-1 text-right font-medium">{t("quantity")}</th>
                  <th className="py-1 pl-2 text-left font-medium">{t("unit")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ line, change }) => (
                  <tr
                    key={`${change?.change ?? "same"}:${line.key}`}
                    data-testid="preview-line"
                    data-key={line.key}
                    data-change={change?.change ?? "same"}
                    className={cn("border-t border-divider align-top", change?.change === "removed" && "text-muted-foreground line-through", change && change.change !== "removed" && "bg-accent-tint")}
                  >
                    <td className="py-1 pr-2">
                      {line.description}
                      {change?.change === "added" && <span className="label-caps ml-2 text-link">{t("added")}</span>}
                    </td>
                    <td className="py-1 text-right font-mono text-data tabular-nums whitespace-nowrap">
                      {change?.change === "changed" && change.before && change.before.quantity !== line.quantity && <span className="text-muted-foreground">{qty(change.before.quantity)} → </span>}
                      {qty(line.quantity)}
                    </td>
                    <td className="py-1 pl-2">{line.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </aside>
  );
}
