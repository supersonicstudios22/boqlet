---
title: Impostazioni del traduttore IFC di Archicad per il computo delle quantità, una lista di controllo
description: Le impostazioni del traduttore IFC di Archicad che decidono cosa si può misurare, da filtri e geometria a quantità, classificazione, zone e aperture.
date: 2026-12-15
key: archicad-ifc-translator-for-quantities
tags: [ifc, archicad, export, quantities]
---

Archicad non esporta IFC con un unico insieme fisso di regole. Ogni esportazione passa da un **traduttore**, un pacchetto salvato di impostazioni che decide quali elementi escono dal modello, quale classe IFC diventa ciascuno, come viene scritta la sua geometria e quali proprietà e quantità lo accompagnano. Due studi che esportano lo stesso modello con traduttori diversi possono consegnare file che si misurano in modo molto diverso.

Questa lista di controllo riguarda le impostazioni del traduttore che contano quando il file IFC verrà misurato per un computo metrico. Archicad ha riorganizzato più volte la finestra dei traduttori, quindi i nomi delle sezioni qui sotto descrivono cosa cercare nelle versioni recenti e non citano le etichette esatte.

## Partite da un traduttore vostro

Archicad include diversi traduttori di esportazione predefiniti. Non modificateli direttamente e non fidatevi di quello usato per ultimo:

- Aprite la finestra dei traduttori IFC (si raggiunge dai comandi IFC o di interoperabilità, a seconda della versione), duplicate il traduttore fornito più vicino al vostro scopo e date alla copia un nome chiaro, per esempio "Esportazione quantità".
- Tenetelo nel template dello studio, così ogni progetto parte con esso. In un progetto condiviso, assicuratevi che tutti esportino con lo stesso traduttore.
- Cambiate una cosa alla volta e provate. Un traduttore modificato tra una versione del modello e l'altra rende difficile confrontare la versione 2 con la versione 1.

## Schema e definizione di scambio

Il traduttore imposta lo schema IFC (IFC2x3 o IFC4) e la definizione di scambio, detta anche model view definition (MVD): di solito Coordination View 2.0 per IFC2x3, e Reference View o Design Transfer View per IFC4.

- **IFC2x3 Coordination View 2.0** è ancora il più letto. La geometria resta fatta di estrusioni e solidi, con le aperture come oggetti separati.
- **IFC4 Reference View** semplifica la geometria in forme finite, per lo più triangolate, con le aperture già tagliate. Va bene per misurare volumi e facce, ma verificate che gli strati dei materiali e le relazioni delle aperture arrivino ancora.
- **IFC4 Design Transfer View** mantiene una geometria più ricca e modificabile. Usatelo solo se gli strumenti riceventi lo leggono bene.

Scegliete una volta per progetto. Per le quantità non conta il nome dello schema, ma se quantità, strati, classi e aperture arrivano a destinazione, cosa che si verifica aprendo il risultato.

## Filtro del modello, cosa esce dal modello

Diverse impostazioni decidono quali elementi vengono esportati:

- **Quali elementi.** Nelle versioni recenti la finestra di salvataggio chiede se esportare l'intero progetto, solo gli elementi visibili o una selezione. "Visibili" segue le impostazioni dei livelli, quindi gli elementi su un livello nascosto mancano senza avviso. Per il lavoro sulle quantità, esportate l'intero progetto oppure controllate prima la combinazione di livelli.
- **Tipi di elemento.** Il traduttore può escludere interi tipi di elemento. Assicuratevi che nulla di ciò che computate, come rivestimenti, oggetti o morph usati come elementi costruttivi, venga filtrato.
- **Visualizzazione parziale della struttura.** Archicad può mostrare un composito o un profilo come modello completo o ridotto (solo nucleo, senza finiture e opzioni simili). L'esportazione può seguire questa impostazione. Per un computo completo serve la struttura intera; un file preparato per il coordinamento strutturale può contenere deliberatamente solo i nuclei portanti. Sappiate quale avete ricevuto.
- **Stato di ristrutturazione.** Per i progetti di ristrutturazione, verificate che gli elementi esistenti, nuovi e da demolire siano tutti esportati e riportino il loro stato, così il computo può separare le demolizioni dalle opere nuove.

## Conversione della geometria

Il modo in cui la geometria viene scritta influisce su ogni area e volume misurati.

### Compositi e profili complessi

