---
title: Bruto i neto površina zida iz IFC-a - kako otvori mijenjaju broj
description: Što znače GrossSideArea i NetSideArea, kako IFC povezuje otvore sa zidovima, zašto se izvoznici razlikuju i primjer s različitim pravilima odbitka otvora.
date: 2026-12-15
key: gross-vs-net-wall-area-ifc
tags: [ifc, quantities, walls, openings]
---

Pitajte troje ljudi za površinu istog zida i možete dobiti tri odgovora, svi opravdani. Jedan je izmjerio bruto površinu i zanemario prozore. Drugi je odbio svaki otvor. Treći samo velike. Dodajte drugu stranu zida koja je duža od prve i razlika raste.

IFC datoteka to ne rješava umjesto vas. Nosi geometriju, otvore i, ako ih je izvoznik upisao, nekoliko unaprijed izračunatih površina. Koji od tih brojeva pripada u vaš troškovnik ovisi o pravilima izmjere vašeg ureda ili naručitelja. Ovaj članak objašnjava što IFC zapravo daje, odakle dolaze razlike i kako sami provjeriti površinu zida.

## Što daju IFC osnovne količine

Kad su osnovne količine izvezene, IFC4 zid nosi `IfcElementQuantity` naziva `Qto_WallBaseQuantities`. U IFC2x3 datotekama iste vrijednosti obično stoje u skupu naziva jednostavno `BaseQuantities`. Količine definirane za zidove su:

| Količina | Značenje (parafrazirano iz IFC definicija) |
|---|---|
| `Length` | Nazivna duljina zida uzduž njegove trase |
| `Width` | Nazivna debljina |
| `Height` | Nazivna visina |
| `GrossFootprintArea` | Površina u tlocrtu, bez otvora i drugih izmjena |
| `NetFootprintArea` | Površina u tlocrtu, uz uzimanje izmjena u obzir |
| `GrossSideArea` | Površina u pogledu srednje ravnine zida, bez otvora |
| `NetSideArea` | Površina u pogledu srednje ravnine, uz odbijene otvore i druge izmjene |
| `GrossVolume` / `NetVolume` | Volumen bez otvora i izmjena, odnosno s njima |
| `GrossWeight` / `NetWeight` | Težina, tamo gdje izvoznik zna gustoću |

Dvije se točke lako previde. Prvo, bočne površine definirane su na **srednjoj ravnini** zida, a ne na nekoj od strana. Drugo, IFC dokumentacija osnovne količine tretira kao neutralne prema metodi mjerenja: sirovina su za izmjeru, a ne odgovor na bilo koji konkretan skup pravila izmjere.

Za ostale skupove količina i koliko im vjerovati, vidi [IFC osnovne količine objašnjeno](/blog/ifc-base-quantities-explained).

## Kako su otvori povezani sa zidovima

Razlika između bruto i neto su otvori, a IFC ih modelira izričito:

- **`IfcOpeningElement`** je praznina: solidan oblik koji se oduzima od domaćina.
- **`IfcRelVoidsElement`** povezuje zid domaćina (ili ploču) s otvorom koji ga probija. Od zida do njegovih otvora dolazite preko veza `HasOpenings`.
- **`IfcRelFillsElement`** povezuje otvor s vratima ili prozorom koji ga ispunjavaju. Od otvora do ispune dolazite preko `HasFillings`.

Prozor u zidu dakle su tri objekta: zid, otvor koji ga probija i prozor koji otvor ispunjava. Otvor bez ispune je prazna rupa, primjerice prolaz instalacija ili prolaz. U IFC4 otvor se može označiti i kao **udubljenje** (recess; unaprijed definirani tip `RECESS`), niša koja ne ide skroz kroz; IFC2x3 izvozi ga ponekad označavaju tipom objekta.

Ta struktura omogućuje odbitak po pravilima. Izmjera može popisati svaki otvor u zidu, pogledati njegovu veličinu i ispunu te za svaki otvor odlučiti hoće li se odbiti.

## Zašto se izvoznici ne slažu

