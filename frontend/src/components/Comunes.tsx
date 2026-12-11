import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, type TipoCambio, type Totales } from "../api";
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
  Enviado: "e-pagada",
  Error: "e-rechazado",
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
      Cargue los archivos de facturas y pagos en <Link to="/conciliacion">Conciliación</Link> para ver la información.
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

export const PAISES = [
  { codigo: "EC", nombre: "Ecuador" },
  { codigo: "CO", nombre: "Colombia" },
  { codigo: "PE", nombre: "Perú" },
];
export const nombrePais = (codigo?: string | null) => PAISES.find((p) => p.codigo === codigo)?.nombre ?? "Sin país";

/** Filtra una lista por país ("" = todos). */
export function porPais<T extends { pais?: string | null }>(lista: T[], pais: string): T[] {
  return pais ? lista.filter((x) => x.pais === pais) : lista;
}

/**
 * Selector de país, igual en todas las tablas. Cada tabla guarda su propio
 * estado, así que filtrar una no afecta a las demás. Si recibe `lista`,
 * muestra cuántos registros tiene cada país.
 */
export function FiltroPais<T extends { pais?: string | null }>({ valor, onCambiar, lista, etiqueta = "País" }: {
  valor: string; onCambiar: (pais: string) => void; lista?: T[]; etiqueta?: string;
}) {
  const cuenta = (codigo: string) => (lista ? ` (${porPais(lista, codigo).length})` : "");
  return (
    <div className="filtro-pais" role="group" aria-label={`Filtrar por ${etiqueta.toLowerCase()}`}>
      <span className="nota">{etiqueta}:</span>
      <button type="button" className={`segmento ${valor === "" ? "activo" : ""}`} aria-pressed={valor === ""} onClick={() => onCambiar("")}>
        Todos los países{lista ? ` (${lista.length})` : ""}
      </button>
      {PAISES.map((p) => (
        <button key={p.codigo} type="button" className={`segmento ${valor === p.codigo ? "activo" : ""}`} aria-pressed={valor === p.codigo}
          onClick={() => onCambiar(p.codigo)}>
          <span className="codigo-pais">{p.codigo}</span>{p.nombre}{cuenta(p.codigo)}
        </button>
      ))}
    </div>
  );
}

export function EtiquetaPais({ codigo }: { codigo?: string | null }) {
  return <span className="codigo-pais" title={nombrePais(codigo)}>{codigo || "—"}</span>;
}

/** Totales por moneda con su propio filtro de país (vuelve a calcularlos en el servidor). */
export function TotalesPorPais({ totales }: { totales: Totales[] }) {
  const [pais, setPais] = useState("");
  const [filtrados, setFiltrados] = useState<Totales[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
    if (!pais) { setFiltrados(null); return; }
    let vigente = true;
    api.get<Totales[]>(`/totales?pais=${pais}`)
      .then((t) => { if (vigente) setFiltrados(t); })
      .catch((e: Error) => { if (vigente) setError(e.message); });
    return () => { vigente = false; };
  }, [pais, totales]);
  const lista = pais ? filtrados : totales;
  return (
    <>
      <FiltroPais valor={pais} onCambiar={setPais} />
      {error && <Mensaje tipo="error">{error}</Mensaje>}
      {lista === null ? <p className="nota">Calculando…</p>
        : lista.length === 0 ? <p className="nota">No hay facturas ni pagos de {nombrePais(pais)}.</p>
        : <TarjetasMoneda totales={lista} />}
    </>
  );
}

type Vista = "local" | "usd" | "ambas";
const CAMPOS: { clave: keyof Totales; texto: string; destacado?: boolean; siPositivo?: boolean }[] = [
  { clave: "facturado", texto: "Total facturado" },
  { clave: "cobrado", texto: "Total cobrado", destacado: true },
  { clave: "comisiones", texto: "Total comisiones" },
  { clave: "neto_recibido", texto: "Neto recibido" },
  { clave: "saldo_pendiente", texto: "Saldo pendiente por cobrar", destacado: true },
  { clave: "exceso", texto: "Cobrado en exceso", siPositivo: true },
  { clave: "no_aplicado_monto", texto: "No aplicado (sin factura u otra moneda)", siPositivo: true },
];

/**
 * Totales por moneda. Por defecto en moneda local (lo que pide el enunciado);
 * el selector permite ver el equivalente en USD con tipos de cambio
 * referenciales (editables en Configuración) y un consolidado del grupo.
 */
