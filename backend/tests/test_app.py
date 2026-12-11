"""Pruebas automáticas con los datos originales del enunciado.

Ejecutar desde backend/:  python -m pytest -q
"""
import hashlib
import hmac
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import config

DATA = Path(__file__).resolve().parents[2] / "data"
CLAVE = "sudcorp-prueba-2026"
AVISO1 = (DATA / "avisos" / "aviso1.json").read_bytes()
FIRMA1 = "a8e551e20f83ae7355dda46020063f2bd25b8f89227ff51ca001c8a7f6d89c30"
AVISO3 = (DATA / "avisos" / "aviso3.json").read_bytes()
FIRMA3 = "f8013a32cf5950d670224038755a7aa776ab9dfb526c30b54e828ec0467caaf5"


@pytest.fixture()
def cliente(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "prueba.db")
    monkeypatch.setenv("SUDCORP_HMAC_SECRET", CLAVE)
    monkeypatch.setenv("SUDCORP_FECHA_HOY", "2026-12-10")  # fecha fija para vencimientos
    from app.main import app
    with TestClient(app) as c:
        yield c


def cargar(cliente, facturas: bytes | None = None, pagos: bytes | None = None):
    archivos = {
        "facturas": ("facturas.csv", facturas or (DATA / "facturas.csv").read_bytes(), "text/csv"),
        "pagos": ("pagos.csv", pagos or (DATA / "pagos.csv").read_bytes(), "text/csv"),
    }
    r = cliente.post("/api/conciliacion", files=archivos)
    assert r.status_code == 200, r.text
    return r.json()


def test_datos_originales_sin_modificar():
    assert hmac.new(CLAVE.encode(), AVISO1, hashlib.sha256).hexdigest() == FIRMA1
    assert len((DATA / "pagos.csv").read_text(encoding="utf-8").strip().splitlines()) == 14


def test_estados_de_facturas(cliente):
    datos = cargar(cliente)
    estados = {f["factura"]: (f["estado"], f["total_cobrado"], f["saldo_pendiente"]) for f in datos["facturas"]}
    assert estados == {
        "EC-001-001-000101": ("Pendiente", "0.00", "1150.00"),      # cobrado y reembolsado
        "EC-001-001-000102": ("Pagada", "480.50", "0.00"),          # dos pagos parciales
        "EC-001-001-000103": ("Pendiente", "0.00", "2300.00"),      # pago rechazado
        "EC-001-001-000104": ("Pendiente", "0.00", "95.20"),
        "CO-FE-2045": ("Pagada", "3850000.00", "0.00"),             # TX-90005 duplicada cuenta una vez
        "CO-FE-2046": ("Pago en exceso", "24800000.00", "0.00"),     # dos transacciones distintas
        "CO-FE-2047": ("Pendiente", "0.00", "760000.00"),
        "PE-F001-0331": ("Pagada", "5200.00", "0.00"),
        "PE-F001-0332": ("Observada", "0.00", "1890.40"),           # pago en USD
        "PE-F001-0333": ("Pagada", "9700.00", "0.00"),              # referencia normalizada
    }
    obs = next(f for f in datos["facturas"] if f["factura"] == "PE-F001-0332")
    assert "TX-90009" in obs["motivo"] and "USD" in obs["motivo"]
    assert [p["transaccion"] for p in datos["no_asociados"]] == ["TX-90010"]


def test_totales_por_moneda(cliente):
    tot = {t["moneda"]: t for t in cargar(cliente)["totales"]}
    assert set(tot) == {"USD", "COP", "PEN"}
    assert Decimal(str(tot["USD"]["cobrado"])) == Decimal("480.50")
    assert Decimal(str(tot["USD"]["comisiones"])) == Decimal("48.92")
    assert Decimal(str(tot["USD"]["saldo_pendiente"])) == Decimal("3545.20")
    assert Decimal(str(tot["COP"]["cobrado"])) == Decimal("28650000")
    assert Decimal(str(tot["COP"]["comisiones"])) == Decimal("859500")
    assert Decimal(str(tot["COP"]["saldo_pendiente"])) == Decimal("760000")
    assert Decimal(str(tot["PEN"]["cobrado"])) == Decimal("14900")
    assert Decimal(str(tot["PEN"]["comisiones"])) == Decimal("447")
    assert Decimal(str(tot["PEN"]["saldo_pendiente"])) == Decimal("1890.40")


