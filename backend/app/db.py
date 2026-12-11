"""Conexión a SQLite con la librería estándar sqlite3 y creación del esquema.

- conectar(): abre una conexión nueva al archivo indicado en config.DB_PATH.
- obtener_conexion(): dependencia de FastAPI; abre una conexión por petición
  y la cierra siempre al terminar (bloque finally).
- transaccion(): BEGIN/COMMIT explícitos, con ROLLBACK si algo falla.
"""
import sqlite3
from contextlib import closing, contextmanager
from typing import Iterator

from . import config

ESTADOS_FACTURA = ("Pagada", "Pago parcial", "Pendiente", "Pago en exceso", "Observada")

ESQUEMA = """
CREATE TABLE IF NOT EXISTS lotes (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    creado_en         TEXT    NOT NULL,
    origen            TEXT    NOT NULL CHECK (origen IN ('carga', 'ejemplo')),
    archivo_facturas  TEXT    NOT NULL,
    archivo_pagos     TEXT    NOT NULL,
    facturas_leidas   INTEGER NOT NULL,
    facturas_validas  INTEGER NOT NULL,
    pagos_leidos      INTEGER NOT NULL,
    pagos_validos     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS facturas (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    factura           TEXT    NOT NULL UNIQUE,      -- número normalizado
    factura_original  TEXT    NOT NULL,
    empresa           TEXT    NOT NULL,
    pais              TEXT    NOT NULL,
    cliente           TEXT    NOT NULL,
    moneda            TEXT    NOT NULL,
    monto             TEXT    NOT NULL,             -- decimal guardado como texto exacto
    fecha_emision     TEXT    NOT NULL,
    fecha_vencimiento TEXT    NOT NULL DEFAULT '',   -- opcional en el CSV; si falta se usa el plazo de crédito
    estado            TEXT    NOT NULL DEFAULT 'Pendiente'
                      CHECK (estado IN ('Pagada', 'Pago parcial', 'Pendiente', 'Pago en exceso', 'Observada')),
    motivo            TEXT    NOT NULL DEFAULT '',
    notas             TEXT    NOT NULL DEFAULT '',
    total_cobrado     TEXT    NOT NULL DEFAULT '0.00',
    total_comisiones  TEXT    NOT NULL DEFAULT '0.00',
    saldo_pendiente   TEXT    NOT NULL DEFAULT '0.00',
    exceso            TEXT    NOT NULL DEFAULT '0.00',
    linea_csv         INTEGER,
    lote_id           INTEGER REFERENCES lotes(id),
    actualizado_en    TEXT
);

-- La restricción UNIQUE sobre transaccion es la que impide contar dos veces
-- un mismo pago, venga del CSV o de un aviso, incluso tras reiniciar.
CREATE TABLE IF NOT EXISTS pagos (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    transaccion         TEXT    NOT NULL UNIQUE,
    fecha               TEXT    NOT NULL,
    referencia          TEXT    NOT NULL,           -- normalizada
    referencia_original TEXT    NOT NULL,
    moneda              TEXT    NOT NULL,
    monto               TEXT    NOT NULL,
    estado              TEXT    NOT NULL CHECK (estado IN ('aprobado', 'rechazado', 'reembolso')),
    comision            TEXT    NOT NULL DEFAULT '0.00',
    origen              TEXT    NOT NULL CHECK (origen IN ('csv', 'aviso')),
    linea_csv           INTEGER,
    lote_id             INTEGER REFERENCES lotes(id),
    aviso_id            INTEGER REFERENCES avisos(id),
    registrado_en       TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_pagos_referencia ON pagos(referencia);

-- Bitácora de todos los avisos recibidos (aceptados, duplicados y rechazados).
CREATE TABLE IF NOT EXISTS avisos (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    recibido_en             TEXT    NOT NULL,
    cuerpo                  TEXT    NOT NULL,       -- cuerpo crudo tal como llegó
    firma_recibida          TEXT    NOT NULL DEFAULT '',
    firma_valida            INTEGER NOT NULL CHECK (firma_valida IN (0, 1)),
    transaccion             TEXT,
    referencia              TEXT,
    resultado               TEXT    NOT NULL CHECK (resultado IN ('Aceptado', 'Duplicado', 'Rechazado')),
    motivo                  TEXT    NOT NULL,
    estado_factura_anterior TEXT,
    estado_factura_nuevo    TEXT,
    respuesta_json          TEXT    NOT NULL,
    ip_origen               TEXT
);
CREATE INDEX IF NOT EXISTS ix_avisos_transaccion ON avisos(transaccion);

CREATE TABLE IF NOT EXISTS asientos (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    aviso_id      INTEGER NOT NULL REFERENCES avisos(id),
    transaccion   TEXT    NOT NULL,
    fecha         TEXT    NOT NULL,
    orden         INTEGER NOT NULL,
    cuenta        TEXT    NOT NULL,
    nombre_cuenta TEXT    NOT NULL,
    debe          TEXT    NOT NULL,
    haber         TEXT    NOT NULL,
    moneda        TEXT    NOT NULL,
    glosa         TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS incidencias (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    lote_id    INTEGER NOT NULL REFERENCES lotes(id) ON DELETE CASCADE,
    archivo    TEXT    NOT NULL,
    linea      INTEGER,
    severidad  TEXT    NOT NULL CHECK (severidad IN ('error', 'advertencia', 'info')),
    codigo     TEXT    NOT NULL,
    mensaje    TEXT    NOT NULL,
    contenido  TEXT    NOT NULL DEFAULT ''
);

-- Tipos de cambio REFERENCIALES (editables) solo para la vista consolidada en USD.
-- Los totales oficiales siempre se muestran en la moneda de cada factura.
CREATE TABLE IF NOT EXISTS tipos_cambio (
    moneda           TEXT PRIMARY KEY,
    unidades_por_usd TEXT NOT NULL,
    actualizado_en   TEXT NOT NULL
);
-- Recordatorios de cobro (uno por destinatario). Los canales aún no están
-- integrados: quedan en estado 'pendiente' hasta conectar cada proveedor.
CREATE TABLE IF NOT EXISTS recordatorios (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    creado_en      TEXT    NOT NULL,
    tipo           TEXT    NOT NULL DEFAULT 'cobro' CHECK (tipo IN ('cobro', 'pago')),
    canal          TEXT    NOT NULL CHECK (canal IN ('teams', 'correo', 'whatsapp')),
    cliente        TEXT    NOT NULL,
    contacto       TEXT    NOT NULL,
    pais           TEXT    NOT NULL DEFAULT '',
    facturas_json  TEXT    NOT NULL DEFAULT '[]',
    asunto         TEXT    NOT NULL DEFAULT '',
    mensaje        TEXT    NOT NULL,
    estado         TEXT    NOT NULL CHECK (estado IN ('pendiente', 'enviado', 'error')),
    detalle        TEXT    NOT NULL DEFAULT '',
    intentos       INTEGER NOT NULL DEFAULT 1,
    actualizado_en TEXT    NOT NULL
);

-- Parámetros de vencimiento e intereses (editables en Configuración).
CREATE TABLE IF NOT EXISTS parametros (
    clave          TEXT PRIMARY KEY,
    valor          TEXT NOT NULL,
    actualizado_en TEXT NOT NULL
);
INSERT OR IGNORE INTO parametros (clave, valor, actualizado_en) VALUES
    ('plazo_credito_dias', '30', datetime('now')),
    ('dias_aviso', '5', datetime('now')),
    ('dias_gracia', '3', datetime('now')),
    ('tasa_interes_mensual', '1.5', datetime('now'));

-- Contactos de clientes (recordatorios de cobro) y responsables internos de
-- cada empresa (recordatorios de pago). clave = 'cliente:<nombre>' o 'empresa:<nombre>'.
CREATE TABLE IF NOT EXISTS contactos (
    clave          TEXT PRIMARY KEY,
    tipo           TEXT NOT NULL CHECK (tipo IN ('cliente', 'responsable')),
    nombre         TEXT NOT NULL DEFAULT '',
    cargo          TEXT NOT NULL DEFAULT '',
    correo         TEXT NOT NULL DEFAULT '',
    telefono       TEXT NOT NULL DEFAULT '',
    teams          TEXT NOT NULL DEFAULT '',
    actualizado_en TEXT NOT NULL
);

INSERT OR IGNORE INTO tipos_cambio (moneda, unidades_por_usd, actualizado_en) VALUES
    ('USD', '1', datetime('now')),
    ('COP', '4000', datetime('now')),
    ('PEN', '3.75', datetime('now'));
"""


