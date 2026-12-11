"""Motor de conciliación: estado de cada factura, totales por moneda y carga de lotes.

La fuente de verdad son las tablas facturas y pagos. El estado de una factura
se recalcula siempre con evaluar_factura() a partir de TODOS sus pagos (los del
CSV y los recibidos por aviso), y el resultado se guarda en la fila de la factura.
"""
import sqlite3
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal

from .db import transaccion
from .lectura_csv import ErrorArchivo, Incidencia, leer_facturas, leer_pagos
from .normalizacion import a_decimal, a_texto
from .paises import codigo_pais, pais_de_pago, pais_de_referencia, pais_en_texto
from . import vencimientos

CERO = Decimal("0.00")


def ahora() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@dataclass
class EvaluacionFactura:
    estado: str
    motivo: str
    notas: list[str]
    cobrado: Decimal
    comisiones: Decimal
    saldo: Decimal
    exceso: Decimal
    aplicadas: list[str] = field(default_factory=list)
    no_aplicadas: list[str] = field(default_factory=list)


def clasificar_pago(pago: sqlite3.Row | dict, factura: sqlite3.Row | dict | None) -> str:
    """Cómo trata la conciliación un pago concreto (se muestra en la pantalla Pagos)."""
    if factura is None:
        return "Sin factura"
    if pago["estado"] == "rechazado":
        return "Ignorado (rechazado)"
    if pago["moneda"] != factura["moneda"]:
        return "No aplicado (moneda distinta)"
    if pago["estado"] == "reembolso":
        return "Reembolso aplicado"
    return "Aplicado"


def evaluar_factura(factura: sqlite3.Row | dict, pagos: list) -> EvaluacionFactura:
    """Decide el estado de UNA factura a partir de sus pagos (ya sin duplicados).

    Reglas, en este orden:
      1. 'rechazado' no cuenta.
      2. Moneda distinta a la de la factura: el pago NO se aplica y la factura
         queda Observada con el motivo.
      3. 'aprobado' suma el monto y su comisión; 'reembolso' resta |monto|.
      4. Si los reembolsos dejan el cobrado en negativo: Observada.
      5. Sin observaciones, se compara cobrado con el monto de la factura:
         0 -> Pendiente; menor -> Pago parcial; igual -> Pagada; mayor -> Pago en exceso.
    """
    monto = a_decimal(factura["monto"])
    cobrado = CERO
    comisiones = CERO
    observaciones: list[str] = []
    notas: list[str] = []
    aplicadas: list[str] = []
    no_aplicadas: list[str] = []

    for p in sorted(pagos, key=lambda x: (x["fecha"], x["transaccion"])):
        tx = p["transaccion"]
        importe = a_decimal(p["monto"])
        if p["estado"] == "rechazado":
            notas.append(f"{tx} rechazado por la pasarela: no cuenta.")
            no_aplicadas.append(tx)
            continue
        if p["moneda"] != factura["moneda"]:
            observaciones.append(
                f"{tx} viene en {p['moneda']} y la factura está en {factura['moneda']}: pago no aplicado")
            no_aplicadas.append(tx)
            continue
        if p["estado"] == "aprobado":
            cobrado += importe
            comisiones += a_decimal(p["comision"])
        elif p["estado"] == "reembolso":
            cobrado -= abs(importe)
            comisiones += a_decimal(p["comision"])
            notas.append(f"{tx} reembolsa {abs(importe)} {p['moneda']}.")
        aplicadas.append(tx)

    if cobrado < 0:
        observaciones.append(f"los reembolsos superan lo cobrado (neto {cobrado})")

    saldo = max(monto - cobrado, CERO)
    exceso = max(cobrado - monto, CERO)

    if observaciones:
        estado = "Observada"
    elif cobrado == 0:
        estado = "Pendiente"
    elif cobrado < monto:
        estado = "Pago parcial"
    elif cobrado == monto:
        estado = "Pagada"
    else:
        estado = "Pago en exceso"
        notas.append(f"Cobrado {cobrado} supera la factura en {exceso} {factura['moneda']}.")

    return EvaluacionFactura(estado, "; ".join(observaciones), notas, cobrado, comisiones,
                             saldo, exceso, aplicadas, no_aplicadas)


def pagos_de_factura(con: sqlite3.Connection, numero: str) -> list[sqlite3.Row]:
    return con.execute("SELECT * FROM pagos WHERE referencia = ? ORDER BY fecha, transaccion",
                       (numero,)).fetchall()


