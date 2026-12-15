---
title: Revit-IFC-Export so einstellen, dass die Mengen erhalten bleiben
description: Die Revit-IFC-Exporteinstellungen, die über die Mengenermittlung entscheiden, von Exporter und IFC-Version über Basismengen bis zur Klassenzuordnung.
date: 2026-12-15
key: revit-ifc-export-for-quantities
tags: [ifc, revit, export, quantities]
---

Ein Revit-Modell kann alles enthalten, was eine Mengenermittlung braucht, und trotzdem eine IFC-Datei erzeugen, die sich schlecht messen lässt. Wände kommen ohne Flächen an, Möbel werden zu anonymen Proxys, eine Stahlbetonstütze erscheint doppelt, und Räume fehlen, weil ihnen niemand eine Höhe gegeben hat. Fast alles davon wird in den Exporteinstellungen entschieden, nicht im Modell.

Im Folgenden die Einstellungen, die für Mengen wichtig sind, in der Reihenfolge, in der Sie ihnen begegnen, und am Ende eine Checkliste. Optionsnamen ändern sich zwischen Revit-Versionen und Exporter-Releases. Wo eine Bezeichnung abweicht, beschreiben wir daher, wonach Sie suchen müssen, statt sie wörtlich zu zitieren.

## Integrierter Exporter oder der Open-Source-Exporter

Revit bringt einen IFC-Exporter mit. Autodesk veröffentlicht den Exporter außerdem als Open-Source-Projekt; die Installation eines neueren Releases ersetzt den Exportdialog. Diese Releases erscheinen zwischen den Revit-Versionen, sodass Korrekturen an Klassen, Property Sets und Mengen Sie früher erreichen können.

Für die Mengen ist weniger entscheidend, welchen Exporter Sie wählen, als dass alle im Projekt dieselbe **Exporter-Version** und dasselbe **gespeicherte Setup** verwenden:

- Zwei Exporter-Versionen können für dieselbe Wand unterschiedliche Klassen, Property Sets und Zahlen erzeugen.
- Speichern Sie Ihre Konfiguration als benanntes Setup und legen Sie es in Ihrer Projektvorlage ab.
- Teilen Sie dem Empfänger mit, welche Revit- und Exporter-Versionen Sie verwendet haben. Auch der IFC-Header hält fest, welche Anwendung die Datei geschrieben hat.

## IFC-Version und Model View Definition

IFC-Version (Schema) und Model View Definition (MVD) legen gemeinsam fest, welche Geometrie und welche Daten die Datei enthalten darf. Die gängigen Optionen in aktuellen Revit-Versionen:

| Auswahl | Geometrie | Typischer Einsatz | Worauf es bei Mengen ankommt |
|---|---|---|---|
| IFC2x3 Coordination View 2.0 | Extrusionen, Volumenkörper, Öffnungen als eigene Aussparungsobjekte | Koordination, nach wie vor am breitesten unterstützt | Basismengen stehen oft in einem Set namens `BaseQuantities` statt unter einem `Qto_`-Namen |
| IFC4 Reference View | Überwiegend triangulierte Netze und einfache Extrusionen; Öffnungen bereits ausgeschnitten | Ansicht, Kollisionsprüfung, Referenz | Die Geometrie ist eine fertige Form, keine parametrische; prüfen Sie, ob Materialschichten noch ankommen |
| IFC4 Design Transfer View | Reichere parametrische Geometrie | Übergabe eines Modells zur Weiterbearbeitung | Nicht jedes Empfängerprogramm liest sie gut; vor dem Einsatz testen |

Eine allgemein richtige Antwort gibt es nicht. Viele Büros nutzen für die Mengenermittlung weiterhin IFC2x3 Coordination View 2.0, weil jedes Programm es liest. IFC4 Reference View funktioniert für eine Mengenermittlung, solange Basismengen, Property Sets und Öffnungsbeziehungen ankommen, was Sie durch Öffnen des Ergebnisses prüfen. Wählen Sie eine Variante pro Projekt und behalten Sie sie bei, damit sich Version 2 des Modells mit Version 1 vergleichen lässt.

