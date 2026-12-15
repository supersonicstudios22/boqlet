---
title: Traductor IFC de Archicad para mediciones - lista de comprobación
description: Los ajustes del traductor IFC de Archicad que deciden qué puede medir una extracción de cantidades, de los filtros y la geometría a clasificación, zonas y huecos.
date: 2026-12-15
key: archicad-ifc-translator-for-quantities
tags: [ifc, archicad, export, quantities]
---

Archicad no exporta IFC con un único conjunto fijo de reglas. Cada exportación pasa por un **traductor**, un paquete guardado de ajustes que decide qué elementos salen del modelo, en qué clase IFC se convierte cada uno, cómo se escribe su geometría y qué propiedades y cantidades viajan con él. Dos oficinas que exportan el mismo modelo con traductores distintos pueden entregar archivos que se miden de forma muy diferente.

Esta lista de comprobación recoge los ajustes del traductor que importan cuando el archivo IFC va a medirse para un presupuesto de mediciones. Archicad ha reorganizado varias veces el cuadro de diálogo del traductor, así que los nombres de sección que siguen describen qué buscar en las versiones recientes en lugar de citar etiquetas exactas.

## Parta de un traductor propio

Archicad incluye varios traductores de exportación predefinidos. No los edite directamente ni confíe en el último que se haya usado:

- Abra el cuadro de diálogo de traductores IFC (se accede desde los comandos de IFC o de interoperabilidad, según la versión), duplique el traductor incluido más cercano a su objetivo y dé a la copia un nombre claro, por ejemplo "Quantities export".
- Consérvelo en la plantilla de su oficina para que todos los proyectos empiecen con él. En un proyecto compartido, asegúrese de que todos exportan con el mismo traductor.
- Cambie una cosa cada vez y pruebe. Un traductor modificado entre versiones del modelo dificulta comparar la versión 2 con la versión 1.

## Esquema y definición de intercambio

El traductor establece el esquema IFC (IFC2x3 o IFC4) y la definición de intercambio, también llamada vista de definición del modelo (MVD): normalmente Coordination View 2.0 para IFC2x3, y Reference View o Design Transfer View para IFC4.

- **IFC2x3 Coordination View 2.0** sigue siendo la más leída. La geometría se mantiene como extrusiones y sólidos, con los huecos como objetos independientes.
- **IFC4 Reference View** simplifica la geometría a formas terminadas, sobre todo trianguladas, con los huecos ya recortados. Es adecuada para medir volúmenes y caras, pero compruebe que las capas de material y las relaciones de huecos siguen llegando.
- **IFC4 Design Transfer View** conserva una geometría más rica y editable. Úsela solo si sus herramientas receptoras la leen bien.

Elija una vez por proyecto. Para las mediciones no importa el nombre del esquema, sino que lleguen las cantidades, las capas, las clases y los huecos, algo que se confirma abriendo el resultado.

## Filtro del modelo - qué sale del modelo

Varios ajustes deciden qué elementos se exportan:

- **Qué elementos.** En las versiones recientes, el cuadro de diálogo de guardado pregunta si se exporta el proyecto completo, solo los elementos visibles o una selección. "Visibles" sigue los ajustes de capas, de modo que los elementos de una capa oculta faltan sin aviso. Para trabajos de medición, exporte el proyecto completo o revise antes la combinación de capas.
- **Tipos de elemento.** El traductor puede dejar fuera tipos de elemento enteros. Asegúrese de que no se filtre nada de lo que valora, como acabados, objetos o morphs usados como elementos de construcción.
- **Visualización parcial de estructura.** Archicad puede mostrar un compuesto o un perfil como el modelo completo o reducido (solo el núcleo, sin acabados y opciones similares). La exportación puede seguir este ajuste. Para un presupuesto de mediciones completo necesita la estructura completa; un archivo preparado para la coordinación estructural puede contener deliberadamente solo los núcleos portantes. Sepa cuál ha recibido.
- **Estado de renovación.** En proyectos de reforma, compruebe que los elementos existentes, nuevos y a demoler se exportan todos y llevan su estado de renovación, para que la medición pueda separar la demolición de la obra nueva.

## Conversión de geometría

La forma en que se escribe la geometría afecta a todas las áreas y volúmenes medidos.

