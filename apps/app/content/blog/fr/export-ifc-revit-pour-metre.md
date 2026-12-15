---
title: Exporter Revit en IFC sans perdre ses quantités
description: Les réglages d'export IFC de Revit qui déterminent ce qu'un métré peut mesurer, de la version de l'exporteur aux quantités de base, phases et pièces.
date: 2026-12-15
key: revit-ifc-export-for-quantities
tags: [ifc, revit, export, quantities]
---

Une maquette Revit peut contenir tout ce dont un métré a besoin et produire pourtant un fichier IFC qui se mesure mal. Des murs arrivent sans surfaces, le mobilier devient des proxies anonymes, un poteau de structure apparaît en double, et des pièces manquent parce que personne ne leur a donné de hauteur. Presque tout cela se décide dans le paramétrage de l'export, pas dans la maquette.

Voici les réglages qui comptent pour les quantités, dans l'ordre où on les rencontre, puis une liste de contrôle. Les noms d'options changent d'une version de Revit ou de l'exporteur à l'autre ; quand un libellé varie, nous décrivons ce qu'il faut chercher plutôt que de le citer.

## Exporteur intégré ou exporteur open source

Revit est livré avec un exporteur IFC. Autodesk publie aussi cet exporteur en projet open source ; l'installation d'une version plus récente remplace la boîte de dialogue d'export. Ces versions sortent entre deux versions de Revit, de sorte que les corrections sur les classes, les jeux de propriétés et les quantités peuvent vous parvenir plus tôt.

Pour les quantités, le choix de l'exporteur compte moins que le fait que tout le monde sur le projet utilise la **même version d'exporteur** et le **même paramétrage enregistré** :

- Deux versions de l'exporteur peuvent produire des classes, des jeux de propriétés et des valeurs différents pour le même mur.
- Enregistrez votre configuration sous un nom et conservez-la dans votre modèle de projet.
- Indiquez au destinataire les versions de Revit et de l'exporteur utilisées. L'en-tête IFC consigne aussi l'application qui a écrit le fichier.

## Version d'IFC et définition de vue de modèle

La version d'IFC (schéma) et la définition de vue de modèle (MVD) déterminent ensemble la géométrie et les données que le fichier peut contenir. Les choix courants dans les versions récentes de Revit :

| Choix | Géométrie | Usage typique | À surveiller pour les quantités |
|---|---|---|---|
| IFC2x3 Coordination View 2.0 | Extrusions, solides, ouvertures en objets de percement distincts | Coordination, encore le plus largement pris en charge | Les quantités de base sont souvent dans un jeu nommé `BaseQuantities` plutôt qu'un nom en `Qto_` |
| IFC4 Reference View | Surtout des maillages triangulés et des extrusions simples ; ouvertures déjà découpées | Visualisation, détection de conflits, référence | La géométrie est une forme finie, non paramétrique ; vérifiez que les couches de matériaux arrivent bien |
| IFC4 Design Transfer View | Géométrie paramétrique plus riche | Transmission d'une maquette pour poursuivre l'édition | Tous les outils récepteurs ne la lisent pas bien ; testez avant de vous y fier |

Il n'existe pas de bonne réponse universelle. Beaucoup de bureaux utilisent encore IFC2x3 Coordination View 2.0 pour le travail sur les quantités parce que tous les outils la lisent. IFC4 Reference View convient pour un métré tant que les quantités de base, les jeux de propriétés et les relations d'ouverture passent, ce que l'on vérifie en ouvrant le résultat. Choisissez une option par projet et conservez-la, pour que la version 2 de la maquette soit comparable à la version 1.

## Exporter les quantités de base

C'est le réglage le plus important. Dans la configuration d'export, sur l'onglet qui gère les jeux de propriétés, on trouve une option **exporter les quantités de base**. Activée, l'exporteur écrit un `IfcElementQuantity` pour chaque élément qu'il sait mesurer :

- En IFC4, ce sont les jeux standard tels que `Qto_WallBaseQuantities`, `Qto_SlabBaseQuantities` et `Qto_SpaceBaseQuantities`.
- Dans les fichiers IFC2x3, la convention courante est un jeu simplement nommé `BaseQuantities`.

L'exporteur calcule ces valeurs lui-même, au moment de l'export. Ce ne sont pas les valeurs des nomenclatures de Revit, et toutes les classes n'ont pas un jeu complet ; selon la version et la MVD, l'option peut aussi se comporter différemment. Pour le contenu attendu de chaque jeu et le degré de confiance à lui accorder, voir [IFC base quantities explained](/blog/ifc-base-quantities-explained).

