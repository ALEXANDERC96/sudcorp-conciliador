import { api, type Conciliacion, type Factura, type Pago } from "../api";
import { BarrasApiladas, BarrasHorizontales } from "../components/Graficos";
import { useState } from "react";
import { FiltroPais, Insignia, Mensaje, nombrePais, porPais, SinDatos, useDatos } from "../components/Comunes";
import { dinero } from "../formato";
import { MenuDescarga } from "../components/Descargas";
import { TIPOS_ALERTA } from "../components/Alertas";

const REPORTES = [
  { reporte: "resultado", titulo: "Resultado de la conciliación" },
  { reporte: "totales_por_moneda", titulo: "Totales por moneda" },
  { reporte: "vencimientos", titulo: "Vencimientos e intereses" },
  { reporte: "pagos", titulo: "Pagos registrados" },
  { reporte: "pagos_no_asociados", titulo: "Pagos no asociados" },
  { reporte: "avisos", titulo: "Bitácora de avisos" },
  { reporte: "recordatorios", titulo: "Historial de recordatorios" },
];

// Colores de estado (los mismos de las insignias) y de las series validadas.
const COLOR_ESTADO: Record<string, string> = {
  Pagada: "var(--ok)", "Pago parcial": "#c98a00", Pendiente: "#8a8fa3", "Pago en exceso": "var(--info)", Observada: "var(--error)",
};
const ESTADOS = Object.keys(COLOR_ESTADO);
const TRAMOS = ["0–30 días", "31–60 días", "61–90 días", "Más de 90 días"];

function diasDesde(fecha: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(`${fecha}T00:00:00`).getTime()) / 86_400_000));
}

function tramo(dias: number): string {
  return dias <= 30 ? TRAMOS[0] : dias <= 60 ? TRAMOS[1] : dias <= 90 ? TRAMOS[2] : TRAMOS[3];
}

function agrupar<T>(lista: T[], clave: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of lista) m.set(clave(x), [...(m.get(clave(x)) ?? []), x]);
  return m;
}

