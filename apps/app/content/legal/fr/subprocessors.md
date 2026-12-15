---
title: Sous-traitants ultérieurs
description: Les prestataires qui traitent des données personnelles pour boqlet, leur rôle, les données qu'ils voient et où.
date: 2026-12-15
key: subprocessors
---

*Ceci est une traduction. La version anglaise fait foi.*

## 1. Objet de cette page

1. Un sous-traitant ultérieur est un prestataire qui traite des données personnelles pour notre compte afin que nous puissions exploiter boqlet. Cette page les énumère, conformément à notre [Accord de traitement des données](/dpa) (elle en constitue l'Annexe 3) et à notre [Politique de confidentialité](/privacy).
2. Chaque sous-traitant ultérieur est lié par un contrat écrit comportant des obligations de protection des données au moins aussi protectrices que les nôtres, et nous en restons responsables.
3. Les services marqués **si activé** ne sont utilisés que tant que nous les avons activés. Lorsque l'un d'eux n'est pas utilisé, il ne reçoit aucune donnée.

## 2. Sous-traitants ultérieurs

| Service | Prestataire et lieu | Finalité | Données personnelles | Quand |
|---|---|---|---|---|
| Hébergement | {{hostingProvider}}, {{hostingLocation}} | Exécute l'application, la base de données et le stockage de fichiers | Toutes les données de boqlet : données de compte et d'organisation, Contenu du client (maquettes, métrés et leur contenu), journaux | Toujours |
| Sauvegardes | {{backupLocation}} | Conserve des copies chiffrées de la base de données et du stockage de fichiers pour la restauration | Les mêmes que pour l'hébergement, chiffrées | Toujours |
| Envoi d'e-mails | {{emailProvider}} | Envoie les e-mails de service : invitations, liens de connexion et de réinitialisation, notifications | Nom et adresse e-mail du destinataire, texte de l'e-mail (qui peut mentionner un projet ou un métré) | Toujours |
| Contrôle humain | Cloudflare, Inc. (Cloudflare Turnstile), États-Unis, réseau mondial ; ou Friendly Captcha GmbH, Allemagne (UE) | Distingue les personnes des robots sur les formulaires d'inscription et de contact | Adresse IP, signaux du navigateur et de l'appareil | Si activé |
| Mesure d'audience | Un service d'analyse compatible Plausible, exploité sur notre propre hébergement ou par Plausible Insights OÜ, Estonie (UE) | Compte les visites du site de façon agrégée, sans cookies | Pages vues, référent, type de navigateur, pays ; l'adresse IP sert uniquement à compter les visiteurs uniques et n'est pas conservée | Si activé |
| Suivi des erreurs | Functional Software, Inc. (Sentry), États-Unis, données stockées dans sa région UE | Signale les erreurs de l'application afin que nous puissions les corriger | Détails techniques de l'erreur, adresse de la page, navigateur et système d'exploitation, identifiant d'utilisateur, adresse IP | Si activé |

## 3. Ne sont pas des sous-traitants ultérieurs, indiqués par souci de transparence

| Service | Prestataire et lieu | Rôle | Données |
|---|---|---|---|
| Paiements | Paddle.com Market Limited, Royaume-Uni | Marchand officiel (merchant of record) et revendeur pour les offres et les pass en libre-service. Paddle est un **responsable de traitement indépendant** des données de paiement qu'il collecte, selon sa propre [politique de confidentialité](https://www.paddle.com/legal/privacy) | Nom, adresse e-mail, adresse de facturation, moyen de paiement, numéro de TVA, historique d'achats |
| Consultation du buildingSMART Data Dictionary | buildingSMART International, service public bSDD | Une fonctionnalité facultative que le propriétaire ou un administrateur d'une organisation peut activer. Elle est utilisée sur instruction du client | Uniquement des noms d'éléments issus des maquettes ; aucune donnée relative à des personnes |

## 4. Transferts hors de l'UE

Lorsqu'un prestataire ci-dessus traite des données personnelles en dehors de l'Espace économique européen ou du Royaume-Uni, le transfert est couvert par une décision d'adéquation ou par les clauses contractuelles types de la Commission européenne (avec l'addendum britannique pour les données du Royaume-Uni). Les détails figurent à la section 12 de l'[Accord de traitement des données](/dpa).

## 5. Comment nous annonçons les changements

1. Avant qu'un sous-traitant ultérieur nouveau ou de remplacement ne commence à traiter des données personnelles de clients, nous mettons cette page à jour et en informons les propriétaires de chaque organisation cliente par e-mail ou dans l'application, au moins **30 jours** à l'avance. En cas d'urgence, le préavis peut être plus court et nous en expliquons la raison.
2. Un client peut s'y opposer pour des motifs raisonnables de protection des données pendant le délai de préavis, en écrivant à {{privacyEmail}}, comme prévu à la section 6 de l'[Accord de traitement des données](/dpa).
3. La date en haut de cette page indique sa dernière modification.
