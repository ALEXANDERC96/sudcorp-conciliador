"""País de cada registro, para los filtros por país.

Regla (en orden):
1. Factura: columna `pais` del CSV (EC/CO/PE o el nombre del país).
2. Pago o aviso con factura existente: el país de esa factura.
3. Pago o aviso sin factura: el prefijo de la referencia (EC-, CO-, PE-).
4. Si nada de lo anterior aplica: "" (sin país identificado).
"""
from __future__ import annotations

import re

from .normalizacion import normalizar_texto, quitar_tildes

PAISES = {"EC": "Ecuador", "CO": "Colombia", "PE": "Perú"}
_NOMBRES = {quitar_tildes(v).upper(): k for k, v in PAISES.items()}
_PREFIJO = re.compile(r"(?<![A-Z0-9])(EC|CO|PE)-", re.IGNORECASE)


def codigo_pais(valor: str | None) -> str:
    """'EC', 'ec', 'Ecuador' -> 'EC'. Devuelve '' si no es un país del grupo."""
    texto = quitar_tildes(normalizar_texto(valor)).upper()
    if texto in PAISES:
        return texto
    return _NOMBRES.get(texto, "")


def pais_de_referencia(referencia: str | None) -> str:
    """País según el prefijo del número de factura (EC-001-..., CO-FE-..., PE-F001-...)."""
    m = _PREFIJO.match((referencia or "").strip())
    return m.group(1).upper() if m else ""


def pais_en_texto(texto: str | None) -> str:
    """Primer prefijo de país que aparezca en un texto (para filas de incidencias)."""
    m = _PREFIJO.search(texto or "")
    return m.group(1).upper() if m else ""


def pais_de_pago(referencia: str | None, factura: dict | None) -> str:
    if factura is not None:
        return codigo_pais(factura["pais"]) or pais_de_referencia(factura["factura"])
    return pais_de_referencia(referencia)


def validar_filtro(pais: str | None) -> str | None:
    """None o '' = todos los países. Lanza ValueError si el código no existe."""
    if not pais or pais.upper() in ("TODOS", "ALL"):
        return None
    codigo = codigo_pais(pais)
    if not codigo:
        raise ValueError(f"País no reconocido: '{pais}'. Use EC, CO o PE.")
    return codigo
