#!/usr/bin/env python3
"""merge-report.py: build docs/review/QA-REPORT.md from the area agents' results (docs/review/qa/results/*.md).

    python docs/review/qa/merge-report.py            # writes docs/review/QA-REPORT.md
    python docs/review/qa/merge-report.py --check    # only checks that every plan scenario has a result

Run once, at the end of the QA run of 2026-12-06. `/fix-qa` edits QA-REPORT.md itself afterwards (statuses and
commits), so do not run this again once bugs are being fixed: it would reset them to `open`.

What is decided here and not in the results files: which bugs are one bug (DUPLICATES), severities the merge changed
(SEVERITY), the area a bug is filed under when it is not its finder's (AREA), and the summary's words.
"""
import json
import re
import sys
from collections import Counter, OrderedDict
from pathlib import Path

QA = Path(__file__).resolve().parent
REVIEW = QA.parent
PLAN = REVIEW / "QA-PLAN.md"
REPORT = REVIEW / "QA-REPORT.md"

AREAS = OrderedDict([
    ("AUTH", "Auth, sessions and access"), ("ORG", "Org, team, account and help"),
    ("PRJ", "Projects, models and IFC inputs"), ("RUN", "BoQs, runs, questions and decisions"),
    ("LIB", "Rules, libraries and the setup wizard"), ("SHEET", "BoQ sheet, editing, grouping, viewer"),
    ("VER", "Versions, review, approval and the change report"), ("FED", "Federation"),
    ("EXP", "Exports, edits import and share links"), ("PLAN", "Plans, limits and billing"),
    ("ADM", "Platform admin console"), ("ROB", "Robustness and performance"),
    ("UI", "UI, accessibility and cross-cutting"), ("PRC", "Pricing module (not executed)"),
    ("PER", "Personas end to end"),
])
# The primary write-up <- the other areas' write-ups of the same defect.
DUPLICATES = {
    "RUN-9": ["SHEET-10", "PRJ-6"],     # the platform-wide stall under a large line import
    "SHEET-12": ["RUN-8", "PRJ-13"],    # the BoQ header overlapping at 1440 px
    "AUTH-1": ["ORG-1"],                # the signed-out 401 logged as a console error
    "RUN-7": ["SHEET-5"], "PLAN-4": ["ADM-4"],               # raw engine text for a formula / expression error
}
SEVERITY = {}  # source id -> severity, where the merge overrides the finder's
PIN = ["RUN-9", "SHEET-1", "EXP-1"]  # the order the summary names the criticals in (BUG-001, 002, 003)
AREA = {"RUN-9": "ROB"}  # filed under robustness: it is a platform availability defect, found by three areas
PRC_REASON = "not executed: the owner's decision during the run (2026-12-06) to skip the optional pricing module"
ORDER = {"critical": 0, "high": 1, "medium": 2, "low": 3}


def plan_scenarios():
    """[(id, title, area code)] in plan order."""
    out, area = [], None
    for line in PLAN.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^## Area \d+ · .*\((\w+)\)\s*$", line)
        if m:
            area = m.group(1)
        m = re.match(r"^### (QA-S-\d+) · (.+)$", line)
        if m and area:
            out.append((m.group(1), m.group(2).strip(), area))
        if line.startswith("## Appendix"):
            break
    return out


def parse_results(path):
    text = path.read_text(encoding="utf-8")
    rows = []
    for line in text.splitlines():
        if re.match(r"^\| *QA-S-\d+", line):
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            # A cell may hold an escaped pipe; the result is the first cell that is exactly a result word.
            sid = re.match(r"QA-S-\d+", cells[0]).group(0)
            at = next((i for i, c in enumerate(cells) if c in ("pass", "fail", "blocked")), None)
            if at is None:
                raise SystemExit(f"{path.name}: no result in row {cells[0]}")
            rest = cells[at + 1:]
            rows.append({"id": sid, "label": cells[0], "result": cells[at],
                         "evidence": rest[0] if rest else "", "bugs": rest[1] if len(rest) > 1 else "",
                         "notes": " | ".join(rest[2:]) if len(rest) > 2 else ""})
    bugs = OrderedDict()
    parts = re.split(r"^### ", text, flags=re.M)
    for part in parts[1:]:
        head, _, body = part.partition("\n")
        m = re.match(r"^([A-Z]+-\d+) · (.+)$", head.strip())
        if not m:
            continue
        body = re.split(r"^## ", body, flags=re.M)[0].rstrip()
        fields = OrderedDict()
        key = None
        for line in body.splitlines():
            fm = re.match(r"^- \*\*([^*:]+):\*\*\s*(.*)$", line)
            if fm:
                key = fm.group(1).strip()
                fields[key] = fm.group(2)
            elif key:
                fields[key] += "\n" + line
        sev = re.match(r"[a-z]+", fields.get("Severity", "").strip().lower())
        bugs[m.group(1)] = {"src": m.group(1), "title": m.group(2).strip(), "fields": fields,
                            "severity": sev.group(0) if sev else "", "area": m.group(1).split("-")[0]}
    notes = ""
    nm = re.search(r"^## Notes\s*\n(.*)\Z", text, flags=re.M | re.S)
    if nm:
        notes = nm.group(1).strip()
    return rows, bugs, notes