Sans quantités de base, un outil de métré doit mesurer à partir de la seule géométrie. C'est possible pour des solides propres, mais on perd des informations que l'outil de conception connaissait, comme la manière dont les jonctions de murs ont été résolues.

## Jeux de propriétés à exporter

Les quantités disent combien ; les propriétés disent de quoi il s'agit. Sur le même onglet, vous trouverez des options pour exporter :

- les **jeux de propriétés communs IFC** (`Pset_WallCommon`, `Pset_SlabCommon`, etc.). Ils portent `IsExternal` et `LoadBearing`, dont dépendent souvent les règles de métré. Laissez cette option activée et renseignez les paramètres Revit correspondants.
- les **jeux de propriétés Revit**. Ils copient les paramètres de Revit dans des jeux nommés d'après les groupes de paramètres (par exemple `PSet_Revit_Dimensions`) : une seconde source de longueurs, de surfaces et de volumes, avec les informations de phase, au prix d'un fichier plus volumineux.
- les **jeux de propriétés définis par l'utilisateur** et le **mappage de paramètres** : la bonne manière de livrer vos propres paramètres partagés, comme un code de lot de travaux, dans des jeux de propriétés nommés.
- les **nomenclatures sous forme de jeux de propriétés** : pratique, mais les noms de jeux suivent ceux de vos nomenclatures et changent si une nomenclature est renommée.

Les informations sur les matériaux comptent autant que n'importe quelle quantité. Les types de murs, de sols et de toitures dotés de structures composées correctes s'exportent en jeux de couches de matériaux, avec une couche par matériau et son épaisseur. Un mur modélisé en une seule couche générique appelée « Default » ne peut plus être décomposé ensuite en maçonnerie, isolant et enduit.

## Phases, visibilité et contenu du fichier

Plusieurs réglages décident quels éléments sont exportés :

- **Phase à exporter.** Choisissez la phase que vous chiffrez. Pour une rénovation, vérifiez que les éléments existants et démolis portent leurs paramètres de phase, afin que le métré puisse les traiter séparément.
- **Exporter uniquement les éléments visibles dans la vue.** Activée, les filtres de la vue et les catégories masquées limitent l'export : utile pour écarter le contexte du site, dangereux si quelqu'un a laissé une catégorie masquée.
- **Options de conception.** Vérifiez quelle option se retrouve dans le fichier. Chiffrer deux variantes de toiture dans un même métré revient à compter les deux.
- **Maquettes liées.** Les versions récentes peuvent exporter les liens comme fichiers séparés ou les inclure. Décidez-le délibérément ; voir le problème des doublons plus bas.

Une bonne habitude consiste à créer une vue 3D dédiée à l'export IFC, plutôt que d'utiliser la vue qui se trouvait ouverte.

## Découper murs et poteaux par niveau

Les versions récentes de l'exporteur proposent une option pour découper les murs et les poteaux (et, selon les versions, les gaines) par niveau. Désactivée, un mur qui traverse trois étages est un seul élément affecté à un seul étage. Activée, il devient trois éléments, un par niveau.

Pour les quantités, le découpage est généralement souhaitable : les métrés sont souvent chiffrés étage par étage. Deux précautions :

- Les éléments découpés reçoivent leurs propres GlobalId. Si vous changez l'option entre deux versions de la maquette, chaque mur concerné apparaît supprimé puis recréé, ce qui ruine toute comparaison entre versions.
- Le découpage suit les niveaux que l'exporteur traite comme des étages du bâtiment (dans Revit, les niveaux définis comme étages). Un niveau de référence qui n'est pas un étage ne découpe rien ; vérifiez donc d'abord la configuration des niveaux.

## Pièces et espaces

Les pièces s'exportent en `IfcSpace`, d'où viennent les revêtements de sol, plafonds, plinthes et finitions murales par pièce. Pour qu'elles arrivent dans un état exploitable :