def conectar() -> sqlite3.Connection:
    """Abre una conexión nueva al archivo SQLite configurado."""
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    # isolation_level=None: modo autocommit; las transacciones se abren a mano
    # con BEGIN en transaccion(), así queda explícito qué se confirma y cuándo.
    # check_same_thread=False: FastAPI puede abrir la dependencia en un hilo y
    # ejecutar el endpoint en otro; la conexión es de UNA petición y se usa en
    # secuencia, nunca compartida entre peticiones.
    con = sqlite3.connect(config.DB_PATH, timeout=10, isolation_level=None, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    con.execute("PRAGMA busy_timeout = 10000")
    return con


def inicializar_bd() -> None:
    """Crea las tablas si no existen. Se llama una vez al arrancar la API."""
    with closing(conectar()) as con:
        con.executescript(ESQUEMA)
        # Migraciones de bases creadas con versiones anteriores (el volumen de Docker conserva el archivo).
        _agregar_columna(con, "facturas", "fecha_vencimiento", "TEXT NOT NULL DEFAULT ''")
        _agregar_columna(con, "recordatorios", "tipo", "TEXT NOT NULL DEFAULT 'cobro' CHECK (tipo IN ('cobro', 'pago'))")


def _agregar_columna(con: sqlite3.Connection, tabla: str, columna: str, definicion: str) -> None:
    columnas = {r["name"] for r in con.execute(f"PRAGMA table_info({tabla})").fetchall()}
    if columna not in columnas:
        con.execute(f"ALTER TABLE {tabla} ADD COLUMN {columna} {definicion}")


def obtener_conexion() -> Iterator[sqlite3.Connection]:
    """Dependencia de FastAPI: una conexión por petición, cerrada al final."""
    con = conectar()
    try:
        yield con
    finally:
        con.close()


@contextmanager
def transaccion(con: sqlite3.Connection, inmediata: bool = False) -> Iterator[sqlite3.Connection]:
    """BEGIN ... COMMIT; si ocurre una excepción hace ROLLBACK y la relanza.

    inmediata=True usa BEGIN IMMEDIATE, que toma el bloqueo de escritura desde
    el inicio y evita que dos avisos simultáneos se intercalen.
    """
    con.execute("BEGIN IMMEDIATE" if inmediata else "BEGIN")
    try:
        yield con
    except BaseException:
        con.execute("ROLLBACK")
        raise
    else:
        con.execute("COMMIT")
