---
title: Ce qu'est un devis quantitatif traçable, et comment défendre un chiffre en 30 secondes
description: Formule, valeurs et éléments derrière chaque ligne. Ce qui rend un métré traçable, pourquoi les règles sont les données de l'entreprise, et la relecture.
date: 2026-12-15
key: traceable-bill-of-quantities
tags: [boq, traceability, review, quantities]
---

Tôt ou tard, quelqu'un pointe une cellule et demande : « D'où viennent ces 412,6 m² ? » Ce peut être un client, un économiste de la construction, une entreprise qui chiffre la consultation ou un collègue qui vérifie le travail avant son envoi. Si la réponse prend un après-midi de recherche dans un modèle et un tableur, le chiffre n'est pas vraiment défendable, aussi soigneusement qu'il ait été mesuré.

Un devis quantitatif traçable est un devis où cette question a une réponse rapide pour chaque ligne. Cet article décrit ce que cela signifie en pratique, ce qu'il faut pour y arriver et comment cela s'articule avec la relecture, la validation et le partage.

## Ce que « traçable » veut dire

Une ligne d'un devis quantitatif est traçable lorsque vous pouvez voir, sans demander à personne :

1. **La formule.** Comment la quantité a été calculée, en des termes qu'un relecteur peut suivre : surface des deux faces, moins les ouvertures au-delà d'une certaine taille, par exemple.
2. **Les valeurs.** Chaque paramètre utilisé par la formule : épaisseurs, seuils de déduction, coefficients, et d'où chacun provient.
3. **Les éléments.** Quels éléments du modèle alimentent la ligne, quelle part chacun apporte et où ils se trouvent dans le bâtiment.
4. **Les décisions.** Sur quelles réponses à des questions ouvertes le chiffre repose, qui les a données et quand.
5. **Les modifications.** Si une personne a changé le chiffre, quelle était la valeur mesurée, qui l'a changée et pourquoi.

La plupart des sorties de métré donnent au mieux le premier point. Un chiffre dans une cellule Excel n'en porte aucun.

## Défendre un chiffre en 30 secondes

Voici à quoi ressemble la vérification d'une ligne lorsque les cinq éléments sont là. Prenons une ligne de mur extérieur, brique sur bloc, 267,16 m².

**Secondes 0 à 10 : l'explication.** La ligne s'ouvre sur « Comment c'est calculé », la trace en étapes simples, par exemple :

> Surface des deux faces de 12 murs = 312,40 m². Moins 8 ouvertures de plus de 0,5 m² = −45,24 m². Résultat 267,16 m².

Chaque étape se déploie sur les éléments qu'elle couvre. Chaque réglage qui y figure, comme le seuil de 0,5 m², renvoie à l'endroit où les règles de métré de l'entreprise le définissent.

**Secondes 10 à 20 : les éléments.** « Afficher en 3D » met en évidence exactement les murs derrière la ligne et estompe le reste. Chaque élément est listé avec son GlobalId, son modèle, sa part de la quantité et les données à partir desquelles il a été mesuré, chacune avec sa source : « Épaisseur 0,417 m, d'après le jeu de couches de matériaux », ou « Volume net 4,587 m³, d'après le jeu de propriétés propre à l'outil de conception ».

**Secondes 20 à 30 : les choix de jugement.** Si une contradiction entre une valeur déclarée et la géométrie a été tranchée, ou si une valeur manquante a été fournie, l'étape nomme cette décision, qui l'a prise et quand. Si quelqu'un a remplacé la quantité, la ligne montre la modification, la valeur du moteur en dessous, qui l'a faite et la raison donnée.

À ce stade, la conversation passe de « ce chiffre est-il juste ? » à « sommes-nous d'accord sur la façon dont il a été mesuré ? », qui est la conversation qui vaut la peine d'être tenue.

## Quatre sortes de quantités, étiquetées

Un devis quantitatif traçable est honnête sur l'origine de chaque chiffre. boqlet étiquette chaque ligne avec sa source :

| Source | Signification | Exemple |
|---|---|---|
| Mesurée | Issue du modèle, vérifiée par la géométrie | Surface de mur à partir de ses faces mesurées |
| Dérivée | Calculée à partir d'autres lignes, formule affichée | Coffrage d'après la surface de mur ; peinture d'après la surface de plaque de plâtre |
| Manuelle | Ajoutée par une personne, sans modèle derrière | Installation de chantier, somme provisionnelle |
| Signalée | N'a pas pu être déterminée ; conservée avec un motif | Une longueur alors que le modèle n'a qu'un nombre |

Une ligne peut aussi être marquée **à confirmer** lorsqu'elle a une quantité mais mérite un regard : certains de ses éléments n'avaient pas de valeur, ou une contradiction est encore ouverte. Les lignes signalées ne sont jamais écartées. Une ligne manquante dans une consultation est pire qu'une ligne vide avec un motif.

## Les règles de métré sont les données de l'entreprise

La trace n'a de sens que si les règles qui la fondent sont visibles et ont un propriétaire. Dans beaucoup d'outils, la logique de mesure est intégrée au logiciel : une idée figée de ce qu'il faut déduire, de la face à mesurer, du moment où passer des m² aux m³. Quand un client ou une pratique locale veut autre chose, vous êtes coincé.

