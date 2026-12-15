---
title: Qué es un presupuesto de mediciones trazable y cómo defender un número en 30 segundos
description: Fórmula, valores y elementos tras cada partida. Qué hace trazables unas mediciones, por qué las reglas son datos de la empresa y cómo se revisan y comparten.
date: 2026-12-15
key: traceable-bill-of-quantities
tags: [boq, traceability, review, quantities]
---

Tarde o temprano alguien señala una celda y pregunta: "¿De dónde sale 412,6 m²?" Puede ser un cliente, un responsable de costes, un contratista que está presupuestando la licitación o un compañero que revisa el trabajo antes de enviarlo. Si la respuesta lleva una tarde de rebuscar en un modelo y en una hoja de cálculo, el número no es realmente defendible, por muy cuidadosamente que se haya medido.

Un presupuesto de mediciones trazable es aquel en el que esa pregunta tiene una respuesta rápida para cada partida. Este artículo describe qué significa eso en la práctica, qué hace falta para conseguirlo y cómo encaja con la revisión, la aprobación y el uso compartido.

## Qué significa "trazable"

Una partida de un presupuesto de mediciones es trazable cuando se puede ver, sin preguntar a nadie:

1. **La fórmula.** Cómo se calculó la cantidad, con palabras que un revisor pueda seguir: por ejemplo, superficie de ambas caras, menos los huecos por encima de cierto tamaño.
2. **Los valores.** Cada parámetro que usó la fórmula: espesores, umbrales de deducción, factores, y de dónde procedía cada uno.
3. **Los elementos.** Qué elementos del modelo alimentan la partida, cuánto aporta cada uno y dónde están en el edificio.
4. **Las decisiones.** En qué respuestas a preguntas abiertas se apoya el número, quién las dio y cuándo.
5. **Las ediciones.** Si una persona cambió el número, cuál era el valor medido, quién lo cambió y por qué.

La mayoría de los resultados de medición ofrecen, como mucho, el primer punto. Un número en una celda de Excel no lleva ninguno.

## Defender un número en 30 segundos

Así es la comprobación de una partida cuando están los cinco puntos. Tomemos una partida de muro exterior, ladrillo sobre bloque, 267,16 m².

**Segundo 0 a 10, la explicación.** La partida se abre con "Cómo se calcula", el rastro en pasos sencillos, por ejemplo:

> Superficie de ambas caras de 12 muros = 312,40 m². Menos 8 huecos mayores de 0,5 m² = −45,24 m². Resultado 267,16 m².

Cada paso se despliega hasta los elementos que abarca. Cada ajuste que interviene, como el umbral de 0,5 m², enlaza con el lugar donde el conjunto de reglas de la empresa lo define.

**Segundo 10 a 20, los elementos.** "Mostrar en 3D" resalta exactamente los muros que hay detrás de la partida y deja el resto en transparencia. Cada elemento se lista con su GlobalId, su modelo, su parte de la cantidad y los datos a partir de los cuales se midió, cada uno con su origen: "Espesor 0,417 m, del conjunto de capas de material", o "Volumen neto 4,587 m³, del conjunto de propiedades de la propia herramienta de autoría".

**Segundo 20 a 30, los criterios adoptados.** Si se resolvió una contradicción entre un valor declarado y la geometría, o se aportó un valor ausente, el paso nombra esa decisión, quién la respondió y cuándo. Si alguien sobrescribió la cantidad, la partida muestra la edición, el valor del motor debajo, quién la hizo y el motivo que dio.

En ese momento la conversación pasa de "¿es correcto este número?" a "¿estamos de acuerdo con cómo se midió?", que es la conversación que vale la pena tener.

## Cuatro tipos de cantidad, etiquetados

Un presupuesto de mediciones trazable es honesto sobre el origen de cada número. boqlet etiqueta cada partida con su fuente:

| Fuente | Significado | Ejemplo |
|---|---|---|
| Medida | Del modelo, contrastada con la geometría | Superficie de muro a partir de sus caras medidas |
| Derivada | Calculada a partir de otras partidas, con la fórmula visible | Encofrado a partir de la superficie de muro; pintura a partir de la superficie de placa de yeso |
| Manual | Añadida por una persona, sin modelo detrás | Instalación de obra, una partida alzada |
| Marcada | No se pudo determinar; se conserva con un motivo | Una longitud cuando el modelo solo tiene un recuento |

Una partida también puede marcarse como **por confirmar** cuando tiene cantidad pero necesita una revisión: algunos de sus elementos no tenían valor o sigue abierta una contradicción. Las partidas marcadas nunca se descartan. Una partida que falta en una licitación es peor que una en blanco con un motivo.

## Las reglas de medición son datos de la empresa

El rastro solo tiene sentido si las reglas que lo sustentan son visibles y tienen un responsable. En muchas herramientas la lógica de medición está incorporada al software: una idea fija de qué deducir, qué cara medir, cuándo pasar de m² a m³. Cuando un cliente o una práctica local lo quiere de otra manera, no hay salida.

