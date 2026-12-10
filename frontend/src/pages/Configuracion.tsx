import { Fragment, useEffect, useState, type FormEvent } from "react";
import { api, type Configuracion as DatosConfig, type TipoCambio } from "../api";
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
