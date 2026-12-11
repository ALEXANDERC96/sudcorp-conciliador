"""Vencimientos, alertas e intereses por mora.

Fecha de vencimiento: la columna opcional `fecha_vencimiento` del CSV; si no
viene, fecha de emisión + plazo de crédito (parámetro `plazo_credito_dias`).

Intereses (interés simple, informativo, no cambia el estado de conciliación):
    interés = saldo pendiente × tasa mensual / 100 × días vencidos / 30
y solo se cobran cuando los días vencidos superan los días de gracia.

Tipos de alerta (solo facturas con saldo pendiente), en orden de gravedad:
    con_intereses     vencida y fuera del periodo de gracia: ya genera intereses
    vencida           vencida, todavía dentro del periodo de gracia
    vence_hoy         vence hoy
    proxima_sin_pago  vence dentro de `dias_aviso` días y no tiene ningún pago registrado
    proxima           vence dentro de `dias_aviso` días (ya tiene algún pago)
"""
from __future__ import annotations

import sqlite3
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from . import config
from .db import transaccion
from .normalizacion import a_decimal

PARAMETROS = {
    # clave: (descripción, mínimo, máximo, entero)
    "plazo_credito_dias": ("Plazo de crédito en días (si el CSV no trae fecha_vencimiento)", 0, 365, True),
    "dias_aviso": ("Días de anticipación para avisar que una factura está próxima a vencer", 1, 90, True),
    "dias_gracia": ("Días de gracia después del vencimiento antes de cobrar intereses", 0, 90, True),
    "tasa_interes_mensual": ("Tasa de interés por mora, % mensual", 0, 10, False),
}

TIPOS = {
    "con_intereses": ("Con intereses", "critico"),
    "vencida": ("Vencida", "alto"),
    "vence_hoy": ("Vence hoy", "alto"),
    "proxima_sin_pago": ("Próxima a vencer sin pagos", "medio"),
    "proxima": ("Próxima a vencer", "medio"),
}
ORDEN = list(TIPOS)


def leer_parametros(con: sqlite3.Connection) -> dict[str, Decimal]:
    valores = {r["clave"]: Decimal(r["valor"]) for r in con.execute("SELECT clave, valor FROM parametros").fetchall()}
    return {k: valores.get(k, Decimal(0)) for k in PARAMETROS}


def guardar_parametros(con: sqlite3.Connection, nuevos: dict[str, str]) -> dict[str, Decimal]:
    limpios: dict[str, str] = {}
    for clave, valor in nuevos.items():
        if clave not in PARAMETROS:
            raise ValueError(f"Parámetro desconocido: {clave}")
        descripcion, minimo, maximo, entero = PARAMETROS[clave]
        try:
            numero = Decimal(str(valor).strip().replace(",", "."))
        except Exception:
            raise ValueError(f"{descripcion}: '{valor}' no es un número") from None
        if not numero.is_finite() or numero < minimo or numero > maximo:
            raise ValueError(f"{descripcion}: debe estar entre {minimo} y {maximo}")
        if entero and numero != numero.to_integral_value():
            raise ValueError(f"{descripcion}: debe ser un número entero")
        limpios[clave] = str(int(numero)) if entero else str(numero)
    with transaccion(con):
        for clave, valor in limpios.items():
            con.execute("""INSERT INTO parametros (clave, valor, actualizado_en) VALUES (?, ?, datetime('now'))
                           ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en""",
                        (clave, valor))
    return leer_parametros(con)


_SIMBOLO = {"USD": "US$", "COP": "COL$", "PEN": "S/"}


def dinero(valor: Decimal, moneda: str) -> str:
    """Formato es-EC: miles con punto y decimales con coma (COP sin decimales)."""
    decimales = 0 if moneda == "COP" else 2
    texto = f"{valor:,.{decimales}f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"{_SIMBOLO.get(moneda, moneda)} {texto}"


