import { useState } from "react";
import { api, type Pago } from "../api";
import { FiltroPais, Kpi, Mensaje, nombrePais, SinDatos, useDatos } from "../components/Comunes";
import { TablaPagos } from "../components/Tablas";
import { MenuDescarga } from "../components/Descargas";

const TRATAMIENTOS = ["Aplicado", "Reembolso aplicado", "Ignorado (rechazado)", "No aplicado (moneda distinta)", "Sin factura"];

export default function Pagos() {
  const { datos, error, cargando } = useDatos(() => api.get<Pago[]>("/pagos"));
  const [tratamiento, setTratamiento] = useState("");
  const [origen, setOrigen] = useState("");
  const [texto, setTexto] = useState("");
  const [pais, setPais] = useState("");

  if (error) return <Mensaje tipo="error">{error}</Mensaje>;
  if (cargando) return <p>Cargando…</p>;
  const lista = datos ?? [];
  const filtrados = lista.filter((p) => (!pais || p.pais === pais) && (!tratamiento || p.aplicacion === tratamiento) && (!origen || p.origen === origen) &&
    (!texto || `${p.transaccion} ${p.referencia}`.toLowerCase().includes(texto.toLowerCase())));

  return (
    <>
      <h1>Pagos</h1>
      <p className="sub">Transacciones únicas registradas (las duplicadas del CSV no aparecen: se cuentan una sola vez) y cómo las trató la conciliación.</p>
      {lista.length === 0 ? <SinDatos /> : (
        <>
          <FiltroPais valor={pais} onCambiar={setPais} lista={lista} />
          <div className="rejilla r-kpi bloque-sm">
            <Kpi titulo={pais ? `Pagos · ${nombrePais(pais)}` : "Pagos"} valor={filtrados.length} variante="morado" />
            <Kpi titulo="Aplicados" valor={filtrados.filter((p) => p.aplicacion === "Aplicado" || p.aplicacion === "Reembolso aplicado").length} detalle="Incluye reembolsos" />
            <Kpi titulo="Rechazados" valor={filtrados.filter((p) => p.aplicacion === "Ignorado (rechazado)").length} />
            <Kpi titulo="No aplicados" valor={filtrados.filter((p) => p.aplicacion === "Sin factura" || p.aplicacion === "No aplicado (moneda distinta)").length}
              detalle="Sin factura u otra moneda" variante={filtrados.some((p) => p.aplicacion === "Sin factura" || p.aplicacion === "No aplicado (moneda distinta)") ? "alerta" : undefined} />
            <Kpi titulo="Por aviso" valor={filtrados.filter((p) => p.origen === "aviso").length} />
          </div>
          <div className="filtros">
            <div className="campo"><label htmlFor="p-texto">Buscar</label>
              <input id="p-texto" type="search" placeholder="Transacción o referencia" value={texto} onChange={(e) => setTexto(e.target.value)} /></div>
            <div className="campo"><label htmlFor="p-trat">Tratamiento</label>
              <select id="p-trat" value={tratamiento} onChange={(e) => setTratamiento(e.target.value)}>
                <option value="">Todos</option>{TRATAMIENTOS.map((t) => <option key={t}>{t}</option>)}
              </select></div>
            <div className="campo"><label htmlFor="p-origen">Origen</label>
              <select id="p-origen" value={origen} onChange={(e) => setOrigen(e.target.value)}>
                <option value="">Todos</option><option value="csv">Archivo pagos.csv</option><option value="aviso">Aviso de pago</option>
              </select></div>
          </div>
          <div className="acciones barra-vista">
            <p className="nota" style={{ margin: 0 }}>{filtrados.length} de {lista.length} pagos</p>
            <MenuDescarga reporte="pagos" titulo="Pagos" pais={pais} />
          </div>
          <TablaPagos pagos={filtrados} />
        </>
      )}
    </>
  );
}