Una parete o un solaio composito viene esportato come un unico elemento con un set di strati di materiale: un elenco ordinato di strati, ciascuno con il suo materiale da costruzione e il suo spessore. È esattamente ciò che serve a un computo per suddividere una parete in voci di muratura, isolante e intonaco. Dove possibile, mantenete i compositi come compositi.

Un profilo complesso non ha una direzione unica degli strati, quindi non può essere descritto come set di strati. Nelle versioni recenti il traduttore ha un'opzione per scomporre compositi e profili complessi in parti, una per materiale da costruzione. Le parti rendono misurabili i materiali uno a uno, ma obbligano anche il computo a misurare il genitore o le parti, mai entrambi. Decidete per progetto e comunicatelo a chi misura.

### Giunti e intersezioni

Archicad risolve i giunti tra pareti, solai e travi in base alla priorità del materiale da costruzione. La geometria esportata riflette in genere questi tagli, quindi i volumi tengono conto dei giunti. Gli elementi tagliati con operazioni sugli elementi solidi vengono di solito esportati con il risultato incorporato nella geometria: il volume si riduce, ma non esiste un oggetto apertura separato che una regola possa detrarre o ignorare.

### Facciate continue, scale, parapetti e coperture

Vengono esportati come assiemi: una facciata continua come pannelli ed elementi di telaio, una scala come rampe e pianerottoli, una copertura come `IfcRoof` che può contenere solai. Ogni assieme può essere misurato nel suo insieme o tramite le sue parti. Controllate quali parti hanno geometria e quantità nell'output del vostro traduttore.

## Quantità degli elementi

Il traduttore può scrivere le **quantità base IFC**: in IFC4 set standard come `Qto_WallBaseQuantities` e `Qto_SlabBaseQuantities`, e nei file IFC2x3 di solito un set chiamato `BaseQuantities`. Cercate l'opzione tra le impostazioni di conversione dei dati o delle quantità del traduttore e attivatela.

Archicad può anche scrivere un proprio set di quantità, che nei file che abbiamo visto si chiama `ArchiCADQuantities`. Due avvertenze:

- I nomi delle quantità in quel set seguono la **lingua dell'installazione di Archicad**. Un'installazione tedesca scrive nomi tedeschi, una inglese nomi inglesi. Qualsiasi regola o strumento che cerchi una quantità per nome deve sapere in quale lingua sta leggendo.
- Le quantità proprie di Archicad seguono le impostazioni di calcolo di Archicad. Sono utili, ma non sono la stessa cosa delle quantità base IFC e possono non usare le stesse definizioni.

Per cosa contiene ogni set di quantità base e quando fidarsene, vedi [le quantità base IFC spiegate](/blog/ifc-base-quantities-explained).

## Mappatura delle proprietà

Le proprietà dicono a un computo che cos'è un elemento. La mappatura delle proprietà del traduttore decide quali proprietà e parametri di Archicad finiscono in quali set di proprietà IFC.

- **IsExternal e LoadBearing** nei set di proprietà comuni (`Pset_WallCommon` e simili) sono i due indicatori più usati dalle regole di misurazione. In Archicad provengono normalmente dalla posizione di ogni elemento (esterno o interno) e dalle impostazioni di funzione strutturale. Compilateli sui vostri preferiti, così sono corretti fin dall'inizio.
- Le **proprietà dello studio**, come un pacchetto di lavoro o un codice di costo che conservate come proprietà di Archicad, possono essere mappate in un set di proprietà con nome. È più pulito che codificarle negli ID degli elementi o nei nomi dei livelli.
- **Non esportate tutto.** Esportare ogni parametro di ogni oggetto gonfia il file e seppellisce le proprietà che contano.

## Classificazione e mappatura dei tipi

Nelle versioni recenti di Archicad la **classificazione** di ogni elemento determina la sua classe IFC tramite la mappatura dei tipi del traduttore. Un solaio classificato come copertura può essere esportato come elemento di copertura; un oggetto classificato come arredo viene esportato come arredo.

- Gli oggetti e i morph non classificati di solito vengono esportati come `IfcBuildingElementProxy`. Un proxy ha un corpo ma nessun significato: un computo può contarlo o misurarlo, ma non può distinguere una fondazione da un mobile da cucina.
- Classificate ogni oggetto e morph che rappresenta un lavoro reale e controllate la tabella di mappatura dei tipi per tutto ciò che finisce ancora in un proxy.
- I codici di classificazione possono viaggiare come `IfcClassificationReference`. Utili per raggruppare, ma la classe IFC e le proprietà dovrebbero comunque descrivere l'elemento da sole.

