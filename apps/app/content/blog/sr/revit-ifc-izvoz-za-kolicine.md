---
title: Kako izvesti Revit u IFC tako da količine prežive izvoz
description: Podešavanja Revit IFC izvoza koja odlučuju šta obračun količina može da izmeri, od izvoznika i IFC verzije do osnovnih količina, faza, prostorija i klasa.
date: 2026-12-15
key: revit-ifc-export-for-quantities
tags: [ifc, revit, export, quantities]
---

Revit model može da sadrži sve što je potrebno za obračun količina, a da ipak da IFC fajl koji se loše meri. Zidovi stižu bez površina, nameštaj postaje anonimni proxy objekat, jedan stub se pojavljuje dvaput, a prostorije nedostaju jer niko nije zadao njihovu visinu. Skoro sve to se odlučuje u podešavanju izvoza, a ne u samom modelu.

U nastavku su podešavanja koja su važna za količine, redom kojim na njih nailazite, a na kraju je kontrolna lista. Nazivi opcija se menjaju između verzija Revita i izvoznika, pa tamo gde se oznaka razlikuje opisujemo šta treba tražiti umesto da citiramo tačan naziv.

## Ugrađeni izvoznik ili open-source izvoznik

Revit dolazi sa ugrađenim IFC izvoznikom. Autodesk izvoznik objavljuje i kao open-source projekat, a instalacija novije verzije preuzima dijalog za izvoz. Ta izdanja izlaze između verzija Revita, pa ispravke klasa, skupova svojstava i količina do vas mogu stići ranije.

Za količine nije toliko važno koji izvoznik birate koliko to da svi na projektu koriste **istu verziju izvoznika** i **isto sačuvano podešavanje**:

- Dve verzije izvoznika mogu za isti zid da proizvedu različite klase, skupove svojstava i brojeve.
- Sačuvajte konfiguraciju kao imenovano podešavanje i držite je u šablonu projekta.
- Recite primaocu koje ste verzije Revita i izvoznika koristili. Aplikaciju koja je napisala fajl beleži i IFC zaglavlje.

## IFC verzija i model view definition

IFC verzija (šema) i model view definition (MVD) zajedno određuju kakve geometrije i podatke fajl sme da sadrži. Uobičajeni izbori u novijim verzijama Revita:

| Izbor | Geometrija | Tipična upotreba | Na šta paziti kod količina |
|---|---|---|---|
| IFC2x3 Coordination View 2.0 | Ekstruzije, solidi, otvori kao zasebni objekti koji prave šupljinu | Koordinacija, i dalje najšire podržano | Osnovne količine su često u skupu pod nazivom `BaseQuantities`, a ne pod `Qto_` nazivom |
| IFC4 Reference View | Uglavnom trougaone mreže (mesh) i jednostavne ekstruzije, otvori su već isečeni | Pregled, detekcija kolizija, referenciranje | Geometrija je gotov oblik, a ne parametarski; proverite da li slojevi materijala i dalje stižu |
| IFC4 Design Transfer View | Bogatija parametarska geometrija | Predaja modela radi daljeg uređivanja | Ne čita ga svaki alat dobro; testirajte pre nego što se oslonite na njega |

Ne postoji univerzalno tačan odgovor. Mnoge firme i dalje koriste IFC2x3 Coordination View 2.0 za rad sa količinama jer ga čita svaki alat. IFC4 Reference View je u redu za obračun količina sve dok osnovne količine, skupovi svojstava i veze otvora stižu, što potvrđujete otvaranjem rezultata. Izaberite jednu varijantu po projektu i zadržite je, kako bi se verzija 2 modela mogla porediti sa verzijom 1.

## Izvoz osnovnih količina

Ovo je najvažniji prekidač. U podešavanju izvoza, na kartici koja kontroliše skupove svojstava, postoji opcija za **izvoz osnovnih količina** (base quantities). Kada je uključena, izvoznik za svaki element koji može da izmeri upisuje `IfcElementQuantity`:

- U IFC4 to su standardni skupovi kao što su `Qto_WallBaseQuantities`, `Qto_SlabBaseQuantities` i `Qto_SpaceBaseQuantities`.
- U IFC2x3 fajlovima uobičajena konvencija je skup koji se jednostavno zove `BaseQuantities`.

Izvoznik ove vrednosti sam izračunava u trenutku izvoza. To nisu vrednosti iz Revitovih specifikacija (schedules), i ne dobija svaka klasa pun skup; u zavisnosti od verzije i MVD-a opcija se može ponašati i drugačije. Šta bi svaki skup trebalo da sadrži i koliko mu verovati, pogledajte u tekstu [Osnovne IFC količine objašnjene](/blog/ifc-base-quantities-explained).

