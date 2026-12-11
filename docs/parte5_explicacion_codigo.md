# Parte 5: explicación del código

Las rutas son relativas a la raíz del proyecto y los números de línea corresponden a la versión entregada.

## 1. Conexión del backend con la base de datos

**Librería.** `sqlite3`, de la librería estándar de Python, sin ORM. Así las consultas SQL quedan visibles en el código y no hay dependencias extra.

**Dónde se configura.** `backend/app/config.py` línea 14: `DB_PATH` se lee de la variable de entorno `SUDCORP_DB_PATH`; si no existe, usa `backend/datos/sudcorp.db`. En Docker vale `/datos/sudcorp.db` (definido en el `Dockerfile`), que es el volumen persistente `sudcorp_datos` del `docker-compose.yml`.

**Apertura.** `backend/app/db.py`, función `conectar()` (líneas 174–186):
1. Crea la carpeta del archivo si no existe.
2. `sqlite3.connect(...)` (línea 182) con `timeout=10`. `isolation_level=None` deja la conexión en modo autocommit para abrir las transacciones a mano. `check_same_thread=False` hace falta porque FastAPI puede crear la dependencia en un hilo y ejecutar el endpoint en otro; la conexión es de una sola petición y nunca se comparte.
3. `row_factory = sqlite3.Row`, para leer columnas por nombre.
4. `PRAGMA foreign_keys = ON` y `busy_timeout`.

**Creación de tablas.** `inicializar_bd()` (líneas 189–195) ejecuta `ESQUEMA` con `executescript` (línea 192, `CREATE TABLE IF NOT EXISTS`, idempotente) y agrega con `_agregar_columna()` (líneas 198–201) las columnas nuevas a bases creadas con versiones anteriores, como la del volumen de Docker. La llama `ciclo_de_vida()` en `backend/app/main.py` líneas 30–34, que FastAPI ejecuta una vez al arrancar (`lifespan`, línea 57). Con `SUDCORP_CARGAR_DATOS_INICIALES=1` (activado en `docker-compose.yml`), `cargar_datos_iniciales()` (líneas 37–54) concilia además los CSV de `data/` si la base no tiene ningún lote.

**Tablas y campos** (`backend/app/db.py`, constante `ESQUEMA`, líneas 16–171):

| Tabla | Líneas | Campos principales |
|---|---|---|
| `lotes` | 17–27 | id, creado_en, origen (`carga`/`ejemplo`), archivo_facturas, archivo_pagos, filas leídas y válidas de cada archivo |
| `facturas` | 29–51 | id, **factura UNIQUE** (normalizada), factura_original, empresa, pais, cliente, moneda, monto (texto decimal exacto), fecha_emision, fecha_vencimiento (opcional), **estado** (CHECK con los 5 estados), motivo, notas, total_cobrado, total_comisiones, saldo_pendiente, exceso, linea_csv, lote_id, actualizado_en |
| `pagos` | 55–70 | id, **transaccion UNIQUE**, fecha, referencia (normalizada), referencia_original, moneda, monto, estado (CHECK aprobado/rechazado/reembolso), comision, origen (`csv`/`aviso`), linea_csv, lote_id, aviso_id, registrado_en |
| `avisos` | 74–88 | id, recibido_en, cuerpo crudo, firma_recibida, firma_valida, transaccion, referencia, **resultado** (CHECK Aceptado/Duplicado/Rechazado), motivo, estado_factura_anterior, estado_factura_nuevo, respuesta_json, ip_origen |
| `asientos` | 91–103 | id, aviso_id, transaccion, fecha, orden, cuenta, nombre_cuenta, debe, haber, moneda, glosa |
| `incidencias` | 105–114 | id, lote_id, archivo, linea, severidad (error/advertencia/info), codigo, mensaje, contenido |
| `tipos_cambio` | 118–122 (valores iniciales 167–170) | moneda (PK), unidades_por_usd, actualizado_en. Valores referenciales solo para la vista en USD; no intervienen en la conciliación |
| `recordatorios` | 125–140 | id, creado_en, tipo (cobro/pago), canal (teams/correo/whatsapp), cliente, contacto, pais, facturas_json, asunto, mensaje, estado (pendiente/enviado/error), detalle, intentos, actualizado_en. Un registro por destinatario |
| `parametros` | 143–154 | clave (PK), valor, actualizado_en. Plazo de crédito, días de aviso, días de gracia y tasa de interés por mora (valores iniciales 148–154) |
| `contactos` | 156–165 | clave (PK: `cliente:<nombre>` o `empresa:<nombre>`), tipo (cliente/responsable), nombre, cargo, correo, telefono, teams, actualizado_en |