## Zone

Le zone di Archicad vengono esportate come `IfcSpace`, la base per le finiture di pavimenti, controsoffitti e pareti per locale.

- **Aggiornate le zone** dopo aver spostato le pareti. Archicad non ricalcola sempre automaticamente i poligoni delle zone, e una zona non aggiornata esporta aree non aggiornate.
- **Metodo del poligono.** Una zona disegnata fino al bordo interno delle pareti è un locale netto; una disegnata fino alla linea di riferimento è più grande. Sappiate quale avete usato.
- **Altezza.** Il corpo 3D della zona deriva dalla sua altezza e dagli eventuali tagli. Un'altezza errata significa aree errate di pareti e controsoffitti.
- **Aree calcolate.** L'area della zona di Archicad può seguire le preferenze di calcolo delle zone del progetto, quindi il numero nel timbro della zona può differire dall'area del corpo dello spazio esportato.

## Aperture

Porte e finestre inserite in una parete o in un solaio vengono esportate come `IfcDoor` o `IfcWindow` che riempiono un `IfcOpeningElement` che svuota l'elemento ospite (tramite `IfcRelFillsElement` e `IfcRelVoidsElement`). Le aperture vuote create con lo strumento apertura vengono esportate come aperture senza riempimento. Entrambe servono a un computo per calcolare le aree lorde e nette.

Le nicchie create con operazioni sugli elementi solidi, o modellate come geometria tagliata, di solito non producono affatto un oggetto apertura. Vedi [area lorda e netta delle pareti da IFC](/blog/gross-vs-net-wall-area-ifc) per capire perché conta.

## Problemi frequenti

| Sintomo nell'IFC | Causa probabile | Rimedio |
|---|---|---|
| Elementi mancanti | Livello nascosto, tipo di elemento filtrato, visualizzazione parziale della struttura | Esportare l'intero progetto; controllare i filtri |
| Molti proxy | Oggetti e morph non classificati | Classificare; rivedere la mappatura dei tipi |
| Nessuna quantità su pareti e solai | Quantità base non esportate | Attivare le quantità base IFC |
| Nomi delle quantità in una lingua inattesa | Il set di quantità proprio di Archicad segue la lingua dell'interfaccia | Affidarsi alle quantità base; comunicare la lingua al destinatario |
| Un solo materiale per una parete a strati | Materiale da costruzione semplice invece di un composito | Usare i compositi |
| Aree dei locali che sembrano errate | Zone non aggiornate, altezza o metodo del poligono sbagliati | Aggiornare le zone; controllare le altezze |
| Pilastri contati due volte | Lo stesso elemento nel modello architettonico e in quello strutturale | Concordare la proprietà tra le discipline |

## Lista di controllo

1. Un traduttore di esportazione con nome, di proprietà dello studio, usato da tutti nel progetto.
2. Schema e definizione di scambio scelti una volta per progetto.
3. Intero progetto esportato, o visibilità dei livelli controllata; nessun tipo di elemento filtrato per errore.
4. Visualizzazione parziale della struttura: modello completo, salvo diverso accordo.
5. Compositi per gli elementi a strati; parti attive o no, deciso e comunicato.
6. Quantità base IFC: attive.
7. Posizione e funzione strutturale impostate, così `IsExternal` e `LoadBearing` sono corretti.
8. Ogni oggetto e morph che è lavoro reale è classificato; nessun proxy involontario.
9. Zone aggiornate, con altezze corrette.
10. Le aperture esistono dove ci sono porte, finestre e fori; nicchie note.
11. Controllo a campione: aprite il file, selezionate una parete, un solaio, una porta e una zona, e verificate classi, strati, proprietà e quantità.

## Dove porta tutto questo

Un buon traduttore fornisce a un computo prove pulite, che vanno comunque lette con spirito critico. boqlet legge prima le quantità base IFC e, dove mancano, alcune delle quantità che Archicad scrive nel proprio set, le confronta con la geometria dell'elemento e pone una domanda quando non coincidono, così i problemi emergono come domande a cui potete rispondere. I piani sono nella pagina dei [prezzi](/pricing).
