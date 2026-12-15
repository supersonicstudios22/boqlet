---
title: Confiance et sécurité
description: Où boqlet conserve vos données, comment elles sont protégées, qui peut les voir et comment signaler un problème de sécurité.
date: 2026-12-15
key: trust
---

*Ceci est une traduction. La version anglaise fait foi.*

Vos maquettes et vos métrés sont le travail de votre entreprise. Cette page explique en termes simples comment nous en prenons soin. Les engagements contraignants figurent dans les [Conditions](/terms), l'[Accord de traitement des données](/dpa) et la [Politique de confidentialité](/privacy).

## 1. Où se trouvent vos données

1. boqlet fonctionne dans l'Union européenne : l'application, la base de données et le stockage de fichiers sont hébergés chez {{hostingProvider}}, à {{hostingLocation}}.
2. Les sauvegardes sont conservées à {{backupLocation}}.
3. Les entreprises qui nous aident à exploiter boqlet figurent sur la [page des sous-traitants ultérieurs](/subprocessors).

## 2. Qui peut voir le contenu de vos projets

1. **Votre organisation décide.** Dans boqlet, une personne ne voit un projet que si elle y a un rôle, ou si elle est propriétaire ou administrateur de l'organisation. Chaque requête est vérifiée sur notre serveur au regard de l'organisation et du rôle de la personne.
2. **Les autres organisations ne le peuvent jamais.** Chaque requête sur la base de données est limitée à une seule organisation, et des tests automatisés vérifient à chaque modification qu'une organisation ne peut pas accéder aux données d'une autre.
3. **Nous ne le consultons pas.** Notre console d'administration affiche des métadonnées de compte, des compteurs et des statistiques d'usage, par exemple le nombre de projets ou de métrés d'une organisation et la durée de ses traitements. Elle n'affiche jamais les maquettes, les noms de fichiers ou de projets, les postes des métrés, les textes, les décisions ou les prix. Chaque consultation et chaque action dans la console sont enregistrées, et les actions apparaissent aussi dans le journal d'audit de votre organisation. Nous ne consultons votre contenu que si vous nous le demandez, par exemple dans une demande d'assistance, ou si la sécurité ou la loi l'exige.
4. **Les liens de partage ne montrent que ce que vous y incluez.** Un lien de partage est en lecture seule, peut expirer, peut être révoqué immédiatement et ne montre jamais les noms des membres, les questions, les décisions ni les motifs de modification. Un propriétaire ou un administrateur peut désactiver d'un coup tous les liens de partage de l'organisation.
5. **Nous n'entraînons pas de modèles dessus.** Nous n'utilisons pas votre contenu pour entraîner des modèles d'apprentissage automatique et nous ne le vendons pas.

## 3. Comment nous le protégeons

1. **Chiffrement en transit.** Chaque connexion utilise TLS, avec HTTP Strict Transport Security.
2. **Chiffrement des sauvegardes.** Les sauvegardes qui quittent le serveur principal sont d'abord chiffrées.
3. **Chiffrement au repos.** Sur le serveur principal, les données au repos sont protégées par les mesures de notre hébergeur.
4. **Les mots de passe** comptent au moins 15 caractères et ne sont stockés que sous forme de hachages Argon2id.
5. **Liens de fichiers de courte durée.** Les maquettes et les exports ne sont téléchargés et déposés que par des liens signés, valables pour un seul fichier et quelques minutes (une heure pour un dépôt).
6. **Traitement isolé.** Les maquettes déposées sont traitées dans des processus de travail distincts, soumis à des limites strictes, qui ne détiennent aucun identifiant de stockage et ne reçoivent que des liens vers les fichiers de leur propre tâche.
7. **Une Content-Security-Policy stricte** dans le navigateur, et des limites sur les tentatives de connexion, les demandes d'inscription et de réinitialisation de mot de passe, ainsi que sur le trafic des liens de partage.

## 4. Connexion et contrôle d'accès

