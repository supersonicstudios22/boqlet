---
title: Wir haben hunderte öffentliche IFC-Dateien aus Dutzenden Autorenwerkzeugen untersucht. Das lässt Mengen scheitern.
description: Was 309 öffentliche IFC-Dateien aus 28 Anwendungen über Exporte zeigen, die Mengen verfälschen, von ungültigen Dateien bis zu unbekannten Namen.
date: 2026-12-15
key: ifc-export-quality-across-authoring-tools
tags: [ifc, export, data-quality, quantities]
---

Jedes Werkzeug für die Mengenermittlung verspricht, „jedes IFC" zu lesen. Die ehrliche Frage ist, was geschieht, nachdem sich die Datei geöffnet hat. Um das herauszufinden, haben wir die öffentlichen IFC-Dateien aus mehreren offenen Repositorien katalogisiert, den Header jeder Datei gelesen und unsere Mengenengine auf möglichst vielen Dateien laufen lassen. Dieser Artikel fasst den Katalog zusammen: was wir betrachtet haben, was „getestet" bedeutet und welche Probleme immer wieder auftraten.

Alle folgenden Zahlen stammen aus unserem Korpuskatalog, Stand der letzten Aktualisierung (12. Oktober 2026). Es sind Dateizahlen, keine Bewertungen eines Werkzeugs oder Projekts.

## Was wir betrachtet haben

Der Katalog führt Dateien aus fünf öffentlichen Quellen: die Zertifizierungsdatensätze von buildingSMART, die Beispiele der buildingSMART-Spezifikation IFC 4.x, das OpenIFC Model Repository, Modelle des EU-Projekts DURAARK und einen archivierten Datensatz eines realen Wohnbauprojekts. Außerdem enthält er Verweise aus einem öffentlichen Index, deren Downloads nicht mehr funktionieren.

| Schritt | Dateien |
|---|---:|
| Einträge im Katalog | 449 |
| Download-Link tot | 17 |
| Nicht lesbar (STEP-Syntaxfehler) | 5 |
| Schema älter als IFC2x3 | 47 |
| Nur anhand des Headers klassifiziert, nicht ausgeführt | 71 |
| **Durch die Engine gelaufen** | **309** |

Von den 71 nur klassifizierten Dateien wiederholten 40 eine Kombination aus Werkzeug, Version, Schema und Fachdisziplin, die wir bereits ausgeführt hatten, 7 waren 4D-Momentaufnahmen eines bereits ausgeführten Modells, und der Rest war für diesen Durchlauf zu groß. Insgesamt wurden 30 Dateien über 60 MB, die größte mit 288 MB, nicht ausgeführt. Die größte ausgeführte Datei hatte 60 MB; die meisten Elemente in einer Datei waren 11.451.

### Was „getestet" hier bedeutet

Das ist wichtig, deshalb sagen wir es klar. Eine Datei gilt als **getestet**, wenn die Engine sie gelesen, daraus mit Beispiel-Presets ein Leistungsverzeichnis erzeugt hat und beide Ergebnisse gegen unsere Datenverträge wohlgeformt waren. Getestet heißt: *Die Engine läuft darauf, und das Ergebnis ist wohlgeformt.* Es heißt **nicht**, dass die Mengen geprüft wurden. Gegen eine unabhängige Messung wurden Mengen nur an wenigen Referenzdateien geprüft, etwa an einem öffentlichen Beispiel-Duplex und an den buildingSMART-Beispielen, nicht an diesem Korpus.

Die 309 getesteten Dateien teilen sich in zwei Status:

- **Vollständig** (142 Dateien): Es blieb keine Rückfrage offen, die das LV blockiert.
- **Eingaben nötig** (167 Dateien): Die Engine lief, aber mindestens eine blockierende Rückfrage war offen, meist ein Materialname, den das Wörterbuch nicht kannte.

In diesem Durchlauf gab es keine Engine-Fehler und keine Zeitüberschreitungen.