Los montos se guardan como texto (`"95.20"`) y se operan con `Decimal`, para no perder centavos por coma flotante.

**Cuándo se abre y se cierra.** Una conexión por petición HTTP. `obtener_conexion()` (`db.py` líneas 204–210) es una dependencia de FastAPI (`Conexion = Depends(obtener_conexion)`, `main.py` línea 58): abre la conexión, la entrega al endpoint con `yield` y en el `finally` llama a `con.close()` aunque haya error. Las escrituras usan `transaccion()` (`db.py` líneas 213–227): `BEGIN` (o `BEGIN IMMEDIATE` para tomar el bloqueo de escritura desde el inicio), `COMMIT` si todo sale bien y `ROLLBACK` si hay una excepción. Así una carga de CSV o un aviso nunca quedan a medias.

## 2. Recorrido de un aviso de pago

1. **Llega la petición.** `backend/app/main.py`, `recibir_aviso()` (líneas 159–172), ruta `POST /api/avisos`.
2. **Clave.** Línea 162: `config.obtener_clave_hmac()` (`config.py` líneas 36–39) lee `SUDCORP_HMAC_SECRET` del entorno en cada petición. Si falta, responde 503 y no procesa nada.
3. **Cuerpo crudo.** Línea 167: `await request.body()` obtiene los **bytes exactos**. No se usa un modelo de Pydantic antes de verificar, porque volver a serializar el JSON cambiaría espacios u orden y la firma dejaría de coincidir. Línea 168: rechaza cuerpos de más de 64 KB.
4. Línea 171: llama a `procesar_aviso(con, clave, cuerpo, X-Firma, ip)` en `backend/app/avisos.py` (líneas 106–191).
5. **Cálculo y comparación de la firma.** `avisos.py` línea 110 llama a `verificar_firma()` (líneas 39–44). Esta calcula `hmac.new(clave, cuerpo, hashlib.sha256).hexdigest()` en `calcular_firma()` (líneas 35–36) y lo compara con `X-Firma` usando `hmac.compare_digest` (línea 44), que tarda lo mismo acierte o falle (evita ataques de tiempo). Si no coincide (líneas 110–118): guarda en `avisos` un registro *Rechazado* con el motivo, dentro de una transacción, y responde **401**. No toca `pagos`, `facturas` ni `asientos`.
6. **Validación del contenido.** Línea 122: `validar_contenido()` (líneas 51–89) parsea el JSON con `Decimal`, exige `transaccion, referencia, moneda, monto, estado, fecha`, normaliza referencia, moneda y estado, y valida el monto. Si falla, guarda *Rechazado* y responde **422** (líneas 123–128).
7. **Transacción de escritura.** Línea 131: `with transaccion(con, inmediata=True)`. Lee la factura y su estado y saldo previos (líneas 132–134).
8. **Detección de duplicado.** Líneas 137–143: `INSERT INTO pagos`. Si la transacción ya existe, la restricción **UNIQUE** de `pagos.transaccion` lanza `sqlite3.IntegrityError` (línea 144). Ahí arma la respuesta *Duplicado*, la guarda en `avisos` y responde 200 (líneas 145–152). Como la restricción vive en el archivo SQLite, el duplicado se detecta aunque la aplicación se haya reiniciado, y también si la transacción vino antes en `pagos.csv`.
9. **Nuevo estado de la factura.** Línea 156: `recalcular_factura()` (`conciliacion.py` líneas 119–130) reevalúa la factura con todos sus pagos, incluido el nuevo, y hace `UPDATE facturas` con estado, motivo y totales.
10. **Asiento contable.** Línea 157: `generar_asiento()` (`contabilidad.py` líneas 36–69). En un pago aprobado: Debe *1.1.01.05 Bancos – pasarela* (neto de comisión), Debe *5.2.03.01 Comisiones* si hay comisión, Haber *1.1.02.01 Cuentas por cobrar clientes* hasta el saldo pendiente y Haber *2.1.04.01 Anticipos* por el exceso. Si no hay factura o la moneda no coincide, el haber va a *2.1.04.02 Cobros por identificar*. Un reembolso invierte el asiento; un rechazado no genera asiento.
11. **Guardado.** Líneas 179–190: inserta el aviso *Aceptado* en `avisos` con la respuesta completa, enlaza el pago con el aviso (`UPDATE pagos SET aviso_id`) e inserta cada línea en `asientos`. Al salir del `with` se hace `COMMIT`; si algo falla, `ROLLBACK` y no queda nada parcial.
12. **Respuesta.** `main.py` línea 172 devuelve el JSON con `resultado`, `motivo`, la factura (estado anterior → nuevo, cobrado y saldo) y `asiento` (cuenta, debe, haber).

