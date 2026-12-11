"""Escritura de reportes en CSV, Excel (.xlsx) y PDF sin dependencias externas.

- CSV: UTF-8 con BOM, coma como separador y punto decimal.
- XLSX: Office Open XML mínimo (una hoja), encabezado con los colores de la
  marca, fila inmovilizada, autofiltro y columnas numéricas como números.
- PDF: PDF 1.4 horizontal A4 con fuentes estándar Helvetica (WinAnsi), tabla
  con encabezado repetido en cada página, filas alternadas y numeración.
"""
from __future__ import annotations

import csv
import io
import zipfile
from dataclasses import dataclass, field
from datetime import datetime
from xml.sax.saxutils import escape


@dataclass
class Reporte:
    titulo: str
    columnas: list[str]
    filas: list[list]
    numericas: set[str] = field(default_factory=set)   # columnas que se escriben como número en Excel
    subtitulo: str = ""


# ---------------------------------------------------------------- CSV

def a_csv(r: Reporte) -> bytes:
    buffer = io.StringIO()
    escritor = csv.writer(buffer, lineterminator="\n")
    escritor.writerow(r.columnas)
    escritor.writerows([["" if v is None else v for v in fila] for fila in r.filas])
    return buffer.getvalue().encode("utf-8-sig")


# ---------------------------------------------------------------- XLSX

def _col(n: int) -> str:
    letras = ""
    n += 1
    while n:
        n, resto = divmod(n - 1, 26)
        letras = chr(65 + resto) + letras
    return letras


def _es_numero(valor) -> bool:
    try:
        float(str(valor))
        return str(valor).strip() != ""
    except ValueError:
        return False


def a_xlsx(r: Reporte) -> bytes:
    ancho = [max(len(str(c)), *(len(str(f[i])) for f in r.filas)) if r.filas else len(str(c))
             for i, c in enumerate(r.columnas)]
    cols = "".join(f'<col min="{i + 1}" max="{i + 1}" width="{min(max(w + 2, 8), 60)}" customWidth="1"/>'
                   for i, w in enumerate(ancho))
    filas_xml = []
    # Fila 1: título; fila 2: subtítulo; fila 4: encabezados; datos desde la fila 5.
    filas_xml.append(f'<row r="1"><c r="A1" t="inlineStr" s="3"><is><t>{escape(r.titulo)}</t></is></c></row>')
    if r.subtitulo:
        filas_xml.append(f'<row r="2"><c r="A2" t="inlineStr" s="4"><is><t>{escape(r.subtitulo)}</t></is></c></row>')
    enc = "".join(f'<c r="{_col(i)}4" t="inlineStr" s="1"><is><t>{escape(str(c))}</t></is></c>'
                  for i, c in enumerate(r.columnas))
    filas_xml.append(f'<row r="4">{enc}</row>')
    for n, fila in enumerate(r.filas, start=5):
        celdas = []
        for i, valor in enumerate(fila):
            ref = f"{_col(i)}{n}"
            if valor is None or valor == "":
                continue
            if r.columnas[i] in r.numericas and _es_numero(valor):
                celdas.append(f'<c r="{ref}" s="2"><v>{valor}</v></c>')
            else:
                texto = escape(str(valor))
                celdas.append(f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{texto}</t></is></c>')
        filas_xml.append(f'<row r="{n}">{"".join(celdas)}</row>')
    ultima = 4 + len(r.filas)
    rango = f"A4:{_col(len(r.columnas) - 1)}{ultima}"
    hoja = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            '<sheetViews><sheetView workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
            f'<cols>{cols}</cols><sheetData>{"".join(filas_xml)}</sheetData>'
            f'<autoFilter ref="{rango}"/></worksheet>')
    estilos = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
               '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
               '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>'
               '<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font>'
               '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
               '<font><b/><sz val="14"/><color rgb="FF2B1D61"/><name val="Calibri"/></font>'
               '<font><i/><sz val="10"/><color rgb="FF5B5F73"/><name val="Calibri"/></font></fonts>'
               '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
               '<fill><patternFill patternType="solid"><fgColor rgb="FF2B1D61"/></patternFill></fill></fills>'
               '<borders count="1"><border/></borders>'
               '<cellStyleXfs count="1"><xf/></cellStyleXfs>'
               '<cellXfs count="5"><xf/>'
               '<xf fontId="1" fillId="2" applyFont="1" applyFill="1"/>'
               '<xf numFmtId="164" applyNumberFormat="1"/>'
               '<xf fontId="2" applyFont="1"/>'
               '<xf fontId="3" applyFont="1"/></cellXfs></styleSheet>')
    nombre_hoja = escape(r.titulo[:31].replace("/", "-"))
    archivos = {
        "[Content_Types].xml": ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            '</Types>'),
        "_rels/.rels": ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            '</Relationships>'),
        "xl/workbook.xml": ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f'<sheets><sheet name="{nombre_hoja}" sheetId="1" r:id="rId1"/></sheets>'
            '<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'
            f"'{nombre_hoja}'!$A$4:${_col(len(r.columnas) - 1)}${ultima}</definedName></definedNames>"
            '</workbook>'),
        "xl/_rels/workbook.xml.rels": ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            '</Relationships>'),
        "xl/worksheets/sheet1.xml": hoja,
        "xl/styles.xml": estilos,
    }
    salida = io.BytesIO()
    with zipfile.ZipFile(salida, "w", zipfile.ZIP_DEFLATED) as z:
        for nombre, contenido in archivos.items():
            z.writestr(nombre, contenido)
    return salida.getvalue()


