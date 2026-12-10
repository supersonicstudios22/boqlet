// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { RunLine } from "@/api/hooks/sheet";
import { buildLinks, scopedElements } from "@/features/viewer/links";
import { useSharedFilters } from "./filter-store";
import { filterLines, type FilterContext, type SheetFilters } from "./model";
import { changedKeys, elementPasses, factOptions, isMaterialKey, lineFacts, materialsOf, sinceOptions } from "./shared-filter";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function line(key: string, fields: Partial<RunLine> = {}): RunLine {
  return {
    key,
    ruleId: "r",
    ruleKind: "item",
    description: key,
    unit: "m2",
    quantity: 1,
    source: "measured",
    keys: {},
    trace: { formula: "", params: {}, elements: [] },
    codes: {},
    tags: [],
    notes: [],
    sortIndex: 0,
    ...fields,
  } as RunLine;
}
const els = (...guids: string[]) => ({ formula: "", params: {}, elements: guids.map((guid) => ({ guid, quantity: 1 })) });

// Two walls in concrete (a rule keyed by material), a brick wall keyed by an expression over the material, a slab
// whose rule does not key by material, and a derived line from the concrete walls.
const elements = {
  w1: { ifcClass: "IfcWall", type: "Wall 200" },
  w2: { ifcClass: "IfcWall", type: "Wall 300" },
  w3: { ifcClass: "IfcWall", type: "Brick 115" },
  s1: { ifcClass: "IfcSlab", type: "Slab 250" },
};
const lines = [
  line("walls-concrete", { keys: { ifc_class: "IfcWall", material: "concrete" }, trace: els("w1", "w2") }),
  line("walls-brick", { keys: { type_name: "Brick 115", 'IF(p.by_layer, material, "")': "brick" }, trace: els("w3") }),
  line("slab", { keys: { type_name: "Slab 250" }, trace: els("s1") }),
  line("plaster", { ruleKind: "derived", source: "derived", keys: { material: "concrete" }, trace: { formula: "", params: {}, elements: [], sourceLine: "walls-concrete" } }),
];

describe("material terms on lines (review D-54)", () => {
  it("reads the keys that hold a material: the field, a scoped field, an expression over it", () => {
    expect(["material", "layer_material", "src.material", 'IF(p.roof_breakdown = "layer", material, "")'].map(isMaterialKey)).toEqual([true, true, true, true]);
    expect(["type_name", "material_count", "ifc_class", 'IF(p.x, storey, "")'].map(isMaterialKey)).toEqual([false, false, false, false]);
    expect(materialsOf({ keys: { material: "concrete", type_name: "W1" } })).toEqual(["concrete"]);
    expect(materialsOf({ keys: { 'IF(p.by_layer, material, "")': "" } })).toEqual([]);
    expect(materialsOf({ keys: { layer_material: "brick", material: "brick" } })).toEqual(["brick"]);
    expect(materialsOf({})).toEqual([]);
  });
});

describe("classes and types through the line's elements (review D-54)", () => {
  const facts = lineFacts(lines, elements);
  it("collects each line's classes and types; a derived line takes its source line's", () => {
    expect([...facts.get("walls-concrete")!.types]).toEqual(["Wall 200", "Wall 300"]);
    expect([...facts.get("plaster")!.classes]).toEqual(["IfcWall"]);
    expect([...facts.get("slab")!.classes]).toEqual(["IfcSlab"]);
  });
  it("offers the values the lines have, sorted", () => {
    expect(factOptions(lines, facts)).toEqual({ classes: ["IfcSlab", "IfcWall"], types: ["Brick 115", "Slab 250", "Wall 200", "Wall 300"], materials: ["brick", "concrete"] });
    expect(factOptions(lines, null).classes).toEqual([]);
  });
  it("an element passes the class and type it has, and none the index doesn't know", () => {
    expect(elementPasses(elements.w1, { ifcClass: "IfcWall" })).toBe(true);
    expect(elementPasses(elements.w1, { ifcClass: "IfcWall", typeName: "Wall 300" })).toBe(false);
    expect(elementPasses(undefined, { ifcClass: "IfcWall" })).toBe(false);
    expect(elementPasses(undefined, {})).toBe(true);
  });
});

describe("filterLines with the shared filters (review D-54)", () => {
  const context = { facts: lineFacts(lines, elements) };
  const keys = (f: SheetFilters, ctx: FilterContext = context) => filterLines(lines, f, null, ctx).map((l) => l.key);
  it("by material: the lines keyed by that term", () => {
    expect(keys({ material: "concrete" })).toEqual(["walls-concrete", "plaster"]);
    expect(keys({ material: "brick" })).toEqual(["walls-brick"]);
  });
  it("by IFC class and type, through the elements", () => {
    expect(keys({ ifcClass: "IfcSlab" })).toEqual(["slab"]);
    expect(keys({ ifcClass: "IfcWall", typeName: "Brick 115" })).toEqual(["walls-brick"]);
  });
  it("until the scene index is in, a class filter lets every line through", () => {
    expect(keys({ ifcClass: "IfcSlab" }, {})).toHaveLength(lines.length);
  });
  it("changed since: the lines the change report found added or changed", () => {
    const changed = changedKeys([
      { lineKey: "slab", change: "changed" },
      { lineKey: "walls-brick", change: "added" },
      { lineKey: "gone", change: "removed" },
    ]);
    expect([...changed]).toEqual(["slab", "walls-brick"]);
    const since = { changedSince: { runId: "r0", label: "Tender" } };
    expect(filterLines(lines, since, null, { changed }).map((l) => l.key)).toEqual(["walls-brick", "slab"]);
    // While the report is computed, nothing is hidden.
    expect(filterLines(lines, since, null, {})).toBe(lines);
  });
});

