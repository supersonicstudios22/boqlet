---
title: Ce que doit contenir une maquette BIM avant de devenir un devis quantitatif
description: Classes, matériaux, niveaux, quantités, ouvertures et maquettes par lot. Ce qu'il faut à une maquette pour un métré fiable, avec une liste de contrôle d'export.
date: 2026-12-15
key: model-readiness-for-boq
tags: [bim, ifc, model-quality, quantities, checklist]
---

Un devis quantitatif produit à partir d'une maquette ne vaut que ce que vaut la maquette. Un logiciel peut mesurer la géométrie avec précision, mais il ne peut pas savoir de quoi est fait un mur si personne ne l'a dit, à quel niveau appartient une dalle si elle n'a jamais été affectée, ni si un poteau de structure figure aussi dans la maquette de l'architecte.

Cet article passe en revue ce qu'une maquette doit contenir avant d'être utilisée pour les quantités, dans l'ordre où un métré la lit, et se termine par une liste de contrôle à parcourir avant chaque export. Il s'applique quel que soit le nom du document final, la pratique de métré de votre marché et l'outil de conception que vous utilisez.

## Pourquoi une maquette qui a l'air juste peut mal mesurer

Une maquette construite pour les plans et la visualisation est jugée sur son aspect. Une maquette utilisée pour les quantités est jugée sur ce qu'elle dit de chaque élément : ce qu'il est, de quoi il est fait, où il se trouve et quelle est sa taille. Deux maquettes peuvent paraître identiques à l'écran et produire des devis quantitatifs très différents.

Un métré à partir d'une maquette lit, pour chaque élément :

- sa **classe** : mur, dalle, porte, poutre ;
- son **type et son nom** : quelle sorte de mur ;
- ses **matériaux et couches**, avec les épaisseurs ;
- sa **localisation** : bâtiment et niveau ;
- ses **quantités**, déclarées par l'outil de conception ou mesurées d'après la géométrie ;
- ses **relations** : quelles ouvertures il accueille, à quel assemblage il appartient.

Chaque section ci-dessous traite l'un de ces points.

## Classes et types

La classe IFC est la seule partie de l'identité d'un élément qui soit normalisée. Un mur exporté comme mur peut être mesuré comme un mur dans n'importe quel outil ; un mur exporté comme objet proxy générique n'est que « quelque chose ».

- **Modéliser avec la bonne catégorie ou le bon outil.** Utilisez l'outil mur pour les murs et l'outil dalle pour les dalles. Une dalle modélisée avec l'outil mur, ou une poutre modélisée comme objet générique, s'exporte avec la mauvaise classe.
- **Affecter les objets personnalisés à de vraies classes.** La plupart des outils de conception permettent de choisir la classe IFC d'une famille ou d'un objet personnalisé à l'export. Utilisez-le, surtout pour tout ce que vous comptez retrouver dans le devis quantitatif.
- **Réserver les proxys à ce qui n'a vraiment pas de classe.** Le mobilier, les éléments d'ambiance et les accessoires de site peuvent rester génériques s'ils ne sont pas chiffrés. Tout le reste doit avoir une classe.
- **Utiliser les types de façon cohérente.** Les éléments d'une même composition doivent partager un seul type. Un devis quantitatif regroupe généralement les lignes par type ; douze copies légèrement différentes de la même cloison donnent donc douze lignes.

## Matériaux et noms

Les noms sont du texte libre en IFC, ce qui en fait la partie la plus fragile d'une maquette pour les quantités. Sur un passage de plus de 300 fichiers IFC publics, les noms de matériaux inconnus ont été la raison la plus fréquente pour laquelle un devis quantitatif n'a pas pu être achevé. Voir [what hundreds of public IFC files taught us](/blog/ifc-export-quality-across-authoring-tools).

