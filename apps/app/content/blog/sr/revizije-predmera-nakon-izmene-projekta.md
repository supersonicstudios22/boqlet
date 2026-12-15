---
title: Revizije predmera bez ponovnog kucanja, poređenje dve verzije modela stavku po stavku
description: Zašto je drugi predmer skuplji od prvog, šta izveštaj o promenama po stavkama treba da prikaže i kako stabilni ID-jevi elemenata čuvaju odluke.
date: 2026-12-15
key: boq-revisions-after-design-change
tags: [boq, revisions, change-report, ifc, globalid]
---

Prvi predmer na projektu dobija svu pažnju. Drugi je mesto na kojem odlazi vreme. Projekat se menja, stiže novi model i neko mora da utvrdi šta se promenilo, da to ponovo izmeri, da ponovo primeni svaku procenu donetu prošli put i da klijentu objasni razlike. Kako tokom projektovanja novi model stiže na svakih nekoliko nedelja, to se može desiti mnogo puta pre tendera.

Ovaj članak razmatra zašto su revizije skupe, šta dobar izveštaj o promenama prikazuje, kako odluke mogu da prežive novu verziju modela i gde stabilan identitet elemenata pomaže, a gde izneveri.

## Zašto je drugi predmer skup

Prvi obračun količina je spor, ali jednostavan: izmeri se sve, sve se odluči jednom. Revizija je teža iz tri razloga.

1. **Promenu morate pronaći pre nego što je izmerite.** Projektanti retko šalju tačan spisak onoga što se pomerilo. „Ažurirani rasporedi na nivoima 2 i 3" nije spisak.
2. **Svaka ranija procena mora se doneti ponovo.** Šta je značio nepoznat naziv sloja, koji zid pripada statičaru, koju stavku je klijent tražio da se isključi. Ako su te odluke bile u nečijoj glavi ili u tabeli pored obračuna, ponovo se kucaju ili zaboravljaju.
3. **Neko će pitati zašto se ukupan iznos pomerio.** Klijent ili rukovodilac troškova želi da vidi odakle dolazi dodatnih 14 m² fasade, a ne samo da je broj drugačiji.

Alat koji regeneriše predmer iz novog modela rešava samo prvu polovinu tačke 1. Ostalo zahteva poređenje stare i nove verzije i odluke koje se čuvaju izvan modela.

## Šta izveštaj o promenama po stavkama treba da prikaže

Koristan izveštaj o promenama za svaku stavku odgovara na četiri pitanja: da li je nova, uklonjena, izmenjena ili ista; za koliko; zašto; i koji su elementi iza nje.

### Sažetak

Na vrhu su brojevi:

- dodate, uklonjene, izmenjene i nepromenjene stavke;
- dodati, uklonjeni i izmenjeni elementi, po modelu;
- nova pitanja i pitanja koja su rešena;
- ulazi koji se razlikuju između dva pokretanja (nova verzija modela, drugačija verzija skupa pravila, nova klasifikacija);
- koliko malih promena prag skriva.

Ova poslednja tačka je važna. Novi izvoz često pomeri stotine stavki za delić procenta: zaokruživanje, ponovo spojen zid, malo drugačija mreža. Prag (boqlet podrazumevano koristi 1 %, uz jedan klik za prikaz svega) održava izveštaj čitljivim bez pretvaranja da se te promene nisu desile.

### Tabela stavki

Grupisana na isti način kao predmer, svaka stavka prikazuje vrstu promene, količinu pre i posle, razliku i procenat, te uzrok. Uzroci koje boqlet beleži su sledeći.

| Uzrok | Značenje |
|---|---|
| Dodati elementi | Novi elementi sada čine ovu stavku |
| Uklonjeni elementi | Elementi koji su činili ovu stavku više ne postoje |
| Izmenjeni elementi | Isti elementi, izmereni drugačije (dimenzija, materijal, tip) |
| Izmenjena pravila | Pravila merenja promenjena su između pokretanja |
| Izmenjena odluka | Promenjen je odgovor na pitanje |
| Izmenjena ručna ispravka stavke | Promenjena je ispravka koju je osoba unela u stavku |

