// QA-S-188 (part) · The API's ERROR pair "Access Denied" + "Unable to handle the Spring Security Exception because the
// response is already committed" (45 pairs in the day's log): an event is sent to an event stream whose reader has
// gone (a page that navigated away, a closed tab). Opens GET /events, drops the connection, then makes an event for
// that person (a new model in their project), ROUNDS times; counts the ERROR lines the API logs.
import * as qa from "./lib/qa.mjs";
import { robFixture, finish } from "./QA-S-ROB-lib.mjs";

const t = qa.checks("QA-S-188-stream");
const f = await robFixture({ reuse: true });
const since = new Date().toISOString();
const ROUNDS = Number(process.env.QA_ROUNDS ?? 5);
for (let i = 0; i < ROUNDS; i++) {
  const ctl = new AbortController();
  const res = await fetch(`${process.env.QA_DIRECT === "1" ? qa.API : qa.APP + "/api/v1"}/events`, { headers: { Cookie: f.lead.cookie, Origin: qa.APP, Accept: "text/event-stream" }, signal: ctl.signal });
  const reader = res.body.getReader();
  await reader.read().catch(() => {});
  ctl.abort(); // the reader goes away
  await qa.sleep(300);
  await qa.createModel(f.lead, f.project.id, `Stream dropped ${i} ${qa.RUN}`); // an event for that person
  await qa.sleep(1500);
}
const log = qa.containerLog("api", since).split("\n");
const ev = { rounds: ROUNDS, errorLines: log.filter((l) => / ERROR /.test(l)).length, accessDenied: log.filter((l) => /AuthorizationDeniedException: Access Denied/.test(l)).length, committed: log.filter((l) => /already committed/.test(l)).length, asyncContext: log.filter((l) => /AsyncContext after an error/.test(l)).length, sample: log.filter((l) => / ERROR |Exception in thread/.test(l)).slice(0, 3).map((l) => l.slice(0, 300)) };
t.ok(ev.errorLines === 0 && ev.asyncContext === 0, "an event for a person whose stream's reader has gone logs no ERROR", ev);
await qa.evidence("QA-S-188-stream-dropped", ev);
finish(t);
