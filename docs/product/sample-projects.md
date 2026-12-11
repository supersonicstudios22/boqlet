# Sample projects: public IFC models to offer in the app

**Status: built (P70, 2026-12-11).** This page lists the public IFC models offered as sample projects, says why
each may be used and how it must be credited, and how the import works. The catalogue the API serves is
`services/api/src/main/resources/samples/catalogue.json` (the allow-list, DEC-407); the app's import dialog is
`apps/app/src/features/projects/import-sample.tsx`. New orgs start empty; the Duplex stays bundled (tests, the
demo) but isn't listed.

Licences were checked against each source on 2026-12-11 (README and LICENSE files read at the pinned commit; the
files downloaded and their contents counted). This is a careful reading, not legal advice: re-check a source's
licence before shipping it, and record the result here.

## How it works (as built)

- A new org starts **empty**: no Duplex is made for it.
- **"Import a sample project"** (where "Explore the sample" is today) opens a short catalogue: a few distinct
  buildings, each with a picture or plan, what it is good for (a small house to check by hand, an office, housing,
  several disciplines), its size, and **whose it is and under which licence**, with the credit the licence asks for.
- A disclaimer says the model belongs to its author, is offered only to try boqlet, and is not the firm's own work.
- Choosing one **fetches the file from its source**, pinned (a commit or a checksum), and imports it as an upload
  into a new project marked `sample`. The project keeps the credit and licence on its overview and on its exports.
- A few distinct models are enough; the set below has six.
- A person has one active project of each sample (DEC-408); asking again opens it.

**Previews:** the Library's preview and the setup wizard preview on the person's sample when they have one
(`useSampleModel`); otherwise the person picks any project's model, and the wizard offers "Import a sample project".

Points the implementation follows:

- Fetching runs on the backend (the worker), not the browser. Allow only the catalogue's URLs (no user-given URL:
  SSRF), check the SHA-256 after download, and cache the file in storage so a source going down doesn't break it.
- Git LFS files must be fetched from `media.githubusercontent.com/media/<owner>/<repo>/<commit>/<path>`;
  `raw.githubusercontent.com` returns only the LFS pointer.
- The ifcwiki.org (KIT) files have no commit: pin them by SHA-256 (below) and keep our own copy once fetched.
- Most candidates have no `Qto_*` sets (ArchiCAD writes `BaseQuantities` or `Component Quantities`; the Revit
  2011 files have none), so many lines are measured from geometry. That is a fair demo of formulas and traceability.
- Re-run the regression tools on each chosen model before offering it: a sample that raises many questions or
  measures badly is a poor first impression.
- Translations: the catalogue's descriptions go through `apps/app/messages`; the credit lines stay as the licence
  requires them.

## Recommended set