- **Affecter un matériau à chaque élément qui en a un.** Murs, dalles, toitures, poteaux, poutres et fondations en particulier. Les éléments sans matériau ne peuvent pas être sélectionnés par matériau, donc ne peuvent pas être chiffrés comme béton, maçonnerie ou bois.
- **Utiliser des jeux de couches de matériaux pour les éléments multicouches**, avec de vraies épaisseurs, afin que chaque couche puisse être mesurée séparément : maçonnerie, isolation, doublage.
- **Remplacer les valeurs par défaut avant l'export.** « Default », « Undefined », « Generic » et les noms vides ne disent rien. Un outil de métré honnête posera une question sur chacun.
- **Un seul nom pour un seul matériau.** « Concrete » et « Concrete - Cast in Situ » dans la même maquette sont deux noms pour la même chose, et quelqu'un doit le dire.
- **Suivre une convention de nommage d'agence**, dans la langue de travail de l'agence. La cohérence compte plus que la langue. Une convention qui place le matériau et l'épaisseur dans le nom du type aide autant les personnes que les logiciels.
- **Les classes de résistance et les noms de profilés aident.** Une classe de béton dans un nom de matériau implique du béton ; la désignation d'un profilé d'acier permet de calculer la masse à partir du profilé.

## Niveaux et localisation

Les professionnels chiffrent niveau par niveau ; chaque élément a donc besoin d'un emplacement.

- Affectez chaque élément à un **niveau**. Les éléments sans niveau se retrouvent dans un groupe « sans niveau ».
- Gardez des **noms et des altitudes de niveaux cohérents** d'une maquette de lot à l'autre. Lorsque les maquettes sont combinées, les niveaux situés à la même altitude sont fusionnés, et un nom utilisé à deux altitudes crée de la confusion.
- Modélisez les **pièces ou espaces** dans la maquette architecturale si les finitions doivent être mesurées pièce par pièce. Les pièces ont besoin d'une hauteur et d'un contour fermé pour avoir un volume et des surfaces de murs.

## Jeux de quantités et propriétés

L'IFC définit des jeux de quantités standard, souvent appelés quantités de base : longueur, surface, volume et plus encore par élément. Beaucoup d'exporteurs peuvent les écrire, mais c'est souvent une option désactivée par défaut. Voir [IFC base quantities explained](/blog/ifc-base-quantities-explained) pour leur contenu.

- **Exporter les quantités de base si votre outil les propose.** Elles donnent au métré un second chiffre, tenant compte des jonctions, à confronter à la géométrie.
- **Renseigner les propriétés courantes.** Des indicateurs comme IsExternal et LoadBearing dans les jeux de propriétés standard permettent aux règles de distinguer murs extérieurs et intérieurs, éléments porteurs et non porteurs.
- **Indiquer la phase ou le statut** pour les travaux de rénovation, afin de mesurer séparément éléments neufs, existants et démolis.
- **Ne pas se fier à un seul chiffre.** Une maquette peut déclarer un volume qui ne correspond pas à sa propre géométrie, notamment aux jonctions ou après un problème d'export. Un bon métré compare les deux et pose la question en cas de désaccord.

La façon dont les quantités sont lues dépend aussi de la manière dont la mesure traite les ouvertures et les faces ; [gross versus net wall area](/blog/gross-vs-net-wall-area-ifc) l'aborde en détail.

## Ouvertures

Les déductions pour portes et fenêtres supposent que la maquette sache dans quel mur chacune se trouve.

- **Héberger les portes et fenêtres dans leurs murs**, afin que l'exporteur écrive l'ouverture et son remplissage. Une fenêtre placée à côté d'un mur plutôt que dedans laisse le mur non découpé, et aucune surface n'est déduite.
- **Percer les ouvertures avec l'outil d'ouverture**, et non en scindant des murs autour d'un vide. Un mur scindé, ce sont deux murs et un linteau non modélisé.
- **Marquer les retraits et niches** comme retraits lorsque votre outil le permet, afin qu'ils ne soient pas comptés comme des ouvertures traversantes.

## Assemblages

Certains éléments sont faits de parties : une toiture faite de dalles, un escalier fait de volées et de paliers, un mur-rideau fait de panneaux et de montants. Un devis quantitatif mesure soit le tout, soit les parties, jamais les deux.

- Utilisez les objets d'assemblage de l'outil de conception pour les escaliers, toitures et murs-rideaux, afin que l'IFC enregistre quelles parties vont ensemble.
- Assurez-vous que les parties ont des matériaux et une géométrie. Un assemblage sans corps propre peut quand même être mesuré à travers ses parties, mais seulement si elles existent.

## Maquettes par lot et doubles comptes

Les vrais projets ont une maquette par lot : architecture, structure, équipements techniques. Elles se recoupent volontairement : l'architecte modélise les murs et dalles porteurs pour les dessiner, et l'ingénieur les modélise de nouveau pour les dimensionner. Un devis quantitatif qui additionne les deux compte le béton deux fois.