Dans boqlet, trois éléments sont des données que l'entreprise possède et modifie :

- Les **règles de métré** décident comment mesurer : ce qui compte, comment les lignes se répartissent (par type, par niveau, par calque), unités, déductions, arrondis. Ce sont les réglages qui changent les chiffres.
- Les **classifications** décident comment les lignes sont codées et regroupées, avec numéros de poste et libellés. Elles ne changent jamais un chiffre : passer d'un système de codes à un autre regroupe autrement les mêmes quantités.
- Les **dictionnaires** décident ce que les noms signifient, de sorte que « BETON C25 » et « Concrete - Cast in Situ » se résolvent tous deux en béton.

Chacun est versionné. Une entreprise modifie un brouillon, le prévisualise sur un modèle avant de le publier, puis publie une version numérotée. Chaque exécution enregistre les versions exactes qu'elle a utilisées ; modifier la bibliothèque demain ne change donc jamais un devis généré aujourd'hui. La trace peut toujours nommer la règle et le réglage qui ont produit un chiffre, et ils appartiennent à l'entreprise.

## Relecture et validation par une personne qualifiée

Un devis quantitatif traçable n'est pas un devis certifié. Les quantités issues d'un modèle sont un projet qu'une personne qualifiée vérifie et valide ; le rôle du logiciel est de rendre cette vérification rapide et bien documentée.

Dans boqlet, un devis quantitatif a une version de travail, modifiée et régénérée au fil de l'évolution des modèles, et des versions enregistrées, verrouillées définitivement. Les entreprises qui souhaitent une vérification formelle peuvent activer la validation, sur les formules qui l'incluent :

- **Soumettre pour relecture** au lieu d'enregistrer directement, en choisissant les relecteurs.
- L'**écran de relecture** montre le tableau en lecture seule, les modifications depuis la dernière version enregistrée, les questions ouvertes, chaque modification de ligne avec son motif, son auteur et son horodatage, les lignes manuelles et les avertissements. Les relecteurs commentent par ligne ou globalement.
- Le relecteur **valide** ou **demande des modifications**. Avec la règle des quatre yeux, la personne qui a soumis ne peut pas valider son propre travail.
- Une fois enregistrée, la version est figée : tableau, numéros de postes et Excel restent exactement tels quels.

Chaque changement de données, d'une réponse à une modification de ligne ou à un jeu de règles publié, est écrit dans un journal d'audit en ajout seul, avec l'avant et l'après.

## Partager avec les clients

La traçabilité est la plus précieuse lorsque le lecteur est extérieur à l'entreprise. Un client ou un investisseur a rarement l'outil de conception ou le temps d'ouvrir le modèle, mais il peut suivre l'explication d'une ligne dans un navigateur.

Les liens de partage de boqlet sont publics, en lecture seule et révocables. Ils s'ouvrent sans compte et montrent le même tableau, le détail « Comment c'est calculé » et la vue 3D que l'entreprise voit, selon son choix. L'entreprise décide :

- quelle version le lien affiche : une version telle qu'elle est maintenant, ou toujours la dernière version enregistrée ;
- si le détail des lignes, la vue 3D, le journal de calcul et un téléchargement Excel sont inclus ;
- si les modifications sont affichées comme telles avec la valeur mesurée ;
- quand le lien expire ; il peut être révoqué à tout moment.

Les questions, décisions, motifs de modification, historique et noms des équipes ne sont jamais affichés sur un lien partagé. L'export Excel peut contenir une feuille Calcul avec la même explication, et une feuille de dimensions liste les éléments de chaque ligne avec leurs dimensions, à la manière des feuilles de travail d'un métreur.

## Une liste de contrôle pour un devis quantitatif traçable

Quel que soit l'outil, un relecteur doit pouvoir répondre oui à chacune de ces questions pour n'importe quelle ligne :

1. Puis-je voir la formule en mots, et pas seulement un chiffre ?
2. Puis-je voir chaque paramètre et d'où vient sa valeur ?
3. Puis-je voir les éléments derrière la ligne et les sélectionner dans le modèle ?
4. Les parts des éléments s'additionnent-elles à la quantité de la ligne ?
5. Est-il clair que la quantité est mesurée, dérivée, manuelle ou signalée ?
6. Si quelqu'un a modifié le chiffre, puis-je voir la valeur d'origine, qui l'a changée et pourquoi ?
7. Les règles de métré sont-elles écrites quelque part où je peux les lire, et versionnées ?
8. La version que je regarde est-elle verrouillée, de sorte qu'elle ne puisse plus changer après ma validation ?

Si une seule réponse est non, le chiffre peut quand même être juste, mais il ne peut pas être défendu rapidement.

## Pour conclure

La traçabilité fait d'un devis quantitatif non plus un tableur auquel il faut faire confiance, mais un document que l'on peut vérifier. boqlet est conçu pour que chaque ligne porte sa formule, ses valeurs, ses éléments et ses décisions, et les conserve à travers les modifications, les révisions et le partage. Quand le projet évolue, il en va de même pour les différences : voir [comparer deux versions du modèle ligne à ligne](/blog/boq-revisions-after-design-change). Les [formules](/pricing) indiquent ce que chacune comprend.
