---
title: IFC-Basismengen erklärt - was Qto-Sets enthalten und wann man ihnen trauen kann
description: Was die Qto-Sets für Wände, Decken, Balken, Stützen, Türen, Fenster, Beläge und Räume enthalten und wann man ihnen mehr traut als der Geometrie.
date: 2026-12-15
key: ifc-base-quantities-explained
tags: [ifc, quantities, base-quantities, qto]
---

Öffnen Sie die Eigenschaften einer Wand in einem IFC-Viewer, finden Sie womöglich eine Gruppe `Qto_WallBaseQuantities` mit Länge, Höhe, einigen Flächen und einem Volumen. Es ist verlockend, diese Zahlen direkt in ein Leistungsverzeichnis zu übernehmen. Manchmal ist das genau richtig. Manchmal fehlt das Set, ist halb leer oder um den Faktor tausend falsch.

Dieser Artikel erklärt, was Basismengen sind, was die Sets für die Klassen enthalten, die eine Mengenermittlung am häufigsten braucht, und wie Sie entscheiden, wann Sie ihnen trauen und wann Sie stattdessen die Geometrie messen.

## Was Basismengen sind

IFC trennt zwei Arten von Elementdaten:

- **Property Sets** (`IfcPropertySet`) beschreiben, was ein Element ist: `IsExternal`, `LoadBearing`, Feuerwiderstand, ein Hersteller.
- **Mengensets** (`IfcElementQuantity`) beschreiben, wie viel davon vorhanden ist: Längen, Flächen, Volumen, Stückzahlen, Gewichte.

Beide werden über `IfcRelDefinesByProperties` an ein Element gehängt. Jeder Wert in einem Mengenset ist eine typisierte Menge: `IfcQuantityLength`, `IfcQuantityArea`, `IfcQuantityVolume`, `IfcQuantityCount`, `IfcQuantityWeight` oder `IfcQuantityTime`. Die Werte verwenden die Einheiten des Projekts, sofern eine Menge nicht ihre eigene benennt.

**Basismengen** sind die Standardmengensets, die buildingSMART für jede Klasse definiert. In IFC4 heißen sie `Qto_<Class>BaseQuantities`, zum Beispiel `Qto_WallBaseQuantities` oder `Qto_SpaceBaseQuantities`. In IFC2x3-Dateien lautet die übliche Konvention schlicht `BaseQuantities`, mit derselben Idee und ähnlichen Mengennamen.

Zwei Eigenschaften von Basismengen wiegen schwerer als jeder einzelne Wert:

1. **Sie werden vom Exporter berechnet.** Das Autorenwerkzeug schreibt sie beim Export aus seinem eigenen Modell. Die IFC-Datei rechnet nichts; ein Viewer zeigt nur an, was geschrieben wurde.
2. **Sie sind methodenneutral.** Die IFC-Dokumentation definiert sie unabhängig von jeder Messmethode. Eine `NetSideArea` ist nicht „die Wandfläche nach Ihren Regeln“, sondern ein Rohmaß, das Ihre Regeln verwenden können oder nicht.

Autorenwerkzeuge können neben oder statt der Standardsets auch eigene Mengensets schreiben, etwa als Property Sets exportierte Revit-Parametergruppen oder das eigene Mengenset von Archicad mit Namen in der Sprache der Installation. Sie können nützlich sein, aber jedes Werkzeug definiert sie auf seine Weise.

## Was die gängigen Sets enthalten

Die folgenden Mengen sind die in den IFC4-Sets definierten. Exporter schreiben einige, alle oder keine davon.

