---
title: Zašto alat za obračun količina treba da pita umesto da pogađa
description: Nejasni elementi, nepoznati nazivi i nedostajuće vrednosti. Zašto su tihi pogodci skupi i kako pitanja postaju izveštaj o kvalitetu modela.
date: 2026-12-15
key: takeoff-tool-should-ask-not-guess
tags: [boq, quantities, questions, data-quality, ifc]
---

Svaki obračun količina iz modela stigne do elemenata o kojima ne može sam da odluči. Zid kaže da je debeo 550 mm, a meri 480. Sloj se zove „CT". Vrata nemaju širinu. Generički objekat stoji u modelu bez klase i bez materijala. Softver ima dve mogućnosti: da nešto izabere i nastavi ili da stane i pita.

Većina alata nešto izabere. Izgleda brže, a predmer izlazi čist. Ovaj članak se zalaže za pitanje i pokazuje kako pitanja održati dovoljno malobrojnim da ljudi na njih odgovaraju.

## Gde softver za obračun količina mora da bira

Nejasnoća u modelu nije retka niti egzotična. Ovo su slučajevi koji se javljaju na gotovo svakom projektu.

### Dva broja za jednu stvar

Element često nosi svoju veličinu dvaput: jednom kao vrednost koju je upisao alat za modeliranje, jednom kao geometriju. Obično se slažu. Kada se ne slažu, jedan je pogrešan, a softver ne može znati koji bez dubljeg uvida.

Na javnom uzorku duplexa koji koristimo za testiranje, slojevi materijala zajedničkog zida zbrajaju se na 0,55 m, dok geometrija meri između 0,46 i 0,50 m. U istom fajlu, zid sa navedenih 25,83 m³ izmerio je 433 m³ iz sirove mreže, jer je izvoz upisao njegova lica sa nedosledno okrenutom orijentacijom. U drugom uzorku, zapremina svake ploče bila je navedena hiljadu puta veća.

### Nazivi koje niko ne prepoznaje

IFC standardizuje klasu elementa (zid, ploča, vrata), a ne njegov naziv. Nazivi materijala i tipova su slobodan tekst: kancelarijske šifre, nazivi proizvoda, skraćenice, lokalni jezici, rezervisana mesta. „CT" može biti keramička pločica, cementni estrih ili interna šifra. „Default" uopšte nije materijal.

U našem prolazu kroz 309 javnih IFC fajlova, 161 je završio blokirajućim pitanjem o nepoznatom nazivu materijala. Nazivi, a ne geometrija, bili su najčešći razlog zbog kojeg predmer nije mogao da se završi.

### Objekti bez prave klase

Generički proksi objekti po klasi ne nose nikakvo značenje. Mogu biti nameštaj, biljka, objekat okruženja, čitav put izvezen iz šeme koja nema klase za puteve ili rezervisano mesto koje je neko zaboravio. Alat koji ih sve računa kao „1 kom nepoznat objekat" greši koliko i onaj koji ih izostavlja.

### Nedostajuće vrednosti

Pravilu je potrebna širina vrata da bi izmerilo štok, a model je nema. Ivici ploče treba obim koji izvoznik nije upisao. Prozor nije ugrađen ni u jedan zid, pa se nijedna površina zida ne oduzima.

### Dva modela, jedan element

Kada se arhitektura i konstrukcija kombinuju, isti zid ili ploča često se pojavljuje u oba. Brojanje dvaput klasična je greška federacije; tiho brisanje jedne kopije je suprotna.

## Šta košta tihi pogodak

Pogodak nije besplatan. On prebacuje trošak iz obračuna na skuplje mesto.

- **Nedostajuća stavka je najgori ishod na tenderu.** Ako se nekategorisani objekti izostave, rad koji predstavljaju ne dobija cenu i kasnije se pojavljuje kao potraživanje ili izmena ugovora.
- **Pogrešna jedinica je nevidljiva u ukupnom iznosu.** Zapremina ploče hiljadu puta veća možda je očigledna; zid debeo 20 % više nije, a menja svaku količinu izvedenu iz njega.
- **Pogodak niko ne može da odbrani.** Kada klijent pita zašto je broj takav kakav jeste, „softver je pretpostavio" nije odgovor.
- **Pogodci se ponavljaju.** Ista pogrešna pretpostavka pravi se ponovo na sledećoj verziji modela i na onoj nakon nje.

Pitanje košta nekoliko minuta jednom. Pogađanje na početku ne košta ništa, a posle svaki put nešto.

## Kako pitanje izgleda u boqletu

Mehanizam nikada ne izostavlja element tiho. Sve što ne može da odluči postaje pitanje, a svako pitanje kaže na šta se odnosi, koje elemente obuhvata i koje stavke predmera ti elementi hrane. „Prikaži u 3D" izoluje ih u pregledaču.

| Pitanje | Primer | Kako se odgovara |
|---|---|---|
| Nepoznat naziv | Materijal „BETON C25" na 14 elemenata nije ni u jednom rečniku | Izaberite šta znači ili ga označite kao „Nije relevantno" |
| Nedostajuća vrednost | Vrata D-12 nemaju širinu, a pravilo je traži | Upišite vrednost ili označite stavku |
| Bez pravila | 23 stolice ne meri nijedno pravilo | Dodelite pravilo ili ih isključite |
| Kontradikcija | Zid navodi 12,1 m³, a njegova geometrija meri 9,8 m³ | Koristite navedenu vrednost ili geometriju; jedna je preporučena |
| Preklapanje | Zidovi u modelima Arhitektura i Konstrukcija zauzimaju isto mesto | Zadržite jedan model ili oba |
| Dvostruki zahtev | Dva pravila mere istu ploču za površinu | Izaberite koje pravilo je meri |

