"""Reglas de normalización de datos (documentadas en docs/reglas_conciliacion.md).

Todas las funciones son puras: reciben texto crudo y devuelven el valor
normalizado o lanzan ValueError con un mensaje en español.
"""
import re
import unicodedata
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

DOS_DECIMALES = Decimal("0.01")
_GUIONES = dict.fromkeys(map(ord, "‐‑‒–—―−"), "-")
_ESPACIOS = re.compile(r"\s+")


def quitar_tildes(texto: str) -> str:
    descompuesto = unicodedata.normalize("NFKD", texto)
    return "".join(c for c in descompuesto if not unicodedata.combining(c))


def normalizar_texto(valor: str | None) -> str:
    """Recorta extremos y reduce espacios internos repetidos a uno."""
    if valor is None:
        return ""
    return _ESPACIOS.sub(" ", unicodedata.normalize("NFKC", valor)).strip()


def normalizar_encabezado(valor: str) -> str:
    """'Transacción ' -> 'transaccion'; 'Fecha Emision' -> 'fecha_emision'."""
    return quitar_tildes(normalizar_texto(valor)).lower().replace(" ", "_")


def normalizar_referencia(valor: str | None) -> str:
    """Clave de cruce factura <-> pago.

    1. Normaliza Unicode (NFKC) y convierte guiones tipográficos en '-'.
    2. Elimina TODOS los espacios (al inicio, al final e internos).
    3. Convierte a MAYÚSCULAS.
    Ej.: ' pe-f001-0333 ' -> 'PE-F001-0333'.
    """
    if valor is None:
        return ""
    texto = unicodedata.normalize("NFKC", valor).translate(_GUIONES)
    return _ESPACIOS.sub("", texto).upper()


def normalizar_transaccion(valor: str | None) -> str:
    return normalizar_referencia(valor)


def normalizar_moneda(valor: str | None) -> str:
    moneda = normalizar_texto(valor).upper()
    if not re.fullmatch(r"[A-Z]{3}", moneda):
        raise ValueError(f"moneda inválida '{valor}': se espera un código ISO de 3 letras")
    return moneda


_ESTADOS = {
    "aprobado": "aprobado", "aprobada": "aprobado",
    "rechazado": "rechazado", "rechazada": "rechazado",
    "reembolso": "reembolso", "reembolsado": "reembolso", "reembolsada": "reembolso",
}


def normalizar_estado_pago(valor: str | None) -> str:
    clave = quitar_tildes(normalizar_texto(valor)).lower()
    if clave not in _ESTADOS:
        raise ValueError(f"estado de pago desconocido '{valor}' (válidos: aprobado, rechazado, reembolso)")
    return _ESTADOS[clave]


def parsear_monto(valor: str | None, separador_csv: str = ",") -> Decimal:
    """Convierte texto a Decimal exacto con 2 decimales.

    Acepta '1150.00', '1,150.00', '1.150,00', '3850000' y, si el CSV usa ';',
    la coma decimal '1150,50'. Quita espacios y símbolos de moneda.
    """
    texto = normalizar_texto(valor).replace(" ", "")
    texto = re.sub(r"^(USD|COP|PEN|S/|\$)", "", texto, flags=re.IGNORECASE)
    if not texto:
        raise ValueError("monto vacío")
    if "," in texto and "." in texto:
        # El separador que aparece al final es el decimal.
        if texto.rfind(",") > texto.rfind("."):
            texto = texto.replace(".", "").replace(",", ".")
        else:
            texto = texto.replace(",", "")
    elif "," in texto:
        if separador_csv == ";":
            texto = texto.replace(",", ".")
        else:
            raise ValueError(f"monto ambiguo '{valor}'")
    try:
        numero = Decimal(texto)
    except InvalidOperation:
        raise ValueError(f"monto no numérico '{valor}'") from None
    if not numero.is_finite():
        raise ValueError(f"monto no numérico '{valor}'")
    return numero.quantize(DOS_DECIMALES, rounding=ROUND_HALF_UP)


def parsear_fecha(valor: str | None) -> tuple[str, bool]:
    """Devuelve (fecha ISO AAAA-MM-DD, convertida?).

    Acepta ISO (formato del enunciado). También DD/MM/AAAA, que se convierte
    y se informa como advertencia.
    """
    texto = normalizar_texto(valor)
    if not texto:
        raise ValueError("fecha vacía")
    try:
        return date.fromisoformat(texto).isoformat(), False
    except ValueError:
        pass
    try:
        return datetime.strptime(texto, "%d/%m/%Y").date().isoformat(), True
    except ValueError:
        raise ValueError(f"fecha inválida '{valor}' (se espera AAAA-MM-DD)") from None


def a_texto(valor: Decimal) -> str:
    """Decimal -> texto con 2 decimales para guardar en la BD y exportar."""
    return str(valor.quantize(DOS_DECIMALES, rounding=ROUND_HALF_UP))


def a_decimal(valor: str | None) -> Decimal:
    return Decimal(valor or "0")
