---
title: Abbiamo esaminato centinaia di file IFC pubblici di decine di software di authoring. Ecco cosa compromette le quantità.
description: Cosa ci hanno insegnato 309 file IFC pubblici di 28 applicazioni sugli export che compromettono le quantità, da file non validi a nomi sconosciuti.
date: 2026-12-15
key: ifc-export-quality-across-authoring-tools
tags: [ifc, export, data-quality, quantities]
---

Ogni software di computo delle quantità dichiara di leggere "qualsiasi IFC". La domanda onesta è che cosa succede dopo l'apertura del file. Per scoprirlo abbiamo catalogato i file IFC pubblici reperibili in diversi repository aperti, letto l'intestazione di ciascun file e fatto girare il nostro motore di calcolo delle quantità sul maggior numero possibile. Questo articolo riassume il catalogo: che cosa abbiamo esaminato, che cosa significa "testato" e i problemi che si sono ripresentati più volte.

Tutti i numeri che seguono provengono dal catalogo del nostro corpus nell'ultimo aggiornamento (12 ottobre 2026). Sono conteggi di file, non giudizi su un software o su un progetto.

## Che cosa abbiamo esaminato

Il catalogo elenca file provenienti da cinque repository pubblici: i set di dati di certificazione buildingSMART, gli esempi della specifica IFC 4.x di buildingSMART, l'OpenIFC Model Repository, i modelli raccolti dal progetto europeo DURAARK e un set di dati archiviato di un vero progetto residenziale. Elenca inoltre collegamenti di un indice pubblico i cui download non funzionano più.

| Passaggio | File |
|---|---:|
| Voci nel catalogo | 449 |
| Link di download non funzionante | 17 |
| Non leggibili (errori di sintassi STEP) | 5 |
| Schema precedente a IFC2x3 | 47 |
| Classificati solo dall'intestazione, non elaborati | 71 |
| **Elaborati con il motore** | **309** |

Dei 71 file solo classificati, 40 ripetevano software, versione, schema e disciplina già elaborati, 7 erano istantanee 4D di un modello già elaborato e i restanti erano troppo grandi per questo passaggio. In totale, 30 file oltre i 60 MB, il più grande di 288 MB, non sono stati elaborati. Il file più grande che abbiamo elaborato era di 60 MB; il massimo di elementi in un solo file era 11.451.

### Che cosa significa "testato"

È un punto importante, quindi lo diciamo in modo esplicito. Un file è **testato** quando il motore lo ha letto, ne ha generato un computo metrico con preset di esempio e entrambi i risultati erano ben formati rispetto ai nostri contratti dati. Testato significa *il motore funziona su quel file e il risultato è ben formato*. **Non** significa che le quantità siano state verificate. Le quantità sono state confrontate con una misurazione indipendente solo su pochi file di riferimento, come un duplex di esempio pubblico e gli esempi buildingSMART, non su questo corpus.

I 309 file testati si dividono in due stati:

- **Completi** (142 file): nessuna domanda rimasta aperta che blocchi il computo.
- **Richiedono input** (167 file): il motore ha funzionato, ma almeno una domanda bloccante era aperta, di solito un nome di materiale che il dizionario non conosceva.

In questo passaggio non ci sono stati né errori del motore né timeout.

## Software, schemi ed età

I 309 file testati riportano nelle intestazioni 30 diverse etichette di software: 28 applicazioni con nome, più i file la cui intestazione non indica alcun software riconoscibile (20 file) e gli esempi di specifica scritti a mano (46 file). Spaziano da software di progettazione come Archicad, Revit, Tekla Structures, Allplan e Vectorworks a software per gli impianti, convertitori e applicazioni di test.

| Schema | File testati |
|---|---:|
| IFC2x3 | 222 |
| IFC4 | 31 |
| IFC4.3 | 56 |

Il dato su IFC4.3 è lusinghiero per il corpus: 46 di quei 56 sono esempi di specifica scritti a mano e gli altri 10 sono una singola scena di certificazione esportata da un solo software. Non abbiamo alcun file IFC4.3 di un progetto reale.

Il corpus è anche datato. Dei 251 file testati con una data di esportazione leggibile, 190 sono stati esportati prima del 2017, 31 tra il 2017 e il 2024 e 30 sono la scena di certificazione del 2026. I file IFC pubblici tendono a essere quelli che qualcuno ha condiviso anni fa. Tenetelo presente leggendo le lezioni che seguono: gli esportatori più recenti risolvono alcuni di questi problemi, e altri dipendono da come si costruiscono i modelli, non dall'esportatore.

