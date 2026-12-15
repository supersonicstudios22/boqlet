---
title: Osnovne IFC količine objašnjene - šta Qto skupovi sadrže i kada im verovati
description: Šta Qto skupovi osnovnih količina sadrže za zidove, ploče, grede, stubove, vrata, prozore, obloge i prostore i kada im verovati više nego geometriji.
date: 2026-12-15
key: ifc-base-quantities-explained
tags: [ifc, quantities, base-quantities, qto]
---

Otvorite svojstva zida u IFC pregledaču i možda ćete naći grupu `Qto_WallBaseQuantities` sa dužinom, visinom, nekoliko površina i zapreminom. Primamljivo je prepisati te brojeve pravo u predmer. Ponekad je to sasvim ispravno. Ponekad je skup odsutan, upola prazan ili pogrešan za faktor hiljadu.

Ovaj tekst objašnjava šta su osnovne količine, šta skupovi sadrže za klase koje obračun najčešće koristi i kako odlučiti kada im verovati, a kada umesto toga meriti geometriju.

## Šta su osnovne količine

IFC razdvaja dve vrste podataka o elementu:

- **Skupovi svojstava** (`IfcPropertySet`) opisuju šta element jeste: `IsExternal`, `LoadBearing`, vatrootpornost, proizvođač.
- **Skupovi količina** (`IfcElementQuantity`) opisuju koliko ga ima: dužine, površine, zapremine, brojeve, težine.

Oba se vezuju za element preko `IfcRelDefinesByProperties`. Svaka vrednost u skupu količina je tipizirana količina: `IfcQuantityLength`, `IfcQuantityArea`, `IfcQuantityVolume`, `IfcQuantityCount`, `IfcQuantityWeight` ili `IfcQuantityTime`. Vrednosti koriste jedinice projekta, osim ako količina ne navede sopstvene.

**Osnovne količine** su standardni skupovi količina koje buildingSMART definiše za svaku klasu. U IFC4 zovu se `Qto_<Class>BaseQuantities`, na primer `Qto_WallBaseQuantities` ili `Qto_SpaceBaseQuantities`. U IFC2x3 fajlovima uobičajena konvencija je skup koji se jednostavno zove `BaseQuantities`, sa istom idejom i sličnim nazivima količina.

Dve osobine osnovnih količina važnije su od bilo koje pojedinačne vrednosti:

1. **Izračunava ih izvoznik.** Alat za izradu modela upisuje ih u trenutku izvoza, iz sopstvenog modela. IFC fajl ništa ne računa; pregledač samo prikazuje ono što je upisano.
2. **Neutralne su prema metodi.** IFC dokumentacija ih definiše nezavisno od bilo koje metode merenja. `NetSideArea` nije „površina zida po vašim pravilima"; to je sirova mera koju vaša pravila mogu, ali ne moraju koristiti.

Alati za izradu modela mogu uz standardne skupove, ili umesto njih, upisati i sopstvene skupove količina, kao što su Revitove grupe parametara izvezene kao skupovi svojstava ili Archicadov sopstveni skup količina sa nazivima na jeziku instalacije. Mogu biti korisni, ali ih svaki alat definiše na svoj način.

## Šta uobičajeni skupovi sadrže

Količine u nastavku su one definisane u IFC4 skupovima. Izvoznici upisuju neke, sve ili nijednu.

