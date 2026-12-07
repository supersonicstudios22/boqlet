# QA run: scripts, evidence and how to reproduce

The executable side of `docs/review/QA-PLAN.md` (the scenarios) and `docs/review/QA-REPORT.md` (the results and
bugs). `/fix-qa` reproduces a bug with the script its report section names and confirms the fix with it.

## Layout

| Path | What |
|---|---|
| `scripts/QA-S-xxx-*.mjs` | One script per scenario or group, named by scenario ID. Plain Node (`.mjs`) using Playwright and `fetch`. |
| `scripts/lib/qa.mjs` | Shared helpers: accounts and sessions, orgs and plans (as the platform admin), projects, model uploads, BoQ runs, MailHog, SQL on the local database, signed-in Playwright contexts that collect console errors and failed requests, screenshots, evidence files. |
| `results/<AREA>.md` | Each area agent's raw results and bug notes, merged into `QA-REPORT.md`. |
| `evidence/*.json` | Small JSON evidence (API answers, counts, timings) written by scripts. Committed. |
| `screenshots/` | Screenshots. Git-ignored (regenerate them by running the script). |

## Prerequisites

1. `npm install`, then the samples: `bash docs/review/tools/fetch-samples.sh` and
   `engine/.venv/Scripts/python docs/review/tools/make-edge-cases.py` (`engine/.venv/bin/python` on Linux and macOS).
2. The backend: `npm run local:up` (API :8080, PostgreSQL :55432, MailHog :8025, storage :8333).
3. The app as the pilot runs it, a production build on :3000:

   ```bash
   cd apps/app
   API_PROXY_TARGET=http://localhost:8080 NEXT_DIST_DIR=.next-qa npx next build
   API_PROXY_TARGET=http://localhost:8080 NEXT_DIST_DIR=.next-qa BOQLET_STORAGE_ORIGIN=http://localhost:8333 npx next start --port 3000
   ```

   `BOQLET_STORAGE_ORIGIN` is the local storage's address, as the pilot names its own
   (`ops/pilot/compose.yaml`): a production build without it lets the browser reach `https:` storage only, so
   every request the API redirects to a signed URL on `http://localhost:8333` (the viewer's geometry, on the
   sheet and share pages) is reported as a `connect-src` violation of the Report-Only policy. That report is
   an artifact of the local setup, not of the app (QA BUG-132).

   (`npm run dev:app` also works; console and timing results then differ from the pilot's.)
4. Playwright browsers: `npx playwright install chromium firefox webkit`.

## Run a script

From the repository root: `node docs/review/qa/scripts/QA-S-020-org-matrix.mjs`. Each script makes its own
people (`qa+<prefix>-<run>@example.test`, password `qa-run-password-2026-12-06`) and orgs, prints a `PASS`/`FAIL`
line per check and a final `QA-S-xxx: PASS|FAIL`, and exits non-zero on a failure. Scripts that change platform
settings put them back. Environment: `QA_API`, `QA_APP`, `QA_MAIL` override the local addresses.

The platform admin is `qa-platform-admin@example.test` (made on first use, `platform_role = 'admin'`); signing in
takes over its other session, so `qa.adminCall` re-signs on a `401`.
