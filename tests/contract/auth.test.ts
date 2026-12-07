import { describe, expect, it } from "vitest";
import { API_URL } from "../support/env";
import { operationsByTag, samplePath, spec } from "../support/contract";
import { appOrigin } from "../support/sign-in.mjs";

/**
 * One contract group per tag of `openapi.yaml`: every secured operation refuses a request
 * without credentials with `401 unauthenticated` and the contract's error body, and public
 * operations (`security: []`) never ask for credentials (conventions.md "Authentication").
 * The requests come from the app's origin, as a browser's do: without it an unsafe request is
 * refused first (403 invalid_origin, checked below).
 */
const s = await spec();
const byTag = operationsByTag(s);

for (const [tag, ops] of [...byTag].sort(([a], [b]) => a.localeCompare(b))) {
  describe(`tag ${tag}`, () => {
    for (const op of ops) {
      const path = samplePath(op);
      if (op.secured) {
        it(`${op.operationId}: ${op.method} ${op.path} needs credentials`, async () => {
          const res = await fetch(API_URL + path, {
            method: op.method,
            headers: {
              ...(op.method === "GET" || op.method === "DELETE" ? {} : { "Content-Type": "application/json" }),
              Origin: appOrigin(),
            },
            body: op.method === "GET" || op.method === "DELETE" ? undefined : "{}",
          });
          expect(res.status).toBe(401);
          const body = (await res.json()) as { code: string; message: string };
          expect(body.code).toBe("unauthenticated");
          expect(typeof body.message).toBe("string");
        });
      } else {
        it(`${op.operationId}: ${op.method} ${op.path} is public`, async () => {
          const res = await fetch(API_URL + path, { method: op.method, redirect: "manual" });
          expect(res.status).not.toBe(401);
        });
      }
    }
  });
}

// Native sign-in (P50) is the only sign-in (D209): the harness and the local stack both run it.
describe("native sign-in (P50)", () => {
  it("a wrong password answers 401 unauthenticated", async () => {
    const res = await fetch(API_URL + "/auth/sign-in", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: appOrigin() },
      body: JSON.stringify({ email: "nobody@example.com", password: "a long enough password", deviceLabel: "Contract suite" }),
    });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe("unauthenticated");
  });

  // Gap G-014: the required device label is a body check (400), not a 500 from inside the sign-in.
  it("a sign-in without a device label, or with a blank one, answers 400 invalid_body", async () => {
    for (const deviceLabel of [undefined, "", "   "]) {
      const res = await fetch(API_URL + "/auth/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: appOrigin() },
        body: JSON.stringify({ email: "nobody@example.com", password: "a long enough password", deviceLabel, takeover: true }),
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { code: string }).code).toBe("invalid_body");
    }
  });

  // QA BUG-117: the app's "is anyone signed in?" is an answer, not a 401 the browser logs as a failed request.
  it("GET /auth/session answers 200 signedIn false without a session, or with a cookie that is none", async () => {
    for (const headers of [{}, { Cookie: `boqlet_session=${"x".repeat(43)}` }] as Record<string, string>[]) {
      const res = await fetch(API_URL + "/auth/session", { headers });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ signedIn: false });
    }
    // It gives no access: the session's own route still refuses.
    expect((await fetch(API_URL + "/sessions/current")).status).toBe(401);
  });

  // QA BUG-132: the invitation page's question is an answer either way; a token that is no invitation says no more
  // than the 404 of the preview route does.
  it("GET /invitations/{token}/state answers 200 found false for a token that is no invitation", async () => {
    for (const token of ["not-a-token", "A".repeat(43)]) {
      const res = await fetch(`${API_URL}/invitations/${token}/state`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ found: false });
      expect((await fetch(`${API_URL}/invitations/${token}`)).status).toBe(404);
    }
  });

  it("an unsafe request from another origin answers 403 invalid_origin", async () => {
    const res = await fetch(API_URL + "/orgs", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://elsewhere.example" }, body: "{}" });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("invalid_origin");
  });

  it("a bearer token is no credential: a request with only one answers 401 unauthenticated", async () => {
    const res = await fetch(API_URL + "/me", { headers: { Authorization: "Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJvbGl2aWEifQ." } });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe("unauthenticated");
  });
});

it("covers every tag the contract declares", () => {
  const declared = ((s.doc.tags as { name: string }[] | undefined) ?? []).map((t) => t.name);
  for (const tag of declared) expect(byTag.has(tag), `no operation for tag ${tag}`).toBe(true);
});
