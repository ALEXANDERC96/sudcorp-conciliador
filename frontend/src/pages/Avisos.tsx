import { Fragment, useState, type FormEvent } from "react";
import { api, type Aviso, type LineaAsiento, type RespuestaAviso } from "../api";
import { Insignia, Mensaje, useDatos } from "../components/Comunes";
import { descargar, dinero, fechaHora } from "../formato";

// Avisos de prueba del enunciado: contenido exacto y firma publicada (no es la clave).
const AVISO_1 = '{"transaccion":"TX-90013","referencia":"EC-001-001-000104","moneda":"USD","monto":95.20,"estado":"aprobado","fecha":"2026-11-25"}';
const FIRMA_1 = "a8e551e20f83ae7355dda46020063f2bd25b8f89227ff51ca001c8a7f6d89c30";
const AVISO_3 = '{"transaccion":"TX-90014","referencia":"CO-FE-2047","moneda":"COP","monto":76000,"estado":"aprobado","fecha":"2026-11-26"}';
const FIRMA_3 = "f8013a32cf5950d670224038755a7aa776ab9dfb526c30b54e828ec0467caaf5";
const EJEMPLOS = [
  { nombre: "Aviso 1", cuerpo: AVISO_1, firma: FIRMA_1 },
  { nombre: "Aviso 2 (repite el 1)", cuerpo: AVISO_1, firma: FIRMA_1 },
  { nombre: "Aviso 3", cuerpo: AVISO_3, firma: FIRMA_3 },
];

function TablaAsiento({ lineas, moneda }: { lineas: LineaAsiento[]; moneda: string }) {
  const debe = lineas.reduce((s, l) => s + Number(l.debe), 0);
  const haber = lineas.reduce((s, l) => s + Number(l.haber), 0);
  return (
    <div className="tabla-envoltura">
      <table>
        <thead><tr><th>Cuenta</th><th>Glosa</th><th className="num">Debe</th><th className="num">Haber</th></tr></thead>
        <tbody>
          {lineas.map((l, i) => (
            <tr key={i}><td><span className="mono">{l.cuenta}</span> {l.nombre_cuenta}</td><td>{l.glosa}</td>
              <td className="num">{Number(l.debe) ? dinero(l.debe, moneda) : ""}</td>
              <td className="num">{Number(l.haber) ? dinero(l.haber, moneda) : ""}</td></tr>
          ))}
          <tr><td colSpan={2}><b>Totales</b></td><td className="num"><b>{dinero(debe, moneda)}</b></td><td className="num"><b>{dinero(haber, moneda)}</b></td></tr>
        </tbody>
      </table>
    </div>
  );
}

