---
title: Surface de mur brute et nette en IFC - l'effet des ouvertures
description: Ce que signifient GrossSideArea et NetSideArea, comment l'IFC relie ouvertures et murs, pourquoi les exporteurs divergent, avec un exemple chiffré.
date: 2026-12-15
key: gross-vs-net-wall-area-ifc
tags: [ifc, quantities, walls, openings]
---

Demandez à trois personnes la surface d'un même mur et vous pouvez obtenir trois réponses, toutes défendables. L'une a mesuré la surface brute en ignorant les fenêtres. Une autre a déduit toutes les ouvertures. Une troisième n'a déduit que les grandes. Ajoutez une seconde face plus longue que la première, et l'écart se creuse.

Un fichier IFC ne tranche pas à votre place. Il contient la géométrie, les ouvertures et, si l'exporteur les a écrites, quelques surfaces précalculées. Celles qui doivent figurer dans votre métré dépendent des règles de mesurage de votre bureau ou de votre client. Cet article explique ce que l'IFC vous donne réellement, d'où viennent les écarts et comment vérifier vous-même la surface d'un mur.

## Ce que fournissent les quantités de base IFC

Lorsque les quantités de base sont exportées, un mur IFC4 porte un `IfcElementQuantity` nommé `Qto_WallBaseQuantities`. Dans les fichiers IFC2x3, les mêmes valeurs se trouvent généralement dans un jeu simplement nommé `BaseQuantities`. Les quantités définies pour les murs sont :

| Quantité | Signification (paraphrasée des définitions IFC) |
|---|---|
| `Length` | Longueur nominale du mur le long de son tracé |
| `Width` | Épaisseur nominale |
| `Height` | Hauteur nominale |
| `GrossFootprintArea` | Surface en plan, sans tenir compte des ouvertures et autres modifications |
| `NetFootprintArea` | Surface en plan, en tenant compte des modifications |
| `GrossSideArea` | Surface en élévation du plan médian du mur, ouvertures non déduites |
| `NetSideArea` | Surface en élévation du plan médian, ouvertures et autres modifications déduites |
| `GrossVolume` / `NetVolume` | Volume sans et avec ouvertures et modifications |
| `GrossWeight` / `NetWeight` | Poids, lorsque l'exporteur connaît la masse volumique |

Deux points échappent facilement. Premièrement, les surfaces latérales sont définies sur le **plan médian** du mur, et non sur l'une de ses faces. Deuxièmement, la documentation IFC traite les quantités de base comme neutres vis-à-vis de la méthode de mesurage : ce sont des matières premières pour un métré, pas la réponse à un jeu particulier de règles de mesurage.