## Basismengen exportieren

Dies ist der wichtigste einzelne Schalter. Im Export-Setup gibt es auf dem Reiter für die Property Sets die Option, **Basismengen zu exportieren** (Export base quantities). Ist sie aktiv, schreibt der Exporter für jedes messbare Element ein `IfcElementQuantity`:

- In IFC4 sind das die Standardsets wie `Qto_WallBaseQuantities`, `Qto_SlabBaseQuantities` und `Qto_SpaceBaseQuantities`.
- In IFC2x3-Dateien lautet die übliche Konvention schlicht `BaseQuantities`.

Der Exporter berechnet diese Werte selbst, zum Zeitpunkt des Exports. Es sind nicht die Werte aus Revit-Bauteillisten, und nicht jede Klasse erhält ein vollständiges Set; je nach Version und MVD kann sich die Option auch anders verhalten. Was die einzelnen Sets enthalten sollten und wie weit Sie ihnen trauen können, steht in [IFC-Basismengen erklärt](/blog/ifc-base-quantities-explained).

Ohne Basismengen muss ein Mengenermittlungswerkzeug allein aus der Geometrie messen. Das funktioniert bei sauberen Volumenkörpern, verliert aber Informationen, die das Autorenwerkzeug kannte, etwa wie Wandanschlüsse aufgelöst wurden.

## Property Sets, die sich zu exportieren lohnen

Mengen sagen, wie viel; Eigenschaften sagen, was es ist. Auf demselben Reiter finden Sie Optionen für den Export von:

- **Allgemeinen IFC-Property-Sets** (`Pset_WallCommon`, `Pset_SlabCommon` und so weiter). Sie enthalten `IsExternal` und `LoadBearing`, von denen Messregeln häufig abhängen. Lassen Sie diese Option aktiv und pflegen Sie die entsprechenden Revit-Parameter.
- **Revit-Property-Sets**. Sie kopieren die Revit-Parameter in Sets, die nach den Parametergruppen benannt sind (zum Beispiel `PSet_Revit_Dimensions`): eine zweite Quelle für Längen, Flächen und Volumen sowie für Phaseninformationen, bei größerer Datei.
- **Benutzerdefinierten Property Sets** und **Parameterzuordnung**: der saubere Weg, eigene gemeinsame Parameter, etwa einen Arbeitspaketcode, in benannten Property Sets zu liefern.
- **Bauteillisten als Property Sets**: bequem, aber die Setnamen folgen den Namen Ihrer Bauteillisten und ändern sich, sobald eine Liste umbenannt wird.

Materialinformationen sind so wichtig wie jede Menge. Wand-, Decken- und Dachtypen mit ordentlichem Schichtaufbau werden als Materialschichtsets exportiert, mit einer Schicht je Material und ihrer Dicke. Eine Wand, die als einzelne generische Schicht namens „Default“ modelliert ist, lässt sich später nicht in Mauerwerk, Dämmung und Putz aufteilen.

## Phasen, Sichtbarkeit und was in der Datei landet

Mehrere Einstellungen entscheiden, welche Elemente überhaupt exportiert werden:

- **Zu exportierende Phase.** Wählen Sie die Phase, die Sie kalkulieren. Bei Umbauten prüfen Sie, dass bestehende und abgebrochene Elemente ihre Phasenparameter tragen, damit die Mengenermittlung sie getrennt behandeln kann.
- **Nur in der Ansicht sichtbare Elemente exportieren.** Ist die Option aktiv, begrenzen die Filter der Ansicht und ausgeblendete Kategorien den Export: nützlich, um den Kontext des Grundstücks auszulassen, gefährlich, wenn jemand eine Kategorie ausgeblendet gelassen hat.
- **Entwurfsoptionen.** Prüfen Sie, welche Option in der Datei landet. Wer zwei Dachvarianten in einer Mengenermittlung kalkuliert, zählt beide.
- **Verknüpfte Modelle.** Neuere Versionen können Verknüpfungen als getrennte Dateien exportieren oder einbeziehen. Entscheiden Sie bewusst; siehe das Duplikatproblem weiter unten.