def test_incidencias_detectadas(cliente):
    codigos = {(i["codigo"], i["linea"]) for i in cargar(cliente)["incidencias"]}
    assert ("TX_DUPLICADA", 7) in codigos
    assert any(c == "POSIBLE_COBRO_DOBLE" for c, _ in codigos)
    assert ("NORMALIZADO", 13) in codigos


def test_linea_partida_como_en_el_pdf(cliente):
    texto = (DATA / "facturas.csv").read_text(encoding="utf-8").replace(
        "USD,480.50,2026-11-05", "USD,480.50,2026-11-\n05")
    datos = cargar(cliente, facturas=texto.encode("utf-8"))
    assert len(datos["facturas"]) == 10
    assert any(i["codigo"] == "LINEA_PARTIDA" for i in datos["incidencias"])


def test_filas_invalidas_se_excluyen(cliente):
    pagos = (b"transaccion,fecha,referencia,moneda,monto,estado,comision\n"
             b"TX-1,2026-11-04,EC-001-001-000101,USD,abc,aprobado,0\n"
             b"TX-2,2026-13-40,EC-001-001-000101,USD,10,aprobado,0\n"
             b"TX-3,2026-11-04,EC-001-001-000101,USD,10,pendiente,0\n"
             b"TX-4,2026-11-04,EC-001-001-000101,USD,10,aprobado,0\n"
             b"TX-4,2026-11-04,EC-001-001-000101,USD,99,aprobado,0\n")
    datos = cargar(cliente, pagos=pagos)
    errores = [i for i in datos["incidencias"] if i["severidad"] == "error"]
    assert len(errores) == 4
    f = next(f for f in datos["facturas"] if f["factura"] == "EC-001-001-000101")
    assert (f["estado"], f["total_cobrado"]) == ("Pago parcial", "10.00")


def test_archivo_sin_columnas(cliente):
    r = cliente.post("/api/conciliacion", files={
        "facturas": ("f.csv", b"a,b\n1,2\n", "text/csv"),
        "pagos": ("p.csv", (DATA / "pagos.csv").read_bytes(), "text/csv")})
    assert r.status_code == 422 and "faltan columnas" in r.json()["detail"]


def test_avisos_del_enunciado_y_persistencia(cliente, tmp_path):
    cargar(cliente)
    r1 = cliente.post("/api/avisos", content=AVISO1, headers={"X-Firma": FIRMA1, "Content-Type": "application/json"})
    assert r1.status_code == 200 and r1.json()["resultado"] == "Aceptado"
    cuerpo = r1.json()
    assert cuerpo["factura"]["estado_anterior"] == "Pendiente"
    assert cuerpo["factura"]["estado_nuevo"] == "Pagada"
    debe = sum(Decimal(l["debe"]) for l in cuerpo["asiento"])
    haber = sum(Decimal(l["haber"]) for l in cuerpo["asiento"])
    assert debe == haber == Decimal("95.20")

    r2 = cliente.post("/api/avisos", content=AVISO1, headers={"X-Firma": FIRMA1})
    assert r2.status_code == 200 and r2.json()["resultado"] == "Duplicado"

    r3 = cliente.post("/api/avisos", content=AVISO3, headers={"X-Firma": FIRMA3})
    assert r3.status_code == 401 and r3.json()["resultado"] == "Rechazado"
    f = cliente.get("/api/facturas/CO-FE-2047").json()["factura"]
    assert f["estado"] == "Pendiente"  # el aviso alterado no modificó nada

    avisos = cliente.get("/api/avisos").json()
    assert [a["resultado"] for a in reversed(avisos)] == ["Aceptado", "Duplicado", "Rechazado"]

    # "Reinicio": nueva instancia de la aplicación sobre el mismo archivo SQLite.
    from app.main import app
    with TestClient(app) as nuevo:
        r4 = nuevo.post("/api/avisos", content=AVISO1, headers={"X-Firma": FIRMA1})
        assert r4.json()["resultado"] == "Duplicado"
        assert nuevo.get("/api/facturas/EC-001-001-000104").json()["factura"]["estado"] == "Pagada"


