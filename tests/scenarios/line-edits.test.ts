import { beforeAll, describe, expect, it } from "vitest";
import type { Schemas } from "@ifc-boq/api";
import { client } from "../support/env";
import { duplexBytes, uploadVersion, waitForVersion } from "../support/models";
import { signUp, uniqueEmail, type TestUser } from "../support/users";
import { xlsxRows } from "../support/xlsx";

/**
 * F06 §6–7 line edits and manual lines (FE-011) on the Duplex: every kind of edit and a manual line
 * survive regeneration and a new model version (F06-AC3, AC6); the rules that refuse an edit (AC4).
 * The engine applies the edits (EN-003).
 */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const SYSTEM = "acme-cost-codes";
type Api = ReturnType<typeof client>;
type Line = Schemas["RunLine"];

let owner: TestUser;
let modelId: string;
let boq: Schemas["Boq"];
let lines: Line[];

async function finished(api: Api, runId: string) {
  const deadline = Date.now() + 120_000;
  for (;;) {
    const { data } = await api.GET("/runs/{runId}", { params: { path: { runId } } });
    if (data && data.status !== "queued" && data.status !== "running") return data;
    if (Date.now() > deadline) throw new Error("run did not finish");
    await new Promise((r) => setTimeout(r, 250));
  }
}
async function generate(api: Api) {
  const { data } = await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId: boq.currentRevision.id } } });
  const run = await finished(api, data!.run.id);
  const { data: page } = await api.GET("/runs/{runId}/lines", { params: { path: { runId: run.id } } });
  return { run, lines: page!.items };
}
const pendingChanges = async (api: Api) => (await api.GET("/boqs/{boqId}", { params: { path: { boqId: boq.id } } })).data!.currentRevision.pendingChanges;
const setOverride = (api: Api, body: Schemas["LineOverrideInput"]) => api.POST("/boqs/{boqId}/overrides", { params: { path: { boqId: boq.id } }, body });

beforeAll(async () => {
  owner = await signUp("Edits Owner", uniqueEmail("edits"));
  const api = client(owner.token);
  const { data: org } = await api.POST("/orgs", { body: { name: "Edits Firm", slug: slug("edits") } });
  const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org!.id } }, body: { name: "Duplex" } });
  const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId: project!.id } }, body: { name: "Architecture", discipline: "architecture" } });
  modelId = model!.id;
  const version = await uploadVersion(owner, modelId, await duplexBytes(), "Ifc2x3_Duplex_Architecture.ifc");
  expect((await waitForVersion(owner, version.id)).status).toBe("ready");
  const { data: presets } = await api.GET("/orgs/{orgId}/presets", { params: { path: { orgId: org!.id }, query: { kind: "classification" } } });
  const codes = presets!.find((p) => p.slug === SYSTEM)!.latestPublishedVersion!.id;
  const { data } = await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project!.id } }, body: { name: "Edits", inputs: { classificationVersionIds: [codes] } } });
  boq = data!;
  lines = (await generate(api)).lines;
}, 240_000);