Eine gute Gewohnheit ist eine eigene 3D-Ansicht für den IFC-Export, statt der Ansicht, die gerade geöffnet war.

## Wände und Stützen nach Geschoss teilen

Neuere Exporter-Versionen bieten eine Option, Wände und Stützen (in manchen Versionen auch Kanäle) nach Geschoss zu teilen. Ist sie aus, ist eine Wand, die über drei Geschosse läuft, ein Element, das einem Geschoss zugeordnet ist. Ist sie an, werden daraus drei Elemente, eines je Ebene.

Für Mengen ist das Teilen meist erwünscht: Leistungsverzeichnisse werden häufig geschossweise kalkuliert. Zwei Vorbehalte:

- Die geteilten Elemente erhalten eigene GlobalIds. Wechseln Sie die Option zwischen Modellversionen, wirkt jede betroffene Wand wie gelöscht und neu angelegt, was jeden Vergleich zwischen Versionen zunichtemacht.
- Das Teilen folgt den Ebenen, die der Exporter als Bauwerksgeschosse behandelt (in Revit Ebenen, die als Geschoss markiert sind). Eine Bezugsebene, die kein Geschoss ist, teilt nichts; prüfen Sie daher zuerst die Ebenen.

## Räume

Räume werden als `IfcSpace` exportiert; daraus kommen Bodenbeläge, Decken, Sockelleisten und Wandbekleidungen je Raum. Damit sie nutzbar ankommen:

- Räume brauchen eine echte Höhe (Oberkante und Versatz), sonst ist der Raumkörper flach oder fehlt.
- Beim Export aus einer 3D-Ansicht suchen Sie die Option, Räume in 3D-Exporte einzubeziehen; ohne sie können Räume fehlen.
- Die Einstellung für Raumbegrenzungen (keine, 1. Ebene, 2. Ebene) steuert, ob die Datei festhält, welche Wandfläche welchen Raum begrenzt. Begrenzungen 2. Ebene sind am detailliertesten und bei großen Modellen am aufwendigsten zu exportieren.
- Die Raumfläche in Revit folgt der Projekteinstellung für die Flächen- und Volumenberechnung (an Wandfertigoberfläche, Wandmitte, Wandkern und so weiter). Die Fläche, die der Exporter für einen Raum schreibt, kann daher von der Fläche des Raumkörpers abweichen. Wissen Sie, welche Ihr Leistungsverzeichnis verwendet.

## IFC-Klassen und Klassifikation

Jedes Element braucht die richtige IFC-Klasse: eine Wand muss `IfcWall` sein, eine Decke `IfcCovering`, ein Dach `IfcRoof` oder `IfcSlab`. Revit entscheidet das anhand der Kategorie und von Überschreibungen:

- Die Tabelle der **Kategoriezuordnung** ordnet jede Revit-Kategorie einer IFC-Klasse zu. In neueren Versionen erreichen Sie sie über die IFC-Exportoptionen. Kategorien, die auf „nicht exportiert“ stehen, verschwinden stillschweigend.
- Ein Parameter namens `IfcExportAs` an einer Familie oder einem Typ überschreibt die Klasse, `IfcExportType` den vordefinierten Typ. So wird eine Familie der Kategorie Allgemeines Modell zu einem `IfcFooting` statt zu einem Proxy.
- Klassifikationscodes lassen sich als `IfcClassificationReference` exportieren. Der Exporter bietet Klassifikationseinstellungen auf dem Reiter der Property Sets, und neuere Versionen lesen einen Codeparameter, den Sie je Typ pflegen. Eine Klassifikationsreferenz ist zum Gruppieren nützlich, sollte aber nie das Einzige sein, was der Mengenermittlung sagt, was ein Element ist.

## Häufige Fehler

### Mengen fehlen

