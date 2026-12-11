import { descargar } from "../formato";
import { nombrePais } from "./Comunes";

const FORMATOS = [
  { ext: "xlsx", texto: "Excel", titulo: "Libro de Excel (.xlsx) con filtros" },
  { ext: "pdf", texto: "PDF", titulo: "Documento PDF listo para imprimir" },
  { ext: "csv", texto: "CSV", titulo: "Texto separado por comas (UTF-8)" },
];

/**
 * Botones de descarga de un reporte en Excel, PDF y CSV. Si se pasa `pais`,
 * el archivo trae solo los registros de ese país (el mismo filtro de la tabla).
 */
export function MenuDescarga({ reporte, titulo, pais }: { reporte: string; titulo: string; pais?: string }) {
  return (
    <div className="descarga" role="group" aria-label={`Descargar ${titulo}`}>
      <span className="descarga-titulo">⬇ {titulo}{pais ? ` · ${nombrePais(pais)}` : ""}</span>
      {FORMATOS.map((f) => (
        <button key={f.ext} type="button" className={`formato formato-${f.ext}`} title={`${f.titulo}${pais ? ` — solo ${nombrePais(pais)}` : ""}`}
          onClick={() => descargar(`${reporte}.${f.ext}`, pais || undefined)}>
          {f.texto}
        </button>
      ))}
    </div>
  );
}
