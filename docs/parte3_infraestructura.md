# Parte 3: infraestructura y arquitectura

## Contenedor

`docker-compose.yml` construye una imagen en dos etapas (Node compila React; Python 3.12 ejecuta FastAPI y sirve el frontend compilado). La base SQLite vive en el volumen con nombre `sudcorp_datos`, montado en `/datos`. Comando:

```powershell
Copy-Item .env.example .env
docker compose up -d --build
```

La aplicación queda en http://localhost:8000. SQLite es una base embebida (un archivo), por eso no hay un segundo contenedor de base de datos: el “servicio de base de datos” es el volumen persistente. Para comprobar la persistencia: `docker compose down` y luego `docker compose up -d` (sin `-v`). Los datos y los duplicados siguen ahí porque el archivo `/datos/sudcorp.db` está en el volumen.

> Verificado con Docker Engine 29.10.1 y Compose v5.8.1: la imagen se construyó, el contenedor quedó `healthy` y, después de `docker compose down` y `up -d`, los datos seguían ahí y el Aviso 1 reenviado salió `Duplicado` (`docs/evidencias/validacion_docker.txt`).

## 1. Despliegue para el grupo (EC, CO, PE)

**Dónde.** En una nube con región en Sudamérica para tener poca latencia en los tres países: AWS São Paulo o Azure Brazil South. Si el grupo ya usa Microsoft 365, Azure simplifica la identidad. Para este tamaño (35 personas, una sola persona de TI) usaría un servicio administrado de contenedores (Azure Container Apps o AWS App Runner/ECS Fargate) con la misma imagen Docker. Así no hay servidores que parchar. Con más carga o varios usuarios escribiendo a la vez, cambiaría SQLite por PostgreSQL administrado (Azure Database for PostgreSQL o RDS), con cifrado en reposo y respaldos automáticos.

**HTTPS.** Solo HTTPS (TLS 1.2+), con certificado administrado por la nube y HTTP redirigido a HTTPS. Dominio propio, por ejemplo `conciliacion.sudcorp.com`, detrás de un WAF/Front Door o CloudFront con limitación de peticiones.

**Usuarios.** Inicio de sesión único con Microsoft Entra ID (OIDC), MFA obligatorio y acceso condicional. Roles mínimos: *consulta* (contabilidad de cada país), *conciliador* (carga CSV) y *administrador*. Cada acción relevante queda auditada con el usuario que la hizo.

**Red.** La interfaz web solo para usuarios autenticados. Además, restricción por IP o VPN de oficinas si el negocio lo permite. El endpoint `/api/avisos` queda público (la pasarela debe llegar), pero protegido por la firma HMAC y, si la pasarela publica sus IP de origen, con lista blanca de IP en el WAF. La base de datos sin IP pública, accesible solo desde la red privada de la aplicación.

**Clave secreta de la pasarela.** En un gestor de secretos (Azure Key Vault o AWS Secrets Manager), inyectada al contenedor como variable de entorno o leída con la identidad administrada del servicio. Nunca en el repositorio, en la imagen ni en el `docker-compose.yml`. Acceso restringido por rol, rotación periódica (y apenas salga una persona con acceso) y alertas si aumentan los avisos rechazados por firma.

## 2. Respaldos

**Qué.** (1) La base de datos: facturas, pagos, avisos, asientos e incidencias. Es lo crítico. (2) Los archivos CSV cargados, como respaldo de origen. (3) La configuración: `docker-compose.yml`, variables (sin secretos) y el código, que ya está en Git. Los secretos se respaldan en el propio gestor de secretos, con borrado suave.

**Cada cuánto.** Copia completa diaria y, con PostgreSQL administrado, restauración a un punto en el tiempo (PITR) con 7–35 días de retención. Con SQLite: copia consistente cada 6 horas con `sqlite3 sudcorp.db ".backup respaldo.db"` (no copiar el archivo en caliente). Retención: 7 diarias, 4 semanales y 12 mensuales. Antes de cada despliegue, una copia manual.

**Dónde.** Regla 3-2-1: el original más dos copias, en dos medios distintos, y una fuera de la región principal (almacenamiento de objetos en otra región, por ejemplo Blob/S3 con replicación), cifrada y con bloqueo de inmutabilidad (WORM) para resistir ransomware o un borrado accidental. Con acceso separado del de producción.

**Cómo compruebo que sirve.** Un respaldo que no se restauró no está probado. Cada mes restauro el último respaldo en un entorno aislado y verifico: (1) que la base abre y pasa `PRAGMA integrity_check` (o `pg_restore` sin errores); (2) que los conteos de tablas coinciden con el inventario guardado junto al respaldo; (3) que la aplicación arranca sobre esa copia y la conciliación muestra los mismos totales por moneda y el mismo número de avisos; (4) que un aviso ya procesado se informa como Duplicado. Registro el tiempo de restauración (RTO) y la antigüedad de los datos (RPO) y alerto si un respaldo no se generó o pesa muy distinto que el anterior.

## 3. Odoo o desarrollo propio

**Recomendación: construir el ERP sobre Odoo** (Community o Enterprise según el presupuesto, idealmente Odoo Online/Odoo.sh para no administrar servidores), e integrar o migrar allí el módulo de logística existente. No desarrollaría desde cero ni sobre ese módulo.

**Por qué.** Con 7 empresas en 3 países, 35 personas, **una sola persona de TI** y **4 meses**, el riesgo principal es la capacidad, no la tecnología. Odoo ya trae multiempresa y multimoneda, contabilidad, compras, ventas, inventario y facturación, además de localizaciones para Ecuador, Colombia y Perú (plan de cuentas, impuestos y facturación electrónica, directamente o con partners locales). Construir eso desde cero (contabilidad de doble partida, cierres, impuestos de tres países, facturación electrónica ante SRI, DIAN y SUNAT) supera lo que una persona puede hacer en 4 meses, y después habría que mantenerlo sola. El módulo de logística propio sirve como insumo: se integra con Odoo por API (XML-RPC/JSON-RPC) o se reescribe como módulo de Odoo si su lógica es realmente diferencial. Así se aprovecha el conocimiento del negocio sin que la base del ERP dependa de él.

**Riesgos y cómo los mitigaría.**
1. *Localización y facturación electrónica*: es lo más delicado. Validar desde la semana 1 con un partner certificado por país y empezar por el país de mayor volumen.
2. *Exceso de personalización*: adaptar procesos al estándar de Odoo y personalizar solo lo imprescindible; cada cambio hace más difícil actualizar de versión.
3. *Dependencia de una sola persona*: contratar soporte de un partner, documentar y dejar todo en Git. Cuidar la continuidad si esa persona se va.
4. *Migración de datos* (maestros de clientes, productos, saldos iniciales): planificar cargas de prueba y conciliar saldos con contabilidad antes de salir a producción.
5. *Plazo*: salida por fases (contabilidad y facturación primero, luego inventario/logística). Paralelo de un mes con el sistema actual.
6. *Costos de licencias*: Enterprise cobra por usuario; con 35 usuarios es razonable frente al costo de desarrollar y mantener un sistema propio, pero hay que presupuestarlo.
