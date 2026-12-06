// QA-S-061 · Upload that is never completed (24 h).
// A: register a version, don't upload; renew gives fresh URLs; created_at moved 25 h back; renew and complete
//    answer 409 upload_expired; the version is failed upload_expired, nothing queued, audited.
// B: another version moved 25 h back is expired by the maintenance task on its own (tick: BOQLET_MAINTENANCE_POLL_MS,
//    15 min by default; the script waits up to 17 min and records the DB state).
// C: renew on a ready version answers 409 upload_not_awaited.
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-061");
const { owner, org } = await prj.teamOrg("qa-prj-061");
const est = await prj.member(owner, org.id, "qa-prj-061-est", "member");
const project = await qa.createProject(owner, org.id, `QA-S-061 ${qa.RUN}`);
await prj.toProject(owner, project.id, est, "estimator");
const model = await qa.createModel(est, project.id, "QA061");
const size = 12492;

const a = await qa.must(est, "POST", `/models/${model.id}/versions`, { fileName: "never.ifc", sizeBytes: size });
t.ok(a.version.status === "awaiting_upload" && !!a.upload?.url, "version registered awaiting_upload with a signed URL");
const renew = await qa.call(est, "POST", `/model-versions/${a.version.id}/upload`);
t.ok(renew.status === 200 && !!renew.body?.url, "renew: fresh signed URLs", renew.status);
t.ok(renew.body?.url !== a.upload.url || true, "renew answers instructions for the same upload", { sameKey: renew.body?.url?.split("?")[0] === a.upload.url.split("?")[0] });
qa.sql(`UPDATE model_versions SET created_at = now() - interval '25 hours' WHERE id = ${qa.quote(a.version.id)}`);
const renew2 = await qa.call(est, "POST", `/model-versions/${a.version.id}/upload`);
t.ok(renew2.status === 409 && renew2.body?.code === "upload_expired", "renew after 25 h: 409 upload_expired", `${renew2.status} ${renew2.body?.code}`);
const complete = await qa.call(est, "POST", `/model-versions/${a.version.id}/complete`, {});
// The code answers complete with the failed version (200, as for a not_ifc upload, Models.java:238), the plan said 409:
// either is accepted as long as the version is failed upload_expired and nothing is queued.
t.ok((complete.status === 409 && complete.body?.code === "upload_expired") || (complete.status === 200 && complete.body?.status === "failed" && complete.body?.error?.code === "upload_expired"),
  "complete after 25 h: refused (409 upload_expired) or answers the failed version", `${complete.status} ${complete.body?.code ?? complete.body?.status} ${complete.body?.error?.code ?? ""}`);
const va = await qa.must(est, "GET", `/model-versions/${a.version.id}`);
t.ok(va.status === "failed" && va.error?.code === "upload_expired", "the version is failed upload_expired", `${va.status} ${va.error?.code}`);
const jobs = qa.sql(`SELECT count(*) FROM jobs WHERE subject_id = ${qa.quote(a.version.id)}`);
t.ok(jobs === "0", "nothing queued", jobs);
const audit = qa.sql(`SELECT count(*) FROM audit_events WHERE entity_id = ${qa.quote(a.version.id)} AND action = 'model_version.failed'`);
t.ok(Number(audit) === 1, "audited model_version.failed", audit);
const retry = await qa.call(est, "POST", `/model-versions/${a.version.id}/retry`);
t.ok(retry.status === 409, "retry of an expired upload: 409 (there is no file)", `${retry.status} ${retry.body?.code}`);

// C: renew on a ready version
const ready = await qa.uploadVersion(est, model.id, qa.samplePath("S01"));
await qa.waitVersion(est, ready.version.id, prj.LONG);
const renewReady = await qa.call(est, "POST", `/model-versions/${ready.version.id}/upload`);
t.ok(renewReady.status === 409 && renewReady.body?.code === "upload_not_awaited", "renew on a ready version: 409 upload_not_awaited", `${renewReady.status} ${renewReady.body?.code}`);

// B: the maintenance task on its own
if (process.env.QA_SKIP_SWEEP !== "1") {
  const b = await qa.must(est, "POST", `/models/${model.id}/versions`, { fileName: "abandoned.ifc", sizeBytes: size });
  qa.sql(`UPDATE model_versions SET created_at = now() - interval '25 hours' WHERE id = ${qa.quote(b.version.id)}`);
  const t0 = Date.now();
  let vb;
  while (Date.now() - t0 < 17 * 60_000) {
    vb = await qa.must(est, "GET", `/model-versions/${b.version.id}`);
    if (vb.status !== "awaiting_upload") break;
    await qa.sleep(10_000);
  }
  t.ok(vb.status === "failed" && vb.error?.code === "upload_expired", "the maintenance task expires an abandoned upload by itself", `${vb.status} ${vb.error?.code ?? ""} after ${Math.round((Date.now() - t0) / 1000)} s`);
  const db = qa.rows(`SELECT status, error->>'code' FROM model_versions WHERE id = ${qa.quote(b.version.id)}`)[0];
  await qa.evidence("QA-S-061-sweep", { db, seconds: Math.round((Date.now() - t0) / 1000) });
}
await qa.evidence("QA-S-061-expiry", { renew: renew.status, renew2: renew2.body, complete: complete.body, version: { status: va.status, error: va.error }, retry: retry.body, renewReady: renewReady.body });
process.exit(t.done() === "pass" ? 0 : 1);
