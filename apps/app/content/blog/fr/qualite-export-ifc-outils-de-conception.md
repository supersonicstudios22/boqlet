---
title: Nous avons examiné des centaines de fichiers IFC publics issus de dizaines d'outils de conception. Voici ce qui fausse les quantités.
description: Ce que 309 fichiers IFC publics issus de 28 applications nous ont appris sur les exports qui faussent les quantités, des fichiers invalides aux noms inconnus.
date: 2026-12-15
key: ifc-export-quality-across-authoring-tools
tags: [ifc, export, data-quality, quantities]
---

Tous les outils de métré affirment lire « n'importe quel IFC ». La vraie question est ce qui se passe une fois le fichier ouvert. Pour le savoir, nous avons catalogué les fichiers IFC publics trouvés dans plusieurs dépôts ouverts, lu l'en-tête de chacun et lancé notre moteur de quantités sur le plus grand nombre possible. Cet article résume ce catalogue : ce que nous avons examiné, ce que signifie « testé » et les problèmes qui reviennent sans cesse.

Tous les chiffres ci-dessous proviennent de notre catalogue de corpus dans son état à la dernière mise à jour (12 octobre 2026). Ce sont des nombres de fichiers, pas un jugement sur un outil ou sur un projet.

## Ce que nous avons examiné

Le catalogue recense des fichiers issus de cinq dépôts publics : les jeux de données de certification buildingSMART, les exemples de la spécification IFC 4.x de buildingSMART, l'OpenIFC Model Repository, les modèles collectés par le projet européen DURAARK et un jeu de données archivé d'un vrai projet de logements. Il contient aussi des liens issus d'un index public dont les téléchargements ne fonctionnent plus.

| Étape | Fichiers |
|---|---:|
| Entrées du catalogue | 449 |
| Lien de téléchargement mort | 17 |
| Illisibles (erreurs de syntaxe STEP) | 5 |
| Schéma antérieur à IFC2x3 | 47 |
| Étiquetés à partir de l'en-tête seulement, non exécutés | 71 |
| **Passés dans le moteur** | **309** |

Sur les 71 fichiers simplement étiquetés, 40 répétaient un outil, une version, un schéma et une discipline déjà exécutés, 7 étaient des instantanés 4D d'un modèle déjà exécuté, et les autres étaient trop volumineux pour cette passe. Au total, 30 fichiers de plus de 60 Mo, le plus gros faisant 288 Mo, n'ont pas été exécutés. Le plus gros fichier exécuté faisait 60 Mo ; le nombre maximal d'éléments dans un fichier était de 11 451.

### Ce que « testé » signifie ici

C'est important, nous le disons donc clairement. Un fichier est **testé** lorsque le moteur l'a analysé, qu'il en a généré un devis quantitatif avec des jeux de règles d'exemple, et que les deux résultats étaient bien formés au regard de nos contrats de données. Testé signifie *le moteur tourne dessus et le résultat est bien formé*. Cela ne signifie **pas** que les quantités ont été vérifiées. Les quantités n'ont été comparées à un mesurage indépendant que sur quelques fichiers de référence, comme un duplex public d'exemple et les échantillons buildingSMART, pas sur ce corpus.

Les 309 fichiers testés se répartissent en deux statuts :

- **Complet** (142 fichiers) : aucune question bloquante pour le devis quantitatif ne subsiste.
- **Saisie requise** (167 fichiers) : le moteur a fonctionné, mais au moins une question bloquante restait ouverte, le plus souvent un nom de matériau que le dictionnaire ne connaissait pas.

Cette passe n'a produit ni erreur du moteur ni dépassement de délai.

## Outils, schémas et ancienneté

Les 309 fichiers testés portent 30 mentions d'outil différentes dans leurs en-têtes : 28 applications nommées, plus des fichiers dont l'en-tête ne nomme aucun outil reconnaissable (20 fichiers) et les exemples de spécification écrits à la main (46 fichiers). Ils vont des outils de conception comme Archicad, Revit, Tekla Structures, Allplan et Vectorworks aux outils MEP, aux convertisseurs et aux applications de test.

| Schéma | Fichiers testés |
|---|---:|
| IFC2x3 | 222 |
| IFC4 | 31 |
| IFC4.3 | 56 |

Le chiffre d'IFC4.3 flatte le corpus : 46 de ces 56 fichiers sont des exemples de spécification écrits à la main, et les 10 autres sont une même scène de certification exportée par un seul outil. Nous n'avons aucun fichier IFC4.3 issu d'un vrai projet.

Le corpus est aussi ancien. Sur les 251 fichiers testés dont la date d'export est lisible, 190 ont été exportés avant 2017, 31 entre 2017 et 2024, et 30 sont la scène de certification de 2026. Les fichiers IFC publics sont souvent ceux que quelqu'un a partagés il y a des années. Gardez-le en tête à la lecture des enseignements ci-dessous : les exporteurs récents corrigent certains de ces problèmes, et d'autres tiennent à la façon dont les modèles sont construits, non à l'exporteur.