def test_aviso_sin_firma_y_json_invalido(cliente):
    assert cliente.post("/api/avisos", content=AVISO1).status_code == 401
    malo = b'{"transaccion":"TX-1"}'
    firma = hmac.new(CLAVE.encode(), malo, hashlib.sha256).hexdigest()
    r = cliente.post("/api/avisos", content=malo, headers={"X-Firma": firma})
    assert r.status_code == 422 and r.json()["resultado"] == "Rechazado"


def test_aviso_sin_clave_configurada(cliente, monkeypatch):
    monkeypatch.delenv("SUDCORP_HMAC_SECRET")
    assert cliente.post("/api/avisos", content=AVISO1, headers={"X-Firma": FIRMA1}).status_code == 503


def test_tipos_cambio_referenciales(cliente):
    tasas = {t["moneda"]: t["unidades_por_usd"] for t in cliente.get("/api/tipos-cambio").json()}
    assert tasas["USD"] == 1 and tasas["COP"] > 0 and tasas["PEN"] > 0
    r = cliente.put("/api/tipos-cambio", json={"tasas": {"COP": "3900,5", "USD": "7"}})
    tasas = {t["moneda"]: t["unidades_por_usd"] for t in r.json()}
    assert tasas["COP"] == 3900.5 and tasas["USD"] == 1  # USD no se puede cambiar
    assert cliente.put("/api/tipos-cambio", json={"tasas": {"PEN": "0"}}).status_code == 422
    assert cliente.put("/api/tipos-cambio", json={"tasas": {"PEN": "abc"}}).status_code == 422


def test_filtro_por_pais(cliente):
    cargar(cliente)
    ec = cliente.get("/api/conciliacion?pais=EC").json()
    assert {f["factura"][:2] for f in ec["facturas"]} == {"EC"} and len(ec["facturas"]) == 4
    assert [t["moneda"] for t in ec["totales"]] == ["USD"]
    assert Decimal(str(ec["totales"][0]["saldo_pendiente"])) == Decimal("3545.20")
    # El pago sin factura TX-90010 (PE-F001-0399) se asigna a Perú por el prefijo de su referencia.
    assert cliente.get("/api/conciliacion?pais=CO").json()["no_asociados"] == []
    assert [p["transaccion"] for p in cliente.get("/api/conciliacion?pais=PE").json()["no_asociados"]] == ["TX-90010"]
    # TX-90009 (USD) pertenece a una factura de Perú: aparece como no aplicado en USD dentro de Perú.
    pe = {t["moneda"]: t for t in cliente.get("/api/totales?pais=PE").json()}
    assert Decimal(str(pe["USD"]["no_aplicado_monto"])) == Decimal("1890.40") and pe["USD"]["facturas"] == 0
    pagos_co = cliente.get("/api/pagos?pais=co").json()
    assert {p["pais"] for p in pagos_co} == {"CO"} and len(pagos_co) == 3
    assert cliente.get("/api/dashboard?pais=PE").json()["total_facturas"] == 3
    assert cliente.get("/api/facturas?pais=XX").status_code == 422
    assert len(cliente.get("/api/facturas").json()) == 10  # sin filtro = todos


def test_recordatorios_quedan_pendientes_sin_integracion(cliente):
    canales = {c["clave"]: c for c in cliente.get("/api/recordatorios/canales").json()}
    assert set(canales) == {"teams", "correo", "whatsapp"} and not any(c["integrado"] for c in canales.values())
    r = cliente.post("/api/recordatorios", json={"canal": "whatsapp", "asunto": "", "destinatarios": [
        {"cliente": "Snacks Bogotá SAS", "contacto": "+573001234567", "pais": "CO", "facturas": ["CO-FE-2047"], "mensaje": "Hola"},
        {"cliente": "Bebidas Lima SAC", "contacto": "999", "pais": "PE", "facturas": ["PE-F001-0332"], "mensaje": "Hola"},
    ]})
    assert r.status_code == 200, r.text
    estados = {x["cliente"]: x["estado"] for x in r.json()["recordatorios"]}
    assert estados == {"Snacks Bogotá SAS": "pendiente", "Bebidas Lima SAC": "error"}
    assert [x["cliente"] for x in cliente.get("/api/recordatorios?pais=CO").json()] == ["Snacks Bogotá SAS"]
    rid = cliente.get("/api/recordatorios?pais=CO").json()[0]["id"]
    assert cliente.post(f"/api/recordatorios/{rid}/reintentar").json()["intentos"] == 2
    assert cliente.post("/api/recordatorios", json={"canal": "fax", "destinatarios": []}).status_code == 422


