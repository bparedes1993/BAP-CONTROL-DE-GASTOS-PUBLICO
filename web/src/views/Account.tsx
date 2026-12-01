import { useEffect, useState } from "react";
import { engine } from "../lib/engine";
import { useEngine } from "../lib/hooks";
import { dateLabel, daysUntil, pen } from "../lib/format";
import { config } from "../lib/legacy";
import type { CheckoutMethod, Plan } from "../lib/types";
import { Field, attempt, confirmDialog } from "../components/ui";

const METHOD_NAMES: Record<string, string> = { yape: "Yape", plin: "Plin", transfer: "Transferencia", cash: "Efectivo", other: "Otro" };
const whatsapp = () => config.supportWhatsApp || "51904170143";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let installPrompt: any = null;
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
});

export function Account() {
  const s = useEngine();
  if (s.demo)
    return (
      <div className="card">
        <h3>Modo demostración</h3>
        <p className="muted">Estás explorando BAP con datos ficticios. Crea tu cuenta para guardar tus propios datos y sincronizarlos.</p>
        <a className="btn primary" href={location.pathname + "#/app"}>Crear mi cuenta gratis</a>
      </div>
    );
  if (!s.configured)
    return (
      <div className="card">
        <h3>Modo local</h3>
        <p className="muted">Tus datos se guardan solo en este navegador. Descarga respaldos con frecuencia desde Reportes.</p>
      </div>
    );
  if (!s.user)
    return (
      <div className="card center-card">
        <h3>Crea tu cuenta gratis</h3>
        <p className="muted">14 días con todas las funciones. Sin tarjeta.</p>
        <button className="btn primary" onClick={() => engine.openAuth(true)}>Empezar</button>
      </div>
    );
  return (
    <div className="stack">
      <PlanStatus />
      <Plans />
      <Profile />
    </div>
  );
}

function PlanStatus() {
  const s = useEngine();
  const a = s.access;
  if (!a)
    return (
      <section className="card">
        <h3>{s.accessLoading ? "Consultando tu acceso…" : "No pudimos verificar tu acceso"}</h3>
        {!s.accessLoading && <button className="btn ghost sm" onClick={() => engine.refreshAccess()}>Reintentar</button>}
      </section>
    );
  const plan = a.plans.find((p) => p.id === a.plan_id);
  let chip = "",
    title = "",
    text = "",
    tone = "ok";
  if (a.admin_verified) {
    chip = "Administrador";
    title = "Acceso de administrador";
    text = "Tienes permisos completos con segundo factor verificado.";
  } else if (a.status === "active") {
    const d = daysUntil(a.ends_at);
    chip = "Plan activo";
    title = plan?.name || "Plan activo";
    text = `Vigente hasta el ${dateLabel(a.ends_at)} (${d} día${d === 1 ? "" : "s"}).`;
    tone = d <= 5 ? "warn" : "ok";
  } else if (a.trial_active) {
    const d = daysUntil(a.trial_ends_at);
    chip = "Prueba gratis";
    title = `Te quedan ${d} día${d === 1 ? "" : "s"} de prueba`;
    text = `Tu prueba termina el ${dateLabel(a.trial_ends_at)}. Elige un plan cuando quieras; tus datos se conservan siempre.`;
    tone = d <= 3 ? "warn" : "ok";
  } else if (!a.enforcement) {
    chip = "Acceso piloto";
    title = "Acceso completo";
    text = "Puedes usar todas las funciones.";
  } else if (a.status === "pending" && a.requested_method) {
    chip = "Pago en revisión";
    title = "Recibimos tu solicitud";
    text = `Plan ${a.plans.find((p) => p.id === a.requested_plan)?.name || ""} por ${METHOD_NAMES[a.requested_method] || ""}${a.requested_reference ? ` · operación ${a.requested_reference}` : ""}. Activaremos tu acceso al confirmar el abono.`;
    tone = "info";
  } else if (a.status === "suspended" || a.status === "rejected") {
    chip = "Acceso pausado";
    title = "Tu acceso está pausado";
    text = "Escríbenos para revisarlo. Puedes consultar y exportar tus datos.";
    tone = "bad";
  } else {
    chip = a.status === "expired" ? "Plan vencido" : "Prueba terminada";
    title = "Elige un plan para continuar";
    text = "Tus datos siguen aquí: puedes verlos y exportarlos. Para registrar nuevos movimientos, activa un plan.";
    tone = "bad";
  }
  return (
    <section className={"card plan-status tone-" + tone}>
      <span className="chip on">{chip}</span>
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="row gap wrap">
        <button className="btn ghost sm" onClick={() => attempt(() => engine.refreshAccess())}>Actualizar estado</button>
        <a className="btn link sm" target="_blank" rel="noopener" href={`https://wa.me/${whatsapp()}?text=${encodeURIComponent(`Hola, soy ${engine.state.user?.email}. Consulta sobre mi plan de BAP Gastos.`)}`}>Escribir a soporte</a>
      </div>
    </section>
  );
}

