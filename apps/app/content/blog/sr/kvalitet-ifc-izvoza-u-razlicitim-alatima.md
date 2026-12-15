---
title: Pregledali smo stotine javnih IFC fajlova iz desetina alata za modeliranje. Evo šta kvari količine.
description: Šta nas je 309 javnih IFC fajlova iz 28 aplikacija naučilo o izvozima koji kvare količine, od neispravnih fajlova i starih šema do nepoznatih naziva.
date: 2026-12-15
key: ifc-export-quality-across-authoring-tools
tags: [ifc, export, data-quality, quantities]
---

Svaki alat za obračun količina tvrdi da čita „bilo koji IFC". Pravo pitanje je šta se dešava nakon što se fajl otvori. Da bismo to saznali, popisali smo javne IFC fajlove koje smo mogli da nađemo u nekoliko otvorenih repozitorijuma, pročitali zaglavlje svakog fajla i pokrenuli naš mehanizam za količine nad onolikim brojem koliko smo mogli. Ovaj članak sažima taj katalog: šta smo pregledali, šta ovde znači „testirano" i koji su se problemi ponavljali.

Svi brojevi u nastavku potiču iz kataloga našeg korpusa u stanju od poslednjeg ažuriranja (12. oktobar 2026). To su brojevi fajlova, a ne ocene bilo kog alata ili projekta.

## Šta smo pregledali

Katalog navodi fajlove iz pet javnih repozitorijuma: buildingSMART sertifikacionih skupova podataka, buildingSMART primera iz specifikacije IFC 4.x, OpenIFC Model Repository, modela koje je prikupio EU projekat DURAARK i arhiviranog skupa podataka stvarnog stambenog projekta. Navodi i linkove iz jednog javnog indeksa čija preuzimanja više ne rade.

| Korak | Fajlova |
|---|---:|
| Unosa u katalogu | 449 |
| Link za preuzimanje ne radi | 17 |
| Nečitljivo (greške u STEP sintaksi) | 5 |
| Šema starija od IFC2x3 | 47 |
| Označeno samo po zaglavlju, nije pokrenuto | 71 |
| **Pokrenuto kroz mehanizam** | **309** |

Od 71 fajla koje smo samo označili, 40 je ponavljalo kombinaciju alata, verzije, šeme i discipline koju smo već pokrenuli, 7 su bili 4D snimci modela koji smo već pokrenuli, a ostali su bili preveliki za taj prolaz. Ukupno 30 fajlova većih od 60 MB, najveći od 288 MB, nije pokrenuto. Najveći fajl koji smo pokrenuli imao je 60 MB, a najviše elemenata u jednom fajlu bilo je 11.451.

### Šta ovde znači „testirano"

Ovo je važno, pa to kažemo jasno. Fajl se računa kao **testiran** kada ga je mehanizam parsirao, iz njega generisao predmer na osnovu primera presetova, i kada su oba izlaza bila ispravno oblikovana prema našim ugovorima o podacima. Testirano znači *mehanizam radi nad fajlom i izlaz je ispravno oblikovan*. To **ne** znači da su količine proverene. Količine su prema nezavisnom premeru proverene samo na nekoliko referentnih fajlova, kao što su javni uzorak duplexa i buildingSMART uzorci, a ne na ovom korpusu.

Tih 309 testiranih fajlova deli se na dva statusa.

- **Završeno** (142 fajla): nijedno pitanje ne blokira predmer.
- **Potreban unos** (167 fajlova): mehanizam je radio, ali je bar jedno blokirajuće pitanje ostalo otvoreno, najčešće naziv materijala koji rečnik nije poznavao.

U tom prolazu nije bilo grešaka mehanizma ni isteka vremena.

## Alati, šeme i starost

Tih 309 testiranih fajlova nosi 30 različitih oznaka alata u zaglavlju: 28 imenovanih aplikacija, plus fajlove čije zaglavlje ne navodi prepoznatljiv alat (20 fajlova) i ručno pisane primere iz specifikacije (46 fajlova). Kreću se od alata za projektovanje kao što su Archicad, Revit, Tekla Structures, Allplan i Vectorworks, preko alata za instalacije, do konvertera i test aplikacija.

| Šema | Testiranih fajlova |
|---|---:|
| IFC2x3 | 222 |
| IFC4 | 31 |
| IFC4.3 | 56 |

Broj za IFC4.3 preuveličava stanje korpusa: 46 od tih 56 su ručno pisani primeri iz specifikacije, a ostalih 10 je jedna sertifikaciona scena izvezena iz jednog alata. Nemamo nijedan IFC4.3 fajl iz stvarnog projekta.