describe("refused edits (F06 §6, AC4)", () => {
  it("a new unit without a new quantity is 409 unit_needs_quantity", async () => {
    const line = lines.find((l) => l.quantity !== null)!;
    const { response, error } = await setOverride(client(owner.token), { lineKey: line.key, unit: "m3" });
    expect(response.status).toBe(409);
    expect(error).toMatchObject({ code: "unit_needs_quantity" });
  });

  it("a quantity or an exclusion without a reason is 400 reason_required; an unknown code is 400 unknown_code", async () => {
    const api = client(owner.token);
    const line = lines[0]!;
    expect((await setOverride(api, { lineKey: line.key, quantity: 3 })).error).toMatchObject({ code: "reason_required" });
    expect((await setOverride(api, { lineKey: line.key, excluded: true, reason: "  " })).error).toMatchObject({ code: "reason_required" });
    expect((await setOverride(api, { lineKey: line.key, codes: { [SYSTEM]: "ZZ.99" } })).error).toMatchObject({ code: "unknown_code" });
    expect((await setOverride(api, { lineKey: line.key })).response.status).toBe(400);
    expect((await api.GET("/boqs/{boqId}/overrides", { params: { path: { boqId: boq.id } } })).data).toEqual([]);
    expect(await pendingChanges(api)).toEqual([]);
  });

  it("a manual line the engine can't read is refused when it is added, not by every later run (TF-075)", async () => {
    const api = client(owner.token);
    const add = (item: Record<string, unknown>) => api.POST("/boqs/{boqId}/manual-items", { params: { path: { boqId: boq.id } }, body: { item: item as never } });
    for (const item of [
      { id: "X1", description: "d", unit: "m", kind: "bogus" },
      { id: "X1", description: "d", unit: "m", kind: "other", colour: 1 },
      { id: "X1", description: "d", unit: "m", kind: "other", quantity: "three" },
      { id: "X1", description: "d", unit: "m", kind: "other", tags: [1] },
    ]) {
      const res = await add(item);
      expect(res.response.status, JSON.stringify(item)).toBe(400);
      expect(res.error).toMatchObject({ code: "invalid_body" });
    }
    expect((await api.GET("/boqs/{boqId}/manual-items", { params: { path: { boqId: boq.id } } })).data).toEqual([]);
  });

  it("a batch is all or nothing", async () => {
    const api = client(owner.token);
    const { response } = await api.POST("/boqs/{boqId}/overrides/batch", {
      params: { path: { boqId: boq.id } },
      body: { overrides: [{ lineKey: lines[0]!.key, excluded: true, reason: "Out of scope" }, { lineKey: lines[1]!.key, excluded: true }] },
    });
    expect(response.status).toBe(400);
    expect((await api.GET("/boqs/{boqId}/overrides", { params: { path: { boqId: boq.id } } })).data).toEqual([]);
  });
});

