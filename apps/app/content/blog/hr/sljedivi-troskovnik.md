---
title: Što je sljedivi troškovnik i kako obraniti broj za 30 sekundi
description: Formula, vrijednosti i elementi iza svake stavke. Što troškovnik čini sljedivim, zašto pravila izmjere trebaju biti podaci tvrtke i kako se uklapa pregled.
date: 2026-12-15
key: traceable-bill-of-quantities
tags: [boq, traceability, review, quantities]
---

Prije ili kasnije netko pokaže na ćeliju i pita: "Odakle dolazi 412,6 m²?" To može biti naručitelj, voditelj troškova, izvođač koji cijeni natječaj ili kolega koji provjerava rad prije slanja. Ako odgovor traži popodne kopanja po modelu i proračunskoj tablici, broj se zapravo ne može obraniti, koliko god pažljivo bio izmjeren.

Sljedivi troškovnik je onaj u kojem to pitanje ima brz odgovor za svaku stavku. Ovaj članak opisuje što to znači u praksi, što za to mora postojati i kako se uklapa u pregled, odobrenje i dijeljenje.

## Što znači "sljediv"

Stavka u troškovniku je sljediva kada, ne pitajući nikoga, možete vidjeti:

1. **Formulu.** Kako je količina izračunana, riječima koje recenzent može pratiti: na primjer, površina obje strane, minus otvori iznad određene veličine.
2. **Vrijednosti.** Svaki parametar koji je formula koristila: debljine, pragove odbitaka, faktore i odakle je svaki došao.
3. **Elemente.** Koji elementi modela pune stavku, koliko svaki pridonosi i gdje se nalaze u zgradi.
4. **Odluke.** Na kojim odgovorima na otvorena pitanja broj počiva, tko ih je dao i kada.
5. **Izmjene.** Je li osoba promijenila broj, kolika je bila izmjerena vrijednost, tko ju je promijenio i zašto.

Većina izlaza izmjere u najboljem vam slučaju daje prvu stavku. Broj u Excelovoj ćeliji ne nosi nijednu.

## Obrana broja za 30 sekundi

Evo kako izgleda provjera stavke kada je svih pet na raspolaganju. Uzmimo stavku vanjskog zida, opeka na bloku, 267,16 m².

**Sekunda 0 do 10: objašnjenje.** Stavka se otvara s "Kako je izračunano", tragom u jednostavnim koracima, na primjer:

> Površina obje strane 12 zidova = 312,40 m². Minus 8 otvora većih od 0,5 m² = −45,24 m². Rezultat 267,16 m².

Svaki se korak širi na elemente koje pokriva. Svaka postavka u njemu, poput praga od 0,5 m², povezuje se s mjestom gdje ju skup pravila tvrtke definira.

**Sekunda 10 do 20: elementi.** "Prikaži u 3D" ističe točno zidove iza stavke, a ostale blijedi. Svaki je element naveden sa svojim GlobalId-om, modelom, udjelom u količini i ulazima iz kojih je izmjeren, svaki s izvorom: "Debljina 0,417 m, iz skupa slojeva materijala" ili "Neto volumen 4,587 m³, iz vlastitog skupa svojstava alata za modeliranje".

**Sekunda 20 do 30: prosudbe.** Ako je proturječje između navedene vrijednosti i geometrije riješeno ili je nedostajuća vrijednost dopunjena, korak imenuje tu odluku, tko je na nju odgovorio i kada. Ako je netko nadjačao količinu, stavka prikazuje izmjenu, vrijednost mehanizma ispod nje, tko ju je napravio i razlog koji je naveo.

U tom se trenutku razgovor premješta s "je li ovaj broj točan?" na "slažemo li se s načinom na koji je izmjeren?", a to je razgovor koji vrijedi voditi.

## Četiri vrste količina, označene

Sljediv troškovnik iskren je o tome odakle je svaki broj. boqlet svaku stavku označava njezinim izvorom:

| Izvor | Značenje | Primjer |
|---|---|---|
| Izmjereno | Iz modela, provjereno prema geometriji | Površina zida iz njegovih izmjerenih ploha |
| Izvedeno | Izračunano iz drugih stavki, s prikazanom formulom | Oplata iz površine zida; bojanje iz površine gipskartona |
| Ručno | Dodala osoba, bez modela iza sebe | Organizacija gradilišta, paušalna svota |
| Označeno | Nije se moglo odrediti; zadržano s razlogom | Duljina tamo gdje model ima samo broj |

Stavka se može označiti i kao **za potvrdu** kada ima količinu, ali treba pogled: neki njezini elementi nisu imali vrijednost ili je proturječje još otvoreno. Označene stavke nikada se ne odbacuju. Nedostajuća stavka na natječaju gora je od prazne s razlogom.

## Pravila izmjere su podaci tvrtke

Trag ima smisla samo ako su pravila iza njega vidljiva i netko ih posjeduje. U mnogim alatima logika izmjere ugrađena je u softver: čvrsta zamisao što odbiti, koju plohu mjeriti, kada prijeći s m² na m³. Kada naručitelj ili lokalna praksa to želi drukčije, ostajete bez mogućnosti.

U boqletu su tri stvari podaci koje tvrtka posjeduje i uređuje:

