---
title: Por qué una herramienta de mediciones debe preguntar en lugar de adivinar
description: Elementos ambiguos, nombres desconocidos y valores ausentes. Por qué adivinar sale caro y cómo las preguntas revelan la calidad del modelo.
date: 2026-12-15
key: takeoff-tool-should-ask-not-guess
tags: [boq, quantities, questions, data-quality, ifc]
---

Toda medición basada en un modelo llega a elementos que no puede decidir por sí sola. Un muro dice tener 550 mm de espesor y mide 480. Una capa se llama "CT". Una puerta no tiene ancho. Un objeto genérico está en el modelo sin clase ni material. El software tiene dos opciones: elegir algo y seguir, o detenerse y preguntar.

La mayoría de las herramientas eligen algo. Parece más rápido y las mediciones salen limpias. Este artículo defiende preguntar en su lugar y muestra cómo mantener las preguntas lo bastante pocas como para que la gente las responda.

## Dónde el software tiene que elegir

La ambigüedad en un modelo no es rara ni exótica. Estos son los casos que aparecen en casi todos los proyectos.

### Dos números para una misma cosa

Un elemento suele llevar su propio tamaño dos veces: una como valor escrito por la herramienta de autoría y otra como geometría. Normalmente coinciden. Cuando no lo hacen, uno de los dos es incorrecto, y el software no puede saber cuál sin mirar más de cerca.

En un dúplex público de muestra con el que probamos, las capas de material de un muro medianero suman 0,55 m mientras que su geometría mide entre 0,46 y 0,50 m. En el mismo archivo, un muro declarado con 25,83 m³ midió 433 m³ a partir de su malla en bruto, porque la exportación había escrito sus caras con orientación incoherente. En otra muestra, todos los volúmenes de losa estaban declarados mil veces mayores.

### Nombres que nadie reconoce

IFC normaliza la clase de un elemento (muro, losa, puerta), no su nombre. Los nombres de materiales y tipos son texto libre: códigos de oficina, nombres de producto, abreviaturas, idiomas locales, marcadores de posición. "CT" puede ser azulejo cerámico, solera de cemento o un código interno. "Default" no es un material.

En nuestra pasada de 309 archivos IFC públicos, 161 terminaron con una pregunta bloqueante sobre un nombre de material desconocido. Los nombres, no la geometría, fueron el motivo más habitual por el que no se pudo completar un presupuesto de mediciones.

### Objetos sin clase adecuada

Los objetos proxy genéricos no aportan significado por su clase. Pueden ser mobiliario, vegetación, un objeto del entorno, el arcén completo de una carretera exportado desde un esquema sin clases de carretera, o un marcador que alguien olvidó. Una herramienta que los cuenta todos como "1 ud. objeto desconocido" se equivoca igual que una que los descarta.

### Valores ausentes

Una regla necesita el ancho de una puerta para medir el marco y el modelo no lo tiene. El canto de una losa necesita un perímetro que el exportador no escribió. Una ventana no está alojada en ningún muro, de modo que no se descuenta superficie de muro.

### Dos modelos, un elemento

Cuando se combinan arquitectura y estructura, el mismo muro o la misma losa suelen aparecer en ambos. Contarlo dos veces es el error clásico de la federación; eliminar en silencio una de las copias es el error contrario.

## Lo que cuesta una suposición silenciosa

Una suposición no es gratis. Traslada el coste de la medición a algún sitio más caro.

- **Una partida que falta es el peor resultado en una licitación.** Si los objetos sin clasificar se descartan, el trabajo que representan no se presupuesta y aparece más tarde como reclamación o modificado.
- **Una unidad errónea es invisible en un total.** Un volumen de losa mil veces mayor quizá se note; un muro un 20 % más grueso no, y cambia todas las cantidades derivadas de él.
- **Nadie puede defender una suposición.** Cuando un cliente pregunta por qué un número es el que es, "el software lo asumió" no es una respuesta.
- **Las suposiciones se repiten.** La misma hipótesis equivocada se vuelve a hacer en la siguiente versión del modelo, y en la siguiente.

Preguntar cuesta unos minutos una vez. Adivinar no cuesta nada al principio y cuesta algo cada vez después.

## Cómo es preguntar en boqlet

El motor nunca descarta un elemento en silencio. Todo lo que no puede decidir se convierte en una pregunta, y cada pregunta dice de qué trata, qué elementos concierne y a qué partidas de las mediciones alimentan esos elementos. "Mostrar en 3D" los aísla en el visor.

| Pregunta | Ejemplo | Cómo se responde |
|---|---|---|
| Nombre desconocido | El material "BETON C25" en 14 elementos no está en ningún diccionario | Elegir qué significa, o marcarlo como "No relevante" |
| Valor ausente | La puerta D-12 no tiene ancho y una regla lo necesita | Escribir el valor, o marcar la partida |
| Sin regla | 23 sillas no las mide ninguna regla | Asignar una regla, o excluirlas |
| Contradicción | Un muro declara 12,1 m³; su geometría mide 9,8 m³ | Usar el valor declarado o la geometría; se recomienda uno |
| Solape | Muros de los modelos de Arquitectura y Estructura ocupan el mismo lugar | Conservar los de un modelo, o ambos |
| Doble reclamación | Dos reglas miden la misma losa en superficie | Elegir qué regla la mide |

