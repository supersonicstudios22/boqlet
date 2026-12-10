import { createRequire } from "node:module";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { timeFactor } from "../../tests/support/time-factor.mjs";

// On Windows a shell can hand over the cwd with a lower-case drive letter ("c:\..."), and Vitest
// then loads `vitest` twice ("Cannot read properties of undefined (reading 'config')").
const root = __dirname.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
/** The app's own React, wherever npm put it (hoisted to the workspace root or in the app's node_modules). */
const own = (name: string) => path.dirname(createRequire(path.join(root, "package.json")).resolve(`${name}/package.json`));

export default defineConfig({
  root,
  plugins: [react()],
  resolve: {
    alias: [
      { find: "@", replacement: path.join(root, "src") },
      // One React for the app and the packages its tests render (next-intl, use-intl): the app's own.
      { find: /^react$/, replacement: own("react") },
      { find: /^react\/(.*)$/, replacement: path.join(own("react"), "$1") },
      { find: /^react-dom$/, replacement: own("react-dom") },
      { find: /^react-dom\/(.*)$/, replacement: path.join(own("react-dom"), "$1") },
      // Lucide's "node" entry is CommonJS, which loads React past the aliases: its ES module instead (P64, the rail's icons).
      { find: /^lucide-react$/, replacement: path.join(own("lucide-react"), "dist/esm/lucide-react.mjs") },
    ],
  },
  test: {
    // Hoisted to the workspace root: transformed here, so their React imports get the aliases above (React Query: a
    // test that renders with the real query client, review G-057; Base UI's button, for the shared Button's own test:
    // the other tests replace the shared Button, QA BUG-126; Lucide, for the side rail's icons, P64).
    server: { deps: { inline: ["next-intl", "use-intl", "@tanstack/react-virtual", "@tanstack/react-query", "lucide-react", /@base-ui[\/](react[\/](button|internals|utils|merge-props)|utils)[\/]/] } },
    // Base UI's tooltip loads React through a CommonJS shim that the aliases above can't reach (the root has React
    // 18); unit tests render the trigger alone, the browser suite tests the tooltip itself (review C-52).
    setupFiles: ["src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs"],
    environment: "node",
    // Times BOQLET_TEST_TIME_FACTOR on a loaded machine (review B-08, G-046), as the shared and browser suites.
    testTimeout: 30_000 * timeFactor(),
  },
});
