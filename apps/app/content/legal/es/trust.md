---
title: Confianza y seguridad
description: Dónde guarda boqlet sus datos, cómo los protege, quién puede verlos y cómo informar de un problema de seguridad.
date: 2026-12-15
key: trust
---

*Esta es una traducción. La versión en inglés es la vinculante.*

Sus modelos y presupuestos de mediciones son el trabajo de su empresa. Esta página explica con palabras sencillas cómo los cuidamos. Los compromisos vinculantes están en los [Términos](/terms), el [Acuerdo de encargo del tratamiento de datos](/dpa) y el [Aviso de privacidad](/privacy).

## 1. Dónde residen sus datos

1. boqlet funciona en la Unión Europea: la aplicación, la base de datos y el almacenamiento de archivos están alojados con {{hostingProvider}} en {{hostingLocation}}.
2. Las copias de seguridad se conservan en {{backupLocation}}.
3. Las empresas que nos ayudan a operar boqlet figuran en la [página de subencargados](/subprocessors).

## 2. Quién puede ver el contenido de sus proyectos

1. **Su organización decide.** Dentro de boqlet, las personas ven un proyecto solo si tienen un rol en él o son propietarias o administradoras de la organización. Cada solicitud se comprueba en nuestro servidor con la organización y el rol de la persona.
2. **Otras organizaciones nunca pueden.** Cada consulta a la base de datos está limitada a una organización, y pruebas automatizadas verifican en cada cambio que una organización no pueda acceder a los datos de otra.
3. **Nosotros no lo miramos.** Nuestra consola de administración muestra metadatos de cuentas, recuentos y uso, como cuántos proyectos o presupuestos de mediciones tiene una organización y cuánto tardaron sus trabajos. Nunca muestra modelos, nombres de archivos o proyectos, partidas del presupuesto, textos, decisiones ni precios. Cada vista y acción en la consola queda registrada, y las acciones aparecen también en el registro de auditoría de su propia organización. Solo miramos su contenido si usted nos lo pide, por ejemplo en una solicitud de soporte, o si la seguridad o la ley lo exigen.
4. **Los enlaces compartidos muestran solo lo que usted incluye.** Un enlace compartido es de solo lectura, puede caducar, se puede revocar de inmediato y nunca muestra nombres de miembros, preguntas, decisiones ni motivos de edición. Un propietario o administrador puede desactivar de una vez todos los enlaces compartidos de la organización.
5. **No entrenamos con él.** No usamos su contenido para entrenar modelos de aprendizaje automático y no lo vendemos.

## 3. Cómo lo protegemos

1. **Cifrado en tránsito.** Todas las conexiones usan TLS, con HTTP Strict Transport Security.
2. **Cifrado de las copias de seguridad.** Las copias que salen del servidor principal se cifran antes.
3. **Cifrado en reposo.** En el servidor principal, los datos en reposo están protegidos por las medidas de nuestro proveedor de alojamiento.
4. **Las contraseñas** tienen al menos 15 caracteres y se almacenan solo como hashes Argon2id.
5. **Enlaces de archivo de corta duración.** Los modelos y las exportaciones se descargan y se suben únicamente mediante enlaces firmados válidos para un archivo y unos pocos minutos (una hora para una subida).
6. **Procesamiento aislado.** Los modelos subidos se procesan en procesos de trabajo separados con límites estrictos, que no tienen credenciales de almacenamiento y reciben enlaces solo a los archivos de su propio trabajo.
7. **Una Content-Security-Policy estricta** en el navegador, y límites a los intentos de inicio de sesión, a las solicitudes de registro y de restablecimiento de contraseña, y al tráfico de los enlaces compartidos.

## 4. Inicio de sesión y control de acceso

