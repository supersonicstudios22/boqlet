import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import type { Schemas } from "@ifc-boq/api";
import { API_URL, client } from "../support/env";
import { invitationToken } from "../support/mail";
import { duplexBytes, uploadVersion, waitForVersion } from "../support/models";
import { setPlan } from "../support/plans";
import { signUp, uniqueEmail, type TestUser } from "../support/users";

/** F18 public share links (FE-036, BR-56), through the API only. */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

let lead: TestUser;
let estimator: TestUser;
let approver: TestUser;
let viewer: TestUser;
let orgId: string;
let projectId: string;
let boqId: string;
let editedKey: string;
let excludedKey: string;
const SECRET_REASON = "Secret reason for the edit";

const as = (u: TestUser) => client(u.token);
const tokenOf = (url: string) => url.split("/s/")[1]!;
const pub = (token: string, rest = "", init: RequestInit = {}) => fetch(`${API_URL}/public/shares/${token}${rest}`, { redirect: "manual", ...init });

async function member(name: string, projectRole: "estimator" | "approver" | "viewer") {
  const email = uniqueEmail(projectRole);
  await as(lead).POST("/orgs/{orgId}/invitations", { params: { path: { orgId } }, body: { email, role: "member" } });
  const person = await signUp(name, email);
  await as(person).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
  await as(lead).POST("/projects/{projectId}/members", { params: { path: { projectId } }, body: { userId: person.id, role: projectRole } });
  return person;
}

