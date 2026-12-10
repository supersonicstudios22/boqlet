import { beforeAll, describe, expect, it } from "vitest";
import { client } from "../support/env";
import { mailsTo } from "../support/mail";
import { signUp, uniqueEmail, user, type TestUser } from "../support/users";

/**
 * Review D-57 (F19 §7, §8): the health tiles show numbers, the ops dashboards are named in the platform settings,
 * a support message from the app reaches the admin's inbox (and the operator by email), and an announcement shows
 * to every signed-in person while it runs, until each dismisses it.
 */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

let pat: TestUser;
const admin = () => client(pat.token);

async function freshOrg(prefix: string) {
  const owner = await signUp(`${prefix} Owner`, uniqueEmail(prefix));
  const { data: org } = await client(owner.token).POST("/orgs", { body: { name: `${prefix} Firm`, slug: slug(prefix) } });
  return { owner, org: org! };
}

beforeAll(async () => {
  pat = await user("pat");
});

describe("review D-57 health", () => {
  it("counts refused billing webhooks and email bounces as numbers, and links the ops dashboards of the settings", async () => {
    const health = (await admin().GET("/admin/health")).data!;
    expect(typeof health.billingWebhookFailures).toBe("number");
    expect(typeof health.emailBounces).toBe("number");
    expect(health.emailBounces).toBeGreaterThanOrEqual(0);

    const before = (await admin().GET("/admin/settings")).data!;
    const links = [
      { label: "Logs", url: "https://logs.example.com/boqlet" },
      { label: "Status page", url: "https://status.example.com" },
    ];
    try {
      const saved = await admin().PUT("/admin/settings", { body: { opsLinks: links, reason: "Shared scenario suite: ops links" } });
      expect(saved.response.status).toBe(200);
      expect(saved.data!.opsLinks).toEqual(links);
      expect((await admin().GET("/admin/health")).data!.opsLinks).toEqual(links);
      // Saving another setting without the links keeps them.
      const other = await admin().PUT("/admin/settings", { body: { currency: before.currency, reason: "Shared scenario suite: ops links kept" } });
      expect(other.data!.opsLinks).toEqual(links);
      const bad = await admin().PUT("/admin/settings", { body: { opsLinks: [{ label: "Logs", url: "javascript:alert(1)" }], reason: "Shared scenario suite" } });
      expect(bad.response.status).toBe(400);
    } finally {
      const restored = await admin().PUT("/admin/settings", { body: { opsLinks: before.opsLinks ?? [], reason: "Shared scenario suite: restore ops links" } });
      expect(restored.response.status).toBe(200);
    }
  });
});

