"""Reportes descargables (CSV, Excel y PDF).

Cada reporte arma un `Reporte` (título, columnas, filas) y formatos.py lo
escribe en el formato pedido. resultado.csv conserva exactamente las columnas
de la entrega de la Parte 1. Todos aceptan el filtro de país.
"""
import sqlite3
from typing import Callable

from . import recordatorios as rec
from .conciliacion import listar_facturas, listar_pagos, pagos_no_asociados, totales_por_moneda
from .formatos import FORMATOS, Reporte
from .normalizacion import a_texto
from .paises import PAISES, pais_de_pago

COLUMNAS_RESULTADO = ["factura", "empresa", "pais", "cliente", "moneda", "monto", "fecha_emision", "estado", "motivo",
                      "total_cobrado", "total_comisiones", "saldo_pendiente", "exceso", "transacciones_aplicadas",
                      "transacciones_no_aplicadas", "notas"]


def _resultado(con, pais):
    filas = [[
        f["factura"], f["empresa"], f["pais"], f["cliente"], f["moneda"], f["monto"], f["fecha_emision"],
        f["estado"], f["motivo"], f["total_cobrado"], f["total_comisiones"], f["saldo_pendiente"], f["exceso"],
        " ".join(f["transacciones_aplicadas"]), " ".join(f["transacciones_no_aplicadas"]), f["notas"],
    ] for f in listar_facturas(con, pais)]
    return Reporte("Resultado de la conciliación", COLUMNAS_RESULTADO, filas,
                   {"monto", "total_cobrado", "total_comisiones", "saldo_pendiente", "exceso"})


def _no_asociados(con, pais):
    # Mismas columnas que pagos_no_asociados.csv de la entrega (sin columna país).
    filas = [[p["transaccion"], p["fecha"], p["referencia_original"], p["referencia"], p["moneda"], p["monto"],
              p["estado"], p["comision"], p["origen"]] for p in pagos_no_asociados(con, pais)]
    return Reporte("Pagos no asociados", ["transaccion", "fecha", "referencia_original", "referencia_normalizada",
                                          "moneda", "monto", "estado", "comision", "origen"], filas, {"monto", "comision"})


def _totales(con, pais):
    filas = [[t["moneda"], t["facturas"], a_texto(t["facturado"]), a_texto(t["cobrado"]), a_texto(t["comisiones"]),
              a_texto(t["neto_recibido"]), a_texto(t["saldo_pendiente"]), a_texto(t["exceso"]),
              t["no_aplicado_cantidad"], a_texto(t["no_aplicado_monto"])] for t in totales_por_moneda(con, pais)]
    cols = ["moneda", "facturas", "total_facturado", "total_cobrado", "total_comisiones", "neto_recibido",
            "saldo_pendiente", "exceso_cobrado", "pagos_no_aplicados", "monto_no_aplicado"]
    return Reporte("Totales por moneda", cols, filas, set(cols) - {"moneda"})


def _pagos(con, pais):
    filas = [[p["transaccion"], p["pais"], p["fecha"], p["referencia"], p["moneda"], p["monto"], p["comision"],
              p["estado"], p["origen"], p["aplicacion"]] for p in listar_pagos(con, pais)]
    return Reporte("Pagos registrados", ["transaccion", "pais", "fecha", "referencia", "moneda", "monto", "comision",
                                         "estado", "origen", "tratamiento"], filas, {"monto", "comision"})


def _avisos(con, pais):
    facturas = {f["factura"]: f for f in con.execute("SELECT factura, pais FROM facturas").fetchall()}
    filas = []
    for a in con.execute("SELECT * FROM avisos ORDER BY id").fetchall():
        p = pais_de_pago(a["referencia"], facturas.get(a["referencia"] or ""))
        if pais and p != pais:
            continue
        filas.append([a["id"], a["recibido_en"], p, a["transaccion"] or "", a["referencia"] or "", a["resultado"],
                      a["motivo"], "sí" if a["firma_valida"] else "no", a["estado_factura_anterior"] or "",
                      a["estado_factura_nuevo"] or ""])
    return Reporte("Bitácora de avisos de pago", ["id", "recibido_en", "pais", "transaccion", "referencia", "resultado",
                                                  "motivo", "firma_valida", "estado_factura_anterior",
                                                  "estado_factura_nuevo"], filas, {"id"})


def _vencimientos(con, pais):
    filas = [[f["factura"], f["pais"], f["cliente"], f["moneda"], f["fecha_emision"], f["fecha_vencimiento"],
              f["dias_para_vencer"], f["estado"], f["saldo_pendiente"], f["interes"], f["total_a_pagar"],
              f["alerta_texto"], f["alerta_mensaje"]]
             for f in listar_facturas(con, pais) if float(f["saldo_pendiente"]) > 0]
    filas.sort(key=lambda x: x[6])
    return Reporte("Vencimientos e intereses", ["factura", "pais", "cliente", "moneda", "fecha_emision",
                                                "fecha_vencimiento", "dias_para_vencer", "estado", "saldo_pendiente",
                                                "interes", "total_a_pagar", "alerta", "detalle"], filas,
                   {"dias_para_vencer", "saldo_pendiente", "interes", "total_a_pagar"})


def _recordatorios(con, pais):
    filas = [[r["id"], r["creado_en"], r["tipo"], r["canal_nombre"], r["pais"], r["cliente"], r["contacto"],
              " ".join(r["facturas"]), r["estado"], r["intentos"], r["detalle"]] for r in rec.listar(con, pais)]
    return Reporte("Historial de recordatorios", ["id", "creado_en", "tipo", "canal", "pais", "destinatario", "contacto",
                                                  "facturas", "estado", "intentos", "detalle"], filas, {"id", "intentos"})


REPORTES: dict[str, tuple[str, Callable[[sqlite3.Connection, str | None], Reporte]]] = {
    "resultado": ("resultado", _resultado),
    "pagos_no_asociados": ("pagos_no_asociados", _no_asociados),
    "totales_por_moneda": ("totales_por_moneda", _totales),
    "pagos": ("pagos", _pagos),
    "avisos": ("avisos", _avisos),
    "vencimientos": ("vencimientos", _vencimientos),
    "recordatorios": ("recordatorios", _recordatorios),
}


def exportar(con: sqlite3.Connection, reporte: str, formato: str, pais: str | None = None) -> tuple[bytes, str, str]:
    """Devuelve (contenido, media_type, nombre_archivo). Lanza KeyError si no existe."""
    nombre, generar = REPORTES[reporte]
    escribir, media = FORMATOS[formato]
    r = generar(con, pais)
    r.subtitulo = f"País: {PAISES[pais]}" if pais else "Todos los países"
    sufijo = f"_{pais.lower()}" if pais else ""
    return escribir(r), media, f"{nombre}{sufijo}.{formato}"


# Compatibilidad con las funciones usadas antes (CSV oficial sin filtro).
def resultado_csv(con: sqlite3.Connection) -> bytes:
    return exportar(con, "resultado", "csv")[0]


def no_asociados_csv(con: sqlite3.Connection) -> bytes:
    return exportar(con, "pagos_no_asociados", "csv")[0]


def totales_csv(con: sqlite3.Connection) -> bytes:
    return exportar(con, "totales_por_moneda", "csv")[0]


def avisos_csv(con: sqlite3.Connection) -> bytes:
    return exportar(con, "avisos", "csv")[0]
