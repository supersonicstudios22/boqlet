---
title: Warum ein Werkzeug zur Mengenermittlung nachfragen statt raten sollte
description: Mehrdeutige Elemente, unbekannte Namen, fehlende Werte. Warum stille Vermutungen teuer sind und Rückfragen zum Qualitätsbericht, den Sie einmal beantworten.
date: 2026-12-15
key: takeoff-tool-should-ask-not-guess
tags: [boq, quantities, questions, data-quality, ifc]
---

Jede modellbasierte Mengenermittlung stößt auf Elemente, über die sie nicht allein entscheiden kann. Eine Wand gibt an, 550 mm dick zu sein, und misst 480. Ein Layer heißt „CT". Eine Tür hat keine Breite. Ein generisches Objekt liegt ohne Klasse und ohne Material im Modell. Die Software hat zwei Möglichkeiten: etwas wählen und weitermachen oder anhalten und nachfragen.

Die meisten Werkzeuge wählen etwas. Das wirkt schneller, und das LV kommt sauber heraus. Dieser Artikel plädiert dafür, stattdessen nachzufragen, und zeigt, wie man die Rückfragen so gering hält, dass Menschen sie auch beantworten.

## Wo Software bei der Mengenermittlung entscheiden muss

Mehrdeutigkeit im Modell ist weder selten noch exotisch. Diese Fälle kommen in fast jedem Projekt vor.

### Zwei Zahlen für eine Sache

Ein Element trägt seine Größe oft doppelt: einmal als Wert, den das Autorenwerkzeug geschrieben hat, einmal als Geometrie. Meist stimmen sie überein. Wenn nicht, ist eine falsch, und die Software kann nicht wissen, welche, ohne genauer hinzusehen.

An einem öffentlichen Beispiel-Duplex, mit dem wir testen, summieren sich die Materialschichten einer Trennwand auf 0,55 m, während ihre Geometrie zwischen 0,46 und 0,50 m misst. In derselben Datei maß eine Wand, die mit 25,83 m³ angegeben war, aus ihrem Rohnetz 433 m³, weil der Export ihre Flächen mit inkonsistenter Orientierung geschrieben hatte. In einem anderen Beispiel war jedes Deckenvolumen tausendfach zu groß angegeben.

### Namen, die niemand erkennt

IFC standardisiert die Klasse eines Elements (Wand, Decke, Tür), nicht seinen Namen. Material- und Typnamen sind Freitext: Bürocodes, Produktnamen, Abkürzungen, Landessprachen, Platzhalter. „CT" kann Keramikfliese, Zementestrich oder ein interner Code sein. „Default" ist überhaupt kein Material.

In unserem Durchlauf mit 309 öffentlichen IFC-Dateien endeten 161 mit einer blockierenden Rückfrage zu einem unbekannten Materialnamen. Namen, nicht Geometrie, waren der häufigste Grund, warum ein LV nicht fertiggestellt werden konnte.

### Objekte ohne brauchbare Klasse

Generische Proxy-Objekte tragen über ihre Klasse keine Bedeutung. Es können Möbel, Pflanzen, ein Außenanlagenobjekt, ein ganzer Straßenrandstreifen aus einem Schema ohne Straßenklassen oder ein vergessener Platzhalter sein. Ein Werkzeug, das sie alle als „1 Stk unbekanntes Objekt" zählt, liegt genauso falsch wie eines, das sie weglässt.

### Fehlende Werte

Eine Regel braucht die Breite einer Tür, um den Rahmen zu messen, und das Modell hat sie nicht. Der Rand einer Decke braucht einen Umfang, den der Exporter nicht geschrieben hat. Ein Fenster sitzt in keiner Wand, sodass keine Wandfläche abgezogen wird.

### Zwei Modelle, ein Element

Werden Architektur und Tragwerk kombiniert, erscheint dieselbe Wand oder Decke oft in beiden. Sie doppelt zu zählen ist der klassische Föderationsfehler; eine Kopie stillschweigend zu löschen ist der entgegengesetzte.

## Was eine stille Vermutung kostet

Eine Vermutung ist nicht umsonst. Sie verlagert die Kosten von der Mengenermittlung an eine teurere Stelle.

