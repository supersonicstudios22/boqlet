---
title: Pourquoi un outil de métré doit poser la question plutôt que deviner
description: Éléments ambigus, noms inconnus, valeurs manquantes. Pourquoi les hypothèses silencieuses coûtent cher, et comment les questions forment un rapport de qualité.
date: 2026-12-15
key: takeoff-tool-should-ask-not-guess
tags: [boq, quantities, questions, data-quality, ifc]
---

Tout métré issu d'un modèle rencontre des éléments qu'il ne peut pas trancher seul. Un mur indique 550 mm d'épaisseur et en mesure 480. Un calque s'appelle « CT ». Une porte n'a pas de largeur. Un objet générique traîne dans le modèle, sans classe ni matériau. Le logiciel a deux options : choisir quelque chose et continuer, ou s'arrêter et poser la question.

La plupart des outils choisissent. Cela paraît plus rapide, et le devis quantitatif sort propre. Cet article plaide pour la question, et montre comment garder les questions assez peu nombreuses pour que l'on y réponde.

## Où un logiciel de métré doit choisir

L'ambiguïté dans un modèle n'est ni rare ni exotique. Voici les cas qui se présentent sur presque tous les projets.

### Deux chiffres pour une même chose

Un élément porte souvent sa dimension en double : une fois comme valeur écrite par l'outil de conception, une fois comme géométrie. En général, elles concordent. Quand ce n'est pas le cas, l'une des deux est fausse, et le logiciel ne peut pas savoir laquelle sans regarder de plus près.

Sur un duplex public d'exemple que nous utilisons pour nos tests, les couches de matériaux d'un mur mitoyen totalisent 0,55 m alors que sa géométrie mesure entre 0,46 et 0,50 m. Dans le même fichier, un mur déclaré à 25,83 m³ mesurait 433 m³ à partir de son maillage brut, parce que l'export avait écrit ses faces avec une orientation incohérente. Dans un autre échantillon, chaque volume de dalle était déclaré mille fois trop grand.

### Des noms que personne ne reconnaît

L'IFC normalise la classe d'un élément (mur, dalle, porte), pas son nom. Les noms de matériaux et de types sont du texte libre : codes de bureau, noms de produits, abréviations, langues locales, valeurs par défaut. « CT » peut vouloir dire carrelage céramique, chape ciment ou un code interne. « Default » n'est pas un matériau du tout.

Dans notre passage de 309 fichiers IFC publics, 161 se sont terminés par une question bloquante sur un nom de matériau inconnu. Ce sont les noms, et non la géométrie, qui ont été le plus souvent la raison pour laquelle un devis quantitatif ne pouvait pas être achevé.

### Des objets sans classe appropriée

Les objets proxys génériques ne portent aucun sens par leur classe. Ce peut être du mobilier, des plantations, un objet de site, tout un accotement de route exporté depuis un schéma sans classes routières, ou un élément provisoire oublié. Un outil qui les compte tous comme « 1 u objet inconnu » a tort autant que celui qui les ignore.

### Des valeurs manquantes

Une règle a besoin de la largeur d'une porte pour mesurer le dormant, et le modèle ne l'a pas. La tranche d'une dalle nécessite un périmètre que l'exporteur n'a pas écrit. Une fenêtre n'est hébergée dans aucun mur, donc aucune surface de mur n'est déduite.

### Deux modèles, un seul élément

Lorsque l'architecture et la structure sont combinées, le même mur ou la même dalle apparaît souvent dans les deux. Le compter deux fois est l'erreur classique de fédération ; supprimer discrètement une des copies est l'erreur inverse.

## Ce que coûte une hypothèse silencieuse

Une hypothèse n'est pas gratuite. Elle déplace le coût du métré vers un endroit plus onéreux.

- **Une ligne manquante est le pire résultat dans une consultation.** Si les objets non classés sont écartés, le travail qu'ils représentent n'est pas chiffré, et il réapparaît plus tard sous forme de réclamation ou d'avenant.
- **Une mauvaise unité est invisible dans un total.** Un volume de dalle mille fois trop grand se remarque peut-être ; un mur 20 % trop épais, non, et il modifie toutes les quantités qui en découlent.
- **Personne ne peut défendre une hypothèse.** Quand un client demande pourquoi un chiffre est ce qu'il est, « le logiciel a supposé » n'est pas une réponse.
- **Les hypothèses se répètent.** La même hypothèse erronée est refaite à la version suivante du modèle, puis à celle d'après.

Poser la question coûte quelques minutes, une fois. Deviner ne coûte rien au début, puis quelque chose à chaque fois.

## À quoi ressemble la question dans boqlet

Le moteur n'écarte jamais un élément en silence. Tout ce qu'il ne peut pas trancher devient une question, et chaque question dit de quoi elle traite, quels éléments elle concerne et quelles lignes du devis ces éléments alimentent. « Afficher en 3D » les isole dans la visionneuse.

| Question | Exemple | Comment y répondre |
|---|---|---|
| Nom inconnu | Le matériau « BETON C25 » sur 14 éléments ne figure dans aucun dictionnaire | Choisir ce qu'il signifie, ou le marquer « Non pertinent » |
| Valeur manquante | La porte D-12 n'a pas de largeur et une règle en a besoin | Saisir la valeur, ou signaler la ligne |
| Non attribué | 23 chaises ne sont mesurées par aucune règle | Attribuer une règle, ou les exclure |
| Contradiction | Un mur déclare 12,1 m³ ; sa géométrie en mesure 9,8 | Utiliser la valeur déclarée ou la géométrie ; l'une est recommandée |
| Chevauchement | Des murs des modèles Architecture et Structure occupent le même emplacement | Garder ceux d'un modèle, ou les deux |
| Double prise en compte | Deux règles mesurent la même dalle en surface | Choisir quelle règle la mesure |