Algunas preguntas bloquean las mediciones hasta que se responden: un nombre que necesita una regla, un valor ausente que el conjunto de reglas indica que se pregunte, una contradicción por encima del límite de la empresa. Otras son informativas y nunca bloquean. La empresa decide cuánto pueden diferir dos números antes de que se le pregunte (10 % por defecto) y antes de que deba responder (50 % por defecto). Mientras una contradicción está abierta, la partida a la que alimenta se marca como por confirmar y nunca se presenta como resuelta.

Cuando no se encuentra ningún valor, la partida permanece en las mediciones sin cantidad y con el motivo indicado. Una partida marcada es visible y contable. Un cero silencioso no es ninguna de las dos cosas.

## Las preguntas son un informe de calidad del modelo

Una lista de preguntas es también una lista de lo que el modelo no dice. Eso la hace útil más allá de la medición:

- Los nombres desconocidos muestran dónde no se sigue la convención de nombres de la oficina o se coló un marcador.
- Los valores ausentes muestran qué familias u objetos nunca recibieron los parámetros que necesitan las mediciones.
- Las contradicciones muestran elementos cuyas cantidades declaradas y cuya geometría no coinciden, a menudo señal de un problema de modelado o de exportación.
- Los objetos sin regla muestran lo que se modeló como proxy o nunca se clasificó.

Antes de generar ningún presupuesto, la comprobación de entrada del modelo ya informa de elementos sin material, sin geometría, con mallas poco fiables o sin planta, y muestra qué nombres no resolverán los diccionarios del proyecto. En un estudio de diseño que es dueño del modelo, estas listas vuelven directamente al modelador, que a menudo corrige la causa en la herramienta de autoría más rápido de lo que nadie puede responder la pregunta. Cuando el modelo es de otro, las preguntas se responden en la aplicación y el modelo nunca se modifica.

## Recordar la respuesta

Una pregunta que vale la pena hacer una vez no vale la pena hacerla dos. La diferencia entre una herramienta que pregunta y una que insiste es la memoria.

En boqlet cada respuesta se guarda como decisión del proyecto y se aplica en cada ejecución, en cada presupuesto del proyecto y en cada nueva versión del modelo. Eso funciona porque las preguntas tienen ids construidos a partir de su contenido: una pregunta de nombre se identifica por el campo y el nombre, una pregunta sobre un elemento sin regla por la clase IFC y el nombre del tipo. La misma situación en la siguiente versión del modelo produce el mismo id, de modo que la respuesta guardada se aplica y la pregunta no vuelve. Una decisión cuya pregunta ya no se plantea se conserva y se marca como no usada, no se borra.

Las respuestas pueden viajar más allá de un proyecto:

- **Diccionario de la empresa.** Un editor de la biblioteca puede promover una respuesta de nombre al diccionario de la empresa, de modo que "BETON C25" signifique hormigón en cada proyecto nuevo.
- **Respuestas de la empresa.** Una pregunta muestra cómo respondieron los demás proyectos de la empresa, con un clic para usar la respuesta de la empresa.
- **Preferencias de la empresa ante contradicciones.** Una empresa puede establecer, por cantidad y clase, si prevalecen los valores declarados o la geometría, de modo que las diferencias rutinarias se resuelven por política y aun así se nombran en el rastro.

El objetivo es que cada nueva versión del modelo plantee menos preguntas que la anterior. Es una de las medidas que seguimos en el piloto.

## Mantener manejable el número de preguntas

Una herramienta que hace 400 preguntas no ha resuelto nada. Varias decisiones de diseño reducen el número:

1. **Preguntar solo lo que importa.** Un nombre desconocido es bloqueante solo si una regla o una clasificación lee ese campo. Un nombre marcador que el diccionario reconoce se pregunta pero nunca bloquea.
2. **Una causa, una pregunta.** Una superficie declarada derivada de un espesor contradicho sigue a la pregunta del espesor. Los proxies sin tipo son una pregunta por clase, no una por objeto.
3. **Agrupar preguntas semejantes.** Las preguntas abiertas de un mismo tipo con las mismas opciones de respuesta se agrupan y se responden a la vez, mientras que las decisiones guardadas siguen siendo por elemento.
4. **Responder en bloque.** Diez nombres desconocidos pueden responderse de una vez, con una sola regeneración.
5. **Las preguntas informativas no estorban.** Las preguntas que no cambian ningún número se pliegan bajo "Para información".
6. **Diccionarios iniciales.** Un diccionario en inglés y diccionarios de varios otros idiomas resuelven nombres habituales de materiales y tipos antes de que nadie tenga que responder.
7. **No bloquear el trabajo.** Se puede guardar una versión con preguntas bloqueantes aún abiertas; lleva una insignia que indica cuántas.

## Conclusión

Preguntar no es una debilidad en una herramienta de mediciones. Es la única respuesta honesta ante un modelo que no dice lo suficiente y, con memoria, agrupación y respuestas para toda la empresa, cuesta menos que las suposiciones que sustituye. Ese es el principio sobre el que se construye boqlet: nada se descarta en silencio, cada decisión se registra y se reutiliza. Para ver el otro lado de la misma idea, lea [qué es un presupuesto de mediciones trazable](/blog/traceable-bill-of-quantities) o consulte los [planes](/pricing).
