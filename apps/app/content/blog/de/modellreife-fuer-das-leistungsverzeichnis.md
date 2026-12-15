---
title: Was ein BIM-Modell enthalten muss, bevor daraus ein Leistungsverzeichnis wird
description: Klassen, Materialien, Geschosse, Mengensätze, Öffnungen und Fachmodelle. Was ein Modell für die Mengenermittlung braucht, mit Checkliste für den Export.
date: 2026-12-15
key: model-readiness-for-boq
tags: [bim, ifc, model-quality, quantities, checklist]
---

Ein Leistungsverzeichnis, das aus einem Modell entsteht, ist nur so gut wie das Modell. Software kann Geometrie genau messen, aber sie kann nicht wissen, woraus eine Wand besteht, wenn es niemand angegeben hat, zu welchem Geschoss eine Decke gehört, wenn sie nie zugewiesen wurde, oder ob eine tragende Stütze auch im Modell des Architekten steckt.

Dieser Artikel geht durch, was ein Modell enthalten muss, bevor es für Mengen verwendet wird, in der Reihenfolge, in der eine Mengenermittlung es liest, und endet mit einer Checkliste für jeden Export. Er gilt unabhängig davon, wie das Dokument am Ende heißt (Leistungsverzeichnis, Massenermittlung, Kostenberechnung), welcher Messpraxis Ihr Markt folgt, etwa der Mengenermittlung nach Gewerken und Ausschreibungspositionen, und welches Autorenwerkzeug Sie nutzen.

## Warum ein Modell, das richtig aussieht, trotzdem schlecht messen kann

Ein Modell für Zeichnungen und Visualisierung wird danach beurteilt, wie es aussieht. Ein Modell für Mengen wird danach beurteilt, was es über jedes Element aussagt: was es ist, woraus es besteht, wo es sich befindet und wie groß es ist. Zwei Modelle können auf dem Bildschirm identisch aussehen und sehr unterschiedliche Leistungsverzeichnisse liefern.

Eine Mengenermittlung aus einem Modell liest für jedes Element:

- seine **Klasse**: Wand, Decke, Tür, Träger;
- seinen **Typ und Namen**: welche Art von Wand;
- seine **Materialien und Schichten**, mit Dicken;
- seine **Lage**: Gebäude und Geschoss;
- seine **Mengen**, vom Autorenwerkzeug angegeben oder aus der Geometrie gemessen;
- seine **Beziehungen**: welche Öffnungen es aufnimmt, zu welcher Baugruppe es gehört.

Jeder der folgenden Abschnitte behandelt einen dieser Punkte.

## Klassen und Typen

Die IFC-Klasse ist der einzige standardisierte Teil der Identität eines Elements. Eine als Wand exportierte Wand kann in jedem Werkzeug als Wand gemessen werden; eine Wand, die als generisches Proxy-Objekt exportiert wurde, ist einfach „irgendetwas".

- **Mit der richtigen Kategorie oder dem richtigen Werkzeug modellieren.** Nutzen Sie das Wandwerkzeug für Wände und das Deckenwerkzeug für Decken. Eine Decke, die mit einem Wandwerkzeug modelliert wurde, oder ein Träger als generisches Objekt, wird mit der falschen Klasse exportiert.
- **Eigene Objekte auf passende Klassen abbilden.** Die meisten Autorenwerkzeuge lassen Sie beim Export die IFC-Klasse für eine eigene Familie oder ein eigenes Objekt wählen. Nutzen Sie das, besonders für alles, was im LV auftauchen soll.
- **Proxys für das behalten, was wirklich keine Klasse hat.** Möbel, Staffage und Außenanlagenobjekte können generisch bleiben, wenn sie nicht bepreist werden. Alles andere sollte eine Klasse haben.
- **Typen konsistent verwenden.** Elemente mit demselben Aufbau sollten einen Typ teilen. Ein LV gruppiert Positionen meist nach Typ, sodass zwölf leicht unterschiedliche Kopien derselben Trennwand zwölf Positionen ergeben.

## Materialien und Namen

Namen sind in IFC Freitext, was sie zum für Mengen anfälligsten Teil eines Modells macht. In einem Durchlauf mit über 300 öffentlichen IFC-Dateien waren unbekannte Materialnamen der häufigste Grund, warum ein LV nicht fertiggestellt werden konnte. Siehe [what hundreds of public IFC files taught us](/blog/ifc-export-quality-across-authoring-tools).