Stavka može imati više uzroka. Poenta je da „+14,24 m²" nikad ne stoji samo.

### Tabela elemenata

Iza stavki nalazi se spisak elemenata: GlobalId, model, vrsta promene, koja su polja promenjena i na koje stavke svaki utiče. U 3D prikazu ista informacija vidi se kao boja: dodati i izmenjeni elementi obojeni su, a uklonjeni se prikazuju kao senke iz ranije verzije. Klik na izmenjen element prikazuje njegove stavke iz oba pokretanja sa vrednostima pre, posle i razlikom.

## Primer iz prakse

Ilustrativna revizija male stambene zgrade. Verzija A sačuvana je za proveru troškova; zatim je arhitekta pomerio pregradni zid, povećao dva prozora, dodao jedna vrata i dva krovna prozora. Izveštaj o promenama u odnosu na verziju A mogao bi da glasi ovako.

| Stavka | Jedinica | Promena | Verzija A | Sada | Δ | Δ % | Uzroci |
|---|---|---|---:|---:|---:|---:|---|
| Spoljašnji zid, opeka na bloku | m² | izmenjena | 267,16 | 263,86 | −3,30 | −1,2 % | Izmenjeni elementi |
| Unutrašnja pregrada, 100 mm | m² | izmenjena | 412,60 | 398,10 | −14,50 | −3,5 % | Uklonjeni elementi, izmenjeni elementi |
| Bojenje gips-kartonskih ploča | m² | izmenjena | 712,68 | 683,68 | −29,00 | −4,1 % | Uklonjeni elementi, izmenjeni elementi |
| Vrata, jednokrilna, 900 mm | kom | izmenjena | 14 | 15 | +1 | +7,1 % | Dodati elementi |
| Krovni prozor, 600 × 600 mm | kom | dodata | | 2 | +2 | | Dodati elementi |

Nekoliko stvari se može pročitati iz toga.

- Broj prozora se nije promenio, pa nijedna stavka prozora nije navedena. Dva povećana prozora pojavljuju se u tabeli elemenata kao izmenjena, a stavka zida pokazuje njihov efekat: veći otvori oduzeti su od površine zida.
- Stavka bojenja pomerila se dvostruko više od stavke pregrade, jer se boja meri sa obe strane.
- Stavka krovnih prozora je nova. Ako je verzija A imala ručnu dopunu za krovne prozore, sada imate dve stavke za istu stvar, a izveštaj je mesto na kojem to primećujete.
- Svaka stavka koja se nije promenila računa se u sažetku kao nepromenjena i ne ponavlja se u tabeli.

Svaki broj vodi nazad do elemenata, pa se razgovor s klijentom vodi o dva prozora i jednoj pregradi, a ne o ukupnom iznosu.

## Prenošenje odluka kroz verzije

Druga polovina cene revizije su odluke. Dobar alat ih čuva pored modela, nikad u njemu, i primenjuje ih ponovo pri svakom pokretanju.

