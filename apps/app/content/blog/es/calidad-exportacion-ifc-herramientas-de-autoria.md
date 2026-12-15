---
title: Analizamos cientos de archivos IFC públicos de decenas de herramientas. Esto es lo que rompe las cantidades.
description: Qué nos enseñaron 309 archivos IFC públicos de 28 aplicaciones sobre exportaciones que rompen las cantidades, de archivos inválidos a nombres desconocidos.
date: 2026-12-15
key: ifc-export-quality-across-authoring-tools
tags: [ifc, export, data-quality, quantities]
---

Todas las herramientas de medición afirman leer "cualquier IFC". La pregunta honesta es qué ocurre después de abrir el archivo. Para averiguarlo, catalogamos los archivos IFC públicos que encontramos en varios repositorios abiertos, leímos la cabecera de cada uno y ejecutamos nuestro motor de cantidades sobre todos los que pudimos. Este artículo resume ese catálogo: qué revisamos, qué significa "probado" y los problemas que se repitieron una y otra vez.

Todas las cifras que siguen proceden del catálogo de nuestro corpus tal como estaba en su última actualización (12 de octubre de 2026). Son recuentos de archivos, no juicios sobre ninguna herramienta ni ningún proyecto.

## Qué revisamos

El catálogo recoge archivos de cinco repositorios públicos: los conjuntos de datos de certificación de buildingSMART, los ejemplos de la especificación IFC 4.x de buildingSMART, el OpenIFC Model Repository, los modelos reunidos por el proyecto europeo DURAARK y un conjunto de datos archivado de un proyecto real de viviendas. También incluye enlaces de un índice público cuyas descargas ya no funcionan.

| Paso | Archivos |
|---|---:|
| Entradas en el catálogo | 449 |
| Enlace de descarga caído | 17 |
| No legibles (errores de sintaxis STEP) | 5 |
| Esquema anterior a IFC2x3 | 47 |
| Etiquetados solo por la cabecera, sin ejecutar | 71 |
| **Procesados por el motor** | **309** |

De los 71 archivos que solo etiquetamos, 40 repetían una herramienta, versión, esquema y disciplina que ya habíamos procesado, 7 eran instantáneas 4D de un modelo ya procesado y el resto era demasiado grande para esa pasada. En total, 30 archivos de más de 60 MB, el mayor de 288 MB, no se procesaron. El mayor archivo que sí procesamos pesaba 60 MB; el máximo de elementos en un solo archivo fue 11 451.

### Qué significa "probado" aquí

Esto es importante, así que lo decimos claramente. Un archivo cuenta como **probado** cuando el motor lo leyó, generó a partir de él un presupuesto de mediciones con reglas de ejemplo y ambos resultados eran correctos respecto a nuestros contratos de datos. Probado significa *el motor funciona con él y el resultado está bien formado*. **No** significa que las cantidades se hayan verificado. Las cantidades solo se han contrastado con una medición independiente en unos pocos archivos de referencia, como un dúplex de muestra público y las muestras de buildingSMART, no en este corpus.

Los 309 archivos probados se reparten en dos estados:

- **Completo** (142 archivos): no quedó ninguna pregunta que bloquee las mediciones.
- **Requiere datos** (167 archivos): el motor funcionó, pero quedaba al menos una pregunta bloqueante, normalmente un nombre de material que el diccionario no conocía.

No hubo errores del motor ni tiempos de espera agotados en esa pasada.

## Herramientas, esquemas y antigüedad

Los 309 archivos probados llevan 30 etiquetas de herramienta distintas en sus cabeceras: 28 aplicaciones con nombre, más archivos cuya cabecera no nombra ninguna herramienta reconocible (20 archivos) y los ejemplos de la especificación escritos a mano (46 archivos). Abarcan desde herramientas de diseño como Archicad, Revit, Tekla Structures, Allplan y Vectorworks hasta herramientas de instalaciones, conversores y aplicaciones de prueba.

| Esquema | Archivos probados |
|---|---:|
| IFC2x3 | 222 |
| IFC4 | 31 |
| IFC4.3 | 56 |

La cifra de IFC4.3 resulta engañosa: 46 de esos 56 son ejemplos de la especificación escritos a mano, y los otros 10 son una misma escena de certificación exportada por una sola herramienta. No tenemos ningún archivo IFC4.3 de un proyecto real.

