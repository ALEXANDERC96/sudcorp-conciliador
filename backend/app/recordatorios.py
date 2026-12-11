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
TIPOS_RECORDATORIO = {
    "cobro": "Recordatorio de cobro: a clientes con facturas pendientes de pago",
    "pago": "Recordatorio de pago: al responsable interno de cada empresa, con las facturas y obligaciones pendientes",
}
CAMPO_CONTACTO = {"teams": "teams", "correo": "correo", "whatsapp": "telefono"}
CARGO_RESPONSABLE = "Responsable de cobranzas y tesorería"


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


def registrar(con: sqlite3.Connection, canal_clave: str, asunto: str, destinatarios: list[dict],
              tipo: str = "cobro") -> list[dict]:
    """Crea un recordatorio por destinatario e intenta enviarlo por el canal.

    tipo: "cobro" (a clientes) o "pago" (a responsables internos).
    destinatarios: [{"cliente", "contacto", "facturas": [...], "pais", "mensaje", "clave_contacto"}]
    Un contacto válido se guarda en la tabla contactos para el próximo envío.
    """
    if tipo not in TIPOS_RECORDATORIO:
        raise ValueError(f"Tipo de recordatorio no soportado: '{tipo}'. Use cobro o pago")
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
            if estado != "error" and d.get("clave_contacto"):
                _guardar_contacto_canal(con, str(d["clave_contacto"]), cliente, canal.clave, contacto)
            cur = con.execute(
                """INSERT INTO recordatorios (creado_en, tipo, canal, cliente, contacto, pais, facturas_json, asunto,
                                              mensaje, estado, detalle, actualizado_en)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (ahora(), tipo, canal.clave, cliente, contacto, str(d.get("pais", "")), json.dumps(d.get("facturas", [])),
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


def listar(con: sqlite3.Connection, pais: str | None = None, tipo: str | None = None) -> list[dict]:
    salida = []
    for r in con.execute("SELECT * FROM recordatorios ORDER BY id DESC").fetchall():
        d = dict(r)
        d["facturas"] = json.loads(d.pop("facturas_json"))
        d["canal_nombre"] = CANALES[d["canal"]].nombre if d["canal"] in CANALES else d["canal"]
        if (pais and d["pais"] != pais) or (tipo and d["tipo"] != tipo):
            continue
        salida.append(d)
    return salida


# ---------------------------------------------------------------- contactos

def _guardar_contacto_canal(con: sqlite3.Connection, clave: str, nombre: str, canal: str, valor: str) -> None:
    tipo = "responsable" if clave.startswith("empresa:") else "cliente"
    campo = CAMPO_CONTACTO[canal]
    con.execute(f"""INSERT INTO contactos (clave, tipo, nombre, {campo}, actualizado_en) VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(clave) DO UPDATE SET {campo} = excluded.{campo}, actualizado_en = excluded.actualizado_en""",
                (clave, tipo, nombre if tipo == "cliente" else "", valor, ahora()))


def _contactos(con: sqlite3.Connection) -> dict[str, dict]:
    return {r["clave"]: dict(r) for r in con.execute("SELECT * FROM contactos").fetchall()}


def responsables(con: sqlite3.Connection) -> list[dict]:
    """Un responsable por empresa de las facturas cargadas (y los ya guardados)."""
    guardados = _contactos(con)
    empresas = {r["empresa"]: r["pais"] for r in con.execute("SELECT DISTINCT empresa, pais FROM facturas").fetchall()}
    for clave, c in guardados.items():
        if c["tipo"] == "responsable":
            empresas.setdefault(clave.split(":", 1)[1], "")
    salida = []
    for empresa, pais in sorted(empresas.items()):
        c = guardados.get(f"empresa:{empresa}", {})
        salida.append({"clave": f"empresa:{empresa}", "empresa": empresa, "pais": pais,
                       "nombre": c.get("nombre", ""), "cargo": c.get("cargo") or CARGO_RESPONSABLE,
                       "correo": c.get("correo", ""), "telefono": c.get("telefono", ""), "teams": c.get("teams", ""),
                       "guardado": bool(c)})
    return salida


def guardar_responsable(con: sqlite3.Connection, empresa: str, datos: dict) -> dict:
    empresa = empresa.strip()
    if not empresa:
        raise ValueError("Indique la empresa")
    limpio = {k: str(datos.get(k, "")).strip() for k in ("nombre", "cargo", "correo", "telefono", "teams")}
    for campo, canal in (("correo", "correo"), ("telefono", "whatsapp"), ("teams", "teams")):
        if limpio[campo] and not CANALES[canal].patron.match(limpio[campo]):
            raise ValueError(f"{campo}: formato no válido (ej. {CANALES[canal].ejemplo})")
    with transaccion(con):
        con.execute("""INSERT INTO contactos (clave, tipo, nombre, cargo, correo, telefono, teams, actualizado_en)
                       VALUES (?, 'responsable', ?, ?, ?, ?, ?, ?)
                       ON CONFLICT(clave) DO UPDATE SET nombre = excluded.nombre, cargo = excluded.cargo,
                         correo = excluded.correo, telefono = excluded.telefono, teams = excluded.teams,
                         actualizado_en = excluded.actualizado_en""",
                    (f"empresa:{empresa}", limpio["nombre"], limpio["cargo"], limpio["correo"], limpio["telefono"],
                     limpio["teams"], ahora()))
    return next(r for r in responsables(con) if r["empresa"] == empresa)


# ---------------------------------------------------------------- destinatarios

def _item_factura(f: dict) -> dict:
    return {"tipo_item": "factura", "referencia": f["factura"], "descripcion": f"Factura de {f['cliente']}",
            "cliente": f["cliente"], "moneda": f["moneda"], "monto": f["saldo_pendiente"], "interes": f["interes"],
            "total": f["total_a_pagar"], "fecha_vencimiento": f["fecha_vencimiento"],
            "dias_para_vencer": f["dias_para_vencer"], "alerta": f["alerta"], "alerta_texto": f["alerta_texto"],
            "estado": f["estado"]}


def _totales(items: list[dict]) -> dict[str, str]:
    from decimal import Decimal
    t: dict[str, Decimal] = {}
    for i in items:
        if i["tipo_item"] == "factura":
            t[i["moneda"]] = t.get(i["moneda"], Decimal(0)) + Decimal(i["total"])
    return {m: str(v) for m, v in t.items()}


def destinatarios(con: sqlite3.Connection, tipo: str, pais: str | None = None) -> list[dict]:
    """Destinatarios sugeridos con sus facturas asociadas y vencimientos.

    cobro: un destinatario por cliente con saldo pendiente.
    pago:  un destinatario por empresa (su responsable interno) con las facturas
           pendientes de pago, las devoluciones por cobros en exceso y los pagos
           por identificar de su país.
    """
    from .conciliacion import listar_facturas, pagos_no_asociados
    if tipo not in TIPOS_RECORDATORIO:
        raise ValueError("Tipo de recordatorio no soportado. Use cobro o pago")
    facturas = listar_facturas(con, pais)
    contactos = _contactos(con)
    grupos: dict[str, dict] = {}
    if tipo == "cobro":
        for f in facturas:
            if _positivo(f["saldo_pendiente"]):
                clave = f"cliente:{f['cliente']}"
                g = grupos.setdefault(clave, {"clave": clave, "destinatario": f["cliente"], "cargo": "Cliente",
                                              "empresa": f["empresa"], "pais": f["pais"], "items": []})
                g["items"].append(_item_factura(f))
    else:
        empresa_de_pais: dict[str, str] = {}
        for f in facturas:
            empresa_de_pais.setdefault(f["pais"], f["empresa"])
            clave = f"empresa:{f['empresa']}"
            if _positivo(f["saldo_pendiente"]) or _positivo(f["exceso"]):
                c = contactos.get(clave, {})
                g = grupos.setdefault(clave, {"clave": clave, "destinatario": c.get("nombre") or f"Responsable de {f['empresa']} (sin configurar)",
                                              "cargo": c.get("cargo") or CARGO_RESPONSABLE, "empresa": f["empresa"],
                                              "pais": f["pais"], "items": []})
                if _positivo(f["saldo_pendiente"]):
                    g["items"].append(_item_factura(f))
                if _positivo(f["exceso"]):
                    g["items"].append({"tipo_item": "devolucion", "referencia": f["factura"],
                                       "descripcion": f"Cobro en exceso de {f['cliente']}: definir devolución o anticipo",
                                       "cliente": f["cliente"], "moneda": f["moneda"], "monto": f["exceso"], "interes": "0.00",
                                       "total": f["exceso"], "fecha_vencimiento": "", "dias_para_vencer": None,
                                       "alerta": None, "alerta_texto": "Obligación", "estado": f["estado"]})
        for p in pagos_no_asociados(con, pais):
            empresa = empresa_de_pais.get(p["pais"])
            if not empresa or p["estado"] == "rechazado":
                continue
            clave = f"empresa:{empresa}"
            c = contactos.get(clave, {})
            g = grupos.setdefault(clave, {"clave": clave, "destinatario": c.get("nombre") or f"Responsable de {empresa} (sin configurar)",
                                          "cargo": c.get("cargo") or CARGO_RESPONSABLE, "empresa": empresa,
                                          "pais": p["pais"], "items": []})
            g["items"].append({"tipo_item": "por_identificar", "referencia": p["transaccion"],
                               "descripcion": f"Pago sin factura con referencia {p['referencia']}: identificar al cliente",
                               "cliente": "", "moneda": p["moneda"], "monto": p["monto"], "interes": "0.00",
                               "total": p["monto"], "fecha_vencimiento": "", "dias_para_vencer": None,
                               "alerta": None, "alerta_texto": "Por identificar", "estado": ""})
    salida = []
    for g in grupos.values():
        c = contactos.get(g["clave"], {})
        vencimientos = sorted(i["fecha_vencimiento"] for i in g["items"] if i["fecha_vencimiento"])
        g.update({"tipo": tipo, "contactos": {"correo": c.get("correo", ""), "whatsapp": c.get("telefono", ""), "teams": c.get("teams", "")},
                  "proximo_vencimiento": vencimientos[0] if vencimientos else "",
                  "totales": _totales(g["items"]),
                  "alertas": sorted({i["alerta"] for i in g["items"] if i["alerta"]})})
        salida.append(g)
    return sorted(salida, key=lambda g: (g["proximo_vencimiento"] or "9999", g["destinatario"]))


def _positivo(valor) -> bool:
    from .normalizacion import a_decimal
    return a_decimal(valor) > 0