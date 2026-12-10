import { api, type Conciliacion } from "../api";
import { Mensaje, SinDatos, TarjetasMoneda, useDatos } from "../components/Comunes";
import { TablaIncidencias } from "../components/Tablas";
import { descargar, dinero } from "../formato";

const REPORTES = [
  { archivo: "resultado.csv", titulo: "Resultado de la conciliación", texto: "Una fila por factura: estado, motivo, cobrado, comisiones, saldo, exceso y transacciones aplicadas." },
  { archivo: "totales_por_moneda.csv", titulo: "Totales por moneda", texto: "Facturado, cobrado, comisiones, neto y saldo pendiente en USD, COP y PEN por separado." },
  { archivo: "pagos_no_asociados.csv", titulo: "Pagos no asociados", texto: "Pagos cuya referencia no corresponde a ninguna factura." },
  { archivo: "avisos.csv", titulo: "Bitácora de avisos", texto: "Todos los avisos recibidos con su resultado: aceptado, duplicado o rechazado." },
];

export default function Reportes() {
  const { datos, error, cargando } = useDatos(() => api.get<Conciliacion>("/conciliacion"));
  if (error) return <Mensaje tipo="error">{error}</Mensaje>;
  if (cargando || !datos) return <p>Cargando…</p>;

  // Resumen por empresa calculado desde las facturas devueltas por la API.
  const porEmpresa = new Map<string, { empresa: string; moneda: string; facturado: number; cobrado: number; saldo: number; n: number }>();
  for (const f of datos.facturas) {
    const e = porEmpresa.get(f.empresa) ?? { empresa: f.empresa, moneda: f.moneda, facturado: 0, cobrado: 0, saldo: 0, n: 0 };
    e.facturado += Number(f.monto); e.cobrado += Number(f.total_cobrado); e.saldo += Number(f.saldo_pendiente); e.n += 1;
    porEmpresa.set(f.empresa, e);
  }

  return (
    <>
      <h1>Reportes</h1>
      <p className="sub">Descargas en CSV (UTF-8, separador coma, punto decimal) generadas en el momento desde la base de datos.</p>
      <div className="rejilla r-2">
        {REPORTES.map((r) => (
          <div className="tarjeta" key={r.archivo}>
            <h3>{r.titulo}</h3>
            <p className="nota">{r.texto}</p>
            <button className="boton" type="button" onClick={() => descargar(r.archivo)}>Descargar {r.archivo}</button>
          </div>
        ))}
      </div>

      {datos.facturas.length === 0 ? <div className="bloque"><SinDatos /></div> : (
        <>
          <div className="bloque">
            <h2>Totales por moneda</h2>
            <TarjetasMoneda totales={datos.totales} />
          </div>
          <div className="bloque">
            <h2>Resumen por empresa</h2>
            <div className="tabla-envoltura">
              <table>
                <thead><tr><th>Empresa</th><th>Moneda</th><th className="num">Facturas</th><th className="num">Facturado</th><th className="num">Cobrado</th><th className="num">Saldo pendiente</th></tr></thead>
                <tbody>
                  {[...porEmpresa.values()].map((e) => (
                    <tr key={e.empresa}><td>{e.empresa}</td><td>{e.moneda}</td><td className="num">{e.n}</td>
                      <td className="num">{dinero(e.facturado, e.moneda)}</td><td className="num">{dinero(e.cobrado, e.moneda)}</td><td className="num">{dinero(e.saldo, e.moneda)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="bloque">
            <h2>Validación del último lote</h2>
            <TablaIncidencias incidencias={datos.incidencias} />
          </div>
        </>
      )}
    </>
  );
}
