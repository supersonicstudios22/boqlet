---
title: Revisioni del computo metrico senza ribattere tutto, confronto voce per voce tra due versioni del modello
description: Perché il secondo computo costa più del primo, cosa deve mostrare un report delle modifiche voce per voce e come gli id stabili conservano le decisioni.
date: 2026-12-15
key: boq-revisions-after-design-change
tags: [boq, revisions, change-report, ifc, globalid]
---

Il primo computo metrico di un progetto riceve tutta l'attenzione. Il secondo è quello in cui se ne va il tempo. Il progetto evolve, arriva un nuovo modello e qualcuno deve capire che cosa è cambiato, rimisurarlo, riapplicare ogni valutazione fatta la volta precedente e spiegare le differenze al committente. Con un nuovo modello ogni poche settimane durante la progettazione, tutto questo può ripetersi molte volte prima della gara.

Questo articolo esamina perché le revisioni sono costose, che cosa mostra un buon report delle modifiche, come le decisioni possano sopravvivere a una nuova versione del modello e dove l'identità stabile degli elementi aiuta e dove invece tradisce.

## Perché il secondo computo è quello costoso

Un primo computo delle quantità è lento ma lineare: si misura tutto, si decide tutto una volta sola. Una revisione è più difficile per tre ragioni.

1. **Bisogna trovare la modifica prima di poterla misurare.** I progettisti raramente inviano un elenco preciso di ciò che si è spostato. "Layout aggiornati ai livelli 2 e 3" non è un elenco.
2. **Ogni valutazione precedente va rifatta.** Che materiale intendeva un nome di layer sconosciuto, quale muro appartiene allo strutturista, quale voce il committente ha chiesto di escludere. Se queste decisioni stavano nella testa di qualcuno o in un foglio di calcolo accanto al computo, vengono ribattute o dimenticate.
3. **Qualcuno chiederà perché il totale è cambiato.** Un committente o un responsabile dei costi vuole vedere da dove vengono 14 m² di facciata in più, non solo che il numero è diverso.

Uno strumento che rigenera il computo dal nuovo modello risolve solo la prima metà del punto 1. Il resto richiede il confronto tra la versione vecchia e quella nuova, e le decisioni conservate fuori dal modello.

## Che cosa deve mostrare un report delle modifiche voce per voce

Un report delle modifiche utile risponde a quattro domande per ogni voce: è nuova, eliminata, modificata o invariata; di quanto; perché; e quali elementi ci sono dietro.

### Il riepilogo

In alto, i conteggi:

- voci aggiunte, rimosse, modificate e invariate;
- elementi aggiunti, rimossi e modificati, per modello;
- domande nuove e domande risolte;
- dati in ingresso che differiscono tra le due elaborazioni (una nuova versione del modello, una diversa versione dell'insieme di regole, una nuova classificazione);
- quante piccole modifiche nasconde una soglia.

Quest'ultimo punto conta. Un nuovo export sposta spesso centinaia di voci di una frazione di punto percentuale: arrotondamenti, un muro riconnesso, una mesh leggermente diversa. Una soglia (boqlet usa per impostazione predefinita l'1%, con un clic per mostrare tutto) mantiene leggibile il report senza fingere che quelle modifiche non siano avvenute.

### La tabella delle voci

Raggruppata come il computo, ogni voce mostra il tipo di modifica, la quantità prima e dopo, la differenza e la percentuale, e la causa. Le cause che boqlet registra sono:

| Causa | Significato |
|---|---|
| Elementi aggiunti | Nuovi elementi alimentano ora questa voce |
| Elementi rimossi | Gli elementi che alimentavano questa voce non ci sono più |
| Elementi modificati | Gli stessi elementi, misurati diversamente (dimensione, materiale, tipo) |
| Regole modificate | Le regole di misurazione sono cambiate tra le due elaborazioni |
| Decisione modificata | La risposta a una domanda è cambiata |
| Modifica della voce | È cambiata la modifica fatta da una persona alla voce |

Una voce può avere più cause. Il punto è che "+14,24 m²" non resta mai da solo.

### La tabella degli elementi

Dietro le voci c'è un elenco di elementi: GlobalId, modello, tipo di modifica, quali campi sono cambiati e quali voci ciascuno influenza. Nella vista 3D la stessa informazione appare come colore: elementi aggiunti, modificati e rimossi mostrati come fantasmi della versione precedente. Facendo clic su un elemento modificato si elencano le sue voci di entrambe le elaborazioni con prima, dopo e differenza.

## Un esempio pratico

Una revisione illustrativa di un piccolo edificio residenziale. La versione A era stata salvata per una verifica dei costi; poi l'architetto ha spostato un tramezzo, ingrandito due finestre, aggiunto una porta e due lucernari. Il report delle modifiche rispetto alla versione A potrebbe essere:

| Voce | Unità | Modifica | Versione A | Ora | Δ | Δ % | Cause |
|---|---|---|---:|---:|---:|---:|---|
| Muro esterno, mattoni su blocchi | m² | modificata | 267,16 | 263,86 | −3,30 | −1,2% | Elementi modificati |
| Tramezzo interno, 100 mm | m² | modificata | 412,60 | 398,10 | −14,50 | −3,5% | Elementi rimossi, elementi modificati |
| Tinteggiatura su cartongesso | m² | modificata | 712,68 | 683,68 | −29,00 | −4,1% | Elementi rimossi, elementi modificati |
| Porte, a battente singolo, 900 mm | nr | modificata | 14 | 15 | +1 | +7,1% | Elementi aggiunti |
| Lucernario, 600 × 600 mm | nr | aggiunta | | 2 | +2 | | Elementi aggiunti |

Alcune cose da leggere in questa tabella:

