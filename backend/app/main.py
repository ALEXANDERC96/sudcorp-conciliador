"""API FastAPI del conciliador Sudcorp y servidor del frontend compilado."""
import json
import sqlite3
from contextlib import asynccontextmanager
from decimal import Decimal, InvalidOperation

from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import config
from .avisos import procesar_aviso
from .conciliacion import (
    importar_lote, incidencias_lote, listar_facturas, listar_pagos, pagos_de_factura, pagos_no_asociados,
    totales_por_moneda, ultimo_lote,
)
from .contabilidad import CUENTAS
from .db import inicializar_bd, obtener_conexion, transaccion
from .exportacion import avisos_csv, no_asociados_csv, resultado_csv, totales_csv
from .lectura_csv import ErrorArchivo
from .normalizacion import normalizar_moneda


@asynccontextmanager
async def ciclo_de_vida(_: FastAPI):
    inicializar_bd()
    yield


app = FastAPI(title="Sudcorp - Conciliador de cobros", version="1.0.0", lifespan=ciclo_de_vida)
Conexion = Depends(obtener_conexion)


# ------------------------------------------------------------------ Parte 1

def _respuesta_conciliacion(con: sqlite3.Connection) -> dict:
    lote = ultimo_lote(con)
    return {
        "lote": lote,
        "facturas": listar_facturas(con),
        "totales": totales_por_moneda(con),
        "no_asociados": pagos_no_asociados(con),
        "incidencias": incidencias_lote(con, lote["id"]) if lote else [],
    }


async def _leer_subida(archivo: UploadFile, nombre: str) -> bytes:
    contenido = await archivo.read(config.MAX_BYTES_CSV + 1)
    if len(contenido) > config.MAX_BYTES_CSV:
        raise HTTPException(413, f"{nombre} supera el tamaño máximo de 5 MB")
    return contenido


@app.post("/api/conciliacion")
async def conciliar(facturas: UploadFile = File(...), pagos: UploadFile = File(...), con=Conexion):
    """Recibe facturas.csv y pagos.csv del formulario, valida, guarda y concilia."""
    f_bytes = await _leer_subida(facturas, "facturas")
    p_bytes = await _leer_subida(pagos, "pagos")
    try:
        importar_lote(con, f_bytes, p_bytes, facturas.filename or "facturas.csv",
                      pagos.filename or "pagos.csv", origen="carga")
    except ErrorArchivo as e:
        raise HTTPException(422, str(e)) from None
    return _respuesta_conciliacion(con)


@app.post("/api/conciliacion/ejemplo")
def conciliar_ejemplo(con=Conexion):
    """Concilia los archivos originales del enunciado incluidos en /data."""
    ruta_f = config.DATOS_EJEMPLO_DIR / "facturas.csv"
    ruta_p = config.DATOS_EJEMPLO_DIR / "pagos.csv"
    if not ruta_f.exists() or not ruta_p.exists():
        raise HTTPException(404, "No se encontraron los archivos de ejemplo en la carpeta data/")
    try:
        importar_lote(con, ruta_f.read_bytes(), ruta_p.read_bytes(), "facturas.csv", "pagos.csv", origen="ejemplo")
    except ErrorArchivo as e:
        raise HTTPException(422, str(e)) from None
    return _respuesta_conciliacion(con)


@app.get("/api/conciliacion")
def ver_conciliacion(con=Conexion):
    return _respuesta_conciliacion(con)


@app.get("/api/facturas")
def facturas(con=Conexion):
    return listar_facturas(con)


@app.get("/api/facturas/{numero}")
def detalle_factura(numero: str, con=Conexion):
    fila = con.execute("SELECT * FROM facturas WHERE factura = ?", (numero,)).fetchone()
    if fila is None:
        raise HTTPException(404, f"No existe la factura {numero}")
    pagos = [dict(p) for p in pagos_de_factura(con, numero)]
    asientos = [dict(a) for a in con.execute(
        """SELECT a.* FROM asientos a JOIN pagos p ON p.aviso_id = a.aviso_id
           WHERE p.referencia = ? ORDER BY a.aviso_id, a.orden""", (numero,)).fetchall()]
    return {"factura": dict(fila), "pagos": pagos, "asientos": asientos}


