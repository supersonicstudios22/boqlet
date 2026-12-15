---
title: Bruto i neto površina zida iz IFC-a - kako otvori menjaju broj
description: Šta znače GrossSideArea i NetSideArea, kako IFC povezuje otvore sa zidovima, zašto se izvoznici razilaze i primer odbijanja otvora po različitim pravilima.
date: 2026-12-15
key: gross-vs-net-wall-area-ifc
tags: [ifc, quantities, walls, openings]
---

Pitajte troje ljudi za površinu istog zida i možete dobiti tri odgovora, svi odbranjivi. Jedan je izmerio bruto površinu i zanemario prozore. Drugi je odbio svaki otvor. Treći je odbio samo velike. Dodajte drugu stranu koja je duža od prve i razlika raste.

IFC fajl to ne rešava umesto vas. On nosi geometriju, otvore i, ako ih je izvoznik upisao, nekoliko unapred izračunatih površina. Koji od tih brojeva pripada vašem predmeru zavisi od pravila merenja vaše firme ili vašeg naručioca. Ovaj tekst objašnjava šta IFC zaista daje, odakle potiču razlike i kako sami da proverite površinu zida.

## Šta IFC osnovne količine daju

Kada su osnovne količine izvezene, IFC4 zid nosi `IfcElementQuantity` pod nazivom `Qto_WallBaseQuantities`. U IFC2x3 fajlovima iste vrednosti obično stoje u skupu koji se jednostavno zove `BaseQuantities`. Količine definisane za zidove su:

| Količina | Značenje (parafrazirano iz IFC definicija) |
|---|---|
| `Length` | Nominalna dužina zida duž njegove putanje |
| `Width` | Nominalna debljina |
| `Height` | Nominalna visina |
| `GrossFootprintArea` | Površina u osnovi, bez obzira na otvore i druge izmene |
| `NetFootprintArea` | Površina u osnovi, uzimajući izmene u obzir |
| `GrossSideArea` | Površina u izgledu srednje ravni zida, bez obzira na otvore |
| `NetSideArea` | Površina u izgledu srednje ravni, sa odbijenim otvorima i drugim izmenama |
| `GrossVolume` / `NetVolume` | Zapremina bez otvora i sa otvorima i izmenama |
| `GrossWeight` / `NetWeight` | Težina, gde izvoznik zna gustinu |

Dve tačke se lako previde. Prvo, bočne površine su definisane na **srednjoj ravni** zida, a ne na nekom od lica. Drugo, IFC dokumentacija tretira osnovne količine kao neutralne prema metodi merenja: one su sirovina za obračun, a ne odgovor na bilo koji konkretan skup pravila merenja.

Druge skupove količina i koliko im verovati pogledajte u tekstu [Osnovne IFC količine objašnjene](/blog/ifc-base-quantities-explained).

## Kako su otvori povezani sa zidovima

Razlika između bruto i neto su otvori, a IFC ih modeluje eksplicitno:

- **`IfcOpeningElement`** je šupljina: solidan oblik koji se oduzima od domaćina.
- **`IfcRelVoidsElement`** povezuje zid domaćin (ili ploču) sa otvorom koji ga preseca. Od zida do njegovih otvora dolazite preko veza `HasOpenings`.
- **`IfcRelFillsElement`** povezuje otvor sa vratima ili prozorom koji ga ispunjavaju. Od otvora do ispune dolazite preko `HasFillings`.

Prozor u zidu su dakle tri objekta: zid, otvor koji ga probija i prozor koji ispunjava otvor. Otvor bez ispune je prazna rupa, kao što je prolaz za kanal ili prolaz kroz zid. U IFC4 otvor može biti označen i kao **udubljenje** (predefinisani tip `RECESS`), niša koja ne prolazi do kraja; IFC2x3 izvozi ga ponekad označavaju tipom objekta.

Upravo ta struktura omogućava odbijanje po pravilima. Obračun može da izlista svaki otvor u zidu, pogleda njegovu veličinu i ispunu i odluči za svaki otvor posebno da li ga odbija.

## Zašto se izvoznici razilaze

Isti zid može stići sa različitim vrednostima `NetSideArea` iz različitih alata, ili iz istog alata sa različitim podešavanjima. Uobičajeni razlozi:

- **Koja ravan.** IFC definicija kaže srednja ravan, ali je na uglu spoljno lice duže od unutrašnjeg. Izvoznik koji meri jedno lice ili referentnu liniju zida daje drugačiji broj.
- **Spojevi.** Gde se dva zida sastaju, samo jedan može posedovati ugao. Da li dužina zida ide do ose zida koji ga preseca, do njegovog lica ili kroz ugao, zavisi od toga kako je alat za izradu modela razrešio spoj.
- **Koji se otvori računaju.** Otvori koji prolaze kroz zid, udubljenja, otvori koji seku ivicu zida i šupljine nastale geometrijskim operacijama umesto objektima otvora tretiraju se različito od alata do alata.
- **Visina.** Zidovi vezani za kos krov ili oni koji se završavaju ispod grede nemaju jedinstvenu visinu, pa `Height` x `Length` više ne daje bruto površinu.
- **Pojednostavljena geometrija.** U pogledima koji pišu gotove, trougaone oblike, otvori su već isečeni. Ako izvoznik ne upiše i objekte otvora i njihove veze, bruto površina se iz fajla više ne može povratiti.
- **Obične greške.** Nedostajuća vrednost, zastarela vrednost ili greška u jedinici zbog koje je površina hiljadu puta prevelika. Retke su po elementu, a dovoljno česte po projektu da ih vredi proveriti.

Ništa od toga ne čini izvezene brojeve beskorisnim. Znači da su oni dokaz koji treba porediti sa geometrijom, a ne činjenice koje se prepisuju u predmer.