- **Eine fehlende Position ist das schlimmste Ergebnis bei einer Ausschreibung.** Werden nicht klassifizierte Objekte weggelassen, wird die Leistung, die sie darstellen, nicht bepreist und taucht später als Nachtrag oder Änderung wieder auf.
- **Eine falsche Einheit ist in einer Summe unsichtbar.** Ein tausendfach zu großes Deckenvolumen fällt vielleicht auf; eine um 20 % zu dicke Wand nicht, und sie verändert jede davon abgeleitete Menge.
- **Niemand kann eine Vermutung vertreten.** Fragt ein Auftraggeber, warum eine Zahl so ist, wie sie ist, ist „die Software hat es angenommen" keine Antwort.
- **Vermutungen wiederholen sich.** Dieselbe falsche Annahme wird bei der nächsten Modellversion und der danach erneut getroffen.

Nachfragen kostet einmal ein paar Minuten. Raten kostet zunächst nichts und danach jedes Mal etwas.

## Wie Nachfragen in boqlet aussieht

Die Engine lässt nie ein Element stillschweigend fallen. Was sie nicht entscheiden kann, wird zur Rückfrage, und jede Rückfrage sagt, worum es geht, welche Elemente sie betrifft und welche LV-Positionen diese Elemente speisen. „In 3D zeigen" isoliert sie im Viewer.

| Rückfrage | Beispiel | Wie sie beantwortet wird |
|---|---|---|
| Unbekannter Name | Material „BETON C25" an 14 Elementen steht in keinem Wörterbuch | Wählen, was es bedeutet, oder als „Nicht relevant" markieren |
| Fehlender Wert | Tür D-12 hat keine Breite, und eine Regel braucht sie | Wert eintragen oder die Position markieren |
| Nicht zugeordnet | 23 Stühle werden von keiner Regel gemessen | Eine Regel zuweisen oder sie ausschließen |
| Widerspruch | Eine Wand gibt 12,1 m³ an; ihre Geometrie misst 9,8 m³ | Angegebenen Wert oder Geometrie nutzen; einer wird empfohlen |
| Überlappung | Wände im Architektur- und im Tragwerksmodell belegen denselben Ort | Das Element eines Modells behalten oder beide |
| Doppelter Anspruch | Zwei Regeln messen dieselbe Decke für die Fläche | Wählen, welche Regel sie misst |

Manche Rückfragen blockieren das LV, bis sie beantwortet sind: ein Name, den eine Regel braucht, ein fehlender Wert, den das Regelwerk abfragen lässt, ein Widerspruch über der Grenze des Büros. Andere sind informativ und blockieren nie. Ein Büro legt fest, wie weit zwei Zahlen auseinanderliegen dürfen, bevor nachgefragt wird (standardmäßig 10 %), und bevor eine Antwort Pflicht wird (standardmäßig 50 %). Solange ein Widerspruch offen ist, wird die Position, die er speist, als zu bestätigen markiert und nie als gesichert dargestellt.

Lässt sich ein Wert überhaupt nicht finden, bleibt die Position ohne Menge und mit angegebenem Grund im LV. Eine markierte Position ist sichtbar und zählbar. Eine stille Null ist beides nicht.

## Rückfragen sind ein Modellqualitätsbericht

Eine Liste von Rückfragen ist zugleich eine Liste dessen, was das Modell nicht sagt. Das macht sie über die Mengenermittlung hinaus nützlich:

- Unbekannte Namen zeigen, wo die Namenskonvention des Büros nicht eingehalten wird oder wo ein Platzhalter durchgerutscht ist.
- Fehlende Werte zeigen, welchen Familien oder Objekten nie die Parameter gegeben wurden, die das LV braucht.
- Widersprüche zeigen Elemente, deren angegebene Mengen und Geometrie voneinander abweichen, oft ein Hinweis auf ein Modellierungs- oder Exportproblem.
- Nicht zugeordnete Objekte zeigen, was als Proxy modelliert oder nie klassifiziert wurde.

Noch bevor ein LV erzeugt wird, meldet die Eingangsprüfung des Modells bereits Elemente ohne Material, ohne Geometrie, mit unzuverlässigen Netzen oder ohne Geschoss und zeigt, welche Namen die Wörterbücher des Projekts nicht auflösen. In einem Planungsbüro, dem das Modell gehört, gehen diese Listen direkt zurück an die Modellierenden, die die Ursache im Autorenwerkzeug oft schneller beheben, als jemand die Rückfrage beantworten kann. Gehört das Modell jemand anderem, werden die Rückfragen stattdessen in der App beantwortet, und das Modell wird nie verändert.