## Enseignement 1 : certains fichiers ne sont pas du tout de l'IFC exploitable

Cinq fichiers n'ont pas pu être lus du tout à cause d'erreurs de syntaxe STEP. Ailleurs dans le catalogue, nous avons rencontré un pointeur de gestion de versions enregistré à la place du modèle, ainsi que des fichiers dont le nom annonçait un outil de conception alors que l'en-tête en nommait un autre.

Que faire : ne jamais se fier au nom de fichier. L'en-tête (les premières lignes du fichier) indique le schéma et, en général, l'application et la version qui l'ont écrit. boqlet vérifie les premiers octets et l'en-tête à la réception d'un fichier, et un fichier qui n'est pas de l'IFC, qui utilise un schéma non pris en charge ou qui ne peut pas être lu échoue avec un motif clair plutôt que de produire un devis vide.

## Enseignement 2 : les anciens schémas circulent encore

47 fichiers utilisent des schémas antérieurs à IFC2x3 : 23 en IFC 2.0, 8 en IFC2x et 16 en IFC2x2. Notre lecteur, comme la bibliothèque open source sur laquelle il repose, lit uniquement IFC2x3, IFC4 et IFC4.3.

Vous recevrez rarement de l'IFC2x2 sur un nouveau projet, mais les archives et les chantiers de réhabilitation en ramènent. La correction se fait côté émetteur : ouvrir le modèle source dans un outil actuel et l'exporter de nouveau.

## Enseignement 3 : le moteur a tourné, les noms non

C'est le constat le plus important. 167 des 309 fichiers testés ont fini en « saisie requise », et **161 d'entre eux étaient bloqués par des noms de matériaux que le dictionnaire ne reconnaissait pas**. Les 6 autres étaient bloqués par des valeurs dont une règle avait besoin et que le fichier ne contenait pas. Sur ces 167 fichiers, il y avait 1 209 questions bloquantes, soit environ sept par fichier.

Si l'on met de côté les exemples de spécification écrits à la main et la scène de certification, et que l'on ne regarde que les fichiers de vrais projets : 154 sur 228 demandaient une saisie.

Les noms se répartissaient en quelques groupes :

- **Noms en langue locale.** Des noms de matériaux en néerlandais, en allemand et en norvégien constituaient l'essentiel du reste, avec des noms dans d'autres écritures.
- **Valeurs par défaut.** Au moins 62 fichiers comptaient un nom de remplissage parmi leurs noms bloquants : « Default », « Undefined/Undefined », `<Unnamed>`, « Name of the material used for the wall », ou le mot local pour « vide ».
- **Codes de bureau et noms de produits.** Des noms de calques avec la numérotation d'une agence, le nom de produit d'un fabricant, une couleur, ou un matériau de rendu tel que « Matte ».

Rien de tout cela n'est un bogue du fichier au sens strict. L'IFC normalise la classe d'un élément, pas les mots de son nom. Mais un métré ne peut pas chiffrer « Default », et un outil qui associe discrètement un nom inconnu à la meilleure hypothèse produit des chiffres que personne ne peut défendre. Nous traitons un nom inconnu comme une question, posée une fois puis mémorisée, et nous avons ajouté des dictionnaires pour plusieurs langues en plus de l'anglais. Dans le moteur actuel, les noms que le dictionnaire reconnaît comme valeurs de remplissage, tels que « Default », donnent toujours lieu à une question mais ne bloquent pas le devis quantitatif.

## Enseignement 4 : éléments sans matériau ni géométrie

Le contrôle des données d'entrée du moteur s'exécute sur chaque fichier avant toute mesure. Dans les fichiers testés, il a relevé :

| Contrôle | Fichiers | Éléments |
|---|---:|---:|
| L'élément n'a pas de matériau | 65 | 11 156 |
| L'élément n'a pas de géométrie de corps | 77 | 8 575 |

Un élément sans matériau peut quand même être compté et souvent mesuré, mais toute règle qui sélectionne par matériau (béton, maçonnerie, bois) ne peut pas le placer. Un élément sans géométrie ne peut être mesuré qu'à partir des quantités écrites par l'exporteur, et s'il n'y en a pas, la ligne reste signalée.

Les éléments sans matériau viennent souvent d'assemblages d'acier, d'objets génériques et de familles à qui l'on n'a jamais donné de matériau. Les éléments sans géométrie sont souvent des éléments provisoires, des assemblages dont les parties se trouvent dans le modèle d'une autre discipline, ou des objets d'annotation exportés comme éléments de bâtiment.

