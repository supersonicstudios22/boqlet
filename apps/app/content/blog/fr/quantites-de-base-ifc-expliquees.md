---
title: Quantités de base IFC - ce que contiennent les jeux Qto et quand s'y fier
description: Ce que contiennent les jeux Qto pour murs, dalles, poutres, poteaux, portes, fenêtres, revêtements et espaces, et quand les préférer à la géométrie.
date: 2026-12-15
key: ifc-base-quantities-explained
tags: [ifc, quantities, base-quantities, qto]
---

Ouvrez les propriétés d'un mur dans un visualiseur IFC et vous trouverez peut-être un groupe `Qto_WallBaseQuantities` avec une longueur, une hauteur, quelques surfaces et un volume. Il est tentant de recopier ces nombres tels quels dans un métré. Parfois, c'est exactement ce qu'il faut. Parfois, le jeu est absent, à moitié vide, ou faux d'un facteur mille.

Cet article explique ce que sont les quantités de base, ce que contiennent les jeux pour les classes les plus utilisées en métré, et comment décider quand s'y fier et quand mesurer plutôt la géométrie.

## Ce que sont les quantités de base

L'IFC sépare deux sortes de données d'élément :

- Les **jeux de propriétés** (`IfcPropertySet`) décrivent ce qu'est un élément : `IsExternal`, `LoadBearing`, résistance au feu, un fabricant.
- Les **jeux de quantités** (`IfcElementQuantity`) décrivent en quelle quantité il existe : longueurs, surfaces, volumes, comptages, poids.

Les deux sont rattachés à un élément par `IfcRelDefinesByProperties`. Chaque valeur d'un jeu de quantités est une quantité typée : `IfcQuantityLength`, `IfcQuantityArea`, `IfcQuantityVolume`, `IfcQuantityCount`, `IfcQuantityWeight` ou `IfcQuantityTime`. Les valeurs utilisent les unités du projet, sauf si une quantité nomme la sienne.

Les **quantités de base** sont les jeux de quantités standard que buildingSMART définit pour chaque classe. En IFC4, ils se nomment `Qto_<Class>BaseQuantities`, par exemple `Qto_WallBaseQuantities` ou `Qto_SpaceBaseQuantities`. Dans les fichiers IFC2x3, la convention courante est un jeu simplement nommé `BaseQuantities`, avec la même idée et des noms de quantités voisins.

Deux propriétés des quantités de base comptent plus que n'importe quelle valeur isolée :

1. **Elles sont calculées par l'exporteur.** L'outil de conception les écrit au moment de l'export, à partir de son propre modèle. Le fichier IFC ne calcule rien ; un visualiseur se contente d'afficher ce qui a été écrit.
2. **Elles sont neutres vis-à-vis de la méthode.** La documentation IFC les définit indépendamment de toute méthode de mesurage. Une `NetSideArea` n'est pas « la surface du mur selon vos règles » ; c'est une mesure brute que vos règles peuvent utiliser ou non.

Les outils de conception peuvent aussi écrire leurs propres jeux de quantités en plus ou à la place des jeux standard, comme les groupes de paramètres de Revit exportés en jeux de propriétés, ou le jeu de quantités propre à Archicad dont les noms suivent la langue de l'installation. Ils peuvent être utiles, mais chaque outil les définit à sa façon.

## Ce que contiennent les jeux courants

Les quantités ci-dessous sont celles définies dans les jeux IFC4. Les exporteurs en écrivent certaines, toutes ou aucune.

