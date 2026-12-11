"""Lectura y validación de facturas.csv y pagos.csv antes de conciliar.

Cada fila se valida por separado: las filas con errores se excluyen y quedan
registradas como incidencias (archivo, línea, motivo); el resto se concilia.
Un archivo sin las columnas obligatorias se rechaza completo (ErrorArchivo).
"""
import csv
import io
from dataclasses import dataclass, field
from decimal import Decimal

from . import config
from .normalizacion import (
    normalizar_encabezado, normalizar_estado_pago, normalizar_moneda, normalizar_referencia,
    normalizar_texto, normalizar_transaccion, parsear_fecha, parsear_monto,
)

COLUMNAS_FACTURAS = ("factura", "empresa", "pais", "cliente", "moneda", "monto", "fecha_emision")
COLUMNAS_FACTURAS_OPCIONALES = ("fecha_vencimiento",)
COLUMNAS_PAGOS = ("transaccion", "fecha", "referencia", "moneda", "monto", "estado", "comision")


class ErrorArchivo(ValueError):
    """El archivo completo no se puede usar (codificación, columnas, vacío)."""


@dataclass
class Incidencia:
    archivo: str
    linea: int | None
    severidad: str          # 'error' (fila excluida) | 'advertencia' | 'info'
    codigo: str
    mensaje: str
    contenido: str = ""


@dataclass
class FacturaCSV:
    linea: int
    factura: str
    factura_original: str
    empresa: str
    pais: str
    cliente: str
    moneda: str
    monto: Decimal
    fecha_emision: str
    fecha_vencimiento: str = ""


@dataclass
class PagoCSV:
    linea: int
    transaccion: str
    fecha: str
    referencia: str
    referencia_original: str
    moneda: str
    monto: Decimal
    estado: str
    comision: Decimal


@dataclass
class ResultadoLectura:
    filas: list = field(default_factory=list)
    incidencias: list[Incidencia] = field(default_factory=list)
    leidas: int = 0


def _decodificar(contenido: bytes, archivo: str, incidencias: list[Incidencia]) -> str:
    if not contenido or not contenido.strip():
        raise ErrorArchivo(f"{archivo}: el archivo está vacío")
    try:
        return contenido.decode("utf-8-sig")
    except UnicodeDecodeError:
        incidencias.append(Incidencia(archivo, None, "advertencia", "CODIFICACION",
                                      "El archivo no es UTF-8; se leyó como Windows-1252 (Excel)."))
        return contenido.decode("cp1252")


def _registros(texto: str, archivo: str, columnas: tuple[str, ...],
               incidencias: list[Incidencia], opcionales: tuple[str, ...] = ()) -> tuple[str, list[tuple[int, list[str]]]]:
    """Detecta separador, valida encabezado y devuelve (separador, [(línea, campos)]).

    Si una fila tiene menos columnas y al unirla con la siguiente completa
    exactamente el número esperado, se asume un salto de línea accidental
    (p. ej. al copiar desde un PDF) y se unen, dejando una advertencia.
    """
    primera = texto.lstrip().splitlines()[0]
    separador = ";" if primera.count(";") > primera.count(",") else ","
    lector = csv.reader(io.StringIO(texto), delimiter=separador)
    crudos: list[tuple[int, list[str]]] = []
    for campos in lector:
        crudos.append((lector.line_num, campos))
    # Quita filas totalmente vacías.
    crudos = [(n, c) for n, c in crudos if any(x.strip() for x in c)]
    if not crudos:
        raise ErrorArchivo(f"{archivo}: el archivo no tiene contenido")

    linea_enc, encabezado = crudos[0]
    nombres = [normalizar_encabezado(c) for c in encabezado]
    faltantes = [c for c in columnas if c not in nombres]
    if faltantes:
        raise ErrorArchivo(f"{archivo}: faltan columnas obligatorias {', '.join(faltantes)}. "
                           f"Se esperan: {', '.join(columnas)}")
    indices = [nombres.index(c) for c in columnas]
    # Columnas opcionales: si no vienen en el archivo se devuelven vacías.
    indices_opc = [nombres.index(c) if c in nombres else None for c in opcionales]
    n = len(nombres)

    salida: list[tuple[int, list[str]]] = []
    i = 1
    while i < len(crudos):
        linea, campos = crudos[i]
        # Quita columnas vacías sobrantes al final (comas finales de Excel).
        while len(campos) > n and campos[-1].strip() == "":
            campos = campos[:-1]
        if len(campos) <= n and i + 1 < len(crudos):
            siguiente = crudos[i + 1][1]
            # Caso 1: la fila quedó corta y la siguiente trae el resto.
            # Caso 2: la fila "parece" completa pero la siguiente es un solo
            #         fragmento sin separadores (p. ej. '2026-11-' + '05').
            if len(siguiente) < n and len(campos) + len(siguiente) - 1 == n:
                unido = campos[:-1] + [campos[-1] + siguiente[0]] + siguiente[1:]
                incidencias.append(Incidencia(
                    archivo, linea, "advertencia", "LINEA_PARTIDA",
                    f"La fila continuaba en la línea {crudos[i + 1][0]}; se unieron ambas líneas.",
                    separador.join(campos) + " ⏎ " + separador.join(siguiente)))
                campos = unido
                i += 1
        if len(campos) != n:
            incidencias.append(Incidencia(archivo, linea, "error", "COLUMNAS",
                                          f"Se esperaban {n} columnas y la fila tiene {len(campos)}; fila excluida.",
                                          separador.join(campos)))
        else:
            salida.append((linea, [campos[k] for k in indices] + [campos[k] if k is not None else "" for k in indices_opc]))
        i += 1
    return separador, salida


