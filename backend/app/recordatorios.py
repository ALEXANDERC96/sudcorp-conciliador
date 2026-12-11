"""Recordatorios de cobro por canal (Microsoft Teams, correo, WhatsApp).

Estado actual: la estructura está completa (canales, destinatarios, mensaje,
registro y estados), pero NINGÚN canal está integrado todavía. Cada canal tiene
un adaptador `enviar`; mientras sea None, el recordatorio queda registrado como
"pendiente" con el motivo "integración pendiente". Para integrar un canal basta
con implementar su función (por ejemplo con Microsoft Graph, SMTP o la API de
WhatsApp Business) y asignarla en CANALES: el endpoint, la tabla y la interfaz
no cambian.

Estados: pendiente (registrado, aún no enviado), enviado, error (contacto no
válido o fallo del proveedor).
"""
from __future__ import annotations

import json
import re
import sqlite3
from dataclasses import dataclass
from typing import Callable

from .conciliacion import ahora
from .db import transaccion

# Firma del adaptador: (contacto, asunto, mensaje) -> id del mensaje en el proveedor.
# Debe lanzar una excepción si el proveedor rechaza el envío.
Adaptador = Callable[[str, str, str], str]


@dataclass(frozen=True)
class Canal:
    clave: str
    nombre: str
    tipo_contacto: str          # cómo se identifica al destinatario
    ejemplo: str
    patron: re.Pattern
    enviar: Adaptador | None = None  # None = integración pendiente

    @property
    def integrado(self) -> bool:
        return self.enviar is not None


CANALES: dict[str, Canal] = {
    "teams": Canal("teams", "Microsoft Teams", "Usuario de Teams (correo corporativo)", "cobranza@cliente.com",
                   re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")),
    "correo": Canal("correo", "Correo electrónico", "Correo electrónico", "pagos@cliente.com",
                    re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")),
    "whatsapp": Canal("whatsapp", "WhatsApp", "Número con código de país", "+593991234567",
                      re.compile(r"^\+\d{8,15}$")),
}
ESTADOS = ("pendiente", "enviado", "error")


def describir_canales() -> list[dict]:
    return [{"clave": c.clave, "nombre": c.nombre, "tipo_contacto": c.tipo_contacto, "ejemplo": c.ejemplo,
             "integrado": c.integrado} for c in CANALES.values()]


def _intentar(canal: Canal, contacto: str, asunto: str, mensaje: str) -> tuple[str, str]:
    """Devuelve (estado, detalle) para un destinatario."""
    if not canal.patron.match(contacto):
        return "error", f"Contacto no válido para {canal.nombre}: se esperaba {canal.tipo_contacto.lower()} (ej. {canal.ejemplo})"
    if canal.enviar is None:
        return "pendiente", f"Integración con {canal.nombre} pendiente de implementación: el recordatorio quedó registrado en cola"
    try:
        id_proveedor = canal.enviar(contacto, asunto, mensaje)
    except Exception as e:  # el proveedor rechazó o falló
        return "error", f"{canal.nombre} rechazó el envío: {e}"
    return "enviado", f"Enviado por {canal.nombre} (id {id_proveedor})"


def registrar(con: sqlite3.Connection, canal_clave: str, asunto: str, destinatarios: list[dict]) -> list[dict]:
    """Crea un recordatorio por destinatario e intenta enviarlo por el canal.

    destinatarios: [{"cliente", "contacto", "facturas": [...], "pais", "mensaje"}]
    """
    canal = CANALES.get(canal_clave)
    if canal is None:
        raise ValueError(f"Canal no soportado: '{canal_clave}'. Use: {', '.join(CANALES)}")
    if not destinatarios:
        raise ValueError("Seleccione al menos un destinatario")
    if len(destinatarios) > 200:
        raise ValueError("Máximo 200 destinatarios por envío")
    creados: list[int] = []
    with transaccion(con):
        for d in destinatarios:
            cliente = str(d.get("cliente", "")).strip()
            contacto = str(d.get("contacto", "")).strip()
            mensaje = str(d.get("mensaje", "")).strip()
            if not cliente or not mensaje:
                raise ValueError("Cada destinatario necesita cliente y mensaje")
            if len(mensaje) > 4000:
                raise ValueError(f"El mensaje para {cliente} supera los 4000 caracteres")
            estado, detalle = _intentar(canal, contacto, asunto, mensaje)
            cur = con.execute(
                """INSERT INTO recordatorios (creado_en, canal, cliente, contacto, pais, facturas_json, asunto,
                                              mensaje, estado, detalle, actualizado_en)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (ahora(), canal.clave, cliente, contacto, str(d.get("pais", "")), json.dumps(d.get("facturas", [])),
                 asunto.strip(), mensaje, estado, detalle, ahora()))
            creados.append(cur.lastrowid)
    return [r for r in listar(con) if r["id"] in creados]


def reintentar(con: sqlite3.Connection, rid: int) -> dict:
    fila = con.execute("SELECT * FROM recordatorios WHERE id = ?", (rid,)).fetchone()
    if fila is None:
        raise LookupError(f"No existe el recordatorio {rid}")
    if fila["estado"] == "enviado":
        raise ValueError("El recordatorio ya fue enviado")
    estado, detalle = _intentar(CANALES[fila["canal"]], fila["contacto"], fila["asunto"], fila["mensaje"])
    with transaccion(con):
        con.execute("UPDATE recordatorios SET estado = ?, detalle = ?, intentos = intentos + 1, actualizado_en = ? WHERE id = ?",
                    (estado, detalle, ahora(), rid))
    return next(r for r in listar(con) if r["id"] == rid)


def listar(con: sqlite3.Connection, pais: str | None = None) -> list[dict]:
    salida = []
    for r in con.execute("SELECT * FROM recordatorios ORDER BY id DESC").fetchall():
        d = dict(r)
        d["facturas"] = json.loads(d.pop("facturas_json"))
        d["canal_nombre"] = CANALES[d["canal"]].nombre if d["canal"] in CANALES else d["canal"]
        if pais and d["pais"] != pais:
            continue
        salida.append(d)
    return salida
