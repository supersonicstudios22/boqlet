---
title: Archicad-IFC-Translator-Einstellungen für die Mengenermittlung - eine Checkliste
description: Die Archicad-Translator-Einstellungen, die über die Mengenermittlung entscheiden, von Filtern und Geometrie bis zu Mengen, Klassifizierung und Zonen.
date: 2026-12-15
key: archicad-ifc-translator-for-quantities
tags: [ifc, archicad, export, quantities]
---

Archicad exportiert IFC nicht nach einem festen Regelwerk. Jeder Export läuft über einen **Translator**, ein gespeichertes Bündel von Einstellungen, das festlegt, welche Elemente das Modell verlassen, welche IFC-Klasse jedes erhält, wie seine Geometrie geschrieben wird und welche Eigenschaften und Mengen mitgehen. Zwei Büros, die dasselbe Modell mit unterschiedlichen Translatoren exportieren, können Dateien liefern, die sich sehr verschieden messen lassen.

Diese Checkliste behandelt die Translator-Einstellungen, die zählen, wenn die IFC-Datei für ein Leistungsverzeichnis gemessen werden soll. Archicad hat den Translator-Dialog mehrfach umgestaltet; die Abschnittsnamen unten beschreiben daher, wonach Sie in neueren Versionen suchen müssen, und zitieren keine exakten Bezeichnungen.

## Mit einem eigenen Translator beginnen

Archicad liefert mehrere vordefinierte Export-Translatoren mit. Bearbeiten Sie sie nicht direkt und verlassen Sie sich nicht darauf, welcher zuletzt verwendet wurde:

- Öffnen Sie den Dialog für die IFC-Translatoren (je nach Version über die IFC- oder Interoperabilitätsbefehle), duplizieren Sie den mitgelieferten Translator, der Ihrem Zweck am nächsten kommt, und geben Sie der Kopie einen klaren Namen, zum Beispiel „Mengenexport“.
- Legen Sie ihn in Ihrer Bürovorlage ab, damit jedes Projekt damit beginnt. In einem gemeinsamen Projekt stellen Sie sicher, dass alle mit demselben Translator exportieren.
- Ändern Sie jeweils nur eine Sache und testen Sie. Ein Translator, der zwischen Modellversionen verändert wird, macht den Vergleich von Version 2 mit Version 1 schwer.

## Schema und Austauschdefinition

Der Translator legt das IFC-Schema (IFC2x3 oder IFC4) und die Austauschdefinition fest, auch Model View Definition (MVD) genannt: typischerweise Coordination View 2.0 für IFC2x3 sowie Reference View oder Design Transfer View für IFC4.

- **IFC2x3 Coordination View 2.0** wird weiterhin am häufigsten gelesen. Die Geometrie bleibt als Extrusionen und Volumenkörper erhalten, Öffnungen sind eigene Objekte.
- **IFC4 Reference View** vereinfacht die Geometrie zu fertigen Formen, überwiegend trianguliert, mit bereits ausgeschnittenen Öffnungen. Das genügt zum Messen von Volumen und Flächen, aber prüfen Sie, ob Materialschichten und Öffnungsbeziehungen noch ankommen.
- **IFC4 Design Transfer View** behält reichere, editierbare Geometrie. Nutzen Sie sie nur, wenn Ihre Empfängerprogramme sie gut lesen.

Wählen Sie einmal je Projekt. Für Mengen zählt nicht der Name des Schemas, sondern ob Mengen, Schichten, Klassen und Öffnungen ankommen, was Sie durch Öffnen des Ergebnisses prüfen.

## Modellfilter - was das Modell verlässt

Mehrere Einstellungen entscheiden, welche Elemente exportiert werden:

