---
title: Zašto alat za izmjeru treba pitati umjesto pogađati
description: Dvosmisleni elementi, nepoznati nazivi, nedostajuće vrijednosti. Zašto su tihe pretpostavke skupe i kako pitanja postaju izvještaj o kvaliteti modela.
date: 2026-12-15
key: takeoff-tool-should-ask-not-guess
tags: [boq, quantities, questions, data-quality, ifc]
---

Svaka izmjera iz modela dođe do elemenata o kojima ne može sama odlučiti. Zid kaže da je debeo 550 mm, a izmjeri se 480. Sloj se zove "CT". Vrata nemaju širinu. Općeniti objekt stoji u modelu bez klase i bez materijala. Softver ima dvije mogućnosti: odabrati nešto i nastaviti ili stati i pitati.

Većina alata nešto odabere. To izgleda brže, a troškovnik izađe uredan. Ovaj članak zagovara pitanje umjesto toga i pokazuje kako pitanja zadržati u broju dovoljno malom da ljudi na njih odgovaraju.

## Gdje softver za izmjeru mora birati

Dvosmislenost u modelu nije rijetka ni egzotična. Ovo su slučajevi koji se pojavljuju na gotovo svakom projektu.

### Dva broja za jednu stvar

Element često nosi vlastitu veličinu dvaput: jednom kao vrijednost koju je zapisao alat za modeliranje, jednom kao geometriju. Obično se slažu. Kada se ne slažu, jedan je pogrešan, a softver ne može znati koji bez dubljeg pogleda.

Na javnom uzorku dupleksa koji koristimo za testiranje, slojevi materijala zida među stanovima zbrajaju se na 0,55 m, dok geometrija mjeri između 0,46 i 0,50 m. U istoj datoteci zid naveden kao 25,83 m³ izmjerio se na 433 m³ iz sirove mreže, jer je izvoz zapisao njegove plohe s nedosljednom orijentacijom. U drugom uzorku volumen svake ploče naveden je tisuću puta prevelik.

### Nazivi koje nitko ne prepoznaje

IFC standardizira klasu elementa (zid, ploča, vrata), a ne njegov naziv. Nazivi materijala i tipova slobodan su tekst: šifre ureda, nazivi proizvoda, kratice, lokalni jezici, rezervirana mjesta. "CT" može biti keramička pločica, cementni estrih ili interna šifra. "Default" uopće nije materijal.

U našem prolazu kroz 309 javnih IFC datoteka, 161 je završila blokirajućim pitanjem o nepoznatom nazivu materijala. Nazivi, a ne geometrija, bili su najčešći razlog zbog kojeg se troškovnik nije mogao dovršiti.

### Objekti bez prave klase

Općeniti proxy objekti klasom ne nose nikakvo značenje. Mogu biti namještaj, biljka, objekt okoliša, cijela bankina ceste izvezena iz sheme koja nema klase za ceste ili rezervirano mjesto koje je netko zaboravio. Alat koji ih sve broji kao "1 kom nepoznati objekt" pogriješi jednako kao onaj koji ih izostavlja.

### Nedostajuće vrijednosti

Pravilu je potrebna širina vrata da izmjeri okvir, a model je nema. Rubu ploče potreban je opseg koji izvoznik nije zapisao. Prozor nije smješten ni u jedan zid pa se nikakva površina zida ne odbija.

### Dva modela, jedan element

Kada se arhitektura i konstrukcija kombiniraju, isti se zid ili ploča često pojavljuje u oba. Brojanje dvaput klasična je pogreška federacije; tiho brisanje jedne kopije suprotna je.

## Što stoji tiha pretpostavka

Pretpostavka nije besplatna. Ona prebacuje trošak iz izmjere na skuplje mjesto.