### Compuestos y perfiles complejos

Un muro o forjado compuesto se exporta como un único elemento con un conjunto de capas de material: una lista ordenada de capas, cada una con su material de construcción y su espesor. Es exactamente lo que necesita una medición para dividir un muro en partidas de fábrica de ladrillo, aislamiento y revoco. Mantenga los compuestos como compuestos siempre que pueda.

Un perfil complejo no tiene una única dirección de capas, por lo que no puede describirse como un conjunto de capas. En las versiones recientes el traductor tiene una opción para descomponer compuestos y perfiles complejos en partes, una por material de construcción. Las partes permiten medir los materiales uno a uno, pero también implican que la medición debe medir el elemento padre o las partes, nunca ambos. Decídalo por proyecto e infórmelo a quien mida.

### Uniones e intersecciones

Archicad resuelve las uniones entre muros, forjados y vigas según la prioridad del material de construcción. La geometría exportada suele reflejar esos cortes, de modo que los volúmenes tienen en cuenta las uniones. Los elementos recortados con operaciones de elementos sólidos suelen exportarse con el resultado incorporado a su geometría: el volumen se reduce, pero no hay un objeto de hueco independiente que una regla pueda deducir o ignorar.

### Muros cortina, escaleras, barandillas y cubiertas

Se exportan como conjuntos: un muro cortina como paneles y montantes, una escalera como tramos y descansillos, una cubierta como un `IfcRoof` que puede contener forjados. Cada conjunto puede medirse como un todo o a través de sus partes. Compruebe qué partes llevan geometría y cantidades en la salida de su traductor.

## Cantidades de elementos

El traductor puede escribir **cantidades base de IFC**: en IFC4, conjuntos estándar como `Qto_WallBaseQuantities` y `Qto_SlabBaseQuantities`, y en archivos IFC2x3 normalmente un conjunto llamado `BaseQuantities`. Busque la opción entre los ajustes de conversión de datos o de cantidades del traductor y actívela.

Archicad también puede escribir su propio conjunto de cantidades, que en los archivos que hemos visto se llama `ArchiCADQuantities`. Dos precauciones:

- Los nombres de las cantidades en ese conjunto siguen el **idioma de la instalación de Archicad**. Una instalación alemana escribe nombres en alemán, una inglesa en inglés. Cualquier regla o herramienta que busque una cantidad por nombre tiene que saber qué idioma está leyendo.
- Las cantidades propias de Archicad siguen los ajustes de cálculo de Archicad. Son útiles, pero no son lo mismo que las cantidades base de IFC y pueden no usar las mismas definiciones.