## Werkzeuge, Schemata und Alter

Die 309 getesteten Dateien tragen in ihren Headern 30 verschiedene Werkzeugbezeichnungen: 28 benannte Anwendungen, dazu Dateien, deren Header kein erkennbares Werkzeug nennt (20 Dateien), und die von Hand geschriebenen Spezifikationsbeispiele (46 Dateien). Sie reichen von Entwurfswerkzeugen wie Archicad, Revit, Tekla Structures, Allplan und Vectorworks über TGA-Werkzeuge bis zu Konvertern und Testanwendungen.

| Schema | Getestete Dateien |
|---|---:|
| IFC2x3 | 222 |
| IFC4 | 31 |
| IFC4.3 | 56 |

Die Zahl für IFC4.3 schmeichelt dem Korpus: 46 der 56 sind von Hand geschriebene Spezifikationsbeispiele, die übrigen 10 sind eine Zertifizierungsszene, die von einem einzigen Werkzeug exportiert wurde. Eine IFC4.3-Datei aus einem realen Projekt haben wir nicht.

Der Korpus ist außerdem alt. Von den 251 getesteten Dateien mit lesbarem Exportdatum wurden 190 vor 2017 exportiert, 31 zwischen 2017 und 2024, und 30 sind die Zertifizierungsszene von 2026. Öffentliche IFC-Dateien sind eher solche, die jemand vor Jahren geteilt hat. Bedenken Sie das bei den folgenden Lehren: Neuere Exporter beheben manche dieser Probleme, und manche betreffen die Art, wie Modelle aufgebaut sind, nicht den Exporter.

## Lehre 1: Manche Dateien sind überhaupt kein brauchbares IFC

Fünf Dateien konnten wegen STEP-Syntaxfehlern gar nicht gelesen werden. An anderer Stelle im Katalog stießen wir auf einen Versionsverwaltungs-Zeiger, der anstelle des Modells gespeichert war, und auf Dateien, deren Name ein Autorenwerkzeug behauptete, während der Header ein anderes nannte.

Was zu tun ist: Vertrauen Sie nie einem Dateinamen. Der Header (die ersten Zeilen der Datei) nennt das Schema und in der Regel die Anwendung und Version, die die Datei geschrieben hat. boqlet prüft beim Eingang einer Datei die ersten Bytes und den Header, und eine Datei, die kein IFC ist, ein nicht unterstütztes Schema nutzt oder nicht gelesen werden kann, scheitert mit einem klaren Grund, statt ein leeres LV zu erzeugen.

## Lehre 2: Alte Schemata sind weiter im Umlauf

47 Dateien nutzen Schemata, die älter als IFC2x3 sind: 23 IFC 2.0, 8 IFC2x und 16 IFC2x2. Unser Leser, wie die quelloffene Bibliothek, auf der er beruht, liest nur IFC2x3, IFC4 und IFC4.3.

Bei einem neuen Projekt werden Sie kaum IFC2x2 erhalten, aber Archive und Sanierungsvorhaben bringen sie zurück. Die Lösung liegt beim Absender: das Quellmodell in einem aktuellen Werkzeug öffnen und neu exportieren.

## Lehre 3: Die Engine lief, die Namen nicht

Das ist der größte Einzelbefund. 167 der 309 getesteten Dateien endeten mit „Eingaben nötig", und **161 davon wurden durch Materialnamen blockiert, die das Wörterbuch nicht erkannte**. Die übrigen 6 wurden durch Werte blockiert, die eine Regel brauchte und die Datei nicht enthielt. Über die 167 Dateien gab es 1.209 blockierende Rückfragen, etwa sieben pro Datei.

Lässt man die von Hand geschriebenen Spezifikationsbeispiele und die Zertifizierungsszene weg und betrachtet nur Dateien aus realen Projekten, brauchten 154 von 228 Eingaben.

Die Namen fielen in wenige Gruppen:

