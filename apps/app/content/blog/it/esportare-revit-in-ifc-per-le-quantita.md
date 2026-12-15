---
title: Come esportare Revit in IFC senza perdere le quantità
description: Le impostazioni di esportazione IFC di Revit che decidono cosa si può misurare, da exporter e versione IFC a quantità base, fasi, locali e classi.
date: 2026-12-15
key: revit-ifc-export-for-quantities
tags: [ifc, revit, export, quantities]
---

Un modello Revit può contenere tutto ciò che serve a un computo delle quantità e produrre comunque un file IFC che si misura male. Le pareti arrivano senza aree, gli arredi diventano proxy anonimi, un pilastro strutturale compare due volte e i locali mancano perché nessuno ha indicato la loro altezza. Quasi tutto questo si decide nella configurazione dell'esportazione, non nel modello.

Di seguito le impostazioni che contano per le quantità, nell'ordine in cui le si incontra, e una lista di controllo finale. I nomi delle opzioni cambiano tra le versioni di Revit e dell'exporter: dove l'etichetta varia, descriviamo cosa cercare invece di citarla.

## Exporter integrato o open source

Revit include un exporter IFC. Autodesk pubblica l'exporter anche come progetto open source; l'installazione di una versione più recente sostituisce la finestra di esportazione. Queste versioni escono tra un rilascio di Revit e l'altro, quindi le correzioni a classi, set di proprietà e quantità possono raggiungervi prima.

Per le quantità conta meno quale scegliete che il fatto che tutti nel progetto usino la **stessa versione dell'exporter** e la **stessa configurazione salvata**:

- Due versioni dell'exporter possono produrre classi, set di proprietà e valori diversi per la stessa parete.
- Salvate la configurazione come impostazione con nome e tenetela nel template di progetto.
- Comunicate al destinatario le versioni di Revit e dell'exporter usate. Anche l'intestazione del file IFC registra l'applicazione che lo ha scritto.

## Versione IFC e model view definition

La versione IFC (schema) e la model view definition (MVD) stabiliscono insieme quali geometrie e dati il file può contenere. Le scelte più comuni nelle versioni recenti di Revit:

| Scelta | Geometria | Uso tipico | Cosa controllare per le quantità |
|---|---|---|---|
| IFC2x3 Coordination View 2.0 | Estrusioni, solidi, aperture come oggetti di svuotamento separati | Coordinamento, ancora il più supportato | Le quantità base sono spesso in un set chiamato `BaseQuantities` e non con un nome `Qto_` |
| IFC4 Reference View | Per lo più mesh triangolate ed estrusioni semplici; aperture già tagliate | Visualizzazione, clash detection, riferimento | La geometria è una forma finita, non parametrica; verificate che gli strati dei materiali arrivino ancora |
| IFC4 Design Transfer View | Geometria parametrica più ricca | Passaggio di un modello per ulteriori modifiche | Non tutti gli strumenti riceventi lo leggono bene; provate prima di farvi affidamento |

Non esiste una risposta valida per tutti. Molti studi usano ancora IFC2x3 Coordination View 2.0 per il lavoro sulle quantità perché ogni strumento lo legge. IFC4 Reference View funziona per un computo, purché quantità base, set di proprietà e relazioni delle aperture arrivino a destinazione: lo si verifica aprendo il risultato. Scegliete una combinazione per progetto e mantenetela, così la versione 2 del modello è confrontabile con la versione 1.

## Esportare le quantità base

È l'interruttore più importante. Nella configurazione di esportazione, nella scheda che controlla i set di proprietà, c'è un'opzione per **esportare le quantità base**. Se è attiva, l'exporter scrive un `IfcElementQuantity` per ogni elemento che riesce a misurare:

- In IFC4 sono i set standard come `Qto_WallBaseQuantities`, `Qto_SlabBaseQuantities` e `Qto_SpaceBaseQuantities`.
- Nei file IFC2x3 la convenzione più diffusa è un set chiamato semplicemente `BaseQuantities`.

L'exporter calcola questi valori da sé, al momento dell'esportazione. Non sono i valori degli abachi di Revit e non tutte le classi ricevono un set completo; a seconda della versione e della MVD l'opzione può inoltre comportarsi in modo diverso. Per sapere cosa deve contenere ogni set e quanta fiducia accordargli, vedi [le quantità base IFC spiegate](/blog/ifc-base-quantities-explained).

