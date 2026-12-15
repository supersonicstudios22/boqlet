---
title: Réglages du traducteur IFC d'Archicad pour le métré - une liste de contrôle
description: Les réglages du traducteur IFC d'Archicad qui déterminent ce qu'un métré peut mesurer, des filtres aux quantités, zones et ouvertures.
date: 2026-12-15
key: archicad-ifc-translator-for-quantities
tags: [ifc, archicad, export, quantities]
---

Archicad n'exporte pas l'IFC selon un jeu de règles unique. Chaque export passe par un **traducteur**, un ensemble de réglages enregistré qui décide quels éléments quittent la maquette, quelle classe IFC chacun reçoit, comment sa géométrie est écrite et quelles propriétés et quantités l'accompagnent. Deux bureaux qui exportent la même maquette avec des traducteurs différents peuvent livrer des fichiers qui se mesurent très différemment.

Cette liste de contrôle couvre les réglages du traducteur qui comptent quand le fichier IFC doit être mesuré pour établir un métré. Archicad a réorganisé plusieurs fois la boîte de dialogue des traducteurs ; les noms de sections ci-dessous décrivent donc ce qu'il faut chercher dans les versions récentes, sans citer les libellés exacts.

## Partir d'un traducteur dont vous êtes propriétaire

Archicad est livré avec plusieurs traducteurs d'export prédéfinis. Ne les modifiez pas sur place et ne vous fiez pas à celui qui a servi en dernier :