- **Jedem Element, das eines hat, ein Material zuweisen.** Insbesondere Wänden, Decken, Dächern, Stützen, Trägern und Fundamenten. Elemente ohne Material lassen sich nicht nach Material auswählen, also nicht als Beton, Mauerwerk oder Holz bepreisen.
- **Materialschichtensätze für geschichtete Elemente verwenden**, mit realen Dicken, damit jede Schicht einzeln gemessen werden kann: Mauerwerk, Dämmung, Bekleidung.
- **Platzhalter vor dem Export ersetzen.** „Default", „Undefined", „Generic" und leere Namen sagen nichts. Ein ehrliches Werkzeug zur Mengenermittlung fragt bei jedem nach.
- **Ein Name für ein Material.** „Beton" und „Beton - Ortbeton" im selben Modell sind zwei Namen für dasselbe, und jemand muss das sagen.
- **Einer Namenskonvention des Büros folgen**, in der Sprache, in der das Büro arbeitet. Konsistenz zählt mehr als die Sprache. Eine Konvention, die Material und Dicke in den Typnamen schreibt, hilft Menschen wie Software.
- **Festigkeitsklassen und Profilbezeichnungen helfen.** Eine Betongüte im Materialnamen impliziert Beton; eine Stahlprofilbezeichnung lässt die Masse aus dem Profil berechnen.

## Geschosse und Lage

Fachleute kalkulieren geschossweise, daher braucht jedes Element einen Ort.

- Weisen Sie jedes Element einem **Geschoss** zu. Elemente ohne Geschoss landen in einer Gruppe „kein Geschoss".
- Halten Sie **Geschossnamen und Höhenlagen** über die Fachmodelle hinweg konsistent. Werden Modelle kombiniert, werden Geschosse auf gleicher Höhe zusammengeführt, und ein Name, der auf zwei Höhen vergeben ist, sorgt für Verwirrung.
- Modellieren Sie **Räume** im Architekturmodell, wenn Oberflächen je Raum gemessen werden sollen. Räume brauchen eine Höhe und eine geschlossene Begrenzung, um ein Volumen und Wandflächen zu haben.

## Mengensätze und Eigenschaften

IFC definiert Standard-Mengensätze, oft Basismengen genannt: Länge, Fläche, Volumen und mehr je Element. Viele Exporter können sie schreiben, aber oft ist das eine Option, die standardmäßig ausgeschaltet ist. Was sie enthalten, steht in [IFC base quantities explained](/blog/ifc-base-quantities-explained).

- **Basismengen exportieren, wenn Ihr Werkzeug sie anbietet.** Sie geben der Mengenermittlung eine zweite, anschlussberücksichtigende Zahl zum Abgleich mit der Geometrie.
- **Die gängigen Eigenschaften befüllen.** Kennzeichen wie IsExternal und LoadBearing in den Standard-Property-Sets lassen Regeln Außen- von Innenwänden und tragende von nichttragenden Elementen trennen.
- **Phase oder Status angeben** bei Sanierungsarbeiten, damit Neu-, Bestands- und Abbruchelemente getrennt gemessen werden können.
- **Sich nicht auf eine Zahl verlassen.** Ein Modell kann ein Volumen angeben, das nicht zur eigenen Geometrie passt, besonders an Anschlüssen oder nach einem Exportproblem. Eine gute Mengenermittlung vergleicht beide und fragt nach, wenn sie voneinander abweichen.

Wie Mengen gelesen werden, hängt auch davon ab, wie die Messung Öffnungen und Flächen behandelt; [gross versus net wall area](/blog/gross-vs-net-wall-area-ifc) behandelt das im Detail.

## Öffnungen

Abzüge für Türen und Fenster hängen davon ab, dass das Modell weiß, in welcher Wand jede sitzt.

- **Türen und Fenster in ihren Wänden hosten**, damit der Exporter die Öffnung und ihre Füllung schreibt. Ein Fenster, das neben statt in einer Wand platziert ist, lässt die Wand ungeschnitten, und es wird keine Fläche abgezogen.
- **Öffnungen mit dem Öffnungswerkzeug schneiden**, nicht durch Teilen von Wänden um eine Lücke. Eine geteilte Wand sind zwei Wände und ein nicht modellierter Sturz.
- **Nischen und Aussparungen** als solche kennzeichnen, wo Ihr Werkzeug es erlaubt, damit sie nicht als durchgehende Öffnungen gezählt werden.

## Baugruppen

Manche Elemente bestehen aus Teilen: ein Dach aus Platten, eine Treppe aus Läufen und Podesten, eine Vorhangfassade aus Paneelen und Pfosten. Ein LV misst entweder das Ganze oder die Teile, nie beides.

- Nutzen Sie die Baugruppenobjekte des Autorenwerkzeugs für Treppen, Dächer und Vorhangfassaden, damit das IFC festhält, welche Teile zusammengehören.
- Stellen Sie sicher, dass die Teile Materialien und Geometrie haben. Eine Baugruppe ohne eigenen Körper kann über ihre Teile gemessen werden, aber nur, wenn sie vorhanden sind.

## Fachmodelle und Doppelzählung

Reale Projekte haben ein Modell je Fachdisziplin: Architektur, Tragwerk, Gebäudetechnik. Sie überlappen sich absichtlich: Der Architekt modelliert tragende Wände und Decken, um sie zu zeichnen, und der Ingenieur modelliert sie erneut, um sie zu bemessen. Ein LV, das beide addiert, zählt den Beton doppelt.

