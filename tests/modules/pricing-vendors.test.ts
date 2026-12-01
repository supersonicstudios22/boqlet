import { beforeAll, describe, expect, it } from "vitest";
import { anonymous, API_URL, client } from "../support/env";
import { isLocal } from "../support/local-stack.mjs";
import { allowSeats } from "../support/plans";
import { signUp, uniqueEmail, user, type TestUser } from "../support/users";
import { colleague, duplexBoq, pricing, setPricing, vendorAccount, vendorInvitationToken, type Estimate, type PricedBoq } from "./pricing-support";

/**
 * D-62 (WP-D16), F17's acceptance criteria: a member invites a vendor who signs up from the email and appears active; a
 * vendor linked to two firms shares a price list with one and nothing with the other, and neither firm sees the other's
 * link (the isolation suite: BR-46, BR-55, P28, a vendor is never an org member); the module off for an org hides its
 * vendors (404) and on again shows the same data. Needs the module on for the platform (pricing-support.ts).
 */

let ownerA: TestUser;
let memberA: TestUser;
let ownerB: TestUser;
let firmA: PricedBoq;
let firmB: string;
let currency: string;
let vendor: TestUser;
let vendorEmail: string;
let linkA: string;
let linkB: string;
let listA: string;
let listB: string;
let itemA: string;

interface VendorLink {
  id: string;
  email: string;
  status: string;
  companyName: string;
  vendor?: { id: string; email?: string };
  sharedPricebook: { id: string; name: string; readOnly?: boolean; ownerKind: string; itemCount: number } | null;
}
interface VendorFirm {
  vendorLinkId: string;
  orgName: string;
  status: string;
  sharedPricebookId: string | null;
}

const directory = async (u: TestUser, orgId: string) => {
  const res = await pricing<VendorLink[]>(u, "GET", `/pricing/orgs/${orgId}/vendors`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};

beforeAll(async () => {
  ownerA = await signUp("Firm A Owner", uniqueEmail("vendors-a"));
  firmA = await duplexBoq(ownerA, "Vendors");
  await allowSeats(firmA.orgId);
  await setPricing(firmA.orgId, true);
  memberA = await colleague(ownerA, firmA.orgId, null, null, "Firm A Member");
  currency = (await client(ownerA.token).GET("/projects/{projectId}", { params: { path: { projectId: firmA.projectId } } })).data!.currency;
  ownerB = await signUp("Firm B Owner", uniqueEmail("vendors-b"));
  const { data: org } = await client(ownerB.token).POST("/orgs", { body: { name: "Firm B", slug: `vendors-b-${Date.now().toString(36)}` } });
  firmB = org!.id;
  await setPricing(firmB, true);
}, 300_000);

describe("F17-AC1: a member invites a vendor; the vendor signs up from the email and appears as active", () => {
  it("a member invites (membersCanInviteVendors is on by default); the link is invited and the email carries the invitation", async () => {
    vendorEmail = uniqueEmail("vera");
    const res = await pricing<VendorLink>(memberA, "POST", `/pricing/orgs/${firmA.orgId}/vendors`, { email: vendorEmail, companyName: "Vera Tiles", contactName: "Vera", trades: ["Tiles"] });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ email: vendorEmail, companyName: "Vera Tiles", status: "invited", sharedPricebook: null });
    linkA = res.body.id;
    // One live link per address.
    expect((await pricing(memberA, "POST", `/pricing/orgs/${firmA.orgId}/vendors`, { email: vendorEmail, companyName: "Again" })).status).toBe(409);
  });

  it("the vendor creates the account from the invitation and accepts it; only the invited address may", async () => {
    const { token, link } = await vendorInvitationToken(vendorEmail);
    if (isLocal()) {
      // No account yet: the email goes to set a password, then back to the invitation.
      expect(link).toContain("/sign-up?token=");
      const which = await fetch(`${API_URL}/auth/setup-link`, { method: "POST", headers: { "Content-Type": "application/json", ...anonymous() }, body: JSON.stringify({ token }) });
      expect(which.status).toBe(200);
      expect(await which.json()).toMatchObject({ email: vendorEmail, purpose: "invitation" });
    }
    vendor = await vendorAccount("Vera Vendor", vendorEmail, token);
    // Not a vendor until accepted: the vendor area is not there for them.
    expect((await pricing(vendor, "GET", "/pricing/vendor/profile")).status).toBe(404);
    expect((await pricing<{ vendor: boolean }>(vendor, "GET", "/pricing/me")).body.vendor).toBe(false);

    const preview = await pricing<{ orgName: string; email: string; status: string }>(vendor, "GET", `/pricing/vendor-invitations/${token}`);
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ email: vendorEmail, status: "invited" });

    const stranger = await signUp("Someone Else", uniqueEmail("stranger"));
    const wrong = await pricing<{ code: string }>(stranger, "POST", `/pricing/vendor-invitations/${token}/accept`);
    expect(wrong.status).toBe(409);
    expect(wrong.body.code).toBe("email_mismatch");

    const accepted = await pricing<VendorLink>(vendor, "POST", `/pricing/vendor-invitations/${token}/accept`);
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    expect(accepted.body.status).toBe("active");
    // The token works once.
    expect((await pricing(vendor, "POST", `/pricing/vendor-invitations/${token}/accept`)).status).toBe(404);
  });

  it("the vendor appears as active in the directory, and is a vendor (never a member) for GET /me", async () => {
    const link = (await directory(memberA, firmA.orgId)).find((l) => l.id === linkA)!;
    expect(link.status).toBe("active");
    expect(link.vendor?.id).toBe(vendor.id);
    const me = (await client(vendor.token).GET("/me")).data!;
    expect(me.memberships).toEqual([]);
    expect(me.modules?.pricing).toMatchObject({ vendor: true, accountKind: "vendor" });
    expect((await pricing<{ vendor: boolean; linkedFirms: number }>(vendor, "GET", "/pricing/me")).body).toMatchObject({ vendor: true, linkedFirms: 1 });
    const profile = await pricing<{ company: string; trades: string[] }>(vendor, "GET", "/pricing/vendor/profile");
    expect(profile.body).toMatchObject({ company: "Vera Tiles", trades: ["Tiles"] });
  });
});