describe("review D-57 support inbox", () => {
  it("a support message reaches the inbox with the sender's account and org, and the operator by email; the admin marks it handled", async () => {
    const { owner, org } = await freshOrg("support");
    const api = client(owner.token);
    const subject = `Export is empty ${slug("s")}`;
    const sent = await api.POST("/support/messages", {
      body: { subject, body: "The sheet has no lines.", orgId: org.id, page: `/${org.slug}/projects` },
    });
    expect(sent.response.status).toBe(201);
    expect(sent.data!.id).toBeTruthy();

    // Another org of nobody's here is not found; only a platform admin reads the inbox.
    const stranger = await freshOrg("support-other");
    expect((await api.POST("/support/messages", { body: { subject, body: "Hello", orgId: stranger.org.id } })).response.status).toBe(404);
    expect((await api.POST("/support/messages", { body: { subject: " ", body: "Hello" } })).response.status).toBe(400);
    expect((await api.GET("/admin/support-messages")).response.status).toBe(404);

    const open = (await admin().GET("/admin/support-messages")).data!;
    const message = open.find((m) => m.id === sent.data!.id);
    expect(message).toMatchObject({
      subject,
      body: "The sheet has no lines.",
      page: `/${org.slug}/projects`,
      sender: { id: owner.id, name: owner.name, email: owner.email },
      orgId: org.id,
      orgName: org.name,
      handledAt: null,
    });

    // The operator (the support address, or each platform admin while none is set) gets a copy to answer by email.
    const support = (await admin().GET("/admin/settings")).data!.supportEmail;
    const operator = support ?? pat.email;
    const mails = (await mailsTo(operator)).filter((m) => m.subject.includes(subject));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.links.some((l) => l.endsWith("/admin/support"))).toBe(true);

    const handled = await admin().PATCH("/admin/support-messages/{messageId}", { params: { path: { messageId: message!.id } }, body: { handled: true } });
    expect(handled.response.status).toBe(200);
    expect(handled.data!.handledAt).toBeTruthy();
    expect(handled.data!.handledBy).toMatchObject({ id: pat.id });
    expect((await admin().GET("/admin/support-messages")).data!.some((m) => m.id === message!.id)).toBe(false);
    const done = (await admin().GET("/admin/support-messages", { params: { query: { status: "handled" } } })).data!;
    expect(done.some((m) => m.id === message!.id)).toBe(true);

    const reopened = await admin().PATCH("/admin/support-messages/{messageId}", { params: { path: { messageId: message!.id } }, body: { handled: false } });
    expect(reopened.data!.handledAt).toBeNull();
    await admin().PATCH("/admin/support-messages/{messageId}", { params: { path: { messageId: message!.id } }, body: { handled: true } });
  });

  it("a message needs no org", async () => {
    const person = await signUp("Support Solo", uniqueEmail("support-solo"));
    const sent = await client(person.token).POST("/support/messages", { body: { subject: "Where do I start?", body: "I have no organisation yet." } });
    expect(sent.response.status).toBe(201);
    const all = (await admin().GET("/admin/support-messages", { params: { query: { status: "all" } } })).data!;
    expect(all.find((m) => m.id === sent.data!.id)).toMatchObject({ orgId: null, sender: { id: person.id } });
    await admin().PATCH("/admin/support-messages/{messageId}", { params: { path: { messageId: sent.data!.id } }, body: { handled: true } });
  });
});

describe("review D-57 announcements", () => {
  it("shows to every signed-in person while it runs, until each dismisses it; only a platform admin writes one", async () => {
    const { owner } = await freshOrg("announce");
    const other = await signUp("Announce Other", uniqueEmail("announce-other"));
    const text = `Maintenance tonight ${slug("a")}`;
    const startsAt = new Date(Date.now() - 60_000).toISOString();
    const endsAt = new Date(Date.now() + 10 * 60_000).toISOString();
    expect((await client(owner.token).POST("/admin/announcements", { body: { text, level: "info", startsAt, endsAt } })).response.status).toBe(404);
    const bad = await admin().POST("/admin/announcements", { body: { text, level: "info", link: "javascript:alert(1)", startsAt, endsAt } });
    expect(bad.response.status).toBe(400);
    expect((await admin().POST("/admin/announcements", { body: { text, level: "info", startsAt: endsAt, endsAt: startsAt } })).response.status).toBe(400);

    const created = await admin().POST("/admin/announcements", { body: { text, level: "warning", link: "/help", startsAt, endsAt } });
    expect(created.response.status).toBe(201);
    const id = created.data!.id;
    try {
      const shown = async (u: TestUser) => {
        const { data, response } = await client(u.token).GET("/announcements");
        expect(response.status).toBe(200);
        return data!.find((a) => a.id === id);
      };
      expect(await shown(owner)).toMatchObject({ text, level: "warning", link: "/help" });
      expect(await shown(other)).toBeTruthy();

      const dismissed = await client(owner.token).POST("/announcements/{announcementId}/dismiss", { params: { path: { announcementId: id } } });
      expect(dismissed.response.status).toBe(204);
      expect(await shown(owner)).toBeUndefined();
      expect(await shown(other)).toBeTruthy();
      expect((await admin().GET("/admin/announcements")).data!.find((a) => a.id === id)).toMatchObject({ text, dismissals: 1 });

      // Ended (an end safely in the past whatever the clocks say): nobody sees it.
      const ended = await admin().PUT("/admin/announcements/{announcementId}", {
        params: { path: { announcementId: id } },
        body: { text, level: "warning", link: "/help", startsAt, endsAt: new Date(Date.parse(startsAt) + 1_000).toISOString() },
      });
      expect(ended.response.status).toBe(200);
      expect(await shown(other)).toBeUndefined();
      const unknown = "00000000-0000-4000-8000-00000000d057";
      expect((await client(other.token).POST("/announcements/{announcementId}/dismiss", { params: { path: { announcementId: unknown } } })).response.status).toBe(404);
    } finally {
      expect((await admin().DELETE("/admin/announcements/{announcementId}", { params: { path: { announcementId: id } } })).response.status).toBe(204);
    }
  });
});