| Klasa | Skup količina | Tipične količine | Na šta paziti |
|---|---|---|---|
| `IfcWall` | `Qto_WallBaseQuantities` | Length, Width, Height, GrossSideArea, NetSideArea, GrossFootprintArea, NetFootprintArea, GrossVolume, NetVolume | Bočne površine su na srednjoj ravni, a ne na licu; spojevi odlučuju o dužini |
| `IfcSlab` | `Qto_SlabBaseQuantities` | Width (obično debljina), Perimeter, GrossArea, NetArea, GrossVolume, NetVolume | Koja je to površina; da li obim uključuje ivice otvora |
| `IfcBeam` | `Qto_BeamBaseQuantities` | Length, CrossSectionArea, OuterSurfaceArea, GrossSurfaceArea, NetSurfaceArea, GrossVolume, NetVolume, težine | Dužina rezanja prema analitičkoj dužini; težina traži gustinu |
| `IfcColumn` | `Qto_ColumnBaseQuantities` | Isto kao grede | Visina tela prema rastojanju između nivoa |
| `IfcDoor` | `Qto_DoorBaseQuantities` | Width, Height, Perimeter, Area | Nominalna veličina prema otvoru koji ispunjava |
| `IfcWindow` | `Qto_WindowBaseQuantities` | Width, Height, Perimeter, Area | Isto kao vrata |
| `IfcCovering` | `Qto_CoveringBaseQuantities` | Width (debljina), GrossArea, NetArea | Mnoge obrade se uopšte ne modeluju kao coverings |
| `IfcSpace` | `Qto_SpaceBaseQuantities` | Height, GrossFloorArea, NetFloorArea, GrossWallArea, NetWallArea, GrossCeilingArea, NetCeilingArea, GrossPerimeter, NetPerimeter, GrossVolume, NetVolume | Do koje granice se prostorija meri |

### Zidovi

Količine zidova su najbolje podržane i oko njih se najviše raspravlja. Bočne površine su definisane na srednjoj ravni zida, pa u skupu nema površine nijednog lica. Na uglovima spoj iz alata za izradu modela odlučuje koji zid poseduje preklapanje, a to pomera i dužinu i zapreminu. Otvori čine razliku između bruto i neto, a izvoznici se ne slažu oko toga koji se otvori računaju. Detalji i primer sa brojevima nalaze se u tekstu [bruto i neto površina zida iz IFC-a](/blog/gross-vs-net-wall-area-ifc).

### Ploče

Površina ploče treba da bude površina slična onoj u osnovi. U praksi je to jedna od vrednosti koje najviše vredi proveriti: u jednom Revit IFC4 izvozu koji smo testirali, `NetArea` svake ploče bila je cela njena površina (gornja, donja i ivice), više nego dvostruko veća od površine u osnovi. Obim je koristan za oplatu ivica, ali nije uvek jasno da li uključuje ivice otvora. Kose i vitoperene ploče čine „površinu" dvosmislenom: prava površina ili projekcija u osnovi.

### Grede i stubovi

Dužine su glavna količina za čelik i drvo, zapremine za beton. Alati za izradu modela često za gredu drže dve dužine: fizičku (rezanu) dužinu tela i analitičku dužinu između čvorova. Izvoznici ne upisuju svi istu u `Length`, zato proverite koja je stigla. Težine se pojavljuju samo tamo gde izvoznik zna gustinu materijala, a nominalna masa po metru čeličnog profila nije isto što i zapremina puta gustina. Stubovi podeljeni po etažama postaju po jedan element za svaku etažu, svaki sa sopstvenom dužinom.

### Vrata i prozori

Širina i visina su obično nominalna veličina vrata ili prozora. To je ispravno za brojanje i opis jedinica, ali nije uvek veličina konstruktivnog otvora, a to je ono što se odbija od zida. Za odbijanje koristite dimenzije samog elementa otvora gde su dostupne (`Qto_OpeningElementBaseQuantities` u IFC4).

### Obloge

`IfcCovering` je namenjen obradama: podovima, plafonima, oblogama, zidnim oblogama. Mnogi modeli ga ne koriste. Podne obrade se često modeluju kao tanke ploče, zidne obrade kao tanki zidovi, a plafoni mogu biti jedini coverings u fajlu. Količine coverings tada su samo deo obrada, a ostatak se mora naći po materijalu ili tipu.

### Prostori

Količine prostora pokreću obrade podova, plafona i zidova po prostorijama. Kvaka je u granici: prostorija merena do unutrašnje ivice zidova, do njihove ose ili do jezgra daje različite površine. U Revitu, na primer, površina prostorije prati projektno podešavanje (na završnoj obradi, na osi, na jezgru i tako dalje), pa prijavljena površina prostora ne mora odgovarati solidu samog prostora. Visina prostora određuje površine zidova i plafona, a prostor bez prave visine nema upotrebljivu zapreminu.