- **Namen in der Landessprache.** Niederländische, deutsche und norwegische Materialnamen machten zusammen mit Namen in anderen Schriften den Hauptteil des Rests aus.
- **Platzhalter.** In mindestens 62 Dateien fand sich unter den blockierenden Namen ein Platzhalter: „Default", „Undefined/Undefined", `<Unnamed>`, „Name of the material used for the wall" oder das lokale Wort für „leer".
- **Bürocodes und Produktnamen.** Layernamen mit der Nummerierung eines Büros, der Produktname eines Herstellers, eine Farbe oder ein Render-Material wie „Matte".

Nichts davon ist im strengen Sinn ein Fehler der Datei. IFC standardisiert die Klasse eines Elements, nicht die Wörter in seinem Namen. Aber eine Mengenermittlung kann „Default" nicht bepreisen, und ein Werkzeug, das einen unbekannten Namen stillschweigend auf die nächstliegende Vermutung abbildet, liefert Zahlen, die niemand vertreten kann. Wir behandeln einen unbekannten Namen als Rückfrage, die einmal beantwortet und dann gemerkt wird, und haben zusätzlich zum englischen Wörterbuch Wörterbücher für mehrere Sprachen ergänzt. In der aktuellen Engine werden Namen, die das Wörterbuch als Platzhalter erkennt, etwa „Default", weiterhin abgefragt, blockieren das LV aber nicht.

## Lehre 4: Elemente ohne Material oder Geometrie

Die Eingangsprüfung der Engine läuft bei jeder Datei, bevor etwas gemessen wird. In den getesteten Dateien ergab sie:

| Prüfung | Dateien | Elemente |
|---|---:|---:|
| Element ohne Material | 65 | 11.156 |
| Element ohne Körpergeometrie | 77 | 8.575 |

Ein Element ohne Material kann trotzdem gezählt und oft gemessen werden, aber jede Regel, die nach Material auswählt (Beton, Mauerwerk, Holz), kann es nicht einordnen. Ein Element ohne Geometrie lässt sich nur aus Mengen messen, die der Exporter geschrieben hat; gibt es keine, bleibt die Position markiert.

Elemente ohne Material stammen oft von Stahlanschlüssen, generischen Objekten und Familien, denen nie ein Material zugewiesen wurde. Elemente ohne Geometrie sind oft Platzhalter, Baugruppen, deren Teile im Modell einer anderen Fachdisziplin liegen, oder Beschriftungsobjekte, die als Bauteile exportiert wurden.

## Lehre 5: Verlassen Sie sich nicht auf eine einzige Zahl

Die Prüfung vergleicht außerdem, was das Autorenwerkzeug angibt, mit dem, was die Geometrie sagt:

| Prüfung | Dateien | Elemente |
|---|---:|---:|
| Angegebenes Volumen weicht um mehr als 1 % von der Geometrie ab | 50 | 10.742 |
| Netz mit inkonsistenter Flächenorientierung (vor dem Messen repariert) | 66 | 188 |
| Netz nicht geschlossen (geometrisches Volumen unzuverlässig) | 115 | 390 |

Nicht jede Abweichung ist ein Fehler. Ein angegebenes Volumen berücksichtigt meist Anschlüsse, während die Rohgeometrie die Überlappung zählt, wo zwei Wände zusammentreffen; kleine Abweichungen sind daher zu erwarten. Wie große aussehen, zeigte aber das Referenz-Duplex: Eine Trennwand, deren Netz eine inkonsistente Flächenorientierung hatte, maß roh 433 m³ und nach der Reparatur 25,83 m³. Ein anderes öffentliches Beispiel, mit dem wir testen, gibt jedes Deckenvolumen tausendfach zu groß an, ein Einheitenfehler im Export.

Deshalb behält boqlet beide Zahlen. Der angegebene Wert wird verwendet, wenn er plausibel ist; die Geometrie, wenn der angegebene Wert offensichtlich abweicht; eine Differenz über der Schwelle des Büros wird zur Rückfrage; und jeder übernommene Wert hält fest, woher er stammt.

