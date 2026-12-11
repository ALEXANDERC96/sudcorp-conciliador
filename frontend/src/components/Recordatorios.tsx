import { useEffect, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { api, type CanalRecordatorio, type DestinatarioRecordatorio, type ItemRecordatorio, type Recordatorio, type TipoRecordatorio } from "../api";
import { dinero, fecha, fechaHora } from "../formato";
import { EtiquetaPais, FiltroPais, Insignia, Mensaje, porPais, useDatos } from "./Comunes";
import { MenuDescarga } from "./Descargas";

/*
 * Recordatorios por canal, de dos tipos:
 *  - cobro: a los clientes con facturas pendientes de pago;
 *  - pago:  al responsable interno de cada empresa, con las facturas pendientes
 *           y las obligaciones de la empresa (devoluciones de cobros en exceso y
 *           pagos por identificar).
 * Los destinatarios, facturas y vencimientos vienen de la base de datos
 * (/api/recordatorios/destinatarios). El envío real depende de integrar cada
 * canal en backend/app/recordatorios.py; mientras tanto cada recordatorio queda
 * registrado como "pendiente".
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

const TIPOS: Record<TipoRecordatorio, { titulo: string; detalle: string; plantilla: string; asunto: string }> = {
  cobro: {
    titulo: "Recordatorios de cobro",
    detalle: "A clientes con facturas pendientes de pago",
    asunto: "Recordatorio de pago pendiente",
    plantilla: "Estimado(a) {destinatario}: le recordamos que tiene pendiente(s) de pago: {detalle}. Total a pagar: {total}. "
      + "Próximo vencimiento: {vencimiento}. Si ya realizó el pago, por favor ignore este mensaje. Gracias. — Cobranzas {empresa}",
  },
  pago: {
    titulo: "Recordatorios de pago",
    detalle: "Al personal responsable de las obligaciones y facturas pendientes de cada empresa",
    asunto: "Facturas y obligaciones pendientes por gestionar",
    plantilla: "Hola {destinatario}: {empresa} tiene facturas y obligaciones pendientes que requieren gestión: {detalle}. "
      + "Total pendiente de facturas: {total}. Próximo vencimiento: {vencimiento}. Por favor gestione antes de la fecha indicada.",
  },
};
const CAMPO: Record<Clave, "correo" | "whatsapp" | "teams"> = { correo: "correo", whatsapp: "whatsapp", teams: "teams" };
const ESTADO_TEXTO: Record<Recordatorio["estado"], string> = { pendiente: "Pendiente", enviado: "Enviado", error: "Error" };

function textoItem(i: ItemRecordatorio): string {
  if (i.tipo_item === "factura") {
    const intereses = Number(i.interes) > 0 ? ` incluye ${dinero(i.interes, i.moneda)} de intereses` : "";
    return `factura ${i.referencia} (vence ${fecha(i.fecha_vencimiento)}, ${dinero(i.total, i.moneda)}${intereses})`;
  }
  if (i.tipo_item === "devolucion") return `devolución o anticipo por cobro en exceso de ${dinero(i.monto, i.moneda)} a ${i.cliente} (${i.referencia})`;
  return `identificar el pago ${i.referencia} de ${dinero(i.monto, i.moneda)}`;
}

const total = (d: DestinatarioRecordatorio) => Object.entries(d.totales).map(([m, v]) => dinero(v, m)).join(" + ") || "—";

const armarMensaje = (plantilla: string, d: DestinatarioRecordatorio) =>
  plantilla.replaceAll("{destinatario}", d.destinatario).replaceAll("{cliente}", d.destinatario)
    .replaceAll("{empresa}", d.empresa).replaceAll("{detalle}", d.items.map(textoItem).join("; "))
    .replaceAll("{facturas}", d.items.filter((i) => i.tipo_item === "factura").map((i) => i.referencia).join(", "))
    .replaceAll("{total}", total(d)).replaceAll("{saldo}", total(d))
    .replaceAll("{vencimiento}", d.proximo_vencimiento ? fecha(d.proximo_vencimiento) : "sin fecha");

const PATRON: Record<Clave, RegExp> = { whatsapp: /^\+\d{8,15}$/, correo: /^[^@\s]+@[^@\s]+\.[^@\s]+$/, teams: /^[^@\s]+@[^@\s]+\.[^@\s]+$/ };

export function Recordatorios() {
  const canales = useDatos(() => api.get<CanalRecordatorio[]>("/recordatorios/canales"));
  const historial = useDatos(() => api.get<Recordatorio[]>("/recordatorios"));

  const [tipo, setTipo] = useState<TipoRecordatorio>("cobro");
  const [lista, setLista] = useState<DestinatarioRecordatorio[] | null>(null);
  const [errorLista, setErrorLista] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [canal, setCanal] = useState<CanalRecordatorio | null>(null);
  const [paisDest, setPaisDest] = useState("");
  const [seleccion, setSeleccion] = useState<Record<string, boolean>>({});
  const [contactos, setContactos] = useState<Record<string, string>>({});
  const [asunto, setAsunto] = useState(TIPOS.cobro.asunto);
  const [plantilla, setPlantilla] = useState(TIPOS.cobro.plantilla);
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<{ tipo: "ok" | "error" | "info"; texto: string } | null>(null);
  const [paisHist, setPaisHist] = useState("");
  const [estadoHist, setEstadoHist] = useState("");
  const [tipoHist, setTipoHist] = useState("");

  // Destinatarios reales según el tipo (se recargan después de cada envío para traer contactos guardados).
  useEffect(() => {
    let vigente = true;
    setLista(null);
    api.get<DestinatarioRecordatorio[]>(`/recordatorios/destinatarios?tipo=${tipo}`)
      .then((d) => { if (vigente) { setLista(d); setErrorLista(null); } })
      .catch((e: Error) => { if (vigente) setErrorLista(e.message); });
    return () => { vigente = false; };
  }, [tipo, version]);

  const cambiarTipo = (t: TipoRecordatorio) => {
    setTipo(t); setSeleccion({}); setContactos({}); setResultado(null);
    setPlantilla(TIPOS[t].plantilla); setAsunto(TIPOS[t].asunto);
  };

  // Al cambiar de canal se descartan los contactos escritos (un correo no sirve para WhatsApp).
  useEffect(() => { setContactos({}); setResultado(null); }, [canal?.clave]);

  const todos = lista ?? [];
  const visibles = porPais(todos, paisDest);
  const elegidos = todos.filter((d) => seleccion[d.clave]);
  const vistaPrevia = elegidos[0] ?? visibles[0];
  const contacto = (d: DestinatarioRecordatorio) => contactos[d.clave] ?? (canal ? d.contactos[CAMPO[canal.clave]] : "");
  const valido = (d: DestinatarioRecordatorio) => !canal || PATRON[canal.clave].test(contacto(d));
  const invalidos = elegidos.filter((d) => !valido(d)).length;

  const enviar = async () => {
    if (!canal) return;
    setEnviando(true);
    try {
      const r = await api.post<{ recordatorios: Recordatorio[] }>("/recordatorios", {
        tipo, canal: canal.clave, asunto: canal.clave === "correo" ? asunto : "",
        destinatarios: elegidos.map((d) => ({
          cliente: d.destinatario, pais: d.pais, contacto: contacto(d), clave_contacto: d.clave,
          facturas: d.items.map((i) => i.referencia), mensaje: armarMensaje(plantilla, d),
        })),
      });
      const n = (e: string) => r.recordatorios.filter((x) => x.estado === e).length;
      setResultado({
        tipo: n("error") > 0 ? "error" : "info",
        texto: `${r.recordatorios.length} ${TIPOS[tipo].titulo.toLowerCase()} registrados por ${canal.nombre}: ${n("enviado")} enviado(s), ${n("pendiente")} pendiente(s), ${n("error")} con error.`
          + (n("pendiente") > 0 ? ` Quedan pendientes porque la integración con ${canal.nombre} aún no está implementada. Los contactos válidos quedaron guardados.` : ""),
      });
      setSeleccion({});
      setVersion((v) => v + 1);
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

  const hist = porPais(historial.datos ?? [], paisHist).filter((r) => (!estadoHist || r.estado === estadoHist) && (!tipoHist || r.tipo === tipoHist));

  return (
    <div className="tarjeta bloque recordatorios">
      <div className="acciones" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Recordatorios</h2>
        <span className="nota">Cobros a clientes y pagos pendientes para el personal responsable</span>
      </div>

      <div className="tipos-recordatorio" role="group" aria-label="Tipo de recordatorio">
        {(Object.keys(TIPOS) as TipoRecordatorio[]).map((t) => (
          <button key={t} type="button" className={`tipo-rec ${tipo === t ? "activo" : ""}`} aria-pressed={tipo === t} onClick={() => cambiarTipo(t)}>
            <b>{TIPOS[t].titulo}</b><small>{TIPOS[t].detalle}</small>
          </button>
        ))}
      </div>

      {canales.error && <Mensaje tipo="error">{canales.error}</Mensaje>}
      <div className="canales" role="group" aria-label="Canal de envío">
        {(canales.datos ?? []).map((c) => (
          <button key={c.clave} type="button" className={`canal canal-${c.clave} ${canal?.clave === c.clave ? "activo" : ""}`}
            aria-pressed={canal?.clave === c.clave} onClick={() => setCanal(canal?.clave === c.clave ? null : c)}>
            <span className="canal-icono">{ICONOS[c.clave]}</span>
            <span className="canal-texto"><b>{c.nombre}</b><small>{c.integrado ? "Integrado" : "Integración pendiente"}</small></span>
          </button>
        ))}
      </div>

      {!canal && <p className="nota">Elija un canal para preparar los {TIPOS[tipo].titulo.toLowerCase()}. Debajo se listan los destinatarios con sus facturas y vencimientos.</p>}

      {canal && !canal.integrado && (
        <Mensaje tipo="info">
          La integración con <b>{canal.nombre}</b> está pendiente de implementación. Puede preparar el recordatorio:
          quedará registrado con estado <b>Pendiente</b> y se podrá reintentar cuando el canal esté conectado.
        </Mensaje>
      )}

      <h3>1. Destinatarios · {TIPOS[tipo].titulo.toLowerCase()}</h3>
      {tipo === "pago" && (
        <p className="nota">Un destinatario por empresa: su responsable interno. Los nombres y contactos se configuran en <Link to="/configuracion">Configuración → Responsables</Link>.
          Además de las facturas pendientes incluye las obligaciones de la empresa: devolver cobros en exceso e identificar pagos sin factura.</p>
      )}
      <FiltroPais valor={paisDest} onCambiar={setPaisDest} lista={todos} />
      {errorLista && <Mensaje tipo="error">{errorLista}</Mensaje>}
      {lista === null && !errorLista ? <p className="nota">Cargando destinatarios…</p> : visibles.length === 0 ? (
        <p className="nota">No hay {tipo === "cobro" ? "clientes con facturas pendientes" : "empresas con facturas u obligaciones pendientes"} para este filtro.</p>
      ) : (
        <div className="tabla-envoltura">
          <table>
            <thead><tr>
              {canal && <th><input type="checkbox" aria-label="Seleccionar todos" checked={visibles.every((d) => seleccion[d.clave])}
                onChange={(e) => setSeleccion({ ...seleccion, ...Object.fromEntries(visibles.map((d) => [d.clave, e.target.checked])) })} /></th>}
              <th>Destinatario</th><th>País</th><th>Facturas y obligaciones asociadas</th><th>Próximo vencimiento</th><th className="num">Total</th>
              {canal && <th>{canal.tipo_contacto}</th>}
            </tr></thead>
            <tbody>
              {visibles.map((d) => (
                <tr key={d.clave} className={seleccion[d.clave] ? "sel" : ""}>
                  {canal && <td><input type="checkbox" aria-label={`Seleccionar ${d.destinatario}`} checked={!!seleccion[d.clave]}
                    onChange={(e) => setSeleccion({ ...seleccion, [d.clave]: e.target.checked })} /></td>}
                  <td><b>{d.destinatario}</b><div className="nota">{d.cargo}{tipo === "cobro" ? ` · ${d.empresa}` : ""}</div></td>
                  <td><EtiquetaPais codigo={d.pais} /></td>
                  <td>
                    <ul className="items-rec">
                      {d.items.map((i) => (
                        <li key={`${i.tipo_item}-${i.referencia}`}>
                          <span className="mono">{i.referencia}</span>{" "}
                          {i.tipo_item === "factura" ? (
                            <>
                              <span className="nota">vence {fecha(i.fecha_vencimiento)} · {dinero(i.total, i.moneda)}{Number(i.interes) > 0 ? ` (incl. ${dinero(i.interes, i.moneda)} intereses)` : ""}</span>
                              {i.alerta && <span className={`alerta-insignia mini n-${i.alerta === "con_intereses" ? "critico" : i.alerta.startsWith("proxima") ? "medio" : "alto"}`}>{i.alerta_texto}</span>}
                            </>
                          ) : <span className="nota">{i.descripcion} · {dinero(i.monto, i.moneda)}</span>}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="nowrap">{d.proximo_vencimiento ? fecha(d.proximo_vencimiento) : "—"}</td>
                  <td className="num nowrap">{total(d)}</td>
                  {canal && (
                    <td>
                      <input className={`contacto ${seleccion[d.clave] && !valido(d) ? "invalido" : ""}`} type="text" placeholder={canal.ejemplo}
                        aria-label={`${canal.tipo_contacto} de ${d.destinatario}`} value={contacto(d)}
                        onChange={(e) => { setContactos({ ...contactos, [d.clave]: e.target.value }); setSeleccion({ ...seleccion, [d.clave]: true }); }} />
                      {d.contactos[CAMPO[canal.clave]] && contactos[d.clave] === undefined && <div className="nota">Contacto guardado</div>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {canal && (
        <div className="redactor">
          <h3>2. Mensaje</h3>
          {canal.clave === "correo" && (
            <div className="campo"><label htmlFor="r-asunto">Asunto</label>
              <input id="r-asunto" type="text" value={asunto} onChange={(e) => setAsunto(e.target.value)} /></div>
          )}
          <div className="campo"><label htmlFor="r-mensaje">Plantilla (puede usar {"{destinatario}"}, {"{empresa}"}, {"{detalle}"}, {"{facturas}"}, {"{total}"} y {"{vencimiento}"})</label>
            <textarea id="r-mensaje" rows={3} value={plantilla} onChange={(e) => setPlantilla(e.target.value)} /></div>
          {vistaPrevia && (
            <div className="vista-previa">
              <small>Vista previa para {vistaPrevia.destinatario} · {canal.nombre}</small>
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

      <div className="acciones" style={{ justifyContent: "space-between", marginTop: 18 }}>
        <h3 style={{ margin: 0 }}>Historial de envíos</h3>
        <MenuDescarga reporte="recordatorios" titulo="Historial" pais={paisHist} />
      </div>
      <div className="acciones" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <FiltroPais valor={paisHist} onCambiar={setPaisHist} lista={historial.datos ?? []} />
        <div className="acciones">
          <div className="campo" style={{ minWidth: 140 }}>
            <label htmlFor="r-tipo">Tipo</label>
            <select id="r-tipo" value={tipoHist} onChange={(e) => setTipoHist(e.target.value)}>
              <option value="">Todos</option><option value="cobro">Cobro</option><option value="pago">Pago</option>
            </select>
          </div>
          <div className="campo" style={{ minWidth: 140 }}>
            <label htmlFor="r-estado">Estado</label>
            <select id="r-estado" value={estadoHist} onChange={(e) => setEstadoHist(e.target.value)}>
              <option value="">Todos</option><option value="pendiente">Pendiente</option><option value="enviado">Enviado</option><option value="error">Error</option>
            </select>
          </div>
        </div>
      </div>
      {historial.error && <Mensaje tipo="error">{historial.error}</Mensaje>}
      {hist.length === 0 ? <p className="nota">Todavía no hay recordatorios para este filtro.</p> : (
        <div className="tabla-envoltura">
          <table>
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Canal</th><th>País</th><th>Destinatario / contacto</th><th>Facturas</th><th>Estado</th><th>Detalle</th><th></th></tr></thead>
            <tbody>
              {hist.map((r) => (
                <tr key={r.id}>
                  <td className="nowrap">{fechaHora(r.creado_en)}</td>
                  <td>{r.tipo === "pago" ? "Pago" : "Cobro"}</td>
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
              <dt>Tipo</dt><dd>{TIPOS[tipo].titulo}</dd>
              <dt>Canal</dt><dd>{canal.nombre}{!canal.integrado && " (integración pendiente)"}</dd>
              <dt>Destinatarios</dt><dd>{elegidos.length}: {elegidos.map((d) => d.destinatario).join(", ")}</dd>
            </dl>
            {elegidos[0] && <div className="vista-previa"><small>Mensaje para {elegidos[0].destinatario}</small><p>{armarMensaje(plantilla, elegidos[0])}</p></div>}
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
