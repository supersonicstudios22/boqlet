// QA-S-046 · Email domains and SSO connection settings. QA-S-048 · SCIM provisioning with an org token.
// (QA-S-047, SSO sign-in, needs an OIDC provider on a public address: none locally; recorded blocked.)
// The domain is made unique per run (`qa-sso-<run>.example.test`); verification is set in org_domains (no DNS locally).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-046-048");
const { owner, org: o } = await org.orgOn("qa-org-sso", "enterprise");
const admin = await org.member(owner, o.id, "qa-org-sso-admin", "admin");
const member = await org.member(owner, o.id, "qa-org-sso-m", "member");
const domain = `qa-sso-${qa.RUN.toLowerCase()}.example.test`;
const since = qa.sql("SELECT now()");

// ------------------------------------------------------------------ QA-S-046
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await org.open(ctx, `/${o.slug}/settings/sso`);
await page.getByTestId("sso-domain-input").fill(domain.toUpperCase());
await page.getByTestId("sso-domain-add").click();
await page.getByTestId(`domain-${domain}`).waitFor({ timeout: 10_000 }).catch(() => {});
t.ok(await page.getByTestId(`domain-${domain}`).count() === 1, "1. the owner claims the domain (lower-cased)");
await page.getByTestId(`verify-${domain}`).click();
await page.waitForTimeout(1500);
const domText = await page.getByTestId("sso-domains").innerText();
t.ok(domText.includes(`_boqlet-verification.${domain}`) && /boqlet-domain-verification=/.test(domText), "verify fails and the page says what TXT record to publish", domText.replace(/\s+/g, " ").slice(0, 240));
await qa.shot(page, "QA-S-046-domain-unverified");
const v = await qa.call(owner, "POST", `/orgs/${o.id}/domains/${domain}/verify`);
t.ok(v.status === 409 && v.body?.code === "domain_not_verified" && v.body.details?.txtName === `_boqlet-verification.${domain}`, "the API answers 409 domain_not_verified with txtName and txtValue", { status: v.status, code: v.body?.code });
const adminAdd = await qa.call(admin, "POST", `/orgs/${o.id}/domains`, { domain: `x${domain}` });
t.ok(adminAdd.status === 403, "an admin may not claim a domain (O26: owner)", adminAdd.status);
const adminList = await qa.call(admin, "GET", `/orgs/${o.id}/domains`);
t.ok(adminList.status === 200 && adminList.body.some((d) => d.domain === domain), "an admin reads the domains (O25)", adminList.status);
const memberList = await qa.call(member, "GET", `/orgs/${o.id}/domains`);
t.ok(memberList.status === 403, "a member may not read them", memberList.status);
const badDomain = await qa.call(owner, "POST", `/orgs/${o.id}/domains`, { domain: "not a domain" });
t.ok(badDomain.status === 400 && badDomain.body?.code === "invalid_domain", "an invalid domain answers 400 invalid_domain", { status: badDomain.status, code: badDomain.body?.code });
const dupDomain = await qa.call(owner, "POST", `/orgs/${o.id}/domains`, { domain });
t.ok(dupDomain.status === 409 || dupDomain.status === 200 || dupDomain.status === 201, "claiming the same domain again is idempotent or 409", dupDomain.status);
// 2. Verified in the database (step 2 of the plan).
qa.sql(`UPDATE org_domains SET verified_at = now() WHERE org_id = ${qa.quote(o.id)} AND domain = ${qa.quote(domain)}`);
const other = await org.orgOn("qa-org-sso-other", "enterprise");
const taken = await qa.call(other.owner, "POST", `/orgs/${other.org.id}/domains`, { domain });
const takenVerify = taken.status < 300 ? await qa.call(other.owner, "POST", `/orgs/${other.org.id}/domains/${domain}/verify`) : taken;
t.ok(taken.status === 409 || takenVerify.status === 409, "another org can't take a verified domain", { claim: taken.status, verify: takenVerify.status, code: takenVerify.body?.code ?? taken.body?.code });