U boqletu svako pitanje koje mehanizam postavi dobija ID izgrađen iz sadržaja, a ne slučajan broj. Pitanje o nazivu materijala identifikuje se poljem i nazivom („material: BETON C25"), pitanje o nepodudarnom elementu IFC klasom i nazivom tipa, a pitanje o nedostajućoj vrednosti pravilom i GlobalId-jem elementa. Ista situacija u novoj verziji modela daje isti ID, pa se sačuvan odgovor ponovo primenjuje i pitanje se ne postavlja dvaput. Pojavljuju se samo zaista nova pitanja.

Isto važi za ručne ispravke. Izmena stavke koju unese osoba (ispravljena količina, drugačiji opis, premeštanje u drugi odeljak, isključenje) čuva se uz ključ stavke, koji se gradi iz pravila koje ju je stvorilo i vrednosti po kojima se deli. Ispravke se prenose u sledeću radnu verziju, prikazuju kao ispravke i pojavljuju u izveštaju o promenama kada se njihova stavka promenila.

Dve zaštite sprečavaju da preneta ispravka tiho zastari.

- Ako model pomeri količinu mehanizma za stavku za više od 0,5 % ispod ručno unete količine, ispravka se označava i pita vas da li da je zadržite ili vratite izmerenu vrednost.
- Ako stavka kojoj ispravka pripada više ne postoji, ispravka postaje pitanje umesto da nestane.

## Stabilan identitet elementa i njegove zamke

Povezivanje elemenata između dve verzije modela oslanja se na GlobalId, trajni ID koji nosi svaki IFC element. Kada radi, to je razlog zašto izveštaj o promenama može da kaže „ovaj zid je postao duži", a ne „jedan zid je obrisan, a drugi napravljen".

Ne radi uvek. GlobalId se može promeniti kada se:

- element obriše i ponovo nacrta umesto da se izmeni;
- zid podeli na dva ili se dva spoje u jedan;
- elementi kopiraju iz drugog fajla ili iz drugog dela modela;
- model ponovo izgradi ili izveze iz odvojene kopije;
- izvoznik ili podešavanje izvoza ne čuva ID-jeve od jednog izvoza do sledećeg.

Rezultat je izveštaj pun „uklonjenih" i „dodatih" elemenata za stvari koje su se samo pomerile. boqlet to prati: kada je uklonjeno više od polovine elemenata modela, a dodato više od polovine novih, sažetak upozorava da je alat za modeliranje verovatno ponovo generisao GlobalId-jeve.

Dve manje očigledne posledice vredi znati.

1. **Nedostajuće vrednosti prate element.** Odgovor na „ova vrata nemaju širinu; koliko iznosi?" pripada GlobalId-ju tih vrata. Ako se ID promeni, pitanje se vraća.
2. **Preimenovanje tipa je takođe revizija.** Stavke se često dele po nazivu tipa, pa preimenovanje „Pregrada 100" u „Pregrada 100 mm" pretvara jednu stavku u uklonjenu i dodatu, a njene ispravke pitaju kome pripadaju. Odgovori na pitanja o nazivima vezani su za naziv, pa preživljavaju promenu ID-ja, ali ne i preimenovanje.

Praktično pravilo za projektantske timove: menjajte elemente umesto da ih ponovo crtate, rano utvrdite nazive tipova i zadržite ista podešavanja izvoza kroz verzije.

## Kako revizija teče u boqletu

1. Otpremite novi IFC fajl kao sledeću verziju istog modela.
2. Svaki predmer izgrađen na ranijoj verziji prikazuje da je dostupna nova verzija. Prebacite radnu verziju na nju.
3. Generišite. Raniji odgovori i ispravke se primenjuju; postavljaju se samo nova pitanja.
4. Otvorite karticu Promene: trenutno pokretanje u odnosu na poslednju sačuvanu verziju, sa stavkama, elementima i 3D prikazom u bojama promena.
5. Sačuvajte sledeću verziju, koja se od tada zaključava, i izvezite izveštaj o promenama u Excel ako ga klijent traži.

Možete uporediti i bilo koja dva pokretanja istog predmera ili drugog predmera u projektu i dobiti isti izveštaj.

## Zaključak

Revizije su mesto na kojem nestaje vreme obračuna i na kojem se poverenje stiče ili gubi. Posao koji ih čini jeftinim nije atraktivan: stabilni ID-jevi, odluke sačuvane pored modela i izveštaj koji kaže šta se promenilo, za koliko i zašto. To boqlet radi sa svakom novom verzijom modela. Šta je uključeno možete videti u [planovima](/pricing) ili pročitajte više na [blogu](/blog), počevši od članka [what makes a bill of quantities traceable](/blog/traceable-bill-of-quantities).
