import { beforeAll, describe, expect, it } from "vitest";
import { advanceDays, hasTestClock, resetClock, serverNow } from "../support/clock";
import { API_URL, ROOT_URL, client } from "../support/env";
import { invitationToken } from "../support/mail";
import { setPlan } from "../support/plans";
import { signUp, uniqueEmail, user, type TestUser } from "../support/users";

/**
 * P57 (F19 §9, F14): the platform admin configures plans (limits, features, price, order, who sees
 * them, the default) and the platform settings; Free is one person with one org. The suites share one
 * backend, so these tests never change the default plan or Free: they make plans of their own.
 */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

let pat: TestUser;
const admin = () => client(pat.token);

beforeAll(async () => {
  pat = await user("pat");
});

async function freshOrg(prefix: string) {
  const owner = await signUp(`${prefix} Owner`, uniqueEmail(prefix));
  const { data: org, response } = await client(owner.token).POST("/orgs", { body: { name: `${prefix} Firm`, slug: slug(prefix) } });
  expect(response.status).toBe(201);
  return { owner, org: org! };
}

const plan = (id: string, entitlements: Record<string, number | boolean>, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Suite ${id}`,
  description: "A plan of the shared suite",
  public: false,
  defaultPlan: false,
  position: 500,
  entitlements,
  reason: "Shared scenario suite",
  ...extra,
});

describe("P57 plans, as the platform admin configures them", () => {
  it("lists every plan, hidden ones too, with the keys a plan may set and the currency", async () => {
    const { data, response } = await admin().GET("/admin/plans");
    expect(response.status).toBe(200);
    expect(data!.currency).toMatch(/^[A-Z]{3}$/);
    const keys = Object.fromEntries(data!.entitlementKeys.map((k) => [k.key, k.type]));
    expect(keys).toMatchObject({ seats: "number", activeProjects: "number", ownedOrgsPerUser: "number", processingMinutesPerMonth: "number", shareLinks: "boolean", approvalWorkflow: "boolean" });
    const free = data!.plans.find((p) => p.id === "free")!;
    expect(free).toMatchObject({ defaultPlan: true, public: true, entitlements: { seats: 1, ownedOrgsPerUser: 1 } });
    expect(free.orgCount).toBeGreaterThan(0);
    expect(data!.plans.filter((p) => p.defaultPlan)).toHaveLength(1);
  });

  it("makes a hidden plan; customers see it with its price once it is public; a change reaches every org on it at once", async () => {
    const id = slug("suite-plan");
    const created = await admin().POST("/admin/plans", { body: plan(id, { seats: 3, activeProjects: 2, shareLinks: true }, { price: { amount: 19.5, period: "month" } }) });
    expect(created.response.status).toBe(201);
    expect(created.data).toMatchObject({ id, public: false, defaultPlan: false, orgCount: 0, price: { amount: 19.5, period: "month" }, entitlements: { seats: 3, activeProjects: 2, shareLinks: true } });
    expect((await client(null).GET("/plans")).data!.map((p) => p.id)).not.toContain(id);
    const again = await admin().POST("/admin/plans", { body: plan(id, {}) });
    expect(again.response.status).toBe(409);
    expect(again.error).toMatchObject({ code: "plan_exists" });

    const { owner, org } = await freshOrg("plan-org");
    await setPlan(owner, org.id, id);
    const limits = async () => (await client(owner.token).GET("/orgs/{orgId}/entitlements", { params: { path: { orgId: org.id } } })).data!;
    expect((await limits()).limits).toMatchObject({ seats: 3, activeProjects: 2 });

    // Before saving: what the change would do. The owner uses one seat; turning share links off takes them away.
    const impact = await admin().POST("/admin/plans/{planId}/impact", { params: { path: { planId: id } }, body: { entitlements: { seats: 0, activeProjects: 2, shareLinks: false } } });
    expect(impact.data).toEqual({ orgs: 1, affected: { seats: 1, shareLinks: 1 } });
    const fine = await admin().POST("/admin/plans/{planId}/impact", { params: { path: { planId: id } }, body: { entitlements: { seats: 5, shareLinks: true } } });
    expect(fine.data).toEqual({ orgs: 1, affected: {} });

    const updated = await admin().PUT("/admin/plans/{planId}", {
      params: { path: { planId: id } },
      body: { ...plan(id, { seats: 1, shareLinks: true }, { public: true, position: 900, price: { amount: 190, period: "year" } }), id: undefined },
    });
    expect(updated.response.status).toBe(200);
    // Every org on the plan has the new limits at once; a limit left out is unlimited.
    const now = await limits();
    expect(now.limits.seats).toBe(1);
    expect(now.limits.activeProjects).toBeUndefined();
    const listed = (await client(null).GET("/plans")).data!.find((p) => p.id === id);
    expect(listed).toMatchObject({ description: "A plan of the shared suite", price: { amount: 190, period: "year", currency: expect.stringMatching(/^[A-Z]{3}$/) } });

    const inUse = await admin().DELETE("/admin/plans/{planId}", { params: { path: { planId: id } }, body: { reason: "Suite" } });
    expect(inUse.response.status).toBe(409);
    expect(inUse.error).toMatchObject({ code: "plan_in_use" });
    await setPlan(owner, org.id, "free");
    expect((await admin().DELETE("/admin/plans/{planId}", { params: { path: { planId: id } }, body: { reason: "Suite" } })).response.status).toBe(204);
    expect((await admin().GET("/admin/plans")).data!.plans.map((p) => p.id)).not.toContain(id);
  });

  it("refuses keys the backend doesn't enforce and values that don't fit them", async () => {
    for (const entitlements of [{ nope: 1 }, { seats: -1 }, { seats: 2.5 }, { shareLinks: 1 }, { seats: true }] as Record<string, number | boolean>[]) {
      const res = await admin().POST("/admin/plans", { body: plan(slug("suite-bad"), entitlements) });
      expect({ entitlements, status: res.response.status }).toEqual({ entitlements, status: 400 });
    }
    expect((await admin().POST("/admin/plans", { body: plan("new", {}) })).response.status).toBe(400);
    expect((await admin().POST("/admin/plans", { body: plan("Not An Id", {}) })).response.status).toBe(400);
    const { org } = await freshOrg("override-key");
    const unknown = await admin().PUT("/admin/orgs/{orgId}/entitlement-overrides", { params: { path: { orgId: org.id } }, body: { overrides: { nope: 3 }, reason: "Suite" } });
    expect(unknown.response.status).toBe(400);
    const known = await admin().PUT("/admin/orgs/{orgId}/entitlement-overrides", { params: { path: { orgId: org.id } }, body: { overrides: { ownedOrgsPerUser: 3 }, reason: "Suite" } });
    expect(known.response.status).toBe(200);
  });

  it("the default plan stays default until another takes its place, and can't be deleted", async () => {
    const free = (await admin().GET("/admin/plans")).data!.plans.find((p) => p.id === "free")!;
    const unset = await admin().PUT("/admin/plans/{planId}", {
      params: { path: { planId: "free" } },
      body: { name: free.name, description: free.description, public: free.public, defaultPlan: false, position: free.position, entitlements: free.entitlements as Record<string, number | boolean>, reason: "Suite" },
    });
    expect(unset.response.status).toBe(409);
    expect(unset.error).toMatchObject({ code: "default_plan_required" });
    const deleted = await admin().DELETE("/admin/plans/{planId}", { params: { path: { planId: "free" } }, body: { reason: "Suite" } });
    expect(deleted.response.status).toBe(409);
    expect((await admin().GET("/admin/plans")).data!.plans.find((p) => p.id === "free")).toMatchObject({ defaultPlan: true, entitlements: free.entitlements });
  });
});

describe("P57 Free is one person with one org", () => {
  it("a person owns one org on the default plan; a second is 402 ownedOrgsPerUser, until the first moves to another plan", async () => {
    const { owner, org } = await freshOrg("one-org");
    const api = client(owner.token);
    const second = await api.POST("/orgs", { body: { name: "Second Firm", slug: slug("second") } });
    expect(second.response.status).toBe(402);
    expect(second.error).toMatchObject({ code: "limit_reached", details: { limit: "ownedOrgsPerUser", current: 1, max: 1 } });
    // A taken address is still the request's own problem first.
    expect((await api.POST("/orgs", { body: { name: "Copy", slug: org.slug } })).response.status).toBe(409);
    await setPlan(owner, org.id, "team");
    const now = await api.POST("/orgs", { body: { name: "Second Firm", slug: slug("second") } });
    expect(now.response.status).toBe(201);
    expect(now.data!.planId).toBe("free");
  });

  it("being invited to someone else's org doesn't count: the person can still make their own", async () => {
    const { org: other, owner: otherOwner } = await freshOrg("host");
    await setPlan(otherOwner, other.id, "team");
    const email = uniqueEmail("guest");
    expect((await client(otherOwner.token).POST("/orgs/{orgId}/invitations", { params: { path: { orgId: other.id } }, body: { email, role: "member" } })).response.status).toBe(201);
    const person = await signUp("Guest Person", email);
    expect((await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } })).response.status).toBe(200);
    expect((await client(person.token).POST("/orgs", { body: { name: "Guest Firm", slug: slug("guest") } })).response.status).toBe(201);
  });
});

describe("P57 platform settings", () => {
  it("reads and changes the currency and public sign-up, with a reason; a bad currency is 400", async () => {
    const before = (await admin().GET("/admin/settings")).data!;
    expect(before.currency).toMatch(/^[A-Z]{3}$/);
    const opened = await admin().PUT("/admin/settings", { body: { publicSignUp: true, reason: "Suite" } });
    // Other settings (the session idle expiry, the support email, review D-11/D-13) come along unchanged.
    expect(opened.data).toEqual({ ...before, publicSignUp: true });
    expect((await admin().PUT("/admin/settings", { body: { currency: "eur", reason: "Suite" } })).response.status).toBe(400);
    expect((await admin().PUT("/admin/settings", { body: { publicSignUp: true } as never })).response.status).toBe(400);
    const closed = await admin().PUT("/admin/settings", { body: { publicSignUp: before.publicSignUp, reason: "Suite" } });
    expect(closed.data).toEqual(before);
  });
});

/**
 * Review D-16: trials and passes end. The default plan may give new orgs a trial of another plan; an org's
 * plan may end on a date (a pass); a job drops it to the fallback plan and tells the owners 7 days and
 * 1 day before. The clock parts move the harness's test clock and run the job (`/_test/billing/terms`).
 */
describe("D-16 trials and passes", () => {
  type AdminPlanRow = { id: string; name: string; description: string; public: boolean; defaultPlan: boolean; position: number; price?: { amount: number; period: "month" | "year" }; entitlements: Record<string, unknown>; trialPlanId?: string | null; trialDays?: number | null };
  const freePlan = async () => (await admin().GET("/admin/plans")).data!.plans.find((p) => p.id === "free")! as AdminPlanRow;
  const saveFree = async (free: AdminPlanRow, trialPlanId: string | null, trialDays: number | null) => {
    const { response } = await admin().PUT("/admin/plans/{planId}", {
      params: { path: { planId: "free" } },
      body: { name: free.name, description: free.description, public: free.public, defaultPlan: free.defaultPlan, position: free.position,
        ...(free.price ? { price: free.price } : {}), entitlements: free.entitlements as Record<string, number | boolean>, trialPlanId, trialDays, reason: "Shared scenario suite: a trial on Free" },
    });
    expect(response.status).toBe(200);
  };
  /**
   * Runs the job `days` from now by the test clock, then puts the clock back: sessions idle out by the same
   * clock (12 h), so the checks read at the real time.
   */
  const jobAt = async (days: number) => {
    try {
      await advanceDays(days);
      const res = await fetch(`${ROOT_URL}/_test/billing/terms`, { method: "POST" });
      expect(res.status).toBe(200);
    } finally {
      await resetClock();
    }
  };
  const billing = async (token: string, orgId: string) => (await client(token).GET("/orgs/{orgId}/billing", { params: { path: { orgId } } })).data!;
  const noticesOf = async (token: string, orgId: string) => (await client(token).GET("/notifications", { params: { query: { limit: 200 } } })).data!.items
    .filter((n) => n.kind.startsWith("plan.") && n.entityId === orgId);

  it("a plan's trial must be another existing plan for 1 to 365 days", async () => {
    const id = slug("suite-trial");
    const bad = [
      plan(id, {}, { trialPlanId: "team", trialDays: 0 }),
      plan(id, {}, { trialPlanId: "team" }),
      plan(id, {}, { trialPlanId: id, trialDays: 14 }),
      plan(id, {}, { trialPlanId: "no-such-plan", trialDays: 14 }),
    ];
    for (const body of bad) expect((await admin().POST("/admin/plans", { body: body as never })).response.status).toBe(400);
    const made = await admin().POST("/admin/plans", { body: plan(id, {}, { trialPlanId: "team", trialDays: 30 }) as never });
    expect(made.data).toMatchObject({ trialPlanId: "team", trialDays: 30 });
  });

  it.runIf(hasTestClock)("an org on the default plan's 14-day Team trial is told at 7 days and 1 day, and falls back to Free on day 15; nothing is lost", async () => {
    const free = await freePlan();
    const { owner, org } = await (async () => {
      try {
        await saveFree(free, "team", 14);
        return await freshOrg("trial");
      } finally {
        await saveFree(free, free.trialPlanId ?? null, free.trialDays ?? null);
      }
    })();
    const started = await billing(owner.token, org.id);
    expect(started).toMatchObject({ planId: "team", status: "trialing", fallbackPlanId: "free" });
    const days = (Date.parse(started.endsAt!) - Date.parse(started.trialEndsAt!)) / 86_400_000;
    expect(days).toBe(0);
    expect((Date.parse(started.endsAt!) - (await serverNow()).getTime()) / 86_400_000).toBeCloseTo(14, 1);
    // A trial still counts as the person's one Free org (P57).
    const second = await client(owner.token).POST("/orgs", { body: { name: "Second", slug: slug("trial-second") } });
    expect(second.response.status).toBe(402);
    // Team's features while the trial lasts: a second project fits.
    for (const name of ["A", "B"]) expect((await client(owner.token).POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name } })).response.status).toBe(201);

    await jobAt(7.5);
    await jobAt(7.5);
    expect((await noticesOf(owner.token, org.id)).map((n) => [n.kind, n.params?.days])).toEqual([["plan.ending", 7]]);
    await jobAt(13.5);
    expect((await noticesOf(owner.token, org.id)).map((n) => [n.kind, n.params?.days])).toEqual([["plan.ending", 1], ["plan.ending", 7]]);
    expect((await billing(owner.token, org.id)).planId).toBe("team");
    await jobAt(14.5);
    const ended = await billing(owner.token, org.id);
    expect(ended).toMatchObject({ planId: "free", status: "active", provider: "manual" });
    expect(ended.endsAt ?? null).toBeNull();
    expect(ended.trialEndsAt ?? null).toBeNull();
    const notices = await noticesOf(owner.token, org.id);
    expect(notices[0]).toMatchObject({ kind: "plan.ended", params: { plan: "Team", fallback: "Free", kind: "trial" } });
    expect(notices[0]!.url).toContain("/settings/billing");
    // Nothing deleted: both projects are still there.
    expect((await client(owner.token).GET("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } } })).data!.filter((p) => !p.sample)).toHaveLength(2);
    const audit = (await client(owner.token).GET("/orgs/{orgId}/audit", { params: { path: { orgId: org.id }, query: { action: "org.plan_ended" } } })).data!.items;
    expect(audit[0]!.data).toMatchObject({ from: "team", to: "free", kind: "trial" });
  });

  it.runIf(hasTestClock)("a pass (a plan until a date) expires the same way, to the plan the admin chose", async () => {
    const { owner, org } = await freshOrg("pass");
    const set = await admin().PUT("/admin/orgs/{orgId}/subscription", {
      params: { path: { orgId: org.id } },
      body: { planId: "professional", endsAt: new Date((await serverNow()).getTime() + 3 * 86_400_000).toISOString(), fallbackPlanId: "free", reason: "Shared scenario suite: a pass" },
    });
    expect(set.data).toMatchObject({ planId: "professional", fallbackPlanId: "free" });
    expect(await billing(owner.token, org.id)).toMatchObject({ planId: "professional", status: "active", fallbackPlanId: "free" });
    await jobAt(2.5);
    expect((await noticesOf(owner.token, org.id)).map((n) => [n.kind, n.params?.kind])).toEqual([["plan.ending", "pass"]]);
    await jobAt(3.5);
    expect((await billing(owner.token, org.id)).planId).toBe("free");
    expect((await noticesOf(owner.token, org.id))[0]).toMatchObject({ kind: "plan.ended", params: { plan: "Professional", fallback: "Free", kind: "pass" } });
    // Clearing the end keeps the plan.
    await admin().PUT("/admin/orgs/{orgId}/subscription", { params: { path: { orgId: org.id } }, body: { planId: "team", endsAt: new Date(Date.now() + 86_400_000).toISOString(), reason: "Suite" } });
    const kept = await admin().PUT("/admin/orgs/{orgId}/subscription", { params: { path: { orgId: org.id } }, body: { endsAt: null, reason: "Suite" } });
    expect(kept.data).toMatchObject({ planId: "team" });
    expect(kept.data!.endsAt ?? null).toBeNull();
  });
});

/**
 * Review D-18 (FM-56): plan versions. A change of a plan's terms is a new version that new orgs get; the orgs
 * already on the plan get it now (P57), at their renewal, or never (they keep theirs). Plans of their own, so
 * Free and the default are never changed.
 */
describe("D-18 plan versions", () => {
  type Entitlements = Record<string, number | boolean>;
  const save = (id: string, entitlements: Entitlements, apply?: "now" | "renewal" | "never") =>
    admin().PUT("/admin/plans/{planId}", { params: { path: { planId: id } }, body: { ...plan(id, entitlements), id: undefined, ...(apply ? { apply } : {}) } as never });
  const limitsOf = async (token: string, orgId: string) =>
    (await client(token).GET("/orgs/{orgId}/entitlements", { params: { path: { orgId } } })).data!.limits;
  const billingOf = async (token: string, orgId: string) => (await client(token).GET("/orgs/{orgId}/billing", { params: { path: { orgId } } })).data!;
  /** As in D-16: runs the job `days` from now by the test clock, then puts the clock back. */
  const jobAt = async (days: number) => {
    try {
      await advanceDays(days);
      expect((await fetch(`${ROOT_URL}/_test/billing/terms`, { method: "POST" })).status).toBe(200);
    } finally {
      await resetClock();
    }
  };
  const cleanUp = async (id: string, orgs: { owner: TestUser; org: { id: string } }[]) => {
    for (const { owner, org } of orgs) await setPlan(owner, org.id, "free");
    expect((await admin().DELETE("/admin/plans/{planId}", { params: { path: { planId: id } }, body: { reason: "Suite" } })).response.status).toBe(204);
  };

  it("an org on v1 keeps v1 limits when v2 is published with 'never'; new orgs get v2; 'now' moves every org on the plan", async () => {
    const id = slug("suite-versions");
    expect((await admin().POST("/admin/plans", { body: plan(id, { seats: 3, activeProjects: 2 }) })).response.status).toBe(201);
    const first = await freshOrg("v1-org");
    const orgs = [first];
    try {
      await setPlan(first.owner, first.org.id, id);
      // A change that leaves the terms alone is no new version.
      const renamed = await admin().PUT("/admin/plans/{planId}", { params: { path: { planId: id } }, body: { ...plan(id, { seats: 3, activeProjects: 2 }), name: "Suite renamed", id: undefined } as never });
      expect(renamed.data).toMatchObject({ name: "Suite renamed", version: 1 });

      const v2 = await save(id, { seats: 5, activeProjects: 4 }, "never");
      expect(v2.response.status).toBe(200);
      expect(v2.data).toMatchObject({ version: 2, entitlements: { seats: 5, activeProjects: 4 } });
      expect(v2.data!.versions!.map((v) => [v.version, v.apply ?? null, v.orgCount])).toEqual([[2, "never", 0], [1, null, 1]]);
      expect(await limitsOf(first.owner.token, first.org.id)).toMatchObject({ seats: 3, activeProjects: 2 });
      expect(await billingOf(first.owner.token, first.org.id)).toMatchObject({ planId: id, planVersion: 1 });
      expect((await admin().GET("/admin/orgs/{orgId}", { params: { path: { orgId: first.org.id } } })).data).toMatchObject({ planVersion: 1, entitlements: { seats: 3 } });

      // A new org on the plan gets v2.
      const second = await freshOrg("v2-org");
      orgs.push(second);
      await setPlan(second.owner, second.org.id, id);
      expect(await limitsOf(second.owner.token, second.org.id)).toMatchObject({ seats: 5, activeProjects: 4 });

      // The platform admin moves one org to the current version; v3 with "now" reaches every org on the plan.
      const moved = await admin().PUT("/admin/orgs/{orgId}/subscription", { params: { path: { orgId: first.org.id } }, body: { planId: id, reason: "Shared scenario suite: current terms" } });
      expect(moved.data).toMatchObject({ planVersion: 2 });
      expect(await limitsOf(first.owner.token, first.org.id)).toMatchObject({ seats: 5 });
      const v3 = await save(id, { seats: 6, activeProjects: 4 });
      expect(v3.data).toMatchObject({ version: 3 });
      for (const { owner, org } of orgs) expect(await limitsOf(owner.token, org.id)).toMatchObject({ seats: 6 });
      const audit = (await client(first.owner.token).GET("/orgs/{orgId}/audit", { params: { path: { orgId: first.org.id }, query: { action: "org.plan_version_changed" } } })).data!.items;
      expect(audit[0]!.data).toMatchObject({ planId: id, from: 1, to: 2, kind: "admin" });
    } finally {
      await cleanUp(id, orgs);
    }
  });

  /** Gap G-048: a hidden plan (a custom deal) is on its own org's billing page, with the terms of the org's version. */
  it("an org on a hidden plan sees it among its billing plans with its version's terms; others don't; choosing it is refused", async () => {
    const id = slug("suite-hidden");
    expect((await admin().POST("/admin/plans", { body: plan(id, { seats: 7, viewerSeatsFree: true }) })).response.status).toBe(201);
    const mine = await freshOrg("hidden-org");
    const other = await freshOrg("public-org");
    try {
      await setPlan(mine.owner, mine.org.id, id);
      expect((await save(id, { seats: 9 }, "never")).response.status).toBe(200);
      const billing = await billingOf(mine.owner.token, mine.org.id);
      expect(billing).toMatchObject({ planId: id, planVersion: 1 });
      expect(billing.plans!.filter((p) => p.id === id)).toEqual([
        expect.objectContaining({ name: `Suite ${id}`, entitlements: { seats: 7, viewerSeatsFree: true } }),
      ]);
      expect((await billingOf(other.owner.token, other.org.id)).plans!.map((p) => p.id)).not.toContain(id);
      expect((await client(null).GET("/plans")).data!.map((p) => p.id)).not.toContain(id);
      for (const { owner, org } of [mine, other]) {
        const chosen = await client(owner.token).POST("/orgs/{orgId}/billing/checkout", {
          params: { path: { orgId: org.id } },
          body: { planId: id, returnUrl: "http://localhost:3000/back" },
        });
        expect(chosen.response.status).toBe(404);
      }
    } finally {
      await cleanUp(id, [mine]);
    }
  });

  it.runIf(hasTestClock)("'at renewal' waits for the end of the org's billing period", async () => {
    const id = slug("suite-renewal");
    expect((await admin().POST("/admin/plans", { body: plan(id, { seats: 3 }) })).response.status).toBe(201);
    const { owner, org } = await freshOrg("renewal-org");
    try {
      // A billing provider's subscription with a period ending in two days.
      const end = new Date((await serverNow()).getTime() + 2 * 86_400_000).toISOString();
      const body = JSON.stringify({ id: `evt-${slug("renewal")}`, type: "subscription.changed", orgId: org.id, planId: id, currentPeriodEnd: end });
      const signature = ((await (await fetch(`${ROOT_URL}/_test/billing/sign`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) })).json()) as { signature: string }).signature;
      expect((await fetch(`${API_URL}/webhooks/billing/stub`, { method: "POST", headers: { "Content-Type": "application/json", "Boqlet-Signature": signature }, body })).status).toBe(200);

      expect((await save(id, { seats: 7 }, "renewal")).data).toMatchObject({ version: 2, versions: [{ version: 2, orgCount: 0, pendingOrgCount: 1 }, { version: 1 }] });
      expect(await billingOf(owner.token, org.id)).toMatchObject({ planVersion: 1, nextPlanVersion: 2 });
      expect(await limitsOf(owner.token, org.id)).toMatchObject({ seats: 3 });
      await jobAt(1);
      expect(await limitsOf(owner.token, org.id)).toMatchObject({ seats: 3 });
      await jobAt(2.5);
      expect(await limitsOf(owner.token, org.id)).toMatchObject({ seats: 7 });
      const after = await billingOf(owner.token, org.id);
      expect(after.planVersion).toBe(2);
      expect(after.nextPlanVersion ?? null).toBeNull();
    } finally {
      await cleanUp(id, [{ owner, org }]);
    }
  });
});