def test_alertas_de_vencimiento_e_intereses(cliente, monkeypatch):
    cargar(cliente)  # plazo 30 días, aviso 5, gracia 3, interés 1,5 % mensual (valores iniciales)
    a = cliente.get("/api/alertas").json()
    tipos = {f["factura"]: f["alerta"] for f in a["facturas"]}
    assert tipos == {"EC-001-001-000101": "con_intereses", "EC-001-001-000103": "vence_hoy",
                     "EC-001-001-000104": "proxima_sin_pago", "PE-F001-0332": "proxima_sin_pago",
                     "CO-FE-2047": "proxima_sin_pago"}
    ec101 = next(f for f in a["facturas"] if f["factura"] == "EC-001-001-000101")
    # 1150 × 1,5 % × 7 días / 30 = 4,025 -> 4,03
    assert (ec101["fecha_vencimiento"], ec101["dias_vencida"], ec101["interes"], ec101["total_a_pagar"]) == \
        ("2026-12-03", 7, "4.03", "1154.03")
    assert "intereses" in ec101["alerta_mensaje"]
    monkeypatch.setenv("SUDCORP_FECHA_HOY", "2026-12-12")
    tipos = {f["factura"]: f["alerta"] for f in cliente.get("/api/alertas?pais=EC").json()["facturas"]}
    assert tipos == {"EC-001-001-000101": "con_intereses", "EC-001-001-000103": "vencida",
                     "EC-001-001-000104": "vence_hoy"}
    r = cliente.put("/api/parametros", json={"valores": {"dias_gracia": "0", "tasa_interes_mensual": "2"}})
    assert r.status_code == 200
    assert cliente.put("/api/parametros", json={"valores": {"dias_aviso": "0"}}).status_code == 422
    tipos = {f["factura"]: f["alerta"] for f in cliente.get("/api/alertas?pais=EC").json()["facturas"]}
    assert tipos["EC-001-001-000103"] == "con_intereses"


def test_vencimiento_desde_el_csv(cliente):
    facturas = (b"factura,empresa,pais,cliente,moneda,monto,fecha_emision,fecha_vencimiento\n"
                b"EC-9,Sudcorp Ecuador,EC,Cliente X,USD,100.00,2026-12-01,2026-12-20\n")
    datos = cargar(cliente, facturas=facturas, pagos=b"transaccion,fecha,referencia,moneda,monto,estado,comision\n")
    f = datos["facturas"][0]
    assert (f["fecha_vencimiento"], f["vencimiento_origen"], f["alerta"]) == ("2026-12-20", "csv", None)


