---
title: Cantidades base de IFC explicadas - qué contienen los conjuntos Qto y cuándo fiarse
description: Qué contienen los conjuntos de cantidades base Qto para muros, forjados, vigas, pilares, puertas, ventanas, revestimientos y espacios, y cuándo fiarse de ellos.
date: 2026-12-15
key: ifc-base-quantities-explained
tags: [ifc, quantities, base-quantities, qto]
---

Abra las propiedades de un muro en un visor IFC y es posible que encuentre un grupo llamado `Qto_WallBaseQuantities` con una longitud, una altura, algunas áreas y un volumen. Es tentador copiar esos números directamente a un presupuesto de mediciones. A veces es exactamente lo correcto. Otras veces el conjunto falta, está a medio rellenar o se equivoca en un factor de mil.

Este artículo explica qué son las cantidades base, qué contienen los conjuntos de las clases que más usa una medición y cómo decidir cuándo fiarse de ellas y cuándo medir la geometría.

## Qué son las cantidades base

IFC separa dos tipos de datos de un elemento:

- Los **conjuntos de propiedades** (`IfcPropertySet`) describen qué es un elemento: `IsExternal`, `LoadBearing`, resistencia al fuego, un fabricante.
- Los **conjuntos de cantidades** (`IfcElementQuantity`) describen cuánto hay: longitudes, áreas, volúmenes, recuentos, pesos.

Ambos se asocian a un elemento mediante `IfcRelDefinesByProperties`. Cada valor de un conjunto de cantidades es una cantidad tipada: `IfcQuantityLength`, `IfcQuantityArea`, `IfcQuantityVolume`, `IfcQuantityCount`, `IfcQuantityWeight` o `IfcQuantityTime`. Los valores usan las unidades del proyecto, salvo que una cantidad indique las suyas.

Las **cantidades base** son los conjuntos de cantidades estándar que buildingSMART define para cada clase. En IFC4 se llaman `Qto_<Class>BaseQuantities`, por ejemplo `Qto_WallBaseQuantities` o `Qto_SpaceBaseQuantities`. En archivos IFC2x3 la convención habitual es un conjunto llamado simplemente `BaseQuantities`, con la misma idea y nombres de cantidad similares.

Dos propiedades de las cantidades base importan más que cualquier valor concreto:

1. **Las calcula el exportador.** La herramienta de autoría las escribe en el momento de exportar, a partir de su propio modelo. El archivo IFC no calcula nada; un visor solo muestra lo que se escribió.
2. **Son neutras respecto al método.** La documentación de IFC las define con independencia de cualquier método de medición. Un `NetSideArea` no es "el área del muro según sus reglas"; es una medida en bruto que sus reglas pueden usar o no.

Las herramientas de autoría también pueden escribir sus propios conjuntos de cantidades junto a los estándar o en su lugar, como los grupos de parámetros de Revit exportados como conjuntos de propiedades, o el conjunto de cantidades propio de Archicad con nombres en el idioma de la instalación. Pueden ser útiles, pero cada herramienta los define a su manera.

## Qué contienen los conjuntos habituales

Las cantidades siguientes son las definidas en los conjuntos de IFC4. Los exportadores escriben algunas, todas o ninguna.

