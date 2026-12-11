import { Fragment, useEffect, useState, type FormEvent } from "react";
import { api, type Configuracion as DatosConfig, type Parametro, type Responsable, type TipoCambio } from "../api";
import { Mensaje, useDatos } from "../components/Comunes";

const REGLAS = [
  "Referencia y número de factura: se quitan todos los espacios (inicio, final e internos), se pasan a MAYÚSCULAS y los guiones tipográficos se convierten en '-'.",
  "Moneda: sin espacios y en mayúsculas; debe ser un código de 3 letras.",
  "Estado del pago: sin espacios, minúsculas y sin tildes; se aceptan aprobado, rechazado y reembolso (y sus formas en femenino o participio).",
  "Montos: decimales exactos (Decimal) redondeados a 2 cifras; se aceptan miles con coma o punto. Con separador ';' se acepta coma decimal.",
  "Fechas: AAAA-MM-DD; DD/MM/AAAA se convierte con advertencia.",
  "Una fila partida en dos líneas (como al copiar desde un PDF) se une si así completa las columnas esperadas, con advertencia.",
  "Una transacción repetida e idéntica se cuenta una sola vez; si se repite con datos distintos se conserva la primera y se informa como error.",
];

function FormParametros() {
  const { datos, error } = useDatos(() => api.get<Parametro[]>("/parametros"));
  const [valores, setValores] = useState<Record<string, string>>({});
  const [estado, setEstado] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { if (datos) setValores(Object.fromEntries(datos.map((p) => [p.clave, String(p.valor)]))); }, [datos]);

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    setGuardando(true); setEstado(null);
    try {
      await api.put<Parametro[]>("/parametros", { valores });
      setEstado({ tipo: "ok", texto: "Parámetros guardados. Las alertas, intereses y recordatorios ya usan estos valores." });
    } catch (err) {
      setEstado({ tipo: "error", texto: (err as Error).message });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <form className="tarjeta bloque" onSubmit={guardar}>
      <h2>Vencimientos e intereses por mora</h2>
      <p className="nota">
        Los archivos del enunciado no traen fecha de vencimiento: se calcula como emisión + plazo de crédito. Si el CSV de facturas
        incluye la columna opcional <code>fecha_vencimiento</code>, se usa esa fecha. El interés es simple: saldo × tasa mensual × días vencidos / 30,
        y se cobra solo cuando los días vencidos superan los días de gracia. Es informativo: no cambia el estado de conciliación.
      </p>
      {error && <Mensaje tipo="error">{error}</Mensaje>}
      <div className="filtros">
        {(datos ?? []).map((p) => (
          <div className="campo" key={p.clave} style={{ minWidth: 220 }}>
            <label htmlFor={`p-${p.clave}`}>{p.descripcion}</label>
            <input id={`p-${p.clave}`} type="number" min={p.minimo} max={p.maximo} step={p.entero ? 1 : 0.1}
              value={valores[p.clave] ?? ""} onChange={(e) => setValores({ ...valores, [p.clave]: e.target.value })} />
          </div>
        ))}
      </div>
      <button className="boton" type="submit" disabled={guardando || !datos}>{guardando ? "Guardando…" : "Guardar parámetros"}</button>
      {estado && <Mensaje tipo={estado.tipo}>{estado.texto}</Mensaje>}
    </form>
  );
}

