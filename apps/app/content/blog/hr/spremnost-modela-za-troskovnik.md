---
title: Što BIM model mora sadržavati prije nego što postane troškovnik
description: Klase, materijali, etaže, skupovi količina, otvori i modeli disciplina. Što model treba da bi mu izmjera mogla vjerovati, s kontrolnom listom za izvoz.
date: 2026-12-15
key: model-readiness-for-boq
tags: [bim, ifc, model-quality, quantities, checklist]
---

Troškovnik izrađen iz modela može biti samo toliko dobar koliko je dobar model. Softver može precizno izmjeriti geometriju, ali ne može znati od čega je zid ako to nitko nije rekao, kojoj etaži pripada ploča ako joj nikada nije dodijeljena ili nalazi li se konstrukcijski stup i u arhitektonskom modelu.

Ovaj članak prolazi kroz ono što model mora sadržavati prije nego što se upotrijebi za količine, redoslijedom kojim ga izmjera čita, a završava kontrolnom listom koju treba proći prije svakog izvoza. Vrijedi bez obzira kako se zove dokument na kraju (troškovnik, predmjer, predmjer i predračun), koju praksu izmjere slijedi vaše tržište i koji alat za modeliranje koristite.

## Zašto model koji izgleda ispravno ipak može loše mjeriti

Model izrađen za nacrte i vizualizaciju ocjenjuje se po tome kako izgleda. Model koji se koristi za količine ocjenjuje se po tome što kaže o svakom elementu: što je, od čega je, gdje je i koliko je velik. Dva modela mogu na zaslonu izgledati jednako, a dati vrlo različite troškovnike.

Izmjera iz modela za svaki element čita:

- njegovu **klasu**: zid, ploča, vrata, greda;
- njegov **tip i naziv**: koja vrsta zida;
- njegove **materijale i slojeve**, s debljinama;
- njegov **položaj**: zgrada i etaža;
- njegove **količine**, koje je naveo alat za modeliranje ili su izmjerene iz geometrije;
- njegove **odnose**: koje otvore nosi, kojem sklopu pripada.

Svaki od odjeljaka u nastavku obrađuje jedno od toga.

## Klase i tipovi

IFC klasa jedini je dio identiteta elementa koji je standardiziran. Zid izvezen kao zid može se izmjeriti kao zid u bilo kojem alatu; zid izvezen kao općeniti proxy objekt jednostavno je "nešto".

- **Modelirajte pravom kategorijom ili alatom.** Koristite alat za zidove za zidove i alat za ploče za ploče. Ploča modelirana alatom za zidove ili greda modelirana kao općeniti objekt izvozi se s pogrešnom klasom.
- **Prilagođene objekte preslikajte u prave klase.** Većina alata za modeliranje omogućuje odabir IFC klase za prilagođenu obitelj ili objekt pri izvozu. Iskoristite to, osobito za sve što očekujete vidjeti u troškovniku.
- **Proxyje zadržite za ono što doista nema klasu.** Namještaj, uređenje okoliša i rekviziti mogu ostati općeniti ako se ne cijene. Sve ostalo treba imati klasu.
- **Dosljedno koristite tipove.** Elementi istog sastava trebaju dijeliti jedan tip. Troškovnik obično grupira stavke po tipu, pa dvanaest malo različitih kopija iste pregrade postaje dvanaest stavki.

## Materijali i nazivi

Nazivi su u IFC-u slobodan tekst, zbog čega su najkrhkiji dio modela kad je riječ o količinama. U prolazu kroz više od 300 javnih IFC datoteka nepoznati nazivi materijala bili su najčešći razlog zbog kojeg se troškovnik nije mogao dovršiti. Vidi [što su nas naučile stotine javnih IFC datoteka](/blog/ifc-export-quality-across-authoring-tools).

