// Helpers of the PER area's persona scripts (QA-S-211 … QA-S-214), on top of the shared lib/qa.mjs.
import * as qa from "./lib/qa.mjs";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";

/** Step timer: `const time = timer(); await time.step("sign up", async () => …); time.table()`. */
export function timer() {
  const steps = [];
  return {
    steps,
    async step(name, fn) {
      const t0 = Date.now();
      try { return await fn(); } finally {
        const s = Math.round((Date.now() - t0) / 100) / 10;
        steps.push({ step: name, seconds: s });
        console.log(`  ⏱ ${name}: ${s} s`);
      }
    },
    total: () => Math.round(steps.reduce((a, s) => a + s.seconds, 0) * 10) / 10,
  };
}

/** Debug: the visible test ids, buttons and links of a page (PER_DEBUG=1). */
export async function dump(page, label = "") {
  if (!process.env.PER_DEBUG) return;
  const info = await page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const ids = [...document.querySelectorAll("[data-testid]")].filter(vis).map((e) => e.getAttribute("data-testid"));
    const btns = [...document.querySelectorAll("button, a[href], [role=tab], [role=menuitem]")].filter(vis)
      .map((e) => `${e.tagName.toLowerCase()}:${(e.getAttribute("aria-label") || e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)}`);
    return { url: location.pathname + location.search, ids: [...new Set(ids)], btns: [...new Set(btns)] };
  });
  console.log(`--- ${label} ${info.url}\n ids: ${info.ids.join(" ")}\n btns: ${info.btns.join(" | ")}`);
}

/** Problems of a context, minus the already-reported 401 of /sessions/current on public pages (AUTH-1, ORG-1). */
export const problems = (ctx) => ctx.qa.problems().filter((p) => !/sessions\/current/.test(p.url + p.text) && !/status of 401/.test(p.text));

/** Chooses a file in an <input type=file> (as the person's file picker would). */
export async function chooseFile(page, selector, filePath, name) {
  const buffer = await readFile(filePath);
  await page.setInputFiles(selector, { name: name ?? filePath.split(/[\\/]/).pop(), mimeType: "application/octet-stream", buffer });
}

/** Runs axe-core on the page; answers the violations (id, impact, nodes count, first target). */
export async function axe(page, options = {}) {
  await page.addScriptTag({ path: `${qa.ROOT}/node_modules/axe-core/axe.min.js` });
  return page.evaluate(async (opts) => {
    const r = await window.axe.run(document, { resultTypes: ["violations"], ...opts });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help, target: v.nodes[0]?.target?.join(" "), html: v.nodes[0]?.html?.slice(0, 160) }));
  }, options);
}

/** Waits until `fn` answers truthy (polling), or throws after `ms`. */
export async function until(fn, ms = 600_000, every = 2000, what = "condition") {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await qa.sleep(every);
  }
}

/**
 * The sheet as drawn: scrolls the virtual grid and collects every row in order with its group (the nearest group
 * header above it), position, unit and quantity text. Answers [{ key, group, pos, unit, qty, text }].
 */
export async function collectSheet(page) {
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="sheet-line"]').length > 0, null, { timeout: 60_000 });
  return page.evaluate(async () => {
    const grid = document.querySelector('[data-testid="sheet-grid"]');
    let box = grid;
    while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    box = box ?? document.scrollingElement;
    const seen = new Map();
    box.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 300));
    let group = "";
    for (let i = 0; i < 2000; i++) {
      for (const e of document.querySelectorAll('[data-testid="sheet-group"], [data-testid="sheet-line"]')) {
        if (e.getAttribute("data-testid") === "sheet-group") { group = (e.querySelector("button, span")?.innerText ?? e.innerText).split("\n")[0].replace(/\s+\d+ lines?$/, "").trim(); continue; }
        const key = e.getAttribute("data-key");
        if (seen.has(key)) continue;
        const cells = [...e.children].map((c) => c.innerText.trim());
        seen.set(key, { key, group, pos: e.querySelector('[data-testid="position-no"]')?.innerText.trim(), cells, unit: cells.at(-2), qty: cells.at(-1), excluded: e.getAttribute("data-excluded") === "true" });
      }
      const before = box.scrollTop;
      box.scrollTop += Math.max(100, box.clientHeight * 0.6);
      await new Promise((r) => setTimeout(r, 150));
      if (box.scrollTop === before) break;
    }
    box.scrollTop = 0;
    return [...seen.values()];
  });
}

/** Reads an exported workbook's BoQ sheet with openpyxl (engine/.venv): lines, groups, subtotals, total, header. */
export function readBoqSheet(xlsxPath) {
  const res = spawnSync(path.join(qa.ROOT, "engine", ".venv", "Scripts", "python.exe"), ["-I", "-c", `
import openpyxl, json, sys
wb = openpyxl.load_workbook(sys.argv[1])
ws = wb["BoQ"]
lines, groups, subtotals, total, group = [], [], [], None, None
for r in ws.iter_rows(min_row=6):
    a, b, c, d, e, f, g, h = [x.value for x in r[:8]]
    key = r[8].value if len(r) > 8 else None
    if a is None and isinstance(b, str) and b.startswith("Subtotal"):
        subtotals.append({"group": b[9:], "formula": f, "row": r[0].row, "note": h}); continue
    if a is None and b == "TOTAL": total = {"formula": f, "row": r[0].row}; continue
    if a is None and b is not None and c is None and d is None: group = str(b); groups.append({"group": group, "row": r[0].row}); continue
    if a is not None and b is not None: lines.append({"group": group, "pos": str(a), "description": b, "unit": c, "quantity": d, "row": r[0].row, "key": key})
print(json.dumps({"title": ws["A1"].value, "subtitle": ws["A2"].value, "lines": lines, "groups": groups, "subtotals": subtotals, "total": total, "watermark": ws.oddHeader.center.text, "sheets": wb.sheetnames}))
`, xlsxPath], { encoding: "utf8" });
  if (!res.stdout) throw new Error(`openpyxl: ${res.stderr}`);
  return JSON.parse(res.stdout);
}
