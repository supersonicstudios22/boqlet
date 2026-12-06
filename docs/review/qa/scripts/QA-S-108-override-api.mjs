// QA-S-108 · Line edits through the API-only endpoints: setOverride, listOverrides, removeOverride; an override on a
// key the run doesn't have becomes an `orphan_override` question at the next run (BR-09), never dropped silently.
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, regenerate } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-108");
const f = await sheetFixture();
const who = f.est;
const { boq, run } = await newBoq(f, "Overrides API", who);
const lines = await qa.allLines(who, run.id);
const line = lines.find((l) => l.source === "measured" && typeof l.quantity === "number" && l.quantity > 1);

// 1. setOverride (quantity + reason)
const set = await qa.call(who, "POST", `/boqs/${boq.id}/overrides`, { lineKey: line.key, quantity: 99.5, reason: "QA: measured on site" });
t.ok(set.status === 200 && set.body?.quantity === 99.5, "POST /boqs/{b}/overrides answers 200 with the edit", { status: set.status, body: set.body?.quantity });
t.ok(set.body?.engineQuantityAtEdit === line.quantity, "the edit records the engine's quantity at the edit", set.body?.engineQuantityAtEdit);
const noReason = await qa.call(who, "POST", `/boqs/${boq.id}/overrides`, { lineKey: line.key, quantity: 5 });
t.ok(noReason.status >= 400 && noReason.status < 500, "a quantity edit without a reason is refused (4xx)", { status: noReason.status, code: noReason.body?.code });
const unitOnly = await qa.call(who, "POST", `/boqs/${boq.id}/overrides`, { lineKey: line.key, unit: "m" });
t.ok(unitOnly.status === 409 && unitOnly.body?.code === "unit_needs_quantity", "a unit edit without a quantity answers 409 unit_needs_quantity", { status: unitOnly.status, code: unitOnly.body?.code });

// 2. listOverrides
const list = await qa.must(who, "GET", `/boqs/${boq.id}/overrides`);
const mine = list.find((o) => o.lineKey === line.key);
t.ok(list.length === 1 && mine?.quantity === 99.5 && mine?.reason === "QA: measured on site", "GET /boqs/{b}/overrides lists it with its reason", list.length);
t.ok(mine?.createdBy?.id === who.id || mine?.createdBy?.name, "the edit names who made it", mine?.createdBy);

// the same effect as the app's batch: the next run shows the edited quantity with the engine's value
const run2 = await regenerate(who, boq.id);
const edited = (await qa.allLines(who, run2.id)).find((l) => l.key === line.key);
t.ok(edited?.quantity === 99.5, "after Generate the line has the edited quantity", edited?.quantity);
t.ok(edited?.overridden && (edited.overridden.engineQuantity === line.quantity || edited.overridden.quantity !== undefined), "the line is marked overridden and keeps the engine's value", edited?.overridden);

// 3. removeOverride
const del = await qa.call(who, "DELETE", `/overrides/${mine.id}`);
t.ok(del.status === 204, "DELETE /overrides/{id} answers 204", del.status);
t.ok((await qa.must(who, "GET", `/boqs/${boq.id}/overrides`)).length === 0, "the list is empty after removing");
const delAgain = await qa.call(who, "DELETE", `/overrides/${mine.id}`);
t.ok(delAgain.status === 404, "removing it again answers 404", delAgain.status);
const run3 = await regenerate(who, boq.id);
const restored = (await qa.allLines(who, run3.id)).find((l) => l.key === line.key);
t.ok(restored?.quantity === line.quantity && !restored?.overridden, "after Generate the engine's value is back", restored?.quantity);

// 4. an override on a key the run doesn't have -> orphan_override question
const ghost = "walls | QA ghost type that does not exist | True |  | m2";
const orphan = await qa.call(who, "POST", `/boqs/${boq.id}/overrides`, { lineKey: ghost, quantity: 7, reason: "QA orphan" });
t.ok(orphan.status === 200, "an override on an unknown key is stored (it may match a later model)", orphan.status);
const run4 = await regenerate(who, boq.id);
const qs = await qa.must(who, "GET", `/runs/${run4.id}/questions`);
const q = qs.find((x) => (x.kind ?? x.question?.kind) === "orphan_override");
t.ok(!!q, "the next run asks an orphan_override question", qs.map((x) => x.kind));
t.ok(q && JSON.stringify(q).includes("QA ghost type"), "the question names the edited line", q?.message);
t.ok((await qa.must(who, "GET", `/boqs/${boq.id}/overrides`)).some((o) => o.lineKey === ghost), "the orphan edit is kept, not dropped");

// viewer may not
const viewerSet = await qa.call(f.viewer, "POST", `/boqs/${boq.id}/overrides`, { lineKey: line.key, quantity: 1, reason: "x" });
t.ok(viewerSet.status === 403 || viewerSet.status === 404, "a viewer is refused", viewerSet.status);
await qa.evidence("QA-S-108-orphan", { question: q });
process.exit(t.done() === "pass" ? 0 : 1);