describe("edits and a manual line survive regeneration and a new model version (F06 AC3, AC6)", () => {
  let quantityLine: Line, textLine: Line, movedLine: Line, excludedLine: Line, reorderedLine: Line;
  let target: string;
  const manualId = `manual-${Math.random().toString(16).slice(2, 10)}`;

  it("saves each edit at once; they wait for a regenerate", async () => {
    const api = client(owner.token);
    const measured = lines.filter((l) => l.quantity !== null && l.codes[SYSTEM]);
    [quantityLine, textLine, movedLine, excludedLine, reorderedLine] = measured as [Line, Line, Line, Line, Line];
    target = movedLine.codes[SYSTEM]!.code === "A.01" ? "A.02" : "A.01";

    const quantity = await setOverride(api, { lineKey: quantityLine.key, quantity: 123.45, reason: "Measured on site" });
    expect(quantity.response.status).toBe(200);
    expect(quantity.data).toMatchObject({ lineKey: quantityLine.key, quantity: 123.45, reason: "Measured on site" });
    await setOverride(api, { lineKey: textLine.key, description: "Edited text" });
    await setOverride(api, { lineKey: movedLine.key, codes: { [SYSTEM]: target } });
    await setOverride(api, { lineKey: excludedLine.key, excluded: true, reason: "By the client" });
    await setOverride(api, { lineKey: reorderedLine.key, sortAfter: quantityLine.key });
    // Editing one line again replaces its edits.
    await setOverride(api, { lineKey: quantityLine.key, quantity: 120, unit: quantityLine.unit, reason: "Measured on site" });

    const { response, data } = await api.POST("/boqs/{boqId}/manual-items", {
      params: { path: { boqId: boq.id } },
      body: { item: { id: manualId, kind: "preliminary", description: "Site hoarding", unit: "m", quantity: 42 }, codes: { [SYSTEM]: "A.01" }, sortHint: quantityLine.key },
    });
    expect(response.status).toBe(201);
    expect(data).toMatchObject({ item: { id: manualId }, codes: { [SYSTEM]: "A.01" } });

    const overrides = (await api.GET("/boqs/{boqId}/overrides", { params: { path: { boqId: boq.id } } })).data!;
    expect(overrides).toHaveLength(5);
    expect(overrides.find((o) => o.lineKey === quantityLine.key)).toMatchObject({ quantity: 120 });
    expect(await pendingChanges(api)).toEqual(["adjustments"]);
  });

  const checkApplied = (after: Line[]) => {
    const byKey = new Map(after.map((l) => [l.key, l]));
    expect(byKey.get(quantityLine.key)).toMatchObject({ quantity: 120, overridden: { fields: ["quantity", "unit"], engineQuantity: quantityLine.quantity, reason: "Measured on site" } });
    expect(byKey.get(textLine.key)).toMatchObject({ description: "Edited text", overridden: { fields: ["description"], engineDescription: textLine.description } });
    expect(byKey.get(movedLine.key)!.codes[SYSTEM]!.code).toBe(target);
    expect(byKey.get(movedLine.key)!.overridden).toMatchObject({ fields: ["codes"], engineCodes: { [SYSTEM]: movedLine.codes[SYSTEM]!.code } });
    expect(byKey.get(excludedLine.key)).toMatchObject({ excluded: true, quantity: excludedLine.quantity, overridden: { fields: ["excluded"], reason: "By the client" } });
    // Only the moved line's code changed, other lines keep theirs.
    expect(byKey.get(quantityLine.key)!.codes[SYSTEM]!.code).toBe(quantityLine.codes[SYSTEM]!.code);
    const keys = after.map((l) => l.key);
    // Both follow the quantity line: the line edit is applied after the manual line's hint, so it sits closer.
    expect(keys.indexOf(reorderedLine.key)).toBe(keys.indexOf(quantityLine.key) + 1);
    const manual = byKey.get(manualId)!;
    expect(manual).toMatchObject({ ruleKind: "manual", description: "Site hoarding", unit: "m", quantity: 42 });
    expect(manual.codes[SYSTEM]).toMatchObject({ code: "A.01", path: [{ code: "A.01" }] });
    expect(keys.indexOf(manualId)).toBe(keys.indexOf(quantityLine.key) + 2);
    expect(after.length).toBe(lines.length + 1);
  };

  it("regenerating applies them", async () => {
    const api = client(owner.token);
    const second = await generate(api);
    expect(second.run.status).toBe("complete");
    checkApplied(second.lines);
    expect(await pendingChanges(api)).toEqual([]);
  }, 180_000);

  it("a new model version keeps them (line keys don't depend on the version)", async () => {
    const api = client(owner.token);
    const version = await uploadVersion(owner, modelId, await duplexBytes(), "Ifc2x3_Duplex_Architecture_v2.ifc");
    expect((await waitForVersion(owner, version.id)).status).toBe("ready");
    const { data: revision } = await api.PATCH("/revisions/{revisionId}", {
      params: { path: { revisionId: boq.currentRevision.id } },
      body: { inputs: { models: [{ modelId, modelVersionId: version.id, discipline: "architecture" }] } },
    });
    expect(revision!.pendingChanges).toEqual(["inputs.models"]);
    checkApplied((await generate(api)).lines);
  }, 240_000);

  it("restoring a line and deleting the manual line apply on the next run", async () => {
    const api = client(owner.token);
    const overrides = (await api.GET("/boqs/{boqId}/overrides", { params: { path: { boqId: boq.id } } })).data!;
    const excluded = overrides.find((o) => o.lineKey === excludedLine.key)!;
    expect((await api.DELETE("/overrides/{overrideId}", { params: { path: { overrideId: excluded.id } } })).response.status).toBe(204);
    const manual = (await api.GET("/boqs/{boqId}/manual-items", { params: { path: { boqId: boq.id } } })).data!;
    expect((await api.DELETE("/manual-items/{itemId}", { params: { path: { itemId: manual[0]!.id } } })).response.status).toBe(204);
    expect(await pendingChanges(api)).toEqual(["adjustments"]);
    const after = (await generate(api)).lines;
    const line = after.find((l) => l.key === excludedLine.key)!;
    expect(line.excluded).toBeUndefined();
    expect(line.overridden).toBeUndefined();
    expect(after.some((l) => l.key === manualId)).toBe(false);
  }, 180_000);
});