describe("F17-AC2: one vendor, two firms, a price list shared with one; neither firm sees the other's link (isolation)", () => {
  it("firm B invites the same address: an existing vendor account is linked at once", async () => {
    const res = await pricing<VendorLink>(ownerB, "POST", `/pricing/orgs/${firmB}/vendors`, { email: vendorEmail, companyName: "Vera (B's name)" });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.status).toBe("active");
    linkB = res.body.id;
    const firms = await pricing<VendorFirm[]>(vendor, "GET", "/pricing/vendor/firms");
    expect(firms.body.map((f) => f.vendorLinkId).sort()).toEqual([linkA, linkB].sort());
    expect(firms.body.every((f) => f.sharedPricebookId === null)).toBe(true);
  });

  it("the vendor keeps two lists and shares list A with firm A only", async () => {
    const a = await pricing<{ id: string; ownerKind: string }>(vendor, "POST", "/pricing/vendor/pricebooks", { name: "List A", currency });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body.ownerKind).toBe("vendor");
    listA = a.body.id;
    listB = (await pricing<{ id: string }>(vendor, "POST", "/pricing/vendor/pricebooks", { name: "List never shared", currency })).body.id;
    const unit = firmA.lines.find((l) => !l.excluded && l.quantity !== null)!.unit;
    const items = await pricing(vendor, "POST", `/pricing/pricebooks/${listA}/items/batch`, { upsert: [{ ref: "V-1", description: "Vendor tile work", unit, rate: "42.50" }] });
    expect(items.status, JSON.stringify(items.body)).toBe(200);
    await pricing(vendor, "POST", `/pricing/pricebooks/${listB}/items/batch`, { upsert: [{ ref: "S-1", description: "Secret item", unit, rate: "1.00" }] });
    const shared = await pricing<VendorFirm>(vendor, "PATCH", `/pricing/vendor/firms/${linkA}`, { sharedPricebookId: listA });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    expect(shared.body.sharedPricebookId).toBe(listA);
  });

  it("firm A sees list A, read-only, with its items, in its directory and in Pick a price; it can't change it", async () => {
    const link = (await directory(memberA, firmA.orgId)).find((l) => l.id === linkA)!;
    expect(link.sharedPricebook).toMatchObject({ id: listA, name: "List A", ownerKind: "vendor", readOnly: true, itemCount: 1 });
    const items = await pricing<{ items: { id: string; ref: string }[] }>(memberA, "GET", `/pricing/pricebooks/${listA}/items`);
    expect(items.status).toBe(200);
    expect(items.body.items.map((i) => i.ref)).toEqual(["V-1"]);
    itemA = items.body.items[0]!.id;
    const search = await pricing<{ ownerKind: string; ownerName: string; pricebookId: string }[]>(memberA, "GET", `/pricing/orgs/${firmA.orgId}/price-search?q=vendor%20tile`);
    expect(search.body.map((r) => [r.ownerKind, r.ownerName, r.pricebookId])).toEqual([["vendor", "Vera Tiles", listA]]);
    expect((await pricing(ownerA, "PATCH", `/pricing/pricebooks/${listA}`, { name: "Mine now" })).status).toBe(403);
    expect((await pricing(ownerA, "POST", `/pricing/pricebooks/${listA}/items/batch`, { upsert: [{ description: "x", unit: "m", rate: "1" }] })).status).toBe(403);
    expect((await pricing(ownerA, "DELETE", `/pricing/pricebooks/${listA}`)).status).toBe(403);
    // The list the vendor never shared is not there for any firm.
    expect((await pricing(ownerA, "GET", `/pricing/pricebooks/${listB}`)).status).toBe(404);
    expect((await pricing(ownerA, "GET", `/pricing/pricebooks/${listB}/items`)).status).toBe(404);
  });

  it("a pick from the shared list prices firm A's estimate, its source naming the vendor", async () => {
    const line = firmA.lines.find((l) => !l.excluded && l.quantity !== null)!;
    const res = await pricing<Estimate>(ownerA, "POST", `/pricing/boqs/${firmA.boq.id}/estimate/lines/batch`, { lines: [{ lineKey: line.key, pricebookItemId: itemA }] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const priced = res.body.lines.find((l) => l.lineKey === line.key)!;
    expect(priced.rate).toBe("42.50");
    expect(priced.source).toMatchObject({ kind: "pricebook", pricebookItemId: itemA });
    expect((priced.source as { pricebookName?: string }).pricebookName).toBe("Vera Tiles: List A");
  });

  it("firm B sees nothing shared, and neither firm reads the other's link", async () => {
    const b = (await directory(ownerB, firmB)).find((l) => l.id === linkB)!;
    expect(b.sharedPricebook).toBeNull();
    expect((await directory(ownerB, firmB)).map((l) => l.id)).toEqual([linkB]);
    expect((await directory(memberA, firmA.orgId)).map((l) => l.id)).toEqual([linkA]);
    expect((await pricing(ownerB, "GET", `/pricing/pricebooks/${listA}`)).status).toBe(404);
    expect((await pricing(ownerB, "GET", `/pricing/pricebooks/${listA}/items`)).status).toBe(404);
    expect((await pricing<unknown[]>(ownerB, "GET", `/pricing/orgs/${firmB}/price-search?q=vendor`)).body).toEqual([]);
    expect((await pricing(ownerB, "GET", `/pricing/vendor-links/${linkA}`)).status).toBe(404);
    expect((await pricing(ownerA, "GET", `/pricing/vendor-links/${linkB}`)).status).toBe(404);
    expect((await pricing(ownerB, "PATCH", `/pricing/vendor-links/${linkA}`, { contactName: "x" })).status).toBe(404);
    expect((await pricing(ownerB, "DELETE", `/pricing/vendor-links/${linkA}`)).status).toBe(404);
  });

  it("the vendor reaches only their own: no firm route, no firm pricebook, no other vendor's link", async () => {
    expect((await pricing(vendor, "GET", `/pricing/orgs/${firmA.orgId}/vendors`)).status).toBe(404);
    expect((await pricing(vendor, "GET", `/pricing/orgs/${firmA.orgId}/pricebooks`)).status).toBe(404);
    expect((await pricing(vendor, "GET", `/pricing/orgs/${firmA.orgId}/price-search`)).status).toBe(404);
    expect((await pricing(vendor, "GET", `/pricing/boqs/${firmA.boq.id}/estimate`)).status).toBe(404);
    expect((await client(vendor.token).GET("/boqs/{boqId}", { params: { path: { boqId: firmA.boq.id } } })).response.status).toBe(404);
    // A firm's pricebook can't be shared as the vendor's.
    const firmBook = (await pricing<{ id: string }>(ownerA, "POST", `/pricing/orgs/${firmA.orgId}/pricebooks`, { name: "Firm list", currency })).body.id;
    expect((await pricing(vendor, "PATCH", `/pricing/vendor/firms/${linkA}`, { sharedPricebookId: firmBook })).status).toBe(404);
    expect((await pricing(vendor, "GET", `/pricing/pricebooks/${firmBook}`)).status).toBe(404);
    // Another vendor's link and lists are not the vendor's.
    const other = await signUp("Other Person", uniqueEmail("other"));
    expect((await pricing(other, "GET", "/pricing/vendor/firms")).status).toBe(404);
    expect((await pricing(other, "PATCH", `/pricing/vendor/firms/${linkA}`, { sharedPricebookId: null })).status).toBe(404);
    expect((await pricing(other, "GET", `/pricing/pricebooks/${listA}`)).status).toBe(404);
  });
});

