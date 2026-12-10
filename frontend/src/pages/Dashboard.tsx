import { Link } from "react-router-dom";
import { api, type Dashboard as DatosDashboard } from "../api";
import { BarrasHorizontales, CobradoVsPendiente } from "../components/Graficos";
import { Kpi, Mensaje, SinDatos, TarjetasMoneda, useDatos } from "../components/Comunes";
import { fechaHora } from "../formato";

const ESTADOS = ["Pagada", "Pago parcial", "Pendiente", "Pago en exceso", "Observada"];

export default function Dashboard() {
  const { datos, error, cargando } = useDatos(() => api.get<DatosDashboard>("/dashboard"));

  if (error) return <Mensaje tipo="error">No se pudo cargar el dashboard: {error}</Mensaje>;
  if (cargando || !datos) return <p>Cargando…</p>;

  const pe = datos.por_estado;
  const avisosTotal = Object.values(datos.avisos).reduce((a, b) => a + b, 0);
  return (
    <>
      <h1>Dashboard</h1>
      <p className="sub">
        Resumen de la última conciliación
        {datos.lote ? ` (${datos.lote.archivo_facturas} + ${datos.lote.archivo_pagos}, ${fechaHora(datos.lote.creado_en)})` : ""} y de los avisos recibidos.
      </p>
      {datos.total_facturas === 0 ? <SinDatos /> : (
        <>
          <div className="rejilla r-kpi">
            <Kpi titulo="Facturas" valor={datos.total_facturas} detalle={`${datos.por_empresa.length} empresas`} variante="morado" />
            <Kpi titulo="Pagadas" valor={pe["Pagada"] ?? 0} />
            <Kpi titulo="Con saldo" valor={(pe["Pendiente"] ?? 0) + (pe["Pago parcial"] ?? 0)} detalle="Pendientes y parciales" />
            <Kpi titulo="Observadas" valor={pe["Observada"] ?? 0} variante={(pe["Observada"] ?? 0) > 0 ? "alerta" : undefined} detalle="Requieren revisión" />
            <Kpi titulo="Pagos sin factura" valor={datos.pagos_no_asociados} variante={datos.pagos_no_asociados > 0 ? "alerta" : undefined} />
            <Kpi titulo="Avisos recibidos" valor={avisosTotal} detalle={`${datos.avisos["Aceptado"] ?? 0} aceptados · ${datos.avisos["Duplicado"] ?? 0} duplicados · ${datos.avisos["Rechazado"] ?? 0} rechazados`} />
          </div>

          <div className="bloque">
            <h2>Totales por moneda</h2>
            <TarjetasMoneda totales={datos.totales} />
          </div>

          <div className="rejilla r-2 bloque">
            <div className="tarjeta">
              <h3>Facturas por estado</h3>
              <BarrasHorizontales unidad="factura(s)" datos={ESTADOS.map((e) => ({ etiqueta: e, valor: pe[e] ?? 0 }))} />
            </div>
            <div className="tarjeta">
              <h3>Cobrado frente a saldo pendiente, por moneda</h3>
              <CobradoVsPendiente totales={datos.totales} />
            </div>
          </div>

          <div className="rejilla r-2 bloque">
            <div className="tarjeta">
              <h3>Facturas por empresa</h3>
              <div className="tabla-envoltura">
                <table>
                  <thead><tr><th>Empresa</th><th>Moneda</th><th className="num">Facturas</th><th className="num">Con saldo u observadas</th></tr></thead>
                  <tbody>
                    {datos.por_empresa.map((e) => (
                      <tr key={e.empresa}><td>{e.empresa}</td><td>{e.moneda}</td><td className="num">{e.facturas}</td><td className="num">{e.con_saldo}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="tarjeta">
              <h3>Avisos de pago por resultado</h3>
              {avisosTotal === 0
                ? <p className="nota">Aún no se reciben avisos. Puede enviarlos desde <Link to="/avisos">Avisos de pago</Link>.</p>
                : <BarrasHorizontales unidad="aviso(s)" datos={["Aceptado", "Duplicado", "Rechazado"].map((r) => ({ etiqueta: r, valor: datos.avisos[r] ?? 0 }))} />}
              <h3 style={{ marginTop: 18 }}>Validación de los archivos</h3>
              <p className="nota">
                {datos.incidencias.error ?? 0} fila(s) excluidas por error · {datos.incidencias.advertencia ?? 0} advertencia(s) · {datos.incidencias.info ?? 0} normalización(es).{" "}
                <Link to="/conciliacion">Ver detalle</Link>
              </p>
            </div>
          </div>
        </>
      )}
    </>
  );
}
