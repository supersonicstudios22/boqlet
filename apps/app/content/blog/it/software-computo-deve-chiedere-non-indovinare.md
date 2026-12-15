---
title: Perché un software di computo delle quantità deve chiedere invece di indovinare
description: Elementi ambigui, nomi sconosciuti e valori mancanti. Perché le ipotesi silenziose costano care e come le domande diventano un report di qualità del modello.
date: 2026-12-15
key: takeoff-tool-should-ask-not-guess
tags: [boq, quantities, questions, data-quality, ifc]
---

Ogni computo delle quantità basato sul modello incontra elementi su cui non sa decidere da solo. Un muro dichiara di essere spesso 550 mm e ne misura 480. Un layer si chiama "CT". Una porta non ha larghezza. Un oggetto generico sta nel modello senza classe e senza materiale. Il software ha due possibilità: scegliere qualcosa e proseguire, oppure fermarsi e chiedere.

La maggior parte degli strumenti sceglie. Sembra più veloce e il computo esce pulito. Questo articolo sostiene la tesi opposta, chiedere, e mostra come mantenere le domande abbastanza poche da ricevere risposta.

## Dove il software di computo deve scegliere

L'ambiguità in un modello non è rara né esotica. Questi sono i casi che si presentano in quasi ogni progetto.

### Due numeri per la stessa cosa

Un elemento porta spesso le proprie dimensioni due volte: una come valore scritto dal software di authoring, una come geometria. Di solito coincidono. Quando non coincidono, uno dei due è sbagliato e il software non può sapere quale senza guardare più da vicino.

In un duplex di esempio pubblico che usiamo per i test, gli strati di materiale di un muro divisorio tra unità sommano 0,55 m mentre la sua geometria misura tra 0,46 e 0,50 m. Nello stesso file, un muro dichiarato di 25,83 m³ misurava 433 m³ dalla mesh grezza, perché l'export aveva scritto le sue facce con orientamento incoerente. In un altro esempio, ogni volume di solaio era dichiarato mille volte troppo grande.

### Nomi che nessuno riconosce

L'IFC standardizza la classe di un elemento (muro, solaio, porta), non il suo nome. I nomi di materiali e tipi sono testo libero: codici interni, nomi di prodotto, abbreviazioni, lingue locali, segnaposto. "CT" potrebbe essere piastrella in ceramica, massetto cementizio o un codice interno. "Default" non è affatto un materiale.

Nella nostra elaborazione di 309 file IFC pubblici, 161 sono finiti con una domanda bloccante su un nome di materiale sconosciuto. I nomi, non la geometria, sono stati il motivo più frequente per cui un computo non poteva essere completato.

### Oggetti senza una classe appropriata

Gli oggetti proxy generici non portano alcun significato attraverso la classe. Possono essere arredi, piante, un oggetto di sistemazione esterna, una banchina stradale intera esportata da uno schema privo di classi stradali, o un segnaposto dimenticato da qualcuno. Un software che li conta tutti come "1 nr oggetto sconosciuto" sbaglia quanto uno che li scarta.

### Valori mancanti

Una regola ha bisogno della larghezza di una porta per misurare il telaio e il modello non la contiene. Il bordo di un solaio richiede un perimetro che l'esportatore non ha scritto. Una finestra non è ospitata in alcun muro, quindi non viene detratta alcuna superficie di muro.

### Due modelli, un solo elemento

Quando architettura e strutture vengono combinate, lo stesso muro o solaio compare spesso in entrambi. Contarlo due volte è il classico errore di federazione; eliminare in silenzio una delle due copie è l'errore opposto.

## Quanto costa un'ipotesi silenziosa

Un'ipotesi non è gratuita. Sposta il costo dal computo a un luogo più caro.

- **Una voce mancante è il peggior esito in una gara.** Se gli oggetti non classificati vengono scartati, il lavoro che rappresentano non viene prezzato e riaffiora più tardi come riserva o variante.
- **Un'unità sbagliata è invisibile in un totale.** Un volume di solaio mille volte troppo grande potrebbe essere evidente; un muro spesso il 20% in più non lo è, e modifica ogni quantità che ne deriva.
- **Nessuno può difendere un'ipotesi.** Quando un committente chiede perché un numero sia quello, "il software ha ipotizzato" non è una risposta.
- **Le ipotesi si ripetono.** La stessa ipotesi errata viene rifatta sulla versione successiva del modello, e su quella dopo ancora.

Chiedere costa pochi minuti, una sola volta. Indovinare non costa nulla all'inizio e qualcosa ogni volta dopo.

## Come appare il chiedere in boqlet

Il motore non scarta mai un elemento in silenzio. Tutto ciò che non può decidere diventa una domanda, e ogni domanda dice di che cosa tratta, a quali elementi si riferisce e a quali voci del computo quegli elementi contribuiscono. "Mostra in 3D" li isola nel visualizzatore.

| Domanda | Esempio | Come si risponde |
|---|---|---|
| Nome sconosciuto | Il materiale "BETON C25" su 14 elementi non è in alcun dizionario | Scegliere che cosa significa, oppure contrassegnarlo "Non rilevante" |
| Valore mancante | La porta D-12 non ha larghezza e una regola la richiede | Digitare il valore, oppure segnalare la voce |
| Non associato | 23 sedie non sono misurate da alcuna regola | Assegnare una regola, oppure escluderle |
| Contraddizione | Un muro dichiara 12,1 m³; la sua geometria ne misura 9,8 | Usare il valore dichiarato o la geometria; uno è raccomandato |
| Sovrapposizione | Muri dei modelli Architettura e Strutture occupano lo stesso posto | Mantenere quelli di un modello, oppure entrambi |
| Doppia attribuzione | Due regole misurano la superficie dello stesso solaio | Scegliere quale regola lo misura |