1. **Inicio de sesión en dos pasos** con una aplicación de autenticación y códigos de recuperación. Cada persona puede activarlo; una organización puede exigirlo a todos sus miembros. Nuestros propios administradores deben usarlo.
2. **Inicio de sesión único (SSO)** con su proveedor de identidad mediante OpenID Connect (con PKCE), para los dominios de correo que su organización haya demostrado controlar. Puede hacerlo obligatorio para esos dominios.
3. **El aprovisionamiento SCIM** mantiene a sus miembros y equipos sincronizados con su directorio; quitar a alguien allí finaliza de inmediato su acceso y su sesión en boqlet.
4. **Una sesión activa por persona.** Iniciar sesión en otro lugar pide cerrar la otra sesión. Las sesiones inactivas terminan a las 12 horas por defecto, o antes si su organización lo establece.
5. **Los roles** de la organización y de cada proyecto deciden quién puede editar, aprobar, confirmar, compartir o administrar.

## 5. Registro de auditoría

Cada cambio en boqlet escribe una entrada en el registro de auditoría de la organización: quién hizo qué y cuándo. También se registran los inicios de sesión, los inicios de sesión fallidos, las tomas de sesión y los cambios en el inicio de sesión en dos pasos. Los propietarios y administradores pueden leer el registro; el tiempo que se conserva depende de su plan.

## 6. Copias de seguridad y recuperación

La base de datos y el almacenamiento de archivos se copian cada hora. Las copias se conservan 14 días, se copian fuera del servidor principal a un almacenamiento cifrado, y las restauraciones se prueban. Nuestros objetivos son perder como máximo una hora de datos y volver a estar operativos en cuatro horas tras un fallo grave.

## 7. Sus datos, su salida

1. **Exporte en cualquier momento.** Los propietarios y administradores pueden descargar los datos de la organización en un zip: conjuntos de reglas, proyectos, modelos con sus archivos originales, presupuestos de mediciones con sus versiones, ediciones, decisiones y el registro de auditoría. La exportación funciona incluso si la organización está suspendida.
2. **Bajar de plan nunca elimina datos.** Si un plan termina, sus proyectos se conservan; los proyectos que superen el límite del nuevo plan pasan a ser de solo lectura.
3. **Eliminar una organización** borra todos sus datos, incluidos los archivos, a más tardar en 30 días, y las copias de seguridad caducan en los 14 días siguientes.
4. **Eliminar su cuenta** le anonimiza de inmediato: su nombre pasa a ser "Usuario eliminado" y su dirección de correo se elimina.

## 8. Si algo sale mal

Si un incidente de seguridad afecta a los datos personales de su organización, informaremos a los propietarios de su organización sin demora indebida y, en todo caso, en un plazo de 72 horas desde que tengamos conocimiento, con lo que sepamos y lo que estemos haciendo al respecto.

## 9. Lo que no afirmamos

Hoy no disponemos de certificaciones de seguridad como ISO/IEC 27001 o SOC 2. Describimos aquí lo que realmente hacemos y actualizaremos esta página cuando eso cambie. Si su empresa necesita respuestas a un cuestionario de seguridad, escriba a {{securityEmail}}.

## 10. Informar de una vulnerabilidad

Agradecemos los informes de investigadores de seguridad. Escriba a **{{securityEmail}}** con una descripción del problema, los pasos para reproducirlo y su posible impacto.

Cuando haga pruebas, por favor:

- use solo sus propias cuentas y organizaciones, y nunca acceda a datos de otras personas, ni los modifique o elimine;
- no realice pruebas de denegación de servicio o de carga, spam, ingeniería social ni ataques físicos;
- deténgase y avísenos en cuanto llegue a datos que no son suyos;
- denos un plazo razonable para corregir el problema antes de publicar nada, y acuerde con nosotros el momento.

Acusaremos recibo de su informe, le mantendremos informado mientras lo corregimos y le daremos crédito si lo desea. Si cumple estas reglas de buena fe, no emprenderemos acciones legales contra usted por su investigación. Actualmente no tenemos un programa de recompensas por errores.

## 11. Con quién contrata

boqlet es proporcionado por {{companyName}}, {{companyAddress}}. Los datos de la empresa figuran en el [aviso legal](/imprint).

- Seguridad: {{securityEmail}}
- Privacidad: {{privacyEmail}}
- Todo lo demás: {{contactEmail}}