Pour les autres jeux de quantités et le degré de confiance à leur accorder, voir [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## Comment les ouvertures sont reliées aux murs

La différence entre brut et net, ce sont les ouvertures, et l'IFC les modélise explicitement :

- Un **`IfcOpeningElement`** est un vide : une forme solide soustraite de son hôte.
- **`IfcRelVoidsElement`** relie le mur hôte (ou la dalle) à l'ouverture qui le perce. Depuis le mur, on atteint ses ouvertures par ses relations `HasOpenings`.
- **`IfcRelFillsElement`** relie une ouverture à la porte ou à la fenêtre qui la remplit. Depuis l'ouverture, on atteint son remplissage par `HasFillings`.

Une fenêtre dans un mur correspond donc à trois objets : le mur, une ouverture qui le perce et la fenêtre qui remplit l'ouverture. Une ouverture sans remplissage est un trou vide, comme un passage de gaine ou un passe-plat. En IFC4, une ouverture peut aussi être marquée comme **réservation en retrait** (type prédéfini `RECESS`), une niche qui ne traverse pas de part en part ; les exports IFC2x3 la marquent parfois par un type d'objet.

C'est cette structure qui rend possible la déduction par règles. Un métré peut lister chaque ouverture d'un mur, examiner sa taille et son remplissage, puis décider pour chacune si elle est déduite.

## Pourquoi les exporteurs divergent

Le même mur peut arriver avec des valeurs de `NetSideArea` différentes selon les outils, ou selon les réglages d'un même outil. Les raisons habituelles :

- **Quel plan.** La définition IFC dit plan médian, mais dans un angle la face extérieure est plus longue que la face intérieure. Un exporteur qui mesure une face, ou la ligne de référence du mur, donne un autre nombre.
- **Jonctions.** Là où deux murs se rencontrent, un seul peut posséder l'angle. Que la longueur d'un mur aille jusqu'à l'axe du mur qu'il croise, jusqu'à sa face ou au-delà de l'angle dépend de la manière dont l'outil de conception a résolu la jonction.
- **Quelles ouvertures comptent.** Les ouvertures traversantes, les réservations en retrait, les ouvertures qui entament le bord d'un mur et les vides créés par des opérations de géométrie plutôt que par des objets d'ouverture sont traités différemment d'un outil à l'autre.
- **Hauteur.** Les murs rattachés à une toiture en pente ou s'arrêtant sous une poutre n'ont pas de hauteur unique : `Height` × `Length` n'égale alors plus la surface brute.
- **Géométrie simplifiée.** Dans les vues qui écrivent des formes finies et triangulées, les ouvertures sont déjà découpées. Si l'exporteur n'écrit pas aussi les objets d'ouverture et leurs relations, la surface brute ne peut plus être retrouvée à partir du fichier.
- **Simples erreurs.** Une valeur manquante, une valeur périmée, ou une erreur d'unité qui rend une surface mille fois trop grande. Elles sont rares par élément, et assez fréquentes par projet pour mériter un contrôle.

Rien de tout cela ne rend les valeurs exportées inutiles. Cela signifie qu'elles sont des indices, à comparer à la géométrie, et non des faits à recopier dans un métré.

## Les choix des bureaux

Les règles de mesurage varient selon le pays, le client et le bureau, et elles ne figurent pas dans le fichier IFC. Pour les ouvertures dans les murs, les choix qui reviennent sans cesse sont :

- **Déduire toutes les ouvertures**, pour que la quantité corresponde au matériau réellement mis en œuvre.
- **Ne rien déduire**, pour les postes où le travail autour d'une ouverture coûte autant que la surface économisée.
- **Déduire uniquement les ouvertures supérieures à un seuil de taille**, en totalité. Les petites ouvertures sont ignorées parce que leur réalisation coûte à peu près autant que le matériau qu'elles économisent.
- **Déduire uniquement la part de chaque ouverture qui dépasse un seuil**, variante du cas précédent.
- **Déduire toutes les ouvertures si, ensemble, elles dépassent un seuil** dans ce mur.
- **Mesurer chaque face séparément** pour les finitions comme l'enduit, le crépi et la peinture, et l'axe ou la moyenne des deux faces pour le mur lui-même.
- **Ajouter les tableaux** (les côtés de l'ouverture) aux finitions, sur toute la profondeur du mur ou une partie.

Les seuils de l'exemple ci-dessous sont illustratifs. Utilisez ce que disent vos propres règles ou celles de votre client, et notez la règle à côté de la quantité.

## Un exemple chiffré

Prenons un mur extérieur :

- Longueur à l'axe 8,00 m, hauteur 3,00 m, épaisseur 0,25 m.
- À chaque extrémité, il rencontre un mur perpendiculaire, tournant dans le même sens ; la face extérieure mesure donc 8,25 m et la face intérieure 7,75 m.
- Ouvertures : une porte de 1,00 × 2,10 m (2,10 m²), deux fenêtres de 1,20 × 1,50 m (1,80 m² chacune), une ouverture de gaine sans remplissage de 0,30 × 0,30 m (0,09 m²). Total 5,79 m².

La surface latérale brute sur le plan médian est de 8,00 × 3,00 = **24,00 m²**. Les faces mesurent 24,75 m² à l'extérieur et 23,25 m² à l'intérieur ; leur moyenne redonne 24,00 m².

Appliquons maintenant différentes règles d'ouverture à la surface du plan médian :

| Règle (illustrative) | Déduit | Surface du mur |
|---|---|---|
| Ne rien déduire | 0,00 m² | 24,00 m² |
| Déduire toutes les ouvertures | 5,79 m² | 18,21 m² |
| Déduire les ouvertures de plus de 0,5 m², en totalité | 5,70 m² | 18,30 m² |
| Déduire uniquement la part de chaque ouverture au-delà de 0,5 m² | 4,20 m² | 19,80 m² |
| Déduire les ouvertures de plus de 2,0 m², en totalité | 2,10 m² | 21,90 m² |

La ligne de la part au-delà du seuil se calcule ainsi : la porte contribue 2,10 − 0,50 = 1,60 m², chaque fenêtre 1,80 − 0,50 = 1,30 m², et la gaine rien, soit 1,60 + 2,60 = 4,20 m².

Les finitions du même mur, mesurées face par face avec toutes les ouvertures déduites :

| Face | Brut | Ouvertures | Net |
|---|---|---|---|
| Face extérieure (crépi) | 24,75 m² | 5,79 m² | 18,96 m² |
| Face intérieure (enduit) | 23,25 m² | 5,79 m² | 17,46 m² |

Et le volume : 24,00 × 0,25 = 6,00 m³ brut, 18,21 × 0,25 ≈ 4,55 m³ net, avant de déterminer quel mur possède les angles.

Pour un seul mur, la « surface » va de 17,46 à 24,75 m² selon la face et la règle. La `NetSideArea` d'un exporteur sera l'un de ces nombres, ou un nombre proche. Votre métré a besoin de celui qui correspond à vos règles.

## Comment vérifier la surface d'un mur dans la maquette

Quand un nombre paraît faux, vérifiez-le dans la maquette plutôt que de vous fier à l'un ou à l'autre :

1. **Lisez le jeu de quantités.** La plupart des visualiseurs IFC affichent les jeux de propriétés et de quantités d'un élément sélectionné. Notez `Length`, `Height`, `Width`, `GrossSideArea`, `NetSideArea` et `NetVolume`.
2. **Comparez le brut à la longueur et à la hauteur.** Pour un mur rectangulaire, `Length` × `Height` doit être proche de `GrossSideArea`. Un écart important signale un sommet en pente, une jonction ou un plan différent.
3. **Listez les ouvertures.** Suivez les ouvertures du mur et leurs remplissages. Additionnez les dimensions des ouvertures. Notez que la largeur et la hauteur d'une porte sont souvent sa taille nominale, et non celle de l'ouverture qu'elle remplit ; utilisez donc, si possible, les dimensions de l'ouverture.
4. **Comparez le net au brut.** `GrossSideArea` moins les ouvertures doit correspondre à `NetSideArea`. Sinon, cherchez des réservations en retrait, des vides sans objet d'ouverture ou des ouvertures qui entament le bord du mur.
5. **Recoupez avec le volume.** `NetVolume` / `Width` doit être proche de `NetSideArea` pour un mur droit d'épaisseur constante.

Pour beaucoup de murs à la fois, un court script fait la même chose. Avec la bibliothèque open source IfcOpenShell pour Python :

```python
import ifcopenshell
import ifcopenshell.util.element as element

model = ifcopenshell.open("model.ifc")
for wall in model.by_type("IfcWall"):
    qtos = element.get_psets(wall, qtos_only=True)
    q = qtos.get("Qto_WallBaseQuantities") or qtos.get("BaseQuantities") or {}
    openings = [rel.RelatedOpeningElement for rel in wall.HasOpenings]
    print(wall.GlobalId, wall.Name, q.get("GrossSideArea"), q.get("NetSideArea"), len(openings))
```

Triez le résultat selon l'écart entre brut et net, et regardez d'abord les extrêmes.

## Où cela mène

boqlet mesure la surface d'un mur droit à partir de ses deux faces, ouvertures découpées, la recoupe avec le volume et l'épaisseur, et garde chaque ouverture reliée à son mur : la règle de déduction est donc un réglage que choisit votre bureau, et non ce que l'exporteur a décidé. Chaque poste du métré affiche sa formule, les valeurs utilisées et les murs concernés. Si c'est le type de métré que vous voulez, consultez les [offres](/pricing).
