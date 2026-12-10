import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Totales } from "../api";
import { dinero } from "../formato";

const CLASE_ESTADO: Record<string, string> = {
  Pagada: "e-pagada",
  "Pago parcial": "e-parcial",
  Pendiente: "e-pendiente",
  "Pago en exceso": "e-exceso",
  Observada: "e-observada",
  Aceptado: "e-aceptado",
  Duplicado: "e-duplicado",
  Rechazado: "e-rechazado",
};

export function Insignia({ texto }: { texto: string }) {
  return <span className={`insignia ${CLASE_ESTADO[texto] ?? "e-pendiente"}`}>{texto}</span>;
}

export function Kpi({ titulo, valor, detalle, variante }: { titulo: string; valor: ReactNode; detalle?: string; variante?: "morado" | "alerta" }) {
  return (
    <div className={`kpi ${variante ?? ""}`}>
      <span>{titulo}</span>
      <b>{valor}</b>
      {detalle && <small>{detalle}</small>}
    </div>
  );
}

export function Mensaje({ tipo, children }: { tipo: "error" | "ok" | "info"; children: ReactNode }) {
  return <div className={`mensaje ${tipo}`} role={tipo === "error" ? "alert" : "status"}>{children}</div>;
}

export function SinDatos() {
  return (
    <div className="tarjeta vacio">
      <b>Todavía no hay datos conciliados</b>
      Cargue facturas.csv y pagos.csv en <Link to="/conciliacion">Conciliación</Link> para ver la información.
    </div>
  );
}

/** Carga datos de la API y expone recargar(). */
export function useDatos<T>(cargar: () => Promise<T>) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const recargar = useCallback(() => {
    setCargando(true);
    cargar()
      .then((d) => { setDatos(d); setError(null); })
      .catch((e: Error) => setError(e.message))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(recargar, [recargar]);
  return { datos, error, cargando, recargar, setDatos };
}

export function TarjetasMoneda({ totales }: { totales: Totales[] }) {
  return (
    <div className="rejilla r-3">
      {totales.map((t) => (
        <div className="moneda-card" key={t.moneda}>
          <header>
            <b>{t.moneda}</b>
            <small>{t.facturas} factura(s)</small>
          </header>
          <dl>
            <dt>Total facturado</dt><dd>{dinero(t.facturado, t.moneda)}</dd>
            <dt>Total cobrado</dt><dd className="destacado">{dinero(t.cobrado, t.moneda)}</dd>
            <dt>Total comisiones</dt><dd>{dinero(t.comisiones, t.moneda)}</dd>
            <dt>Neto recibido</dt><dd>{dinero(t.neto_recibido, t.moneda)}</dd>
            <dt>Saldo pendiente por cobrar</dt><dd className="destacado">{dinero(t.saldo_pendiente, t.moneda)}</dd>
            {t.exceso > 0 && (<><dt>Cobrado en exceso</dt><dd>{dinero(t.exceso, t.moneda)}</dd></>)}
            {t.no_aplicado_cantidad > 0 && (
              <><dt>No aplicado ({t.no_aplicado_cantidad} pago/s sin factura o en otra moneda)</dt>
                <dd>{dinero(t.no_aplicado_monto, t.moneda)}</dd></>
            )}
          </dl>
        </div>
      ))}
    </div>
  );
}