function Plans() {
  const s = useEngine();
  const a = s.access;
  const [plan, setPlan] = useState<string>("");
  const [method, setMethod] = useState<string>("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    engine.loadCheckout();
  }, [s.user?.id]);
  const plans = (a?.plans || []).filter((p) => p.published);
  useEffect(() => {
    if (!plan && plans.length) setPlan(plans.find((p) => p.id === "annual")?.id || plans[0].id);
  }, [plans.length]);
  const methods = (s.checkout || []).filter((m) => m.enabled);
  useEffect(() => {
    if (!method && methods.length) setMethod(methods[0].method);
  }, [methods.length]);
  if (!a || a.admin_verified) return null;
  const blocked = a.status === "active" && a.ends_at && daysUntil(a.ends_at) > 5;
  const current = plans.find((p) => p.id === a.plan_id);
  if (blocked && current?.tier !== "plus" && plans.some((p) => p.tier === "plus"))
    return (
      <section className="card upgrade">
        <div>
          <span className="eyebrow">✦ BAP PLUS</span>
          <h3>¿Quieres tu asesor financiero con IA?</h3>
          <p className="muted">Cambia a Plus y conserva los días que te quedan de tu plan actual.</p>
        </div>
        <a className="btn primary" target="_blank" rel="noopener" href={`https://wa.me/${whatsapp()}?text=${encodeURIComponent(`Hola, quiero cambiar mi plan de BAP Gastos a Plus. Mi correo: ${s.user?.email}`)}`}>Cambiar a Plus</a>
      </section>
    );
  if (blocked || a.status === "suspended" || a.status === "rejected") return null;
  const chosen = plans.find((p) => p.id === plan);
  const m = methods.find((x) => x.method === method);
  const monthly = plans.find((p) => p.id === "monthly");

  const submit = async () => {
    if (!chosen || !m) return;
    setBusy(true);
    const ok = await attempt(() => engine.requestPlan(chosen.id, m, reference), "Solicitud enviada. Te avisaremos al activar tu plan.");
    if (ok) setReference("");
    setBusy(false);
  };

  return (
    <section className="card">
      <div className="card-head">
        <h3>{a.status === "active" ? "Renueva tu plan" : "Elige tu plan"}</h3>
      </div>
      <div className="plan-grid">
        {plans.map((p) => (
          <PlanCard key={p.id} p={p} monthly={monthly} plusMonthly={plans.find((x) => x.id === "plus_monthly")} selected={plan === p.id} onSelect={() => setPlan(p.id)} />
        ))}
      </div>
      {chosen && (
        <div className="checkout">
          <h4>¿Cómo quieres pagar?</h4>
          {s.checkout === null ? (
            <p className="muted">Cargando medios de pago…</p>
          ) : !methods.length ? (
            <p className="muted">
              Aún no hay medios de pago configurados.{" "}
              <a target="_blank" rel="noopener" href={`https://wa.me/${whatsapp()}?text=${encodeURIComponent(`Hola, quiero contratar el plan ${chosen.name} de BAP Gastos. Mi correo: ${s.user?.email}`)}`}>
                Escríbenos por WhatsApp
              </a>{" "}
              y te ayudamos.
            </p>
          ) : (
            <>
              <div className="seg">
                {methods.map((x) => (
                  <button key={x.method} className={method === x.method ? "on" : ""} onClick={() => setMethod(x.method)}>
                    {METHOD_NAMES[x.method]}
                  </button>
                ))}
              </div>
              {m && <PayInfo m={m} amount={chosen.price_pen} />}
              <ol className="pay-steps">
                <li>Paga <b>{chosen.price_pen != null ? pen(chosen.price_pen) : "el monto acordado"}</b> con {METHOD_NAMES[method]} usando los datos de arriba.</li>
                <li>Escribe el número de operación (opcional, ayuda a confirmar más rápido).</li>
                <li>Envía la solicitud. Activaremos tu plan al verificar el abono.</li>
              </ol>
              <div className="row gap wrap end">
                <Field label="N.º de operación">
                  <input maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Ej. 12345678" />
                </Field>
                <button className="btn primary" disabled={busy || !m} onClick={submit}>{busy ? "Enviando…" : "Ya pagué, enviar solicitud"}</button>
              </div>
              <p className="help">La solicitud no activa el plan automáticamente ni realiza cobros. No compartas claves ni códigos de tus apps de pago.</p>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function PlanCard({ p, monthly, plusMonthly, selected, onSelect }: { p: Plan; monthly?: Plan; plusMonthly?: Plan; selected: boolean; onSelect: () => void }) {
  const price = p.price_pen == null ? null : Number(p.price_pen);
  const perMonth = price != null ? price / (p.days / 30) : null;
  const base = p.tier === "plus" ? plusMonthly : monthly;
  const saving = base?.price_pen && perMonth != null && p.id !== base.id ? Math.round((1 - perMonth / Number(base.price_pen)) * 100) : 0;
  return (
    <button type="button" className={"plan-card" + (selected ? " on" : "") + (p.tier === "plus" ? " plus" : "")} onClick={onSelect} aria-pressed={selected}>
      {saving > 0 && <span className="badge">Ahorra {saving}%</span>}
      {p.tier === "plus" && <span className="plus-tag">✦ Incluye Asesor IA</span>}
      <b>{p.name}</b>
      <strong>{price != null ? pen(price) : "Consultar"}</strong>
      <small>{p.days} días{perMonth != null && p.days > 31 ? ` · ${pen(perMonth)}/mes` : ""}</small>
    </button>
  );
}

function PayInfo({ m, amount }: { m: CheckoutMethod; amount: Plan["price_pen"] }) {
  const info = [
    ["Titular", m.payee],
    ["Número", m.phone],
    ["Banco", m.bank],
    ["Cuenta en soles", m.account],
    ["CCI", m.cci],
  ].filter(([, v]) => v);
  return (
    <div className="pay-info">
      {m.qr && /^data:image\/png;base64,/.test(m.qr) && <img src={m.qr} alt={`QR de ${METHOD_NAMES[m.method]}`} />}
      <dl>
        {amount != null && (
          <div><dt>Monto</dt><dd><b>{pen(amount)}</b></dd></div>
        )}
        {info.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>
              {v}{" "}
              <button className="btn link sm" onClick={() => navigator.clipboard?.writeText(v).then(() => engine.notify("Copiado.", "ok"))}>Copiar</button>
            </dd>
          </div>
        ))}
      </dl>
      {m.instructions && <p className="muted small">{m.instructions}</p>}
    </div>
  );
}

function Profile() {
  const s = useEngine();
  const a = s.access;
  const pending = engine.pendingCount();
  const signOut = async () => {
    if (pending && !(await confirmDialog({ title: "Tienes cambios sin sincronizar", text: `Hay ${pending} cambio(s) que aún no llegan a la nube. Se conservarán en este navegador. ¿Cerrar sesión igual?`, ok: "Cerrar sesión" })))
      return;
    await engine.signOut(true);
    location.hash = "#/";
  };
  const del = async () => {
    const ok = await confirmDialog({
      title: "Eliminar mi cuenta",
      text: "Se eliminarán tu cuenta y todos tus datos en la nube de forma definitiva. Descarga antes tus respaldos desde Reportes.",
      ok: "Eliminar definitivamente",
      danger: true,
      typeToConfirm: "ELIMINAR",
    });
    if (!ok) return;
    try {
      const localError = await engine.deleteAccount();
      engine.notify(localError ? "Cuenta eliminada. Borra los datos de este sitio en tu navegador para limpiar la copia local." : "Cuenta y datos eliminados.", "ok");
      location.hash = "#/";
    } catch (e) {
      engine.notify((e as Error).message || "No se pudo eliminar la cuenta.", "error");
    }
  };
  return (
    <section className="card">
      <div className="card-head"><h3>Tu cuenta</h3></div>
      <ul className="ledger">
        <li><span>Correo</span><b>{s.user?.email}</b></li>
        <li><span>Sincronización</span><b>{s.syncing ? "Sincronizando…" : pending ? `${pending} cambio(s) por enviar` : "Al día"}</b></li>
        {!!a?.payments?.length && <li><span>Último pago</span><b>{pen(a.payments[0].amount_pen)} · {dateLabel(a.payments[0].paid_at)}</b></li>}
      </ul>
      <div className="row gap wrap">
        {installPrompt && (
          <button className="btn ghost sm" onClick={() => { installPrompt.prompt(); installPrompt = null; }}>📲 Instalar app</button>
        )}
        <a className="btn ghost sm" href="#/app/reportes">Reportes y respaldos</a>
        <button className="btn ghost sm" onClick={signOut}>Cerrar sesión</button>
        {config.accountDeletion && <button className="btn danger-ghost sm" onClick={del}>Eliminar cuenta</button>}
      </div>
      <p className="help">
        Para instalar en iPhone: botón Compartir → “Agregar a pantalla de inicio”. En Android: menú ⋮ → “Instalar app”. <a href="./privacy.html">Privacidad</a> · <a href="#/terminos">Términos</a>
      </p>
    </section>
  );
}
