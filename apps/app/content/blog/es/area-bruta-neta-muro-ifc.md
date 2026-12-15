---
title: Área bruta y neta de muro en IFC - cómo cambian los huecos el resultado
description: Qué significan GrossSideArea y NetSideArea, cómo vincula IFC los huecos a los muros, por qué difieren los exportadores y un ejemplo de criterios de deducción.
date: 2026-12-15
key: gross-vs-net-wall-area-ifc
tags: [ifc, quantities, walls, openings]
---

Pida a tres personas el área del mismo muro y puede obtener tres respuestas, todas defendibles. Una midió el área bruta e ignoró las ventanas. Otra dedujo todos los huecos. Una tercera dedujo solo los grandes. Si además una cara es más larga que la otra, la dispersión aumenta.

Un archivo IFC no resuelve esto por usted. Contiene la geometría, los huecos y, si el exportador los escribió, algunas áreas precalculadas. Cuál de esos números corresponde a su presupuesto de mediciones depende de las reglas de medición de su estudio o de su cliente. Este artículo explica qué le da realmente IFC, de dónde vienen las diferencias y cómo comprobar usted mismo el área de un muro.

## Qué dan las cantidades base de IFC

Cuando se exportan las cantidades base, un muro IFC4 lleva un `IfcElementQuantity` llamado `Qto_WallBaseQuantities`. En archivos IFC2x3 los mismos valores suelen estar en un conjunto llamado simplemente `BaseQuantities`. Las cantidades definidas para muros son:

| Cantidad | Significado (parafraseado de las definiciones de IFC) |
|---|---|
| `Length` | Longitud nominal del muro a lo largo de su trazado |
| `Width` | Espesor nominal |
| `Height` | Altura nominal |
| `GrossFootprintArea` | Área en planta, sin tener en cuenta huecos ni otras modificaciones |
| `NetFootprintArea` | Área en planta, teniendo en cuenta las modificaciones |
| `GrossSideArea` | Área en alzado del plano medio del muro, sin tener en cuenta los huecos |
| `NetSideArea` | Área en alzado del plano medio, descontando huecos y otras modificaciones |
| `GrossVolume` / `NetVolume` | Volumen sin y con huecos y modificaciones |
| `GrossWeight` / `NetWeight` | Peso, cuando el exportador conoce la densidad |

Hay dos puntos fáciles de pasar por alto. Primero, las áreas laterales se definen sobre el **plano medio** del muro, no sobre ninguna de sus caras. Segundo, la documentación de IFC trata las cantidades base como neutras respecto al método de medición: son materia prima para una medición, no la respuesta a un conjunto concreto de reglas de medición.