def leer_facturas(contenido: bytes, archivo: str = "facturas.csv") -> ResultadoLectura:
    res = ResultadoLectura()
    texto = _decodificar(contenido, archivo, res.incidencias)
    separador, registros = _registros(texto, archivo, COLUMNAS_FACTURAS, res.incidencias, COLUMNAS_FACTURAS_OPCIONALES)
    res.leidas = len(registros) + sum(1 for x in res.incidencias if x.codigo == "COLUMNAS")
    vistas: dict[str, int] = {}
    for linea, (fac, empresa, pais, cliente, moneda, monto, fecha, vence) in registros:
        crudo = separador.join([fac, empresa, pais, cliente, moneda, monto, fecha])
        errores: list[str] = []
        numero = normalizar_referencia(fac)
        if not numero:
            errores.append("número de factura vacío")
        for nombre, valor in (("empresa", empresa), ("pais", pais), ("cliente", cliente)):
            if not normalizar_texto(valor):
                errores.append(f"{nombre} vacío")
        try:
            moneda_n = normalizar_moneda(moneda)
        except ValueError as e:
            errores.append(str(e)); moneda_n = ""
        try:
            monto_n = parsear_monto(monto, separador)
            if monto_n <= 0:
                errores.append(f"monto de factura debe ser mayor que cero ({monto_n})")
        except ValueError as e:
            errores.append(str(e)); monto_n = Decimal(0)
        try:
            fecha_n, convertida = parsear_fecha(fecha)
            if convertida:
                res.incidencias.append(Incidencia(archivo, linea, "advertencia", "FECHA_FORMATO",
                                                  f"Fecha '{fecha}' convertida a {fecha_n}.", crudo))
        except ValueError as e:
            errores.append(str(e)); fecha_n = ""
        vence_n = ""
        if vence.strip():
            try:
                vence_n, _ = parsear_fecha(vence)
                if fecha_n and vence_n < fecha_n:
                    errores.append(f"fecha_vencimiento {vence_n} es anterior a la emisión {fecha_n}")
            except ValueError as e:
                errores.append(f"fecha_vencimiento: {e}")
        if numero and numero in vistas:
            errores.append(f"factura {numero} repetida (ya aparece en la línea {vistas[numero]})")
        if errores:
            res.incidencias.append(Incidencia(archivo, linea, "error", "FILA_INVALIDA",
                                              "Fila excluida: " + "; ".join(errores) + ".", crudo))
            continue
        vistas[numero] = linea
        if numero != normalizar_texto(fac):
            res.incidencias.append(Incidencia(archivo, linea, "info", "NORMALIZADO",
                                              f"Número '{fac}' normalizado a '{numero}'.", crudo))
        if moneda_n not in config.MONEDAS_CONOCIDAS:
            res.incidencias.append(Incidencia(archivo, linea, "advertencia", "MONEDA_NO_HABITUAL",
                                              f"Moneda {moneda_n} distinta de USD, COP y PEN.", crudo))
        res.filas.append(FacturaCSV(linea, numero, normalizar_texto(fac), normalizar_texto(empresa),
                                    normalizar_texto(pais).upper(), normalizar_texto(cliente),
                                    moneda_n, monto_n, fecha_n, vence_n))
    return res


