---
title: Podobrađivači
description: Pružatelji usluga koji obrađuju osobne podatke za boqlet, što svaki od njih radi, koje podatke vidi i gdje.
date: 2026-12-15
key: subprocessors
---

*Ovo je prijevod. Mjerodavna je engleska verzija.*

## 1. Što je ova stranica

1. Podobrađivač je pružatelj usluga koji u naše ime obrađuje osobne podatke kako bismo mogli upravljati uslugom boqlet. Ova stranica ih navodi, kako je opisano u našem [Ugovoru o obradi podataka](/dpa) (ovo je njegov Prilog 3.) i u [Obavijesti o privatnosti](/privacy).
2. Svaki je podobrađivač vezan pisanim ugovorom s obvezama zaštite podataka koje su barem jednako stroge kao naše, a mi za njega ostajemo odgovorni.
3. Usluge označene kao **ako je uključeno** koristimo samo dok smo ih uključili. Kad se neka ne koristi, ne prima nikakve podatke.

## 2. Podobrađivači

| Usluga | Pružatelj i lokacija | Svrha | Osobni podaci | Kada |
|---|---|---|---|---|
| Hosting | {{hostingProvider}}, {{hostingLocation}} | Pokreće aplikaciju, bazu podataka i pohranu datoteka | Svi podaci u usluzi boqlet: podaci o računu i organizaciji, Sadržaj korisnika (modeli, troškovnici i njihov sadržaj), zapisnici | Uvijek |
| Sigurnosne kopije | {{backupLocation}} | Čuva šifrirane kopije baze podataka i pohrane datoteka radi oporavka | Isto kao kod hostinga, šifrirano | Uvijek |
| Dostava e-pošte | {{emailProvider}} | Šalje servisne poruke: pozivnice, poveznice za prijavu i ponovno postavljanje, obavijesti | Ime i adresa e-pošte primatelja, tekst poruke (koji može navesti projekt ili troškovnik) | Uvijek |
| Provjera čovjeka | Cloudflare, Inc. (Cloudflare Turnstile), SAD, globalna mreža; ili Friendly Captcha GmbH, Njemačka (EU) | Razlikuje ljude od botova na obrascima za registraciju i kontakt | IP adresa, signali preglednika i uređaja | Ako je uključeno |
| Web-analitika | Usluga analitike kompatibilna s Plausibleom, koja radi na našem hostingu ili je pruža Plausible Insights OÜ, Estonija (EU) | Zbirno broji posjete web-mjestu, bez kolačića | Pregledane stranice, referent, vrsta preglednika, država; IP adresa koristi se samo za brojanje jedinstvenih posjeta i ne pohranjuje se | Ako je uključeno |
| Praćenje pogrešaka | Functional Software, Inc. (Sentry), SAD, s podacima pohranjenima u njegovoj regiji EU | Prijavljuje pogreške u aplikaciji kako bismo ih mogli popraviti | Tehnički podaci o pogrešci, adresa stranice, preglednik i operacijski sustav, korisnički ID, IP adresa | Ako je uključeno |

## 3. Nisu podobrađivači, navedeno radi transparentnosti

| Usluga | Pružatelj i lokacija | Uloga | Podaci |
|---|---|---|---|
| Plaćanja | Paddle.com Market Limited, Ujedinjena Kraljevina | Prodavatelj (merchant of record) i preprodavač za planove i propusnice u samoposluzi. Paddle je **neovisni voditelj obrade** podataka o plaćanju koje prikuplja, prema vlastitoj [obavijesti o privatnosti](https://www.paddle.com/legal/privacy) | Ime, adresa e-pošte, adresa za naplatu, podaci o plaćanju, PDV broj, povijest kupnji |
| Pretraživanje rječnika buildingSMART Data Dictionary | buildingSMART International, javna usluga bSDD | Neobvezna značajka koju može uključiti vlasnik ili administrator organizacije. Koristi se prema uputi korisnika | Samo nazivi elemenata iz modela; nikakvi podaci o osobama |

## 4. Prijenosi izvan EU-a

Ako pružatelj naveden gore obrađuje osobne podatke izvan Europskoga gospodarskog prostora ili Ujedinjene Kraljevine, prijenos je pokriven odlukom o primjerenosti ili standardnim ugovornim klauzulama Europske komisije (uz Dodatak za UK kad je riječ o podacima iz UK-a). Pojedinosti su u odjeljku 12. [Ugovora o obradi podataka](/dpa).

## 5. Kako najavljujemo promjene

1. Prije nego što novi ili zamjenski podobrađivač počne obrađivati osobne podatke korisnika, ažuriramo ovu stranicu i vlasnike svih organizacija korisnika obavijestimo e-poštom ili u aplikaciji najmanje **30 dana** unaprijed. U hitnim slučajevima obavijest može biti kraća, a mi objašnjavamo zašto.
2. Korisnik može uložiti prigovor iz opravdanih razloga zaštite podataka u roku obavijesti, pisanjem na {{privacyEmail}}, kako je određeno u odjeljku 6. [Ugovora o obradi podataka](/dpa).
3. Datum na vrhu ove stranice pokazuje kada je zadnji put promijenjena.
