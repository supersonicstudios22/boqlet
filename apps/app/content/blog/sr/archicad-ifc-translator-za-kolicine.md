---
title: Archicad IFC translator za obračun količina - kontrolna lista
description: Podešavanja Archicad IFC translatora koja odlučuju šta obračun količina može da izmeri, od filtera i geometrije do količina, klasifikacije, zona i otvora.
date: 2026-12-15
key: archicad-ifc-translator-for-quantities
tags: [ifc, archicad, export, quantities]
---

Archicad ne izvozi IFC po jednom fiksnom skupu pravila. Svaki izvoz prolazi kroz **translator**, sačuvan paket podešavanja koji određuje koji elementi napuštaju model, u koju IFC klasu se svaki pretvara, kako se piše njegova geometrija i koja svojstva i količine putuju sa njim. Dve kancelarije koje izvoze isti model različitim translatorima mogu predati fajlove koji se mere veoma različito.

Ova kontrolna lista obuhvata podešavanja translatora koja su važna kada će se IFC fajl meriti za predmer. Archicad je dijalog translatora nekoliko puta reorganizovao, pa nazivi odeljaka u nastavku opisuju šta treba tražiti u novijim verzijama, a ne citiraju tačne oznake.

## Počnite od translatora koji je vaš

Archicad dolazi sa nekoliko unapred definisanih translatora za izvoz. Nemojte ih menjati direktno i nemojte se oslanjati na onaj koji je poslednji korišćen:

- Otvorite dijalog IFC translatora (dostupan iz IFC ili interoperabilnih komandi, zavisno od verzije), duplirate isporučeni translator najbliži vašoj nameni i kopiji dajte jasan naziv, na primer „Izvoz za količine".
- Držite ga u šablonu kancelarije da svaki projekat počne sa njim. U deljenom projektu obezbedite da svi izvoze istim translatorom.
- Menjajte jednu stvar odjednom i testirajte. Translator koji se menja između verzija modela otežava poređenje verzije 2 sa verzijom 1.

## Šema i definicija razmene

Translator postavlja IFC šemu (IFC2x3 ili IFC4) i definiciju razmene, koja se zove i model view definition (MVD): obično Coordination View 2.0 za IFC2x3, a Reference View ili Design Transfer View za IFC4.

- **IFC2x3 Coordination View 2.0** je i dalje najšire čitan. Geometrija ostaje u obliku ekstruzija i solida, a otvori su zasebni objekti.
- **IFC4 Reference View** pojednostavljuje geometriju na gotove oblike, uglavnom trougaone, sa već isečenim otvorima. To je u redu za merenje zapremina i površina, ali proverite da li slojevi materijala i veze otvora i dalje stižu.
- **IFC4 Design Transfer View** zadržava bogatiju, izmenljivu geometriju. Koristite ga samo ako ga vaši alati za prijem dobro čitaju.

Izaberite jednom po projektu. Za količine nije važan naziv šeme nego to da li količine, slojevi, klase i otvori stižu, što potvrđujete otvaranjem rezultata.

## Filter modela - šta napušta model

Nekoliko podešavanja odlučuje koji se elementi izvoze:

- **Koji elementi.** U novijim verzijama dijalog za čuvanje pita da li izvoziti ceo projekat, samo vidljive elemente ili selekciju. „Vidljivo" prati podešavanja slojeva (layers), pa elementi na skrivenom sloju nestaju bez upozorenja. Za rad sa količinama ili izvezite ceo projekat ili prvo proverite kombinaciju slojeva.
- **Tipovi elemenata.** Translator može da izostavi čitave tipove elemenata. Proverite da ništa što predračunavate, kao što su coverings, objekti ili morphs korišćeni kao građevinski elementi, nije filtrirano.
- **Delimičan prikaz strukture (partial structure display).** Archicad može da prikaže kompozit ili profil kao celinu ili skraćeno (samo jezgro, bez obloga i slično). Izvoz može pratiti to podešavanje. Za pun predmer želite celu strukturu; fajl pripremljen za koordinaciju konstrukcije može namerno sadržati samo noseća jezgra. Znajte koji ste primili.
- **Status renoviranja.** Kod projekata rekonstrukcije proverite da su postojeći, novi i srušeni elementi svi izvezeni i da nose svoj status renoviranja, kako bi obračun mogao da odvoji rušenje od novih radova.

## Konverzija geometrije

Način na koji se geometrija piše utiče na svaku izmerenu površinu i zapreminu.