Senza quantità base, uno strumento di computo deve misurare solo dalla geometria. Funziona con solidi puliti, ma si perdono informazioni che lo strumento di authoring conosceva, per esempio come sono stati risolti i giunti tra le pareti.

## Set di proprietà da esportare

Le quantità dicono quanto; le proprietà dicono che cosa è. Nella stessa scheda trovate le opzioni per esportare:

- **Set di proprietà IFC comuni** (`Pset_WallCommon`, `Pset_SlabCommon` e così via). Contengono `IsExternal` e `LoadBearing`, da cui dipendono spesso le regole di misurazione. Teneteli attivi e compilate i parametri Revit corrispondenti.
- **Set di proprietà Revit**. Copiano i parametri di Revit in set che prendono il nome dai gruppi di parametri (per esempio `PSet_Revit_Dimensions`): una seconda fonte per lunghezze, aree e volumi, più le informazioni sulle fasi, al prezzo di un file più grande.
- **Set di proprietà definiti dall'utente** e **mappatura dei parametri**: il modo pulito per consegnare i propri parametri condivisi, come un codice di pacchetto di lavoro, in set di proprietà con nome.
- **Abachi come set di proprietà**: comodo, ma i nomi dei set seguono quelli degli abachi e cambiano se un abaco viene rinominato.

Le informazioni sui materiali contano quanto qualsiasi quantità. I tipi di parete, solaio e tetto con stratigrafie corrette vengono esportati come set di strati di materiale, uno strato per materiale con il suo spessore. Una parete modellata come un unico strato generico chiamato "Default" non si può più suddividere in muratura, isolante e intonaco.

## Fasi, visibilità e cosa finisce nel file

Diverse impostazioni decidono quali elementi vengono esportati:

- **Fase da esportare.** Scegliete la fase che state computando. Nei lavori di ristrutturazione verificate che gli elementi esistenti e demoliti riportino i parametri di fase, così il computo può trattarli separatamente.
- **Esporta solo gli elementi visibili nella vista.** Se è attiva, i filtri della vista e le categorie nascoste limitano l'esportazione: utile per escludere il contesto, pericoloso quando qualcuno ha lasciato nascosta una categoria.
- **Opzioni di progetto.** Controllate quale opzione finisce nel file. Computare due opzioni di copertura nello stesso computo le conta entrambe.
- **Modelli collegati.** Le versioni recenti possono esportare i collegamenti come file separati o includerli. Decidete con cura; vedi sotto il problema dei duplicati.

Una buona abitudine è una vista 3D dedicata all'esportazione IFC, invece di qualunque vista fosse aperta.

## Dividere pareti e pilastri per livello

Le versioni recenti dell'exporter offrono un'opzione per dividere pareti e pilastri (in alcune versioni anche i condotti) per livello. Se è disattivata, una parete che attraversa tre piani è un solo elemento assegnato a un solo piano. Se è attiva, diventa tre elementi, uno per livello.

Per le quantità la divisione è di solito ciò che serve: i computi si redigono spesso piano per piano. Due avvertenze:

- Gli elementi divisi ricevono GlobalId propri. Se cambiate l'opzione tra una versione del modello e l'altra, ogni parete interessata sembra eliminata e ricreata, e ogni confronto tra versioni è compromesso.
- La divisione segue i livelli che l'exporter tratta come piani dell'edificio (in Revit, i livelli contrassegnati come piani). Un livello di riferimento che non è un piano non divide nulla, quindi controllate prima la configurazione dei livelli.

## Locali e spazi

I locali vengono esportati come `IfcSpace`, da cui provengono pavimenti, controsoffitti, battiscopa e finiture delle pareti per locale. Perché arrivino in uno stato utilizzabile:

- I locali devono avere un'altezza reale (limite superiore e scostamento), altrimenti il corpo dello spazio risulta piatto o manca.
- Quando si esporta da una vista 3D, cercate l'opzione per includere i locali nelle esportazioni da vista 3D; senza di essa i locali possono essere omessi.
- L'impostazione dei confini dello spazio (nessuno, 1° livello, 2° livello) controlla se il file registra quale faccia di parete delimita quale locale. I confini di secondo livello sono i più dettagliati e i più onerosi da esportare nei modelli grandi.
- L'area dei locali di Revit segue l'impostazione di calcolo di aree e volumi del progetto (alla finitura della parete, all'asse, al nucleo e così via). L'area che l'exporter scrive per uno spazio può quindi differire dall'area del solido del locale. Sappiate quale usa il vostro computo.

## Classi IFC e classificazione

Ogni elemento ha bisogno della classe IFC giusta: una parete deve essere `IfcWall`, un controsoffitto `IfcCovering`, una copertura `IfcRoof` o `IfcSlab`. Revit lo decide in base alla categoria e alle sostituzioni:

- La tabella di **mappatura delle categorie** associa ogni categoria Revit a una classe IFC. Nelle versioni recenti si raggiunge dalle opzioni di esportazione IFC. Le categorie impostate su "non esportare" scompaiono senza avviso.
- Un parametro chiamato `IfcExportAs` su una famiglia o un tipo sostituisce la classe, con `IfcExportType` per il tipo predefinito. È così che una famiglia di modello generico diventa un `IfcFooting` invece di un proxy.
- I codici di classificazione possono essere esportati come `IfcClassificationReference`. L'exporter offre impostazioni di classificazione nella scheda dei set di proprietà e le versioni recenti leggono un parametro di codice compilato per tipo. Un riferimento di classificazione è utile per raggruppare, ma non dovrebbe mai essere l'unica cosa a dire al computo che cos'è un elemento.

## Problemi frequenti

### Quantità mancanti

L'opzione delle quantità base era disattivata, l'exporter non scrive un set per quella classe, oppure l'elemento non ha una geometria solida misurabile (una famiglia solo 2D, una famiglia solo vuoto). Esportate di nuovo con l'opzione attiva e controllate in un visualizzatore alcuni elementi di ogni classe prima di inviare il file.

### Tutto è un proxy

I modelli generici, le famiglie in-place e le categorie assenti dalla mappatura vengono esportati come `IfcBuildingElementProxy`. Un proxy ha una geometria ma nessun significato: il computo può contarlo o misurarlo, ma non può sapere se è una fondazione o un mobile da cucina. Mappate la categoria oppure impostate `IfcExportAs` sul tipo.

### Elementi contati due volte tra modelli

L'architetto modella pilastri e solai strutturali come segnaposto; l'ingegnere strutturista modella quelli veri. Entrambi vengono esportati e ogni pilastro esiste ora due volte, con GlobalId diversi, quindi nulla indica che siano lo stesso oggetto. Concordate quale disciplina possiede quali elementi e lasciate fuori i segnaposto, oppure fate in modo che il computo sappia quale modello prevale. Se un'esportazione include un modello collegato che viene consegnato anche da solo, gli stessi oggetti arrivano due volte con gli stessi GlobalId.

### Aperture non dove ci si aspetta

Porte e finestre di norma creano un'apertura nella parete che le ospita. Le famiglie ospitate dalla parete senza taglio, i vuoti in-place e le aperture disegnate come solidi separati non sempre producono un `IfcOpeningElement`. Le aree nette non coincidono allora con ciò che vedete. Vedi [area lorda e netta delle pareti da IFC](/blog/gross-vs-net-wall-area-ifc).

## Lista di controllo

1. Stessa versione di Revit e dell'exporter per tutto il team; configurazione di esportazione salvata e con nome.
2. Versione IFC e MVD scelte per progetto e mantenute per ogni versione del modello.
3. Esporta quantità base: attivo.
4. Set di proprietà IFC comuni: attivi; `IsExternal` e `LoadBearing` compilati sui tipi.
5. Stratigrafie per pareti, solai e coperture con materiali reali.
6. Fase da esportare impostata sulla fase di progetto che si sta computando.
7. Una vista di esportazione dedicata; filtri di visibilità e categorie nascoste controllati.
8. Dividi pareti e pilastri per livello: deciso una volta, mai cambiato a progetto avviato.
9. Locali con altezze reali; locali inclusi nell'esportazione; confini dello spazio impostati secondo necessità.
10. Mappatura delle categorie verificata; nessuna categoria importante esportata come proxy o non esportata.
11. Proprietà degli elementi duplicati concordata tra le discipline; modelli collegati esportati una sola volta.
12. Controllo a campione: aprite il file, selezionate una parete, un solaio, una porta, un locale; verificate che set di quantità e proprietà ci siano.

## Dove porta tutto questo

Un'esportazione pulita è metà del lavoro; l'altra metà è leggerla con spirito critico. boqlet legge prima i set `Qto_`, poi il generico `BaseQuantities` e i set propri di Revit, confronta ogni valore con la geometria dell'elemento e vi pone una domanda quando non coincidono, così un'esportazione sbagliata emerge come domanda e non come errore silenzioso. Altro sulla lettura dell'IFC per le quantità nel [blog](/blog).
