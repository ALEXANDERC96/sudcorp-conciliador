"""Generación de los CSV de salida (resultado.csv y complementarios).

Se escriben en UTF-8 con BOM para que Excel muestre bien las tildes, con coma
como separador y punto decimal (igual que los archivos de entrada).
"""
import csv
import io
import sqlite3

from .conciliacion import listar_facturas, pagos_no_asociados, totales_por_moneda
from .normalizacion import a_texto


def _csv(encabezado: list[str], filas: list[list]) -> bytes:
    buffer = io.StringIO()
    escritor = csv.writer(buffer, lineterminator="\n")
    escritor.writerow(encabezado)
    escritor.writerows(filas)
    return buffer.getvalue().encode("utf-8-sig")


def resultado_csv(con: sqlite3.Connection) -> bytes:
    filas = [[
        f["factura"], f["empresa"], f["pais"], f["cliente"], f["moneda"], f["monto"], f["fecha_emision"],
        f["estado"], f["motivo"], f["total_cobrado"], f["total_comisiones"], f["saldo_pendiente"], f["exceso"],
        " ".join(f["transacciones_aplicadas"]), " ".join(f["transacciones_no_aplicadas"]), f["notas"],
    ] for f in listar_facturas(con)]
    return _csv(["factura", "empresa", "pais", "cliente", "moneda", "monto", "fecha_emision", "estado", "motivo",
                 "total_cobrado", "total_comisiones", "saldo_pendiente", "exceso", "transacciones_aplicadas",
                 "transacciones_no_aplicadas", "notas"], filas)


def no_asociados_csv(con: sqlite3.Connection) -> bytes:
    filas = [[p["transaccion"], p["fecha"], p["referencia_original"], p["referencia"], p["moneda"], p["monto"],
              p["estado"], p["comision"], p["origen"]] for p in pagos_no_asociados(con)]
    return _csv(["transaccion", "fecha", "referencia_original", "referencia_normalizada", "moneda", "monto",
                 "estado", "comision", "origen"], filas)


def totales_csv(con: sqlite3.Connection) -> bytes:
    filas = [[t["moneda"], t["facturas"], a_texto(t["facturado"]), a_texto(t["cobrado"]), a_texto(t["comisiones"]),
              a_texto(t["neto_recibido"]), a_texto(t["saldo_pendiente"]), a_texto(t["exceso"]),
              t["no_aplicado_cantidad"], a_texto(t["no_aplicado_monto"])] for t in totales_por_moneda(con)]
    return _csv(["moneda", "facturas", "total_facturado", "total_cobrado", "total_comisiones", "neto_recibido",
                 "saldo_pendiente", "exceso_cobrado", "pagos_no_aplicados", "monto_no_aplicado"], filas)


def avisos_csv(con: sqlite3.Connection) -> bytes:
    filas = [[a["id"], a["recibido_en"], a["transaccion"] or "", a["referencia"] or "", a["resultado"], a["motivo"],
              "sí" if a["firma_valida"] else "no", a["estado_factura_anterior"] or "", a["estado_factura_nuevo"] or ""]
             for a in con.execute("SELECT * FROM avisos ORDER BY id").fetchall()]
    return _csv(["id", "recibido_en", "transaccion", "referencia", "resultado", "motivo", "firma_valida",
                 "estado_factura_anterior", "estado_factura_nuevo"], filas)
