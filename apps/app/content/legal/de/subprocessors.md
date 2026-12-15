---
title: Unterauftragsverarbeiter
description: Die Dienstleister, die für boqlet personenbezogene Daten verarbeiten, was sie tun, welche Daten sie sehen und wo.
date: 2026-12-15
key: subprocessors
---

*Dies ist eine Übersetzung. Die englische Fassung ist verbindlich.*

## 1. Zweck dieser Seite

1. Ein Unterauftragsverarbeiter ist ein Dienstleister, der in unserem Auftrag personenbezogene Daten verarbeitet, damit wir boqlet betreiben können. Diese Seite listet sie auf, wie in unserem [Auftragsverarbeitungsvertrag](/dpa) (dort Anhang 3) und in unserer [Datenschutzerklärung](/privacy) beschrieben.
2. Jeder Unterauftragsverarbeiter ist durch einen schriftlichen Vertrag mit Datenschutzpflichten gebunden, die mindestens so schützend sind wie unsere. Wir bleiben für ihn verantwortlich.
3. Dienste mit dem Vermerk **bei Aktivierung** nutzen wir nur, solange wir sie eingeschaltet haben. Wird ein Dienst nicht genutzt, erhält er keine Daten.

## 2. Unterauftragsverarbeiter

| Dienst | Anbieter und Standort | Zweck | Personenbezogene Daten | Wann |
|---|---|---|---|---|
| Hosting | {{hostingProvider}}, {{hostingLocation}} | Betreibt die Anwendung, die Datenbank und den Dateispeicher | Alle Daten in boqlet: Konto- und Organisationsdaten, Kundeninhalte (Modelle, Leistungsverzeichnisse und deren Inhalte), Protokolle | Immer |
| Backups | {{backupLocation}} | Bewahrt verschlüsselte Kopien der Datenbank und des Dateispeichers zur Wiederherstellung auf | Dieselben wie beim Hosting, verschlüsselt | Immer |
| E-Mail-Versand | {{emailProvider}} | Versendet Service-E-Mails: Einladungen, Anmelde- und Rücksetzlinks, Benachrichtigungen | Name und E-Mail-Adresse der Empfänger, Text der E-Mail (der ein Projekt oder ein Leistungsverzeichnis nennen kann) | Immer |
| Menschlichkeitsprüfung | Cloudflare, Inc. (Cloudflare Turnstile), USA, globales Netzwerk; oder Friendly Captcha GmbH, Deutschland (EU) | Unterscheidet Menschen von Bots in den Formularen für Registrierung und Kontakt | IP-Adresse, Browser- und Geräteinformationen | Bei Aktivierung |
| Webanalyse | Ein Plausible-kompatibler Analysedienst, auf unserem eigenen Hosting betrieben oder von Plausible Insights OÜ, Estland (EU) | Zählt Website-Besuche aggregiert und ohne Cookies | Aufgerufene Seiten, Referrer, Browsertyp, Land; die IP-Adresse dient nur dazu, einzelne Besuche zu zählen, und wird nicht gespeichert | Bei Aktivierung |
| Fehlerverfolgung | Functional Software, Inc. (Sentry), USA, mit Datenspeicherung in der EU-Region | Meldet Fehler in der Anwendung, damit wir sie beheben können | Technische Fehlerdetails, Seitenadresse, Browser und Betriebssystem, Nutzer-ID, IP-Adresse | Bei Aktivierung |

## 3. Keine Unterauftragsverarbeiter, zur Transparenz aufgeführt

| Dienst | Anbieter und Standort | Rolle | Daten |
|---|---|---|---|
| Zahlungen | Paddle.com Market Limited, Vereinigtes Königreich | Merchant of Record und Wiederverkäufer für Self-Serve-Tarife und Pässe. Paddle ist **eigenständiger Verantwortlicher** für die von ihm erhobenen Zahlungsdaten, gemäß seiner eigenen [Datenschutzerklärung](https://www.paddle.com/legal/privacy) | Name, E-Mail-Adresse, Rechnungsadresse, Zahlungsdaten, USt-IdNr., Kaufhistorie |
| Abfrage des buildingSMART Data Dictionary | buildingSMART International, öffentlicher bSDD-Dienst | Eine optionale Funktion, die der Inhaber oder ein Administrator einer Organisation einschalten kann. Sie wird auf Weisung des Kunden genutzt | Nur Bauteilnamen aus Modellen; keine Daten über Personen |

## 4. Übermittlungen außerhalb der EU

Verarbeitet ein oben genannter Anbieter personenbezogene Daten außerhalb des Europäischen Wirtschaftsraums oder des Vereinigten Königreichs, ist die Übermittlung durch einen Angemessenheitsbeschluss oder durch die Standardvertragsklauseln der Europäischen Kommission gedeckt (bei Daten aus dem Vereinigten Königreich mit dem UK-Addendum). Einzelheiten stehen in Abschnitt 12 des [Auftragsverarbeitungsvertrags](/dpa).

## 5. Wie wir Änderungen ankündigen

1. Bevor ein neuer oder ersetzter Unterauftragsverarbeiter beginnt, personenbezogene Daten von Kunden zu verarbeiten, aktualisieren wir diese Seite und informieren die Inhaber jeder Kundenorganisation mindestens **30 Tage** vorher per E-Mail oder in der App. In einem Notfall kann die Frist kürzer sein; wir erklären dann, warum.
2. Ein Kunde kann innerhalb der Ankündigungsfrist aus berechtigten Datenschutzgründen widersprechen, indem er an {{privacyEmail}} schreibt, wie in Abschnitt 6 des [Auftragsverarbeitungsvertrags](/dpa) geregelt.
3. Das Datum am Anfang dieser Seite zeigt, wann sie zuletzt geändert wurde.
