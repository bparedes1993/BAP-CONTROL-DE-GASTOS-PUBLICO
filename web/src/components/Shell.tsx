import type { ReactNode } from "react";
import { engine } from "../lib/engine";
import { useEngine } from "../lib/hooks";
import { daysUntil, monthLabel, shiftMonth, thisMonth } from "../lib/format";
import { Logo } from "./Logo";
import { plusEnabled } from "../lib/pricing";

const NAV = [
  { path: "/app", label: "Inicio", icon: "◉" },
  { path: "/app/movimientos", label: "Movimientos", icon: "☰" },
  { path: "/app/finanzas", label: "Finanzas", icon: "◆" },
  { path: "/app/asesor", label: plusEnabled() ? "Asesor IA" : "Mi salud", icon: "✦" },
  { path: "/app/reportes", label: "Reportes", icon: "▤" },
  { path: "/app/cuenta", label: "Mi cuenta", icon: "●" },
];

export function Shell({ route, title, onAdd, children }: { route: string; title: string; onAdd: () => void; children: ReactNode }) {
  const s = useEngine();
  const nav = [...NAV, ...(s.access?.is_admin ? [{ path: "/app/admin", label: "Admin", icon: "⚙" }] : [])];
  const active = (p: string) => (p === "/app" ? route === "/app" || route === "/app/" : route.startsWith(p));
  const pending = engine.pendingCount();
  const status = !s.configured
    ? s.demo
      ? "Demostración"
      : "Solo en este dispositivo"
    : !s.user
      ? "Sin sesión"
      : !s.online
        ? "Sin conexión · se guardará"
        : s.syncing
          ? "Sincronizando…"
          : pending
            ? `${pending} cambio(s) por enviar`
            : "Sincronizado";
  return (
    <div className="shell">
      <aside className="side">
        <a className="side-brand" href="#/">
          <Logo /> <span>BAP <b>Gastos</b></span>
        </a>
        <nav>
          {nav.map((n) => (
            <a key={n.path} href={"#" + n.path} className={active(n.path) ? "on" : ""}>
              <i>{n.icon}</i>
              {n.label}
            </a>
          ))}
        </nav>
        <button className="btn primary block side-add" onClick={onAdd}>＋ Nuevo gasto</button>
        <div className="side-foot">
          <span className={"dot " + (s.online && !pending ? "ok" : "warn")} />
          <div>
            <b>{status}</b>
            <small>{s.user?.email || (s.configured ? "Inicia sesión para sincronizar" : "")}</small>
          </div>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="topbar-title">
            <a className="mobile-brand" href="#/"><Logo size={30} /></a>
            <h1>{title}</h1>
          </div>
          <div className="topbar-tools">
            <div className="month-nav" role="group" aria-label="Período">
              <button className="icon-btn" aria-label="Mes anterior" onClick={() => engine.setPeriod(shiftMonth(s.period, -1))}>‹</button>
              <label>
                <span>{monthLabel(s.period)}</span>
                <input type="month" value={s.period} onChange={(e) => e.target.value && engine.setPeriod(e.target.value)} aria-label="Elegir mes" />
              </label>
              <button className="icon-btn" aria-label="Mes siguiente" disabled={s.period >= thisMonth()} onClick={() => engine.setPeriod(shiftMonth(s.period, 1))}>›</button>
            </div>
            <div className="seg" role="group" aria-label="Moneda">
              <button className={s.currency === "PEN" ? "on" : ""} onClick={() => engine.setCurrency("PEN")}>S/</button>
              <button className={s.currency === "USD" ? "on" : ""} onClick={() => engine.setCurrency("USD")}>US$</button>
            </div>
            {s.configured && !s.user && (
              <button className="btn primary sm" onClick={() => engine.openAuth(true)}>Ingresar</button>
            )}
            <a className="icon-btn mobile-only" href="#/app/cuenta" aria-label="Mi cuenta">
              {s.access?.is_admin ? "⚙" : "👤"}
            </a>
          </div>
        </header>
        <AccessBanner />
        <main className="content">{children}</main>
      </div>
      <nav className="bottom-nav">
        {nav.slice(0, 2).map((n) => (
          <a key={n.path} href={"#" + n.path} className={active(n.path) ? "on" : ""}>
            <i>{n.icon}</i>
            <span>{n.label}</span>
          </a>
        ))}
        <button className="fab" aria-label="Nuevo gasto" onClick={onAdd}>＋</button>
        {nav.slice(2, 4).map((n) => (
          <a key={n.path} href={"#" + n.path} className={active(n.path) ? "on" : ""}>
            <i>{n.icon}</i>
            <span>{n.label}</span>
          </a>
        ))}
      </nav>
    </div>
  );
}

function AccessBanner() {
  const s = useEngine();
  if (s.demo)
    return (
      <div className="banner info">
        <span>👀 Estás viendo una <b>demo con datos ficticios</b>. Nada se guarda en la nube.</span>
        <a className="btn primary sm" href={location.pathname + "#/app"}>Crear mi cuenta gratis</a>
      </div>
    );
  if (!s.configured || !s.ready) return null;
  if (!s.user)
    return (
      <div className="banner info">
        <span>🎁 Crea tu cuenta y usa BAP <b>gratis por 14 días</b>. Sin tarjeta.</span>
        <button className="btn primary sm" onClick={() => engine.openAuth(true)}>Empezar gratis</button>
      </div>
    );
  const a = s.access;
  if (!a) {
    if (s.accessError)
      return (
        <div className="banner warn">
          <span>No pudimos verificar tu acceso. Tus datos locales están a salvo.</span>
          <button className="btn ghost sm" onClick={() => engine.refreshAccess()}>Reintentar</button>
        </div>
      );
    return null;
  }
  if (a.admin_verified || (a.is_admin && !a.enforcement)) return null;
  const toPlans = () => (location.hash = "#/app/cuenta");
  if (a.status === "active" && a.ends_at) {
    const d = daysUntil(a.ends_at);
    if (d > 5) return null;
    return (
      <div className="banner warn">
        <span>⏳ Tu plan vence en <b>{d} día{d === 1 ? "" : "s"}</b>. Renueva para no perder el registro de movimientos.</span>
        <button className="btn primary sm" onClick={toPlans}>Renovar</button>
      </div>
    );
  }
  if (a.trial_active && a.trial_ends_at) {
    const d = daysUntil(a.trial_ends_at);
    return (
      <div className={"banner " + (d <= 3 ? "warn" : "ok")}>
        <span>🎁 Prueba gratis: te quedan <b>{d} día{d === 1 ? "" : "s"}</b>.</span>
        <button className="btn ghost sm" onClick={toPlans}>Ver planes</button>
      </div>
    );
  }
  if (!a.can_write) {
    const sentRequest = a.status === "pending" && a.requested_plan && a.requested_method;
    return (
      <div className="banner bad">
        <span>
          {sentRequest
            ? "📨 Recibimos tu solicitud de plan. Activaremos tu acceso al confirmar el pago."
            : "🔒 Tu prueba o plan terminó. Tus datos siguen aquí: puedes verlos y exportarlos."}
        </span>
        <button className="btn primary sm" onClick={toPlans}>{sentRequest ? "Ver estado" : "Elegir plan"}</button>
      </div>
    );
  }
  return null;
}
