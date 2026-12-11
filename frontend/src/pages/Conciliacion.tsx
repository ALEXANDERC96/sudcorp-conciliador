import { useState, type FormEvent } from "react";
import { api, type Conciliacion as DatosConciliacion } from "../api";
import { FiltroPais, Mensaje, porPais, TotalesPorPais, useDatos } from "../components/Comunes";
import { TablaFacturas, TablaIncidencias, TablaPagos } from "../components/Tablas";
import { fechaHora } from "../formato";
import { MenuDescarga } from "../components/Descargas";

function SelectorArchivo({ etiqueta, archivo, onCambio }: { etiqueta: string; archivo: File | null; onCambio: (f: File | null) => void }) {
  return (
    <label className={`archivo ${archivo ? "listo" : ""}`}>
      <input type="file" accept=".csv,text/csv" onChange={(e) => onCambio(e.target.files?.[0] ?? null)} />
      <b>{etiqueta}</b>
      <small>{archivo ? `${archivo.name} · ${(archivo.size / 1024).toFixed(1)} KB` : "Haga clic para elegir el archivo CSV"}</small>
    </label>
  );
}

export default function Conciliacion() {
  const { datos, error: errorCarga, setDatos } = useDatos(() => api.get<DatosConciliacion>("/conciliacion"));
  const [facturas, setFacturas] = useState<File | null>(null);
  const [pagos, setPagos] = useState<File | null>(null);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pestana, setPestana] = useState<"facturas" | "no_asociados" | "validacion">("facturas");
  // Un filtro de país independiente por tabla.
  const [paisFacturas, setPaisFacturas] = useState("");
  const [paisNoAsociados, setPaisNoAsociados] = useState("");
  const [paisValidacion, setPaisValidacion] = useState("");

  const ejecutar = async (accion: () => Promise<DatosConciliacion>, texto: string) => {
    setProcesando(true); setError(null); setOk(null);
    try {
      const r = await accion();
      setDatos(r);
      setOk(texto);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProcesando(false);
    }
  };

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (!facturas || !pagos) { setError("Seleccione ambos archivos CSV: el de facturas y el de pagos."); return; }
    ejecutar(() => api.subirCsv(facturas, pagos), "Conciliación realizada con los archivos cargados.");
  };

  const incid = datos?.incidencias ?? [];
  const facturasF = porPais(datos?.facturas ?? [], paisFacturas);
  const noAsociadosF = porPais(datos?.no_asociados ?? [], paisNoAsociados);
  const incidF = porPais(incid, paisValidacion);
  const errores = incidF.filter((i) => i.severidad === "error").length;

  return (
    <>
      <h1>Conciliación</h1>
      <p className="sub">Cruce de los cobros de la pasarela con las facturas por el campo <b>referencia</b>.</p>

      <form className="tarjeta" onSubmit={enviar}>
        <h2>Cargar archivos</h2>
        <div className="rejilla r-2">
          <SelectorArchivo etiqueta="Facturas" archivo={facturas} onCambio={setFacturas} />
          <SelectorArchivo etiqueta="Pagos" archivo={pagos} onCambio={setPagos} />
        </div>
        <p className="nota">
          Columnas esperadas — facturas: factura, empresa, pais, cliente, moneda, monto, fecha_emision · pagos: transaccion, fecha,
          referencia, moneda, monto, estado, comision. Cargar archivos nuevos reemplaza la conciliación anterior; los pagos recibidos por aviso se conservan.
        </p>
        <div className="acciones">
          <button className="boton" type="submit" disabled={procesando}>{procesando ? "Procesando…" : "Conciliar archivos"}</button>
          <button className="boton sec" type="button" disabled={procesando}
            onClick={() => ejecutar(() => api.post<DatosConciliacion>("/conciliacion/ejemplo"), "Conciliación realizada con los archivos originales del enunciado.")}>
            Usar datos del enunciado
          </button>
        </div>
        {error && <Mensaje tipo="error">{error}</Mensaje>}
        {ok && <Mensaje tipo="ok">{ok}</Mensaje>}
      </form>

      {errorCarga && <Mensaje tipo="error">No se pudo leer la conciliación guardada: {errorCarga}</Mensaje>}

      {datos?.lote && (
        <>
          <div className="bloque acciones" style={{ justifyContent: "space-between" }}>
            <p className="nota" style={{ margin: 0 }}>
              Lote #{datos.lote.id} · {fechaHora(datos.lote.creado_en)} · {datos.lote.archivo_facturas}: {datos.lote.facturas_validas}/{datos.lote.facturas_leidas} filas válidas ·{" "}
              {datos.lote.archivo_pagos}: {datos.lote.pagos_validos} pagos únicos registrados de {datos.lote.pagos_leidos} filas
            </p>
            <MenuDescarga reporte="resultado" titulo="Resultado de la conciliación" />
          </div>

          <div className="bloque">
            <div className="acciones" style={{ justifyContent: "space-between", marginBottom: 8 }}>
              <h2 style={{ margin: 0 }}>Totales por moneda</h2>
              <MenuDescarga reporte="totales_por_moneda" titulo="Totales" />
            </div>
            <TotalesPorPais totales={datos.totales} />
          </div>

          <div className="bloque">
            <div className="pestanas" role="tablist">
              <button className={pestana === "facturas" ? "activa" : ""} onClick={() => setPestana("facturas")}>
                Estado de facturas<span className="contador">{facturasF.length}</span></button>
              <button className={pestana === "no_asociados" ? "activa" : ""} onClick={() => setPestana("no_asociados")}>
                Pagos sin factura<span className="contador">{noAsociadosF.length}</span></button>
              <button className={pestana === "validacion" ? "activa" : ""} onClick={() => setPestana("validacion")}>
                Validación de datos<span className="contador">{incidF.length}</span></button>
            </div>
            {pestana === "facturas" && (
              <>
                <div className="acciones" style={{ justifyContent: "space-between" }}>
                  <FiltroPais valor={paisFacturas} onCambiar={setPaisFacturas} lista={datos.facturas} />
                  <MenuDescarga reporte="resultado" titulo="Resultado" pais={paisFacturas} />
                </div>
                <TablaFacturas facturas={facturasF} />
              </>
            )}
            {pestana === "no_asociados" && (
              <>
                <div className="acciones" style={{ justifyContent: "space-between" }}>
                  <FiltroPais valor={paisNoAsociados} onCambiar={setPaisNoAsociados} lista={datos.no_asociados} />
                  <MenuDescarga reporte="pagos_no_asociados" titulo="Pagos sin factura" pais={paisNoAsociados} />
                </div>
                <p className="nota">Pagos cuya referencia (normalizada) no coincide con ninguna factura cargada. No suman al cobrado de ninguna factura. El país se toma del prefijo de la referencia.</p>
                <TablaPagos pagos={noAsociadosF} mostrarAplicacion={false} />
              </>
            )}
            {pestana === "validacion" && (
              <>
                <FiltroPais valor={paisValidacion} onCambiar={setPaisValidacion} lista={incid} />
                <p className="nota">{errores} fila(s) excluidas por error. Las advertencias no excluyen la fila, pero explican cómo se trató. Las filas sin un número de factura reconocible aparecen solo en “Todos los países”.</p>
                <TablaIncidencias incidencias={incidF} />
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
