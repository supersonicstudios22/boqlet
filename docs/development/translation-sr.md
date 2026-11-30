# Serbian UI translation (sr): conventions and glossary

The second UI language (review D-08). Serbian, **Latin script, ekavian**, formal address (**Vi** forms in
verbs: "Izaberite", "Sačuvajte"; pronoun "vi" lower-case inside sentences, as the existing emails write
it). Translations are data in `apps/app/messages/sr/*.json`, one file per namespace, the same keys as
`messages/en`. `node apps/app/scripts/check-locale.mjs sr` checks keys, ICU arguments, tags and
`select` options; a `plural` needs Serbian's categories `one`, `few`, `other` (keep any `=0`/`=1` English
has). The owner (or a native reviewer) reviews the wording; this file is the reference for that review.

## Rules

- Keep **everything inside `{…}`** as it is: argument names, `plural`/`select` keywords and the option
  keys of a `select`. Translate only the text inside the options. Keep `#` in plural options.
- Keep **rich-text tags** (`<link>…</link>`, `<b>…</b>`, `<terms>…</terms>`) with the same names; translate
  the text between them.
- Keep product and technical names: **boqlet** (lower-case), IFC, IfcWall and other IFC class names,
  GlobalId, bSDD, Excel, CSV, JSON, PDF, URL, API, SSO, MFA, ISO codes, unit symbols (m², m³, kg, t),
  keyboard keys (Ctrl+K, ⌘K, Esc, Enter), code ids in `backticks`, file names, email addresses, example
  values that are data (codes like "D.01", names in a model such as "Wall-Ext").
- Sentence case as in English; no title case. Keep the punctuation style: "…" for ellipsis, en dash
  where English has one, quotation marks „…“ (U+201E … U+201C) in running Serbian text. Straight
  quotes stay only inside formula syntax and literal values typed into a field (`UNDER(material,
  "concrete")`, `"door"`, e.g. "IfcWall").
- When a text names another UI element (a tab, button, menu or section), quote that element's own
  Serbian label exactly, found by its key (search the English label in `messages/en`). Paths use
  " › ": „Podešavanja › Članovi“, „Napredno › Podešavanje pitanja“, „Šifarnik › Uvezi iz Excela ili
  CSV-a“, the table „Šifre po stavci“, the BoQ tabs „Podešavanje“, „Promene“, „Pitanja“, „Dnevnik“.
- Numbers, dates and units are formatted by the app, not in the text.
- Be as short as English where space is tight (buttons, column heads, tags). Buttons are imperatives
  ("Sačuvaj" in buttons is acceptable shorthand; prefer the formal "Sačuvajte" in sentences).
- Help texts read raw (`help.json` section bodies) are Markdown: keep `**`, `*`, `-` lists, `#`
  headings and links exactly; translate the words.

## Glossary