export function TarjetasMoneda({ totales }: { totales: Totales[] }) {
  const [vista, setVista] = useState<Vista>("local");
  const [tasas, setTasas] = useState<Record<string, number> | null>(null);
  const [errorTasas, setErrorTasas] = useState<string | null>(null);

  useEffect(() => {
    if (vista === "local" || tasas) return;
    api.get<TipoCambio[]>("/tipos-cambio")
      .then((t) => setTasas(Object.fromEntries(t.map((x) => [x.moneda, x.unidades_por_usd]))))
      .catch((e: Error) => setErrorTasas(e.message));
  }, [vista, tasas]);

  const aUsd = (valor: number, moneda: string) => (tasas?.[moneda] ? valor / tasas[moneda] : null);
  const verUsd = vista !== "local" && tasas !== null;
  const sinTasa = verUsd ? totales.filter((t) => !tasas![t.moneda]).map((t) => t.moneda) : [];

  const valor = (t: Totales, clave: keyof Totales) => {
    const local = t[clave] as number;
    const usd = verUsd ? aUsd(local, t.moneda) : null;
    if (vista === "usd" && t.moneda === "USD") return dinero(local, "USD");
    if (vista === "usd") return usd === null ? "Sin tipo de cambio" : `≈ ${dinero(usd, "USD")}`;
    return (
      <>
        {dinero(local, t.moneda)}
        {vista === "ambas" && t.moneda !== "USD" && <small className="equiv">{usd === null ? "sin tipo de cambio" : `≈ ${dinero(usd, "USD")}`}</small>}
      </>
    );
  };

  const consolidado = (clave: keyof Totales) =>
    totales.reduce((s, t) => s + (aUsd(t[clave] as number, t.moneda) ?? 0), 0);

  return (
    <>
      <div className="acciones selector-vista" role="group" aria-label="Moneda de visualización">
        <span className="nota">Ver montos en:</span>
        {([["local", "Moneda local"], ["usd", "Dólares (USD)"], ["ambas", "Ambas"]] as [Vista, string][]).map(([v, texto]) => (
          <button key={v} type="button" className={`segmento ${vista === v ? "activo" : ""}`} aria-pressed={vista === v} onClick={() => setVista(v)}>
            {texto}
          </button>
        ))}
      </div>
      {errorTasas && <Mensaje tipo="error">No se pudieron leer los tipos de cambio: {errorTasas}</Mensaje>}
      {verUsd && (
        <p className="nota">
          Equivalente referencial con 1 USD = {Object.entries(tasas!).filter(([m]) => m !== "USD").map(([m, v]) => `${new Intl.NumberFormat("es-EC").format(v)} ${m}`).join(" · ")}.
          {" "}Los tipos de cambio se editan en <Link to="/configuracion">Configuración</Link>. Los totales oficiales son los de moneda local.
          {sinTasa.length > 0 && ` Sin tipo de cambio para: ${sinTasa.join(", ")} (no se incluyen en el consolidado).`}
        </p>
      )}
      <div className="rejilla r-3">
        {totales.map((t) => (
          <div className="moneda-card" key={t.moneda}>
            <header>
              <b>{t.moneda}</b>
              <small>{t.facturas} factura(s){vista === "usd" && t.moneda !== "USD" ? " · en USD" : ""}</small>
            </header>
            <dl>
              {CAMPOS.filter((c) => !c.siPositivo || (t[c.clave] as number) > 0).map((c) => (
                <Fragment key={c.clave}>
                  <dt>{c.texto}</dt>
                  <dd className={c.destacado ? "destacado" : ""}>{valor(t, c.clave)}</dd>
                </Fragment>
              ))}
            </dl>
          </div>
        ))}
        {verUsd && totales.length > 1 && (
          <div className="moneda-card consolidado">
            <header>
              <b>Consolidado del grupo</b>
              <small>≈ USD referencial</small>
            </header>
            <dl>
              {CAMPOS.filter((c) => !c.siPositivo || consolidado(c.clave) > 0).map((c) => (
                <Fragment key={c.clave}>
                  <dt>{c.texto}</dt>
                  <dd className={c.destacado ? "destacado" : ""}>≈ {dinero(consolidado(c.clave), "USD")}</dd>
                </Fragment>
              ))}
            </dl>
          </div>
        )}
      </div>
    </>
  );
}