## Lehre 6: Proxys, verflachte Daten und fehlende Mengensätze

Der Katalog zählt diese Fälle nicht pro Datei, aber sie kamen oft genug vor, um sie zu nennen:

- **Proxys.** Infrastruktur, die nach IFC2x3 oder IFC4 exportiert wird, kommt als generische Proxys innerhalb eines „Gebäudes" an, weil diese Schemata keine Straßen- oder Schienenklassen haben. Nur IFC4.3 kennt sie. Viele Gebäudemodelle exportieren außerdem Möbel, Ausstattung und Außenanlagenobjekte als Proxys.
- **Verflachte Exporte.** Ein 4D-Werkzeug exportierte ein Entwurfsmodell ohne Materialien, ohne Typen und mit allen Property Sets in einem einzigen Set zusammengedrückt. Die Engine liest ein solches Set inzwischen in die Sets zurück, die es nennt, aber keine Mengenermittlung kann einen Typ wiederherstellen, der nie geschrieben wurde.
- **Keine Mengensätze.** Manche Dateien, darunter das Referenz-Duplex, enthalten überhaupt keine IFC-Basismengen, nur die eigenen Eigenschaftswerte des Autorenwerkzeugs. Die Engine misst dann aus der Geometrie und nutzt die Werte des Werkzeugs als Gegenprobe. Mehr dazu, was Basismengen enthalten, finden Sie in [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## Was dieser Korpus nicht aussagt

- **Genauigkeit.** Zu keiner Datei im Korpus gehört ein fachlich erstelltes Leistungsverzeichnis. Sauber zu laufen ist nicht dasselbe wie richtig zu messen.
- **Aktuelle Werkzeugversionen.** Nichts aus den neuesten Releases der wichtigsten Entwurfswerkzeuge, nichts aus quelloffenen, nativ IFC-basierten Werkzeugen.
- **Große Modelle.** Dateien über 60 MB wurden in diesem Durchlauf nicht ausgeführt.
- **Föderation im großen Maßstab.** Architektur und Tragwerk wurden nur an zwei realen Paaren kombiniert; ein TGA-Modell wurde noch nie föderiert.

Wir veröffentlichen die Grenzen, weil sie bestimmen, wie weit Sie sich auf die Ergebnisse stützen können.

## Eine kurze Checkliste für Ihren nächsten Export

1. Exportieren Sie IFC2x3 oder IFC4 aus einer aktuellen Werkzeugversion und verwenden Sie für jede Modellversion dieselbe Einstellung.
2. Öffnen Sie die Datei vor dem Versand in einem Viewer und lesen Sie den Header: Schema, Anwendung, Version.
3. Geben Sie jedem Element ein Material und ersetzen Sie Platzhalter wie „Default" vor dem Export.
4. Halten Sie Material- und Typnamen im Projekt einheitlich, in der Sprache, in der das Büro arbeitet.
5. Schalten Sie die Basismengen ein, wenn Ihr Exporter sie anbietet.
6. Vermeiden Sie Proxys, wo es eine passende IFC-Klasse gibt.

Die werkzeugspezifischen Einstellungen behandeln [exporting Revit to IFC for quantities](/blog/revit-ifc-export-for-quantities) und [the Archicad IFC translator for quantities](/blog/archicad-ifc-translator-for-quantities).

## Fazit

Das Muster über 309 Dateien ist eindeutig: Die Datei zu lesen ist selten das Schwierige. Schwierig ist, was die Datei unausgesprochen lässt, etwa ein unbekanntes Material, ein fehlender Wert oder zwei Zahlen, die einander widersprechen. boqlet ist darauf ausgelegt: Es meldet, was es gefunden hat, fragt nach, was es nicht entscheiden kann, und merkt sich die Antwort für die nächste Modellversion. Mehr dazu, wie es funktioniert, finden Sie im [Blog](/blog), die Tarife auf der [Preisseite](/pricing).
