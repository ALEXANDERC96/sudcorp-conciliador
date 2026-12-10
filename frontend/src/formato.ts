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

export function descargar(ruta: string) {
  const a = document.createElement("a");
  a.href = `/api/exportar/${ruta}`;
  a.download = ruta;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
