---
title: Area lorda e netta delle pareti da IFC, come le aperture cambiano il numero
description: Cosa significano GrossSideArea e NetSideArea, come l'IFC collega le aperture alle pareti, perché gli exporter divergono e un esempio di detrazione.
date: 2026-12-15
key: gross-vs-net-wall-area-ifc
tags: [ifc, quantities, walls, openings]
---

Chiedete a tre persone l'area della stessa parete e potete ottenere tre risposte, tutte difendibili. Una ha misurato l'area lorda ignorando le finestre. Una ha detratto ogni apertura. Una ha detratto solo le più grandi. Se si aggiunge una seconda faccia più lunga della prima, la forbice si allarga.

Un file IFC non risolve la questione al posto vostro. Contiene la geometria, le aperture e, se l'exporter li ha scritti, alcune aree precalcolate. Quale di questi numeri appartenga al vostro computo metrico dipende dalle regole di misurazione del vostro studio o del vostro committente. Questo articolo spiega cosa vi dà davvero l'IFC, da dove nascono le differenze e come verificare da soli l'area di una parete.

## Cosa forniscono le quantità base IFC

Quando le quantità base sono esportate, una parete IFC4 porta un `IfcElementQuantity` chiamato `Qto_WallBaseQuantities`. Nei file IFC2x3 gli stessi valori stanno di solito in un set chiamato semplicemente `BaseQuantities`. Le quantità definite per le pareti sono:

| Quantità | Significato (parafrasato dalle definizioni IFC) |
|---|---|
| `Length` | Lunghezza nominale della parete lungo il suo percorso |
| `Width` | Spessore nominale |
| `Height` | Altezza nominale |
| `GrossFootprintArea` | Area in pianta, ignorando aperture e altre modifiche |
| `NetFootprintArea` | Area in pianta, tenendo conto delle modifiche |
| `GrossSideArea` | Area in prospetto del piano medio della parete, ignorando le aperture |
| `NetSideArea` | Area in prospetto del piano medio, con aperture e altre modifiche detratte |
| `GrossVolume` / `NetVolume` | Volume senza e con aperture e modifiche |
| `GrossWeight` / `NetWeight` | Peso, dove l'exporter conosce la densità |

Due punti sfuggono facilmente. Primo, le aree laterali sono definite sul **piano medio** della parete, non su una delle due facce. Secondo, la documentazione IFC considera le quantità base neutre rispetto al metodo di misurazione: sono materia prima per un computo, non la risposta a un particolare insieme di regole di misurazione.

Per gli altri set di quantità e per quanto fidarsene, vedi [le quantità base IFC spiegate](/blog/ifc-base-quantities-explained).

## Come le aperture sono collegate alle pareti

La differenza tra lordo e netto sono le aperture, e l'IFC le modella in modo esplicito:

- Un **`IfcOpeningElement`** è un vuoto: una forma solida che viene sottratta dall'elemento ospite.
- **`IfcRelVoidsElement`** collega la parete (o il solaio) ospite all'apertura che la taglia. Dalla parete si raggiungono le sue aperture tramite le relazioni `HasOpenings`.
- **`IfcRelFillsElement`** collega un'apertura alla porta o alla finestra che la riempie. Dall'apertura si raggiunge il suo riempimento tramite `HasFillings`.

Una finestra in una parete sono quindi tre oggetti: la parete, un'apertura che la svuota e la finestra che riempie l'apertura. Un'apertura senza riempimento è un foro vuoto, come un passaggio impiantistico o un varco. In IFC4 un'apertura può anche essere contrassegnata come **recesso** (tipo predefinito `RECESS`), una nicchia che non attraversa tutto lo spessore; le esportazioni IFC2x3 a volte la contrassegnano con un tipo di oggetto.

Questa struttura rende possibile la detrazione basata su regole. Un computo può elencare ogni apertura di una parete, guardarne la dimensione e il riempimento e decidere per ciascuna se detrarla.

## Perché gli exporter divergono

La stessa parete può arrivare con valori di `NetSideArea` diversi da strumenti diversi, o dallo stesso strumento con impostazioni diverse. Le ragioni abituali:

- **Quale piano.** La definizione IFC dice piano medio, ma in un angolo la faccia esterna è più lunga di quella interna. Un exporter che misura una faccia, o la linea di riferimento della parete, dà un numero diverso.
- **Giunti.** Dove due pareti si incontrano, solo una può possedere l'angolo. Se la lunghezza di una parete arrivi all'asse della parete che la incrocia, alla sua faccia o oltre l'angolo dipende da come lo strumento di authoring ha risolto il giunto.
- **Quali aperture contano.** Aperture passanti, recessi, aperture che tagliano il bordo di una parete e vuoti creati da operazioni geometriche invece che da oggetti apertura sono trattati in modo diverso da strumento a strumento.
- **Altezza.** Le pareti agganciate a una copertura inclinata o che si fermano sotto una trave non hanno un'altezza unica, quindi `Height` x `Length` non è più uguale all'area lorda.
- **Geometria semplificata.** Nelle viste che scrivono forme finite e triangolate, le aperture sono già tagliate. Se l'exporter non scrive anche gli oggetti apertura e le loro relazioni, l'area lorda non si può più ricavare dal file.
- **Semplici errori.** Un valore mancante, un valore non aggiornato o un errore di unità che rende un'area mille volte troppo grande. Sono rari per singolo elemento, e abbastanza frequenti per progetto da meritare un controllo.

Niente di tutto questo rende inutili i numeri esportati. Significa che sono indizi, da confrontare con la geometria, non fatti da copiare in un computo.

## Le scelte degli studi

