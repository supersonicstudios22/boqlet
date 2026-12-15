---
title: Che cos'è un computo metrico tracciabile e come difendere un numero in 30 secondi
description: Formula, valori ed elementi dietro ogni voce. Cosa rende tracciabile un computo, perché le regole sono dati dello studio, con revisione e condivisione.
date: 2026-12-15
key: traceable-bill-of-quantities
tags: [boq, traceability, review, quantities]
---

Prima o poi qualcuno indica una cella e chiede: "Da dove vengono 412,6 m²?" Può essere un committente, un responsabile dei costi, un'impresa che prezza la gara o un collega che controlla il lavoro prima che esca. Se la risposta richiede un pomeriggio di ricerche tra un modello e un foglio di calcolo, il numero non è davvero difendibile, per quanto accuratamente sia stato misurato.

Un computo metrico tracciabile è uno in cui quella domanda ha una risposta rapida per ogni voce. Questo articolo descrive che cosa significa in pratica, che cosa serve per ottenerlo e come si integra con revisione, approvazione e condivisione.

## Che cosa significa "tracciabile"

Una voce di un computo è tracciabile quando si può vedere, senza chiedere a nessuno:

1. **La formula.** Come è stata calcolata la quantità, in parole che un revisore possa seguire: per esempio superficie di entrambe le facce, meno le aperture sopra una certa dimensione.
2. **I valori.** Ogni parametro usato dalla formula: spessori, soglie di detrazione, fattori e la provenienza di ciascuno.
3. **Gli elementi.** Quali elementi del modello alimentano la voce, quanto contribuisce ciascuno e dove si trovano nell'edificio.
4. **Le decisioni.** Su quali risposte a domande aperte si basa il numero, chi le ha date e quando.
5. **Le modifiche.** Se una persona ha cambiato il numero, quale era il valore misurato, chi lo ha modificato e perché.

La maggior parte dei computi restituisce al massimo il primo punto. Un numero in una cella Excel non porta con sé nessuno di questi elementi.

## Difendere un numero in 30 secondi

Ecco come appare il controllo di una voce quando ci sono tutti e cinque. Prendiamo una voce di muro esterno, mattoni su blocchi, 267,16 m².

**Dal secondo 0 al 10, la spiegazione.** La voce si apre con "Come viene calcolata", la tracciatura in passaggi semplici, per esempio:

> Superficie di entrambe le facce di 12 muri = 312,40 m². Meno 8 aperture superiori a 0,5 m² = −45,24 m². Risultato 267,16 m².

Ogni passaggio si espande negli elementi che copre. Ogni impostazione al suo interno, come la soglia di 0,5 m², rimanda al punto in cui l'insieme di regole dello studio la definisce.

**Dal secondo 10 al 20, gli elementi.** "Mostra in 3D" evidenzia esattamente i muri dietro la voce e rende trasparente il resto. Ogni elemento è elencato con il suo GlobalId, il suo modello, la sua quota della quantità e i dati da cui è stato misurato, ciascuno con la propria fonte: "Spessore 0,417 m, dall'insieme di strati del materiale", oppure "Volume netto 4,587 m³, dal property set del software di authoring".

**Dal secondo 20 al 30, le scelte di giudizio.** Se è stata risolta una contraddizione tra un valore dichiarato e la geometria, o è stato fornito un valore mancante, il passaggio nomina quella decisione, chi ha risposto e quando. Se qualcuno ha sovrascritto la quantità, la voce mostra la modifica, il valore del motore sottostante, chi l'ha fatta e il motivo indicato.

A quel punto la conversazione passa da "questo numero è giusto?" a "siamo d'accordo su come è stato misurato?", che è la conversazione che vale la pena fare.

## Quattro tipi di quantità, etichettati

Un computo tracciabile è onesto sulla provenienza di ogni numero. boqlet etichetta ogni voce con la sua fonte:

| Fonte | Significato | Esempio |
|---|---|---|
| Misurata | Dal modello, verificata con la geometria | Superficie del muro dalle sue facce misurate |
| Derivata | Calcolata da altre voci, con la formula mostrata | Casseratura dalla superficie del muro; tinteggiatura dalla superficie del cartongesso |
| Manuale | Aggiunta da una persona, senza un modello dietro | Allestimento del cantiere, una somma a disposizione |
| Segnalata | Non determinabile; conservata con un motivo | Una lunghezza dove il modello ha solo un conteggio |

Una voce può anche essere contrassegnata **da confermare** quando ha una quantità ma richiede un controllo: alcuni dei suoi elementi non avevano un valore, oppure una contraddizione è ancora aperta. Le voci segnalate non vengono mai scartate. Una voce mancante in una gara è peggio di una vuota con un motivo.

## Le regole di misurazione sono dati dello studio

La tracciatura ha senso solo se le regole che ci stanno dietro sono visibili e hanno un responsabile. In molti strumenti la logica di misurazione è incorporata nel software: un'idea fissa di che cosa detrarre, quale faccia misurare, quando passare da m² a m³. Quando un committente o una prassi locale la vuole diversa, si è bloccati.

