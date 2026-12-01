import { useMemo } from "react";
import { engine } from "../lib/engine";
import { useEngine } from "../lib/hooks";
import { categoryMeta, dateLabel, money, monthLabel, shiftMonth, today } from "../lib/format";
import type { Expense } from "../lib/types";
import { Bars, Donut, Empty, Progress } from "../components/ui";
import { ExpenseRow } from "./Movements";

export function Dashboard({ onAdd, onEdit, onFinance }: { onAdd: () => void; onEdit: (e: Expense) => void; onFinance: (kind: string) => void }) {
  const s = useEngine();
  const cur = s.currency;
  const fmt = (v: number) => money(v, cur);
  const data = useMemo(() => {
    const all = engine.myExpenses().filter((e) => (e.currency ?? "PEN") === cur);
    const rows = all.filter((e) => e.date.slice(0, 7) === s.period).sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created));
    const total = rows.reduce((a, e) => a + Number(e.amount), 0);
    const prev = shiftMonth(s.period, -1);
    const prevTotal = all.filter((e) => e.date.slice(0, 7) === prev).reduce((a, e) => a + Number(e.amount), 0);
    const byCat: Record<string, number> = {};
    rows.forEach((e) => (byCat[e.category] = (byCat[e.category] || 0) + Number(e.amount)));
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const months = Array.from({ length: 6 }, (_, i) => shiftMonth(s.period, i - 5)).map((m) => ({
      label: monthLabel(m).slice(0, 3),
      value: all.filter((e) => e.date.slice(0, 7) === m).reduce((a, e) => a + Number(e.amount), 0),
      highlight: m === s.period,
    }));
    let analysis = null;
    try {
      analysis = engine.analyze(cur, s.period);
    } catch (e) {
      console.error(e);
    }
    return { rows, total, prevTotal, cats, months, analysis };
  }, [s.expenses, s.records, s.period, cur, s.user]);

  const { rows, total, prevTotal, cats, months, analysis: a } = data;
  const hasAnything = engine.myExpenses().length > 0 || engine.activeRecords().length > 0;
  const budget = Number(a?.settings?.expenses) || 0;
  const cash = Number(a?.cashExpenses) || 0;
  const change = prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null;
  const upcoming = useMemo(() => upcomingPayments(a), [a]);

  if (s.ready && !hasAnything) return <Onboarding onAdd={onAdd} onFinance={onFinance} />;

  return (
    <div className="dash">
      <section className="card hero-card">
        <div className="hero-card-main">
          <span className="eyebrow light">GASTOS DE {monthLabel(s.period).toUpperCase()}</span>
          <strong className="big">{fmt(total)}</strong>
          <span className="hero-sub">
            {rows.length} movimiento{rows.length === 1 ? "" : "s"}
            {change != null && (
              <em className={change > 0 ? "up" : "down"}>
                {change > 0 ? "▲" : "▼"} {Math.abs(change).toFixed(0)}% vs. mes anterior
              </em>
            )}
          </span>
          {budget > 0 ? (
            <div className="hero-budget">
              <div className="row between">
                <span>Presupuesto efectivo/débito</span>
                <b>{fmt(cash)} / {fmt(budget)}</b>
              </div>
              <Progress value={cash} max={budget} />
              <small>{cash <= budget ? `Te quedan ${fmt(budget - cash)} este mes` : `Te pasaste por ${fmt(cash - budget)}`}</small>
            </div>
          ) : (
            <button className="btn light sm" onClick={() => onFinance("settings")}>🎯 Definir mi presupuesto mensual</button>
          )}
        </div>
        <Donut size={150} parts={cats.map(([n, v]) => ({ value: v, color: categoryMeta(n).color }))} value={cats[0] ? categoryMeta(cats[0][0]).icon : "—"} label={cats[0]?.[0] || "Sin gastos"} />
      </section>

      <section className="kpis">
        <Kpi tone="green" label="Ingresos cobrados" value={fmt(a?.earned || 0)} hint={a?.earned ? "Este mes" : "Registra tu sueldo"} onClick={() => (location.hash = "#/app/finanzas")} />
        <Kpi tone="blue" label="Flujo neto del mes" value={fmt(a?.cashFlow || 0)} hint="Entradas − salidas registradas" />
        <Kpi tone="amber" label="Deuda total" value={fmt(a?.totalDebt || 0)} hint={a?.debts?.length ? `${a.debts.length} cuenta(s)` : "Sin deudas registradas"} onClick={() => (location.hash = "#/app/finanzas")} />
        <Kpi tone="violet" label="Ahorro sugerido" value={fmt(a?.planReady ? a.savings : a?.reserve || 0)} hint={a?.planReady ? "Según tu plan" : "Completa tu plan"} onClick={() => (location.hash = "#/app/finanzas")} />
      </section>

      <div className="dash-grid">
        <section className="card">
          <div className="card-head">
            <h3>Últimos 6 meses</h3>
          </div>
          <Bars data={months} format={(v) => money(v, cur, true)} />
        </section>

        <section className="card">
          <div className="card-head">
            <h3>Por categoría</h3>
          </div>
          {cats.length ? (
            <div className="cat-list">
              {cats.map(([name, v]) => {
                const m = categoryMeta(name);
                return (
                  <div key={name} className="cat-row">
                    <span className="cat-icon" style={{ background: m.color + "1f" }}>{m.icon}</span>
                    <div className="grow">
                      <div className="row between">
                        <b>{name}</b>
                        <span>{fmt(v)} <small className="muted">· {Math.round((v / total) * 100)}%</small></span>
                      </div>
                      <div className="track"><span style={{ width: `${(v / total) * 100}%`, background: m.color }} /></div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty icon="📊" title="Sin gastos este mes" text="Tus categorías aparecerán aquí." />
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h3>Próximos pagos</h3>
            <a className="btn link sm" href="#/app/finanzas">Ver deudas</a>
          </div>
          {upcoming.length ? (
            <ul className="upcoming">
              {upcoming.slice(0, 5).map((u, i) => (
                <li key={i} className={u.late ? "late" : ""}>
                  <div className="up-date">
                    <b>{dateLabel(u.due, { day: "numeric" })}</b>
                    <small>{dateLabel(u.due, { month: "short" })}</small>
                  </div>
                  <div className="grow">
                    <b>{u.name}</b>
                    <small>{u.late ? "Vencido" : u.label}</small>
                  </div>
                  <strong>{fmt(u.amount)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon="📅" title="Sin pagos pendientes" text="Agrega tus tarjetas y préstamos para ver sus vencimientos." action={<button className="btn ghost sm" onClick={() => onFinance("debt")}>Agregar tarjeta o préstamo</button>} />
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h3>Tu guía financiera</h3>
            <a className="btn link sm" href="#/app/asesor">✦ Ver mi salud financiera</a>
          </div>
          <Guide a={a} fmt={fmt} onFinance={onFinance} />
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h3>Movimientos recientes</h3>
          <a className="btn link sm" href="#/app/movimientos">Ver todos</a>
        </div>
        {rows.length ? (
          <div className="tx-list">
            {rows.slice(0, 6).map((e) => (
              <ExpenseRow key={e.id} e={e} onEdit={onEdit} />
            ))}
          </div>
        ) : (
          <Empty icon="🧾" title="Aún no hay gastos este mes" action={<button className="btn primary sm" onClick={onAdd}>＋ Registrar gasto</button>} />
        )}
      </section>
    </div>
  );
}

function Kpi({ label, value, hint, tone, onClick }: { label: string; value: string; hint: string; tone: string; onClick?: () => void }) {
  return (
    <button className={"kpi kpi-" + tone} onClick={onClick} disabled={!onClick} type="button">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{hint}</small>
    </button>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Guide({ a, fmt, onFinance }: { a: any; fmt: (v: number) => string; onFinance: (k: string) => void }) {
  if (!a) return null;
  const tips: { icon: string; text: string; tone: string }[] = [];
  for (const al of a.allocations || []) tips.push({ icon: "🎯", text: `Abona ${fmt(al.extra)} extra a ${al.name} para pagar menos intereses.`, tone: "ok" });
  if (a.planReady && a.savings > 0) tips.push({ icon: "🐷", text: `Puedes ahorrar ${fmt(a.savings)} este mes.`, tone: "ok" });
  if (a.deficitConfirmed) tips.push({ icon: "⚠️", text: `Tu presupuesto no alcanza por ${fmt(a.deficit)}. Revisa gastos variables.`, tone: "bad" });
  for (const w of (a.warnings || []).slice(0, 3)) if (!tips.some((t) => t.text === w)) tips.push({ icon: "💡", text: w, tone: "warn" });
  if (!tips.length) tips.push({ icon: "✅", text: "Todo en orden. Sigue registrando tus movimientos.", tone: "ok" });
  return (
    <div className="guide">
      {tips.slice(0, 4).map((t, i) => (
        <div key={i} className={"tip tip-" + t.tone}>
          <span>{t.icon}</span>
          <p>{t.text}</p>
        </div>
      ))}
      <button className="btn ghost sm" onClick={() => onFinance("settings")}>Ajustar mi plan</button>
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function upcomingPayments(a: any) {
  if (!a) return [];
  const t = today();
  const out: { name: string; due: string; amount: number; label: string; late: boolean }[] = [];
  for (const d of a.debts || []) {
    let fromSchedules = false;
    for (const p of d.schedules || []) {
      const next = p.items?.find((i: { remaining: number }) => i.remaining > 0);
      if (next) {
        fromSchedules = true;
        out.push({ name: d.data.name, due: next.due, amount: next.remaining, label: p.data.installments > 1 ? `Cuota ${next.number}/${p.data.installments} · ${p.data.name}` : p.data.name, late: next.due < t });
      }
    }
    if (!fromSchedules && d.data.due && d.balance > 0) {
      out.push({ name: d.data.name, due: d.data.due, amount: d.remaining || d.data.minimum || 0, label: "Pago mínimo / cuota", late: d.data.due < t && d.remaining > 0 });
    }
  }
  return out.sort((x, y) => x.due.localeCompare(y.due));
}

function Onboarding({ onAdd, onFinance }: { onAdd: () => void; onFinance: (k: string) => void }) {
  const s = useEngine();
  return (
    <div className="onboarding">
      <div className="card onboard-hero">
        <span className="eyebrow">BIENVENIDO A BAP</span>
        <h2>Configura tu control financiero en 3 minutos</h2>
        <p className="muted">Empieza por lo más simple. Cada paso hace que tus reportes y recomendaciones sean más precisos.</p>
        {s.configured && !s.user && (
          <button className="btn primary" onClick={() => engine.openAuth(true)}>Crear cuenta gratis · 14 días</button>
        )}
      </div>
      <div className="steps-cards">
        <button className="card step-card" onClick={onAdd}>
          <b>1</b>
          <h3>Registra tu primer gasto</h3>
          <p>Escribe el monto o toma una foto de tu boleta.</p>
          <span className="btn link sm">Registrar →</span>
        </button>
        <button className="card step-card" onClick={() => onFinance("income")}>
          <b>2</b>
          <h3>Agrega tu ingreso</h3>
          <p>Tu sueldo u otros cobros del mes.</p>
          <span className="btn link sm">Agregar →</span>
        </button>
        <button className="card step-card" onClick={() => onFinance("debt")}>
          <b>3</b>
          <h3>Suma tus tarjetas</h3>
          <p>Con su día de corte y pago, BAP te avisa cuánto pagar.</p>
          <span className="btn link sm">Agregar →</span>
        </button>
        <button className="card step-card" onClick={() => onFinance("settings")}>
          <b>4</b>
          <h3>Define tu presupuesto</h3>
          <p>Cuánto quieres gastar y ahorrar cada mes.</p>
          <span className="btn link sm">Definir →</span>
        </button>
      </div>
      <p className="center muted small">¿Quieres ver cómo se ve con datos? <a href="?demo=1#/app">Abre la demo</a>.</p>
    </div>
  );
}
