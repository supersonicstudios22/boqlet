---
title: Subencargados del tratamiento
description: Los proveedores de servicios que tratan datos personales para boqlet, qué hace cada uno, qué datos ve y dónde.
date: 2026-12-15
key: subprocessors
---

*Esta es una traducción. La versión en inglés es la vinculante.*

## 1. Qué es esta página

1. Un subencargado del tratamiento es un proveedor de servicios que trata datos personales por cuenta nuestra para que podamos operar boqlet. Esta página los enumera, tal como se describe en nuestro [Acuerdo de encargo del tratamiento de datos](/dpa) (es su Anexo 3) y en nuestro [Aviso de privacidad](/privacy).
2. Cada subencargado está vinculado por un contrato escrito con obligaciones de protección de datos al menos tan protectoras como las nuestras, y nosotros seguimos siendo responsables de él.
3. Los servicios marcados como **si está activado** se utilizan solo mientras los tengamos activados. Cuando uno no está en uso, no recibe datos.

## 2. Subencargados

| Servicio | Proveedor y ubicación | Finalidad | Datos personales | Cuándo |
|---|---|---|---|---|
| Alojamiento | {{hostingProvider}}, {{hostingLocation}} | Ejecuta la aplicación, la base de datos y el almacenamiento de archivos | Todos los datos de boqlet: datos de cuenta y de organización, Contenido del Cliente (modelos, presupuestos de mediciones y su contenido), registros | Siempre |
| Copias de seguridad | {{backupLocation}} | Conserva copias cifradas de la base de datos y del almacenamiento de archivos para su recuperación | Los mismos que el alojamiento, cifrados | Siempre |
| Envío de correo electrónico | {{emailProvider}} | Envía correos del servicio: invitaciones, enlaces de acceso y de restablecimiento, notificaciones | Nombre y dirección de correo del destinatario, el texto del correo (que puede mencionar un proyecto o un presupuesto de mediciones) | Siempre |
| Verificación humana | Cloudflare, Inc. (Cloudflare Turnstile), EE. UU., red global; o Friendly Captcha GmbH, Alemania (UE) | Distingue a las personas de los bots en los formularios de registro y de contacto | Dirección IP, señales del navegador y del dispositivo | Si está activado |
| Analítica web | Un servicio de analítica compatible con Plausible, alojado por nosotros o por Plausible Insights OÜ, Estonia (UE) | Cuenta las visitas al sitio web de forma agregada, sin cookies | Páginas vistas, referencia, tipo de navegador, país; la dirección IP se usa solo para contar visitas únicas y no se almacena | Si está activado |
| Seguimiento de errores | Functional Software, Inc. (Sentry), EE. UU., con los datos almacenados en su región de la UE | Informa de los errores de la aplicación para que podamos corregirlos | Detalles técnicos del error, dirección de la página, navegador y sistema operativo, identificador de usuario, dirección IP | Si está activado |

## 3. No son subencargados, se indican por transparencia

| Servicio | Proveedor y ubicación | Función | Datos |
|---|---|---|---|
| Pagos | Paddle.com Market Limited, Reino Unido | Comerciante de registro y revendedor de los planes y pases de autoservicio. Paddle es **responsable del tratamiento independiente** de los datos de pago que recoge, conforme a su propio [aviso de privacidad](https://www.paddle.com/legal/privacy) | Nombre, correo electrónico, dirección de facturación, datos de pago, número de IVA, historial de compras |
| Consulta al buildingSMART Data Dictionary | buildingSMART International, servicio público bSDD | Función opcional que el propietario o administrador de una organización puede activar. Se utiliza por instrucción del cliente | Solo nombres de elementos de los modelos; ningún dato sobre personas |

## 4. Transferencias fuera de la UE

Cuando un proveedor de los anteriores trata datos personales fuera del Espacio Económico Europeo o del Reino Unido, la transferencia queda amparada por una decisión de adecuación o por las cláusulas contractuales tipo de la Comisión Europea (con la Adenda del Reino Unido cuando se trate de datos del Reino Unido). Los detalles figuran en la sección 12 del [Acuerdo de encargo del tratamiento de datos](/dpa).

## 5. Cómo anunciamos los cambios

1. Antes de que un subencargado nuevo o sustituto empiece a tratar datos personales de clientes, actualizamos esta página e informamos a los propietarios de cada organización cliente por correo electrónico o en la aplicación, con al menos **30 días** de antelación. En caso de emergencia el aviso puede ser más corto, y explicamos el motivo.
2. Un cliente puede oponerse por motivos razonables de protección de datos dentro del plazo de aviso escribiendo a {{privacyEmail}}, tal como establece la sección 6 del [Acuerdo de encargo del tratamiento de datos](/dpa).
3. La fecha en la parte superior de esta página indica cuándo cambió por última vez.