describe("checking a manual line's formula (F06 §7)", () => {
  it("passes a formula over building values and names the problem in a broken one", async () => {
    const api = client(owner.token);
    const parent = boq.currentRevision.inputs.ruleSetVersionId;
    // The engine syntax-checks formula slots, so the formula goes in one the manual line points to.
    const doc = (formula: string) => ({
      schemaVersion: "1.0",
      id: "manual-check",
      name: "Check",
      version: "1",
      extends: "",
      params: { manual_formula: { type: "formula", label: "Formula", value: formula, unit: "m3" } },
      manual: [{ id: "manual-x", kind: "other", description: "Check", unit: "m3", formula: { param: "manual_formula" } }],
    });
    const good = await api.POST("/presets/check", { body: { kind: "rule_set", doc: doc("building.gross_volume / 100"), parentVersionIds: [parent] } });
    expect(good.data).toMatchObject({ ok: true, problems: [] });
    const bad = await api.POST("/presets/check", { body: { kind: "rule_set", doc: doc("building.gross_volume / / 100"), parentVersionIds: [parent] } });
    expect(bad.data!.ok).toBe(false);
    expect(bad.data!.problems.length).toBeGreaterThan(0);
    // review A-27: 2,000 brackets were a RecursionError, reported as 503 engine_unavailable; now a problem with its place
    const deep = await api.POST("/presets/check", { body: { kind: "rule_set", doc: doc("(".repeat(2000) + "1" + ")".repeat(2000)), parentVersionIds: [parent] } });
    expect(deep.response.status).toBe(200);
    expect(deep.data!.ok).toBe(false);
    expect(deep.data!.problems.join(" ")).toMatch(/nested too deeply at \d+/);
  });
});

describe("a reorder of a line that is gone (BR-09, TF-052)", () => {
  it("is not dropped: the run asks about it (orphan_override)", async () => {
    const api = client(owner.token);
    const { data: item, response } = await api.POST("/boqs/{boqId}/manual-items", {
      params: { path: { boqId: boq.id } },
      body: { item: { id: "tf052-moved", kind: "other", description: "Moved and then removed", unit: "nr", quantity: 1 } as never },
    });
    expect(response.status).toBe(201);
    const { lines: withItem } = await generate(api);
    expect(withItem.some((l) => l.key === "tf052-moved")).toBe(true);
    expect((await setOverride(api, { lineKey: "tf052-moved", sortAfter: null })).response.status).toBe(200);
    expect((await api.DELETE("/manual-items/{itemId}", { params: { path: { itemId: item!.id } } })).response.status).toBe(204);
    const { run } = await generate(api);
    const { data: questions } = await api.GET("/runs/{runId}/questions", { params: { path: { runId: run.id } } });
    expect(questions!.map((q) => q.id)).toContain("orphan:tf052-moved");
    await api.DELETE("/overrides/{overrideId}", { params: { path: { overrideId: (await api.GET("/boqs/{boqId}/overrides", { params: { path: { boqId: boq.id } } })).data!.find((o) => o.lineKey === "tf052-moved")!.id } } });
  }, 240_000);
});

