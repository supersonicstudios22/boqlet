#!/usr/bin/env node
// Removes the optional modules from this checkout, as docs/architecture/modules.md's removal checklist says (P36,
// review D-60..D-63, G-037), so CI can build and test the core without them ("Core without the pricing module" in
// .github/workflows/ci.yml). It deletes the module's files and rewrites the few core lines that name it; it changes
// the working tree only, so run it in a throwaway checkout (CI) and restore with `git checkout -- . && git clean -fd`.
// Usage: node scripts/remove-modules.mjs        (from the repository root)
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = (p) => path.join(root, p);

const removed = [
  "apps/app/src/modules/pricing",
  "apps/app/messages/en/pricing.json",
  "apps/app/messages/sr/pricing.json",
  "services/api/src/main/java/com/boqlet/pricing",
  "services/api/src/test/java/com/boqlet/pricing",
  "services/api/src/main/resources/db/migration-pricing",
  "packages/pricing-api",
  "tests/modules",
];

/**
 * Generated, git-ignored paths: absent in a fresh checkout (CI), present in a working one. Removed when there, never
 * required. `en-XA` is regenerated from `messages/en` by `apps/app/scripts/pseudo-locale.mjs` before typecheck, dev and
 * build, so once `en/pricing.json` is gone no pricing namespace comes back; deleting a stale copy keeps it from leaking.
 */
const generated = ["apps/app/messages/en-XA/pricing.json"];

/** `[file, what is there, what the core alone has]`: each must match exactly once, so a change to these lines fails here. */
const rewrites = [
  ["apps/app/src/modules.ts", 'import { registerPricing } from "@/modules/pricing/register";\n', ""],
  ["apps/app/src/modules.ts", 'process.env.MODULE_PRICING === "1" ? ["pricing"] : []', "[]"],
  ["apps/app/src/modules.ts", 'if (MODULES.includes("pricing")) registerPricing();\n', ""],
  ["apps/app/src/module-namespaces.ts", 'process.env.MODULE_PRICING === "1" ? ["pricing"] : []', "[]"],
  ["apps/app/next.config.ts", 'MODULE_PRICING === "1" ? ["vendor"] : []', "[]"],
  ["apps/app/next.config.ts", ', "@ifc-boq/pricing-api"]', "]"],
  ["services/api/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports", "com.boqlet.pricing.PricingConfiguration\n", ""],
];

for (const p of removed) {
  if (!existsSync(at(p))) throw new Error(`remove-modules: ${p} is missing; update this script and modules.md's checklist`);
  rmSync(at(p), { recursive: true, force: true });
  console.log(`removed ${p}`);
}
for (const p of generated.filter((g) => existsSync(at(g)))) {
  rmSync(at(p), { recursive: true, force: true });
  console.log(`removed ${p} (generated)`);
}
for (const [file, from, to] of rewrites) {
  const text = readFileSync(at(file), "utf8").replaceAll("\r\n", "\n");
  const count = text.split(from).length - 1;
  if (count !== 1) throw new Error(`remove-modules: ${file} has ${count} copies of ${JSON.stringify(from)}, not 1`);
  writeFileSync(at(file), text.replace(from, to));
  console.log(`rewrote ${file}`);
}