- Les pièces ont besoin d'une vraie hauteur (limite supérieure et décalage), sinon le corps de l'espace est plat ou absent.
- Lors d'un export depuis une vue 3D, cherchez l'option qui inclut les pièces dans les exports de vue 3D ; sans elle, les pièces peuvent être omises.
- Le réglage des limites d'espace (aucune, 1er niveau, 2e niveau) détermine si le fichier enregistre quelle face de mur borde quelle pièce. Les limites de 2e niveau sont les plus détaillées, et les plus coûteuses à exporter sur de grandes maquettes.
- La surface de pièce de Revit suit le paramètre de calcul des surfaces et volumes du projet (au nu fini du mur, à l'axe, au noyau, etc.). La surface que l'exporteur écrit pour un espace peut donc différer de celle du solide de la pièce. Sachez laquelle votre métré utilise.

## Classes IFC et classification

Chaque élément doit recevoir la bonne classe IFC : un mur doit être un `IfcWall`, un plafond un `IfcCovering`, une toiture un `IfcRoof` ou un `IfcSlab`. Revit en décide d'après la catégorie et d'éventuelles surcharges :

- Le tableau de **mappage des catégories** associe chaque catégorie Revit à une classe IFC. Dans les versions récentes, on y accède depuis les options d'export IFC. Les catégories réglées sur « non exporté » disparaissent sans bruit.
- Un paramètre nommé `IfcExportAs` sur une famille ou un type remplace la classe, et `IfcExportType` le type prédéfini. C'est ainsi qu'une famille de modèle générique devient un `IfcFooting` plutôt qu'un proxy.
- Les codes de classification peuvent être exportés en `IfcClassificationReference`. L'exporteur propose des réglages de classification sur l'onglet des jeux de propriétés, et les versions récentes lisent un paramètre de code que vous renseignez par type. Une référence de classification est utile pour regrouper, mais elle ne doit jamais être la seule information qui dise au métré ce qu'est un élément.

## Défaillances courantes

### Quantités manquantes

L'option des quantités de base était désactivée, l'exporteur n'écrit pas de jeu pour cette classe, ou l'élément n'a pas de géométrie solide mesurable (famille 2D uniquement, famille de vide uniquement). Réexportez avec l'option activée et vérifiez quelques éléments de chaque classe dans un visualiseur avant d'envoyer le fichier.

### Tout est un proxy

Les modèles génériques, les familles in situ et les catégories absentes du mappage s'exportent en `IfcBuildingElementProxy`. Un proxy a une géométrie mais pas de sens : le métré peut le compter ou le mesurer, sans savoir s'il s'agit d'une fondation ou d'un meuble de cuisine. Mappez la catégorie ou renseignez `IfcExportAs` sur le type.

### Éléments comptés deux fois entre maquettes

L'architecte modélise poteaux et dalles de structure comme éléments provisoires ; l'ingénieur structure modélise les vrais. Les deux sont exportés, et chaque poteau existe maintenant en double, sous des GlobalId différents, sans rien qui indique qu'il s'agit du même objet. Convenez de la discipline propriétaire de chaque élément, et soit laissez les provisoires de côté, soit assurez-vous que le métré sait quelle maquette prévaut. Si un export inclut une maquette liée qui est aussi livrée séparément, les mêmes objets arrivent deux fois avec les mêmes GlobalId.

### Ouvertures qui ne sont pas là où on les attend

Les portes et fenêtres créent normalement une ouverture dans leur mur hôte. Les familles hébergées par un mur sans découpe, les vides in situ et les ouvertures dessinées comme solides séparés ne produisent pas toujours un `IfcOpeningElement`. Les surfaces nettes ne correspondent alors pas à ce que vous voyez. Voir [gross vs net wall area from IFC](/blog/gross-vs-net-wall-area-ifc).

## Liste de contrôle

1. Même version de Revit et de l'exporteur pour toute l'équipe ; configuration d'export enregistrée et nommée.
2. Version d'IFC et MVD choisies par projet et conservées pour chaque version de la maquette.
3. Exporter les quantités de base : activé.
4. Jeux de propriétés communs IFC : activés ; `IsExternal` et `LoadBearing` renseignés sur les types.
5. Structures composées pour murs, sols et toitures, avec de vrais matériaux.
6. Phase à exporter réglée sur la phase de conception chiffrée.
7. Une vue d'export dédiée ; filtres de visibilité et catégories masquées vérifiés.
8. Découper murs et poteaux par niveau : décidé une fois, jamais changé en cours de projet.
9. Pièces avec de vraies hauteurs ; pièces incluses dans l'export ; limites d'espace réglées selon les besoins.
10. Mappage des catégories revu ; aucune catégorie importante exportée en proxy ou non exportée.
11. Propriété des éléments en double convenue entre disciplines ; maquettes liées exportées une seule fois.
12. Contrôle par sondage : ouvrez le fichier, sélectionnez un mur, une dalle, une porte, une pièce ; confirmez la présence des jeux de quantités et de propriétés.

## Où cela mène

Un export propre fait la moitié du travail ; l'autre moitié consiste à le lire avec esprit critique. boqlet lit d'abord les jeux `Qto_`, puis le jeu générique `BaseQuantities` et les jeux propres à Revit, compare chaque valeur à la géométrie de l'élément et vous interroge en cas de désaccord : un mauvais export ressort ainsi sous forme de question plutôt que d'erreur silencieuse. D'autres articles sur la lecture de l'IFC pour les quantités se trouvent dans le [blog](/blog).
