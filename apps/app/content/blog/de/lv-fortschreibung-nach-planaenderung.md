---
title: LV-Fortschreibung ohne Neueingabe, zwei Modellversionen Position für Position vergleichen
description: Warum das zweite LV teurer ist als das erste, was ein Änderungsbericht je Position zeigen sollte und wie stabile Element-IDs Entscheidungen erhalten.
date: 2026-12-15
key: boq-revisions-after-design-change
tags: [boq, revisions, change-report, ifc, globalid]
---

Das erste Leistungsverzeichnis eines Projekts bekommt die Aufmerksamkeit. Beim zweiten geht die Zeit verloren. Die Planung schreitet fort, ein neues Modell trifft ein, und jemand muss herausfinden, was sich geändert hat, es neu ermitteln, jede Entscheidung vom letzten Mal erneut anwenden und dem Auftraggeber die Unterschiede erklären. Bei einem neuen Modell alle paar Wochen während der Planung kann das vor der Ausschreibung viele Male geschehen.

Dieser Artikel zeigt, warum Fortschreibungen teuer sind, was ein guter Änderungsbericht zeigt, wie Entscheidungen eine neue Modellversion überstehen können und wo stabile Element-Identität hilft und wo sie versagt.

## Warum das zweite LV das teure ist

Die erste Mengenermittlung ist langsam, aber geradlinig: alles messen, alles einmal entscheiden. Eine Fortschreibung ist aus drei Gründen schwerer.

1. **Sie müssen die Änderung finden, bevor Sie sie messen können.** Planer schicken selten eine genaue Liste dessen, was sich bewegt hat. „Grundrisse in Ebene 2 und 3 aktualisiert" ist keine Liste.
2. **Jede frühere Einschätzung muss erneut getroffen werden.** Welches Material ein unbekannter Layername meinte, welche Wand der Tragwerksplaner verantwortet, welche Position der Auftraggeber ausschließen wollte. Lebten diese Entscheidungen im Kopf einer Person oder in einer Tabelle neben der Mengenermittlung, werden sie neu eingetippt oder vergessen.
3. **Jemand wird fragen, warum sich die Summe verschoben hat.** Ein Auftraggeber oder Kostenmanager will sehen, woher zusätzliche 14 m² Fassade kommen, nicht nur, dass die Zahl anders ist.

Ein Werkzeug, das das LV aus dem neuen Modell neu erzeugt, löst nur die erste Hälfte von Punkt 1. Der Rest verlangt, dass alte und neue Version verglichen und die Entscheidungen außerhalb des Modells aufbewahrt werden.

## Was ein Änderungsbericht je Position zeigen sollte

Ein brauchbarer Änderungsbericht beantwortet für jede Position vier Fragen: Ist sie neu, entfallen, geändert oder unverändert; um wie viel; warum; und welche Elemente stehen dahinter.

### Die Zusammenfassung

Oben stehen die Zahlen:

- hinzugekommene, entfallene, geänderte und unveränderte Positionen;
- hinzugekommene, entfallene und geänderte Elemente, je Modell;
- neue und gelöste Rückfragen;
- Eingaben, die sich zwischen den beiden Läufen unterscheiden (eine neue Modellversion, eine andere Version des Regelwerks, eine neue Klassifikation);
- wie viele kleine Änderungen eine Schwelle verbirgt.

Der letzte Punkt ist wichtig. Ein neuer Export verschiebt oft Hunderte Positionen um Bruchteile eines Prozents: Rundung, eine neu verbundene Wand, ein leicht anderes Netz. Eine Schwelle (boqlet nutzt standardmäßig 1 %, mit einem Klick zum Anzeigen von allem) hält den Bericht lesbar, ohne so zu tun, als hätte es diese Änderungen nicht gegeben.

### Die Positionstabelle

Gruppiert wie das LV zeigt jede Position die Art der Änderung, die Menge vorher und nachher, die Differenz und den Prozentwert sowie die Ursache. boqlet erfasst folgende Ursachen:

| Ursache | Bedeutung |
|---|---|
| Elemente hinzugefügt | Neue Elemente speisen jetzt diese Position |
| Elemente entfernt | Elemente, die diese Position speisten, sind weg |
| Elemente geändert | Dieselben Elemente, anders gemessen (Größe, Material, Typ) |
| Regeln geändert | Die Messregeln haben sich zwischen den Läufen geändert |
| Entscheidung geändert | Eine Antwort auf eine Rückfrage hat sich geändert |
| Positionsbearbeitung geändert | Die Bearbeitung der Position durch eine Person hat sich geändert |

