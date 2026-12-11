import { useMemo, useState } from "react";
import { api, type Factura, type Pago } from "../api";
import { FiltroPais, Insignia, Kpi, Mensaje, nombrePais, SinDatos, useDatos } from "../components/Comunes";
import { TablaFacturas } from "../components/Tablas";
import { dinero, fecha } from "../formato";
import { InsigniaAlerta, PanelAlertas } from "../components/Alertas";
import { MenuDescarga } from "../components/Descargas";

interface Asiento { aviso_id: number; transaccion: string; cuenta: string; nombre_cuenta: string; debe: string; haber: string; glosa: string; moneda: string }
interface Detalle { factura: Factura; pagos: Pago[]; asientos: Asiento[] }

export default function Facturas() {
  const { datos, error, cargando } = useDatos(() => api.get<Factura[]>("/facturas"));
  const [texto, setTexto] = useState("");
  const [estado, setEstado] = useState("");
  const [moneda, setMoneda] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [pais, setPais] = useState("");
  const [vista, setVista] = useState<"tabla" | "tarjetas">("tabla");
  const [alerta, setAlerta] = useState("");
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [errorDetalle, setErrorDetalle] = useState<string | null>(null);

  const lista = datos ?? [];
  const empresas = useMemo(() => [...new Set(lista.map((f) => f.empresa))].sort(), [lista]);
  const monedas = useMemo(() => [...new Set(lista.map((f) => f.moneda))], [lista]);
  const filtradas = lista.filter((f) =>
    (!pais || f.pais === pais) && (!alerta || (alerta === "con_alerta" ? !!f.alerta : f.alerta === alerta)) && (!estado || f.estado === estado) && (!moneda || f.moneda === moneda) && (!empresa || f.empresa === empresa) &&
    (!texto || `${f.factura} ${f.cliente}`.toLowerCase().includes(texto.toLowerCase())));

  const abrir = (f: Factura) => {
    setErrorDetalle(null);
    api.get<Detalle>(`/facturas/${encodeURIComponent(f.factura)}`).then(setDetalle).catch((e: Error) => setErrorDetalle(e.message));
  };

  const sel = detalle ? lista.find((f) => f.factura === detalle.factura.factura) : undefined;

  if (error) return <Mensaje tipo="error">{error}</Mensaje>;
  if (cargando) return <p>Cargando…</p>;

  return (
    <>
      <h1>Facturas</h1>
      <p className="sub">Estado actual de cada factura, considerando los pagos del CSV y los avisos recibidos. Haga clic en una fila para ver su detalle.</p>
      {lista.length === 0 ? <SinDatos /> : (
        <>
          <PanelAlertas modo="completo" />
          <h2 className="bloque">Listado de facturas</h2>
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
            <div className="campo"><label htmlFor="f-alerta">Vencimiento</label>
              <select id="f-alerta" value={alerta} onChange={(e) => setAlerta(e.target.value)}>
                <option value="">Todas</option><option value="con_alerta">Con alguna alerta</option>
                <option value="con_intereses">Con intereses</option><option value="vencida">Vencidas (en gracia)</option>
                <option value="vence_hoy">Vencen hoy</option><option value="proxima_sin_pago">Próximas sin pagos</option>
                <option value="proxima">Próximas a vencer</option>
              </select></div>
            <div className="campo"><label htmlFor="f-empresa">Empresa</label>
              <select id="f-empresa" value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
                <option value="">Todas</option>{empresas.map((m) => <option key={m}>{m}</option>)}
              </select></div>
          </div>
          <div className="acciones barra-vista">
            <p className="nota" style={{ margin: 0 }}>{filtradas.length} de {lista.length} facturas</p>
            <div className="acciones" role="group" aria-label="Modo de visualización">
              <span className="nota">Ver como:</span>
              <button type="button" className={`segmento ${vista === "tabla" ? "activo" : ""}`} aria-pressed={vista === "tabla"} onClick={() => setVista("tabla")}>Tabla</button>
              <button type="button" className={`segmento ${vista === "tarjetas" ? "activo" : ""}`} aria-pressed={vista === "tarjetas"} onClick={() => setVista("tarjetas")}>Tarjetas</button>
            </div>
            <MenuDescarga reporte="resultado" titulo="Resultado" pais={pais} />
          </div>
          {vista === "tabla" ? <TablaFacturas facturas={filtradas} seleccionada={detalle?.factura.factura} onSeleccionar={abrir} /> : (
            filtradas.length === 0 ? <p className="nota">No hay facturas que coincidan con el filtro.</p> : (
              <div className="rejilla r-3">
                {filtradas.map((f) => (
                  <button type="button" key={f.factura} className={`ficha ${detalle?.factura.factura === f.factura ? "sel" : ""}`} onClick={() => abrir(f)}>
                    <div className="ficha-cab"><b className="mono">{f.factura}</b><Insignia texto={f.estado} /></div>
                    <div>{f.cliente}</div>
                    <div className="nota">{f.empresa} · emitida {fecha(f.fecha_emision)}</div>
                    <dl>
                      <dt>Monto</dt><dd>{dinero(f.monto, f.moneda)}</dd>
                      <dt>Cobrado</dt><dd>{dinero(f.total_cobrado, f.moneda)}</dd>
                      <dt>Saldo</dt><dd>{dinero(f.saldo_pendiente, f.moneda)}</dd>
                      <dt>Vence</dt><dd>{fecha(f.fecha_vencimiento)}</dd>
                      {Number(f.interes) > 0 && <><dt>Intereses</dt><dd className="txt-error">{dinero(f.interes, f.moneda)}</dd></>}
                    </dl>
                    {Number(f.saldo_pendiente) > 0 && <InsigniaAlerta f={f} />}
                  </button>
                ))}
              </div>
            ))}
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
                <dt>Emisión / vencimiento</dt><dd>{fecha(detalle.factura.fecha_emision)} → {fecha(sel?.fecha_vencimiento ?? "")}{sel?.vencimiento_origen === "plazo" ? " (calculado por plazo de crédito)" : ""}</dd>
                {sel && Number(sel.saldo_pendiente) > 0 && <>
                  <dt>Saldo / intereses</dt><dd>{dinero(sel.saldo_pendiente, sel.moneda)} + {dinero(sel.interes, sel.moneda)} = <b>{dinero(sel.total_a_pagar, sel.moneda)}</b></dd>
                  {sel.alerta && <><dt>Alerta</dt><dd><InsigniaAlerta f={sel} /> {sel.alerta_mensaje}</dd></>}
                </>}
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