- **Nedostajuća stavka najgori je ishod na natječaju.** Ako se neklasificirani objekti izostave, rad koji predstavljaju nije cijenjen, a kasnije se pojavljuje kao zahtjev ili izmjena ugovora.
- **Pogrešna jedinica nevidljiva je u ukupnom iznosu.** Volumen ploče tisuću puta prevelik mogao bi biti očit; zid deblji za 20 % nije, a mijenja svaku količinu izvedenu iz njega.
- **Pretpostavku nitko ne može obraniti.** Kada naručitelj pita zašto je neki broj takav, "softver je pretpostavio" nije odgovor.
- **Pretpostavke se ponavljaju.** Ista pogrešna pretpostavka ponovno se donosi na sljedećoj verziji modela i na onoj nakon nje.

Pitanje košta nekoliko minuta jednom. Pogađanje isprva ne košta ništa, a poslije svaki put nešto.

## Kako pitanje izgleda u boqletu

Mehanizam nikada ne izostavlja element tiho. Sve o čemu ne može odlučiti postaje pitanje, a svako pitanje kaže na što se odnosi, kojih se elemenata tiče i koje stavke troškovnika ti elementi pune. "Prikaži u 3D" izolira ih u pregledniku.

| Pitanje | Primjer | Kako se odgovara |
|---|---|---|
| Nepoznati naziv | Materijal "BETON C25" na 14 elemenata nije ni u jednom rječniku | Odaberite što znači ili ga označite "Nije relevantno" |
| Nedostajuća vrijednost | Vrata D-12 nemaju širinu, a pravilo je treba | Upišite vrijednost ili označite stavku |
| Neupareno | 23 stolca ne mjeri nijedno pravilo | Dodijelite pravilo ili ih isključite |
| Proturječje | Zid navodi 12,1 m³; njegova geometrija mjeri 9,8 m³ | Upotrijebite navedenu vrijednost ili geometriju; jedna je preporučena |
| Preklapanje | Zidovi u modelu arhitekture i konstrukcije zauzimaju isto mjesto | Zadržite zid jednog modela ili oba |
| Dvostruki zahtjev | Dva pravila mjere istu ploču za površinu | Odaberite koje pravilo je mjeri |

Neka pitanja blokiraju troškovnik dok se na njih ne odgovori: naziv koji pravilo treba, nedostajuća vrijednost za koju skup pravila kaže da se pita, proturječje iznad granice tvrtke. Druga su informativna i nikada ne blokiraju. Tvrtka odlučuje koliko se dva broja smiju razlikovati prije nego što se pita (prema zadanim postavkama 10 %) i prije nego što se mora odgovoriti (prema zadanim postavkama 50 %). Dok je proturječje otvoreno, stavka koju puni označena je za potvrdu i nikada se ne prikazuje kao riješena.

Kada se vrijednost uopće ne može pronaći, stavka ostaje u troškovniku bez količine i s navedenim razlogom. Označena stavka vidljiva je i može se izbrojiti. Tiha nula nije ni jedno ni drugo.

## Pitanja su izvještaj o kvaliteti modela

Popis pitanja ujedno je popis onoga što model ne kaže. To ga čini korisnim i mimo izmjere:

- Nepoznati nazivi pokazuju gdje se ne poštuje konvencija imenovanja ureda ili gdje je promaknulo rezervirano mjesto.
- Nedostajuće vrijednosti pokazuju kojim obiteljima ili objektima nikada nisu dodijeljeni parametri koje troškovnik treba.
- Proturječja pokazuju elemente čije se navedene količine i geometrija ne slažu, što je često znak problema u modeliranju ili izvozu.
- Neupareni objekti pokazuju što je modelirano kao proxy ili nikada nije klasificirano.

Prije nego što se generira ikoji troškovnik, provjera ulaza modela već izvještava o elementima bez materijala, bez geometrije, s nepouzdanim mrežama ili bez etaže i pokazuje koje nazive rječnici projekta neće razriješiti. U projektantskoj tvrtki koja posjeduje model ti popisi idu ravno natrag modelaru, koji uzrok često ispravi u alatu za modeliranje brže nego što bi itko mogao odgovoriti na pitanje. Tamo gdje model pripada nekom drugome, na pitanja se odgovara u aplikaciji, a model se nikada ne mijenja.

