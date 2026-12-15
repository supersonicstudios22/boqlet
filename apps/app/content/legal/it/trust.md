---
title: Fiducia e sicurezza
description: Dove boqlet conserva i vostri dati, come sono protetti, chi può vederli e come segnalare un problema di sicurezza.
date: 2026-12-15
key: trust
---

*Questa è una traduzione. Fa fede la versione inglese.*

I vostri modelli e i vostri computi metrici sono il lavoro del vostro studio. Questa pagina spiega in parole semplici come ce ne prendiamo cura. Gli impegni vincolanti sono nei [Termini](/terms), nell'[Accordo sul trattamento dei dati](/dpa) e nell'[Informativa sulla privacy](/privacy).

## 1. Dove risiedono i vostri dati

1. boqlet funziona nell'Unione europea: l'applicazione, il database e l'archiviazione dei file sono ospitati presso {{hostingProvider}} in {{hostingLocation}}.
2. I backup sono conservati in {{backupLocation}}.
3. Le aziende che ci aiutano a gestire boqlet sono elencate nella [pagina dei sub-responsabili](/subprocessors).

## 2. Chi può vedere i contenuti dei vostri progetti

1. **Decide la vostra organizzazione.** All'interno di boqlet, una persona vede un progetto solo se vi ha un ruolo, oppure se è proprietaria o amministratrice dell'organizzazione. Ogni richiesta viene verificata sul nostro server rispetto all'organizzazione e al ruolo della persona.
2. **Le altre organizzazioni non possono mai.** Ogni query al database è limitata a una sola organizzazione, e test automatici verificano a ogni modifica che un'organizzazione non possa raggiungere i dati di un'altra.
3. **Noi non li guardiamo.** La nostra console di amministrazione mostra metadati degli account, conteggi e dati di utilizzo, ad esempio quanti progetti o computi ha un'organizzazione e quanto sono durate le sue elaborazioni. Non mostra mai modelli, nomi di file o di progetti, voci del computo, testi, decisioni o prezzi. Ogni visualizzazione e azione nella console viene registrata, e le azioni compaiono anche nel registro di audit della vostra organizzazione. Guardiamo i vostri contenuti solo se ce lo chiedete, ad esempio in una richiesta di assistenza, oppure se lo richiedono la sicurezza o la legge.
4. **I link di condivisione mostrano solo ciò che includete.** Un link di condivisione è di sola lettura, può scadere, può essere revocato subito e non mostra mai nomi dei membri, domande, decisioni o motivazioni delle modifiche. Un proprietario o un amministratore può disattivare in una volta tutti i link di condivisione dell'organizzazione.
5. **Non li usiamo per l'addestramento.** Non usiamo i vostri contenuti per addestrare modelli di apprendimento automatico e non li vendiamo.

## 3. Come li proteggiamo

