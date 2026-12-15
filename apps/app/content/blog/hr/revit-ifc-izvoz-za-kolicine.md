---
title: Kako izvesti Revit u IFC da količine prežive izvoz
description: Postavke IFC izvoza iz Revita koje određuju što se može izmjeriti, od izvoznika i IFC verzije do osnovnih količina, faza, prostorija i mapiranja klasa.
date: 2026-12-15
key: revit-ifc-export-for-quantities
tags: [ifc, revit, export, quantities]
---

Revit model može sadržavati sve što je potrebno za izmjeru količina, a ipak dati IFC datoteku koja se loše mjeri. Zidovi stižu bez površina, namještaj postaje anonimni proxy, jedan konstruktivni stup pojavljuje se dvaput, a prostorije nedostaju jer im nitko nije zadao visinu. Gotovo sve to određuje se u postavkama izvoza, a ne u modelu.

U nastavku su postavke važne za količine, redom kako na njih nailazite, te popis za provjeru na kraju. Nazivi opcija mijenjaju se između izdanja Revita i verzija izvoznika, pa tamo gdje se oznake razlikuju opisujemo što treba tražiti umjesto da ih doslovno citiramo.

## Ugrađeni izvoznik ili open-source izvoznik

Revit dolazi s IFC izvoznikom. Autodesk izvoznik objavljuje i kao open-source projekt; instalacija novijeg izdanja preuzima dijaloški okvir izvoza. Ta izdanja izlaze između verzija Revita, pa ispravci klasa, skupova svojstava i količina mogu stići ranije.

Za količine je manje važno koji ćete izabrati, a više da svi na projektu koriste **istu verziju izvoznika** i **istu spremljenu postavku**:

- Dvije verzije izvoznika mogu za isti zid dati različite klase, skupove svojstava i brojke.
- Spremite konfiguraciju kao imenovanu postavku i držite je u predlošku projekta.
- Recite primatelju koje ste verzije Revita i izvoznika koristili. Zaglavlje IFC datoteke također bilježi aplikaciju koja ju je napisala.

## IFC verzija i model view definition

IFC verzija (shema) i model view definition (MVD) zajedno određuju koju geometriju i podatke datoteka smije sadržavati. Uobičajeni izbori u novijim verzijama Revita:

| Izbor | Geometrija | Tipična uporaba | Na što paziti kod količina |
|---|---|---|---|
| IFC2x3 Coordination View 2.0 | Ekstruzije, solidi, otvori kao zasebni objekti koji probijaju | Koordinacija, i dalje najšire podržano | Osnovne količine često su u skupu naziva `BaseQuantities`, a ne u nazivu s `Qto_` |
| IFC4 Reference View | Uglavnom triangulirane mreže i jednostavne ekstruzije; otvori su već izrezani | Pregled, detekcija kolizija, referenciranje | Geometrija je gotov oblik, a ne parametarska; provjerite stižu li slojevi materijala |
| IFC4 Design Transfer View | Bogatija parametarska geometrija | Predaja modela na daljnju obradu | Svi alati ga ne čitaju dobro; testirajte prije nego se oslonite na njega |

Ne postoji univerzalno ispravan odgovor. Mnogi uredi za rad s količinama još koriste IFC2x3 Coordination View 2.0 jer ga čita svaki alat. IFC4 Reference View je dovoljan za izmjeru ako stignu osnovne količine, skupovi svojstava i odnosi otvora, što potvrđujete otvaranjem rezultata. Izaberite jedno po projektu i zadržite ga, kako bi se verzija 2 modela mogla usporediti s verzijom 1.

## Izvoz osnovnih količina

Ovo je najvažniji pojedinačni prekidač. U postavci izvoza, na kartici koja upravlja skupovima svojstava, nalazi se opcija **izvoza osnovnih količina** (base quantities). Kada je uključena, izvoznik za svaki element koji može izmjeriti piše `IfcElementQuantity`:

- U IFC4 to su standardni skupovi poput `Qto_WallBaseQuantities`, `Qto_SlabBaseQuantities` i `Qto_SpaceBaseQuantities`.
- U IFC2x3 datotekama uobičajena je konvencija skup naziva jednostavno `BaseQuantities`.

Izvoznik te vrijednosti računa sam, u trenutku izvoza. To nisu vrijednosti iz Revitovih specifikacija, a ne dobiva svaka klasa potpun skup; ovisno o verziji i MVD-u opcija se može ponašati i drukčije. Što bi svaki skup trebao sadržavati i koliko mu vjerovati, pročitajte u članku [IFC osnovne količine objašnjeno](/blog/ifc-base-quantities-explained).