Pour combiner des maquettes de lots sans double compte :

- **Convenir de qui possède quoi.** Murs porteurs, dalles, poteaux et fondations relèvent généralement de la structure ; cloisons, finitions, portes et fenêtres de l'architecture. Écrivez-le pour le projet.
- **Utiliser des coordonnées partagées.** Des maquettes qui ne sont pas au même endroit ne peuvent pas être comparées. Des éléments partagés de même identité, ou un géoréférencement concordant, permettent au logiciel de les aligner.
- **Garder une identité d'élément stable.** Si le même élément apparaît dans deux maquettes, le même GlobalId est la preuve la plus forte qu'il s'agit d'un seul élément. Copier des éléments d'un fichier à l'autre crée de nouveaux identifiants.
- **Exclure ce que vous ne chiffrerez pas** de chaque maquette (le mobilier de la maquette architecturale, par exemple), ou laisser le métré appliquer un périmètre par maquette.

Dans boqlet, chaque maquette d'un projet a un lot. Lorsque les maquettes sont combinées, les éléments de même GlobalId sont pris une seule fois, chaque lot prend ce qui lui appartient, et lorsque deux maquettes placent un élément de même classe au même endroit, le moteur demande quelle maquette garder au lieu de deviner. Lorsque deux maquettes divergent sur les coordonnées, le moteur calcule le décalage à partir des éléments partagés ou du géoréférencement et demande confirmation avant de les comparer alignées. Les maquettes elles-mêmes ne sont jamais modifiées.

## Ce qui n'est pas modélisé n'est pas dans le devis

Même une maquette parfaite laisse de côté des travaux : installations de chantier, mise en place du chantier, souvent chapes, enduits, plinthes et aménagements extérieurs. Un devis quantitatif issu d'une maquette contient ce que les maquettes contiennent. Le reste vient de règles qui le déduisent (coffrage d'après le béton, peinture d'après la plaque de plâtre) ou de lignes ajoutées à la main. Un bon outil le dit clairement au lieu de laisser croire à l'exhaustivité.

## Liste de contrôle avant export

Parcourez-la avant chaque version de maquette destinée aux quantités :

1. Les éléments utilisent les bons outils et catégories, et les objets personnalisés sont affectés à de vraies classes IFC.
2. Les proxys génériques se limitent à ce qui ne sera pas chiffré.
3. Chaque élément de structure et d'enveloppe a un matériau ; les éléments multicouches ont des jeux de couches avec de vraies épaisseurs.
4. Aucun nom par défaut comme « Default » ou « Generic » ne subsiste sur des éléments qui seront chiffrés.
5. Les noms de types et de matériaux suivent la convention de l'agence, et chaque matériau a un seul nom.
6. Chaque élément est affecté à un niveau, et les noms et altitudes des niveaux concordent avec les autres maquettes de lots.
7. Les pièces ou espaces sont placés et délimités là où les finitions seront mesurées pièce par pièce.
8. Les portes et fenêtres sont hébergées dans leurs murs ; les ouvertures sont percées, non laissées comme des vides.
9. IsExternal, LoadBearing et la phase ou le statut sont renseignés là où ils comptent.
10. Les quantités de base sont activées dans la configuration d'export, si l'outil le propose.
11. Les coordonnées partagées sont définies, et chaque lot exporte dans le même système de coordonnées.
12. Les variantes de conception sont tranchées, ou une seule variante est exportée.
13. La configuration d'export, le schéma et la version de l'outil sont les mêmes que pour la version précédente de la maquette.
14. Le fichier exporté a été ouvert dans une visionneuse et contrôlé par sondage avant envoi.

Les réglages propres à chaque outil sont traités dans [exporting Revit to IFC for quantities](/blog/revit-ifc-export-for-quantities) et [the Archicad IFC translator for quantities](/blog/archicad-ifc-translator-for-quantities).

## Pour conclure

Rien de tout cela n'est un travail supplémentaire inventé pour le métré. Une maquette avec de vraies classes, des matériaux, des niveaux et des ouvertures est aussi une meilleure maquette pour la coordination, les plans et l'exploitation. boqlet lit ce que la maquette fournit, signale ce qui lui manque dans un contrôle des données d'entrée avant la création de tout devis quantitatif, et pose des questions sur le reste. Vous trouverez plus de détails sur la démarche dans le [blog](/blog), et les [formules](/pricing) indiquent ce que chacune comprend.