async function generate() {
  const boq = (await as(lead).GET("/boqs/{boqId}", { params: { path: { boqId } } })).data!;
  const { data } = await as(lead).POST("/revisions/{revisionId}/runs", { params: { path: { revisionId: boq.currentRevision.id } } });
  const deadline = Date.now() + 120_000;
  for (;;) {
    const { data: run } = await as(lead).GET("/runs/{runId}", { params: { path: { runId: data!.run.id } } });
    if (run && run.status !== "queued" && run.status !== "running") return run;
    if (Date.now() > deadline) throw new Error("run did not finish");
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function share(u: TestUser, body: Schemas["ShareLinkCreate"]) {
  const res = await as(u).POST("/boqs/{boqId}/share-links", { params: { path: { boqId } }, body });
  return res;
}

async function save() {
  const boq = (await as(lead).GET("/boqs/{boqId}", { params: { path: { boqId } } })).data!;
  const res = await as(lead).POST("/revisions/{revisionId}/issue", { params: { path: { revisionId: boq.currentRevision.id } }, body: { notModelledConfirmed: true } });
  expect(res.response.status).toBe(200);
  return res.data!;
}

beforeAll(async () => {
  lead = await signUp("Lena Sharer", uniqueEmail("shares"));
  const { data: org } = await as(lead).POST("/orgs", { body: { name: "Share Firm", slug: slug("shares") } });
  orgId = org!.id;
  // Four people: more seats than the free plan has (and its "Made with" badge goes away).
  await setPlan(lead, orgId, "team");
  const { data: project } = await as(lead).POST("/orgs/{orgId}/projects", { params: { path: { orgId } }, body: { name: "Shared Duplex" } });
  projectId = project!.id;
  estimator = await member("Erik Estimator", "estimator");
  approver = await member("Ana Approver", "approver");
  viewer = await member("Vic Viewer", "viewer");
  const { data: model } = await as(lead).POST("/projects/{projectId}/models", { params: { path: { projectId } }, body: { name: "Architecture", discipline: "architecture" } });
  const version = await uploadVersion(lead, model!.id, await duplexBytes(), "Duplex_A.ifc");
  expect((await waitForVersion(lead, version.id)).status).toBe("ready");
  boqId = (await as(lead).POST("/projects/{projectId}/boqs", { params: { path: { projectId } }, body: { name: "Tender" } })).data!.id;
  const run = await generate();
  const { data: lines } = await as(lead).GET("/runs/{runId}/lines", { params: { path: { runId: run.id } } });
  editedKey = lines!.items.find((l) => l.quantity && l.quantity > 1)!.key;
  await as(lead).POST("/boqs/{boqId}/overrides", { params: { path: { boqId } }, body: { lineKey: editedKey, quantity: 1234, reason: SECRET_REASON } });
  excludedKey = lines!.items.find((l) => l.key !== editedKey && l.quantity)!.key;
  await as(lead).POST("/boqs/{boqId}/overrides", { params: { path: { boqId } }, body: { lineKey: excludedKey, excluded: true, reason: SECRET_REASON } });
  await generate();
}, 300_000);

describe("create and the public page (F18 §1–2)", () => {
  let token: string;

  it("a pinned link: the full URL once, the token stored hashed", async () => {
    const res = await share(estimator, { mode: "pinned", label: "For the client", include: { lineDetail: true, viewer: true } });
    expect(res.response.status).toBe(201);
    expect(res.data).toMatchObject({ mode: "pinned", status: "active", label: "For the client", include: { lineDetail: true, viewer: true, log: false, excel: false, editMarks: true }, views: 0, revisionLabel: "A" });
    expect(res.data!.url).toMatch(/\/s\/[A-Za-z0-9_-]{43}$/);
    token = tokenOf(res.data!.url);
    const { data: list } = await as(lead).GET("/boqs/{boqId}/share-links", { params: { path: { boqId } } });
    expect(JSON.stringify(list)).not.toContain(token);
    expect(list!.find((l) => l.id === res.data!.id)).not.toHaveProperty("url");
  });

  it("opens with no account: the sheet, the line detail, the 3D view; views are counted", async () => {
    const res = await pub(token);
    expect(res.status).toBe(200);
    const shared = (await res.json()) as Schemas["PublicShare"];
    expect(shared).toMatchObject({ firmName: "Share Firm", projectName: "Shared Duplex", boqName: "Tender", revisionLabel: "A", revisionStatus: "draft", madeWithBadge: false });
    // Review C-25: models and settings by name, as the app shows them; review E-28: a model by its place, no id.
    expect(shared.models).toEqual([{ model: 1, name: "Duplex_A.ifc" }]);
    expect(shared).not.toHaveProperty("modelVersionIds");
    expect(Object.keys(shared.slots ?? {}).length).toBeGreaterThan(0);
    expect(Object.values(shared.slots!).every((slot) => typeof slot.label === "string" && !("value" in slot))).toBe(true);
    // TF-021: the page formats numbers and dates like the firm.
    await as(lead).PATCH("/orgs/{orgId}", { params: { path: { orgId } }, body: { settings: { numberFormat: { decimal: ",", thousands: "." }, dateFormat: "dd.MM.yyyy" } } });
    const formatted = (await (await pub(token)).json()) as Schemas["PublicShare"];
    expect(formatted).toMatchObject({ numberFormat: { decimal: ",", thousands: "." }, dateFormat: "dd.MM.yyyy" });
    const lines = (await (await pub(token, "/lines")).json()) as Schemas["LinesPage"];
    expect(lines.items.length).toBeGreaterThan(10);
    expect(lines.items.find((l) => l.key === editedKey)!.quantity).toBe(1234);
    // Review C-26: each line carries its position number, the same as the app's sheet numbers it.
    const boq = (await as(lead).GET("/boqs/{boqId}", { params: { path: { boqId } } })).data!;
    const own = (await as(lead).GET("/runs/{runId}/lines", { params: { path: { runId: boq.currentRevision.currentRun!.id }, query: { limit: 20000 } } })).data!;
    const numbered = new Map(own.items.map((l) => [l.key, l.positionNo]));
    expect(lines.items.filter((l) => !l.excluded && l.positionNo !== numbered.get(l.key)).map((l) => [l.key, l.positionNo, numbered.get(l.key)])).toEqual([]);
    expect(lines.items.filter((l) => !l.excluded).every((l) => !!l.positionNo)).toBe(true);
    // A line to confirm says how much of it was measured, never which questions (BR-56).
    expect(lines.items.every((l) => !l.toConfirm || Object.keys(l.toConfirm).every((k) => k === "measured" || k === "elements"))).toBe(true);
    // Review C-25: with the viewer, each line lists its elements (guid, model, share) so the 3D view counts them.
    const measured = lines.items.find((l) => l.source === "measured" && l.trace.elements.length > 0)!;
    expect(measured.trace.elements.every((e) => e.guid && e.model === "1" && Object.keys(e).every((k) => ["guid", "quantity", "model"].includes(k)))).toBe(true);
    // P54 Q52 (TF-086): the edit shows as an edit, with the engine's value, and nothing of who or why.
    const edited = lines.items.find((l) => l.key === editedKey)!;
    expect(edited.overridden).toMatchObject({ fields: ["quantity"], quantity: 1234, engineQuantity: expect.any(Number) });
    expect(edited.overridden).not.toHaveProperty("reason");
    expect(lines.items.every((l) => Array.isArray(l.notes) && l.notes.length === 0)).toBe(true); // TF-085: required, never the team's notes
    // TF-033: an excluded line is listed, marked excluded (its reason stays private), and opens.
    expect(lines.items.find((l) => l.key === excludedKey)).toMatchObject({ excluded: true });
    expect((await pub(token, `/lines/by-key?key=${encodeURIComponent(excludedKey)}`)).status).toBe(200);
    const detail = await pub(token, `/lines/by-key?key=${encodeURIComponent(editedKey)}`);
    expect(detail.status).toBe(200);
    const shown = (await detail.json()) as Schemas["LineDetail"];
    expect(shown.log).toBeUndefined();
    expect(shown.notes).toEqual([]);
    expect((await pub(token, "/scene")).status).toBe(200);
    expect((await pub(token, "/scene?model=1")).status).toBe(200);
    expect((await pub(token, "/scene?model=2")).status).toBe(404);
    expect((await pub(token, "/geometry/1")).status).toBe(302);
    expect((await pub(token, "/geometry/2")).status).toBe(404);
    expect((await pub(token, "/export")).status).toBe(404);
    const { data: list } = await as(lead).GET("/boqs/{boqId}/share-links", { params: { path: { boqId } } });
    expect(list!.find((l) => l.status === "active" && l.label === "For the client")!.views).toBeGreaterThanOrEqual(1);
  });

  it("BR-56: no public response carries member names, edits' reasons, decisions, questions or prices", async () => {
    const shared = (await (await pub(token)).json()) as Schemas["PublicShare"];
    const bodies = [JSON.stringify(shared)];
    bodies.push(await (await pub(token, "/lines")).text());
    bodies.push(await (await pub(token, `/lines/by-key?key=${encodeURIComponent(editedKey)}`)).text());
    bodies.push(await (await pub(token, "/scene")).text());
    const all = bodies.join("\n");
    // Review C-25, E-28 (N-60): no id of the firm's at all, not even the shared model versions (models are numbered).
    expect(all.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? []).toEqual([]);
    for (const banned of ["Lena Sharer", "Erik Estimator", "Ana Approver", lead.email, SECRET_REASON, '"reason"', '"engineDescription"', '"decision', '"questions"', '"reviewComments"', '"createdBy"', '"price', '"rate"']) expect(all, banned).not.toContain(banned);
  });

  it("review C-27 (DEC-41): with edit marks off an edited quantity is a plain quantity, and nothing shows the measured value", async () => {
    const res = await share(estimator, { mode: "pinned", label: "Plain", include: { lineDetail: true, viewer: true, editMarks: false } });
    expect(res.data!.include).toMatchObject({ editMarks: false });
    const plain = tokenOf(res.data!.url);
    const lines = (await (await pub(plain, "/lines")).json()) as Schemas["LinesPage"];
    const edited = lines.items.find((l) => l.key === editedKey)!;
    expect(edited.quantity).toBe(1234);
    expect(edited).not.toHaveProperty("overridden");
    // its elements are there for the 3D view, without the shares that add up to the measured value
    expect(edited.trace.elements.length).toBeGreaterThan(0);
    expect(edited.trace.elements.every((e) => e.quantity === null)).toBe(true);
    // the line's explanation would show the measured value: the link doesn't explain it
    expect((await pub(plain, `/lines/by-key?key=${encodeURIComponent(editedKey)}`)).status).toBe(404);
    const other = lines.items.find((l) => l.key !== editedKey && !l.excluded && l.trace.elements.length > 0)!;
    expect(other.trace.elements.some((e) => typeof e.quantity === "number")).toBe(true);
    expect((await pub(plain, `/lines/by-key?key=${encodeURIComponent(other.key)}`)).status).toBe(200);
    // on again, the edit shows as before (P54 Q52)
    const on = await as(estimator).PATCH("/share-links/{shareLinkId}", { params: { path: { shareLinkId: res.data!.id } }, body: { include: { editMarks: true } } });
    expect(on.data!.include).toMatchObject({ editMarks: true, lineDetail: true });
    const marked = (await (await pub(plain, "/lines")).json()) as Schemas["LinesPage"];
    expect(marked.items.find((l) => l.key === editedKey)!.overridden).toMatchObject({ fields: ["quantity"], quantity: 1234 });
  });

  it("editing changes includes and expiry, never the token; the Excel when included", async () => {
    const { data: list } = await as(lead).GET("/boqs/{boqId}/share-links", { params: { path: { boqId } } });
    const id = list!.find((l) => l.label === "For the client")!.id;
    const res = await as(estimator).PATCH("/share-links/{shareLinkId}", { params: { path: { shareLinkId: id } }, body: { include: { excel: true, log: true } } });
    expect(res.data!.include).toMatchObject({ excel: true, log: true, viewer: true });
    const file = await pub(token, "/export");
    expect(file.status).toBe(302);
    const workbook = await fetch(file.headers.get("location")!);
    expect(workbook.ok).toBe(true);
    const venv = process.platform === "win32" ? "Scripts/python.exe" : "bin/python";
    const python = process.env.IFC_BOQ_PYTHON ?? fileURLToPath(new URL(`../../engine/.venv/${venv}`, import.meta.url));
    const result = spawnSync(python, ["-c",
      "import io,sys,zipfile; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); sys.stdout.buffer.write(b' '.join(z.read(n) for n in z.namelist() if n.endswith('.xml')))"],
      { encoding: "utf8", input: Buffer.from(await workbook.arrayBuffer()) });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).not.toContain(SECRET_REASON);
    // Review C-22 (DEC-40): the page offers the workbook to send (Cover, BoQ, the Calculation with line detail)
    // unless the link asks for the working one, which keeps the sheets the includes allow (here the log).
    const sheets = async () => {
      const download = await fetch((await pub(token, "/export")).headers.get("location")!);
      const listed = spawnSync(python, ["-c",
        "import io,sys,json; from openpyxl import load_workbook; wb=load_workbook(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps([s.title for s in wb.worksheets if s.sheet_state == 'visible']))"],
        { encoding: "utf8", input: Buffer.from(await download.arrayBuffer()) });
      expect(listed.status, listed.stderr).toBe(0);
      return JSON.parse(listed.stdout) as string[];
    };
    expect(await sheets()).toEqual(["Cover", "BoQ", "Calculation"]);
    const working = await as(estimator).PATCH("/share-links/{shareLinkId}", { params: { path: { shareLinkId: id } }, body: { include: { excelProfile: "working" } } });
    expect(working.data!.include).toMatchObject({ excel: true, log: true, excelProfile: "working" });
    expect(await sheets()).toEqual(["Cover", "BoQ", "Calculation", "Lines", "Log"]);
    const detail = await (await pub(token, `/lines/by-key?key=${encodeURIComponent(editedKey)}`)).text();
    expect((JSON.parse(detail) as { log?: unknown[] }).log).toBeInstanceOf(Array);
    expect(detail).not.toContain(SECRET_REASON);
  });
});

describe("grouped by storey (review E-28, N-48)", () => {
  it("a link grouped by ~storey keeps it, numbers lines as the app does, and its Excel has storey sections", async () => {
    const res = await share(estimator, { mode: "pinned", label: "By storey", include: { lineDetail: false, viewer: false, excel: true, groupBy: "~storey" } });
    expect(res.response.status).toBe(201);
    expect(res.data!.include).toMatchObject({ groupBy: "~storey" });
    const token = tokenOf(res.data!.url);
    expect(((await (await pub(token)).json()) as Schemas["PublicShare"]).include.groupBy).toBe("~storey");
    // Position numbers stay those of the run's first classification, as the app's sheet under Storey (review C-07).
    const lines = (await (await pub(token, "/lines")).json()) as Schemas["LinesPage"];
    const boq = (await as(lead).GET("/boqs/{boqId}", { params: { path: { boqId } } })).data!;
    const own = (await as(lead).GET("/runs/{runId}/lines", { params: { path: { runId: boq.currentRevision.currentRun!.id }, query: { limit: 20000 } } })).data!;
    const numbered = new Map(own.items.map((l) => [l.key, l.positionNo]));
    expect(lines.items.filter((l) => !l.excluded && l.positionNo !== numbered.get(l.key)).map((l) => l.key)).toEqual([]);
    const storeys = new Set(own.items.flatMap((l) => (l.location?.storey ? [l.location.storey] : [])));
    expect(storeys.size).toBeGreaterThan(0);

    const file = await pub(token, "/export");
    expect(file.status).toBe(302);
    const workbook = await fetch(file.headers.get("location")!);
    const venv = process.platform === "win32" ? "Scripts/python.exe" : "bin/python";
    const python = process.env.IFC_BOQ_PYTHON ?? fileURLToPath(new URL(`../../engine/.venv/${venv}`, import.meta.url));
    const read = spawnSync(python, ["-c",
      "import io,sys,json; from openpyxl import load_workbook; ws=load_workbook(io.BytesIO(sys.stdin.buffer.read()))['BoQ']; print(json.dumps([[c if isinstance(c,(str,int,float)) or c is None else str(c) for c in r] for r in ws.iter_rows(values_only=True)]))"],
      { encoding: "utf8", input: Buffer.from(await workbook.arrayBuffer()), env: { ...process.env, PYTHONUTF8: "1" } });
    expect(read.status, read.stderr).toBe(0);
    const rows = JSON.parse(read.stdout) as unknown[][];
    expect(String(rows[1]![0])).toContain("Grouping: Storey");
    const headings = rows.slice(5).filter((r) => r[1] && !r[0] && !r[2] && (r[3] === null || r[3] === "")).map((r) => String(r[1]));
    expect(headings.filter((h) => storeys.has(h)).length).toBe(storeys.size);
  });
});

describe("revoke, org switch, expiry (F18 §3–4, BR-56)", () => {
  it("revoking makes every public endpoint 404 at once", async () => {
    const { data } = await share(lead, { mode: "pinned" });
    const token = tokenOf(data!.url);
    expect((await pub(token)).status).toBe(200);
    expect((await as(lead).DELETE("/share-links/{shareLinkId}", { params: { path: { shareLinkId: data!.id } } })).response.status).toBe(204);
    for (const rest of ["", "/lines", "/scene", "/export"]) expect((await pub(token, rest)).status).toBe(404);
    expect((await as(lead).GET("/boqs/{boqId}/share-links", { params: { path: { boqId } } })).data!.find((l) => l.id === data!.id)!.status).toBe("revoked");
  });

  it("publicLinksAllowed off suspends every link of the org, and on again brings them back", async () => {
    const { data } = await share(lead, { mode: "pinned" });
    const token = tokenOf(data!.url);
    await as(lead).PATCH("/orgs/{orgId}", { params: { path: { orgId } }, body: { settings: { publicLinksAllowed: false } } });
    expect((await pub(token)).status).toBe(404);
    expect((await as(lead).GET("/orgs/{orgId}/share-links", { params: { path: { orgId } } })).data!.find((l) => l.id === data!.id)!.status).toBe("suspended");
    expect((await share(lead, { mode: "pinned" })).response.status).toBe(409);
    await as(lead).PATCH("/orgs/{orgId}", { params: { path: { orgId } }, body: { settings: { publicLinksAllowed: true } } });
    expect((await pub(token)).status).toBe(200);
  });

  it("an expired link is 404; a later expiry revives it; a past expiry is refused (P54 Q46, TF-038)", async () => {
    const past = await share(lead, { mode: "pinned", expiresAt: new Date(Date.now() - 60_000).toISOString() });
    expect(past.response.status).toBe(400);
    expect(past.error).toMatchObject({ code: "invalid_body" });
    const { data } = await share(lead, { mode: "pinned", expiresAt: new Date(Date.now() + 2_000).toISOString() });
    await new Promise((r) => setTimeout(r, 2_500));
    const token = tokenOf(data!.url);
    expect((await pub(token)).status).toBe(404);
    const { data: list } = await as(lead).GET("/boqs/{boqId}/share-links", { params: { path: { boqId } } });
    expect(list!.find((l) => l.id === data!.id)!.status).toBe("expired");
    const revived = await as(lead).PATCH("/share-links/{shareLinkId}", { params: { path: { shareLinkId: data!.id } }, body: { expiresAt: new Date(Date.now() + 86_400_000).toISOString() } });
    expect(revived.data).toMatchObject({ status: "active" });
    expect((await pub(token)).status).toBe(200);
  });

  it("who may: viewers can't share; estimators revoke their own only; approvers revoke any; the org list is the owners' and admins'", async () => {
    expect((await share(viewer, { mode: "pinned" })).response.status).toBe(403);
    const mine = (await share(estimator, { mode: "pinned" })).data!;
    const leads = (await share(lead, { mode: "pinned" })).data!;
    expect((await as(estimator).DELETE("/share-links/{shareLinkId}", { params: { path: { shareLinkId: leads.id } } })).response.status).toBe(403);
    expect((await as(estimator).DELETE("/share-links/{shareLinkId}", { params: { path: { shareLinkId: mine.id } } })).response.status).toBe(204);
    expect((await as(approver).DELETE("/share-links/{shareLinkId}", { params: { path: { shareLinkId: leads.id } } })).response.status).toBe(204);
    expect((await as(estimator).GET("/orgs/{orgId}/share-links", { params: { path: { orgId } } })).response.status).toBe(403);
    const all = (await as(lead).GET("/orgs/{orgId}/share-links", { params: { path: { orgId } } })).data!;
    expect(all.every((l) => l.projectName === "Shared Duplex" && l.boqName === "Tender")).toBe(true);
  });
});

describe("follow the latest saved version (F18 §1, F18-AC3)", () => {
  it("shows nothing until a version is saved, then A, then B, with the same link", async () => {
    const { data } = await share(lead, { mode: "latest_issued" });
    const token = tokenOf(data!.url);
    const before = (await (await pub(token)).json()) as Schemas["PublicShare"];
    expect(before).toMatchObject({ revisionLabel: null, runAt: null });
    expect(((await (await pub(token, "/lines")).json()) as Schemas["LinesPage"]).items).toEqual([]);
    await save();
    expect(((await (await pub(token)).json()) as Schemas["PublicShare"]).revisionLabel).toBe("A");
    await as(lead).POST("/boqs/{boqId}/overrides", { params: { path: { boqId } }, body: { lineKey: editedKey, quantity: 99, reason: "x" } });
    await generate();
    await save();
    const after = (await (await pub(token)).json()) as Schemas["PublicShare"];
    expect(after).toMatchObject({ revisionLabel: "B", revisionStatus: "issued" });
    expect(((await (await pub(token, "/lines")).json()) as Schemas["LinesPage"]).items.find((l) => l.key === editedKey)!.quantity).toBe(99);
  }, 180_000);

  it("a pinned link whose version was saved since is labelled with the saved version", async () => {
    const { data: links } = await as(lead).GET("/boqs/{boqId}/share-links", { params: { path: { boqId } } });
    const pinned = links!.find((l) => l.label === "For the client")!;
    expect(pinned.revisionLabel).toBe("A");
  });
});

describe("an archived BoQ is not shared further (review A-39, ENG-024)", () => {
  it("no new link in either mode, no edit, `share` false; its links can still be revoked (P54 Q42)", async () => {
    const other = (await as(lead).POST("/projects/{projectId}/boqs", { params: { path: { projectId } }, body: { name: "To archive" } })).data!;
    const create = (body: Schemas["ShareLinkCreate"]) => as(lead).POST("/boqs/{boqId}/share-links", { params: { path: { boqId: other.id } }, body });
    const link = await create({ mode: "latest_issued", label: "before archiving" });
    expect(link.response.status).toBe(201);
    expect((await as(lead).POST("/boqs/{boqId}/archive", { params: { path: { boqId: other.id } } })).response.status).toBe(200);

    for (const body of [{ mode: "latest_issued" }, { mode: "pinned" }] as Schemas["ShareLinkCreate"][]) {
      const refused = await create(body);
      expect(refused.response.status).toBe(409);
      expect(refused.error).toMatchObject({ code: "boq_archived" });
    }
    const edit = await as(lead).PATCH("/share-links/{shareLinkId}", { params: { path: { shareLinkId: link.data!.id } }, body: { label: "after" } });
    expect(edit.response.status).toBe(409);
    expect(edit.error).toMatchObject({ code: "boq_archived" });
    const archived = (await as(lead).GET("/boqs/{boqId}", { params: { path: { boqId: other.id } } })).data!;
    expect(archived.currentRevision.permissions.share).toBe(false);
    expect((await as(lead).DELETE("/share-links/{shareLinkId}", { params: { path: { shareLinkId: link.data!.id } } })).response.status).toBe(204);
  });
});
