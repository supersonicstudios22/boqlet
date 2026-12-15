---
title: Revizije troškovnika bez ponovnog upisivanja, usporedba dviju verzija modela stavku po stavku
description: Zašto je drugi troškovnik skuplji od prvoga, što izvještaj o promjenama po stavkama treba prikazati i kako stabilni ID-ovi elemenata čuvaju odluke.
date: 2026-12-15
key: boq-revisions-after-design-change
tags: [boq, revisions, change-report, ifc, globalid]
---

Prvi troškovnik na projektu dobiva svu pažnju. Drugi je onaj na kojem odlazi vrijeme. Projekt se razvija, stiže novi model, a netko mora otkriti što se promijenilo, ponovno to izmjeriti, ponovno primijeniti svaku prosudbu donesenu prošli put i objasniti razlike naručitelju. Uz novi model svakih nekoliko tjedana tijekom projektiranja, to se može dogoditi mnogo puta prije natječaja.

Ovaj članak razmatra zašto su revizije skupe, što dobar izvještaj o promjenama prikazuje, kako odluke mogu preživjeti novu verziju modela te gdje stabilan identitet elementa pomaže, a gdje iznevjerava.

## Zašto je drugi troškovnik skup

Prva izmjera spora je, ali jednostavna: izmjeri se sve, svaka se odluka donese jednom. Revizija je teža iz tri razloga.

1. **Promjenu morate pronaći prije nego što je izmjerite.** Projektanti rijetko šalju točan popis onoga što se pomaknulo. "Ažurirani tlocrti na etažama 2 i 3" nije popis.
2. **Svaka ranija prosudba mora se ponovno donijeti.** Koji materijal znači nepoznati naziv sloja, koji zid pripada statičaru, koju je stavku naručitelj tražio isključiti. Ako su te odluke živjele u nečijoj glavi ili u proračunskoj tablici uz izmjeru, one se ponovno upisuju ili zaboravljaju.
3. **Netko će pitati zašto se ukupni iznos pomaknuo.** Naručitelj ili voditelj troškova želi vidjeti odakle dolazi dodatnih 14 m² fasade, a ne samo da je broj drukčiji.

Alat koji troškovnik ponovno generira iz novog modela rješava samo prvu polovicu točke 1. Ostalo zahtijeva usporedbu stare i nove verzije te odluke koje se čuvaju izvan modela.

## Što izvještaj o promjenama stavku po stavku treba prikazati

Koristan izvještaj o promjenama za svaku stavku odgovara na četiri pitanja: je li nova, nestala, promijenjena ili nepromijenjena; za koliko; zašto; i koji su elementi iza nje.

### Sažetak

Na vrhu su brojevi:

- dodane, uklonjene, promijenjene i nepromijenjene stavke;
- dodani, uklonjeni i promijenjeni elementi, po modelu;
- pitanja koja su nova i pitanja koja su riješena;
- ulazi koji se razlikuju između dva pokretanja (nova verzija modela, druga verzija skupa pravila, nova klasifikacija);
- koliko malih promjena skriva prag.

Ta posljednja točka je važna. Novi izvoz često pomakne stotine stavki za djelić postotka: zaokruživanje, ponovno spojen zid, malo drukčija mreža. Prag (boqlet prema zadanim postavkama koristi 1 %, uz jedan klik za prikaz svega) održava izvještaj čitljivim bez pretvaranja da se te promjene nisu dogodile.

### Tablica stavki

Grupirana na isti način kao troškovnik, svaka stavka prikazuje vrstu promjene, količinu prije i poslije, razliku i postotak te uzrok. Uzroci koje boqlet bilježi su:

| Uzrok | Značenje |
|---|---|
| Dodani elementi | Novi elementi sada pune ovu stavku |
| Uklonjeni elementi | Elementi koji su punili stavku više ne postoje |
| Promijenjeni elementi | Isti elementi, drukčije izmjereni (dimenzija, materijal, tip) |
| Promijenjena pravila | Pravila izmjere promijenjena su između dva pokretanja |
| Promijenjena odluka | Promijenjen je odgovor na pitanje |
| Promijenjena izmjena stavke | Promijenjena je ručna izmjena stavke |

