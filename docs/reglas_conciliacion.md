# Reglas de conciliación, normalización y decisiones ante ambigüedades

## 1. Normalización (`backend/app/normalizacion.py`)

| Dato | Regla | Ejemplo |
|---|---|---|
| `referencia` (pagos) y `factura` (facturas) | Unicode NFKC, guiones tipográficos (–, —, ‐) → `-`, se eliminan **todos** los espacios (extremos e internos) y se pasa a MAYÚSCULAS | `pe-f001-0333 ` → `PE-F001-0333` |
| `transaccion` | Igual que la referencia | ` tx-90001` → `TX-90001` |
| `moneda` | Sin espacios y en mayúsculas; debe ser un código de 3 letras | ` usd` → `USD` |
| `estado` | Sin espacios, minúsculas, sin tildes. Valores: `aprobado`, `rechazado`, `reembolso` (también se aceptan `aprobada`, `rechazada`, `reembolsado/a`) | `Aprobado ` → `aprobado` |
| Montos | `Decimal` exacto (sin errores de coma flotante), redondeado a 2 decimales. Se aceptan miles con coma o punto (`1,150.00`, `1.150,00`); con separador `;` se acepta coma decimal | `3850000` → `3850000.00` |
| Fechas | `AAAA-MM-DD`. `DD/MM/AAAA` se convierte y se deja advertencia | `05/11/2026` → `2026-11-05` |
| Encabezados | Sin tildes, minúsculas, espacios → `_`. El orden de columnas puede variar | `Transacción` → `transaccion` |
| Separador | Se detecta `,` o `;` en el encabezado | |
| Codificación | UTF-8 (con o sin BOM); si falla, Windows-1252 con advertencia | |

Los archivos originales (`data/facturas.csv`, `data/pagos.csv`) **no se modifican**: la normalización ocurre en memoria y en la base se guardan el valor original (`referencia_original`, `factura_original`) y el normalizado.

## 2. Validación previa (`backend/app/lectura_csv.py`)

* Archivo sin columnas obligatorias, vacío o sin facturas válidas → se rechaza completo (HTTP 422) y no se guarda nada.
* Cada fila se valida por separado. Una fila con errores se **excluye** y queda como incidencia de tipo *error* (archivo, línea, motivo y contenido). Errores: campo obligatorio vacío, número de columnas incorrecto, moneda inválida, monto no numérico, fecha inválida, estado desconocido, comisión negativa, pago aprobado con monto ≤ 0, reembolso con monto 0, factura repetida.
* **Línea partida**: si una fila queda incompleta y la línea siguiente completa exactamente las columnas esperadas, se unen y se deja advertencia. Pasa al copiar desde un PDF (en el enunciado, la fecha de `EC-001-001-000102` aparece como `2026-11-` + `05`). En `data/` la fila está entera; la prueba `test_linea_partida_como_en_el_pdf` comprueba el caso partido.
* **Transacción repetida idéntica** (TX-90005): se cuenta una sola vez y se deja advertencia.
* **Transacción repetida con datos distintos**: se conserva la primera aparición y la otra se excluye como *error* para revisión manual.
* **Posible cobro doble** (TX-90006 y TX-90007: distinta transacción, misma referencia, fecha, moneda y monto): **se cuentan ambas**, porque el enunciado identifica la transacción por su código y son dos códigos distintos. La factura queda en *Pago en exceso* y se deja advertencia para revisar con la pasarela.
* Reembolso con monto positivo: se toma como negativo, con advertencia.

## 3. Estado de cada factura (`evaluar_factura` en `backend/app/conciliacion.py`)

1. Los pagos `rechazado` no cuentan.
2. Pago en moneda distinta a la factura → **no se aplica** y la factura queda **Observada** con el motivo (TX-90009).
3. `aprobado` suma monto y comisión; `reembolso` resta |monto| (TX-90012 deja EC-001-001-000101 en 0).
4. Si los reembolsos dejan el cobrado en negativo → Observada.
5. Sin observaciones: cobrado = 0 → **Pendiente**; menor que el monto → **Pago parcial**; igual → **Pagada**; mayor → **Pago en exceso**.

La comparación es exacta con `Decimal` (no hay tolerancia de redondeo).

## 4. Totales por moneda (`totales_por_moneda`)

Nunca se suman montos de monedas distintas. Para USD, COP y PEN por separado:

