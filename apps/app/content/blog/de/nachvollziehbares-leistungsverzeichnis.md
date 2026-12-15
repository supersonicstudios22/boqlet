---
title: Was ein nachvollziehbares Leistungsverzeichnis ist und wie Sie eine Zahl in 30 Sekunden vertreten
description: Formel, Werte und Elemente hinter jeder Position. Was ein LV nachvollziehbar macht, warum Messregeln Daten des Büros sind und wie Prüfung und Teilen passen.
date: 2026-12-15
key: traceable-bill-of-quantities
tags: [boq, traceability, review, quantities]
---

Früher oder später zeigt jemand auf eine Zelle und fragt: „Woher kommen die 412,6 m²?" Das kann ein Auftraggeber sein, ein Kostenmanager, ein Bieter, der die Ausschreibung kalkuliert, oder ein Kollege, der die Arbeit vor der Abgabe prüft. Wenn die Antwort einen Nachmittag Suche in einem Modell und einer Tabelle erfordert, ist die Zahl nicht wirklich vertretbar, so sorgfältig sie auch ermittelt wurde.

Ein nachvollziehbares Leistungsverzeichnis ist eines, bei dem diese Frage für jede Position eine schnelle Antwort hat. Dieser Artikel beschreibt, was das in der Praxis heißt, was dafür vorhanden sein muss und wie es zu Prüfung, Freigabe und Teilen passt.

## Was „nachvollziehbar" bedeutet

Eine Position in einem LV ist nachvollziehbar, wenn Sie ohne Nachfrage bei jemandem sehen können:

1. **Die Formel.** Wie die Menge berechnet wurde, in Worten, denen eine prüfende Person folgen kann: zum Beispiel Fläche beider Seiten, abzüglich Öffnungen über einer bestimmten Größe.
2. **Die Werte.** Jeden Parameter, den die Formel verwendet hat: Dicken, Abzugsschwellen, Faktoren, und woher jeder stammt.
3. **Die Elemente.** Welche Modellelemente die Position speisen, wie viel jedes beiträgt und wo im Gebäude sie liegen.
4. **Die Entscheidungen.** Auf welchen Antworten auf offene Rückfragen die Zahl beruht, wer sie gegeben hat und wann.
5. **Die Bearbeitungen.** Ob eine Person die Zahl geändert hat, wie der gemessene Wert lautete, wer sie geändert hat und warum.

Die meisten Ausgaben einer Mengenermittlung liefern höchstens das Erste. Eine Zahl in einer Excel-Zelle trägt nichts davon.

## Eine Zahl in 30 Sekunden vertreten

So sieht die Prüfung einer Position aus, wenn alle fünf Punkte vorhanden sind. Nehmen wir eine Position Außenwand, Ziegel auf Block, 267,16 m².

**Sekunde 0 bis 10: die Erklärung.** Die Position öffnet sich mit „So wird gerechnet", dem Nachweis in einfachen Schritten, zum Beispiel:

> Fläche beider Seiten von 12 Wänden = 312,40 m². Abzüglich 8 Öffnungen größer als 0,5 m² = −45,24 m². Ergebnis 267,16 m².

Jeder Schritt lässt sich zu den Elementen aufklappen, die er umfasst. Jede Einstellung darin, etwa die Schwelle von 0,5 m², verlinkt auf die Stelle, an der das Regelwerk des Büros sie festlegt.

**Sekunde 10 bis 20: die Elemente.** „In 3D zeigen" hebt genau die Wände hinter der Position hervor und blendet den Rest als Geisterbild aus. Jedes Element ist mit GlobalId, Modell, seinem Anteil an der Menge und den Eingaben aufgelistet, aus denen es gemessen wurde, jeweils mit Quelle: „Dicke 0,417 m, aus dem Materialschichtensatz" oder „Nettovolumen 4,587 m³, aus dem eigenen Property Set des Autorenwerkzeugs".

