import { useEffect, useState } from "react";
import { engine } from "../lib/engine";
import { useEngine } from "../lib/hooks";
import { dateLabel, pen } from "../lib/format";
import type { CheckoutMethod, Plan } from "../lib/types";
import { Field, Modal, attempt, confirmDialog } from "../components/ui";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Customer = any;
const STATUS: Record<string, string> = { pending: "Pendiente", active: "Activo", expired: "Vencido", suspended: "Suspendido", rejected: "No aprobado" };
const METHODS: Record<string, string> = { yape: "Yape", plin: "Plin", transfer: "Transferencia", cash: "Efectivo", other: "Otro" };

export function Admin() {
  const s = useEngine();
  const a = s.access;
  if (!a?.is_admin) return <div className="card"><p>No tienes permisos de administración.</p></div>;
  if (!a.admin_verified) return <Mfa />;
  return <AdminPanel />;
}

function Mfa() {
  const [factor, setFactor] = useState<string | null>(null);
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const start = () =>
    attempt(async () => {
      const cloud = engine.cloud!;
      const { data: existing, error } = await cloud.auth.mfa.listFactors();
      if (error) throw error;
      const verified = existing.totp.find((f) => f.status === "verified");
      if (verified) {
        setFactor(verified.id);
        setQr("");
        setSecret("");
        return;
      }
      const { data, error: e2 } = await cloud.auth.mfa.enroll({ factorType: "totp", friendlyName: "BAP administración " + Date.now() });
      if (e2) throw e2;
      setFactor(data.id);
      const q = data.totp.qr_code;
      setQr(q.startsWith("data:image/") ? q : "data:image/svg+xml;charset=utf-8," + encodeURIComponent(q));
      setSecret(data.totp.secret);
    });
  const verify = () =>
    attempt(async () => {
      const { error } = await engine.cloud!.auth.mfa.challengeAndVerify({ factorId: factor!, code: code.trim() });
      if (error) throw Error("Código incorrecto o vencido.");
      setCode("");
      await engine.refreshAccess();
    }, "Segundo factor verificado.");
  return (
    <section className="card center-card">
      <span className="eyebrow">ADMINISTRACIÓN</span>
      <h2>Verifica tu segundo factor</h2>
      <p className="muted">Las decisiones comerciales requieren un código de tu app autenticadora (Google Authenticator, Authy, 1Password…).</p>
      {!factor ? (
        <button className="btn primary" onClick={start}>Configurar / verificar segundo factor</button>
      ) : (
        <form className="form" onSubmit={(e) => { e.preventDefault(); verify(); }}>
          {qr && <img className="mfa-qr" src={qr} alt="Código QR del segundo factor" />}
          {secret && <p className="small muted">Clave manual: <code>{secret}</code></p>}
          <Field label="Código de 6 dígitos" wide>
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
          </Field>
          <button className="btn primary block">Verificar</button>
        </form>
      )}
    </section>
  );
}