/**
 * Review E-29 (D210): bSDD lookup and the name suggester are the platform's decision before they are the firm's.
 * While the platform admin hasn't allowed a source, an org can't switch it on and a lookup asks nobody; once allowed,
 * the org's setting works as before.
 */
describe("review E-29 name lookups behind a platform switch", () => {
  it("an org can't switch a source on until the platform allows it, and the lookup is refused meanwhile", async () => {
    const before = (await admin().GET("/admin/settings")).data!;
    const { owner, org } = await freshOrg("names");
    const api = client(owner.token);
    const project = (await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name: "Names" } })).data!;
    const orgNow = async () => (await api.GET("/me")).data!.memberships.find((m) => m.org.id === org.id)!.org;
    try {
      const off = await admin().PUT("/admin/settings", { body: { bsddLookupAllowed: false, nameSuggestionsAllowed: false, reason: "Shared scenario suite: name lookups off" } });
      expect(off.data).toMatchObject({ bsddLookupAllowed: false, nameSuggestionsAllowed: false });
      expect((await orgNow()).platformAllows).toEqual({ bsddLookup: false, aiNameSuggestions: false });

      const refused = await api.PATCH("/orgs/{orgId}", { params: { path: { orgId: org.id } }, body: { settings: { bsddLookup: true } } });
      expect(refused.response.status).toBe(409);
      expect(refused.error).toMatchObject({ code: "not_allowed_by_platform", details: { setting: "bsddLookup" } });
      const proposals = await api.POST("/projects/{projectId}/name-proposals", { params: { path: { projectId: project.id } }, body: { field: "type_name", raw: "Wall-Ext_102Bwk" } });
      expect(proposals.response.status).toBe(200);
      expect(proposals.data).toEqual({ proposals: [], sources: { bsdd: "not_allowed", ai: "not_allowed" } });

      // Allowed: the org switches it on as before (no lookup here: it would call bSDD).
      const on = await admin().PUT("/admin/settings", { body: { bsddLookupAllowed: true, reason: "Shared scenario suite: bSDD allowed" } });
      expect(on.data).toMatchObject({ bsddLookupAllowed: true, nameSuggestionsAllowed: false });
      expect((await orgNow()).platformAllows).toEqual({ bsddLookup: true, aiNameSuggestions: false });
      const switched = await api.PATCH("/orgs/{orgId}", { params: { path: { orgId: org.id } }, body: { settings: { bsddLookup: true } } });
      expect(switched.response.status).toBe(200);
      expect(switched.data!.settings.bsddLookup).toBe(true);
      expect((await api.PATCH("/orgs/{orgId}", { params: { path: { orgId: org.id } }, body: { settings: { aiNameSuggestions: true } } })).response.status).toBe(409);
    } finally {
      const restored = await admin().PUT("/admin/settings", {
        body: { bsddLookupAllowed: before.bsddLookupAllowed, nameSuggestionsAllowed: before.nameSuggestionsAllowed, reason: "Shared scenario suite: restore name lookups" },
      });
      expect(restored.response.status).toBe(200);
    }
  });
});
