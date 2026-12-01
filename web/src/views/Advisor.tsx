import { useEffect, useMemo, useRef, useState } from "react";
import { AccessError, engine } from "../lib/engine";
import { useEngine } from "../lib/hooks";
import { dateLabel, money, monthLabel } from "../lib/format";
import { PRICING, plusEnabled } from "../lib/pricing";
import { pen } from "../lib/format";
import { Markdown } from "../components/Markdown";
import { Empty } from "../components/ui";

type Msg = { role: "user" | "assistant"; content: string };
const SUGGESTIONS = [
  "¿Cuánto puedo gastar en ocio este mes sin afectar mi plan?",
  "¿Qué deuda me conviene pagar primero y por qué?",
  "¿Me alcanza para comprar algo de S/ 1,500 en cuotas?",
  "¿Cómo armo mi fondo de emergencia más rápido?",
];

export function Advisor() {
  const s = useEngine();
  const snap = useMemo(() => {
    try {
      return engine.snapshot(s.currency, s.period);
    } catch (e) {
      console.error(e);
      return null;
    }
  }, [s.records, s.expenses, s.period, s.currency, s.user]);
  useEffect(() => {
    engine.loadAi();
  }, [s.user?.id, s.demo]);

  return (
    <div className="stack">
      {snap && <ScoreCard snap={snap} />}
      {plusEnabled() ? <AiPanel /> : <ScoreTips snap={snap} />}
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ScoreCard({ snap }: { snap: any }) {
  const sc = snap.score;
  const tone = sc.grade === "Sin datos" ? "none" : sc.value >= 80 ? "ok" : sc.value >= 65 ? "good" : sc.value >= 45 ? "warn" : "bad";
  const fmt = (v: number) => money(v, snap.currency);
  return (
    <section className="card score-card">
      <div className={"score-ring score-" + tone} style={{ ["--p" as string]: sc.value }}>
        <div>
          <strong>{sc.grade === "Sin datos" ? "—" : sc.value}</strong>
          <small>de 100</small>
        </div>
      </div>
      <div className="score-main">
        <span className="eyebrow">SALUD FINANCIERA · {monthLabel(snap.period).toUpperCase()}</span>
        <h2>{sc.grade === "Sin datos" ? "Registra tus ingresos y gastos" : `Tu salud financiera es ${sc.grade.toLowerCase()}`}</h2>
        <div className="factors">
          {sc.factors.map((f: { key: string; name: string; points: number; max: number; note: string }) => (
            <div key={f.key} className="factor" title={f.note}>
              <div className="row between">
                <span>{f.name}</span>
                <b>{f.points}/{f.max}</b>
              </div>
              <div className="track"><span style={{ width: `${(f.points / f.max) * 100}%`, background: f.points / f.max >= 0.7 ? "var(--brand)" : f.points / f.max >= 0.4 ? "var(--amber)" : "var(--red)" }} /></div>
              <small>{f.note}</small>
            </div>
          ))}
        </div>
        {snap.income > 0 && (
          <p className="muted small">
            Disponible para ahorro y deudas este mes: <b>{fmt(snap.plan.available)}</b>
            {snap.emergency.gap > 0 && <> · Te faltan <b>{fmt(snap.emergency.gap)}</b> para tu fondo de emergencia</>}
          </p>
        )}
      </div>
    </section>
  );
}

function AiPanel() {
  const s = useEngine();
  const ai = s.ai;
  const [busy, setBusy] = useState<"" | "plan" | "chat">("");
  const [error, setError] = useState("");
  const [chat, setChat] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), [chat.length]);

  if (s.configured && !s.user)
    return (
      <section className="card center-card">
        <h3>Tu asesor financiero con IA</h3>
        <p className="muted">Crea tu cuenta: la prueba gratis incluye 2 planes del asesor.</p>
        <button className="btn primary" onClick={() => engine.openAuth(true)}>Empezar gratis</button>
      </section>
    );
  if (!s.demo && !s.configured) return null;
  if (!ai) return <section className="card"><p className="muted">{s.user ? "Cargando tu asesor…" : ""}</p></section>;
  if (ai.tier === "none") return <Upsell />;
  if (!ai.consent) return <Consent />;

  const plans = s.aiPlans || [];
  const current = plans.find((p) => p.id === selected) || plans[0];
  const plansLeft = Math.max(0, ai.plans_limit - ai.plans_used);
  const msgsLeft = Math.max(0, ai.messages_limit - ai.messages_used);

  const run = async (mode: "plan" | "chat", messages: Msg[] = []) => {
    setError("");
    setBusy(mode);
    try {
      const r = await engine.aiAsk(mode, messages);
      if (mode === "chat") setChat([...messages, { role: "assistant", content: r.content }]);
      else setSelected(null);
    } catch (e) {
      if (e instanceof AccessError) engine.notify(e.message);
      setError((e as Error).message);
      if (mode === "chat") setChat(messages.slice(0, -1));
    } finally {
      setBusy("");
    }
  };
  const ask = (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    const next: Msg[] = [...chat, { role: "user", content: t.slice(0, 1200) }];
    setChat(next);
    setQ("");
    run("chat", next.slice(-10));
  };

  return (
    <div className="advisor-grid">
      <section className="card advisor-plan">
        <div className="card-head">
          <div>
            <span className="eyebrow">✦ BAP ASESOR {ai.tier === "trial" ? "· PRUEBA" : "· PLUS"}</span>
            <h3>Tu plan financiero</h3>
          </div>
          <button className="btn primary sm" disabled={!!busy || plansLeft === 0 || !ai.enabled} onClick={() => run("plan")}>
            {busy === "plan" ? "Analizando tus finanzas…" : `Generar plan de ${monthLabel(s.period).split(" ")[0].toLowerCase()}`}
          </button>
        </div>
        <p className="muted small">
          {plansLeft} de {ai.plans_limit} planes disponibles este mes · Moneda: {s.currency === "PEN" ? "soles" : "dólares"}
          {!ai.enabled && " · El asesor está en mantenimiento"}
        </p>
        {error && !busy && <p className="form-error">{error}</p>}
        {busy === "plan" ? (
          <div className="ai-loading"><span className="spinner" /> Revisando ingresos, gastos y deudas… puede tardar unos segundos.</div>
        ) : current ? (
          <>
            <div className="plan-meta">
              <span className="chip on">{monthLabel(current.period)}</span>
              {current.score != null && <span className="chip">Puntaje {current.score}/100</span>}
              <small className="muted">Generado el {dateLabel(current.created_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small>
            </div>
            <Markdown text={current.content} />
            {plans.length > 1 && (
              <div className="plan-history">
                <small className="muted">Planes anteriores:</small>
                {plans.slice(0, 8).map((p) => (
                  <button key={p.id} className={"chip" + (p.id === current.id ? " on" : "")} onClick={() => setSelected(p.id)}>
                    {monthLabel(p.period).slice(0, 3)} · {dateLabel(p.created_at, { day: "numeric", month: "short" })}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <Empty icon="✦" title="Aún no tienes un plan" text="El asesor analiza tus ingresos, gastos y deudas del mes y te propone un plan claro: cuánto gastar, qué deuda pagar primero y cuánto ahorrar." />
        )}
        <p className="help">
          {s.demo
            ? "En la demo, el plan es un ejemplo generado sin IA con datos ficticios. Con BAP Plus lo redacta la IA con tus propios datos. "
            : "Orientación educativa generada con IA a partir de tus registros. Las cifras salen de tus datos; no es asesoría de inversión ni recomienda productos específicos. "}
          {!s.demo && (
            <button className="btn link sm" onClick={async () => { try { await engine.aiConsent(false); engine.notify("Asesor desactivado. Puedes activarlo cuando quieras.", "ok"); } catch (e) { engine.notify((e as Error).message, "error"); } }}>
              Desactivar asesor
            </button>
          )}
        </p>
      </section>

      <section className="card advisor-chat">
        <div className="card-head">
          <h3>Pregúntale a BAP</h3>
          <small className="muted">{msgsLeft} preguntas restantes</small>
        </div>
        <div className="chat-log">
          {!chat.length && (
            <div className="chat-suggest">
              {SUGGESTIONS.map((t) => (
                <button key={t} className="chip" disabled={!!busy || msgsLeft === 0} onClick={() => ask(t)}>{t}</button>
              ))}
            </div>
          )}
          {chat.map((m, i) => (
            <div key={i} className={"bubble " + m.role}>
              {m.role === "assistant" ? <Markdown text={m.content} /> : m.content}
            </div>
          ))}
          {busy === "chat" && <div className="bubble assistant typing"><span /><span /><span /></div>}
          <div ref={endRef} />
        </div>
        <form className="chat-input" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
          <input value={q} maxLength={1200} placeholder="Escribe tu pregunta sobre tus finanzas…" onChange={(e) => setQ(e.target.value)} disabled={msgsLeft === 0 || !ai.enabled} />
          <button className="btn primary sm" disabled={!q.trim() || !!busy || msgsLeft === 0}>Enviar</button>
        </form>
      </section>
    </div>
  );
}

function Consent() {
  const [busy, setBusy] = useState(false);
  return (
    <section className="card consent">
      <span className="eyebrow">✦ ANTES DE EMPEZAR</span>
      <h3>Activa tu asesor financiero con IA</h3>
      <p>Para preparar tu plan, BAP envía a su proveedor de inteligencia artificial (Anthropic, EE. UU.) un <b>resumen</b> de tus finanzas del mes:</p>
      <ul>
        <li>Totales de ingresos y gastos por categoría, saldos y tasas de tus deudas, y tu presupuesto.</li>
        <li><b>No</b> se envían fotos de boletas, notas, nombres de comercios, tu correo ni datos bancarios.</li>
        <li>El proveedor procesa el resumen solo para generar la respuesta. Puedes desactivar el asesor cuando quieras.</li>
      </ul>
      <div className="row gap wrap">
        <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await engine.aiConsent(true); } catch (e) { engine.notify((e as Error).message, "error"); } setBusy(false); }}>
          Acepto y quiero mi plan
        </button>
        <a className="btn link" href="./privacy.html" target="_blank" rel="noopener">Ver aviso de privacidad</a>
      </div>
    </section>
  );
}

function Upsell() {
  return (
    <section className="card upsell">
      <div>
        <span className="eyebrow">✦ BAP PLUS</span>
        <h2>Tu asesor financiero personal con IA</h2>
        <p className="muted">Analiza tus ingresos, gastos y deudas cada mes y te dice exactamente qué hacer con tu dinero.</p>
        <ul className="checks">
          <li>Plan financiero mensual con montos reales</li>
          <li>Orden ideal para pagar tus deudas y cuánto ahorras en intereses</li>
          <li>Fondo de emergencia y metas de ahorro</li>
          <li>Chat “Pregúntale a BAP” con tus propios datos</li>
        </ul>
        <div className="row gap wrap">
          <a className="btn primary" href="#/app/cuenta">Pasar a Plus · {pen(PRICING.plusMonthly)}/mes</a>
          <small className="muted">o {pen(PRICING.plusAnnual)} al año</small>
        </div>
      </div>
      <div className="upsell-preview" aria-hidden="true">
        <div className="bubble assistant"><b>Tu mes en una frase</b><br />Puedes destinar S/ 1,744 a ahorro y deudas. Prioriza la Visa: terminas 9 meses antes.</div>
        <div className="bubble user">¿Me alcanza para un celular en cuotas?</div>
        <div className="bubble assistant">Hoy no te conviene: tu tarjeta cobra 64.5% TEA…</div>
      </div>
    </section>
  );
}

// Sin asesor con IA: recomendaciones automáticas según los factores más débiles del puntaje.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ScoreTips({ snap }: { snap: any }) {
  if (!snap) return null;
  const TIPS: Record<string, string> = {
    flow: "Revisa tus gastos no esenciales y define un presupuesto mensual en Finanzas → Mi plan.",
    debt: "Prioriza pagar la deuda con mayor TEA y evita nuevas compras en cuotas hasta bajar tu carga.",
    emergency: "Separa un monto fijo cada mes hasta juntar 3 meses de gastos esenciales.",
    late: "Ponte al día con los pagos vencidos antes de cualquier otro abono.",
    cards: "Intenta usar menos del 30% de la línea de tus tarjetas.",
    data: "Completa tu presupuesto, ingresos y deudas para que el puntaje sea exacto.",
  };
  const weak = [...snap.score.factors].filter((f: { points: number; max: number }) => f.points < f.max).sort((a: { points: number; max: number }, b: { points: number; max: number }) => a.points / a.max - b.points / b.max).slice(0, 3);
  return (
    <section className="card">
      <div className="card-head"><h3>Cómo mejorar tu puntaje</h3><a className="btn link sm" href="#/app/finanzas">Ir a mi plan</a></div>
      {weak.length ? (
        <div className="guide">
          {weak.map((f: { key: string; name: string }) => (
            <div key={f.key} className="tip tip-warn"><span>💡</span><p><b>{f.name}:</b> {TIPS[f.key]}</p></div>
          ))}
        </div>
      ) : (
        <div className="tip tip-ok"><span>✅</span><p>¡Excelente! Mantén tus hábitos y sigue registrando tus movimientos.</p></div>
      )}
    </section>
  );
}
