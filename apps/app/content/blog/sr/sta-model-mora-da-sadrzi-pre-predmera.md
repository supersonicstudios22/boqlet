---
title: Šta BIM model mora da sadrži pre nego što postane predmer i predračun
description: Klase, materijali, etaže, skupovi količina, otvori i modeli disciplina. Šta model treba da ima da bi mu obračun verovao, uz listu provere za izvoz.
date: 2026-12-15
key: model-readiness-for-boq
tags: [bim, ifc, model-quality, quantities, checklist]
---

Predmer dobijen iz modela može biti dobar koliko i model. Softver može precizno da meri geometriju, ali ne može da zna od čega je zid napravljen ako to niko nije rekao, kojoj etaži pripada ploča ako nikad nije dodeljena, niti da li je noseći stub i u arhitektonskom modelu.

Ovaj članak prolazi kroz ono što model mora da sadrži pre nego što se koristi za količine, redosledom kojim ga obračun čita, i završava listom provere koju treba proći pre svakog izvoza. Važi bez obzira kako zovete dokument na kraju (predmer, predmer i predračun, troškovnik), koju praksu merenja vaše tržište sledi i koji alat za modeliranje koristite.

## Zašto model koji izgleda ispravno može loše da meri

Model izrađen za crteže i vizualizaciju ocenjuje se po izgledu. Model koji se koristi za količine ocenjuje se po tome šta kaže o svakom elementu: šta jeste, od čega je, gde se nalazi i koliko je velik. Dva modela mogu na ekranu izgledati identično, a dati veoma različite predmere.

Obračun iz modela za svaki element čita:

- njegovu **klasu**: zid, ploča, vrata, greda;
- njegov **tip i naziv**: koja vrsta zida;
- njegove **materijale i slojeve**, sa debljinama;
- njegovu **lokaciju**: zgrada i etaža;
- njegove **količine**, koje navodi alat za modeliranje ili se mere iz geometrije;
- njegove **odnose**: koje otvore nosi, kojem sklopu pripada.

Svaki odeljak u nastavku obrađuje jedno od toga.

## Klase i tipovi

IFC klasa je jedini deo identiteta elementa koji je standardizovan. Zid izvezen kao zid može se izmeriti kao zid u bilo kom alatu; zid izvezen kao generički proksi objekat je samo „nešto".

- **Modelirajte pravom kategorijom ili alatom.** Koristite alat za zidove za zidove i alat za ploče za ploče. Ploča modelirana alatom za zidove ili greda modelirana kao generički objekat izvozi se sa pogrešnom klasom.
- **Mapirajte prilagođene objekte na prave klase.** Većina alata za modeliranje dozvoljava da pri izvozu izaberete IFC klasu za prilagođenu familiju ili objekat. Koristite to, posebno za sve što očekujete u predmeru.
- **Proksije zadržite za ono što zaista nema klasu.** Nameštaj, okruženje i objekti na parceli mogu ostati generički ako se ne formira njihova cena. Sve ostalo treba da ima klasu.
- **Koristite tipove dosledno.** Elementi iste strukture treba da dele jedan tip. Predmer obično grupiše stavke po tipu, pa dvanaest malo različitih kopija iste pregrade postaje dvanaest stavki.

## Materijali i nazivi

Nazivi su u IFC-u slobodan tekst, pa su najkrhkiji deo modela za količine. U prolazu kroz više od 300 javnih IFC fajlova, nepoznati nazivi materijala bili su najčešći razlog zbog kojeg predmer nije mogao da se završi. Pogledajte [what hundreds of public IFC files taught us](/blog/ifc-export-quality-across-authoring-tools).

