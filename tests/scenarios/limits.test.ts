import { beforeAll, describe, expect, it } from "vitest";
import type { Schemas } from "@ifc-boq/api";
import { client } from "../support/env";
import { invitationToken } from "../support/mail";
import { duplexBytes, uploadVersion, waitForVersion } from "../support/models";
import { allowSeats, setPlan } from "../support/plans";
import { signUp, uniqueEmail, user, type TestUser } from "../support/users";
import { xlsxPageHeaders, xlsxRows } from "../support/xlsx";

/**
 * F14-AC1, BR-61 (TF-005, TF-132): the limits of docs/product/plans-and-limits.md that the other files
 * don't reach, each enforced with `402 limit_reached` and the limit's name, on a Free org. Seats
 * (orgs.test), activeProjects at creation (projects.test, billing.test), maxModelVersionMb (models.test),
 * maxModelsPerBoq at creation (boqs.test) and approvalRequired (versions.test) are tested there.
 * The platform admin's entitlement overrides (F14 §5) stand in for usage that would take an hour to make.
 * Seats by role (review D-20) and a downgrade's read-only projects (review D-17) use plans of their own, so Free is
 * never changed. Invitations stay blocked while an org is over its seats (TF-076): the seats-by-role test shows it.
 */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
type Api = ReturnType<typeof client>;

let owner: TestUser;
let api: Api;
let orgId: string;
let projectId: string;
let modelId: string;
let versionId: string;
let boq: Schemas["Boq"];
let runId: string;

const limited = (res: { response: Response; error?: unknown }, limit: string) => {
  expect(res.response.status, `${limit}: ${JSON.stringify(res.error)}`).toBe(402);
  expect(res.error).toMatchObject({ code: "limit_reached", details: { limit } });
};
async function override(overrides: Record<string, unknown>) {
  const pat = await user("pat");
  const res = await client(pat.token).PUT("/admin/orgs/{orgId}/entitlement-overrides", { params: { path: { orgId } }, body: { overrides, reason: "Shared scenario suite: limits" } });
  expect(res.response.status).toBe(200);
}
async function job(jobId: string) {
  const deadline = Date.now() + 120_000;
  for (;;) {
    const { data } = await api.GET("/jobs/{jobId}", { params: { path: { jobId } } });
    if (data && data.status !== "queued" && data.status !== "running") return data;
    if (Date.now() > deadline) throw new Error(`job ${jobId} did not finish`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

beforeAll(async () => {
  owner = await signUp("Limits Owner", uniqueEmail("limits"));
  api = client(owner.token);
  const { data: org } = await api.POST("/orgs", { body: { name: "Limits Firm", slug: slug("limits") } });
  orgId = org!.id;
  expect((await api.GET("/orgs/{orgId}/entitlements", { params: { path: { orgId } } })).data!.planId).toBe("free");
  const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId } }, body: { name: "Duplex" } });
  projectId = project!.id;
  const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId } }, body: { name: "Architecture", discipline: "architecture" } });
  modelId = model!.id;
  const version = await uploadVersion(owner, modelId, await duplexBytes(), "Duplex_A.ifc");
  expect((await waitForVersion(owner, version.id)).status).toBe("ready");
  versionId = version.id;
  boq = (await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId } }, body: { name: "Tender" } })).data!;
  const { data: started } = await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId: boq.currentRevision.id } } });
  expect((await job(started!.job.id)).status).toBe("succeeded");
  runId = started!.run.id;
}, 300_000);