- **Welche Elemente.** In neueren Versionen fragt der Speichern-Dialog, ob das gesamte Projekt, nur sichtbare Elemente oder eine Auswahl exportiert wird. „Sichtbar“ folgt den Ebeneneinstellungen, daher fehlen Elemente auf einer ausgeblendeten Ebene stillschweigend. Für die Mengenermittlung exportieren Sie entweder das gesamte Projekt oder prüfen zuerst die Ebenenkombination.
- **Elementtypen.** Der Translator kann ganze Elementtypen weglassen. Stellen Sie sicher, dass nichts, was Sie kalkulieren, herausgefiltert wird, etwa Beläge, Objekte oder Morphs, die als Bauteile dienen.
- **Teilweise Strukturanzeige.** Archicad kann ein Verbundbauteil oder Profil vollständig oder reduziert anzeigen (nur Kern, ohne Putz und ähnliche Optionen). Der Export kann dieser Anzeige folgen. Für ein vollständiges Leistungsverzeichnis brauchen Sie die gesamte Struktur; eine Datei für die Tragwerkskoordination enthält womöglich bewusst nur tragende Kerne. Wissen Sie, welche Sie erhalten haben.
- **Renovierungsstatus.** Bei Sanierungsprojekten prüfen Sie, dass bestehende, neue und abzubrechende Elemente alle exportiert werden und ihren Renovierungsstatus tragen, damit die Mengenermittlung Abbruch von Neubauleistungen trennen kann.

## Geometriekonvertierung

Wie die Geometrie geschrieben wird, wirkt sich auf jede gemessene Fläche und jedes Volumen aus.

### Verbundbauteile und komplexe Profile

Eine Verbundwand oder -decke wird als ein Element mit einem Materialschichtset exportiert: eine geordnete Liste von Schichten, jede mit ihrem Baustoff und ihrer Dicke. Genau das braucht eine Mengenermittlung, um eine Wand in Positionen für Mauerwerk, Dämmung und Putz aufzuteilen. Behalten Sie Verbundbauteile nach Möglichkeit als Verbundbauteile bei.

Ein komplexes Profil hat keine einzelne Schichtrichtung und lässt sich daher nicht als Schichtset beschreiben. In neueren Versionen hat der Translator eine Option, Verbundbauteile und komplexe Profile in Teile zu zerlegen, eines je Baustoff. Teile machen Materialien einzeln messbar, bedeuten aber auch, dass die Mengenermittlung entweder das übergeordnete Element oder die Teile messen muss, nie beides. Entscheiden Sie das je Projekt und sagen Sie es der Person, die misst.

### Anschlüsse und Durchdringungen

Archicad löst Anschlüsse zwischen Wänden, Decken und Balken über die Priorität der Baustoffe auf. Die exportierte Geometrie spiegelt diese Verschneidungen in der Regel wider, sodass Volumen die Anschlüsse berücksichtigen. Elemente, die mit Operationen für Volumenelemente zugeschnitten wurden, werden üblicherweise mit eingebranntem Ergebnis exportiert: Das Volumen ist reduziert, aber es gibt kein eigenes Öffnungsobjekt, das eine Regel abziehen oder ignorieren könnte.

### Vorhangfassaden, Treppen, Geländer und Dächer

Diese werden als Baugruppen exportiert: eine Vorhangfassade als Paneele und Rahmenprofile, eine Treppe als Läufe und Podeste, ein Dach als `IfcRoof`, das Platten enthalten kann. Jede Baugruppe lässt sich als Ganzes oder über ihre Teile messen. Prüfen Sie, welche Teile in der Ausgabe Ihres Translators Geometrie und Mengen tragen.

## Elementmengen

Der Translator kann **IFC-Basismengen** schreiben: in IFC4 Standardsets wie `Qto_WallBaseQuantities` und `Qto_SlabBaseQuantities`, in IFC2x3-Dateien üblicherweise ein Set namens `BaseQuantities`. Suchen Sie die Option unter den Datenkonvertierungs- oder Mengeneinstellungen des Translators und schalten Sie sie ein.

Archicad kann außerdem ein eigenes Mengenset schreiben, das in Dateien, die wir gesehen haben, `ArchiCADQuantities` heißt. Zwei Vorbehalte:

- Die Mengennamen in diesem Set folgen der **Sprache der Archicad-Installation**. Eine deutsche Installation schreibt deutsche Namen, eine englische englische. Jede Regel und jedes Werkzeug, das eine Menge über ihren Namen sucht, muss wissen, welche Sprache es liest.
- Die eigenen Mengen von Archicad folgen den Berechnungseinstellungen von Archicad. Sie sind nützlich, aber nicht dasselbe wie die IFC-Basismengen und verwenden womöglich nicht dieselben Definitionen.

Was jedes Basismengenset enthält und wann Sie ihm trauen können, steht in [IFC-Basismengen erklärt](/blog/ifc-base-quantities-explained).

## Eigenschaftszuordnung

Eigenschaften sagen einer Mengenermittlung, was ein Element ist. Die Eigenschaftszuordnung des Translators entscheidet, welche Archicad-Eigenschaften und -Parameter in welche IFC-Property-Sets gelangen.

- **IsExternal und LoadBearing** in den allgemeinen Property Sets (`Pset_WallCommon` und ähnliche) sind die beiden Merkmale, die Messregeln am häufigsten verwenden. In Archicad stammen sie normalerweise aus der Lage des Elements (außen oder innen) und den Einstellungen zur tragenden Funktion. Pflegen Sie diese in Ihren Favoriten, damit sie von Anfang an stimmen.
- **Büroeigenschaften**, etwa ein Arbeitspaket oder ein Kostencode, den Sie als Archicad-Eigenschaft führen, lassen sich in ein benanntes Property Set zuordnen. Das ist sauberer, als sie in Element-IDs oder Ebenennamen zu kodieren.
- **Nicht alles exportieren.** Wer jeden Parameter jedes Objekts exportiert, bläht die Datei auf und begräbt die Eigenschaften, auf die es ankommt.

## Klassifizierung und Typzuordnung

In neueren Archicad-Versionen bestimmt die **Klassifizierung** jedes Elements über die Typzuordnung des Translators dessen IFC-Klasse. Eine Decke, die als Dach klassifiziert ist, kann als Dachelement exportiert werden; ein als Möblierung klassifiziertes Objekt wird als Möbel exportiert.

- Objekte und Morphs ohne Klassifizierung werden üblicherweise als `IfcBuildingElementProxy` exportiert. Ein Proxy hat einen Körper, aber keine Bedeutung: Eine Mengenermittlung kann ihn zählen oder messen, aber ein Fundament nicht von einer Küchenzeile unterscheiden.
- Klassifizieren Sie jedes Objekt und jeden Morph, das reale Leistung darstellt, und prüfen Sie in der Typzuordnungstabelle, was noch als Proxy durchfällt.
- Klassifikationscodes selbst können als `IfcClassificationReference` mitgehen. Das ist zum Gruppieren nützlich, aber IFC-Klasse und Eigenschaften sollten das Element weiterhin für sich beschreiben.

## Zonen

Archicad-Zonen werden als `IfcSpace` exportiert, der Grundlage für Boden-, Decken- und Wandbeläge je Raum.

- **Zonen aktualisieren**, nachdem Wände verschoben wurden. Archicad berechnet Zonenpolygone nicht immer automatisch neu, und eine veraltete Zone exportiert veraltete Flächen.
- **Polygonmethode.** Eine Zone, die bis zur Innenkante der Wände gezeichnet ist, ist ein Nettoraum; eine bis zur Referenzlinie gezeichnete ist größer. Wissen Sie, welche Sie verwendet haben.
- **Höhe.** Der 3D-Körper der Zone ergibt sich aus ihrer Höhe und etwaigen Beschneidungen. Eine falsche Höhe bedeutet falsche Wand- und Deckenflächen.
- **Berechnete Flächen.** Die Zonenfläche in Archicad kann den Zonenberechnungseinstellungen Ihres Projekts folgen, sodass die Zahl im Zonenstempel von der Fläche des exportierten Raumkörpers abweichen kann.

