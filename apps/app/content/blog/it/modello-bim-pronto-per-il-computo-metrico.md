---
title: Che cosa deve contenere un modello BIM prima di diventare un computo metrico
description: Classi, materiali, piani, quantity set, aperture e modelli disciplinari. Cosa serve al modello perché il computo possa fidarsi, con lista di controllo.
date: 2026-12-15
key: model-readiness-for-boq
tags: [bim, ifc, model-quality, quantities, checklist]
---

Un computo metrico ricavato da un modello può essere buono solo quanto il modello. Il software può misurare la geometria con precisione, ma non può sapere di che cosa è fatto un muro se nessuno l'ha indicato, a quale piano appartiene un solaio se non è mai stato assegnato, o se un pilastro strutturale compare anche nel modello dell'architetto.

Questo articolo passa in rassegna che cosa un modello deve contenere prima di essere usato per le quantità, nell'ordine in cui lo legge il computo delle quantità, e si chiude con una lista di controllo da eseguire prima di ogni export. Vale qualunque nome si dia al documento finale (computo metrico, computo metrico estimativo, elenco prezzi), qualunque prassi di misurazione segua il vostro mercato e qualunque software di authoring usiate.

## Perché un modello che sembra corretto può misurare male

Un modello costruito per gli elaborati grafici e la visualizzazione viene giudicato da come appare. Un modello usato per le quantità viene giudicato da ciò che dice di ogni elemento: che cosa è, di che cosa è fatto, dove si trova e quanto è grande. Due modelli possono apparire identici a schermo e produrre computi molto diversi.

Un computo delle quantità da modello legge, per ogni elemento:

- la sua **classe**: muro, solaio, porta, trave;
- il suo **tipo e nome**: quale tipo di muro;
- i suoi **materiali e strati**, con gli spessori;
- la sua **posizione**: edificio e piano;
- le sue **quantità**, dichiarate dal software di authoring o misurate dalla geometria;
- le sue **relazioni**: quali aperture ospita, a quale assemblaggio appartiene.

Ogni sezione seguente tratta uno di questi aspetti.

## Classi e tipi

La classe IFC è l'unica parte dell'identità di un elemento che sia standardizzata. Un muro esportato come muro può essere misurato come muro in qualsiasi software; un muro esportato come oggetto proxy generico è semplicemente "qualcosa".

- **Modellare con la categoria o lo strumento giusto.** Usare lo strumento muro per i muri e lo strumento solaio per i solai. Un solaio modellato con lo strumento muro, o una trave modellata come oggetto generico, viene esportato con la classe sbagliata.
- **Associare gli oggetti personalizzati a classi appropriate.** La maggior parte dei software di authoring permette di scegliere la classe IFC per una famiglia o un oggetto personalizzato in fase di export. Usatelo, soprattutto per tutto ciò che vi aspettate di vedere nel computo.
- **Tenere i proxy per ciò che davvero non ha una classe.** Arredi, vegetazione di contorno e oggetti di sistemazione esterna possono restare generici se non vengono prezzati. Tutto il resto dovrebbe avere una classe.
- **Usare i tipi in modo coerente.** Gli elementi con la stessa stratigrafia dovrebbero condividere un unico tipo. Un computo raggruppa di solito le voci per tipo, quindi dodici copie leggermente diverse dello stesso tramezzo diventano dodici voci.

## Materiali e nomi

I nomi sono testo libero in IFC, il che li rende la parte più fragile di un modello per le quantità. In un'elaborazione di oltre 300 file IFC pubblici, i nomi di materiali sconosciuti sono stati il motivo più frequente per cui un computo non poteva essere completato. Vedere [what hundreds of public IFC files taught us](/blog/ifc-export-quality-across-authoring-tools).

