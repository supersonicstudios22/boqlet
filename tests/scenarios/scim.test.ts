import { describe, expect, it } from "vitest";
import { API_URL, client } from "../support/env";
import { invitationToken } from "../support/mail";
import { allowSeats } from "../support/plans";
import { signUp, uniqueEmail, type TestUser } from "../support/users";

/**
 * Review D-51: SCIM 2.0 from an org's identity provider, through the API only. The org's members are SCIM Users,
 * its teams SCIM Groups; deprovisioning (`active: false`) removes the membership and activating adds it back. Making
 * new people needs a verified domain (DNS), which a suite can't publish: the Java test `EnterpriseSignInTest` covers
 * that, SSO sign-in through a test identity provider and the session ending. The SCIM calls use plain `fetch` with the
 * org's token: no session, no Origin.
 */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const SCIM = `${API_URL}/scim/v2`;

async function orgWithMember() {
  const owner = await signUp("Owner Person", uniqueEmail("scim-owner"));
  const { data: org } = await client(owner.token).POST("/orgs", { body: { name: "Provisioned Firm", slug: slug("scim") } });
  await allowSeats(org!.id, 25);
  const email = uniqueEmail("scim-member");
  const invited = await client(owner.token).POST("/orgs/{orgId}/invitations", { params: { path: { orgId: org!.id } }, body: { email, role: "member" } });
  expect(invited.response.status).toBe(201);
  const member = await signUp("Member Person", email);
  const joined = await client(member.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
  expect(joined.response.status).toBe(200);
  return { owner, org: org!, member, email };
}

async function scim(token: string | null, method: string, path: string, body?: unknown) {
  const response = await fetch(SCIM + path, {
    method,
    headers: {
      Accept: "application/scim+json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/scim+json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, type: response.headers.get("content-type") ?? "", body: (text ? JSON.parse(text) : null) as Record<string, any> };
}

async function members(owner: TestUser, orgId: string) {
  const { data } = await client(owner.token).GET("/orgs/{orgId}/members", { params: { path: { orgId } } });
  return data!.map((m) => m.user.email);
}

describe("D-51 SCIM provisioning", () => {
  it("only owners make the token; it is shown once and authenticates SCIM for its org alone", async () => {
    const { owner, org, member } = await orgWithMember();
    const path = { params: { path: { orgId: org.id } } };
    expect((await client(member.token).POST("/orgs/{orgId}/scim/token", path)).response.status).toBe(403);
    const none = await client(owner.token).GET("/orgs/{orgId}/scim/token", path);
    expect(none.response.status).toBe(204);
    const made = await client(owner.token).POST("/orgs/{orgId}/scim/token", path);
    expect(made.response.status).toBe(201);
    expect(made.data!.token).toMatch(/^scim_/);
    expect(made.data!.baseUrl).toMatch(/\/api\/v1\/scim\/v2$/);
    const info = await client(owner.token).GET("/orgs/{orgId}/scim/token", path);
    expect(info.data).not.toHaveProperty("token");

    const anonymous = await scim(null, "GET", "/Users");
    expect(anonymous.status).toBe(401);
    expect(anonymous.type).toContain("application/scim+json");
    expect(anonymous.body).toMatchObject({ schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"], status: "401", code: "unauthenticated" });
    expect((await scim("scim_not-a-token", "GET", "/Users")).status).toBe(401);
    const config = await scim(made.data!.token, "GET", "/ServiceProviderConfig");
    expect(config.body).toMatchObject({ patch: { supported: true }, bulk: { supported: false } });

    // A new token revokes the last.
    const again = await client(owner.token).POST("/orgs/{orgId}/scim/token", path);
    expect((await scim(made.data!.token, "GET", "/Users")).status).toBe(401);
    expect((await scim(again.data!.token, "GET", "/Users")).status).toBe(200);
    expect((await client(owner.token).DELETE("/orgs/{orgId}/scim/token", path)).response.status).toBe(204);
    expect((await scim(again.data!.token, "GET", "/Users")).status).toBe(401);
  });

  it("deprovisioning removes the membership; activating adds it back; groups are teams", async () => {
    const { owner, org, email } = await orgWithMember();
    const token = (await client(owner.token).POST("/orgs/{orgId}/scim/token", { params: { path: { orgId: org.id } } })).data!.token;

    const listed = await scim(token, "GET", `/Users?filter=${encodeURIComponent(`userName eq "${email.toUpperCase()}"`)}`);
    expect(listed.status).toBe(200);
    expect(listed.body).toMatchObject({ schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"], totalResults: 1 });
    const user = listed.body.Resources[0];
    expect(user).toMatchObject({ userName: email, active: true });
    expect((await scim(token, "GET", `/Users?filter=${encodeURIComponent('title eq "x"')}`)).body).toMatchObject({ scimType: "invalidFilter" });
    // Making a person needs an address in a verified domain.
    expect((await scim(token, "POST", "/Users", { userName: uniqueEmail("new") })).body).toMatchObject({ status: "400", scimType: "invalidValue" });

    const group = await scim(token, "POST", "/Groups", { displayName: `Estimators ${slug("g")}`, members: [{ value: user.id }] });
    expect(group.status).toBe(201);
    expect(group.body.members).toEqual([expect.objectContaining({ value: user.id })]);
    const teams = await client(owner.token).GET("/orgs/{orgId}/teams", { params: { path: { orgId: org.id } } });
    expect(teams.data!.find((t) => t.id === group.body.id)).toMatchObject({ defaultRole: "viewer", members: [expect.objectContaining({ id: user.id })] });

    // Entra ID's deactivation: no path, the value a string.
    const off = await scim(token, "PATCH", `/Users/${user.id}`, {
      schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
      Operations: [{ op: "Replace", value: { active: "False" } }],
    });
    expect(off.status).toBe(200);
    expect(off.body.active).toBe(false);
    expect(await members(owner, org.id)).not.toContain(email);
    // Leaving the org leaves its teams (D-31's cascade); SCIM still knows the person, deactivated.
    expect((await scim(token, "GET", `/Groups/${group.body.id}`)).body.members).toEqual([]);
    expect((await scim(token, "GET", `/Users/${user.id}`)).body).toMatchObject({ active: false, userName: email });

    // Okta's activation: a path and a boolean.
    const on = await scim(token, "PATCH", `/Users/${user.id}`, { Operations: [{ op: "replace", path: "active", value: true }] });
    expect(on.body.active).toBe(true);
    expect(await members(owner, org.id)).toContain(email);
    const back = (await client(owner.token).GET("/orgs/{orgId}/members", { params: { path: { orgId: org.id } } })).data!;
    expect(back.find((m) => m.user.email === email)!.role).toBe("member");

    // The org's last owner can't be deprovisioned.
    const ownerUser = (await scim(token, "GET", `/Users?filter=${encodeURIComponent(`userName eq "${owner.email}"`)}`)).body.Resources[0];
    expect((await scim(token, "PATCH", `/Users/${ownerUser.id}`, { Operations: [{ op: "replace", path: "active", value: false }] })).body)
      .toMatchObject({ status: "409", code: "last_owner" });

    expect((await scim(token, "DELETE", `/Groups/${group.body.id}`)).status).toBe(204);
    expect((await scim(token, "GET", `/Groups/${group.body.id}`)).status).toBe(404);
  });
});