Para saber qué contiene cada conjunto de cantidades base y cuándo fiarse, consulte [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## Asignación de propiedades

Las propiedades le dicen a la medición qué es un elemento. La asignación de propiedades del traductor decide qué propiedades y parámetros de Archicad van a qué conjuntos de propiedades IFC.

- **IsExternal y LoadBearing** en los conjuntos de propiedades comunes (`Pset_WallCommon` y similares) son los dos indicadores que más usan las reglas de medición. En Archicad normalmente proceden de la posición de cada elemento (exterior o interior) y de los ajustes de función estructural. Rellénelos en sus favoritos para que sean correctos desde el principio.
- **Propiedades de oficina**, como un paquete de trabajo o un código de coste que mantiene como propiedad de Archicad, pueden asignarse a un conjunto de propiedades con nombre. Es más limpio que codificarlos en los ID de elemento o en los nombres de capa.
- **No exporte todo.** Exportar todos los parámetros de todos los objetos infla el archivo y entierra las propiedades que importan.

## Clasificación y asignación de tipos

En las versiones recientes de Archicad, la **clasificación** de cada elemento determina su clase IFC mediante la asignación de tipos del traductor. Un forjado clasificado como cubierta puede exportarse como elemento de cubierta; un objeto clasificado como mobiliario se exporta como mobiliario.

- Los objetos y morphs sin clasificar suelen exportarse como `IfcBuildingElementProxy`. Un proxy tiene cuerpo pero no significado: la medición puede contarlo o medirlo, pero no distinguir una zapata de un mueble de cocina.
- Clasifique todos los objetos y morphs que representen trabajo real y revise en la tabla de asignación de tipos todo lo que aún acabe como proxy.
- Los propios códigos de clasificación pueden viajar como `IfcClassificationReference`. Son útiles para agrupar, pero la clase IFC y las propiedades deberían seguir describiendo el elemento por sí solas.

## Zonas

Las zonas de Archicad se exportan como `IfcSpace`, la base de los acabados de suelo, techo y paramentos por local.

- **Actualice las zonas** después de mover muros. Archicad no siempre recalcula automáticamente los polígonos de zona, y una zona desactualizada exporta áreas desactualizadas.
- **Método de polígono.** Una zona dibujada hasta el borde interior de los muros es un local neto; una dibujada hasta la línea de referencia es mayor. Sepa cuál ha usado.
- **Altura.** El cuerpo 3D de la zona procede de su altura y de los recortes aplicados. Una altura errónea da áreas de muro y de techo erróneas.
- **Áreas calculadas.** El área de zona de Archicad puede seguir las preferencias de cálculo de zonas de su proyecto, por lo que el número del sello de zona puede diferir del área del cuerpo de espacio exportado.

## Huecos

Las puertas y ventanas colocadas en un muro o forjado se exportan como un `IfcDoor` o un `IfcWindow` que rellena un `IfcOpeningElement` que vacía el elemento anfitrión (mediante `IfcRelFillsElement` e `IfcRelVoidsElement`). Los huecos vacíos hechos con la herramienta de hueco se exportan como huecos sin relleno. Ambos son lo que necesita una medición para calcular áreas brutas y netas.

Los nichos hechos con operaciones de elementos sólidos, o modelados como geometría recortada, normalmente no producen ningún objeto de hueco. Vea [gross vs net wall area from IFC](/blog/gross-vs-net-wall-area-ifc) para entender por qué importa.

## Fallos habituales

| Síntoma en el IFC | Causa probable | Solución |
|---|---|---|
| Faltan elementos | Capa oculta, tipo de elemento filtrado, visualización parcial de estructura | Exportar el proyecto completo; revisar los filtros |
| Muchos proxies | Objetos y morphs sin clasificar | Clasificar; revisar la asignación de tipos |
| Sin cantidades en muros y forjados | Cantidades base no exportadas | Activar las cantidades base de IFC |
| Nombres de cantidades en un idioma inesperado | El conjunto de cantidades propio de Archicad sigue el idioma de la interfaz | Apoyarse en las cantidades base; indicar el idioma al destinatario |
| Un solo material en un muro de varias capas | Material de construcción básico en lugar de un compuesto | Usar compuestos |
| Áreas de locales que parecen erróneas | Zonas sin actualizar, altura o método de polígono incorrectos | Actualizar zonas; revisar alturas |
| Pilares contados dos veces | El mismo elemento en el modelo de arquitectura y en el de estructura | Acordar la responsabilidad entre disciplinas |

## Lista de comprobación

1. Un traductor de exportación con nombre, propio de la oficina y usado por todos los del proyecto.
2. Esquema y definición de intercambio elegidos una vez por proyecto.
3. Proyecto completo exportado, o visibilidad de capas revisada; ningún tipo de elemento filtrado por accidente.
4. Visualización parcial de estructura: modelo completo, salvo acuerdo en contrario.
5. Compuestos para los elementos de varias capas; partes activadas o no, decidido y comunicado.
6. Cantidades base de IFC: activadas.
7. Posición y función estructural definidas, de modo que `IsExternal` y `LoadBearing` sean correctos.
8. Todo objeto y morph que sea trabajo real está clasificado; sin proxies involuntarios.
9. Zonas actualizadas, con alturas correctas.
10. Existen huecos donde hay puertas, ventanas y aberturas; nichos identificados.
11. Comprobación por muestreo: abra el archivo, seleccione un muro, un forjado, una puerta y una zona, y confirme clases, capas, propiedades y cantidades.

## Adónde lleva esto

Un buen traductor le da a la medición evidencias limpias; aun así, hay que leerlas con criterio. boqlet lee primero las cantidades base de IFC y, cuando faltan, algunas de las cantidades que Archicad escribe en su propio conjunto, las compara con la geometría del elemento y pregunta cuando no coinciden, de modo que los problemas aparecen como preguntas a las que puede responder. Los planes están en la página de [precios](/pricing).
