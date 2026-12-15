---
title: Vertrauen und Sicherheit
description: Wo boqlet Ihre Daten speichert, wie sie geschützt sind, wer sie sehen kann und wie Sie eine Sicherheitslücke melden.
date: 2026-12-15
key: trust
---

*Dies ist eine Übersetzung. Die englische Fassung ist verbindlich.*

Ihre Modelle und Leistungsverzeichnisse sind die Arbeit Ihres Unternehmens. Diese Seite beschreibt in klaren Worten, wie wir damit umgehen. Verbindlich sind die [Nutzungsbedingungen](/terms), der [Auftragsverarbeitungsvertrag](/dpa) und die [Datenschutzerklärung](/privacy).

## 1. Wo Ihre Daten liegen

1. boqlet läuft in der Europäischen Union: Anwendung, Datenbank und Dateispeicher werden bei {{hostingProvider}} in {{hostingLocation}} gehostet.
2. Backups werden in {{backupLocation}} aufbewahrt.
3. Die Unternehmen, die uns beim Betrieb von boqlet unterstützen, stehen auf der Seite [Unterauftragsverarbeiter](/subprocessors).

## 2. Wer Ihre Projektinhalte sehen kann

1. **Ihre Organisation entscheidet.** Innerhalb von boqlet sehen Personen ein Projekt nur, wenn sie darin eine Rolle haben oder Inhaber oder Administrator der Organisation sind. Jede Anfrage wird auf unserem Server anhand der Organisation und Rolle der Person geprüft.
2. **Andere Organisationen nie.** Jede Datenbankabfrage ist auf eine Organisation begrenzt, und automatisierte Tests prüfen bei jeder Änderung, dass eine Organisation nicht an die Daten einer anderen gelangt.
3. **Wir sehen sie nicht ein.** Unsere Administrationskonsole zeigt Kontometadaten, Zähler und Nutzungsangaben, etwa wie viele Projekte oder Leistungsverzeichnisse eine Organisation hat und wie lange ihre Jobs dauerten. Sie zeigt nie Modelle, Datei- oder Projektnamen, Positionen, Texte, Entscheidungen oder Preise. Jede Ansicht und jede Aktion in der Konsole wird protokolliert, Aktionen erscheinen zudem im eigenen Audit-Log Ihrer Organisation. Wir sehen Ihre Inhalte nur ein, wenn Sie uns darum bitten, etwa in einer Supportanfrage, oder wenn Sicherheit oder Gesetz es verlangen.
4. **Freigabelinks zeigen nur, was Sie einschließen.** Ein Freigabelink ist schreibgeschützt, kann ablaufen, lässt sich sofort widerrufen und zeigt nie Mitgliedernamen, Rückfragen, Entscheidungen oder Änderungsbegründungen. Ein Inhaber oder Administrator kann alle Freigabelinks der Organisation auf einmal abschalten.
5. **Wir trainieren nicht damit.** Wir verwenden Ihre Inhalte nicht, um Modelle des maschinellen Lernens zu trainieren, und wir verkaufen sie nicht.

## 3. Wie wir sie schützen

1. **Verschlüsselung bei der Übertragung.** Jede Verbindung nutzt TLS mit HTTP Strict Transport Security.
2. **Verschlüsselung der Backups.** Backups, die den Hauptserver verlassen, werden zuvor verschlüsselt.
3. **Verschlüsselung im Ruhezustand.** Auf dem Hauptserver sind ruhende Daten durch die Maßnahmen unseres Hosting-Anbieters geschützt.
4. **Passwörter** haben mindestens 15 Zeichen und werden nur als Argon2id-Hashes gespeichert.
5. **Kurzlebige Dateilinks.** Modelle und Exporte werden nur über signierte Links herunter- und hochgeladen, die für eine Datei und wenige Minuten gelten (eine Stunde für einen Upload).
6. **Isolierte Verarbeitung.** Hochgeladene Modelle werden in getrennten Workern mit strengen Limits verarbeitet, die keine Speicher-Zugangsdaten besitzen und nur Links zu den Dateien ihres eigenen Jobs erhalten.
7. **Eine strikte Content-Security-Policy** im Browser sowie Begrenzungen für Anmeldeversuche, Registrierungs- und Passwort-Rücksetzanfragen und den Datenverkehr über Freigabelinks.

## 4. Anmeldung und Zugriffskontrolle

