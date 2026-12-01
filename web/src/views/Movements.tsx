import { useMemo, useState } from "react";
import { engine } from "../lib/engine";
import { useEngine } from "../lib/hooks";
import { CATEGORIES, categoryMeta, dateLabel, money, normalize } from "../lib/format";
import type { Expense } from "../lib/types";
import { Empty } from "../components/ui";

export function ExpenseRow({ e, onEdit }: { e: Expense; onEdit: (e: Expense) => void }) {
  const m = categoryMeta(e.category);
  const card = e.credit_id ? engine.cards().find((c) => c.id === e.credit_id) : null;
  return (
    <button className="tx" onClick={() => onEdit(e)} type="button">
      <span className="tx-icon" style={{ background: m.color + "1f" }}>{m.icon}</span>
      <span className="tx-main">
        <b>{e.merchant}</b>
        <small>
          {e.category} · {card ? `💳 ${card.data.name}` : e.payment}
          {e.photo ? " · 🧾" : ""}
          {e.dirty && engine.state.configured ? " · ⟳" : ""}
        </small>
      </span>
      <span className="tx-amount">−{money(e.amount, e.currency ?? "PEN")}</span>
    </button>
  );
}

export function Movements({ onEdit, onAdd }: { onEdit: (e: Expense) => void; onAdd: () => void }) {
  const s = useEngine();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const rows = useMemo(() => engine.periodExpenses(s.period, s.currency), [s.expenses, s.period, s.currency, s.user]);
  const filtered = rows.filter(
    (e) => (!cat || e.category === cat) && (!q || normalize([e.merchant, e.category, e.date, e.payment, e.note, e.amount].join(" ")).includes(normalize(q.trim()))),
  );
  const total = filtered.reduce((a, e) => a + Number(e.amount), 0);
  const groups = useMemo(() => {
    const g = new Map<string, Expense[]>();
    for (const e of filtered) g.set(e.date, [...(g.get(e.date) || []), e]);
    return [...g.entries()];
  }, [filtered]);
  const usedCats = CATEGORIES.filter((c) => rows.some((e) => e.category === c.name));

  return (
    <div className="stack">
      <div className="card toolbar">
        <div className="search">
          <span>🔍</span>
          <input type="search" placeholder="Buscar comercio, nota, monto…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar movimientos" />
        </div>
        <div className="chips scroll">
          <button className={"chip" + (!cat ? " on" : "")} onClick={() => setCat("")}>Todas</button>
          {usedCats.map((c) => (
            <button key={c.name} className={"chip" + (cat === c.name ? " on" : "")} onClick={() => setCat(cat === c.name ? "" : c.name)}>
              {c.icon} {c.name}
            </button>
          ))}
        </div>
        <div className="toolbar-total">
          <small>{filtered.length} gasto(s)</small>
          <b>{money(total, s.currency)}</b>
        </div>
      </div>

      {groups.length ? (
        groups.map(([date, list]) => (
          <section key={date} className="card day-group">
            <div className="row between day-head">
              <b>{dateLabel(date, { weekday: "long", day: "numeric", month: "long" })}</b>
              <small>{money(list.reduce((a, e) => a + Number(e.amount), 0), s.currency)}</small>
            </div>
            <div className="tx-list">
              {list.map((e) => (
                <ExpenseRow key={e.id} e={e} onEdit={onEdit} />
              ))}
            </div>
          </section>
        ))
      ) : (
        <div className="card">
          <Empty
            icon={q || cat ? "🔎" : "🧾"}
            title={q || cat ? "Sin resultados" : "Aún no hay gastos en este período"}
            text={q || cat ? "Prueba con otra búsqueda o categoría." : "Registra tu primer gasto o cambia de mes."}
            action={!q && !cat ? <button className="btn primary sm" onClick={onAdd}>＋ Nuevo gasto</button> : undefined}
          />
        </div>
      )}
    </div>
  );
}