describe("limits on a Free org (F14-AC1)", () => {
  it("libraryOrgPresets: the org's second preset is 402", async () => {
    const make = (name: string) => api.POST("/orgs/{orgId}/presets", { params: { path: { orgId } }, body: { kind: "dictionary", name, start: { mode: "empty" } } });
    expect((await make("Our names")).response.status).toBe(201);
    limited(await make("More names"), "libraryOrgPresets");
  });

  it("shareLinks: off for the org, a new link is 402; on again, it works", async () => {
    const make = () => api.POST("/boqs/{boqId}/share-links", { params: { path: { boqId: boq.id } }, body: { mode: "latest_issued", label: `Link ${Date.now()}` } });
    await override({ shareLinks: false });
    try {
      limited(await make(), "shareLinks");
    } finally {
      await override({ shareLinks: null });
    }
    expect((await make()).response.status).toBe(201);
  });

  it("activeProjects: unarchiving a project over the limit is 402", async () => {
    expect((await api.POST("/projects/{projectId}/archive", { params: { path: { projectId } } })).response.status).toBe(200);
    try {
      const { data: other, response } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId } }, body: { name: "The active one" } });
      expect(response.status).toBe(201);
      limited(await api.POST("/projects/{projectId}/unarchive", { params: { path: { projectId } } }), "activeProjects");
      expect((await api.POST("/projects/{projectId}/archive", { params: { path: { projectId: other!.id } } })).response.status).toBe(200);
    } finally {
      expect((await api.POST("/projects/{projectId}/unarchive", { params: { path: { projectId } } })).response.status).toBe(200);
    }
  });

  it("maxModelsPerBoq: putting a third model into a BoQ's inputs is 402", async () => {
    const models = [{ modelId, modelVersionId: versionId, discipline: "architecture" }];
    for (const name of ["Structure", "Services"]) {
      const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId } }, body: { name, discipline: "architecture" } });
      const version = await uploadVersion(owner, model!.id, await duplexBytes(), `Duplex_${name}.ifc`);
      expect((await waitForVersion(owner, version.id)).status).toBe("ready");
      models.push({ modelId: model!.id, modelVersionId: version.id, discipline: "architecture" });
    }
    const revision = (await api.GET("/boqs/{boqId}", { params: { path: { boqId: boq.id } } })).data!.currentRevision;
    limited(await api.PATCH("/revisions/{revisionId}", { params: { path: { revisionId: revision.id } }, body: { inputs: { models } } }), "maxModelsPerBoq");
  }, 300_000);

  it("maxModelVersionMb counts decimal MB and states the size rounded up to one decimal (review C-40)", async () => {
    const create = (sizeBytes: number) =>
      api.POST("/models/{modelId}/versions", { params: { path: { modelId } }, body: { fileName: "S10.ifc", sizeBytes } });
    // S10 (65,078,748 bytes) was "62.06393051147461 of 50": MiB against the plan table's MB, unrounded.
    const s10 = await create(65_078_748);
    limited(s10, "maxModelVersionMb");
    expect(s10.error).toMatchObject({ details: { current: 65.1, max: 50 } });
    // One byte over the limit is over it, and never reads "50 of 50".
    expect((await create(50_000_001)).error).toMatchObject({ details: { current: 50.1, max: 50 } });
  });

  it("approvalWorkflow: four-eyes review is 402 on Free", async () => {
    limited(await api.PATCH("/orgs/{orgId}", { params: { path: { orgId } }, body: { settings: { fourEyes: true } } }), "approvalWorkflow");
  });

  it("exportWatermark: the Free export carries 'Made with boqlet' on every printed page, not in a cell (review C-21)", async () => {
    const { data: started } = await api.POST("/runs/{runId}/exports", { params: { path: { runId } }, body: { format: "xlsx" } });
    const done = await job(started!.id);
    expect(done.status).toBe("succeeded");
    const exportId = (done.output as { exportId: string }).exportId;
    const headers = await xlsxPageHeaders(owner, exportId);
    expect(Object.keys(headers)).toContain("BoQ");
    for (const [sheet, text] of Object.entries(headers)) expect(text, sheet).toBe("Made with boqlet (Free plan)");
    const cover = await xlsxRows(owner, exportId, "Cover");
    expect(cover.flat().some((v) => typeof v === "string" && v.includes("Made with boqlet"))).toBe(false);
  });
});

