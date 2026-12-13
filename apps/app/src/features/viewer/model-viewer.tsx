"use client";

import { Tooltip } from "@/components/ui/tooltip";
import { useEffect, useMemo, useRef, useState } from "react";
import { Box as BoxIcon, EyeOff, Focus, ListFilter, Maximize, RotateCcw, X } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useCoverage, useElementLines, useModelScenes, type SceneIndex } from "@/api/hooks/viewer";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { buildLinks, colorsFor, elementOfMesh, scopedElements, type ColorMode, type LegendEntry, type LinkLine } from "./links";
import type { Box, SceneView } from "./scene-view";
import { useUnit } from "@/i18n/units";
import { hasWebGL } from "./webgl";
import { listSignature } from "./batches";

/** The most elements a list in the panel shows (review D-55: a 200k-element selection is not 200k buttons). */
const LIST_LIMIT = 200;
import { viewerPalette } from "./palette";
import { useViewerPalette } from "./use-viewer-palette";
import { useBoqFormat } from "@/i18n/boq-format";
import { materialsOf, type ElementFilter } from "@/features/boq-sheet/shared-filter";
import { LoadingText } from "@/components/loading";

/** The filters the 3D view can set on the shared filter bar (review D-54): from a picked element. */
export interface ViewerFilter {
  ifcClass?: string;
  typeName?: string;
  material?: string;
}

/** A line of a changed element, before and after (the Changes tab, F07 §9). */
export interface ChangedLine {
  key: string;
  description: string;
  unit: string;
  change: "added" | "removed" | "changed" | "unchanged";
  before: number | null;
  after: number | null;
  delta: number | null;
}

export interface ViewerModel {
  versionId: string;
  label: string;
  /** The id the run's traces use for this model (`trace.elements[].model`). */
  traceId?: string;
}

const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
const AXES = ["x", "y", "z"] as const;

/**
 * The 3D view (F07): every model of a run (or one model version) in one scene, a toggle per model,
 * colour modes, storey filter, section box, isolate and hide, and the panel of a picked element with
 * the lines it feeds. `focusLine` / `focusGuids` are the "Show in 3D" entry points (F07 §7).
 */
