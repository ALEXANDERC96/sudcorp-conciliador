import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Alertas, type Factura, type TipoAlerta } from "../api";
import { dinero, fecha } from "../formato";
import { EtiquetaPais, FiltroPais, Mensaje } from "./Comunes";
import { MenuDescarga } from "./Descargas";

export const TIPOS_ALERTA: { tipo: TipoAlerta; texto: string; icono: string; nivel: string }[] = [
  { tipo: "con_intereses", texto: "Con intereses", icono: "‼", nivel: "critico" },
  { tipo: "vencida", texto: "Vencidas", icono: "!", nivel: "alto" },
  { tipo: "vence_hoy", texto: "Vencen hoy", icono: "◷", nivel: "alto" },
  { tipo: "proxima_sin_pago", texto: "Próximas sin pagos", icono: "◔", nivel: "medio" },
  { tipo: "proxima", texto: "Próximas a vencer", icono: "◔", nivel: "medio" },
];

export function InsigniaAlerta({ f }: { f: Pick<Factura, "alerta" | "alerta_texto" | "alerta_nivel"> }) {
  return <span className={`alerta-insignia n-${f.alerta_nivel}`}>{f.alerta_texto}</span>;
}

function TarjetaAlerta({ f }: { f: Factura }) {
  const conInteres = Number(f.interes) > 0;
  return (
    <div className={`alerta n-${f.alerta_nivel}`}>
      <div className="alerta-cab">
        <span className="alerta-icono" aria-hidden="true">{TIPOS_ALERTA.find((t) => t.tipo === f.alerta)?.icono}</span>
        <b className="mono">{f.factura}</b>
        <EtiquetaPais codigo={f.pais} />
        <InsigniaAlerta f={f} />
        <span className="nota">Vence {fecha(f.fecha_vencimiento)}{f.vencimiento_origen === "plazo" ? " (por plazo)" : ""}</span>
      </div>
      <p>{f.alerta_mensaje}</p>
      <div className="alerta-montos">
        <span>{f.cliente}</span>
        <span>Saldo <b>{dinero(f.saldo_pendiente, f.moneda)}</b></span>
        {conInteres && <span>Intereses <b className="txt-error">{dinero(f.interes, f.moneda)}</b></span>}
        <span>Total a pagar <b>{dinero(f.total_a_pagar, f.moneda)}</b></span>
      </div>
    </div>
  );
}

/**
 * Alertas de vencimiento. modo "resumen" (Dashboard): conteos y las más graves,
 * con el país que recibe del dashboard. modo "completo" (Facturas): filtros por
 * país, tipo y búsqueda, y descarga del reporte.
 */
export function PanelAlertas({ modo, pais: paisExterno }: { modo: "resumen" | "completo"; pais?: string }) {
  const [paisPropio, setPaisPropio] = useState("");
  const pais = modo === "resumen" ? paisExterno ?? "" : paisPropio;
  const [datos, setDatos] = useState<Alertas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tipo, setTipo] = useState<TipoAlerta | "">("");
  const [texto, setTexto] = useState("");

  useEffect(() => {
    let vigente = true;
    api.get<Alertas>(pais ? `/alertas?pais=${pais}` : "/alertas")
      .then((d) => { if (vigente) { setDatos(d); setError(null); } })
      .catch((e: Error) => { if (vigente) setError(e.message); });
    return () => { vigente = false; };
  }, [pais]);

  if (error) return <Mensaje tipo="error">No se pudieron cargar las alertas: {error}</Mensaje>;
  if (!datos) return <p className="nota">Cargando alertas…</p>;

  const lista = datos.facturas.filter((f) => (!tipo || f.alerta === tipo) &&
    (!texto || `${f.factura} ${f.cliente}`.toLowerCase().includes(texto.toLowerCase())));
  const visibles = modo === "resumen" ? lista.slice(0, 4) : lista;
  const p = datos.parametros;

  return (
    <div className={`tarjeta bloque panel-alertas ${modo}`}>
      <div className="acciones" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Alertas de vencimiento {datos.resumen.total > 0 && <span className="contador-alerta">{datos.resumen.total}</span>}</h2>
        {modo === "resumen"
          ? <Link to="/facturas">Ver todas en Facturas →</Link>
          : <MenuDescarga reporte="vencimientos" titulo="Vencimientos e intereses" pais={pais} />}
      </div>
      <p className="nota">
        Fecha de referencia {fecha(datos.hoy)} · plazo de crédito {p.plazo_credito_dias} días (si el CSV no trae vencimiento) ·
        aviso {p.dias_aviso} días antes · {p.dias_gracia} días de gracia · interés por mora {p.tasa_interes_mensual.toLocaleString("es-EC")} % mensual.{" "}
        <Link to="/configuracion">Cambiar parámetros</Link>
      </p>
      {modo === "completo" && <FiltroPais valor={paisPropio} onCambiar={setPaisPropio} />}

      <div className="chips-alerta" role="group" aria-label="Filtrar por tipo de alerta">
        {TIPOS_ALERTA.map((t) => (
          <button key={t.tipo} type="button" className={`chip-alerta n-${t.nivel} ${tipo === t.tipo ? "activo" : ""}`}
            aria-pressed={tipo === t.tipo} onClick={() => setTipo(tipo === t.tipo ? "" : t.tipo)}>
            <b>{datos.resumen.conteos[t.tipo]}</b><span>{t.texto}</span>
          </button>
        ))}
        {Object.entries(datos.resumen.intereses_por_moneda).length > 0 && (
          <div className="chip-alerta n-critico estatico">
            <b>{Object.entries(datos.resumen.intereses_por_moneda).map(([m, v]) => dinero(v, m)).join(" + ")}</b><span>Intereses acumulados</span>
          </div>
        )}
      </div>

      {modo === "completo" && (
        <div className="filtros" style={{ marginTop: 10 }}>
          <div className="campo"><label htmlFor="al-texto">Buscar</label>
            <input id="al-texto" type="search" placeholder="Factura o cliente" value={texto} onChange={(e) => setTexto(e.target.value)} /></div>
        </div>
      )}

      {visibles.length === 0
        ? <p className="nota">{datos.resumen.total === 0 ? "No hay facturas próximas a vencer, vencidas ni con intereses." : "Ninguna alerta coincide con el filtro."}</p>
        : <div className="lista-alertas">{visibles.map((f) => <TarjetaAlerta key={f.factura} f={f} />)}</div>}
      {modo === "resumen" && lista.length > visibles.length && <p className="nota">Y {lista.length - visibles.length} alerta(s) más en Facturas.</p>}
    </div>
  );
}