| Klasse | Mengenset | Typische Mengen | Worauf zu achten ist |
|---|---|---|---|
| `IfcWall` | `Qto_WallBaseQuantities` | Length, Width, Height, GrossSideArea, NetSideArea, GrossFootprintArea, NetFootprintArea, GrossVolume, NetVolume | Seitenflächen liegen auf der Mittelebene, nicht auf einer Seite; Anschlüsse bestimmen die Länge |
| `IfcSlab` | `Qto_SlabBaseQuantities` | Width (meist die Dicke), Perimeter, GrossArea, NetArea, GrossVolume, NetVolume | Welche Fläche gemeint ist; ob der Umfang die Ränder von Öffnungen einschließt |
| `IfcBeam` | `Qto_BeamBaseQuantities` | Length, CrossSectionArea, OuterSurfaceArea, GrossSurfaceArea, NetSurfaceArea, GrossVolume, NetVolume, Gewichte | Zuschnittlänge gegenüber statischer Länge; Gewicht setzt eine Dichte voraus |
| `IfcColumn` | `Qto_ColumnBaseQuantities` | Wie bei Balken | Höhe des Körpers gegenüber dem Abstand zwischen den Ebenen |
| `IfcDoor` | `Qto_DoorBaseQuantities` | Width, Height, Perimeter, Area | Nennmaß gegenüber der Öffnung, die sie füllt |
| `IfcWindow` | `Qto_WindowBaseQuantities` | Width, Height, Perimeter, Area | Wie bei Türen |
| `IfcCovering` | `Qto_CoveringBaseQuantities` | Width (Dicke), GrossArea, NetArea | Viele Oberflächen sind gar nicht als Beläge modelliert |
| `IfcSpace` | `Qto_SpaceBaseQuantities` | Height, GrossFloorArea, NetFloorArea, GrossWallArea, NetWallArea, GrossCeilingArea, NetCeilingArea, GrossPerimeter, NetPerimeter, GrossVolume, NetVolume | Bis zu welcher Begrenzung der Raum gemessen ist |

### Wände

Wandmengen sind am besten unterstützt und am meisten umstritten. Die Seitenflächen sind auf der Mittelebene der Wand definiert, sodass die Fläche keiner der beiden Seiten im Set steht. An Ecken entscheidet der Anschluss des Autorenwerkzeugs, welche Wand die Überlappung besitzt, und das verschiebt Länge und Volumen. Öffnungen machen den Unterschied zwischen brutto und netto, und Exporter sind sich nicht einig, welche Öffnungen zählen. Die Einzelheiten und ein Rechenbeispiel stehen in [Brutto- und Netto-Wandfläche aus IFC](/blog/gross-vs-net-wall-area-ifc).

### Decken

Die Deckenfläche sollte eine grundrissähnliche Fläche der Decke sein. In der Praxis gehört sie zu den Werten, die man am ehesten prüfen sollte: In einem von uns getesteten Revit-IFC4-Export war die `NetArea` jeder Decke ihre gesamte Oberfläche (oben, unten und Ränder), mehr als das Doppelte der Grundrissfläche. Der Umfang ist für Randschalung nützlich, aber nicht immer ist klar, ob er die Ränder von Öffnungen einschließt. Geneigte und verwundene Decken machen „Fläche“ mehrdeutig: wahre Oberfläche oder Grundrissprojektion.

### Balken und Stützen

Längen sind die Hauptmenge bei Stahl und Holz, Volumen bei Beton. Autorenwerkzeuge führen für einen Balken oft zwei Längen: die physische (Zuschnitt-)Länge des Körpers und die statische Länge zwischen den Knoten. Exporter tragen nicht alle dieselbe in `Length` ein, prüfen Sie daher, welche angekommen ist. Gewichte erscheinen nur, wo der Exporter die Dichte des Materials kennt, und die nominelle Masse je Meter eines Stahlprofils ist nicht dasselbe wie Volumen mal Dichte. Nach Geschossen geteilte Stützen werden zu je einem Element pro Geschoss, jedes mit eigener Länge.

### Türen und Fenster

Breite und Höhe sind meist das Nennmaß der Tür oder des Fensters. Das passt zum Zählen und Beschreiben von Einheiten, ist aber nicht immer die Größe der Rohbauöffnung, die man von der Wand abzieht. Für Abzüge verwenden Sie, wo vorhanden, die eigenen Maße des Öffnungselements (in IFC4 `Qto_OpeningElementBaseQuantities`).

### Beläge

`IfcCovering` ist für Oberflächen gedacht: Bodenbeläge, Decken, Bekleidungen, Wandverkleidungen. Viele Modelle verwenden es nicht. Bodenbeläge werden oft als dünne Decken modelliert, Wandbeläge als dünne Wände, und Deckenverkleidungen sind womöglich die einzigen Beläge in der Datei. Die Belagsmengen decken dann nur einen Teil der Oberflächen ab, der Rest muss über Material oder Typ gefunden werden.

### Räume

Raummengen treiben Boden-, Decken- und Wandbeläge je Raum. Der Haken ist die Begrenzung: Ein Raum, der bis zur Innenseite der Wände, bis zu deren Mittellinie oder bis zum Kern gemessen wird, ergibt unterschiedliche Flächen. In Revit etwa folgt die Raumfläche einer Projekteinstellung (an Wandfertigoberfläche, Mitte, Kern und so weiter), sodass eine gemeldete Raumfläche nicht zum Körper des Raums passen muss. Die Raumhöhe bestimmt Wand- und Deckenflächen, und ein Raum ohne ordentliche Höhe hat kein brauchbares Volumen.

