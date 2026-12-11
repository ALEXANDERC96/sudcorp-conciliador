"""Configuración leída de variables de entorno.

Ningún secreto vive en el código: la clave HMAC de la pasarela se lee de
SUDCORP_HMAC_SECRET en cada petición (ver obtener_clave_hmac).
"""
import os
from datetime import date
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROYECTO_DIR = BACKEND_DIR.parent

# Ruta del archivo SQLite. En Docker apunta al volumen persistente /datos.
DB_PATH = Path(os.environ.get("SUDCORP_DB_PATH", str(BACKEND_DIR / "datos" / "sudcorp.db")))

# Carpeta con el frontend compilado (React). Si no existe, solo se sirve la API.
FRONTEND_DIST = Path(os.environ.get("SUDCORP_FRONTEND_DIST", str(PROYECTO_DIR / "frontend" / "dist")))

# Carpeta con facturas.csv y pagos.csv del enunciado (botón "Usar datos del enunciado").
DATOS_EJEMPLO_DIR = Path(os.environ.get("SUDCORP_DATOS_EJEMPLO", str(PROYECTO_DIR / "data")))

# Si vale 1, al arrancar con la base vacía (sin ningún lote) se concilian los CSV
# del enunciado, para que la aplicación se abra con datos. docker-compose lo activa.
CARGAR_DATOS_INICIALES = os.environ.get("SUDCORP_CARGAR_DATOS_INICIALES", "0") == "1"

NOMBRE_VARIABLE_CLAVE = "SUDCORP_HMAC_SECRET"

# Tamaño máximo aceptado para el cuerpo de un aviso (protección básica).
MAX_BYTES_AVISO = 64 * 1024
# Tamaño máximo de cada CSV subido.
MAX_BYTES_CSV = 5 * 1024 * 1024

MONEDAS_CONOCIDAS = ("USD", "COP", "PEN")


def obtener_clave_hmac() -> bytes | None:
    """Devuelve la clave HMAC desde el entorno, o None si no está configurada."""
    valor = os.environ.get(NOMBRE_VARIABLE_CLAVE, "")
    return valor.encode("utf-8") if valor else None


def hoy() -> date:
    """Fecha de referencia para vencimientos. SUDCORP_FECHA_HOY (AAAA-MM-DD) permite fijarla en pruebas."""
    valor = os.environ.get("SUDCORP_FECHA_HOY", "")
    return date.fromisoformat(valor) if valor else date.today()