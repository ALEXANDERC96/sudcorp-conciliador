import { useEffect, useMemo, useState, type ReactElement } from "react";
import { api, type CanalRecordatorio, type Factura, type Recordatorio } from "../api";
import { dinero, fechaHora } from "../formato";
import { EtiquetaPais, FiltroPais, Insignia, Mensaje, porPais, useDatos } from "./Comunes";

/*
 * Recordatorios de cobro por canal. La interfaz está completa (canal,
 * destinatarios, mensaje, confirmación y estado). El envío real depende de
 * integrar cada canal en backend/app/recordatorios.py; mientras tanto el
 * servidor registra cada recordatorio como "pendiente".
 */

type Clave = CanalRecordatorio["clave"];

const ICONOS: Record<Clave, ReactElement> = {
  teams: (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /><path d="M19 9h1a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1v2.5L16 18h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>
  ),
  correo: (
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="m4 7 8 6 8-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>
  ),
  whatsapp: (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /><path d="M9 8.5c0 3.5 3 6.5 6.5 6.5l1-1.6-2-1-1 .8a4 4 0 0 1-2.2-2.2l.8-1-1-2L9 8.5Z" fill="currentColor" /></svg>
  ),
};

const PLANTILLA = "Estimado(a) {cliente}: le recordamos que la(s) factura(s) {facturas} registra(n) un saldo pendiente de {saldo}. Si ya realizó el pago, por favor ignore este mensaje. Gracias. — Cobranzas Sudcorp";
const ESTADO_TEXTO: Record<Recordatorio["estado"], string> = { pendiente: "Pendiente", enviado: "Enviado", error: "Error" };

interface Deudor { cliente: string; pais: string; facturas: Factura[]; saldo: string }

/** Agrupa las facturas con saldo por cliente (un recordatorio por cliente). */
function deudores(facturas: Factura[]): Deudor[] {
  const m = new Map<string, Factura[]>();
  for (const f of facturas.filter((x) => Number(x.saldo_pendiente) > 0)) m.set(`${f.pais}|${f.cliente}`, [...(m.get(`${f.pais}|${f.cliente}`) ?? []), f]);
  return [...m.values()].map((fs) => {
    const porMoneda = new Map<string, number>();
    for (const f of fs) porMoneda.set(f.moneda, (porMoneda.get(f.moneda) ?? 0) + Number(f.saldo_pendiente));
    return { cliente: fs[0].cliente, pais: fs[0].pais, facturas: fs, saldo: [...porMoneda].map(([m, v]) => dinero(v, m)).join(" + ") };
  });
}

const armarMensaje = (plantilla: string, d: Deudor) =>
  plantilla.replaceAll("{cliente}", d.cliente).replaceAll("{facturas}", d.facturas.map((f) => f.factura).join(", ")).replaceAll("{saldo}", d.saldo);