| Clase | Conjunto de cantidades | Cantidades típicas | Qué vigilar |
|---|---|---|---|
| `IfcWall` | `Qto_WallBaseQuantities` | Length, Width, Height, GrossSideArea, NetSideArea, GrossFootprintArea, NetFootprintArea, GrossVolume, NetVolume | Las áreas laterales están en el plano medio, no en una cara; las uniones deciden la longitud |
| `IfcSlab` | `Qto_SlabBaseQuantities` | Width (normalmente el espesor), Perimeter, GrossArea, NetArea, GrossVolume, NetVolume | Qué superficie es el área; si el perímetro incluye los bordes de los huecos |
| `IfcBeam` | `Qto_BeamBaseQuantities` | Length, CrossSectionArea, OuterSurfaceArea, GrossSurfaceArea, NetSurfaceArea, GrossVolume, NetVolume, pesos | Longitud de corte frente a longitud analítica; el peso necesita una densidad |
| `IfcColumn` | `Qto_ColumnBaseQuantities` | Igual que las vigas | Altura del cuerpo frente a la distancia entre niveles |
| `IfcDoor` | `Qto_DoorBaseQuantities` | Width, Height, Perimeter, Area | Tamaño nominal frente al hueco que rellena |
| `IfcWindow` | `Qto_WindowBaseQuantities` | Width, Height, Perimeter, Area | Igual que las puertas |
| `IfcCovering` | `Qto_CoveringBaseQuantities` | Width (espesor), GrossArea, NetArea | Muchos acabados no se modelan como revestimientos |
| `IfcSpace` | `Qto_SpaceBaseQuantities` | Height, GrossFloorArea, NetFloorArea, GrossWallArea, NetWallArea, GrossCeilingArea, NetCeilingArea, GrossPerimeter, NetPerimeter, GrossVolume, NetVolume | A qué límite se mide el local |

### Muros

Las cantidades de muros son las mejor soportadas y las más discutidas. Las áreas laterales se definen en el plano medio del muro, así que el área de ninguna de las caras figura en el conjunto. En las esquinas, la unión de la herramienta de autoría decide qué muro es dueño del solape, y eso modifica tanto la longitud como el volumen. Los huecos marcan la diferencia entre bruto y neto, y los exportadores no coinciden en qué huecos cuentan. Los detalles y un ejemplo práctico están en [gross vs net wall area from IFC](/blog/gross-vs-net-wall-area-ifc).

### Forjados

El área del forjado debería ser un área en planta del forjado. En la práctica es uno de los valores que más conviene comprobar: en una exportación IFC4 de Revit que probamos, el `NetArea` de cada forjado era toda su superficie (cara superior, inferior y cantos), más del doble del área en planta. El perímetro es útil para los encofrados de borde, pero no siempre está claro si incluye los bordes de los huecos. Los forjados inclinados o alabeados hacen ambiguo el "área": superficie real o proyección en planta.

### Vigas y pilares

Las longitudes son la cantidad principal para el acero y la madera, y los volúmenes para el hormigón. Las herramientas de autoría suelen manejar dos longitudes para una viga: la longitud física (de corte) del cuerpo y la longitud analítica entre nudos. Los exportadores no ponen todos la misma en `Length`, así que compruebe cuál ha llegado. Los pesos aparecen solo cuando el exportador conoce la densidad del material, y la masa nominal por metro de un perfil de acero no es lo mismo que el volumen por la densidad. Los pilares divididos por nivel se convierten en un elemento por planta, cada uno con su propia longitud.

### Puertas y ventanas

El ancho y el alto suelen ser el tamaño nominal de la puerta o la ventana. Eso es correcto para contar y describir unidades, pero no siempre es el tamaño del hueco estructural, que es el que se deduce de un muro. Para las deducciones, use las dimensiones propias del elemento de hueco cuando estén disponibles (`Qto_OpeningElementBaseQuantities` en IFC4).

### Revestimientos

`IfcCovering` está pensado para acabados: pavimentos, falsos techos, revestimientos de fachada, trasdosados. Muchos modelos no lo usan. Los acabados de suelo suelen modelarse como forjados delgados, los de paramentos como muros delgados, y los falsos techos pueden ser los únicos revestimientos del archivo. Las cantidades de revestimiento son entonces solo una parte de los acabados, y el resto debe buscarse por material o tipo.

### Espacios

