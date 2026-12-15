---
title: Povjerenje i sigurnost
description: Gdje boqlet čuva vaše podatke, kako ih štiti, tko ih može vidjeti i kako prijaviti sigurnosni problem.
date: 2026-12-15
key: trust
---

*Ovo je prijevod. Mjerodavna je engleska verzija.*

Vaši modeli i troškovnici rad su vaše tvrtke. Ova stranica jednostavnim riječima opisuje kako ih čuvamo. Obvezujuće su obveze u [Uvjetima](/terms), [Ugovoru o obradi podataka](/dpa) i [Obavijesti o privatnosti](/privacy).

## 1. Gdje se nalaze vaši podaci

1. boqlet radi u Europskoj uniji: aplikacija, baza podataka i pohrana datoteka smješteni su kod pružatelja {{hostingProvider}} na lokaciji {{hostingLocation}}.
2. Sigurnosne kopije čuvaju se na lokaciji {{backupLocation}}.
3. Tvrtke koje nam pomažu u radu usluge boqlet navedene su na [stranici podobrađivača](/subprocessors).

## 2. Tko može vidjeti sadržaj vaših projekata

1. **Odlučuje vaša organizacija.** Unutar usluge boqlet osobe vide projekt samo ako na njemu imaju ulogu ili su vlasnici ili administratori organizacije. Svaki se zahtjev na našem poslužitelju provjerava prema organizaciji i ulozi osobe.
2. **Druge organizacije nikada ne mogu.** Svaki je upit prema bazi podataka ograničen na jednu organizaciju, a automatizirani testovi pri svakoj promjeni provjeravaju da jedna organizacija ne može doći do podataka druge.
3. **Mi ga ne pregledavamo.** Naša administratorska konzola prikazuje metapodatke računa, brojke i korištenje, na primjer koliko projekata ili troškovnika organizacija ima i koliko su trajali njezini poslovi. Nikada ne prikazuje modele, nazive datoteka ili projekata, stavke troškovnika, tekstove, odluke ni cijene. Svaki pregled i svaka radnja u konzoli bilježe se, a radnje se pojavljuju i u revizijskom dnevniku vaše organizacije. Vaš sadržaj pregledavamo samo ako to zatražite, na primjer u zahtjevu za podršku, ili ako to zahtijevaju sigurnost ili zakon.
4. **Poveznice za dijeljenje prikazuju samo ono što uključite.** Poveznica za dijeljenje samo je za čitanje, može isteći, može se odmah opozvati i nikada ne prikazuje imena članova, pitanja, odluke ni razloge izmjena. Vlasnik ili administrator može odjednom isključiti sve poveznice za dijeljenje organizacije.
5. **Ne koristimo ga za učenje modela.** Vaš sadržaj ne koristimo za treniranje modela strojnog učenja i ne prodajemo ga.

## 3. Kako ga štitimo

1. **Šifriranje u prijenosu.** Svaka veza koristi TLS, uz HTTP Strict Transport Security.
2. **Šifriranje sigurnosnih kopija.** Sigurnosne kopije koje napuštaju glavni poslužitelj prethodno se šifriraju.
3. **Šifriranje u mirovanju.** Na glavnom poslužitelju podaci u mirovanju zaštićeni su mjerama našeg pružatelja hostinga.
4. **Lozinke** imaju najmanje 15 znakova i pohranjuju se isključivo kao Argon2id sažeci.
5. **Kratkotrajne poveznice za datoteke.** Modeli i izvozi preuzimaju se i učitavaju samo putem potpisanih poveznica koje vrijede za jednu datoteku i nekoliko minuta (jedan sat za učitavanje).
6. **Izolirana obrada.** Učitani modeli obrađuju se u zasebnim radnim procesima sa strogim ograničenjima, koji nemaju vjerodajnice za pohranu i primaju poveznice samo na datoteke vlastitog posla.
7. **Stroga politika Content-Security-Policy** u pregledniku te ograničenja pokušaja prijave, zahtjeva za registraciju i ponovno postavljanje lozinke te prometa poveznica za dijeljenje.

## 4. Prijava i kontrola pristupa