export function Recordatorios() {
  const canales = useDatos(() => api.get<CanalRecordatorio[]>("/recordatorios/canales"));
  const facturas = useDatos(() => api.get<Factura[]>("/facturas"));
  const historial = useDatos(() => api.get<Recordatorio[]>("/recordatorios"));

  const [canal, setCanal] = useState<CanalRecordatorio | null>(null);
  const [paisDest, setPaisDest] = useState("");
  const [seleccion, setSeleccion] = useState<Record<string, boolean>>({});
  const [contactos, setContactos] = useState<Record<string, string>>({});
  const [asunto, setAsunto] = useState("Recordatorio de pago pendiente");
  const [plantilla, setPlantilla] = useState(PLANTILLA);
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<{ tipo: "ok" | "error" | "info"; texto: string } | null>(null);
  const [paisHist, setPaisHist] = useState("");
  const [estadoHist, setEstadoHist] = useState("");

  const lista = useMemo(() => deudores(facturas.datos ?? []), [facturas.datos]);
  const visibles = porPais(lista, paisDest);
  const clave = (d: Deudor) => `${d.pais}|${d.cliente}`;
  const elegidos = lista.filter((d) => seleccion[clave(d)]);
  const vistaPrevia = elegidos[0] ?? visibles[0];

  // Al cambiar de canal se limpian los contactos (un correo no sirve para WhatsApp).
  useEffect(() => { setContactos({}); setResultado(null); }, [canal?.clave]);

  const elegirCanal = (c: CanalRecordatorio) => {
    setCanal(canal?.clave === c.clave ? null : c);
  };

  const enviar = async () => {
    if (!canal) return;
    setEnviando(true);
    try {
      const r = await api.post<{ recordatorios: Recordatorio[] }>("/recordatorios", {
        canal: canal.clave,
        asunto: canal.clave === "correo" ? asunto : "",
        destinatarios: elegidos.map((d) => ({
          cliente: d.cliente, pais: d.pais, contacto: contactos[clave(d)] ?? "",
          facturas: d.facturas.map((f) => f.factura), mensaje: armarMensaje(plantilla, d),
        })),
      });
      const n = (e: string) => r.recordatorios.filter((x) => x.estado === e).length;
      setResultado({
        tipo: n("error") > 0 ? "error" : "info",
        texto: `${r.recordatorios.length} recordatorio(s) registrados por ${canal.nombre}: ${n("enviado")} enviado(s), ${n("pendiente")} pendiente(s), ${n("error")} con error.`
          + (n("pendiente") > 0 ? ` Quedan pendientes porque la integración con ${canal.nombre} aún no está implementada.` : ""),
      });
      setSeleccion({});
      historial.recargar();
    } catch (e) {
      setResultado({ tipo: "error", texto: (e as Error).message });
    } finally {
      setEnviando(false);
      setConfirmar(false);
    }
  };

  const reintentar = async (id: number) => {
    try {
      await api.post(`/recordatorios/${id}/reintentar`);
      historial.recargar();
    } catch (e) {
      setResultado({ tipo: "error", texto: (e as Error).message });
    }
  };

  const hist = porPais(historial.datos ?? [], paisHist).filter((r) => !estadoHist || r.estado === estadoHist);
  const valido = (d: Deudor) => !canal || new RegExp(canal.clave === "whatsapp" ? "^\\+\\d{8,15}$" : "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$").test(contactos[clave(d)] ?? "");
  const invalidos = elegidos.filter((d) => !valido(d)).length;

  return (
    <div className="tarjeta bloque recordatorios">
      <div className="acciones" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Recordatorios de cobro</h2>
        <span className="nota">Envíe un recordatorio a los clientes con saldo pendiente</span>
      </div>
      {canales.error && <Mensaje tipo="error">{canales.error}</Mensaje>}

      <div className="canales" role="group" aria-label="Canal de envío">
        {(canales.datos ?? []).map((c) => (
          <button key={c.clave} type="button" className={`canal canal-${c.clave} ${canal?.clave === c.clave ? "activo" : ""}`}
            aria-pressed={canal?.clave === c.clave} onClick={() => elegirCanal(c)}>
            <span className="canal-icono">{ICONOS[c.clave]}</span>
            <span className="canal-texto"><b>{c.nombre}</b><small>{c.integrado ? "Integrado" : "Integración pendiente"}</small></span>
          </button>
        ))}
      </div>

      {canal && (
        <div className="redactor">
          {!canal.integrado && (
            <Mensaje tipo="info">
              La integración con <b>{canal.nombre}</b> está pendiente de implementación. Puede preparar el recordatorio:
              quedará registrado con estado <b>Pendiente</b> y se podrá reintentar cuando el canal esté conectado.
            </Mensaje>
          )}

          <h3>1. Destinatarios</h3>
          <FiltroPais valor={paisDest} onCambiar={setPaisDest} lista={lista} />
          {facturas.error && <Mensaje tipo="error">{facturas.error}</Mensaje>}
          {visibles.length === 0 ? <p className="nota">No hay clientes con saldo pendiente para este filtro.</p> : (
            <div className="tabla-envoltura">
              <table>
                <thead><tr>
                  <th><input type="checkbox" aria-label="Seleccionar todos" checked={visibles.every((d) => seleccion[clave(d)])}
                    onChange={(e) => setSeleccion({ ...seleccion, ...Object.fromEntries(visibles.map((d) => [clave(d), e.target.checked])) })} /></th>
                  <th>Cliente</th><th>País</th><th>Facturas</th><th className="num">Saldo</th><th>{canal.tipo_contacto}</th>
                </tr></thead>
                <tbody>
                  {visibles.map((d) => (
                    <tr key={clave(d)} className={seleccion[clave(d)] ? "sel" : ""}>
                      <td><input type="checkbox" aria-label={`Seleccionar ${d.cliente}`} checked={!!seleccion[clave(d)]}
                        onChange={(e) => setSeleccion({ ...seleccion, [clave(d)]: e.target.checked })} /></td>
                      <td>{d.cliente}</td>
                      <td><EtiquetaPais codigo={d.pais} /></td>
                      <td className="mono">{d.facturas.map((f) => f.factura).join(", ")}</td>
                      <td className="num nowrap">{d.saldo}</td>
                      <td>
                        <input className={`contacto ${seleccion[clave(d)] && !valido(d) ? "invalido" : ""}`} type="text" placeholder={canal.ejemplo}
                          aria-label={`${canal.tipo_contacto} de ${d.cliente}`} value={contactos[clave(d)] ?? ""}
                          onChange={(e) => { setContactos({ ...contactos, [clave(d)]: e.target.value }); setSeleccion({ ...seleccion, [clave(d)]: true }); }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="nota">Los archivos de la prueba no traen datos de contacto: escriba el {canal.tipo_contacto.toLowerCase()} de cada cliente seleccionado.</p>

          <h3>2. Mensaje</h3>
          {canal.clave === "correo" && (
            <div className="campo"><label htmlFor="r-asunto">Asunto</label>
              <input id="r-asunto" type="text" value={asunto} onChange={(e) => setAsunto(e.target.value)} /></div>
          )}
          <div className="campo"><label htmlFor="r-mensaje">Plantilla (puede usar {"{cliente}"}, {"{facturas}"} y {"{saldo}"})</label>
            <textarea id="r-mensaje" rows={3} value={plantilla} onChange={(e) => setPlantilla(e.target.value)} /></div>
          {vistaPrevia && (
            <div className="vista-previa">
              <small>Vista previa para {vistaPrevia.cliente} · {canal.nombre}</small>
              {canal.clave === "correo" && <b>{asunto}</b>}
              <p>{armarMensaje(plantilla, vistaPrevia)}</p>
            </div>
          )}

          <div className="acciones" style={{ marginTop: 12 }}>
            <button type="button" className="boton" disabled={elegidos.length === 0 || !plantilla.trim()} onClick={() => setConfirmar(true)}>
              Revisar y enviar ({elegidos.length})
            </button>
            <button type="button" className="boton sec" onClick={() => setCanal(null)}>Cancelar</button>
          </div>
        </div>
      )}
      {resultado && <Mensaje tipo={resultado.tipo}>{resultado.texto}</Mensaje>}

      <h3 style={{ marginTop: 18 }}>Historial de envíos</h3>
      <div className="acciones" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <FiltroPais valor={paisHist} onCambiar={setPaisHist} lista={historial.datos ?? []} />
        <div className="campo" style={{ minWidth: 150 }}>
          <label htmlFor="r-estado">Estado</label>
          <select id="r-estado" value={estadoHist} onChange={(e) => setEstadoHist(e.target.value)}>
            <option value="">Todos</option><option value="pendiente">Pendiente</option><option value="enviado">Enviado</option><option value="error">Error</option>
          </select>
        </div>
      </div>
      {historial.error && <Mensaje tipo="error">{historial.error}</Mensaje>}
      {hist.length === 0 ? <p className="nota">Todavía no hay recordatorios para este filtro.</p> : (
        <div className="tabla-envoltura">
          <table>
            <thead><tr><th>Fecha</th><th>Canal</th><th>País</th><th>Cliente / contacto</th><th>Facturas</th><th>Estado</th><th>Detalle</th><th></th></tr></thead>
            <tbody>
              {hist.map((r) => (
                <tr key={r.id}>
                  <td className="nowrap">{fechaHora(r.creado_en)}</td>
                  <td className="nowrap"><span className={`canal-mini canal-${r.canal}`}>{ICONOS[r.canal]}</span>{r.canal_nombre}</td>
                  <td><EtiquetaPais codigo={r.pais} /></td>
                  <td>{r.cliente}<div className="nota mono">{r.contacto || "(sin contacto)"}</div></td>
                  <td className="mono">{r.facturas.join(", ")}</td>
                  <td><Insignia texto={ESTADO_TEXTO[r.estado]} />{r.intentos > 1 && <div className="nota">{r.intentos} intentos</div>}</td>
                  <td>{r.detalle}</td>
                  <td>{r.estado !== "enviado" && <button type="button" className="boton sec peq" onClick={() => reintentar(r.id)}>Reintentar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {confirmar && canal && (
        <div className="modal-velo" role="dialog" aria-modal="true" aria-labelledby="conf-titulo">
          <div className="modal">
            <h2 id="conf-titulo">Confirmar envío</h2>
            <dl>
              <dt>Canal</dt><dd>{canal.nombre}{!canal.integrado && " (integración pendiente)"}</dd>
              <dt>Destinatarios</dt><dd>{elegidos.length}: {elegidos.map((d) => d.cliente).join(", ")}</dd>
            </dl>
            {vistaPrevia && <div className="vista-previa"><small>Mensaje para {elegidos[0]?.cliente}</small><p>{armarMensaje(plantilla, elegidos[0] ?? vistaPrevia)}</p></div>}
            {invalidos > 0 && <Mensaje tipo="error">{invalidos} destinatario(s) sin un {canal.tipo_contacto.toLowerCase()} válido: se registrarán con estado Error.</Mensaje>}
            {!canal.integrado && <p className="nota">Como el canal aún no está integrado, no se enviará nada fuera del sistema: los recordatorios quedarán en estado Pendiente.</p>}
            <div className="acciones" style={{ marginTop: 14 }}>
              <button type="button" className="boton" disabled={enviando} onClick={enviar}>{enviando ? "Registrando…" : "Confirmar envío"}</button>
              <button type="button" className="boton sec" disabled={enviando} onClick={() => setConfirmar(false)}>Volver</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
