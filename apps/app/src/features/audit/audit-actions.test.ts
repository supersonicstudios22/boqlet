import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import projects from "../../../messages/en/projects.json";
import { AUDIT_ACTIONS } from "./audit-view";

/**
 * TF-127 / TF-145 (BR-51, F15-AC1): every audit action Java writes has a label, and the "What" filter
 * offers the actions Java writes (not names it never uses, so a filter finds the events).
 */
// The core's code only (P36): a module's audit actions are its own (`CoreModule.auditActions`).
const java = path.resolve(__dirname, "../../../../../services/api/src/main/java/com/boqlet/api");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const f = path.join(dir, n);
    return statSync(f).isDirectory() ? files(f) : n.endsWith(".java") ? [f] : [];
  });
const PREFIX = /^"(access|admin|auth|billing|job|org|member|plan|platform|session|project|model|model_version|boq|revision|version|run|decision|line|manual_line|edits|export|preset|share_link|team|user)\.[a-z_]+"$/;
/** Literals with an audit-like shape that are not audit actions: realtime events, notification kinds, a state. The
 * prefixes cover every family the API audits (BUG-146: `job.cancelled` and `access.denied` were outside them). */
const NOT_ACTIONS = new Set(["boq.presence", "boq.new_version_available", "run.needs_input", "revision.review_requested", "session.revoked", "org.deleting", "export.xlsx", "boq.xlsx", "decision.replaced", "job.failed", "job.succeeded", "plan.ending", "plan.ended", "plan.projects_locked", "model.ifc"]);

function javaActions(): string[] {
  const out = new Set<string>();
  for (const f of files(java)) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/"[a-z_]+\.[a-z_]+"/g)) if (PREFIX.test(m[0])) out.add(m[0].slice(1, -1));
    // Share links write "share_link." + their action.
    if (text.includes('"share_link." + action')) for (const m of text.matchAll(/record\([^)]*"(created|updated|revoked)"\)/g)) out.add(`share_link.${m[1]}`);
  }
  return [...out].filter((a) => !NOT_ACTIONS.has(a)).sort();
}
const labels = projects.activity.actions as Record<string, string>;

describe("audit actions", () => {
  const written = javaActions();
  it("reads what Java writes", () => {
    expect(written).toEqual(expect.arrayContaining(["run.completed", "revision.inputs_updated", "model_version.ready", "share_link.created"]));
  });
  it("each has a label", () => {
    expect(written.filter((a) => !labels[a.replaceAll(".", "_")])).toEqual([]);
  });
  it("the filter offers only actions Java writes", () => {
    expect(AUDIT_ACTIONS.filter((a) => !written.includes(a))).toEqual([]);
  });
  it("two-step sign-in changes and what the system expires (BUG-013, BUG-083) are named and can be filtered, in every locale", () => {
    const actions = ["user.mfa_enabled", "user.mfa_recovery_codes_regenerated", "user.mfa_disabled", "member.invitation_expired", "session.expired"] as const;
    expect(written).toEqual(expect.arrayContaining([...actions]));
    expect(actions.filter((a) => !(AUDIT_ACTIONS as readonly string[]).includes(a))).toEqual([]);
    const messages = path.resolve(__dirname, "../../../messages");
    // The pseudo-locale is generated from English; the site-only languages (it, es, fr) have no app catalogue.
    for (const locale of readdirSync(messages).filter((l) => l !== "en-XA" && existsSync(path.join(messages, l, "projects.json")))) {
      const named = (JSON.parse(readFileSync(path.join(messages, locale, "projects.json"), "utf8")) as typeof projects).activity.actions as Record<string, string>;
      expect(actions.filter((a) => !named[a.replaceAll(".", "_")]), locale).toEqual([]);
    }
  });
});

describe("TF-145: element families have labels (the sheet's Family filter)", () => {
  it("every family of the engine type", async () => {
    const { readFileSync: read } = await import("node:fs");
    const boqs = (await import("../../../messages/en/boqs.json")).default as { sheet: { families: Record<string, string> } };
    const src = read(path.resolve(__dirname, "../../../../../packages/types/src/families.ts"), "utf8");
    const families = [...src.slice(src.indexOf("export type ElementFamily"), src.indexOf(";", src.indexOf("export type ElementFamily"))).matchAll(/"([a-z]+)"/g)].map((m) => m[1]!);
    expect(families.length).toBeGreaterThan(5);
    expect(families.filter((f) => !boqs.sheet.families[f])).toEqual([]);
  });
});
