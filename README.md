# Sudcorp · Conciliador de cobros

Prueba técnica · Analista Senior de Desarrollo y Mantenimiento de Sistemas. Todos los datos son ficticios.

Concilia los cobros de una pasarela de pagos con las facturas de Sudcorp Ecuador, Colombia y Perú, y recibe avisos de pago firmados con HMAC-SHA256.

**Único requisito:** Docker Desktop abierto. No hace falta instalar Python ni Node.

## Levantar la aplicación (≈ 5 minutos)

**1. Descargar el proyecto**

```powershell
git clone https://github.com/ALEXANDERC96/sudcorp-conciliador.git
```

```powershell
cd sudcorp-conciliador
```

Sin Git: descargar el [ZIP](https://github.com/ALEXANDERC96/sudcorp-conciliador/archive/refs/heads/main.zip), descomprimirlo y abrir una terminal dentro de la carpeta.

**2. Crear el archivo de configuración** (contiene la clave de prueba publicada en el enunciado)

```powershell
Copy-Item .env.example .env
```

En macOS o Linux: `cp .env.example .env`

**3. Construir y levantar**

```powershell
docker compose up -d --build
```

La primera vez tarda unos minutos: descarga las imágenes base y compila.

**4. Abrir** http://localhost:8000

## Revisar la prueba (≈ 5 minutos)

| Parte | Qué hacer |
|---|---|
| **1. Conciliación** | Menú **Conciliación**: la conciliación ya aparece hecha, porque al arrancar por primera vez la aplicación carga sola `data/facturas.csv` y `data/pagos.csv`. Muestra el estado de cada factura, los pagos sin factura y los totales por moneda. El botón **CSV** descarga `resultado.csv`. Para repetirla: **Usar datos del enunciado** o subir los archivos. |
| **2. Avisos de pago** | Menú **Avisos de pago** → botón **Probar los 3 avisos del enunciado en orden**. Resultado esperado: Aviso 1 *Aceptado* (con su asiento contable), Aviso 2 *Duplicado* y Aviso 3 *Rechazado* (firma inválida). |
| **3 y 4** | [`docs/parte3_infraestructura.md`](docs/parte3_infraestructura.md) y [`docs/parte4_soporte.md`](docs/parte4_soporte.md) |
| **5. Explicación del código** | [`docs/parte5_explicacion_codigo.md`](docs/parte5_explicacion_codigo.md) |

También incluye: Dashboard con alertas de vencimiento e intereses, recordatorios de cobro y de pago, filtro por país y descarga de todos los reportes en Excel, PDF y CSV.

**Persistencia:** los datos se guardan en el volumen Docker `sudcorp_datos`. Tras `docker compose down` y `docker compose up -d`, reenviar el Aviso 1 responde *Duplicado*.

## Detener

```powershell
docker compose down
```

Para borrar también los datos: `docker compose down -v`. La próxima vez que se levante, la aplicación vuelve a cargar los CSV del enunciado.

## Si algo falla

| Mensaje | Solución |
|---|---|
| `Defina SUDCORP_HMAC_SECRET...` | Falta el paso 2 (archivo `.env`). |
| `port is already allocated` | El puerto 8000 está ocupado. Cambiar `"8000:8000"` por `"8080:8000"` en `docker-compose.yml` y abrir http://localhost:8080. |
| `Cannot connect to the Docker daemon` / `pipe/dockerDesktopLinuxEngine` | Abrir Docker Desktop y esperar a que indique que está en ejecución. |

## Más información

* [`docs/detalle_tecnico.md`](docs/detalle_tecnico.md): arquitectura, resultado esperado de la conciliación, respuestas reales de los 3 avisos y lista completa de funcionalidades.
* [`docs/reglas_conciliacion.md`](docs/reglas_conciliacion.md): reglas aplicadas y ambigüedades resueltas.
* Stack: FastAPI (Python 3.12) + SQLite y React + TypeScript, en una sola imagen Docker. Pruebas automáticas en `backend/tests`.
* Se usó Claude Code (Anthropic) como asistente de desarrollo; el detalle está en la Parte 5, punto 4.