- **Dodijelite materijal svakom elementu koji ga ima.** Osobito zidovima, pločama, krovovima, stupovima, gredama i temeljima. Elementi bez materijala ne mogu se birati po materijalu pa se ne mogu cijeniti kao beton, zidanje ili drvo.
- **Za slojevite elemente koristite skupove slojeva materijala**, sa stvarnim debljinama, kako bi se svaki sloj mogao zasebno izmjeriti: zidanje, izolacija, obloga.
- **Zamijenite rezervirana mjesta prije izvoza.** "Default", "Undefined", "Generic" i prazni nazivi ne govore ništa. Pošten alat za izmjeru pitat će o svakom od njih.
- **Jedan naziv za jedan materijal.** "Beton" i "Beton - ugrađen na gradilištu" u istom modelu dva su naziva za istu stvar, a netko to mora reći.
- **Slijedite konvenciju imenovanja ureda**, na jeziku kojim ured radi. Dosljednost je važnija od jezika. Konvencija koja u naziv tipa stavlja materijal i debljinu pomaže ljudima i softveru.
- **Razredi čvrstoće i nazivi profila pomažu.** Razred betona u nazivu materijala upućuje na beton; oznaka čeličnog profila omogućuje izračun mase iz profila.

## Etaže i položaj

Stručnjaci cijene etažu po etažu, pa svaki element treba mjesto.

- Dodijelite svaki element **etaži**. Elementi bez nje završavaju u skupini "bez etaže".
- Održavajte **nazive i visinske kote etaža dosljednima** u modelima svih disciplina. Kada se modeli kombiniraju, etaže na istoj razini spajaju se, a naziv korišten na dvije razine uzrokuje zabunu.
- Modelirajte **prostorije** u arhitektonskom modelu ako se završni radovi mjere po prostoriji. Prostorije trebaju visinu i zatvorenu granicu da bi imale volumen i površine zidova.

## Skupovi količina i svojstva

IFC definira standardne skupove količina, često zvane osnovne količine: duljina, površina, volumen i drugo po elementu. Mnogi ih izvoznici mogu zapisati, ali je to često opcija koja je prema zadanim postavkama isključena. Vidi [objašnjenje IFC osnovnih količina](/blog/ifc-base-quantities-explained) za sadržaj.

- **Izvezite osnovne količine ako ih vaš alat nudi.** One izmjeri daju drugi broj, koji uzima u obzir spojeve, za usporedbu s geometrijom.
- **Popunite uobičajena svojstva.** Oznake poput IsExternal i LoadBearing u standardnim skupovima svojstava omogućuju pravilima razdvajanje vanjskih od unutarnjih zidova i nosivih od nenosivih elemenata.
- **Označite fazu ili status** za radove rekonstrukcije, kako bi se novi, postojeći i srušeni elementi mogli mjeriti zasebno.
- **Ne oslanjajte se na jedan broj.** Model može navesti volumen koji ne odgovara njegovoj vlastitoj geometriji, osobito na spojevima ili nakon problema pri izvozu. Dobra izmjera uspoređuje oba i pita kada se ne slažu.

Kako se količine čitaju ovisi i o tome kako mjerenje tretira otvore i plohe; [bruto i neto površina zida](/blog/gross-vs-net-wall-area-ifc) to detaljno obrađuje.

## Otvori

Odbici za vrata i prozore ovise o tome zna li model u kojem se zidu svaki nalazi.

- **Smjestite vrata i prozore u njihove zidove**, kako bi izvoznik zapisao otvor i njegovo ispunjenje. Prozor postavljen pokraj zida, a ne u njega, ostavlja zid neprorezan i nikakva se površina ne odbija.
- **Otvore izrežite alatom za otvore**, a ne dijeljenjem zidova oko praznine. Podijeljeni zid su dva zida i nemodelirani nadvoj.
- **Označite udubine i niše** kao udubine ondje gdje vaš alat to dopušta, kako se ne bi brojale kao prolazni otvori.

## Sklopovi

Neki elementi sastoje se od dijelova: krov od ploča, stubište od krakova i podesta, zavjesni zid od panela i stupaca. Troškovnik mjeri ili cjelinu ili dijelove, nikada oboje.

- Koristite objekte sklopova alata za modeliranje za stubišta, krovove i zavjesne zidove, kako bi IFC zabilježio koji dijelovi pripadaju zajedno.
- Pobrinite se da dijelovi imaju materijale i geometriju. Sklop bez vlastitog tijela još se uvijek može izmjeriti preko svojih dijelova, ali samo ako postoje.

## Modeli disciplina i dvostruko brojanje

Stvarni projekti imaju jedan model po disciplini: arhitektura, konstrukcija, instalacije. Oni se namjerno preklapaju: arhitekt modelira konstrukcijske zidove i ploče da bi ih nacrtao, a inženjer ih modelira ponovno da bi ih proračunao. Troškovnik koji zbroji oba broji beton dvaput.