## Öffnungen

In eine Wand oder Decke gesetzte Türen und Fenster werden als `IfcDoor` beziehungsweise `IfcWindow` exportiert, die ein `IfcOpeningElement` füllen, das den Träger aussparen (über `IfcRelFillsElement` und `IfcRelVoidsElement`). Leere Öffnungen, die mit dem Öffnungswerkzeug erzeugt wurden, werden als Öffnungen ohne Füllung exportiert. Beides braucht eine Mengenermittlung, um Brutto- und Nettoflächen zu bestimmen.

Nischen, die mit Operationen für Volumenelemente oder als ausgeschnittene Geometrie modelliert wurden, erzeugen meist gar kein Öffnungsobjekt. Warum das wichtig ist, steht in [Brutto- und Netto-Wandfläche aus IFC](/blog/gross-vs-net-wall-area-ifc).

## Häufige Fehler

| Symptom in der IFC-Datei | Wahrscheinliche Ursache | Abhilfe |
|---|---|---|
| Elemente fehlen | Ausgeblendete Ebene, herausgefilterter Elementtyp, teilweise Strukturanzeige | Gesamtes Projekt exportieren; Filter prüfen |
| Viele Proxys | Nicht klassifizierte Objekte und Morphs | Klassifizieren; Typzuordnung prüfen |
| Keine Mengen an Wänden und Decken | Basismengen nicht exportiert | IFC-Basismengen einschalten |
| Mengennamen in unerwarteter Sprache | Das eigene Mengenset von Archicad folgt der Oberflächensprache | Sich auf Basismengen stützen; dem Empfänger die Sprache mitteilen |
| Ein Material für eine geschichtete Wand | Einfacher Baustoff statt Verbundbauteil | Verbundbauteile verwenden |
| Raumflächen wirken falsch | Zonen nicht aktualisiert, falsche Höhe oder Polygonmethode | Zonen aktualisieren; Höhen prüfen |
| Stützen doppelt gezählt | Dasselbe Element im Architektur- und im Tragwerksmodell | Zuständigkeit zwischen den Fachplanern vereinbaren |

## Checkliste

1. Ein benannter, büroeigener Export-Translator, den alle im Projekt verwenden.
2. Schema und Austauschdefinition einmal je Projekt gewählt.
3. Gesamtes Projekt exportiert oder Ebenensichtbarkeit geprüft; kein Elementtyp versehentlich herausgefiltert.
4. Teilweise Strukturanzeige: gesamtes Modell, sofern nichts anderes vereinbart ist.
5. Verbundbauteile für geschichtete Elemente; Teile an oder aus, entschieden und mitgeteilt.
6. IFC-Basismengen: an.
7. Lage und tragende Funktion gesetzt, damit `IsExternal` und `LoadBearing` stimmen.
8. Jedes Objekt und jeder Morph, das reale Leistung ist, klassifiziert; keine unbeabsichtigten Proxys.
9. Zonen aktualisiert, mit korrekten Höhen.
10. Öffnungen vorhanden, wo Türen, Fenster und Durchbrüche sind; Nischen bekannt.
11. Stichprobe: Datei öffnen, eine Wand, eine Decke, eine Tür und eine Zone auswählen und Klassen, Schichten, Eigenschaften und Mengen prüfen.

## Wie es weitergeht

Ein guter Translator liefert einer Mengenermittlung saubere Belege; sie müssen trotzdem kritisch gelesen werden. boqlet liest zuerst die IFC-Basismengen und, wo diese fehlen, einen Teil der Mengen, die Archicad in seinem eigenen Set schreibt, vergleicht sie mit der Geometrie des Elements und fragt nach, wenn sie abweichen, sodass Probleme als Rückfragen sichtbar werden, die Sie beantworten können. Die Tarife finden Sie auf der Seite [Preise](/pricing).