Neka pitanja blokiraju predmer dok se na njih ne odgovori: naziv koji je pravilu potreban, nedostajuća vrednost koju skup pravila traži da se pita, kontradikcija iznad granice koju je odredila firma. Druga su informativna i nikad ne blokiraju. Firma odlučuje koliko dva broja smeju da se razlikuju pre nego što se postavi pitanje (podrazumevano 10 %) i pre nego što se mora odgovoriti (podrazumevano 50 %). Dok je kontradikcija otvorena, stavka koju ona hrani označena je za potvrdu i nikad se ne prikazuje kao rešena.

Kada se vrednost uopšte ne može naći, stavka ostaje u predmeru bez količine i sa navedenim razlogom. Označena stavka je vidljiva i može se prebrojati. Tiha nula nije ni jedno ni drugo.

## Pitanja su izveštaj o kvalitetu modela

Spisak pitanja je i spisak onoga što model ne kaže. To ga čini korisnim i izvan obračuna količina.

- Nepoznati nazivi pokazuju gde se ne poštuje kancelarijska konvencija imenovanja ili gde je provučeno rezervisano mesto.
- Nedostajuće vrednosti pokazuju koje familije ili objekti nikad nisu dobili parametre potrebne predmeru.
- Kontradikcije pokazuju elemente čije se navedene količine i geometrija ne slažu, što je često znak problema u modeliranju ili izvozu.
- Nepodudarni objekti pokazuju šta je modelirano kao proksi ili nikad nije klasifikovano.

Pre nego što se generiše bilo koji predmer, provera ulaza modela već izveštava o elementima bez materijala, bez geometrije, sa nepouzdanim mrežama ili bez etaže, i pokazuje koje nazive rečnici projekta neće razrešiti. U projektantskoj firmi koja poseduje model ti spiskovi idu pravo nazad modeleru, koji uzrok često ispravi u alatu za modeliranje brže nego što iko može odgovoriti na pitanje. Tamo gde model pripada nekom drugom, na pitanja se odgovara u aplikaciji, a model se nikad ne menja.

## Zapamtiti odgovor

Pitanje vredno postavljanja jednom ne vredi postavljati dvaput. Razlika između alata koji pita i alata koji dosađuje je pamćenje.

U boqletu se svaki odgovor čuva kao odluka za projekat i primenjuje se pri svakom pokretanju, na svaki predmer u projektu i na svaku novu verziju modela. To radi zato što pitanja imaju ID-jeve izgrađene iz sadržaja: pitanje o nazivu identifikuje se poljem i nazivom, pitanje o nepodudarnom elementu IFC klasom i nazivom tipa. Ista situacija u sledećoj verziji modela daje isti ID, pa se sačuvan odgovor primenjuje i pitanje se ne vraća. Odluka čije se pitanje više ne javlja čuva se i označava kao nekorišćena, a ne briše.

Odgovori mogu putovati dalje od jednog projekta.

- **Rečnik firme.** Urednik biblioteke može odgovor o nazivu promovisati u rečnik firme, pa „BETON C25" znači beton u svakom novom projektu.
- **Odgovori firme.** Pitanje pokazuje kako su na njega odgovorili ostali projekti firme, sa jednim klikom za korišćenje odgovora firme.
- **Preferencije firme za kontradikcije.** Firma može po količini i klasi podesiti da li pobeđuju navedene vrednosti ili geometrija, pa se rutinske razlike rešavaju politikom, a i dalje se imenuju u tragu.

Cilj je da svaka nova verzija modela postavlja manje pitanja od prethodne. To je jedna od mera koje pratimo u pilotu.

## Održavanje broja pitanja podnošljivim

Alat koji postavi 400 pitanja nije ništa rešio. Nekoliko projektnih odluka drži taj broj nisko.

1. **Pitati samo ono što je važno.** Nepoznat naziv blokira samo ako pravilo ili klasifikacija čita to polje. Naziv rezervisanog mesta koji rečnik prepoznaje postavlja se kao pitanje, ali nikad ne blokira.
2. **Jedan uzrok, jedno pitanje.** Navedena površina izvedena iz osporene debljine prati pitanje o debljini. Proksiji bez tipa su jedno pitanje po klasi, a ne po objektu.
3. **Grupisati slična pitanja.** Otvorena pitanja iste vrste sa istim ponuđenim odgovorima grupišu se i rešavaju odjednom, dok sačuvane odluke ostaju po elementu.
4. **Odgovarati zbirno.** Deset nepoznatih naziva može se rešiti odjednom, uz jednu regeneraciju.
5. **Informativna pitanja ne smetaju.** Pitanja koja ne menjaju nijedan broj sklopljena su pod „Za informaciju".
6. **Unapred popunjeni rečnici.** Engleski rečnik i rečnici za nekoliko drugih jezika razrešavaju uobičajene nazive materijala i tipova pre nego što bilo ko bude pitan.
7. **Ne blokirati rad.** Verzija se može sačuvati sa još otvorenim blokirajućim pitanjima; nosi oznaku koja kaže koliko ih je.

## Zaključak

Pitanje nije slabost alata za obračun količina. To je jedini pošten odgovor na model koji ne kaže dovoljno, a uz pamćenje, grupisanje i odgovore na nivou firme košta manje od pogađanja koje zamenjuje. To je princip na kojem je boqlet izgrađen: ništa se ne izostavlja tiho, svaka odluka se beleži i ponovo koristi. Za drugu stranu iste ideje pročitajte [what a traceable bill of quantities is](/blog/traceable-bill-of-quantities) ili pogledajte [planove](/pricing).
