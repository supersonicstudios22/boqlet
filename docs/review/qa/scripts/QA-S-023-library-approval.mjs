// QA-S-023: library approval (review D-27): with libraryApproval on, owner, admin and library editor approve or return
// another person's submitted company preset (approve publishes it); the member gets 403; approving one's own submission 403 four_eyes
// (returning one's own is the submitter's withdrawal, per returnPreset in openapi.yaml).
import * as qa from "./lib/qa.mjs";
import { join, personOf, teamOrg } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-023");
const { org, owner } = await teamOrg("a23");
const roles = { owner, admin: await personOf("admin23"), libed: await personOf("libed23"), member: await personOf("member23") };
await join(owner, org.id, roles.admin, "admin");
await join(owner, org.id, roles.libed, "library_editor");
await join(owner, org.id, roles.member, "member");
const on = await qa.must(owner, "PATCH", `/orgs/${org.id}`, { settings: { libraryApproval: true } });
t.ok(on.settings?.libraryApproval === true, "libraryApproval is on");
const sysDict = (await qa.must(owner, "GET", `/orgs/${org.id}/project-defaults`)).dictionaryVersionIds?.[0]
  ?? qa.sql(`SELECT v.id FROM preset_versions v JOIN presets p ON p.id = v.preset_id WHERE p.kind = 'dictionary' AND p.org_id IS NULL ORDER BY v.created_at LIMIT 1`);
let n = 0;
/** A company dictionary with a draft submitted by `who`. */
async function submission(who, name) {
  const p = await qa.must(who, "POST", `/orgs/${org.id}/presets`, { kind: "dictionary", name: `QA-S-023 ${name} ${++n} ${qa.RUN}`, start: { mode: "copy", fromVersionId: sysDict } });
  const pub = await qa.call(who, "POST", `/presets/${p.id}/publish`, { changeNote: "QA" });
  if (n === 1) t.ok(pub.status === 409 && pub.body?.code === "library_approval_required", "publishing directly → 409 library_approval_required", `${pub.status} ${pub.body?.code}`);
  await qa.must(who, "POST", `/presets/${p.id}/submit`, { changeNote: `QA-S-023 by ${name}` });
  return p;
}
const versions = (id) => qa.sql(`SELECT count(*) FROM preset_versions WHERE preset_id = ${qa.quote(id)} AND published_at IS NOT NULL`);
const matrix = [];
const other = { owner: "libed", admin: "libed", libed: "admin", member: "libed" };
for (const [role, who] of Object.entries(roles)) {
  const lib = role !== "member";
  for (const action of ["approve", "return"]) {
    // another person's submission
    const theirs = await submission(roles[other[role]], other[role]);
    const before = versions(theirs.id);
    const r = await qa.call(who, "POST", `/presets/${theirs.id}/${action}`, action === "return" ? { comment: "QA: please change" } : undefined);
    matrix.push({ role, action, of: other[role], status: r.status, code: r.body?.code, required: r.body?.details?.required });
    if (lib) {
      const published = versions(theirs.id) !== before;
      t.ok(r.status === 200 && (action === "approve" ? published : !published), `${role} ${action}s ${other[role]}'s submission → 200${action === "approve" ? ", published" : ", back to a draft"}`, `${r.status} ${r.body?.code ?? ""} published ${before}→${versions(theirs.id)}`);
    } else {
      t.ok(r.status === 403 && !!r.body?.details?.required, `member ${action} → 403 with required`, `${r.status} ${r.body?.code} ${r.body?.details?.required ?? ""}`);
    }
    // their own
    if (lib) {
      const own = await submission(who, role);
      const o = await qa.call(who, "POST", `/presets/${own.id}/${action}`, action === "return" ? { comment: "QA" } : undefined);
      matrix.push({ role, action, of: "own", status: o.status, code: o.body?.code });
      if (action === "approve") t.ok(o.status === 403 && o.body?.code === "four_eyes", `${role} approves their own submission → 403 four_eyes`, `${o.status} ${o.body?.code}`);
      // returnPreset (openapi.yaml): "the submitter withdraws it" — sending one's own back is the withdrawal, not a four-eyes case
      else t.ok(o.status === 200 && qa.sql(`SELECT count(*) FROM preset_versions WHERE preset_id = ${qa.quote(own.id)} AND submitted_at IS NOT NULL`) === "0", `${role} withdraws their own submission (return) → 200, a draft again`, `${o.status} ${o.body?.code ?? ""}`);
    }
  }
}
// the member cannot submit at all
const memberCreate = await qa.call(roles.member, "POST", `/orgs/${org.id}/presets`, { kind: "dictionary", name: "QA member", start: { mode: "copy", fromVersionId: sysDict } });
t.ok(memberCreate.status === 403, "the member cannot create (so never submit) a company preset", `${memberCreate.status} ${memberCreate.body?.code}`);
await qa.evidence("QA-S-023-library-approval", matrix);
process.exit(t.done() === "pass" ? 0 : 1);