## Izbori koje firme prave

Pravila merenja se razlikuju po državi, naručiocu i firmi, i nisu u IFC fajlu. Kada je reč o otvorima u zidovima, izbori koji se stalno ponavljaju su:

- **Odbiti svaki otvor**, tako da količina odgovara materijalu koji se zaista ugrađuje.
- **Ne odbijati ništa**, za stavke gde rad oko otvora košta koliko i ušteđena površina.
- **Odbiti samo otvore iznad praga veličine**, u celosti. Mali otvori se zanemaruju jer njihovo formiranje košta otprilike koliko materijal koji štede.
- **Odbiti samo deo svakog otvora iznad praga**, varijanta prethodnog.
- **Odbiti sve otvore ako zajedno prelaze prag** u tom zidu.
- **Meriti svako lice posebno** za obrade kao što su malter, fasadni malter i bojenje, a osu ili srednju vrednost oba lica za sam zid.
- **Dodati špalete** (strane otvora) obradama, u dubini zida ili njenom delu.

Pragovi u primeru niže su ilustrativni. Koristite ono što kažu vaša pravila ili pravila vašeg naručioca i zapišite pravilo pored količine.

## Primer

Uzmimo jedan spoljni zid:

- Dužina u osi 8,00 m, visina 3,00 m, debljina 0,25 m.
- Na oba kraja sastaje se sa upravnim zidom koji skreće u istu stranu, pa je spoljno lice dugo 8,25 m, a unutrašnje 7,75 m.
- Otvori: jedna vrata 1,00 x 2,10 m (2,10 m²), dva prozora 1,20 x 1,50 m (po 1,80 m²), jedan nepopunjen otvor za kanal 0,30 x 0,30 m (0,09 m²). Ukupno 5,79 m².

Bruto bočna površina na srednjoj ravni je 8,00 x 3,00 = **24,00 m²**. Lica imaju 24,75 m² spolja i 23,25 m² iznutra; njihova srednja vrednost je opet 24,00 m².

Sada primenimo različita pravila za otvore na površinu srednje ravni:

| Pravilo (ilustrativno) | Odbijeno | Površina zida |
|---|---|---|
| Ne odbijati ništa | 0,00 m² | 24,00 m² |
| Odbiti svaki otvor | 5,79 m² | 18,21 m² |
| Odbiti otvore preko 0,5 m², u celosti | 5,70 m² | 18,30 m² |
| Odbiti samo deo svakog otvora iznad 0,5 m² | 4,20 m² | 19,80 m² |
| Odbiti otvore preko 2,0 m², u celosti | 2,10 m² | 21,90 m² |

Red sa delom iznad praga računa se ovako: vrata daju 2,10 − 0,50 = 1,60 m², svaki prozor 1,80 − 0,50 = 1,30 m², a otvor za kanal ništa, dakle 1,60 + 2,60 = 4,20 m².

Obrade istog zida, mereno po licu sa odbijenim svim otvorima:

| Lice | Bruto | Otvori | Neto |
|---|---|---|---|
| Spoljno lice (fasadni malter) | 24,75 m² | 5,79 m² | 18,96 m² |
| Unutrašnje lice (malter) | 23,25 m² | 5,79 m² | 17,46 m² |

I zapremina: 24,00 x 0,25 = 6,00 m³ bruto, 18,21 x 0,25 ≈ 4,55 m³ neto, pre nego što se razmotri koji zid poseduje uglove.

Od jednog zida „površina" se kreće od 17,46 do 24,75 m², zavisno od lica i pravila. `NetSideArea` iz izvoznika biće jedan od ovih brojeva ili nešto blizu njega. Vaš predmer treba onaj koji odgovara vašim pravilima.

## Kako proveriti površinu zida u modelu

Kada broj izgleda pogrešno, proverite ga prema modelu umesto da verujete bilo kojoj strani:

1. **Pročitajte skup količina.** Većina IFC pregledača prikazuje skupove svojstava i količina za izabrani element. Zabeležite `Length`, `Height`, `Width`, `GrossSideArea`, `NetSideArea` i `NetVolume`.
2. **Proverite bruto prema dužini i visini.** Za pravougaoni zid `Length` x `Height` treba da bude blizu `GrossSideArea`. Velika razlika ukazuje na kos vrh, spoj ili drugu ravan.
3. **Izlistajte otvore.** Pratite otvore zida i njihove ispune. Saberite veličine otvora. Imajte na umu da su širina i visina vrata često njihova nominalna veličina, a ne veličina otvora koji ispunjavaju, pa gde možete koristite dimenzije samog otvora.
4. **Proverite neto prema bruto.** `GrossSideArea` minus otvori treba da se poklapa sa `NetSideArea`. Ako se ne poklapa, potražite udubljenja, šupljine bez objekata otvora ili otvore koji seku ivicu zida.
5. **Uporedite sa zapreminom.** `NetVolume` / `Width` treba da bude blizu `NetSideArea` za prav zid konstantne debljine.

Za mnogo zidova odjednom isto radi kratka skripta. Sa open-source bibliotekom IfcOpenShell za Python:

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

Sortirajte izlaz po razlici između bruto i neto i prvo pogledajte krajnosti.

## Kuda ovo vodi

boqlet meri površinu pravog zida sa njegova dva lica sa isečenim otvorima, proverava je prema zapremini i debljini i drži svaki otvor povezan sa njegovim zidom, tako da je pravilo odbijanja podešavanje koje bira vaša firma, a ne ono što je izvoznik odlučio. Svaka stavka predmera prikazuje svoju formulu, upotrebljene vrednosti i zidove iza nje. Ako je to obračun koji želite, pogledajte [planove](/pricing).