1. **Connexion en deux étapes** avec une application d'authentification et des codes de récupération. Chaque personne peut l'activer ; une organisation peut l'exiger de tous ses membres. Nos propres administrateurs doivent l'utiliser.
2. **Authentification unique (SSO)** avec votre fournisseur d'identité via OpenID Connect (avec PKCE), pour les domaines d'e-mail dont votre organisation a prouvé le contrôle. Vous pouvez la rendre obligatoire pour ces domaines.
3. **Le provisionnement SCIM** synchronise vos membres et vos équipes avec votre annuaire ; retirer quelqu'un de l'annuaire met fin immédiatement à son accès et à sa session dans boqlet.
4. **Une seule session active par personne.** Se connecter ailleurs demande de mettre fin à l'autre session. Les sessions inactives prennent fin après 12 heures par défaut, ou plus tôt si votre organisation le définit.
5. **Les rôles** au niveau de l'organisation et de chaque projet déterminent qui peut modifier, approuver, confirmer, partager ou administrer.

## 5. Journal d'audit

Chaque modification dans boqlet crée une entrée dans le journal d'audit de l'organisation : qui a fait quoi, et quand. Les connexions, les échecs de connexion, les prises de session et les modifications de la connexion en deux étapes sont également enregistrés. Les propriétaires et les administrateurs peuvent lire le journal ; sa durée de conservation dépend de votre offre.

## 6. Sauvegardes et restauration

La base de données et le stockage de fichiers sont sauvegardés toutes les heures. Les sauvegardes sont conservées 14 jours, copiées hors du serveur principal vers un stockage chiffré, et les restaurations sont testées. Nos objectifs sont de ne perdre au plus qu'une heure de données et d'être rétablis dans les quatre heures suivant une défaillance grave.

## 7. Vos données, votre sortie

1. **Export à tout moment.** Les propriétaires et les administrateurs peuvent télécharger les données de l'organisation sous forme de fichier zip : préréglages, projets, maquettes avec leurs fichiers d'origine, métrés avec leurs versions, modifications, décisions et journal d'audit. L'export fonctionne même si l'organisation est suspendue.
2. **Une rétrogradation ne supprime jamais de données.** Si une offre prend fin, vos projets restent ; les projets au-delà de la limite de la nouvelle offre passent en lecture seule.
3. **La suppression d'une organisation** efface toutes ses données, y compris les fichiers, au plus tard sous 30 jours, et les sauvegardes expirent dans les 14 jours suivants.
4. **La suppression de votre compte** vous anonymise immédiatement : votre nom devient « Utilisateur supprimé » et votre adresse e-mail est supprimée.

## 8. En cas de problème

Si un incident de sécurité touche les données personnelles de votre organisation, nous en informerons les propriétaires de votre organisation dans les meilleurs délais, et en tout état de cause dans les 72 heures suivant sa découverte, en indiquant ce que nous savons et ce que nous faisons.

## 9. Ce que nous ne prétendons pas

Nous ne détenons aujourd'hui aucune certification de sécurité telle que l'ISO/IEC 27001 ou SOC 2. Nous décrivons ici ce que nous faisons réellement et nous mettrons cette page à jour lorsque cela changera. Si votre entreprise a besoin de réponses à un questionnaire de sécurité, écrivez à {{securityEmail}}.

## 10. Signaler une vulnérabilité

Nous accueillons les signalements des chercheurs en sécurité. Écrivez à **{{securityEmail}}** en décrivant le problème, les étapes pour le reproduire et son impact possible.

Lors de vos tests, veuillez :

- n'utiliser que vos propres comptes et organisations, et ne jamais accéder aux données d'autrui, ni les modifier ou les supprimer ;
- ne pas mener d'attaques par déni de service ni de tests de charge, de spam, d'ingénierie sociale ou d'attaques physiques ;
- vous arrêter et nous prévenir dès que vous accédez à des données qui ne sont pas les vôtres ;
- nous laisser un délai raisonnable pour corriger le problème avant toute publication, et convenir du calendrier avec nous.

Nous accuserons réception de votre signalement, vous tiendrons informé pendant la correction et vous citerons si vous le souhaitez. Si vous respectez ces règles de bonne foi, nous n'engagerons aucune action en justice contre vous pour vos recherches. Nous ne proposons pas actuellement de programme de primes aux bogues.

## 11. Avec qui vous contractez

boqlet est fourni par {{companyName}}, {{companyAddress}}. Les informations sur la société figurent dans les [mentions légales](/imprint).

- Sécurité : {{securityEmail}}
- Vie privée : {{privacyEmail}}
- Tout le reste : {{contactEmail}}