## Die Antwort merken

Eine Rückfrage, die einmal gestellt werden muss, soll nicht zweimal gestellt werden. Der Unterschied zwischen einem Werkzeug, das fragt, und einem, das nervt, ist das Gedächtnis.

In boqlet wird jede Antwort als Entscheidung für das Projekt gespeichert und bei jedem Lauf, jedem LV im Projekt und jeder neuen Modellversion angewendet. Das funktioniert, weil Rückfragen IDs haben, die aus ihrem Inhalt gebildet werden: Eine Namensfrage wird durch Feld und Namen identifiziert, eine Frage zu einem nicht zugeordneten Element durch IFC-Klasse und Typnamen. Dieselbe Situation in der nächsten Modellversion erzeugt dieselbe ID, sodass die gespeicherte Antwort gilt und die Rückfrage nicht wiederkommt. Eine Entscheidung, deren Rückfrage nicht mehr auftritt, wird behalten und als nicht verwendet markiert, nicht gelöscht.

Antworten können über ein einzelnes Projekt hinaus wirken:

- **Firmenwörterbuch.** Wer die Bibliothek bearbeitet, kann eine Namensantwort in das Wörterbuch des Büros übernehmen, sodass „BETON C25" in jedem neuen Projekt Beton bedeutet.
- **Antworten des Büros.** Eine Rückfrage zeigt, wie die anderen Projekte des Büros sie beantwortet haben, mit einem Klick, um die Antwort des Büros zu übernehmen.
- **Präferenzen des Büros für Widersprüche.** Ein Büro kann je Menge und Klasse festlegen, ob angegebene Werte oder Geometrie gewinnen, sodass Routineabweichungen per Vorgabe entschieden und im Nachweis trotzdem benannt werden.

Ziel ist, dass jede neue Modellversion weniger Rückfragen stellt als die vorige. Das ist eine der Kennzahlen, die wir im Pilotbetrieb verfolgen.

## Die Zahl der Rückfragen überschaubar halten

Ein Werkzeug, das 400 Rückfragen stellt, hat nichts gelöst. Mehrere Entwurfsentscheidungen halten die Zahl niedrig:

1. **Nur fragen, was zählt.** Ein unbekannter Name blockiert nur, wenn eine Regel oder eine Klassifikation dieses Feld liest. Ein Platzhalter, den das Wörterbuch erkennt, wird abgefragt, blockiert aber nie.
2. **Eine Ursache, eine Rückfrage.** Eine angegebene Fläche, die aus einer widersprüchlichen Dicke abgeleitet ist, folgt der Rückfrage zur Dicke. Proxys ohne Typ sind eine Rückfrage je Klasse, nicht je Objekt.
3. **Gleichartige Rückfragen gruppieren.** Offene Rückfragen einer Art mit denselben Antwortoptionen werden gruppiert und gemeinsam beantwortet, während die gespeicherten Entscheidungen je Element bleiben.
4. **Gesammelt antworten.** Zehn unbekannte Namen lassen sich in einem Zug beantworten, mit einer einzigen Neuberechnung.
5. **Informative Rückfragen bleiben aus dem Weg.** Rückfragen, die keine Zahl ändern, sind unter „Zur Information" eingeklappt.
6. **Vorbefüllte Wörterbücher.** Ein englisches Wörterbuch und Wörterbücher für mehrere andere Sprachen lösen gängige Material- und Typnamen auf, bevor jemand gefragt wird.
7. **Die Arbeit nicht blockieren.** Eine Version kann mit noch offenen blockierenden Rückfragen gespeichert werden; sie trägt ein Kennzeichen, das angibt, wie viele es sind.

## Fazit

Nachfragen ist keine Schwäche eines Werkzeugs zur Mengenermittlung. Es ist die einzig ehrliche Antwort auf ein Modell, das nicht genug sagt, und mit Gedächtnis, Gruppierung und büroweiten Antworten kostet es weniger als das Raten, das es ersetzt. Das ist das Prinzip, auf dem boqlet beruht: nichts wird stillschweigend verworfen, jede Entscheidung wird protokolliert und wiederverwendet. Für die andere Seite derselben Idee lesen Sie [what a traceable bill of quantities is](/blog/traceable-bill-of-quantities) oder sehen Sie sich die [Tarife](/pricing) an.