- Il numero di finestre non è cambiato, quindi non compare alcuna voce per le finestre. Le due finestre ingrandite appaiono nella tabella degli elementi come modificate, e la voce del muro ne mostra l'effetto: le aperture più grandi sono state sottratte dalla superficie del muro.
- La voce della tinteggiatura è variata il doppio di quella del tramezzo, perché la tinteggiatura si misura su entrambe le facce.
- La voce del lucernario è nuova. Se la versione A aveva un accantonamento manuale per i lucernari, ora ci sono due voci per la stessa cosa, e il report è il luogo in cui accorgersene.
- Ogni voce che non è cambiata è contata nel riepilogo come invariata, non ripetuta nella tabella.

Ogni numero rimanda agli elementi, quindi la conversazione con il committente riguarda due finestre e un tramezzo, non un totale.

## Portare le decisioni da una versione all'altra

La seconda metà del costo di una revisione sono le decisioni. Un buon strumento le conserva accanto al modello, mai al suo interno, e le riapplica a ogni elaborazione.

In boqlet, ogni domanda posta dal motore riceve un id costruito dal suo contenuto, non un numero casuale. Una domanda su un nome di materiale è identificata dal campo e dal nome ("material: BETON C25"), una domanda su un elemento non associato dalla sua classe IFC e dal nome del tipo, una domanda su un valore mancante dalla regola e dal GlobalId dell'elemento. La stessa situazione in una nuova versione del modello produce lo stesso id, quindi la risposta memorizzata si applica di nuovo e la domanda non viene posta due volte. Compaiono solo le domande davvero nuove.

Lo stesso vale per le modifiche. La correzione di una persona a una voce (una quantità corretta, una descrizione diversa, lo spostamento in un'altra sezione, un'esclusione) è memorizzata rispetto alla chiave della voce, costruita dalla regola che l'ha generata e dai valori per cui si suddivide. Le modifiche passano alla successiva versione di lavoro, appaiono come modifiche e compaiono nel report delle modifiche quando la loro voce è cambiata.

Due reti di sicurezza impediscono che le modifiche riportate diventino obsolete in silenzio:

- Se il modello sposta la quantità del motore di una voce di oltre lo 0,5% sotto una modifica di quantità, la modifica viene contrassegnata e vi viene chiesto se mantenerla o ripristinare il valore misurato.
- Se una voce a cui appartiene una modifica non esiste più, la modifica diventa una domanda invece di scomparire.

## Identità stabile degli elementi e relative insidie

L'abbinamento degli elementi tra due versioni del modello si basa sul GlobalId, l'id permanente che ogni elemento IFC possiede. Quando funziona, è la ragione per cui un report delle modifiche può dire "questo muro si è allungato" invece di "un muro è stato eliminato e un altro creato".

Non sempre funziona. Un GlobalId può cambiare quando:

- un elemento viene eliminato e ridisegnato invece di essere modificato;
- un muro viene diviso in due, o due vengono uniti in uno;
- gli elementi vengono copiati da un altro file o da un'altra parte del modello;
- un modello viene ricostruito o esportato da una copia scollegata;
- un esportatore o un'impostazione di esportazione non conserva gli id da un export al successivo.

Il risultato è un report pieno di elementi "rimossi" e "aggiunti" per cose che si sono semplicemente spostate. boqlet lo tiene d'occhio: quando più della metà degli elementi di un modello risulta rimossa e più della metà di quelli nuovi risulta aggiunta, il riepilogo avverte che i GlobalId sono stati probabilmente rigenerati dal software di authoring.

Vale la pena conoscere due conseguenze meno ovvie:

1. **I valori mancanti seguono l'elemento.** La risposta a "questa porta non ha larghezza; quanto vale?" appartiene al GlobalId di quella porta. Se l'id cambia, la domanda ritorna.
2. **Anche rinominare un tipo è una revisione.** Le voci sono spesso suddivise per nome del tipo, quindi rinominare "Partition 100" in "Partition 100 mm" trasforma una voce in una voce rimossa e una aggiunta, e le sue modifiche chiedono a quale appartengano. Le risposte alle domande sui nomi sono legate al nome, quindi sopravvivono a un cambio di id ma non a una ridenominazione.

La regola pratica per i team di progetto: modificare gli elementi invece di ridisegnarli, stabilire presto i nomi dei tipi e mantenere la stessa impostazione di export tra le versioni.

## Come procede una revisione in boqlet

1. Caricare il nuovo file IFC come versione successiva dello stesso modello.
2. Ogni computo costruito sulla versione precedente indica che è disponibile una nuova versione. Passare la versione di lavoro a quella nuova.
3. Generare. Le risposte e le modifiche precedenti si applicano; vengono poste solo le nuove domande.
4. Aprire la scheda Modifiche: l'elaborazione corrente confrontata con l'ultima versione salvata, con voci, elementi e vista 3D nei colori delle modifiche.
5. Salvare la versione successiva, che da quel momento è bloccata, ed esportare in Excel il report delle modifiche se il committente lo desidera.

È anche possibile confrontare due elaborazioni qualsiasi dello stesso computo, o di un altro computo del progetto, e ottenere lo stesso report.

## Conclusione

Le revisioni sono il punto in cui il tempo del computo delle quantità si perde, e in cui la fiducia si guadagna o si perde. Il lavoro che le rende poco costose è poco appariscente: id stabili, decisioni conservate accanto al modello e un report che dice che cosa è cambiato, di quanto e perché. È ciò che boqlet fa a ogni nuova versione del modello. Per vedere che cosa è incluso, consultate i [piani](/pricing), oppure leggete altro sul [blog](/blog), a partire da [what makes a bill of quantities traceable](/blog/traceable-bill-of-quantities).