## Enseignement 5 : ne pas se fier à un seul chiffre

Le contrôle compare aussi ce que l'outil de conception déclare avec ce que dit la géométrie :

| Contrôle | Fichiers | Éléments |
|---|---:|---:|
| Le volume déclaré diffère de la géométrie de plus de 1 % | 50 | 10 742 |
| Maillage au sens des faces incohérent (réparé avant mesure) | 66 | 188 |
| Maillage non fermé (volume géométrique peu fiable) | 115 | 390 |

Toutes les différences ne sont pas des erreurs. Un volume déclaré tient généralement compte des jonctions, alors que la géométrie brute compte le recouvrement à la rencontre de deux murs ; de petits écarts sont donc normaux. Mais le duplex de référence a montré à quoi ressemblent les grands écarts : un mur mitoyen dont le maillage avait un sens de faces incohérent mesurait 433 m³ en brut et 25,83 m³ après réparation. Un autre échantillon public que nous testons déclare chaque volume de dalle mille fois trop grand, une erreur d'unité dans l'export.

C'est pourquoi boqlet conserve les deux chiffres. La valeur déclarée est utilisée lorsqu'elle est plausible ; la géométrie est utilisée lorsque la valeur déclarée est manifestement fausse ; un écart au-delà du seuil de l'entreprise devient une question ; et chaque valeur retenue enregistre son origine.

## Enseignement 6 : proxys, données aplaties et jeux de quantités manquants

Le catalogue ne les compte pas fichier par fichier, mais ils sont revenus assez souvent pour être nommés :

- **Proxys.** Les ouvrages d'infrastructure exportés en IFC2x3 ou IFC4 arrivent sous forme de proxys génériques à l'intérieur d'un « bâtiment », car ces schémas n'ont pas de classes pour la route ou le rail. Seul IFC4.3 en dispose. Beaucoup de modèles de bâtiment exportent aussi le mobilier, les équipements et les objets de site comme proxys.
- **Exports aplatis.** Un outil 4D a exporté un modèle de conception sans matériaux, sans types, et avec tous les jeux de propriétés écrasés en un seul. Le moteur relit désormais un tel jeu dans les jeux qu'il nomme, mais aucun métré ne peut retrouver un type qui n'a jamais été écrit.
- **Pas de jeux de quantités.** Certains fichiers, dont le duplex de référence, ne contiennent aucune quantité de base IFC, seulement les valeurs de propriétés propres à l'outil de conception. Le moteur mesure alors à partir de la géométrie et utilise les valeurs de l'outil comme contre-vérification. Pour en savoir plus sur le contenu des quantités de base, voir [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## Ce que ce corpus ne dit pas

- **La précision.** Aucun fichier du corpus n'est accompagné d'un devis quantitatif professionnel. Tourner sans erreur n'est pas mesurer correctement.
- **Les versions récentes des outils.** Rien des toutes dernières versions des principaux outils de conception, rien des outils open source natifs IFC.
- **Les gros modèles.** Les fichiers de plus de 60 Mo n'ont pas été exécutés dans cette passe.
- **La fédération à grande échelle.** L'architecture et la structure n'ont été combinées que sur deux vraies paires ; aucun modèle MEP n'a été fédéré.

Nous publions ces limites parce qu'elles déterminent jusqu'où vous pouvez vous appuyer sur les résultats.

## Une courte liste de contrôle pour votre prochain export

1. Exportez en IFC2x3 ou IFC4 depuis une version actuelle de l'outil, avec la même configuration pour chaque version du modèle.
2. Ouvrez le fichier dans une visionneuse avant de l'envoyer et lisez l'en-tête : schéma, application, version.
3. Donnez un matériau à chaque élément et remplacez les valeurs par défaut comme « Default » avant l'export.
4. Gardez des noms de matériaux et de types cohérents dans tout le projet, dans la langue de travail de l'agence.
5. Activez les quantités de base si votre exporteur les propose.
6. Évitez les proxys lorsqu'une classe IFC appropriée existe.

Les réglages propres à chaque outil sont traités dans [exporting Revit to IFC for quantities](/blog/revit-ifc-export-for-quantities) et [the Archicad IFC translator for quantities](/blog/archicad-ifc-translator-for-quantities).

## Pour conclure

Le constat est constant sur les 309 fichiers : lire le fichier est rarement le plus difficile. Le plus difficile, c'est ce que le fichier ne dit pas, comme un matériau inconnu, une valeur absente ou deux chiffres qui se contredisent. boqlet est conçu autour de cela : il signale ce qu'il a trouvé, pose des questions sur ce qu'il ne peut pas trancher et mémorise la réponse pour la version suivante du modèle. Vous trouverez plus de détails sur son fonctionnement dans le [blog](/blog), et les formules sont sur la [page des tarifs](/pricing).