Bez osnovnih količina alat za izmjeru mora mjeriti samo iz geometrije. To radi za čiste solide, ali gubi informacije koje je alat za izradu modela znao, primjerice kako su riješeni spojevi zidova.

## Skupovi svojstava koje vrijedi izvesti

Količine govore koliko ima; svojstva govore što je to. Na istoj kartici naći ćete opcije za izvoz:

- **IFC uobičajeni skupovi svojstava** (`Pset_WallCommon`, `Pset_SlabCommon` i drugi). Nose `IsExternal` i `LoadBearing`, o kojima često ovise pravila izmjere. Ostavite uključeno i popunite odgovarajuće Revit parametre.
- **Revit skupovi svojstava**. Kopiraju Revitove parametre u skupove nazvane po grupama parametara (primjerice `PSet_Revit_Dimensions`): drugi izvor duljina, površina i volumena, uz informacije o fazama, po cijenu veće datoteke.
- **Korisnički definirani skupovi svojstava** i **mapiranje parametara**: čist način za isporuku vlastitih dijeljenih parametara, kao što je šifra paketa radova, u imenovanim skupovima svojstava.
- **Specifikacije kao skupovi svojstava**: praktično, ali nazivi skupova prate nazive specifikacija i mijenjaju se kad se specifikacija preimenuje.

Podaci o materijalima važni su kao i svaka količina. Tipovi zidova, podova i krovova s ispravnim složenim strukturama izvoze se kao skupovi slojeva materijala, sa slojem po materijalu i njegovom debljinom. Zid modeliran kao jedan generički sloj naziva "Default" kasnije se ne može podijeliti na zidanje, izolaciju i žbuku.

## Faze, vidljivost i što završi u datoteci

Nekoliko postavki određuje koji se elementi uopće izvoze:

- **Faza za izvoz.** Izaberite fazu za koju radite troškovnik. Kod radova na postojećim građevinama provjerite nose li postojeći i srušeni elementi parametre faze, kako bi ih izmjera mogla odvojeno tretirati.
- **Izvoz samo elemenata vidljivih u pogledu.** Kada je uključeno, filtri pogleda i skrivene kategorije ograničavaju izvoz: korisno za izostavljanje okoliša, opasno kad je netko ostavio skrivenu kategoriju.
- **Opcije dizajna.** Provjerite koja opcija završava u datoteci. Ako se dvije opcije krova obrađuju u istoj izmjeri, računaju se obje.
- **Povezani modeli.** Novije verzije mogu izvesti poveznice kao zasebne datoteke ili ih uključiti. Odlučite namjerno; vidi problem duplikata niže.

Dobra navika je namjenski 3D pogled za IFC izvoz, umjesto onoga koji je slučajno bio otvoren.

## Podjela zidova i stupova po etažama

Novije verzije izvoznika nude opciju podjele zidova i stupova (a u nekim verzijama i kanala) po etažama. Kada je isključena, zid koji prolazi kroz tri etaže jedan je element dodijeljen jednoj etaži. Kada je uključena, postaje tri elementa, po jedan za svaku etažu.

Za količine je podjela obično ono što želite: troškovnici se često rade etaža po etaža. Dva upozorenja:

- Podijeljeni elementi dobivaju vlastite GlobalId-ove. Ako opciju promijenite između verzija modela, svaki zahvaćeni zid izgleda kao obrisan i ponovno stvoren, što upropašćuje svaku usporedbu verzija.
- Podjela slijedi razine koje izvoznik tretira kao etaže zgrade (u Revitu, razine označene kao etaže). Referentna razina koja nije etaža ništa ne dijeli, pa prvo provjerite postavku razina.

## Prostorije i prostori

Prostorije se izvoze kao `IfcSpace`, odakle dolaze podne obloge, stropovi, lajsne i zidne obloge po prostorijama. Da bi stigle u upotrebljivom stanju:

- Prostorije trebaju stvarnu visinu (gornja granica i pomak), inače tijelo prostora izađe ravno ili nedostaje.
- Pri izvozu iz 3D pogleda potražite opciju uključivanja prostorija u izvoz 3D pogleda; bez nje prostorije mogu biti izostavljene.
- Postavka granica prostora (nema, 1. razina, 2. razina) određuje bilježi li datoteka koja površina zida omeđuje koju prostoriju. Granice 2. razine najdetaljnije su, a na velikim modelima i najskuplje za izvoz.
- Revitova površina prostorije slijedi postavku projekta za izračun površina i volumena (na završnoj obradi zida, osi zida, jezgri zida i dalje). Površina koju izvoznik upiše za prostor stoga se može razlikovati od površine solida prostorije. Znajte koju koristi vaš troškovnik.

## IFC klase i klasifikacija

