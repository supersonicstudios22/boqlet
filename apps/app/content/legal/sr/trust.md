---
title: Poverenje i bezbednost
description: Gde boqlet čuva vaše podatke, kako su zaštićeni, ko ih može videti i kako da prijavite bezbednosni problem.
date: 2026-12-15
key: trust
---

*Ovo je prevod. Merodavna je verzija na engleskom jeziku.*

Vaši modeli i predmeri su rad vaše firme. Ova stranica jednostavnim rečima kaže kako ih čuvamo. Obavezujuće obaveze nalaze se u [Uslovima](/terms), [Ugovoru o obradi podataka](/dpa) i [Obaveštenju o privatnosti](/privacy).

## 1. Gde se nalaze vaši podaci

1. boqlet radi u Evropskoj uniji: aplikacija, baza podataka i skladište fajlova hostuju se kod provajdera {{hostingProvider}} u lokaciji {{hostingLocation}}.
2. Rezervne kopije se čuvaju u lokaciji {{backupLocation}}.
3. Kompanije koje nam pomažu da vodimo boqlet navedene su na [stranici o podobrađivačima](/subprocessors).

## 2. Ko može videti sadržaj vaših projekata

1. **Odlučuje vaša organizacija.** Unutar servisa boqlet lica vide projekat samo ako imaju ulogu na njemu ili su vlasnici ili administratori organizacije. Svaki zahtev se na našem serveru proverava u odnosu na organizaciju i ulogu lica.
2. **Druge organizacije nikada.** Svaki upit prema bazi podataka vezan je za jednu organizaciju, a automatizovani testovi pri svakoj izmeni proveravaju da jedna organizacija ne može da dopre do podataka druge.
3. **Mi ga ne gledamo.** Naša administratorska konzola prikazuje metapodatke naloga, brojeve i korišćenje, na primer koliko projekata ili predmera organizacija ima i koliko su trajali njeni poslovi. Nikada ne prikazuje modele, nazive fajlova ili projekata, stavke predmera, tekstove, odluke ni cene. Svaki pregled i radnja u konzoli se beleže, a radnje se pojavljuju i u evidenciji revizije vaše organizacije. Vaš sadržaj gledamo samo ako nas to zamolite, na primer u zahtevu za podršku, ili ako to zahtevaju bezbednost ili zakon.
4. **Linkovi za deljenje prikazuju samo ono što uključite.** Link za deljenje je samo za čitanje, može da istekne, može odmah da se opozove i nikada ne prikazuje imena članova, pitanja, odluke ni razloge izmena. Vlasnik ili administrator može odjednom da isključi sve linkove za deljenje organizacije.
5. **Ne treniramo na njemu.** Ne koristimo vaš sadržaj za treniranje modela mašinskog učenja i ne prodajemo ga.

## 3. Kako ga štitimo

1. **Šifrovanje u prenosu.** Svaka veza koristi TLS, uz HTTP Strict Transport Security.
2. **Šifrovanje rezervnih kopija.** Rezervne kopije koje napuštaju glavni server se prvo šifruju.
3. **Šifrovanje u mirovanju.** Na glavnom serveru podaci u mirovanju zaštićeni su merama našeg provajdera hostinga.
4. **Lozinke** imaju najmanje 15 znakova i čuvaju se samo kao Argon2id heševi.
5. **Kratkotrajni linkovi za fajlove.** Modeli i izvozi se preuzimaju i otpremaju samo preko potpisanih linkova koji važe za jedan fajl i nekoliko minuta (jedan sat za otpremanje).
6. **Izolovana obrada.** Otpremljeni modeli se obrađuju u odvojenim radnicima sa strogim ograničenjima, koji ne poseduju pristupne podatke za skladište i dobijaju linkove samo do fajlova sopstvenog posla.
7. **Stroga Content-Security-Policy** u pregledaču i ograničenja pokušaja prijave, zahteva za registraciju i resetovanje lozinke, kao i saobraćaja na linkovima za deljenje.

## 4. Prijava i kontrola pristupa