// 3. The OIDC connection: internal issuers refused; a public issuer.
for (const issuer of ["http://localhost:8080", "https://127.0.0.1", "http://169.254.169.254/latest", "https://10.0.0.5", "http://api:8080"]) {
  const r = await qa.call(owner, "PUT", `/orgs/${o.id}/sso`, { issuer, clientId: "qa-client", clientSecret: "qa-secret", defaultRole: "member", enabled: false });
  t.ok(r.status === 400 && r.body?.code === "sso_discovery_failed", `an internal issuer ${issuer} is refused`, { status: r.status, code: r.body?.code, message: r.body?.message });
}
const publicIssuer = process.env.QA_OIDC_ISSUER ?? "https://accounts.google.com";
const put = await qa.call(owner, "PUT", `/orgs/${o.id}/sso`, { issuer: publicIssuer, clientId: "qa-client-id", clientSecret: "qa-very-secret-value", defaultRole: "member", enabled: true });
const reachable = put.status === 200;
t.ok(reachable || (put.status === 400 && put.body?.code === "sso_discovery_failed"), "a public issuer is accepted (or refused only because this machine can't reach it)", { status: put.status, code: put.body?.code, reason: put.body?.details?.reason });
const ownerRole = await qa.call(owner, "PUT", `/orgs/${o.id}/sso`, { issuer: publicIssuer, clientId: "x", defaultRole: "owner" });
t.ok(ownerRole.status === 400, "the default role can't be owner", ownerRole.status);
const adminPut = await qa.call(admin, "PUT", `/orgs/${o.id}/sso`, { issuer: publicIssuer, clientId: "x", defaultRole: "member" });
t.ok(adminPut.status === 403, "an admin may not configure SSO (owner writes)", adminPut.status);
if (reachable) {
  const read = await qa.call(admin, "GET", `/orgs/${o.id}/sso`);
  t.ok(read.status === 200 && read.body.hasClientSecret === true && !JSON.stringify(read.body).includes("qa-very-secret-value") && !("clientSecret" in read.body), "the admin reads it back; the client secret is never returned", read.body);
  t.ok(read.body.redirectUri?.includes("/sso/callback"), "it names the redirect URI to register", read.body.redirectUri);
  const raw = qa.sql(`SELECT count(*) FROM information_schema.columns WHERE table_name = 'org_sso_connections'`);
  const stored = qa.sql(`SELECT row_to_json(s)::text FROM org_sso_connections s WHERE org_id = ${qa.quote(o.id)}`);
  t.ok(!stored.includes("qa-very-secret-value"), "the secret is stored sealed, not in clear", { columns: raw });
  await page.reload({ waitUntil: "load" });
  await page.getByTestId("sso-form").waitFor();
  t.ok((await page.getByTestId("sso-client-secret").inputValue()) === "", "the settings form doesn't fill the secret back in");
  await qa.shot(page, "QA-S-046-connection");
  const signInStart = await qa.call(null, "POST", "/auth/sso/start", { email: `someone@${domain}` });
  await qa.evidence("QA-S-047-start", { status: signInStart.status, body: signInStart.body });
}
// 4. Remove the connection and the domain.
const delSso = await qa.call(owner, "DELETE", `/orgs/${o.id}/sso`);
t.ok(reachable ? delSso.status === 204 : delSso.status === 204 || delSso.status === 404, "the owner removes the connection", delSso.status);
// SCIM below needs the domain: removal is tested at the end.
const actions = [...new Set(org.auditActions(o.id, since))];
t.ok(actions.some((a) => a.startsWith("domain.") || a.includes("domain")) && (!reachable || actions.some((a) => a.startsWith("sso."))), "domain and SSO steps are audited", actions);