1. **Zwei-Schritt-Anmeldung** mit einer Authenticator-App und Wiederherstellungscodes. Jede Person kann sie aktivieren; eine Organisation kann sie für alle ihre Mitglieder vorschreiben. Unsere eigenen Administratoren müssen sie nutzen.
2. **Single Sign-on** mit Ihrem Identitätsanbieter über OpenID Connect (mit PKCE) für die E-Mail-Domains, deren Kontrolle Ihre Organisation nachgewiesen hat. Sie können es für diese Domains verbindlich machen.
3. **SCIM-Provisionierung** hält Ihre Mitglieder und Teams mit Ihrem Verzeichnis synchron; wird jemand dort entfernt, enden sein Zugriff und seine Sitzung in boqlet sofort.
4. **Eine aktive Sitzung pro Person.** Wer sich anderswo anmeldet, wird gefragt, ob die andere Sitzung beendet werden soll. Inaktive Sitzungen enden standardmäßig nach 12 Stunden oder früher, wenn Ihre Organisation es festlegt.
5. **Rollen** in der Organisation und in jedem Projekt bestimmen, wer bearbeiten, freigeben, bestätigen, teilen oder verwalten darf.

## 5. Audit-Log

Jede Änderung in boqlet erzeugt einen Eintrag im Audit-Log der Organisation: wer was wann getan hat. Auch Anmeldungen, fehlgeschlagene Anmeldungen, Sitzungsübernahmen und Änderungen an der Zwei-Schritt-Anmeldung werden erfasst. Inhaber und Administratoren können das Log einsehen; wie lange es aufbewahrt wird, hängt von Ihrem Tarif ab.

## 6. Backups und Wiederherstellung

Datenbank und Dateispeicher werden stündlich gesichert. Backups werden 14 Tage aufbewahrt, vom Hauptserver auf verschlüsselten Speicher kopiert, und Wiederherstellungen werden getestet. Unsere Ziele sind, höchstens eine Stunde Daten zu verlieren und nach einem schweren Ausfall binnen vier Stunden wieder bereit zu sein.

## 7. Ihre Daten, Ihr Ausstieg

1. **Export jederzeit.** Inhaber und Administratoren können die Daten der Organisation als Zip-Datei herunterladen: Voreinstellungen, Projekte, Modelle mit ihren Originaldateien, Leistungsverzeichnisse mit ihren Versionen, Bearbeitungen, Entscheidungen und das Audit-Log. Der Export funktioniert auch, wenn die Organisation gesperrt ist.
2. **Ein Downgrade löscht nie Daten.** Endet ein Tarif, bleiben Ihre Projekte erhalten; Projekte über dem Limit des neuen Tarifs werden schreibgeschützt.
3. **Das Löschen einer Organisation** entfernt alle ihre Daten einschließlich der Dateien spätestens binnen 30 Tagen; Backups laufen danach binnen 14 Tagen ab.
4. **Das Löschen Ihres Kontos** anonymisiert Sie sofort: Ihr Name wird zu „Deleted user“, und Ihre E-Mail-Adresse wird entfernt.

## 8. Wenn etwas schiefgeht

Betrifft ein Sicherheitsvorfall personenbezogene Daten Ihrer Organisation, informieren wir deren Inhaber unverzüglich, in jedem Fall binnen 72 Stunden nach Kenntnis, mit dem, was wir wissen, und dem, was wir dagegen tun.

## 9. Was wir nicht behaupten

Wir verfügen derzeit über keine Sicherheitszertifizierungen wie ISO/IEC 27001 oder SOC 2. Wir beschreiben hier, was wir tatsächlich tun, und aktualisieren diese Seite, wenn sich das ändert. Wenn Ihr Unternehmen Antworten auf einen Sicherheitsfragebogen benötigt, schreiben Sie an {{securityEmail}}.

## 10. Eine Sicherheitslücke melden

Wir freuen uns über Meldungen von Sicherheitsforschern. Bitte schreiben Sie an **{{securityEmail}}** mit einer Beschreibung des Problems, den Schritten zur Reproduktion und den möglichen Auswirkungen.

Bitte beachten Sie beim Testen:

- Nutzen Sie nur Ihre eigenen Konten und Organisationen und greifen Sie nie auf Daten anderer zu, ändern oder löschen Sie sie nicht.
- Führen Sie keine Denial-of-Service- oder Lasttests, keinen Spam, kein Social Engineering und keine physischen Angriffe durch.
- Hören Sie auf und informieren Sie uns, sobald Sie an Daten gelangen, die nicht Ihnen gehören.
- Geben Sie uns angemessene Zeit, das Problem zu beheben, bevor Sie etwas veröffentlichen, und stimmen Sie den Zeitpunkt mit uns ab.

Wir bestätigen Ihre Meldung, halten Sie während der Behebung auf dem Laufenden und nennen Sie auf Wunsch als Entdecker. Wenn Sie diese Regeln in gutem Glauben einhalten, werden wir wegen Ihrer Forschung keine rechtlichen Schritte gegen Sie einleiten. Ein bezahltes Bug-Bounty-Programm betreiben wir derzeit nicht.

## 11. Mit wem Sie einen Vertrag haben

boqlet wird von {{companyName}}, {{companyAddress}}, bereitgestellt. Die Unternehmensangaben stehen im [Impressum](/imprint).

- Sicherheit: {{securityEmail}}
- Datenschutz: {{privacyEmail}}
- Alles andere: {{contactEmail}}
