---
title: Postavke Archicad IFC translatora za izmjeru količina - popis za provjeru
description: Postavke Archicad IFC translatora koje određuju što se može izmjeriti, od filtera i geometrije do količina, klasifikacije, zona i otvora.
date: 2026-12-15
key: archicad-ifc-translator-for-quantities
tags: [ifc, archicad, export, quantities]
---

Archicad ne izvozi IFC s jednim fiksnim skupom pravila. Svaki izvoz prolazi kroz **translator**, spremljen paket postavki koji određuje koji elementi napuštaju model, u koju IFC klasu svaki postaje, kako se piše njegova geometrija i koja svojstva i količine putuju s njim. Dva ureda koja izvoze isti model različitim translatorima mogu predati datoteke koje se mjere vrlo različito.

Ovaj popis obuhvaća postavke translatora važne kad će se IFC datoteka mjeriti za troškovnik. Archicad je dijaloški okvir translatora nekoliko puta preuređivao, pa nazivi odjeljaka u nastavku opisuju što treba tražiti u novijim verzijama, a ne citiraju točne oznake.

## Krenite od translatora koji je vaš

Archicad dolazi s nekoliko unaprijed definiranih translatora za izvoz. Ne mijenjajte ih izravno i ne oslanjajte se na onaj koji je zadnji put korišten:

- Otvorite dijaloški okvir IFC translatora (dostupan iz naredbi za IFC ili interoperabilnost, ovisno o verziji), duplicirajte isporučeni translator najbliži vašoj svrsi i kopiji dajte jasan naziv, primjerice "Quantities export".
- Držite ga u predlošku ureda da svaki projekt krene s njim. U zajedničkom projektu pobrinite se da svi izvoze istim translatorom.
- Mijenjajte jednu stvar odjednom i testirajte. Translator promijenjen između verzija modela otežava usporedbu verzije 2 s verzijom 1.

## Shema i definicija razmjene

Translator postavlja IFC shemu (IFC2x3 ili IFC4) i definiciju razmjene, zvanu i model view definition (MVD): tipično Coordination View 2.0 za IFC2x3, te Reference View ili Design Transfer View za IFC4.

- **IFC2x3 Coordination View 2.0** i dalje je najšire čitan. Geometrija ostaje u obliku ekstruzija i solida, a otvori su zasebni objekti.
- **IFC4 Reference View** pojednostavljuje geometriju u gotove oblike, uglavnom triangulirane, s već izrezanim otvorima. To je dovoljno za mjerenje volumena i ploha, ali provjerite stižu li slojevi materijala i odnosi otvora.
- **IFC4 Design Transfer View** zadržava bogatiju, izmjenjivu geometriju. Koristite ga samo ako ga vaši alati primatelji dobro čitaju.

Izaberite jednom po projektu. Za količine nije važan naziv sheme, nego stižu li količine, slojevi, klase i otvori, što potvrđujete otvaranjem rezultata.

## Filter modela: što napušta model

Nekoliko postavki određuje koji se elementi izvoze:

- **Koji elementi.** U novijim verzijama dijaloški okvir spremanja pita izvozi li se cijeli projekt, samo vidljivi elementi ili odabir. "Vidljivi" slijedi postavke slojeva, pa elementi na skrivenom sloju bez upozorenja nedostaju. Za rad s količinama ili izvezite cijeli projekt ili prvo provjerite kombinaciju slojeva.
- **Tipovi elemenata.** Translator može izostaviti cijele tipove elemenata. Pobrinite se da ništa što unosite u troškovnik, primjerice obloge, objekti ili morfovi korišteni kao građevni elementi, nije filtrirano.
- **Djelomični prikaz strukture.** Archicad može prikazati kompozit ili profil kao cijeli model ili skraćeno (samo jezgra, bez obloga i slično). Izvoz to može pratiti. Za potpun troškovnik želite cijelu strukturu; datoteka pripremljena za koordinaciju konstrukcije može namjerno sadržavati samo nosive jezgre. Znajte koju ste primili.
- **Status renovacije.** Kod projekata obnove provjerite da se izvoze postojeći, novi i srušeni elementi i da nose status renovacije, kako bi izmjera mogla odvojiti rušenje od novih radova.

## Pretvorba geometrije

Način zapisa geometrije utječe na svaku izmjerenu površinu i volumen.

### Kompoziti i složeni profili

