import { describe, expect, it, vi } from "vitest";
import { envelope, eventFor, framesOf, parseDsn, reportServerError, scrub, scrubPath } from "./error-tracking";

const DSN = "https://publickey@o123.ingest.de.sentry.io/4567";
const env = { BOQLET_SENTRY_DSN_APP: DSN, BOQLET_SENTRY_ENVIRONMENT: "pilot", BOQLET_SENTRY_RELEASE: "abc123" };
const request = { path: "/s/q1W2e3R4t5Y6u7I8o9P0a1S2d3F4g5H6?next=%2Fx&token=t", method: "GET" };
const context = { routerKind: "App Router", routePath: "/s/[token]", routeType: "render", renderSource: "server-rendering" };

describe("error tracking (server only)", () => {
  it("reads a Sentry DSN as its envelope endpoint", () => {
    expect(parseDsn(DSN)).toEqual({
      publicKey: "publickey",
      envelopeUrl: "https://o123.ingest.de.sentry.io/api/4567/envelope/",
      dsn: DSN,
    });
    expect(parseDsn("https://k@sentry.example.com/sub/9")?.envelopeUrl).toBe("https://sentry.example.com/sub/api/9/envelope/");
    expect(parseDsn("")).toBeUndefined();
    expect(parseDsn(undefined)).toBeUndefined();
    expect(parseDsn("not a dsn")).toBeUndefined();
    expect(parseDsn("https://o123.ingest.de.sentry.io/4567")).toBeUndefined(); // no key
  });

  it("masks emails, tokens and queries, and keeps ids", () => {
    expect(scrub("No account for ana@example.org")).toBe("No account for [email]");
    expect(scrub("fetch https://files.booqlet.com/a.ifc?X-Amz-Signature=abc failed")).toBe("fetch https://files.booqlet.com/a.ifc?[redacted] failed");
    expect(scrub("Authorization: Bearer abc")).toBe("Authorization: [redacted] [redacted]");
    expect(scrub("password=hunter2")).toBe("password=[redacted]");
    expect(scrub("project 3f1c2a9e-5b6d-4e7f-8a9b-0c1d2e3f4a5b not found")).toBe("project 3f1c2a9e-5b6d-4e7f-8a9b-0c1d2e3f4a5b not found");
    expect(scrubPath("/invite/abc?x=1")).toBe("/invite/***");
    expect(scrubPath("/acme/projects/3f1c2a9e-5b6d-4e7f-8a9b-0c1d2e3f4a5b?tab=models")).toBe("/acme/projects/3f1c2a9e-5b6d-4e7f-8a9b-0c1d2e3f4a5b");
  });

  it("turns a V8 stack into frames, oldest first", () => {
    const frames = framesOf("Error: x\n    at render (/app/.next/server/app/page.js:10:5)\n    at /app/node_modules/react/index.js:1:2");
    expect(frames).toEqual([
      { filename: "/app/node_modules/react/index.js", lineno: 1, colno: 2, in_app: false },
      { function: "render", filename: "/app/.next/server/app/page.js", lineno: 10, colno: 5, in_app: true },
    ]);
  });

  it("builds an event with no headers, cookies, body or query", () => {
    const error = Object.assign(new Error("Failed for ana@example.org"), { digest: "123456" });
    const event = eventFor(error, request, context, env, 1_700_000_000_000);
    expect(event.exception.values[0]?.value).toBe("Failed for [email]");
    expect(event.request).toEqual({ method: "GET", url: "/s/***" });
    expect(event.tags).toMatchObject({ component: "app", routeType: "render", digest: "123456" });
    expect(event.environment).toBe("pilot");
    expect(event.release).toBe("abc123");
    expect(event.transaction).toBe("/s/[token]");
    expect(JSON.stringify(event)).not.toMatch(/cookie|token=t|q1W2e3R4/i);
    const lines = envelope(event, parseDsn(DSN)!, 1_700_000_000_000).split("\n");
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[0]!)).toEqual({ event_id: event.event_id, sent_at: "2023-11-14T22:13:20.000Z", dsn: DSN });
    expect(JSON.parse(lines[1]!)).toMatchObject({ type: "event" });
    expect(JSON.parse(lines[2]!).event_id).toMatch(/^[0-9a-f]{32}$/);
  });

  it("sends nothing without a DSN", async () => {
    const send = vi.fn();
    expect(await reportServerError(new Error("x"), request, context, {}, send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("posts one envelope with the key and a timeout", async () => {
    const send = vi.fn(async () => new Response(null, { status: 200 }));
    expect(await reportServerError(new Error("boom"), request, context, env, send, () => true)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://o123.ingest.de.sentry.io/api/4567/envelope/");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["X-Sentry-Auth"]).toContain("sentry_key=publickey");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(String(init.body)).toContain("\"value\":\"boom\"");
  });

  it("never throws when Sentry fails, and respects the rate limit and sample rate", async () => {
    const failing = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await reportServerError(new Error("x"), request, context, env, failing, () => true)).toBe(false);
    const send = vi.fn(async () => new Response(null, { status: 200 }));
    expect(await reportServerError(new Error("x"), request, context, env, send, () => false)).toBe(false);
    expect(await reportServerError(new Error("x"), request, context, { ...env, BOQLET_SENTRY_SAMPLE_RATE: "0" }, send, () => true)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});
