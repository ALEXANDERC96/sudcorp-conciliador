// Cliente HTTP del backend. Todas las rutas viven bajo /api.

export type EstadoFactura = "Pagada" | "Pago parcial" | "Pendiente" | "Pago en exceso" | "Observada";

export interface Factura {
  factura: string;
  factura_original: string;
  empresa: string;
  pais: string;
  cliente: string;
  moneda: string;
  monto: string;
  fecha_emision: string;
  estado: EstadoFactura;
  motivo: string;
  notas: string;
  total_cobrado: string;
  total_comisiones: string;
  saldo_pendiente: string;
  exceso: string;
  transacciones_aplicadas: string[];
  transacciones_no_aplicadas: string[];
  fecha_vencimiento: string;
  vencimiento_origen: "csv" | "plazo";
  dias_para_vencer: number;
  dias_vencida: number;
  interes: string;
  total_a_pagar: string;
  alerta: TipoAlerta | null;
  alerta_texto: string;
  alerta_nivel: "critico" | "alto" | "medio" | "ok";
  alerta_mensaje: string;
}

export type TipoAlerta = "con_intereses" | "vencida" | "vence_hoy" | "proxima_sin_pago" | "proxima";

export interface ResumenAlertas {
  conteos: Record<TipoAlerta, number>;
  total: number;
  intereses_por_moneda: Record<string, string>;
}

export interface Alertas {
  parametros: Record<string, number>;
  hoy: string;
  resumen: ResumenAlertas;
  facturas: Factura[];
}

export interface Parametro { clave: string; descripcion: string; valor: number; minimo: number; maximo: number; entero: boolean }

export interface Responsable {
  clave: string; empresa: string; pais: string; nombre: string; cargo: string;
  correo: string; telefono: string; teams: string; guardado: boolean;
}

export type TipoRecordatorio = "cobro" | "pago";

export interface ItemRecordatorio {
  tipo_item: "factura" | "devolucion" | "por_identificar";
  referencia: string; descripcion: string; cliente: string; moneda: string;
  monto: string; interes: string; total: string; fecha_vencimiento: string;
  dias_para_vencer: number | null; alerta: TipoAlerta | null; alerta_texto: string; estado: string;
}

export interface DestinatarioRecordatorio {
  clave: string; tipo: TipoRecordatorio; destinatario: string; cargo: string; empresa: string; pais: string;
  contactos: { correo: string; whatsapp: string; teams: string };
  items: ItemRecordatorio[]; proximo_vencimiento: string; totales: Record<string, string>; alertas: TipoAlerta[];
}

export interface Pago {
  id: number;
  transaccion: string;
  fecha: string;
  referencia: string;
  referencia_original: string;
  moneda: string;
  monto: string;
  estado: "aprobado" | "rechazado" | "reembolso";
  comision: string;
  origen: "csv" | "aviso";
  linea_csv: number | null;
  aviso_id: number | null;
  aplicacion?: string;
  pais: string;
}

export interface Totales {
  moneda: string;
  facturas: number;
  facturado: number;
  cobrado: number;
  comisiones: number;
  neto_recibido: number;
  saldo_pendiente: number;
  exceso: number;
  no_aplicado_monto: number;
  no_aplicado_comisiones: number;
  no_aplicado_cantidad: number;
  por_estado: Record<string, number>;
}

export interface Incidencia {
  id: number;
  archivo: string;
  linea: number | null;
  severidad: "error" | "advertencia" | "info";
  codigo: string;
  mensaje: string;
  contenido: string;
  pais: string;
}

export interface Lote {
  id: number;
  creado_en: string;
  origen: string;
  archivo_facturas: string;
  archivo_pagos: string;
  facturas_leidas: number;
  facturas_validas: number;
  pagos_leidos: number;
  pagos_validos: number;
}

export interface Conciliacion {
  lote: Lote | null;
  facturas: Factura[];
  totales: Totales[];
  no_asociados: Pago[];
  incidencias: Incidencia[];
}

export interface LineaAsiento {
  cuenta: string;
  nombre_cuenta: string;
  debe: string;
  haber: string;
  glosa: string;
}