// ------------------------------------------------------------------ QA-S-048 SCIM
const created = await qa.call(owner, "POST", `/orgs/${o.id}/scim/token`);
t.ok(created.status === 201 && created.body.token?.length > 20, "1. the owner makes a SCIM token, shown once", created.status);
const token = created.body.token;
const info = await qa.must(admin, "GET", `/orgs/${o.id}/scim/token`);
t.ok(!JSON.stringify(info).includes(token) && info.createdAt && info.baseUrl?.endsWith("/scim/v2"), "getScimToken shows when it was made and the base URL, never the token", info);
const adminTok = await qa.call(admin, "POST", `/orgs/${o.id}/scim/token`);
t.ok(adminTok.status === 403, "an admin may not make the token", adminTok.status);
const S = (method, route, body, tok = token) => qa.call(null, method, `/scim/v2${route}`, body, { headers: { Authorization: `Bearer ${tok}` } });
const cfg = await S("GET", "/ServiceProviderConfig");
t.ok(cfg.status === 200 && cfg.body?.patch?.supported === true && cfg.body?.bulk?.supported === false, "ServiceProviderConfig: PATCH yes, bulk no", { status: cfg.status, patch: cfg.body?.patch, bulk: cfg.body?.bulk });
t.ok(/scim\+json/.test(cfg.headers.get("content-type") ?? ""), "answers application/scim+json", cfg.headers.get("content-type"));
const used = await qa.must(owner, "GET", `/orgs/${o.id}/scim/token`);
t.ok(used.lastUsedAt, "the token's last use is recorded", used.lastUsedAt);
const noTok = await S("GET", "/Users", undefined, "wrong-token");
t.ok(noTok.status === 401, "a wrong token answers 401", noTok.status);

