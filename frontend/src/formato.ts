// Formato de montos por moneda. COP no usa decimales; USD y PEN usan 2.
const DECIMALES: Record<string, number> = { COP: 0, USD: 2, PEN: 2 };
const SIMBOLO: Record<string, string> = { USD: "US$", COP: "COL$", PEN: "S/" };

export function dinero(valor: number | string, moneda: string): string {
  const n = typeof valor === "string" ? Number(valor) : valor;
  const d = DECIMALES[moneda] ?? 2;
  const texto = new Intl.NumberFormat("es-EC", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
  return `${SIMBOLO[moneda] ?? moneda} ${texto}`;
}

export function compacto(valor: number, moneda: string): string {
  const texto = new Intl.NumberFormat("es-EC", { notation: "compact", maximumFractionDigits: 1 }).format(valor);
  return `${SIMBOLO[moneda] ?? moneda} ${texto}`;
}

export function fechaHora(iso: string): string {
  return new Date(iso).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "medium" });
}

/** Descarga un reporte. ruta: "<reporte>.<csv|xlsx|pdf>"; pais opcional (EC, CO, PE). */
export function descargar(ruta: string, pais?: string) {
  const a = document.createElement("a");
  a.href = `/api/exportar/${ruta}${pais ? `?pais=${pais}` : ""}`;
  a.download = ruta;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function fecha(iso: string): string {
  if (!iso) return "—";
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}