| # | Model | What it is | Schema, size | Licence and credit | Why |
|---|---|---|---|---|---|
| 1 | **KIT FZK Haus** (`AC20-FZK-Haus.ifc`) | Small fictional two-storey house: 13 walls, 4 slabs, 5 doors, 11 windows, a stair | IFC4, ArchiCAD 20, 2.6 MB | KIT: "for unrestricted use"; credit "Institute for Automation and Applied Informatics (IAI) / Karlsruhe Institute of Technology (KIT)" | **The first sample**: small enough to check every line by hand; quantities present. Replaces the Duplex |
| 2 | **KIT Office Building** (`AC20-Institute-Var-2.ifc`) | Fictional five-storey office: 121 walls, 26 slabs, 77 doors, 206 windows, 4 stairs, 82 spaces | IFC4, ArchiCAD 20, 10.9 MB | KIT, as #1 | A realistic building with many openings; base quantities present |
| 3 | **KIT Smiley West** (`AC-20-Smiley-West-10-Bldg.zip`) | A terrace of 10 houses: 281 walls, 120 slabs, 20 columns, 30 stairs, 120 railings | IFC4, ArchiCAD 20, 6.1 MB (1.3 MB zipped) | KIT, as #1 | Repeated units show grouping and totals |
| 4 | **Gymzaal Amersfoort** ("Example project location") | A real sports hall (NL), Revit 2020: 78 walls, 24 slabs, 30 columns, 2 roofs, 27 curtain walls | IFC4, 3.0 MB | CC BY 4.0 (the repo's contribution terms; the folder names no licence); credit "buildingSMART community Sample-Test-Files, Gymzaal Amersfoort (HTW Dresden)" | The best `Qto_*BaseQuantities` coverage found; non-residential |
| 5 | **Medical-Dental Clinic** | A real two-storey clinic in five models: architecture, structure (195 columns, 738 beams, 96 footings), HVAC, plumbing, electrical | IFC2x3, Revit 2011, 13 MB (A), 19 MB (S), MEP 7–56 MB | CC BY 4.0; credit "BSI (2020) "Medical-Dental Test Files," buildingSMART International" + URL; indicate changes | Federation across disciplines; no quantity sets, so measured from geometry. Offer A + S by default |
| 6 | **Esplanades** (`1807_EP_AR_v18.ifc`) | A real seven-storey apartment block in Tallinn: 846 walls, 297 windows, 80 roofs, 200 railings, 200 proxies | IFC2x3, ArchiCAD 22, 12.1 MB | CC BY 4.0, "© Esplan" | A real residential project outside DE/US; the proxies show the unmatched-element questions |

Optional, with conditions:

- **OpeningDesign Aalseth Residence** (`3196 Aalseth Lane.ifc`; IFC2x3, Revit 2019, 18.9 MB; a real US house with
  footings and 237 beams): **CC BY-SA 4.0**, credit "the entire team associated with the project". Fine when shipped
  unchanged; changed copies must stay CC BY-SA. Its name is a private client's street address.
- **buildingSMART Simple-Scene** (Architecture + Structural, IFC4, ~150 KB each, `Qto_*` sets): CC BY 4.0,
  © buildingSMART International. Too small to be realistic; only for a 30-second demo.

### Sources, pinned

| # | URL | Pin |
|---|---|---|
| 1 | http://www.ifcwiki.org/images/e/e3/AC20-FZK-Haus.ifc | sha256 `70cc8ff245fc0894201d96496c031005a5cbd7a96b22d8a1b87c5a883fb77994` (2,570,803 bytes) |
| 2 | http://www.ifcwiki.org/images/9/98/AC20-Institute-Var-2.ifc | sha256 `cfb2124497b25d9a72101075e84be0feb44ff669cb1bd3251be11efebeea945c` (10,934,237 bytes) |
| 3 | http://www.ifcwiki.org/images/c/c8/AC-20-Smiley-West-10-Bldg.zip | zip sha256 `b63301362117534946856474c32577261ab8e7ce1098a881f759f5fd3b4acb29`; inner .ifc `26734e67bdc0fd2ab30cb560bddc279a0a4f23eb4d28861509524e4bbe201c48` |
| 4 | https://media.githubusercontent.com/media/buildingsmart-community/Community-Sample-Test-Files/e464f801719a0aa108cfcd8fd279f20cd91069ce/IFC%204.0.2.1%20(IFC%204)/Example%20project%20location/example%20project%20location.ifc | commit `e464f80`; sha256 `2c12c00c675e43fb872af8bec583c29e887e75a40c614d8585abcc2baf7590ed` |
| 5 | https://media.githubusercontent.com/media/buildingsmart-community/Community-Sample-Test-Files/e464f801719a0aa108cfcd8fd279f20cd91069ce/IFC%202.3.0.1%20(IFC%202x3)/Medical-Dental%20Clinic/Clinic_Architectural.ifc (and `Clinic_Structural.ifc`, `Clinic_HVAC.ifc`, `Clinic_Plumbing.ifc`, `Clinic_Electrical.ifc`) | commit `e464f80`; A sha256 `2ac970ce065ecac4e0c9e5f453a257169e90d0067f419b7e33533a64ef837880`, S `325287b375f154dc79504c4bbf67b40c501f458f23a8c4ba13b27171e00533d8` |
| 6 | https://media.githubusercontent.com/media/buildingsmart-community/Community-Sample-Test-Files/e464f801719a0aa108cfcd8fd279f20cd91069ce/IFC%202.3.0.1%20(IFC%202x3)/Esplanades/1807_EP_AR_v18.ifc | commit `e464f80`; sha256 `b97db10a2cb679a6543ccf4e34cfa8e77753f14e67f51b403e6cd9a819e3748f` |
| Aalseth | https://raw.githubusercontent.com/OpeningDesign/Aalseth_Residence/041509c70a5cffc9338f6679d094e98337862902/Models%20%26%20CAD/BIM/3196%20Aalseth%20Lane.ifc | commit `041509c`; sha256 `02dcfe6aace74af3f226c67f74ebebd7f9ba70337a9c97948fb44f62acd212f1` |
| Simple-Scene | https://raw.githubusercontent.com/buildingSMART/Sample-Test-Files/5030f652e85d3e679b392fcb38bfa3328d6d9f79/IFC%204.0.2.1%20%28IFC%204%20ADD2%20TC1%29/Simple-Scene/Building-Architecture.ifc | commit `5030f65`; sha256 `8790a1e193e82b8e7e7f337ec2633cd40f2120590317a1443503a25b079e2e80` |

Where the licences are stated:
[KIT IFC Examples](https://www.ifcwiki.org/index.php?title=KIT_IFC_Examples) ·
[Community-Sample-Test-Files README](https://github.com/buildingsmart-community/Community-Sample-Test-Files/blob/e464f801719a0aa108cfcd8fd279f20cd91069ce/README.md) ·
[Clinic README](https://github.com/buildingsmart-community/Community-Sample-Test-Files/blob/e464f801719a0aa108cfcd8fd279f20cd91069ce/IFC%202.3.0.1%20(IFC%202x3)/Medical-Dental%20Clinic/README.md) ·
[Esplanades readme](https://github.com/buildingsmart-community/Community-Sample-Test-Files/blob/e464f801719a0aa108cfcd8fd279f20cd91069ce/IFC%202.3.0.1%20(IFC%202x3)/Esplanades/readme.md) ·
[Aalseth README](https://github.com/OpeningDesign/Aalseth_Residence/blob/041509c70a5cffc9338f6679d094e98337862902/README.md) ·
[Sample-Test-Files LICENSE](https://github.com/buildingSMART/Sample-Test-Files/blob/5030f652e85d3e679b392fcb38bfa3328d6d9f79/LICENSE)

**Before shipping the KIT models**, ask KIT IAI for a one-line written confirmation that "unrestricted use" covers
use in a commercial product: the wording is informal and there is no licence file.

## Not usable

| Source | Why |
|---|---|
| **Schependomlaan** (openBIMstandards archive, the community repo, and youshengCode's `Ifc2x3_SampleCastle.ifc`, which is the same file) | The archive's LICENSE.MD says CC BY 4.0, "(C) original owners", but the dataset's README says the owners allowed use "for scientific and academic purposes". Conflicting, so not cleared for a commercial product |
| **youshengCode/IfcSampleFiles** | No licence. Its Duplex is byte-identical to the community repo's (CC BY 4.0): take it from there. Its Revit files are Autodesk's sample house |
| **IfcOpenShell/files** | No licence; mostly issue and edge-case files |
| **opensourceBIM/TestFiles** | A blanket GPL-3.0 "© BIMserver.org" over third-party models (KIT, Autodesk, HITOS): doubtful. Use the KIT originals |
| **Autodesk Revit samples** (in any mirror, e.g. ThatOpen's `school_str.ifc`, the "rac basic sample project") | Autodesk's, no open licence |
| **ThatOpen web-ifc test files, xBIM samples** | No per-file licence; many are copies of the files above or issue attachments |
| Unit-test and infrastructure files (ISO spec snippets, bridges, roads, the 395 MB bSDD demo) | Not buildings, or not realistic |

Worth a later look: the **Open IFC Model Repository** (University of Auckland, about 130 models; re3data lists CC BY
3.0, but no per-model terms were found because the site is a JavaScript app) and **Molio_with_URIs.ifc** in the
community repo (CC BY 4.0 by the repo's terms, but the origin is unclear).

If the Duplex is kept anywhere user-facing, credit it from the community repo: "BSI (2020) "Duplex Apartment Test
Files," buildingSMART International", CC BY 4.0.
