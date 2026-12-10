import { useEffect, useState, type ReactElement } from "react";
import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import Dashboard from "./pages/Dashboard";
import Conciliacion from "./pages/Conciliacion";
import Facturas from "./pages/Facturas";
import Pagos from "./pages/Pagos";
import Avisos from "./pages/Avisos";
import Reportes from "./pages/Reportes";
import Configuracion from "./pages/Configuracion";

const p = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const ICONOS: Record<string, ReactElement> = {
  dashboard: <svg viewBox="0 0 24 24" {...p}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>,
  conciliacion: <svg viewBox="0 0 24 24" {...p}><path d="M4 7h13l-3-3M20 17H7l3 3" /></svg>,
  facturas: <svg viewBox="0 0 24 24" {...p}><path d="M6 3h9l4 4v14H6z" /><path d="M9 12h7M9 16h7M9 8h3" /></svg>,
  pagos: <svg viewBox="0 0 24 24" {...p}><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M3 10h18M7 15h3" /></svg>,
  avisos: <svg viewBox="0 0 24 24" {...p}><path d="M4 12l5 5L20 6" /><path d="M14 3h7v7" /></svg>,
  reportes: <svg viewBox="0 0 24 24" {...p}><path d="M5 20V10M12 20V4M19 20v-7" /></svg>,
  configuracion: <svg viewBox="0 0 24 24" {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>,
};

const MENU = [
  { ruta: "/", texto: "Dashboard", icono: "dashboard" },
  { ruta: "/conciliacion", texto: "Conciliación", icono: "conciliacion" },
  { ruta: "/facturas", texto: "Facturas", icono: "facturas" },
  { ruta: "/pagos", texto: "Pagos", icono: "pagos" },
  { ruta: "/avisos", texto: "Avisos de pago", icono: "avisos" },
  { ruta: "/reportes", texto: "Reportes", icono: "reportes" },
  { ruta: "/configuracion", texto: "Configuración", icono: "configuracion" },
];

export default function App() {
  const [abierto, setAbierto] = useState(false);
  const ubicacion = useLocation();
  useEffect(() => setAbierto(false), [ubicacion.pathname]);

  return (
    <div className="app">
      <aside className={`lateral ${abierto ? "abierto" : ""}`} aria-label="Menú principal">
        <div className="marca">
          <div className="marca-logo">S</div>
          <div><b>Sudcorp</b><small>Conciliador de cobros</small></div>
        </div>
        <nav className="menu">
          {MENU.map((m) => (
            <NavLink key={m.ruta} to={m.ruta} end={m.ruta === "/"} className={({ isActive }) => (isActive ? "activo" : "")}>
              {ICONOS[m.icono]}{m.texto}
            </NavLink>
          ))}
        </nav>
        <div className="lateral-pie">Ecuador · Colombia · Perú<br />Datos ficticios de prueba</div>
      </aside>
      {abierto && <div className="velo" onClick={() => setAbierto(false)} />}
      <div className="principal">
        <div className="barra-movil">
          <button aria-label="Abrir menú" onClick={() => setAbierto(true)}>
            <svg width="24" height="24" viewBox="0 0 24 24" {...p}><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <b>Sudcorp · Conciliador</b>
        </div>
        <main className="contenido">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/conciliacion" element={<Conciliacion />} />
            <Route path="/facturas" element={<Facturas />} />
            <Route path="/pagos" element={<Pagos />} />
            <Route path="/avisos" element={<Avisos />} />
            <Route path="/reportes" element={<Reportes />} />
            <Route path="/configuracion" element={<Configuracion />} />
            <Route path="*" element={<div className="tarjeta vacio"><b>Página no encontrada</b>Use el menú lateral.</div>} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