describe("F17-AC3: the module off for an org hides its vendors; on again shows the same data", () => {
  it("off: every vendor route of the org answers 404, the vendor sees the firm paused, firm B is untouched", async () => {
    await setPricing(firmA.orgId, false);
    expect((await pricing(memberA, "GET", `/pricing/orgs/${firmA.orgId}/vendors`)).status).toBe(404);
    expect((await pricing(memberA, "POST", `/pricing/orgs/${firmA.orgId}/vendors`, { email: uniqueEmail("x"), companyName: "X" })).status).toBe(404);
    expect((await pricing(memberA, "GET", `/pricing/vendor-links/${linkA}`)).status).toBe(404);
    expect((await pricing(memberA, "GET", `/pricing/pricebooks/${listA}`)).status).toBe(404);
    const me = (await client(memberA.token).GET("/me")).data!;
    expect(((me.modules?.pricing as { orgs?: string[] } | undefined)?.orgs ?? []).includes(firmA.orgId)).toBe(false);
    const firms = (await pricing<VendorFirm[]>(vendor, "GET", "/pricing/vendor/firms")).body;
    expect(firms.find((f) => f.vendorLinkId === linkA)?.status).toBe("paused");
    expect(firms.find((f) => f.vendorLinkId === linkB)?.status).toBe("active");
    expect((await directory(ownerB, firmB)).map((l) => l.id)).toEqual([linkB]);
  });

  it("on again: the same link, active, with the same shared list", async () => {
    await setPricing(firmA.orgId, true);
    const link = (await directory(memberA, firmA.orgId)).find((l) => l.id === linkA)!;
    expect(link.status).toBe("active");
    expect(link.sharedPricebook?.id).toBe(listA);
  });
});

