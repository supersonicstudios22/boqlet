/**
 * The message namespaces of the modules in this build (P36): each module brings its own catalogues
 * (`messages/<locale>/<namespace>.json`), loaded with the core's (`src/i18n/request.ts`). With `src/modules.ts`, the
 * only core-side file that names a module; removing a module removes its line here.
 */
export const MODULE_NAMESPACES: readonly string[] = process.env.MODULE_PRICING === "1" ? ["pricing"] : [];