describe("the saved versions to compare with", () => {
  it("lists saved versions with a finished run other than this one, newest first", () => {
    const revisions = [
      { label: "Working", number: 3, status: "draft", currentRun: { id: "r3", status: "complete" } },
      { label: "Tender", number: 2, status: "issued", currentRun: { id: "r2", status: "complete" } },
      { label: "Draft for review", number: 1, status: "in_review", currentRun: { id: "r1", status: "needs_input" } },
      { label: "Failed", number: 4, status: "approved", currentRun: { id: "r4", status: "failed" } },
    ];
    expect(sinceOptions(revisions, "r3")).toEqual([
      { runId: "r2", label: "Tender" },
      { runId: "r1", label: "Draft for review" },
    ]);
    expect(sinceOptions(revisions, "r2").map((o) => o.runId)).toEqual(["r1"]);
  });
});

describe("one filter for both panes (review D-54 acceptance)", () => {
  let root: Root | null = null;
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
  });

  /** The sheet and the 3D view as two consumers of the run's shared filters, as in the split view and the Viewer tab. */
  function mount() {
    const seen: { sheet?: ReturnType<typeof useSharedFilters>; viewer?: ReturnType<typeof useSharedFilters> } = {};
    function Sheet() {
      seen.sheet = useSharedFilters("run-1", null);
      return null;
    }
    function Viewer() {
      seen.viewer = useSharedFilters("run-1", undefined);
      return null;
    }
    const host = document.createElement("div");
    root = createRoot(host);
    act(() =>
      root!.render(
        <>
          <Sheet />
          <Viewer />
        </>,
      ),
    );
    return seen;
  }
  const links = buildLinks(lines.map((l) => ({ ...l, edited: false })), elements);
  const sheetLines = (f: SheetFilters) => filterLines(lines, f, null, { facts: lineFacts(lines, elements) }).map((l) => l.key);
  const modelElements = (f: SheetFilters) => {
    const shown = filterLines(lines, f, null, { facts: lineFacts(lines, elements) });
    return [...(scopedElements(shown.length === lines.length ? null : shown.map((l) => l.key), links, elements, { ifcClass: f.ifcClass, typeName: f.typeName }) ?? [])].sort();
  };

  it("filtering by material in 3D filters the sheet", () => {
    const seen = mount();
    // The element panel's "show only concrete" (model-viewer.tsx onFilter) patches the shared filters.
    act(() => seen.viewer![1]((f) => ({ ...f, material: "concrete" })));
    expect(seen.sheet![0]).toEqual({ material: "concrete" });
    expect(sheetLines(seen.sheet![0])).toEqual(["walls-concrete", "plaster"]);
    expect(modelElements(seen.viewer![0])).toEqual(["w1", "w2"]);
    act(() => seen.sheet![1]({}));
  });

  it("filtering by material in the sheet filters the 3D view; removing the chip clears both", () => {
    const seen = mount();
    act(() => seen.sheet![1]((f) => ({ ...f, material: "brick" })));
    expect(seen.viewer![0]).toEqual({ material: "brick" });
    expect(modelElements(seen.viewer![0])).toEqual(["w3"]);
    act(() => seen.sheet![1]((f) => ({ ...f, material: undefined })));
    expect(seen.viewer![0]).toEqual({});
    expect(modelElements(seen.viewer![0])).toEqual([]);
  });

  it("a class filter leaves only that class's elements of the lines in the model", () => {
    const seen = mount();
    act(() => seen.viewer![1]((f) => ({ ...f, typeName: "Wall 200" })));
    expect(sheetLines(seen.sheet![0])).toEqual(["walls-concrete", "plaster"]);
    // The concrete walls' line has two walls; only the one of that type is shown strongly.
    expect(modelElements(seen.sheet![0])).toEqual(["w1"]);
    act(() => seen.sheet![1]({}));
  });

  it("the Viewer tab keeps the classification the sheet chose for the code-group filter", () => {
    const seen = mount();
    function SheetIn() {
      seen.sheet = useSharedFilters("run-2", "uniclass");
      return null;
    }
    function ViewerIn() {
      seen.viewer = useSharedFilters("run-2", undefined);
      return null;
    }
    act(() =>
      root!.render(
        <>
          <SheetIn />
          <ViewerIn />
        </>,
      ),
    );
    act(() => seen.sheet![1]({ group: "Ss" }));
    act(() => seen.viewer![1]((f) => ({ ...f, material: "brick" })));
    expect(seen.viewer![2]).toBe("uniclass");
    expect(seen.sheet![0]).toEqual({ group: "Ss", material: "brick" });
    act(() => seen.sheet![1]({}));
  });
});
