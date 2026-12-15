---
title: Qué debe contener un modelo BIM antes de convertirse en un presupuesto de mediciones
description: Clases, materiales, plantas, cantidades, huecos y disciplinas. Qué necesita un modelo para medirlo con confianza, con lista de comprobación para exportar.
date: 2026-12-15
key: model-readiness-for-boq
tags: [bim, ifc, model-quality, quantities, checklist]
---

Un presupuesto de mediciones obtenido de un modelo solo puede ser tan bueno como el modelo. El software puede medir la geometría con precisión, pero no puede saber de qué está hecho un muro si nadie lo dijo, a qué planta pertenece una losa si nunca se asignó, ni si una columna estructural está también en el modelo del arquitecto.

Este artículo repasa lo que debe contener un modelo antes de usarse para obtener cantidades, en el orden en que lo lee una medición, y termina con una lista de comprobación para ejecutar antes de cada exportación. Sirve sea cual sea el nombre del documento final, la práctica de medición de su mercado o la herramienta de autoría que use.

## Por qué un modelo que parece correcto puede medir mal

Un modelo construido para planos y visualización se juzga por su aspecto. Un modelo usado para cantidades se juzga por lo que dice de cada elemento: qué es, de qué está hecho, dónde está y qué tamaño tiene. Dos modelos pueden verse idénticos en pantalla y producir mediciones muy distintas.

Una medición a partir de un modelo lee, para cada elemento:

- su **clase**: muro, losa, puerta, viga;
- su **tipo y nombre**: qué tipo de muro;
- sus **materiales y capas**, con espesores;
- su **ubicación**: edificio y planta;
- sus **cantidades**, declaradas por la herramienta de autoría o medidas a partir de la geometría;
- sus **relaciones**: qué huecos aloja, a qué ensamblaje pertenece.

Cada sección siguiente trata uno de estos puntos.

## Clases y tipos

La clase IFC es la única parte de la identidad de un elemento que está normalizada. Un muro exportado como muro puede medirse como muro en cualquier herramienta; un muro exportado como objeto proxy genérico es solo "algo".

- **Modele con la categoría o herramienta correcta.** Use la herramienta de muros para los muros y la de losas para las losas. Una losa modelada con la herramienta de muros, o una viga modelada como objeto genérico, se exporta con la clase equivocada.
- **Asigne clases adecuadas a los objetos personalizados.** La mayoría de las herramientas de autoría permiten elegir la clase IFC de una familia u objeto personalizado al exportar. Úselo, sobre todo para todo lo que espere ver en las mediciones.
- **Reserve los proxies para lo que de verdad no tiene clase.** El mobiliario, la ambientación y los elementos del entorno pueden quedarse genéricos si no se presupuestan. Todo lo demás debe tener clase.
- **Use los tipos con coherencia.** Los elementos con la misma composición deben compartir un tipo. Las mediciones suelen agrupar las partidas por tipo, de modo que doce copias ligeramente distintas del mismo tabique se convierten en doce partidas.

## Materiales y nombres

Los nombres son texto libre en IFC, lo que los convierte en la parte más frágil de un modelo para las cantidades. En una pasada de más de 300 archivos IFC públicos, los nombres de material desconocidos fueron el motivo más habitual por el que no se pudo completar un presupuesto de mediciones. Véase [what hundreds of public IFC files taught us](/blog/ifc-export-quality-across-authoring-tools).

- **Asigne un material a cada elemento que lo tenga.** En particular muros, losas, cubiertas, columnas, vigas y cimentaciones. Los elementos sin material no pueden seleccionarse por material, de modo que no pueden presupuestarse como hormigón, fábrica o madera.
- **Use conjuntos de capas de material para los elementos en capas**, con espesores reales, para que cada capa pueda medirse por separado: fábrica, aislamiento, revestimiento.
- **Sustituya los marcadores antes de exportar.** "Default", "Undefined", "Generic" y los nombres vacíos no dicen nada. Una herramienta de medición honesta preguntará por cada uno.
- **Un nombre para un material.** "Concrete" y "Concrete - Cast in Situ" en el mismo modelo son dos nombres para lo mismo, y alguien tiene que decirlo.
- **Siga una convención de nombres de la oficina**, en el idioma en que trabaje. La coherencia importa más que el idioma. Una convención que incluya el material y el espesor en el nombre del tipo ayuda tanto a las personas como al software.
- **Las clases de resistencia y los nombres de perfiles ayudan.** Una resistencia de hormigón en el nombre de un material implica hormigón; la designación de un perfil de acero permite calcular la masa a partir del perfil.