1. **Cifratura in transito.** Ogni connessione usa TLS, con HTTP Strict Transport Security.
2. **Cifratura dei backup.** I backup che lasciano il server principale vengono prima cifrati.
3. **Cifratura a riposo.** Sul server principale, i dati a riposo sono protetti dalle misure del nostro fornitore di hosting.
4. **Le password** hanno almeno 15 caratteri e sono memorizzate solo come hash Argon2id.
5. **Link ai file di breve durata.** Modelli ed esportazioni sono scaricati e caricati solo tramite link firmati validi per un solo file e per pochi minuti (un'ora per un caricamento).
6. **Elaborazione isolata.** I modelli caricati sono elaborati in worker separati con limiti rigorosi, che non dispongono di credenziali di archiviazione e ricevono link solo ai file del proprio incarico.
7. **Una Content-Security-Policy rigorosa** nel browser, e limiti ai tentativi di accesso, alle richieste di registrazione e di reimpostazione della password e al traffico dei link di condivisione.

## 4. Accesso e controllo degli accessi

1. **Accesso in due passaggi** con un'app di autenticazione e codici di recupero. Ogni persona può attivarlo; un'organizzazione può richiederlo a tutti i suoi membri. I nostri amministratori sono tenuti a usarlo.
2. **Single sign-on** con il vostro identity provider tramite OpenID Connect (con PKCE), per i domini email di cui la vostra organizzazione ha dimostrato il controllo. Potete renderlo obbligatorio per quei domini.
3. **Provisioning SCIM** mantiene allineati i vostri membri e team con la vostra directory; rimuovere qualcuno lì pone fine subito al suo accesso e alla sua sessione in boqlet.
4. **Una sola sessione attiva per persona.** Accedere da un altro luogo chiede di terminare l'altra sessione. Le sessioni inattive terminano dopo 12 ore per impostazione predefinita, o prima se la vostra organizzazione lo stabilisce.
5. **I ruoli** nell'organizzazione e in ciascun progetto decidono chi può modificare, approvare, confermare, condividere o amministrare.

## 5. Registro di audit

Ogni modifica in boqlet scrive una voce nel registro di audit dell'organizzazione: chi ha fatto che cosa e quando. Sono registrati anche gli accessi, gli accessi falliti, le sostituzioni di sessione e le modifiche all'accesso in due passaggi. Proprietari e amministratori possono leggere il registro; per quanto tempo viene conservato dipende dal vostro piano.

## 6. Backup e ripristino

Il database e l'archiviazione dei file sono sottoposti a backup ogni ora. I backup sono conservati per 14 giorni, copiati fuori dal server principale su un'archiviazione cifrata, e i ripristini vengono testati. I nostri obiettivi sono perdere al massimo un'ora di dati e tornare operativi entro quattro ore da un guasto grave.

## 7. I vostri dati, la vostra uscita

1. **Esportazione in qualsiasi momento.** Proprietari e amministratori possono scaricare i dati dell'organizzazione come file zip: preset, progetti, modelli con i file originali, computi con le loro versioni, modifiche, decisioni e registro di audit. L'esportazione funziona anche se l'organizzazione è sospesa.
2. **Il passaggio a un piano inferiore non cancella mai i dati.** Se un piano termina, i vostri progetti restano; i progetti oltre il limite del nuovo piano diventano di sola lettura.
3. **L'eliminazione di un'organizzazione** cancella tutti i suoi dati, inclusi i file, al più tardi entro 30 giorni, e i backup scadono entro i 14 giorni successivi.
4. **L'eliminazione del vostro account** vi rende anonimi subito: il vostro nome diventa "Utente eliminato" e il vostro indirizzo email viene rimosso.

## 8. Se qualcosa va storto

Se un incidente di sicurezza riguarda i dati personali della vostra organizzazione, informeremo i proprietari della vostra organizzazione senza ingiustificato ritardo e comunque entro 72 ore da quando ne veniamo a conoscenza, indicando ciò che sappiamo e ciò che stiamo facendo.

## 9. Ciò che non dichiariamo

Oggi non possediamo certificazioni di sicurezza come ISO/IEC 27001 o SOC 2. Qui descriviamo ciò che facciamo davvero e aggiorneremo questa pagina quando questo cambierà. Se il vostro studio ha bisogno di risposte a un questionario di sicurezza, scrivete a {{securityEmail}}.

## 10. Segnalare una vulnerabilità

Accogliamo con favore le segnalazioni dei ricercatori di sicurezza. Scrivete a **{{securityEmail}}** con la descrizione del problema, i passaggi per riprodurlo e il suo possibile impatto.

Quando effettuate i test, vi preghiamo di:

- usare solo i vostri account e le vostre organizzazioni, e di non accedere mai a dati di altri, né modificarli o eliminarli;
- non eseguire attacchi denial-of-service o test di carico, spam, ingegneria sociale o attacchi fisici;
- fermarvi e avvisarci non appena raggiungete dati che non sono vostri;
- darci un tempo ragionevole per risolvere il problema prima di pubblicare qualsiasi cosa, e concordare con noi i tempi.

Confermeremo la ricezione della vostra segnalazione, vi terremo informati mentre risolviamo il problema e, se lo desiderate, vi citeremo. Se rispettate in buona fede queste regole, non intraprenderemo azioni legali nei vostri confronti per la vostra ricerca. Al momento non gestiamo un programma di bug bounty a pagamento.

## 11. Con chi stipulate il contratto

boqlet è fornito da {{companyName}}, {{companyAddress}}. I dati societari sono nelle [note legali](/imprint).

- Sicurezza: {{securityEmail}}
- Privacy: {{privacyEmail}}
- Tutto il resto: {{contactEmail}}
