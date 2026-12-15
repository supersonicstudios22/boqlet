---
title: IFC osnovne količine objašnjeno - što sadrže Qto skupovi i kada im vjerovati
description: Što Qto skupovi osnovnih količina sadrže za zidove, ploče, grede, stupove, vrata, prozore, obloge i prostore te kada im vjerovati više nego geometriji.
date: 2026-12-15
key: ifc-base-quantities-explained
tags: [ifc, quantities, base-quantities, qto]
---

Otvorite svojstva zida u IFC pregledniku i možda ćete naći skupinu `Qto_WallBaseQuantities` s duljinom, visinom, nekoliko površina i volumenom. Primamljivo je te brojeve prepisati ravno u troškovnik. Ponekad je to točno ono što treba. Ponekad skup nedostaje, napola je prazan ili je pogrešan tisuću puta.

Ovaj članak objašnjava što su osnovne količine, što skupovi sadrže za klase koje izmjera najčešće koristi i kako odlučiti kada im vjerovati, a kada izmjeriti geometriju.

## Što su osnovne količine

IFC razlikuje dvije vrste podataka o elementu:

- **Skupovi svojstava** (`IfcPropertySet`) opisuju što element jest: `IsExternal`, `LoadBearing`, protupožarna otpornost, proizvođač.
- **Skupovi količina** (`IfcElementQuantity`) opisuju koliko ga ima: duljine, površine, volumene, brojeve komada, težine.

Oboje se vežu na element preko `IfcRelDefinesByProperties`. Svaka vrijednost u skupu količina je tipizirana količina: `IfcQuantityLength`, `IfcQuantityArea`, `IfcQuantityVolume`, `IfcQuantityCount`, `IfcQuantityWeight` ili `IfcQuantityTime`. Vrijednosti koriste jedinice projekta osim ako količina ne navodi vlastitu.

**Osnovne količine** su standardni skupovi količina koje buildingSMART definira za svaku klasu. U IFC4 zovu se `Qto_<Class>BaseQuantities`, primjerice `Qto_WallBaseQuantities` ili `Qto_SpaceBaseQuantities`. U IFC2x3 datotekama uobičajena je konvencija skup naziva jednostavno `BaseQuantities`, s istom idejom i sličnim nazivima količina.

Dva svojstva osnovnih količina važnija su od bilo koje pojedinačne vrijednosti:

1. **Računa ih izvoznik.** Alat za izradu modela piše ih u trenutku izvoza, iz vlastitog modela. IFC datoteka ništa ne računa; preglednik samo prikazuje što je upisano.
2. **Neutralne su prema metodi.** IFC dokumentacija definira ih neovisno o bilo kojoj metodi mjerenja. `NetSideArea` nije "površina zida prema vašim pravilima"; to je sirova mjera koju vaša pravila mogu, ali i ne moraju koristiti.

Alati za izradu modela mogu pisati i vlastite skupove količina uz standardne ili umjesto njih, kao što su Revitove skupine parametara izvezene kao skupovi svojstava ili Archicadov vlastiti skup količina s nazivima na jeziku instalacije. Mogu biti korisni, ali svaki alat ih definira na svoj način.

## Što sadrže uobičajeni skupovi

Količine u nastavku su one definirane u IFC4 skupovima. Izvoznici pišu neke, sve ili nijednu od njih.