describe("processingMinutesPerMonth used up (BR-61, TF-132, TF-076)", () => {
  it("a new upload, and new parse, run and preview jobs are 402", async () => {
    // A version staged and uploaded while minutes were left, completed after they ran out.
    const staged = await api.POST("/models/{modelId}/versions", { params: { path: { modelId } }, body: { fileName: "Duplex_B.ifc", sizeBytes: (await duplexBytes()).byteLength } });
    expect(staged.response.status).toBe(201);
    const bytes = await duplexBytes();
    bytes[bytes.length - 1] = 0x20; // another file (no deduplication), still an IFC
    const { upload, version } = staged.data!;
    expect((await fetch(upload.url, { method: upload.method, headers: upload.headers, body: new Blob([bytes as BlobPart]) })).ok).toBe(true);
    await override({ processingMinutesPerMonth: 0 });
    // TF-076: refused before any bytes go to storage.
    limited(await api.POST("/models/{modelId}/versions", { params: { path: { modelId } }, body: { fileName: "Duplex_C.ifc", sizeBytes: bytes.byteLength } }), "processingMinutesPerMonth");
    limited(await api.POST("/model-versions/{versionId}/complete", { params: { path: { versionId: version.id } }, body: {} }), "processingMinutesPerMonth");
    const revision = (await api.GET("/boqs/{boqId}", { params: { path: { boqId: boq.id } } })).data!.currentRevision;
    limited(await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId: revision.id } } }), "processingMinutesPerMonth");
    const rules = (await api.GET("/orgs/{orgId}/presets", { params: { path: { orgId }, query: { kind: "rule_set", layer: "system" } } })).data!.find((p) => p.slug === "as-modelled")!;
    limited(await api.POST("/presets/{presetId}/preview", { params: { path: { presetId: rules.id } }, body: { modelVersionIds: [versionId] } }), "processingMinutesPerMonth");
  });

  it("reading, exporting and answering questions still work", async () => {
    expect((await api.GET("/runs/{runId}/lines", { params: { path: { runId } } })).response.status).toBe(200);
    expect((await api.GET("/projects/{projectId}/models", { params: { path: { projectId } } })).response.status).toBe(200);
    const { data: started, response } = await api.POST("/runs/{runId}/exports", { params: { path: { runId } }, body: { format: "xlsx" } });
    expect(response.status).toBe(202);
    expect((await job(started!.id)).status).toBe("succeeded");
    const open = (await api.GET("/runs/{runId}/questions", { params: { path: { runId } } })).data!.find((q) => !q.decision && q.kind === "contradiction")!;
    const answered = await api.POST("/projects/{projectId}/decisions", { params: { path: { projectId } }, body: { decisions: [{ questionId: open.id, kind: open.kind, answer: "geometry" }] } });
    expect(answered.response.status).toBe(200);
  });
});

describe("ownedOrgsPerUser on ownership changes (review D-14, DEC-70)", () => {
  /** A person who owns a Free org of their own, a member of `orgId` (a Free org with room for colleagues). */
  async function memberWhoOwnsAnOrg(orgId: string, role: "member" | "owner") {
    const email = uniqueEmail("owns-one");
    const person = await signUp("Owns One", email);
    expect((await client(person.token).POST("/orgs", { body: { name: "Own Firm", slug: slug("own") } })).response.status).toBe(201);
    expect((await api.POST("/orgs/{orgId}/invitations", { params: { path: { orgId } }, body: { email, role } })).response.status).toBe(201);
    return { person, token: await invitationToken(email) };
  }

  it("making a Free user who owns an org an owner is 402, naming that person; as admin it works", async () => {
    await allowSeats(orgId, 10);
    const { person, token } = await memberWhoOwnsAnOrg(orgId, "member");
    expect((await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token } } })).response.status).toBe(200);
    const promote = (role: "owner" | "admin") =>
      api.PATCH("/orgs/{orgId}/members/{userId}", { params: { path: { orgId, userId: person.id } }, body: { role } });
    const refused = await promote("owner");
    limited(refused, "ownedOrgsPerUser");
    expect(refused.error).toMatchObject({ details: { current: 1, max: 1, userId: person.id } });
    expect((await promote("admin")).response.status).toBe(200);
  });

  it("accepting an owner invitation while owning a Free org is 402; the invitation stays pending", async () => {
    const { person, token } = await memberWhoOwnsAnOrg(orgId, "owner");
    limited(await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token } } }), "ownedOrgsPerUser");
    expect((await client(null).GET("/invitations/{token}", { params: { path: { token } } })).data?.status).toBe("pending");
  });
});

