// QA-S-186 · Rate limits and request size: public share reads (one token 300+ times, 300 unknown tokens), support
// messages until refused, a 20 MB JSON body. Each refusal must be 429 rate_limited with Retry-After, or 413 too_large.
import * as qa from "./lib/qa.mjs";
import { robFixture, finish } from "./QA-S-ROB-lib.mjs";

const t = qa.checks("QA-S-186");
const startedAt = new Date().toISOString();
const f = await robFixture({ reuse: true });
const ev = {};

const share = await qa.must(f.lead, "POST", `/boqs/${f.boq.id}/share-links`, { mode: "pinned", revisionId: f.boq.currentRevision.id, label: `QA-S-186 ${qa.RUN}` });
const token = share.token ?? new URL(share.url).pathname.split("/").pop();
t.ok(!!token, "a share link was made", share.url);

// The limiter counts per clock minute: start a little after a minute's start so each burst stays inside one.
const nextMinute = async (margin = 2000) => { const ms = 60_000 - (Date.now() % 60_000) + margin; await qa.sleep(ms); };
const burst = async (routes, parallel = 4) => { // 4 at a time: more in parallel stalls the API (ROB-2, QA-S-186-public-share-concurrency.mjs)
  const out = [];
  for (let i = 0; i < routes.length; i += parallel) out.push(...await Promise.all(routes.slice(i, i + parallel).map((r) => qa.call(null, "GET", r))));
  return out;
};
const tally = (rs) => rs.reduce((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {});

// 1a. one token, 320 times in one minute
await nextMinute();
let t0 = Date.now();
const same = await burst(Array.from({ length: 320 }, () => `/public/shares/${token}`));
ev.oneToken = { tally: tally(same), ms: Date.now() - t0 };
const refusedSame = same.filter((r) => r.status === 429);
t.ok(same.filter((r) => r.status === 200).length === 300, "one token: 300 reads in a minute answer 200", ev.oneToken);
t.ok(refusedSame.length === 20 && refusedSame.every((r) => r.body?.code === "rate_limited"), "one token: reads past 300 answer 429 rate_limited", refusedSame[0]?.body);
t.ok(refusedSame.every((r) => Number(r.headers.get("retry-after")) >= 1 && Number(r.headers.get("retry-after")) <= 60), "one token: the 429 carries Retry-After (1–60 s)", refusedSame[0]?.headers.get("retry-after"));
t.ok(!same.some((r) => r.status >= 500), "one token: no 5xx");

// 1b. 300 different unknown tokens in a minute
await nextMinute();
t0 = Date.now();
const unknown = await burst(Array.from({ length: 300 }, (_, i) => `/public/shares/qa186unknown${qa.RUN}${i}`));
ev.unknownTokens = { tally: tally(unknown), ms: Date.now() - t0 };
const refusedUnknown = unknown.filter((r) => r.status === 429);
t.ok(unknown.filter((r) => r.status === 404).length === 50, "unknown tokens: the first 50 different tokens answer 404", ev.unknownTokens);
t.ok(refusedUnknown.length === 250 && refusedUnknown.every((r) => r.body?.code === "rate_limited" && Number(r.headers.get("retry-after")) >= 1), "unknown tokens: the rest answer 429 rate_limited with Retry-After", refusedUnknown[0]?.body);
t.ok(!unknown.some((r) => r.status >= 500), "unknown tokens: no 5xx");
// The real link is refused too in this minute (the address used its tokens), and answers again in the next.
const during = await qa.call(null, "GET", `/public/shares/${token}`);
await nextMinute();
const after = await qa.call(null, "GET", `/public/shares/${token}`);
ev.realLinkDuring = during.status; ev.realLinkAfter = after.status;
t.ok(after.status === 200, "the real link answers again in the next minute", { during: during.status, after: after.status });

// Which address does the limiter see through the app (the pilot's path)? One bucket for every visitor would let one
// visitor lock everybody out; recorded, compared with the direct path.
const viaApp = await burst(Array.from({ length: 60 }, (_, i) => `${qa.APP}/api/v1/public/shares/qa186app${qa.RUN}${i}`));
ev.viaApp = tally(viaApp);
t.ok(viaApp.some((r) => r.status === 429), "through the app's proxy the limit also applies", ev.viaApp);

// 2. support messages until refused (5 an hour per person)
const supporter = await qa.person("qa-rob-support", "Rob Support");
const sent = [];
for (let i = 0; i < 8; i++) sent.push(await qa.call(supporter, "POST", "/support/messages", { subject: `QA-S-186 ${i}`, body: "Rate limit check." }));
ev.support = sent.map((r) => r.status);
const firstRefused = sent.findIndex((r) => r.status === 429);
t.ok(firstRefused === 5, "support: five messages an hour are accepted, the sixth is refused", ev.support);
t.ok(sent.slice(5).every((r) => r.status === 429 && r.body?.code === "rate_limited" && Number(r.headers.get("retry-after")) > 0), "support: 429 rate_limited with Retry-After", { body: sent[5]?.body, retryAfter: sent[5]?.headers.get("retry-after") });
const stored = qa.sql(`SELECT count(*) FROM support_messages WHERE user_id = ${qa.quote(supporter.id)}`);
t.ok(stored === "5", "support: exactly five messages are stored", stored);

// 3. request size
const big = JSON.stringify({ name: "x".repeat(20 * 1024 * 1024) });
const sizes = {};
for (const [name, who, method, route] of [
  ["PATCH /me (20 MB)", f.lead, "PATCH", "/me"],
  ["POST /auth/sign-in anonymous (20 MB)", null, "POST", "/auth/sign-in"],
  ["POST /boqs/{id}/overrides/batch (20 MB)", f.lead, "POST", `/boqs/${f.boq.id}/overrides/batch`],
  ["PATCH /me through the app's proxy (20 MB)", f.lead, "PATCH", `${qa.APP}/api/v1/me`],
]) {
  let r;
  try { r = await qa.call(who, method, route, big, { headers: { "Content-Type": "application/json" } }); } catch (e) { r = { status: `network: ${e.cause?.code ?? e.message}`, body: null }; }
  sizes[name] = { status: r.status, code: r.body?.code ?? (typeof r.body === "string" ? r.body.slice(0, 80) : null) };
  const direct = !route.startsWith("http");
  if (direct && !route.includes("/overrides/batch")) t.ok(r.status === 413 && r.body?.code === "too_large", `${name}: 413 too_large`, sizes[name]);
  else if (direct) t.ok(r.status === 413 || r.status === 400, `${name}: refused (this route takes larger bodies: 413 or a validation 400), never a 5xx`, sizes[name]);
  else t.ok(typeof r.status !== "number" || r.status < 500, `${name}: refused without a 5xx`, sizes[name]);
}
ev.sizes = sizes;
const me = await qa.must(f.lead, "GET", "/me");
t.ok((me.name ?? me.user?.name ?? "").length < 200, "the name was not changed by the refused body");
// Just under the cap still works (a neighbour): 200 kB of JSON whitespace around a valid patch.
const pad = await qa.call(f.lead, "PATCH", "/me", `{"name":"Rob Lead"${" ".repeat(200_000)}}`, { headers: { "Content-Type": "application/json" } });
t.ok(pad.status === 200, "a 200 kB body is accepted", pad.status);

const log = qa.containerLog("api", startedAt);
const errors = log.split("\n").filter((l) => / ERROR /.test(l)).map((l) => l.slice(0, 220));
ev.apiErrors = errors.slice(0, 10);
t.ok(errors.length === 0, "the API logged no ERROR during the checks", errors.slice(0, 3));
await qa.evidence("QA-S-186-limits", ev);
finish(t);