El corpus también es antiguo. De los 251 archivos probados con fecha de exportación legible, 190 se exportaron antes de 2017, 31 entre 2017 y 2024, y 30 son la escena de certificación de 2026. Los archivos IFC públicos suelen ser los que alguien compartió hace años. Tenga esto presente al leer las lecciones siguientes: las versiones nuevas de los exportadores corrigen algunos de estos problemas, y algunos tienen que ver con cómo se construyen los modelos, no con el exportador.

## Lección 1: algunos archivos no son IFC utilizable

Cinco archivos no se pudieron leer por errores de sintaxis STEP. En otras partes del catálogo encontramos un puntero de control de versiones guardado en lugar del modelo y archivos cuyo nombre indicaba una herramienta de autoría mientras la cabecera nombraba otra.

Qué hacer: no se fíe nunca del nombre del archivo. La cabecera (las primeras líneas del archivo) indica el esquema y, normalmente, la aplicación y la versión que lo escribió. boqlet comprueba los primeros bytes y la cabecera cuando llega un archivo, y un archivo que no es IFC, usa un esquema no admitido o no se puede leer falla con un motivo claro en lugar de producir unas mediciones vacías.

## Lección 2: los esquemas antiguos siguen en circulación

47 archivos usan esquemas anteriores a IFC2x3: 23 IFC 2.0, 8 IFC2x y 16 IFC2x2. Nuestro lector, como la biblioteca de código abierto en la que se basa, lee únicamente IFC2x3, IFC4 e IFC4.3.

Es poco probable que reciba IFC2x2 en un proyecto nuevo, pero los archivos históricos y las obras de rehabilitación los traen de vuelta. La solución está en quien envía: abrir el modelo de origen en una herramienta actual y exportarlo de nuevo.

## Lección 3: el motor funcionó, los nombres no

Este es el hallazgo individual más importante. 167 de los 309 archivos probados terminaron en "requiere datos", y **161 de ellos quedaron bloqueados por nombres de material que el diccionario no reconoció**. Los otros 6 quedaron bloqueados por valores que una regla necesitaba y el archivo no contenía. En los 167 archivos hubo 1209 preguntas bloqueantes, unas siete por archivo.

Si dejamos fuera los ejemplos de la especificación escritos a mano y la escena de certificación, y miramos solo los archivos de proyectos reales, 154 de 228 requirieron datos.

Los nombres se agrupaban en unas pocas categorías:

- **Nombres en el idioma local.** Los nombres de materiales en neerlandés, alemán y noruego constituían la mayor parte del resto, junto con nombres en otras escrituras.
- **Marcadores de posición.** Al menos 62 archivos tenían un marcador entre sus nombres bloqueantes: "Default", "Undefined/Undefined", `<Unnamed>`, "Name of the material used for the wall" o la palabra local para "vacío".
- **Códigos de oficina y nombres de producto.** Nombres de capa con la numeración de una empresa, el nombre de producto de un fabricante, un color o un material de render como "Matte".

Nada de esto es un error del archivo en sentido estricto. IFC normaliza la clase de un elemento, no las palabras de su nombre. Pero una medición no puede presupuestar "Default", y una herramienta que asigna en silencio un nombre desconocido a la suposición más cercana produce números que nadie puede defender. Tratamos un nombre desconocido como una pregunta, que se responde una vez y se recuerda, y añadimos diccionarios de varios idiomas además del inglés. En el motor actual, los nombres que el diccionario reconoce como marcadores de posición, como "Default", siguen generando una pregunta pero ya no bloquean las mediciones.

## Lección 4: elementos sin materiales ni geometría

La comprobación de entrada del motor se ejecuta sobre cada archivo antes de medir nada. En los archivos probados encontró lo siguiente:

| Comprobación | Archivos | Elementos |
|---|---:|---:|
| El elemento no tiene material | 65 | 11 156 |
| El elemento no tiene geometría de cuerpo | 77 | 8575 |

Un elemento sin material todavía puede contarse y a menudo medirse, pero cualquier regla que seleccione por material (hormigón, fábrica, madera) no puede ubicarlo. Un elemento sin geometría solo puede medirse a partir de las cantidades que escribió el exportador, y si no hay ninguna, la partida queda marcada.

Los elementos sin materiales suelen proceder de conexiones de acero, objetos genéricos y familias a las que nunca se asignó un material. Los elementos sin geometría suelen ser marcadores de posición, ensamblajes cuyas piezas están en el modelo de otra disciplina u objetos de anotación exportados como elementos de edificio.

## Lección 5: no confíe en un solo número