def leer_pagos(contenido: bytes, archivo: str = "pagos.csv") -> ResultadoLectura:
    res = ResultadoLectura()
    texto = _decodificar(contenido, archivo, res.incidencias)
    separador, registros = _registros(texto, archivo, COLUMNAS_PAGOS, res.incidencias)
    res.leidas = len(registros) + sum(1 for x in res.incidencias if x.codigo == "COLUMNAS")
    vistas: dict[str, tuple[int, tuple]] = {}
    for linea, (tx, fecha, ref, moneda, monto, estado, comision) in registros:
        crudo = separador.join([tx, fecha, ref, moneda, monto, estado, comision])
        errores: list[str] = []
        transaccion = normalizar_transaccion(tx)
        if not transaccion:
            errores.append("transacción vacía")
        referencia = normalizar_referencia(ref)
        if not referencia:
            errores.append("referencia vacía")
        try:
            moneda_n = normalizar_moneda(moneda)
        except ValueError as e:
            errores.append(str(e)); moneda_n = ""
        try:
            estado_n = normalizar_estado_pago(estado)
        except ValueError as e:
            errores.append(str(e)); estado_n = ""
        try:
            monto_n = parsear_monto(monto, separador)
        except ValueError as e:
            errores.append(str(e)); monto_n = None
        try:
            comision_n = parsear_monto(comision, separador) if normalizar_texto(comision) else Decimal("0.00")
            if comision_n < 0:
                errores.append(f"comisión negativa ({comision_n})")
        except ValueError as e:
            errores.append(str(e)); comision_n = Decimal(0)
        try:
            fecha_n, convertida = parsear_fecha(fecha)
            if convertida:
                res.incidencias.append(Incidencia(archivo, linea, "advertencia", "FECHA_FORMATO",
                                                  f"Fecha '{fecha}' convertida a {fecha_n}.", crudo))
        except ValueError as e:
            errores.append(str(e)); fecha_n = ""

        if monto_n is not None and estado_n == "aprobado" and monto_n <= 0:
            errores.append(f"pago aprobado con monto no positivo ({monto_n})")
        if monto_n is not None and estado_n == "reembolso":
            if monto_n == 0:
                errores.append("reembolso con monto cero")
            elif monto_n > 0:
                res.incidencias.append(Incidencia(archivo, linea, "advertencia", "REEMBOLSO_POSITIVO",
                                                  f"Reembolso {transaccion} con monto positivo; se toma como -{monto_n}.",
                                                  crudo))
                monto_n = -monto_n
        if errores:
            res.incidencias.append(Incidencia(archivo, linea, "error", "FILA_INVALIDA",
                                              "Fila excluida: " + "; ".join(errores) + ".", crudo))
            continue

        firma = (fecha_n, referencia, moneda_n, monto_n, estado_n, comision_n)
        if transaccion in vistas:
            linea_previa, firma_previa = vistas[transaccion]
            if firma == firma_previa:
                res.incidencias.append(Incidencia(
                    archivo, linea, "advertencia", "TX_DUPLICADA",
                    f"Transacción {transaccion} repetida idéntica a la línea {linea_previa}; se cuenta una sola vez.",
                    crudo))
            else:
                res.incidencias.append(Incidencia(
                    archivo, linea, "error", "TX_CONFLICTO",
                    f"Transacción {transaccion} repetida con datos distintos a la línea {linea_previa}; "
                    f"se conserva la primera aparición y esta fila se excluye para revisión.", crudo))
            continue
        vistas[transaccion] = (linea, firma)
        if ref != referencia:
            res.incidencias.append(Incidencia(archivo, linea, "info", "NORMALIZADO",
                                              f"Referencia '{ref}' normalizada a '{referencia}'.", crudo))
        if comision_n > abs(monto_n):
            res.incidencias.append(Incidencia(archivo, linea, "advertencia", "COMISION_ALTA",
                                              f"Comisión {comision_n} mayor que el monto {monto_n}.", crudo))
        res.filas.append(PagoCSV(linea, transaccion, fecha_n, referencia, normalizar_texto(ref),
                                 moneda_n, monto_n, estado_n, comision_n))

    # Posibles cobros dobles: transacciones distintas, misma referencia, fecha, moneda y monto.
    grupos: dict[tuple, list[PagoCSV]] = {}
    for p in res.filas:
        if p.estado == "aprobado":
            grupos.setdefault((p.referencia, p.fecha, p.moneda, p.monto), []).append(p)
    for (ref, fecha, moneda, monto), pagos in grupos.items():
        if len(pagos) > 1:
            txs = ", ".join(p.transaccion for p in pagos)
            res.incidencias.append(Incidencia(
                archivo, pagos[1].linea, "advertencia", "POSIBLE_COBRO_DOBLE",
                f"{txs}: transacciones distintas con la misma referencia {ref}, fecha {fecha} y monto "
                f"{monto} {moneda}. Ambas se cuentan (son transacciones diferentes); revisar con la pasarela."))
    return res
