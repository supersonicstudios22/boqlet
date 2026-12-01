import { expect } from "vitest";
import type { Schemas } from "@ifc-boq/api";
import { API_URL, authentication, client } from "../support/env";
import { duplexBytes, uploadVersion, waitForVersion } from "../support/models";
import { user, type TestUser } from "../support/users";

/**
 * Helpers of the pricing module's suite (`node run.mjs modules`; WP-D15). The module's routes are not in the core's
 * contract (`openapi.yaml`), so they are called with plain `fetch` and the person's credentials; the shapes are those
 * of `packages/pricing-api/openapi-pricing.yaml`. The suite needs a backend with the module on for the platform
 * (`BOQLET_MODULES_PRICING_ENABLED=true`); per org it switches the plan entitlement `pricingModule` itself.
 */

export const SYSTEM = "acme-cost-codes";
export const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export interface Answer<T> {
  status: number;
  body: T;
}

/** A pricing route as `u`: `pricing(u, "GET", "/pricing/orgs/…")`. */
export async function pricing<T = unknown>(u: TestUser, method: string, route: string, body?: unknown): Promise<Answer<T>> {
  const headers: Record<string, string> = { ...(await authentication(u.token)), Accept: "application/json" };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${API_URL}${route}`, { method, headers, body: payload });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : undefined) as T };
}

/** The module on or off for one org: Pat (platform admin) sets the entitlement override, keeping the others. */
export async function setPricing(orgId: string, on: boolean) {
  const pat = await user("pat");
  const api = client(pat.token);
  const current = (await api.GET("/admin/orgs/{orgId}", { params: { path: { orgId } } })).data!.overrides ?? {};
  const res = await api.PUT("/admin/orgs/{orgId}/entitlement-overrides", {
    params: { path: { orgId } },
    body: { overrides: { ...(current as Record<string, number | boolean>), pricingModule: on }, reason: "Pricing module suite" },
  });
  expect(res.response.status, JSON.stringify(res.error)).toBe(200);
}

export interface PricedBoq {
  orgId: string;
  projectId: string;
  boq: Schemas["Boq"];
  run: Schemas["Run"];
  lines: Schemas["RunLine"][];
}

export async function waitForJob(u: TestUser, jobId: string, timeoutMs = 180_000): Promise<Schemas["Job"]> {
  const api = client(u.token);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { data } = await api.GET("/jobs/{jobId}", { params: { path: { jobId } } });
    if (data && data.status !== "queued" && data.status !== "running") return data;
    if (Date.now() > deadline) throw new Error(`job ${jobId} did not finish`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** Runs the working version again and waits for it; the new run's lines. */
export async function rerun(u: TestUser, revisionId: string): Promise<{ run: Schemas["Run"]; lines: Schemas["RunLine"][] }> {
  const api = client(u.token);
  const { data: started, response } = await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId } } });
  expect(response.status).toBe(202);
  expect((await waitForJob(u, started!.job.id)).status).toBe("succeeded");
  const run = (await api.GET("/runs/{runId}", { params: { path: { runId: started!.run.id } } })).data!;
  const lines = (await api.GET("/runs/{runId}/lines", { params: { path: { runId: run.id }, query: { limit: 1000 } } })).data!.items;
  return { run, lines };
}

/** An org (owner `u`), a project, the Duplex model and a BoQ classified by ACME cost codes, run once. */
export async function duplexBoq(u: TestUser, name: string, orgId?: string): Promise<PricedBoq> {
  const api = client(u.token);
  if (!orgId) {
    const { data: org } = await api.POST("/orgs", { body: { name: `${name} Firm`, slug: slug("pricing") } });
    orgId = org!.id;
  }
  const { data: project, response } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId } }, body: { name } });
  expect(response.status, "project").toBe(201);
  const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId: project!.id } }, body: { name: "Architecture", discipline: "architecture" } });
  const version = await uploadVersion(u, model!.id, await duplexBytes(), "Ifc2x3_Duplex_Architecture.ifc");
  expect((await waitForVersion(u, version.id)).status).toBe("ready");
  const { data: presets } = await api.GET("/orgs/{orgId}/presets", { params: { path: { orgId }, query: { kind: "classification" } } });
  const codes = presets!.find((p) => p.slug === SYSTEM)!.latestPublishedVersion!.id;
  const { data: boq } = await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project!.id } }, body: { name: "Estimate", inputs: { classificationVersionIds: [codes] } } });
  const { run, lines } = await rerun(u, boq!.currentRevision.id);
  return { orgId, projectId: project!.id, boq: boq!, run, lines };
}

/** The module's estimate shapes the suite reads (openapi-pricing.yaml `Estimate`). */
export interface EstimateLine {
  lineKey: string;
  positionNo: string;
  itemCode?: string;
  unit: string;
  quantity: number | null;
  rate: string | null;
  amount: string | null;
  source?: { kind: string; pricebookItemId?: string; remembered?: boolean };
  otherCurrency?: boolean;
  unitMismatch?: boolean;
}
export interface Estimate {
  boqId: string;
  revisionId: string | null;
  runId: string | null;
  currency: string;
  canEdit: boolean;
  lines: EstimateLine[];
  sections: { path: string; net: string; unpricedLines: number; depth: number }[];
  totals: { net: string; tax: string | null; gross: string | null; unpricedLines: number };
  versions?: { revisionId: string; label: string }[];
}

/** rate × quantity, half-up to 2 decimals, as the module computes it (in cents, to compare its strings). */
export const cents = (rate: string, quantity: number) => Math.round(Number(rate) * quantity * 100);
export const centsOf = (amount: string) => Math.round(Number(amount) * 100);