* **Total cobrado**: pagos aplicados a facturas (aprobados menos reembolsos).
* **Total comisiones**: comisiones de esos mismos pagos aplicados.
* **Saldo pendiente por cobrar**: suma de `monto − cobrado` de cada factura (mínimo 0), incluidas las Observadas.
* Además se muestran el neto recibido (cobrado − comisiones), el exceso cobrado y, aparte, lo **no aplicado** (pagos sin factura o en otra moneda), que no se suma al cobrado.

## 5. Ambigüedades y cómo se resolvieron

| Ambigüedad | Decisión |
|---|---|
| Firma del Aviso 3 | La firma publicada corresponde al mismo JSON con `"monto":760000`; el cuerpo trae `76000`. Se rechaza porque el contenido fue alterado (ver `docs/evidencias/analisis_firma_aviso3.txt`). |
| “Rechazar y no registrar nada” frente a “guardar cada aviso y su resultado (… rechazado)” | Un aviso con firma inválida **no** crea pago ni cambia facturas o asientos, pero sí queda en la bitácora `avisos` con resultado *Rechazado*, como pide el punto 4. |
| Saltos de línea en el PDF (`EC-001-001-` / `000104`, `CO-FE-` / `2047`) | Son cortes de maquetación: el aviso se envía en una sola línea. La firma del Aviso 1 coincide con esa forma, lo que confirma la decisión. |
| HTTP del duplicado | 200 con `resultado: Duplicado`: la pasarela no debe reintentar. Firma inválida: 401. Contenido inválido con firma válida: 422. Sin clave configurada: 503. |
| Aviso válido de pago `rechazado` | Se registra la transacción (para detectar duplicados), resultado *Aceptado*, sin asiento y sin efecto en el cobrado. |
| Aviso de una referencia inexistente | *Aceptado*; el pago queda “sin factura” y el asiento va a “Cobros por identificar”. |
| Nueva carga de CSV | Reemplaza facturas y pagos del CSV anterior; conserva los pagos recibidos por aviso. Si el CSV trae una transacción ya recibida por aviso, no se cuenta dos veces. |
| Vista en dólares | El enunciado pide totales por moneda sin mezclarlas, y así se calculan y exportan. La vista “Dólares (USD)” y el consolidado son una ayuda visual con tipos de cambio referenciales (tabla `tipos_cambio`, editable en Configuración; valores iniciales 1 USD = 4000 COP y 3,75 PEN). No modifican la conciliación ni `resultado.csv`. |
| País de cada registro | Factura: columna `pais` del CSV. Pago o aviso: el país de su factura; si no tiene factura, el prefijo de la referencia (EC-, CO-, PE-). Así TX-90010 (PE-F001-0399, sin factura) aparece en Perú, y TX-90009 (en USD) aparece en Perú como no aplicado en USD. Las incidencias toman el país del número de factura que aparezca en la fila; si no hay ninguno, solo se ven en “Todos los países”. Regla en `backend/app/paises.py`. |
| Recordatorios sin integración | El pedido indica que el envío real dependerá de integraciones futuras. Por eso cada recordatorio se registra con estado *pendiente* y el motivo “integración pendiente”. Un contacto con formato inválido queda en *error*. El estado *enviado* solo se usará cuando exista el adaptador del canal. Los CSV no traen datos de contacto, así que el usuario escribe el contacto de cada cliente. |
| Fecha de vencimiento | Los CSV del enunciado no la traen. Se acepta una columna opcional `fecha_vencimiento`; si falta, vencimiento = emisión + plazo de crédito (parámetro editable, inicial 30 días). Una fecha de vencimiento anterior a la emisión excluye la fila. |
| Intereses por mora | No los define el enunciado. Se usa interés simple: saldo × tasa mensual × días vencidos / 30, solo cuando los días vencidos superan los días de gracia (inicial 1,5 % mensual y 3 días, editables). Es informativo: no modifica el estado de conciliación, el saldo pendiente ni `resultado.csv`. Se muestra como “intereses” y “total a pagar”. |
| Recordatorios de pago | Los datos de la prueba son cuentas por cobrar; no hay un archivo de facturas de proveedores. Por eso el recordatorio de pago va al responsable interno de cada empresa con las facturas pendientes de su empresa y las obligaciones que sí salen de los datos: devolver cobros en exceso (CO-FE-2046) e identificar pagos sin factura (TX-90010). Si más adelante se cargan facturas de proveedores, se agregan como otro tipo de ítem del mismo destinatario. |
| Comisión en el asiento | Los avisos del enunciado no traen comisión; si un aviso trae `comision`, se registra como gasto y el banco por el neto. |