Alcune domande bloccano il computo finché non hanno risposta: un nome di cui una regola ha bisogno, un valore mancante che l'insieme di regole prevede di chiedere, una contraddizione oltre il limite dello studio. Altre sono informative e non bloccano mai. Uno studio decide quanto possono distanziarsi due numeri prima che gli venga chiesto (10% per impostazione predefinita) e prima che debba rispondere (50% per impostazione predefinita). Finché una contraddizione è aperta, la voce che alimenta è contrassegnata "da confermare", mai presentata come definitiva.

Quando un valore non si trova affatto, la voce resta nel computo senza quantità e con un motivo dichiarato. Una voce segnalata è visibile e contabile. Uno zero silenzioso non è né l'una né l'altra cosa.

## Le domande sono un report di qualità del modello

Un elenco di domande è anche un elenco di ciò che il modello non dice. Questo lo rende utile oltre il computo:

- I nomi sconosciuti mostrano dove la convenzione di denominazione dello studio non è seguita, o dove è passato un segnaposto.
- I valori mancanti mostrano quali famiglie o oggetti non hanno mai ricevuto i parametri di cui il computo ha bisogno.
- Le contraddizioni mostrano elementi le cui quantità dichiarate e la cui geometria non concordano, spesso segno di un problema di modellazione o di esportazione.
- Gli oggetti non associati mostrano ciò che è stato modellato come proxy o non è mai stato classificato.

Prima che venga generato qualsiasi computo, il controllo dei dati in ingresso del modello riporta già gli elementi senza materiali, senza geometria, con mesh inaffidabili o senza piano, e mostra quali nomi i dizionari del progetto non riescono a risolvere. In uno studio di progettazione proprietario del modello, questi elenchi tornano direttamente al modellatore, che spesso corregge la causa nel software di authoring più in fretta di quanto chiunque possa rispondere alla domanda. Quando il modello appartiene a qualcun altro, le domande trovano risposta nell'app e il modello non viene mai modificato.

## Ricordare la risposta

Una domanda che vale la pena porre una volta non vale la pena porla due. La differenza tra uno strumento che chiede e uno che infastidisce è la memoria.

In boqlet ogni risposta è memorizzata come decisione del progetto e applicata a ogni elaborazione, a ogni computo del progetto e a ogni nuova versione del modello. Funziona perché le domande hanno id costruiti dal loro contenuto: una domanda su un nome è identificata dal campo e dal nome, una domanda su un elemento non associato dalla classe IFC e dal nome del tipo. La stessa situazione nella versione successiva del modello produce lo stesso id, quindi la risposta memorizzata si applica e la domanda non ritorna. Una decisione la cui domanda non si presenta più viene conservata e contrassegnata come non utilizzata, non eliminata.

Le risposte possono viaggiare oltre un singolo progetto:

- **Dizionario aziendale.** Un editor della libreria può promuovere la risposta a una domanda su un nome nel dizionario dello studio, così "BETON C25" significa calcestruzzo in ogni nuovo progetto.
- **Risposte dello studio.** Una domanda mostra come hanno risposto gli altri progetti dello studio, con un clic per usare la risposta dello studio.
- **Preferenze dello studio per le contraddizioni.** Uno studio può stabilire, per quantità e classe, se prevalgano i valori dichiarati o la geometria, così le differenze di routine sono risolte per regola e comunque nominate nella tracciatura.

L'obiettivo è che ogni nuova versione del modello ponga meno domande della precedente. È una delle misure che monitoriamo nel pilota.

## Mantenere gestibile il numero di domande

Uno strumento che pone 400 domande non ha risolto nulla. Diverse scelte di progetto tengono basso il numero:

1. **Chiedere solo ciò che conta.** Un nome sconosciuto è bloccante solo se una regola o una classificazione legge quel campo. Un nome segnaposto che il dizionario riconosce viene chiesto ma non blocca mai.
2. **Una causa, una domanda.** Una superficie dichiarata derivata da uno spessore contraddetto segue la domanda sullo spessore. I proxy senza tipo sono una domanda per classe, non una per oggetto.
3. **Raggruppare le domande simili.** Le domande aperte dello stesso tipo con le stesse opzioni di risposta sono raggruppate e risolte in una volta, mentre le decisioni memorizzate restano per elemento.
4. **Rispondere in blocco.** Dieci nomi sconosciuti possono essere risolti in un colpo solo, con una sola rigenerazione.
5. **Le domande informative restano in disparte.** Le domande che non cambiano alcun numero sono ridotte sotto "Per informazione".
6. **Dizionari precaricati.** Un dizionario inglese e dizionari per diverse altre lingue risolvono i nomi comuni di materiali e tipi prima che qualcuno venga interpellato.
7. **Non bloccare il lavoro.** Una versione può essere salvata con domande bloccanti ancora aperte; porta un badge che indica quante.

## Conclusione

Chiedere non è una debolezza in un software di computo delle quantità. È l'unica risposta onesta a un modello che non dice abbastanza e, con memoria, raggruppamento e risposte valide per tutto lo studio, costa meno dell'indovinare che sostituisce. È il principio su cui è costruito boqlet: nulla scartato in silenzio, ogni decisione registrata e riutilizzata. Per l'altro lato della stessa idea, leggete [what a traceable bill of quantities is](/blog/traceable-bill-of-quantities), oppure consultate i [piani](/pricing).