def scenario_ids(text):
    return sorted(set(re.findall(r"QA-S-\d+", text or "")))


def main():
    report = QA.parent / "QA-REPORT.md"
    if "--check" not in sys.argv and "--force" not in sys.argv and report.exists()             and "maintained by hand" in report.read_text(encoding="utf-8"):
        sys.exit("QA-REPORT.md is maintained by hand since the first fixes (statuses, resolutions, new bugs): "
                 "not overwriting it. --force regenerates it from the results files and loses those edits.")
    plan = plan_scenarios()
    plan_ids = [p[0] for p in plan]
    title_of = {p[0]: p[1] for p in plan}
    area_of = {p[0]: p[2] for p in plan}

    results, all_bugs, area_notes = {}, OrderedDict(), {}
    for code in AREAS:
        f = QA / "results" / f"{code}.md"
        if not f.is_file():
            continue
        rows, bugs, notes = parse_results(f)
        area_notes[code] = notes
        for r in rows:
            r["from"] = code
            if r["id"] in results:  # an extra row for the same scenario: the worse result wins, texts are joined
                old = results[r["id"]]
                rank = {"fail": 0, "blocked": 1, "pass": 2}
                if rank[r["result"]] < rank[old["result"]]:
                    old["result"] = r["result"]
                for k in ("evidence", "bugs", "notes"):
                    if r[k] and r[k] not in old[k]:
                        old[k] = f"{old[k]}; {r[k]}" if old[k] and old[k] != "—" else r[k]
            else:
                results[r["id"]] = r
        all_bugs.update(bugs)

    for sid in plan_ids:
        if area_of[sid] == "PRC" and sid not in results:
            results[sid] = {"id": sid, "result": "blocked", "evidence": "—", "bugs": "—", "notes": PRC_REASON, "from": "PRC"}
    missing = [s for s in plan_ids if s not in results]
    extra = [s for s in results if s not in plan_ids]
    print(f"plan scenarios {len(plan_ids)}, with a result {len(plan_ids) - len(missing)}, missing {missing}, not in the plan {extra}")
    if "--check" in sys.argv:
        return 1 if missing else 0

    # ---- bugs: merge duplicates, order, number
    dup_of = {d: p for p, ds in DUPLICATES.items() for d in ds}
    for d, p in dup_of.items():
        if d not in all_bugs or p not in all_bugs:
            raise SystemExit(f"duplicate map names a missing bug: {d} -> {p}")
    primaries = [b for k, b in all_bugs.items() if k not in dup_of]
    for b in primaries:
        b["severity"] = SEVERITY.get(b["src"], b["severity"])
        b["area"] = AREA.get(b["src"], b["area"])
        if b["severity"] not in ORDER:
            raise SystemExit(f"{b['src']}: severity {b['severity']!r}")
        b["also"] = DUPLICATES.get(b["src"], [])
        ids = scenario_ids(b["fields"].get("Scenario", ""))
        for d in b["also"]:
            ids += scenario_ids(all_bugs[d]["fields"].get("Scenario", ""))
        b["scenarios"] = sorted(set(ids), key=lambda s: int(s.split("-")[-1]))
    area_rank = {a: i for i, a in enumerate(AREAS)}
    primaries.sort(key=lambda b: (ORDER[b["severity"]], PIN.index(b["src"]) if b["src"] in PIN else len(PIN),
                                  area_rank[b["area"]], int(b["src"].split("-")[1])))
    new_id = {}
    for i, b in enumerate(primaries, 1):
        b["id"] = f"BUG-{i:03d}"
        new_id[b["src"]] = b["id"]
        for d in b["also"]:
            new_id[d] = b["id"]

    def relabel(text):
        """AREA-n -> BUG-xxx (AREA-n) in free text."""
        return re.sub(r"\b(" + "|".join(AREAS) + r")-(\d+)\b",
                      lambda m: f"{new_id[m.group(0)]}" if m.group(0) in new_id else m.group(0), text or "")

    # ---- scenario bookkeeping
    by_area = OrderedDict((a, Counter()) for a in AREAS)
    for sid in plan_ids:
        if sid in results:
            by_area[area_of[sid]][results[sid]["result"]] += 1
    total = Counter()
    for c in by_area.values():
        total.update(c)
    sev_count = Counter(b["severity"] for b in primaries)
    sev_area = OrderedDict((a, Counter()) for a in AREAS)
    for b in primaries:
        sev_area[b["area"]][b["severity"]] += 1

    out = []
    w = out.append
    head = (QA / "report-head.md").read_text(encoding="utf-8")
    run = total["pass"] + total["fail"]
    head = (head.replace("{{SCENARIOS}}", str(len(plan_ids))).replace("{{RUN}}", str(run))
            .replace("{{PASS}}", str(total["pass"])).replace("{{FAIL}}", str(total["fail"]))
            .replace("{{BLOCKED}}", str(total["blocked"])).replace("{{BUGS}}", str(len(primaries)))
            .replace("{{RAW}}", str(len(all_bugs)))
            .replace("{{STACK_BASELINE}}", "no differences (rerun on the quiet stack in wave 3; the first run, during the "
                     "stall of 07:53–07:57 UTC, had 77 differences, all 500s of BUG-001)")
            .replace("{{PASSRATE}}", f"{100 * total['pass'] / run:.0f}" if run else "0")
            .replace("{{CRITICAL}}", str(sev_count["critical"])).replace("{{HIGH}}", str(sev_count["high"]))
            .replace("{{MEDIUM}}", str(sev_count["medium"])).replace("{{LOW}}", str(sev_count["low"])))
    w(head.rstrip() + "\n")

    w("### Scenarios by area\n")
    w("| Area | Scenarios | Run | Passed | Failed | Blocked |")
    w("|---|---|---|---|---|---|")
    for a, c in by_area.items():
        n = sum(c.values())
        w(f"| {AREAS[a]} ({a}) | {n} | {c['pass'] + c['fail']} | {c['pass']} | {c['fail']} | {c['blocked']} |")
    w(f"| **Total** | **{sum(total.values())}** | **{run}** | **{total['pass']}** | **{total['fail']}** | **{total['blocked']}** |\n")
    w("A scenario is `fail` when it found at least one bug, at any severity; most failed scenarios work on their main path "
      "(the bug list says what doesn't). `blocked` scenarios are listed with their reason in section 4.\n")
    w("### Bugs by severity and area\n")
    w("| Area | Critical | High | Medium | Low | Total |")
    w("|---|---|---|---|---|---|")
    for a, c in sev_area.items():
        if sum(c.values()):
            w(f"| {AREAS[a]} ({a}) | {c['critical']} | {c['high']} | {c['medium']} | {c['low']} | {sum(c.values())} |")
    w(f"| **Total** | **{sev_count['critical']}** | **{sev_count['high']}** | **{sev_count['medium']}** | **{sev_count['low']}** | **{len(primaries)}** |\n")

    # ---- effort (qa/effort.json: an estimate per bug, kept out of the tracker so its columns stay as /fix-qa reads them)
    effort = json.loads((QA / "effort.json").read_text(encoding="utf-8"))
    names = {"S": "small", "M": "medium", "L": "large"}
    missing = [b["src"] for b in primaries if effort.get(b["src"]) not in names]
    if missing:
        sys.exit(f"effort.json has no S/M/L for {missing}")
    w("### Bugs by fixing effort\n")
    w("An estimate from each bug's suspected cause and suggested fix, not a measurement: **small** is one place and its "
      "test (under an hour), **medium** several files or a contract change (a few hours), **large** a design change "
      "(a day or more). Each bug's detail in section 3 carries its effort.\n")
    w("| Effort | Critical | High | Medium | Low | Total |")
    w("|---|---|---|---|---|---|")
    for e in "SML":
        c = {s_: sum(1 for b in primaries if effort[b["src"]] == e and b["severity"] == s_) for s_ in ORDER}
        w(f"| {names[e]} | {c['critical']} | {c['high']} | {c['medium']} | {c['low']} | {sum(c.values())} |")
    w("")
    for e in "LMS":
        w(f"- **{names[e].capitalize()}:** " + ", ".join(b["id"] for b in primaries if effort[b["src"]] == e) + ".")
    w("")

    # ---- 2. tracker
    w("## 2. Bug tracker\n")
    w("`/fix-qa` reads and updates this table. Status: `open` → `in progress` → `fixed` / `blocked` / `cannot reproduce`.\n")
    w("| ID | Title | Severity | Area | Role | Scenario | Related gap | Status | Commit |")
    w("|---|---|---|---|---|---|---|---|---|")
    for b in primaries:
        f = b["fields"]
        cell = lambda s: re.sub(r"\s+", " ", (s or "—").replace("|", "\\|")).strip() or "—"
        gap = cell(f.get("Related gap", "—"))
        w(f"| {b['id']} | {cell(b['title'])} | {b['severity']} | {b['area']} | {cell(f.get('Role'))} | "
          f"{', '.join(b['scenarios']) or '—'} | {gap} | open |  |")
    w("")

    # ---- 3. details
    w("## 3. Bug details\n")
    w("Paths in a bug's evidence that start with `scripts/`, `evidence/`, `screenshots/` or `results/` are under "
      "`docs/review/qa/`. Screenshots are git-ignored: the script named in the bug writes them again.\n")
    for b in primaries:
        f = b["fields"]
        w(f"### {b['id']} · {b['title']}\n")
        w(f"- **Severity:** {b['severity']} · **Area:** {b['area']} · **Effort:** {names[effort[b['src']]]} · **Status:** open")
        src = f"`{b['src']}` in `docs/review/qa/results/{b['src'].split('-')[0]}.md`"
        if b["also"]:
            src += "; the same defect was also written up as " + ", ".join(
                f"`{d}` (`results/{d.split('-')[0]}.md`: {all_bugs[d]['title']})" for d in b["also"])
        w(f"- **Found as:** {src}")
        w(f"- **Role:** {f.get('Role', '—')}")
        w(f"- **Scenario:** {', '.join(b['scenarios']) or '—'}")
        w(f"- **Related gap:** {f.get('Related gap', '—')}")
        steps = f.get("Steps to reproduce", f.get("Steps", "—"))
        w(f"- **Steps to reproduce:** {relabel(steps)}")
        for key in ("Script", "Expected", "Actual", "Evidence", "Suspected cause", "Suggested fix", "Regression test"):
            w(f"- **{key}:** {relabel(f.get(key, '—'))}")
        for d in b["also"]:
            df = all_bugs[d]["fields"]
            w(f"- **From {d}:** script {relabel(df.get('Script', '—'))}; evidence: {relabel(df.get('Evidence', '—'))}")
            if df.get("Suspected cause"):
                w(f"  - Suspected cause as {d} saw it: {relabel(df['Suspected cause'])}")
        w("")

    # ---- 4. scenario results
    w("## 4. Scenario results\n")
    w("Every scenario of `QA-PLAN.md`, in plan order. Evidence paths are under `docs/review/qa/`.\n")
    current = None
    for sid, title, area in plan:
        if area != current:
            current = area
            w(f"\n### {AREAS[area]} ({area})\n")
            w("| Scenario | Title | Result | Evidence | Bugs | Notes |")
            w("|---|---|---|---|---|---|")
        r = results.get(sid)
        if not r:
            w(f"| {sid} | {title} | **missing** | — | — | no result recorded |")
            continue
        bugs = relabel(r["bugs"]) or "—"
        w(f"| {sid} | {title} | {r['result']} | {r['evidence'] or '—'} | {bugs} | {relabel(r['notes'])} |")
    w("")

    # ---- 5. area notes
    w("## 5. Area notes\n")
    w("What each area's agent recorded beside its results: assumptions, known limitations met, where the plan's "
      "expectation and the product's documented behaviour differ, timings, settings changed and restored.\n")
    for a in AREAS:
        if area_notes.get(a):
            w(f"### {AREAS[a]} ({a})\n")
            w(relabel(area_notes[a]) + "\n")

    REPORT.write_text("\n".join(out).rstrip() + "\n", encoding="utf-8")
    print(f"wrote {REPORT.relative_to(REVIEW.parent.parent)}: {len(primaries)} bugs ({dict(sev_count)}), "
          f"scenarios {dict(total)}")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
