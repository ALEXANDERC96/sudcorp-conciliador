import { useState } from "react";
import { api, type Pago } from "../api";
import { Mensaje, SinDatos, useDatos } from "../components/Comunes";
import { TablaPagos } from "../components/Tablas";

const TRATAMIENTOS = ["Aplicado", "Reembolso aplicado", "Ignorado (rechazado)", "No aplicado (moneda distinta)", "Sin factura"];

export default function Pagos() {
  const { datos, error, cargando } = useDatos(() => api.get<Pago[]>("/pagos"));
  const [tratamiento, setTratamiento] = useState("");
  const [origen, setOrigen] = useState("");
  const [texto, setTexto] = useState("");

  if (error) return <Mensaje tipo="error">{error}</Mensaje>;
  if (cargando) return <p>Cargando…</p>;
  const lista = datos ?? [];
  const filtrados = lista.filter((p) => (!tratamiento || p.aplicacion === tratamiento) && (!origen || p.origen === origen) &&
    (!texto || `${p.transaccion} ${p.referencia}`.toLowerCase().includes(texto.toLowerCase())));

  return (
    <>
      <h1>Pagos</h1>
      <p className="sub">Transacciones únicas registradas (las duplicadas del CSV no aparecen: se cuentan una sola vez) y cómo las trató la conciliación.</p>
      {lista.length === 0 ? <SinDatos /> : (
        <>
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
          <p className="nota">{filtrados.length} de {lista.length} pagos</p>
          <TablaPagos pagos={filtrados} />
        </>
      )}
    </>
  );
}