@app.get("/api/pagos")
def pagos(con=Conexion):
    return listar_pagos(con)


# ------------------------------------------------------------------ Parte 2

@app.post("/api/avisos")
async def recibir_aviso(request: Request, con=Conexion):
    """Endpoint de la pasarela. Cuerpo: JSON crudo. Encabezado: X-Firma (HMAC-SHA256 hex)."""
    clave = config.obtener_clave_hmac()
    if clave is None:
        return JSONResponse({"resultado": "Rechazado",
                             "motivo": f"Servicio no configurado: falta la variable {config.NOMBRE_VARIABLE_CLAVE}"},
                            status_code=503)
    cuerpo = await request.body()  # bytes exactos: la firma se calcula sobre esto
    if len(cuerpo) > config.MAX_BYTES_AVISO:
        return JSONResponse({"resultado": "Rechazado", "motivo": "Cuerpo demasiado grande"}, status_code=413)
    ip = request.client.host if request.client else None
    resultado = procesar_aviso(con, clave, cuerpo, request.headers.get("X-Firma"), ip)
    return JSONResponse(resultado.respuesta, status_code=resultado.http_status)


@app.get("/api/avisos")
def listar_avisos(con=Conexion):
    filas = con.execute("SELECT * FROM avisos ORDER BY id DESC").fetchall()
    salida = []
    for a in filas:
        d = dict(a)
        d["respuesta"] = json.loads(d.pop("respuesta_json"))
        salida.append(d)
    return salida


@app.get("/api/asientos")
def listar_asientos(con=Conexion):
    return [dict(a) for a in con.execute("SELECT * FROM asientos ORDER BY aviso_id, orden").fetchall()]


# ------------------------------------------------------------------ Reportes y dashboard

