import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SITE_LOCALES } from "@/i18n/config";
import { UNPREFIXED } from "@/lib/site-routing";

/**
 * BUG-145: an org's slug is the first URL segment of its pages (`/{org}/…`), so every top-level route of the app
 * must be a slug the API refuses (`Orgs.RESERVED`); `reset-password`, `sso` and `csp-report` were missing.
 */
const app = path.resolve(__dirname, "../../app");
const orgs = path.resolve(__dirname, "../../../../services/api/src/main/java/com/boqlet/api/org/Orgs.java");

/** The first URL segments the app serves: folders under `app/`, through route groups `(…)`, not dynamic `[…]` or private `_…`. */
function topSegments(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (!statSync(full).isDirectory() || name.startsWith("[") || name.startsWith("_")) return [];
    return name.startsWith("(") ? topSegments(full) : [name];
  });
}

function reserved(): Set<string> {
  const source = readFileSync(orgs, "utf8");
  const block = source.match(/RESERVED = Set\.of\(([\s\S]*?)\);/);
  if (!block) throw new Error("Orgs.RESERVED not found");
  return new Set([...(block[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? ""));
}

describe("BUG-145 reserved org slugs", () => {
  it("every top-level route of the app is a reserved slug", () => {
    const segments = topSegments(app);
    expect(segments).toEqual(expect.arrayContaining(["admin", "sign-in", "reset-password", "sso", "csp-report"]));
    const taken = reserved();
    expect(segments.filter((s) => !taken.has(s))).toEqual([]);
  });

  it("the public site's languages, its rewrite target and the paths it redirects are reserved slugs (proxy.ts)", () => {
    const taken = reserved();
    const site = [...SITE_LOCALES, "site", "checkout", ...[...UNPREFIXED].map((p) => p.slice(1))];
    expect(site.filter((s) => !taken.has(s))).toEqual([]);
  });
});
