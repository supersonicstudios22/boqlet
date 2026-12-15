---
title: Brutto- und Netto-Wandfläche aus IFC - wie Öffnungen die Zahl verändern
description: Was GrossSideArea und NetSideArea bedeuten, wie IFC Öffnungen mit Wänden verknüpft, warum Exporter abweichen, und ein Rechenbeispiel zu Abzugsregeln.
date: 2026-12-15
key: gross-vs-net-wall-area-ifc
tags: [ifc, quantities, walls, openings]
---

Fragen Sie drei Personen nach der Fläche derselben Wand, und Sie können drei Antworten bekommen, alle vertretbar. Eine hat die Bruttofläche gemessen und die Fenster ignoriert. Eine hat jede Öffnung abgezogen. Eine hat nur die großen abgezogen. Kommt eine zweite Wandseite dazu, die länger ist als die erste, wächst die Streuung.

Eine IFC-Datei entscheidet das nicht für Sie. Sie enthält die Geometrie, die Öffnungen und, sofern der Exporter sie geschrieben hat, einige vorberechnete Flächen. Welche dieser Zahlen in Ihr Leistungsverzeichnis gehört, hängt von den Messregeln Ihres Büros oder Ihres Auftraggebers ab. Dieser Artikel erklärt, was IFC tatsächlich liefert, woher die Unterschiede kommen und wie Sie eine Wandfläche selbst prüfen.

## Was die IFC-Basismengen liefern

Wenn Basismengen exportiert werden, trägt eine IFC4-Wand ein `IfcElementQuantity` namens `Qto_WallBaseQuantities`. In IFC2x3-Dateien stehen dieselben Werte meist in einem Set namens `BaseQuantities`. Für Wände sind folgende Mengen definiert:

| Menge | Bedeutung (sinngemäß aus den IFC-Definitionen) |
|---|---|
| `Length` | Nennlänge der Wand entlang ihres Verlaufs |
| `Width` | Nenndicke |
| `Height` | Nennhöhe |
| `GrossFootprintArea` | Fläche im Grundriss, ohne Berücksichtigung von Öffnungen und anderen Änderungen |
| `NetFootprintArea` | Fläche im Grundriss unter Berücksichtigung von Änderungen |
| `GrossSideArea` | Fläche in der Ansicht der Mittelebene der Wand, ohne Öffnungen |
| `NetSideArea` | Fläche in der Ansicht der Mittelebene, abzüglich Öffnungen und anderer Änderungen |
| `GrossVolume` / `NetVolume` | Volumen ohne und mit Abzug von Öffnungen und Änderungen |
| `GrossWeight` / `NetWeight` | Gewicht, sofern der Exporter die Dichte kennt |

Zwei Punkte werden leicht übersehen. Erstens sind die Seitenflächen auf der **Mittelebene** der Wand definiert, nicht auf einer der beiden Seiten. Zweitens behandelt die IFC-Dokumentation Basismengen als unabhängig von der Messmethode: Sie sind Rohmaterial für eine Mengenermittlung, nicht die Antwort auf ein bestimmtes Regelwerk.

Zu den übrigen Mengensets und dazu, wie weit Sie ihnen trauen können, siehe [IFC-Basismengen erklärt](/blog/ifc-base-quantities-explained).

## Wie Öffnungen mit Wänden verknüpft sind

Der Unterschied zwischen brutto und netto sind die Öffnungen, und IFC bildet sie explizit ab:

- Ein **`IfcOpeningElement`** ist eine Aussparung: ein Volumenkörper, der vom Träger abgezogen wird.
- **`IfcRelVoidsElement`** verbindet die Trägerwand (oder -decke) mit der Öffnung, die sie durchschneidet. Von der Wand aus erreichen Sie ihre Öffnungen über die `HasOpenings`-Beziehungen der Wand.
- **`IfcRelFillsElement`** verbindet eine Öffnung mit der Tür oder dem Fenster, das sie füllt. Von der Öffnung aus erreichen Sie ihre Füllung über `HasFillings`.

Ein Fenster in einer Wand sind also drei Objekte: die Wand, eine Öffnung, die sie aussparen, und das Fenster, das die Öffnung füllt. Eine Öffnung ohne Füllung ist ein leeres Loch, etwa ein Leitungsdurchbruch oder eine Durchreiche. In IFC4 kann eine Öffnung außerdem als **Nische** (Recess, vordefinierter Typ `RECESS`) gekennzeichnet sein, eine Vertiefung, die nicht ganz durchgeht; IFC2x3-Exporte kennzeichnen sie manchmal stattdessen über einen Objekttyp.