def _descarga(contenido: bytes, nombre: str) -> Response:
    return Response(contenido, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{nombre}"'})


@app.get("/api/exportar/resultado.csv")
def exportar_resultado(con=Conexion):
    return _descarga(resultado_csv(con), "resultado.csv")


@app.get("/api/exportar/pagos_no_asociados.csv")
def exportar_no_asociados(con=Conexion):
    return _descarga(no_asociados_csv(con), "pagos_no_asociados.csv")


@app.get("/api/exportar/totales_por_moneda.csv")
def exportar_totales(con=Conexion):
    return _descarga(totales_csv(con), "totales_por_moneda.csv")


@app.get("/api/exportar/avisos.csv")
def exportar_avisos(con=Conexion):
    return _descarga(avisos_csv(con), "avisos.csv")


@app.get("/api/dashboard")
def dashboard(con=Conexion):
    facturas = con.execute("SELECT estado, empresa, moneda, monto, saldo_pendiente FROM facturas").fetchall()
    por_estado: dict[str, int] = {}
    por_empresa: dict[str, dict] = {}
    for f in facturas:
        por_estado[f["estado"]] = por_estado.get(f["estado"], 0) + 1
        e = por_empresa.setdefault(f["empresa"], {"empresa": f["empresa"], "moneda": f["moneda"],
                                                  "facturas": 0, "con_saldo": 0})
        e["facturas"] += 1
        if f["estado"] in ("Pendiente", "Pago parcial", "Observada"):
            e["con_saldo"] += 1
    avisos = {r["resultado"]: r["n"] for r in con.execute(
        "SELECT resultado, COUNT(*) AS n FROM avisos GROUP BY resultado").fetchall()}
    lote = ultimo_lote(con)
    incid = incidencias_lote(con, lote["id"]) if lote else []
    return {
        "lote": lote,
        "total_facturas": len(facturas),
        "por_estado": por_estado,
        "por_empresa": sorted(por_empresa.values(), key=lambda x: x["empresa"]),
        "totales": totales_por_moneda(con),
        "avisos": avisos,
        "pagos_no_asociados": len(pagos_no_asociados(con)),
        "incidencias": {s: sum(1 for i in incid if i["severidad"] == s) for s in ("error", "advertencia", "info")},
    }


# ------------------------------------------------------------------ Configuración

@app.get("/api/salud")
def salud(con=Conexion):
    con.execute("SELECT 1").fetchone()
    return {"estado": "ok", "base_de_datos": "ok"}


@app.get("/api/configuracion")
def ver_configuracion(con=Conexion):
    conteos = {t: con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
               for t in ("facturas", "pagos", "avisos", "asientos", "lotes", "incidencias")}
    return {
        "version": app.version,
        "base_de_datos": str(config.DB_PATH),
        "tamano_bd_bytes": config.DB_PATH.stat().st_size if config.DB_PATH.exists() else 0,
        "clave_hmac_configurada": config.obtener_clave_hmac() is not None,
        "variable_clave": config.NOMBRE_VARIABLE_CLAVE,
        "monedas": list(config.MONEDAS_CONOCIDAS),
        "conteos": conteos,
        "cuentas": [{"clave": k, "codigo": v[0], "nombre": v[1]} for k, v in CUENTAS.items()],
    }


@app.get("/api/tipos-cambio")
def ver_tipos_cambio(con=Conexion):
    return [{"moneda": r["moneda"], "unidades_por_usd": float(r["unidades_por_usd"]), "actualizado_en": r["actualizado_en"]}
            for r in con.execute("SELECT * FROM tipos_cambio ORDER BY moneda = 'USD' DESC, moneda").fetchall()]


class TiposCambio(BaseModel):
    tasas: dict[str, str]


@app.put("/api/tipos-cambio")
def guardar_tipos_cambio(cuerpo: TiposCambio, con=Conexion):
    """Guarda cuántas unidades de cada moneda equivalen a 1 USD (valores referenciales)."""
    limpias: dict[str, str] = {}
    for moneda, valor in cuerpo.tasas.items():
        try:
            codigo = normalizar_moneda(moneda)
            numero = Decimal(str(valor).strip().replace(",", "."))
        except (ValueError, InvalidOperation):
            raise HTTPException(422, f"Tipo de cambio inválido para {moneda}: '{valor}'") from None
        if codigo == "USD":
            continue  # USD siempre vale 1
        if not numero.is_finite() or numero <= 0:
            raise HTTPException(422, f"El tipo de cambio de {codigo} debe ser mayor que cero")
        limpias[codigo] = str(numero)
    with transaccion(con):
        for codigo, valor in limpias.items():
            con.execute("""INSERT INTO tipos_cambio (moneda, unidades_por_usd, actualizado_en) VALUES (?, ?, datetime('now'))
                           ON CONFLICT(moneda) DO UPDATE SET unidades_por_usd = excluded.unidades_por_usd,
                           actualizado_en = excluded.actualizado_en""", (codigo, valor))
    return ver_tipos_cambio(con)


class ConfirmacionReinicio(BaseModel):
    confirmacion: str


@app.post("/api/configuracion/reiniciar")
def reiniciar_datos(cuerpo: ConfirmacionReinicio, con=Conexion):
    """Borra todos los datos (útil para repetir la prueba). Exige escribir BORRAR."""
    if cuerpo.confirmacion != "BORRAR":
        raise HTTPException(400, "Para reiniciar escriba BORRAR en la confirmación")
    with transaccion(con, inmediata=True):
        for tabla in ("asientos", "pagos", "avisos", "facturas", "incidencias", "lotes"):
            con.execute(f"DELETE FROM {tabla}")
    return {"estado": "ok", "mensaje": "Se eliminaron todos los datos."}


# ------------------------------------------------------------------ Frontend (SPA)

if (config.FRONTEND_DIST / "assets").exists():
    app.mount("/assets", StaticFiles(directory=config.FRONTEND_DIST / "assets"), name="assets")


@app.get("/{ruta:path}", include_in_schema=False)
def frontend(ruta: str):
    if ruta.startswith("api/"):
        raise HTTPException(404, "Ruta de API inexistente")
    archivo = (config.FRONTEND_DIST / ruta).resolve()
    if ruta and archivo.is_file() and config.FRONTEND_DIST.resolve() in archivo.parents:
        return FileResponse(archivo)
    indice = config.FRONTEND_DIST / "index.html"
    if indice.exists():
        return FileResponse(indice)
    return JSONResponse({"mensaje": "API activa. El frontend no está compilado; ver README."})
