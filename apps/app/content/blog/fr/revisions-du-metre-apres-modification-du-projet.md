---
title: Réviser le métré sans tout ressaisir, comparer deux versions du modèle ligne à ligne
description: Pourquoi le deuxième métré coûte cher, ce que doit montrer un rapport de modifications ligne à ligne, et comment des identifiants stables gardent les décisions.
date: 2026-12-15
key: boq-revisions-after-design-change
tags: [boq, revisions, change-report, ifc, globalid]
---

Le premier devis quantitatif d'un projet attire toute l'attention. C'est le deuxième qui prend le temps. Le projet évolue, un nouveau modèle arrive, et quelqu'un doit établir ce qui a changé, le remesurer, réappliquer chaque jugement porté la fois précédente et expliquer les écarts au maître d'ouvrage. Avec un nouveau modèle toutes les quelques semaines pendant les études, cela peut se produire de nombreuses fois avant la consultation.

Cet article examine pourquoi les révisions coûtent cher, ce que montre un bon rapport de modifications, comment les décisions peuvent survivre à une nouvelle version du modèle, et où l'identité stable des éléments aide et où elle vous fait défaut.

## Pourquoi le deuxième métré est le plus coûteux

Un premier métré est lent mais direct : tout mesurer, tout décider une fois. Une révision est plus difficile pour trois raisons.

1. **Il faut trouver le changement avant de pouvoir le mesurer.** Les concepteurs envoient rarement la liste précise de ce qui a bougé. « Plans mis à jour aux niveaux 2 et 3 » n'est pas une liste.
2. **Chaque jugement antérieur doit être refait.** Quel matériau désignait un nom de calque inconnu, quel mur appartient à l'ingénieur structure, quelle ligne le client a demandé d'exclure. Si ces décisions vivaient dans la tête de quelqu'un ou dans un tableur à côté du métré, elles sont ressaisies ou oubliées.
3. **Quelqu'un demandera pourquoi le total a bougé.** Un client ou un économiste de la construction veut voir d'où viennent 14 m² de façade supplémentaires, pas seulement que le chiffre est différent.

Un outil qui régénère le devis quantitatif à partir du nouveau modèle ne résout que la première moitié du point 1. Le reste exige de comparer l'ancienne et la nouvelle version, et de conserver les décisions en dehors du modèle.

## Ce que doit montrer un rapport de modifications ligne à ligne

Un rapport de modifications utile répond à quatre questions pour chaque ligne : est-elle nouvelle, supprimée, modifiée ou inchangée ; de combien ; pourquoi ; et quels éléments sont derrière.

### La synthèse

En tête, les totaux :

- lignes ajoutées, supprimées, modifiées et inchangées ;
- éléments ajoutés, supprimés et modifiés, par modèle ;
- questions nouvelles et questions résolues ;
- entrées qui diffèrent entre les deux exécutions (une nouvelle version du modèle, une autre version des règles de métré, une nouvelle classification) ;
- combien de petites modifications un seuil masque.

Ce dernier point compte. Un nouvel export déplace souvent des centaines de lignes d'une fraction de pour cent : arrondis, mur rejoint autrement, maillage légèrement différent. Un seuil (boqlet utilise 1 % par défaut, avec un clic pour tout afficher) garde le rapport lisible sans prétendre que ces changements n'ont pas eu lieu.

### Le tableau des lignes

Regroupé comme le devis quantitatif, chaque ligne y indique le type de modification, la quantité avant et après, la différence et le pourcentage, ainsi que la cause. Les causes enregistrées par boqlet sont :

| Cause | Signification |
|---|---|
| Éléments ajoutés | De nouveaux éléments alimentent désormais cette ligne |
| Éléments supprimés | Les éléments qui alimentaient cette ligne ont disparu |
| Éléments modifiés | Les mêmes éléments, mesurés autrement (dimension, matériau, type) |
| Règles modifiées | Les règles de métré ont changé entre les deux exécutions |
| Décision modifiée | La réponse à une question a changé |
| Modification de ligne | La modification d'une personne sur la ligne a changé |