function Respuesta({ r, status }: { r: RespuestaAviso; status?: number }) {
  const moneda = (r as { pago?: { moneda: string } }).pago?.moneda ?? r.factura?.moneda ?? "USD";
  return (
    <div className="detalle">
      <div className="acciones"><Insignia texto={r.resultado} />{status && <span className="nota">HTTP {status}</span>}{r.aviso_id && <span className="nota">Aviso #{r.aviso_id}</span>}</div>
      <p>{r.motivo}</p>
      {r.factura && r.resultado === "Aceptado" && (
        <dl>
          <dt>Factura</dt><dd className="mono">{r.factura.numero} · {r.factura.cliente}</dd>
          <dt>Estado</dt><dd>{r.factura.estado_anterior} → <Insignia texto={r.factura.estado_nuevo ?? ""} /></dd>
          <dt>Cobrado / saldo</dt><dd>{dinero(r.factura.total_cobrado ?? 0, moneda)} / {dinero(r.factura.saldo_pendiente ?? 0, moneda)}</dd>
        </dl>
      )}
      {r.asiento && r.asiento.length > 0 && (<><h3>Asiento contable</h3><TablaAsiento lineas={r.asiento} moneda={moneda} /></>)}
    </div>
  );
}

export default function Avisos() {
  const { datos, error, recargar } = useDatos(() => api.get<Aviso[]>("/avisos"));
  const [cuerpo, setCuerpo] = useState(AVISO_1);
  const [firma, setFirma] = useState(FIRMA_1);
  const [enviando, setEnviando] = useState(false);
  const [respuesta, setRespuesta] = useState<{ status: number; datos: RespuestaAviso } | null>(null);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<number | null>(null);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true); setErrorEnvio(null);
    try {
      setRespuesta(await api.enviarAviso(cuerpo, firma.trim()));
      recargar();
    } catch (err) {
      setErrorEnvio((err as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  const origen = window.location.origin;
  return (
    <>
      <h1>Avisos de pago</h1>
      <p className="sub">Endpoint <span className="mono">POST {origen}/api/avisos</span> con el JSON en el cuerpo y la firma HMAC-SHA256 en el encabezado <span className="mono">X-Firma</span>.</p>

      <div className="rejilla r-2">
        <form className="tarjeta" onSubmit={enviar}>
          <h2>Enviar un aviso al endpoint</h2>
          <p className="nota">El formulario envía el texto tal cual (cada espacio cuenta para la firma). La clave secreta solo la conoce el servidor.</p>
          <div className="acciones" style={{ marginBottom: 12 }}>
            {EJEMPLOS.map((ej) => (
              <button key={ej.nombre} type="button" className="boton sec peq" onClick={() => { setCuerpo(ej.cuerpo); setFirma(ej.firma); }}>
                Cargar {ej.nombre}
              </button>
            ))}
          </div>
          <div className="campo"><label htmlFor="a-cuerpo">Cuerpo (JSON)</label>
            <textarea id="a-cuerpo" value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} spellCheck={false} /></div>
          <div className="campo" style={{ marginTop: 10 }}><label htmlFor="a-firma">Encabezado X-Firma</label>
            <input id="a-firma" type="text" className="mono" value={firma} onChange={(e) => setFirma(e.target.value)} spellCheck={false} /></div>
          <div className="acciones" style={{ marginTop: 14 }}>
            <button className="boton" type="submit" disabled={enviando || !cuerpo}>{enviando ? "Enviando…" : "Enviar aviso"}</button>
          </div>
          {errorEnvio && <Mensaje tipo="error">{errorEnvio}</Mensaje>}
        </form>

        <div className="tarjeta">
          <h2>Respuesta del servidor</h2>
          {respuesta ? <Respuesta r={respuesta.datos} status={respuesta.status} /> : <p className="nota">Envíe un aviso para ver aquí el resultado, el nuevo estado de la factura y el asiento contable.</p>}
          <h3 style={{ marginTop: 16 }}>Equivalente con curl</h3>
          <pre className="codigo">{`curl -X POST ${origen}/api/avisos -H "Content-Type: application/json" -H "X-Firma: ${firma.trim()}" --data-binary @aviso.json`}</pre>
        </div>
      </div>

      <div className="bloque">
        <div className="acciones" style={{ justifyContent: "space-between", marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>Bitácora de avisos recibidos</h2>
          <button className="boton sec peq" type="button" onClick={() => descargar("avisos.csv")}>Exportar avisos.csv</button>
        </div>
        {error && <Mensaje tipo="error">{error}</Mensaje>}
        {datos && datos.length === 0 && <p className="nota">Todavía no se recibe ningún aviso.</p>}
        {datos && datos.length > 0 && (
          <div className="tabla-envoltura">
            <table>
              <thead><tr><th>#</th><th>Recibido</th><th>Transacción</th><th>Referencia</th><th>Firma</th><th>Resultado</th><th>Motivo</th><th></th></tr></thead>
              <tbody>
                {datos.map((a) => (
                  <Fragment key={a.id}>
                    <tr>
                      <td>{a.id}</td><td className="nowrap">{fechaHora(a.recibido_en)}</td><td className="mono">{a.transaccion ?? "—"}</td>
                      <td className="mono">{a.referencia ?? "—"}</td><td>{a.firma_valida ? "Válida" : "Inválida"}</td>
                      <td><Insignia texto={a.resultado} /></td><td>{a.motivo}</td>
                      <td><button className="boton sec peq" type="button" onClick={() => setAbierto(abierto === a.id ? null : a.id)}>{abierto === a.id ? "Ocultar" : "Ver"}</button></td>
                    </tr>
                    {abierto === a.id && (
                      <tr><td colSpan={8}>
                        <h3>Cuerpo recibido</h3><pre className="codigo">{a.cuerpo}</pre>
                        <h3 style={{ marginTop: 10 }}>Firma recibida</h3><pre className="codigo">{a.firma_recibida || "(sin firma)"}</pre>
                        <div style={{ marginTop: 10 }}><Respuesta r={a.respuesta} /></div>
                      </td></tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