**Sekunde 20 bis 30: die Ermessensentscheidungen.** Wurde ein Widerspruch zwischen angegebenem Wert und Geometrie aufgelöst oder ein fehlender Wert ergänzt, nennt der Schritt diese Entscheidung, wer sie beantwortet hat und wann. Hat jemand die Menge überschrieben, zeigt die Position die Bearbeitung, darunter den Wert der Engine, wer sie vorgenommen hat und den angegebenen Grund.

An diesem Punkt wechselt das Gespräch von „Stimmt diese Zahl?" zu „Sind wir mit der Art der Ermittlung einverstanden?", und das ist das Gespräch, das sich lohnt.

## Vier Arten von Mengen, gekennzeichnet

Ein nachvollziehbares LV ist ehrlich darüber, woher jede Zahl stammt. boqlet kennzeichnet jede Position mit ihrer Quelle:

| Quelle | Bedeutung | Beispiel |
|---|---|---|
| Gemessen | Aus dem Modell, gegen die Geometrie geprüft | Wandfläche aus ihren gemessenen Seiten |
| Abgeleitet | Aus anderen Positionen berechnet, mit gezeigter Formel | Schalung aus Wandfläche; Anstrich aus Gipskartonfläche |
| Manuell | Von einer Person ergänzt, ohne Modell dahinter | Baustelleneinrichtung, eine Pauschale |
| Markiert | Konnte nicht bestimmt werden; mit Grund behalten | Eine Länge, wo das Modell nur eine Anzahl hat |

Eine Position kann zusätzlich als **zu bestätigen** gekennzeichnet sein, wenn sie eine Menge hat, aber einen genaueren Blick braucht: Einigen ihrer Elemente fehlte ein Wert, oder ein Widerspruch ist noch offen. Markierte Positionen werden nie verworfen. Eine fehlende Position in einer Ausschreibung ist schlimmer als eine leere mit Begründung.

## Messregeln sind Daten des Büros

Der Nachweis bedeutet nur etwas, wenn die Regeln dahinter sichtbar sind und jemandem gehören. In vielen Werkzeugen ist die Messlogik in die Software eingebaut: eine feste Vorstellung davon, was abzuziehen ist, welche Seite gemessen wird, wann von m² auf m³ gewechselt wird. Will ein Auftraggeber oder eine lokale Praxis es anders, sind Sie festgelegt.

In boqlet sind drei Dinge Daten, die dem Büro gehören und die es bearbeitet:

- **Regelwerke** bestimmen, wie gemessen wird: was zählt, wie Positionen sich aufteilen (nach Typ, Geschoss, Layer), Einheiten, Abzüge, Rundung. Das sind die Einstellungen, die Zahlen verändern.
- **Klassifikationen** bestimmen, wie Positionen codiert und gruppiert werden, mit Positionsnummern und Positionstexten. Sie verändern nie eine Zahl: Der Wechsel von einem Codesystem zu einem anderen gruppiert dieselben Mengen neu.
- **Wörterbücher** bestimmen, was Namen bedeuten, sodass „BETON C25" und „Concrete - Cast in Situ" beide zu Beton aufgelöst werden.

Jedes ist versioniert. Ein Büro bearbeitet einen Entwurf, prüft ihn vor der Veröffentlichung an einem Modell in der Vorschau und veröffentlicht eine nummerierte Version. Jeder Lauf speichert die genauen verwendeten Versionen, sodass eine Änderung der Bibliothek morgen kein heute erzeugtes LV verändert. Der Nachweis kann immer die Regel und die Einstellung nennen, die eine Zahl hervorgebracht haben, und es sind die eigenen des Büros.

## Prüfung und Freigabe durch eine fachkundige Person

Ein nachvollziehbares LV ist kein zertifiziertes. Modellbasierte Mengen sind ein Entwurf, den eine fachkundige Person prüft und freigibt; die Aufgabe der Software ist, diese Prüfung schnell und gut informiert zu machen.

In boqlet hat ein LV eine Arbeitsversion, die bearbeitet und bei Modelländerungen neu erzeugt wird, und gespeicherte Versionen, die endgültig gesperrt sind. Büros, die eine förmliche Prüfung wollen, können die Freigabe in den Tarifen aktivieren, die sie enthalten:

