---
title: Šta je sledljiv predmer i kako odbraniti broj za 30 sekundi
description: Formula, vrednosti i elementi iza svake stavke. Šta predmer čini sledljivim, zašto su pravila merenja podaci firme i kako se uklapaju pregled i deljenje.
date: 2026-12-15
key: traceable-bill-of-quantities
tags: [boq, traceability, review, quantities]
---

Pre ili kasnije neko pokaže na ćeliju i pita: „Odakle dolazi 412,6 m²?" To može biti klijent, rukovodilac troškova, izvođač koji formira cenu na tenderu ili kolega koji proverava rad pre slanja. Ako odgovor traje popodne prekopavanja po modelu i tabeli, broj se zapravo ne može odbraniti, koliko god pažljivo bio izmeren.

Sledljiv predmer je onaj u kojem to pitanje ima brz odgovor za svaku stavku. Ovaj članak opisuje šta to znači u praksi, šta mora da postoji i kako se uklapa u pregled, odobravanje i deljenje.

## Šta znači „sledljiv"

Stavka predmera je sledljiva kada možete, bez pitanja ikoga, da vidite:

1. **Formulu.** Kako je količina izračunata, rečima koje recenzent može da prati: na primer, površina obe strane, umanjena za otvore iznad određene veličine.
2. **Vrednosti.** Svaki parametar koji je formula koristila: debljine, pragove odbitka, faktore i odakle je svaki došao.
3. **Elemente.** Koji elementi modela hrane stavku, koliko svaki doprinosi i gde se nalaze u zgradi.
4. **Odluke.** Na kojim odgovorima na otvorena pitanja broj počiva, ko ih je dao i kada.
5. **Ispravke.** Da li je osoba promenila broj, kolika je bila izmerena vrednost, ko ju je promenio i zašto.

Većina izlaza obračuna količina daje najviše prvu stavku. Broj u Excel ćeliji ne nosi nijednu.

## Odbrana broja za 30 sekundi

Evo kako izgleda provera stavke kada postoji svih pet. Uzmimo stavku spoljašnjeg zida, opeka na bloku, 267,16 m².

**Sekunda 0 do 10: objašnjenje.** Stavka se otvara sa „Kako se izračunava", tragom u jednostavnim koracima, na primer:

> Površina obe strane 12 zidova = 312,40 m². Minus 8 otvora većih od 0,5 m² = −45,24 m². Rezultat 267,16 m².

Svaki korak se širi do elemenata koje obuhvata. Svako podešavanje u njemu, kao što je prag od 0,5 m², vodi do mesta gde ga definiše skup pravila firme.

**Sekunda 10 do 20: elementi.** „Prikaži u 3D" ističe tačno one zidove iza stavke, a ostale prikazuje kao senke. Svaki element naveden je sa svojim GlobalId-jem, modelom, udelom u količini i ulazima iz kojih je izmeren, svaki sa izvorom: „Debljina 0,417 m, iz skupa slojeva materijala" ili „Neto zapremina 4,587 m³, iz sopstvenog skupa svojstava alata za modeliranje".

**Sekunda 20 do 30: procene.** Ako je kontradikcija između navedene vrednosti i geometrije rešena ili je nedostajuća vrednost dopunjena, korak imenuje tu odluku, ko je odgovorio i kada. Ako je neko preinačio količinu, stavka prikazuje ispravku, ispod nje vrednost mehanizma, ko ju je uneo i razlog koji je naveo.

Tada razgovor prelazi sa „da li je ovaj broj tačan?" na „da li se slažemo kako je izmeren?", a to je razgovor koji vredi voditi.

## Četiri vrste količine, označene

Sledljiv predmer je iskren o tome odakle potiče svaki broj. boqlet svaku stavku označava njenim izvorom:

| Izvor | Značenje | Primer |
|---|---|---|
| Izmereno | Iz modela, provereno prema geometriji | Površina zida iz njegovih izmerenih lica |
| Izvedeno | Izračunato iz drugih stavki, sa prikazanom formulom | Oplata iz površine zida; bojenje iz površine gips-kartonskih ploča |
| Ručno | Dodala osoba, bez modela iza toga | Priprema gradilišta, privremena stavka |
| Označeno | Nije moglo da se utvrdi; zadržano sa razlogom | Dužina tamo gde model ima samo broj komada |

Stavka može biti označena i **za potvrdu** kada ima količinu, ali traži pogled: neki njeni elementi nisu imali vrednost ili je kontradikcija još otvorena. Označene stavke se nikad ne izostavljaju. Nedostajuća stavka na tenderu gora je od prazne sa razlogom.

## Pravila merenja su podaci firme

Trag ima smisla samo ako su pravila iza njega vidljiva i da ih neko poseduje. U mnogim alatima logika merenja ugrađena je u softver: fiksna zamisao šta se oduzima, koja se strana meri, kada se prelazi sa m² na m³. Kada klijent ili lokalna praksa žele drugačije, zaglavili ste.

U boqletu su tri stvari podaci koje firma poseduje i uređuje:

- **Skupovi pravila** odlučuju kako se meri: šta se računa, kako se stavke dele (po tipu, etaži, sloju), jedinice, odbici, zaokruživanje. To su podešavanja koja menjaju brojeve.
- **Klasifikacije** odlučuju kako se stavke šifriraju i grupišu, sa brojevima i tekstovima stavki. Nikad ne menjaju broj: prelazak sa jednog sistema šifara na drugi samo preraspoređuje iste količine.
- **Rečnici** odlučuju šta nazivi znače, pa se „BETON C25" i „Concrete - Cast in Situ" oba razrešavaju u beton.

Svaki je verzionisan. Firma uređuje nacrt, pregleda ga na modelu pre objavljivanja i objavljuje numerisanu verziju. Svako pokretanje čuva tačne verzije koje je koristilo, pa izmena biblioteke sutra nikad ne menja predmer generisan danas. Trag uvek može da imenuje pravilo i podešavanje koje je dalo broj, a oni su sopstveni za firmu.

## Pregled i odobravanje od strane kvalifikovane osobe

Sledljiv predmer nije overen predmer. Količine iz modela su nacrt koji kvalifikovana osoba proverava i odobrava; posao softvera je da tu proveru učini brzom i dobro informisanom.

U boqletu predmer ima radnu verziju koja se uređuje i regeneriše kako se modeli menjaju i sačuvane verzije koje su trajno zaključane. Firme koje žele formalnu proveru mogu uključiti odobravanje, na planovima koji ga uključuju.

- **Pošalji na pregled** umesto direktnog čuvanja, uz izbor recenzenata.
- **Ekran za pregled** prikazuje tabelu samo za čitanje, promene od poslednje sačuvane verzije, otvorena pitanja, svaku ispravku stavke sa razlogom, autorom i vremenom, ručne stavke i upozorenja. Recenzenti komentarišu po stavci ili ukupno.
- Recenzent **odobrava** ili **traži izmene**. Uz pravilo četiri oka osoba koja je poslala ne može sama odobriti svoj rad.
- Kada se sačuva, verzija je zamrznuta: tabela, brojevi pozicija i Excel ostaju tačno kakvi su bili.

Svaka promena podataka, od odgovora do ispravke stavke i objavljenog skupa pravila, upisuje se u dnevnik revizije samo za dodavanje, sa vrednostima pre i posle.

## Deljenje s klijentima

Sledljivost je najvrednija kada je čitalac izvan firme. Klijent ili investitor retko ima alat za modeliranje ili vremena da otvori model, ali može da prati objašnjenje stavke u pregledaču.

Linkovi za deljenje u boqletu su javni, samo za čitanje i opozivi. Otvaraju se bez naloga i prikazuju istu tabelu, detalj „Kako se izračunava" i 3D prikaz koje vidi firma, onako kako firma odabere. Firma odlučuje:

- koju verziju link prikazuje: verziju kakva je sada ili uvek poslednju sačuvanu;
- da li su uključeni detalj stavke, 3D prikaz, dnevnik izračunavanja i preuzimanje Excela;
- da li se ispravke prikazuju kao ispravke sa izmerenom vrednošću;
- kada link ističe, a može se opozvati u bilo kom trenutku.

Pitanja, odluke, razlozi ispravki, istorija i imena članova tima nikad se ne prikazuju na linku za deljenje. Excel izvoz može nositi list Obračun sa istim objašnjenjem, a list dimenzija navodi elemente svake stavke sa njihovim dimenzijama, onako kako bi izgledali radni papiri merioca.

## Lista provere za sledljiv predmer

Bez obzira koji alat koristite, recenzent bi za svaku stavku trebalo da može da odgovori sa da na svako od ovoga:

1. Mogu li da vidim formulu rečima, a ne samo broj?
2. Mogu li da vidim svaki parametar i odakle potiče njegova vrednost?
3. Mogu li da vidim elemente iza stavke i da ih izaberem u modelu?
4. Da li se udeli elemenata zbrajaju u količinu stavke?
5. Da li je jasno da li je količina izmerena, izvedena, ručna ili označena?
6. Ako je neko ispravio broj, mogu li da vidim izvornu vrednost, ko ju je promenio i zašto?
7. Da li su pravila merenja zapisana negde gde ih mogu pročitati i da li su verzionisana?
8. Da li je verzija koju gledam zaključana, da se ne može promeniti nakon što je odobrim?

Ako je bilo koji odgovor ne, broj i dalje može biti tačan, ali se ne može brzo odbraniti.

## Zaključak

Sledljivost pretvara predmer iz tabele kojoj morate verovati u dokument koji možete proveriti. boqlet je izgrađen tako da svaka stavka nosi svoju formulu, vrednosti, elemente i odluke i čuva ih kroz ispravke, revizije i deljenje. Kada se projekat promeni, isto važi i za razlike: pogledajte [comparing two model versions line by line](/blog/boq-revisions-after-design-change). [Planovi](/pricing) pokazuju šta svaki uključuje.