Bez osnovnih količina alat za obračun mora da meri samo iz geometrije. To funkcioniše za čiste solide, ali gubi informacije koje je alat za izradu modela znao, na primer kako su razrešeni spojevi zidova.

## Skupovi svojstava koje vredi izvesti

Količine govore koliko, svojstva govore šta je to. Na istoj kartici naći ćete opcije za izvoz:

- **IFC uobičajeni skupovi svojstava** (`Pset_WallCommon`, `Pset_SlabCommon` i tako dalje). Oni nose `IsExternal` i `LoadBearing`, od kojih pravila merenja često zavise. Ostavite ovo uključeno i popunite odgovarajuće Revit parametre.
- **Revit skupovi svojstava**. Oni kopiraju Revitove parametre u skupove nazvane po grupama parametara (na primer `PSet_Revit_Dimensions`): drugi izvor dužina, površina i zapremina, plus informacije o fazama, po cenu većeg fajla.
- **Korisnički definisani skupovi svojstava** i **mapiranje parametara**: čist način da isporučite sopstvene deljene parametre, kao što je šifra radnog paketa, u imenovanim skupovima svojstava.
- **Specifikacije kao skupovi svojstava**: zgodno, ali nazivi skupova prate nazive specifikacija i menjaju se kad se specifikacija preimenuje.

Podaci o materijalu su važni koliko i svaka količina. Tipovi zidova, podova i krovova sa pravilnom složenom strukturom izvoze se kao skupovi slojeva materijala, sa po jednim slojem za svaki materijal i njegovom debljinom. Zid modelovan kao jedan generički sloj pod nazivom „Default" kasnije se ne može razdvojiti na zidanje, izolaciju i malter.

## Faze, vidljivost i šta završava u fajlu

Nekoliko podešavanja odlučuje koji se elementi uopšte izvoze:

- **Faza za izvoz.** Izaberite fazu koju predračunavate. Kod radova na rekonstrukciji proverite da postojeći i srušeni elementi nose parametre faze, kako bi ih obračun mogao tretirati odvojeno.
- **Izvoz samo elemenata vidljivih na pogledu.** Kada je uključeno, filteri pogleda i skrivene kategorije ograničavaju izvoz: korisno za izostavljanje okruženja parcele, opasno kada je neko ostavio skrivenu kategoriju.
- **Opcije dizajna (design options).** Proverite koja opcija završava u fajlu. Ako u jednom obračunu predračunavate dve opcije krova, obe se broje.
- **Povezani modeli (linked models).** Novije verzije mogu da izvezu veze kao zasebne fajlove ili da ih uključe. Odlučite namerno; pogledajte problem duplikata niže.

Dobra navika je poseban 3D pogled za IFC izvoz, umesto onog pogleda koji je slučajno bio otvoren.

## Podela zidova i stubova po etažama

Novije verzije izvoznika nude opciju da se zidovi i stubovi (a u nekim verzijama i kanali) dele po etažama. Kada je isključena, zid koji prolazi kroz tri etaže je jedan element dodeljen jednoj etaži. Kada je uključena, postaje tri elementa, po jedan za svaku etažu.

Za količine je podela obično ono što želite: predmeri se često predračunavaju etaža po etaža. Dva upozorenja:

- Podeljeni elementi dobijaju sopstvene GlobalId vrednosti. Ako opciju menjate između verzija modela, svaki zahvaćeni zid izgleda kao obrisan i ponovo napravljen, što kvari svako poređenje između verzija.
- Podela prati nivoe koje izvoznik tretira kao etaže zgrade (u Revitu, nivoi označeni kao etaže). Referentni nivo koji nije etaža ništa ne deli, zato prvo proverite podešavanje nivoa.

## Prostorije i prostori

Prostorije se izvoze kao `IfcSpace`, odakle dolaze završni podovi, plafoni, lajsne i zidne obloge po prostorijama. Da bi stigle u upotrebljivom stanju:

- Prostorije moraju imati stvarnu visinu (gornja granica i pomak), inače telo prostora ispadne ravno ili nedostaje.
- Kada izvozite iz 3D pogleda, potražite opciju za uključivanje prostorija u izvoz iz 3D pogleda; bez nje prostorije mogu biti izostavljene.
- Podešavanje granica prostora (nema, 1. nivo, 2. nivo) kontroliše da li fajl beleži koja strana zida ograničava koju prostoriju. Granice drugog nivoa su najdetaljnije, a na velikim modelima i najskuplje za izvoz.
- Površina prostorije u Revitu prati projektno podešavanje izračunavanja površina i zapremina (na završnoj obradi zida, na osi zida, na jezgru zida i tako dalje). Površina koju izvoznik upiše za prostor zato može da se razlikuje od površine solida prostorije. Znajte koju od njih koristi vaš predmer.