Diese Struktur macht den regelbasierten Abzug möglich. Eine Mengenermittlung kann jede Öffnung einer Wand auflisten, ihre Größe und Füllung ansehen und je Öffnung entscheiden, ob sie abgezogen wird.

## Warum Exporter abweichen

Dieselbe Wand kann in verschiedenen Programmen mit unterschiedlichen `NetSideArea`-Werten ankommen, oder aus demselben Programm mit anderen Einstellungen. Die üblichen Gründe:

- **Welche Ebene.** Die IFC-Definition sagt Mittelebene, aber an einer Ecke ist die Außenseite länger als die Innenseite. Ein Exporter, der eine Seite oder die Bezugslinie der Wand misst, liefert eine andere Zahl.
- **Anschlüsse.** Wo zwei Wände zusammentreffen, kann nur eine die Ecke besitzen. Ob die Länge einer Wand bis zur Mittellinie der kreuzenden Wand, bis zu deren Seite oder durch die Ecke läuft, hängt davon ab, wie das Autorenwerkzeug den Anschluss aufgelöst hat.
- **Welche Öffnungen zählen.** Durchgehende Öffnungen, Nischen, Öffnungen, die den Wandrand anschneiden, und Aussparungen, die durch Geometrieoperationen statt durch Öffnungsobjekte entstanden sind, werden von Programm zu Programm unterschiedlich behandelt.
- **Höhe.** Wände, die an einem geneigten Dach ansetzen oder unter einem Unterzug enden, haben keine einheitliche Höhe, sodass `Height` x `Length` nicht mehr der Bruttofläche entspricht.
- **Vereinfachte Geometrie.** In Ansichten, die fertige, triangulierte Formen schreiben, sind die Öffnungen bereits ausgeschnitten. Schreibt der Exporter die Öffnungsobjekte und ihre Beziehungen nicht mit, lässt sich die Bruttofläche aus der Datei nicht mehr rekonstruieren.
- **Schlichte Fehler.** Ein fehlender Wert, ein veralteter Wert oder ein Einheitenfehler, der eine Fläche tausendfach zu groß macht. Pro Element sind sie selten, pro Projekt häufig genug, um eine Prüfung zu lohnen.

Nichts davon macht die exportierten Zahlen wertlos. Es bedeutet, dass sie Belege sind, die mit der Geometrie verglichen werden müssen, und keine Fakten, die man ins Leistungsverzeichnis übernimmt.

## Die Entscheidungen der Büros

Messregeln unterscheiden sich nach Land, Auftraggeber und Büro und stehen nicht in der IFC-Datei. Bei Öffnungen in Wänden tauchen immer wieder diese Entscheidungen auf:

- **Jede Öffnung abziehen**, sodass die Menge dem tatsächlich verbauten Material entspricht.
- **Nichts abziehen**, bei Leistungen, bei denen die Arbeit rund um eine Öffnung so viel kostet wie die eingesparte Fläche.
- **Nur Öffnungen über einer Größenschwelle abziehen**, und zwar vollständig. Kleine Öffnungen bleiben unberücksichtigt, weil ihre Herstellung etwa so viel kostet wie das Material, das sie sparen.
- **Nur den Teil jeder Öffnung abziehen, der über einer Schwelle liegt**, eine Variante des Vorigen.
- **Alle Öffnungen abziehen, wenn sie zusammen eine Schwelle überschreiten**, bezogen auf die jeweilige Wand.
- **Jede Seite getrennt messen** bei Oberflächen wie Putz, Verputz und Anstrich, und die Mittellinie oder das Mittel beider Seiten für die Wand selbst.
- **Laibungen hinzurechnen** (die Seiten der Öffnung) zu den Oberflächen, in der Wandtiefe oder einem Teil davon.

Die Schwellen im folgenden Beispiel sind beispielhaft. Verwenden Sie, was Ihre eigenen Regeln oder die Regeln Ihres Auftraggebers vorgeben, und halten Sie die Regel neben der Menge fest.

## Ein Rechenbeispiel

Nehmen wir eine Außenwand:

- Länge der Mittellinie 8,00 m, Höhe 3,00 m, Dicke 0,25 m.
- An beiden Enden trifft sie auf eine senkrechte Wand, die in dieselbe Richtung abknickt; die Außenseite ist daher 8,25 m lang, die Innenseite 7,75 m.
- Öffnungen: eine Tür 1,00 x 2,10 m (2,10 m²), zwei Fenster 1,20 x 1,50 m (je 1,80 m²), eine unbesetzte Leitungsöffnung 0,30 x 0,30 m (0,09 m²). Zusammen 5,79 m².

