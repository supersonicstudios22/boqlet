---
title: Pregledali smo stotine javnih IFC datoteka iz desetaka alata. Evo što kvari količine.
description: Što nas je 309 javnih IFC datoteka iz 28 alata naučilo o izvozima koji kvare količine, od neispravnih datoteka i starih shema do nepoznatih naziva.
date: 2026-12-15
key: ifc-export-quality-across-authoring-tools
tags: [ifc, export, data-quality, quantities]
---

Svaki alat za izmjeru tvrdi da čita "bilo koji IFC". Pošteno je pitanje što se događa nakon što se datoteka otvori. Da bismo to saznali, popisali smo javne IFC datoteke koje smo uspjeli pronaći u nekoliko otvorenih repozitorija, pročitali zaglavlje svake datoteke i na što većem broju pokrenuli naš mehanizam za količine. Ovaj članak sažima taj katalog: što smo pregledali, što znači "testirano" i koji su se problemi stalno ponavljali.

Svi brojevi u nastavku potječu iz kataloga našeg korpusa u stanju posljednjeg ažuriranja (12. listopada 2026.). To su brojevi datoteka, a ne ocjene nijednog alata ni projekta.

## Što smo pregledali

Katalog navodi datoteke iz pet javnih repozitorija: skupova podataka za certifikaciju buildingSMART-a, primjera specifikacije buildingSMART IFC 4.x, repozitorija OpenIFC Model Repository, modela koje je prikupio EU projekt DURAARK i arhiviranog skupa podataka stvarnog stambenog projekta. Navodi i poveznice iz javnog indeksa čija preuzimanja više ne rade.

| Korak | Datoteke |
|---|---:|
| Unosi u katalogu | 449 |
| Poveznica za preuzimanje ne radi | 17 |
| Nije čitljivo (sintaktičke pogreške STEP-a) | 5 |
| Shema starija od IFC2x3 | 47 |
| Označeno samo prema zaglavlju, nije pokrenuto | 71 |
| **Provedeno kroz mehanizam** | **309** |

Od 71 datoteke koje smo samo označili, 40 ih je ponavljalo alat, verziju, shemu i disciplinu koje smo već pokrenuli, 7 ih je bilo 4D snimaka modela koji smo već pokrenuli, a ostale su bile prevelike za taj prolaz. Ukupno 30 datoteka većih od 60 MB, najveća od 288 MB, nije pokrenuto. Najveća datoteka koju smo pokrenuli imala je 60 MB, a najviše elemenata u jednoj datoteci bilo je 11.451.

### Što ovdje znači "testirano"

Ovo je važno pa to kažemo otvoreno. Datoteka se računa kao **testirana** kada ju je mehanizam parsirao, iz nje s primjerima predložaka izradio troškovnik i kada su oba izlaza bila ispravno oblikovana prema našim ugovorima o podacima. Testirano znači *mehanizam radi na njoj i izlaz je ispravno oblikovan*. To **ne** znači da su količine provjerene. Količine su s neovisnom izmjerom uspoređene samo na nekoliko referentnih datoteka, kao što su javni uzorak dupleksa i uzorci buildingSMART-a, a ne na ovom korpusu.

Tih 309 testiranih datoteka podijeljeno je u dva statusa:

- **Završeno** (142 datoteke): nije ostalo nijedno pitanje koje blokira troškovnik.
- **Treba unos** (167 datoteka): mehanizam je radio, ali je barem jedno blokirajuće pitanje ostalo otvoreno, najčešće naziv materijala koji rječnik nije poznavao.

U tom prolazu nije bilo pogrešaka mehanizma ni isteka vremena.

## Alati, sheme i starost

Tih 309 testiranih datoteka nosi 30 različitih oznaka alata u zaglavljima: 28 imenovanih aplikacija, uz datoteke čije zaglavlje ne navodi prepoznatljiv alat (20 datoteka) i ručno pisane primjere specifikacije (46 datoteka). Kreću se od alata za projektiranje poput Archicada, Revita, Tekla Structuresa, Allplana i Vectorworksa do alata za instalacije, pretvornika i testnih aplikacija.

| Shema | Testirane datoteke |
|---|---:|
| IFC2x3 | 222 |
| IFC4 | 31 |
| IFC4.3 | 56 |

Broj za IFC4.3 uljepšava sliku korpusa: od tih 56 datoteka 46 su ručno pisani primjeri specifikacije, a ostalih 10 jedna je certifikacijska scena izvezena iz jednog alata. Nemamo nijednu IFC4.3 datoteku iz stvarnog projekta.

