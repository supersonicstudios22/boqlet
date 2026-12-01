/**
 * The only file that imports modules (P36, docs/architecture/modules.md; a lint rule forbids
 * `@/modules/*` anywhere else). A module registers its extensions here, at startup, only when its
 * build flag is set; without it the app is the core alone and every core test passes.
 *
 * The pricing module (`src/modules/pricing`: rate list D-60, pricebooks and the estimate F20) is
 * registered behind `MODULE_PRICING=1`; its messages are named in `src/module-namespaces.ts`.
 * Removing it: delete `src/modules/pricing` and `messages/<locale>/pricing.json`, and its lines here
 * and in `src/module-namespaces.ts`.
 */
import { registerPricing } from "@/modules/pricing/register";

/** Module ids registered in this build. */
export const MODULES: readonly string[] = process.env.MODULE_PRICING === "1" ? ["pricing"] : [];

if (MODULES.includes("pricing")) registerPricing();