Eine Position kann mehrere Ursachen haben. Entscheidend ist, dass „+14,24 m²" nie allein dasteht.

### Die Elementtabelle

Hinter den Positionen steht eine Liste von Elementen: GlobalId, Modell, Art der Änderung, welche Felder sich geändert haben und welche Positionen jedes Element betrifft. In der 3D-Ansicht erscheint dieselbe Information als Farbe: hinzugekommene, geänderte und entfernte Elemente, letztere als Geisterbild der früheren Version. Ein Klick auf ein geändertes Element listet seine Positionen aus beiden Läufen mit vorher, nachher und Differenz.

## Ein durchgerechnetes Beispiel

Eine illustrative Fortschreibung eines kleinen Wohngebäudes. Version A wurde für eine Kostenprüfung gespeichert; dann verschob der Architekt eine Trennwand, vergrößerte zwei Fenster und fügte eine Tür und zwei Dachfenster hinzu. Der Änderungsbericht gegenüber Version A könnte so lauten:

| Position | Einheit | Änderung | Version A | Jetzt | Δ | Δ % | Ursachen |
|---|---|---|---:|---:|---:|---:|---|
| Außenwand, Ziegel auf Block | m² | geändert | 267,16 | 263,86 | −3,30 | −1,2 % | Elemente geändert |
| Innenwand, 100 mm | m² | geändert | 412,60 | 398,10 | −14,50 | −3,5 % | Elemente entfernt, Elemente geändert |
| Anstrich auf Gipskarton | m² | geändert | 712,68 | 683,68 | −29,00 | −4,1 % | Elemente entfernt, Elemente geändert |
| Türen, einflügelig, 900 mm | Stk | geändert | 14 | 15 | +1 | +7,1 % | Elemente hinzugefügt |
| Dachfenster, 600 × 600 mm | Stk | neu | | 2 | +2 | | Elemente hinzugefügt |

Einiges lässt sich daraus ablesen:

- Die Zahl der Fenster hat sich nicht geändert, daher ist keine Fensterposition aufgeführt. Die beiden vergrößerten Fenster erscheinen in der Elementtabelle als geändert, und die Wandposition zeigt ihre Wirkung: Die größeren Öffnungen wurden von der Wandfläche abgezogen.
- Die Anstrichposition hat sich doppelt so stark bewegt wie die Trennwandposition, weil der Anstrich auf beiden Seiten gemessen wird.
- Die Dachfensterposition ist neu. Gab es in Version A einen manuellen Ansatz für Dachfenster, haben Sie jetzt zwei Positionen für dasselbe, und der Bericht ist der Ort, das zu bemerken.
- Jede unveränderte Position wird in der Zusammenfassung als unverändert gezählt und nicht in der Tabelle wiederholt.

Jede Zahl führt zurück zu den Elementen, sodass das Gespräch mit dem Auftraggeber um zwei Fenster und eine Trennwand geht, nicht um eine Summe.

## Entscheidungen über Versionen hinweg mitnehmen

Die zweite Hälfte der Kosten einer Fortschreibung sind Entscheidungen. Ein gutes Werkzeug bewahrt sie neben dem Modell auf, nie darin, und wendet sie bei jedem Lauf erneut an.

