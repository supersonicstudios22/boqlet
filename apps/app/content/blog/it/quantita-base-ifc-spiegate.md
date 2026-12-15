---
title: Le quantità base IFC spiegate, cosa contengono i set Qto e quando fidarsene
description: Cosa contengono i set Qto per pareti, solai, travi, pilastri, porte, finestre, rivestimenti e spazi, e quando fidarsene rispetto alla geometria.
date: 2026-12-15
key: ifc-base-quantities-explained
tags: [ifc, quantities, base-quantities, qto]
---

Aprite le proprietà di una parete in un visualizzatore IFC e potreste trovare un gruppo chiamato `Qto_WallBaseQuantities` con una lunghezza, un'altezza, alcune aree e un volume. La tentazione è copiare quei numeri direttamente in un computo metrico. A volte è proprio la cosa giusta. A volte il set manca, è semivuoto o sbagliato di un fattore mille.

Questo articolo spiega cosa sono le quantità base, cosa contengono i set per le classi più usate in un computo e come decidere quando fidarsene e quando misurare invece la geometria.

## Cosa sono le quantità base

L'IFC distingue due tipi di dati degli elementi:

- I **set di proprietà** (`IfcPropertySet`) descrivono che cosa è un elemento: `IsExternal`, `LoadBearing`, resistenza al fuoco, un produttore.
- I **set di quantità** (`IfcElementQuantity`) descrivono quanto ce n'è: lunghezze, aree, volumi, conteggi, pesi.

Entrambi sono collegati a un elemento tramite `IfcRelDefinesByProperties`. Ogni valore di un set di quantità è una quantità tipizzata: `IfcQuantityLength`, `IfcQuantityArea`, `IfcQuantityVolume`, `IfcQuantityCount`, `IfcQuantityWeight` o `IfcQuantityTime`. I valori usano le unità del progetto, salvo che una quantità ne indichi di proprie.

Le **quantità base** sono i set di quantità standard che buildingSMART definisce per ogni classe. In IFC4 si chiamano `Qto_<Class>BaseQuantities`, per esempio `Qto_WallBaseQuantities` o `Qto_SpaceBaseQuantities`. Nei file IFC2x3 la convenzione più diffusa è un set chiamato semplicemente `BaseQuantities`, con la stessa idea e nomi di quantità simili.

Due caratteristiche delle quantità base contano più di qualsiasi valore singolo:

1. **Sono calcolate dall'exporter.** Lo strumento di authoring le scrive al momento dell'esportazione, dal proprio modello. Il file IFC non calcola nulla; un visualizzatore mostra soltanto ciò che è stato scritto.
2. **Sono neutre rispetto al metodo.** La documentazione IFC le definisce indipendentemente da qualsiasi metodo di misurazione. Un `NetSideArea` non è "l'area della parete secondo le vostre regole"; è una misura grezza che le vostre regole possono usare o no.

Gli strumenti di authoring possono anche scrivere propri set di quantità accanto a quelli standard o al loro posto, come i gruppi di parametri di Revit esportati come set di proprietà, o il set di quantità proprio di Archicad con nomi nella lingua dell'installazione. Possono essere utili, ma ogni strumento li definisce a modo suo.

## Cosa contengono i set più comuni

Le quantità qui sotto sono quelle definite nei set IFC4. Gli exporter ne scrivono alcune, tutte o nessuna.