// 2. Users: one in the domain (an existing account, signed in), one new, one outside.
const existingAddr = `ana.${qa.RUN}@${domain}`;
await qa.createAccount(existingAddr, "Ana Existing");
const anaSession = await qa.signIn(existingAddr);
const u1 = await S("POST", "/Users", { schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"], userName: existingAddr, externalId: "ext-ana", displayName: "Ana from IdP", active: true });
t.ok(u1.status === 201 && u1.body.active === true, "2a. an in-domain existing account is provisioned", { status: u1.status, body: u1.body?.detail ?? u1.body?.userName });
const newAddr = `bojan.${qa.RUN}@${domain}`;
const u2 = await S("POST", "/Users", { userName: newAddr.toUpperCase(), displayName: "Bojan Novi", externalId: "ext-bojan" });
t.ok(u2.status === 201, "2b. a new in-domain person is provisioned (no password)", { status: u2.status, detail: u2.body?.detail });
const out = await S("POST", "/Users", { userName: `eve.${qa.RUN}@elsewhere.example.test` });
t.ok(out.status === 400 && out.body?.scimType === "invalidValue", "2c. an address outside the verified domains answers 400 invalidValue", { status: out.status, scimType: out.body?.scimType });
const dup = await S("POST", "/Users", { userName: existingAddr });
t.ok(dup.status === 409 && dup.body?.scimType === "uniqueness", "provisioning the same person again answers 409 uniqueness", { status: dup.status, scimType: dup.body?.scimType });
const members = await qa.must(owner, "GET", `/orgs/${o.id}/members`);
t.ok(members.find((m) => m.user.email === existingAddr)?.role === "member" && members.some((m) => m.user.email === newAddr.toLowerCase()), "they joined with the default role member", members.map((m) => [m.user.email, m.role]).slice(-3));

// 3. Users: filter, get, replace, patch active false, delete.
const filtered = await S("GET", `/Users?filter=${encodeURIComponent(`userName eq "${existingAddr}"`)}`);
t.ok(filtered.status === 200 && filtered.body.totalResults === 1 && filtered.body.Resources[0].id === u1.body.id, "filter userName eq finds one", { status: filtered.status, total: filtered.body?.totalResults });
const filterExt = await S("GET", `/Users?filter=${encodeURIComponent('externalId eq "ext-bojan"')}`);
t.ok(filterExt.body?.totalResults === 1, "filter externalId eq finds one", filterExt.body?.totalResults);
const badFilter = await S("GET", `/Users?filter=${encodeURIComponent('userName co "ana"')}`);
t.ok(badFilter.status === 400 && badFilter.body?.scimType === "invalidFilter", "another filter answers 400 invalidFilter", { status: badFilter.status, scimType: badFilter.body?.scimType });
const paged = await S("GET", "/Users?startIndex=2&count=1");
t.ok(paged.status === 200 && paged.body.itemsPerPage === 1 && paged.body.startIndex === 2, "startIndex and count page the list", { total: paged.body?.totalResults, per: paged.body?.itemsPerPage });
const got = await S("GET", `/Users/${u2.body.id}`);
t.ok(got.status === 200 && got.body.userName === newAddr.toLowerCase(), "get a user", got.status);
const rep = await S("PUT", `/Users/${u2.body.id}`, { userName: newAddr.toLowerCase(), displayName: "Bojan Zamenjen", externalId: "ext-bojan", active: true });
t.ok(rep.status === 200, "replace a user", { status: rep.status, detail: rep.body?.detail });
const mut = await S("PUT", `/Users/${u2.body.id}`, { userName: `other.${qa.RUN}@${domain}` });
t.ok(mut.status === 400 && mut.body?.scimType === "mutability", "changing the address answers 400 mutability (known limitation)", { status: mut.status, scimType: mut.body?.scimType });
const deact = await S("PATCH", `/Users/${u1.body.id}`, { schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"], Operations: [{ op: "Replace", path: "active", value: false }] });
t.ok(deact.status === 200 && deact.body.active === false, "patch active:false deactivates", { status: deact.status, active: deact.body?.active });
const afterDeact = await qa.must(owner, "GET", `/orgs/${o.id}/members`);
t.ok(!afterDeact.some((m) => m.user.email === existingAddr), "deactivating ends the membership");
const anaMe = await qa.call(anaSession, "GET", "/me");
t.ok(anaMe.status === 401, "and ends their session", anaMe.status);
t.ok(qa.sql(`SELECT count(*) FROM users WHERE lower(email) = ${qa.quote(existingAddr)} AND deleted_at IS NULL`) === "1", "the account stays");
const listed = await S("GET", `/Users?filter=${encodeURIComponent(`userName eq "${existingAddr}"`)}`);
t.ok(listed.body?.Resources?.[0]?.active === false, "and is listed active:false");
const react = await S("PATCH", `/Users/${u1.body.id}`, { Operations: [{ op: "replace", value: { active: true } }] });
t.ok(react.status === 200 && react.body.active === true, "patch active:true (no path) brings them back", { status: react.status, active: react.body?.active });

// 4. Groups = teams.
const project = await qa.createProject(owner, o.id, "P-scim");
const g = await S("POST", "/Groups", { displayName: `Statika ${qa.RUN}`, externalId: "grp-1", members: [{ value: u1.body.id }, { value: u2.body.id }] });
t.ok(g.status === 201 && g.body.members?.length === 2, "4. create a group with two users", { status: g.status, detail: g.body?.detail });
const teams = await qa.must(owner, "GET", `/orgs/${o.id}/teams`);
const team = teams.find((x) => x.name === `Statika ${qa.RUN}`);
t.ok(team && team.members.length === 2 && team.defaultRole === "viewer", "the group is a team (default role viewer, known limitation)", team && { n: team.members.length, role: team.defaultRole });
await qa.must(owner, "POST", `/projects/${project.id}/members/bulk`, { teamIds: [team.id] });
const gget = await S("GET", `/Groups/${g.body.id}`);
t.ok(gget.status === 200, "get the group", gget.status);
const glist = await S("GET", `/Groups?filter=${encodeURIComponent(`displayName eq "Statika ${qa.RUN}"`)}`);
t.ok(glist.body?.totalResults === 1, "list groups by displayName", glist.body?.totalResults);
const grep = await S("PUT", `/Groups/${g.body.id}`, { displayName: `Statika i beton ${qa.RUN}`, members: [{ value: u2.body.id }] });
t.ok(grep.status === 200 && grep.body.members?.length === 1, "replace the group (name and members)", { status: grep.status, detail: grep.body?.detail });
const gpatch = await S("PATCH", `/Groups/${g.body.id}`, { Operations: [{ op: "add", path: "members", value: [{ value: u1.body.id }] }] });
t.ok(gpatch.status === 200 || gpatch.status === 204, "patch the group (add a member)", gpatch.status);
const gpatch2 = await S("PATCH", `/Groups/${g.body.id}`, { Operations: [{ op: "remove", path: `members[value eq "${u2.body.id}"]` }] });
t.ok(gpatch2.status === 200 || gpatch2.status === 204, "patch the group (remove a member by filter)", { status: gpatch2.status, detail: gpatch2.body?.detail });
const gdel = await S("DELETE", `/Groups/${g.body.id}`);
t.ok(gdel.status === 204, "delete the group", gdel.status);
const pm = await qa.must(owner, "GET", `/projects/${project.id}/members`);
t.ok(pm.some((m) => m.user.email === existingAddr) && pm.some((m) => m.user.email === newAddr.toLowerCase()), "the project keeps the people the team brought (DEC-218)", pm.map((m) => m.user.email));

// 5. The last owner can't be deprovisioned (the owner's address is outside the domain: move it in for the test).
const ownerScim = await S("GET", `/Users?filter=${encodeURIComponent(`userName eq "${owner.email}"`)}`);
const ownerId = ownerScim.body?.Resources?.[0]?.id;
const offOwner = ownerId ? await S("PATCH", `/Users/${ownerId}`, { Operations: [{ op: "replace", path: "active", value: false }] }) : { status: "not listed" };
t.ok(offOwner.status === 409, "deprovisioning the last owner is refused (409)", { listed: !!ownerId, status: offOwner.status, detail: offOwner.body?.detail });
const delOwner = ownerId ? await S("DELETE", `/Users/${ownerId}`) : { status: "not listed" };
t.ok(delOwner.status === 409, "deleting the last owner is refused (409)", { status: delOwner.status, detail: delOwner.body?.detail });
t.ok((await qa.must(owner, "GET", `/orgs/${o.id}/members`)).some((m) => m.user.id === owner.id && m.role === "owner"), "the owner is still owner");
// Delete a user.
const udel = await S("DELETE", `/Users/${u2.body.id}`);
t.ok(udel.status === 204, "delete a user", udel.status);
t.ok(!(await qa.must(owner, "GET", `/orgs/${o.id}/members`)).some((m) => m.user.email === newAddr.toLowerCase()), "the deleted user is no longer a member");
// Audit: actor kind system, scim.*.
const scimRows = qa.rows(`SELECT action, actor_kind FROM audit_events WHERE org_id = ${qa.quote(o.id)} AND action LIKE 'scim.%'`);
t.ok(scimRows.length >= 6 && scimRows.filter((r) => !r[0].startsWith("scim.token")).every((r) => r[1] === "system") && scimRows.filter((r) => r[0].startsWith("scim.token")).every((r) => r[1] === "user"), "SCIM provisioning is audited scim.* with actor kind system (the token itself by the owner)", [...new Set(scimRows.map((r) => r.join(":")))]);
// 6. Revoke and call again.
const rev = await qa.call(owner, "DELETE", `/orgs/${o.id}/scim/token`);
t.ok(rev.status === 204, "6. the owner revokes the token", rev.status);
const after = await S("GET", "/Users");
t.ok(after.status === 401, "after revoking, 401", after.status);
// The domain is removed last (QA-S-046 step 4).
const rmDomain = await qa.call(owner, "DELETE", `/orgs/${o.id}/domains/${domain}`);
t.ok(rmDomain.status === 204, "the owner removes the domain", rmDomain.status);
t.ok(org.problems(ctx).filter((p) => !/409|400/.test(p)).length === 0, "no console errors on settings › sign-in (the refused verify aside)", org.problems(ctx));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