| Classe | Jeu de quantités | Quantités typiques | À surveiller |
|---|---|---|---|
| `IfcWall` | `Qto_WallBaseQuantities` | Length, Width, Height, GrossSideArea, NetSideArea, GrossFootprintArea, NetFootprintArea, GrossVolume, NetVolume | Les surfaces latérales sont sur le plan médian, pas sur une face ; les jonctions décident de la longueur |
| `IfcSlab` | `Qto_SlabBaseQuantities` | Width (généralement l'épaisseur), Perimeter, GrossArea, NetArea, GrossVolume, NetVolume | Quelle surface est retenue ; si le périmètre inclut les bords des ouvertures |
| `IfcBeam` | `Qto_BeamBaseQuantities` | Length, CrossSectionArea, OuterSurfaceArea, GrossSurfaceArea, NetSurfaceArea, GrossVolume, NetVolume, poids | Longueur de coupe ou longueur analytique ; le poids exige une masse volumique |
| `IfcColumn` | `Qto_ColumnBaseQuantities` | Comme les poutres | Hauteur du corps ou distance entre niveaux |
| `IfcDoor` | `Qto_DoorBaseQuantities` | Width, Height, Perimeter, Area | Taille nominale ou ouverture remplie |
| `IfcWindow` | `Qto_WindowBaseQuantities` | Width, Height, Perimeter, Area | Comme les portes |
| `IfcCovering` | `Qto_CoveringBaseQuantities` | Width (épaisseur), GrossArea, NetArea | Beaucoup de finitions ne sont pas modélisées en revêtements |
| `IfcSpace` | `Qto_SpaceBaseQuantities` | Height, GrossFloorArea, NetFloorArea, GrossWallArea, NetWallArea, GrossCeilingArea, NetCeilingArea, GrossPerimeter, NetPerimeter, GrossVolume, NetVolume | À quelle limite la pièce est mesurée |

### Murs

Les quantités de murs sont les mieux prises en charge et les plus discutées. Les surfaces latérales sont définies sur le plan médian du mur ; la surface d'aucune face ne figure donc dans le jeu. Dans les angles, la jonction décidée par l'outil de conception détermine quel mur possède le recouvrement, ce qui déplace à la fois longueur et volume. Les ouvertures font la différence entre brut et net, et les exporteurs ne s'accordent pas tous sur les ouvertures prises en compte. Le détail et un exemple chiffré se trouvent dans [gross vs net wall area from IFC](/blog/gross-vs-net-wall-area-ifc).

### Dalles

La surface d'une dalle devrait être une surface en plan. En pratique, c'est l'une des valeurs les plus utiles à contrôler : dans un export Revit IFC4 que nous avons testé, la `NetArea` de chaque dalle correspondait à toute sa surface (dessus, dessous et rives), soit plus du double de la surface en plan. Le périmètre est utile pour les coffrages de rive, mais on ne sait pas toujours s'il inclut les bords des ouvertures. Les dalles inclinées ou gauches rendent la « surface » ambiguë : surface réelle ou projection en plan.

### Poutres et poteaux

Les longueurs sont la quantité principale pour l'acier et le bois, les volumes pour le béton. Les outils de conception conservent souvent deux longueurs pour une poutre : la longueur physique (de coupe) du corps et la longueur analytique entre nœuds. Les exporteurs ne placent pas tous la même dans `Length` ; vérifiez donc laquelle est arrivée. Les poids n'apparaissent que lorsque l'exporteur connaît la masse volumique du matériau, et la masse linéique nominale d'un profilé en acier n'est pas la même chose que volume × masse volumique. Les poteaux découpés par niveau deviennent un élément par étage, chacun avec sa propre longueur.

### Portes et fenêtres

La largeur et la hauteur sont généralement la taille nominale de la porte ou de la fenêtre. C'est correct pour compter et décrire les unités, mais ce n'est pas toujours la taille de l'ouverture dans le gros œuvre, qui est ce que l'on déduit d'un mur. Pour les déductions, utilisez si possible les dimensions propres de l'élément d'ouverture (`Qto_OpeningElementBaseQuantities` en IFC4).

### Revêtements

`IfcCovering` est destiné aux finitions : sols, plafonds, bardages, doublages muraux. Beaucoup de maquettes ne l'utilisent pas. Les finitions de sol sont souvent modélisées en dalles minces, celles des murs en murs minces, et les plafonds peuvent être les seuls revêtements du fichier. Les quantités de revêtements ne couvrent alors qu'une partie des finitions, et le reste doit être retrouvé par matériau ou par type.

### Espaces

Les quantités d'espaces pilotent les finitions de sol, de plafond et de murs par pièce. Le piège est la limite : une pièce mesurée au nu intérieur des murs, à leur axe ou au noyau donne des surfaces différentes. Dans Revit, par exemple, la surface d'une pièce suit un paramètre du projet (au nu fini, à l'axe, au noyau, etc.) ; la surface d'espace rapportée peut donc ne pas correspondre au solide de l'espace. La hauteur de l'espace détermine les surfaces de murs et de plafonds, et un espace sans hauteur correcte n'a pas de volume exploitable.

## Fournies par l'exporteur ou calculées par la géométrie

Tout élément doté d'un corps peut aussi être mesuré à partir de sa géométrie : volume du solide, faces, boîte englobante. Les deux sources divergent souvent, pour des raisons compréhensibles.

| Cause | Effet |
|---|---|
| Jonctions | L'outil de conception sait quel élément possède une jonction ; des solides qui se recouvrent dans le fichier peuvent compter deux fois le même volume |
| Ouvertures et réservations en retrait | Les valeurs nettes rapportées peuvent ou non tenir compte des réservations et des découpes de bord ; la géométrie montre ce qui a été découpé, sans dire pourquoi |
| Couches | Les valeurs rapportées décrivent l'élément entier ; les quantités par couche doivent être calculées |
| Qualité de la géométrie | Des maillages ouverts ou auto-sécants donnent des volumes peu fiables ; une géométrie mesurée selon les axes du monde interprète mal les éléments pivotés |
| Unités | Une valeur écrite dans la mauvaise unité peut être fausse d'un facteur 1 000 ou 1 000 000 ; nous avons vu un fichier dont chaque volume de dalle était mille fois trop grand |
| Définitions | Chaque exporteur interprète les définitions IFC, parfois différemment du suivant |
| Agrégats | Une toiture composée de dalles, ou un escalier composé de volées, peut porter les quantités sur le parent, sur les parties, ou sur les deux |

Aucune source ne l'emporte partout. Les volumes rapportés sont souvent plus fiables aux jonctions parce que l'outil de conception les a résolues. La géométrie est plus fiable quand la valeur rapportée est absente, invraisemblable ou définie autrement que ce dont vous avez besoin, par exemple une surface de face plutôt qu'une surface du plan médian.

## Quand s'y fier

Une démarche pratique, élément par élément :

1. **Utilisez la valeur rapportée lorsqu'elle existe et concorde avec la géométrie** dans une tolérance que vous fixez. La concordance est l'indice le plus solide que vous obtiendrez.
2. **Préférez la géométrie quand la valeur rapportée est absente ou impossible** : une surface nette supérieure à la brute, un rapport à la géométrie proche de 1 000, une porte plus large que le mur.
3. **Arrêtez-vous et décidez quand elles divergent au-delà de la tolérance.** Regardez l'élément. Est-ce une jonction, une réservation en retrait, un sommet incliné, un bogue de l'exporteur ? Prenez la décision une fois par type d'élément, pas une fois par élément, et consignez-la.
4. **Ne mélangez jamais sans le dire.** Quelle que soit la source utilisée, notez-la à côté de la quantité pour que celui qui relit puisse remonter jusqu'au nombre.

Contrôles rapides qui détectent la plupart des problèmes :

- `NetVolume` / `Width` comparé à `NetSideArea` pour les murs droits.
- `Length` × `Height` comparé à `GrossSideArea`.
- `NetArea` d'une dalle comparée à son contour en plan.
- Totaux par étage comparés à une nomenclature exportée de l'outil de conception.
- Une poignée d'éléments de chaque classe ouverts dans un visualiseur avant de mesurer toute la maquette.

Pour le côté export, voir [export IFC depuis Revit pour le métré](/blog/revit-ifc-export-for-quantities) et [traducteur IFC d'Archicad pour le métré](/blog/archicad-ifc-translator-for-quantities).

## Où cela mène

boqlet suit cette démarche : il lit d'abord les jeux `Qto_`, puis le jeu générique `BaseQuantities` et les jeux propres aux outils, mesure la géométrie de chaque élément et pose une question lorsque les deux divergent au-delà d'un seuil fixé par votre bureau. Chaque nombre retenu consigne s'il provient du fichier, de la géométrie ou d'une décision humaine. D'autres articles se trouvent dans le [blog](/blog).