| Classe | Set di quantità | Quantità tipiche | Cosa controllare |
|---|---|---|---|
| `IfcWall` | `Qto_WallBaseQuantities` | Length, Width, Height, GrossSideArea, NetSideArea, GrossFootprintArea, NetFootprintArea, GrossVolume, NetVolume | Le aree laterali sono sul piano medio, non su una faccia; i giunti decidono la lunghezza |
| `IfcSlab` | `Qto_SlabBaseQuantities` | Width (di solito lo spessore), Perimeter, GrossArea, NetArea, GrossVolume, NetVolume | Quale superficie è l'area; se il perimetro include i bordi delle aperture |
| `IfcBeam` | `Qto_BeamBaseQuantities` | Length, CrossSectionArea, OuterSurfaceArea, GrossSurfaceArea, NetSurfaceArea, GrossVolume, NetVolume, pesi | Lunghezza di taglio e lunghezza analitica; il peso richiede una densità |
| `IfcColumn` | `Qto_ColumnBaseQuantities` | Come le travi | Altezza del corpo e distanza tra i livelli |
| `IfcDoor` | `Qto_DoorBaseQuantities` | Width, Height, Perimeter, Area | Dimensione nominale e apertura che riempie |
| `IfcWindow` | `Qto_WindowBaseQuantities` | Width, Height, Perimeter, Area | Come le porte |
| `IfcCovering` | `Qto_CoveringBaseQuantities` | Width (spessore), GrossArea, NetArea | Molte finiture non sono affatto modellate come rivestimenti |
| `IfcSpace` | `Qto_SpaceBaseQuantities` | Height, GrossFloorArea, NetFloorArea, GrossWallArea, NetWallArea, GrossCeilingArea, NetCeilingArea, GrossPerimeter, NetPerimeter, GrossVolume, NetVolume | A quale confine è misurato il locale |

### Pareti

Le quantità delle pareti sono le meglio supportate e le più discusse. Le aree laterali sono definite sul piano medio della parete, quindi nel set non c'è l'area di nessuna delle due facce. Negli angoli, il giunto dello strumento di authoring decide quale parete possiede la sovrapposizione, e questo sposta sia la lunghezza sia il volume. Le aperture fanno la differenza tra lordo e netto, e gli exporter non concordano tutti su quali aperture contino. I dettagli e un esempio svolto sono in [area lorda e netta delle pareti da IFC](/blog/gross-vs-net-wall-area-ifc).

### Solai

L'area del solaio dovrebbe essere un'area in pianta del solaio. In pratica è uno dei valori che più vale la pena controllare: in un'esportazione IFC4 di Revit che abbiamo provato, il `NetArea` di ogni solaio era l'intera superficie (estradosso, intradosso e bordi), oltre il doppio dell'area in pianta. Il perimetro è utile per le casseforme di bordo, ma non sempre è chiaro se includa i bordi delle aperture. I solai inclinati o svergolati rendono ambigua l'"area": superficie reale o proiezione in pianta.

### Travi e pilastri

Le lunghezze sono la quantità principale per acciaio e legno, i volumi per il calcestruzzo. Gli strumenti di authoring conservano spesso due lunghezze per una trave: la lunghezza fisica (di taglio) del corpo e la lunghezza analitica tra i nodi. Gli exporter non inseriscono tutti la stessa in `Length`, quindi controllate quale è arrivata. I pesi compaiono solo dove l'exporter conosce la densità del materiale, e la massa nominale al metro di un profilo in acciaio non è la stessa cosa del volume per la densità. I pilastri divisi per livello diventano un elemento per piano, ciascuno con la propria lunghezza.

### Porte e finestre

Larghezza e altezza sono di solito la dimensione nominale della porta o della finestra. Va bene per contare e descrivere le unità, ma non sempre è la dimensione del vano strutturale, che è quella che si detrae da una parete. Per le detrazioni usate, dove disponibili, le dimensioni dell'elemento apertura (`Qto_OpeningElementBaseQuantities` in IFC4).

### Rivestimenti

`IfcCovering` è pensato per le finiture: pavimentazioni, controsoffitti, rivestimenti esterni, rivestimenti di pareti. Molti modelli non lo usano. Le finiture di pavimento sono spesso modellate come solai sottili, le finiture di parete come pareti sottili, e i controsoffitti possono essere gli unici rivestimenti nel file. Le quantità dei rivestimenti sono allora solo una parte delle finiture, e il resto va cercato per materiale o tipo.

### Spazi