Za kombiniranje modela disciplina bez dvostrukog brojanja:

- **Dogovorite tko što posjeduje.** Nosivi zidovi, ploče, stupovi i temelji obično pripadaju konstrukciji; pregrade, obloge, vrata i prozori arhitekturi. Zapišite to za projekt.
- **Koristite zajedničke koordinate.** Modeli koji ne sjede na istom mjestu ne mogu se uspoređivati. Zajednički elementi istog identiteta ili podudarno georeferenciranje omogućuju softveru da poravna modele.
- **Održavajte stabilan identitet elemenata.** Ako se isti element pojavljuje u dva modela, isti GlobalId najjači je dokaz da je riječ o jednom elementu. Kopiranje elemenata između datoteka stvara nove ID-ove.
- **Isključite ono što nećete cijeniti** iz svakog modela (primjerice namještaj iz arhitektonskog modela) ili neka izmjera primijeni opseg po modelu.

U boqletu svaki model u projektu ima disciplinu. Kada se modeli kombiniraju, elementi s istim GlobalId-om uzimaju se jednom, svaka disciplina uzima ono što posjeduje, a ondje gdje dva modela stavljaju element iste klase na isto mjesto, mehanizam pita koji model zadržati umjesto da pogađa. Ondje gdje se dva modela ne slažu u koordinatama, mehanizam izračuna pomak iz zajedničkih elemenata ili georeferenciranja i pita prije nego ih usporedi poravnate. Sami modeli se nikada ne mijenjaju.

## Što nije modelirano nije u troškovniku

Čak i savršen model izostavlja radove: pripremne radove, organizaciju gradilišta, često estrihe, žbuku, lajsne i vanjsko uređenje. Troškovnik iz modela sadrži ono što modeli sadrže. Ostalo dolazi iz pravila koja ga izvode (oplata iz betona, bojanje iz gipskartona) ili iz stavki dodanih ručno. Dobar alat to jasno kaže umjesto da implicira potpunost.

## Kontrolna lista prije izvoza

Prođite kroz ovo prije svake verzije modela koja će se koristiti za količine:

1. Elementi koriste prave alate i kategorije, a prilagođeni objekti preslikani su u prave IFC klase.
2. Općeniti proxyji ograničeni su na stvari koje se neće cijeniti.
3. Svaki konstrukcijski element i element ovojnice ima materijal; slojeviti elementi imaju skupove slojeva sa stvarnim debljinama.
4. Na elementima koji će se cijeniti nema rezerviranih naziva poput "Default" ili "Generic".
5. Nazivi tipova i materijala slijede konvenciju ureda, a svaki materijal ima jedan naziv.
6. Svaki je element dodijeljen etaži, a nazivi i kote etaža podudaraju se s modelima drugih disciplina.
7. Prostorije su postavljene i ograničene ondje gdje će se završni radovi mjeriti po prostoriji.
8. Vrata i prozori smješteni su u svoje zidove; otvori su izrezani, a ne ostavljeni kao praznine.
9. IsExternal, LoadBearing te faza ili status popunjeni su ondje gdje su važni.
10. Osnovne količine uključene su u postavkama izvoza, ako ih alat nudi.
11. Zajedničke koordinate su postavljene i svaka disciplina izvozi u istom koordinatnom sustavu.
12. Projektne opcije su razriješene ili se izvozi samo jedna opcija.
13. Postavke izvoza, shema i verzija alata iste su kao za prethodnu verziju modela.
14. Izvezena datoteka otvorena je u pregledniku i pregledana nasumičnom provjerom prije slanja.

Postavke specifične za pojedini alat opisane su u člancima [izvoz iz Revita u IFC za količine](/blog/revit-ifc-export-for-quantities) i [IFC prevoditelj Archicada za količine](/blog/archicad-ifc-translator-for-quantities).

## Zaključak

Ništa od ovoga nije dodatni posao izmišljen zbog izmjere. Model s pravim klasama, materijalima, etažama i otvorima bolji je model i za koordinaciju, nacrte i upravljanje objektom. boqlet čita što god model pruža, prije izrade ikojeg troškovnika izvještava što mu nedostaje u provjeri ulaza i pita o ostalome. Više o pristupu nalazi se na [blogu](/blog), a [planovi](/pricing) pokazuju što svaki uključuje.