- **Skupovi pravila** određuju kako se mjeri: što se računa, kako se stavke dijele (po tipu, etaži, sloju), jedinice, odbitke, zaokruživanje. To su postavke koje mijenjaju brojeve.
- **Klasifikacije** određuju kako se stavke šifriraju i grupiraju, s brojevima i tekstovima stavki. One nikada ne mijenjaju broj: prelazak s jednog sustava šifri na drugi samo ponovno grupira iste količine.
- **Rječnici** određuju što nazivi znače, pa se "BETON C25" i "Concrete - Cast in Situ" oba razrješavaju u beton.

Svako od njih ima verzije. Tvrtka uređuje nacrt, pregledava ga na modelu prije objave i objavljuje numeriranu verziju. Svako pokretanje pohranjuje točne verzije koje je koristilo, pa promjena biblioteke sutra nikada ne mijenja troškovnik generiran danas. Trag uvijek može imenovati pravilo i postavku koji su proizveli broj, i oni su vlastiti podaci tvrtke.

## Pregled i odobrenje kvalificirane osobe

Sljediv troškovnik nije ovjeren troškovnik. Količine iz modela nacrt su koji kvalificirana osoba provjerava i odobrava; zadaća softvera je tu provjeru učiniti brzom i dobro informiranom.

U boqletu troškovnik ima radnu verziju koja se uređuje i ponovno generira kako se modeli mijenjaju te spremljene verzije koje su trajno zaključane. Tvrtke koje žele formalnu provjeru mogu uključiti odobravanje, na planovima koji ga sadrže:

- **Pošalji na pregled** umjesto izravnog spremanja, uz odabir recenzenata.
- **Zaslon pregleda** prikazuje list samo za čitanje, promjene od posljednje spremljene verzije, otvorena pitanja, svaku izmjenu stavke s razlogom, autorom i vremenom, ručne stavke i upozorenja. Recenzenti komentiraju po stavci ili općenito.
- Recenzent **odobrava** ili **traži izmjene**. Uz pravilo četiri oka, osoba koja je poslala ne može odobriti vlastiti rad.
- Nakon spremanja verzija je zamrznuta: list, brojevi stavki i Excel ostaju točno kakvi su bili.

Svaka promjena podataka, od odgovora preko izmjene stavke do objavljenog skupa pravila, zapisuje se u revizijski dnevnik samo za dodavanje, s vrijednostima prije i poslije.

## Dijeljenje s naručiteljima

Sljedivost je najvrjednija kada je čitatelj izvan tvrtke. Naručitelj ili investitor rijetko ima alat za modeliranje ili vrijeme da otvori model, ali može pratiti objašnjenje stavke u pregledniku.

boqletove poveznice za dijeljenje javne su, samo za čitanje i opozive. Otvaraju se bez računa i prikazuju isti list, detalj "Kako je izračunano" i 3D prikaz koje vidi tvrtka, prema izboru tvrtke. Tvrtka odlučuje:

- koju verziju poveznica prikazuje: verziju kakva je sada ili uvijek najnoviju spremljenu;
- jesu li uključeni detalj stavke, 3D prikaz, dnevnik izračuna i preuzimanje Excela;
- prikazuju li se izmjene kao izmjene s izmjerenom vrijednošću;
- kada poveznica istječe, a može se opozvati u bilo kojem trenutku.

Pitanja, odluke, razlozi izmjena, povijest i imena članova tima nikada se ne prikazuju na poveznici za dijeljenje. Excel izvoz može nositi list Izračun s istim objašnjenjem, a list dimenzija navodi elemente svake stavke s njihovim dimenzijama, kao što bi radili radni papiri izmjerivača.

## Kontrolna lista za sljediv troškovnik

Bez obzira koji alat koristite, recenzent bi za bilo koju stavku trebao moći odgovoriti potvrdno na svaku od ovih točaka:

1. Mogu li vidjeti formulu riječima, a ne samo broj?
2. Mogu li vidjeti svaki parametar i odakle je došla njegova vrijednost?
3. Mogu li vidjeti elemente iza stavke i odabrati ih u modelu?
4. Zbrajaju li se udjeli elemenata u količinu stavke?
5. Je li jasno je li količina izmjerena, izvedena, ručna ili označena?
6. Ako je netko izmijenio broj, mogu li vidjeti izvornu vrijednost, tko ga je promijenio i zašto?
7. Jesu li pravila izmjere zapisana negdje gdje ih mogu pročitati i imaju li verzije?
8. Je li verzija koju gledam zaključana, tako da se ne može promijeniti nakon što je odobrim?

Ako je bilo koji odgovor ne, broj i dalje može biti točan, ali se ne može brzo obraniti.

## Zaključak

Sljedivost troškovnik pretvara iz proračunske tablice kojoj morate vjerovati u dokument koji možete provjeriti. boqlet je izgrađen tako da svaka stavka nosi svoju formulu, vrijednosti, elemente i odluke te ih zadržava kroz izmjene, revizije i dijeljenje. Kada se projekt promijeni, isto vrijedi za razlike: vidi [usporedbu dviju verzija modela stavku po stavku](/blog/boq-revisions-after-design-change). [Planovi](/pricing) pokazuju što svaki uključuje.