def recalcular_factura(con: sqlite3.Connection, numero: str) -> tuple[str | None, EvaluacionFactura | None]:
    """Reevalúa una factura y guarda estado, motivo y totales. Devuelve (estado_anterior, evaluación)."""
    factura = con.execute("SELECT * FROM facturas WHERE factura = ?", (numero,)).fetchone()
    if factura is None:
        return None, None
    ev = evaluar_factura(factura, pagos_de_factura(con, numero))
    con.execute(
        """UPDATE facturas SET estado = ?, motivo = ?, notas = ?, total_cobrado = ?, total_comisiones = ?,
               saldo_pendiente = ?, exceso = ?, actualizado_en = ? WHERE factura = ?""",
        (ev.estado, ev.motivo, " ".join(ev.notas), a_texto(ev.cobrado), a_texto(ev.comisiones),
         a_texto(ev.saldo), a_texto(ev.exceso), ahora(), numero))
    return factura["estado"], ev


def recalcular_todas(con: sqlite3.Connection) -> None:
    for fila in con.execute("SELECT factura FROM facturas").fetchall():
        recalcular_factura(con, fila["factura"])


def importar_lote(con: sqlite3.Connection, facturas_csv: bytes, pagos_csv: bytes,
                  nombre_facturas: str, nombre_pagos: str, origen: str = "carga") -> int:
    """Valida ambos archivos y, si se pueden usar, reemplaza la base de conciliación.

    - Las facturas y los pagos que vinieron de un CSV anterior se reemplazan.
    - Los pagos recibidos por aviso (Parte 2) se conservan.
    - Todo ocurre en una sola transacción: si algo falla no queda nada a medias.
    Lanza ErrorArchivo si un archivo no se puede usar.
    """
    lf = leer_facturas(facturas_csv, nombre_facturas)
    lp = leer_pagos(pagos_csv, nombre_pagos)
    if not lf.filas:
        raise ErrorArchivo(f"{nombre_facturas}: no hay ninguna factura válida para conciliar")
    incidencias: list[Incidencia] = lf.incidencias + lp.incidencias

    with transaccion(con, inmediata=True):
        cur = con.execute(
            """INSERT INTO lotes (creado_en, origen, archivo_facturas, archivo_pagos, facturas_leidas,
                   facturas_validas, pagos_leidos, pagos_validos) VALUES (?,?,?,?,?,?,?,?)""",
            (ahora(), origen, nombre_facturas, nombre_pagos, lf.leidas, len(lf.filas), lp.leidas, 0))
        lote_id = cur.lastrowid
        con.execute("DELETE FROM facturas")
        con.execute("DELETE FROM pagos WHERE origen = 'csv'")
        for f in lf.filas:
            con.execute(
                """INSERT INTO facturas (factura, factura_original, empresa, pais, cliente, moneda, monto,
                       fecha_emision, fecha_vencimiento, linea_csv, lote_id, actualizado_en) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                (f.factura, f.factura_original, f.empresa, f.pais, f.cliente, f.moneda, a_texto(f.monto),
                 f.fecha_emision, f.fecha_vencimiento, f.linea, lote_id, ahora()))
        pagos_validos = 0
        for p in lp.filas:
            try:
                con.execute(
                    """INSERT INTO pagos (transaccion, fecha, referencia, referencia_original, moneda, monto,
                           estado, comision, origen, linea_csv, lote_id, registrado_en)
                       VALUES (?,?,?,?,?,?,?,?, 'csv', ?,?,?)""",
                    (p.transaccion, p.fecha, p.referencia, p.referencia_original, p.moneda, a_texto(p.monto),
                     p.estado, a_texto(p.comision), p.linea, lote_id, ahora()))
                pagos_validos += 1
            except sqlite3.IntegrityError:
                # La transacción ya existe (llegó antes por un aviso): no se cuenta dos veces.
                incidencias.append(Incidencia(nombre_pagos, p.linea, "advertencia", "TX_YA_REGISTRADA",
                                              f"{p.transaccion} ya estaba registrada por un aviso de pago; "
                                              f"no se vuelve a contar."))
        con.execute("UPDATE lotes SET pagos_validos = ? WHERE id = ?", (pagos_validos, lote_id))
        for inc in incidencias:
            con.execute(
                """INSERT INTO incidencias (lote_id, archivo, linea, severidad, codigo, mensaje, contenido)
                   VALUES (?,?,?,?,?,?,?)""",
                (lote_id, inc.archivo, inc.linea, inc.severidad, inc.codigo, inc.mensaje, inc.contenido))
        recalcular_todas(con)
    return lote_id


# ---------------------------------------------------------------- consultas

def listar_facturas(con: sqlite3.Connection, pais: str | None = None) -> list[dict]:
    filas = con.execute("SELECT * FROM facturas ORDER BY linea_csv, factura").fetchall()
    params = vencimientos.leer_parametros(con)
    salida = []
    for f in filas:
        codigo = codigo_pais(f["pais"]) or pais_de_referencia(f["factura"])
        if pais and codigo != pais:
            continue
        ev = evaluar_factura(f, pagos_de_factura(con, f["factura"]))
        d = dict(f)
        d["pais"] = codigo or f["pais"]
        d["transacciones_aplicadas"] = ev.aplicadas
        d["transacciones_no_aplicadas"] = ev.no_aplicadas
        d.update(vencimientos.evaluar(f, params, tiene_pagos=bool(ev.aplicadas)))
        salida.append(d)
    return salida


def listar_pagos(con: sqlite3.Connection, pais: str | None = None) -> list[dict]:
    facturas = {f["factura"]: f for f in con.execute("SELECT * FROM facturas").fetchall()}
    salida = []
    for p in con.execute("SELECT * FROM pagos ORDER BY fecha, transaccion").fetchall():
        d = dict(p)
        d["aplicacion"] = clasificar_pago(p, facturas.get(p["referencia"]))
        d["pais"] = pais_de_pago(p["referencia"], facturas.get(p["referencia"]))
        if pais and d["pais"] != pais:
            continue
        salida.append(d)
    return salida


def pagos_no_asociados(con: sqlite3.Connection, pais: str | None = None) -> list[dict]:
    return [p for p in listar_pagos(con, pais) if p["aplicacion"] == "Sin factura"]


def totales_por_moneda(con: sqlite3.Connection, pais: str | None = None) -> list[dict]:
    """Totales separados por moneda; nunca se suman montos de monedas distintas.

    cobrado/comisiones: pagos aplicados a facturas (aprobados menos reembolsos).
    saldo_pendiente: suma de lo que falta cobrar en cada factura (las Observadas incluidas).
    Los pagos sin factura o en moneda distinta se informan aparte (no_aplicado).
    pais (EC/CO/PE): limita facturas y pagos a ese país; None = todos.
    """
    tot: dict[str, dict] = {}

    def base(moneda: str) -> dict:
        return tot.setdefault(moneda, {
            "moneda": moneda, "facturas": 0, "facturado": CERO, "cobrado": CERO, "comisiones": CERO,
            "neto_recibido": CERO, "saldo_pendiente": CERO, "exceso": CERO,
            "no_aplicado_monto": CERO, "no_aplicado_comisiones": CERO, "no_aplicado_cantidad": 0,
            "por_estado": {}})

    facturas = {f["factura"]: f for f in con.execute("SELECT * FROM facturas").fetchall()}
    for f in facturas.values():
        if pais and (codigo_pais(f["pais"]) or pais_de_referencia(f["factura"])) != pais:
            continue
        t = base(f["moneda"])
        t["facturas"] += 1
        t["facturado"] += a_decimal(f["monto"])
        t["cobrado"] += a_decimal(f["total_cobrado"])
        t["comisiones"] += a_decimal(f["total_comisiones"])
        t["saldo_pendiente"] += a_decimal(f["saldo_pendiente"])
        t["exceso"] += a_decimal(f["exceso"])
        t["por_estado"][f["estado"]] = t["por_estado"].get(f["estado"], 0) + 1
    for p in con.execute("SELECT * FROM pagos").fetchall():
        if pais and pais_de_pago(p["referencia"], facturas.get(p["referencia"])) != pais:
            continue
        clase = clasificar_pago(p, facturas.get(p["referencia"]))
        if clase in ("Sin factura", "No aplicado (moneda distinta)") and p["estado"] != "rechazado":
            t = base(p["moneda"])
            t["no_aplicado_monto"] += a_decimal(p["monto"])
            t["no_aplicado_comisiones"] += a_decimal(p["comision"])
            t["no_aplicado_cantidad"] += 1
    for t in tot.values():
        t["neto_recibido"] = t["cobrado"] - t["comisiones"]
    orden = {"USD": 0, "COP": 1, "PEN": 2}
    return sorted(tot.values(), key=lambda t: (orden.get(t["moneda"], 9), t["moneda"]))


def ultimo_lote(con: sqlite3.Connection) -> dict | None:
    fila = con.execute("SELECT * FROM lotes ORDER BY id DESC LIMIT 1").fetchone()
    return dict(fila) if fila else None


def incidencias_lote(con: sqlite3.Connection, lote_id: int) -> list[dict]:
    salida = []
    for r in con.execute("SELECT * FROM incidencias WHERE lote_id = ? ORDER BY archivo, linea, id", (lote_id,)).fetchall():
        d = dict(r)
        d["pais"] = pais_en_texto(d["contenido"])  # "" si la fila no permite identificar el país
        salida.append(d)
    return salida