function FormResponsables() {
  const { datos, error, recargar } = useDatos(() => api.get<Responsable[]>("/responsables"));
  const [edicion, setEdicion] = useState<Record<string, Responsable>>({});
  const [estado, setEstado] = useState<Record<string, { tipo: "ok" | "error"; texto: string }>>({});
  useEffect(() => { if (datos) setEdicion(Object.fromEntries(datos.map((r) => [r.empresa, r]))); }, [datos]);

  const guardar = async (empresa: string) => {
    try {
      await api.put<Responsable>("/responsables", edicion[empresa]);
      setEstado({ ...estado, [empresa]: { tipo: "ok", texto: "Guardado" } });
      recargar();
    } catch (err) {
      setEstado({ ...estado, [empresa]: { tipo: "error", texto: (err as Error).message } });
    }
  };
  const campo = (empresa: string, clave: keyof Responsable, etiqueta: string, ejemplo: string) => (
    <div className="campo">
      <label htmlFor={`r-${empresa}-${clave}`}>{etiqueta}</label>
      <input id={`r-${empresa}-${clave}`} type="text" placeholder={ejemplo} value={String(edicion[empresa]?.[clave] ?? "")}
        onChange={(e) => setEdicion({ ...edicion, [empresa]: { ...edicion[empresa], [clave]: e.target.value } })} />
    </div>
  );

  return (
    <div className="tarjeta bloque">
      <h2>Responsables de pagos por empresa</h2>
      <p className="nota">Destinatarios de los recordatorios de pago (Dashboard → Recordatorios → Recordatorios de pago). Los contactos de clientes se guardan solos al enviar un recordatorio de cobro.</p>
      {error && <Mensaje tipo="error">{error}</Mensaje>}
      {datos && datos.length === 0 && <p className="nota">Cargue facturas para ver las empresas.</p>}
      {(datos ?? []).map((r) => (
        <div key={r.empresa} className="responsable">
          <h3>{r.empresa} {r.pais && <span className="codigo-pais">{r.pais}</span>} {!r.guardado && <span className="nota">· sin configurar</span>}</h3>
          <div className="filtros">
            {campo(r.empresa, "nombre", "Nombre", "Ej. Tesorería Quito")}
            {campo(r.empresa, "cargo", "Cargo", "Responsable de cobranzas y tesorería")}
            {campo(r.empresa, "correo", "Correo", "tesoreria@empresa.com")}
            {campo(r.empresa, "telefono", "WhatsApp", "+593991234567")}
            {campo(r.empresa, "teams", "Usuario de Teams", "tesoreria@empresa.com")}
          </div>
          <div className="acciones">
            <button type="button" className="boton sec peq" onClick={() => guardar(r.empresa)}>Guardar responsable</button>
            {estado[r.empresa] && <span className={estado[r.empresa].tipo === "ok" ? "txt-ok" : "txt-error"}>{estado[r.empresa].texto}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

function FormTiposCambio() {
  const { datos, error } = useDatos(() => api.get<TipoCambio[]>("/tipos-cambio"));
  const [valores, setValores] = useState<Record<string, string>>({});
  const [estado, setEstado] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (datos) setValores(Object.fromEntries(datos.filter((t) => t.moneda !== "USD").map((t) => [t.moneda, String(t.unidades_por_usd)])));
  }, [datos]);

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    setGuardando(true); setEstado(null);
    try {
      await api.guardarTiposCambio(valores);
      setEstado({ tipo: "ok", texto: "Tipos de cambio guardados. La vista en USD de los totales ya usa estos valores." });
    } catch (err) {
      setEstado({ tipo: "error", texto: (err as Error).message });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <form className="tarjeta bloque" onSubmit={guardar}>
      <h2>Tipos de cambio referenciales</h2>
      <p className="nota">
        Unidades de cada moneda por 1 USD. Solo se usan para la vista “Dólares (USD)” y el consolidado del grupo; la conciliación
        y los totales oficiales siempre van en la moneda de cada factura. Son valores de referencia: actualícelos con la cotización del día.
      </p>
      {error && <Mensaje tipo="error">{error}</Mensaje>}
      <div className="filtros">
        {Object.keys(valores).map((m) => (
          <div className="campo" key={m}>
            <label htmlFor={`tc-${m}`}>1 USD = … {m}</label>
            <input id={`tc-${m}`} type="text" inputMode="decimal" value={valores[m]}
              onChange={(e) => setValores({ ...valores, [m]: e.target.value })} />
          </div>
        ))}
      </div>
      <button className="boton" type="submit" disabled={guardando || !datos}>{guardando ? "Guardando…" : "Guardar tipos de cambio"}</button>
      {estado && <Mensaje tipo={estado.tipo}>{estado.texto}</Mensaje>}
    </form>
  );
}

export default function Configuracion() {
  const { datos, error, recargar } = useDatos(() => api.get<DatosConfig>("/configuracion"));
  const [modal, setModal] = useState(false);
  const [confirmacion, setConfirmacion] = useState("");
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);

  const reiniciar = async () => {
    try {
      const r = await api.post<{ mensaje: string }>("/configuracion/reiniciar", { confirmacion });
      setMensaje({ tipo: "ok", texto: r.mensaje });
      recargar();
    } catch (e) {
      setMensaje({ tipo: "error", texto: (e as Error).message });
    } finally {
      setModal(false); setConfirmacion("");
    }
  };

  if (error) return <Mensaje tipo="error">{error}</Mensaje>;
  if (!datos) return <p>Cargando…</p>;
  return (
    <>
      <h1>Configuración</h1>
      <p className="sub">Estado del sistema, reglas aplicadas y plan de cuentas usado en los asientos.</p>
      {mensaje && <Mensaje tipo={mensaje.tipo}>{mensaje.texto}</Mensaje>}
      <div className="rejilla r-2">
        <div className="tarjeta detalle">
          <h2>Sistema</h2>
          <dl>
            <dt>Versión</dt><dd>{datos.version}</dd>
            <dt>Base de datos</dt><dd className="mono">SQLite · {datos.base_de_datos}</dd>
            <dt>Tamaño</dt><dd>{(datos.tamano_bd_bytes / 1024).toFixed(1)} KB</dd>
            <dt>Clave HMAC</dt><dd>{datos.clave_hmac_configurada
              ? <span className="insignia e-pagada">Configurada en {datos.variable_clave}</span>
              : <span className="insignia e-observada">Falta la variable {datos.variable_clave}</span>}</dd>
            <dt>Monedas</dt><dd>{datos.monedas.join(", ")} (cada una se totaliza por separado)</dd>
          </dl>
          <h3>Registros guardados</h3>
          <dl>{Object.entries(datos.conteos).map(([t, n]) => (<Fragment key={t}><dt>{t}</dt><dd>{n}</dd></Fragment>))}</dl>
        </div>
        <div className="tarjeta detalle">
          <h2>Plan de cuentas (asientos de avisos)</h2>
          <div className="tabla-envoltura">
            <table>
              <thead><tr><th>Código</th><th>Cuenta</th></tr></thead>
              <tbody>{datos.cuentas.map((c) => <tr key={c.clave}><td className="mono">{c.codigo}</td><td>{c.nombre}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="nota">Plan simplificado y ficticio para la prueba; se define en backend/app/contabilidad.py.</p>
        </div>
      </div>

      <FormParametros />

      <FormResponsables />

      <FormTiposCambio />

      <div className="tarjeta bloque">
        <h2>Reglas de normalización y validación</h2>
        <ol>{REGLAS.map((r) => <li key={r} style={{ marginBottom: 6 }}>{r}</li>)}</ol>
      </div>

      <div className="tarjeta bloque">
        <h2>Reiniciar datos</h2>
        <p className="nota">Borra facturas, pagos, avisos, asientos e incidencias para repetir la prueba desde cero. No se puede deshacer.</p>
        <button className="boton peligro" type="button" onClick={() => setModal(true)}>Borrar todos los datos…</button>
      </div>

      {modal && (
        <div className="modal-velo" role="dialog" aria-modal="true">
          <div className="modal">
            <h2>¿Borrar todos los datos?</h2>
            <p>Escriba <b>BORRAR</b> para confirmar. Se perderá también la bitácora de avisos.</p>
            <div className="campo"><input type="text" value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)} autoFocus aria-label="Confirmación" /></div>
            <div className="acciones" style={{ marginTop: 14 }}>
              <button className="boton peligro" type="button" disabled={confirmacion !== "BORRAR"} onClick={reiniciar}>Borrar definitivamente</button>
              <button className="boton sec" type="button" onClick={() => { setModal(false); setConfirmacion(""); }}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