### Kompoziti i složeni profili

Kompozitni zid ili ploča izvozi se kao jedan element sa skupom slojeva materijala: uređenom listom slojeva, svaki sa svojim građevinskim materijalom i debljinom. To je tačno ono što obračunu treba da bi jedan zid razdvojio na stavke zidanja, izolacije i maltera. Čuvajte kompozite kao kompozite gde god možete.

Složeni profil nema jedinstven smer slojeva, pa se ne može opisati kao skup slojeva. U novijim verzijama translator ima opciju da kompozite i složene profile razloži na delove, po jedan za svaki građevinski materijal. Delovi omogućavaju da se materijali mere jedan po jedan, ali znače i da obračun mora meriti ili roditelja ili delove, nikada oba. Odlučite po projektu i recite osobi koja meri.

### Spojevi i preseci

Archicad razrešava spojeve zidova, ploča i greda prema prioritetu građevinskog materijala. Izvezena geometrija uglavnom odražava te preseke, pa zapremine uzimaju spojeve u obzir. Elementi isečeni operacijama nad solidnim elementima obično se izvoze sa rezultatom ugrađenim u geometriju: zapremina je umanjena, ali nema zasebnog objekta otvora koji bi pravilo moglo da odbije ili zanemari.

### Zavesni zidovi, stepeništa, ograde i krovovi

Oni se izvoze kao sklopovi: zavesni zid kao paneli i elementi okvira, stepenište kao kraci i podesti, krov kao `IfcRoof` koji može sadržati ploče. Svaki sklop može se meriti kao celina ili preko svojih delova. Proverite koji delovi nose geometriju i količine u izlazu vašeg translatora.

## Količine elemenata

Translator može upisati **IFC osnovne količine**: u IFC4 standardne skupove kao što su `Qto_WallBaseQuantities` i `Qto_SlabBaseQuantities`, a u IFC2x3 fajlovima obično skup pod nazivom `BaseQuantities`. Potražite opciju među podešavanjima konverzije podataka ili količina translatora i uključite je.

Archicad može upisati i sopstveni skup količina, koji se u fajlovima koje smo videli zove `ArchiCADQuantities`. Dva upozorenja:

- Nazivi količina u tom skupu prate **jezik instalacije Archicada**. Nemačka instalacija upisuje nemačke nazive, engleska engleske. Svako pravilo ili alat koji traži količinu po nazivu mora znati koji jezik čita.
- Archicadove sopstvene količine prate Archicadova podešavanja izračunavanja. Korisne su, ali nisu isto što i IFC osnovne količine i ne moraju koristiti iste definicije.

Šta svaki skup osnovnih količina sadrži i kada mu verovati, pogledajte u tekstu [Osnovne IFC količine objašnjene](/blog/ifc-base-quantities-explained).

## Mapiranje svojstava

Svojstva govore obračunu šta je element. Mapiranje svojstava u translatoru odlučuje koja Archicadova svojstva i parametri idu u koje IFC skupove svojstava.

- **IsExternal i LoadBearing** u uobičajenim skupovima svojstava (`Pset_WallCommon` i slični) su dve oznake koje pravila merenja najčešće koriste. U Archicadu obično potiču iz položaja elementa (spoljni ili unutrašnji) i podešavanja konstruktivne funkcije. Popunite ih na svojim favoritima da bi od početka bili ispravni.
- **Svojstva kancelarije**, kao što su radni paket ili šifra troška koje vodite kao Archicad svojstvo, mogu se mapirati u imenovani skup svojstava. To je čistije od kodiranja u ID-jeve elemenata ili nazive slojeva.
- **Ne izvozite sve.** Izvoz svakog parametra svakog objekta naduvava fajl i zatrpava svojstva koja su važna.

## Klasifikacija i mapiranje tipova

U novijim verzijama Archicada **klasifikacija** svakog elementa određuje njegovu IFC klasu kroz mapiranje tipova u translatoru. Ploča klasifikovana kao krov može se izvesti kao krovni element; objekat klasifikovan kao nameštaj izvozi se kao nameštaj.

- Objekti i morphs koji nisu klasifikovani obično se izvoze kao `IfcBuildingElementProxy`. Proxy ima telo, ali nema značenje: obračun ga može prebrojati ili izmeriti, ali ne može razlikovati temelj od kuhinjskog elementa.
- Klasifikujte svaki objekat i morph koji predstavlja stvaran rad i proverite tabelu mapiranja tipova za sve što i dalje završava kao proxy.
- Same klasifikacione šifre mogu putovati kao `IfcClassificationReference`. Korisno za grupisanje, ali IFC klasa i svojstva i dalje treba sama da opišu element.