## Lezione 1: alcuni file non sono affatto IFC utilizzabili

Cinque file non si potevano leggere a causa di errori di sintassi STEP. Altrove nel catalogo abbiamo trovato un puntatore del controllo di versione salvato al posto del modello e file il cui nome indicava un software di authoring mentre l'intestazione ne nominava un altro.

Che cosa fare: non fidarsi mai del nome del file. L'intestazione (le prime righe del file) indica lo schema e, di solito, l'applicazione e la versione che lo ha scritto. boqlet controlla i primi byte e l'intestazione all'arrivo di un file, e un file che non è IFC, usa uno schema non supportato o non è leggibile fallisce con un motivo chiaro invece di produrre un computo vuoto.

## Lezione 2: gli schemi vecchi sono ancora in circolazione

47 file usano schemi precedenti a IFC2x3: 23 IFC 2.0, 8 IFC2x e 16 IFC2x2. Il nostro lettore, come la libreria open source su cui si basa, legge solo IFC2x3, IFC4 e IFC4.3.

È improbabile ricevere IFC2x2 in un nuovo progetto, ma gli archivi e gli interventi di ristrutturazione li riportano a galla. La soluzione sta a monte: aprire il modello sorgente con un software aggiornato ed esportare di nuovo.

## Lezione 3: il motore ha funzionato, i nomi no

È il risultato singolo più importante. 167 dei 309 file testati sono finiti in "richiede input", e **161 di questi erano bloccati da nomi di materiali che il dizionario non riconosceva**. Gli altri 6 erano bloccati da valori che una regola richiedeva e che il file non conteneva. Nei 167 file c'erano 1.209 domande bloccanti, circa sette per file.

Escludendo gli esempi di specifica scritti a mano e la scena di certificazione, e considerando solo i file di progetti reali, 154 su 228 richiedevano input.

I nomi si distribuivano in alcuni gruppi:

- **Nomi in lingua locale.** Nomi di materiali in olandese, tedesco e norvegese costituivano la maggior parte di ciò che restava, insieme a nomi in altri alfabeti.
- **Segnaposto.** In almeno 62 file c'era un segnaposto tra i nomi bloccanti: "Default", "Undefined/Undefined", `<Unnamed>`, "Name of the material used for the wall" o la parola locale per "vuoto".
- **Codici interni e nomi di prodotto.** Nomi di layer con la numerazione di uno studio, il nome di prodotto di un fabbricante, un colore o un materiale di rendering come "Matte".

Nulla di tutto ciò è un errore del file in senso stretto. L'IFC standardizza la classe di un elemento, non le parole del suo nome. Ma un computo non può prezzare "Default", e un software che associa in silenzio un nome sconosciuto all'ipotesi più vicina produce numeri che nessuno può difendere. Noi trattiamo un nome sconosciuto come una domanda, a cui si risponde una volta e che viene ricordata, e abbiamo aggiunto dizionari per diverse lingue oltre a quello inglese. Nel motore attuale, i nomi che il dizionario riconosce come segnaposto, come "Default", vengono comunque chiesti ma non bloccano il computo.

## Lezione 4: elementi senza materiali o senza geometria

Il controllo dei dati in ingresso del motore viene eseguito su ogni file prima di misurare qualsiasi cosa. Nei file testati ha rilevato:

| Controllo | File | Elementi |
|---|---:|---:|
| L'elemento non ha materiale | 65 | 11.156 |
| L'elemento non ha geometria del corpo | 77 | 8.575 |

Un elemento senza materiale può comunque essere contato e spesso misurato, ma qualsiasi regola che selezioni per materiale (calcestruzzo, muratura, legno) non riesce a collocarlo. Un elemento senza geometria può essere misurato solo a partire dalle quantità scritte dall'esportatore e, se non ce ne sono, la voce resta segnalata.

Gli elementi senza materiale provengono spesso da collegamenti in acciaio, oggetti generici e famiglie a cui non è mai stato assegnato un materiale. Quelli senza geometria sono spesso segnaposto, assemblaggi le cui parti stanno nel modello di un'altra disciplina, o oggetti di annotazione esportati come elementi edilizi.

## Lezione 5: non fidarsi di un solo numero

Il controllo confronta anche ciò che dichiara il software di authoring con ciò che dice la geometria:

| Controllo | File | Elementi |
|---|---:|---:|
| Il volume dichiarato differisce dalla geometria per più dell'1% | 50 | 10.742 |
| Mesh con orientamento incoerente delle facce (riparata prima di misurare) | 66 | 188 |
| Mesh non chiusa (volume geometrico inaffidabile) | 115 | 390 |

Non ogni differenza è un errore. Un volume dichiarato tiene di solito conto dei giunti, mentre la geometria grezza conta la sovrapposizione dove due muri si incontrano, quindi piccole differenze sono attese. Ma il duplex di riferimento ha mostrato come appaiono quelle grandi: un muro divisorio tra unità la cui mesh aveva un orientamento incoerente misurava 433 m³ grezzi e 25,83 m³ una volta riparato. Un altro esempio pubblico che usiamo nei test dichiara ogni volume di solaio mille volte troppo grande, un errore di unità nell'esportazione.

Per questo boqlet conserva entrambi i numeri. Il valore dichiarato viene usato quando è plausibile; la geometria viene usata quando il valore dichiarato è chiaramente errato; una differenza oltre la soglia dello studio diventa una domanda; e ogni valore adottato registra la propria provenienza.

## Lezione 6: proxy, dati appiattiti e quantity set mancanti

Il catalogo non li conteggia per file, ma si sono presentati abbastanza spesso da meritare una citazione:

- **Proxy.** Le infrastrutture esportate in IFC2x3 o IFC4 arrivano come proxy generici all'interno di un "edificio", perché quegli schemi non hanno classi per strade e ferrovie. Solo IFC4.3 le prevede. Molti modelli di edifici esportano anche arredi, apparecchi e oggetti di sistemazione esterna come proxy.
- **Esportazioni appiattite.** Un software 4D ha esportato un modello di progetto senza materiali, senza tipi e con tutti i property set schiacciati in uno solo. Il motore oggi rilegge un set di questo tipo nei set che nomina, ma nessun computo può recuperare un tipo che non è mai stato scritto.
- **Nessun quantity set.** Alcuni file, compreso il duplex di riferimento, non contengono alcuna quantità base IFC, solo i valori di proprietà del software di authoring. Il motore allora misura dalla geometria e usa i valori del software come controllo incrociato. Per sapere che cosa contengono le quantità base, vedere [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## Che cosa questo corpus non dice

- **Accuratezza.** Nessun file del corpus è accompagnato da un computo metrico professionale. Girare senza errori non equivale a misurare correttamente.
- **Versioni recenti dei software.** Niente dalle ultime versioni dei principali software di progettazione, niente da software open source nativi IFC.
- **Modelli grandi.** I file oltre i 60 MB non sono stati elaborati in questo passaggio.
- **Federazione su larga scala.** Architettura e strutture sono state combinate solo su due coppie reali; nessun modello impiantistico è stato federato.

Pubblichiamo i limiti perché stabiliscono fino a che punto ci si può affidare ai risultati.

## Una breve lista di controllo per il prossimo export

1. Esportare IFC2x3 o IFC4 da una versione aggiornata del software, e usare la stessa impostazione per ogni versione del modello.
2. Aprire il file in un visualizzatore prima di inviarlo e leggerne l'intestazione: schema, applicazione, versione.
3. Assegnare un materiale a ogni elemento e sostituire i segnaposto come "Default" prima dell'export.
4. Mantenere coerenti i nomi di materiali e tipi all'interno del progetto, nella lingua in cui lavora lo studio.
5. Attivare le quantità base se l'esportatore le offre.
6. Evitare i proxy dove esiste una classe IFC appropriata.

Le impostazioni specifiche dei singoli software sono trattate in [esportazione IFC da Revit per le quantità](/blog/revit-ifc-export-for-quantities) e [traduttore IFC di Archicad per le quantità](/blog/archicad-ifc-translator-for-quantities).

## Conclusione

Lo schema su 309 file è coerente: leggere il file raramente è la parte difficile. La parte difficile è ciò che il file non dice, come un materiale sconosciuto, un valore mancante o due numeri in disaccordo. boqlet è costruito attorno a questo: riferisce ciò che ha trovato, chiede ciò che non può decidere e ricorda la risposta per la versione successiva del modello. Maggiori informazioni sul funzionamento sono nel [blog](/blog), e i piani sono nella [pagina dei prezzi](/pricing).