- **Assegnare un materiale a ogni elemento che ne ha uno.** In particolare muri, solai, coperture, pilastri, travi e fondazioni. Gli elementi senza materiale non possono essere selezionati per materiale, quindi non possono essere prezzati come calcestruzzo, muratura o legno.
- **Usare gli insiemi di strati di materiale per gli elementi stratificati**, con spessori reali, così che ogni strato possa essere misurato separatamente: muratura, isolamento, rivestimento.
- **Sostituire i segnaposto prima dell'export.** "Default", "Undefined", "Generic" e i nomi vuoti non dicono nulla. Un software di computo onesto chiederà conto di ciascuno.
- **Un solo nome per un solo materiale.** "Concrete" e "Concrete - Cast in Situ" nello stesso modello sono due nomi per la stessa cosa, e qualcuno deve dirlo.
- **Seguire una convenzione di denominazione dello studio**, nella lingua in cui lo studio lavora. La coerenza conta più della lingua. Una convenzione che inserisce materiale e spessore nel nome del tipo aiuta sia le persone sia il software.
- **Le classi di resistenza e i nomi delle sezioni aiutano.** Una classe di calcestruzzo in un nome di materiale implica calcestruzzo; la designazione di un profilo in acciaio permette di calcolare la massa dal profilo.

## Piani e posizione

I professionisti prezzano piano per piano, quindi ogni elemento ha bisogno di una collocazione.

- Assegnare ogni elemento a un **piano**. Gli elementi senza piano finiscono in un gruppo "nessun piano".
- Mantenere **coerenti i nomi e le quote dei piani** tra i modelli disciplinari. Quando i modelli vengono combinati, i piani alla stessa quota sono uniti, e un nome usato a due quote genera confusione.
- Modellare **ambienti o spazi** nel modello architettonico se le finiture devono essere misurate per ambiente. Gli ambienti hanno bisogno di un'altezza e di un perimetro chiuso per avere un volume e superfici delle pareti.

## Quantity set e proprietà

L'IFC definisce quantity set standard, spesso chiamati quantità base: lunghezza, superficie, volume e altro per ogni elemento. Molti esportatori possono scriverli, ma spesso è un'opzione disattivata per impostazione predefinita. Vedere [IFC base quantities explained](/blog/ifc-base-quantities-explained) per sapere che cosa contengono.

- **Esportare le quantità base se il software le offre.** Danno al computo un secondo numero, che tiene conto dei giunti, da confrontare con la geometria.
- **Compilare le proprietà più comuni.** Indicatori come IsExternal e LoadBearing nei property set standard permettono alle regole di distinguere muri esterni da interni ed elementi portanti da non portanti.
- **Indicare fase o stato** per i lavori di ristrutturazione, così che elementi nuovi, esistenti e da demolire possano essere misurati separatamente.
- **Non affidarsi a un solo numero.** Un modello può dichiarare un volume che non corrisponde alla propria geometria, specialmente ai giunti o dopo un problema di esportazione. Un buon computo confronta entrambi e chiede quando non concordano.

Il modo in cui le quantità vengono lette dipende anche da come la misurazione tratta aperture e facce; [gross versus net wall area](/blog/gross-vs-net-wall-area-ifc) lo approfondisce.

## Aperture

Le detrazioni per porte e finestre dipendono dal fatto che il modello sappia in quale muro si trovi ciascuna.

- **Ospitare porte e finestre nei rispettivi muri**, così che l'esportatore scriva l'apertura e il suo riempimento. Una finestra posizionata accanto al muro invece che dentro lascia il muro non tagliato, e nessuna superficie viene detratta.
- **Tagliare le aperture con lo strumento apposito**, non dividendo i muri attorno a un vuoto. Un muro diviso sono due muri e un architrave non modellato.
- **Contrassegnare nicchie e incassi** come tali dove il software lo permette, così che non vengano contati come aperture passanti.

## Assemblaggi

Alcuni elementi sono composti da parti: una copertura fatta di solai, una scala fatta di rampe e pianerottoli, una facciata continua fatta di pannelli e montanti. Un computo misura o l'insieme o le parti, mai entrambi.

- Usare gli oggetti assemblaggio del software di authoring per scale, coperture e facciate continue, così che l'IFC registri quali parti stanno insieme.
- Assicurarsi che le parti abbiano materiali e geometria. Un assemblaggio senza un corpo proprio può comunque essere misurato attraverso le sue parti, ma solo se ci sono.

## Modelli disciplinari e doppio conteggio

I progetti reali hanno un modello per disciplina: architettura, strutture, impianti. Si sovrappongono di proposito: l'architetto modella muri e solai strutturali per disegnarli, e l'ingegnere li modella di nuovo per progettarli. Un computo che somma entrambi conta il calcestruzzo due volte.

