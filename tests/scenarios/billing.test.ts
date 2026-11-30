import { describe, expect, it } from "vitest";
import { hasTestClock } from "../support/clock";
import { API_URL, ROOT_URL, client } from "../support/env";
import { invitationToken, mailsTo } from "../support/mail";
import { allowSeats, setPlan } from "../support/plans";
import { signUp, uniqueEmail, user } from "../support/users";

/** F14 for the UI (FE-019): entitlements with usage, the 402 on a limit, checkout lifting it, usage. */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

async function freeOrg() {
  const owner = await signUp("Billing Owner", uniqueEmail("billing"));
  const { data: org } = await client(owner.token).POST("/orgs", { body: { name: "Billing Firm", slug: slug("billing") } });
  return { owner, org: org! };
}

describe("F14 entitlements and billing", () => {
  it("shows the plan's limits with their usage; a project over the limit is 402; a chosen plan lifts it", async () => {
    const { owner, org } = await freeOrg();
    const api = client(owner.token);
    const before = (await api.GET("/orgs/{orgId}/entitlements", { params: { path: { orgId: org.id } } })).data!;
    expect(before.planId).toBe("free");
    expect(before.usage).toMatchObject({ seats: 1, activeProjects: 0 });
    const max = before.limits.activeProjects!;
    for (let i = 0; i < max; i++) expect((await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name: `P${i}` } })).response.status).toBe(201);
    const over = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name: "One too many" } });
    expect(over.response.status).toBe(402);
    expect((over.error as { details?: Record<string, unknown> }).details).toMatchObject({ limit: "activeProjects", current: max, max });
    expect((await api.GET("/orgs/{orgId}/entitlements", { params: { path: { orgId: org.id } } })).data!.usage.activeProjects).toBe(max);

    const billing = (await api.GET("/orgs/{orgId}/billing", { params: { path: { orgId: org.id } } })).data!;
    expect(billing).toMatchObject({ planId: "free", status: "active" });
    const paid = billing.plans!.find((p) => (p.entitlements.activeProjects ?? Infinity) > max)!;
    const checkout = await api.POST("/orgs/{orgId}/billing/checkout", { params: { path: { orgId: org.id } }, body: { planId: paid.id, returnUrl: "http://localhost:3000/back" } });
    // Review D-15: the stub payment provider has no checkout page; the choice is recorded for the platform admin (D7).
    expect(checkout.response.status).toBe(200);
    expect(checkout.data).toMatchObject({ outcome: "requested" });
    expect(Date.parse(checkout.data!.requestedAt!)).toBeGreaterThan(Date.now() - 10 * 60_000);
    expect(checkout.data!.url).toBeUndefined();
    await setPlan(owner, org.id, paid.id);
    expect((await api.GET("/orgs/{orgId}/entitlements", { params: { path: { orgId: org.id } } })).data!.planId).toBe(paid.id);
    expect((await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name: "Now it fits" } })).response.status).toBe(201);
    const same = await api.POST("/orgs/{orgId}/billing/checkout", { params: { path: { orgId: org.id } }, body: { planId: paid.id, returnUrl: "http://localhost:3000/back" } });
    expect(same.response.status).toBe(409);
    expect(same.error).toMatchObject({ code: "plan_current" });
    const hidden = await api.POST("/orgs/{orgId}/billing/checkout", { params: { path: { orgId: org.id } }, body: { planId: "no-such-plan", returnUrl: "http://localhost:3000/back" } });
    expect(hidden.response.status).toBe(404);
    // No portal with the stub: the billing page hides "Manage billing" (`portal: false`).
    expect((await api.GET("/orgs/{orgId}/billing", { params: { path: { orgId: org.id } } })).data!.portal).toBe(false);
    const portal = await api.POST("/orgs/{orgId}/billing/portal", { params: { path: { orgId: org.id } }, body: { returnUrl: "http://localhost:3000/back" } });
    expect(portal.response.status).toBe(409);
    expect(portal.error).toMatchObject({ code: "portal_unavailable" });
  });

  /** Review D-19: with no checkout page, choosing a plan is a request that reaches the operator. */
  it("a Free owner's plan request appears in /admin and is emailed; the owner sees it until the plan changes", async () => {
    const { owner, org } = await freeOrg();
    const api = client(owner.token);
    const pat = client((await user("pat")).token);
    const billing = async () => (await api.GET("/orgs/{orgId}/billing", { params: { path: { orgId: org.id } } })).data!;
    expect(await billing()).toMatchObject({ checkout: false, portal: false });
    expect((await billing()).request).toBeUndefined();

    const ask = (planId: string, message?: string) =>
      api.POST("/orgs/{orgId}/billing/checkout", { params: { path: { orgId: org.id } }, body: { planId, returnUrl: "http://localhost:3000/back", message } });
    const first = await ask("team", "We are five estimators; we need approval.");
    expect(first.data).toMatchObject({ outcome: "requested" });
    expect((await billing()).request).toEqual({ planId: "team", requestedAt: first.data!.requestedAt });
    // Asking again for the same plan changes nothing (no second request, no second email).
    expect((await ask("team")).data!.requestedAt).toBe(first.data!.requestedAt);

    const open = (await pat.GET("/admin/plan-requests")).data!.filter((r) => r.orgId === org.id);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ orgName: "Billing Firm", currentPlanId: "free", planId: "team", planName: "Team",
      message: "We are five estimators; we need approval.", requestedBy: { id: owner.id, email: owner.email }, handledAt: null });

    const support = (await pat.GET("/admin/settings")).data!.supportEmail;
    const operator = support ?? (await user("pat")).email;
    const mails = (await mailsTo(operator)).filter((m) => m.subject.includes("Billing Firm") && m.links.some((l) => l.endsWith(`/admin/orgs/${org.id}`)));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject).toContain("Team");

    // Another plan replaces the open request; the platform admin setting the plan handles it.
    await ask("professional");
    const detail = async () => (await pat.GET("/admin/orgs/{orgId}", { params: { path: { orgId: org.id } } })).data!;
    expect((await detail()).planRequests!.map((r) => [r.planId, r.handledAt === null])).toEqual([["professional", true], ["team", false]]);
    await setPlan(owner, org.id, "professional");
    expect((await billing()).request).toBeUndefined();
    expect((await detail()).planRequests!.every((r) => r.handledAt !== null)).toBe(true);
    expect((await pat.GET("/admin/plan-requests")).data!.some((r) => r.orgId === org.id)).toBe(false);
    expect((await pat.GET("/admin/plan-requests", { params: { query: { open: false } } })).data!.filter((r) => r.orgId === org.id)).toHaveLength(2);
  });

  /** Review D-15: the stub provider's signed webhooks change a subscription; anything else is refused and counted. */
  it.runIf(hasTestClock)("a signed stub webhook changes the plan once; an unsigned or unknown one is refused, audited and counted", async () => {
    const { owner, org } = await freeOrg();
    const pat = client((await user("pat")).token);
    const failuresBefore = (await pat.GET("/admin/health")).data!.billingWebhookFailures ?? 0;
    const send = async (provider: string, text: string, signature?: string) =>
      fetch(`${API_URL}/webhooks/billing/${provider}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(signature ? { "Boqlet-Signature": signature } : {}) },
        body: text,
      });
    const sign = async (text: string) => {
      const res = await fetch(`${ROOT_URL}/_test/billing/sign`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: text }) });
      return ((await res.json()) as { signature: string }).signature;
    };
    const eventId = `evt-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const changed = JSON.stringify({ id: eventId, type: "subscription.changed", orgId: org.id, planId: "team", currentPeriodEnd: "2027-01-31T00:00:00Z" });
    expect((await send("stub", changed, await sign(changed))).status).toBe(200);
    const billing = async () => (await client(owner.token).GET("/orgs/{orgId}/billing", { params: { path: { orgId: org.id } } })).data!;
    expect(await billing()).toMatchObject({ planId: "team", status: "active", provider: "stub", currentPeriodEnd: "2027-01-31T00:00:00Z" });

    // The same event again changes nothing, even after the plan moved on.
    await setPlan(owner, org.id, "professional");
    expect((await send("stub", changed, await sign(changed))).status).toBe(200);
    expect((await billing()).planId).toBe("professional");

    const refused = [
      await send("stub", changed),
      await send("stub", changed, (await sign(changed)).replace(/v1=./, "v1=0")),
      await send("acme-pay", changed, await sign(changed)),
    ];
    const ghost = JSON.stringify({ id: `${eventId}-ghost`, type: "subscription.cancelled", orgId: "0193a5d0-0000-7000-8000-00000000dead" });
    refused.push(await send("stub", ghost, await sign(ghost)));
    expect(refused.map((r) => r.status)).toEqual([400, 400, 400, 400]);
    expect(await Promise.all(refused.map(async (r) => ((await r.json()) as { code: string }).code)))
      .toEqual(["invalid_signature", "invalid_signature", "unsupported_provider", "invalid_event"]);
    expect((await pat.GET("/admin/health")).data!.billingWebhookFailures).toBeGreaterThanOrEqual(failuresBefore + 4);
    expect((await billing()).planId).toBe("professional");

    const cancelled = JSON.stringify({ id: `${eventId}-end`, type: "subscription.cancelled", orgId: org.id });
    expect((await send("stub", cancelled, await sign(cancelled))).status).toBe(200);
    expect(await billing()).toMatchObject({ planId: "free", provider: "manual" });
    const applied = (await client(owner.token).GET("/orgs/{orgId}/audit", { params: { path: { orgId: org.id }, query: { action: "billing.webhook_applied" } } })).data!.items;
    expect(applied.map((e) => (e.data as { type?: string }).type)).toEqual(["subscription.cancelled", "subscription.changed"]);
  });

  it("billing is the owner's; usage the owner's and admins'; members see neither", async () => {
    const { owner, org } = await freeOrg();
    await allowSeats(org.id);
    const email = uniqueEmail("billing-member");
    await client(owner.token).POST("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } }, body: { email, role: "member" } });
    const member = await signUp("Member Person", email);
    await client(member.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
    const m = client(member.token);
    expect((await m.GET("/orgs/{orgId}/billing", { params: { path: { orgId: org.id } } })).response.status).toBe(403);
    expect((await m.POST("/orgs/{orgId}/billing/checkout", { params: { path: { orgId: org.id } }, body: { planId: "team", returnUrl: "x" } })).response.status).toBe(403);
    expect((await m.GET("/orgs/{orgId}/usage", { params: { path: { orgId: org.id } } })).response.status).toBe(403);
    expect((await m.GET("/orgs/{orgId}/entitlements", { params: { path: { orgId: org.id } } })).response.status).toBe(200);

    const usage = (await client(owner.token).GET("/orgs/{orgId}/usage", { params: { path: { orgId: org.id } } })).data!;
    expect(usage.month).toMatch(/^\d{4}-\d{2}$/);
    expect(usage).toMatchObject({ processingMinutes: 0, byProject: [], byKind: {} });
  });
});

describe("limit and membership notifications (F13, FE-034)", () => {
  const kinds = async (token: string) => (await client(token).GET("/notifications", { params: { query: { limit: 200 } } })).data!.items;

  it("limit.reached goes to the owner once when a limit is used up; a refused action doesn't repeat it", async () => {
    const { owner, org } = await freeOrg();
    const api = client(owner.token);
    const max = (await api.GET("/orgs/{orgId}/entitlements", { params: { path: { orgId: org.id } } })).data!.limits.activeProjects!;
    for (let i = 0; i < max; i++) await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name: `P${i}` } });
    expect((await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name: "Over" } })).response.status).toBe(402);
    const reached = (await kinds(owner.token)).filter((n) => n.kind === "limit.reached" && n.params?.limit === "activeProjects");
    expect(reached).toHaveLength(1);
    expect(reached[0]).toMatchObject({ params: { current: max, max } });
    expect(reached[0]!.url).toContain("/settings/usage");
  });

  it("project_member.added tells the person added", async () => {
    const { owner, org } = await freeOrg();
    await allowSeats(org.id);
    const email = uniqueEmail("added");
    await client(owner.token).POST("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } }, body: { email, role: "member" } });
    const person = await signUp("Added Person", email);
    await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
    const { data: project } = await client(owner.token).POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name: "Shared" } });
    await client(owner.token).POST("/projects/{projectId}/members", { params: { path: { projectId: project!.id } }, body: { userId: person.id, role: "estimator" } });
    const added = (await kinds(person.token)).find((n) => n.kind === "project_member.added");
    expect(added).toMatchObject({ params: { project: "Shared", role: "estimator", by: "Billing Owner" }, entityId: project!.id });
  });
});
