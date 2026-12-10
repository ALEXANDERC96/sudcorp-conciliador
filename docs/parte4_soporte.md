# Parte 4: soporte técnico

## 1. Persona nueva en Lima mañana: correo Outlook, licencia de Office 365 y acceso seguro desde el primer día

1. Confirmar con Talento Humano o con el jefe: nombre completo, cargo, área, empresa (Sudcorp Perú), jefe directo, fecha de ingreso y a qué sistemas, carpetas y grupos debe tener acceso. Sin esa solicitud no creo la cuenta.
2. Revisar en el Centro de administración de Microsoft 365 (Facturación → Licencias) que haya una licencia disponible (por ejemplo Microsoft 365 Business Standard/Premium). Si no hay, pedir la compra hoy mismo.
3. Crear el usuario en Microsoft 365 / Entra ID con la convención del grupo (`nombre.apellido@sudcorp.com.pe`), ubicación de uso **Perú** (obligatoria para asignar licencia), cargo, departamento, empresa y jefe.
4. Asignar la licencia. Así se crea el buzón de Exchange Online y queda disponible Outlook.
5. Agregarlo a los grupos de seguridad y listas de distribución de su área (por ejemplo `contabilidad-pe@`), a los equipos de Teams y a los sitios de SharePoint que correspondan. Nada más que lo necesario (mínimo privilegio).
6. Seguridad desde el primer día: contraseña temporal larga con cambio obligatorio en el primer inicio, **MFA obligatorio** (Microsoft Authenticator) por política de acceso condicional, bloqueo de autenticación heredada y, si aplica, acceso solo desde equipos administrados.
7. Preparar el equipo: unirlo a Entra ID / Intune (o a la imagen corporativa), con Windows y Office actualizados, BitLocker activo, antivirus/EDR (Defender) y sin privilegios de administrador local. Dejar instalado Outlook y verificar OneDrive.
8. Probar antes de que llegue: iniciar sesión con la cuenta en un equipo de prueba, enviar y recibir un correo interno y uno externo, y revisar que la firma y el calendario funcionen.
9. Entregar las credenciales temporales de forma segura (en persona o al jefe por un canal distinto del correo) y nunca la contraseña junto con el usuario en el mismo mensaje.
10. El primer día: acompañar el registro de MFA, el cambio de contraseña y la configuración de Outlook en el celular (app Outlook con política de protección de apps). Dar una inducción corta de seguridad: phishing, cómo reportar incidentes y a quién llamar.
11. Registrar el alta en el inventario o ticket: usuario, licencia, equipo asignado, grupos y fecha, para poder hacer la baja completa cuando corresponda.

## 2. Equipo muy lento desde ayer y a veces no imprime (Quito)

1. Abrir un ticket y preguntar al usuario: qué cambió desde ayer (actualización, programa nuevo, cambio de lugar o de red, mensaje extraño), si la lentitud es al encender, en todo o en una aplicación, y si la impresora falla para todos o solo para él. Pedir el mensaje de error de la impresión.
2. Conectarme por acceso remoto (con su permiso) y reiniciar el equipo si no se ha reiniciado: muchas veces hay una actualización pendiente.
3. Abrir el Administrador de tareas y revisar CPU, memoria, disco y red: qué proceso consume recursos (actualización de Windows, antivirus escaneando, OneDrive sincronizando, un proceso desconocido).
4. Revisar espacio en disco (C: con menos del 10 % libre ralentiza) y el estado del disco (SMART / `wmic diskdrive get status`). Si es un disco mecánico con errores, programar el cambio.
5. Revisar Windows Update y el Visor de eventos (Sistema y Aplicación) desde ayer: actualizaciones instaladas, errores de disco, de controladores o del servicio *Cola de impresión* (Print Spooler).
6. Revisar programas de inicio y programas instalados recientemente. Ejecutar un análisis completo con el antivirus/EDR para descartar malware, porque lentitud repentina más comportamiento raro puede ser una infección.
7. Impresión: ver la cola (`Impresoras y escáneres`) y borrar trabajos atascados; reiniciar el servicio Print Spooler; comprobar que la impresora responde (ping a su IP, página de configuración) y si otros usuarios sí imprimen. Si solo falla en este equipo, reinstalar o actualizar el controlador. Si falla para todos, revisar la impresora o el servidor de impresión (papel, tóner, IP cambiada por DHCP).
8. Revisar la red: cable/Wi-Fi, IP, latencia al servidor e impresora. Una red inestable explica a la vez lentitud (OneDrive, red) e impresión intermitente.
9. Aplicar la corrección (liberar espacio, revertir la actualización o el controlador problemático, desinstalar lo que causa el problema, reemplazar hardware) y probar con el usuario: abrir sus aplicaciones e imprimir dos o tres páginas.
10. Documentar en el ticket la causa, la solución y el tiempo. Si es un problema general (por ejemplo, una actualización), aplicarlo de forma preventiva a los demás equipos.

## 3. Alguien de contabilidad hizo clic en un correo sospechoso y escribió su contraseña: primera hora

1. **Minuto 0–5: contener la cuenta.** En Microsoft 365 / Entra ID: restablecer la contraseña, **revocar todas las sesiones** (cerrar sesión en todas partes) y revisar que MFA esté activo. Si hay señales de compromiso, bloquear el inicio de sesión temporalmente.
2. Revisar y eliminar los **métodos de MFA** que no reconozca el usuario: el atacante pudo registrar su propio teléfono.
3. Aislar el equipo de la red con el EDR (Defender) si el enlace descargó algo o se abrió un adjunto, y lanzar un análisis completo.
4. Conversar con el usuario: qué correo, a qué hora hizo clic, qué escribió (¿solo la contraseña o también el código MFA?) y si descargó algo. Pedirle que no borre el correo y que no reenvíe nada.
5. Revisar los registros de inicio de sesión de Entra ID desde la hora del clic: IP y países desconocidos, inicios exitosos y aplicaciones a las que se accedió.
6. Revisar el buzón: **reglas de reenvío o de bandeja** creadas por el atacante (muy típicas para esconder respuestas), reenvío externo, delegaciones, aplicaciones OAuth con consentimiento y correos enviados desde la cuenta. Eliminar lo malicioso.
7. Buscar el correo de phishing en todos los buzones (Explorador de amenazas / búsqueda de contenido), **eliminarlo** de todas las bandejas y bloquear el remitente, el dominio y la URL.
8. Por ser contabilidad: avisar al jefe del área y a tesorería para **congelar o validar por teléfono** cualquier pago, cambio de cuenta bancaria o transferencia pedido por correo en las últimas horas o en los próximos días (fraude de pago). Si hay accesos a banca en línea o a la pasarela, cambiar también esas credenciales.
9. Si el usuario repite la contraseña en otros sistemas (ERP, banca, pasarela), cambiarla en todos.
10. Avisar al resto del personal con un mensaje corto: “si recibiste este correo, no lo abras y repórtalo”.
11. Documentar la línea de tiempo (hora del clic, acciones y hallazgos), conservar evidencias y escalar a la gerencia. Si se accedió a datos personales o financieros, evaluar las obligaciones de notificación según la ley de protección de datos del país. Después de la primera hora: reforzar el filtrado de correo y dar al usuario y al área una capacitación breve, sin culparlos. Que reporten rápido es lo que limita el daño.