Isti zid može stići s različitim vrijednostima `NetSideArea` iz različitih alata, ili iz istog alata s različitim postavkama. Uobičajeni razlozi:

- **Koja ravnina.** IFC definicija kaže srednja ravnina, ali na uglu je vanjska strana duža od unutarnje. Izvoznik koji mjeri jednu stranu ili referentnu liniju zida daje drukčiji broj.
- **Spojevi.** Gdje se dva zida sastaju, samo jedan može posjedovati ugao. Ide li duljina zida do osi susjednog zida, do njegove plohe ili kroz ugao, ovisi o tome kako je alat za izradu modela riješio spoj.
- **Koji se otvori računaju.** Prolazni otvori, udubljenja, otvori koji režu rub zida i praznine nastale geometrijskim operacijama, a ne objektima otvora, različito se tretiraju od alata do alata.
- **Visina.** Zidovi vezani uz kosi krov ili koji staju ispod grede nemaju jednu visinu, pa `Height` x `Length` više nije jednako bruto površini.
- **Pojednostavljena geometrija.** U pogledima koji pišu gotove, triangulirane oblike otvori su već izrezani. Ako izvoznik ne piše i objekte otvora i njihove odnose, bruto površina se iz datoteke više ne može vratiti.
- **Obične greške.** Nedostajuća vrijednost, zastarjela vrijednost ili greška u jedinici zbog koje je površina tisuću puta prevelika. Po elementu su rijetke, a po projektu dovoljno česte da ih se isplati provjeriti.

Ništa od toga ne čini izvezene brojeve beskorisnima. Znači da su oni dokaz koji treba usporediti s geometrijom, a ne činjenica koju treba prepisati u troškovnik.

## Odabiri koje biraju uredi

Pravila izmjere razlikuju se po državi, naručitelju i uredu, a nisu u IFC datoteci. Kad je riječ o otvorima u zidovima, izbori koji se stalno javljaju su:

- **Odbiti svaki otvor**, tako da količina odgovara materijalu koji se doista ugrađuje.
- **Ne odbijati ništa**, za stavke kod kojih rad oko otvora košta koliko i ušteđena površina.
- **Odbiti samo otvore iznad praga veličine**, u cijelosti. Mali otvori se zanemaruju jer njihova izvedba košta otprilike koliko i materijal koji štede.
- **Odbiti samo dio svakog otvora iznad praga**, inačica prethodnog.
- **Odbiti sve otvore ako zajedno prelaze prag** u tom zidu.
- **Mjeriti svaku stranu zasebno** za obloge poput unutarnje i vanjske žbuke i boje, a za sam zid os ili srednju vrijednost obiju strana.
- **Dodati špalete** (bočne strane otvora) oblogama, u dubini zida ili njezinu dijelu.

Pragovi u primjeru niže samo su ilustracije. Koristite ono što kažu vaša pravila ili pravila vašeg naručitelja i zapišite pravilo uz količinu.

## Primjer izračuna

Uzmimo jedan vanjski zid:

- Duljina u osi 8,00 m, visina 3,00 m, debljina 0,25 m.
- Na oba kraja sastaje se s okomitim zidom, skrećući na istu stranu, pa je vanjska strana duga 8,25 m, a unutarnja 7,75 m.
- Otvori: jedna vrata 1,00 x 2,10 m (2,10 m²), dva prozora 1,20 x 1,50 m (po 1,80 m²), jedan prazan otvor za kanal 0,30 x 0,30 m (0,09 m²). Ukupno 5,79 m².

Bruto bočna površina na srednjoj ravnini je 8,00 x 3,00 = **24,00 m²**. Strane imaju 24,75 m² izvana i 23,25 m² iznutra; njihova je sredina opet 24,00 m².

Sada primijenimo različita pravila otvora na površinu srednje ravnine:

| Pravilo (ilustrativno) | Odbijeno | Površina zida |
|---|---|---|
| Ne odbijati ništa | 0,00 m² | 24,00 m² |
| Odbiti svaki otvor | 5,79 m² | 18,21 m² |
| Odbiti otvore veće od 0,5 m², u cijelosti | 5,70 m² | 18,30 m² |
| Odbiti samo dio svakog otvora iznad 0,5 m² | 4,20 m² | 19,80 m² |
| Odbiti otvore veće od 2,0 m², u cijelosti | 2,10 m² | 21,90 m² |

Redak s dijelom iznad praga računa se ovako: vrata doprinose 2,10 − 0,50 = 1,60 m², svaki prozor 1,80 − 0,50 = 1,30 m², a kanal ništa, dakle 1,60 + 2,60 = 4,20 m².

Obloge istog zida, mjerene po strani uz odbitak svakog otvora:

| Strana | Bruto | Otvori | Neto |
|---|---|---|---|
| Vanjska strana (vanjska žbuka) | 24,75 m² | 5,79 m² | 18,96 m² |
| Unutarnja strana (žbuka) | 23,25 m² | 5,79 m² | 17,46 m² |

A volumen: 24,00 x 0,25 = 6,00 m³ bruto, 18,21 x 0,25 ≈ 4,55 m³ neto, prije nego što se uzme u obzir koji zid posjeduje uglove.

Od jednog zida "površina" se kreće od 17,46 do 24,75 m², ovisno o strani i pravilu. `NetSideArea` iz izvoznika bit će jedan od tih brojeva ili nešto blizu njemu. Vaš troškovnik treba onaj koji odgovara vašim pravilima.

## Kako provjeriti površinu zida u modelu

Kad broj izgleda pogrešno, provjerite ga prema modelu umjesto da vjerujete bilo kojoj strani:

1. **Pročitajte skup količina.** Većina IFC preglednika prikazuje skupove svojstava i količina za odabrani element. Zabilježite `Length`, `Height`, `Width`, `GrossSideArea`, `NetSideArea` i `NetVolume`.
2. **Provjerite bruto prema duljini i visini.** Za pravokutni zid `Length` x `Height` trebao bi biti blizu `GrossSideArea`. Velika razlika upućuje na kosi vrh, spoj ili drugu ravninu.
3. **Popišite otvore.** Slijedite otvore zida i njihove ispune. Zbrojite veličine otvora. Imajte na umu da su širina i visina vrata često njihova nazivna veličina, a ne veličina otvora koji ispunjavaju, pa gdje možete koristite dimenzije samog otvora.
4. **Provjerite neto prema bruto.** `GrossSideArea` minus otvori trebao bi odgovarati `NetSideArea`. Ako ne odgovara, potražite udubljenja, praznine bez objekata otvora ili otvore koji režu rub zida.
5. **Usporedite s volumenom.** `NetVolume` / `Width` trebao bi biti blizu `NetSideArea` za ravan zid stalne debljine.

Za mnogo zidova odjednom isto radi kratka skripta. S open-source bibliotekom IfcOpenShell za Python:

```python
import ifcopenshell
import ifcopenshell.util.element as element

model = ifcopenshell.open("model.ifc")
for wall in model.by_type("IfcWall"):
    qtos = element.get_psets(wall, qtos_only=True)
    q = qtos.get("Qto_WallBaseQuantities") or qtos.get("BaseQuantities") or {}
    openings = [rel.RelatedOpeningElement for rel in wall.HasOpenings]
    print(wall.GlobalId, wall.Name, q.get("GrossSideArea"), q.get("NetSideArea"), len(openings))
```

Poredajte ispis prema razlici između bruto i neto i prvo pogledajte krajnosti.

## Kamo to vodi

boqlet mjeri površinu ravnog zida s njegovih dviju strana s izrezanim otvorima, unakrsno je provjerava prema volumenu i debljini te drži svaki otvor povezan sa svojim zidom, pa je pravilo odbitka postavka koju bira vaš ured, a ne ono što je odlučio izvoznik. Svaka stavka troškovnika prikazuje svoju formulu, upotrijebljene vrijednosti i zidove iza nje. Ako je to izmjera koju želite, pogledajte [planove](/pricing).
