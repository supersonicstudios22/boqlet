---
title: Cómo exportar Revit a IFC para que las mediciones sobrevivan
description: Los ajustes de exportación IFC de Revit que deciden qué puede medir una extracción de cantidades, de la versión del exportador a las cantidades base y los locales.
date: 2026-12-15
key: revit-ifc-export-for-quantities
tags: [ifc, revit, export, quantities]
---

Un modelo de Revit puede contener todo lo que necesita una extracción de cantidades y, aun así, generar un archivo IFC que se mide mal. Los muros llegan sin áreas, el mobiliario se convierte en proxies anónimos, un pilar estructural aparece dos veces y faltan los locales porque nadie les dio altura. Casi todo esto se decide en la configuración de exportación, no en el modelo.

A continuación se explican los ajustes que importan para las mediciones, en el orden en que se encuentran, y al final una lista de comprobación. Los nombres de las opciones cambian entre versiones de Revit y del exportador, así que, cuando una etiqueta varía, describimos qué buscar en lugar de citarla literalmente.

## Exportador integrado o de código abierto

Revit incluye un exportador IFC. Autodesk también publica el exportador como proyecto de código abierto; instalar una versión más reciente sustituye el cuadro de diálogo de exportación. Esas versiones salen entre una versión de Revit y otra, de modo que las correcciones de clases, conjuntos de propiedades y cantidades pueden llegarle antes.

Para las mediciones importa menos cuál elija que el hecho de que todo el proyecto use la **misma versión del exportador** y la **misma configuración guardada**:

- Dos versiones del exportador pueden producir clases, conjuntos de propiedades y números distintos para el mismo muro.
- Guarde su configuración como un ajuste con nombre y consérvela en la plantilla del proyecto.
- Indique al destinatario qué versiones de Revit y del exportador utilizó. La cabecera del IFC también registra la aplicación que escribió el archivo.

## Versión de IFC y vista de definición del modelo

La versión de IFC (esquema) y la vista de definición del modelo (MVD) deciden juntas qué geometría y qué datos puede contener el archivo. Las opciones habituales en las versiones recientes de Revit:

| Opción | Geometría | Uso típico | Qué vigilar para las mediciones |
|---|---|---|---|
| IFC2x3 Coordination View 2.0 | Extrusiones, sólidos, huecos como objetos de vaciado independientes | Coordinación, sigue siendo la más compatible | Las cantidades base suelen estar en un conjunto llamado `BaseQuantities` en lugar de un nombre `Qto_` |
| IFC4 Reference View | Sobre todo mallas trianguladas y extrusiones simples; huecos ya recortados | Visualización, detección de colisiones, referencia | La geometría es una forma terminada, no paramétrica; compruebe que las capas de material sigan llegando |
| IFC4 Design Transfer View | Geometría paramétrica más rica | Entregar un modelo para seguir editándolo | No todas las herramientas receptoras lo leen bien; pruébelo antes de depender de él |

No hay una respuesta universalmente correcta. Muchos estudios siguen usando IFC2x3 Coordination View 2.0 para las mediciones porque todas las herramientas lo leen. IFC4 Reference View sirve para una extracción de cantidades siempre que lleguen las cantidades base, los conjuntos de propiedades y las relaciones de huecos, algo que se confirma abriendo el resultado. Elija una por proyecto y manténgala, para que la versión 2 del modelo sea comparable con la versión 1.

## Exportar cantidades base

Este es el ajuste más importante. En la configuración de exportación, en la pestaña que controla los conjuntos de propiedades, hay una opción para **exportar cantidades base**. Con ella activada, el exportador escribe un `IfcElementQuantity` por cada elemento que puede medir:

- En IFC4 son los conjuntos estándar como `Qto_WallBaseQuantities`, `Qto_SlabBaseQuantities` y `Qto_SpaceBaseQuantities`.
- En archivos IFC2x3 la convención habitual es un conjunto llamado simplemente `BaseQuantities`.

El exportador calcula estos valores por sí mismo, en el momento de exportar. No son los valores de las tablas de planificación de Revit, y no todas las clases reciben un conjunto completo; según la versión y la MVD, la opción también puede comportarse de otra manera. Para saber qué debe contener cada conjunto y hasta qué punto fiarse, consulte [IFC base quantities explained](/blog/ifc-base-quantities-explained).

Sin cantidades base, una herramienta de medición debe medir solo a partir de la geometría. Eso funciona con sólidos limpios, pero se pierde información que la herramienta de autoría conocía, como la forma en que se resolvieron las uniones de muros.

