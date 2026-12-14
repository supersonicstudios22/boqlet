# boqlet: go-to-market analysis

**For:** the founder. **Date:** 2026-12-14. **Status:** recommendation to act on; prices are to be validated
with 5–10 real firms (section 16) before they are locked.

How this was made:

1. **A fact base from the repository only.** Sources were the product docs, plans and entitlements, known
   limitations, operations runbook, migrations and landing copy.
2. **Fourteen simulated personas, each run independently** from that fact base:
   - four buyers;
   - a daily end user;
   - a BIM manager and a channel partner (both added for this domain);
   - four commercial experts;
   - a CFO, an IT and procurement gatekeeper, and a skeptic.
3. **Two web research passes** (competitors and pricing; market, channels, payments and GDPR).
4. **A round-table synthesis** of all of the above.

The personas are simulated. Their numbers are informed guesses, not interviews, and section 16 is the kit for
replacing them with real answers.

Conventions:

- **[sourced]** means a number from a web page, linked.
- **[estimated]** means a number reasoned in this document or by a persona.
- **[repo]** means a fact from this repository.
- Prices are in EUR, excluding VAT. USD is at an assumed **1 EUR = 1.17 USD**, rounded.

---

## 1. Executive summary

**What it is.** boqlet (booqlet.com) turns IFC building models into a measured, coded and **traceable Bill of
Quantities**.

- Every line shows its formula, its values and the model elements behind it.
- The engine asks instead of guessing.
- A new model version re-runs in minutes, with earlier answers carried over and a line-by-line change report.
- The firm owns its measuring rules, codes and names as versioned data.
- v1.0.0 is released and runs as an invite-only pilot. **There are no paying or real customer firms yet.**

**Who it is for.** The firm that writes the BoQ from its own model: design and structural-engineering offices in
**design-led markets** (the Western Balkans, Croatia and Slovenia, then DACH). QS firms (UK) are a later,
opportunistic segment.

The job it does best is **the second BoQ**: re-measuring after the investor or client changes the design.
Every buyer persona named this, unprompted, as the reason to pay. The first BoQ from a model is the demo; the
re-run after a change is the sale.

**The beachhead.** BIM-using design and structural offices with **3–30 staff in Bosnia and Herzegovina, Serbia,
Croatia, Slovenia and Montenegro** that write their own *predmjer i predračun* / *troškovnik*.

- **Why this segment:**
  - The founder's language and network.
  - The Serbian UI exists.
  - The incumbent (NormaBase-type desktop software, about €300 [sourced]) has no IFC.
  - Excel is the accepted hand-over format, so GAEB is not needed.
- **The catch:** contracts are small (€400–1,200 a year), so this segment buys **proof and references, not
  revenue**.
- **The money market** is DACH. It opens only after three things exist: a German UI, a signed data processing
  agreement (DPA) with EU hosting, and GAEB export (built on the first signed DACH letter of intent).

**How to price it.**

- **Price unit:** one subscription per firm, tiered by **active projects**, with a few editor seats bundled.
  Viewers and approvers are **free**; processing minutes are a hidden fair-use cap; and nothing is ever charged
  per BoQ run (D50).
- **Why not per seat:** most target firms have 1–3 people who produce BoQs, so per-seat pricing would tax the
  reviewers and clients who make the traceability valuable.

| Plan | For | Price (annual, per month equivalent) | Monthly billing | Western Balkans level |
|---|---|---|---|---|
| Free | after the trial; students | €0 | — | — |
| **Solo** | 1 BoQ producer, 5 active projects | €790/yr (€66/mo) | €79 | €390/yr |
| **Studio** (core) | 3 editors, 10 projects, approvals | €1,990/yr (€166/mo) | €199 | €990/yr |
| **Team** | 10 editors, 40 projects | €4,990/yr (€416/mo) | €499 | €2,490/yr |
| Enterprise | SSO enforced, DPA, SLA, escrow | from €12,000/yr | — | — |
| **Project Pass** | one tender, 60 days, Studio features | €249 one-off | — | €99 |

- **Trial:** a 30-day reverse trial on Studio, which then drops to Free. This is already built as a trial plan
  on the default plan.
- **Founding offer:** the first 20 firms get 40% off, locked for 24 months, in exchange for evidence. The first
  5 are free design partners for 6 months, because they give the one thing that cannot be bought: a published
  comparison against their own professional BoQ.

**How to launch it.**

1. **Now to March 2027: sell before you market.**
   - Sign 5 design partners and 15 founding firms by direct outreach in BCS (Bosnian/Croatian/Serbian).
   - Run each one as a "proof on your project" against a BoQ they already issued.
   - Invoice manually: billing is already built for that.
2. **Fix the blockers in parallel:**
   - real terms, privacy notice and DPA with standard contractual clauses (SCCs);
   - an EU GDPR representative;
   - backups installed off-host;
   - a dedicated EU host, not shared with another app;
   - a contact form and a pricing page;
   - Paddle as merchant of record for card payments.
3. **Public launch on Tuesday 13 April 2027 (L)** [estimated] with:
   - three published accuracy comparisons;
   - a free "IFC quantity readiness check";
   - founder-led LinkedIn in English and BCS;
   - chamber CPD webinars;
   - openBIM communities.
4. **No paid ads and no exhibition stands in year 1.**
5. **Target: 15 paying firms by June 2027**, about €2,000 MRR (stretch 20). Break-even at a €3,000/month founder
   salary is roughly **28–35 paying firms**, depending on the regional mix.

**The biggest risk is accuracy.** It has not been checked against a professional BoQ on any real project
(B-17). Every buyer persona made it the deciding test, and the go-to-market plan is built to answer it
publicly in the first 90 days. If fewer than 60% of BoQ value lands within ±3% on the first three real
projects, stop and fix the engine before selling further (section 15).

**Next actions (this week).**

1. Confirm the legal entity you will invoice from, and engage a BiH accountant on VAT for exported services.
2. Write to Paddle sales to confirm KYC for a BiH entity.
3. Send the first 20 BCS outreach messages (template in section 9).
4. Commission the terms, privacy notice and DPA with SCCs.

---

## 2. Product understanding

### 2.1 Domain and core value

**Domain** (confidence: very high). Construction (AEC): **quantity take-off and Bills of Quantities from IFC
(openBIM) models**. Four sources agree:

- `getBoq(models, rules, classifications, dictionaries, decisions)`;
- the landing page ("bills of quantities and quantity takeoff from IFC models");
- the seed data (sample IFC houses, rule sets, code lists);
- every product doc.

**Core value, in the buyer's words.**

| Strength [repo] | What a buyer hears | Real or cosmetic? (skeptic's verdict, accepted) |
|---|---|---|
| Change report and answers carried across model versions | "The third revision costs half a day, not two" | **Real**: the repeated pain |
| Every line traceable to formula, values and elements in 3D | "I can defend a number to the client's controller in 30 seconds" | **Real** |
| Asks instead of guessing; answers kept | "A tool that guesses is a liability; one that asks is a junior I can trust" | Real **only if the question count stays low** (personas: 40–60 is fine, 300 is a walk-out) |
| Federation of architecture + structure without double counting | "No more slabs counted twice" | Real |
| Rules, codes and names are firm-owned data | "After two years it is our office standard" | Retention benefit, not an acquisition benefit |
| Cloud, any authoring tool, share links, co-editing, approval, SSO | Nice to have | Mostly cosmetic for 1–3 person BoQ teams |

### 2.2 Facts that matter commercially [repo]

| Area | Fact | Commercial effect |
|---|---|---|
| Maturity | v1.0.0 (2026-11-21), invite-only pilot; only test accounts; no real firm enrolled | Nothing to reference yet; founding customers must create the references |
| Accuracy | Only the Duplex matches a hand-made BoQ line for line; there is no professional BoQ comparison (B-17) | **The #1 objection in every segment** |
| Who uses it | Org roles owner/admin/library editor/member; project roles lead/estimator/approver/viewer; teams, SSO (OIDC) + SCIM, TOTP, audit log, data export; clients via public share links (no account) | Built as a team tool. In practice 1–3 producers per firm plus reviewers and viewers. |
| Billing | Plans, entitlements (13 keys), trials, passes, plan versions with grandfathering, per-org overrides, usage metering and limit prompts are all built. **No payment provider** (a stub adapter behind a `PaymentProvider` seam); "Request this plan" emails the operator, who sets the plan in the admin console | Founding customers can be sold and invoiced **today**, by hand. Self-serve card payment needs a Paddle adapter (code). |
| Pricing knobs | `seats`, `activeProjects`, `maxModelVersionMb`, `maxModelsPerBoq`, `processingMinutesPerMonth`, `libraryOrgPresets`, `auditLogRetentionDays`, `ownedOrgsPerUser`; features `shareLinks`, `approvalWorkflow`, `exportWatermark`, `viewerSeatsFree`, `approverSeatsFree`, `pricingModule`. A non-public plan is a custom deal only the admin assigns | Every tier below is configuration, not code. Regional price levels can be non-public plans. **SSO cannot be gated** (it is not a key). |
| Cost drivers | No LLM calls in the core. Costs are the Python engine's compute (a small model parses in 3 s; an 18+19 MB architecture+structure pair in 48 s; a 207 MB model in **9 min on 12 cores**, slower on the pilot's 2 CPUs), S3 storage (~5 GB per active project per year), and transactional email | Infrastructure is trivial per customer. **Founder hours are the real cost.** |
| Formats | Excel (with edits imported back), CSV, PDF, dimension sheet, IFC4 cost schedule. **No GAEB or ÖNORM A 2063.** No 2D/PDF take-off | Fine in the Balkans and the UK (Excel). **A deal-breaker in DACH tenders.** |
| Language | UI in English and Serbian Latin (machine-assisted, needs a native review). Name dictionaries seeded in EN, DE, NL, FR, SR. Engine texts partly English | BiH and Montenegro want ijekavian ("predmjer"); Croatia wants Croatian ("troškovnik") on anything the investor sees; DACH needs a German UI |
| Content | No licensed standard content ships (no DIN, VOB, NRM, ÖNORM, CSI; rule 8). Presets are illustrative | Firms bring their own rules, so **setup help is part of the product** |
| Operations | One shared VPS (another app on the same host), Postgres in a container, no staging, backups written but **not installed**, no error tracking, report-only CSP. Every green push to `main` deploys to the only environment | Blocks any firm over ~20 people; must be fixed before charging |
| Legal | Terms and privacy are **placeholders**; no DPA; seller in BiH (no EU adequacy decision) | Blocks paid use in the EU and UK at any size |
| Landing | Exists; no pricing page, no contact form or published email; English-only for SEO | No path for an interested visitor while sign-up is closed |

**Next actions.**

1. Treat the eight "Operations" and "Legal" facts as a pre-sales checklist (section 13).
2. Keep the pricing module out of the pitch. It is built and optional, but no buyer persona asked for it.

---

## 3. Target segments and ideal customer profile

### 3.1 Segments ranked

Attractiveness = revenue potential × fit with today's product. Ease = how cheaply one founder reaches and closes
them.

| # | Segment | Attractiveness | Ease | Year-1 role | Deal size [estimated] | Gate before selling |
|---|---|---|---|---|---|---|
| 1 | **Western Balkans + HR/SI design and structural offices, 3–30 staff, BIM-using** | Medium (low price, real fit) | **High**: language, network, Serbian UI, chambers, no IFC incumbent | **Beachhead: proof, references, product feedback** | €400–1,200/yr | Terms and DPA; ijekavian/Croatian wording |
| 2 | DACH architecture and engineering offices, 10–50 staff, running LPH 6–7 | **High** (€150–250/mo without approval, per the Austrian persona) | Low today | **Second wedge, from about L+60**: paid proof pilots with 2–3 firms | €2,000–6,000/yr | German UI; DPA, EU hosting, EU representative; GAEB on first LOI |
| 3 | UK QS / cost consultants, 5–30 staff | Medium-high (CostX budgets) | Medium (English) but CostX is entrenched; QSs work from PDFs | Opportunistic, inbound only | £2,000–6,000/yr | UK GDPR (IDTA/Addendum), DPA; positioned as an add-on to CostX |
| 4 | Mid-market multidisciplinary firms, 50–500 staff | High (€12–25k/yr) | Very low: procurement, ISO questionnaire, bus factor | Inbound only; one paid PoC at most | €12,000–25,000/yr | Security pack (b) in section 13; pen test; continuity plan |
| 5 | Solo and micro practices, EU-West | Low per firm, large count | Medium (self-serve) | Self-serve after Paddle; no founder time | €790/yr | Paddle adapter; captcha; help content |
| — | **Do not target in year 1:** contractors (need priced estimates, iTWO class), MEP-heavy firms (parse times, untested MEP federation), firms without BIM (need 2D take-off), North America (CSI licensing, Q35) | | | | | |

### 3.2 Ideal customer profile (beachhead)

| Attribute | ICP |
|---|---|
| Firm | Design office (*projektni biro*) or structural-engineering office, **3–30 staff** |
| Location | Bosnia and Herzegovina, Serbia, Montenegro (ijekavian/ekavian BCS), then Croatia and Slovenia |
| Does | Writes its own *predmjer i predračun* / *troškovnik* **at least 6 times a year**, including public tenders |
| Models | Archicad, Revit or Allplan; exports IFC; structure modelled (concrete, masonry, formwork are the most measurable) |
| Pain trigger | Investors change the design 2+ times per project; banks ask for updated estimates; a contractor's extra-works (*višak radova*) claim in the last 2 years |
| Buyer / champion | Owner (*direktor*), often also the engineer who signs the BoQ; champion is the senior engineer who prepares it |
| Disqualifiers | Takes off only from 2D CAD; fewer than 3 BoQs a year; needs a GAEB or NormaBase-import format today |

**The DACH second-wedge ICP:**