export function ModelViewer({
  models,
  runId,
  lines,
  systems = [],
  focusLine = null,
  focusKeys = null,
  focusGuids = null,
  scope = null,
  elementFilter = null,
  filter,
  onFilter,
  stacked = false,
  onOpenLine,
  onSelectionChange,
  changes,
  publicToken,
  className,
}: {
  models: ViewerModel[];
  /** Without a run (the model version page) there are no lines and no coverage (F07 §7). */
  runId?: string;
  lines?: readonly (LinkLine & { description: string; unit: string })[];
  systems?: { id: string; name: string }[];
  focusLine?: string | null;
  focusGuids?: readonly string[] | null;
  /** Several lines to highlight (a group row of the sheet, F07 §9). */
  focusKeys?: readonly string[] | null;
  /** The lines the shared filter leaves (F07 §9): only their elements are shown strongly. */
  scope?: readonly string[] | null;
  /** The shared filter's class and type (review D-54): of the scope's lines, only the elements that match are shown strongly. */
  elementFilter?: ElementFilter | null;
  /** The shared filters in force, and a way to set them from a picked element (review D-54: filtering in 3D filters the sheet). */
  filter?: ViewerFilter;
  onFilter?: (patch: ViewerFilter) => void;
  /** Panel under the canvas (the split view beside the sheet). */
  stacked?: boolean;
  onOpenLine?: (key: string) => void;
  /** The picked elements and the lines they feed ("N lines from M elements", F07 §9). */
  onSelectionChange?: (selection: { elements: string[]; lines: string[] }) => void;
  /**
   * A change report's elements (F08 §4): the viewer opens in the "changes" colour mode, and the removed
   * ones are drawn as a red ghost from `ghostModels` (the older run's versions that differ). `linesOf`:
   * a picked element's lines before and after, with the delta (F07 §9).
   */
  changes?: { added: readonly string[]; changed: readonly string[]; removed: readonly string[]; ghostModels: ViewerModel[]; linesOf?: (guid: string) => readonly ChangedLine[] };
  /** A share link's viewer (F18): scenes and geometry through its public endpoints; no coverage, no element panel lines. */
  publicToken?: string;
  className?: string;
}) {
  const t = useTranslations("viewer");
  const format = useFormatter();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<SceneView | null>(null);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set());
  const [counts, setCounts] = useState({ meshes: 0, visible: 0 });
  const [hiddenModels, setHiddenModels] = useState<ReadonlySet<string>>(new Set());
  const [mode, setMode] = useState<ColorMode>(changes ? "changes" : runId ? "coverage" : "type");
  const [ghosts, setGhosts] = useState(0);
  const [system, setSystem] = useState<string | undefined>(systems[0]?.id);
  const [storey, setStorey] = useState<string>("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [legendPick, setLegendPick] = useState<string | null>(null);
  const [section, setSection] = useState<{ bounds: Box; box: Box } | null>(null);

  const queries = useModelScenes(models.map((m) => m.versionId), publicToken);
  const scenes = models.map((_, i) => queries[i * 2]?.data as SceneIndex | undefined);
  const glbs = models.map((_, i) => queries[i * 2 + 1]?.data as ArrayBuffer | undefined);
  const failed = models.filter((_, i) => queries[i * 2]?.isError || queries[i * 2 + 1]?.isError);
  const coverage = useCoverage(runId);
  const ghostQueries = useModelScenes((changes?.removed.length ? changes.ghostModels : []).map((m) => m.versionId), publicToken);
  const ghostGlbs = (changes?.ghostModels ?? []).map((_, i) => ghostQueries[i * 2 + 1]?.data as ArrayBuffer | undefined);

  // One element map for all models; which model each element is in (by our version id).
  // Scene data never changes once loaded, so which ones are in is what the memo depends on.
  const scenesIn = models.map((m, i) => (scenes[i] ? m.versionId : "")).join("|");
  const { elements, modelOf, storeys } = useMemo(() => {
    const elements: SceneIndex["elements"] = {};
    const modelOf = new Map<string, string>();
    scenes.forEach((s, i) => {
      if (!s) return;
      for (const [g, e] of Object.entries(s.elements)) {
        if (!elements[g]) elements[g] = e;
        if (!modelOf.has(g)) modelOf.set(g, models[i]!.versionId);
      }
    });
    const storeys = [...new Set(Object.values(elements).map((e) => e.storey).filter((s): s is string => !!s))].sort();
    return { elements, modelOf, storeys };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenesIn]);
  const links = useMemo(() => buildLinks(lines ?? [], elements), [lines, elements]);

  // The three.js view lives as long as the component; three is loaded on demand. Without WebGL the
  // viewer says so and lists the elements instead (TF-106).
  const [noWebgl, setNoWebgl] = useState(false);
  useEffect(() => {
    let disposed = false;
    if (!hasWebGL()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- known only in the browser, once
      setNoWebgl(true);
      return;
    }
    void import("./scene-view").then(({ SceneView }) => {
      if (disposed || !host.current) return;
      try {
        view.current = new SceneView(host.current);
        view.current.setPalette(viewerPalette());
      } catch {
        setNoWebgl(true);
        return;
      }
      setReady(true);
    });
    return () => {
      disposed = true;
      view.current?.dispose();
      view.current = null;
    };
  }, []);

  // Each model is added once its scene and geometry are in (progressive, F07 §8).
  useEffect(() => {
    const v = view.current;
    if (!ready || !v) return;
    models.forEach((m, i) => {
      const scene = scenes[i];
      const glb = glbs[i];
      if (!scene || !glb || loaded.has(m.versionId)) return;
      setLoaded((s) => new Set(s).add(m.versionId));
      void v.load(m.versionId, glb, scene).then(() => setCounts({ meshes: v.meshCount, visible: v.visibleCount }));
    });
  });

  // The older versions' removed elements, as ghosts (once each geometry is in).
  const ghostsLoaded = useRef(new Set<string>());
  useEffect(() => {
    const v = view.current;
    if (!ready || !v || !changes?.removed.length) return;
    const keep = new Set(changes.removed);
    changes.ghostModels.forEach((m, i) => {
      const glb = ghostGlbs[i];
      if (!glb || ghostsLoaded.current.has(m.versionId)) return;
      ghostsLoaded.current.add(m.versionId);
      void v.loadGhost(m.versionId, glb, keep).then((n) => setGhosts((g) => g + n));
    });
  });
  useEffect(() => view.current?.setGhostsVisible(mode === "changes"), [mode, ghosts]);

  // Review C-55: the colours come from the design tokens and follow the theme.
  const palette = useViewerPalette();
  useEffect(() => view.current?.setPalette(palette), [palette]);
  const legendInput = { mode, elements, links, coverage: coverage.data, system, modelOf: (g: string) => modelOf.get(g), models: models.map((m) => ({ id: m.versionId, label: m.label })), changes, palette };
  const { colors, legend } = useMemo(() => colorsFor(legendInput), [mode, elements, links, coverage.data, system, modelOf, models, changes?.added, changes?.changed, changes?.removed, palette]); // eslint-disable-line react-hooks/exhaustive-deps

  // What is shown strongly: a legend group, else the "Show in 3D" line or elements.
  const focusElements = useMemo(() => {
    if (legendPick !== null) return legend.find((l) => l.key === legendPick)?.guids ?? [];
    if (focusLine) return links.elementsOf(focusLine);
    if (focusKeys?.length) return [...new Set(focusKeys.flatMap((k) => links.elementsOf(k)))];
    return focusGuids ? [...focusGuids] : [];
  }, [legendPick, legend, focusLine, focusKeys, focusGuids, links]);
  const efClass = elementFilter?.ifcClass;
  const efType = elementFilter?.typeName;
  const scopeMeshes = useMemo(() => {
    const guids = scopedElements(scope, links, elements, efClass || efType ? { ifcClass: efClass, typeName: efType } : null);
    return guids ? links.meshesOf(guids) : null;
  }, [scope, links, elements, efClass, efType]);
  const focusMeshes = useMemo(() => links.meshesOf(focusElements), [links, focusElements]);
  const pickedMeshes = useMemo(() => links.meshesOf(picked), [links, picked]);
  const allLoaded = loaded.size === models.length && models.length > 0;

  // One repaint per frame however many inputs change in it (review B-18: a search re-scopes the viewer as it is typed).
  useEffect(() => {
    const frame = requestAnimationFrame(() => view.current?.paint({ colors, focus: focusMeshes, picked: pickedMeshes, scope: scopeMeshes }));
    return () => cancelAnimationFrame(frame);
  }, [colors, focusMeshes, pickedMeshes, scopeMeshes, loaded]);

  // Frame what "Show in 3D" asked for, once everything is in.
  const framed = useRef<string>("");
  useEffect(() => {
    const v = view.current;
    // A signature, not the joined list: a large selection is tens of thousands of GlobalIds (review D-55).
    const key = `${focusLine ?? ""}|${listSignature(focusKeys)}|${listSignature(focusGuids)}`;
    if (!v || !allLoaded || framed.current === key) return;
    framed.current = key;
    if (focusMeshes.size) v.fit(focusMeshes);
  }, [allLoaded, focusLine, focusKeys, focusGuids, focusMeshes]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.onPick = (mesh, additive) => {
      const guid = mesh ? elementOfMesh(mesh, elements, links) : null;
      setPicked((s) => {
        if (!guid) return additive ? s : new Set();
        if (!additive) return new Set([guid]);
        const next = new Set(s);
        if (next.has(guid)) next.delete(guid);
        else next.add(guid);
        return next;
      });
    };
    v.onBoxPick = (meshes) => setPicked(new Set(meshes.map((m) => elementOfMesh(m, elements, links))));
  }, [elements, links, ready]);

  const refresh = () => view.current && setCounts({ meshes: view.current.meshCount, visible: view.current.visibleCount });
  const selection = picked.size ? pickedMeshes : focusMeshes;
  const act = (fn: (v: SceneView) => void) => {
    if (!view.current) return;
    fn(view.current);
    refresh();
  };

  const toggleModel = (id: string) => {
    const off = !hiddenModels.has(id);
    setHiddenModels((s) => {
      const next = new Set(s);
      if (off) next.add(id);
      else next.delete(id);
      return next;
    });
    act((v) => v.setModelVisible(id, !off));
  };

  const toggleSection = () => {
    const v = view.current;
    if (!v) return;
    if (section) {
      v.setSection(null);
      setSection(null);
      return;
    }
    const bounds = v.bounds();
    if (!bounds) return;
    const box = (selection.size ? v.bounds(selection) : null) ?? bounds;
    const pad = (i: number) => (bounds.max[i]! - bounds.min[i]!) * 0.01;
    const grown: Box = { min: [box.min[0] - pad(0), box.min[1] - pad(1), box.min[2] - pad(2)], max: [box.max[0] + pad(0), box.max[1] + pad(1), box.max[2] + pad(2)] };
    v.setSection(grown);
    setSection({ bounds, box: grown });
  };
  const moveSection = (axis: number, end: "min" | "max", value: number) => {
    if (!section) return;
    const box: Box = { min: [...section.box.min], max: [...section.box.max] };
    box[end][axis] = value;
    view.current?.setSection(box);
    setSection({ ...section, box });
  };

  const single = picked.size === 1 ? [...picked][0]! : null;
  const pickedLines = useMemo(() => [...new Map([...picked].flatMap((g) => links.linesOf(g)).map((l) => [l.key, l])).values()], [picked, links]);
  const focusLineRow = focusLine ? lines?.find((l) => l.key === focusLine) : undefined;
  // The Changes tab: the picked elements' lines in either run, before and after (F07 §9, TF-102).
  const linesOfChange = changes?.linesOf;
  const changedLines = useMemo(() => (linesOfChange ? [...new Map([...picked].flatMap((g) => linesOfChange(g)).map((l) => [l.key, l])).values()] : null), [picked, linesOfChange]);
  useEffect(() => {
    onSelectionChange?.({ elements: [...picked], lines: pickedLines.map((l) => l.key) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the selection changes
  }, [picked, pickedLines]);

  // F07 §9 keyboard: Esc clears the selection, F frames it, H hides it, I isolates it.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("input, select, textarea") || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "escape") {
      setPicked(new Set());
      setLegendPick(null);
    } else if (key === "f") view.current?.fit(selection.size ? selection : undefined);
    else if (key === "h" && picked.size) act((v) => (v.hide(pickedMeshes), setPicked(new Set())));
    else if (key === "i" && selection.size) act((v) => v.isolate(selection));
    else return;
    e.preventDefault();
  };

  return (
    <div
      className={cn("flex min-w-0 max-w-full flex-col outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", stacked ? "gap-0" : "min-h-[520px] gap-3 lg:flex-row", className)}
      tabIndex={0}
      onKeyDown={onKeyDown}
      data-testid="viewer"
      data-ready={allLoaded ? "true" : "false"}
      data-meshes={counts.meshes}
      data-visible={counts.visible}
      data-focus={focusMeshes.size}
      data-scope={scopeMeshes ? scopeMeshes.size : ""}
      data-picked={picked.size}
      data-mode={mode}
      data-ghosts={ghosts}
    >
      {/* min-w-0 and overflow: the canvas has a pixel width and must not widen the page (TF-168). */}
      <div className={cn("viewport-grid relative min-w-0 overflow-hidden bg-viewport", stacked ? "h-[300px] shrink-0 border-b border-border" : "min-h-[420px] flex-1 border border-border")}>
        <div ref={host} className="absolute inset-0" data-testid="viewer-canvas" />
        {noWebgl && <NoWebgl elements={elements} onPick={(g) => setPicked(new Set([g]))} picked={picked} />}
        {!allLoaded && !noWebgl && (
          <LoadingText className="absolute left-3 top-3">
            {models.filter((m) => !loaded.has(m.versionId)).map((m) => t("loading", { name: m.label })).join(" ")}
          </LoadingText>
        )}
        <div className="absolute right-2 top-2 flex gap-0.5 rounded-[var(--radius)] border border-border bg-panel p-0.5 text-foreground" data-testid="viewer-toolbar">
          <Tooltip content={t("fit")}><Button variant="ghost" size="icon" aria-label={t("fit")} onClick={() => view.current?.fit(selection.size ? selection : undefined)} data-testid="viewer-fit">
            <Maximize aria-hidden />
          </Button></Tooltip>
          <Tooltip content={t("isolate")} off={!selection.size}><Button variant="ghost" size="icon" aria-label={t("isolate")} disabled={!selection.size} reason={t("isolateReason")} onClick={() => act((v) => v.isolate(selection))} data-testid="viewer-isolate">
            <Focus aria-hidden />
          </Button></Tooltip>
          <Tooltip content={t("hide")} off={!picked.size}><Button variant="ghost" size="icon" aria-label={t("hide")} disabled={!picked.size} reason={t("hideReason")} onClick={() => act((v) => (v.hide(pickedMeshes), setPicked(new Set())))} data-testid="viewer-hide">
            <EyeOff aria-hidden />
          </Button></Tooltip>
          <Tooltip content={t("section")}><Button variant="ghost" size="icon" aria-label={t("section")} aria-pressed={!!section} onClick={toggleSection} data-testid="viewer-section">
            <BoxIcon aria-hidden />
          </Button></Tooltip>
          <Tooltip content={t("showAll")}><Button
            variant="ghost"
            size="icon"
           
            aria-label={t("showAll")}
            onClick={() => {
              setStorey("");
              setSection(null);
              act((v) => v.reset());
            }}
            data-testid="viewer-reset"
          >
            <RotateCcw aria-hidden />
          </Button></Tooltip>
        </div>
      </div>

      <aside className={cn("flex w-full flex-col gap-4", stacked ? "px-3 py-3" : "lg:w-[320px] lg:shrink-0")} data-testid="viewer-panel">
        <section className="flex flex-col gap-1">
          <h4 className="label-caps text-muted-foreground">{t("models")}</h4>
          {models.map((m) => (
            <label key={m.versionId} className="flex items-center gap-2" data-testid="viewer-model" data-loaded={loaded.has(m.versionId) ? "true" : "false"}>
              <input type="checkbox" checked={!hiddenModels.has(m.versionId)} onChange={() => toggleModel(m.versionId)} disabled={!loaded.has(m.versionId)} data-testid="viewer-model-toggle" />
              {mode === "model" && <span className="size-3 shrink-0" style={{ background: hex(legend.find((l) => l.key === m.versionId)?.color ?? palette.base) }} aria-hidden />}
              <span className="min-w-0 flex-1 truncate" title={m.label}>
                {m.label}
              </span>
            </label>
          ))}
          {failed.map((m) => (
            <p key={m.versionId} role="alert" className="text-error">
              {t("failed", { name: m.label })}
            </p>
          ))}
          <p className="text-muted-foreground tabular-nums">{t("shown", { shown: counts.visible, total: counts.meshes })}</p>
          <p className="text-muted-foreground">{t("shortcuts")}</p>
        </section>

        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1">
            <span className="label-caps text-muted-foreground">{t("colour")}</span>
            <NativeSelect
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as ColorMode);
                setLegendPick(null);
              }}
              data-testid="viewer-mode"
            >
              {(["type", ...(runId ? (["coverage", "code", "source", "edited"] as const) : []), ...(models.length > 1 ? (["model"] as const) : []), ...(changes ? (["changes"] as const) : [])] as ColorMode[]).map((m) => (
                <option key={m} value={m}>
                  {t(`modes.${m}`)}
                </option>
              ))}
            </NativeSelect>
          </label>
          {mode === "code" && systems.length > 1 && (
            <label className="flex flex-col gap-1">
              <span className="label-caps text-muted-foreground">{t("system")}</span>
              <NativeSelect value={system} onChange={(e) => setSystem(e.target.value)} data-testid="viewer-system">
                {systems.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          {storeys.length > 0 && (
            <label className="flex flex-col gap-1">
              <span className="label-caps text-muted-foreground">{t("storey")}</span>
              <NativeSelect
                value={storey}
                onChange={(e) => {
                  setStorey(e.target.value);
                  act((v) => v.setStorey(e.target.value || null));
                }}
                data-testid="viewer-storey"
              >
                <option value="">{t("allStoreys")}</option>
                {storeys.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
        </div>

        {legend.length > 0 && <p className="text-muted-foreground" data-testid="viewer-legend-caption">{t("legendCaption")}</p>}
        {legend.length > 0 && (
          <ul className="flex flex-col gap-0.5" data-testid="viewer-legend">
            {legend.map((l: LegendEntry) => (
              <li key={l.key}>
                <button
                  className={cn("flex min-h-6 w-full items-center gap-2 px-1 text-left hover:bg-accent", legendPick === l.key && "bg-selection")}
                  aria-pressed={legendPick === l.key}
                  onClick={() => setLegendPick((k) => (k === l.key ? null : l.key))}
                  data-testid="viewer-legend-entry"
                  data-key={l.key}
                  data-count={l.guids.length}
                >
                  <span className="size-3 shrink-0" style={{ background: hex(l.color) }} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{l.translate ? t(`legend.${l.label}`) : l.label}</span>
                  <span className="tabular-nums text-muted-foreground">{format.number(l.guids.length)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {section && <SectionBox bounds={section.bounds} box={section.box} onMove={moveSection} />}

        {focusLineRow && !picked.size && (
          <section className="flex flex-col gap-1" data-testid="viewer-focus-line">
            <h4 className="label-caps text-muted-foreground">{t("line")}</h4>
            <p>{focusLineRow.description}</p>
            <p className="text-muted-foreground">{t("lineElements", { count: links.elementsOf(focusLineRow.key).length })}</p>
            <ul className="flex max-h-64 flex-col overflow-auto">
              {links.elementsOf(focusLineRow.key).slice(0, LIST_LIMIT).map((g) => (
                <li key={g}>
                  <Tooltip content={g}><button className="min-h-6 w-full truncate text-left text-link hover:underline" onClick={() => setPicked(new Set([g]))} data-testid="viewer-line-element">
                    {elements[g]?.name ?? g}
                  </button></Tooltip>
                </li>
              ))}
            </ul>
            <MoreElements count={links.elementsOf(focusLineRow.key).length - LIST_LIMIT} />
          </section>
        )}

        {picked.size > 0 && (
          <section className="flex flex-col gap-2" data-testid="viewer-selection">
            <div className="flex items-center gap-2">
              <p className="flex-1">{t("picked", { elements: picked.size, lines: changedLines ? changedLines.length : pickedLines.length })}</p>
              <Tooltip content={t("clearSelection")}><Button variant="ghost" size="icon" aria-label={t("clearSelection")} onClick={() => setPicked(new Set())}>
                <X aria-hidden />
              </Button></Tooltip>
            </div>
            {changedLines && <ChangedLines rows={changedLines} onOpenLine={onOpenLine} />}
            {single ? (
              <ElementPanel
                runId={changedLines ? undefined : runId}
                guid={single}
                element={elements[single]}
                modelLabel={models.find((m) => m.versionId === modelOf.get(single))?.label}
                materials={[...new Set(links.linesOf(single).flatMap((l) => materialsOf(l)))]}
                filter={filter}
                onFilter={onFilter}
                onOpenLine={onOpenLine}
              />
            ) : changedLines ? null : (
              <ul className="flex flex-col gap-0.5">
                {pickedLines.map((l) => (
                  <li key={l.key}>
                    <LineLink line={lines?.find((x) => x.key === l.key)} lineKey={l.key} onOpenLine={onOpenLine} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </aside>
    </div>
  );
}

/** Without WebGL: say so, and list the elements (by storey), each one pickable for its lines (TF-106). */
function NoWebgl({ elements, onPick, picked }: { elements: SceneIndex["elements"]; onPick: (guid: string) => void; picked: ReadonlySet<string> }) {
  const t = useTranslations("viewer");
  const rows = useMemo(
    () => Object.entries(elements).sort(([, a], [, b]) => (a.storey ?? "").localeCompare(b.storey ?? "") || (a.ifcClass ?? "").localeCompare(b.ifcClass ?? "") || (a.name ?? "").localeCompare(b.name ?? "")),
    [elements],
  );
  return (
    <div className="absolute inset-0 flex flex-col gap-2 overflow-auto bg-background p-3" data-testid="viewer-no-webgl">
      <p role="status">{t("noWebgl")}</p>
      <ul className="flex flex-col" aria-label={t("elementList")}>
        {rows.slice(0, LIST_LIMIT).map(([guid, e]) => (
          <li key={guid}>
            <button type="button" className={cn("flex min-h-6 w-full items-center gap-3 px-1 text-left hover:bg-accent", picked.has(guid) && "bg-selection")} onClick={() => onPick(guid)} data-testid="viewer-list-element">
              <span className="min-w-0 flex-1 truncate">{e.name ?? guid}</span>
              <span className="text-muted-foreground">{e.ifcClass}</span>
              <span className="w-32 truncate text-muted-foreground">{e.storey}</span>
            </button>
          </li>
        ))}
      </ul>
      <MoreElements count={rows.length - LIST_LIMIT} />
    </div>
  );
}

/** "N more elements not listed" under a capped list (review D-55). */
function MoreElements({ count }: { count: number }) {
  const t = useTranslations("viewer");
  if (count <= 0) return null;
  return (
    <p className="text-muted-foreground" data-testid="viewer-more-elements">
      {t("moreElements", { count })}
    </p>
  );
}

/** The section box's six faces as sliders within the model's bounds (F07 §6). */
function SectionBox({ bounds, box, onMove }: { bounds: Box; box: Box; onMove: (axis: number, end: "min" | "max", value: number) => void }) {
  const t = useTranslations("viewer");
  return (
    <fieldset className="flex flex-col gap-1" data-testid="viewer-section-box">
      <legend className="label-caps text-muted-foreground">{t("section")}</legend>
      {AXES.flatMap((axis, i) =>
        (["min", "max"] as const).map((end) => (
          <label key={axis + end} className="flex items-center gap-2">
            <span className="w-28 shrink-0 text-muted-foreground">{t(end === "min" ? "sectionFrom" : "sectionTo", { axis: t(`sectionAxes.${axis}`) })}</span>
            <input
              type="range"
              className="min-w-0 flex-1"
              min={bounds.min[i]}
              max={bounds.max[i]}
              step={(bounds.max[i]! - bounds.min[i]!) / 200 || 0.01}
              value={box[end][i]}
              onChange={(e) => onMove(i, end, Number(e.target.value))}
            />
          </label>
        )),
      )}
    </fieldset>
  );
}

/** A picked element's lines in the Changes tab: before → after and Δ (F07 §9, F07-AC6). */
function ChangedLines({ rows, onOpenLine }: { rows: readonly ChangedLine[]; onOpenLine?: (key: string) => void }) {
  const t = useTranslations("viewer.changedLines");
  const format = useBoqFormat();
  const unitLabel = useUnit();
  const qty = (v: number | null) => (v === null ? "—" : format.quantity(v));
  return (
    <section className="flex flex-col gap-1" data-testid="viewer-changed-lines">
      <h4 className="label-caps text-muted-foreground">{t("title")}</h4>
      {rows.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      <ul className="flex flex-col gap-1.5">
        {rows.map((l) => (
          <li key={l.key} className="flex flex-col" data-testid="viewer-changed-line" data-key={l.key} data-change={l.change}>
            <LineLink line={l} lineKey={l.key} onOpenLine={l.change === "removed" ? undefined : onOpenLine} />
            <span className="flex flex-wrap gap-x-2 tabular-nums text-muted-foreground">
              <span>{t(`change.${l.change}`)}</span>
              <span data-testid="viewer-changed-before-after">
                {t("beforeAfter", { before: qty(l.before), after: qty(l.after), unit: unitLabel(l.unit) })}
              </span>
              {l.delta !== null && l.change !== "unchanged" && <span data-testid="viewer-changed-delta">{t("delta", { delta: `${l.delta > 0 ? "+" : ""}${qty(l.delta)}` })}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** An element's share of a line, in the project's display unit when the line has one (review E-07, D-09). */
function shareText(l: { unit: string; quantity: number | null; display?: { unit: string; quantity: number | null } }, quantity: (v: number) => string, unitLabel: (u: string) => string): string | undefined {
  const shown = l.display ?? { unit: l.unit, quantity: l.quantity };
  return shown.quantity === null || shown.quantity === undefined ? undefined : `${quantity(shown.quantity)} ${unitLabel(shown.unit)}`;
}

function LineLink({ line, lineKey, onOpenLine, share }: { line?: { description: string; unit: string }; lineKey: string; onOpenLine?: (key: string) => void; share?: string }) {
  const label = line?.description ?? lineKey;
  return (
    <span className="flex gap-2">
      {onOpenLine ? (
        <button className="min-h-6 min-w-0 flex-1 text-left text-link hover:underline" onClick={() => onOpenLine(lineKey)} data-testid="viewer-open-line" data-key={lineKey}>
          {label}
        </button>
      ) : (
        <span className="min-w-0 flex-1">{label}</span>
      )}
      {share && <span className="shrink-0 tabular-nums text-muted-foreground">{share}</span>}
    </span>
  );
}

/** F07 §4: a picked element and the lines it contributes to, with its share. */
function ElementPanel({
  runId,
  guid,
  element,
  modelLabel,
  materials,
  filter,
  onFilter,
  onOpenLine,
}: {
  runId?: string;
  guid: string;
  element?: SceneIndex["elements"][string];
  modelLabel?: string;
  /** The material terms the element's lines are keyed by (review D-54). */
  materials: string[];
  filter?: ViewerFilter;
  onFilter?: (patch: ViewerFilter) => void;
  onOpenLine?: (key: string) => void;
}) {
  const unitLabel = useUnit();
  const t = useTranslations("viewer.element");
  const format = useBoqFormat();
  const detail = useElementLines(runId, guid);
  // Class, type and material each offer "show only this" on the shared filter bar (review D-54).
  const rows: [string, string | undefined, (keyof ViewerFilter)?][] = [
    [t("class"), element?.ifcClass ?? detail.data?.ifcClass, "ifcClass"],
    [t("name"), element?.name ?? detail.data?.name],
    [t("type"), element?.type ?? detail.data?.type, "typeName"],
    [t("storey"), element?.storey ?? detail.data?.storey],
    [t("model"), modelLabel],
    [t("status"), detail.data?.status ? t(`statuses.${detail.data.status}`) : undefined],
    ...materials.map((m): [string, string, keyof ViewerFilter] => [t("material"), m, "material"]),
  ];
  const filterButton = (key: keyof ViewerFilter, value: string) => {
    if (!onFilter) return null;
    const on = filter?.[key] === value;
    const label = on ? t("unfilter", { value }) : t("filterBy", { value });
    return (
      <Tooltip content={label}>
        <Button variant="ghost" size="icon-sm" aria-label={label} aria-pressed={on} onClick={() => onFilter({ [key]: on ? undefined : value })} data-testid={`viewer-filter-${key}`} data-value={value}>
          <ListFilter aria-hidden />
        </Button>
      </Tooltip>
    );
  };
  return (
    <div className="flex flex-col gap-2" data-testid="viewer-element" data-guid={guid}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows
          .filter(([, v]) => v)
          .map(([k, v, key]) => (
            <div key={`${k}:${v}`} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="flex min-w-0 items-center gap-1 break-words">
                <span className="min-w-0 flex-1">{v}</span>
                {key && filterButton(key, v!)}
              </dd>
            </div>
          ))}
        <dt className="text-muted-foreground">{t("globalId")}</dt>
        <dd className="font-mono">{guid}</dd>
      </dl>
      {runId && (
        <>
          <h4 className="label-caps text-muted-foreground">{t("lines")}</h4>
          {detail.data && detail.data.lines.length === 0 && <p className="text-muted-foreground">{t("noLines")}</p>}
          <ul className="flex flex-col gap-0.5" data-testid="viewer-element-lines">
            {detail.data?.lines.map((l) => (
              <li key={l.lineKey} data-testid="viewer-element-line" data-key={l.lineKey} data-share={l.quantity ?? ""}>
                <LineLink
                  line={{ description: l.description, unit: l.unit }}
                  lineKey={l.lineKey}
                  onOpenLine={onOpenLine}
                  share={shareText(l, format.quantity, unitLabel)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