# ---------------------------------------------------------------- PDF

# Anchos de Helvetica (unidades de 1/1000 de punto) para ASCII 32..126.
_ANCHOS = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
           556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
           500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
           556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
           278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
_REEMPLAZOS = {"≈": "~", "→": "->", "⏎": "|", "…": "...", "✓": "v", "·": "·", " ": " "}


def _texto_pdf(valor) -> str:
    texto = "" if valor is None else str(valor)
    for a, b in _REEMPLAZOS.items():
        texto = texto.replace(a, b)
    return texto.encode("cp1252", errors="replace").decode("cp1252")


def _ancho(texto: str, tam: float, negrita: bool = False) -> float:
    total = sum(_ANCHOS[ord(ch) - 32] if 32 <= ord(ch) <= 126 else 556 for ch in texto)
    return total * tam / 1000 * (1.06 if negrita else 1)


def _partir(texto: str, ancho: float, tam: float, negrita: bool = False) -> list[str]:
    lineas: list[str] = []
    for parrafo in texto.split("\n"):
        actual = ""
        for palabra in parrafo.split(" "):
            prueba = f"{actual} {palabra}".strip()
            if _ancho(prueba, tam, negrita) <= ancho or not actual:
                actual = prueba
                # Palabra más ancha que la columna: se corta por caracteres.
                while _ancho(actual, tam, negrita) > ancho and len(actual) > 1:
                    corte = len(actual)
                    while corte > 1 and _ancho(actual[:corte], tam, negrita) > ancho:
                        corte -= 1
                    lineas.append(actual[:corte])
                    actual = actual[corte:]
            else:
                lineas.append(actual)
                actual = palabra
        lineas.append(actual)
    return lineas or [""]