describe("the Excel of a run while an edit waits for the next run (review A-41, CAS-002)", () => {
  async function exported(api: Api, runId: string) {
    const { data: job } = await api.POST("/runs/{runId}/exports", { params: { path: { runId } }, body: { format: "xlsx" } });
    const deadline = Date.now() + 60_000;
    let done = job!;
    while (done.status === "queued" || done.status === "running") {
      if (Date.now() > deadline) throw new Error("export did not finish");
      await new Promise((r) => setTimeout(r, 250));
      done = (await api.GET("/jobs/{jobId}", { params: { path: { jobId: job!.id } } })).data!;
    }
    expect(done.status).toBe("succeeded");
    const exportId = (done.output as { exportId: string }).exportId;
    const meta = (await api.GET("/exports/{exportId}", { params: { path: { exportId } } })).data!;
    const cover = Object.fromEntries((await xlsxRows(owner, exportId, "Cover")).filter((r) => r[0]).map((r) => [r[0], r[1]]));
    return { meta, cover, boqRows: await xlsxRows(owner, exportId, "BoQ") };
  }

  it("the last run's Excel keeps its number and says what it leaves out; after generating, the new run's Excel has the edit and another name", async () => {
    const api = client(owner.token);
    const { run, lines: current } = await generate(api);
    const line = current.find((l) => l.quantity !== null && l.quantity !== 123.45 && !l.overridden && !l.excluded)!;
    expect((await setOverride(api, { lineKey: line.key, quantity: 123.45, reason: "verify CAS-002" })).response.status).toBe(200);
    expect(await pendingChanges(api)).toEqual(["adjustments"]);

    const last = await exported(api, run.id);
    expect(last.boqRows.find((r) => r[8] === line.key)![3]).toBe(line.quantity);
    expect(String(last.cover["Not included"])).toMatch(/^Changes made after this run \(.+\): line edits\. Generate the BoQ again to include them\.$/);
    expect(last.meta.fileName).toMatch(/_run\d{8}-\d{6}\.xlsx$/);

    const { run: next } = await generate(api);
    const fresh = await exported(api, next.id);
    expect(fresh.boqRows.find((r) => r[8] === line.key)![3]).toBe(123.45);
    expect(fresh.cover["Not included"]).toBeUndefined();
    expect(fresh.meta.fileName).not.toBe(last.meta.fileName);
  }, 300_000);
});

describe("work beyond the model (review D-37)", () => {
  it("a manual line \"10 % of line X\" updates when X changes, and its trace names X", async () => {
    const api = client(owner.token);
    const { lines: current } = await generate(api);
    const x = current.find((l) => l.quantity !== null && l.quantity > 0 && !l.overridden && !l.excluded && l.ruleKind !== "manual")!;
    const id = slug("tenth");
    const formula = `line("${x.key.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}") * 0.1`;
    const added = await api.POST("/boqs/{boqId}/manual-items", { params: { path: { boqId: boq.id } }, body: { item: { id, kind: "other", description: "Ten per cent", unit: x.unit as never, formula } } });
    expect(added.response.status).toBe(201);
    const first = (await generate(api)).lines.find((l) => l.key === id)!;
    expect(first.quantity).toBeCloseTo(x.quantity! * 0.1, 4);
    expect(first.source).toBe("manual");
    const edited = await setOverride(api, { lineKey: x.key, quantity: 200, reason: "Measured on site" });
    expect(edited.response.status).toBe(200);
    const after = (await generate(api)).lines.find((l) => l.key === id)!;
    expect(after.quantity).toBeCloseTo(20, 6);
    expect((await api.DELETE("/overrides/{overrideId}", { params: { path: { overrideId: edited.data!.id } } })).response.status).toBe(204);
    expect((await api.DELETE("/manual-items/{itemId}", { params: { path: { itemId: added.data!.id } } })).response.status).toBe(204);
  }, 300_000);

  it("a CSV of 20 lines imports as manual lines (read, map, add all at once)", async () => {
    const api = client(owner.token);
    const csv = ["Ref;Description;Unit;Qty", ...Array.from({ length: 20 }, (_, i) => `A.01;Imported item ${i + 1};m2;${i + 1}.5`)].join("\n");
    const read = await api.POST("/boqs/{boqId}/line-import/read", {
      params: { path: { boqId: boq.id } },
      body: { file: "block.csv" },
      bodySerializer: () => {
        const form = new FormData();
        form.append("file", new Blob([csv]), "block.csv");
        return form;
      },
    });
    expect(read.response.status).toBe(200);
    const sheet = read.data!.sheets[0]!;
    expect(sheet.guess).toMatchObject({ headerRow: 0, code: 0, description: 1, unit: 2, quantity: 3 });
    const built = await api.POST("/boqs/{boqId}/line-import/build", {
      params: { path: { boqId: boq.id } },
      body: { rows: sheet.rows, headerRow: 0, description: 1, unit: 2, quantity: 3, code: 0, system: SYSTEM },
    });
    expect(built.response.status).toBe(200);
    expect(built.data!.problems).toEqual([]);
    expect(built.data!.items).toHaveLength(20);
    const applied = await api.POST("/boqs/{boqId}/overrides/batch", { params: { path: { boqId: boq.id } }, body: { manualItems: built.data!.items.map((i) => i.input) } });
    expect(applied.response.status).toBe(200);
    const ids = built.data!.items.map((i) => i.input.item.id);
    const after = (await generate(api)).lines.filter((l) => ids.includes(l.key));
    expect(after).toHaveLength(20);
    expect(after.find((l) => l.description === "Imported item 1")).toMatchObject({ quantity: 1.5, unit: "m2", source: "manual" });
    expect(after.every((l) => l.codes[SYSTEM]?.code === "A.01")).toBe(true);
    for (const record of applied.data!.manualItems ?? []) {
      expect((await api.DELETE("/manual-items/{itemId}", { params: { path: { itemId: record.id } } })).response.status).toBe(204);
    }
  }, 300_000);
});