Le quantità degli spazi guidano le finiture di pavimenti, controsoffitti e pareti per locale. Il problema è il confine: un locale misurato alla faccia interna delle pareti, al loro asse o al nucleo dà aree diverse. In Revit, per esempio, l'area del locale segue un'impostazione di progetto (alla finitura, all'asse, al nucleo e così via), quindi l'area di uno spazio riportata può non coincidere con il solido dello spazio stesso. L'altezza dello spazio determina le aree di pareti e controsoffitti, e uno spazio senza un'altezza adeguata non ha un volume utile.

## Fornite dall'exporter o calcolate dalla geometria

Ogni elemento con un corpo può anche essere misurato dalla sua geometria: il volume del solido, le sue facce, il suo ingombro. Le due fonti spesso divergono, per ragioni comprensibili.

| Causa | Effetto |
|---|---|
| Giunti | Lo strumento di authoring sa quale elemento possiede un nodo; solidi sovrapposti nel file possono contare due volte lo stesso volume |
| Aperture e recessi | I valori netti riportati possono tenere conto o no di recessi e tagli di bordo; la geometria mostra cosa è stato tagliato, senza dire perché |
| Strati | I valori riportati descrivono l'intero elemento; le quantità per strato vanno calcolate |
| Qualità della geometria | Mesh aperte o con autointersezioni danno volumi inaffidabili; la geometria misurata lungo gli assi del mondo interpreta male gli elementi ruotati |
| Unità | Un valore scritto nell'unità sbagliata può essere sbagliato di un fattore 1.000 o 1.000.000; abbiamo visto un file indicare ogni volume di solaio mille volte troppo grande |
| Definizioni | Ogni exporter interpreta le definizioni IFC, a volte in modo diverso dal successivo |
| Aggregati | Una copertura fatta di solai, o una scala fatta di rampe, può portare le quantità sull'elemento genitore, sulle parti o su entrambi |

Nessuna delle due fonti vince ovunque. I volumi riportati sono spesso più affidabili nei nodi, perché lo strumento di authoring li ha risolti. La geometria è più affidabile quando il valore riportato manca, è implausibile o è definito in modo diverso da ciò che serve, per esempio un'area di faccia invece di un'area sul piano medio.

## Quando fidarsene

Un approccio pratico, elemento per elemento:

1. **Usate il valore riportato quando esiste e concorda con la geometria** entro una tolleranza che fissate voi. La concordanza è la prova più solida che otterrete.
2. **Preferite la geometria quando il valore riportato manca o è impossibile**: un'area netta maggiore di quella lorda, un rapporto con la geometria vicino a 1.000, una porta più larga della parete.
3. **Fermatevi e decidete quando divergono oltre la tolleranza.** Guardate l'elemento. È un giunto, un recesso, un bordo superiore inclinato, un bug dell'exporter? Prendete la decisione una volta per tipo di elemento, non una volta per elemento, e registratela.
4. **Non mescolate mai in silenzio.** Qualunque fonte usiate, annotate l'origine accanto alla quantità, così chi la rivede può risalire al numero.

Controlli rapidi che individuano la maggior parte dei problemi:

- `NetVolume` / `Width` rispetto a `NetSideArea` per le pareti dritte.
- `Length` x `Height` rispetto a `GrossSideArea`.
- `NetArea` del solaio rispetto al contorno in pianta del solaio.
- I totali per piano rispetto a un abaco esportato dallo strumento di authoring.
- Una manciata di elementi di ogni classe aperti in un visualizzatore prima di misurare l'intero modello.

Per il lato dell'esportazione, vedi [le impostazioni di esportazione IFC di Revit per le quantità](/blog/revit-ifc-export-for-quantities) e [le impostazioni del traduttore IFC di Archicad](/blog/archicad-ifc-translator-for-quantities).

## Dove porta tutto questo

boqlet segue questo approccio: legge prima i set `Qto_`, poi il generico `BaseQuantities` e i set specifici degli strumenti, misura la geometria di ogni elemento e pone una domanda quando i due valori divergono oltre una soglia fissata dal vostro studio. Ogni numero adottato registra se proviene dal file, dalla geometria o dalla decisione di una persona. Altri articoli sono nel [blog](/blog).