Korpus je i star. Od 251 testiranog fajla sa čitljivim datumom izvoza, 190 je izvezeno pre 2017, 31 između 2017. i 2024, a 30 je sertifikaciona scena iz 2026. Javni IFC fajlovi su obično oni koje je neko podelio pre mnogo godina. Imajte to na umu dok čitate lekcije u nastavku: noviji izvozni moduli ispravljaju neke od ovih problema, a neki se tiču načina na koji su modeli izgrađeni, a ne izvoznika.

## Lekcija 1: neki fajlovi uopšte nisu upotrebljiv IFC

Pet fajlova nije moglo da se pročita zbog grešaka u STEP sintaksi. Drugde u katalogu naišli smo na pokazivač sistema za kontrolu verzija sačuvan umesto modela i na fajlove čiji su nazivi tvrdili jedan alat, dok je zaglavlje navodilo drugi.

Šta uraditi: nikad ne verujte nazivu fajla. Zaglavlje (prvih nekoliko redova fajla) navodi šemu i, obično, aplikaciju i verziju koja ga je napisala. boqlet pri prijemu fajla proverava prve bajtove i zaglavlje, a fajl koji nije IFC, koristi nepodržanu šemu ili se ne može pročitati završava jasnim razlogom umesto praznog predmera.

## Lekcija 2: stare šeme su i dalje u opticaju

47 fajlova koristi šeme starije od IFC2x3: 23 IFC 2.0, 8 IFC2x i 16 IFC2x2. Naš čitač, kao i biblioteka otvorenog koda na kojoj je izgrađen, čita samo IFC2x3, IFC4 i IFC4.3.

Malo je verovatno da ćete na novom projektu dobiti IFC2x2, ali arhive i projekti rekonstrukcije ih vraćaju. Rešenje je na strani pošiljaoca: otvorite izvorni model u aktuelnom alatu i izvezite ga ponovo.

## Lekcija 3: mehanizam je radio, nazivi nisu

Ovo je najveći pojedinačni nalaz. 167 od 309 testiranih fajlova završilo je u statusu „potreban unos", a **161 od njih blokirali su nazivi materijala koje rečnik nije prepoznao**. Ostalih 6 blokirale su vrednosti koje je pravilo trebalo, a fajl ih nije sadržao. Kroz tih 167 fajlova bilo je 1.209 blokirajućih pitanja, oko sedam po fajlu.

Ako izostavimo ručno pisane primere iz specifikacije i sertifikacionu scenu i gledamo samo fajlove iz stvarnih projekata, 154 od 228 zahtevalo je unos.

Nazivi su se grupisali u nekoliko vrsta.

- **Nazivi na lokalnom jeziku.** Holandski, nemački i norveški nazivi materijala činili su većinu preostalog, zajedno sa nazivima na drugim pismima.
- **Rezervisana mesta.** Najmanje 62 fajla imalo je rezervisano mesto među blokirajućim nazivima: „Default", „Undefined/Undefined", `<Unnamed>`, „Name of the material used for the wall" ili lokalnu reč za „prazno".
- **Kancelarijske šifre i nazivi proizvoda.** Nazivi slojeva sa numeracijom firme, naziv proizvoda proizvođača, boja ili render materijal kao što je „Matte".

Ništa od toga, strogo gledano, nije greška u fajlu. IFC standardizuje klasu elementa, a ne reči u njegovom nazivu. Ali obračun količina ne može da formira cenu za „Default", a alat koji nepoznat naziv tiho mapira na najbliži pogodak daje brojeve koje niko ne može da odbrani. Nepoznat naziv tretiramo kao pitanje, na koje se odgovara jednom i koje se pamti, a pored engleskog rečnika dodali smo rečnike za nekoliko jezika. U aktuelnom mehanizmu nazivi koje rečnik prepoznaje kao rezervisana mesta, poput „Default", i dalje se pitaju, ali ne blokiraju predmer.

## Lekcija 4: elementi bez materijala ili geometrije

Provera ulaza mehanizma pokreće se nad svakim fajlom pre nego što se bilo šta izmeri. U testiranim fajlovima otkrila je sledeće.

| Provera | Fajlova | Elemenata |
|---|---:|---:|
| Element nema materijal | 65 | 11.156 |
| Element nema geometriju tela | 77 | 8.575 |

Element bez materijala i dalje može da se prebroji i često izmeri, ali nijedno pravilo koje bira po materijalu (beton, zidanje, drvo) ne može da ga svrsta. Element bez geometrije može se izmeriti samo iz količina koje je izvoznik upisao, a ako ih nema, stavka ostaje označena.

Elementi bez materijala često potiču od čeličnih veza, generičkih objekata i familija kojima materijal nikada nije dodeljen. Elementi bez geometrije često su rezervisana mesta, sklopovi čiji se delovi nalaze u modelu druge discipline ili objekti anotacije izvezeni kao građevinski elementi.