Die Bruttoseitenfläche auf der Mittelebene beträgt 8,00 x 3,00 = **24,00 m²**. Die Seiten haben 24,75 m² außen und 23,25 m² innen; ihr Mittel ist wieder 24,00 m².

Nun wenden wir verschiedene Öffnungsregeln auf die Fläche der Mittelebene an:

| Regel (beispielhaft) | Abgezogen | Wandfläche |
|---|---|---|
| Nichts abziehen | 0,00 m² | 24,00 m² |
| Jede Öffnung abziehen | 5,79 m² | 18,21 m² |
| Öffnungen über 0,5 m² vollständig abziehen | 5,70 m² | 18,30 m² |
| Nur den Teil jeder Öffnung über 0,5 m² abziehen | 4,20 m² | 19,80 m² |
| Öffnungen über 2,0 m² vollständig abziehen | 2,10 m² | 21,90 m² |

Die Zeile mit dem Teil über der Schwelle rechnet so: Die Tür trägt 2,10 − 0,50 = 1,60 m² bei, jedes Fenster 1,80 − 0,50 = 1,30 m², die Leitungsöffnung nichts, also 1,60 + 2,60 = 4,20 m².

Die Oberflächen derselben Wand, je Seite gemessen mit Abzug jeder Öffnung:

| Seite | Brutto | Öffnungen | Netto |
|---|---|---|---|
| Außenseite (Putz außen) | 24,75 m² | 5,79 m² | 18,96 m² |
| Innenseite (Putz innen) | 23,25 m² | 5,79 m² | 17,46 m² |

Und das Volumen: 24,00 x 0,25 = 6,00 m³ brutto, 18,21 x 0,25 ≈ 4,55 m³ netto, ohne Berücksichtigung dessen, welche Wand die Ecken besitzt.

Bei einer einzigen Wand reicht die „Fläche“ je nach Seite und Regel von 17,46 bis 24,75 m². Die `NetSideArea` eines Exporters wird eine dieser Zahlen sein oder etwas in ihrer Nähe. Ihr Leistungsverzeichnis braucht die, die zu Ihren Regeln passt.

## So prüfen Sie eine Wandfläche im Modell

Wenn eine Zahl falsch aussieht, prüfen Sie sie am Modell, statt einer Seite zu glauben:

1. **Das Mengenset lesen.** Die meisten IFC-Viewer zeigen Property- und Mengensets eines gewählten Elements. Notieren Sie `Length`, `Height`, `Width`, `GrossSideArea`, `NetSideArea` und `NetVolume`.
2. **Brutto gegen Länge und Höhe prüfen.** Bei einer rechteckigen Wand sollte `Length` x `Height` nahe an `GrossSideArea` liegen. Eine große Abweichung deutet auf eine geneigte Oberkante, einen Anschluss oder eine andere Ebene hin.
3. **Die Öffnungen auflisten.** Folgen Sie den Öffnungen der Wand und ihren Füllungen. Addieren Sie die Öffnungsgrößen. Beachten Sie, dass Breite und Höhe einer Tür oft ihre Nennmaße sind, nicht die Größe der Öffnung, die sie füllt; verwenden Sie daher nach Möglichkeit die Maße der Öffnung.
4. **Netto gegen Brutto prüfen.** `GrossSideArea` abzüglich der Öffnungen sollte `NetSideArea` entsprechen. Falls nicht, suchen Sie nach Nischen, Aussparungen ohne Öffnungsobjekt oder Öffnungen, die den Wandrand anschneiden.
5. **Mit dem Volumen gegenprüfen.** `NetVolume` / `Width` sollte bei einer geraden Wand konstanter Dicke nahe an `NetSideArea` liegen.

Für viele Wände auf einmal leistet ein kurzes Skript dasselbe. Mit der Open-Source-Bibliothek IfcOpenShell für Python:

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

Sortieren Sie die Ausgabe nach der Differenz zwischen brutto und netto und sehen Sie sich zuerst die Extreme an.

## Wie es weitergeht

boqlet misst die Fläche einer geraden Wand aus ihren beiden Seiten mit ausgeschnittenen Öffnungen, gleicht sie mit Volumen und Dicke ab und hält jede Öffnung mit ihrer Wand verknüpft, sodass die Abzugsregel eine Einstellung ist, die Ihr Büro wählt, und nicht das, was der Exporter entschieden hat. Jede Position des Leistungsverzeichnisses zeigt ihre Formel, die verwendeten Werte und die Wände dahinter. Wenn Sie so eine Mengenermittlung wollen, sehen Sie sich die [Tarife](/pricing) an.