Kompozitni zid ili ploča izvozi se kao jedan element sa skupom slojeva materijala: uređenim popisom slojeva, svaki s građevnim materijalom i debljinom. To je upravo ono što izmjeri treba da jedan zid podijeli na stavke zidanja, izolacije i žbuke. Gdje god možete, zadržite kompozite kao kompozite.

Složeni profil nema jedan smjer slojeva, pa se ne može opisati kao skup slojeva. U novijim verzijama translator ima opciju razlaganja kompozita i složenih profila na dijelove, po jedan za svaki građevni materijal. Dijelovi omogućuju mjerenje materijala jedan po jedan, ali znače i da izmjera mora mjeriti ili roditelja ili dijelove, nikad oboje. Odlučite po projektu i recite osobi koja mjeri.

### Spojevi i presjecišta

Archicad rješava spojeve zidova, ploča i greda prema prioritetu građevnog materijala. Izvezena geometrija općenito odražava te rezove, pa volumeni uzimaju spojeve u obzir. Elementi rezani operacijama nad solidnim elementima obično se izvoze s rezultatom upečenim u geometriju: volumen je smanjen, ali nema zasebnog objekta otvora koji bi pravilo moglo odbiti ili zanemariti.

### Zidne fasade, stubišta, ograde i krovovi

Izvoze se kao sklopovi: ovješena fasada kao paneli i elementi okvira, stubište kao krakovi i podesti, krov kao `IfcRoof` koji može sadržavati ploče. Svaki sklop može se mjeriti u cjelini ili preko dijelova. Provjerite koji dijelovi u izlazu vašeg translatora nose geometriju i količine.

## Količine elemenata

Translator može pisati **IFC osnovne količine**: u IFC4 standardne skupove poput `Qto_WallBaseQuantities` i `Qto_SlabBaseQuantities`, a u IFC2x3 datotekama obično skup naziva `BaseQuantities`. Opciju potražite među postavkama pretvorbe podataka ili količina translatora i uključite je.

Archicad može pisati i vlastiti skup količina, koji se u datotekama koje smo vidjeli zove `ArchiCADQuantities`. Dva upozorenja:

- Nazivi količina u tom skupu slijede **jezik instalacije Archicada**. Njemačka instalacija piše njemačke nazive, engleska engleske. Svako pravilo ili alat koji količinu traži po nazivu mora znati koji jezik čita.
- Archicadove vlastite količine slijede Archicadove postavke izračuna. Korisne su, ali nisu isto što i IFC osnovne količine i ne moraju koristiti iste definicije.

Što svaki skup osnovnih količina sadrži i kada mu vjerovati, pročitajte u članku [IFC osnovne količine objašnjeno](/blog/ifc-base-quantities-explained).

## Mapiranje svojstava

Svojstva govore izmjeri što je element. Mapiranje svojstava u translatoru određuje koja Archicad svojstva i parametri idu u koje IFC skupove svojstava.

- **IsExternal i LoadBearing** u uobičajenim skupovima svojstava (`Pset_WallCommon` i slično) dvije su oznake koje pravila izmjere najviše koriste. U Archicadu obično dolaze iz položaja elementa (vanjski ili unutarnji) i postavki konstruktivne funkcije. Popunite ih na svojim favoritima da od početka budu ispravne.
- **Uredska svojstva**, primjerice paket radova ili šifra troška koju držite kao Archicad svojstvo, mogu se mapirati u imenovani skup svojstava. To je čišće nego ih kodirati u ID-ovima elemenata ili nazivima slojeva.
- **Ne izvozite sve.** Izvoz svakog parametra svakog objekta napuhuje datoteku i zatrpava svojstva koja su važna.

## Klasifikacija i mapiranje tipova

U novijim verzijama Archicada **klasifikacija** svakog elementa određuje njegovu IFC klasu kroz mapiranje tipova u translatoru. Ploča klasificirana kao krov može se izvesti kao element krova; objekt klasificiran kao namještaj izvozi se kao namještaj.

- Objekti i morfovi koji nisu klasificirani obično se izvoze kao `IfcBuildingElementProxy`. Proxy ima tijelo, ali nema značenje: izmjera ga može brojati ili mjeriti, ali ne razlikuje temelj od kuhinjskog elementa.
- Klasificirajte svaki objekt i morf koji predstavlja stvarni rad i provjerite u tablici mapiranja tipova ima li još nečega što propada u proxy.
- Same klasifikacijske šifre mogu putovati kao `IfcClassificationReference`. Korisno za grupiranje, ali IFC klasa i svojstva ipak bi trebali sami opisivati element.