Um Fachmodelle ohne Doppelzählung zu kombinieren:

- **Zuständigkeiten festlegen.** Tragende Wände, Decken, Stützen und Gründungen gehören meist zum Tragwerk; Trennwände, Oberflächen, Türen und Fenster zur Architektur. Halten Sie das für das Projekt schriftlich fest.
- **Gemeinsame Koordinaten verwenden.** Modelle, die nicht am selben Ort liegen, lassen sich nicht vergleichen. Gemeinsame Elemente mit gleicher Identität oder passende Georeferenzierung sind es, was Software Modelle ausrichten lässt.
- **Element-Identität stabil halten.** Erscheint dasselbe Element in zwei Modellen, ist dieselbe GlobalId der stärkste Beleg, dass es ein Element ist. Das Kopieren von Elementen zwischen Dateien erzeugt neue IDs.
- **Ausschließen, was Sie nicht bepreisen**, aus jedem Modell (etwa Möbel aus dem Architekturmodell), oder die Mengenermittlung einen Umfang je Modell anwenden lassen.

In boqlet hat jedes Modell eines Projekts eine Fachdisziplin. Werden Modelle kombiniert, werden Elemente mit gleicher GlobalId einmal übernommen, jede Disziplin nimmt, was ihr gehört, und wo zwei Modelle ein Element derselben Klasse an dieselbe Stelle setzen, fragt die Engine, welches Modell behalten werden soll, statt zu raten. Wo zwei Modelle bei den Koordinaten abweichen, ermittelt die Engine den Versatz aus gemeinsamen Elementen oder der Georeferenzierung und fragt nach, bevor sie ausgerichtet vergleicht. Die Modelle selbst werden nie verändert.

## Was nicht modelliert ist, steht nicht im LV

Selbst ein perfektes Modell lässt Leistungen aus: Baustelleneinrichtung, Vorhaltung, oft Estriche, Putz, Sockelleisten und Außenanlagen. Ein modellbasiertes LV enthält, was die Modelle enthalten. Der Rest kommt aus Regeln, die ihn ableiten (Schalung aus Beton, Anstrich aus Gipskarton), oder aus von Hand ergänzten Positionen. Ein gutes Werkzeug sagt das offen, statt Vollständigkeit zu suggerieren.

## Checkliste vor dem Export

Gehen Sie diese Punkte vor jeder Modellversion durch, die für Mengen verwendet wird:

1. Elemente nutzen die richtigen Werkzeuge und Kategorien, und eigene Objekte sind auf passende IFC-Klassen abgebildet.
2. Generische Proxys beschränken sich auf Dinge, die nicht bepreist werden.
3. Jedes tragende und die Hülle bildende Element hat ein Material; geschichtete Elemente haben Schichtensätze mit realen Dicken.
4. Auf Elementen, die bepreist werden, stehen keine Platzhalternamen wie „Default" oder „Generic" mehr.
5. Typ- und Materialnamen folgen der Konvention des Büros, und jedes Material hat einen Namen.
6. Jedes Element ist einem Geschoss zugewiesen, und Geschossnamen und Höhen stimmen mit den anderen Fachmodellen überein.
7. Räume sind gesetzt und begrenzt, wo Oberflächen je Raum gemessen werden.
8. Türen und Fenster sind in ihren Wänden gehostet; Öffnungen sind geschnitten, nicht als Lücken belassen.
9. IsExternal, LoadBearing sowie Phase oder Status sind dort befüllt, wo sie zählen.
10. Basismengen sind in der Exporteinstellung eingeschaltet, sofern das Werkzeug sie anbietet.
11. Gemeinsame Koordinaten sind gesetzt, und jede Fachdisziplin exportiert im selben Koordinatensystem.
12. Planungsvarianten sind aufgelöst, oder es wird nur eine Variante exportiert.
13. Exporteinstellung, Schema und Werkzeugversion entsprechen denen der vorigen Modellversion.
14. Die exportierte Datei wurde in einem Viewer geöffnet und stichprobenartig geprüft, bevor sie versendet wird.

Die werkzeugspezifischen Einstellungen behandeln [exporting Revit to IFC for quantities](/blog/revit-ifc-export-for-quantities) und [the Archicad IFC translator for quantities](/blog/archicad-ifc-translator-for-quantities).

## Fazit

Nichts davon ist zusätzliche Arbeit, die für die Mengenermittlung erfunden wurde. Ein Modell mit sauberen Klassen, Materialien, Geschossen und Öffnungen ist auch für Koordination, Zeichnungen und Facility Management das bessere Modell. boqlet liest, was ein Modell liefert, meldet in einer Eingangsprüfung vor jedem LV, was fehlt, und fragt zum Rest nach. Mehr zum Ansatz finden Sie im [Blog](/blog), und die [Tarife](/pricing) zeigen, was jeder enthält.
