---
title: Podobrađivači
description: Pružaoci usluga koji obrađuju podatke o ličnosti za boqlet, šta svaki radi, koje podatke vidi i gde se nalazi.
date: 2026-12-15
key: subprocessors
---

*Ovo je prevod. Merodavna je verzija na engleskom jeziku.*

## 1. Šta je ova stranica

1. Podobrađivač je pružalac usluga koji u naše ime obrađuje podatke o ličnosti da bismo mogli da vodimo boqlet. Ova stranica ih navodi, kako je opisano u našem [Ugovoru o obradi podataka](/dpa) (ovo je njegov Aneks 3) i našem [Obaveštenju o privatnosti](/privacy).
2. Svaki podobrađivač vezan je pisanim ugovorom sa obavezama zaštite podataka koje su bar jednako zaštitne kao naše, a mi i dalje odgovaramo za njega.
3. Servisi označeni sa **ako je uključeno** koriste se samo dok smo ih uključili. Kada se neki ne koristi, ne prima nikakve podatke.

## 2. Podobrađivači

| Servis | Pružalac i lokacija | Svrha | Podaci o ličnosti | Kada |
|---|---|---|---|---|
| Hosting | {{hostingProvider}}, {{hostingLocation}} | Pokreće aplikaciju, bazu podataka i skladište fajlova | Svi podaci u servisu boqlet: podaci o nalogu i organizaciji, Sadržaj Korisnika (modeli, predmeri i njihov sadržaj), logovi | Uvek |
| Rezervne kopije | {{backupLocation}} | Čuva šifrovane kopije baze podataka i skladišta fajlova radi oporavka | Isto kao hosting, šifrovano | Uvek |
| Isporuka imejlova | {{emailProvider}} | Šalje servisne imejlove: pozivnice, linkove za prijavu i resetovanje, obaveštenja | Ime i imejl adresa primaoca, tekst imejla (u kome može biti naveden projekat ili predmer) | Uvek |
| Provera da li ste čovek | Cloudflare, Inc. (Cloudflare Turnstile), SAD, globalna mreža; ili Friendly Captcha GmbH, Nemačka (EU) | Razlikuje ljude od botova na formama za registraciju i kontakt | IP adresa, signali pregledača i uređaja | Ako je uključeno |
| Veb analitika | Analitički servis kompatibilan sa Plausible-om, na našem sopstvenom hostingu ili kod Plausible Insights OÜ, Estonija (EU) | Broji posete veb sajtu u zbirnom obliku, bez kolačića | Pregledane stranice, referer, tip pregledača, zemlja; IP adresa se koristi samo za brojanje jedinstvenih poseta i ne čuva se | Ako je uključeno |
| Praćenje grešaka | Functional Software, Inc. (Sentry), SAD, sa podacima smeštenim u njegovom EU regionu | Prijavljuje greške u aplikaciji da bismo ih mogli otkloniti | Tehnički detalji greške, adresa stranice, pregledač i operativni sistem, korisnički id, IP adresa | Ako je uključeno |

## 3. Nisu podobrađivači, navedeni radi transparentnosti

| Servis | Pružalac i lokacija | Uloga | Podaci |
|---|---|---|---|
| Plaćanja | Paddle.com Market Limited, Ujedinjeno Kraljevstvo | Merchant of record i preprodavac samostalnih paketa i propusnica. Paddle je **samostalni rukovalac** podacima o plaćanju koje prikuplja, prema sopstvenom [obaveštenju o privatnosti](https://www.paddle.com/legal/privacy) | Ime, imejl adresa, adresa za naplatu, podaci o plaćanju, PDV broj, istorija kupovina |
| Pretraga buildingSMART Data Dictionary | buildingSMART International, javni bSDD servis | Opciona funkcija koju vlasnik ili administrator organizacije može da uključi. Koristi se po uputstvu korisnika | Samo nazivi elemenata iz modela; nikakvi podaci o ljudima |

## 4. Prenosi van EU

Gde pružalac naveden iznad obrađuje podatke o ličnosti van Evropskog ekonomskog prostora ili Ujedinjenog Kraljevstva, prenos je obuhvaćen odlukom o adekvatnosti ili standardnim ugovornim klauzulama Evropske komisije (sa britanskim dodatkom gde se radi o podacima iz UK). Detalji su u odeljku 12 [Ugovora o obradi podataka](/dpa).

## 5. Kako najavljujemo izmene

1. Pre nego što novi ili zamenski podobrađivač počne da obrađuje podatke o ličnosti korisnika, ažuriramo ovu stranicu i obaveštavamo vlasnike svake organizacije korisnika imejlom ili u aplikaciji, najmanje **30 dana** unapred. U hitnom slučaju obaveštenje može biti kraće, a mi objašnjavamo zašto.
2. Korisnik može uložiti prigovor iz razumnih razloga zaštite podataka u roku obaveštenja, pisanjem na {{privacyEmail}}, kako je utvrđeno u odeljku 6 [Ugovora o obradi podataka](/dpa).
3. Datum na vrhu ove stranice pokazuje kada je poslednji put izmenjena.