describe("seats by role (review D-20, LEAD-011)", () => {
  it("on a plan where viewers use no seat, a viewer joins beyond the seat count; a role that needs a seat is 402", async () => {
    const pat = await user("pat");
    const admin = client(pat.token);
    const planId = slug("suite-seats");
    const made = await admin.POST("/admin/plans", {
      body: { id: planId, name: `Suite ${planId}`, public: false, defaultPlan: false, position: 500, entitlements: { seats: 2, viewerSeatsFree: true }, reason: "Shared scenario suite: seats by role" },
    });
    expect(made.response.status).toBe(201);
    const firm = await signUp("Seats Owner", uniqueEmail("seats"));
    const own = client(firm.token);
    const { data: org } = await own.POST("/orgs", { body: { name: "Seats Firm", slug: slug("seats") } });
    const seatsOrg = org!.id;
    const seats = async () => (await own.GET("/orgs/{orgId}/entitlements", { params: { path: { orgId: seatsOrg } } })).data!.usage.seats;
    const join = async (name: string, role: "admin" | "member") => {
      const email = uniqueEmail(name.toLowerCase().replace(/ /g, "-"));
      const person = await signUp(name, email);
      const invited = await own.POST("/orgs/{orgId}/invitations", { params: { path: { orgId: seatsOrg } }, body: { email, role } });
      return { person, email, invited };
    };
    await setPlan(firm, seatsOrg, planId);
    try {
      // The owner and an admin fill both seats.
      const colleague = await join("Seats Admin", "admin");
      expect(colleague.invited.response.status).toBe(201);
      expect((await client(colleague.person.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(colleague.email) } } })).response.status).toBe(200);
      expect(await seats()).toBe(2);
      limited((await join("Seats Second Admin", "admin")).invited, "seats");

      // A member needs no seat until given a project role that isn't free.
      const viewer = await join("Seats Viewer", "member");
      expect(viewer.invited.response.status).toBe(201);
      expect((await client(viewer.person.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(viewer.email) } } })).response.status).toBe(200);
      const { data: project } = await own.POST("/orgs/{orgId}/projects", { params: { path: { orgId: seatsOrg } }, body: { name: "Tower" } });
      const projectId = project!.id;
      const added = await own.POST("/projects/{projectId}/members", { params: { path: { projectId } }, body: { userId: viewer.person.id, role: "viewer" } });
      expect(added.response.status).toBe(201);
      expect(await seats()).toBe(2);
      const admin2 = (await admin.GET("/admin/orgs/{orgId}", { params: { path: { orgId: seatsOrg } } })).data!;
      expect(admin2.seats).toMatchObject({ used: 2, max: 2 });

      // Estimator, or org admin: one seat more than the plan has.
      limited(await own.PATCH("/projects/{projectId}/members/{userId}", { params: { path: { projectId, userId: viewer.person.id } }, body: { role: "estimator" } }), "seats");
      limited(await own.PATCH("/orgs/{orgId}/members/{userId}", { params: { path: { orgId: seatsOrg, userId: viewer.person.id } }, body: { role: "admin" } }), "seats");
      const roles = (await own.GET("/projects/{projectId}/members", { params: { path: { projectId } } })).data!;
      expect(roles.find((m) => m.user.id === viewer.person.id)?.role).toBe("viewer");

      // Without the plan's switch, every member counts again: the org is over, and a member invitation is 402.
      const off = await admin.PUT("/admin/orgs/{orgId}/entitlement-overrides", { params: { path: { orgId: seatsOrg } }, body: { overrides: { viewerSeatsFree: false }, reason: "Shared scenario suite: seats by role" } });
      expect(off.response.status).toBe(200);
      expect(await seats()).toBe(3);
      limited((await join("Seats Member", "member")).invited, "seats");
    } finally {
      await setPlan(firm, seatsOrg, "free");
      expect((await admin.DELETE("/admin/plans/{planId}", { params: { path: { planId } }, body: { reason: "Suite" } })).response.status).toBe(204);
    }
  });
});