- An architecture practice of 10–50 staff that writes its own LV (tender bill) in LPH 6–7.
- It models in Archicad or Revit and has a BIM coordinator.
- It uses ABK, ORCA, NOVA or California for AVA (tender and award) and would **feed** that AVA, not replace it.
- It does private housing work, where Excel hand-over is acceptable, before public tenders that need GAEB.

**Next actions.**

1. Build a list of 150 beachhead firms from chamber registers, LinkedIn and your network, with owner names.
2. Build a second list of 40 DACH firms that publish Archicad/Revit/openBIM work. Contact them only after the
   DPA and EU hosting exist.

---

## 4. Persona findings

Each persona was run as a separate agent from the same fact base. The buyers did not see the experts' work, and
the experts did not see the buyers' answers.

### Buyers

**Milan: owner, 4-person design office, Banja Luka (BiH).**

- **Today:** 40–60 h for a first *predmjer* and 10–20 h per redesign, across 10–15 BoQs a year. Two users,
  working in bursts.
- **Price:**
  - **€20–30/month is a no-brainer, €50 is fine if it works, and above €80–100 is a no.**
  - Likes €30–50 per project, which can be passed on to the investor.
- **How Milan buys:**
  - An invoice (*faktura*) to the company, in EUR or KM.
  - The firm's accountant must be comfortable with reverse-charge VAT (PDV).
  - A demo in Serbian.
  - A local reseller would help.
- **What earns trust:**
  - A colleague's reference.
  - A match within 2–3% against a project already built.
  - "predmjer", not "predmer".
- **What causes churn:** one wrong number that the contractor finds first.
- **Quotes:**
  - *"I sign the predmjer with my licence, not your software. Show me it matches a project I already built."*
  - *"I will help, but I will not pay to be the test."*

**Katrin: managing partner, 28-person architecture practice, Graz (AT + Bavaria).**

- **Today:** quantity work (*Mengenermittlung*) costs 60–150 h per tender round, about €60–100k a year. One wrong
  slab area cost about €40k in change-order claims (*Nachträge*).
- **Users:** 3 serious and 6–8 occasional.
- **Price:**
  - **€150–250 a month for the office, signed without approval.**
  - €4–6k a year after proof on two projects.
  - No to anything above €8k a year or €80 per viewer seat.
- **How Katrin buys:**
  - A 60–90 day pilot on a live project.
  - An annual invoice with reverse charge.
  - A contract and DPA in German.
  - Would pay 10–15% more through the firm's Archicad reseller.
- **Formats and language:**
  - No GAEB/ÖNORM "nearly kills it". Excel into ABK is fine for a pilot, but both are wanted within a year.
  - A German UI is a condition for year 2.
- **Quote:** *"Show me your numbers next to an LV we already settled. If they match, we talk price."*

**Joost: director of digital delivery, 240-person consultancy, Rotterdam / DE / PL.**

- **Today:** take-off is about 40% of a 12-person cost team's time. Estimated saving: at €95–110k a year.
- **Budget:**
  - Pilot: up to €5k signed without procurement.
  - Rollout: €12–25k a year, which goes through IT security, a DPA and procurement (2–3 months).
- **Pricing rules:** pay only for producers. **Approvers and viewers must be free.**
- **Pilot requirements:**
  - 3 finished projects, including one with MEP.
  - ±2–3% on key quantities.
  - Setup in under 2 days.
  - A change report in under 1 hour.
- **Rollout requirements:** escrow or a private-cloud option, and a 99.5% SLA.
- **Quotes:**
  - *"I don't pay for people who click 'approve'. I pay for the people who measure."*
  - *"Bosnia isn't my problem. One server and one person is my problem."*

**Priya: director, 14-person QS consultancy, Manchester.**

- **Today:** about 70% of the take-off is still from PDFs. Re-measuring per revision costs 1–2 days, and on
  lump-sum fees that is lost margin.
- **Users:** 5–6 real seats.
- **Price:**
  - **No-brainer: £150–250 a month for the firm.**
  - Thinking price: £400–500.
  - No: above £600, or above £75 per user.
- **Position:** an add-on to CostX, never a replacement.
- **How Priya buys:** a 30-day self-serve trial on the firm's own model, card first, then an annual invoice.
- **Rulebook pack:** one built by a named chartered QS, following NRM's structure but not its text, is worth
  +£50–100 a month.
- **Quote:** *"I don't need you to replace CostX. I need you to make the third design revision cost me half a day
  instead of two."*

### Daily users and influencers

**Ana: BoQ preparer (end user), 20-person firm, Zagreb.**

- **Usage:**
  - At tender time: every day.
  - In a quiet week: about 2 hours.
  - 30–40% of the *troškovnik* is manual lines (earthworks, site setup, scaffolding).
- **What Ana values:** the change report is the killer feature, saving 4–5 h per revision.
- **What makes Ana quit:** 300 questions on a first run, an export that doesn't look like their *troškovnik*,
  Excel edits that don't round-trip, or a Library that "feels like programming".
- **Day-one needs:**
  - Croatian on anything the investor sees.
  - Their old item texts imported from Excel.
  - **One 60–90 minute call setting up the Library on an old project.**
- **Who else logs in:** the boss never will.
- **Quote:** *"Don't save me from measuring. Save me from re-measuring two days before the deadline."*

**Lukas: BIM manager, 60-person firm, Munich (added persona: model quality decides the value, and the BIM manager
champions or kills IFC tools).**

- **What a model yields:** realistically **60–70% of the value and 30–40% of the lines** of an architectural BoQ.
- **What breaks it:**
  - BaseQuantities are often missing from Revit exports.
  - 5–15% of elements come through as proxies.
- **The week-long evaluation:**
  - Unedited files.
  - Encode three trades personally.
  - Compare the result against AVA and Solibri.
  - Check that the answers survive v2.
- **What convinces Lukas:** ±2–3% and fewer than about 50 questions.
- **What Lukas wants:**
  - Published IDS files per rule set.
  - Export settings files for each authoring tool.
  - **A free "readiness check"**, called "your lead flow".
- **Quote:** *"In Germany, no GAEB means the cost planner closes the tab before I finish my demo."*

**Dragan: BIM consultancy and Archicad-class reseller, Belgrade (added persona: a solo founder needs leverage).**

- **Terms:** 35% in year 1 and 25% recurring, plus country exclusivity against a target.
- **How firms there buy:** an invoice and a bank transfer, with a domestic supplier. "I sell a domestic invoice
  and someone who answers the phone in Serbian."
- **Regional price level:** 40–50% of EU-West.
- **Where the reseller earns:** on services:
  - firm setup from an old *troškovnik*, €800–1,500;
  - model audits, €300–800;
  - training.
- **Best channel:** chamber CPD seminars, 3 h, 40–80 seats.
- **Quote:** *"The subscription pays for my coffee. The rulebook setup pays my engineers."*

### Commercial experts

**Senior product manager.**

- **Value metric:** per firm, tiered by **active projects**, with viewers and approvers free and processing as a
  fair-use cap.
- **Activation:** a BoQ on the firm's **own** model, with 80% of its questions answered, exported or shared
  within 7 days.
- **Habit:** a second model version re-run within 45 days.
- **Three GTM-critical product changes:**
  1. a model readiness report;
  2. importing an old BoQ from Excel into the Library;
  3. reconciliation against a hand BoQ.
- **Quote:** *"The first BoQ is the demo; the second model version is the sale."*

**Pricing strategist.**

- **Value metric:** active projects primary, editor seats secondary.
- **Tiers:** Solo €79, Studio €199, Team €499 a month, plus a €249 Project Pass. Annual billing gets 2 months
  free.
- **Trial:** a 30-day reverse trial.
- **Discounts:**
  - Founding firms: 40% off, locked for 24 months, in exchange for evidence.
  - Western Balkans: −50%, set by billing country.
  - Price rise: +25% after validation, with grandfathering.
- **Quote:** *"A 60-day Project Pass at €249 costs less than one outsourced BoQ. That's the whole sales pitch."*

**B2B account executive.**

- **For the next 6 months, sell a paid "proof on your project" and not software.**
  - Inputs: the IFC model and the BoQ the firm issued.
  - Success criteria in writing: ≥80% of value within ±3%; a first BoQ in at most 1 day of the firm's time; a
    re-run in under 1 h.
- **Funnel:** cold outreach in DACH and the UK converts at about 1%; warm outreach in the Balkans at about 3.5–4%.
- **Capacity:** ten paying firms in 6 months takes about 160 contacts a month. Thirty is impossible solo
  without a reseller.
- **Quote:** *"Don't trust our numbers. Check them, line by line, against your own BoQ."*

**Growth lead.**

- **Order of effort:** Balkans first, in BCS. English SEO and openBIM communities second. DACH gets content only
  until there is a German UI.
- **One-liner:** "Bills of quantities from IFC models. Every number shows its work."
- **Flagship lead magnet:** a free readiness check. Plus a public demo share link and per-tool IFC export pages.
- **Spend:** no paid ads and no stands in year 1.
- **Brand risk:** the brand is *boqlet* but the domain is *booqlet*.
- **Quote:** *"A BoQ you can't trace is a BoQ you have to trust. We'd rather you check."*

### Reality checks

**Elena: CFO (both sides).**

- **Buyer ROI:** about 410 h saved a year for a 25-person firm. That is worth about €22.5k in DE/AT, €7k in the
  Balkans and €18k in the UK.
  - The price for a 3-month payback is €395 a month in DACH and €120 in the Balkans.
  - Comfortable list prices are €199–249 and €49–69 respectively.
- **Seller margins:**
  - Infrastructure gross margin is about 91% at any price.
  - Below **about €45 a month** a customer with any human support has under 50% contribution.
- **Policy:**
  - Annual prepayment as the default.
  - Invoices above €1,500 a year.
  - A 3-month reserve of fixed costs.
  - PI and cyber insurance before the first invoice.
- **Quote:** *"Your infra margin is 91%. Your real cost is you: price by the founder-hour, not by the CPU-minute."*

**Marek: IT security and procurement, 300-person DE–PL group.**

- **Where boqlet fails the assessment today:**
  - no contracting entity;
  - no DPA, SCCs or transfer impact assessment (TIA);
  - no Art. 27 representative;
  - shared VPS;
  - **backups not installed**;
  - no incident response;
  - one person holds every key.
- **Where it passes:** identity (OIDC + SCIM works with Entra ID), audit, export and deletion.
- **What matters by size:**
  - **Micro firms only need a real DPA and real terms.**
  - 20–50-person firms add EU hosting, installed backups and an invoiceable entity.
  - 200+ add a pen test, insurance and a continuity plan.
- **Quote:** *"Your code is more careful than half the vendors I approve; your paperwork is less than any of them.
  I can't audit code, I audit documents."*

**Skeptic and competitor analyst.**

- **Why firms won't buy:**
  - unverified accuracy;
  - models that cover only 40–70% of the value;
  - a €300 NormaBase licence plus an engineer's Saturday;
  - an empty Library;
  - no GAEB;
  - vendor trust.
- **What is real:** the change report, traceability and federation.
- **What is cosmetic for buyers:** rules-as-data, cloud, share links, co-editing.
- **Where not to play in year 1:** UK QS and DACH. **The best chance** is ex-Yugoslav BIM-using design and
  structural firms of 5–30 people.
- **Kill criteria** are in section 15.
- **Quote:** *"Your real competitor is a €300 licence bought in 2014 and an engineer's Saturday."*

### Insights that every persona shared

1. **"Test it on my finished project against my own BoQ."** All four buyers, the BIM manager, the reseller and the
   account executive asked for this independently. It is the sales motion, the validation plan and the main
   marketing content at once.
2. **The change report is why people pay.** Traceability is why they trust it.
3. **Viewers and approvers must not cost money.** Three buyers raised this unprompted.
4. **Someone has to set up the firm's rules the first time.** Every buyer said they would not do it alone from
   documentation, so setup is a service to sell (or bundle) rather than a cost to hide.
5. **A DPA and real terms are blockers at every size**, even micro firms. Bosnia itself is not the problem;
   "one server and one person" is.
6. **Language is local:** ijekavian for BiH and Montenegro, ekavian for Serbia, Croatian for Croatia, German for
   DACH.

**Next actions.**

1. Use the quotes as hypotheses in the interview script (section 16), not as facts.
2. Prioritise the six shared insights over any single persona's view.

---

## 5. Usage model

How the product will really be used, from the end-user, buyer and BIM-manager personas [estimated].

| Segment | Who logs in | How often | What grows | What it means for pricing |
|---|---|---|---|---|
| Balkan micro office (2–5) | 1 producer (junior or owner), owner checks; investor opens a share link on a phone | Bursts of 2–3 weeks per project, then nothing | Projects and **revisions** (investors, banks); the firm's own rules | Seats are flat at 1–2. Value grows with projects and re-runs. Bursty use suits a **Project Pass** |
| Balkan/HR small firm (10–30) | 1–2 producers daily at tender time (4–6 weeks a year), project lead 2–3 times per project, junior at crunch time, owner via PDF or link | Daily at tender time, ~2 h in a quiet week | Projects, model versions, item texts | 2–3 editors, 5–10 active projects |
| DACH practice (10–50) | 2 AVA staff daily at tender time; BIM coordinator weekly (rules, model questions); 4–6 architects occasionally; partner approves | 8–10 tender rounds a year, 2–3 model versions each | Projects and model versions; **the rule library becomes the office standard** (lock-in) | 3 editors + free reviewers; projects are the meter |
| UK QS (5–30) | 3–4 senior QSs weekly in cost planning, 2 juniors answering questions, 1 library owner, director approves | 20–25 live jobs, 3–5 revisions each | Projects first, then people | 5–6 editors; Studio + extra editors, or Team |
| Mid-market (50–500) | ~15 producers (cost managers, BIM coordinators), 20–30 leads approving, clients viewing | ~60 active projects × 4–8 IFC drops | Projects, geography (DE/PL rules), data | Producers + projects; free approvers are mandatory |

**Usage facts to design for:**