Korpus je i star. Od 251 testirane datoteke s čitljivim datumom izvoza, 190 ih je izvezeno prije 2017., 31 između 2017. i 2024., a 30 ih je certifikacijska scena iz 2026. Javne IFC datoteke obično su one koje je netko podijelio prije više godina. Imajte to na umu dok čitate pouke u nastavku: noviji izvoznici ispravljaju neke od ovih problema, a neki se tiču načina izrade modela, a ne izvoznika.

## Pouka 1: neke datoteke uopće nisu upotrebljiv IFC

Pet datoteka nije se moglo pročitati uopće zbog sintaktičkih pogrešaka STEP-a. Drugdje u katalogu naišli smo na pokazivač sustava za verzioniranje spremljen umjesto modela i na datoteke čiji je naziv tvrdio jedan alat, dok je zaglavlje navodilo drugi.

Što učiniti: nikada ne vjerujte nazivu datoteke. Zaglavlje (prvih nekoliko redaka datoteke) navodi shemu i, u pravilu, aplikaciju i verziju koja ju je napisala. boqlet pri dolasku datoteke provjerava prve bajtove i zaglavlje, a datoteka koja nije IFC, koristi nepodržanu shemu ili se ne može pročitati završava jasnim razlogom umjesto praznog troškovnika.

## Pouka 2: stare sheme još su u opticaju

47 datoteka koristi sheme starije od IFC2x3: 23 IFC 2.0, 8 IFC2x i 16 IFC2x2. Naš čitač, kao i biblioteka otvorenog koda na kojoj se temelji, čita samo IFC2x3, IFC4 i IFC4.3.

Malo je vjerojatno da ćete na novom projektu dobiti IFC2x2, ali arhivi i radovi na rekonstrukciji vraćaju ih. Rješenje je na strani pošiljatelja: otvoriti izvorni model u aktualnom alatu i ponovno ga izvesti.

## Pouka 3: mehanizam je radio, nazivi nisu

Ovo je najveći pojedinačni nalaz. 167 od 309 testiranih datoteka završilo je kao "treba unos", a **161 od njih blokirali su nazivi materijala koje rječnik nije prepoznao**. Ostalih 6 blokirale su vrijednosti koje je pravilo trebalo, a datoteka ih nije sadržavala. U tih 167 datoteka bilo je 1.209 blokirajućih pitanja, otprilike sedam po datoteci.

Ako izostavimo ručno pisane primjere specifikacije i certifikacijsku scenu te promatramo samo datoteke iz stvarnih projekata, njih 154 od 228 trebalo je unos.

Nazivi su se razvrstali u nekoliko skupina:

- **Nazivi na lokalnim jezicima.** Nizozemski, njemački i norveški nazivi materijala činili su većinu preostalog, zajedno s nazivima u drugim pismima.
- **Rezervirana mjesta.** Najmanje 62 datoteke imale su rezervirano mjesto među blokirajućim nazivima: "Default", "Undefined/Undefined", `<Unnamed>`, "Name of the material used for the wall" ili lokalnu riječ za "prazno".
- **Interne šifre i nazivi proizvoda.** Nazivi slojeva s numeracijom ureda, naziv proizvoda proizvođača, boja ili materijal za prikaz poput "Matte".

Ništa od toga nije greška datoteke u strogom smislu. IFC standardizira klasu elementa, a ne riječi u njegovu nazivu. Ali izmjera ne može cijeniti "Default", a alat koji nepoznati naziv tiho pridruži najbližem pogađanju proizvodi brojeve koje nitko ne može obraniti. Nepoznati naziv tretiramo kao pitanje na koje se odgovara jednom i koje se pamti, a uz engleski rječnik dodali smo rječnike za nekoliko jezika. U trenutačnom mehanizmu nazivi koje rječnik prepoznaje kao rezervirana mjesta, poput "Default", i dalje se pitaju, ali ne blokiraju troškovnik.

## Pouka 4: elementi bez materijala ili geometrije

Provjera ulaza u mehanizmu provodi se na svakoj datoteci prije nego što se išta izmjeri. U testiranim datotekama pronašla je sljedeće:

| Provjera | Datoteke | Elementi |
|---|---:|---:|
| Element nema materijal | 65 | 11.156 |
| Element nema geometriju tijela | 77 | 8.575 |

Element bez materijala još se uvijek može brojati i često izmjeriti, ali nijedno pravilo koje bira po materijalu (beton, zidanje, drvo) ne može ga smjestiti. Element bez geometrije može se izmjeriti samo iz količina koje je izvoznik zapisao, a ako ih nema, stavka ostaje označena.

Elementi bez materijala često potječu od čeličnih spojeva, općenitih objekata i obitelji kojima nikada nije dodijeljen materijal. Elementi bez geometrije često su rezervirana mjesta, sklopovi čiji dijelovi žive u modelu druge discipline ili oznake izvezene kao građevinski elementi.

## Pouka 5: ne vjerujte jednom broju