Svaki element treba ispravnu IFC klasu: zid mora biti `IfcWall`, strop `IfcCovering`, krov `IfcRoof` ili `IfcSlab`. Revit to određuje prema kategoriji i prema nadjačavanjima:

- Tablica **mapiranja kategorija** mapira svaku Revit kategoriju u IFC klasu. U novijim verzijama dostupna je iz opcija IFC izvoza. Kategorije postavljene na "ne izvozi se" nestaju bez upozorenja.
- Parametar naziva `IfcExportAs` na obitelji ili tipu nadjačava klasu, a `IfcExportType` zadaje unaprijed definirani tip. Tako obitelj Generic Model postaje `IfcFooting` umjesto proxyja.
- Klasifikacijske šifre mogu se izvesti kao `IfcClassificationReference`. Izvoznik nudi postavke klasifikacije na kartici skupova svojstava, a novije verzije čitaju parametar šifre koji popunjavate po tipu. Klasifikacijska referenca korisna je za grupiranje, ali nikad ne bi smjela biti jedino što izmjeri govori što je element.

## Česti propusti

### Količine nedostaju

Opcija osnovnih količina bila je isključena, izvoznik ne piše skup za tu klasu ili element nema solidnu geometriju koju izvoznik može izmjeriti (obitelj samo u 2D, obitelj samo s prazninom). Ponovno izvezite s uključenom opcijom i prije slanja datoteke provjerite nekoliko elemenata svake klase u pregledniku.

### Sve je proxy

Generic Models, obitelji in-place i kategorije koje nedostaju u mapiranju izvoze se kao `IfcBuildingElementProxy`. Proxy ima geometriju, ali nema značenje: izmjera ga može brojati ili mjeriti, ali ne zna je li temelj ili kuhinjski element. Mapirajte kategoriju ili postavite `IfcExportAs` na tipu.

### Elementi se računaju dvaput kroz modele

Arhitekt modelira konstruktivne stupove i ploče kao rezervne elemente (placeholdere); konstruktor modelira prave. Izvoze se oba, i svaki stup sada postoji dvaput, pod različitim GlobalId-ovima, pa ništa ne označava da su isti objekt. Dogovorite koja disciplina posjeduje koje elemente i ili izostavite rezervne elemente, ili osigurajte da izmjera zna koji model pobjeđuje. Ako izvoz uključuje povezani model koji se isporučuje i zasebno, isti objekti stižu dvaput s istim GlobalId-ovima.

### Otvori nisu tamo gdje očekujete

Vrata i prozori obično stvaraju otvor u zidu domaćinu. Obitelji u zidu bez reza, in-place praznine i otvori nacrtani kao zasebni solidi ne daju uvijek `IfcOpeningElement`. Neto površine se tada ne slažu s onim što vidite. Vidi [bruto i neto površina zida iz IFC-a](/blog/gross-vs-net-wall-area-ifc).

## Popis za provjeru

1. Ista verzija Revita i izvoznika za cijeli tim; spremljena, imenovana postavka izvoza.
2. IFC verzija i MVD izabrani po projektu i zadržani za svaku verziju modela.
3. Izvoz osnovnih količina: uključen.
4. IFC uobičajeni skupovi svojstava: uključeni; `IsExternal` i `LoadBearing` popunjeni na tipovima.
5. Složene strukture za zidove, podove i krovove sa stvarnim materijalima.
6. Faza za izvoz postavljena na fazu projekta za koju se radi troškovnik.
7. Namjenski pogled za izvoz; filtri vidljivosti i skrivene kategorije provjereni.
8. Podjela zidova i stupova po etažama: odlučeno jednom, nikad mijenjano usred projekta.
9. Prostorije sa stvarnim visinama; prostorije uključene u izvoz; granice prostora postavljene prema potrebi.
10. Mapiranje kategorija pregledano; nijedna važna kategorija nije izvezena kao proxy niti izostavljena.
11. Vlasništvo nad dupliciranim elementima dogovoreno među disciplinama; povezani modeli izvezeni jednom.
12. Pregled uzorka: otvorite datoteku, odaberite jedan zid, ploču, vrata, prostoriju; potvrdite da su skupovi količina i svojstva tu.

## Kamo to vodi

Čist izvoz je pola posla; druga polovica je kritičko čitanje. boqlet prvo čita skupove `Qto_`, zatim generički `BaseQuantities` i Revitove vlastite skupove, uspoređuje svaku vrijednost s geometrijom elementa i pita vas kad se ne slažu, pa se loš izvoz pojavljuje kao pitanje, a ne kao tiha greška. Više o čitanju IFC-a za količine nalazi se na [blogu](/blog).