## IFC klase i klasifikacija

Svaki element mora imati ispravnu IFC klasu: zid mora biti `IfcWall`, plafon `IfcCovering`, krov `IfcRoof` ili `IfcSlab`. Revit to određuje na osnovu kategorije i izuzetaka:

- Tabela **mapiranja kategorija** mapira svaku Revit kategoriju u IFC klasu. U novijim verzijama dostupna je iz opcija IFC izvoza. Kategorije podešene na „not exported" nestaju bez upozorenja.
- Parametar pod nazivom `IfcExportAs` na familiji ili tipu zamenjuje klasu, a `IfcExportType` zadaje unapred definisani tip. Tako familija Generic Model postaje `IfcFooting` umesto proxy objekta.
- Klasifikacione šifre mogu se izvesti kao `IfcClassificationReference`. Izvoznik nudi podešavanja klasifikacije na kartici skupova svojstava, a novije verzije čitaju parametar šifre koji popunjavate po tipu. Klasifikaciona referenca je korisna za grupisanje, ali nikada ne bi trebalo da bude jedino što obračunu govori šta je element.

## Česti propusti

### Količine nedostaju

Opcija osnovnih količina bila je isključena, izvoznik ne upisuje skup za tu klasu, ili element nema solidnu geometriju koju izvoznik može da izmeri (familija samo u 2D, familija samo sa šupljinom). Izvezite ponovo sa uključenom opcijom i pre slanja fajla u pregledaču proverite nekoliko elemenata svake klase.

### Sve je proxy

Generic Models, in-place familije i kategorije koje nedostaju u mapiranju izvoze se kao `IfcBuildingElementProxy`. Proxy ima geometriju, ali nema značenje: obračun ga može prebrojati ili izmeriti, ali ne može znati da li je temelj ili kuhinjski element. Mapirajte kategoriju ili postavite `IfcExportAs` na tipu.

### Elementi dvaput brojani između modela

Arhitekta modeluje noseće stubove i ploče kao rezervne elemente (placeholders), a građevinski inženjer modeluje prave. Izvoze se oba, i svaki stub sada postoji dvaput, pod različitim GlobalId vrednostima, pa ništa ne označava da je reč o istom objektu. Dogovorite koja disciplina poseduje koje elemente, i ili izostavite rezervne elemente, ili obezbedite da obračun zna koji model ima prednost. Ako izvoz uključuje povezani model koji se isporučuje i zasebno, isti objekti stižu dvaput sa istim GlobalId vrednostima.

### Otvori nisu tamo gde očekujete

Vrata i prozori obično prave otvor u zidu domaćinu. Familije vezane za zid bez isecanja, in-place šupljine i otvori nacrtani kao zasebni solidi ne daju uvek `IfcOpeningElement`. Neto površine se tada ne slažu sa onim što vidite. Pogledajte [bruto i neto površinu zida iz IFC-a](/blog/gross-vs-net-wall-area-ifc).

## Kontrolna lista

1. Ista verzija Revita i izvoznika za ceo tim; sačuvano, imenovano podešavanje izvoza.
2. IFC verzija i MVD izabrani po projektu i zadržani za svaku verziju modela.
3. Izvoz osnovnih količina: uključen.
4. IFC uobičajeni skupovi svojstava: uključeni; `IsExternal` i `LoadBearing` popunjeni na tipovima.
5. Složene strukture za zidove, podove i krovove sa stvarnim materijalima.
6. Faza za izvoz postavljena na projektnu fazu koja se predračunava.
7. Poseban pogled za izvoz; filteri vidljivosti i skrivene kategorije provereni.
8. Podela zidova i stubova po etažama: odlučena jednom, nikada promenjena usred projekta.
9. Prostorije sa stvarnim visinama; prostorije uključene u izvoz; granice prostora postavljene po potrebi.
10. Mapiranje kategorija pregledano; nijedna važna kategorija nije izvezena kao proxy niti je izostavljena.
11. Vlasništvo nad dupliranim elementima dogovoreno između disciplina; povezani modeli izvezeni jednom.
12. Kontrola uzorkom: otvorite fajl, izaberite jedan zid, ploču, vrata, prostoriju; potvrdite da skupovi količina i svojstva postoje.

## Kuda ovo vodi

Čist izvoz je pola posla; druga polovina je kritičko čitanje. boqlet prvo čita `Qto_` skupove, zatim generički `BaseQuantities` i Revitove sopstvene skupove, poredi svaku vrednost sa geometrijom elementa i pita vas kada se ne slažu, tako da se loš izvoz pojavljuje kao pitanje, a ne kao tiha greška. Više o čitanju IFC-a za količine nalazi se na [blogu](/blog).