- **Zur Prüfung einreichen** statt direkt zu speichern, mit Auswahl der Prüfenden.
- Die **Prüfansicht** zeigt das Blatt schreibgeschützt, die Änderungen seit der letzten gespeicherten Version, die offenen Rückfragen, jede Positionsbearbeitung mit Grund, Autor und Zeitpunkt, die manuellen Positionen und die Warnungen. Prüfende kommentieren je Position oder insgesamt.
- Die prüfende Person **gibt frei** oder **fordert Änderungen an**. Mit Vier-Augen-Prinzip kann die einreichende Person ihre eigene Arbeit nicht freigeben.
- Einmal gespeichert, ist die Version eingefroren: Blatt, Positionsnummern und Excel bleiben genau so, wie sie waren.

Jede Datenänderung, von einer Antwort über eine Positionsbearbeitung bis zu einem veröffentlichten Regelwerk, wird mit Vorher und Nachher in ein nur anfügbares Audit-Protokoll geschrieben.

## Teilen mit Auftraggebern

Nachvollziehbarkeit ist am wertvollsten, wenn die lesende Person außerhalb des Büros sitzt. Ein Auftraggeber oder Investor hat selten das Autorenwerkzeug oder die Zeit, das Modell zu öffnen, kann aber die Erklärung einer Position im Browser nachvollziehen.

Die Freigabelinks von boqlet sind öffentlich, schreibgeschützt und widerrufbar. Sie öffnen sich ohne Konto und zeigen, je nach Wahl des Büros, dasselbe Blatt, die Erklärung „So wird gerechnet" und die 3D-Ansicht, die das Büro sieht. Das Büro entscheidet:

- welche Version der Link zeigt: eine Version, wie sie jetzt ist, oder immer die zuletzt gespeicherte;
- ob Positionsdetails, die 3D-Ansicht, das Berechnungsprotokoll und ein Excel-Download enthalten sind;
- ob Bearbeitungen als Bearbeitungen mit dem gemessenen Wert gezeigt werden;
- wann der Link abläuft; er kann jederzeit widerrufen werden.

Rückfragen, Entscheidungen, Begründungen von Bearbeitungen, Verlauf und Teamnamen werden über einen Freigabelink nie angezeigt. Der Excel-Export kann ein Blatt Berechnung mit derselben Erklärung enthalten, und ein Dimensionsblatt listet die Elemente jeder Position mit ihren Abmessungen, wie die Arbeitsunterlagen einer Person, die die Mengen ermittelt.

## Eine Checkliste für ein nachvollziehbares LV

Mit welchem Werkzeug auch immer, eine prüfende Person sollte bei jeder Position jede dieser Fragen mit Ja beantworten können:

1. Sehe ich die Formel in Worten, nicht nur eine Zahl?
2. Sehe ich jeden Parameter und woher sein Wert stammt?
3. Sehe ich die Elemente hinter der Position und kann sie im Modell auswählen?
4. Ergeben die Elementanteile zusammen die Positionsmenge?
5. Ist klar, ob die Menge gemessen, abgeleitet, manuell oder markiert ist?
6. Wenn jemand die Zahl bearbeitet hat, sehe ich den ursprünglichen Wert, wer sie geändert hat und warum?
7. Sind die Messregeln irgendwo aufgeschrieben, wo ich sie lesen kann, und versioniert?
8. Ist die Version, die ich ansehe, gesperrt, sodass sie sich nach meiner Freigabe nicht mehr ändern kann?

Lautet eine Antwort Nein, kann die Zahl trotzdem stimmen, lässt sich aber nicht schnell vertreten.

## Fazit

Nachvollziehbarkeit macht aus einem LV, dem man vertrauen muss, ein Dokument, das man prüfen kann. boqlet ist so gebaut, dass jede Position ihre Formel, ihre Werte, ihre Elemente und ihre Entscheidungen trägt und sie über Bearbeitungen, Fortschreibungen und Teilen hinweg behält. Ändert sich eine Planung, gilt dasselbe für die Unterschiede: siehe [comparing two model versions line by line](/blog/boq-revisions-after-design-change). Die [Tarife](/pricing) zeigen, was jeder enthält.