- **Model coverage.** The model covers ~60–70% of BoQ value and 30–40% of lines in architectural BoQs (BIM
  manager). Manual lines are always part of the job, so never price on "% automated".
- **Parse times.** A first run of 10–15 minutes is acceptable once per model version. Several a day, or 30+
  minutes on 2 CPUs, sends people back to Excel. **A notify-when-done email** and a sample to explore while
  parsing protect the first session.
- **Processing load.** Expected use is ~45–60 processing minutes per active project per month (fact base).
  Processing caps are set at ~3× that, so no honest customer ever meets one.

**Next actions.**

1. Watch the admin console funnel for the activation and habit events (section 14) from the first design partner
   on.
2. Before L, measure parse time of a typical 150–300 MB Archicad/Revit model on the pilot's workers. If it is
   over 20 minutes, give the queue worker more CPUs before launch: it is cheap.

---

## 6. Pricing and packaging

### 6.1 Round-table decisions

The panel debated four decisions. Each records the options, the disagreement, the decision and why the winning
argument won.

**Decision 1: the value metric.**

- **Options:**
  - per seat;
  - per firm (flat);
  - per active project;
  - per usage (processing minutes or credits);
  - per BoQ run;
  - hybrid.
- **The seat test.**
  - The fact base and every buyer agree that BoQs are produced by 1–3 people per firm, with more people
    reviewing and viewing.
  - About 62–70% of European practices are one-person [sourced: ACE 2024,
    https://build-up.ec.europa.eu/en/resources-and-tools/publications/ace-2024-sector-study].
  - The average German office has 4.4 people [sourced: BAK,
    https://bak.de/wp-content/uploads/2021/06/BAK-Mitgliederbefragung-2018-Endfassung.pdf].
  - **Seats are the wrong primary metric.** They would price most firms at the floor. They would also make
    mid-size firms ration exactly the reviewers and approvers whose clicks on "How it is calculated" create
    trust (Joost, Katrin and the PM all said this).
- **Disagreements:**
  - The account executive and the UK QS were comfortable with a per-user anchor ("£40/user/month"), because
    CostX buyers think in seats.
  - Milan and the CFO preferred per project ("this project pays for it"; the cost can be passed to the
    investor).
  - The skeptic warned that the volume of active projects in small firms is low.
- **Decision:** a hybrid. **One subscription per firm, tiered by active projects, with a small bundle of editor
  seats; viewers and approvers are free.**
  - Processing minutes are a hidden fair-use cap.
  - Per-run pricing is excluded (D50).
  - A one-off **Project Pass** gives the per-project buyers their way in.
- **Why it won:**
  - **Value:** active projects grow with the value received (projects under management, each saving
    re-measuring).
  - **Cost:** they track the only real cost (storage and compute per live project).
  - **Easy to predict:** "how many jobs do we have on the go".
  - **Release valve:** archiving a project frees capacity without deleting anything. This is already built.
  - Editor seats stay as a **secondary fence**, so the CostX habit of comparing per-seat prices still finds a
    number.
- **Rejected:**
  - Per seat as the primary metric: it penalises collaboration and the 1-person majority.
  - Flat: a 4-person office and a 50-project firm would pay the same.
  - Usage/credits: unpredictable, it punishes big MEP models, and the cost is trivial anyway.
  - Per BoQ run: it taxes the core loop, and D50 forbids it.

**Decision 2: how many tiers.**

- **Proposals:**
  - The PM proposed 3 paid tiers (Professional / Team / Enterprise).
  - The pricing strategist proposed 4 (Solo / Studio / Team / Enterprise) plus a pass.
  - The CFO warned that a cheap Solo tier is limited by founder time, not by demand.
- **Decision:**
  - **Solo, Studio, Team and Enterprise, plus the Project Pass.**
  - Solo is **self-serve only.** Setup help is a paid add-on, never included.
- **Why it won:**
  - 62–70% of the market is solo, and a firm with 1 producer will not buy a 3-editor plan.
  - Making Solo support-free answers the CFO's objection.

**Decision 3: price points, trial and freemium.**

- **The evidence:**
  - Willingness to pay converged on **€150–250 a month for a small team** in DACH and the UK (Katrin, Priya, and
    the CFO's 3-month payback ceiling of €325–395).
  - In the Balkans it converged on **€25–70 a month** (Milan, Dragan, and the CFO's €120 ceiling).
  - Competitor anchors (below) put Studio at or under one seat of NOVA AVA+BIM, ORCA Professional, BEXEL Manager
    or Autodesk Takeoff.
- **Trial:**
  - The PM wanted a marketed Free tier as a viral loop (watermarked share links).
  - The pricing strategist wanted a reverse trial, with Free only as a parking state.
  - The CFO wanted Free capped by cost.
  - **Decision: a 30-day reverse trial on Studio, then Free** (1 project, watermark, no human support).
  - It won because a firm needs about 3–4 weeks to run a real model, build its office standard and compare
    against a hand BoQ. 14 days is too short; Priya and Milan both asked for 30.
- **Founding pricing:**
  - The CFO proposed 30–35% off for 12 months.
  - The strategist proposed 40% for 24 months.
  - The account executive proposed €0–500 design partners.
  - **Decision:** 5 design partners free for 6 months, then 15 founding firms at 40% off for 24 months.
  - It won because the evidence they hand over (an accuracy comparison against their own professional BoQ)
    cannot be bought, and is worth more than the discount.

**Decision 4: sales motion.**

- **The disagreement:**
  - The seller context says "EU first".
  - The skeptic said not to play in DACH or the UK in year 1.
  - The account executive wanted DACH as priority 2 with paid pilots.
  - The growth lead wanted DACH content only.
- **Decision:**
  - The **Western Balkans and HR/SI as the beachhead**, founder-direct in BCS.
  - **DACH as a gated second wedge**: 2–3 paid proof pilots from about L+60, only once the DPA and EU hosting
    exist and a German UI is at least underway. GAEB is built on the first signed LOI.
  - The UK is inbound only.
  - Mid-market is inbound only, after security pack (b).
- **Why it won:**
  - Every DACH persona (buyer, BIM manager, IT) named blockers the product cannot clear in the next 90 days.
  - In the Balkans the blockers are only paperwork and wording.
  - **This conflicts with the seller context's "EU first".** HR and SI are EU and in the beachhead, but the large
    EU markets come second.

### 6.2 Tier table

| Plan | Target customer | Monthly (EUR / USD) | Annual (EUR / USD) | Editors (`seats`) | Active projects | Max file | Models per BoQ | Processing min/mo (cap) | Company presets per kind | Audit retention | Approval workflow | Export watermark |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Free** (default; after trial) | Evaluators, students, link recipients | €0 | €0 | 1 | 1 | 50 MB | 2 | 60 | 1 | 30 d | off | **on** |
| **Solo** | 1 producer: owner or senior engineer; self-serve | €79 / $92 | €790 / $925 | 1 | 5 | 200 MB | 3 | 500 | 3 | 90 d | off | off |
| **Studio** (core) | Design firm 3–30 with 2–3 producers + reviewers | €199 / $233 | €1,990 / $2,330 | 3 | 10 | 300 MB | 6 | 2,000 | unlimited | 365 d | **on** | off |
| **Team** | Cost/BoQ team of 5–10 + leads; QS consultancy | €499 / $584 | €4,990 / $5,840 | 10 | 40 | 500 MB | 12 | 8,000 | unlimited | 730 d | on | off |
| **Enterprise** | 50+ staff, multi-office, procurement | — | from €12,000 / $14,000 | custom | unlimited | custom | unlimited | custom | unlimited | unlimited | on | off |
| **Project Pass** (a pass, 60 days) | One tender; firms that outsource BoQs | €249 / $291 one-off | — | 2 | 1 | 300 MB | 6 | 1,000 | 1 | 90 d | on | off |

**All paid plans:**

- `viewerSeatsFree` is on.
- `approverSeatsFree` is on from Studio up (Solo has no approval workflow).
- `shareLinks` is on everywhere; Free share pages carry the "Made with boqlet" note, which is already built.
- `ownedOrgsPerUser` is 1 on Free, Solo, Studio and Pass, and 2 on Team.

**Fences that need code** (everything else above is configuration in the admin console):

- **SSO and SCIM cannot be gated.** They are not entitlement keys, so today every org can use them. Leave them
  open for now; the security story sells better than the gate.
- **Self-serve purchase of add-ons.** Today an add-on is a per-org override that the admin sets, which is fine
  under manual billing.
- **Regional price levels in self-serve checkout.** Without them, use non-public plans that the admin assigns
  (a built feature).
- **Education verification.**

**Add-ons:**

| Add-on | Price | Notes |
|---|---|---|
| +5 active projects | €39/mo (W. Balkans €19) | Solo and Studio. Team: +10 for €59/mo. Set as a per-org override |
| Extra editor | Studio €39/mo, Team €29/mo | Viewers and approvers stay free. Lets a 5-producer QS firm stay on Studio (€277/mo) |
| **Office-standard setup** | Quick start (2 h, remote) €290; Full (rules, codes and item texts from the firm's last 2 BoQs, first BoQ together) €990; W. Balkans €150 / €490 | Turns the 2–6 founder hours into revenue. **Free for design partners and founding firms** |
| Rulebook pack (market starter: rule set + classification + dictionary) | €390 one-off + €90/yr updates | **Own or partner-authored content only**: no DIN, VOB, NRM, ÖNORM or CSI text (rule 8). A partner author gets 70% |
| Pass extension | €99 per 30 days | Uses the built pass mechanism |
| Priority support (next-business-day SLA, quarterly review) | €99/mo | Included in Enterprise |
| Pricing module | €49/mo on Studio, included in Team | Built and optional. **Leave it out of the pitch**; sell it only when asked |

**Enterprise / custom offer:**

- From €12,000 a year, invoiced annually against a PO, net 30.
- Includes:
  - SSO required for the org;
  - a signed DPA with SCCs;
  - EU hosting stated in writing;
  - a 99.5% SLA in office hours with next-business-day response;
  - a named deputy administrator;
  - source-code escrow on request (~€1–2k/yr, passed on at cost);
  - a full export at any time.
- A **paid proof-of-concept** (8 weeks, €2,500–4,500, credited to year 1) precedes it. That is under the €5k a
  mid-market director can sign without procurement (Joost).
- Do not sell Enterprise before security pack (b) in section 13 is done.

### 6.3 Discounts, trials, founding and regional pricing

**Annual billing:**

- 2 months free (~17%).
- Monthly billing exists but is not promoted.
- Above €1,500 a year, the firm pays by invoice and bank transfer, net 14 (net 30 for Enterprise).

**Reverse trial:** every new org gets 30 days of Studio, then drops to Free. Set it in the admin console:
`trialPlanId` = Studio and `trialDays` = 30 on the default plan. The emails 7 days and 1 day before the end are
built.

**Design partners (first 5 firms):**

- **What the firm gets:** Studio (or the Balkan Studio level) free for 6 months, then the founding price. Full
  setup is free.
- **What the firm gives:**
  - one finished project's IFC models and the BoQ they issued;
  - permission to publish an anonymised accuracy comparison, whatever it shows;
  - three 30-minute feedback calls;
  - a case study and one reference call.

**Founding firms (next 15):**

- 40% off list (or off the Balkan level), annual prepayment, the price locked for 24 months.
- Setup is free.
- In return: a logo or quote, 2 reference calls, anonymised accuracy figures, and feedback calls.
- Put them on their own plan version (`v1-founding`) so the lock is automatic.
- Close the offer at 20 firms or on 30 June 2027, whichever comes first.

**Western Balkans level (−50%):**

- **Who:** billing countries BA, RS, ME, MK, AL and XK.
- **Who doesn't:** Croatia and Slovenia pay the EU list price, with the founding discount open to them.
  - This is **an assumption to validate.** Ana's firm suggests Croatian willingness to pay sits between the two
    levels.
  - If HR/SI interviews say €199 is a no, add a −30% "CEE" level.
- **Arbitrage control:**
  - Eligibility is set by the billing country, checked against a local company ID (JIB/PIB) and invoice address.
  - Sold by invoice or reseller only until Paddle supports per-country prices.
  - A DACH firm would need a Balkan entity to qualify; a Balkan firm doing BoQs for foreign clients pays Balkan
    rates, which is accepted.

**Project Pass:**

- €249, or €99 in the Balkans.
- It is deliberately **below one outsourced BoQ** (€360–750 in Croatia [sourced:
  https://www.emajstor.hr/cijene/izrada_popisa_gradzevinskih_radova]).
- It is also the cleanest "try it on a live tender" offer.
- The pass fee is credited if the firm subscribes within 30 days.

**Education:** free Solo-level orgs with the export watermark on, for verified students and faculties of civil
engineering and architecture (Belgrade, Sarajevo, Banja Luka, Zagreb, Ljubljana). Verification by hand, through
a faculty contact.

**Price increase path:**

- **When:** after validation (3 published comparisons, 10+ paying firms, and a German UI or GAEB).
- **What:** publish plan v2 at **+25% for new customers**.
- **Existing customers:**
  - They keep their version for 12 months.
  - Then they move to the new list minus 15%, with 90 days' notice, at an annual renewal.
  - At most one increase in any 12 months.
- **Founding firms** keep their full 24-month lock.
- **Mechanics:** plan versions with "at renewal" or "never" are built. Note that "at renewal" needs a payment
  provider's period end; under manual billing the admin moves orgs by hand.

### 6.4 Unit economics [estimated]

Assumptions:

- Paddle as merchant of record at 5% + €0.50 per transaction [sourced: https://www.paddle.com/pricing].
- Infrastructure at €0.50 per active project per month, at the plan limit (fact base, upper bound).
- Onboarding valued at €50/h of founder time.
- Fixed costs of ~€500/month:
  - platform €150–300;
  - EU representative ~€100;
  - accountant ~€100;
  - insurance and legal, amortised.

| Per customer, annual list | Solo | Studio | Team | Studio, W. Balkans (bank invoice) |
|---|---|---|---|---|
| Revenue | €790 | €1,990 | €4,990 | €990 |
| Payment cost | €40 (Paddle) | €100 (Paddle) | €250 (Paddle) | ~€15 (incoming SWIFT/bank fee) |
| Infrastructure (at plan limit) | €30 | €60 | €240 | €60 |
| **Gross margin** | **91%** | **92%** | **90%** | **92%** |
| Onboarding, year 1 | 1 h self-serve help = €50 | 4 h = €200 | 6 h = €300 | 4 h = €200 |
| Gross margin incl. year-1 onboarding | 85% | 82% | 84% | 72% |
| Contribution per month after year 1 | **€60** | **€153** | **€375** | **€76** |
| Through a reseller at 35% / 25% margin | — | — | — | ~€49 / ~€57 |

**Break-even** (fixed costs + founder salary, using the contribution after year 1):

| Mix | Blended contribution/mo | €3,000/mo founder | €5,000/mo founder |
|---|---|---|---|
| A. EU list: 50% Solo, 40% Studio, 10% Team | €129 | **28 firms** | **43 firms** |
| B. Year-1 realistic: 60% mix A + 40% W. Balkans at half price | ~€103 | **35 firms** | **54 firms** |
| C. Everyone on founding prices (−40%) | ~€75 | 47 firms | 74 firms |

- **The binding constraint is founder hours, not margin.** Five new firms a month means 10–30 h of onboarding.
- That is why:
  - Solo gets no human support;
  - setup is priced;
  - the Balkans move to a reseller from month 3.
- **Salary figures:** if the founder's €3,000 or €5,000 is net take-home, BiH employer contributions raise the
  gross. Check with the accountant.

**Next actions.**

1. Configure Free, Solo, Studio, Team and the Pass in Admin › Plans with the values above.
2. Add a non-public plan for each W. Balkans level and a `v1-founding` version.
3. Set the 30-day trial on the default plan only when public sign-up opens (at L).
4. Publish a pricing page that shows Studio first, with annual prices as the default.

---

## 7. Competitive landscape

### 7.1 Comparison

| Product | IFC-native | Cloud | Firm-owned, versioned rules | Traceability | Change report between model versions | 2D take-off | Tender formats | Price (list) |
|---|---|---|---|---|---|---|---|---|
| **boqlet** | Yes (309 files, 30 tools) | Yes | **Yes**, with questions and logged decisions | Formula + values + elements, both ways, in 3D | **Line by line**, answers carried | No | Excel round trip, CSV, PDF, IFC4; **no GAEB/ÖNORM** | Studio €1,990/yr |
| RIB CostX | Import + Model Maps | No (desktop) | Per-user Model Maps | Strong | Revision compare | **Yes** | NRM via workbooks | contact sales; third-party $3–10k/user/yr [sourced: https://saasrat.com/products/costx] |
| NOVA AVA + BIM add-on | Add-on | **Yes** | Templates | Partial | Not confirmed | No | **GAEB** | €49–129/mo + €40/mo BIM, per user [sourced: https://www.nova-ava.de/preise/] |
| ORCA AVA | IFC Basic from Professional | No | Templates | Partial | Not confirmed | No | **GAEB** | €828–2,388/yr [sourced: https://www.ki-syndikat.de/ava-software-vergleich/] |
| BEXEL Manager (Belgrade) | Yes | Desktop + CDE | Per-project cost breakdown structures | Element-linked | Yes (unverified) | No | Excel | €480–2,400/user/yr [sourced: https://www.capterra.co.uk/software/185992/bexel-manager] |
| ACCA PriMus IFC | Yes | via usBIM | Rulesets | Partial | Model-change update | Partial | Italian formats | third-party ~€19/mo [sourced: https://www.techjockey.com/detail/primus-ifc] |
| Autodesk (Forma) Takeoff | RVT first | Yes | Per-project packages | Yes | Partial | **Yes** | No | ~$1,250–1,290/user/yr [sourced: https://www.buildvisionai.com/compare/buildvision-vs-autodesk] |
| Solibri Office Advanced | Yes (ITO) | No | ITO templates | Model-checking grade | No | No | No | €2,109/yr [sourced: https://store.solibri.com/] |
| Kreo (2D, AI) | Export only | Yes | No | Drawing marks | No | **Yes** | No | €90–220/user/mo [sourced: https://www.kreo.net/pricing] |
| Radimpex NormaBase (Balkans) | **No** | No | 20k+ GN norms shipped | None | No | No | Serbian *predmer*, *situacije* | ~€300 licence [sourced: https://radimpex.rs/en/normabase/about] |
| Excel + Revit/Archicad schedules (+ Dynamo) | n/a | any | In people's heads | **None** | Manual | Manual | Anything | €0 marginal |
| Outsourcing a BoQ | n/a | n/a | The freelancer's | None | Pay again | Yes | Local | €360–750 per BoQ [sourced: https://www.emajstor.hr/cijene/izrada_popisa_gradzevinskih_radova] |

Third-party prices are aggregator estimates. CostX, iTWO, Cubicost, CATO and NEVARIS publish none. Before quoting
them in a sales conversation, confirm them with a reseller.

### 7.2 Positioning gap

1. **IFC tools are desktop and closed; cloud tools are 2D or Autodesk-centric.**
   - Only NOVA AVA (+€40 BIM add-on) and usBIM combine a browser, IFC and BoQs, and both are tied to their own
     ecosystems (DACH AVA, Italian price lists).
2. **No competitor markets measuring rules as the firm's versioned data with a question workflow and logged
   decisions.** Competitors keep per-user mapping files (CostX Model Maps, PriMus rulesets, Solibri ITO).
3. **Traceability and version change reports are weak or locked to a seat.** A share link that shows the formula
   and elements to a client without an account has no equivalent.
4. **Incumbents are tied to one market's standard** (GAEB/VOB, NRM, .bc3, Italian lists, GN norms). Swappable
   classifications suit firms that work across borders: CEE and Balkan firms working for DACH and Scandinavian
   clients.
5. **In the Balkans**, BEXEL is the only serious IFC 5D tool, and it targets BIM managers and contractors. The
   design engineer who writes the *predmjer* is unserved by IFC tools.

**The position:** *the traceable BoQ from the model, kept current through every design change.* It is the step
before AVA or CostX, not a replacement for either.

### 7.3 Threats over 12–24 months (skeptic) and responses

| Threat | Likelihood | Response |
|---|---|---|
| AVA vendors add model-version compare (NOVA already sells IFC at €40/mo) | High | Win on traceability depth, questions and firm-owned rules. Integrate (Excel now, GAEB later) instead of competing on AVA |
| Nemetschek joins Archicad → Solibri → AVA; Autodesk bundles Takeoff into the AEC Collection | Medium | Vendor-neutral, cross-tool federation; mixed-tool firms are common in CEE |
| BEXEL launches a light cloud *predmer* tier | Medium | Speed to references in the region; never partner with BEXEL; the chamber CPD channel first |
| AI take-off from drawings removes "you need a model" | Medium-high | The traceability and liability story ("a number you can defend"); later, AI name proposals stay opt-in and never auto-applied (D154) |
| Open source (Bonsai, IfcOpenShell, free IFC→Excel sites) | Medium | Contribute fixes upstream; the value is the rules, questions, versions and report, not the parse |

**Next actions.**

1. Ask one DACH and one UK reseller for real CostX and NEVARIS quotes before using them in sales material.
2. Check BEXEL's current cloud offer monthly.

---

## 8. Positioning and messaging

**One-liner:** **"Bills of quantities from IFC models. Every number shows its work."**

**Sub-line:** "Measure your model your firm's way, re-run it in minutes when the design changes, and defend every
line."

**Category:**

- Own **"traceable BoQ"**. Nobody uses the term, and it is the claim a reviewer cares about.
- Rank for **"IFC quantity takeoff"** (search demand, openBIM audience).
- Avoid "5D BIM", which is BEXEL/iTWO territory and implies a cost database boqlet doesn't have.

**Value proposition per segment.**

| Segment | Message (in their language) | Proof to show |
|---|---|---|
| Balkan design office (BA/ME, ijekavian) | "Predmjer i predračun iz IFC modela, sa formulom za svaku stavku. Investitor promijeni projekat, a novi predmjer imate za par minuta." | Their finished project against their own *predmjer*; the change report |
| Serbia (ekavian) | "Predmer i predračun iz IFC modela, sa formulom za svaku stavku. Nova verzija modela, novi predmer za par minuta." | Same |
| Croatia | "Troškovnik iz IFC modela, s formulom za svaku stavku. Nova verzija modela, novi troškovnik za nekoliko minuta." | Same; a Croatian-wording export |
| DACH architect / AVA | "Mengen aus dem IFC-Modell, prüfbar bis zum Bauteil, nach Ihren eigenen Aufmaßregeln. Der Schritt vor Ihrer AVA." | A settled LV against boqlet; the change report after a design change |
| UK QS | "Make the third design revision cost half a day, not two. Every quantity traceable to the elements; every assumption a question, not a guess." | An issued BoQ against boqlet; "complements CostX" |
| Mid-market digital lead | "Your measurement standard as versioned data, not in one estimator's head. Free reviewers, SSO, audit log." | A paid PoC with written criteria |
| BIM manager (influencer) | "Find out if your IFC export is good enough for quantities before the QS tells you." | The free readiness check; IDS files; export settings |

**Key messages (in order):**

1. **Check it, don't trust it:** every number shows its formula, values and elements.
2. **The second BoQ is the cheap one:** answers and edits carry over, and the change report shows what moved.
3. **It asks instead of guessing,** once, and remembers.
4. **Your rules, your codes, your words**, as data your firm owns, with an Excel round trip.
5. **Plain about what it does:**
   - it measures what is modelled;
   - you add the rest;
   - a qualified person approves (D07).

**Never claim:**

- compliance with any standard;
- "fully automatic";
- accuracy figures beyond what has been published;
- GAEB, a German UI or 2D take-off before they exist.

**Objection handling.**

| Objection | Answer |
|---|---|
| "Is it accurate?" | "Don't believe me: give me a finished project and the BoQ you issued. In a week you get ours with every difference explained as a model issue, a rule difference or our bug. Here are the comparisons we have published." |
| "Our models are bad." | "That's why it asks instead of guessing. The question list doubles as a quality report for your designers, and the readiness check tells you in a minute." |
| "No GAEB / ÖNORM." | "Today the hand-over is Excel, which ABK, ORCA and NOVA read. GAEB is built for the first DACH firm that signs; be that firm." Never give a date you can't keep. |
| "No German UI." | "Your item texts, codes and dictionaries are your own data in German, and the name dictionaries include German. The interface follows the first DACH customers." |
| "No 2D take-off." | "On purpose: boqlet is for what is modelled. Keep Bluebeam or CostX for drawings; manual lines carry the rest." |
| "You are one person in Bosnia." | "You are never locked in: rules, codes and dictionaries go to Excel, the whole org exports as a zip at any time, and BoQs export to Excel and IFC. For annual contracts: escrow and a named deputy administrator." |
| "GDPR / where is our data?" | "EU data centre [name], a DPA with SCCs, an EU representative, encrypted backups, MFA and SSO, and the operator sees metadata only, never project content. Here is the trust page." |
| "We have CostX / ORCA / NormaBase." | "Keep it. boqlet does the model measuring and the re-measuring after each change; the result goes into your tool by Excel." |
| "Too expensive." | "One outsourced BoQ costs €360–750; a Project Pass costs €249. One revision saved pays a month of Studio." |
| "We'll script it in Dynamo / Excel." | "You can, and then you maintain it. It covers one authoring tool, and nobody can trace a number. Here your rules are data your team edits." |

**Next actions.**

1. Rewrite the landing hero around the one-liner.
2. Add a "What it doesn't do (yet)" block with the honest list, which the existing "General notes" section already
   starts.
3. Add ijekavian and Croatian wording variants to the BCS catalogue before the first Croatian or Bosnian design
   partner sees an export.

---

## 9. Sales playbook

### 9.1 Motion per segment

The founder has about **20 hours a week for selling**; product and onboarding take the rest.

| Segment | Motion | Founder hours/week | Champion → signer | Cycle | First-year deal |
|---|---|---|---|---|---|
| W. Balkans + HR/SI (beachhead) | Founder-direct in BCS, then a reseller from month 3 | 8 | Senior engineer → owner (*direktor*) | 2–6 weeks | €400–1,200 |
| DACH 10–50 (from ~L+60) | Founder-assisted: warm intros and referrals → demo → paid proof pilot | 5 | BIM manager or AVA lead → managing partner | 8–14 weeks | €2,000–6,000 |
| UK QS | Inbound only: content, then a trial and a 30-minute demo on their model | 2 | Senior QS → director | 6–10 weeks | £2,000–6,000 |
| Micro/solo (all markets) | Self-serve after Paddle; one monthly group onboarding webinar | 1 | Owner | Days | €790 |
| Mid-market 50–500 | Inbound only; at most one paid PoC in 2027 | 1 | BIM / digital lead → partner, IT, procurement | 6–12 months | €12,000–25,000 |
| Content and LinkedIn (all segments) | | 3 | | | |

### 9.2 Funnel stages and volumes [estimated]

| Stage | Balkans (warm, own language) | DACH/UK (cold) |
|---|---|---|
| Contact → reply | 20% | 8% |
| Reply → discovery call (20 min) | 70% | 60% |
| Call → demo on their model | 80% | 70% |
| Demo → proof pilot | 50% | 40% |
| Pilot → paid | 70% | 65% |
| **Contact → paid** | **~3.9%** | **~0.9%** |

- **15 paying firms by June 2027** (10 Balkan/HR/SI, 4 DACH, 1 UK) needs:
  - about **260 Balkan contacts**;
  - about **450 DACH/UK contacts**, half of them as warm intros;
  - about **50 demos** and **25 pilots**.
- That is **~120 contacts a month** for 6 months, or 1.5–2 h a day of prospecting.
- **30 firms is not reachable solo.** It needs the reseller, self-serve Solo and webinars, one-to-many.

### 9.3 The proof pilot ("Proof on your project")

**What the firm provides:** the IFC models of one **finished** project and the BoQ they issued (Excel).

**What the founder does** (2–6 h):

1. Encodes their measuring conventions **from their own past BoQ**, never from DIN or NRM text.
2. Imports their item numbers and texts as a classification. The client-BoQ import is built.
3. Runs the models.

**Success criteria, agreed in writing before starting:**

| # | Criterion | Target |
|---|---|---|
| 1 | Quantity agreement | Items covering **≥80% of BoQ value within ±3%**, or the deviation explained and accepted |
| 2 | Effort | First BoQ from the model in **≤1 working day** of the firm's own time |
| 3 | Revision | Re-run on a revised model plus change report in **<1 hour** |
| 4 | Explainability | The champion can explain any line to their partner from "How it is calculated" |
| 5 | Fit | Export accepted in their template (Excel) |

**Price:**

| Who | Price |
|---|---|
| Design partners | free |
| Founding firms | free with an annual commitment |
| Otherwise, DACH/UK | €1,500–2,500 |
| Otherwise, Balkans | €300–500 |
| Mid-market PoC | €2,500–4,500, 8 weeks, 3 projects |

Paid pilots are 100% credited to year 1 if the firm converts within 30 days.

**Variance table:** this is the deliverable. It lists their quantity, boqlet's, the delta and the reason
(model / rule / boqlet bug) for every line.

- Open the review meeting with the **largest** deviation and its explanation.
- Every boqlet bug found is fixed before the next pilot and logged (B-17).

### 9.4 Demo flow (25 minutes)

Pre-parse everything: a 200 MB model takes ~9 minutes even on 12 cores, so **never parse live**.

| Minute | Step | What to say and show |
|---|---|---|
| 0–3 | Pain | "How long did your last tender BoQ take? And when the structure changed?" |
| 3–6 | Models | A federated architecture + structure pair: one BoQ, nothing counted twice; 309 files from 30 tools tested |
| 6–10 | Questions | An unknown type name and a wall with two thicknesses. Answer one, promote it to a firm default: "It asks once and remembers" |
| 10–16 | Sheet | Open a concrete line → "How it is calculated" (formula, values, elements) → 3D and back. Add a manual line for site setup. Switch the classification: **no quantity moves** |
| 16–20 | New version | Upload v2 (pre-parsed), re-run with answers carried over, open the Changes tab |
| 20–23 | Hand-over | Excel export → edit a cell → import back; open the share link on a phone in a private window: "your client sees this, no account" |
| 23–25 | Close | Switch to the Duplex: "This one matches a hand-made BoQ line for line. Let's do the same with yours." Ask for one finished project's IFC and BoQ |

**Second meeting:** the variance table on their project. Opening a prospect's model live without having run it
first is never safe.

### 9.5 Outreach templates

**A. Balkan design-office owner (BCS, ijekavian; switch to "predmer" for Serbia and "troškovnik" for
Croatia):**

> **Naslov:** Predmjer iz IFC modela, provjerljiv stavku po stavku
>
> Poštovani gospodine X,
>
> koliko vam treba da ponovo uradite predmjer i predračun kad investitor izmijeni projekat?
>
> Razvio sam u BiH alat boqlet: iz IFC modela (ArchiCAD, Revit, Allplan) pravi predmjer po *vašim* pravilima
> obračuna i sa vašim pozicijama, a za svaku stavku pokazuje formulu, vrijednosti i elemente u 3D. Kad dođe nova
> verzija modela, odgovori se prenose i odmah vidite šta se promijenilo.
>
> Tražim pet biroa da besplatno uporedimo jedan vaš završen projekat s predmjerom koji ste predali. Može kafa ili
> 20 minuta online?
>
> [Ime], boqlet (booqlet.com)

*Gloss: How long does it take you to redo the BoQ when the investor changes the design? I built boqlet in BiH:
from IFC it makes the BoQ by your measuring rules and your items, and shows formula, values and elements in 3D
for every line. With a new model version, answers carry over and you immediately see what changed. I'm looking
for five offices to compare, free, one finished project with the BoQ you issued. Coffee or 20 minutes online?*

**B. DACH architecture partner (German):**

> **Betreff:** LV-Mengen aus dem IFC-Modell, prüfbar Zeile für Zeile
>
> Guten Tag Frau X,
>
> wie viele Stunden kostet Sie die Mengenermittlung, wenn sich nach der Kostenberechnung die Planung ändert?
>
> boqlet ermittelt Mengen direkt aus IFC (Archicad, Revit), nach Ihren eigenen Aufmaßregeln, und zeigt zu jeder
> Menge Formel, Werte und Bauteile im 3D-Modell. Bei einer neuen Modellversion werden Ihre Antworten übernommen
> und ein Änderungsbericht zeigt Position für Position, was sich bewegt hat. Die Übergabe an Ihre AVA erfolgt
> heute per Excel.
>
> Ich suche drei Büros, die ein abgeschlossenes Projekt mit ihrem eigenen LV vergleichen lassen. Hätten Sie
> nächste Woche 20 Minuten?

*Gloss: How many hours does quantity take-off cost you when the design changes after the cost estimate? boqlet
takes quantities straight from IFC by your own measuring rules and shows formula, values and elements in 3D.
With a new model version your answers carry over and a change report shows what moved. Hand-over to your AVA is
Excel today. I'm looking for three offices to compare a finished project with their own LV. 20 minutes next
week?*

**C. UK QS director (English):**

> **Subject:** Re-measuring after every model drop
>
> Hi X,
>
> when the design team issues revision C, how much of your take-off gets rebuilt by hand?
>
> boqlet measures IFC models to *your* rules, asks about anything ambiguous instead of guessing, and gives a
> line-by-line change report against the last version, with every quantity traceable to its elements in 3D. It
> sits next to CostX, not instead of it.
>
> Would you test it on a past job against the BoQ you issued? I'll do the setup.

**Follow-up (day 5–7, any language):**

> "One concrete offer: send me the IFC model and the issued BoQ of one finished project. Within a week you get
> ours back with every difference explained: model, rule or software. If it isn't useful, it cost you nothing."

**LinkedIn connection note (≤300 characters):**

> "I build boqlet, a tool that makes BoQs from IFC models with a formula behind every line. I'm comparing it
> against real, finished projects with a few offices in [country]. Would yours be interested?"

### 9.6 Procurement, security and invoicing

**Trust page** (one page, linked from the footer and every proposal). It states:

- the data centre and country;
- encryption in transit and at rest;
- backups (frequency, retention, date of the last restore test);
- MFA, SSO (OIDC) and SCIM;
- audit log;
- **"the operator sees metadata only, never project content"** (true, BR-57);
- the subprocessor list;
- export and deletion;
- a 72-hour breach-notification promise;
- the contracting entity;
- a security contact.

**Answer bank:**

- Keep a pre-filled document of ~80 standard questions (CAIQ-lite / VDA-ISA-lite headings).
- Answer "No" honestly where true, with the compensating control and a roadmap date. A false "Yes" on SOC 2
  kills the deal later.
- The engineering is genuinely strong, and the IT persona said so:
  - Argon2id;
  - TOTP;
  - OIDC with PKCE;
  - tenant-isolation tests;
  - 5-minute signed URLs;
  - parsers without storage keys.
- Write those up in a TOMs annex (technical and organisational measures).

**Documents per deal size:**

| Deal size | Documents |
|---|---|
| Micro | Terms, privacy notice, DPA + SCCs |
| 20–50 | Add the TOMs annex, the backup policy with a recorded restore, the SLA one-pager |
| 200+ | Add the pen-test report, insurance certificates, continuity plan and escrow (section 13) |

**Invoicing:**

| Case | How |
|---|---|
| Card / self-serve | Paddle as merchant of record: it is the seller, handles EU/UK VAT and issues compliant invoices |
| Annual by bank transfer | EUR invoice from the BiH entity, without PDV for a foreign business customer (BiH VAT Law Art. 15, place of supply at the recipient's seat [sourced: https://unija.com/bs/oporezivanje-usluga-u-bih-sta-svaki-obveznik-mora-znati/]), with the note "reverse charge: VAT to be accounted for by the recipient" and the customer's VAT ID checked in VIES. Net 14 (net 30 for a PO) |
| BiH customers | A domestic invoice in KM or EUR; PDV only once registered (threshold BAM 100,000 [sourced: https://roedl.com/insights/vat-guidelines/bosnia-and-herzegovina-rate-registration-declaration-requirements]) |
| Serbia, Montenegro, North Macedonia | Direct EUR invoice (the buyer self-assesses VAT, which is friction for small firms) or **through the reseller's local invoice** (preferred from month 3) |

**Next actions.**

1. Write the trust page and the answer bank before the first DACH conversation.
2. Have an accountant confirm the Art. 15 treatment for SaaS, and whether any withholding tax applies on the
   buyer's side in RS and ME.

### 9.7 Partners

- **Balkans: recruit 1 reseller from month 3.** Candidates:
  - an Archicad/Allplan/Revit dealer, or
  - a BIM training firm in Serbia or Croatia that already sells to design offices, runs chamber CPD and invoices
    locally.
- **Reseller terms:**
  - 30% of first-year revenue, 20% recurring for the customer's life;
  - non-exclusive, with a 12-month country exclusivity offered against a target (e.g. 10 paying firms);
  - the partner does tier-1 support and first demos, and the founder answers tier-2 within 48 h;
  - NFR accounts: one Team org plus 2 extra editors for their preset builders;
  - the partner keeps 100% of its setup, training and model-audit services. That is where it earns (€800–1,500
    per firm setup, per the reseller persona).
- **Rulebook packs** authored by partner QS or civil engineers from their own practice: a 70/30 split in the
  author's favour. Never licensed standard text.
- **DACH:** referral partners only (independent BIM consultants, AVA trainers) at 20% of first-year revenue, until
  there is a German UI and GAEB.
- **UK:** none in year 1.
- **Never partner with BEXEL**, the closest regional rival.

**Next actions.**

1. In January, identify 5 reseller candidates in RS/HR/BA.
2. In March, pitch the 2 best with the first two published comparisons as proof.
3. Sign one by L+30.

---

## 10. Passive marketing engine

### 10.1 SEO

**Keyword themes:**

| Language | Themes |
|---|---|
| EN | IFC quantity takeoff · BIM quantity takeoff software · bill of quantities from IFC / from Revit model · IFC to Excel quantities · Revit IFC export quantities (base quantities, Qto sets) · Archicad IFC export quantities · IFC base quantities explained · IfcOpenShell quantity takeoff · BoQ template Excel · BoQ revision after design change |
| DE | Mengenermittlung aus IFC · Massenermittlung BIM · LV aus IFC-Modell · Mengen aus Archicad/Revit IFC exportieren · BIM AVA Schnittstelle Mengen |
| BCS | predmjer i predračun iz BIM modela (ijekavian) / predmer i predračun iz modela (ekavian) · troškovnik iz BIM modela (Croatia: its own pages) · ArchiCAD predmjer · obračun količina iz IFC modela |
| SL (later) | popis del iz BIM modela |

**Content pillars:**

1. IFC export for quantities, per authoring tool.
2. Measuring rules as data (gross vs net, openings, rounding).
3. BoQ practice: revisions, change reports, defending numbers.
4. openBIM mandates:
   - German federal BIM from 2027 [sourced:
     https://www.lobbyregister.bundestag.de/inhalte-der-interessenvertretung/regelungsvorhabensuche/RV0022774/392709];
   - Italy, public works over €1m from 2025 [sourced:
     https://www.fenwickelliott.com/knowledge-hub/international-quarterlies/issue-9/bim-and-the-new-eu-public-procurement-directives-an-update/];
   - Slovenia's GZ-1 [sourced: https://www.gzs.si/].
5. Honest benchmarks.

**Ten articles (first 90 days):**

1. "How to export Revit to IFC so your quantities survive (settings file included)"
2. "Archicad IFC translator settings for quantity takeoff: a tested checklist"
3. "Gross vs net wall area from IFC: how openings change the number"
4. "We parsed 309 IFC files from 30 authoring tools. Here is what breaks quantities." (data-PR piece, aggregate
   statistics only)
5. "BoQ revisions without retyping: comparing two model versions line by line"
6. "Mengenermittlung aus IFC: Was das Modell enthalten muss, bevor daraus ein LV wird"
7. "Predmjer i predračun iz BIM modela: šta model mora sadržati"
8. "Troškovnik iz IFC modela: od ArchiCAD-a do Excela"
9. "boqlet against a hand-measured BoQ: every line of [design partner project] compared" (publish only what is
   true)
10. "Why a takeoff tool should ask instead of guess"

**Programmatic pages:**

- "IFC export for quantities: [authoring tool] × [IFC2x3 | IFC4]", one page per tool in the 30-tool corpus. Each
  shows:
  - the share of elements with quantity sets;
  - the typical proxy rate;
  - known issues;
  - a downloadable export-settings file;
  - a "run the readiness check" button.
- Generated from the corpus data (`docs/testing/ifc-corpus-catalogue.md`), so the content is real.
- Second matrix: "How to measure [IfcWall / IfcSlab / IfcColumn / IfcDoor…] from IFC", with formulas and a
  sample trace.
- English first; the top 10 in DE and BCS.

**Technical:**

- The language is a cookie today, so search engines see only English (known limitation).
- **Put each language at its own path (`/de`, `/sr`, `/hr`) with `hreflang`** before investing in DE or BCS
  content.
- Host the blog under booqlet.com (a subfolder), not a subdomain.

### 10.2 Free tools and lead magnets

| Tool | Input → output | Converts how | Privacy |
|---|---|---|---|
| **IFC quantity readiness check** (flagship) | One IFC ≤50 MB, no account → share of elements with base quantities per class, proxies, names the dictionaries don't know, the top 10 questions boqlet would ask, a per-trade readiness score, the top fixes with authoring-tool settings | "Turn this into a BoQ: create an account and this model is already in it." Target 15–25% of checks → sign-up [estimated] | Must run on the engine's parse (rule 4). File deleted within 1 hour unless an account is created. Needs a captcha and rate limits first |
| **Public demo BoQ** | A share link to a sample BoQ (with credit) | The "see it" link in every post and email; zero cost (share links are built) | Public sample only |
| Export settings files | Revit IFC export settings and an Archicad translator, "tuned for quantities" | Ungated; attached to the programmatic pages; the BIM-manager magnet | — |
| IDS files per rule set | "What your model must contain for this rule set", in buildingSMART IDS | Ungated; credibility on OSArch and buildingSMART; BIM managers put them in BIM execution plans | — |
| Excel BoQ templates (EN/DE/BCS) | Templates with trace columns (formula, element count, source) | Email-gated → nurture sequence | — |
| "IFC export quality across 30 tools" report | PDF + article from the corpus | Email-gated; the PR asset for OSArch, LinkedIn and trade press | Aggregate statistics only |

**Licensing check:** confirm in writing that the KIT sample models may be used in **marketing**, not only in the
app. Their permission is informal today (DEC-410).

### 10.3 Directories and marketplaces

| Where | When | Note |
|---|---|---|
| Capterra / G2 / Software Advice (free listings) | L+30, once 5 reviews exist | Free listing only; no pay-per-click |
| Autodesk App Store | After the real privacy policy | Accepts web apps; needs a privacy policy covering retention and deletion [sourced: https://aps.autodesk.com/app-store/publisher-center] |
| buildingSMART software listings / OSArch tool lists | L+30 | Credibility with BIM managers |
| Product Hunt | L+4 (Saturday) | A backlink and a badge, not leads: AEC launches there get little traction |
| Graphisoft add-ons | Skip | No clear path for a web app |

### 10.4 Referral, affiliate and partner programmes

- **Firm-to-firm referral:** one free month of Studio for both sides, granted as a plan pass (built). No payment
  rails needed.
- **Partner programme:** section 9.7.
- **Rulebook authors:** 70/30 in the author's favour.
- **Education:** free accounts for faculties. The graduates who arrive in firms 1–3 years later ask for the tools
  they learned.

### 10.5 Email nurture (founder-signed, plain text, from the app's SMTP)

| # | Day | Subject | Content / call to action |
|---|---|---|---|
| 1 | 0 | Your first BoQ in 15 minutes | Import a sample project, run it, click any line → "How it is calculated" |
| 2 | 1 | Try it on your own model | Export settings files for Revit and Archicad; upload your IFC |
| 3 | 3 | It asked you a question. Good. | Why questions beat guesses; answers carry to the next version. (If nothing has run by day 3: "Stuck? Reply with your IFC export problem.") |
| 4 | 5 | Measure the way your office measures | The Library: rule set, codes and texts are your data; import your old BoQ's items |
| 5 | 8 | The second BoQ is the cheap one | Upload a revised model; read the change report |
| 6 | 12 | Send it to the client without an account | Share links; what the client sees |
| 7 | 16 | 20 minutes on your model? | Book a call: the founder sets up your Library with you (Studio trials only) |
| 8 | 25 | Your trial ends in 5 days: founding terms | The price locked for 24 months in exchange for feedback; reply to take it |

**Next actions.**

1. Build the readiness check and the public demo link before L. They are the two highest-leverage assets.
2. Write articles 1, 2, 4 and 7 before L.
3. Move languages to URL paths before writing DE content.

---

## 11. Social media plan

### 11.1 Networks

| Network | Use? | Why |
|---|---|---|
| **LinkedIn**, the founder's personal profile | **Yes, the main channel** | AEC decision-makers, BIM managers and QS directors are there. A person gets 5–10× the reach of a company page [estimated]. Write separate EN and BCS posts, never bilingual in one post. DE posts from month 2, few and honest |
| LinkedIn company page | Mirror only | Credibility when people check the company; reshare the founder's posts |
| **YouTube** | **Yes** | Demos and tutorials that target searches ("Archicad IFC export quantities", "predmjer iz ArchiCAD-a"). Embed them in the articles. Also the demo you send after a call |
| **Facebook groups** (Balkans) | Yes, value posts only | Engineer and builder groups are where Balkan offices ask "how do you do the *predmjer* from ArchiCAD?" Answer questions; post tutorials, not ads |
| Viber | 1:1 follow-up only | Never broadcast: it reads as spam |
| OSArch forum, buildingSMART forums, r/bim | Every 2 weeks, technical | Honest data (the 30-tool report), bug reports upstream to IfcOpenShell. OSArch trusts people who give back |
| X, Instagram, TikTok | **Skip** | Few people who write BoQs, and no buying intent. Not worth one founder-hour |

**Founder-led vs brand.** Founder-led everywhere. The story is "a developer-founder in BiH built the BoQ tool
that firms writing BoQs need, and shows the work". It fits both the product ("shows its work") and the small-company reality. The
brand account only reposts.

**Post types:**

1. 30–60 second screen captures (click a line, see the trace).
2. Before and after a revision (the change report).
3. Document or carousel posts (one wall's measurement explained step by step).
4. Honest build-log posts (what's done, what isn't).
5. Polls ("How long does your second BoQ revision take?").
6. Published comparison results, including the misses.

**Cadence:**

- LinkedIn: 3 posts a week (Tue, Wed, Thu, around 08:00 CET).
- YouTube: 1 video a week (5–8 minutes).
- A Facebook group: 1 post a week.
- OSArch or a forum: every 2 weeks.
- About 4 hours a week in total.

### 11.2 30-day content calendar (pre-launch, Tue 5 Jan – Wed 3 Feb 2027)

| Date | Channel | Lang | Content |
|---|---|---|---|
| Tue 5 Jan | LinkedIn | EN | Post 1: "Quantities you can check" |
| Wed 6 Jan | LinkedIn | BCS | Post 6: the *predmjer* pain, design-partner call |
| Thu 7 Jan | LinkedIn | EN | Post 2: the trace on one wall line |
| Fri 8 Jan | YouTube | EN | "First BoQ from an IFC model in 10 minutes" |
| Tue 12 Jan | LinkedIn | EN | Post 3: asks instead of guessing |
| Wed 13 Jan | LinkedIn | BCS | Post 7: the investor changed the plan again |
| Thu 14 Jan | Facebook groups | BCS | Answer 3 *predmjer*/ArchiCAD questions; share the 10-minute video |
| Fri 15 Jan | YouTube | BCS | "Predmjer iz ArchiCAD IFC modela" |
| Tue 19 Jan | LinkedIn | EN | Poll: "How long does your 2nd BoQ revision take?" |
| Wed 20 Jan | LinkedIn | DE | Post 4: Mengen aus IFC, honest about gaps |
| Thu 21 Jan | OSArch | EN | Draft of the 30-tool export findings, asking for feedback |
| Fri 22 Jan | YouTube | EN | "Revit IFC export settings for quantities" |
| Tue 26 Jan | LinkedIn | EN | Post 9: build log, what is and isn't done |
| Wed 27 Jan | LinkedIn | BCS | Post 8: CPD webinar invitation |
| Thu 28 Jan | LinkedIn | EN | Carousel: "How one wall line is measured, step by step" |
| Fri 29 Jan | YouTube | EN | "Change report: model v1 vs v2" |
| Mon 1 Feb | Facebook groups | BCS | Webinar invitation in 3 groups |
| Tue 2 Feb | LinkedIn | DE | Post 5: neue Modellversion, neues LV? |
| Wed 3 Feb | LinkedIn | BCS | Results so far with the first design partner (with permission) |

The same rhythm repeats in the following months. From L, Post 10 (readiness check) and the published comparisons
take the Tuesday slot.

### 11.3 Ten example posts

**Post 1 (EN)**
> Every BoQ I've seen has the same blind spot: nobody can say where line 47 came from.
>
> So I built a tool where you can. Drop in an IFC model, pick how your office measures, click any quantity:
> formula, values, the 12 walls behind it, highlighted in 3D.
>
> It's a draft a qualified person approves, never a magic number.
>
> Live example, no sign-up: [share link]. Which line would you challenge?

**Post 2 (EN)**
> 267.16 m² of exterior brick wall.
>
> Where does that come from? Gross area of 12 elements, minus 26 openings, all deducted, rounded as the rule set
> says.
>
> That's what "traceable" means in boqlet: the reviewer doesn't have to trust me. They can check.
>
> Click it yourself: [link]

**Post 3 (EN)**
> Most takeoff tools guess when the model is ambiguous. A wall with two thickness values? They pick one,
> silently.
>
> boqlet asks. Once. Then it remembers the answer for the next model version, and you can make it your office's
> default.
>
> A question you answer once is cheaper than a wrong number you find at tender.
>
> What does your model make you guess about most?

**Post 4 (DE)**
> Mengenermittlung aus dem IFC-Modell, aber prüfbar.
>
> In boqlet zeigt jede Menge ihre Formel, die verwendeten Werte und die Bauteile im Modell. Aufmaßregeln,
> Positionsnummern und Texte sind Ihre eigenen Daten, versioniert und in Excel bearbeitbar.
>
> Ehrlich gesagt: Die Oberfläche ist noch Englisch, und einen GAEB-Export gibt es noch nicht. Ich suche drei
> Büros, die ein abgeschlossenes Projekt mit ihrem eigenen LV vergleichen. Interesse? Schreiben Sie mir.

**Post 5 (DE)**
> Neue Modellversion, neues LV? Normalerweise heißt das: alles noch einmal.
>
> In boqlet werden Ihre Antworten und Änderungen übernommen, und ein Änderungsbericht zeigt Position für
> Position, was sich bewegt hat und warum.
>
> Wie lange dauert bei Ihnen die zweite Revision eines LVs?

**Post 6 (BCS)**
> Koliko vam treba da uradite predmjer i predračun za objekat od 2.000 m²? Dva dana? Pet?
>
> Ako imate IFC model iz ArchiCAD-a ili Revita, boqlet ga mjeri po vašim pravilima obračuna, s vašim
> pozicijama, i za svaku stavku pokazuje formulu i elemente iz modela.
>
> Tražim pet projektnih biroa iz regiona da besplatno uporedimo jedan završen projekat s predmjerom koji su
> predali. Javite se u poruci.

**Post 7 (BCS)**
> Investitor je opet promijenio raspored. Novi model, novi predmjer, sve iz početka?
>
> U boqlet-u ne: vaši odgovori i izmjene se prenose, a izvještaj o promjenama pokazuje stavku po stavku šta se
> promijenilo i zašto.
>
> Druga verzija predmjera traje minute, ne dane.

**Post 8 (BCS)**
> Besplatan webinar: Predmjer i predračun iz BIM modela, od IFC izvoza do Excela.
>
> Šta model mora imati, koje postavke izvoza u ArchiCAD-u i Revitu, i kako provjeriti svaku stavku.
>
> [datum], 60 minuta, demo uživo na stvarnom modelu. Prijava: [link]

**Post 9 (EN)**
> Build log. What's not done yet: a German UI, GAEB export, and a comparison against a professional BoQ on a real
> project.
>
> What is done: 309 IFC files from 30 authoring tools run through the engine without errors, and our test house
> matches a hand-made BoQ line for line.
>
> I'd rather tell you the gaps than have you find them. Want to be the first real comparison? Send me a model and
> the BoQ you issued.

**Post 10 (EN, launch day)**
> Is your IFC export good enough for quantities? Now you can check in a minute.
>
> Upload a model and get the share of elements with base quantities, the proxies, the names nobody can
> interpret, and the 10 questions a quantity surveyor would ask you.
>
> Free, no account, file deleted within an hour. [link]

**Next actions.**

1. Turn on LinkedIn creator mode.
2. Record the first 4 videos in one afternoon.
3. Schedule the calendar above, starting Tuesday 5 January 2027.

---

## 12. Launch plan

**Launch day L = Tuesday 13 April 2027** [estimated].

**Why this date:**

- It is ~17 weeks from now, which is enough to close the legal and operations blockers and publish three real
  comparisons.
- It is 10 weeks before Digital Construction Week (23–24 June 2027 [sourced:
  https://digitalconstructionweek.com/]).
- It is after BAU Munich (11–15 January 2027), which is too early for a product without a German UI.

**The growth lead's view:** L was proposed as Tuesday 16 March. It moved four weeks later so that the
comparisons, not the date, decide the launch. **If three comparisons are not published by L-7, move L.**

### 12.1 Pre-launch (L-120 to L-1)

| Window | Dates | Work |
|---|---|---|
| L-120 to L-90 | 14 Dec – 13 Jan | Confirm the invoicing entity and accountant. Ask Paddle sales about BiH KYC. Commission the terms, privacy notice and DPA (+ SCCs and a short TIA). Choose the EU representative. List the 150 beachhead firms. Send the first 40 BCS messages. Waitlist field and contact form on the landing page |
| L-90 to L-60 | 13 Jan – 12 Feb | **5 design partners signed**; their finished projects in proof pilots. Move to a dedicated EU host with backups installed off-host and error tracking. Publish the legal texts (built: Admin › Settings › Legal texts). Trust page live. LinkedIn calendar running |
| L-60 to L-30 | 12 Feb – 14 Mar | First comparison published, whatever it shows. Founding offer open: **10 founding firms** invoiced by hand. Build the readiness check and the public demo link. Captcha before sign-up. Paddle adapter behind the existing seam. Pitch 2 reseller candidates. Book the first chamber CPD webinar for L+7 |
| L-30 to L-1 | 14 Mar – 12 Apr | **3 comparisons and 2 case studies published.** Pricing page live. 10 articles drafted, 4 videos up. Product Hunt page prepared. Waitlist warmed (2 emails). Ijekavian and Croatian wording variants in place |

### 12.2 Launch week

| Day | Date | Action |
|---|---|---|
| L | Tue 13 Apr | **Open public sign-up** with the 30-day Studio reverse trial. Pricing page and readiness check public. LinkedIn EN + BCS (Post 10 + the comparisons). Email the waitlist |
| L+1 | Wed 14 Apr | OSArch post: "IFC export quality across 30 tools" report |
| L+2 | Thu 15 Apr | YouTube full demo (EN, BCS); founder posts the BCS version in Facebook groups |
| L+3 | Fri 16 Apr | Personal emails to every interviewed firm and every pilot that didn't convert |
| L+4 | Sat 17 Apr | Product Hunt (top 5 needed a median 266 votes on Saturdays vs 360 on Wednesdays in 2026 [sourced: https://www.producthunt.com/p/databox/i-ve-analyzed-all-2026-ph-launches-to-find-the-best-day-to-launch-saturday-wins-and-it-s-not-close-2]); treat it as a backlink, not a lead source |
| L+6 | Mon 19 Apr | r/bim post (the 30-tool report) |

**Press:** send the 30-tool report and one comparison, as a short story ("a developer in Bosnia and Herzegovina checked 309 IFC
files…"), to:

- the regional trade press: *Građevinarstvo*, *Građevinski partner*, *Arhitektura i urbanizam*;
- BIM Corner;
- the national chambers' newsletters.

### 12.3 Post-launch (first 90 days)

| Day | Date | Action |
|---|---|---|
| L+7 | Tue 20 Apr | First chamber CPD webinar (BCS): "Predmjer i predračun iz BIM modela" |
| L+14 | 27 Apr | 10 articles live; nurture sequence live for trials |
| L+21 | 4 May | First DACH warm-intro wave, if the DPA and EU hosting are done. German landing page in progress |
| L+30 | 13 May | Capterra / G2 listings with 5 reviews from founding firms. **Balkan reseller signed** |
| L+45 | 28 May | German landing page + 3 DE articles; referral passes live |
| L+60 | 12 Jun | Programmatic per-tool pages. First 1–2 DACH proof pilots. Second webinar (Croatia/Slovenia, via HKA or the faculty chapter) |
| L+71 | 23–24 Jun | Digital Construction Week London as a visitor: 10 UK QS meetings booked in advance (free) |
| L+78 | 30 Jun | Founding offer closes |
| L+90 | 12 Jul | **Review:** cut the two weakest channels; decide on a German UI and GAEB investment from the number of DACH LOIs (go if ≥2); decide on price v2 (section 6.3) |

**Next action.** Put L and the four pre-launch gates in a calendar now:

- 5 design partners by L-60;
- legal texts and EU hosting by L-60;
- 3 comparisons by L-7;
- Paddle by L-1.

---

## 13. Operational must-haves before selling

**Blocker** = cannot take money (or cannot open sign-up) without it. Columns show when it is needed.

| Item | Founding invoices (by hand) | Public launch (L) | Mid-market | Notes / cost [estimated] |
|---|---|---|---|---|
| **Legal entity confirmed** (BiH d.o.o. or sole trader) + accountant engaged | **Blocker** | Blocker | Blocker | Who issues invoices; the VAT position on exported services (Art. 15) |
| **Terms of use** | **Blocker** | Blocker | Blocker | Liability capped at fees paid; the BoQ is a draft a qualified person approves (D07); governing law. €1.5–3k for a lawyer-reviewed SaaS bundle, or a generator (~€300/yr) as a floor (IT persona) |
| **Privacy notice** | **Blocker** | Blocker | Blocker | Published in the built Legal texts flow |
| **DPA (Art. 28) + SCCs Module 2 + a 1–2 page TIA + subprocessor list** | **Blocker** | Blocker | Blocker | BiH has no adequacy decision [sourced: https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/adequacy-decisions_en]. Remote access from BiH is a transfer even with EU hosting. UK customers: the IDTA or the UK Addendum |
| **EU representative (GDPR Art. 27)** | Blocker for EU customers | Blocker | Blocker | ~€500–2,000/yr [sourced: https://gdpr-info.eu/art-27-gdpr/]. The UK may need its own representative |
| **Backups installed, off-host, encrypted, with a restore test recorded** | **Blocker** | Blocker | Blocker | `backup.sh` and `restore-check.sh` exist; install the hourly timer and an off-host remote (operator checklist) |
| **Dedicated EU hosting** (not shared with another application) | Strongly advised | **Blocker** | Blocker | E.g. Hetzner (DE/FI, ISO 27001 data centres) on its own account: an app/DB host and a worker host, ~€60–120/month (IT persona). Managed Postgres with PITR at OVH or Scaleway, ~€30–80/month |
| **Error tracking + alert destination + uptime monitor** | Advised | **Blocker** | Blocker | Alerts are log lines today. Sentry (EU), a free tier of an uptime monitor |
| **Staging, or a change to "every green push deploys"** | — | **Blocker** | Blocker | Today the only environment "counts as development" (P51). Once paying firms are on it, it is production. Add a staging environment (BE-032) or a release gate |
| Worker token, enforced CSP, Dependabot/secret scanning | Advised | Blocker | Blocker | Already on the operator checklist |
| **Contact form + published email + support address** | **Blocker** | Blocker | Blocker | The landing page has none; the support address is an admin setting (built) |
| **Pricing page** | Nice | **Blocker** | — | Studio first; annual prices by default; founding offer |
| **Merchant of record (Paddle)** + adapter behind `PaymentProvider` | Not needed (invoice) | **Blocker for self-serve** | Not needed (invoice) | The only code work on this list; see payments below |
| **Captcha / human check on sign-up** | — | **Blocker** | — | `HumanCheck` is the seam; only basic bot protection today |
| **Trust page + security answer bank** | Nice | Blocker | Blocker | Section 9.6 |
| Onboarding: setup call script, help articles, 3–5 min videos | Blocker (the setup call) | Blocker | — | Help is a short guide plus email today; no help centre |
| Product analytics (privacy-friendly) + UTMs | Nice | Blocker | — | The admin funnel covers in-app; add Plausible or similar (EU) for the site |
| Native review of the Serbian UI + ijekavian / Croatian variants | Blocker for BA/HR exports | Blocker | — | Operator checklist item; a translator or a partner engineer |
| **PI (professional liability) + cyber insurance** | Strongly advised | Advised | **Blocker** | €1–3k/yr for €1–2M cover (IT persona); easier through an EU entity |
| TOMs annex, incident response plan, SLA one-pager | — | Nice | **Blocker** | |
| External pen test | — | — | **Blocker** for 200+ | €5–9k (IT persona) |
| Continuity: named deputy administrator with sealed credentials; source escrow on request | — | Nice | **Blocker** | The repo's documentation is a real asset for this |

### 13.1 Payments, VAT and EU invoicing

| Option | Available to a BiH entity? | Merchant of record? | Fees | VAT and invoicing effect | Verdict |
|---|---|---|---|---|---|
| **Paddle** | **Yes** (BiH not on its sanctions list [sourced: https://www.paddle.com/help/legal/sanctions/which-countries-are-supported-by-paddle]); KYC case by case | **Yes** | 5% + $0.50 [sourced: https://www.paddle.com/pricing] | Paddle is the seller: it charges and remits EU/UK VAT and US sales tax and issues B2B invoices with the buyer's VAT ID. You invoice only Paddle (one foreign customer) | **Use for card/self-serve.** Confirm KYC with sales now |
| Polar.sh | Payouts to BiH listed, via Stripe Connect Express [sourced: https://polar.sh/docs/merchant-of-record/supported-countries.md] | Yes | 4% + 40¢, +0.5% on subscriptions, FX 0.25–1% [sourced: https://polar.sh/docs/fees] | Same as Paddle | Backup option; younger, payouts route through Stripe |
| Lemon Squeezy | **No.** Sign-ups closed 16 Nov 2026; processing ends 31 Mar 2027 [sourced: https://techstartups.com/2026/11/16/stripe-shuts-down-lemon-squeezy-just-two-years-after-acquisition-giving-businesses-until-march-2027-to-migrate] | — | — | — | **Conflicts with the seller context: drop it** |
| Stripe (direct, or Managed Payments) | **No** for BiH, RS, ME, MK; yes for HR, SI, EE [sourced: https://stripe.com/global] | Managed Payments only | 3.5% + processing | Only through an EU entity | Only if you form an EU entity |
| FastSpring / 2Checkout 2Monetize | Likely / historically yes | Yes | Quote / ~6% + $0.60 | Like Paddle | No advantage over Paddle |
| **Invoice + bank transfer** | Yes | No (you are the seller) | Incoming SWIFT ~€10–30 | EU B2B: no BiH PDV (Art. 15); the buyer reverse-charges; check the VAT ID in VIES. B2C: avoid (it would need the non-Union OSS from €0) | **Use for annual ≥€1,500, Enterprise, founding firms and the Balkans** |
| EU entity (Croatian j.d.o.o. from €1 [sourced: https://gov.hr/en/establishment-of-a-limited-liability-company/1358]; Estonian OÜ ~€700–2,000/yr) | — | — | Setup €1–3k; accounting €100–300/mo | Removes the "non-EU vendor" questions and the Art. 27 representative for that entity; unlocks Stripe; EU VAT registration. **Remote management from BiH may create BiH tax residency or a permanent establishment; get advice first.** Remote admin from BiH is still a GDPR transfer | **Not now.** Revisit at 3+ DACH/mid-market deals |
| US Delaware LLC (Stripe Atlas, $500) | — | — | ~$400/yr + US filings | Still a non-EU seller for EU VAT | **No** |

**Payouts:** in EUR, by SWIFT to the BiH business foreign-currency account. The BAM is pegged to the EUR, so EUR
carries no FX risk. Payoneer is an alternative at ~1%. Wise is limited in BiH.

**Recommendation:**

- Invoices now (founding firms, Balkans, annual).
- Paddle for self-serve at L.
- A local reseller invoice in RS/ME/MK from month 3.
- An EU entity only once DACH and mid-market revenue justify it, and after tax advice.

**Next actions.**

1. Send the Paddle KYC question and book the accountant this week.
2. Commission the legal pack (terms, privacy, DPA + SCCs + TIA, subprocessors).
3. Move hosting and install backups before the first design partner uploads a live project.

---

## 14. Metrics

**How to read this table:**

- **M1 = January 2027, M3 = March 2027, M6 = June 2027.** Public sign-up opens in M4 (L = 13 April).
- All targets are [estimated], and deliberately modest for one founder.
- **Sources:** in-app events come from the admin console's funnel and pilot measures (built, metadata only). Site
  events come from the web analytics to be added.

| Stage | KPI | M1 | M3 | M6 |
|---|---|---|---|---|
| Outreach | Personalised contacts sent | 100 | 120 | 120 |
| Outreach | Reply rate (Balkans / DACH-UK) | 20% / — | 20% / 8% | 20% / 8% |
| Outreach | Discovery calls held | 8 | 12 | 12 |
| Reach | Unique site visitors | 300 | 1,500 | 5,000 |
| Reach | Organic search share of visits | 5% | 15% | 35% |
| Lead | Readiness checks run | — | 50 (beta) | 400 |
| Lead | Waitlist + email-gated downloads | 30 | 100 | 250 |
| Sign-up | New orgs (invited before L; public from L) | 10 | 25 | 120 |
| Activation | Orgs that ran a BoQ on **their own** IFC within 7 days of sign-up | 50% | 50% | 45% |
| Aha | Orgs that exported or shared a BoQ within 14 days | 30% | 35% | 35% |
| Habit | Projects with a second model version re-run within 45 days | — | 30% | 30% |
| Team | Orgs where a second person opened a BoQ within 30 days | — | 25% | 30% |
| Pilot | Proof pilots running / completed (cumulative) | 3 / 0 | 8 / 5 | 15 / 12 |
| Pilot | Pilots meeting the ±3% / 80%-of-value criterion | — | ≥3 of 5 | ≥9 of 12 |
| Proof | Published comparisons / case studies (cumulative) | 0 / 0 | 2 / 1 | 5 / 3 |
| Revenue | Design partners (cumulative) | 3 | 5 | 5 |
| Revenue | Paying firms (cumulative) | 0 | 6 | **15** (stretch 20) |
| Revenue | MRR (annual contracts ÷ 12) | €0 | €600 | **€2,000** |
| Conversion | Trial → paid (from L) | — | — | 8–12% |
| Retention | Logo churn per month (paying) | — | — | <3% |
| Efficiency | Founder hours per new paying firm (sales + onboarding) | — | ≤20 h | ≤12 h |
| Product | Median questions on a first run of a pilot model | measure | <100 | <60 |
| Product | Median parse time of pilot models (150–300 MB) | measure | <15 min | <10 min |

**Two metrics decide the next stage:**

1. Pilots meeting the accuracy criterion.
2. Founder hours per new paying firm.

If either is far off at M3, fix it before adding channels.

**Next actions.**

1. Add privacy-friendly web analytics with UTMs per channel.
2. Each Monday, read the admin console's funnel and pilot measures.
3. Keep a one-page weekly scorecard of this table.

---

## 15. Risks and open questions

| # | Risk | Likelihood | Impact | Mitigation / kill criterion |
|---|---|---|---|---|
| 1 | **Accuracy fails on real projects** (B-17) | Medium | Fatal | Proof pilots on finished projects. **Kill or pivot if, after 3 pilots, less than 60% of BoQ value is within ±3%** (skeptic). Fix the engine before selling further |
| 2 | **Real models are too poor**: too many questions, too little value from the model | Medium-high | High | Readiness check; export settings files; questions per 1,000 elements tracked. **If fewer than 5 of 10 firms' models yield ≥50% of BoQ value, the wedge is dead** (skeptic). Lead with structure (concrete, masonry, formwork) |
| 3 | The change report is not the hook (firms reissue rarely) | Low-medium | High | **If fewer than 4 of 10 firms reissue a BoQ 3+ times per project**, lead with traceability and the first BoQ instead |
| 4 | Founder time: onboarding and support swallow selling | High | High | Paid setup; self-serve Solo without support; a reseller from month 3; group onboarding webinars. **If a first usable BoQ takes more than 4 founder hours, the economics break** |
| 5 | Balkan willingness to pay is below the floor (<€40/month) | Medium | Medium | Project Pass; reseller; treat the Balkans as proof. **If fewer than 3 of 10 pilots commit to ≥€400/yr**, move the focus to DACH earlier |
| 6 | DACH needs GAEB and a German UI before any deal | High | High for revenue | Gate DACH on LOIs; build GAEB for the first signer (D207 already says so); the German UI first, since strings are externalised |
| 7 | Legal and procurement: no DPA, non-EU seller, one VPS | Certain today | Blocks paid use | Section 13 before the first invoice |
| 8 | Bus factor: one person, every key | Certain | High for 20+ staff firms | Deputy administrator, escrow, full export, documented runbooks (the repo is unusually well documented: say so) |
| 9 | Competitor moves (NOVA, BEXEL, Nemetschek, Autodesk, AI 2D take-off) | Medium | Medium | Speed to references; depth of traceability and questions; integrate with AVA rather than compete |
| 10 | Liability for a wrong number in a tender | Low-medium | High | Terms: draft output, a qualified person approves, liability capped at fees; PI insurance; never claim compliance |
| 11 | Payment rails: Paddle KYC refuses a BiH entity | Low-medium | Medium | Polar.sh as backup; invoices; an EU entity as the last resort |
| 12 | Parse time on the pilot's 2-CPU workers for 150–400 MB models | Medium | Medium | Measure now; more worker CPUs is cheap; a notify-when-done email |

**Open questions for the founder:**

1. Is there a BiH entity able to invoice today (d.o.o. or sole trader), and is it VAT-registered?
2. How many hours a week can really go to selling for the next 6 months? This plan assumes 20.
3. Croatia and Slovenia: EU list price or a CEE level? Validate in the interviews (section 16).
4. Will you commit to a German UI by L+90 if 2 DACH LOIs arrive? It changes the DACH timeline.
5. Is a second person possible in 2027: a part-time sales or onboarding engineer, or a reseller in that role?
6. Written permission from KIT to use their sample models in marketing.

**Next action.** Answer questions 1, 2 and 5 this month; they change the plan's capacity assumptions.

---

## 16. Validation kit

The personas are simulated. Before locking prices, run this kit with **5–10 real firms**: at least 5 beachhead
firms (BA, RS, HR, SI) and 2–3 DACH or UK firms.

### 16.1 Fifteen-minute interview script

Ask one question at a time. Write down numbers, not adjectives. Don't pitch until question 12.

| # | Min | Question | Validates |
|---|---|---|---|
| 1 | 0–1 | "What does your firm do, how many people, and who writes the BoQs (*predmjer*, *troškovnik*, LV)?" | ICP (3.2); the seat assumption (6.1, decision 1) |
| 2 | 1–3 | "Walk me through your last BoQ: from what, with which tools, how many hours?" | Status quo and substitutes (7); ROI inputs (6.4) |
| 3 | 3–4 | "How many BoQs a year? How many times is one reissued because the design changed?" | **Change report as the hook** (risk 3); usage model (5) |
| 4 | 4–5 | "What did the last reissue cost you in hours? What happens when a quantity is wrong?" | Value; pain trigger |
| 5 | 5–6 | "Do you model in Archicad, Revit or Allplan? Do you export IFC? How complete is the structure, and the finishes?" | **Model quality** (risk 2); ICP |
| 6 | 6–7 | "Who checks or approves a BoQ, and who receives it (investor, client, contractor)? In what format?" | **Free viewers/approvers** (6.1); share links; Excel vs GAEB (risk 6) |
| 7 | 7–8 | "How many projects do you have with an open BoQ at the same time? In a busy month?" | **Active projects as the metric and tier limits** (6.2) |
| 8 | 8–9 | "What software do you pay for today, and how much a year? Who approves a new tool, and up to what amount without asking?" | Anchors; approval threshold; sales motion (9.1) |
| 9 | 9–10 | "How do you prefer to pay for software: card, invoice, annual, through a dealer?" | Payments (13.1); reseller need (9.7) |
| 10 | 10–11 | "If a tool measured your model and you could check every number against the elements, what would you have to see before trusting it?" | **The proof-pilot design** (9.3) |
| 11 | 11–12 | "What would stop you using a tool from a small company in BiH?" (then: DPA, data location, continuity) | Legal and trust must-haves (13) |
| 12 | 12–14 | Show the 2-minute demo (a line → "How it is calculated" → 3D → change report). "Which part matters most? What's missing?" | Positioning (8); feature priorities (German UI, GAEB, import old BoQ) |
| 13 | 14–15 | "Would you give us a finished project's IFC and the BoQ you issued for a free comparison?" | **Design-partner conversion**; the strongest buying signal |

### 16.2 Pricing-validation survey (5 minutes, after the interview or by link)

1. **Value metric preference.** Show three cards with equal annual totals and ask "Which feels fairest, and why?"
   - (a) €199/month for the office: 3 editors, 10 active projects, reviewers free;
   - (b) €69 per user per month;
   - (c) €249 per project for 60 days.
   *Validates decision 1 (6.1).*
2. **Van Westendorp**, for "the office plan as shown". At what monthly price would it be:
   - so cheap you'd doubt the quality?
   - a bargain?
   - getting expensive?
   - too expensive to consider?
   *Validates the Studio price and the regional levels (6.2, 6.3).*
3. **Gabor-Granger.** "Would you buy Studio at €249 / €199 / €149 / €99 per month (annual billing)?"
   Yes/no at each price, from high to low. *Validates price points and the Balkan −50%.*
4. **Project Pass.** "For one tender, would you pay €249 (Balkans: €99) for 60 days?" *Validates the pass and
   the outsourcing anchor.*
5. **Setup.** "Would you pay €990 (Balkans €490) to have your office standard (rules, item codes, texts) set up
   from your last two BoQs?" *Validates the setup add-on and the founder-time economics (6.4).*
6. **Trial.** "To decide, do you need: 14 days / 30 days / a 60–90 day pilot on a live project?" *Validates the
   reverse-trial length and the pilot design.*
7. **Must-haves.** "Which would you need before paying?" Options:
   - DPA;
   - EU data centre;
   - German / Croatian / ijekavian UI;
   - GAEB;
   - ÖNORM;
   - import of our old BoQ;
   - 2D take-off;
   - a local invoice.
   *Validates sections 13 and 15 and the product priorities.*
8. **Payment.** "How would you pay: card monthly / card annual / invoice annual / through a dealer?"
   *Validates 13.1 and 9.7.*

**Decision rules:**

- Lock Studio at €199 if ≥50% of EU-list firms say "yes" at €199 and the Van Westendorp "getting expensive"
  median is ≥€199.
- Lock the Balkan level at −50% if the median Balkan "bargain" price is ≤€99.
- Change the primary metric if ≥60% pick card (b).

**Next action.** Run the first 5 interviews by 31 January 2027. Recruit from the outreach list: every first call
uses this script.

---

## 17. Things the founder didn't ask about but needs

1. **The brand and the domain differ: boqlet vs booqlet.com.**
   - People will type boqlet.com and search "boqlet".
   - Secure the matching domain if it is available, write "boqlet (booqlet.com)" everywhere, and **check the
     trademark** (EUIPO / WIPO) in classes 9 and 42 before launch.
2. **Production is still "development".** Every green push to `main` deploys to the only environment (P51).
   With paying firms on it, a bad push is an outage in someone's tender week. A staging environment or a release
   gate is a selling requirement, not an engineering nicety.
3. **The pilot shares a host with another application.** Every IT persona flagged it. Separate them before the
   first live client project.
4. **Liability is the buyer's real fear, and yours.**
   - Your terms must state that output is a draft a qualified person approves (already a product principle, D07)
     and cap liability.
   - PI insurance protects you.
   - Never publish an accuracy claim you haven't measured.
5. **Publishing your misses is a marketing weapon.** In a market where "Nobody gets fired for an Excel cell they
   typed themselves", a comparison that shows a −4% miss *and its reason* builds more trust than a clean table.
6. **The Library is the moat, and the onboarding cost.** After a year, the firm's rules, codes and answers are
   its office standard (Katrin). Make it cheap to start:
   - import of an old BoQ's items is partly built;
   - "start from an old BoQ workbook" is roadmap item 11.
   This is the highest-value product work for selling.
7. **Language is a sales feature.** Ijekavian (BiH, ME) and Croatian variants of the BCS catalogue are cheap with
   the existing i18n and open two of the five beachhead markets properly. The Serbian catalogue's native review is
   already on the operator checklist.
8. **Stop building for a while.**
   - The product is far ahead of its market evidence: 13 entitlement keys, SSO and SCIM, a pricing module, and no
     customer.
   - For the next 90 days the roadmap should only take what a design partner, a pilot or a blocker in section 13
     demands.
   - The pricing module especially: no buyer asked for it.
9. **Keep a decision log for go-to-market too.** Record price, metric and market decisions in `docs/decisions.md`
   as the repo does for product decisions, so the next round of pricing starts from evidence.
10. **Taxes on your side.**
    - Income from foreign customers, contributions on the founder's salary, and the BiH VAT registration
      threshold (BAM 100,000).
    - Republika Srpska and the Federation have separate rules for some of this.
    - Get one accountant who has handled software exports.
11. **The reseller is also your second person.**
    - A Balkan partner who does setup, training and first-line support is the cheapest way to double capacity
      in 2027.
    - Choose them for their engineers, not their sales reach.
12. **Continuity is a sales asset.** This repository's documentation (CLAUDE.md, the runbook, the decision log)
    is unusually complete. Offer it, with escrow, as the answer to "what if you disappear?"

**Next actions.**

1. Check the domain and trademark this week.
2. Plan staging and the host separation into the L-90 to L-60 window.
3. Freeze non-essential product work until L+90.

---

## Appendix: sources

**Competitors:**

- CostX https://www.rib-software.com/en/rib-costx/pricing · https://saasrat.com/products/costx
- NOVA AVA https://www.nova-ava.de/preise/
- ORCA, NEVARIS, California, SIDOUN https://www.ki-syndikat.de/ava-software-vergleich/
- BEXEL https://www.capterra.co.uk/software/185992/bexel-manager · https://www.bexelmanager.com/pricing/
- Solibri https://store.solibri.com/
- BIMcollab https://www.bimcollab.com/pricing
- Autodesk Takeoff https://www.buildvisionai.com/compare/buildvision-vs-autodesk
- Kreo https://www.kreo.net/pricing
- Togal https://togal.ai/pricing
- STACK https://www.stackct.com/pricing
- Bluebeam https://www.bluebeam.com/pricing/
- PriMus IFC https://www.accasoftware.com/en/soluzione-primus
- NormaBase https://radimpex.rs/en/normabase/about · https://www.radimpex.rs/downloads/cenovnik_sr.pdf
- Outsourced BoQ (HR) https://www.emajstor.hr/cijene/izrada_popisa_gradzevinskih_radova

**Market:**

- ACE 2024 Sector Study https://build-up.ec.europa.eu/en/resources-and-tools/publications/ace-2024-sector-study
- BAK office sizes https://bak.de/wp-content/uploads/2021/06/BAK-Mitgliederbefragung-2018-Endfassung.pdf
- UK QS businesses https://www.ibisworld.com/united-kingdom/number-of-businesses/quantity-surveying-services/14665/
- NBS 2025 https://www.thenbs.com/news-and-press/bim-comes-of-age-in-construction-as-most-professionals-now-consider-it-a-collaborative-project-information-management-process-
- Revit https://www.autodesk.com/solutions/revit-subscription-faq
- Archicad https://www.graphisoft.com/convert-to-subscription
- Zweig software spend https://zweiggroup.com/blogs/the-zweig-letter/inefficiencies-are-costing-you

**Channels:**

- BAU https://bau-muenchen.com/en/
- BIM World https://www.bim-world.de/
- DCW https://digitalconstructionweek.com/
- OSArch https://community.osarch.org/
- Balkan Architect https://balkan-architect.teachable.com/p/advertise-sell
- Autodesk App Store https://aps.autodesk.com/app-store/publisher-center

**Payments and legal:**

- Stripe https://stripe.com/global
- Paddle https://www.paddle.com/pricing · https://www.paddle.com/help/legal/sanctions/which-countries-are-supported-by-paddle
- Polar https://polar.sh/docs/fees
- Lemon Squeezy https://docs.lemonsqueezy.com/help/getting-started/supported-countries
- BiH VAT https://unija.com/bs/oporezivanje-usluga-u-bih-sta-svaki-obveznik-mora-znati/ · https://roedl.com/insights/vat-guidelines/bosnia-and-herzegovina-rate-registration-declaration-requirements
- EU OSS https://vat-one-stop-shop.ec.europa.eu/one-stop-shop_en
- Adequacy decisions https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/adequacy-decisions_en
- GDPR Art. 27 https://gdpr-info.eu/art-27-gdpr/
- Croatian company https://gov.hr/en/establishment-of-a-limited-liability-company/1358
- Estonia https://e-resident.gov.ee/start-transforming-your-business/
- Stripe Atlas https://stripe.com/gb/atlas

**Repository facts:**

- [docs/product/overview.md](../product/overview.md)
- [docs/product/plans-and-limits.md](../product/plans-and-limits.md)
- [docs/product/known-limitations.md](../product/known-limitations.md)
- [docs/product/roadmap.md](../product/roadmap.md)
- [docs/operations/pilot.md](../operations/pilot.md)
- [docs/architecture/overview.md](../architecture/overview.md)