- Ouvrez la boîte de dialogue des traducteurs IFC (accessible depuis les commandes IFC ou d'interopérabilité, selon la version), dupliquez le traducteur fourni le plus proche de votre besoin et donnez à la copie un nom clair, par exemple « Export quantités ».
- Conservez-le dans le modèle de votre bureau pour que chaque projet démarre avec lui. Dans un projet partagé, veillez à ce que tout le monde exporte avec le même traducteur.
- Ne changez qu'une chose à la fois et testez. Un traducteur modifié entre deux versions de la maquette rend la version 2 difficile à comparer à la version 1.

## Schéma et définition d'échange

Le traducteur fixe le schéma IFC (IFC2x3 ou IFC4) et la définition d'échange, aussi appelée définition de vue de modèle (MVD) : typiquement Coordination View 2.0 pour IFC2x3, et Reference View ou Design Transfer View pour IFC4.

- **IFC2x3 Coordination View 2.0** reste la plus largement lue. La géométrie reste en extrusions et solides, avec les ouvertures comme objets distincts.
- **IFC4 Reference View** simplifie la géométrie en formes finies, le plus souvent triangulées, avec des ouvertures déjà découpées. C'est suffisant pour mesurer volumes et faces, mais vérifiez que les couches de matériaux et les relations d'ouverture arrivent bien.
- **IFC4 Design Transfer View** conserve une géométrie plus riche et modifiable. Ne l'utilisez que si vos outils récepteurs la lisent bien.

Choisissez une fois par projet. Pour les quantités, ce qui compte n'est pas le nom du schéma mais le passage effectif des quantités, des couches, des classes et des ouvertures, que l'on vérifie en ouvrant le résultat.

## Filtre de modèle - ce qui quitte la maquette

Plusieurs réglages décident quels éléments sont exportés :

- **Quels éléments.** Dans les versions récentes, la boîte de dialogue d'enregistrement demande s'il faut exporter le projet entier, seulement les éléments visibles ou une sélection. « Visibles » suit les réglages de calques : les éléments d'un calque masqué manquent donc sans avertissement. Pour un travail de métré, exportez soit le projet entier, soit vérifiez d'abord la combinaison de calques.
- **Types d'éléments.** Le traducteur peut exclure des types d'éléments entiers. Assurez-vous que rien de ce que vous chiffrez, comme des habillages, des objets ou des morphs utilisés comme éléments de construction, ne soit filtré.
- **Affichage partiel de la structure.** Archicad peut afficher un composite ou un profilé en modèle entier ou réduit (noyau seul, sans finitions et options similaires). L'export peut suivre ce réglage. Pour un métré complet, il vous faut la structure entière ; un fichier préparé pour la coordination structurelle peut volontairement ne contenir que les noyaux porteurs. Sachez lequel vous avez reçu.
- **Statut de rénovation.** Pour les projets de réhabilitation, vérifiez que les éléments existants, neufs et démolis sont tous exportés et portent leur statut de rénovation, afin que le métré puisse séparer la démolition des travaux neufs.

## Conversion de la géométrie

La manière dont la géométrie est écrite affecte chaque surface et chaque volume mesurés.

### Composites et profilés complexes

Un mur ou une dalle composite s'exporte comme un seul élément avec un jeu de couches de matériaux : une liste ordonnée de couches, chacune avec son matériau de construction et son épaisseur. C'est exactement ce dont un métré a besoin pour décomposer un mur en postes de maçonnerie, d'isolant et d'enduit. Conservez les composites en composites chaque fois que possible.

Un profilé complexe n'a pas de direction de couche unique et ne peut donc pas être décrit par un jeu de couches. Dans les versions récentes, le traducteur offre une option pour éclater composites et profilés complexes en parties, une par matériau de construction. Les parties rendent les matériaux mesurables un à un, mais le métré doit alors mesurer le parent ou les parties, jamais les deux. Décidez par projet et prévenez la personne qui mesure.

### Jonctions et intersections

Archicad résout les jonctions entre murs, dalles et poutres selon la priorité des matériaux de construction. La géométrie exportée reflète en général ces découpes, de sorte que les volumes tiennent compte des jonctions. Les éléments découpés par des opérations sur éléments volumiques sont généralement exportés avec le résultat intégré à leur géométrie : le volume est réduit, mais il n'y a pas d'objet d'ouverture distinct qu'une règle pourrait déduire ou ignorer.

### Murs-rideaux, escaliers, garde-corps et toitures

Ils s'exportent en assemblages : un mur-rideau en panneaux et éléments d'ossature, un escalier en volées et paliers, une toiture en `IfcRoof` pouvant contenir des dalles. Chaque assemblage peut être mesuré globalement ou par ses parties. Vérifiez quelles parties portent géométrie et quantités dans la sortie de votre traducteur.

## Quantités des éléments

Le traducteur peut écrire les **quantités de base IFC** : en IFC4, des jeux standard comme `Qto_WallBaseQuantities` et `Qto_SlabBaseQuantities`, et dans les fichiers IFC2x3 généralement un jeu nommé `BaseQuantities`. Cherchez l'option parmi les réglages de conversion de données ou de quantités du traducteur, et activez-la.

Archicad peut aussi écrire son propre jeu de quantités, qui, dans les fichiers que nous avons vus, s'appelle `ArchiCADQuantities`. Deux précautions :

- Les noms de quantités de ce jeu suivent la **langue de l'installation d'Archicad**. Une installation allemande écrit des noms allemands, une installation anglaise des noms anglais. Toute règle ou tout outil qui cherche une quantité par son nom doit savoir quelle langue il lit.
- Les quantités propres à Archicad suivent les réglages de calcul d'Archicad. Elles sont utiles, mais ne sont pas la même chose que les quantités de base IFC et peuvent ne pas reposer sur les mêmes définitions.

Pour le contenu de chaque jeu de quantités de base et les cas où lui faire confiance, voir [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## Mappage des propriétés

Les propriétés disent à un métré ce qu'est un élément. Le mappage des propriétés du traducteur décide quelles propriétés et quels paramètres d'Archicad vont dans quels jeux de propriétés IFC.

- **IsExternal et LoadBearing** dans les jeux de propriétés communs (`Pset_WallCommon` et similaires) sont les deux indicateurs que les règles de métré utilisent le plus. Dans Archicad, ils proviennent normalement de la position de l'élément (extérieur ou intérieur) et des réglages de fonction structurelle. Renseignez-les sur vos favoris pour qu'ils soient justes dès le départ.
- Les **propriétés de bureau**, comme un lot de travaux ou un code de coût que vous gardez comme propriété Archicad, peuvent être mappées dans un jeu de propriétés nommé. C'est plus propre que de les encoder dans des identifiants d'éléments ou des noms de calques.
- **N'exportez pas tout.** Exporter chaque paramètre de chaque objet gonfle le fichier et noie les propriétés qui comptent.

## Classification et mappage des types

Dans les versions récentes d'Archicad, la **classification** de chaque élément détermine sa classe IFC via le mappage des types du traducteur. Une dalle classée comme toiture peut s'exporter en élément de toiture ; un objet classé comme mobilier s'exporte en mobilier.

- Les objets et morphs non classés s'exportent généralement en `IfcBuildingElementProxy`. Un proxy a un corps mais pas de sens : un métré peut le compter ou le mesurer, sans distinguer une fondation d'un meuble de cuisine.
- Classez chaque objet et morph qui représente de vrais travaux, et vérifiez dans le tableau de mappage des types ce qui tombe encore dans les proxies.
- Les codes de classification eux-mêmes peuvent voyager en `IfcClassificationReference`. C'est utile pour regrouper, mais la classe IFC et les propriétés doivent suffire à décrire l'élément.

## Zones

Les zones d'Archicad s'exportent en `IfcSpace`, base des finitions de sol, de plafond et de murs par pièce.

- **Mettez à jour les zones** après le déplacement de murs. Archicad ne recalcule pas toujours automatiquement les polygones de zone, et une zone obsolète exporte des surfaces obsolètes.
- **Méthode de polygone.** Une zone tracée au nu intérieur des murs est une pièce nette ; une zone tracée sur la ligne de référence est plus grande. Sachez laquelle vous avez utilisée.
- **Hauteur.** Le corps 3D de la zone découle de sa hauteur et de ses éventuels recoupements. Une hauteur erronée donne des surfaces de murs et de plafonds erronées.
- **Surfaces calculées.** La surface d'une zone dans Archicad peut suivre les préférences de calcul des zones de votre projet ; le nombre de l'étiquette de zone peut donc différer de la surface du corps d'espace exporté.

## Ouvertures

Les portes et fenêtres placées dans un mur ou une dalle s'exportent en `IfcDoor` ou `IfcWindow` remplissant un `IfcOpeningElement` qui perce l'hôte (via `IfcRelFillsElement` et `IfcRelVoidsElement`). Les ouvertures vides créées avec l'outil d'ouverture s'exportent comme ouvertures sans remplissage. Les deux sont nécessaires à un métré pour établir les surfaces brutes et nettes.

Les niches réalisées par des opérations sur éléments volumiques, ou modélisées comme géométrie découpée, ne produisent généralement aucun objet d'ouverture. Voir [gross vs net wall area from IFC](/blog/gross-vs-net-wall-area-ifc) pour comprendre pourquoi c'est important.

## Défaillances courantes

| Symptôme dans l'IFC | Cause probable | Correction |
|---|---|---|
| Éléments manquants | Calque masqué, type d'élément filtré, affichage partiel de la structure | Exporter le projet entier ; vérifier les filtres |
| Nombreux proxies | Objets et morphs non classés | Classer ; revoir le mappage des types |
| Pas de quantités sur murs et dalles | Quantités de base non exportées | Activer les quantités de base IFC |
| Noms de quantités dans une langue inattendue | Le jeu de quantités propre à Archicad suit la langue de l'interface | S'appuyer sur les quantités de base ; indiquer la langue au destinataire |
| Un seul matériau pour un mur en couches | Matériau de construction simple au lieu d'un composite | Utiliser des composites |
| Surfaces de pièces douteuses | Zones non mises à jour, mauvaise hauteur ou méthode de polygone | Mettre à jour les zones ; vérifier les hauteurs |
| Poteaux comptés deux fois | Même élément dans la maquette d'architecture et celle de structure | Convenir de la propriété entre disciplines |

## Liste de contrôle

1. Un traducteur d'export nommé, propre au bureau, utilisé par tous sur le projet.
2. Schéma et définition d'échange choisis une fois par projet.
3. Projet entier exporté, ou visibilité des calques vérifiée ; aucun type d'élément filtré par mégarde.
4. Affichage partiel de la structure : modèle entier, sauf accord contraire.
5. Composites pour les éléments en couches ; parties activées ou non, décidé et communiqué.
6. Quantités de base IFC : activées.
7. Position et fonction structurelle renseignées, pour que `IsExternal` et `LoadBearing` soient justes.
8. Chaque objet et morph qui représente de vrais travaux est classé ; pas de proxies involontaires.
9. Zones à jour, avec des hauteurs correctes.
10. Des ouvertures existent là où il y a portes, fenêtres et trous ; niches identifiées.
11. Contrôle par sondage : ouvrez le fichier, sélectionnez un mur, une dalle, une porte et une zone, et confirmez classes, couches, propriétés et quantités.

## Où cela mène

Un bon traducteur fournit à un métré des données propres ; il faut malgré tout les lire avec esprit critique. boqlet lit d'abord les quantités de base IFC et, quand elles manquent, certaines des quantités qu'Archicad écrit dans son propre jeu, les compare à la géométrie de l'élément et pose une question en cas de désaccord, de sorte que les problèmes apparaissent sous forme de questions auxquelles vous pouvez répondre. Les offres sont présentées sur la page des [tarifs](/pricing).