Para los demás conjuntos de cantidades y hasta qué punto fiarse de ellos, consulte [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## Cómo se vinculan los huecos a los muros

La diferencia entre bruto y neto son los huecos, y IFC los modela de forma explícita:

- Un **`IfcOpeningElement`** es un vacío: una forma sólida que se resta de su elemento anfitrión.
- **`IfcRelVoidsElement`** conecta el muro anfitrión (o forjado) con el hueco que lo corta. Desde el muro se llega a sus huecos mediante las relaciones `HasOpenings` del muro.
- **`IfcRelFillsElement`** conecta un hueco con la puerta o ventana que lo rellena. Desde el hueco se llega a su relleno mediante `HasFillings`.

Así, una ventana en un muro son tres objetos: el muro, un hueco que lo vacía y la ventana que rellena el hueco. Un hueco sin relleno es un agujero vacío, como el paso de un conducto o una abertura de paso. En IFC4 un hueco también puede marcarse como **rehundido** (tipo predefinido `RECESS`), un nicho que no atraviesa el muro; las exportaciones IFC2x3 a veces lo marcan con un tipo de objeto.

Esta estructura es la que hace posible la deducción basada en reglas. Una medición puede enumerar todos los huecos de un muro, mirar su tamaño y su relleno, y decidir hueco por hueco si se deduce.

## Por qué difieren los exportadores

El mismo muro puede llegar con valores de `NetSideArea` distintos desde herramientas diferentes, o desde la misma herramienta con ajustes distintos. Las razones habituales:

- **Qué plano.** La definición de IFC dice plano medio, pero en una esquina la cara exterior es más larga que la interior. Un exportador que mide una cara, o la línea de referencia del muro, da un número distinto.
- **Uniones.** Donde se encuentran dos muros, solo uno puede ser dueño de la esquina. Que la longitud de un muro llegue al eje del muro que lo cruza, a su cara o lo atraviese depende de cómo resolvió la unión la herramienta de autoría.
- **Qué huecos cuentan.** Los huecos pasantes, los rehundidos, los huecos que cortan el borde de un muro y los vacíos creados por operaciones de geometría en lugar de objetos de hueco se tratan de forma distinta según la herramienta.
- **Altura.** Los muros unidos a una cubierta inclinada o que terminan bajo una viga no tienen una altura única, por lo que `Height` x `Length` ya no es igual al área bruta.
- **Geometría simplificada.** En las vistas que escriben formas terminadas y trianguladas, los huecos ya están recortados. Si el exportador no escribe además los objetos de hueco y sus relaciones, el área bruta ya no puede recuperarse del archivo.
- **Errores sin más.** Un valor ausente, un valor desactualizado o un error de unidades que hace que un área sea mil veces mayor. Son raros por elemento y suficientemente frecuentes por proyecto como para valer la pena comprobarlos.

Nada de esto hace inútiles los números exportados. Significa que son evidencia que hay que comparar con la geometría, no hechos que copiar a un presupuesto.

## Los criterios que aplican los estudios

Las reglas de medición difieren según el país, el cliente y el estudio, y no están en el archivo IFC. Respecto a los huecos en muros, los criterios que aparecen una y otra vez son:

- **Deducir todos los huecos**, para que la cantidad coincida con el material realmente ejecutado.
- **No deducir nada**, en las partidas en las que el trabajo alrededor de un hueco cuesta tanto como el área que se ahorra.
- **Deducir solo los huecos por encima de un umbral de tamaño**, en su totalidad. Los huecos pequeños se ignoran porque formarlos cuesta aproximadamente lo mismo que el material que ahorran.
- **Deducir solo la parte de cada hueco que supera un umbral**, una variante de la anterior.
- **Deducir todos los huecos si juntos superan un umbral** en ese muro.
- **Medir cada cara por separado** para acabados como enlucido, revoco y pintura, y el eje o la media de ambas caras para el propio muro.
- **Añadir jambas** (los laterales del hueco) a los acabados, con la profundidad del muro o una parte de ella.

Los umbrales del ejemplo siguiente son ilustrativos. Utilice lo que digan sus propias reglas o las de su cliente, y anote la regla junto a la cantidad.

## Un ejemplo práctico

Tomemos un muro exterior:

- Longitud en el eje 8,00 m, altura 3,00 m, espesor 0,25 m.
- En ambos extremos se encuentra con un muro perpendicular, girando hacia el mismo lado, por lo que la cara exterior mide 8,25 m y la interior 7,75 m.
- Huecos: una puerta de 1,00 x 2,10 m (2,10 m²), dos ventanas de 1,20 x 1,50 m (1,80 m² cada una), un hueco de conducto sin relleno de 0,30 x 0,30 m (0,09 m²). Total 5,79 m².

El área lateral bruta en el plano medio es 8,00 x 3,00 = **24,00 m²**. Las caras miden 24,75 m² la exterior y 23,25 m² la interior; su media vuelve a ser 24,00 m².

Apliquemos ahora distintas reglas de huecos al área del plano medio:

| Regla (ilustrativa) | Deducido | Área del muro |
|---|---|---|
| No deducir nada | 0,00 m² | 24,00 m² |
| Deducir todos los huecos | 5,79 m² | 18,21 m² |
| Deducir los huecos de más de 0,5 m², en su totalidad | 5,70 m² | 18,30 m² |
| Deducir solo la parte de cada hueco por encima de 0,5 m² | 4,20 m² | 19,80 m² |
| Deducir los huecos de más de 2,0 m², en su totalidad | 2,10 m² | 21,90 m² |

La fila de la parte por encima del umbral funciona así: la puerta aporta 2,10 − 0,50 = 1,60 m², cada ventana 1,80 − 0,50 = 1,30 m², y el conducto nada, así que 1,60 + 2,60 = 4,20 m².

Los acabados del mismo muro, medidos por cara con todos los huecos deducidos:

| Cara | Bruto | Huecos | Neto |
|---|---|---|---|
| Cara exterior (revoco) | 24,75 m² | 5,79 m² | 18,96 m² |
| Cara interior (enlucido) | 23,25 m² | 5,79 m² | 17,46 m² |

Y el volumen: 24,00 x 0,25 = 6,00 m³ bruto, 18,21 x 0,25 ≈ 4,55 m³ neto, sin considerar aún a quién pertenecen las esquinas.

A partir de un solo muro, el "área" va de 17,46 a 24,75 m² según la cara y la regla. El `NetSideArea` de un exportador será uno de estos números, o algo cercano a uno. Su presupuesto de mediciones necesita el que corresponda a sus reglas.

## Cómo comprobar el área de un muro en el modelo

Cuando un número parece erróneo, compruébelo contra el modelo en lugar de fiarse de uno u otro lado:

1. **Lea el conjunto de cantidades.** La mayoría de los visores IFC muestran los conjuntos de propiedades y cantidades de un elemento seleccionado. Anote `Length`, `Height`, `Width`, `GrossSideArea`, `NetSideArea` y `NetVolume`.
2. **Compare el bruto con la longitud y la altura.** Para un muro rectangular, `Length` x `Height` debería ser cercano a `GrossSideArea`. Una diferencia grande apunta a una coronación inclinada, una unión o un plano distinto.
3. **Enumere los huecos.** Siga los huecos del muro y sus rellenos. Sume los tamaños de los huecos. Tenga en cuenta que el ancho y el alto de una puerta suelen ser su tamaño nominal, no el del hueco que rellena, así que use las dimensiones del hueco siempre que pueda.
4. **Compare el neto con el bruto.** `GrossSideArea` menos los huecos debería coincidir con `NetSideArea`. Si no es así, busque rehundidos, vacíos sin objetos de hueco o huecos que cortan el borde del muro.
5. **Contraste con el volumen.** `NetVolume` / `Width` debería ser cercano a `NetSideArea` en un muro recto de espesor constante.

Para muchos muros a la vez, un breve script hace lo mismo. Con la biblioteca de código abierto IfcOpenShell para Python:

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

Ordene el resultado por la diferencia entre bruto y neto y mire primero los extremos.

## Adónde lleva esto

boqlet mide el área de un muro recto a partir de sus dos caras con los huecos recortados, la contrasta con el volumen y el espesor, y mantiene cada hueco vinculado a su muro, de modo que la regla de deducción es un ajuste que elige su estudio y no lo que decidió el exportador. Cada partida del presupuesto de mediciones muestra su fórmula, los valores utilizados y los muros que hay detrás. Si es el tipo de medición que busca, consulte los [planes](/pricing).