Die Option für Basismengen war aus, der Exporter schreibt für diese Klasse kein Set, oder das Element hat keine Volumengeometrie, die der Exporter messen kann (eine rein 2D-Familie, eine reine Aussparungsfamilie). Exportieren Sie mit eingeschalteter Option neu und prüfen Sie vor dem Versand einige Elemente jeder Klasse in einem Viewer.

### Alles ist ein Proxy

Allgemeine Modelle, Direktformen (In-Place-Familien) und Kategorien, die in der Zuordnung fehlen, werden als `IfcBuildingElementProxy` exportiert. Ein Proxy hat Geometrie, aber keine Bedeutung: Die Mengenermittlung kann ihn zählen oder messen, weiß aber nicht, ob es ein Fundament oder eine Küchenzeile ist. Ordnen Sie die Kategorie zu oder setzen Sie `IfcExportAs` am Typ.

### Elemente über mehrere Modelle doppelt gezählt

Das Architekturbüro modelliert Stützen und Decken als Platzhalter, die Tragwerksplanung die echten. Beide werden exportiert, und jede Stütze existiert nun doppelt unter verschiedenen GlobalIds, sodass nichts sie als dasselbe Objekt kennzeichnet. Vereinbaren Sie, welches Fachmodell welche Elemente führt, und lassen Sie entweder Platzhalter weg oder sorgen Sie dafür, dass die Mengenermittlung weiß, welches Modell gilt. Enthält ein Export ein verknüpftes Modell, das auch separat geliefert wird, kommen dieselben Objekte mit denselben GlobalIds doppelt an.

### Öffnungen nicht dort, wo Sie sie erwarten

Türen und Fenster erzeugen normalerweise eine Öffnung in ihrer Trägerwand. Wandgebundene Familien ohne Ausschnitt, Direktaussparungen und als eigene Volumenkörper gezeichnete Öffnungen erzeugen nicht immer ein `IfcOpeningElement`. Die Nettoflächen stimmen dann nicht mit dem überein, was Sie sehen. Siehe [Brutto- und Netto-Wandfläche aus IFC](/blog/gross-vs-net-wall-area-ifc).

## Checkliste

1. Gleiche Revit- und Exporter-Version für das ganze Team; gespeichertes, benanntes Export-Setup.
2. IFC-Version und MVD je Projekt gewählt und für jede Modellversion beibehalten.
3. Basismengen exportieren: an.
4. Allgemeine IFC-Property-Sets: an; `IsExternal` und `LoadBearing` an den Typen gepflegt.
5. Schichtaufbauten für Wände, Decken und Dächer mit echten Materialien.
6. Zu exportierende Phase auf die kalkulierte Entwurfsphase gesetzt.
7. Eine eigene Exportansicht; Sichtbarkeitsfilter und ausgeblendete Kategorien geprüft.
8. Wände und Stützen nach Geschoss teilen: einmal entschieden, nie mitten im Projekt umgestellt.
9. Räume mit echten Höhen; Räume im Export enthalten; Raumbegrenzungen nach Bedarf gesetzt.
10. Kategoriezuordnung geprüft; keine wichtige Kategorie als Proxy oder gar nicht exportiert.
11. Zuständigkeit für doppelte Elemente zwischen den Fachplanern vereinbart; verknüpfte Modelle nur einmal exportiert.
12. Stichprobe: Datei öffnen, eine Wand, eine Decke, eine Tür und einen Raum auswählen; prüfen, dass Mengensets und Eigenschaften vorhanden sind.

## Wie es weitergeht

Ein sauberer Export ist die halbe Arbeit; die andere Hälfte ist, ihn kritisch zu lesen. boqlet liest zuerst die `Qto_`-Sets, danach das generische `BaseQuantities` und die eigenen Sets von Revit, vergleicht jeden Wert mit der Geometrie des Elements und fragt Sie, wenn beide abweichen, sodass ein fehlerhafter Export als Rückfrage sichtbar wird statt als stiller Fehler. Mehr zum Lesen von IFC für die Mengenermittlung finden Sie im [Blog](/blog).
