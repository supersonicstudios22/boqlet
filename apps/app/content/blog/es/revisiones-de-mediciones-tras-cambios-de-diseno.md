---
title: Revisiones de mediciones sin reescribir nada, comparando dos versiones del modelo partida a partida
description: Por qué el segundo presupuesto cuesta más, qué debe mostrar un informe de cambios partida a partida y cómo los ids estables conservan las decisiones.
date: 2026-12-15
key: boq-revisions-after-design-change
tags: [boq, revisions, change-report, ifc, globalid]
---

El primer presupuesto de mediciones de un proyecto se lleva toda la atención. El segundo es donde se va el tiempo. El diseño avanza, llega un modelo nuevo y alguien tiene que averiguar qué cambió, volver a medirlo, aplicar de nuevo cada criterio adoptado la vez anterior y explicar las diferencias al cliente. Con un modelo nuevo cada pocas semanas durante el diseño, esto puede ocurrir muchas veces antes de la licitación.

Este artículo examina por qué las revisiones son caras, qué muestra un buen informe de cambios, cómo pueden sobrevivir las decisiones a una nueva versión del modelo y dónde ayuda la identidad estable de los elementos y dónde falla.

## Por qué el segundo presupuesto es el caro

Una primera medición es lenta pero directa: se mide todo y se decide todo una vez. Una revisión es más difícil por tres razones.

1. **Hay que encontrar el cambio antes de poder medirlo.** Los proyectistas rara vez envían una lista precisa de lo que se movió. "Distribuciones actualizadas en las plantas 2 y 3" no es una lista.
2. **Cada criterio anterior hay que volver a aplicarlo.** Qué material significaba un nombre de capa desconocido, qué muro corresponde al ingeniero de estructuras, qué partida pidió el cliente excluir. Si esas decisiones estaban en la cabeza de alguien o en una hoja de cálculo junto a la medición, se reescriben o se olvidan.
3. **Alguien preguntará por qué cambió el total.** Un cliente o un responsable de costes quiere ver de dónde salieron 14 m² más de fachada, no solo que el número es distinto.

Una herramienta que regenera las mediciones a partir del nuevo modelo resuelve solo la mitad del punto 1. Lo demás requiere comparar la versión antigua y la nueva, y conservar las decisiones fuera del modelo.

## Qué debe mostrar un informe de cambios partida a partida

Un informe de cambios útil responde cuatro preguntas para cada partida: si es nueva, eliminada, modificada o sin cambios; en cuánto; por qué; y qué elementos hay detrás.

### El resumen

Arriba, los recuentos:

- partidas añadidas, eliminadas, modificadas y sin cambios;
- elementos añadidos, eliminados y modificados, por modelo;
- preguntas nuevas y preguntas resueltas;
- entradas que difieren entre las dos ejecuciones (una nueva versión del modelo, otra versión del conjunto de reglas, una clasificación nueva);
- cuántos cambios pequeños oculta un umbral.

Este último punto importa. Una exportación nueva suele mover cientos de partidas una fracción de un por ciento: redondeos, un muro vuelto a unir, una malla ligeramente distinta. Un umbral (boqlet usa el 1 % por defecto, con un clic para mostrarlo todo) mantiene legible el informe sin fingir que esos cambios no ocurrieron.

### La tabla de partidas

Agrupada igual que las mediciones, cada partida muestra el tipo de cambio, la cantidad antes y después, la diferencia y el porcentaje, y la causa. Las causas que registra boqlet son:

| Causa | Significado |
|---|---|
| Elementos añadidos | Hay elementos nuevos que alimentan esta partida |
| Elementos eliminados | Los elementos que alimentaban esta partida ya no están |
| Elementos modificados | Los mismos elementos, medidos de otra forma (tamaño, material, tipo) |
| Reglas modificadas | Las reglas de medición cambiaron entre las ejecuciones |
| Decisión modificada | Cambió la respuesta a una pregunta |
| Edición de partida modificada | Cambió la edición que una persona hizo en la partida |

Una partida puede tener varias causas. Lo importante es que "+14,24 m²" nunca aparece solo.

### La tabla de elementos

Detrás de las partidas hay una lista de elementos: GlobalId, modelo, tipo de cambio, qué campos cambiaron y a qué partidas afecta cada uno. En la vista 3D la misma información se muestra con color: elementos añadidos, modificados y eliminados, estos últimos como fantasmas de la versión anterior. Al hacer clic en un elemento modificado se listan sus partidas de ambas ejecuciones con el antes, el después y la diferencia.

## Un ejemplo práctico

Una revisión ilustrativa de un pequeño edificio residencial. La versión A se guardó para una comprobación de costes; después el arquitecto movió una tabiquería, agrandó dos ventanas y añadió una puerta y dos lucernarios. El informe de cambios respecto a la versión A podría decir:

| Partida | Ud. | Cambio | Versión A | Ahora | Δ | Δ % | Causas |
|---|---|---|---:|---:|---:|---:|---|
| Muro exterior, ladrillo sobre bloque | m² | modificada | 267,16 | 263,86 | −3,30 | −1,2 % | Elementos modificados |
| Tabique interior, 100 mm | m² | modificada | 412,60 | 398,10 | −14,50 | −3,5 % | Elementos eliminados, elementos modificados |
| Pintura sobre placa de yeso | m² | modificada | 712,68 | 683,68 | −29,00 | −4,1 % | Elementos eliminados, elementos modificados |
| Puertas, lisas de una hoja, 900 mm | ud. | modificada | 14 | 15 | +1 | +7,1 % | Elementos añadidos |
| Lucernario, 600 × 600 mm | ud. | añadida | | 2 | +2 | | Elementos añadidos |