In boqlet erhält jede Rückfrage der Engine eine ID, die aus ihrem Inhalt gebildet wird, keine Zufallszahl. Eine Rückfrage zu einem Materialnamen wird durch Feld und Namen gekennzeichnet („material: BETON C25"), eine Rückfrage zu einem nicht zugeordneten Element durch seine IFC-Klasse und seinen Typnamen, ein fehlender Wert durch die Regel und die GlobalId des Elements. Dieselbe Situation in einer neuen Modellversion erzeugt dieselbe ID, sodass die gespeicherte Antwort wieder gilt und die Rückfrage nicht zweimal gestellt wird. Nur wirklich neue Rückfragen erscheinen.

Dasselbe gilt für Bearbeitungen. Die Änderung einer Position durch eine Person (eine korrigierte Menge, ein anderer Text, ein Verschieben in einen anderen Abschnitt, ein Ausschluss) wird unter dem Schlüssel der Position gespeichert, der aus der Regel, die sie erzeugt hat, und den Werten, nach denen sie sich aufteilt, gebildet wird. Bearbeitungen wandern in die nächste Arbeitsversion, werden als Bearbeitungen gezeigt und erscheinen im Änderungsbericht, wenn sich ihre Position geändert hat.

Zwei Sicherungen verhindern, dass übernommene Bearbeitungen unbemerkt veralten:

- Verschiebt das Modell die Engine-Menge einer Position unter einer Mengenbearbeitung um mehr als 0,5 %, wird die Bearbeitung markiert, und Sie werden gefragt, ob Sie sie behalten oder den gemessenen Wert wiederherstellen wollen.
- Existiert eine Position, zu der eine Bearbeitung gehört, nicht mehr, wird die Bearbeitung zu einer Rückfrage, statt zu verschwinden.

## Stabile Element-Identität und ihre Tücken

Das Zuordnen von Elementen zwischen zwei Modellversionen beruht auf der GlobalId, der dauerhaften ID, die jedes IFC-Element trägt. Wo es funktioniert, ist das der Grund, warum ein Änderungsbericht sagen kann „diese Wand wurde länger" statt „eine Wand wurde gelöscht und eine andere angelegt".

Es funktioniert nicht immer. Eine GlobalId kann sich ändern, wenn:

- ein Element gelöscht und neu gezeichnet statt bearbeitet wird;
- eine Wand in zwei geteilt oder zwei zu einer verbunden werden;
- Elemente aus einer anderen Datei oder einem anderen Modellteil kopiert werden;
- ein Modell neu aufgebaut oder aus einer abgelösten Kopie exportiert wird;
- ein Exporter oder eine Exporteinstellung die IDs von einem Export zum nächsten nicht beibehält.

Das Ergebnis ist ein Bericht voller „entfernter" und „hinzugefügter" Elemente für Dinge, die sich bloß verschoben haben. boqlet achtet darauf: Wurde mehr als die Hälfte der Elemente eines Modells entfernt und mehr als die Hälfte seiner neuen hinzugefügt, warnt die Zusammenfassung, dass die GlobalIds vermutlich vom Autorenwerkzeug neu erzeugt wurden.

Zwei weniger offensichtliche Folgen sind wissenswert:

1. **Fehlende Werte folgen dem Element.** Eine Antwort auf „Diese Tür hat keine Breite; welche ist es?" gehört zur GlobalId dieser Tür. Ändert sich die ID, kommt die Rückfrage wieder.
2. **Auch das Umbenennen eines Typs ist eine Fortschreibung.** Positionen werden oft nach Typnamen aufgeteilt; wird „Partition 100" in „Partition 100 mm" umbenannt, wird aus einer Position eine entfallene und eine neue, und ihre Bearbeitungen fragen, wohin sie gehören. Antworten auf Namensfragen sind am Namen verankert, überstehen also eine ID-Änderung, aber keine Umbenennung.

Die praktische Regel für Planungsteams: Elemente bearbeiten statt neu zeichnen, Typnamen früh festlegen und über alle Versionen dieselbe Exporteinstellung verwenden.

## So läuft eine Fortschreibung in boqlet

1. Laden Sie die neue IFC-Datei als nächste Version desselben Modells hoch.
2. Jedes LV, das auf der früheren Version aufbaut, zeigt an, dass eine neue Version verfügbar ist. Stellen Sie die Arbeitsversion darauf um.
3. Erzeugen. Frühere Antworten und Bearbeitungen werden angewendet; nur neue Rückfragen werden gestellt.
4. Öffnen Sie den Reiter Änderungen: der aktuelle Lauf gegenüber der zuletzt gespeicherten Version, mit Positionen, Elementen und der 3D-Ansicht in Änderungsfarben.
5. Speichern Sie die nächste Version, die ab dann gesperrt ist, und exportieren Sie den Änderungsbericht nach Excel, wenn der Auftraggeber ihn möchte.

Sie können auch zwei beliebige Läufe desselben LV oder eines anderen LV im Projekt vergleichen und erhalten denselben Bericht.

## Fazit

Bei Fortschreibungen geht die Zeit der Mengenermittlung verloren, und hier wird Vertrauen gewonnen oder verspielt. Die Arbeit, die sie günstig macht, ist unspektakulär: stabile IDs, Entscheidungen neben dem Modell und ein Bericht, der sagt, was sich geändert hat, um wie viel und warum. Genau das tut boqlet bei jeder neuen Modellversion. Was enthalten ist, zeigen die [Tarife](/pricing); mehr lesen Sie im [Blog](/blog), am besten beginnend mit [what makes a bill of quantities traceable](/blog/traceable-bill-of-quantities).