## Zapamtite odgovor

Pitanje koje vrijedi postaviti jednom ne vrijedi postaviti dvaput. Razlika između alata koji pita i alata koji dosađuje je pamćenje.

U boqletu se svaki odgovor pohranjuje kao odluka za projekt i primjenjuje se pri svakom pokretanju, na svakom troškovniku u projektu i na svakoj novoj verziji modela. To radi jer pitanja imaju ID-ove izgrađene iz sadržaja: pitanje o nazivu identificira se poljem i nazivom, neuparano pitanje IFC klasom i nazivom tipa. Ista situacija u sljedećoj verziji modela daje isti ID, pa se pohranjeni odgovor primjenjuje, a pitanje se ne vraća. Odluka čije se pitanje više ne pojavljuje čuva se i označava kao nekorištena, ne briše se.

Odgovori mogu putovati dalje od jednog projekta:

- **Rječnik tvrtke.** Urednik biblioteke može odgovor o nazivu unaprijediti u rječnik tvrtke, pa "BETON C25" znači beton u svakom novom projektu.
- **Odgovori tvrtke.** Pitanje pokazuje kako su na njega odgovorili drugi projekti tvrtke, uz jedan klik za primjenu odgovora tvrtke.
- **Preferencije tvrtke za proturječja.** Tvrtka može po veličini i klasi odrediti pobjeđuju li navedene vrijednosti ili geometrija, pa se rutinske razlike rješavaju politikom i ipak se imenuju u tragu.

Cilj je da svaka nova verzija modela postavlja manje pitanja od prethodne. To je jedna od mjera koje pratimo u pilotu.

## Održavanje broja pitanja podnošljivim

Alat koji postavlja 400 pitanja nije ništa riješio. Nekoliko odluka u dizajnu drži taj broj niskim:

1. **Pitajte samo ono što je važno.** Nepoznati naziv blokira samo ako pravilo ili klasifikacija čita to polje. Naziv rezerviranog mjesta koji rječnik prepoznaje pita se, ali nikada ne blokira.
2. **Jedan uzrok, jedno pitanje.** Navedena površina izvedena iz osporene debljine slijedi pitanje o debljini. Proxyji bez tipa jedno su pitanje po klasi, a ne po objektu.
3. **Grupirajte slična pitanja.** Otvorena pitanja iste vrste s istim mogućnostima odgovora grupiraju se i rješavaju odjednom, a pohranjene odluke ostaju po elementu.
4. **Odgovarajte skupno.** Deset nepoznatih naziva može se riješiti odjednom, s jednim ponovnim generiranjem.
5. **Informativna pitanja ne smetaju.** Pitanja koja ne mijenjaju nijedan broj sažeta su pod "Za informaciju".
6. **Unaprijed popunjeni rječnici.** Engleski rječnik i rječnici za nekoliko drugih jezika razrješavaju uobičajene nazive materijala i tipova prije nego što se itko pita.
7. **Ne blokirajte rad.** Verzija se može spremiti s još otvorenim blokirajućim pitanjima; nosi oznaku koja kaže koliko ih je.

## Zaključak

Pitanje nije slabost alata za izmjeru. To je jedini pošten odgovor na model koji ne kaže dovoljno, a uz pamćenje, grupiranje i odgovore na razini tvrtke košta manje od pogađanja koje zamjenjuje. To je načelo na kojem je boqlet izgrađen: ništa se ne izostavlja tiho, svaka odluka se bilježi i ponovno koristi. Za drugu stranu iste ideje pročitajte [što je sljedivi troškovnik](/blog/traceable-bill-of-quantities) ili pogledajte [planove](/pricing).
