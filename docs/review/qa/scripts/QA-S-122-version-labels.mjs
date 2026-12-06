// QA-S-122 · Version labels never reused (A … Z, AA). 27 saves by API; label conflicts forced afterwards.
import * as v from "./QA-S-120-132-ver-lib.mjs";
const { qa } = v;

const t = qa.checks("QA-S-122");
const s = await v.setup({ prefix: "qa-ver-lbl", sample: "S01", people: ["est"] });
const { people: P, boq } = s;
const est = P.est;
const labels = [];
let workingLabels = [];
for (let i = 0; i < 27; i++) {
  const b = await v.getBoq(est, boq.id);
  const rev = b.currentRevision;
  workingLabels.push(rev.label);
  // Every few saves, an edit and Generate between saves (the save precondition then needs a run)
  if (i % 9 === 4) {
    await v.editLine(est, boq.id, rev.currentRun.id, 1 + i);
    await v.runOn(est, rev.id);
  }
  const r = await qa.call(est, "POST", `/revisions/${rev.id}/issue`, { notModelledConfirmed: true, note: `save ${i + 1}` });
  if (r.status !== 200) { t.ok(false, `save ${i + 1} succeeds`, `${r.status} ${JSON.stringify(r.body)}`); break; }
  labels.push(r.body.label);
}
const expected = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "AA"];
t.ok(labels.join(",") === expected.join(","), "27 saves are labelled A…Z then AA (BR-26)", labels.join(","));
const b = await v.getBoq(est, boq.id);
t.ok(b.currentRevision.label === "AB", "the working version after AA is AB", b.currentRevision.label);

// Forced labels
const W = b.currentRevision.id;
const dupA = await qa.call(est, "POST", `/revisions/${W}/issue`, { notModelledConfirmed: true, label: "A" });
t.ok(dupA.status === 409 && v.code(dupA) === "label_taken", "forcing label A again: 409 label_taken", `${dupA.status} ${v.code(dupA)}`);
const dupSpaced = await qa.call(est, "POST", `/revisions/${W}/issue`, { notModelledConfirmed: true, label: "  Z  " });
t.ok(dupSpaced.status === 409 && v.code(dupSpaced) === "label_taken", "forcing ' Z ' (spaces) is the same label: 409 label_taken", `${dupSpaced.status} ${v.code(dupSpaced)}`);
const lower = await qa.call(est, "POST", `/revisions/${W}/issue`, { notModelledConfirmed: true, label: "c" });
const lowerOk = lower.status === 409;
// "c" next to "C" would be a second label that only differs by case (VER-1).
t.ok(lowerOk, "forcing 'c' while 'C' exists is the same label: 409 label_taken", `${lower.status} ${v.code(lower) ?? ""} label=${lower.body?.label ?? ""}`);
let next = (await v.getBoq(est, boq.id)).currentRevision;
// Force the label the next automatic one would take ("AD" when the working is AC), then check it is skipped
const forced = await qa.call(est, "POST", `/revisions/${next.id}/issue`, { notModelledConfirmed: true, label: "Tender-Ω" });
t.ok(forced.status === 200 && forced.body.label === "Tender-Ω", "a free custom label (Unicode) is accepted", `${forced.status} ${forced.body?.label}`);
next = (await v.getBoq(est, boq.id)).currentRevision;
const auto = next.label;
const forceNext = String.fromCharCode(auto.charCodeAt(auto.length - 1) + 1);
const ahead = auto.slice(0, -1) + forceNext; // e.g. AD when working is AC
const f2 = await qa.call(est, "POST", `/revisions/${next.id}/issue`, { notModelledConfirmed: true, label: ahead });
t.ok(f2.status === 200, `forcing the next automatic label ${ahead} on ${auto}`, `${f2.status} ${v.code(f2)}`);
const after = (await v.getBoq(est, boq.id)).currentRevision.label;
t.ok(after !== ahead, `the next working version skips the taken ${ahead}`, after);
const revs = await v.revisions(est, boq.id);
const all = revs.map((r) => r.label);
t.ok(new Set(all).size === all.length, "no label is used twice", all.join(","));
t.ok(revs.filter((r) => r.status !== "issued").length === 1, "one working version");
// 200 characters label (max) and 201
const long = await qa.call(est, "POST", `/revisions/${revs.find((r) => r.status !== "issued").id}/issue`, { notModelledConfirmed: true, label: "L".repeat(201) });
t.ok(long.status === 400, "a 201-character label is refused with 400", `${long.status} ${v.code(long)}`);
await qa.evidence("QA-S-122-labels", { labels, after, all, lower: `${lower.status} ${v.code(lower)} ${lower.body?.label ?? ""}`, lowerOk });
const r = t.done();
console.log(`QA-S-122: ${r.toUpperCase()}`);
process.exit(r === "pass" ? 0 : 1);
