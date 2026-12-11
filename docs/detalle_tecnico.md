# Sudcorp · Detalle técnico

Versión extendida del README: arquitectura, resultados con los datos del enunciado, respuestas reales a los 3 avisos y funcionalidades. Para levantar la aplicación basta con el [README](../README.md).

Prueba técnica para Analista Senior de Desarrollo y Mantenimiento de Sistemas. Todos los datos son ficticios.

La aplicación concilia los cobros de una pasarela de pagos con las facturas de Sudcorp Ecuador, Sudcorp Colombia y Sudcorp Perú. Recibe avisos de pago firmados con HMAC-SHA256 y guarda todo en una base de datos SQLite persistente.

| Parte | Entregable | Dónde |
|---|---|---|
| 1 | Conciliador con carga de CSV, estados, pagos sin factura, totales por moneda y exportación | Pantalla **Conciliación** · `resultado.csv` |
| 2 | Endpoint `POST /api/avisos` con firma `X-Firma`, duplicados y asiento contable | Pantalla **Avisos de pago** · resultados más abajo |
| 3 | `docker-compose.yml` y respuestas de infraestructura | [`docs/parte3_infraestructura.md`](parte3_infraestructura.md) |
| 4 | Procedimientos de soporte | [`docs/parte4_soporte.md`](parte4_soporte.md) |
| 5 | Explicación del código (archivo, función y líneas) | [`docs/parte5_explicacion_codigo.md`](parte5_explicacion_codigo.md) |
| — | Reglas de normalización y ambigüedades resueltas | [`docs/reglas_conciliacion.md`](reglas_conciliacion.md) |

## Arquitectura

```
Navegador (React + TypeScript, Vite)  ──HTTP /api──►  FastAPI (Python 3.12, uvicorn)  ──sqlite3──►  SQLite (/datos/sudcorp.db)
                                                          ▲                                    volumen Docker "sudcorp_datos"
Pasarela de pagos ──POST /api/avisos + X-Firma───────────┘
```

* **Backend** (`backend/app/`)
  * `main.py`: rutas de la API y servidor del frontend compilado.
  * `db.py`: conexión y esquema.
  * `lectura_csv.py`: lectura y validación de los CSV.
  * `normalizacion.py`: reglas de normalización.
  * `conciliacion.py`: motor de estados y totales.
  * `avisos.py`: HMAC, duplicados y registro de avisos.
  * `contabilidad.py`: asientos contables.
  * `exportacion.py`: generación de CSV.
* **Frontend** (`frontend/src/`): menú lateral con Dashboard, Conciliación, Facturas, Pagos, Avisos de pago, Reportes y Configuración. Es responsive (en celular el menú se abre con un botón).
* **Una sola imagen Docker**: Node compila el frontend y Python lo sirve junto con la API en el puerto 8000. SQLite es una base embebida; su archivo vive en un volumen con nombre, por eso persiste entre reinicios.
* **Por qué este stack**: FastAPI permite leer el cuerpo crudo de la petición (necesario para verificar el HMAC), y SQLite no necesita un servidor de base de datos aparte. Así se puede revisar en menos de 10 minutos sin herramientas pagadas.

## Requisitos

* Opción A (recomendada): **Docker Desktop** (o Docker Engine) con Docker Compose v2.
* Opción B (sin Docker): **Python 3.12+** y **Node.js 20+**.

## Instalación y ejecución

### Opción A: Docker (un solo comando)

```powershell
Copy-Item .env.example .env
```

```powershell
docker compose up -d --build
```

Abrir **http://localhost:8000**. En Linux o macOS: `cp .env.example .env && docker compose up -d --build`.

`.env` contiene `SUDCORP_HMAC_SECRET=sudcorp-prueba-2026` (la clave publicada en el enunciado). La clave **no está en el código**: el backend la lee de esa variable de entorno (`backend/app/config.py`, `obtener_clave_hmac`). Si falta, `docker compose` se detiene con un mensaje claro.