Une ligne peut avoir plusieurs causes. L'essentiel est qu'un « +14,24 m² » ne reste jamais seul.

### Le tableau des éléments

Derrière les lignes se trouve une liste d'éléments : GlobalId, modèle, type de modification, champs modifiés et lignes concernées par chacun. Dans la vue 3D, la même information apparaît en couleur : éléments ajoutés, modifiés, et supprimés affichés en fantôme depuis la version précédente. Un clic sur un élément modifié liste ses lignes dans les deux exécutions avec avant, après et différence.

## Un exemple détaillé

Une révision illustrative d'un petit immeuble résidentiel. La version A a été enregistrée pour un contrôle de coûts ; l'architecte a ensuite déplacé une cloison, agrandi deux fenêtres, ajouté une porte et deux fenêtres de toit. Le rapport de modifications par rapport à la version A pourrait se lire ainsi :

| Ligne | Unité | Modification | Version A | Maintenant | Δ | Δ % | Causes |
|---|---|---|---:|---:|---:|---:|---|
| Mur extérieur, brique sur bloc | m² | modifiée | 267,16 | 263,86 | −3,30 | −1,2 % | Éléments modifiés |
| Cloison intérieure, 100 mm | m² | modifiée | 412,60 | 398,10 | −14,50 | −3,5 % | Éléments supprimés, éléments modifiés |
| Peinture sur plaque de plâtre | m² | modifiée | 712,68 | 683,68 | −29,00 | −4,1 % | Éléments supprimés, éléments modifiés |
| Portes, simples pleines, 900 mm | u | modifiée | 14 | 15 | +1 | +7,1 % | Éléments ajoutés |
| Fenêtre de toit, 600 × 600 mm | u | ajoutée | | 2 | +2 | | Éléments ajoutés |

Quelques points à tirer de ce tableau :

- Le nombre de fenêtres n'a pas changé, donc aucune ligne de fenêtres n'est listée. Les deux fenêtres agrandies apparaissent dans le tableau des éléments comme modifiées, et la ligne du mur en montre l'effet : les ouvertures plus grandes ont été déduites de la surface du mur.
- La ligne de peinture a bougé deux fois plus que celle de la cloison, parce que la peinture est mesurée sur les deux faces.
- La ligne de fenêtres de toit est nouvelle. Si la version A comportait une provision manuelle pour des fenêtres de toit, vous avez maintenant deux lignes pour la même chose, et c'est le rapport qui permet de le repérer.
- Chaque ligne inchangée est comptée dans la synthèse comme inchangée, sans être répétée dans le tableau.

Chaque chiffre renvoie aux éléments : la discussion avec le client porte sur deux fenêtres et une cloison, pas sur un total.

## Conserver les décisions d'une version à l'autre

La seconde moitié du coût d'une révision tient aux décisions. Un bon outil les garde à côté du modèle, jamais dedans, et les réapplique à chaque exécution.

Dans boqlet, chaque question posée par le moteur reçoit un identifiant construit à partir de son contenu, pas un nombre aléatoire. Une question sur un nom de matériau est identifiée par le champ et le nom (« material: BETON C25 »), une question sur un élément non attribué par sa classe IFC et le nom de son type, une valeur manquante par la règle et le GlobalId de l'élément. La même situation dans une nouvelle version du modèle produit le même identifiant ; la réponse enregistrée s'applique donc de nouveau et la question n'est pas posée deux fois. Seules les questions réellement nouvelles apparaissent.

Il en va de même pour les modifications. Le changement apporté par une personne à une ligne (une quantité corrigée, une désignation différente, un déplacement vers une autre section, une exclusion) est enregistré sous la clé de la ligne, construite à partir de la règle qui l'a produite et des valeurs selon lesquelles elle se divise. Les modifications sont reportées sur la version de travail suivante, apparaissent comme des modifications et figurent dans le rapport de modifications lorsque leur ligne a changé.