def _esc(texto: str) -> bytes:
    crudo = texto.encode("cp1252", errors="replace")
    return crudo.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def a_pdf(r: Reporte) -> bytes:
    ANCHO, ALTO, MARGEN = 842.0, 595.0, 32.0
    TAM, INTER, PAD = 7.2, 9.0, 3.0
    util = ANCHO - 2 * MARGEN
    # En PDF los encabezados se muestran con espacios ("fecha vencimiento") para que se partan por palabras.
    columnas = [_texto_pdf(c).replace("_", " ") for c in r.columnas]
    filas = [[_texto_pdf(v) for v in f] for f in r.filas]

    # Ancho mínimo: la palabra más larga de la columna (los códigos no se parten).
    # Ancho natural: el texto completo en una línea. El espacio libre se reparte
    # en proporción a lo que a cada columna le falta para su ancho natural.
    minimo, natural = [], []
    for i, c in enumerate(columnas):
        textos = [c] + [f[i] for f in filas[:500]]
        palabra = max(_ancho(p, TAM, True) for t in textos for p in (t.split() or [""]))
        completo = max(_ancho(t, TAM, True) for t in textos)
        minimo.append(min(palabra, 120) + 2 * PAD)
        natural.append(min(completo, 260) + 2 * PAD)
    if sum(minimo) >= util:
        anchos = [w * util / sum(minimo) for w in minimo]
    else:
        libre = util - sum(minimo)
        faltante = [n - m for n, m in zip(natural, minimo)]
        if sum(faltante) <= libre:
            anchos = [n + (libre - sum(faltante)) * n / sum(natural) for n in natural]
        else:
            anchos = [m + libre * f / sum(faltante) for m, f in zip(minimo, faltante)]
    numericas = {i for i, c in enumerate(r.columnas) if c in r.numericas}
    generado = datetime.now().strftime("%Y-%m-%d %H:%M")
    paginas: list[list[str]] = []
    ops: list[str] = []

    def txt(x: float, y: float, texto: str, tam: float, negrita=False, color="0.11 0.106 0.18"):
        fuente = "F2" if negrita else "F1"
        ops.append(f"BT {color} rg /{fuente} {tam:.1f} Tf {x:.2f} {y:.2f} Td ({_esc(texto).decode('latin-1')}) Tj ET")

    def encabezado_pagina() -> float:
        ops.append("0.169 0.114 0.380 rg 0 579 842 16 re f")                     # franja morada superior
        ops.append("0.051 0.651 0.647 rg 0 576 842 3 re f")                       # línea turquesa
        txt(MARGEN, 552, _texto_pdf(r.titulo), 15, True, "0.169 0.114 0.380")
        txt(MARGEN, 538, _texto_pdf(f"Sudcorp · {r.subtitulo}".strip(" ·")) + f"   Generado: {generado}", 8, False, "0.36 0.37 0.45")
        y = 522.0
        alto_enc = max(len(_partir(c, anchos[i] - 2 * PAD, TAM, True)) for i, c in enumerate(columnas)) * INTER + 2 * PAD
        ops.append(f"0.169 0.114 0.380 rg {MARGEN:.2f} {y - alto_enc:.2f} {util:.2f} {alto_enc:.2f} re f")
        x = MARGEN
        for i, c in enumerate(columnas):
            for k, linea in enumerate(_partir(c, anchos[i] - 2 * PAD, TAM, True)):
                txt(x + PAD, y - PAD - (k + 1) * INTER + 2, linea, TAM, True, "1 1 1")
            x += anchos[i]
        return y - alto_enc

    y = encabezado_pagina()
    if not filas:
        txt(MARGEN, y - 18, "No hay registros para los filtros seleccionados.", 9)
    for n, fila in enumerate(filas):
        celdas = [_partir(v, anchos[i] - 2 * PAD, TAM) for i, v in enumerate(fila)]
        alto = max(len(c) for c in celdas) * INTER + 2 * PAD
        if y - alto < MARGEN + 14:
            paginas.append(ops)
            ops = []
            y = encabezado_pagina()
        if n % 2 == 1:
            ops.append(f"0.953 0.957 0.973 rg {MARGEN:.2f} {y - alto:.2f} {util:.2f} {alto:.2f} re f")
        x = MARGEN
        for i, lineas in enumerate(celdas):
            for k, linea in enumerate(lineas):
                dx = anchos[i] - PAD - _ancho(linea, TAM) if i in numericas else PAD
                txt(x + dx, y - PAD - (k + 1) * INTER + 2, linea, TAM)
            x += anchos[i]
        ops.append(f"0.86 0.875 0.91 RG 0.4 w {MARGEN:.2f} {y - alto:.2f} m {MARGEN + util:.2f} {y - alto:.2f} l S")
        y -= alto
    paginas.append(ops)

    total_pag = len(paginas)
    objetos: list[bytes] = []
    # 1 catálogo, 2 páginas, 3 F1, 4 F2, luego (contenido, página) por cada página.
    hijos = " ".join(f"{6 + 2 * i} 0 R" for i in range(total_pag))
    objetos.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objetos.append(f"<< /Type /Pages /Kids [{hijos}] /Count {total_pag} >>".encode())
    objetos.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    objetos.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
    for i, pag in enumerate(paginas):
        pie = (f"BT 0.36 0.37 0.45 rg /F1 7.5 Tf {ANCHO - MARGEN - 70:.2f} 18 Td (P\341gina {i + 1} de {total_pag}) Tj ET\n"
               f"BT 0.36 0.37 0.45 rg /F1 7.5 Tf {MARGEN:.2f} 18 Td ({len(filas)} registro(s) - datos ficticios de prueba) Tj ET")
        flujo = ("\n".join(pag) + "\n" + pie).encode("latin-1")
        objetos.append(b"<< /Length " + str(len(flujo)).encode() + b" >>\nstream\n" + flujo + b"\nendstream")
        objetos.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {ANCHO:.0f} {ALTO:.0f}] "
                       f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {5 + 2 * i} 0 R >>".encode())
    salida = io.BytesIO()
    salida.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    posiciones = []
    for n, obj in enumerate(objetos, start=1):
        posiciones.append(salida.tell())
        salida.write(f"{n} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = salida.tell()
    salida.write(f"xref\n0 {len(objetos) + 1}\n0000000000 65535 f \n".encode())
    for p in posiciones:
        salida.write(f"{p:010d} 00000 n \n".encode())
    salida.write(f"trailer\n<< /Size {len(objetos) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return salida.getvalue()


FORMATOS = {
    "csv": (a_csv, "text/csv; charset=utf-8"),
    "xlsx": (a_xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    "pdf": (a_pdf, "application/pdf"),
}