Las cantidades de espacio impulsan los acabados de suelo, techo y paramentos por local. El problema es el límite: un local medido hasta la cara interior de los muros, hasta su eje o hasta el núcleo da áreas distintas. En Revit, por ejemplo, el área del local sigue un ajuste del proyecto (en el acabado, en el eje, en el núcleo, etc.), de modo que el área de espacio informada puede no coincidir con el sólido del propio espacio. La altura del espacio determina las áreas de muro y de techo, y un espacio sin una altura adecuada no tiene un volumen útil.

## Aportadas por el exportador frente a calculadas desde la geometría

Todo elemento con cuerpo también puede medirse a partir de su geometría: el volumen del sólido, sus caras, su caja envolvente. Las dos fuentes a menudo discrepan, por motivos comprensibles.

| Causa | Efecto |
|---|---|
| Uniones | La herramienta de autoría sabe qué elemento es dueño de una unión; los sólidos superpuestos en el archivo pueden contar dos veces el mismo volumen |
| Huecos y rehundidos | Los valores netos informados pueden tener en cuenta o no los rehundidos y los cortes de borde; la geometría muestra lo que se cortó, sin decir por qué |
| Capas | Los valores informados describen el elemento completo; las cantidades por capa hay que calcularlas |
| Calidad de la geometría | Las mallas abiertas o autointersecantes dan volúmenes poco fiables; la geometría medida según los ejes del mundo interpreta mal los elementos girados |
| Unidades | Un valor escrito en la unidad equivocada puede ser mil o un millón de veces mayor; hemos visto un archivo que indicaba el volumen de cada forjado mil veces mayor |
| Definiciones | Cada exportador interpreta las definiciones de IFC, a veces de forma distinta a la del siguiente |
| Agregados | Una cubierta formada por forjados, o una escalera formada por tramos, puede llevar las cantidades en el elemento padre, en las partes o en ambos |

Ninguna de las dos fuentes gana en todos los casos. Los volúmenes informados suelen ser más fiables en las uniones porque la herramienta de autoría las resolvió. La geometría es más fiable cuando el valor informado falta, es inverosímil o está definido de forma distinta a lo que necesita, por ejemplo un área de cara en lugar de un área del plano medio.

## Cuándo fiarse

Un enfoque práctico, elemento por elemento:

1. **Use el valor informado cuando existe y coincide con la geometría** dentro de una tolerancia que usted fije. La coincidencia es la mejor evidencia que va a obtener.
2. **Prefiera la geometría cuando el valor informado falta o es imposible**: un área neta mayor que la bruta, una relación con la geometría cercana a 1000, una puerta más ancha que el muro.
3. **Deténgase y decida cuando discrepan más allá de la tolerancia.** Mire el elemento. ¿Es una unión, un rehundido, una coronación inclinada, un error del exportador? Tome la decisión una vez por tipo de elemento, no una vez por elemento, y regístrela.
4. **Nunca mezcle en silencio.** Use lo que use, anote la fuente junto a la cantidad para que quien la revise pueda seguir el número hasta su origen.

Comprobaciones rápidas que detectan la mayoría de los problemas:

- `NetVolume` / `Width` frente a `NetSideArea` en muros rectos.
- `Length` x `Height` frente a `GrossSideArea`.
- `NetArea` del forjado frente al contorno en planta del forjado.
- Totales por planta frente a una tabla de planificación exportada de la herramienta de autoría.
- Unos cuantos elementos de cada clase abiertos en un visor antes de medir todo el modelo.

Para el lado de la exportación, consulte [exportación IFC desde Revit para mediciones](/blog/revit-ifc-export-for-quantities) y [traductor IFC de Archicad para mediciones](/blog/archicad-ifc-translator-for-quantities).

## Adónde lleva esto

boqlet sigue este enfoque: lee primero los conjuntos `Qto_`, luego el genérico `BaseQuantities` y los conjuntos propios de cada herramienta, mide la geometría de cada elemento y hace una pregunta cuando ambas fuentes discrepan más allá de un umbral que fija su estudio. Cada número adoptado registra si procede del archivo, de la geometría o de la decisión de una persona. Hay más artículos en el [blog](/blog).