## Vom Exporter gelieferte Werte gegenüber aus der Geometrie berechneten

Jedes Element mit Körper lässt sich auch aus seiner Geometrie messen: das Volumen des Körpers, seine Flächen, seine Bounding Box. Beide Quellen weichen oft voneinander ab, aus nachvollziehbaren Gründen.

| Ursache | Wirkung |
|---|---|
| Anschlüsse | Das Autorenwerkzeug weiß, welches Element einen Anschluss besitzt; überlappende Körper in der Datei können dasselbe Volumen doppelt zählen |
| Öffnungen und Nischen | Gemeldete Nettowerte berücksichtigen Nischen und Randausschnitte möglicherweise oder nicht; die Geometrie zeigt, was ausgeschnitten wurde, ohne zu sagen, warum |
| Schichten | Gemeldete Werte beschreiben das ganze Element; Mengen je Schicht müssen berechnet werden |
| Geometriequalität | Offene oder sich selbst schneidende Netze liefern unzuverlässige Volumen; entlang der Weltachsen gemessene Geometrie liest gedrehte Elemente falsch |
| Einheiten | Ein Wert in der falschen Einheit kann um den Faktor 1.000 oder 1.000.000 danebenliegen; wir haben eine Datei gesehen, in der jedes Deckenvolumen tausendfach zu groß angegeben war |
| Definitionen | Jeder Exporter legt die IFC-Definitionen aus, manchmal anders als der nächste |
| Aggregate | Ein Dach aus Platten oder eine Treppe aus Läufen kann Mengen am übergeordneten Element, an den Teilen oder an beiden tragen |

Keine Quelle gewinnt überall. Gemeldete Volumen sind an Anschlüssen oft zuverlässiger, weil das Autorenwerkzeug sie aufgelöst hat. Die Geometrie ist zuverlässiger, wenn der gemeldete Wert fehlt, unplausibel ist oder anders definiert ist, als Sie ihn brauchen, zum Beispiel eine Seitenfläche statt einer Mittelebenenfläche.

## Wann man ihnen trauen kann

Ein praktisches Vorgehen, Element für Element:

1. **Den gemeldeten Wert verwenden, wenn er vorhanden ist und innerhalb einer von Ihnen gesetzten Toleranz zur Geometrie passt.** Übereinstimmung ist der stärkste Beleg, den Sie bekommen.
2. **Die Geometrie bevorzugen, wenn der gemeldete Wert fehlt oder unmöglich ist**: eine Nettofläche größer als die Bruttofläche, ein Verhältnis zur Geometrie nahe 1.000, eine Tür breiter als die Wand.
3. **Anhalten und entscheiden, wenn beide über die Toleranz hinaus abweichen.** Sehen Sie sich das Element an. Ist es ein Anschluss, eine Nische, eine geneigte Oberkante, ein Fehler des Exporters? Treffen Sie die Entscheidung einmal je Elementtyp, nicht einmal je Element, und halten Sie sie fest.
4. **Nie stillschweigend mischen.** Was immer Sie verwenden, vermerken Sie die Quelle neben der Menge, damit jemand, der sie prüft, die Zahl zurückverfolgen kann.

Kurze Prüfungen, die die meisten Probleme finden:

- `NetVolume` / `Width` gegen `NetSideArea` bei geraden Wänden.
- `Length` x `Height` gegen `GrossSideArea`.
- `NetArea` der Decke gegen den Grundrissumriss der Decke.
- Summen je Geschoss gegen eine aus dem Autorenwerkzeug exportierte Bauteilliste.
- Eine Handvoll Elemente jeder Klasse im Viewer öffnen, bevor das ganze Modell gemessen wird.

Zur Exportseite siehe [Revit-IFC-Exporteinstellungen für Mengen](/blog/revit-ifc-export-for-quantities) und [Archicad-IFC-Translator-Einstellungen](/blog/archicad-ifc-translator-for-quantities).

## Wie es weitergeht

boqlet folgt diesem Vorgehen: Es liest zuerst die `Qto_`-Sets, danach das generische `BaseQuantities` und werkzeugspezifische Sets, misst die Geometrie jedes Elements und stellt eine Rückfrage, wenn beide über eine Schwelle hinaus abweichen, die Ihr Büro festlegt. Jede übernommene Zahl hält fest, ob sie aus der Datei, aus der Geometrie oder aus der Entscheidung einer Person stammt. Weitere Artikel finden Sie im [Blog](/blog).