### Opción B: local (Windows)

```powershell
Copy-Item .env.example .env
```

```powershell
powershell -ExecutionPolicy Bypass -File scripts\iniciar_local.ps1
```

El script crea el entorno virtual, instala dependencias, compila el frontend y levanta el servidor en http://127.0.0.1:8000.

### Pruebas automáticas (backend)

```powershell
cd backend; ..\.venv\Scripts\python -m pip install pytest httpx; ..\.venv\Scripts\python -m pytest -q
```

Resultado obtenido: `18 passed`. Cubren los estados y totales con los datos del enunciado, la línea partida, las filas inválidas, el archivo sin columnas, los 3 avisos, la persistencia del duplicado al recrear la app sobre el mismo archivo, la falta de clave y la exportación.

## Cómo usarla

### Cargar los CSV (Parte 1)

Con Docker, la primera vez que arranca con la base vacía la aplicación concilia sola `data/facturas.csv` y `data/pagos.csv` (variable `SUDCORP_CARGAR_DATOS_INICIALES=1` en `docker-compose.yml`; con `0` arranca vacía). Si la base ya tiene algún lote no se vuelve a cargar, así que los avisos recibidos se conservan entre reinicios. Después de **Reiniciar datos** en Configuración, el siguiente arranque vuelve a cargar los CSV.

1. Ir a **Conciliación**.
2. Elegir `facturas.csv` y `pagos.csv` (los originales del enunciado están en `data/`) y pulsar **Conciliar archivos**. El botón **Usar datos del enunciado** concilia directamente los archivos de `data/`.
3. Se muestran los totales por moneda (USD, COP y PEN por separado), el estado de cada factura con su motivo, los pagos sin factura y la validación de datos (filas excluidas, advertencias y normalizaciones).
4. **Exportar resultado.csv** descarga el resultado; también se puede descargar el CSV de pagos no asociados. En **Reportes** están además `totales_por_moneda.csv` y `avisos.csv`.

Equivalente por API: `curl.exe -F "facturas=@data/facturas.csv" -F "pagos=@data/pagos.csv" http://localhost:8000/api/conciliacion` y `curl.exe -o resultado.csv http://localhost:8000/api/exportar/resultado.csv`.

### Resultado de la conciliación con los datos originales

Archivo generado por la aplicación: [`resultado.csv`](../resultado.csv) (antes de recibir avisos). [`pagos_no_asociados.csv`](../pagos_no_asociados.csv) es opcional, y [`resultado_con_avisos.csv`](../resultado_con_avisos.csv) muestra el estado después de los 3 avisos.

| Factura | Estado | Por qué |
|---|---|---|
| EC-001-001-000101 | Pendiente | TX-90001 cobró 1.150,00 y TX-90012 lo reembolsó: neto 0 |
| EC-001-001-000102 | Pagada | TX-90002 + TX-90003 = 480,50 |
| EC-001-001-000103 | Pendiente | TX-90004 está rechazado: no cuenta |
| EC-001-001-000104 | Pendiente | Sin pagos (pasa a Pagada con el Aviso 1) |
| CO-FE-2045 | Pagada | TX-90005 viene repetida e idéntica: se cuenta una vez |
| CO-FE-2046 | Pago en exceso | TX-90006 y TX-90007 son transacciones distintas: 24.800.000 sobre 12.400.000 (advertencia de posible cobro doble) |
| CO-FE-2047 | Pendiente | Sin pagos |
| PE-F001-0331 | Pagada | TX-90008 |
| PE-F001-0332 | **Observada** | TX-90009 viene en USD y la factura está en PEN: el pago no se aplica |
| PE-F001-0333 | Pagada | TX-90011 con referencia `pe-f001-0333 ` normalizada |

Pago sin factura: **TX-90010** (PE-F001-0399, PEN 640,00).

