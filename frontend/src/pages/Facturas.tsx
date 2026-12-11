import { useMemo, useState } from "react";
import { api, type Factura, type Pago } from "../api";
import { FiltroPais, Insignia, Kpi, Mensaje, nombrePais, SinDatos, useDatos } from "../components/Comunes";
import { TablaFacturas } from "../components/Tablas";
import { dinero } from "../formato";

interface Asiento { aviso_id: number; transaccion: string; cuenta: string; nombre_cuenta: string; debe: string; haber: string; glosa: string; moneda: string }
interface Detalle { factura: Factura; pagos: Pago[]; asientos: Asiento[] }

export default function Facturas() {
  const { datos, error, cargando } = useDatos(() => api.get<Factura[]>("/facturas"));
  const [texto, setTexto] = useState("");
  const [estado, setEstado] = useState("");
  const [moneda, setMoneda] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [pais, setPais] = useState("");
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [errorDetalle, setErrorDetalle] = useState<string | null>(null);

  const lista = datos ?? [];
  const empresas = useMemo(() => [...new Set(lista.map((f) => f.empresa))].sort(), [lista]);
  const monedas = useMemo(() => [...new Set(lista.map((f) => f.moneda))], [lista]);
  const filtradas = lista.filter((f) =>
    (!pais || f.pais === pais) && (!estado || f.estado === estado) && (!moneda || f.moneda === moneda) && (!empresa || f.empresa === empresa) &&
    (!texto || `${f.factura} ${f.cliente}`.toLowerCase().includes(texto.toLowerCase())));

  const abrir = (f: Factura) => {
    setErrorDetalle(null);
    api.get<Detalle>(`/facturas/${encodeURIComponent(f.factura)}`).then(setDetalle).catch((e: Error) => setErrorDetalle(e.message));
  };

  if (error) return <Mensaje tipo="error">{error}</Mensaje>;
  if (cargando) return <p>Cargando…</p>;

  return (
    <>
      <h1>Facturas</h1>
      <p className="sub">Estado actual de cada factura, considerando los pagos del CSV y los avisos recibidos. Haga clic en una fila para ver su detalle.</p>
      {lista.length === 0 ? <SinDatos /> : (
        <>
          <FiltroPais valor={pais} onCambiar={setPais} lista={lista} />
          <div className="rejilla r-kpi bloque-sm">
            <Kpi titulo={pais ? `Facturas · ${nombrePais(pais)}` : "Facturas"} valor={filtradas.length} variante="morado" />
            <Kpi titulo="Pagadas" valor={filtradas.filter((f) => f.estado === "Pagada").length} />
            <Kpi titulo="Con saldo" valor={filtradas.filter((f) => f.estado === "Pendiente" || f.estado === "Pago parcial").length} detalle="Pendientes y parciales" />
            <Kpi titulo="Observadas" valor={filtradas.filter((f) => f.estado === "Observada").length} />
            <Kpi titulo="Pago en exceso" valor={filtradas.filter((f) => f.estado === "Pago en exceso").length} />
          </div>
          <div className="filtros">
            <div className="campo"><label htmlFor="f-texto">Buscar</label>
              <input id="f-texto" type="search" placeholder="Número o cliente" value={texto} onChange={(e) => setTexto(e.target.value)} /></div>
            <div className="campo"><label htmlFor="f-estado">Estado</label>
              <select id="f-estado" value={estado} onChange={(e) => setEstado(e.target.value)}>
                <option value="">Todos</option>
                {["Pagada", "Pago parcial", "Pendiente", "Pago en exceso", "Observada"].map((e) => <option key={e}>{e}</option>)}
              </select></div>
            <div className="campo"><label htmlFor="f-moneda">Moneda</label>
              <select id="f-moneda" value={moneda} onChange={(e) => setMoneda(e.target.value)}>
                <option value="">Todas</option>{monedas.map((m) => <option key={m}>{m}</option>)}
              </select></div>
            <div className="campo"><label htmlFor="f-empresa">Empresa</label>
              <select id="f-empresa" value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
                <option value="">Todas</option>{empresas.map((m) => <option key={m}>{m}</option>)}
              </select></div>
          </div>
          <p className="nota">{filtradas.length} de {lista.length} facturas</p>
          <TablaFacturas facturas={filtradas} seleccionada={detalle?.factura.factura} onSeleccionar={abrir} />
          {errorDetalle && <Mensaje tipo="error">{errorDetalle}</Mensaje>}
          {detalle && (
            <div className="detalle bloque">
              <div className="acciones" style={{ justifyContent: "space-between" }}>
                <h2 style={{ margin: 0 }}>Factura {detalle.factura.factura}</h2>
                <button className="boton sec peq" onClick={() => setDetalle(null)}>Cerrar detalle</button>
              </div>
              <dl style={{ marginTop: 12 }}>
                <dt>Cliente</dt><dd>{detalle.factura.cliente}</dd>
                <dt>Empresa</dt><dd>{detalle.factura.empresa} ({detalle.factura.pais})</dd>
                <dt>Monto</dt><dd>{dinero(detalle.factura.monto, detalle.factura.moneda)}</dd>
                <dt>Estado</dt><dd><Insignia texto={detalle.factura.estado} />{detalle.factura.motivo && <div className="motivo">{detalle.factura.motivo}</div>}</dd>
              </dl>
              <h3>Pagos con esta referencia</h3>
              {detalle.pagos.length === 0 ? <p className="nota">Ningún pago hace referencia a esta factura.</p> : (
                <div className="tabla-envoltura">
                  <table>
                    <thead><tr><th>Transacción</th><th>Fecha</th><th>Moneda</th><th className="num">Monto</th><th className="num">Comisión</th><th>Estado</th><th>Origen</th></tr></thead>
                    <tbody>{detalle.pagos.map((p) => (
                      <tr key={p.transaccion}><td className="mono">{p.transaccion}</td><td>{p.fecha}</td><td>{p.moneda}</td>
                        <td className="num">{dinero(p.monto, p.moneda)}</td><td className="num">{dinero(p.comision, p.moneda)}</td><td>{p.estado}</td>
                        <td>{p.origen === "csv" ? `CSV línea ${p.linea_csv}` : `Aviso #${p.aviso_id}`}</td></tr>))}
                    </tbody>
                  </table>
                </div>
              )}
              {detalle.asientos.length > 0 && (
                <>
                  <h3 style={{ marginTop: 16 }}>Asientos generados por avisos</h3>
                  <div className="tabla-envoltura">
                    <table>
                      <thead><tr><th>Aviso</th><th>Cuenta</th><th>Glosa</th><th className="num">Debe</th><th className="num">Haber</th></tr></thead>
                      <tbody>{detalle.asientos.map((a, i) => (
                        <tr key={i}><td>#{a.aviso_id}</td><td><span className="mono">{a.cuenta}</span> {a.nombre_cuenta}</td><td>{a.glosa}</td>
                          <td className="num">{Number(a.debe) ? dinero(a.debe, a.moneda) : ""}</td><td className="num">{Number(a.haber) ? dinero(a.haber, a.moneda) : ""}</td></tr>))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}