- **Dodelite materijal svakom elementu koji ga ima.** Posebno zidovima, pločama, krovovima, stubovima, gredama i temeljima. Elementi bez materijala ne mogu se birati po materijalu, pa im se ne može formirati cena kao betonu, zidanju ili drvetu.
- **Koristite skupove slojeva materijala za slojevite elemente**, sa stvarnim debljinama, da bi se svaki sloj mogao meriti zasebno: zidanje, izolacija, obloga.
- **Zamenite rezervisana mesta pre izvoza.** „Default", „Undefined", „Generic" i prazni nazivi ništa ne govore. Pošten alat za obračun pitaće za svaki od njih.
- **Jedan materijal, jedan naziv.** „Beton" i „Beton - liven na licu mesta" u istom modelu su dva naziva za istu stvar i neko mora da to kaže.
- **Pratite kancelarijsku konvenciju imenovanja**, na jeziku na kojem kancelarija radi. Doslednost je važnija od jezika. Konvencija koja stavlja materijal i debljinu u naziv tipa pomaže i ljudima i softveru.
- **Klase čvrstoće i nazivi profila pomažu.** Marka betona u nazivu materijala podrazumeva beton; oznaka čeličnog profila omogućava izračunavanje mase iz profila.

## Etaže i lokacija

Stručnjaci formiraju cenu po etaži, pa svaki element treba da ima mesto.

- Dodelite svaki element **etaži**. Elementi bez nje završavaju u grupi „bez etaže".
- Držite **nazive i kote etaža dosledno** u modelima svih disciplina. Kada se modeli kombinuju, etaže na istoj koti se spajaju, a naziv upotrebljen na dve kote izaziva zabunu.
- Modelirajte **prostorije** u arhitektonskom modelu ako se završni radovi mere po prostoriji. Prostorije moraju imati visinu i zatvorenu konturu da bi imale zapreminu i površine zidova.

## Skupovi količina i svojstva

IFC definiše standardne skupove količina, često nazvane osnovne količine: dužinu, površinu, zapreminu i više po elementu. Mnogi izvoznici mogu da ih upišu, ali je to često opcija koja je podrazumevano isključena. Šta sadrže pogledajte u [IFC base quantities explained](/blog/ifc-base-quantities-explained).

- **Izvezite osnovne količine ako ih alat nudi.** One obračunu daju drugi broj, svestan spojeva, za poređenje sa geometrijom.
- **Popunite uobičajena svojstva.** Oznake kao IsExternal i LoadBearing u standardnim skupovima svojstava omogućavaju pravilima da razdvoje spoljašnje od unutrašnjih zidova i noseće od nenosećih elemenata.
- **Označite fazu ili status** za radove na rekonstrukciji, da se novi, postojeći i srušeni elementi mogu meriti zasebno.
- **Ne oslanjajte se na jedan broj.** Model može navesti zapreminu koja se ne poklapa sa njegovom geometrijom, posebno na spojevima ili nakon problema pri izvozu. Dobar obračun poredi oba i pita kada se ne slažu.

Kako se količine čitaju zavisi i od toga kako merenje tretira otvore i lica; [gross versus net wall area](/blog/gross-vs-net-wall-area-ifc) to obrađuje detaljno.

## Otvori

Odbici za vrata i prozore zavise od toga da model zna u kojem se zidu svaki nalazi.

- **Ugradite vrata i prozore u njihove zidove**, da izvoznik upiše otvor i njegovo ispunjenje. Prozor postavljen pored zida, a ne u njega, ostavlja zid neprobijen i nijedna površina se ne oduzima.
- **Otvore pravite alatom za otvore**, a ne deljenjem zidova oko praznine. Podeljen zid su dva zida i nemodeliran nadvratnik.
- **Označite udubljenja i niše** kao udubljenja gde vaš alat to dozvoljava, da se ne broje kao otvori kroz zid.

## Sklopovi

Neki elementi sastoje se od delova: krov od ploča, stepenište od krakova i podesta, fasadna zavesa od panela i profila. Predmer meri ili celinu ili delove, nikad oba.

- Koristite objekte sklopova alata za modeliranje za stepeništa, krovove i fasadne zavese, da IFC beleži koji delovi pripadaju zajedno.
- Pobrinite se da delovi imaju materijale i geometriju. Sklop bez sopstvenog tela i dalje se može meriti preko delova, ali samo ako oni postoje.

## Modeli disciplina i dvostruko brojanje

Pravi projekti imaju po jedan model za svaku disciplinu: arhitekturu, konstrukciju, instalacije. Oni se namerno preklapaju: arhitekta modelira noseće zidove i ploče da bi ih nacrtao, a inženjer ih ponovo modelira da bi ih projektovao. Predmer koji sabere oba broji beton dvaput.

Da biste kombinovali modele disciplina bez dvostrukog brojanja:

