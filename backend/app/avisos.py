"""Parte 2: procesamiento de un aviso de pago firmado con HMAC-SHA256.

Orden del proceso (procesar_aviso):
  1. verificar_firma(): HMAC-SHA256 del cuerpo CRUDO con la clave del entorno,
     comparado en tiempo constante con el encabezado X-Firma.
  2. validar_contenido(): JSON válido y campos obligatorios con tipos correctos.
  3. INSERT en pagos: la restricción UNIQUE(transaccion) detecta el duplicado,
     también después de reiniciar, porque vive en la base de datos.
  4. Recalcula la factura, arma el asiento y guarda el aviso con su resultado.
"""
import hashlib
import hmac
import json
import sqlite3
from dataclasses import dataclass
from decimal import Decimal

from .conciliacion import ahora, recalcular_factura
from .contabilidad import generar_asiento
from .db import transaccion
from .normalizacion import (
    a_decimal, a_texto, normalizar_estado_pago, normalizar_moneda, normalizar_referencia,
    normalizar_transaccion, parsear_fecha,
)

ACEPTADO, DUPLICADO, RECHAZADO = "Aceptado", "Duplicado", "Rechazado"


@dataclass
class ResultadoAviso:
    http_status: int
    respuesta: dict


def calcular_firma(clave: bytes, cuerpo: bytes) -> str:
    return hmac.new(clave, cuerpo, hashlib.sha256).hexdigest()


def verificar_firma(clave: bytes, cuerpo: bytes, firma_recibida: str | None) -> bool:
    if not firma_recibida:
        return False
    esperada = calcular_firma(clave, cuerpo)
    # compare_digest evita filtrar información por diferencias de tiempo.
    return hmac.compare_digest(esperada, firma_recibida.strip().lower())


class AvisoInvalido(ValueError):
    pass


def validar_contenido(cuerpo: bytes) -> dict:
    """Convierte el JSON en un pago normalizado o lanza AvisoInvalido."""
    try:
        datos = json.loads(cuerpo.decode("utf-8"), parse_float=Decimal, parse_int=Decimal)
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        raise AvisoInvalido(f"JSON inválido: {e}") from None
    if not isinstance(datos, dict):
        raise AvisoInvalido("El aviso debe ser un objeto JSON")
    faltan = [c for c in ("transaccion", "referencia", "moneda", "monto", "estado", "fecha") if c not in datos]
    if faltan:
        raise AvisoInvalido(f"Faltan campos obligatorios: {', '.join(faltan)}")
    for campo in ("transaccion", "referencia", "moneda", "estado", "fecha"):
        if not isinstance(datos[campo], str) or not datos[campo].strip():
            raise AvisoInvalido(f"El campo '{campo}' debe ser un texto no vacío")
    if not isinstance(datos["monto"], Decimal):
        raise AvisoInvalido("El campo 'monto' debe ser numérico")
    comision = datos.get("comision", Decimal(0))
    if not isinstance(comision, Decimal) or comision < 0:
        raise AvisoInvalido("El campo 'comision' debe ser numérico y no negativo")
    try:
        estado = normalizar_estado_pago(datos["estado"])
        moneda = normalizar_moneda(datos["moneda"])
        fecha, _ = parsear_fecha(datos["fecha"])
    except ValueError as e:
        raise AvisoInvalido(str(e)) from None
    monto = Decimal(a_texto(datos["monto"]))
    if estado == "aprobado" and monto <= 0:
        raise AvisoInvalido("Un pago aprobado debe tener monto mayor que cero")
    if estado == "reembolso":
        if monto == 0:
            raise AvisoInvalido("Un reembolso debe tener monto distinto de cero")
        monto = -abs(monto)
    return {
        "transaccion": normalizar_transaccion(datos["transaccion"]),
        "referencia": normalizar_referencia(datos["referencia"]),
        "referencia_original": datos["referencia"],
        "moneda": moneda, "monto": monto, "estado": estado, "fecha": fecha,
        "comision": Decimal(a_texto(comision)),
    }