Per combinare i modelli disciplinari senza doppio conteggio:

- **Concordare chi è responsabile di che cosa.** Muri portanti, solai, pilastri e fondazioni appartengono di solito alle strutture; tramezzi, finiture, porte e finestre all'architettura. Metterlo per iscritto per il progetto.
- **Usare coordinate condivise.** I modelli che non occupano la stessa posizione non possono essere confrontati. Elementi condivisi con la stessa identità, o una georeferenziazione corrispondente, permettono al software di allineare i modelli.
- **Mantenere stabile l'identità degli elementi.** Se lo stesso elemento compare in due modelli, lo stesso GlobalId è la prova più forte che si tratta di un solo elemento. Copiare elementi tra file crea nuovi id.
- **Escludere ciò che non verrà prezzato** da ciascun modello (per esempio gli arredi dal modello architettonico), oppure lasciare che il computo applichi un ambito per modello.

In boqlet ogni modello di un progetto ha una disciplina. Quando i modelli vengono combinati, gli elementi con lo stesso GlobalId sono presi una volta sola, ogni disciplina prende ciò che le appartiene e, quando due modelli collocano un elemento della stessa classe nello stesso punto, il motore chiede quale modello mantenere invece di indovinare. Quando due modelli non concordano sulle coordinate, il motore ricava lo scostamento dagli elementi condivisi o dalla georeferenziazione e chiede conferma prima di confrontarli allineati. I modelli stessi non vengono mai modificati.

## Ciò che non è modellato non è nel computo

Anche un modello perfetto lascia fuori dei lavori: opere provvisionali, allestimento del cantiere, spesso massetti, intonaci, battiscopa e sistemazioni esterne. Un computo basato sul modello contiene ciò che contengono i modelli. Il resto proviene da regole che lo derivano (casseratura dal calcestruzzo, tinteggiatura dal cartongesso) o da voci aggiunte a mano. Un buon software lo dice chiaramente invece di far credere a una completezza.

## Lista di controllo prima dell'export

Eseguitela prima di ogni versione del modello che sarà usata per le quantità:

1. Gli elementi usano gli strumenti e le categorie giuste, e gli oggetti personalizzati sono associati a classi IFC appropriate.
2. I proxy generici sono limitati a ciò che non sarà prezzato.
3. Ogni elemento strutturale e di involucro ha un materiale; gli elementi stratificati hanno insiemi di strati con spessori reali.
4. Nessun nome segnaposto come "Default" o "Generic" resta su elementi che saranno prezzati.
5. I nomi di tipi e materiali seguono la convenzione dello studio, e ogni materiale ha un solo nome.
6. Ogni elemento è assegnato a un piano, e nomi e quote dei piani coincidono con gli altri modelli disciplinari.
7. Ambienti o spazi sono inseriti e delimitati dove le finiture saranno misurate per ambiente.
8. Porte e finestre sono ospitate nei loro muri; le aperture sono tagliate, non lasciate come vuoti.
9. IsExternal, LoadBearing e fase o stato sono compilati dove contano.
10. Le quantità base sono attivate nell'impostazione di export, se il software le offre.
11. Le coordinate condivise sono impostate e ogni disciplina esporta nello stesso sistema di coordinate.
12. Le opzioni di progetto sono risolte, oppure viene esportata una sola opzione.
13. L'impostazione di export, lo schema e la versione del software sono gli stessi della versione precedente del modello.
14. Il file esportato è stato aperto in un visualizzatore e controllato a campione prima di essere inviato.

Le impostazioni specifiche dei singoli software sono trattate in [esportazione IFC da Revit per le quantità](/blog/revit-ifc-export-for-quantities) e [traduttore IFC di Archicad per le quantità](/blog/archicad-ifc-translator-for-quantities).

## Conclusione

Nulla di tutto questo è lavoro aggiuntivo inventato per il computo delle quantità. Un modello con classi, materiali, piani e aperture corretti è un modello migliore anche per il coordinamento, gli elaborati e la gestione dell'edificio. boqlet legge ciò che un modello fornisce, segnala ciò che manca in un controllo dei dati in ingresso prima che venga creato qualsiasi computo e chiede sul resto. Maggiori informazioni sull'approccio sono sul [blog](/blog), e i [piani](/pricing) mostrano che cosa include ciascuno.