## Lekcija 5: ne verujte jednom broju

Ista provera poredi i ono što alat za modeliranje navodi sa onim što kaže geometrija.

| Provera | Fajlova | Elemenata |
|---|---:|---:|
| Navedena zapremina se razlikuje od geometrije za više od 1 % | 50 | 10.742 |
| Mreža imala nedosledan redosled lica (popravljeno pre merenja) | 66 | 188 |
| Mreža nije zatvorena (geometrijska zapremina nepouzdana) | 115 | 390 |

Nije svaka razlika greška. Navedena zapremina je obično svesna spojeva, dok sirova geometrija računa preklapanje na mestu gde se dva zida sastaju, pa su male razlike očekivane. Ali referentni duplex je pokazao kako izgledaju velike: zajednički zid čija je mreža imala nedosledan redosled lica izmerio je sirovo 433 m³, a 25,83 m³ nakon popravke. Drugi javni uzorak koji koristimo za testiranje navodi zapreminu svake ploče hiljadu puta veću, što je greška u jedinicama u izvozu.

Zato boqlet čuva oba broja. Navedena vrednost se koristi kada je verodostojna, geometrija kada je navedena vrednost očigledno pogrešna, razlika iznad praga koji je odredila firma postaje pitanje, a svaka usvojena vrednost beleži odakle potiče.

## Lekcija 6: proksiji, spljošteni podaci i nedostajući skupovi količina

Katalog ih ne broji po fajlu, ali su se pojavljivali dovoljno često da ih imenujemo.

- **Proksiji.** Infrastruktura izvezena u IFC2x3 ili IFC4 stiže kao generički proksiji unutar „zgrade", jer te šeme nemaju klase za puteve i pruge. Samo IFC4.3 ih nosi. Mnogi modeli zgrada izvoze i nameštaj, opremu i objekte okruženja kao proksije.
- **Spljošteni izvozi.** Jedan 4D alat je izvezao projektni model bez materijala, bez tipova i sa svim skupovima svojstava spljoštenim u jedan skup. Mehanizam sada takav skup vraća u skupove koje imenuje, ali nijedan obračun količina ne može povratiti tip koji nikad nije upisan.
- **Bez skupova količina.** Neki fajlovi, uključujući referentni duplex, ne nose nikakve IFC osnovne količine, samo sopstvene vrednosti svojstava alata za modeliranje. Mehanizam tada meri iz geometrije, a vrednosti alata koristi kao unakrsnu proveru. Više o tome šta osnovne količine sadrže potražite u članku [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## Šta ovaj korpus ne govori

- **Tačnost.** Nijedan fajl u korpusu ne dolazi sa profesionalnim predmerom. Čist rad nije isto što i ispravno merenje.
- **Skorije verzije alata.** Ništa iz najnovijih izdanja glavnih alata za projektovanje, ništa iz alata otvorenog koda sa izvornim IFC-om.
- **Veliki modeli.** Fajlovi veći od 60 MB nisu pokrenuti u ovom prolazu.
- **Federacija u velikom obimu.** Arhitektura i konstrukcija kombinovane su samo na dva stvarna para; nijedan model instalacija nije federisan.

Granice objavljujemo jer one određuju koliko se možete osloniti na rezultate.

## Kratka lista za vaš sledeći izvoz

1. Izvezite IFC2x3 ili IFC4 iz aktuelne verzije alata i koristite ista podešavanja za svaku verziju modela.
2. Pre slanja otvorite fajl u pregledaču i pročitajte zaglavlje: šemu, aplikaciju, verziju.
3. Dodelite materijal svakom elementu i zamenite rezervisana mesta poput „Default" pre izvoza.
4. Držite nazive materijala i tipova dosledno u celom projektu, na jeziku na kojem kancelarija radi.
5. Uključite osnovne količine ako ih vaš izvoznik nudi.
6. Izbegavajte proksije tamo gde postoji odgovarajuća IFC klasa.

Podešavanja specifična za alate opisana su u člancima [exporting Revit to IFC for quantities](/blog/revit-ifc-export-for-quantities) i [the Archicad IFC translator for quantities](/blog/archicad-ifc-translator-for-quantities).

## Zaključak

Obrazac kroz 309 fajlova je dosledan: čitanje fajla retko je teško. Teško je ono što fajl ne kaže, kao što su nepoznat materijal, nedostajuća vrednost ili dva broja koja se ne slažu. boqlet je izgrađen oko toga: izveštava šta je našao, pita ono što ne može da odluči i pamti odgovor za sledeću verziju modela. Više o tome kako radi nalazi se na [blogu](/blog), a planovi su na [stranici sa cenama](/pricing).