| English | Serbian |
|---|---|
| Bill of Quantities, BoQ | predmer (pl. predmeri); "BoQ" in a label → "Predmer" |
| line (of a BoQ) | stavka |
| item (a rule's item, a code-list item) | stavka (rule item: "stavka pravila"); item text → "opis stavke" |
| quantity | količina |
| unit | jedinica mere |
| subtotal / total | međuzbir / ukupno |
| group (by) | grupa / grupiši po |
| code, code list | šifra, šifarnik |
| classification | klasifikacija |
| rule set | skup pravila |
| rule | pravilo |
| dictionary | rečnik |
| term (dictionary term) | termin |
| name (unknown name) | naziv (nepoznat naziv) |
| preset (a Library document) | šablon |
| Library | Biblioteka |
| draft / publish / version | nacrt / objavi / verzija |
| As modelled | Kako je modelovano |
| question / answer / decision | pitanje / odgovor / odluka |
| blocking question | blokirajuće pitanje |
| contradiction | neslaganje |
| unmatched (element) | nepokriveno (element koje nijedno pravilo ne meri) |
| model, model version | model, verzija modela |
| upload | otpremi / otpremanje |
| parse (a model) | obrada (modela) |
| run (of the engine) | obračun (pl. obračuni) |
| generate (a BoQ) | obračunaj / obračunajte (predmer); "Generate again" → „Obračunaj ponovo“; "generated" → „obračunat(o)“ |
| create (a BoQ, a project) | napravi / napravite: "Create BoQ" → „Napravi predmer“ (never used for generate) |
| the engine (in prose) | obračun where the calculation or its result is meant („vrednost iz obračuna“, „obračun meri“); mehanizam obračuna where the program itself acts (checks, reads, evaluates, understands): „Mehanizam obračuna je proverava“. Never „sistem“ |
| suggester (AI name proposals) | sistem za predloge |
| preview (of a draft, of the setup) | pretpregled (button and title „Pretpregled“) |
| measure, measured as | meri, mereno kao |
| formwork / reinforcement / concrete | oplata / armatura / beton |
| wall, slab, column, beam, roof, opening | zid, ploča, stub, greda, krov, otvor |
| finish (surface) | obloga / završna obrada |
| storey | sprat (etaža) |
| element | element |
| trace, "How it is calculated" | „Kako je izračunato“ |
| edit (a line), manual line | izmena (stavke), ručno dodata stavka |
| export | izvoz / izvezi |
| share link | link za deljenje |
| review, approve, reviewer, approver | pregled, odobri, recenzent, odobravalac |
| saved version, working version | sačuvana verzija, radna verzija |
| issue / "to send" (export profile) / working | za slanje / radni |
| file | datoteka (never „fajl“) |
| workbook (Excel) | radna sveska; "Working workbook" → „Radna sveska (svi listovi)“, "the workbook to send" → „sveska za slanje“ |
| template (Excel template of a preset) | predložak („Preuzmi prazan predložak“); „šablon“ is only a preset, „obrazac“ only a form or a pattern (regular expression) |
| sheet (of a workbook) / sheet (the BoQ table) | list / tabela |
| watermark | vodeni žig |
| project, project lead, estimator | projekat, rukovodilac projekta, procenitelj |
| organisation, owner, admin, member, library editor | organizacija, vlasnik, administrator, član, urednik biblioteke |
| invitation, invite | pozivnica, pozovi |
| seat (plan) | mesto (korisničko mesto) |
| plan, limit, billing | plan, ograničenje, naplata |
| processing minutes | minuti obrade |
| sign in / sign out / sign up | prijavi se / odjavi se / napravi nalog |
| password, account, session | lozinka, nalog, sesija |
| settings | podešavanja |
| notification | obaveštenje |
| audit log | dnevnik promena (revizija) |
| log (engine) | dnevnik obračuna |
| warning | upozorenje |
| viewer (3D) | 3D prikaz |
| dashboard | početna strana |
| setup (wizard) | početno podešavanje |
| sample project | primer projekta |
| federation (of models) | spajanje modela (federacija) |
| platform admin | administrator platforme |
| terms of use / privacy notice | uslovi korišćenja / obaveštenje o privatnosti |
| support | podrška |
| discipline (of a model) | disciplina (never „struka“; „struka“ stays for trades) |
| scope (of a model, in a BoQ) | obuhvat |
| claim (a rule item's claim, double-count check) | prisvajanje / prisvaja („Prisvajanja“); never „obuhvat“, which is scope |
| double count | dvostruko merenje / dvostruko računanje |
| measurement family (count, length, area, volume, mass) | vrsta merenja |
| family (Revit family) | familija |
| tag, tags | oznaka, oznake (never „tag“) |
| company, firm, office | firma („rečnik firme“, „šabloni firme“); a dictionary or preset layer: globalni / firma / projekat, written „sloj: …“; „biro“ only for a design office in general prose |
| job (background work) | posao (pl. poslovi): „Posao nije uspeo“ |
| email | e-pošta (address: adresa e-pošte); one message: e-poruka |
| trial | probni period |
| plan entitlement / override | pravo (iz plana) / izuzetak |
| suspend, suspended | suspenduj, suspendovana (organizacija) |
| subscription | pretplata |
| archive / restore | arhiviraj / vrati (iz arhive); restore an edit → vrati |
| preliminaries / site setup | pripremni radovi / organizacija gradilišta |
| provisional sum | rezervisani iznos |
| lump sum | paušalni iznos |
| daywork | režijski rad (pl. režijski radovi) |
| line / rule item / code-list item | stavka (predmera) / stavka pravila / stavka šifarnika (šifra); "item list" → šifarnik; "item number" → šifra |
| section (of a classification, of Settings questions) | odeljak |
| face / side / edge (of an element) | lice (pl. lica) / strana / ivica: „oba lica“, „strana A“ |
| reveals | špalete |
| soffit | podgled |
| skirting | sokla |
| girth (developed width) | razvijena širina |
| void / recess | šupljina / niša |
| gross / net | bruto / neto |
| density | gustina |
| rounding, round to | zaokruživanje, zaokruži na |
| plate (IfcPlate) | pločasti elementi i paneli (not „ploče“, which is slab, nor „limovi“) |
| fitting (duct, cable carrier) / pipe fitting | fazonski komad / cevni fiting |