Provjera također uspoređuje što navodi alat za modeliranje s onim što kaže geometrija:

| Provjera | Datoteke | Elementi |
|---|---:|---:|
| Navedeni volumen odstupa od geometrije za više od 1 % | 50 | 10.742 |
| Mreža s nedosljednim redoslijedom stranica (popravljena prije izmjere) | 66 | 188 |
| Mreža nije zatvorena (geometrijski volumen nepouzdan) | 115 | 390 |

Svaka razlika nije pogreška. Navedeni volumen obično uzima u obzir spojeve, dok sirova geometrija računa preklapanje na mjestu gdje se dva zida sastaju, pa su male razlike očekivane. No referentni dupleks pokazao je kako izgledaju velike: zid među stanovima čija je mreža imala nedosljedan redoslijed stranica izmjeren je sirovo kao 433 m³, a nakon popravka kao 25,83 m³. Drugi javni uzorak koji koristimo u testovima navodi volumen svake ploče tisuću puta prevelik, što je pogreška jedinice u izvozu.

Zato boqlet čuva oba broja. Navedena se vrijednost koristi kada je vjerojatna, geometrija kada je navedena vrijednost očito pogrešna, razlika iznad praga tvrtke postaje pitanje, a svaka usvojena vrijednost bilježi odakle potječe.

## Pouka 6: proxyji, spljošteni podaci i nedostajući skupovi količina

Katalog ih ne broji po datoteci, ali pojavljivali su se dovoljno često da ih imenujemo:

- **Proxyji.** Infrastruktura izvezena u IFC2x3 ili IFC4 stiže kao općeniti proxyji unutar "zgrade", jer te sheme nemaju klase za ceste ni željeznicu. Samo ih IFC4.3 sadrži. Mnogi modeli zgrada izvoze i namještaj, opremu i objekte okoliša kao proxyje.
- **Spljošteni izvozi.** Jedan 4D alat izvezao je projektni model bez materijala, bez tipova i sa svim skupovima svojstava stisnutima u jedan skup. Mehanizam sada takav skup vraća u skupove koje imenuje, ali nijedna izmjera ne može povratiti tip koji nikada nije zapisan.
- **Nema skupova količina.** Neke datoteke, uključujući referentni dupleks, uopće ne nose IFC osnovne količine, samo vlastite vrijednosti svojstava alata za modeliranje. Mehanizam tada mjeri iz geometrije, a vrijednosti alata koristi kao unakrsnu provjeru. Više o tome što osnovne količine sadrže vidi u [objašnjenju IFC osnovnih količina](/blog/ifc-base-quantities-explained).

## Što nam ovaj korpus ne govori

- **Točnost.** Nijedna datoteka u korpusu ne dolazi sa stručno izrađenim troškovnikom. Čisto izvođenje nije isto što i ispravno mjerenje.
- **Nedavne verzije alata.** Ništa iz najnovijih izdanja glavnih alata za projektiranje, ništa iz alata otvorenog koda s izvornim IFC-om.
- **Veliki modeli.** Datoteke veće od 60 MB u ovom prolazu nisu pokrenute.
- **Federacija u velikom opsegu.** Arhitektura i konstrukcija kombinirane su samo na dva stvarna para; nijedan model instalacija nije federiran.

Granice objavljujemo jer one određuju koliko se možete osloniti na rezultate.

## Kratka kontrolna lista za sljedeći izvoz

1. Izvezite IFC2x3 ili IFC4 iz aktualne verzije alata i koristite iste postavke za svaku verziju modela.
2. Prije slanja otvorite datoteku u pregledniku i pročitajte zaglavlje: shemu, aplikaciju, verziju.
3. Dodijelite svakom elementu materijal i prije izvoza zamijenite rezervirana mjesta poput "Default".
4. Održavajte dosljedne nazive materijala i tipova u cijelom projektu, na jeziku kojim ured radi.
5. Uključite osnovne količine ako ih vaš izvoznik nudi.
6. Izbjegavajte proxyje tamo gdje postoji prikladna IFC klasa.

Postavke specifične za pojedini alat opisane su u člancima [izvoz iz Revita u IFC za količine](/blog/revit-ifc-export-for-quantities) i [IFC prevoditelj Archicada za količine](/blog/archicad-ifc-translator-for-quantities).

## Zaključak

Obrazac kroz 309 datoteka je dosljedan: čitanje datoteke rijetko je teški dio. Teški je dio ono što datoteka ne kaže, poput nepoznatog materijala, nedostajuće vrijednosti ili dva broja koja se ne slažu. boqlet je izgrađen oko toga: izvještava što je pronašao, pita ono o čemu ne može odlučiti i pamti odgovor za sljedeću verziju modela. Više o tome kako radi nalazi se na [blogu](/blog), a planovi su na [stranici s cijenama](/pricing).