Certaines questions bloquent le devis tant qu'elles n'ont pas de réponse : un nom dont une règle a besoin, une valeur manquante que le jeu de règles demande de réclamer, une contradiction supérieure à la limite de l'entreprise. D'autres sont informatives et ne bloquent jamais. Une entreprise décide de l'écart toléré entre deux chiffres avant qu'on le lui signale (10 % par défaut) et avant qu'elle doive répondre (50 % par défaut). Tant qu'une contradiction est ouverte, la ligne qu'elle alimente est marquée « à confirmer », jamais présentée comme réglée.

Lorsqu'une valeur est introuvable, la ligne reste dans le devis sans quantité, avec un motif explicite. Une ligne signalée est visible et dénombrable. Un zéro silencieux n'est ni l'un ni l'autre.

## Les questions sont un rapport de qualité du modèle

Une liste de questions est aussi une liste de ce que le modèle ne dit pas. Elle est donc utile au-delà du métré :

- Les noms inconnus montrent où la convention de nommage de l'agence n'est pas suivie, ou où une valeur par défaut s'est glissée.
- Les valeurs manquantes montrent quelles familles ou quels objets n'ont jamais reçu les paramètres dont le devis a besoin.
- Les contradictions montrent les éléments dont les quantités déclarées et la géométrie divergent, souvent signe d'un problème de modélisation ou d'export.
- Les objets non attribués montrent ce qui a été modélisé comme proxy ou n'a jamais été classé.

Avant la génération de tout devis, le contrôle des données d'entrée du modèle signale déjà les éléments sans matériau, sans géométrie, avec des maillages peu fiables ou sans niveau, et montre quels noms les dictionnaires du projet ne sauront pas résoudre. Dans une agence qui possède le modèle, ces listes retournent directement au modeleur, qui corrige souvent la cause plus vite dans l'outil de conception que personne ne peut répondre à la question. Lorsque le modèle appartient à quelqu'un d'autre, les questions reçoivent leur réponse dans l'application, et le modèle n'est jamais modifié.

## Mémoriser la réponse

Une question qui vaut la peine d'être posée une fois ne vaut pas la peine de l'être deux. La différence entre un outil qui questionne et un outil qui harcèle, c'est la mémoire.

Dans boqlet, chaque réponse est enregistrée comme décision du projet et appliquée à chaque exécution, à chaque devis du projet et à chaque nouvelle version du modèle. Cela fonctionne parce que les questions ont des identifiants construits à partir de leur contenu : une question de nom est identifiée par le champ et le nom, une question d'élément non attribué par la classe IFC et le nom du type. La même situation dans la version suivante du modèle produit le même identifiant ; la réponse enregistrée s'applique donc et la question ne revient pas. Une décision dont la question ne se pose plus est conservée et marquée comme inutilisée, non supprimée.

Les réponses peuvent aller plus loin qu'un seul projet :

- **Dictionnaire de l'entreprise.** Un éditeur de la bibliothèque peut promouvoir une réponse sur un nom dans le dictionnaire de l'entreprise, de sorte que « BETON C25 » signifie béton dans chaque nouveau projet.
- **Réponses de l'entreprise.** Une question montre comment les autres projets de l'entreprise y ont répondu, avec un clic pour reprendre la réponse de l'entreprise.
- **Préférences de l'entreprise pour les contradictions.** Une entreprise peut définir, par quantité et par classe, si les valeurs déclarées ou la géométrie l'emportent ; les écarts courants sont ainsi réglés par une politique et restent nommés dans la trace.

L'objectif est que chaque nouvelle version du modèle pose moins de questions que la précédente. C'est l'une des mesures que nous suivons dans le pilote.

## Garder le nombre de questions gérable

Un outil qui pose 400 questions n'a rien résolu. Plusieurs choix de conception les maintiennent en nombre raisonnable :

1. **Ne demander que ce qui compte.** Un nom inconnu n'est bloquant que si une règle ou une classification lit ce champ. Un nom de remplissage que le dictionnaire reconnaît donne lieu à une question, mais ne bloque jamais.
2. **Une cause, une question.** Une surface déclarée dérivée d'une épaisseur contredite suit la question sur l'épaisseur. Les proxys sans type forment une question par classe, non une par objet.
3. **Regrouper les questions semblables.** Les questions ouvertes d'un même genre avec les mêmes options de réponse sont regroupées et traitées d'un coup, tandis que les décisions enregistrées restent par élément.
4. **Répondre en lot.** Dix noms inconnus peuvent recevoir une réponse en une fois, avec une seule régénération.
5. **Écarter les questions informatives.** Les questions qui ne changent aucun chiffre sont repliées sous « Pour information ».
6. **Dictionnaires préchargés.** Un dictionnaire anglais et des dictionnaires pour plusieurs autres langues résolvent les noms courants de matériaux et de types avant que quiconque soit interrogé.
7. **Ne pas bloquer le travail.** Une version peut être enregistrée avec des questions bloquantes encore ouvertes ; elle porte un badge qui indique combien.

## Pour conclure

Poser des questions n'est pas une faiblesse d'un outil de métré. C'est la seule réponse honnête à un modèle qui n'en dit pas assez, et avec la mémoire, le regroupement et les réponses communes à l'entreprise, cela coûte moins cher que les hypothèses qu'elle remplace. C'est le principe sur lequel boqlet est construit : rien n'est écarté en silence, chaque décision est consignée et réutilisée. Pour l'autre face de la même idée, lisez [ce qu'est un devis quantitatif traçable](/blog/traceable-bill-of-quantities), ou consultez les [formules](/pricing).