describe("downgrade: the projects beyond the plan become read-only, nothing is deleted (review D-17, PRD-004)", () => {
  it("3 projects moved to a 1-project plan: 1 writable, 2 read-only with their data; the owner chooses; a larger plan restores them", async () => {
    const admin = client((await user("pat")).token);
    const three = slug("suite-three");
    const one = slug("suite-one");
    for (const [id, activeProjects] of [[three, 3], [one, 1]] as const) {
      const made = await admin.POST("/admin/plans", {
        body: { id, name: `Suite ${id}`, public: false, defaultPlan: false, position: 500, entitlements: { seats: 5, activeProjects }, reason: "Shared scenario suite: downgrade" },
      });
      expect(made.response.status).toBe(201);
    }
    const firm = await signUp("Downgrade Owner", uniqueEmail("downgrade"));
    const own = client(firm.token);
    const { data: org } = await own.POST("/orgs", { body: { name: "Downgrade Firm", slug: slug("downgrade") } });
    const target = org!.id;
    const projects = async () =>
      (await own.GET("/orgs/{orgId}/projects", { params: { path: { orgId: target } } })).data!.filter((p) => !p.sample);
    const usage = async () => (await own.GET("/orgs/{orgId}/entitlements", { params: { path: { orgId: target } } })).data!.usage;
    await setPlan(firm, target, three);
    try {
      const ids: Record<string, string> = {};
      for (const name of ["First", "Second", "Third"]) {
        const { data: project } = await own.POST("/orgs/{orgId}/projects", { params: { path: { orgId: target } }, body: { name } });
        ids[name] = project!.id;
        expect((await own.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project!.id } }, body: { name: `${name} tender` } })).response.status).toBe(201);
      }
      // The most recently active project stays writable, whatever its age.
      expect((await own.PATCH("/projects/{projectId}", { params: { path: { projectId: ids.First } }, body: { code: "D-17" } })).response.status).toBe(200);

      await setPlan(firm, target, one);
      const after = await projects();
      expect(after.filter((p) => p.status === "active").map((p) => p.id)).toEqual([ids.First]);
      const locked = after.filter((p) => p.lockedByPlan);
      expect(locked.map((p) => p.id).sort()).toEqual([ids.Second, ids.Third].sort());
      for (const project of locked) {
        expect(project.status).toBe("archived");
        expect(project.permissions).toMatchObject({ view: true, editBoqs: false, editModels: false, archive: true });
        const boqs = (await own.GET("/projects/{projectId}/boqs", { params: { path: { projectId: project.id } } })).data!;
        expect(boqs.map((b) => b.name)).toEqual([`${project.name} tender`]);
        const write = await own.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project.id } }, body: { name: "More" } });
        expect(write.response.status).toBe(409);
        expect(write.error).toMatchObject({ code: "project_archived" });
      }
      expect(await usage()).toMatchObject({ activeProjects: 1, lockedProjects: 2 });
      const notices = (await own.GET("/notifications", { params: { query: { limit: 50 } } })).data!.items.filter((n) => n.kind === "plan.projects_locked");
      expect(notices).toHaveLength(1);
      expect(notices[0].params).toMatchObject({ count: 2, max: 1 });

      // The owner chooses: making a read-only one writable needs room; archiving the writable one makes it.
      limited(await own.POST("/projects/{projectId}/unarchive", { params: { path: { projectId: ids.Second } } }), "activeProjects");
      expect((await own.POST("/projects/{projectId}/archive", { params: { path: { projectId: ids.First } } })).response.status).toBe(200);
      const chosen = await own.POST("/projects/{projectId}/unarchive", { params: { path: { projectId: ids.Second } } });
      expect(chosen.response.status).toBe(200);
      expect(chosen.data).toMatchObject({ status: "active", lockedByPlan: false });
      expect(await usage()).toMatchObject({ activeProjects: 1, lockedProjects: 1 });

      // A larger plan makes the rest writable; the project a person archived stays archived.
      await setPlan(firm, target, three);
      const upgraded = Object.fromEntries((await projects()).map((p) => [p.id, p]));
      expect(upgraded[ids.Third]).toMatchObject({ status: "active", lockedByPlan: false });
      expect(upgraded[ids.Second]).toMatchObject({ status: "active" });
      expect(upgraded[ids.First]).toMatchObject({ status: "archived", lockedByPlan: false });
      expect(await usage()).toMatchObject({ activeProjects: 2, lockedProjects: 0 });
      const actions = (await own.GET("/projects/{projectId}/audit", { params: { path: { projectId: ids.Third } } })).data!.items.map((e) => e.action);
      expect(actions).toEqual(expect.arrayContaining(["project.locked", "project.unlocked"]));
    } finally {
      await setPlan(firm, target, "free");
      for (const planId of [three, one]) {
        expect((await admin.DELETE("/admin/plans/{planId}", { params: { path: { planId } }, body: { reason: "Suite" } })).response.status).toBe(204);
      }
    }
  });
});