| Moneda | Total cobrado | Total comisiones | Saldo pendiente | No aplicado |
|---|---:|---:|---:|---:|
| USD | 480,50 | 48,92 | 3.545,20 | 1.890,40 (TX-90009) |
| COP | 28.650.000 | 859.500 | 760.000 | — (exceso cobrado 12.400.000) |
| PEN | 14.900,00 | 447,00 | 1.890,40 | 640,00 (TX-90010) |

### Probar el endpoint (Parte 2)

* **Desde la interfaz**: en **Avisos de pago**, botones *Cargar Aviso 1/2/3* y luego **Enviar aviso**. El formulario envía el texto sin modificarlo.
* **Con curl** (script incluido, envía los 3 en orden):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\probar_avisos.ps1 -Url http://localhost:8000
```

Comando individual (los cuerpos exactos están en `data/avisos/aviso1.json` y `aviso3.json`, en una línea y sin salto final):

```powershell
curl.exe -X POST http://localhost:8000/api/avisos -H "Content-Type: application/json" -H "X-Firma: a8e551e20f83ae7355dda46020063f2bd25b8f89227ff51ca001c8a7f6d89c30" --data-binary "@data/avisos/aviso1.json"
```

`--data-binary` envía los bytes del archivo tal cual. Con `-d` curl podría alterar el contenido y la firma dejaría de coincidir.

### Respuestas reales a los 3 avisos

Enviados con `scripts\probar_avisos.ps1` (curl.exe) contra el contenedor levantado con `docker compose up -d --build`, después de cargar los CSV originales. Salida completa en [`docs/evidencias/validacion_docker.txt`](evidencias/validacion_docker.txt). El mismo resultado se obtuvo antes con el servidor local ([`validacion_local.txt`](evidencias/validacion_local.txt)).

**Aviso 1 → `HTTP 200` · Aceptado**
```json
{"resultado":"Aceptado","motivo":"Aviso válido y registrado. Factura EC-001-001-000104: Pendiente -> Pagada.","transaccion":"TX-90013",
 "factura":{"numero":"EC-001-001-000104","cliente":"Distribuidora Sierra","estado_anterior":"Pendiente","estado_nuevo":"Pagada","total_cobrado":"95.20","saldo_pendiente":"0.00", "...":"..."},
 "asiento":[{"cuenta":"1.1.01.05","nombre_cuenta":"Bancos - Fondos en pasarela de pagos","debe":"95.20","haber":"0.00","glosa":"Cobro TX-90013 por pasarela"},
            {"cuenta":"1.1.02.01","nombre_cuenta":"Cuentas por cobrar clientes","debe":"0.00","haber":"95.20","glosa":"Cancela factura EC-001-001-000104 - Distribuidora Sierra"}],
 "aviso_id":1}