- **Dogovorite ko šta poseduje.** Noseći zidovi, ploče, stubovi i temelji obično pripadaju konstrukciji; pregrade, završni radovi, vrata i prozori arhitekturi. Zapišite to za projekat.
- **Koristite zajedničke koordinate.** Modeli koji ne stoje na istom mestu ne mogu se porediti. Zajednički elementi sa istim identitetom ili podudarna georeferenca omogućavaju softveru da poravna modele.
- **Održavajte stabilan identitet elemenata.** Ako se isti element pojavljuje u dva modela, isti GlobalId je najjači dokaz da je to jedan element. Kopiranje elemenata između fajlova pravi nove ID-jeve.
- **Isključite ono za šta nećete formirati cenu** iz svakog modela (na primer nameštaj iz arhitektonskog), ili pustite da obračun primeni obuhvat po modelu.

U boqletu svaki model u projektu ima disciplinu. Kada se modeli kombinuju, elementi sa istim GlobalId-jem uzimaju se jednom, svaka disciplina uzima ono što poseduje, a tamo gde dva modela stave element iste klase na isto mesto, mehanizam pita koji model da zadrži umesto da pogađa. Tamo gde se dva modela razilaze u koordinatama, mehanizam izračunava pomak iz zajedničkih elemenata ili georeference i pita pre nego što ih poredi poravnate. Sami modeli se nikad ne menjaju.

## Ono što nije modelirano nije u predmeru

Čak i savršen model izostavlja radove: pripremne radove, uređenje gradilišta, često estrihe, malter, lajsne i spoljno uređenje. Predmer iz modela sadrži ono što modeli sadrže. Ostalo dolazi iz pravila koja ga izvode (oplata iz betona, bojenje iz gips-kartonskih ploča) ili iz stavki dodatih ručno. Dobar alat to kaže jasno umesto da nagoveštava potpunost.

## Lista provere pre izvoza

Prođite kroz ovo pre svake verzije modela koja će se koristiti za količine:

1. Elementi koriste prave alate i kategorije, a prilagođeni objekti su mapirani na prave IFC klase.
2. Generički proksiji ograničeni su na stvari za koje se neće formirati cena.
3. Svaki konstruktivni element i element omotača ima materijal; slojeviti elementi imaju skupove slojeva sa stvarnim debljinama.
4. Nijedan naziv rezervisanog mesta poput „Default" ili „Generic" nije ostao na elementima za koje će se formirati cena.
5. Nazivi tipova i materijala prate kancelarijsku konvenciju, a svaki materijal ima jedan naziv.
6. Svaki element je dodeljen etaži, a nazivi i kote etaža poklapaju se sa modelima drugih disciplina.
7. Prostorije su postavljene i ograničene tamo gde će se završni radovi meriti po prostoriji.
8. Vrata i prozori su ugrađeni u svoje zidove; otvori su probijeni, a ne ostavljeni kao praznine.
9. IsExternal, LoadBearing i faza ili status popunjeni su gde su važni.
10. Osnovne količine su uključene u podešavanju izvoza, ako ih alat nudi.
11. Zajedničke koordinate su postavljene, a svaka disciplina izvozi u istom koordinatnom sistemu.
12. Varijante projekta su rešene ili se izvozi samo jedna varijanta.
13. Podešavanje izvoza, šema i verzija alata iste su kao za prethodnu verziju modela.
14. Izvezeni fajl je otvoren u pregledaču i pregledan uzorkom pre slanja.

Podešavanja specifična za alate opisana su u člancima [exporting Revit to IFC for quantities](/blog/revit-ifc-export-for-quantities) i [the Archicad IFC translator for quantities](/blog/archicad-ifc-translator-for-quantities).

## Zaključak

Ništa od ovoga nije dodatni posao izmišljen za obračun količina. Model sa pravim klasama, materijalima, etažama i otvorima bolji je model i za koordinaciju, crteže i upravljanje objektom. boqlet čita ono što model pruža, u proveri ulaza pre izrade bilo kog predmera izveštava šta mu nedostaje i pita za ostalo. Više o pristupu nalazi se na [blogu](/blog), a [planovi](/pricing) pokazuju šta svaki uključuje.