## 3. Estado de una factura

Función `evaluar_factura()` en `backend/app/conciliacion.py` (líneas 51–111). Es una función pura: recibe la factura y la lista de pagos cuya referencia normalizada coincide (`pagos_de_factura()`, líneas 114–116). Los duplicados ya no existen en esa lista por la restricción UNIQUE.

1. Recorre los pagos ordenados por fecha (línea 71).
2. `rechazado` (líneas 74–77): no suma; se anota en notas y en `no_aplicadas`.
3. Moneda distinta a la de la factura (líneas 78–82): **no se aplica** y se agrega una observación con el motivo (por ejemplo, TX-90009 en USD para una factura en PEN).
4. `aprobado` (líneas 83–85): `cobrado += monto` y suma la comisión.
5. `reembolso` (líneas 86–89): `cobrado -= |monto|` (TX-90012 deja EC-001-001-000101 en 0).
6. Línea 92: si los reembolsos superan lo cobrado, se agrega una observación.
7. Líneas 95–96: `saldo = max(monto − cobrado, 0)` y `exceso = max(cobrado − monto, 0)`.
8. Decisión (líneas 98–108), en este orden:
   * hay observaciones → **Observada** (el motivo se une con `;`);
   * `cobrado == 0` → **Pendiente**;
   * `cobrado < monto` → **Pago parcial**;
   * `cobrado == monto` → **Pagada**;
   * en otro caso → **Pago en exceso**.

La comparación es exacta con `Decimal`. `recalcular_factura()` guarda el resultado en la tabla `facturas`. Se llama para todas las facturas al cargar los CSV (`recalcular_todas()`, dentro de `importar_lote()`, `conciliacion.py` línea 188) y para una factura al recibir un aviso.

## 4. Uso de IA

**Herramienta.** Claude Code (modelo Claude Opus de Anthropic), en la aplicación de escritorio, como asistente de programación en todas las partes: análisis del enunciado, backend, frontend, Docker y borradores de la documentación.

**Para qué se usó.**
* Analizar el enunciado y los datos para encontrar los “errores de archivo real”: transacción repetida (TX-90005), posible cobro doble (TX-90006/07), moneda distinta (TX-90009), referencia sin factura (TX-90010), referencia en minúsculas con espacio (TX-90011) y reembolso (TX-90012).
* Escribir el backend FastAPI, el frontend React + TypeScript, las pruebas `pytest` y el `Dockerfile`/`docker-compose.yml`.
* Redactar los borradores de las Partes 3 y 4.

**Qué se revisó, corrigió o cambió durante el desarrollo.**
1. **Firma del Aviso 3.** El texto del PDF muestra `CO-FE2047` por el corte de línea. Se calcularon las firmas de las variantes y se encontró que la firma publicada corresponde al JSON con `"monto":760000`, mientras el cuerpo trae `76000`. Se concluyó que el aviso fue alterado y debe rechazarse (`docs/evidencias/analisis_firma_aviso3.txt`).
2. **Conexión SQLite entre hilos.** Las primeras pruebas fallaban con `SQLite objects created in a thread can only be used in that same thread`, porque FastAPI resuelve la dependencia en un hilo y ejecuta el endpoint en otro. Se agregó `check_same_thread=False`, documentando que la conexión es de una sola petición.
3. **Línea partida del PDF.** La primera versión solo unía filas con menos columnas. El caso real (`2026-11-` + `05`) tiene las 7 columnas en la primera línea, así que se amplió la regla y se agregó la prueba `test_linea_partida_como_en_el_pdf`.
4. **Gráficos.** La primera versión en SVG escalaba el texto y quedaba ilegible en pantallas angostas. Se rehízo con HTML/CSS y se cambiaron los colores de las series a tonos que pasan una validación de contraste y daltonismo (el morado institucional #2B1D61 es demasiado oscuro para barras).
5. **Orden de `resultado.csv`.** Se cambió para respetar el orden del archivo de facturas (`ORDER BY linea_csv`) en lugar de ordenar por país.
6. Se decidió y documentó cada ambigüedad (`docs/reglas_conciliacion.md`, sección 5) en lugar de aceptar supuestos implícitos.