describe("export formats besides the workbook (review D-40)", () => {
  it("a run exports as PDF, CSV and a dimension sheet, each its own file and kind", async () => {
    const api = client(owner.token);
    const { run, lines: current } = await generate(api);
    const exportAs = async (format: "pdf" | "csv" | "dimsheet" | "ifc") => {
      const { data: job, response } = await api.POST("/runs/{runId}/exports", { params: { path: { runId: run.id } }, body: { format } });
      expect(response.status).toBe(202);
      const deadline = Date.now() + 60_000;
      let done = job!;
      while (done.status === "queued" || done.status === "running") {
        if (Date.now() > deadline) throw new Error("export did not finish");
        await new Promise((r) => setTimeout(r, 250));
        done = (await api.GET("/jobs/{jobId}", { params: { path: { jobId: job!.id } } })).data!;
      }
      expect(done.status).toBe("succeeded");
      const exportId = (done.output as { exportId: string }).exportId;
      const meta = (await api.GET("/exports/{exportId}", { params: { path: { exportId } } })).data!;
      const file = await api.GET("/exports/{exportId}/download", { params: { path: { exportId } }, parseAs: "arrayBuffer" });
      return { meta, bytes: new Uint8Array(file.data as unknown as ArrayBuffer) };
    };
    const pdf = await exportAs("pdf");
    expect(pdf.meta).toMatchObject({ kind: "boq_pdf" });
    expect(pdf.meta.fileName).toMatch(/\.pdf$/);
    expect(new TextDecoder().decode(pdf.bytes.slice(0, 4))).toBe("%PDF");
    const csv = await exportAs("csv");
    expect(csv.meta).toMatchObject({ kind: "boq_csv" });
    const text = new TextDecoder().decode(csv.bytes); // the decoder drops the BOM the file starts with
    const rows = text.trim().split(/\r?\n/);
    expect(rows[0]).toMatch(/^Ref[,;]Section[,;]Description[,;]Unit[,;]Quantity/);
    expect(rows.length - 1).toBe(current.filter((l) => !l.excluded).length);
    const dims = await exportAs("dimsheet");
    expect(dims.meta).toMatchObject({ kind: "boq_dimsheet" });
    expect(dims.meta.fileName).toMatch(/_dimensions\.xlsx$/);
    const ifc = await exportAs("ifc");                       // review D-41
    expect(ifc.meta).toMatchObject({ kind: "boq_ifc" });
    expect(new TextDecoder().decode(ifc.bytes.slice(0, 13))).toBe("ISO-10303-21;");
    expect(new TextDecoder().decode(ifc.bytes)).toContain("IFCCOSTSCHEDULE");
    const { response } = await api.POST("/runs/{runId}/exports", { params: { path: { runId: run.id } }, body: { format: "gaeb" as never } });
    expect(response.status).toBe(400);
  }, 300_000);
});