Algunas cosas que se leen en ella:

- El número de ventanas no cambió, así que no aparece ninguna partida de ventanas. Las dos ventanas agrandadas figuran en la tabla de elementos como modificadas, y la partida del muro muestra su efecto: los huecos mayores restaron superficie al muro.
- La partida de pintura se movió el doble que la del tabique, porque la pintura se mide por ambas caras.
- La partida de lucernarios es nueva. Si la versión A tenía una partida alzada manual para lucernarios, ahora hay dos partidas para lo mismo, y el informe es donde se detecta.
- Cada partida que no cambió se cuenta en el resumen como sin cambios, y no se repite en la tabla.

Cada número remite a los elementos, de modo que la conversación con el cliente trata de dos ventanas y un tabique, no de un total.

## Llevar las decisiones de una versión a otra

La segunda mitad del coste de una revisión son las decisiones. Una buena herramienta las guarda junto al modelo, nunca dentro, y las vuelve a aplicar en cada ejecución.

En boqlet, cada pregunta que formula el motor recibe un id construido a partir de su contenido, no un número aleatorio. Una pregunta sobre un nombre de material se identifica por el campo y el nombre ("material: BETON C25"), una pregunta sobre un elemento sin regla por su clase IFC y el nombre de su tipo, un valor ausente por la regla y el GlobalId del elemento. La misma situación en una nueva versión del modelo produce el mismo id, de modo que la respuesta guardada se aplica de nuevo y la pregunta no se formula dos veces. Solo aparecen las preguntas realmente nuevas.

Lo mismo ocurre con las ediciones. El cambio que una persona hace en una partida (una cantidad corregida, otra descripción, un traslado a otra sección, una exclusión) se guarda con la clave de la partida, que se construye a partir de la regla que la generó y de los valores por los que se divide. Las ediciones pasan a la siguiente versión de trabajo, se muestran como ediciones y aparecen en el informe de cambios cuando su partida cambió.

Dos salvaguardas evitan que las ediciones trasladadas se queden obsoletas sin que nadie lo note:

- Si el modelo desplaza la cantidad del motor de una partida en más de un 0,5 % bajo una edición de cantidad, la edición se marca y se le pregunta si desea conservarla o restaurar el valor medido.
- Si una partida a la que pertenece una edición ya no existe, la edición se convierte en una pregunta en lugar de desaparecer.

## Identidad estable de los elementos, y sus trampas

Emparejar elementos entre dos versiones del modelo se apoya en el GlobalId, el id permanente que lleva todo elemento IFC. Cuando funciona, es la razón por la que un informe de cambios puede decir "este muro se alargó" en lugar de "se eliminó un muro y se creó otro".

No siempre funciona. Un GlobalId puede cambiar cuando:

- un elemento se borra y se vuelve a dibujar en lugar de editarse;
- un muro se divide en dos, o dos se unen en uno;
- se copian elementos de otro archivo o de otra parte del modelo;
- un modelo se reconstruye o se exporta desde una copia desligada;
- un exportador o un ajuste de exportación no conserva los ids de una exportación a la siguiente.

El resultado es un informe lleno de elementos "eliminados" y "añadidos" que en realidad solo se movieron. boqlet vigila esto: cuando se eliminó más de la mitad de los elementos de un modelo y más de la mitad de los nuevos se añadieron, el resumen advierte de que probablemente la herramienta de autoría regeneró los GlobalId.

Conviene conocer dos consecuencias menos evidentes:

1. **Los valores ausentes siguen al elemento.** La respuesta a "esta puerta no tiene ancho, ¿cuál es?" pertenece al GlobalId de esa puerta. Si el id cambia, la pregunta vuelve.
2. **Renombrar un tipo también es una revisión.** Las partidas suelen dividirse por nombre de tipo, de modo que renombrar "Partition 100" a "Partition 100 mm" convierte una partida en una eliminada y otra añadida, y sus ediciones preguntan dónde corresponden. Las respuestas a las preguntas de nombres se identifican por el nombre, así que sobreviven a un cambio de id pero no a un cambio de nombre.

La regla práctica para los equipos de diseño: edite los elementos en lugar de volver a dibujarlos, fije pronto los nombres de los tipos y mantenga la misma configuración de exportación entre versiones.

## Cómo se ejecuta una revisión en boqlet

1. Suba el nuevo archivo IFC como la siguiente versión del mismo modelo.
2. Cada presupuesto construido sobre la versión anterior indica que hay una versión nueva disponible. Cambie la versión de trabajo a la nueva.
3. Genere. Las respuestas y ediciones anteriores se aplican; solo se formulan las preguntas nuevas.
4. Abra la pestaña Cambios: la ejecución actual frente a la última versión guardada, con partidas, elementos y la vista 3D en colores de cambio.
5. Guarde la siguiente versión, que queda bloqueada a partir de ese momento, y exporte el informe de cambios a Excel si el cliente lo quiere.

También puede comparar dos ejecuciones cualesquiera del mismo presupuesto, o de otro presupuesto del proyecto, y obtener el mismo informe.

## Conclusión

Las revisiones son donde se pierde el tiempo de medición y donde se gana o se pierde la confianza. El trabajo que las abarata es poco vistoso: ids estables, decisiones guardadas junto al modelo y un informe que dice qué cambió, cuánto y por qué. Eso es lo que hace boqlet con cada nueva versión del modelo. Para ver qué incluye, consulte los [planes](/pricing) o lea más en el [blog](/blog), empezando por [qué hace trazable un presupuesto de mediciones](/blog/traceable-bill-of-quantities).