| Klasa | Skup količina | Tipične količine | Na što paziti |
|---|---|---|---|
| `IfcWall` | `Qto_WallBaseQuantities` | Length, Width, Height, GrossSideArea, NetSideArea, GrossFootprintArea, NetFootprintArea, GrossVolume, NetVolume | Bočne površine su na srednjoj ravnini, ne na strani; spojevi određuju duljinu |
| `IfcSlab` | `Qto_SlabBaseQuantities` | Width (obično debljina), Perimeter, GrossArea, NetArea, GrossVolume, NetVolume | Koja je to površina; uključuje li opseg rubove otvora |
| `IfcBeam` | `Qto_BeamBaseQuantities` | Length, CrossSectionArea, OuterSurfaceArea, GrossSurfaceArea, NetSurfaceArea, GrossVolume, NetVolume, težine | Duljina rezanja prema analitičkoj duljini; težina traži gustoću |
| `IfcColumn` | `Qto_ColumnBaseQuantities` | Isto kao grede | Visina tijela prema razmaku između razina |
| `IfcDoor` | `Qto_DoorBaseQuantities` | Width, Height, Perimeter, Area | Nazivna veličina prema otvoru koji ispunjava |
| `IfcWindow` | `Qto_WindowBaseQuantities` | Width, Height, Perimeter, Area | Isto kao vrata |
| `IfcCovering` | `Qto_CoveringBaseQuantities` | Width (debljina), GrossArea, NetArea | Mnoge obloge uopće nisu modelirane kao coverings |
| `IfcSpace` | `Qto_SpaceBaseQuantities` | Height, GrossFloorArea, NetFloorArea, GrossWallArea, NetWallArea, GrossCeilingArea, NetCeilingArea, GrossPerimeter, NetPerimeter, GrossVolume, NetVolume | Do koje je granice prostorija mjerena |

### Zidovi

Količine zidova najbolje su podržane i oko njih se najviše raspravlja. Bočne površine definirane su na srednjoj ravnini zida, pa površina ni jedne strane nije u skupu. Na uglovima spoj iz alata za izradu modela određuje koji zid posjeduje preklapanje, a to pomiče i duljinu i volumen. Otvori čine razliku između bruto i neto, a izvoznici se ne slažu oko toga koji se otvori računaju. Pojedinosti i primjer s izračunom nalaze se u članku [bruto i neto površina zida iz IFC-a](/blog/gross-vs-net-wall-area-ifc).

### Ploče

Površina ploče trebala bi biti tlocrtna površina ploče. U praksi je to jedna od vrijednosti koje se najviše isplati provjeriti: u jednom Revit IFC4 izvozu koji smo testirali `NetArea` svake ploče bila je njezina cijela površina (gornja, donja i rubovi), više od dvostruko veća od tlocrtne površine. Opseg je koristan za oplatu rubova, ali nije uvijek jasno uključuje li rubove otvora. Kose i vitoperne ploče čine "površinu" dvosmislenom: prava ploha ili tlocrtna projekcija.

### Grede i stupovi

Duljine su glavna količina za čelik i drvo, volumeni za beton. Alati za izradu modela za gredu često drže dvije duljine: fizičku (rezanu) duljinu tijela i analitičku duljinu između čvorova. Izvoznici ne upisuju svi istu u `Length`, pa provjerite koja je stigla. Težine se pojavljuju samo gdje izvoznik zna gustoću materijala, a nazivna masa čeličnog profila po metru nije isto što i volumen puta gustoća. Stupovi podijeljeni po etažama postaju po jedan element za svaku etažu, svaki sa svojom duljinom.

### Vrata i prozori

Širina i visina obično su nazivna veličina vrata ili prozora. To je ispravno za brojanje i opis jedinica, ali nije uvijek veličina konstruktivnog otvora, a on se odbija od zida. Za odbitke koristite dimenzije samog elementa otvora tamo gdje su dostupne (`Qto_OpeningElementBaseQuantities` u IFC4).

### Obloge

`IfcCovering` je namijenjen oblogama: podovima, stropovima, fasadnim oblogama, zidnim oblogama. Mnogi modeli ga ne koriste. Podne obloge često se modeliraju kao tanke ploče, zidne obloge kao tanki zidovi, a stropovi mogu biti jedini coverings u datoteci. Količine coveringsa tada su samo dio obloga, a ostatak treba pronaći po materijalu ili tipu.

### Prostori

Količine prostora pokreću podne, stropne i zidne obloge po prostorijama. Kvaka je granica: prostorija izmjerena do unutarnje plohe zidova, do njihove osi ili do jezgre daje različite površine. U Revitu, primjerice, površina prostorije slijedi postavku projekta (na završnoj obradi, osi, jezgri i dalje), pa prijavljena površina prostora ne mora odgovarati solidu samog prostora. Visina prostora određuje površine zidova i stropova, a prostor bez ispravne visine nema upotrebljiv volumen.

