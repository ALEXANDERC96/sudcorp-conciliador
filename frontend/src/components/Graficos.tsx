import { useState, type MouseEvent } from "react";
import type { Totales } from "../api";
import { dinero } from "../formato";

// Gráficos hechos con HTML/CSS (sin librerías) para que el texto mantenga su
// tamaño en cualquier pantalla. Colores validados para daltonismo y contraste.

interface Tip { x: number; y: number; texto: string }

function useTooltip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const mostrar = (texto: string) => (e: MouseEvent) => setTip({ x: e.clientX + 12, y: e.clientY + 12, texto });
  const ocultar = () => setTip(null);
  const nodo = tip ? <div className="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.texto}</div> : null;
  return { mostrar, ocultar, nodo };
}

/** Barras horizontales de una sola serie, con el valor rotulado al final. */
export function BarrasHorizontales({ datos, unidad }: { datos: { etiqueta: string; valor: number }[]; unidad: string }) {
  const { mostrar, ocultar, nodo } = useTooltip();
  const max = Math.max(1, ...datos.map((d) => d.valor));
  return (
    <div className="barras" role="img" aria-label={`Gráfico de barras: ${datos.map((d) => `${d.etiqueta} ${d.valor}`).join(", ")}`}>
      {datos.map((d) => (
        <div className="barra-fila" key={d.etiqueta} onMouseMove={mostrar(`${d.etiqueta}: ${d.valor} ${unidad}`)} onMouseLeave={ocultar}>
          <span className="barra-etiqueta">{d.etiqueta}</span>
          <span className="barra-pista">
            <span className="barra-relleno b" style={{ width: `${(d.valor / max) * 100}%`, minWidth: d.valor > 0 ? 4 : 0 }} />
            <b>{d.valor}</b>
          </span>
        </div>
      ))}
      {nodo}
    </div>
  );
}

/** Una barra 100 % por moneda: cobrado aplicado frente a saldo pendiente. */
export function CobradoVsPendiente({ totales }: { totales: Totales[] }) {
  const { mostrar, ocultar, nodo } = useTooltip();
  return (
    <div>
      <div className="leyenda">
        <span><i style={{ background: "var(--serie-a)" }} />Cobrado</span>
        <span><i style={{ background: "var(--serie-b)" }} />Saldo pendiente</span>
      </div>
      {totales.map((t) => {
        const cobrado = Math.max(0, Math.min(t.cobrado, t.facturado));
        const base = cobrado + t.saldo_pendiente || 1;
        const pc = cobrado / base;
        return (
          <div className="apilada" key={t.moneda}>
            <div className="apilada-cab"><b>{t.moneda}</b><span>{Math.round(pc * 100)} % cobrado</span></div>
            <div className="apilada-barra">
              {pc > 0 && <span className="barra-relleno a" style={{ flexGrow: pc }}
                onMouseMove={mostrar(`${t.moneda} cobrado: ${dinero(cobrado, t.moneda)} (${Math.round(pc * 100)} %)`)} onMouseLeave={ocultar} />}
              {pc < 1 && <span className="barra-relleno b" style={{ flexGrow: 1 - pc }}
                onMouseMove={mostrar(`${t.moneda} pendiente: ${dinero(t.saldo_pendiente, t.moneda)} (${Math.round((1 - pc) * 100)} %)`)} onMouseLeave={ocultar} />}
            </div>
            <div className="nota">Cobrado {dinero(t.cobrado, t.moneda)} · pendiente {dinero(t.saldo_pendiente, t.moneda)}</div>
          </div>
        );
      })}
      {nodo}
    </div>
  );
}