def test_recordatorios_de_cobro_y_de_pago(cliente):
    cargar(cliente)
    cobro = cliente.get("/api/recordatorios/destinatarios?tipo=cobro").json()
    assert {d["destinatario"] for d in cobro} == {"Alimentos Andinos S.A.", "Panificadora Quito", "Distribuidora Sierra",
                                                  "Snacks Bogotá SAS", "Bebidas Lima SAC"}
    assert all(i["fecha_vencimiento"] for d in cobro for i in d["items"])
    pago = {d["empresa"]: d for d in cliente.get("/api/recordatorios/destinatarios?tipo=pago").json()}
    assert set(pago) == {"Sudcorp Ecuador", "Sudcorp Colombia", "Sudcorp Perú"}
    assert {i["tipo_item"] for i in pago["Sudcorp Colombia"]["items"]} == {"factura", "devolucion"}  # CO-FE-2046 en exceso
    assert "TX-90010" in [i["referencia"] for i in pago["Sudcorp Perú"]["items"]]               # pago por identificar
    r = cliente.put("/api/responsables", json={"empresa": "Sudcorp Perú", "nombre": "Tesorería Lima", "correo": "tesoreria@sudcorp.test"})
    assert r.status_code == 200 and r.json()["nombre"] == "Tesorería Lima"
    assert cliente.put("/api/responsables", json={"empresa": "Sudcorp Perú", "correo": "malo"}).status_code == 422
    peru = next(d for d in cliente.get("/api/recordatorios/destinatarios?tipo=pago&pais=PE").json())
    assert peru["destinatario"] == "Tesorería Lima" and peru["contactos"]["correo"] == "tesoreria@sudcorp.test"
    r = cliente.post("/api/recordatorios", json={"tipo": "pago", "canal": "correo", "asunto": "Pendientes", "destinatarios": [
        {"cliente": "Tesorería Lima", "contacto": "tesoreria@sudcorp.test", "pais": "PE", "facturas": ["PE-F001-0332"],
         "mensaje": "Revisar", "clave_contacto": "empresa:Sudcorp Perú"}]})
    assert r.json()["recordatorios"][0]["tipo"] == "pago"
    assert len(cliente.get("/api/recordatorios?tipo=pago").json()) == 1
    assert cliente.get("/api/recordatorios?tipo=cobro").json() == []


def test_exportaciones_en_tres_formatos(cliente):
    import io
    import zipfile
    cargar(cliente)
    for reporte in ("resultado", "pagos_no_asociados", "totales_por_moneda", "pagos", "avisos", "vencimientos", "recordatorios"):
        for formato in ("csv", "xlsx", "pdf"):
            r = cliente.get(f"/api/exportar/{reporte}.{formato}?pais=EC")
            assert r.status_code == 200, (reporte, formato, r.text)
            assert f"{reporte}_ec.{formato}" in r.headers["content-disposition"]
    hoja = zipfile.ZipFile(io.BytesIO(cliente.get("/api/exportar/resultado.xlsx").content)).read("xl/worksheets/sheet1.xml").decode()
    assert "EC-001-001-000101" in hoja and "PE-F001-0333" in hoja
    pdf = cliente.get("/api/exportar/vencimientos.pdf").content
    assert pdf.startswith(b"%PDF-1.4") and pdf.rstrip().endswith(b"%%EOF")
    assert cliente.get("/api/exportar/resultado.docx").status_code == 404
    # El CSV oficial conserva sus columnas y el filtro por país funciona.
    lineas = cliente.get("/api/exportar/resultado.csv?pais=CO").content.decode("utf-8-sig").splitlines()
    assert lineas[0].startswith("factura,empresa,pais,cliente") and len(lineas) == 4


def test_exportar_resultado(cliente):
    cargar(cliente)
    r = cliente.get("/api/exportar/resultado.csv")
    texto = r.content.decode("utf-8-sig")
    assert texto.splitlines()[0].startswith("factura,empresa,pais,cliente,moneda,monto")
    assert len(texto.strip().splitlines()) == 11


def test_datos_iniciales_al_arrancar(tmp_path, monkeypatch):
    """Con SUDCORP_CARGAR_DATOS_INICIALES=1 la base vacía arranca conciliada, y no se recarga si ya hay datos."""
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "inicial.db")
    monkeypatch.setattr(config, "CARGAR_DATOS_INICIALES", True)
    monkeypatch.setenv("SUDCORP_HMAC_SECRET", CLAVE)
    from app.main import app
    with TestClient(app) as c:
        datos = c.get("/api/conciliacion").json()
        assert datos["lote"]["origen"] == "ejemplo"
        assert len(datos["facturas"]) == 10
        assert c.post("/api/avisos", content=AVISO1, headers={"X-Firma": FIRMA1}).json()["resultado"] == "Aceptado"
    with TestClient(app) as c:  # segundo arranque: conserva el aviso, no vuelve a importar
        assert c.post("/api/avisos", content=AVISO1, headers={"X-Firma": FIRMA1}).json()["resultado"] == "Duplicado"
        assert c.get("/api/conciliacion").json()["lote"]["id"] == 1
