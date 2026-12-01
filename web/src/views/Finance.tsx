import { useMemo, useState } from "react";
import { engine } from "../lib/engine";
import { useEngine } from "../lib/hooks";
import { dateLabel, money } from "../lib/format";
import { Model as M } from "../lib/legacy";
import type { FinanceRecord } from "../lib/types";
import type { FinanceFormTarget } from "../components/FinanceForm";
import { Empty, Progress, attempt, confirmDialog } from "../components/ui";

type Tab = "plan" | "income" | "debts" | "receivables";

export function Finance({ open }: { open: (t: FinanceFormTarget) => void }) {
  const s = useEngine();
  const [tab, setTab] = useState<Tab>("plan");
  const cur = s.currency;
  const fmt = (v: unknown) => money(v, cur);
  const a = useMemo(() => {
    try {
      return engine.analyze(cur, s.period);
    } catch (e) {
      console.error(e);
      return null;
    }
  }, [s.records, s.expenses, s.period, cur, s.user]);
  const active = engine.activeRecords();
  const incomes = active.filter((r) => r.kind === "income" && M.currency(r.data) === cur && r.data.date?.slice(0, 7) === s.period).sort((x, y) => y.data.date.localeCompare(x.data.date));
  const settings = active.find((r) => r.kind === "settings" && M.currency(r.data) === cur);

  return (
    <div className="stack">
      <div className="tabs" role="tablist">
        {([
          ["plan", "Mi plan"],
          ["income", "Ingresos"],
          ["debts", "Tarjetas y deudas"],
          ["receivables", "Por cobrar"],
        ] as [Tab, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
        <span className="tabs-status">{s.financeStatus}</span>
      </div>

      {tab === "plan" && a && (
        <>
          <section className="kpis">
            <div className="kpi kpi-green"><span>Ingresos del mes</span><strong>{fmt(a.earned)}</strong><small>{a.settings.income != null ? `Escenario: ${fmt(a.incomeBase)}` : "Cobrados"}</small></div>
            <div className="kpi kpi-blue"><span>Gastos del mes</span><strong>{fmt(a.purchases)}</strong><small>Incluye compras con tarjeta</small></div>
            <div className="kpi kpi-amber"><span>Deuda total</span><strong>{fmt(a.totalDebt)}</strong><small>{a.ratio != null ? `${Math.round(a.ratio * 100)}% de tu ingreso en cuotas` : "Saldo a la fecha"}</small></div>
            <div className="kpi kpi-violet"><span>Flujo neto</span><strong>{fmt(a.cashFlow)}</strong><small>No es tu saldo bancario</small></div>
          </section>
          <div className="dash-grid">
            <section className="card">
              <div className="card-head">
                <h3>¿A dónde va cada sol?</h3>
                <button className="btn ghost sm" onClick={() => open({ kind: "settings", id: settings?.id })}>{settings ? "Ajustar" : "Definir presupuesto"}</button>
              </div>
              <ul className="ledger">
                <li><span>Ingreso considerado</span><b>{fmt(a.incomeBase)}</b></li>
                <li><span>Gastos efectivo/débito</span><b>− {fmt(a.cashBudget)}</b></li>
                <li><span>Pagos de deuda realizados</span><b>− {fmt(a.payments)}</b></li>
                <li><span>Pagos pendientes del mes</span><b>− {fmt(a.pending)}</b></li>
                {a.lent > 0 && <li><span>Dinero prestado</span><b>− {fmt(a.lent)}</b></li>}
                <li><span>Reserva para imprevistos</span><b>− {fmt(a.reserve)}</b></li>
                <li className="total"><span>{a.deficit > 0 ? "Déficit" : "Excedente"}</span><b className={a.deficit > 0 ? "neg" : "pos"}>{fmt(a.deficit > 0 ? -a.deficit : a.surplus)}</b></li>
                {a.planReady && (
                  <>
                    <li><span>→ Abono extra a deudas</span><b>{fmt(a.extra)}</b></li>
                    <li><span>→ Ahorro / metas</span><b>{fmt(a.savings)}</b></li>
                  </>
                )}
              </ul>
              {!a.planReady && <p className="help">Completa los datos marcados en la guía para obtener una distribución recomendada.</p>}
            </section>
            <section className="card">
              <div className="card-head"><h3>Recomendaciones</h3></div>
              <div className="guide">
                {a.allocations.map((al: { id: string; name: string; extra: number }) => (
                  <div className="tip tip-ok" key={al.id}><span>🎯</span><p>Abona <b>{fmt(al.extra)}</b> extra a <b>{al.name}</b>.</p></div>
                ))}
                {a.warnings.map((w: string) => (
                  <div className="tip tip-warn" key={w}><span>💡</span><p>{w}</p></div>
                ))}
                {!a.warnings.length && !a.allocations.length && <div className="tip tip-ok"><span>✅</span><p>Tu plan está completo.</p></div>}
              </div>
              <p className="help">
                Orientación automática con tus registros; no reemplaza tu estado de cuenta. <a href="https://www.sbs.gob.pe/usuarios" target="_blank" rel="noopener">Información de la SBS</a>
              </p>
            </section>
            <section className="card span2">
              <div className="card-head"><h3>Flujo de efectivo del mes</h3></div>
              <ul className="ledger cols">
                <li><span>Ingresos cobrados</span><b className="pos">{fmt(a.directEarned)}</b></li>
                <li><span>Préstamos recibidos</span><b className="pos">{fmt(a.borrowed)}</b></li>
                <li><span>Cobros de dinero prestado</span><b className="pos">{fmt(a.recovered)}</b></li>
                <li><span>Gastos efectivo/débito</span><b className="neg">{fmt(-a.cashExpenses)}</b></li>
                <li><span>Pagos de tarjetas y préstamos</span><b className="neg">{fmt(-a.payments)}</b></li>
                <li><span>Dinero que prestaste</span><b className="neg">{fmt(-a.lent)}</b></li>
                <li className="total"><span>Flujo neto</span><b className={a.cashFlow < 0 ? "neg" : "pos"}>{fmt(a.cashFlow)}</b></li>
              </ul>
            </section>
          </div>
        </>
      )}

      {tab === "income" && (
        <section className="card">
          <div className="card-head">
            <h3>Ingresos de este mes</h3>
            <button className="btn primary sm" onClick={() => open({ kind: "income" })}>＋ Ingreso</button>
          </div>
          {incomes.length ? (
            <div className="tx-list">
              {incomes.map((r) => (
                <div key={r.id} className="tx static">
                  <span className="tx-icon" style={{ background: "#14b87a1f" }}>💰</span>
                  <span className="tx-main"><b>{r.data.name}</b><small>{r.data.source} · {dateLabel(r.data.date)}</small></span>
                  <span className="tx-amount pos">+{money(r.data.amount, M.currency(r.data))}</span>
                  <RowMenu record={r} onEdit={() => open({ kind: "income", id: r.id })} />
                </div>
              ))}
            </div>
          ) : (
            <Empty icon="💰" title="Sin ingresos este mes" text="Registra tu sueldo u otros cobros para calcular tu capacidad de ahorro." />
          )}
        </section>
      )}

      {tab === "debts" && (
        <Accounts kind="debt" a={a} open={open} />
      )}
      {tab === "receivables" && <Accounts kind="receivable" a={a} open={open} />}
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Accounts({ kind, a, open }: { kind: "debt" | "receivable"; a: any; open: (t: FinanceFormTarget) => void }) {
  const s = useEngine();
  const list = (kind === "debt" ? a?.debts : a?.receivables) || [];
  return (
    <div className="stack">
      <div className="row between">
        <p className="muted">{kind === "debt" ? "Tarjetas, préstamos y otras deudas en " : "Dinero que te deben en "}{s.currency === "PEN" ? "soles" : "dólares"}.</p>
        <button className="btn primary sm" onClick={() => open({ kind })}>＋ {kind === "debt" ? "Tarjeta o deuda" : "Por cobrar"}</button>
      </div>
      {list.length ? (
        <div className="accounts">
          {list.map((d: FinanceRecord & { balance: number; remaining?: number; overdue?: boolean; schedules?: unknown[] }) => (
            <AccountCard key={d.id} d={d} open={open} />
          ))}
        </div>
      ) : (
        <div className="card">
          <Empty
            icon={kind === "debt" ? "💳" : "🤝"}
            title={kind === "debt" ? "Sin tarjetas ni deudas" : "Nadie te debe dinero"}
            text={kind === "debt" ? "Agrega tus tarjetas con su día de corte y pago para que BAP programe tus compras y te recuerde cuánto pagar." : "Registra préstamos a familiares o amigos y sus cobros."}
          />
        </div>
      )}
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function AccountCard({ d, open }: { d: any; open: (t: FinanceFormTarget) => void }) {
  const [expanded, setExpanded] = useState(false);
  const cur = M.currency(d.data);
  const fmt = (v: unknown) => money(v, cur);
  const isDebt = d.kind === "debt";
  const isCard = d.data.type === "card";
  const movements = engine
    .activeRecords()
    .filter((r) => r.data.debt_id === d.id && !r.data.schedule_only)
    .sort((x, y) => y.data.date.localeCompare(x.data.date));
  const label: Record<string, string> = isDebt ? { payment: "Pago", disbursement: "Desembolso", charge: "Cargo" } : { payment: "Cobro", disbursement: "Préstamo" };
  const scheduleTarget = () => {
    if (isCard && !engine.myExpenses().some((e) => e.credit_id === d.id)) return engine.notify("Primero registra un gasto con esta tarjeta.");
    if (!isCard && d.schedules?.length) return open({ kind: "schedule", id: d.schedules[0].id, debtId: d.id });
    open({ kind: "schedule", debtId: d.id });
  };
  return (
    <article className={"card account" + (d.overdue ? " overdue" : "")}>
      <header className="account-head">
        <span className="tx-icon">{isDebt ? (isCard ? "💳" : "🏦") : "🤝"}</span>
        <div className="grow">
          <b>{d.data.name}</b>
          <small>
            {isDebt ? (isCard ? "Tarjeta de crédito" : d.data.type === "loan" ? "Préstamo" : "Deuda") : "Por cobrar"}
            {d.data.tea != null && ` · TEA ${d.data.tea}%`}
            {isCard && d.data.cut && ` · corte ${d.data.cut}, pago ${d.data.payment_day ?? "—"}`}
          </small>
        </div>
        <RowMenu record={d} onEdit={() => open({ kind: d.kind, id: d.id })} />
      </header>
      <div className="account-balance">
        <div>
          <small>{isDebt ? "Saldo pendiente" : "Te deben"}</small>
          <strong>{fmt(d.balance)}</strong>
        </div>
        {isDebt && (
          <div className="right">
            <small>{d.overdue ? "⚠️ Vencido" : "Por pagar este mes"}</small>
            <strong className={d.overdue ? "neg" : ""}>{fmt(d.remaining)}</strong>
          </div>
        )}
      </div>
      {isCard && d.data.limit > 0 && (
        <div className="account-limit">
          <Progress value={d.balance} max={d.data.limit} />
          <small>{fmt(Math.max(0, d.data.limit - d.balance))} disponibles de {fmt(d.data.limit)}</small>
        </div>
      )}
      <div className="row wrap gap">
        <button className="btn primary sm" onClick={() => open({ kind: "payment", debtId: d.id })}>{isDebt ? "Registrar pago" : "Registrar cobro"}</button>
        <button className="btn ghost sm" onClick={() => open({ kind: "disbursement", debtId: d.id })}>{isDebt ? "Desembolso" : "Prestar más"}</button>
        {isDebt && <button className="btn ghost sm" onClick={() => open({ kind: "charge", debtId: d.id })}>Cargo</button>}
        {isDebt && <button className="btn ghost sm" onClick={scheduleTarget}>{isCard ? "Cuotas" : "Cronograma"}</button>}
        <button className="btn link sm" onClick={() => setExpanded(!expanded)}>{expanded ? "Ocultar detalle" : "Ver detalle"}</button>
      </div>
      {expanded && (
        <div className="account-detail">
          {d.schedules?.map((p: { id: string; data: { name: string; installments: number }; stale?: boolean; invalid?: boolean; items: { number: number; due: string; amount: number; remaining: number; status: string }[]; paidCount: number }) => (
            <div key={p.id} className="schedule">
              <div className="row between">
                <b>{p.data.name}</b>
                <span className="row gap">
                  <small className="muted">{p.paidCount}/{p.data.installments} pagadas</small>
                  <button className="btn link sm" onClick={() => open({ kind: "schedule", id: p.id, debtId: d.id })}>Editar</button>
                </span>
              </div>
              {(p.stale || p.invalid) && <p className="form-error">Este cronograma no coincide con su compra. Revísalo.</p>}
              <div className="sched-items">
                {p.items.filter((i) => i.remaining > 0).slice(0, 4).map((i) => (
                  <span key={i.number} className={"sched-item s-" + i.status.toLowerCase()}>
                    {i.number}. {dateLabel(i.due, { day: "numeric", month: "short" })} · {fmt(i.remaining)} · {i.status}
                  </span>
                ))}
              </div>
            </div>
          ))}
          <h4>Movimientos</h4>
          {movements.length ? (
            <ul className="mini-list">
              {movements.slice(0, 12).map((r) => (
                <li key={r.id}>
                  <span>{label[r.kind] || r.kind} · {dateLabel(r.data.date)}{r.data.principal != null && ` · capital ${fmt(r.data.principal)}`}</span>
                  <b>{fmt(r.data.amount)}</b>
                  <RowMenu record={r} onEdit={() => open({ kind: r.kind, id: r.id, debtId: d.id })} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Sin movimientos desde el {dateLabel(d.data.date)}.</p>
          )}
        </div>
      )}
    </article>
  );
}

function RowMenu({ record, onEdit }: { record: FinanceRecord; onEdit: () => void }) {
  return (
    <span className="row-menu">
      <button className="icon-btn sm" aria-label="Editar" title="Editar" onClick={onEdit}>✎</button>
      <button
        className="icon-btn sm"
        aria-label="Eliminar"
        title="Eliminar"
        onClick={async () => {
          if (!(await confirmDialog({ title: "¿Eliminar este registro?", text: "La eliminación se sincronizará en tus dispositivos.", ok: "Eliminar", danger: true }))) return;
          attempt(() => engine.deleteRecord(record.id), "Registro eliminado.");
        }}
      >
        🗑
      </button>
    </span>
  );
}