## Plantas y ubicación

Los profesionales presupuestan planta por planta, así que cada elemento necesita un lugar.

- Asigne cada elemento a una **planta**. Los elementos sin ella acaban en un grupo "sin planta".
- Mantenga **coherentes los nombres y las cotas de las plantas** entre los modelos por disciplina. Cuando se combinan los modelos, las plantas a la misma cota se fusionan, y un nombre usado en dos niveles genera confusión.
- Modele **locales o espacios** en el modelo de arquitectura si los acabados se van a medir por local. Los locales necesitan una altura y un contorno cerrado para tener volumen y superficies de muro.

## Conjuntos de cantidades y propiedades

IFC define conjuntos de cantidades estándar, a menudo llamados cantidades base: longitud, superficie, volumen y más por elemento. Muchos exportadores pueden escribirlos, pero suele ser una opción desactivada por defecto. Véase [IFC base quantities explained](/blog/ifc-base-quantities-explained) para saber qué contienen.

- **Exporte las cantidades base si su herramienta las ofrece.** Dan a la medición un segundo número, que tiene en cuenta las uniones, para contrastar con la geometría.
- **Rellene las propiedades habituales.** Indicadores como IsExternal y LoadBearing en los conjuntos de propiedades estándar permiten que las reglas separen muros exteriores de interiores y elementos estructurales de no estructurales.
- **Marque la fase o el estado** en obras de reforma, para poder medir por separado los elementos nuevos, existentes y a demoler.
- **No dependa de un solo número.** Un modelo puede declarar un volumen que no coincide con su propia geometría, sobre todo en las uniones o tras un problema de exportación. Una buena medición compara ambos y pregunta cuando discrepan.

Cómo se leen las cantidades depende también de cómo trata la medición los huecos y las caras; [gross versus net wall area](/blog/gross-vs-net-wall-area-ifc) lo explica con detalle.

## Huecos

Las deducciones de puertas y ventanas dependen de que el modelo sepa en qué muro está cada una.

- **Aloje las puertas y ventanas en sus muros**, para que el exportador escriba el hueco y su relleno. Una ventana colocada junto a un muro y no dentro de él deja el muro sin cortar, y no se descuenta superficie.
- **Corte los huecos con la herramienta de huecos**, no dividiendo muros alrededor de un vano. Un muro dividido son dos muros y un dintel sin modelar.
- **Marque los rehundidos y nichos** como tales cuando su herramienta lo permita, para que no se cuenten como huecos pasantes.

## Ensamblajes

Algunos elementos se componen de partes: una cubierta formada por losas, una escalera formada por tramos y rellanos, un muro cortina formado por paneles y montantes. Las mediciones miden el conjunto o las partes, nunca ambos.

- Use los objetos de ensamblaje de la herramienta de autoría para escaleras, cubiertas y muros cortina, para que el IFC registre qué partes van juntas.
- Asegúrese de que las partes tengan materiales y geometría. Un ensamblaje sin cuerpo propio todavía puede medirse a través de sus partes, pero solo si están.

## Modelos por disciplina y doble contabilización

Los proyectos reales tienen un modelo por disciplina: arquitectura, estructura, instalaciones. Se solapan a propósito: el arquitecto modela muros y losas estructurales para dibujarlos, y el ingeniero los vuelve a modelar para calcularlos. Unas mediciones que sumen ambos cuentan el hormigón dos veces.

Para combinar modelos por disciplina sin contar dos veces:

- **Acuerde quién es responsable de qué.** Los muros portantes, losas, columnas y cimentaciones suelen corresponder a estructura; los tabiques, acabados, puertas y ventanas, a arquitectura. Déjelo por escrito para el proyecto.
- **Use coordenadas compartidas.** Los modelos que no están en el mismo sitio no pueden compararse. Los elementos compartidos con la misma identidad, o una georreferenciación coincidente, son lo que permite al software alinear los modelos.
- **Mantenga estable la identidad de los elementos.** Si el mismo elemento aparece en dos modelos, el mismo GlobalId es la prueba más sólida de que es un solo elemento. Copiar elementos entre archivos crea ids nuevos.
- **Excluya de cada modelo lo que no vaya a presupuestar** (el mobiliario del modelo de arquitectura, por ejemplo), o deje que la medición aplique un alcance por modelo.

En boqlet cada modelo de un proyecto tiene una disciplina. Cuando se combinan modelos, los elementos con el mismo GlobalId se toman una sola vez, cada disciplina toma lo que le corresponde y, cuando dos modelos colocan un elemento de la misma clase en el mismo sitio, el motor pregunta qué modelo conservar en lugar de adivinar. Cuando dos modelos discrepan en las coordenadas, el motor calcula el desfase a partir de elementos compartidos o de la georreferenciación y pregunta antes de compararlos alineados. Los modelos en sí nunca se modifican.

## Lo que no está modelado no está en las mediciones

Incluso un modelo perfecto deja fuera trabajo: gastos generales, instalación de obra y, a menudo, soleras, enlucidos, rodapiés y obras exteriores. Unas mediciones basadas en el modelo contienen lo que contienen los modelos. El resto procede de reglas que lo derivan (encofrado a partir del hormigón, pintura a partir de la placa de yeso) o de partidas añadidas a mano. Una buena herramienta lo dice claramente en lugar de insinuar que está completo.

## Lista de comprobación previa a la exportación

Repásela antes de cada versión del modelo que se vaya a usar para cantidades:

1. Los elementos usan las herramientas y categorías correctas, y los objetos personalizados están asignados a clases IFC adecuadas.
2. Los proxies genéricos se limitan a cosas que no se van a presupuestar.
3. Cada elemento estructural y de envolvente tiene un material; los elementos en capas tienen conjuntos de capas con espesores reales.
4. No quedan nombres marcadores como "Default" o "Generic" en elementos que se van a presupuestar.
5. Los nombres de tipos y materiales siguen la convención de la oficina y cada material tiene un solo nombre.
6. Cada elemento está asignado a una planta, y los nombres y cotas de las plantas coinciden con los de los demás modelos por disciplina.
7. Los locales o espacios están colocados y delimitados donde los acabados se medirán por local.
8. Las puertas y ventanas están alojadas en sus muros; los huecos están cortados, no dejados como vanos.
9. IsExternal, LoadBearing y la fase o el estado están rellenados donde importan.
10. Las cantidades base están activadas en la configuración de exportación, si la herramienta las ofrece.
11. Las coordenadas compartidas están definidas y cada disciplina exporta en el mismo sistema de coordenadas.
12. Las opciones de diseño están resueltas, o solo se exporta una opción.
13. La configuración de exportación, el esquema y la versión de la herramienta son los mismos que en la versión anterior del modelo.
14. El archivo exportado se ha abierto en un visor y revisado por muestreo antes de enviarlo.

Los ajustes específicos de cada herramienta se tratan en [exportación IFC desde Revit para mediciones](/blog/revit-ifc-export-for-quantities) y [traductor IFC de Archicad para mediciones](/blog/archicad-ifc-translator-for-quantities).

## Conclusión

Nada de esto es trabajo extra inventado para la medición. Un modelo con clases, materiales, plantas y huecos correctos es también un mejor modelo para la coordinación, los planos y la gestión de instalaciones. boqlet lee lo que aporta un modelo, informa de lo que le falta en una comprobación de entrada antes de generar ningún presupuesto y pregunta por el resto. Hay más sobre el enfoque en el [blog](/blog), y los [planes](/pricing) muestran qué incluye cada uno.