In boqlet, tre cose sono dati che lo studio possiede e modifica:

- Gli **insiemi di regole** decidono come misurare: che cosa conta, come si suddividono le voci (per tipo, per piano, per layer), unità, detrazioni, arrotondamenti. Sono le impostazioni che cambiano i numeri.
- Le **classificazioni** decidono come le voci sono codificate e raggruppate, con numeri di voce e testi di voce. Non cambiano mai un numero: passare da un sistema di codici a un altro raggruppa di nuovo le stesse quantità.
- I **dizionari** decidono che cosa significano i nomi, così "BETON C25" e "Concrete - Cast in Situ" si risolvono entrambi in calcestruzzo.

Ciascuno è versionato. Lo studio modifica una bozza, ne vede l'anteprima su un modello prima di pubblicarla e pubblica una versione numerata. Ogni elaborazione memorizza le versioni esatte che ha usato, quindi modificare la Libreria domani non cambia mai un computo generato oggi. La tracciatura può sempre nominare la regola e l'impostazione che hanno prodotto un numero, ed esse sono dello studio.

## Revisione e approvazione da parte di una persona qualificata

Un computo tracciabile non è un computo certificato. Le quantità basate sul modello sono una bozza che una persona qualificata verifica e approva; il compito del software è rendere quella verifica rapida e ben informata.

In boqlet, un computo ha una versione di lavoro che viene modificata e rigenerata al variare dei modelli, e versioni salvate che sono bloccate definitivamente. Gli studi che vogliono un controllo formale possono attivare l'approvazione, nei piani che la includono:

- **Inviare in revisione** invece di salvare direttamente, scegliendo i revisori.
- La **schermata di revisione** mostra il foglio in sola lettura, le modifiche dall'ultima versione salvata, le domande aperte, ogni modifica di voce con motivo, autore e ora, le voci manuali e gli avvisi. I revisori commentano per voce o in generale.
- Il revisore **approva** oppure **richiede modifiche**. Con la regola dei quattro occhi, chi ha inviato non può approvare il proprio lavoro.
- Una volta salvata, la versione è congelata: foglio, numeri di voce ed Excel restano esattamente come erano.

Ogni modifica dei dati, da una risposta a una modifica di voce a un insieme di regole pubblicato, viene scritta in un registro di audit di sola aggiunta, con il prima e il dopo.

## Condividere con i committenti

La tracciabilità ha il massimo valore quando il lettore è esterno allo studio. Un committente o un investitore raramente ha il software di authoring o il tempo di aprire il modello, ma può seguire la spiegazione di una voce in un browser.

I link di condivisione di boqlet sono pubblici, in sola lettura e revocabili. Si aprono senza account e mostrano lo stesso foglio, il dettaglio "Come viene calcolata" e la vista 3D che vede lo studio, secondo le scelte dello studio. Lo studio decide:

- quale versione mostra il link: una versione così com'è ora, oppure sempre l'ultima salvata;
- se sono inclusi il dettaglio delle voci, la vista 3D, il registro di calcolo e un download Excel;
- se le modifiche sono mostrate come modifiche con il valore misurato;
- quando il link scade; può essere revocato in qualsiasi momento.

Domande, decisioni, motivi delle modifiche, cronologia e nomi del team non vengono mai mostrati in un link condiviso. L'export Excel può contenere un foglio Calcolo con la stessa spiegazione, e un foglio delle dimensioni elenca gli elementi di ogni voce con le loro dimensioni, come farebbero i fogli di lavoro di un computista.

## Una lista di controllo per un computo tracciabile

Qualunque strumento si usi, un revisore dovrebbe poter rispondere sì a ciascuna di queste domande per qualsiasi voce:

1. Posso vedere la formula in parole, non solo un numero?
2. Posso vedere ogni parametro e la provenienza del suo valore?
3. Posso vedere gli elementi dietro la voce e selezionarli nel modello?
4. Le quote degli elementi sommano alla quantità della voce?
5. È chiaro se la quantità è misurata, derivata, manuale o segnalata?
6. Se qualcuno ha modificato il numero, posso vedere il valore originale, chi lo ha cambiato e perché?
7. Le regole di misurazione sono scritte da qualche parte dove posso leggerle, e versionate?
8. La versione che sto guardando è bloccata, così che non possa cambiare dopo la mia approvazione?

Se anche una sola risposta è no, il numero può comunque essere corretto, ma non si può difendere rapidamente.

## Conclusione

La tracciabilità è ciò che trasforma un computo da un foglio di calcolo di cui bisogna fidarsi in un documento che si può verificare. boqlet è costruito perché ogni voce porti con sé la propria formula, i propri valori, i propri elementi e le proprie decisioni, e li conservi attraverso modifiche, revisioni e condivisione. Quando un progetto cambia, lo stesso vale per le differenze: vedere [comparing two model versions line by line](/blog/boq-revisions-after-design-change). I [piani](/pricing) mostrano che cosa include ciascuno.