Le regole di misurazione differiscono per paese, committente e studio, e non stanno nel file IFC. Riguardo alle aperture nelle pareti, le scelte che ricorrono sono:

- **Detrarre ogni apertura**, così la quantità corrisponde al materiale realmente costruito.
- **Non detrarre nulla**, per le voci in cui il lavoro attorno a un'apertura costa quanto l'area risparmiata.
- **Detrarre solo le aperture sopra una soglia dimensionale**, per intero. Le aperture piccole vengono ignorate perché realizzarle costa quanto il materiale che fanno risparmiare.
- **Detrarre solo la parte di ogni apertura sopra una soglia**, una variante della precedente.
- **Detrarre tutte le aperture se insieme superano una soglia** in quella parete.
- **Misurare ogni faccia separatamente** per finiture come intonaco, rasatura e tinteggiatura, e l'asse o la media delle due facce per la parete stessa.
- **Aggiungere le spalle** (i lati dell'apertura) alle finiture, alla profondità della parete o a una sua parte.

Le soglie nell'esempio qui sotto sono illustrative. Usate ciò che dicono le vostre regole o quelle del committente, e scrivete la regola accanto alla quantità.

## Un esempio svolto

Prendiamo una parete esterna:

- Lunghezza all'asse 8,00 m, altezza 3,00 m, spessore 0,25 m.
- A entrambe le estremità incontra una parete perpendicolare, voltando nello stesso verso, quindi la faccia esterna è lunga 8,25 m e quella interna 7,75 m.
- Aperture: una porta 1,00 x 2,10 m (2,10 m²), due finestre 1,20 x 1,50 m (1,80 m² ciascuna), un'apertura impiantistica vuota 0,30 x 0,30 m (0,09 m²). Totale 5,79 m².

L'area laterale lorda sul piano medio è 8,00 x 3,00 = **24,00 m²**. Le facce sono 24,75 m² all'esterno e 23,25 m² all'interno; la loro media è di nuovo 24,00 m².

Applichiamo ora regole diverse di detrazione all'area sul piano medio:

| Regola (illustrativa) | Detratto | Area della parete |
|---|---|---|
| Non detrarre nulla | 0,00 m² | 24,00 m² |
| Detrarre ogni apertura | 5,79 m² | 18,21 m² |
| Detrarre le aperture oltre 0,5 m², per intero | 5,70 m² | 18,30 m² |
| Detrarre solo la parte di ogni apertura oltre 0,5 m² | 4,20 m² | 19,80 m² |
| Detrarre le aperture oltre 2,0 m², per intero | 2,10 m² | 21,90 m² |

La riga della parte oltre la soglia funziona così: la porta contribuisce con 2,10 − 0,50 = 1,60 m², ogni finestra con 1,80 − 0,50 = 1,30 m², e l'apertura impiantistica con nulla, quindi 1,60 + 2,60 = 4,20 m².

Le finiture della stessa parete, misurate per faccia con ogni apertura detratta:

| Faccia | Lorda | Aperture | Netta |
|---|---|---|---|
| Faccia esterna (rasatura) | 24,75 m² | 5,79 m² | 18,96 m² |
| Faccia interna (intonaco) | 23,25 m² | 5,79 m² | 17,46 m² |

E il volume: 24,00 x 0,25 = 6,00 m³ lordi, 18,21 x 0,25 ≈ 4,55 m³ netti, prima di considerare quale parete possiede gli angoli.

Da una sola parete, l'"area" va da 17,46 a 24,75 m² a seconda della faccia e della regola. Il `NetSideArea` di un exporter sarà uno di questi numeri, o qualcosa di vicino. Il vostro computo ha bisogno di quello che corrisponde alle vostre regole.

## Come verificare l'area di una parete nel modello

Quando un numero sembra sbagliato, controllatelo sul modello invece di fidarvi di una delle due parti:

1. **Leggete il set di quantità.** La maggior parte dei visualizzatori IFC mostra i set di proprietà e quantità di un elemento selezionato. Annotate `Length`, `Height`, `Width`, `GrossSideArea`, `NetSideArea` e `NetVolume`.
2. **Confrontate il lordo con lunghezza e altezza.** Per una parete rettangolare, `Length` x `Height` dovrebbe essere vicino a `GrossSideArea`. Una grande differenza indica un bordo superiore inclinato, un giunto o un piano diverso.
3. **Elencate le aperture.** Seguite le aperture della parete e i loro riempimenti. Sommate le dimensioni delle aperture. Notate che larghezza e altezza di una porta sono spesso la sua dimensione nominale, non quella dell'apertura che riempie, quindi usate dove possibile le dimensioni dell'apertura.
4. **Confrontate il netto con il lordo.** `GrossSideArea` meno le aperture dovrebbe corrispondere a `NetSideArea`. Se non è così, cercate recessi, vuoti senza oggetti apertura o aperture che tagliano il bordo della parete.
5. **Verificate con il volume.** `NetVolume` / `Width` dovrebbe essere vicino a `NetSideArea` per una parete dritta di spessore costante.

Per molte pareti insieme, un breve script fa lo stesso. Con la libreria Python open source IfcOpenShell:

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

Ordinate l'output per la differenza tra lordo e netto e guardate prima gli estremi.

## Dove porta tutto questo

boqlet misura l'area di una parete dritta dalle sue due facce con le aperture tagliate, la verifica incrociando volume e spessore e mantiene ogni apertura collegata alla sua parete, così la regola di detrazione è un'impostazione scelta dal vostro studio e non ciò che ha deciso l'exporter. Ogni voce del computo mostra la sua formula, i valori usati e le pareti che ne stanno alla base. Se è il tipo di computo che volete, vedi i [piani](/pricing).