Deux garde-fous empêchent les modifications reportées de devenir périmées sans qu'on s'en aperçoive :

- Si le modèle déplace de plus de 0,5 % la quantité calculée par le moteur sous une modification de quantité, celle-ci est signalée et l'on vous demande de la conserver ou de rétablir la valeur mesurée.
- Si une ligne à laquelle appartient une modification n'existe plus, la modification devient une question au lieu de disparaître.

## Identité stable des éléments et ses pièges

La mise en correspondance des éléments entre deux versions du modèle repose sur le GlobalId, l'identifiant permanent que porte chaque élément IFC. Lorsqu'elle fonctionne, c'est la raison pour laquelle un rapport de modifications peut dire « ce mur s'est allongé » plutôt que « un mur a été supprimé et un autre créé ».

Elle ne fonctionne pas toujours. Un GlobalId peut changer lorsque :

- un élément est supprimé et redessiné au lieu d'être modifié ;
- un mur est scindé en deux, ou deux murs sont réunis en un ;
- des éléments sont copiés depuis un autre fichier ou une autre partie du modèle ;
- un modèle est reconstruit, ou exporté depuis une copie détachée ;
- un exporteur ou un réglage d'export ne conserve pas les identifiants d'un export à l'autre.

Le résultat est un rapport plein d'éléments « supprimés » et « ajoutés » pour des choses qui ont simplement bougé. boqlet y veille : lorsque plus de la moitié des éléments d'un modèle ont été supprimés et que plus de la moitié de ses nouveaux ont été ajoutés, la synthèse avertit que les GlobalId ont probablement été régénérés par l'outil de conception.

Deux conséquences moins évidentes méritent d'être connues :

1. **Les valeurs manquantes suivent l'élément.** La réponse à « cette porte n'a pas de largeur ; quelle est-elle ? » appartient au GlobalId de cette porte. Si l'identifiant change, la question revient.
2. **Renommer un type est aussi une révision.** Les lignes sont souvent réparties par nom de type ; renommer « Cloison 100 » en « Cloison 100 mm » transforme donc une ligne en une ligne supprimée et une ligne ajoutée, et ses modifications demandent où elles doivent aller. Les réponses aux questions de noms sont enregistrées par le nom ; elles survivent donc à un changement d'identifiant, mais pas à un renommage.

La règle pratique pour les équipes de conception : modifier les éléments plutôt que les redessiner, fixer tôt les noms de types et garder la même configuration d'export d'une version à l'autre.

## Comment se déroule une révision dans boqlet

1. Téléversez le nouveau fichier IFC comme version suivante du même modèle.
2. Chaque devis quantitatif construit sur la version précédente indique qu'une nouvelle version est disponible. Basculez la version de travail sur celle-ci.
3. Lancez la génération. Les réponses et modifications antérieures s'appliquent ; seules les nouvelles questions sont posées.
4. Ouvrez l'onglet Modifications : l'exécution courante comparée à la dernière version enregistrée, avec les lignes, les éléments et la vue 3D aux couleurs des modifications.
5. Enregistrez la version suivante, verrouillée à partir de là, et exportez le rapport de modifications vers Excel si le client le souhaite.

Vous pouvez aussi comparer deux exécutions quelconques du même devis, ou d'un autre devis du projet, et obtenir le même rapport.

## Pour conclure

Les révisions sont l'endroit où le temps de métré disparaît, et où la confiance se gagne ou se perd. Le travail qui les rend peu coûteuses n'a rien de glamour : des identifiants stables, des décisions conservées à côté du modèle et un rapport qui dit ce qui a changé, de combien et pourquoi. C'est ce que fait boqlet à chaque nouvelle version du modèle. Pour voir ce qui est inclus, consultez les [formules](/pricing), ou poursuivez sur le [blog](/blog), en commençant par [ce qui rend un devis quantitatif traçable](/blog/traceable-bill-of-quantities).