def _dos_decimales(valor: Decimal) -> Decimal:
    return valor.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def evaluar(factura, params: dict[str, Decimal], hoy: date | None = None, tiene_pagos: bool | None = None) -> dict:
    """Vencimiento, alerta e intereses de una factura (fila de BD o dict)."""
    hoy = hoy or config.hoy()
    emision = date.fromisoformat(factura["fecha_emision"])
    propia = (factura["fecha_vencimiento"] or "") if "fecha_vencimiento" in factura.keys() else ""
    vence = date.fromisoformat(propia) if propia else emision + timedelta(days=int(params["plazo_credito_dias"]))
    saldo = a_decimal(factura["saldo_pendiente"])
    cobrado = a_decimal(factura["total_cobrado"])
    dias = (vence - hoy).days  # >0 faltan días; <0 vencida
    gracia = int(params["dias_gracia"])
    tasa = params["tasa_interes_mensual"]
    dias_vencida = max(-dias, 0)
    interes = Decimal(0)
    if saldo > 0 and dias_vencida > gracia:
        interes = _dos_decimales(saldo * tasa / 100 * Decimal(dias_vencida) / 30)
    sin_pago = (cobrado == 0) if tiene_pagos is None else not tiene_pagos

    tipo = None
    if saldo > 0:
        if dias_vencida > gracia:
            tipo = "con_intereses"
        elif dias < 0:
            tipo = "vencida"
        elif dias == 0:
            tipo = "vence_hoy"
        elif dias <= int(params["dias_aviso"]):
            tipo = "proxima_sin_pago" if sin_pago else "proxima"

    numero, moneda = factura["factura"], factura["moneda"]
    tasa_txt = f"{tasa.normalize():f}".replace(".", ",")
    inicio_interes = vence + timedelta(days=gracia + 1)
    mensajes = {
        "con_intereses": f"La factura {numero} venció hace {dias_vencida} día(s) y ya genera intereses por mora "
                         f"({tasa_txt} % mensual): {dinero(interes, moneda)}. Total a pagar: {dinero(_dos_decimales(saldo + interes), moneda)}.",
        "vencida": f"La factura {numero} venció hace {dias_vencida} día(s) y está en periodo de gracia. "
                   f"Si no se paga, desde el {inicio_interes:%d/%m/%Y} generará intereses del {tasa_txt} % mensual.",
        "vence_hoy": f"La factura {numero} vence hoy. Si no se paga hoy, generará intereses del {tasa_txt} % mensual "
                     f"después de {gracia} día(s) de gracia.",
        "proxima_sin_pago": f"La factura {numero} vence en {dias} día(s) ({vence:%d/%m/%Y}) y todavía no tiene ningún pago registrado. "
                            f"Cuenta con un cargo adicional por intereses del {tasa_txt} % mensual en caso de no realizar el pago dentro del plazo establecido.",
        "proxima": f"La factura {numero} está próxima a vencer ({vence:%d/%m/%Y}, en {dias} día(s)) y cuenta con un cargo adicional "
                   f"por intereses del {tasa_txt} % mensual en caso de no realizar el pago dentro del plazo establecido.",
    }
    return {
        "fecha_vencimiento": vence.isoformat(),
        "vencimiento_origen": "csv" if propia else "plazo",
        "dias_para_vencer": dias,
        "dias_vencida": dias_vencida,
        "interes": str(interes.quantize(Decimal("0.01"))),
        "total_a_pagar": str(_dos_decimales(saldo + interes)),
        "alerta": tipo,
        "alerta_texto": TIPOS[tipo][0] if tipo else ("Pagada" if saldo == 0 else "Al día"),
        "alerta_nivel": TIPOS[tipo][1] if tipo else "ok",
        "alerta_mensaje": mensajes.get(tipo, ""),
    }


def resumen(facturas: list[dict]) -> dict:
    """Conteos por tipo de alerta y totales de intereses por moneda."""
    conteos = {t: 0 for t in ORDEN}
    intereses: dict[str, Decimal] = {}
    for f in facturas:
        if f.get("alerta"):
            conteos[f["alerta"]] += 1
        if a_decimal(f.get("interes", "0")) > 0:
            intereses[f["moneda"]] = intereses.get(f["moneda"], Decimal(0)) + a_decimal(f["interes"])
    return {"conteos": conteos, "total": sum(conteos.values()),
            "intereses_por_moneda": {m: str(v) for m, v in intereses.items()}}