export default function Reportes() {
  const { datos, error, cargando } = useDatos(() =>
    Promise.all([api.get<Conciliacion>("/conciliacion"), api.get<Pago[]>("/pagos")]).then(([c, p]) => ({ ...c, pagos: p })));
  const [pais, setPais] = useState("");
  if (error) return <Mensaje tipo="error">{error}</Mensaje>;
  if (cargando || !datos) return <p>Cargando…</p>;

  const todas = datos.facturas;
  const facturas = porPais(todas, pais);
  const pagosPais = porPais(datos.pagos, pais);
  const porEmpresa = agrupar(facturas, (f) => f.empresa);
  const conSaldo = facturas.filter((f) => Number(f.saldo_pendiente) > 0);

  // 1. % cobrado por empresa (en porcentaje para poder comparar monedas distintas).
  const filasCobro = [...porEmpresa.entries()].map(([empresa, fs]) => {
    const moneda = fs[0].moneda;
    const facturado = fs.reduce((s, f) => s + Number(f.monto), 0);
    const cobrado = fs.reduce((s, f) => s + Math.min(Number(f.total_cobrado), Number(f.monto)), 0);
    const saldo = fs.reduce((s, f) => s + Number(f.saldo_pendiente), 0);
    const pc = facturado ? Math.round((cobrado / facturado) * 100) : 0;
    return {
      etiqueta: `${empresa} (${moneda})`,
      pie: `${pc} % cobrado`,
      segmentos: [
        { nombre: "Cobrado", valor: cobrado, color: "var(--serie-a)", detalle: dinero(cobrado, moneda) },
        { nombre: "Saldo pendiente", valor: saldo, color: "var(--serie-b)", detalle: dinero(saldo, moneda) },
      ],
    };
  });

  // 2. Estados por empresa (cantidad de facturas).
  const filasEstados = [...porEmpresa.entries()].map(([empresa, fs]) => ({
    etiqueta: empresa,
    pie: `${fs.length} factura(s)`,
    segmentos: ESTADOS.map((e) => {
      const n = fs.filter((f) => f.estado === e).length;
      return { nombre: e, valor: n, color: COLOR_ESTADO[e], detalle: `${n} factura(s)` };
    }),
  }));

  // 3. Antigüedad del saldo pendiente, por moneda y tramo de días desde la emisión.
  const porMoneda = agrupar(conSaldo, (f) => f.moneda);

  // 4. Comisiones como % del monto bruto de los pagos aprobados aplicados, por moneda.
  //    (Se usa el bruto y no el cobrado neto: un reembolso no devuelve la comisión.)
  const aprobados = pagosPais.filter((p) => p.estado === "aprobado" && p.aplicacion === "Aplicado");
  const comisiones = [...agrupar(aprobados, (p) => p.moneda).entries()].map(([moneda, ps]) => {
    const bruto = ps.reduce((s, p) => s + Number(p.monto), 0);
    const com = ps.reduce((s, p) => s + Number(p.comision), 0);
    return { etiqueta: moneda, valor: bruto ? Math.round((com / bruto) * 1000) / 10 : 0 };
  });

  // 5. Facturas con mayor saldo pendiente (en % de su monto, para no mezclar monedas).
  const top: Factura[] = [...conSaldo].sort((a, b) => Number(b.saldo_pendiente) / Number(b.monto) - Number(a.saldo_pendiente) / Number(a.monto)
    || diasDesde(a.fecha_emision) - diasDesde(b.fecha_emision)).slice(0, 6);

  return (
    <>
      <h1>Reportes</h1>
      <p className="sub">Análisis de la cartera conciliada. Los montos van siempre en la moneda de cada empresa; donde se comparan empresas se usa el porcentaje.</p>

      {todas.length > 0 && <FiltroPais valor={pais} onCambiar={setPais} lista={todas} />}

      <div className="tarjeta">
        <h3>Descargar reportes{pais ? ` · solo ${nombrePais(pais)}` : ""}</h3>
        <p className="nota">Cada reporte se descarga en Excel (con filtros), PDF (listo para imprimir) o CSV, aplicando el país seleccionado arriba.</p>
        <div className="rejilla-descargas">
          {REPORTES.map((r) => <MenuDescarga key={r.reporte} reporte={r.reporte} titulo={r.titulo} pais={pais} />)}
        </div>
      </div>

      {todas.length === 0 ? <div className="bloque"><SinDatos /></div> : facturas.length === 0 ? <p className="nota">No hay facturas de {nombrePais(pais)}.</p> : (
        <>
          <div className="rejilla r-2 bloque">
            <div className="tarjeta">
              <h3>Avance de cobro por empresa</h3>
              <BarrasApiladas porcentaje filas={filasCobro}
                leyenda={[{ nombre: "Cobrado", color: "var(--serie-a)" }, { nombre: "Saldo pendiente", color: "var(--serie-b)" }]} />
            </div>
            <div className="tarjeta">
              <h3>Estado de las facturas por empresa</h3>
              <BarrasApiladas filas={filasEstados} leyenda={ESTADOS.map((e) => ({ nombre: e, color: COLOR_ESTADO[e] }))} />
            </div>
          </div>

          <div className="tarjeta bloque">
            <h3>Situación de vencimiento de las facturas con saldo</h3>
            <p className="nota">Cantidad de facturas por tipo de alerta (según el plazo de crédito y los días de gracia de Configuración).</p>
            <BarrasHorizontales unidad="factura(s)" datos={[
              ...TIPOS_ALERTA.map((t) => ({ etiqueta: t.texto, valor: conSaldo.filter((f) => f.alerta === t.tipo).length })),
              { etiqueta: "Al día", valor: conSaldo.filter((f) => !f.alerta).length },
            ]} />
          </div>

          <div className="tarjeta bloque">
            <h3>Antigüedad del saldo pendiente</h3>
            <p className="nota">Días transcurridos desde la emisión de cada factura con saldo, agrupados por tramo. Ayuda a priorizar la cobranza.</p>
            {porMoneda.size === 0 ? <p className="nota">No hay saldos pendientes.</p> : (
              <div className="rejilla r-3">
                {[...porMoneda.entries()].map(([moneda, fs]) => (
                  <div key={moneda}>
                    <h3>{moneda} · {dinero(fs.reduce((s, f) => s + Number(f.saldo_pendiente), 0), moneda)}</h3>
                    <BarrasHorizontales unidad={moneda} formato={(n) => dinero(n, moneda)} datos={TRAMOS.map((t) => ({
                      etiqueta: t,
                      valor: Math.round(fs.filter((f) => tramo(diasDesde(f.fecha_emision)) === t).reduce((s, f) => s + Number(f.saldo_pendiente), 0)),
                    }))} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rejilla r-2 bloque">
            <div className="tarjeta">
              <h3>Comisiones de la pasarela sobre lo cobrado</h3>
              <p className="nota">Comisión cobrada por la pasarela como porcentaje del monto bruto de los pagos aprobados.</p>
              {comisiones.length === 0 ? <p className="nota">Aún no hay cobros.</p> : <BarrasHorizontales unidad="% del cobrado" formato={(n) => `${n.toLocaleString("es-EC")} %`} datos={comisiones} />}
            </div>
            <div className="tarjeta">
              <h3>Facturas que requieren seguimiento</h3>
              <p className="nota">Con mayor proporción de saldo pendiente y más antigüedad.</p>
              {top.length === 0 ? <p className="nota">No hay saldos pendientes.</p> : (
                <div className="tabla-envoltura">
                  <table>
                    <thead><tr><th>Factura</th><th>Estado</th><th className="num">Saldo</th><th className="num">Días</th></tr></thead>
                    <tbody>
                      {top.map((f) => (
                        <tr key={f.factura}>
                          <td><span className="mono">{f.factura}</span><div className="nota">{f.cliente}</div></td>
                          <td><Insignia texto={f.estado} /></td>
                          <td className="num">{dinero(f.saldo_pendiente, f.moneda)}
                            <div className="mini-barra"><span style={{ width: `${(Number(f.saldo_pendiente) / Number(f.monto)) * 100}%` }} /></div></td>
                          <td className="num">{diasDesde(f.fecha_emision)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