Stavka može imati više uzroka. Poanta je da "+14,24 m²" nikada ne stoji sam.

### Tablica elemenata

Iza stavki nalazi se popis elemenata: GlobalId, model, vrsta promjene, koja su se polja promijenila i na koje stavke svaki utječe. U 3D prikazu isti se podaci vide kao boja: dodani, promijenjeni i uklonjeni elementi prikazani kao sjene ranije verzije. Klik na promijenjeni element ispisuje njegove stavke iz oba pokretanja s vrijednostima prije, poslije i razlikom.

## Primjer iz prakse

Ilustrativna revizija male stambene zgrade. Verzija A spremljena je za provjeru troškova; arhitekt je zatim pomaknuo pregradni zid, povećao dva prozora i dodao jedna vrata i dva krovna prozora. Izvještaj o promjenama u odnosu na verziju A mogao bi glasiti:

| Stavka | Jedinica | Promjena | Verzija A | Sada | Δ | Δ % | Uzroci |
|---|---|---|---:|---:|---:|---:|---|
| Vanjski zid, opeka na bloku | m² | promijenjena | 267,16 | 263,86 | −3,30 | −1,2 % | Promijenjeni elementi |
| Unutarnja pregrada, 100 mm | m² | promijenjena | 412,60 | 398,10 | −14,50 | −3,5 % | Uklonjeni elementi, promijenjeni elementi |
| Bojanje gipskartonskih ploča | m² | promijenjena | 712,68 | 683,68 | −29,00 | −4,1 % | Uklonjeni elementi, promijenjeni elementi |
| Vrata, jednokrilna glatka, 900 mm | kom | promijenjena | 14 | 15 | +1 | +7,1 % | Dodani elementi |
| Krovni prozor, 600 × 600 mm | kom | dodana | | 2 | +2 | | Dodani elementi |

Iz toga se može pročitati nekoliko stvari:

- Broj prozora nije se promijenio pa nijedna stavka prozora nije navedena. Dva povećana prozora pojavljuju se u tablici elemenata kao promijenjena, a stavka zida pokazuje njihov učinak: veći otvori odbijeni su od površine zida.
- Stavka bojanja pomaknula se dvostruko više od stavke pregrade, jer se bojanje mjeri s obje strane.
- Stavka krovnih prozora je nova. Ako je verzija A imala ručnu pričuvu za krovne prozore, sada imate dvije stavke za istu stvar, a izvještaj je mjesto gdje to uočavate.
- Svaka stavka koja se nije promijenila u sažetku se broji kao nepromijenjena i ne ponavlja se u tablici.

Svaki broj vodi natrag do elemenata, pa se razgovor s naručiteljem vodi o dva prozora i jednoj pregradi, a ne o ukupnom iznosu.

## Prenošenje odluka kroz verzije

Druga polovica troška revizije su odluke. Dobar alat čuva ih uz model, a nikada unutar njega, i primjenjuje ih ponovno pri svakom pokretanju.

U boqletu svako pitanje koje mehanizam postavi dobiva ID izgrađen iz sadržaja, a ne slučajan broj. Pitanje o nazivu materijala identificira se poljem i nazivom ("material: BETON C25"), pitanje o neuparenom elementu njegovom IFC klasom i nazivom tipa, a nedostajuća vrijednost pravilom i GlobalId-om elementa. Ista situacija u novoj verziji modela daje isti ID, pa se pohranjeni odgovor ponovno primjenjuje i pitanje se ne postavlja dvaput. Pojavljuju se samo doista nova pitanja.

Isto vrijedi za izmjene. Osobna izmjena stavke (ispravljena količina, drukčiji opis, premještaj u drugi odjeljak, isključenje) pohranjuje se uz ključ stavke, koji se gradi iz pravila koje ju je stvorilo i vrijednosti po kojima se dijeli. Izmjene se prenose u sljedeću radnu verziju, prikazuju se kao izmjene i pojavljuju se u izvještaju o promjenama kada se njihova stavka promijenila.