En boqlet, tres cosas son datos que la empresa posee y edita:

- Los **conjuntos de reglas** deciden cómo medir: qué cuenta, cómo se dividen las partidas (por tipo, por planta, por capa), unidades, deducciones, redondeo. Son los ajustes que cambian los números.
- Las **clasificaciones** deciden cómo se codifican y agrupan las partidas, con números y textos de partida. Nunca cambian un número: pasar de un sistema de códigos a otro reagrupa las mismas cantidades.
- Los **diccionarios** deciden qué significan los nombres, de modo que "BETON C25" y "Concrete - Cast in Situ" se resuelven ambos como hormigón.

Cada uno está versionado. La empresa edita un borrador, lo previsualiza con un modelo antes de publicar y publica una versión numerada. Cada ejecución guarda las versiones exactas que usó, de modo que cambiar la Biblioteca mañana nunca modifica unas mediciones generadas hoy. El rastro siempre puede nombrar la regla y el ajuste que produjeron un número, y son los de la propia empresa.

## Revisión y aprobación por una persona cualificada

Un presupuesto de mediciones trazable no es un presupuesto certificado. Las cantidades basadas en un modelo son un borrador que una persona cualificada comprueba y aprueba; el trabajo del software es hacer esa comprobación rápida y bien informada.

En boqlet, un presupuesto tiene una versión de trabajo que se edita y se regenera a medida que cambian los modelos, y versiones guardadas que quedan bloqueadas definitivamente. Las empresas que quieren una comprobación formal pueden activar la aprobación, en los planes que la incluyen:

- **Enviar a revisión** en lugar de guardar directamente, eligiendo revisores.
- La **pantalla de revisión** muestra la hoja en modo de solo lectura, los cambios desde la última versión guardada, las preguntas abiertas, cada edición de partida con su motivo, autor y hora, las partidas manuales y los avisos. Los revisores comentan por partida o en general.
- El revisor **aprueba** o **solicita cambios**. Con la regla de cuatro ojos, quien envió no puede aprobar su propio trabajo.
- Una vez guardada, la versión queda congelada: la hoja, los números de partida y el Excel permanecen exactamente como estaban.

Cada cambio de datos, desde una respuesta hasta una edición de partida o un conjunto de reglas publicado, se escribe en un registro de auditoría de solo adición, con el antes y el después.

## Compartir con clientes

La trazabilidad es más valiosa cuando el lector está fuera de la empresa. Un cliente o un inversor rara vez tiene la herramienta de autoría o el tiempo para abrir el modelo, pero puede seguir la explicación de una partida en un navegador.

Los enlaces para compartir de boqlet son públicos, de solo lectura y revocables. Se abren sin cuenta y muestran la misma hoja, el detalle "Cómo se calcula" y la vista 3D que ve la empresa, según decida esta. La empresa decide:

- qué versión muestra el enlace: una versión tal como está ahora, o siempre la última guardada;
- si se incluyen el detalle de partida, la vista 3D, el registro de cálculo y una descarga de Excel;
- si las ediciones se muestran como ediciones con el valor medido;
- cuándo caduca el enlace, y puede revocarse en cualquier momento.

Las preguntas, decisiones, motivos de edición, historial y nombres del equipo nunca se muestran en un enlace compartido. La exportación a Excel puede incluir una hoja de Cálculo con la misma explicación, y una hoja de dimensiones lista los elementos de cada partida con sus dimensiones, como lo harían los papeles de trabajo de un medidor.

## Una lista de comprobación para unas mediciones trazables

Con cualquier herramienta, un revisor debería poder responder que sí a cada una de estas preguntas para cualquier partida:

1. ¿Puedo ver la fórmula en palabras, no solo un número?
2. ¿Puedo ver cada parámetro y de dónde salió su valor?
3. ¿Puedo ver los elementos que hay detrás de la partida y seleccionarlos en el modelo?
4. ¿Las partes de los elementos suman la cantidad de la partida?
5. ¿Está claro si la cantidad es medida, derivada, manual o marcada?
6. Si alguien editó el número, ¿puedo ver el valor original, quién lo cambió y por qué?
7. ¿Las reglas de medición están escritas en algún sitio donde pueda leerlas, y versionadas?
8. ¿La versión que estoy viendo está bloqueada, de modo que no pueda cambiar después de aprobarla?

Si alguna respuesta es no, el número puede seguir siendo correcto, pero no puede defenderse con rapidez.

## Conclusión

La trazabilidad es lo que convierte unas mediciones de una hoja de cálculo en la que hay que confiar a un documento que se puede comprobar. boqlet está construido para que cada partida lleve su fórmula, sus valores, sus elementos y sus decisiones, y los conserve a través de ediciones, revisiones y uso compartido. Cuando cambia un diseño, lo mismo vale para las diferencias: vea [cómo comparar dos versiones del modelo partida a partida](/blog/boq-revisions-after-design-change). Los [planes](/pricing) muestran qué incluye cada uno.
