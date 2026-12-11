import type { Factura, Incidencia, Pago } from "../api";
import { dinero, fecha } from "../formato";
import { InsigniaAlerta } from "./Alertas";
import { EtiquetaPais, Insignia } from "./Comunes";

export function TablaFacturas({ facturas, seleccionada, onSeleccionar }: {
  facturas: Factura[]; seleccionada?: string | null; onSeleccionar?: (f: Factura) => void;
}) {
  if (facturas.length === 0) return <p className="nota">No hay facturas que coincidan con el filtro.</p>;
  return (
    <div className="tabla-envoltura">
      <table>
        <thead>
          <tr>
            <th>Factura</th><th>País</th><th>Empresa / cliente</th><th>Moneda</th><th className="num">Monto</th>
            <th className="num">Cobrado</th><th className="num">Comisiones</th><th className="num">Saldo</th><th>Vencimiento</th><th>Estado</th>
          </tr>
        </thead>
        <tbody>
          {facturas.map((f) => (
            <tr key={f.factura} className={`${onSeleccionar ? "clic" : ""} ${seleccionada === f.factura ? "sel" : ""}`}
              onClick={onSeleccionar ? () => onSeleccionar(f) : undefined}>
              <td className="mono nowrap">{f.factura}</td>
              <td><EtiquetaPais codigo={f.pais} /></td>
              <td>{f.cliente}<div className="nota">{f.empresa} · {f.fecha_emision}</div></td>
              <td>{f.moneda}</td>
              <td className="num">{dinero(f.monto, f.moneda)}</td>
              <td className="num">{dinero(f.total_cobrado, f.moneda)}</td>
              <td className="num">{dinero(f.total_comisiones, f.moneda)}</td>
              <td className="num">{dinero(f.saldo_pendiente, f.moneda)}{Number(f.exceso) > 0 && <div className="nota">Exceso {dinero(f.exceso, f.moneda)}</div>}
                {Number(f.interes) > 0 && <div className="nota txt-error">+ intereses {dinero(f.interes, f.moneda)}</div>}</td>
              <td className="nowrap">{fecha(f.fecha_vencimiento)}{Number(f.saldo_pendiente) > 0 && <div><InsigniaAlerta f={f} /></div>}</td>
              <td>
                <Insignia texto={f.estado} />
                {f.motivo && <div className="motivo">{f.motivo}</div>}
                {f.notas && <div className="nota">{f.notas}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TablaPagos({ pagos, mostrarAplicacion = true }: { pagos: Pago[]; mostrarAplicacion?: boolean }) {
  if (pagos.length === 0) return <p className="nota">No hay pagos para el filtro seleccionado.</p>;
  return (
    <div className="tabla-envoltura">
      <table>
        <thead>
          <tr>
            <th>Transacción</th><th>País</th><th>Fecha</th><th>Referencia</th><th>Moneda</th><th className="num">Monto</th>
            <th className="num">Comisión</th><th>Estado</th><th>Origen</th>{mostrarAplicacion && <th>Tratamiento</th>}
          </tr>
        </thead>
        <tbody>
          {pagos.map((p) => (
            <tr key={p.transaccion}>
              <td className="mono nowrap">{p.transaccion}</td>
              <td><EtiquetaPais codigo={p.pais} /></td>
              <td className="nowrap">{p.fecha}</td>
              <td className="mono">{p.referencia}{p.referencia_original !== p.referencia && <div className="nota">Original: “{p.referencia_original}”</div>}</td>
              <td>{p.moneda}</td>
              <td className="num">{dinero(p.monto, p.moneda)}</td>
              <td className="num">{dinero(p.comision, p.moneda)}</td>
              <td>{p.estado}</td>
              <td>{p.origen === "csv" ? `CSV (línea ${p.linea_csv})` : `Aviso #${p.aviso_id}`}</td>
              {mostrarAplicacion && <td>{p.aplicacion}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const SEVERIDAD: Record<string, string> = { error: "Excluida", advertencia: "Advertencia", info: "Normalizada" };
const CLASE: Record<string, string> = { error: "e-rechazado", advertencia: "e-duplicado", info: "e-exceso" };

export function TablaIncidencias({ incidencias }: { incidencias: Incidencia[] }) {
  if (incidencias.length === 0) return <p className="nota">No hay observaciones para el filtro seleccionado.</p>;
  return (
    <div className="tabla-envoltura">
      <table>
        <thead><tr><th>Archivo</th><th>País</th><th className="num">Línea</th><th>Tipo</th><th>Detalle</th></tr></thead>
        <tbody>
          {incidencias.map((i) => (
            <tr key={i.id}>
              <td className="nowrap">{i.archivo}</td>
              <td><EtiquetaPais codigo={i.pais} /></td>
              <td className="num">{i.linea ?? "—"}</td>
              <td><span className={`insignia ${CLASE[i.severidad]}`}>{SEVERIDAD[i.severidad]}</span></td>
              <td>{i.mensaje}{i.contenido && <div className="nota mono">{i.contenido}</div>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