## Iz izvoznika ili iz geometrije

Svaki element s tijelom može se izmjeriti i iz geometrije: volumen solida, njegove plohe, omeđujući okvir. Ta dva izvora često se ne slažu, iz razumljivih razloga.

| Uzrok | Učinak |
|---|---|
| Spojevi | Alat za izradu modela zna koji element posjeduje spoj; solidi koji se preklapaju u datoteci mogu dvaput brojati isti volumen |
| Otvori i udubljenja | Prijavljene neto vrijednosti mogu, ali ne moraju uzeti u obzir udubljenja i rezove na rubu; geometrija pokazuje što je izrezano, ne i zašto |
| Slojevi | Prijavljene vrijednosti opisuju cijeli element; količine po sloju treba izračunati |
| Kvaliteta geometrije | Otvorene mreže ili mreže koje se same sijeku daju nepouzdane volumene; geometrija mjerena duž svjetskih osi krivo čita zarotirane elemente |
| Jedinice | Vrijednost zapisana u pogrešnoj jedinici može biti pogrešna za faktor 1.000 ili 1.000.000; vidjeli smo datoteku u kojoj je volumen svake ploče bio tisuću puta prevelik |
| Definicije | Svaki izvoznik tumači IFC definicije, ponekad drukčije od sljedećeg |
| Agregati | Krov sastavljen od ploča ili stubište sastavljeno od krakova može nositi količine na roditelju, na dijelovima ili na oboje |

Nijedan izvor ne pobjeđuje svugdje. Prijavljeni volumeni često su pouzdaniji na spojevima jer ih je alat za izradu modela riješio. Geometrija je pouzdanija kad prijavljena vrijednost nedostaje, nije vjerojatna ili je definirana drukčije od onoga što trebate, primjerice površina plohe umjesto površine srednje ravnine.

## Kada im vjerovati

Praktičan pristup, element po element:

1. **Koristite prijavljenu vrijednost kad postoji i slaže se s geometrijom** unutar tolerancije koju sami postavite. Slaganje je najjači dokaz koji ćete dobiti.
2. **Preferirajte geometriju kad prijavljena vrijednost nedostaje ili je nemoguća**: neto površina veća od bruto, omjer prema geometriji blizu 1.000, vrata šira od zida.
3. **Stanite i odlučite kad se ne slažu preko tolerancije.** Pogledajte element. Je li spoj, udubljenje, kosi vrh, greška izvoznika? Odluku donesite jednom po tipu elementa, a ne po elementu, i zabilježite je.
4. **Nikad ne miješajte bez traga.** Što god koristili, zabilježite izvor uz količinu kako bi ga recenzent mogao slijediti do broja.

Brze provjere koje hvataju većinu problema:

- `NetVolume` / `Width` prema `NetSideArea` za ravne zidove.
- `Length` x `Height` prema `GrossSideArea`.
- `NetArea` ploče prema tlocrtnom obrisu ploče.
- Ukupne vrijednosti po etaži prema specifikaciji izvezenoj iz alata za izradu modela.
- Nekoliko elemenata svake klase otvorenih u pregledniku prije mjerenja cijelog modela.

Za stranu izvoza vidi [postavke Revit IFC izvoza za količine](/blog/revit-ifc-export-for-quantities) i [postavke Archicad IFC translatora](/blog/archicad-ifc-translator-for-quantities).

## Kamo to vodi

boqlet slijedi ovaj pristup: prvo čita skupove `Qto_`, zatim generički `BaseQuantities` i skupove specifične za alat, mjeri geometriju svakog elementa i postavlja pitanje kad se ta dva ne slažu preko praga koji postavlja vaš ured. Svaki prihvaćeni broj bilježi je li došao iz datoteke, iz geometrije ili iz odluke osobe. Više članaka nalazi se na [blogu](/blog).