describe("removing and leaving (F17 section 1, 2)", () => {
  it("a member may not remove a vendor; the owner may, and the shared list is gone for the firm", async () => {
    expect((await pricing(memberA, "DELETE", `/pricing/vendor-links/${linkA}`)).status).toBe(403);
    expect((await pricing(ownerA, "DELETE", `/pricing/vendor-links/${linkA}`)).status).toBe(204);
    expect((await pricing(memberA, "GET", `/pricing/pricebooks/${listA}`)).status).toBe(404);
    expect((await directory(memberA, firmA.orgId)).map((l) => l.id)).not.toContain(linkA);
    expect((await pricing<VendorFirm[]>(vendor, "GET", "/pricing/vendor/firms")).body.map((f) => f.vendorLinkId)).toEqual([linkB]);
  });

  it("the vendor leaves firm B: it is gone for both", async () => {
    expect((await pricing(vendor, "DELETE", `/pricing/vendor/firms/${linkB}`)).status).toBe(204);
    expect((await pricing<VendorFirm[]>(vendor, "GET", "/pricing/vendor/firms")).body).toEqual([]);
    expect((await directory(ownerB, firmB)).map((l) => l.id)).toEqual([]);
  });
});

describe("the admin console's vendors (F19, BR-57)", () => {
  it("lists vendor accounts with counts for a platform admin; 404 for anyone else", async () => {
    const pat = await user("pat");
    const list = await pricing<{ userId: string; company: string; pricebooks: number }[]>(pat, "GET", "/pricing/admin/vendors?limit=500");
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body.find((v) => v.userId === vendor.id)).toMatchObject({ company: "Vera Tiles", pricebooks: 2 });
    expect((await pricing(ownerA, "GET", "/pricing/admin/vendors")).status).toBe(404);
    expect((await pricing(vendor, "GET", "/pricing/admin/vendors")).status).toBe(404);
  });
});