## Količine iz izvoznika ili izračunate iz geometrije

Svaki element sa telom može se izmeriti i iz svoje geometrije: zapremina solida, njegova lica, granični okvir. Ta dva izvora se često ne slažu, iz razumljivih razloga.

| Uzrok | Posledica |
|---|---|
| Spojevi | Alat za izradu modela zna koji element poseduje spoj; solidi koji se preklapaju u fajlu mogu dvaput računati istu zapreminu |
| Otvori i udubljenja | Prijavljene neto vrednosti mogu, ali ne moraju uzeti u obzir udubljenja i isečene ivice; geometrija pokazuje šta je isečeno, ne i zašto |
| Slojevi | Prijavljene vrednosti opisuju ceo element; količine po slojevima moraju se izračunati |
| Kvalitet geometrije | Otvorene ili samopresecajuće mreže daju nepouzdane zapremine; geometrija merena po svetskim osama pogrešno čita rotirane elemente |
| Jedinice | Vrednost upisana u pogrešnoj jedinici može biti pogrešna za faktor 1.000 ili 1.000.000; videli smo fajl u kome je zapremina svake ploče bila hiljadu puta prevelika |
| Definicije | Svaki izvoznik tumači IFC definicije, ponekad drugačije od sledećeg |
| Agregati | Krov sastavljen od ploča ili stepenište sastavljeno od krakova može nositi količine na roditelju, na delovima ili na oba |

Nijedan izvor ne pobeđuje svuda. Prijavljene zapremine su često pouzdanije na spojevima jer ih je alat za izradu modela razrešio. Geometrija je pouzdanija kada prijavljena vrednost nedostaje, nije verovatna ili je definisana drugačije nego što vam treba, na primer površina lica umesto površine srednje ravni.

## Kada im verovati

Praktičan pristup, element po element:

1. **Koristite prijavljenu vrednost kada postoji i slaže se sa geometrijom** u okviru tolerancije koju vi postavite. Slaganje je najjači dokaz koji ćete dobiti.
2. **Dajte prednost geometriji kada prijavljena vrednost nedostaje ili je nemoguća**: neto površina veća od bruto, odnos prema geometriji blizu 1.000, vrata šira od zida.
3. **Stanite i odlučite kada se razilaze preko tolerancije.** Pogledajte element. Je li spoj, udubljenje, kos vrh, greška izvoznika? Odluku donesite jednom po tipu elementa, a ne po elementu, i zabeležite je.
4. **Nikada ne mešajte bez traga.** Šta god da koristite, zabeležite izvor pored količine kako bi onaj ko pregleda mogao da prati broj unazad.

Brze provere koje hvataju većinu problema:

- `NetVolume` / `Width` prema `NetSideArea` za prave zidove.
- `Length` x `Height` prema `GrossSideArea`.
- `NetArea` ploče prema konturi ploče u osnovi.
- Ukupne vrednosti po etaži prema specifikaciji izvezenoj iz alata za izradu modela.
- Nekoliko elemenata svake klase otvorenih u pregledaču pre nego što se izmeri ceo model.

Za stranu izvoza pogledajte [Revit IFC podešavanja izvoza za količine](/blog/revit-ifc-export-for-quantities) i [Archicad IFC podešavanja translatora](/blog/archicad-ifc-translator-for-quantities).

## Kuda ovo vodi

boqlet sledi ovaj pristup: prvo čita `Qto_` skupove, zatim generički `BaseQuantities` i skupove specifične za alat, meri geometriju svakog elementa i postavlja pitanje kada se to dvoje razilazi preko praga koji postavlja vaša firma. Svaki usvojeni broj beleži da li potiče iz fajla, iz geometrije ili iz odluke osobe. Još tekstova nalazi se na [blogu](/blog).