## Conjuntos de propiedades que conviene exportar

Las cantidades dicen cuánto hay; las propiedades dicen qué es. En la misma pestaña hay opciones para exportar:

- **Conjuntos de propiedades comunes de IFC** (`Pset_WallCommon`, `Pset_SlabCommon`, etc.). Contienen `IsExternal` y `LoadBearing`, de los que dependen a menudo las reglas de medición. Manténgalos activados y rellene los parámetros de Revit correspondientes.
- **Conjuntos de propiedades de Revit**. Copian los parámetros de Revit en conjuntos con el nombre de los grupos de parámetros (por ejemplo `PSet_Revit_Dimensions`): una segunda fuente de longitudes, áreas y volúmenes, además de información de fases, a costa de un archivo más grande.
- **Conjuntos de propiedades definidos por el usuario** y **asignación de parámetros**: la forma limpia de entregar sus propios parámetros compartidos, como un código de paquete de trabajo, en conjuntos de propiedades con nombre.
- **Tablas de planificación como conjuntos de propiedades**: cómodo, pero los nombres de los conjuntos siguen los de sus tablas y cambian cuando se renombra una tabla.

La información de materiales importa tanto como cualquier cantidad. Los tipos de muro, suelo y cubierta con estructuras compuestas correctas se exportan como conjuntos de capas de material, con una capa por material y su espesor. Un muro modelado como una sola capa genérica llamada "Default" no puede dividirse después en fábrica de ladrillo, aislamiento y revoco.

## Fases, visibilidad y qué acaba en el archivo

Varios ajustes deciden qué elementos se exportan:

- **Fase a exportar.** Elija la fase que está valorando. En obras de reforma, confirme que los elementos existentes y demolidos llevan sus parámetros de fase, para que la medición pueda tratarlos por separado.
- **Exportar solo los elementos visibles en la vista.** Con esta opción, los filtros de la vista y las categorías ocultas limitan la exportación: útil para dejar fuera el entorno, peligroso cuando alguien dejó una categoría oculta.
- **Opciones de diseño.** Compruebe qué opción acaba en el archivo. Valorar dos opciones de cubierta en una misma medición cuenta ambas.
- **Modelos vinculados.** Las versiones recientes pueden exportar los vínculos como archivos separados o incluirlos. Decídalo de forma deliberada; vea más abajo el problema de los duplicados.

Es un buen hábito tener una vista 3D dedicada a la exportación IFC, en lugar de usar la vista que estuviera abierta.

## Dividir muros y pilares por nivel

Las versiones recientes del exportador ofrecen una opción para dividir muros y pilares (y en algunas versiones conductos) por nivel. Con la opción desactivada, un muro que atraviesa tres plantas es un único elemento asignado a una planta. Con ella activada, se convierte en tres elementos, uno por nivel.

Para las mediciones, dividir suele ser lo deseable: los presupuestos de mediciones suelen valorarse planta por planta. Dos precauciones:

- Los elementos divididos reciben sus propios GlobalId. Si cambia la opción entre versiones del modelo, todos los muros afectados parecen eliminados y creados de nuevo, lo que arruina cualquier comparación entre versiones.
- La división sigue los niveles que el exportador trata como plantas del edificio (en Revit, los niveles marcados como plantas del edificio). Un nivel de referencia que no sea una planta no divide nada, así que revise primero la configuración de niveles.

## Locales y espacios

Los locales (rooms) se exportan como `IfcSpace`, de donde salen los acabados de suelo, falsos techos, rodapiés y acabados de paramentos por local. Para que lleguen en buen estado:

- Los locales necesitan una altura real (límite superior y desfase), o el cuerpo del espacio sale plano o falta.
- Al exportar desde una vista 3D, busque la opción para incluir los locales en las exportaciones de vistas 3D; sin ella, los locales pueden quedar fuera.
- El ajuste de límites de espacio (ninguno, nivel 1, nivel 2) controla si el archivo registra qué cara de muro delimita qué local. Los límites de segundo nivel son los más detallados y los más costosos de exportar en modelos grandes.
- El área de un local en Revit sigue el ajuste de cálculo de áreas y volúmenes del proyecto (en el acabado del muro, en el eje del muro, en el núcleo del muro, etc.). Por eso el área que escribe el exportador para un espacio puede diferir del área del sólido del local. Sepa cuál utiliza su presupuesto de mediciones.

## Clases IFC y clasificación