def _registrar_aviso(con: sqlite3.Connection, cuerpo: bytes, firma: str, firma_valida: bool,
                     resultado: str, motivo: str, respuesta: dict, ip: str | None,
                     transaccion_id: str | None = None, referencia: str | None = None,
                     estado_anterior: str | None = None, estado_nuevo: str | None = None) -> int:
    cur = con.execute(
        """INSERT INTO avisos (recibido_en, cuerpo, firma_recibida, firma_valida, transaccion, referencia,
               resultado, motivo, estado_factura_anterior, estado_factura_nuevo, respuesta_json, ip_origen)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
        (ahora(), cuerpo.decode("utf-8", errors="replace"), firma or "", int(firma_valida), transaccion_id,
         referencia, resultado, motivo, estado_anterior, estado_nuevo,
         json.dumps(respuesta, ensure_ascii=False, default=str), ip))
    return cur.lastrowid


def procesar_aviso(con: sqlite3.Connection, clave: bytes, cuerpo: bytes, firma: str | None,
                   ip: str | None = None) -> ResultadoAviso:
    # 1. Firma. Si no coincide no se toca ningún pago ni factura; solo se deja
    #    constancia del intento en la bitácora de avisos.
    if not verificar_firma(clave, cuerpo, firma):
        motivo = ("Falta el encabezado X-Firma" if not firma else
                  "Firma inválida: el HMAC-SHA256 del cuerpo recibido no coincide con X-Firma "
                  "(contenido alterado o clave distinta)")
        respuesta = {"resultado": RECHAZADO, "motivo": motivo}
        with transaccion(con):
            respuesta["aviso_id"] = _registrar_aviso(con, cuerpo, firma or "", False, RECHAZADO, motivo,
                                                     respuesta, ip)
        return ResultadoAviso(401, respuesta)

    # 2. Contenido.
    try:
        pago = validar_contenido(cuerpo)
    except AvisoInvalido as e:
        motivo = f"Contenido inválido: {e}"
        respuesta = {"resultado": RECHAZADO, "motivo": motivo}
        with transaccion(con):
            respuesta["aviso_id"] = _registrar_aviso(con, cuerpo, firma, True, RECHAZADO, motivo, respuesta, ip)
        return ResultadoAviso(422, respuesta)

    tx, ref = pago["transaccion"], pago["referencia"]
    with transaccion(con, inmediata=True):
        factura = con.execute("SELECT * FROM facturas WHERE factura = ?", (ref,)).fetchone()
        estado_antes = factura["estado"] if factura else None
        saldo_antes = a_decimal(factura["saldo_pendiente"]) if factura else Decimal(0)

        # 3. Idempotencia: la restricción UNIQUE de pagos.transaccion decide.
        try:
            cur = con.execute(
                """INSERT INTO pagos (transaccion, fecha, referencia, referencia_original, moneda, monto, estado,
                       comision, origen, registrado_en) VALUES (?,?,?,?,?,?,?,?, 'aviso', ?)""",
                (tx, pago["fecha"], ref, pago["referencia_original"], pago["moneda"], a_texto(pago["monto"]),
                 pago["estado"], a_texto(pago["comision"]), ahora()))
            pago_id = cur.lastrowid
        except sqlite3.IntegrityError:
            previo = con.execute("SELECT origen, registrado_en FROM pagos WHERE transaccion = ?", (tx,)).fetchone()
            origen = "un aviso anterior" if previo["origen"] == "aviso" else "el archivo pagos.csv"
            motivo = f"La transacción {tx} ya fue procesada ({origen}, {previo['registrado_en']}); no se aplica otra vez."
            respuesta = {"resultado": DUPLICADO, "motivo": motivo, "transaccion": tx,
                         "factura": {"numero": ref, "estado_actual": estado_antes} if factura else None}
            respuesta["aviso_id"] = _registrar_aviso(con, cuerpo, firma, True, DUPLICADO, motivo, respuesta, ip,
                                                     tx, ref, estado_antes, estado_antes)
            return ResultadoAviso(200, respuesta)

        # 4. Aplicación a la factura y asiento.
        aplicable = factura is not None and factura["moneda"] == pago["moneda"]
        _, ev = recalcular_factura(con, ref)
        asiento = generar_asiento(pago, factura, saldo_antes, aplicable)
        if factura is None:
            motivo = f"Aviso válido. La referencia {ref} no corresponde a ninguna factura: queda como cobro por identificar."
        elif pago["estado"] == "rechazado":
            motivo = "Aviso válido. La pasarela informa el pago como rechazado: no cuenta y no genera asiento."
        elif not aplicable:
            motivo = (f"Aviso válido, pero el pago viene en {pago['moneda']} y la factura está en "
                      f"{factura['moneda']}: no se aplica y la factura queda Observada.")
        else:
            motivo = f"Aviso válido y registrado. Factura {ref}: {estado_antes} -> {ev.estado}."
        respuesta = {
            "resultado": ACEPTADO, "motivo": motivo, "transaccion": tx,
            "pago": {"referencia": ref, "moneda": pago["moneda"], "monto": a_texto(pago["monto"]),
                     "estado": pago["estado"], "fecha": pago["fecha"]},
            "factura": None if factura is None else {
                "numero": ref, "cliente": factura["cliente"], "empresa": factura["empresa"],
                "moneda": factura["moneda"], "monto": factura["monto"],
                "estado_anterior": estado_antes, "estado_nuevo": ev.estado, "motivo": ev.motivo,
                "total_cobrado": a_texto(ev.cobrado), "saldo_pendiente": a_texto(ev.saldo),
                "exceso": a_texto(ev.exceso)},
            "asiento": asiento,
        }
        aviso_id = _registrar_aviso(con, cuerpo, firma, True, ACEPTADO, motivo, respuesta, ip, tx, ref,
                                    estado_antes, ev.estado if ev else None)
        respuesta["aviso_id"] = aviso_id
        con.execute("UPDATE avisos SET respuesta_json = ? WHERE id = ?",
                    (json.dumps(respuesta, ensure_ascii=False, default=str), aviso_id))
        con.execute("UPDATE pagos SET aviso_id = ? WHERE id = ?", (aviso_id, pago_id))
        for orden, linea in enumerate(asiento, start=1):
            con.execute(
                """INSERT INTO asientos (aviso_id, transaccion, fecha, orden, cuenta, nombre_cuenta, debe, haber,
                       moneda, glosa) VALUES (?,?,?,?,?,?,?,?,?,?)""",
                (aviso_id, tx, pago["fecha"], orden, linea["cuenta"], linea["nombre_cuenta"], linea["debe"],
                 linea["haber"], pago["moneda"], linea["glosa"]))
    return ResultadoAviso(200, respuesta)
