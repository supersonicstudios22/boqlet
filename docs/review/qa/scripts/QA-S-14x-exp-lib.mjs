// Helpers of the EXP area's scripts (QA-S-140…QA-S-153): the area's fixture (an org with lead, estimator,
// approver and viewer; project P-exp with S05; BoQ "Exp A" with a classification, a quantity edit with a reason,
// an excluded line, a manual line, saved version A and a later working run), export download, the Python
// readers of the files (openpyxl, IfcOpenShell from engine/.venv) and the public share calls.
// Not a scenario: the scripts named QA-S-14x-… import it.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import { inflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import path from "node:path";
import * as qa from "./lib/qa.mjs";

export const PY = path.join(qa.ROOT, "engine", ".venv", existsSync(path.join(qa.ROOT, "engine", ".venv", "Scripts")) ? "Scripts/python.exe" : "bin/python");
export const TMP = path.join(os.tmpdir(), `qa-exp-${qa.RUN}`);
export const SECRET_REASON = "QA secret reason for the edit";

/** Runs a Python snippet (isolated, UTF-8) with arguments; answers its stdout parsed as JSON. */
export function py(code, ...args) {
  const res = spawnSync(PY, ["-I", "-X", "utf8", "-c", code, ...args], { encoding: "utf8", env: { ...process.env, PYTHONUTF8: "1" }, maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) throw new Error(`python failed: ${res.stderr.slice(-1500)}`);
  const out = res.stdout.trim();
  try { return JSON.parse(out); } catch { return out; }
}

// ------------------------------------------------------------------------------------- readers of the files

/** Every sheet of a workbook: names, visibility, print setup, header/footer, rows (values) and hidden columns. */
export const READ_XLSX = String.raw`
import json, sys
from openpyxl import load_workbook
wb = load_workbook(sys.argv[1])
out = {"sheets": []}
for ws in wb.worksheets:
    hf = {}
    for part in ("oddHeader", "oddFooter", "evenHeader", "firstHeader"):
        h = getattr(ws, part, None)
        if h is not None:
            hf[part] = " | ".join(x.text or "" for x in (h.left, h.center, h.right))
    hidden_cols = [k for k, d in ws.column_dimensions.items() if d.hidden]
    rows = []
    for row in ws.iter_rows(values_only=True):
        rows.append([v if isinstance(v, (int, float, str)) or v is None else str(v) for v in row])
    fmts = {}
    if ws.title in ("BoQ", "Calculation", "Dimensions", "Dimension sheet"):
        for r in ws.iter_rows(min_row=1, max_row=min(ws.max_row, 400)):
            for c in r:
                if isinstance(c.value, (int, float)) and c.column == 4:
                    fmts[c.row] = c.number_format
    out["sheets"].append({
        "title": ws.title, "state": ws.sheet_state,
        "orientation": ws.page_setup.orientation, "fitToWidth": ws.page_setup.fitToWidth, "fitToHeight": ws.page_setup.fitToHeight,
        "fitToPage": bool(ws.sheet_properties.pageSetUpPr and ws.sheet_properties.pageSetUpPr.fitToPage),
        "printTitleRows": ws.print_title_rows, "headerFooter": hf, "hiddenCols": hidden_cols, "rows": rows, "fmts": fmts,
    })
print(json.dumps(out, ensure_ascii=False, default=str))
`;

/** The IFC cost schedule: schema, schedules, cost items with their quantities, any cost values. */
export const READ_IFC = String.raw`
import json, sys
import ifcopenshell
f = ifcopenshell.open(sys.argv[1])
items = []
for ci in f.by_type("IfcCostItem"):
    qs = []
    for q in (ci.CostQuantities or []):
        val = None
        for attr in ("LengthValue", "AreaValue", "VolumeValue", "CountValue", "WeightValue", "TimeValue"):
            if hasattr(q, attr):
                val = getattr(q, attr); kind = attr
        qs.append({"type": q.is_a(), "name": q.Name, "value": val, "unit": (q.Unit.Name if getattr(q, "Unit", None) and hasattr(q.Unit, "Name") else None)})
    nested = []
    for rel in (ci.IsNestedBy or []):
        nested += [o.GlobalId for o in rel.RelatedObjects]
    items.append({"id": ci.GlobalId, "name": ci.Name, "identification": ci.Identification, "description": ci.Description,
                  "values": len(ci.CostValues or []), "quantities": qs, "children": nested})
units = []
for ua in f.by_type("IfcUnitAssignment"):
    for u in ua.Units:
        if u.is_a("IfcSIUnit"):
            units.append([u.UnitType, (u.Prefix or "") + u.Name])
        else:
            units.append([getattr(u, "UnitType", None), u.is_a()])
print(json.dumps({"schema": f.schema, "schedules": [s.Name for s in f.by_type("IfcCostSchedule")],
  "costValues": len(f.by_type("IfcCostValue")), "items": items, "units": units}, ensure_ascii=False, default=str))
`;

/** The PDF through pdftotext (Git for Windows ships xpdf's): each page's text (content order), the page sizes, the fonts. */
export function readPdf(file) {
  const exe = process.env.QA_PDFTOTEXT ?? (existsSync("C:/Program Files/Git/mingw64/bin/pdftotext.exe") ? "C:/Program Files/Git/mingw64/bin/pdftotext.exe" : "pdftotext");
  const text = spawnSync(exe, ["-raw", "-enc", "UTF-8", file, "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (text.status !== 0) throw new Error(`pdftotext failed: ${text.stderr}`);
  const texts = text.stdout.split("\f");
  if (texts.at(-1).trim() === "") texts.pop();
  // Page sizes and fonts: the raw file plus every Flate stream inflated (object streams hide the page dictionaries).
  const raw = readFileSync(file);
  let all = raw.toString("latin1");
  for (const m of all.matchAll(/stream\r?\n/g)) {
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start, "latin1");
    try { all += "\n" + inflateSync(raw.subarray(start, end)).toString("latin1"); } catch { /* not Flate */ }
  }
  const boxes = [...all.matchAll(/\/MediaBox\s*\[\s*([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s*\]/g)].map((m) => ({ w: +m[3] - +m[1], h: +m[4] - +m[2] }));
  const fonts = [...new Set([...all.matchAll(/\/BaseFont\s*\/([A-Za-z0-9+_-]+)/g)].map((m) => m[1]))];
  return { pages: texts.map((t) => ({ text: t })), boxes, fonts };
}

export const readXlsx = (file) => py(READ_XLSX, file);
export const readIfc = (file) => py(READ_IFC, file);

/** The BoQ sheet's table: header row index and the rows below it as objects by header name. */
export function boqTable(sheet) {
  const h = sheet.rows.findIndex((r) => r.some((v) => v === "Ref") && r.some((v) => typeof v === "string" && /^(Quantity|Qty)/i.test(v)));
  const header = sheet.rows[h] ?? [];
  const body = sheet.rows.slice(h + 1).map((r, i) => ({ excelRow: h + 2 + i, cells: r, ...Object.fromEntries(header.map((name, j) => [name ?? `col${j + 1}`, r[j]])) }));
  return { headerRow: h + 1, header, body };
}

// ---------------------------------------------------------------------------------------------- the API

export async function job(who, id, timeoutMs = 45 * 60_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const j = (await qa.call(who, "GET", `/jobs/${id}`)).body;
    if (j && !["queued", "running"].includes(j.status)) return j;
    if (Date.now() > until) throw new Error(`job ${id} still ${j?.status}`);
    await qa.sleep(700);
  }
}

/** Exports a run (`body` as exportRun takes it), waits, downloads to `name` under TMP; answers { file, job, meta, bytes }. */
export async function exportTo(who, runId, body, name) {
  const started = await qa.call(who, "POST", `/runs/${runId}/exports`, body);
  if (started.status !== 202) return { status: started.status, error: started.body };
  const done = await job(who, started.body.id);
  if (done.status !== "succeeded") return { job: done, error: done.error };
  const exportId = done.output?.exportId;
  const meta = (await qa.call(who, "GET", `/exports/${exportId}`)).body;
  const got = await downloadExport(who, exportId, name);
  return { ...got, job: done, meta, exportId };
}

/** Downloads an export through the API's redirect; answers { file, bytes, status, contentType }. */
export async function downloadExport(who, exportId, name) {
  const r = await fetch(`${qa.API}/exports/${exportId}/download`, { headers: { Cookie: who.cookie, Origin: qa.APP }, redirect: "follow" });
  const bytes = Buffer.from(await r.arrayBuffer());
  await mkdir(TMP, { recursive: true });
  const file = path.join(TMP, name);
  await writeFile(file, bytes);
  return { file, bytes, status: r.status, contentType: r.headers.get("content-type") };
}

/** A public share call with no cookie; waits out a 429 (the per-address/token limits are shared by every agent). */
export const rateLimited = { count: 0 };
export async function pub(token, rest = "", init = {}) {
  for (let i = 0; ; i++) {
    const r = await fetch(`${qa.API}/public/shares/${token}${rest}`, { redirect: "manual", headers: { Origin: qa.APP }, ...init });
    const text = await r.text();
    if (r.status === 429 && i < 3) { rateLimited.count++; await qa.sleep(1000 * Math.min(61, Number(r.headers.get("retry-after") ?? 30) + 1)); continue; }
    let body = text; try { body = text ? JSON.parse(text) : null; } catch { /* */ }
    return { status: r.status, body, text, headers: r.headers };
  }
}

/** Every line of a run as the sheet reads it (with groups for the first classification). */
export async function linesOf(who, runId, query = "") {
  const out = []; let cursor; let groups;
  for (;;) {
    const q = [query, "limit=20000", cursor ? `cursor=${encodeURIComponent(cursor)}` : ""].filter(Boolean).join("&");
    const page = await qa.must(who, "GET", `/runs/${runId}/lines?${q}`);
    out.push(...page.items); groups ??= page.groups;
    cursor = page.nextCursor; if (!cursor) return { items: out, groups };
  }
}

export async function generate(who, revisionId) {
  const started = await qa.must(who, "POST", `/revisions/${revisionId}/runs`);
  return qa.waitRun(who, started.run.id, 45 * 60_000);
}

export const boqOf = (who, boqId) => qa.must(who, "GET", `/boqs/${boqId}`);

// ---------------------------------------------------------------------------------------------- people

/** Invites an account to the org as a member, accepts by the mailed token, adds it to the project with a role. */
export async function member(owner, orgId, projectId, prefix, projectRole, orgRole = "member") {
  const address = qa.email(prefix);
  const inv = await qa.call(owner, "POST", `/orgs/${orgId}/invitations`, { email: address, role: orgRole });
  if (inv.status !== 201) throw new Error(`invite ${address}: ${inv.status} ${JSON.stringify(inv.body)}`);
  const id = await qa.createAccount(address, prefix);
  const session = await qa.signIn(address);
  const mail = await qa.waitMail(address, /invite/i);
  const link = (mail.body.match(/https?:\/\/[^\s"'<>)\]]+\/invite\/[A-Za-z0-9_-]+/) ?? [])[0];
  if (!link) throw new Error(`no invitation link for ${address}`);
  await qa.must(session, "POST", `/invitations/${link.split("/invite/")[1]}/accept`);
  if (projectId && projectRole) await qa.must(owner, "POST", `/projects/${projectId}/members`, { userId: id, role: projectRole });
  return { ...session, id, name: prefix };
}

// ---------------------------------------------------------------------------------------------- fixture

/**
 * The area's fixture. `opts`: { area (tag prefix), orgName, plan ("team"), numberFormat ({decimal, thousands}),
 * people (true: lead/est/appr/viewer), sample ("S05"), cyrillic (manual line in Cyrillic), saveA (true),
 * laterRun (true), unitSystem }. Answers everything the scripts need.
 */
export async function fixture(opts = {}) {
  const o = { area: "qa-exp", orgName: "QA Exp Firm", plan: "team", people: true, sample: "S05", saveA: true, laterRun: true, ...opts };
  const lead = await qa.person(`${o.area}-lead`, "Lena Lead");
  const org = await qa.createOrg(lead, `${o.orgName} ${qa.RUN}`, o.area);
  if (o.plan && o.plan !== "free") await qa.setPlan(org.id, o.plan);
  await qa.finishSetup(lead, org.id);
  if (o.numberFormat) await qa.must(lead, "PATCH", `/orgs/${org.id}`, { settings: { numberFormat: o.numberFormat } });
  const project = await qa.createProject(lead, org.id, `P-exp ${qa.RUN}`, { ...(o.unitSystem ? { unitSystem: o.unitSystem } : {}), ...(o.client ? { client: o.client } : {}) });
  const people = {};
  if (o.people) {
    people.est = await member(lead, org.id, project.id, `${o.area}-est`, "estimator");
    people.appr = await member(lead, org.id, project.id, `${o.area}-appr`, "approver");
    people.viewer = await member(lead, org.id, project.id, `${o.area}-viewer`, "viewer");
  }
  // The engine queue is shared by every agent: wait up to 45 minutes for the parse.
  const model = await qa.createModel(lead, project.id, "Architecture");
  const up = await qa.uploadVersion(lead, model.id, qa.samplePath(o.sample), qa.SAMPLE[o.sample]);
  if (!up.version) throw new Error(`upload of ${o.sample} failed: ${JSON.stringify(up.created?.body ?? up.put)}`);
  const version = await qa.waitVersion(lead, up.version.id, 45 * 60_000);
  if (version.status !== "ready") throw new Error(`model version ${version.status}`);
  const presets = await qa.must(lead, "GET", `/orgs/${org.id}/presets?kind=classification`);
  const codes = (presets.items ?? presets).find((p) => p.slug === "acme-cost-codes");
  const inputs = codes?.latestPublishedVersion?.id ? { classificationVersionIds: [codes.latestPublishedVersion.id] } : {};
  const created = await qa.createBoq(lead, project.id, "Exp A", inputs);
  let run = await generate(lead, created.currentRevision.id);
  const first = await linesOf(lead, run.id);
  const measured = first.items.filter((l) => l.source === "measured" && typeof l.quantity === "number" && l.quantity > 1);
  const edited = measured[0];
  const excluded = measured.find((l) => l.key !== edited.key && l.codes && Object.keys(l.codes).length);
  const systemId = run.classifications?.[0]?.id;
  const manualDescription = o.cyrillic ? "Ограда градилишта Čačak" : "Site hoarding (manual)";
  const edits = await qa.must(lead, "POST", `/boqs/${created.id}/overrides/batch`, {
    overrides: [
      { lineKey: edited.key, quantity: Math.round(edited.quantity * 1.5 * 1000) / 1000 + 0.125, reason: SECRET_REASON },
      { lineKey: excluded.key, excluded: true, reason: SECRET_REASON },
    ],
    manualItems: [{ item: { id: `qa-manual-${qa.RUN}`, kind: "other", description: manualDescription, unit: "m", quantity: 42.5 }, ...(systemId && excluded.codes?.[systemId] ? { codes: { [systemId]: excluded.codes[systemId].code ?? excluded.codes[systemId] } } : {}) }],
  });
  run = await generate(lead, created.currentRevision.id);
  let boq = await boqOf(lead, created.id);
  let savedA;
  if (o.saveA) {
    savedA = await qa.must(lead, "POST", `/revisions/${boq.currentRevision.id}/issue`, { label: "A", notModelledConfirmed: true });
    boq = await boqOf(lead, created.id);
    if (o.laterRun) { run = await generate(lead, boq.currentRevision.id); boq = await boqOf(lead, created.id); }
  }
  return { lead, org, project, model, version, people, boq, boqId: created.id, run, systemId, editedKey: edited.key, excludedKey: excluded.key, editedTo: edits.overrides?.[0]?.quantity, manualDescription, savedA };
}

/** Compares the workbook's BoQ table with the API lines: answers the mismatches (empty = same). */
export function compareBoqSheet(table, lines, { excludedListed = false } = {}) {
  const issues = [];
  const byKey = new Map(lines.map((l) => [l.key, l]));
  const keyCol = table.header.findIndex((h) => h === "Key" || h === "Line key" || h === "key");
  const lineRows = table.body.filter((r) => typeof r.Quantity === "number" || (r.cells.some((v) => typeof v === "string" && byKey.has(v))));
  const keyOf = (r) => r.cells.find((v) => typeof v === "string" && byKey.has(v));
  const seen = new Set();
  for (const r of lineRows) {
    const k = keyOf(r);
    if (!k) continue;
    seen.add(k);
    const l = byKey.get(k);
    const shownQty = l.display?.quantity ?? l.quantity;
    const shownUnit = l.display?.unit ?? l.unit;
    if (typeof r.Quantity === "number" && shownQty != null && Math.abs(r.Quantity - shownQty) > 1e-6 * Math.max(1, Math.abs(shownQty))) issues.push({ key: k, what: "quantity", excel: r.Quantity, api: shownQty });
    if ((r.Quantity === null || r.Quantity === undefined || r.Quantity === "") && shownQty != null) issues.push({ key: k, what: "quantity missing", excel: r.Quantity, api: shownQty });
    if (typeof r.Quantity === "number" && shownQty == null) issues.push({ key: k, what: "quantity where API has none", excel: r.Quantity });
    if (r.Unit !== undefined && (r.Unit ?? "") !== (shownUnit ?? "")) issues.push({ key: k, what: "unit", excel: r.Unit, api: shownUnit });
    if (r.Ref !== undefined && l.positionNo && String(r.Ref) !== String(l.positionNo)) issues.push({ key: k, what: "ref", excel: r.Ref, api: l.positionNo });
  }
  const expected = lines.filter((l) => excludedListed || !l.excluded);
  for (const l of expected) if (!seen.has(l.key)) issues.push({ key: l.key, what: "missing in Excel", api: { description: l.description, quantity: l.quantity, excluded: !!l.excluded } });
  return { issues, keyCol, lineRows: lineRows.length, seen: seen.size };
}

/** The subtotal rows of a BoQ-like sheet: title, unit, the sum of the quantity cells the formula covers, the count noted. */
export function excelSubtotals(sheet, qtyCol = 4) {
  const out = [];
  sheet.rows.forEach((r, i) => {
    const title = r[1];
    if (typeof title !== "string" || !/^(Subtotal|Total)\b/i.test(title)) return;
    const f = r[qtyCol - 1];
    let sum = null;
    const m = typeof f === "string" && f.match(/SUBTOTAL\(9,[A-Z]+(\d+):[A-Z]+(\d+)\)/);
    if (m) { sum = 0; for (let k = +m[1]; k <= +m[2]; k++) { const v = sheet.rows[k - 1]?.[qtyCol - 1]; if (typeof v === "number") sum += v; } sum = Math.round(sum * 1e6) / 1e6; }
    else if (typeof f === "number") sum = f;
    out.push({ row: i + 1, title, unit: r[2] ?? null, formula: f ?? null, sum, count: r.find((v) => typeof v === "string" && /\d+ lines?$/.test(v)) ?? null });
  });
  return out;
}

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