1. **Dvostepena prijava** pomoću aplikacije za autentifikaciju i kodova za oporavak. Svako lice može da je uključi; organizacija može da je zahteva od svih svojih članova. Naši administratori moraju da je koriste.
2. **Jedinstvena prijava** preko vašeg provajdera identiteta putem OpenID Connect (sa PKCE), za imejl domene za koje je vaša organizacija dokazala da ih kontroliše. Možete je učiniti obaveznom za te domene.
3. **SCIM provizionisanje** održava vaše članove i timove usklađenim sa vašim direktorijumom; uklanjanje nekoga tamo odmah okončava njegov pristup i sesiju u servisu boqlet.
4. **Jedna aktivna sesija po licu.** Prijava na drugom mestu traži da se druga sesija prekine. Neaktivne sesije se završavaju posle 12 sati podrazumevano, ili ranije ako to podesi vaša organizacija.
5. **Uloge** na organizaciji i na svakom projektu određuju ko sme da uređuje, odobrava, potvrđuje, deli ili administrira.

## 5. Evidencija revizije

Svaka izmena u servisu boqlet upisuje stavku u evidenciju revizije organizacije: ko je šta uradio i kada. Beleže se i prijave, neuspele prijave, preuzimanja sesije i izmene dvostepene prijave. Vlasnici i administratori mogu da čitaju evidenciju; koliko dugo se čuva zavisi od vašeg paketa.

## 6. Rezervne kopije i oporavak

Baza podataka i skladište fajlova se kopiraju svakog sata. Rezervne kopije se čuvaju 14 dana, kopiraju se van glavnog servera u šifrovano skladište, a vraćanje se testira. Naši ciljevi su da izgubimo najviše jedan sat podataka i da se oporavimo u roku od četiri sata nakon ozbiljnog otkaza.

## 7. Vaši podaci, vaš izlaz

1. **Izvoz u svakom trenutku.** Vlasnici i administratori mogu da preuzmu podatke organizacije kao zip: unapred podešene skupove, projekte, modele sa originalnim fajlovima, predmere sa verzijama, izmene, odluke i evidenciju revizije. Izvoz radi čak i ako je organizacija obustavljena.
2. **Prelazak na niži paket nikada ne briše podatke.** Ako paket istekne, vaši projekti ostaju; projekti iznad ograničenja novog paketa postaju samo za čitanje.
3. **Brisanje organizacije** briše sve njene podatke, uključujući fajlove, najkasnije u roku od 30 dana, a rezervne kopije ističu u roku od 14 dana nakon toga.
4. **Brisanje naloga** vas odmah anonimizuje: vaše ime postaje „Obrisan korisnik", a imejl adresa se uklanja.

## 8. Ako nešto krene naopako

Ako bezbednosni incident pogodi podatke o ličnosti vaše organizacije, obavestićemo vlasnike vaše organizacije bez nepotrebnog odlaganja, a u svakom slučaju u roku od 72 sata od saznanja, sa onim što znamo i onim što preduzimamo.

## 9. Šta ne tvrdimo

Danas ne posedujemo bezbednosne sertifikate kao što su ISO/IEC 27001 ili SOC 2. Ovde opisujemo ono što zaista radimo i ažuriraćemo ovu stranicu kada se to promeni. Ako vašoj firmi trebaju odgovori na bezbednosni upitnik, pišite na {{securityEmail}}.

## 10. Prijavite ranjivost

Pozdravljamo prijave istraživača bezbednosti. Pišite na **{{securityEmail}}** sa opisom problema, koracima za reprodukciju i mogućim uticajem.

Kada testirate, molimo vas da:

- koristite samo sopstvene naloge i organizacije i da nikada ne pristupate tuđim podacima, ne menjate ih niti brišete;
- ne pokrećete napade uskraćivanja usluge ni testove opterećenja, spam, socijalni inženjering ili fizičke napade;
- stanete i obavestite nas čim dođete do podataka koji nisu vaši;
- date nam razumno vreme da otklonimo problem pre nego što bilo šta objavite i da sa nama dogovorite termin.

Potvrdićemo prijem vaše prijave, obaveštavati vas dok otklanjamo problem i, ako želite, navesti vas kao autora. Ako ova pravila poštujete u dobroj veri, nećemo preduzimati pravne korake protiv vas zbog vašeg istraživanja. Trenutno ne vodimo plaćeni program nagrada za pronalaženje grešaka.

## 11. Sa kim zaključujete ugovor

boqlet pruža {{companyName}}, {{companyAddress}}. Podaci o društvu nalaze se u [pravnom obaveštenju](/imprint).

- Bezbednost: {{securityEmail}}
- Privatnost: {{privacyEmail}}
- Sve ostalo: {{contactEmail}}