Cada elemento necesita la clase IFC correcta: un muro debe ser `IfcWall`, un falso techo `IfcCovering`, una cubierta `IfcRoof` o `IfcSlab`. Revit lo decide a partir de la categoría y de las sustituciones:

- La tabla de **asignación de categorías** asigna cada categoría de Revit a una clase IFC. En las versiones recientes se accede desde las opciones de exportación IFC. Las categorías marcadas como "no exportar" desaparecen sin aviso.
- Un parámetro llamado `IfcExportAs` en una familia o tipo sustituye la clase, con `IfcExportType` para el tipo predefinido. Así es como una familia de modelo genérico se convierte en un `IfcFooting` en lugar de un proxy.
- Los códigos de clasificación pueden exportarse como `IfcClassificationReference`. El exportador ofrece ajustes de clasificación en la pestaña de conjuntos de propiedades, y las versiones recientes leen un parámetro de código que se rellena por tipo. Una referencia de clasificación es útil para agrupar, pero nunca debería ser lo único que le dice a la medición qué es un elemento.

## Fallos habituales

### Cantidades que faltan

La opción de cantidades base estaba desactivada, el exportador no escribe un conjunto para esa clase, o el elemento no tiene una geometría sólida que el exportador pueda medir (una familia solo 2D, una familia solo de vaciado). Vuelva a exportar con la opción activada y compruebe en un visor algunos elementos de cada clase antes de enviar el archivo.

### Todo es un proxy

Los modelos genéricos, las familias in situ y las categorías ausentes de la asignación se exportan como `IfcBuildingElementProxy`. Un proxy tiene geometría pero no significado: la medición puede contarlo o medirlo, pero no puede saber si es una zapata o un mueble de cocina. Asigne la categoría o defina `IfcExportAs` en el tipo.

### Elementos contados dos veces entre modelos

El arquitecto modela pilares y forjados estructurales como marcadores de posición; el ingeniero de estructuras modela los reales. Ambos se exportan, y cada pilar existe ahora dos veces, con GlobalId distintos, de modo que nada indica que sean el mismo objeto. Acuerde qué disciplina es responsable de qué elementos, y deje fuera los marcadores o asegúrese de que la medición sepa qué modelo prevalece. Si una exportación incluye un modelo vinculado que también se entrega por separado, los mismos objetos llegan dos veces con los mismos GlobalId.

### Huecos que no están donde se esperan

Las puertas y ventanas normalmente crean un hueco en su muro anfitrión. Las familias alojadas en muro sin corte, los vaciados in situ y los huecos dibujados como sólidos independientes no siempre producen un `IfcOpeningElement`. Entonces las áreas netas no coinciden con lo que se ve. Vea [gross vs net wall area from IFC](/blog/gross-vs-net-wall-area-ifc).

## Lista de comprobación

1. Misma versión de Revit y del exportador para todo el equipo; configuración de exportación guardada y con nombre.
2. Versión de IFC y MVD elegidas por proyecto y mantenidas en todas las versiones del modelo.
3. Exportar cantidades base: activado.
4. Conjuntos de propiedades comunes de IFC: activados; `IsExternal` y `LoadBearing` rellenados en los tipos.
5. Estructuras compuestas para muros, suelos y cubiertas con materiales reales.
6. Fase a exportar establecida en la fase de proyecto que se valora.
7. Una vista de exportación dedicada; filtros de visibilidad y categorías ocultas revisados.
8. Dividir muros y pilares por nivel: decidido una vez, nunca cambiado a mitad de proyecto.
9. Locales con alturas reales; locales incluidos en la exportación; límites de espacio configurados según se necesite.
10. Asignación de categorías revisada; ninguna categoría importante exportada como proxy o sin exportar.
11. Responsabilidad sobre los elementos duplicados acordada entre disciplinas; modelos vinculados exportados una sola vez.
12. Comprobación por muestreo: abra el archivo, seleccione un muro, un forjado, una puerta y un local; confirme que los conjuntos de cantidades y propiedades están presentes.

## Adónde lleva esto

Una exportación limpia es la mitad del trabajo; la otra mitad es leerla con criterio. boqlet lee primero los conjuntos `Qto_`, luego el genérico `BaseQuantities` y los conjuntos propios de Revit, compara cada valor con la geometría del elemento y le pregunta cuando no coinciden, de modo que una exportación incorrecta aflora como una pregunta y no como un error silencioso. Encontrará más sobre la lectura de IFC para mediciones en el [blog](/blog).
