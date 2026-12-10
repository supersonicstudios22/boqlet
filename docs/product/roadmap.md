# Roadmap and open questions

The backlog: what may come next, and the product questions still open. **Nothing is scheduled**: the owner picks
what comes next ([../development/workflow.md](../development/workflow.md)). Each candidate should move an outcome in
[overview.md](overview.md) (O1–O10) or close a gap in [known-limitations.md](known-limitations.md). Done work goes
to [../changelog.md](../changelog.md), and its row here is removed.

## Now: checks only the owner or the operator can do

| Item | Why | Who |
|---|---|---|
| Person checks of v1 criteria 4 (traceability), 7 (Library) and 12 (first setup in < 15 min) | The only v1 criteria not checked by a person | Owner |
| Open exported workbooks in Microsoft Excel by hand (no repair prompt, totals as the sheet) | F12-AC1: LibreOffice is checked in CI (B-11), Excel is not | Owner or agent with Excel |
| A live acceptance run on booqlet.com with synthetic accounts (`ops/pilot/verify-live.sh`) | v1 acceptance ran on CI's native stack, not on the pilot | Operator |
| A screen-reader pass (NVDA) | The keyboard pass is done; a screen reader is not | Owner |
| The operator checklist: the worker token on the host, CSP enforcement, the backup timer with an off-host copy, an alert destination, error tracking, the legal texts, bSDD's terms, a native review of Serbian | Pilot operations are not qualified ([../operations/pilot.md](../operations/pilot.md), D208) | Operator, owner |
| Remove or repoint the old Vercel demo project | `main` no longer has the proof of concept | Owner |

## Next: engineering candidates, roughly in order of value

1. **A real-world corpus with answer keys**: modern Revit IFC4, Archicad, Tekla with rebar, Bonsai, a federated
   office set with MEP, and **2–3 reference projects with a professional BoQ**. Run each with `npm run corpus`, fix
   quirks, add tests. Nothing else de-risks accuracy as much (O1, O3; Q2, Q36).
2. **Names at scale** (Q8): more language seeds by pilot demand; enable the bSDD and suggester proposals on the pilot
   once bSDD's API terms are checked and the operator has a suggester (O4).
3. **Medium-model parse time** (9 min against a 5 min target): another geometry kernel or settings, a faster schema
   check of the parsed model, meshes loaded per need (O1).
4. **Upload resume after a reload**: today the person chooses the file again (E-27); storage keeps the parts for 24 h.
5. **Coordinate alignment from grids** (Q11): read `IfcGrid` axes as a third evidence, and let the viewer apply the
   answered transform (D194).
6. **Self-service accounts for a public launch** (P08, P17): stronger bot protection than a hidden field and
   throttling (BE-D12; `HumanCheck` is the seam), a payment provider behind the billing adapter (BE-D7, DEC-04), the
   owner's terms and privacy texts; Q18/Q26 (tiers and prices), Q19 and Q20 (legal) (O8).