Dvije sigurnosne mreže sprječavaju da preneseni unosi tiho zastarje:

- Ako model pomakne količinu stavke koju je izračunao mehanizam za više od 0,5 % ispod izmjene količine, izmjena se označava i pita vas želite li je zadržati ili vratiti izmjerenu vrijednost.
- Ako stavka kojoj izmjena pripada više ne postoji, izmjena postaje pitanje umjesto da nestane.

## Stabilan identitet elementa i njegove zamke

Uparivanje elemenata između dviju verzija modela oslanja se na GlobalId, trajni ID koji nosi svaki IFC element. Kada radi, to je razlog zašto izvještaj o promjenama može reći "ovaj zid je postao dulji", a ne "jedan zid je obrisan, a drugi stvoren".

Ne radi uvijek. GlobalId se može promijeniti kada:

- se element izbriše i ponovno nacrta umjesto da se uredi;
- se zid podijeli na dva ili se dva spoje u jedan;
- se elementi kopiraju iz druge datoteke ili drugog dijela modela;
- se model ponovno izgradi ili izveze iz odvojene kopije;
- izvoznik ili postavka izvoza ne čuva ID-ove od jednog izvoza do sljedećeg.

Rezultat je izvještaj pun "uklonjenih" i "dodanih" elemenata za stvari koje su se samo pomaknule. boqlet to prati: kada je više od polovice elemenata modela uklonjeno, a više od polovice novih dodano, sažetak upozorava da je alat za modeliranje vjerojatno ponovno generirao GlobalId-ove.

Vrijedi znati dvije manje očite posljedice:

1. **Nedostajuće vrijednosti prate element.** Odgovor na pitanje "ova vrata nemaju širinu, koliko iznosi?" pripada GlobalId-u tih vrata. Ako se ID promijeni, pitanje se vraća.
2. **Preimenovanje tipa također je revizija.** Stavke se često dijele po nazivu tipa, pa preimenovanje "Partition 100" u "Partition 100 mm" jednu stavku pretvara u uklonjenu i dodanu, a njezine se izmjene pitaju kamo pripadaju. Odgovori na pitanja o nazivima vezani su uz naziv pa preživljavaju promjenu ID-a, ali ne i preimenovanje.

Praktično pravilo za projektantske timove: uređujte elemente umjesto da ih ponovno crtate, rano utvrdite nazive tipova i zadržite iste postavke izvoza kroz verzije.

## Kako revizija teče u boqletu

1. Učitajte novu IFC datoteku kao sljedeću verziju istog modela.
2. Svaki troškovnik izgrađen na ranijoj verziji pokazuje da je dostupna nova verzija. Prebacite radnu verziju na nju.
3. Generirajte. Raniji odgovori i izmjene se primjenjuju; postavljaju se samo nova pitanja.
4. Otvorite karticu Promjene: trenutačno pokretanje u odnosu na posljednju spremljenu verziju, sa stavkama, elementima i 3D prikazom u bojama promjena.
5. Spremite sljedeću verziju, koja je od tada zaključana, i izvezite izvještaj o promjenama u Excel ako ga naručitelj želi.

Možete usporediti i bilo koja dva pokretanja istog troškovnika ili drugog troškovnika u projektu te dobiti isti izvještaj.

## Zaključak

Revizije su mjesto gdje nestaje vrijeme izmjere i gdje se povjerenje stječe ili gubi. Rad koji ih čini jeftinima nije atraktivan: stabilni ID-ovi, odluke čuvane uz model i izvještaj koji kaže što se promijenilo, za koliko i zašto. Upravo to boqlet radi sa svakom novom verzijom modela. Što je uključeno pogledajte u [planovima](/pricing) ili čitajte dalje na [blogu](/blog), počevši od članka [što troškovnik čini sljedivim](/blog/traceable-bill-of-quantities).