La comprobación también compara lo que declara la herramienta de autoría con lo que dice la geometría:

| Comprobación | Archivos | Elementos |
|---|---:|---:|
| El volumen declarado difiere de la geometría en más de un 1 % | 50 | 10 742 |
| La malla tenía un orden de caras incoherente (reparada antes de medir) | 66 | 188 |
| Malla no cerrada (volumen geométrico poco fiable) | 115 | 390 |

No toda diferencia es un error. Un volumen declarado suele tener en cuenta las uniones, mientras que la geometría en bruto cuenta el solape donde se encuentran dos muros, de modo que las diferencias pequeñas son normales. Pero el dúplex de referencia mostró cómo son las grandes: un muro medianero cuya malla tenía un orden de caras incoherente midió 433 m³ en bruto y 25,83 m³ una vez reparada. Otra muestra pública con la que probamos declara todos los volúmenes de losa mil veces mayores, un error de unidades en la exportación.

Por eso boqlet conserva ambos números. El valor declarado se usa cuando es plausible; la geometría se usa cuando el valor declarado claramente no es correcto; una diferencia superior al umbral de la empresa se convierte en una pregunta; y cada valor adoptado registra de dónde procede.

## Lección 6: proxies, datos aplanados y conjuntos de cantidades ausentes

El catálogo no los cuenta por archivo, pero aparecieron lo bastante a menudo como para mencionarlos:

- **Proxies.** Las infraestructuras exportadas a IFC2x3 o IFC4 llegan como proxies genéricos dentro de un "edificio", porque esos esquemas no tienen clases de carretera ni de ferrocarril. Solo IFC4.3 las incluye. Muchos modelos de edificios exportan además mobiliario, equipamiento y objetos del entorno como proxies.
- **Exportaciones aplanadas.** Una herramienta 4D exportó un modelo de diseño sin materiales, sin tipos y con todos los conjuntos de propiedades aplastados en uno solo. El motor ahora vuelve a separar ese conjunto en los conjuntos que nombra, pero ninguna medición puede recuperar un tipo que nunca se escribió.
- **Sin conjuntos de cantidades.** Algunos archivos, incluido el dúplex de referencia, no llevan ninguna cantidad base IFC, solo los valores de propiedad propios de la herramienta de autoría. El motor entonces mide a partir de la geometría y usa los valores de la herramienta como contraste. Para saber más sobre lo que contienen las cantidades base, consulte [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## Lo que este corpus no dice

- **Exactitud.** Ningún archivo del corpus viene con un presupuesto de mediciones profesional. Ejecutarse sin errores no es lo mismo que medir correctamente.
- **Versiones recientes de las herramientas.** Nada de las últimas versiones de las principales herramientas de diseño, nada de herramientas de código abierto nativas en IFC.
- **Modelos grandes.** Los archivos de más de 60 MB no se procesaron en esta pasada.
- **Federación a gran escala.** Arquitectura y estructura se combinaron solo en dos pares reales; no se ha federado ningún modelo de instalaciones.

Publicamos los límites porque determinan hasta dónde puede apoyarse en los resultados.

## Una lista de comprobación breve para su próxima exportación

1. Exporte IFC2x3 o IFC4 desde una versión actual de la herramienta y use la misma configuración para todas las versiones del modelo.
2. Abra el archivo en un visor antes de enviarlo y lea la cabecera: esquema, aplicación, versión.
3. Asigne un material a cada elemento y sustituya los marcadores como "Default" antes de exportar.
4. Mantenga coherentes los nombres de materiales y tipos dentro del proyecto, en el idioma en que trabaje la oficina.
5. Active las cantidades base si su exportador las ofrece.
6. Evite los proxies cuando exista una clase IFC adecuada.

Los ajustes específicos de cada herramienta se tratan en [exportación IFC desde Revit para mediciones](/blog/revit-ifc-export-for-quantities) y [traductor IFC de Archicad para mediciones](/blog/archicad-ifc-translator-for-quantities).

## Conclusión

El patrón en los 309 archivos es coherente: leer el archivo rara vez es lo difícil. Lo difícil es lo que el archivo deja sin decir, como un material desconocido, un valor ausente o dos números que no coinciden. boqlet está construido en torno a eso: informa de lo que encontró, pregunta lo que no puede decidir y recuerda la respuesta para la siguiente versión del modelo. Encontrará más sobre su funcionamiento en el [blog](/blog), y los planes están en la [página de precios](/pricing).