```

| Cuenta | Debe | Haber |
|---|---:|---:|
| 1.1.01.05 Bancos – Fondos en pasarela de pagos | 95,20 | |
| 1.1.02.01 Cuentas por cobrar clientes (EC-001-001-000104) | | 95,20 |

**Aviso 2 → `HTTP 200` · Duplicado**
```json
{"resultado":"Duplicado","motivo":"La transacción TX-90013 ya fue procesada (un aviso anterior, 2026-12-10T22:45:38+00:00); no se aplica otra vez.","transaccion":"TX-90013","factura":{"numero":"EC-001-001-000104","estado_actual":"Pagada"},"aviso_id":2}
```

**Aviso 3 → `HTTP 401` · Rechazado**
```json
{"resultado":"Rechazado","motivo":"Firma inválida: el HMAC-SHA256 del cuerpo recibido no coincide con X-Firma (contenido alterado o clave distinta)","aviso_id":3}
```
La firma publicada corresponde al mismo JSON con `"monto":760000`, pero el cuerpo dice `76000`: el contenido fue alterado ([`docs/evidencias/analisis_firma_aviso3.txt`](evidencias/analisis_firma_aviso3.txt)). No se registró ningún pago y CO-FE-2047 sigue Pendiente. El intento sí queda en la bitácora de avisos con resultado *Rechazado*.

**Persistencia tras reiniciar**: se ejecutó `docker compose down` (sin `-v`), que elimina el contenedor, y luego `docker compose up -d`. Al reenviar el Aviso 1 la respuesta fue `Duplicado` (aviso 4); EC-001-001-000104 seguía `Pagada` y la base conservaba 10 facturas, 13 pagos, 4 avisos y 2 líneas de asiento. El duplicado lo detecta la restricción `UNIQUE` de `pagos.transaccion` en el archivo SQLite del volumen `sudcorp_datos`, no la memoria del proceso.

### Repetir la verificación de persistencia con Docker

```powershell
docker compose up -d --build
```
Luego cargar los CSV, ejecutar `scripts\probar_avisos.ps1` y después:
```powershell
docker compose down
```
```powershell
docker compose up -d
```
Reenviar el Aviso 1: debe responder `Duplicado`, y el Dashboard debe mostrar los mismos datos. (`docker compose down -v` sí borraría el volumen.)

## Funcionalidades

**Completas**
* Carga de `facturas.csv` y `pagos.csv` desde un formulario (multipart) o desde los archivos del enunciado.
* Validación previa: columnas, tipos, fechas, monedas, estados, filas repetidas, líneas partidas, separador `,`/`;` y codificación. Las filas con error se excluyen y se informan.
* Normalización de referencias (espacios y mayúsculas), con el valor original conservado.
* Estados Pagada, Pago parcial, Pendiente, Pago en exceso y Observada, con motivo. Solo cuentan los aprobados; los reembolsos restan; los rechazados no cuentan; un pago en otra moneda no se aplica.
* Una transacción se cuenta una sola vez (CSV y avisos), garantizado por `UNIQUE` en la base.
* Pagos sin factura; totales por moneda sin mezclar (cobrado, comisiones, saldo pendiente, neto, exceso y no aplicado).
* Exportación de `resultado.csv`, `pagos_no_asociados.csv`, `totales_por_moneda.csv` y `avisos.csv`.
* Endpoint de avisos con HMAC-SHA256 sobre el cuerpo crudo, comparación en tiempo constante, clave desde variable de entorno, resultados Aceptado/Duplicado/Rechazado, actualización del estado de la factura, asiento contable que cuadra y bitácora persistente de cada aviso.
* Dashboard con KPIs y gráficos; pantallas de Facturas (filtros y detalle con pagos y asientos), Pagos (filtros y tratamiento de cada pago) y Configuración (estado de la clave, plan de cuentas, tipos de cambio, reglas y reinicio de datos con confirmación).
* Totales por moneda con selector **Moneda local / Dólares (USD) / Ambas**. La vista en USD usa tipos de cambio **referenciales** editables en Configuración y muestra un consolidado del grupo. Los totales oficiales siguen en la moneda de cada factura.
* Avisos de pago con guía de uso, botón para probar los 3 avisos del enunciado en orden, copia del comando curl y resaltado del aviso nuevo en la bitácora.
* Reportes gráficos: avance de cobro por empresa (en %), estados por empresa, antigüedad del saldo pendiente por tramos, comisiones sobre el monto bruto aprobado, facturas que requieren seguimiento y descargas CSV.
* **Filtro por país** (Todos los países / Ecuador / Colombia / Perú) en todas las tablas: Dashboard, Totales por moneda, Estado de facturas, Pagos sin factura, Validación de datos, Facturas, Pagos, bitácora de avisos, Reportes y recordatorios. Cada tabla tiene su propio filtro y sus indicadores se recalculan con lo filtrado. La API acepta `?pais=EC|CO|PE` en `/api/conciliacion`, `/api/totales`, `/api/facturas`, `/api/pagos`, `/api/avisos`, `/api/dashboard` y `/api/recordatorios`.
* **Recordatorios de cobro** en el Dashboard por Microsoft Teams, correo electrónico o WhatsApp: elección del canal, selección de clientes con saldo (con filtro por país), contacto por destinatario, plantilla con `{cliente}`, `{facturas}` y `{saldo}` y vista previa, confirmación previa e historial con estado **pendiente / enviado / error** y reintento. **Ningún canal está integrado todavía**: cada recordatorio queda registrado como *pendiente*. Para integrar un canal solo hay que implementar su adaptador `enviar` en `backend/app/recordatorios.py`; la tabla, el endpoint y la interfaz no cambian.
* **Recordatorios de cobro y de pago** (selector en la misma sección): *cobro* va a los clientes con facturas pendientes; *pago* va al responsable interno de cada empresa (configurable en Configuración) con sus facturas pendientes y las obligaciones de la empresa (devolver cobros en exceso e identificar pagos sin factura). Cada destinatario muestra sus facturas asociadas, la fecha de vencimiento, los intereses y el total. Los contactos válidos se guardan para el siguiente envío.
* **Alertas de vencimiento e intereses** en el Dashboard y en Facturas: próximas a vencer, próximas sin ningún pago, vencen hoy, vencidas (en periodo de gracia) y con intereses, con mensaje descriptivo, intereses y total a pagar. El vencimiento sale de la columna opcional `fecha_vencimiento` del CSV o de la emisión + plazo de crédito. Plazo, días de aviso, días de gracia y tasa de mora se editan en Configuración (valores iniciales referenciales: 30 días, 5 días, 3 días y 1,5 % mensual). El contenedor usa la zona horaria `America/Guayaquil` (UTC-5) para la fecha de hoy.
* **Exportación en Excel (.xlsx), PDF y CSV** de todos los reportes, desde cada módulo, respetando el filtro de país: resultado, totales por moneda, vencimientos e intereses, pagos, pagos no asociados, bitácora de avisos e historial de recordatorios. Endpoint: `GET /api/exportar/<reporte>.<xlsx|pdf|csv>?pais=EC|CO|PE` (con `&ver=true` el navegador muestra el archivo en lugar de descargarlo). Los archivos se generan con la librería estándar de Python, sin dependencias nuevas. `resultado.csv` conserva las columnas de la entrega.
* **Modos de visualización**: tablas con filtros y búsqueda (Facturas, Pagos, bitácora de avisos, alertas), vista de tabla o de tarjetas en Facturas, gráficos en Reportes (incluida la situación de vencimiento), indicadores en Dashboard, Facturas y Pagos, y detalle de cada factura con pagos, asientos, vencimiento e intereses.
* Dockerfile multietapa, `docker-compose.yml` con volumen persistente y healthcheck, y usuario sin privilegios en el contenedor.

**Pendientes o fuera de alcance**
* La aplicación no tiene autenticación de usuarios (el enunciado no la pide). En la Parte 3 se explica cómo se protegería en producción.
* El plan de cuentas es simplificado y ficticio. Los asientos se muestran y se guardan como “asiento que se registraría”, sin integrarse con un sistema contable.
* Los pagos del CSV no generan asiento: el enunciado pide asiento solo para los avisos.
* No se publicó en internet.

## Herramientas de IA

Se usó **Claude Code** (Claude Opus, de Anthropic) para analizar el enunciado, programar el backend, el frontend y Docker, y redactar los borradores de la documentación. El detalle de qué se revisó y corrigió está en la [Parte 5, punto 4](parte5_explicacion_codigo.md#4-uso-de-ia).

## Estructura

```
backend/app/        API FastAPI (ver Arquitectura)
backend/tests/      pruebas pytest
frontend/src/       React + TypeScript (pages/, components/)
data/               facturas.csv, pagos.csv y avisos/ originales del enunciado (sin modificar)
docs/               Partes 3, 4 y 5, reglas y evidencias de validación
scripts/            probar_avisos.ps1/.sh, iniciar_local.ps1
resultado.csv       generado por la aplicación
Dockerfile, docker-compose.yml, .env.example
```