## Zone

Archicad zone izvoze se kao `IfcSpace`, osnova za podove, plafone i zidne obrade po prostorijama.

- **Ažurirajte zone** nakon pomeranja zidova. Archicad ne preračunava uvek poligone zona automatski, a zastarela zona izvozi zastarele površine.
- **Metoda poligona.** Zona nacrtana do unutrašnje ivice zidova je neto prostorija; ona nacrtana do referentne linije je veća. Znajte koju ste koristili.
- **Visina.** 3D telo zone dolazi iz njene visine i eventualnog sečenja. Pogrešna visina znači pogrešne površine zidova i plafona.
- **Izračunate površine.** Površina zone u Archicadu može pratiti podešavanja izračunavanja zona u projektu, pa se broj na oznaci zone može razlikovati od površine izvezenog tela prostora.

## Otvori

Vrata i prozori postavljeni u zid ili ploču izvoze se kao `IfcDoor` ili `IfcWindow` koji ispunjava `IfcOpeningElement` što pravi šupljinu u domaćinu (preko `IfcRelFillsElement` i `IfcRelVoidsElement`). Prazni otvori napravljeni alatom za otvore izvoze se kao otvori bez ispune. Oba su ono što obračunu treba da bi odredio bruto i neto površine.

Niše napravljene operacijama nad solidnim elementima ili modelovane kao isečena geometrija obično uopšte ne daju objekat otvora. Zašto je to važno, pogledajte u tekstu [bruto i neto površina zida iz IFC-a](/blog/gross-vs-net-wall-area-ifc).

## Česti propusti

| Simptom u IFC-u | Verovatan uzrok | Rešenje |
|---|---|---|
| Elementi nedostaju | Skriven sloj, filtriran tip elementa, delimičan prikaz strukture | Izvezite ceo projekat; proverite filtere |
| Mnogo proxy objekata | Neklasifikovani objekti i morphs | Klasifikujte; pregledajte mapiranje tipova |
| Nema količina na zidovima i pločama | Osnovne količine nisu izvezene | Uključite IFC osnovne količine |
| Nazivi količina na neočekivanom jeziku | Archicadov sopstveni skup količina prati jezik interfejsa | Oslonite se na osnovne količine; recite primaocu jezik |
| Jedan materijal za slojevit zid | Osnovni građevinski materijal umesto kompozita | Koristite kompozite |
| Površine prostorija izgledaju pogrešno | Zone nisu ažurirane, pogrešna visina ili metoda poligona | Ažurirajte zone; proverite visine |
| Stubovi brojani dvaput | Isti element u arhitektonskom i građevinskom modelu | Dogovorite vlasništvo između disciplina |

## Kontrolna lista

1. Imenovan translator za izvoz u vlasništvu kancelarije, koji koriste svi na projektu.
2. Šema i definicija razmene izabrane jednom po projektu.
3. Izvezen ceo projekat, ili proverena vidljivost slojeva; nijedan tip elementa nije slučajno filtriran.
4. Delimičan prikaz strukture: cela struktura, osim ako nije drugačije dogovoreno.
5. Kompoziti za slojevite elemente; delovi uključeni ili isključeni, odlučeno i saopšteno.
6. IFC osnovne količine: uključene.
7. Položaj i konstruktivna funkcija postavljeni, tako da su `IsExternal` i `LoadBearing` ispravni.
8. Svaki objekat i morph koji je stvaran rad je klasifikovan; nema nenamernih proxy objekata.
9. Zone ažurirane, sa ispravnim visinama.
10. Otvori postoje tamo gde su vrata, prozori i rupe; niše poznate.
11. Kontrola uzorkom: otvorite fajl, izaberite zid, ploču, vrata i zonu i potvrdite klase, slojeve, svojstva i količine.

## Kuda ovo vodi

Dobar translator obračunu daje čist dokaz; i dalje ga treba kritički čitati. boqlet prvo čita IFC osnovne količine i, gde ih nema, neke od količina koje Archicad upisuje u svom skupu, poredi ih sa geometrijom elementa i pita kada se ne slažu, tako da se problemi pojavljuju kao pitanja na koja možete odgovoriti. Planovi su na stranici [cena](/pricing).
