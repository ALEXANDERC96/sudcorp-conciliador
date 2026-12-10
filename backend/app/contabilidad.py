"""Asiento contable que se registraría por un aviso de pago aceptado.

Plan de cuentas simplificado y ficticio (los códigos reales dependen del plan
de cada empresa). El asiento siempre cuadra: suma del debe = suma del haber.
"""
from dataclasses import asdict, dataclass
from decimal import Decimal

from .normalizacion import a_texto

CERO = Decimal("0.00")

CUENTAS = {
    "pasarela": ("1.1.01.05", "Bancos - Fondos en pasarela de pagos"),
    "clientes": ("1.1.02.01", "Cuentas por cobrar clientes"),
    "anticipos": ("2.1.04.01", "Anticipos y saldos a favor de clientes"),
    "por_identificar": ("2.1.04.02", "Cobros por identificar"),
    "comisiones": ("5.2.03.01", "Gasto comisiones pasarela de pagos"),
}


@dataclass
class LineaAsiento:
    cuenta: str
    nombre_cuenta: str
    debe: str
    haber: str
    glosa: str


def _linea(clave: str, debe: Decimal, haber: Decimal, glosa: str) -> LineaAsiento:
    codigo, nombre = CUENTAS[clave]
    return LineaAsiento(codigo, nombre, a_texto(debe), a_texto(haber), glosa)


def generar_asiento(pago: dict, factura: dict | None, saldo_antes: Decimal, aplicable: bool) -> list[dict]:
    """Devuelve las líneas (cuenta, debe, haber) del asiento.

    pago: transaccion, monto (Decimal), comision (Decimal), estado, moneda.
    factura: fila de la factura o None si la referencia no existe.
    saldo_antes: saldo pendiente de la factura antes de este pago.
    aplicable: False si la moneda no coincide (el pago no se aplica a la factura).
    """
    tx = pago["transaccion"]
    monto = abs(pago["monto"])
    comision = pago.get("comision") or CERO
    lineas: list[LineaAsiento] = []
    destino = f"{factura['factura']} - {factura['cliente']}" if factura is not None else pago["referencia"]

    if pago["estado"] == "aprobado":
        lineas.append(_linea("pasarela", monto - comision, CERO, f"Cobro {tx} por pasarela"))
        if comision > 0:
            lineas.append(_linea("comisiones", comision, CERO, f"Comisión pasarela {tx}"))
        if factura is not None and aplicable:
            aplicado = min(monto, max(saldo_antes, CERO))
            exceso = monto - aplicado
            if aplicado > 0:
                lineas.append(_linea("clientes", CERO, aplicado, f"Cancela factura {destino}"))
            if exceso > 0:
                lineas.append(_linea("anticipos", CERO, exceso, f"Pago en exceso factura {destino}"))
        else:
            motivo = "moneda distinta a la factura" if factura is not None else "referencia sin factura"
            lineas.append(_linea("por_identificar", CERO, monto, f"{tx}: {motivo} ({destino})"))
    elif pago["estado"] == "reembolso":
        cuenta = "clientes" if (factura is not None and aplicable) else "por_identificar"
        lineas.append(_linea(cuenta, monto, CERO, f"Reembolso {tx} ({destino})"))
        lineas.append(_linea("pasarela", CERO, monto, f"Devolución {tx} por pasarela"))
    # 'rechazado': no hay movimiento de dinero, no se genera asiento.
    return [asdict(x) for x in lineas]