7. **A staging environment** (BE-032, P51) before real users depend on the pilot.
8. **Translations**: the engine texts still in English (rule-set problems, some measure notes, answer options, the
   workbook's own text) as codes with params; more UI languages by pilot demand (F15).
9. **Client formats per market** (Q12): GAEB DA XML when a DACH firm needs it for a tender, ÖNORM A 2063 only with a
   licence (D207).
10. **Item library**: a client's or firm's standard BoQ items with fixed wording, codes and units (e.g. a client's
    tender BoQ from Excel); the engine would put its measured quantities into those items, so the result comes out
    in the client's structure and words. Partly covered today by item texts on codes (P14) and a client BoQ imported
    as a code list (D-38).
11. **Setup wizard: start from an old BoQ workbook** (Q23): item numbers and chapters become the code list, item texts
    with dimension-like numbers offered as blanks ("25 cm" → `{thickness}`), units per kind of work suggest step-1
    answers, items no element feeds become manual lines; AI matching only with confirmation (Q8); only the firm's own
    documents (BR-53).
12. **IDS input checks**: the `classification` and `partOf` facets (D-46).
13. **Browser coverage**: the Library's dictionary and resolution editors, preview runs, the admin plan editor, the
    wizard's items and names steps ([known-limitations.md](known-limitations.md#tests)).
14. **Review leftovers** (E-45, DEC-337), none of which moves a number or blocks a main flow: the preferences form
    and "make it the firm's standing answer" on an accepted proposal (N-149); model versions' usage in one query
    (N-112); element names and unread runs in the command palette (N-122); a seed hint that names the language
    (N-130); browser specs for the rebase and the Library at scale (N-131, N-133); an `allowProjects` helper for the
    browser specs (N-134); checker-qual for Error Prone (N-141); typed worker-queue and xlsx-guard edge cases (N-142,
    N-143); two unreachable measure edge cases guarded (N-148); native sign-in made unconditional (N-151), the
    `POST /sessions` contract text (N-152), the emptied revocation table dropped (N-153) and the app's inert bearer
    plumbing removed (N-155); a property value that only repeats its name (Revit's "Fire Rating") read as missing in
    item texts (N-157).
15. **Major dependency upgrades (D312)**, each a planned migration with its own checks: `@tanstack/react-table` 9
    (the sheet's table API; the `@perf` sheet gates guard it), TypeScript 7 and ESLint 10 (once Next.js and
    typescript-eslint support them), reportlab 5 (the PDF export, `export_formats.py`). Spring Boot 4 with Jackson 3
    is done (D325).

The **pricing module** is built and optional; no further work and no QA are planned for it
([pricing-module.md](pricing-module.md)).

## Product and business

- Interview and pilot with design and engineering firms (Q1–Q3).
- Find a **QS partner** to review the rules and the flow and to encode the first real rulebook preset (Q33).
- Legal review of the licensing position for the first target markets
  ([../domain/standards-and-licensing.md](../domain/standards-and-licensing.md), Q34, Q35).

## Open questions

What the product assumes but nobody has confirmed. The owner closes them; a closed question becomes a decision in
[../decisions.md](../decisions.md). A question that blocks work is added here (with "Blocks: <task>") and then asked
([../development/workflow.md](../development/workflow.md)). Closed questions (Q4–Q6, Q9, Q16, Q22, Q25, Q31, Q40–Q62)
are recorded in the decisions they led to (P28, P34, P35, P42, P43, P50, P54, P57, D155).

| # | Question | Notes |
|---|---|---|
| Q1 | Do design and engineering firms in design-led markets produce tender BoQs themselves, and would they pay per seat (P01)? | Interview 5–10 firms in 2–3 countries with the Duplex demo. If wrong: lead with QS firms (wording changes, flows don't) |
| Q2 | Are their models good enough that most quantities come from them? | Run pilot firms' models through `npm run corpus`; measure measured/derived vs flagged lines. If wrong: invest in questions and dictionaries first |
| Q3 | (Pricing) Will vendors keep a pricebook in the app and answer offer requests from it? | If wrong: Excel becomes the main vendor path |
| Q7 | (Pricing) Can vendors' clarification questions stay in email? | Otherwise a message thread per offer request |
| Q8 | Unknown local-language names at scale: which further language seeds? | Seeds, bSDD and suggester proposals are built (D-06, D-06b, D-07, D147); which languages next is by pilot demand |
| Q10 | Are MEP models in scope for the first pilots? | Federation with MEP is untested; affects ownership defaults |
| Q11 | Do pilots need alignment of models exported with different origins beyond shared objects and georeferencing? | Grids are not read (known limitations) |
| Q12 | Do firms need GAEB / ÖNORM export at launch in DACH? | Excel, CSV, PDF, a dimension sheet and an IFC4 cost schedule are built (D-40, D-41) |
| Q13 | (Pricing) Should offers a firm receives feed its own pricebook? | |
| Q14 | (Pricing) Should vendors propose alternative items or quantities? | Today: notes per line and qualifications |
| Q15 | Is the line key stable enough across rule-set edits for change reports users trust? | A rule key change shows as remove + add; may need a key-mapping table on rule renames |
| Q17 | Hosting provider and region for a staging environment and for production at scale | The pilot is on Contabo (P51) |
| Q18, Q26 | Plan limits and prices; what paid tiers are priced on (active projects, seats, both; P17) | Free is one seat and one owned org (P57); every limit and price is data the platform admin sets |
| Q19 | Legal: terms of service, DPA, vendor terms (vendors are not customers) | Owner and a lawyer |
| Q20 | Data retention for vendors' offers after org deletion (BR-52) | Owner and a lawyer |
| Q21 | Support model for custom presets (service revenue with a QS partner)? | |
| Q23 | How should "start from an old BoQ" match a past BoQ's items to kinds of line: names, units, or AI with confirmation? | Next item 11 |
| Q24 | Do firms need item texts in two languages in one BoQ (bilingual tenders)? | P14 stores one text per code |
| Q27 | Single session (P22): should one person be allowed a phone and a laptop at once later? | The idle expiry is a platform setting an org may shorten (D149, D-13) |
| Q28 | Should platform admins ever see project content for support, and how is it granted? | Today: metadata only (BR-57) |
| Q29 | (Pricing) Do vendors need company accounts (several people pricing for one vendor)? | Today: one person per vendor account |
| Q30 | Should a share link be able to carry the estimate for a client? | Today: never prices (BR-56) |
| Q32 | (Pricing) Should remembered matches be keyed by item number or by line text when firms renumber? | Today: item number + unit, text when no number (F20 §3) |
| Q33 | Which QS or civil-engineer partner translates rulebooks into presets and reviews the logic? | |
| Q34 | Does encoding NRM, VOB, CESMM or ÖNORM rules as parameters need a licence? | No licensed content in the repo (CLAUDE.md rule 8) |
| Q35 | CSI licence (MasterFormat, OmniClass, UniFormat)? | Only if North America is targeted |
| Q36 | Where do messy real files and professional reference BoQs come from? | Next item 1 |
| Q37 | With which confidence would AI name proposals ever be applied without a click? | Today nothing is applied without a click; the dictionary's `resolution.ai` thresholds are unused |
| Q38 | (Pricing) Pricing validation and regional price levels | |
| Q39 | MEP and infrastructure (IFC4.3): in scope, and when? | Infrastructure from IFC2x3/IFC4 exports as proxies |

## Later and dropped

**Later** (out of v1 by decision): vendor company accounts; automatic matching of pricebook items (P33); custom
roles; SAML sign-in (OpenID Connect SSO, SCIM and teams are built, D-51, D-31); pulling models from CDEs (ACC, Trimble
Connect); design options; mobile layouts beyond read-only; on-premise packaging (D205); threaded support replies and
announcements per plan (D-57); 2D/PDF take-off (a second tool still measures drawings).

**Dropped**: formal tendering (P34), construction-phase features (P32), BCF (P06).