## Zone

Archicad zone izvoze se kao `IfcSpace`, osnova za podne, stropne i zidne obloge po prostorijama.

- **Ažurirajte zone** nakon pomicanja zidova. Archicad ne preračunava uvijek poligone zona automatski, a zastarjela zona izvozi zastarjele površine.
- **Metoda poligona.** Zona nacrtana do unutarnjeg ruba zidova je neto prostorija; ona nacrtana do referentne linije je veća. Znajte koju ste koristili.
- **Visina.** 3D tijelo zone dolazi iz njezine visine i eventualnog podrezivanja. Pogrešna visina znači pogrešne površine zidova i stropova.
- **Izračunate površine.** Površina zone u Archicadu može slijediti postavke izračuna zona vašeg projekta, pa se broj na oznaci zone može razlikovati od površine izvezenog tijela prostora.

## Otvori

Vrata i prozori postavljeni u zid ili ploču izvoze se kao `IfcDoor` ili `IfcWindow` koji ispunjava `IfcOpeningElement` što probija domaćina (preko `IfcRelFillsElement` i `IfcRelVoidsElement`). Prazni otvori napravljeni alatom za otvore izvoze se kao otvori bez ispune. Oboje je ono što izmjeri treba za izračun bruto i neto površina.

Niše napravljene operacijama nad solidnim elementima, ili modelirane kao izrezana geometrija, obično uopće ne daju objekt otvora. Zašto je to važno, vidi [bruto i neto površina zida iz IFC-a](/blog/gross-vs-net-wall-area-ifc).

## Česti propusti

| Simptom u IFC-u | Vjerojatni uzrok | Rješenje |
|---|---|---|
| Elementi nedostaju | Skriveni sloj, filtriran tip elementa, djelomični prikaz strukture | Izvezite cijeli projekt; provjerite filtere |
| Mnogo proxyja | Neklasificirani objekti i morfovi | Klasificirajte; pregledajte mapiranje tipova |
| Nema količina na zidovima i pločama | Osnovne količine nisu izvezene | Uključite IFC osnovne količine |
| Nazivi količina na neočekivanom jeziku | Archicadov vlastiti skup količina slijedi jezik sučelja | Oslonite se na osnovne količine; recite primatelju koji je jezik |
| Jedan materijal za slojeviti zid | Osnovni građevni materijal umjesto kompozita | Koristite kompozite |
| Površine prostorija izgledaju pogrešno | Zone nisu ažurirane, pogrešna visina ili metoda poligona | Ažurirajte zone; provjerite visine |
| Stupovi se računaju dvaput | Isti element u arhitektonskom i konstruktivnom modelu | Dogovorite vlasništvo među disciplinama |

## Popis za provjeru

1. Imenovan translator za izvoz u vlasništvu ureda, kojim se koriste svi na projektu.
2. Shema i definicija razmjene izabrane jednom po projektu.
3. Izvezen cijeli projekt, ili provjerena vidljivost slojeva; nijedan tip elementa slučajno nije filtriran.
4. Djelomični prikaz strukture: cijeli model, osim ako nije drukčije dogovoreno.
5. Kompoziti za slojevite elemente; dijelovi uključeni ili isključeni, odlučeno i priopćeno.
6. IFC osnovne količine: uključene.
7. Položaj i konstruktivna funkcija postavljeni, tako da su `IsExternal` i `LoadBearing` ispravni.
8. Svaki objekt i morf koji je stvarni rad je klasificiran; nema neželjenih proxyja.
9. Zone ažurirane, s ispravnim visinama.
10. Otvori postoje tamo gdje su vrata, prozori i rupe; niše su poznate.
11. Pregled uzorka: otvorite datoteku, odaberite zid, ploču, vrata i zonu i potvrdite klase, slojeve, svojstva i količine.

## Kamo to vodi

Dobar translator daje izmjeri čiste dokaze; ipak ih treba kritički čitati. boqlet prvo čita IFC osnovne količine i, gdje ih nema, neke količine koje Archicad piše u svom skupu, uspoređuje ih s geometrijom elementa i pita kad se ne slažu, pa se problemi pojavljuju kao pitanja na koja možete odgovoriti. Planovi su na stranici [cjenika](/pricing).