function AdminPanel() {
  const [data, setData] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Customer | null>(null);
  const [tab, setTab] = useState<"clients" | "plans" | "payments">("clients");
  const load = (o = offset, q = search) =>
    attempt(async () => {
      setData(await engine.rpc("bap_admin_list", { p_offset: o, p_search: q }));
      setOffset(o);
    });
  useEffect(() => {
    load(0, "");
  }, []);
  const sum = data?.summary || {};
  return (
    <div className="stack">
      <section className="kpis">
        <div className="kpi kpi-blue"><span>Cuentas</span><strong>{sum.total ?? "—"}</strong><small>Registradas y verificadas</small></div>
        <div className="kpi kpi-green"><span>Activas</span><strong>{sum.active ?? "—"}</strong><small>Con plan pagado vigente</small></div>
        <div className="kpi kpi-amber"><span>Pendientes</span><strong>{sum.pending ?? "—"}</strong><small>En prueba o por aprobar</small></div>
        <div className="kpi kpi-violet"><span>Ingresos registrados</span><strong>{sum.payments_pen != null ? pen(sum.payments_pen) : "—"}</strong><small>Total histórico</small></div>
      </section>
      <div className="tabs">
        {([["clients", "Clientes"], ["plans", "Planes y prueba"], ["payments", "Medios de cobro"]] as const).map(([k, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === "clients" && (
        <section className="card">
          <form className="row gap" onSubmit={(e) => { e.preventDefault(); load(0, search); }}>
            <div className="search grow"><span>🔍</span><input type="search" placeholder="Buscar por correo" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <button className="btn ghost sm">Buscar</button>
          </form>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Cliente</th><th>Estado</th><th>Plan / solicitud</th><th>Vence</th><th>Última entrada</th><th /></tr></thead>
              <tbody>
                {(data?.customers || []).map((c: Customer) => {
                  const trial = c.status === "pending" && c.trial_ends_at && Date.parse(c.trial_ends_at) > Date.now();
                  return (
                    <tr key={c.user_id}>
                      <td><b>{c.email}</b></td>
                      <td><span className={"status s-" + c.effective_status}>{trial ? "En prueba" : STATUS[c.effective_status] || c.status}</span></td>
                      <td>
                        {c.plan_id || c.requested_plan || "—"}
                        {c.requested_method && <small className="block muted">{METHODS[c.requested_method]} {c.requested_reference && `· op. ${c.requested_reference}`} {c.requested_price_pen != null && `· ${pen(c.requested_price_pen)}`}</small>}
                      </td>
                      <td>{trial ? `Prueba: ${dateLabel(c.trial_ends_at)}` : dateLabel(c.ends_at)}</td>
                      <td>{c.last_seen_at ? dateLabel(c.last_seen_at) : "—"}</td>
                      <td><button className="btn ghost sm" onClick={() => setSelected(c)}>Gestionar</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {data && !data.customers?.length && <p className="muted center">Sin clientes que coincidan.</p>}
          </div>
          <div className="row gap end">
            <button className="btn ghost sm" disabled={offset === 0} onClick={() => load(Math.max(0, offset - 50))}>Anterior</button>
            <button className="btn ghost sm" disabled={(data?.customers?.length || 0) < 50} onClick={() => load(offset + 50)}>Siguiente</button>
          </div>
          <h4>Auditoría reciente</h4>
          <ul className="mini-list">
            {(data?.audit || []).slice(0, 10).map((x: any, i: number) => (
              <li key={i}><span>{dateLabel(x.created_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {x.action}</span><small className="muted">{JSON.stringify(x.detail).slice(0, 80)}</small></li>
            ))}
          </ul>
        </section>
      )}
      {tab === "plans" && <PlansAdmin plans={data?.plans || []} enforcement={!!data?.enforcement} reload={() => load()} />}
      {tab === "payments" && <MethodsAdmin />}
      <Decide customer={selected} plans={data?.plans || []} onClose={() => setSelected(null)} onDone={() => { setSelected(null); load(); }} />
    </div>
  );
}

function Decide({ customer, plans, onClose, onDone }: { customer: Customer | null; plans: Plan[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ status: "active", plan: "monthly", days: "30", amount: "0", method: "yape", reference: "" });
  const [op, setOp] = useState("");
  useEffect(() => {
    if (!customer) return;
    const plan = plans.find((p) => p.id === (customer.requested_plan || customer.plan_id)) || plans[0];
    setF({
      status: "active",
      plan: plan?.id || "monthly",
      days: String(plan?.days || 30),
      amount: String(customer.requested_price_pen ?? plan?.price_pen ?? 0),
      method: customer.requested_method || "yape",
      reference: customer.requested_reference || "",
    });
    setOp(crypto.randomUUID());
  }, [customer]);
  if (!customer) return <Modal open={false} onClose={onClose} title="">{null}</Modal>;
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const submit = async () => {
    const amount = Number(f.amount) || 0;
    const ok = await confirmDialog({
      title: "Confirmar decisión",
      text: f.status === "active" ? `Activar ${f.days} días para ${customer.email}${amount > 0 ? ` registrando un pago de ${pen(amount)} (${METHODS[f.method]} · ${f.reference})` : " sin pago"}.` : `Cambiar estado de ${customer.email} a ${STATUS[f.status]}.`,
    });
    if (!ok) return;
    const done = await attempt(
      () => engine.rpc("bap_admin_decide", { p_operation: op, p_user: customer.user_id, p_status: f.status, p_plan: f.plan, p_days: Number(f.days), p_amount: f.status === "active" ? amount : 0, p_method: f.method, p_reference: f.reference.trim() }),
      "Decisión registrada.",
    );
    if (done) onDone();
  };
  const mail = `mailto:${encodeURIComponent(customer.email)}?subject=${encodeURIComponent("BAP Gastos · Tu acceso")}&body=${encodeURIComponent(`Hola,\n\nTu acceso a BAP Gastos fue actualizado. Ingresa a ${location.origin + location.pathname} para ver tu plan y vigencia.\n\n¡Gracias por confiar en BAP!`)}`;
  return (
    <Modal open onClose={onClose} title={customer.email} eyebrow="GESTIONAR ACCESO">
      <div className="form">
        <div className="grid2">
          <Field label="Decisión">
            <select value={f.status} onChange={(e) => set({ status: e.target.value })}>
              <option value="active">Aprobar / renovar</option>
              <option value="suspended">Suspender</option>
              <option value="rejected">No aprobar</option>
            </select>
          </Field>
          {f.status === "active" && (
            <>
              <Field label="Plan">
                <select value={f.plan} onChange={(e) => { const p = plans.find((x) => x.id === e.target.value); set({ plan: e.target.value, days: String(p?.days || f.days), amount: String(p?.price_pen ?? f.amount) }); }}>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Días a agregar"><input type="number" min="1" max="730" value={f.days} onChange={(e) => set({ days: e.target.value })} /></Field>
              <Field label="Importe recibido (S/)" hint="0 para acceso gratuito"><input type="number" min="0" step="0.01" value={f.amount} onChange={(e) => set({ amount: e.target.value })} /></Field>
              {Number(f.amount) > 0 && (
                <>
                  <Field label="Medio">
                    <select value={f.method} onChange={(e) => set({ method: e.target.value })}>
                      {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </Field>
                  <Field label="N.º de operación (único)"><input required maxLength={100} value={f.reference} onChange={(e) => set({ reference: e.target.value })} /></Field>
                </>
              )}
            </>
          )}
        </div>
        <p className="help">Registra un pago solo después de verificarlo en tu cuenta. Reintentar no duplica la operación.</p>
        <div className="modal-actions">
          <a className="btn link" href={mail}>Preparar correo</a>
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" onClick={submit}>Guardar decisión</button>
        </div>
      </div>
    </Modal>
  );
}

function PlansAdmin({ plans, enforcement, reload }: { plans: Plan[]; enforcement: boolean; reload: () => void }) {
  const [edits, setEdits] = useState<Record<string, Plan>>({});
  const [trialDays, setTrialDays] = useState(String(engine.state.access?.trial_days ?? 14));
  useEffect(() => setEdits(Object.fromEntries(plans.map((p) => [p.id, { ...p }]))), [plans]);
  return (
    <section className="card">
      <h3>Planes y precios</h3>
      <p className="muted small">Si cambias precios aquí, actualiza también la página de venta (web/src/lib/pricing.ts).</p>
      <div className="stack">
        {Object.values(edits).map((p) => (
          <div key={p.id} className="row gap wrap end plan-edit">
            <Field label="Nombre"><input value={p.name} onChange={(e) => setEdits((x) => ({ ...x, [p.id]: { ...p, name: e.target.value } }))} /></Field>
            <Field label="Precio S/"><input type="number" min="0" step="0.01" value={p.price_pen ?? ""} onChange={(e) => setEdits((x) => ({ ...x, [p.id]: { ...p, price_pen: e.target.value === "" ? null : e.target.value } }))} /></Field>
            <Field label="Días"><input type="number" min="1" max="730" value={p.days} onChange={(e) => setEdits((x) => ({ ...x, [p.id]: { ...p, days: Number(e.target.value) } }))} /></Field>
            <label className="check"><input type="checkbox" checked={p.published} onChange={(e) => setEdits((x) => ({ ...x, [p.id]: { ...p, published: e.target.checked } }))} /> Publicado</label>
            <button className="btn ghost sm" onClick={() => attempt(() => engine.rpc("bap_admin_plan", { p_id: p.id, p_name: p.name, p_price: p.price_pen === "" || p.price_pen == null ? null : Number(p.price_pen), p_days: Number(p.days), p_published: p.published }), "Plan guardado.").then(reload)}>Guardar</button>
          </div>
        ))}
      </div>
      <hr />
      <h3>Prueba gratuita</h3>
      <div className="row gap end">
        <Field label="Días de prueba para cuentas nuevas" hint="0 la desactiva">
          <input type="number" min="0" max="90" value={trialDays} onChange={(e) => setTrialDays(e.target.value)} />
        </Field>
        <button className="btn ghost sm" onClick={() => attempt(() => engine.rpc("bap_admin_trial_days", { p_days: Number(trialDays) }), "Prueba actualizada.")}>Guardar</button>
      </div>
      <hr />
      <h3>Asesor con IA (Plus)</h3>
      <p className="muted small">Pausa el asesor si necesitas controlar costos o hacer mantenimiento. Los planes ya generados se conservan.</p>
      <div className="row gap">
        <button className="btn ghost sm" onClick={() => attempt(() => engine.rpc("bap_admin_ai_enabled", { p_enabled: true }), "Asesor activado.")}>Activar asesor</button>
        <button className="btn ghost sm" onClick={() => attempt(() => engine.rpc("bap_admin_ai_enabled", { p_enabled: false }), "Asesor pausado.")}>Pausar asesor</button>
      </div>
      <hr />
      <h3>Control comercial</h3>
      <p className="muted">{enforcement ? "Activo: solo cuentas con prueba o plan vigente pueden registrar cambios." : "Inactivo: todas las cuentas verificadas pueden registrar."}</p>
      {!enforcement && (
        <button className="btn ghost sm" onClick={async () => { if (await confirmDialog({ title: "Activar control comercial", text: "Las cuentas sin prueba ni plan vigente quedarán en solo lectura.", ok: "Activar" })) attempt(() => engine.rpc("bap_admin_enforcement", { p_enabled: true }), "Control activado.").then(reload); }}>Activar control</button>
      )}
    </section>
  );
}

function MethodsAdmin() {
  const [methods, setMethods] = useState<CheckoutMethod[]>([]);
  const load = () => attempt(async () => setMethods(await engine.rpc("bap_admin_checkout_methods")));
  useEffect(() => {
    load();
  }, []);
  return (
    <div className="accounts">
      {methods.map((m) => <MethodForm key={m.method + m.revision} m={m} reload={load} />)}
    </div>
  );
}

function MethodForm({ m, reload }: { m: CheckoutMethod; reload: () => void }) {
  const [v, setV] = useState({ ...m });
  const set = (p: Partial<CheckoutMethod>) => setV((x) => ({ ...x, ...p }));
  const save = () =>
    attempt(async () => {
      const values = { enabled: v.enabled, payee: v.payee.trim(), phone: v.phone.trim(), bank: v.bank.trim(), account: v.account.trim(), cci: v.cci.trim(), instructions: v.instructions.trim(), qr: v.qr };
      await engine.rpc("bap_admin_save_checkout", { p_method: m.method, p_data: values, p_revision: m.revision });
      reload();
    }, `${METHODS[m.method]} guardado. Verifica titular y QR con tu app antes de ofrecerlo.`);
  return (
    <section className="card">
      <div className="row between"><h3>{METHODS[m.method]}</h3><label className="check"><input type="checkbox" checked={v.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Mostrar a clientes</label></div>
      <div className="form">
        <Field label="Titular" wide><input maxLength={100} value={v.payee} onChange={(e) => set({ payee: e.target.value })} /></Field>
        {m.method === "transfer" ? (
          <div className="grid2">
            <Field label="Banco"><input maxLength={80} value={v.bank} onChange={(e) => set({ bank: e.target.value })} /></Field>
            <Field label="Cuenta en soles"><input inputMode="numeric" maxLength={24} value={v.account} onChange={(e) => set({ account: e.target.value })} /></Field>
            <Field label="CCI (20 dígitos)" wide><input inputMode="numeric" maxLength={20} value={v.cci} onChange={(e) => set({ cci: e.target.value })} /></Field>
          </div>
        ) : (
          <Field label="Celular (9 dígitos)" wide><input inputMode="tel" maxLength={9} value={v.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
        )}
        <Field label="Indicaciones (opcional)" wide><input maxLength={240} value={v.instructions} onChange={(e) => set({ instructions: e.target.value })} /></Field>
        <div className="row gap wrap">
          {v.qr && <img className="admin-qr" src={v.qr} alt="QR" />}
          <label className="btn ghost sm">
            {v.qr ? "Reemplazar QR" : "Subir QR"}
            <input type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) attempt(async () => set({ qr: await prepareQR(file) })); e.target.value = ""; }} />
          </label>
          {v.qr && <button className="btn link sm" onClick={() => set({ qr: "" })}>Quitar QR</button>}
        </div>
        <button className="btn primary sm" onClick={save}>Guardar {METHODS[m.method]}</button>
      </div>
    </section>
  );
}

async function prepareQR(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 2097152) throw Error("Usa un QR PNG, JPG o WebP de hasta 2 MB.");
  const image = await createImageBitmap(file);
  try {
    if (!image.width || !image.height || image.width * image.height > 20000000) throw Error("La imagen del QR es demasiado grande.");
    for (const size of [800, 640, 512]) {
      const scale = Math.min(1, size / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/png");
      if (data.length <= 131072) return data;
    }
    throw Error("Recorta la imagen alrededor del QR para reducir su tamaño.");
  } finally {
    image.close();
  }
}