1. **Prijava u dva koraka** pomoću aplikacije za provjeru autentičnosti i kodova za oporavak. Svaka je osoba može uključiti; organizacija je može zahtijevati od svih svojih članova. Naši administratori moraju je koristiti.
2. **Jedinstvena prijava (SSO)** putem vašeg pružatelja identiteta preko OpenID Connecta (uz PKCE), za domene e-pošte nad kojima je vaša organizacija dokazala nadzor. Možete je učiniti obveznom za te domene.
3. **SCIM provizioniranje** usklađuje vaše članove i timove s vašim direktorijem; uklanjanje osobe tamo odmah prekida njezin pristup i sesiju u usluzi boqlet.
4. **Jedna aktivna sesija po osobi.** Prijava na drugom mjestu traži prekid druge sesije. Neaktivne sesije završavaju nakon 12 sati prema zadanim postavkama ili ranije ako to postavi vaša organizacija.
5. **Uloge** u organizaciji i na svakom projektu određuju tko smije uređivati, odobravati, potvrđivati, dijeliti ili administrirati.

## 5. Revizijski dnevnik

Svaka promjena u usluzi boqlet upisuje se u revizijski dnevnik organizacije: tko je što učinio i kada. Bilježe se i prijave, neuspjele prijave, preuzimanja sesije i promjene prijave u dva koraka. Vlasnici i administratori mogu čitati dnevnik; koliko se dugo čuva ovisi o vašem planu.

## 6. Sigurnosne kopije i oporavak

Baza podataka i pohrana datoteka kopiraju se svakih sat vremena. Kopije se čuvaju 14 dana, prenose se s glavnog poslužitelja u šifriranu pohranu, a vraćanje se testira. Naši su ciljevi izgubiti najviše jedan sat podataka i ponovno biti dostupni u roku od četiri sata nakon ozbiljnog kvara.

## 7. Vaši podaci, vaš izlazak

1. **Izvoz u bilo kojem trenutku.** Vlasnici i administratori mogu preuzeti podatke organizacije kao zip datoteku: predloške, projekte, modele s izvornim datotekama, troškovnike s njihovim verzijama, izmjene, odluke i revizijski dnevnik. Izvoz radi i kad je organizacija suspendirana.
2. **Prelazak na niži plan nikada ne briše podatke.** Ako plan završi, vaši projekti ostaju; projekti iznad ograničenja novog plana postaju samo za čitanje.
3. **Brisanje organizacije** briše sve njezine podatke, uključujući datoteke, najkasnije u roku od 30 dana, a sigurnosne kopije istječu u roku od 14 dana nakon toga.
4. **Brisanje vašeg računa** odmah vas anonimizira: vaše ime postaje „Izbrisani korisnik”, a vaša adresa e-pošte uklanja se.

## 8. Ako nešto pođe po zlu

Ako sigurnosni incident utječe na osobne podatke vaše organizacije, bez nepotrebnog odgađanja i u svakom slučaju u roku od 72 sata od saznanja obavijestit ćemo vlasnike vaše organizacije, s onim što znamo i onim što poduzimamo.

## 9. Što ne tvrdimo

Danas ne posjedujemo sigurnosne certifikate kao što su ISO/IEC 27001 ili SOC 2. Ovdje opisujemo što stvarno radimo i ažurirat ćemo ovu stranicu kad se to promijeni. Ako vašoj tvrtki trebaju odgovori na sigurnosni upitnik, pišite na {{securityEmail}}.

## 10. Prijavite ranjivost

Pozdravljamo prijave sigurnosnih istraživača. Pišite na **{{securityEmail}}** s opisom problema, koracima za reprodukciju i mogućim učinkom.

Prilikom testiranja molimo vas da:

- koristite samo vlastite račune i organizacije te nikada ne pristupate tuđim podacima, ne mijenjate ih niti brišete;
- ne provodite napade uskraćivanjem usluge ni testove opterećenja, neželjenu poštu, socijalni inženjering ni fizičke napade;
- stanete i javite nam čim dođete do podataka koji nisu vaši;
- date nam razumno vrijeme da riješimo problem prije bilo kakve objave te s nama dogovorite vrijeme objave.

Potvrdit ćemo primitak vaše prijave, obavještavati vas dok je rješavamo i navesti vas kao autora ako to želite. Ako ova pravila slijedite u dobroj vjeri, nećemo poduzimati pravne mjere protiv vas zbog vašeg istraživanja. Trenutačno ne provodimo plaćeni program nagrađivanja za pronalazak ranjivosti.

## 11. S kim ugovarate

boqlet pruža {{companyName}}, {{companyAddress}}. Podaci o društvu nalaze se u [pravnoj napomeni](/imprint).

- Sigurnost: {{securityEmail}}
- Privatnost: {{privacyEmail}}
- Sve ostalo: {{contactEmail}}