export interface RespuestaAviso {
  resultado: "Aceptado" | "Duplicado" | "Rechazado";
  motivo: string;
  aviso_id?: number;
  transaccion?: string;
  factura?: {
    numero: string;
    cliente?: string;
    estado_anterior?: string | null;
    estado_nuevo?: string;
    estado_actual?: string | null;
    total_cobrado?: string;
    saldo_pendiente?: string;
    moneda?: string;
  } | null;
  asiento?: LineaAsiento[];
}

export interface Aviso {
  id: number;
  recibido_en: string;
  cuerpo: string;
  firma_recibida: string;
  firma_valida: number;
  transaccion: string | null;
  referencia: string | null;
  resultado: RespuestaAviso["resultado"];
  motivo: string;
  estado_factura_anterior: string | null;
  estado_factura_nuevo: string | null;
  respuesta: RespuestaAviso;
  pais: string;
}

export interface CanalRecordatorio {
  clave: "teams" | "correo" | "whatsapp";
  nombre: string;
  tipo_contacto: string;
  ejemplo: string;
  integrado: boolean;
}

export interface Recordatorio {
  id: number;
  creado_en: string;
  tipo: TipoRecordatorio;
  canal: CanalRecordatorio["clave"];
  canal_nombre: string;
  cliente: string;
  contacto: string;
  pais: string;
  facturas: string[];
  asunto: string;
  mensaje: string;
  estado: "pendiente" | "enviado" | "error";
  detalle: string;
  intentos: number;
  actualizado_en: string;
}

export interface Dashboard {
  lote: Lote | null;
  pais: string | null;
  total_facturas: number;
  por_estado: Record<string, number>;
  por_empresa: { empresa: string; moneda: string; facturas: number; con_saldo: number }[];
  totales: Totales[];
  avisos: Record<string, number>;
  pagos_no_asociados: number;
  incidencias: Record<string, number>;
  alertas: ResumenAlertas;
}

export interface Configuracion {
  version: string;
  base_de_datos: string;
  tamano_bd_bytes: number;
  clave_hmac_configurada: boolean;
  variable_clave: string;
  monedas: string[];
  conteos: Record<string, number>;
  cuentas: { clave: string; codigo: string; nombre: string }[];
}

export interface TipoCambio {
  moneda: string;
  unidades_por_usd: number;
  actualizado_en: string;
}

async function procesar<T>(r: Response): Promise<T> {
  const texto = await r.text();
  const datos = texto ? JSON.parse(texto) : null;
  if (!r.ok) {
    const detalle = datos?.detail ?? datos?.motivo ?? `Error ${r.status}`;
    throw new Error(typeof detalle === "string" ? detalle : JSON.stringify(detalle));
  }
  return datos as T;
}

export const api = {
  get: <T,>(ruta: string) => fetch(`/api${ruta}`).then((r) => procesar<T>(r)),
  post: <T,>(ruta: string, cuerpo?: unknown) =>
    fetch(`/api${ruta}`, {
      method: "POST",
      headers: cuerpo ? { "Content-Type": "application/json" } : undefined,
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    }).then((r) => procesar<T>(r)),
  put: <T,>(ruta: string, cuerpo: unknown) =>
    fetch(`/api${ruta}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
    }).then((r) => procesar<T>(r)),
  guardarTiposCambio: (tasas: Record<string, string>) =>
    fetch("/api/tipos-cambio", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tasas }),
    }).then((r) => procesar<TipoCambio[]>(r)),
  subirCsv: (facturas: File, pagos: File) => {
    const form = new FormData();
    form.append("facturas", facturas);
    form.append("pagos", pagos);
    return fetch("/api/conciliacion", { method: "POST", body: form }).then((r) => procesar<Conciliacion>(r));
  },
  // Envía el aviso EXACTAMENTE como texto: la firma depende de cada byte.
  enviarAviso: async (cuerpo: string, firma: string) => {
    const r = await fetch("/api/avisos", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Firma": firma },
      body: cuerpo,
    });
    const datos = (await r.json()) as RespuestaAviso;
    return { status: r.status, datos };
  },
};
