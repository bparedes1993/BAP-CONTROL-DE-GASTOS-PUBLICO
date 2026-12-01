import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AccessError, engine } from "../lib/engine";
import { useEngine } from "../lib/hooks";
import { categoryMeta, dateLabel, money, monthLabel } from "../lib/format";
import { Empty, attempt, confirmDialog, passwordDialog } from "../components/ui";

export function Reports() {
  const s = useEngine();
  const fileRef = useRef<HTMLInputElement>(null);
  const [printing, setPrinting] = useState(false);
  const deleted = useMemo(
    () => engine.myExpenses(true).filter((e) => e.deleted).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 50),
    [s.expenses, s.user],
  );
  const loggedOutCloud = s.configured && !s.user;

  const printPdf = () => {
    if (!engine.periodExpenses().length) return engine.notify("No hay gastos en este período.");
    setPrinting(true);
    setTimeout(() => {
      window.print();
      setPrinting(false);
    }, 120);
  };

  async function backup(kind: "expenses" | "finance") {
    const pw = await passwordDialog(true);
    if (!pw) return;
    await attempt(() => (kind === "expenses" ? engine.backupExpenses(pw) : engine.backupFinance(pw)), "Respaldo cifrado descargado.");
  }

  async function restore(file: File | undefined) {
    if (!file) return;
    try {
      engine.requireWrite();
      const text = await file.text();
      let result = await engine.readBackup(text, null);
      if (result.needsPassword) {
        const pw = await passwordDialog(false);
        if (!pw) return;
        result = await engine.readBackup(text, pw);
      }
      if (result.needsPassword) return;
      const ok = await confirmDialog({
        title: `¿Restaurar ${result.count} registro(s)?`,
        text: `Se importarán ${result.kind === "expenses" ? "gastos" : "registros financieros"} y se actualizarán los que coincidan. Guardaremos una copia previa que podrás descargar.`,
        ok: "Restaurar",
      });
      if (!ok) return;
      await engine.applyBackup(result.kind, result.data);
      engine.notify("Respaldo restaurado.", "ok");
    } catch (e) {
      if (e instanceof AccessError) return engine.notify(e.message);
      const m = (e as Error).message || "";
      engine.notify(m.startsWith("Contraseña") || m.includes("respaldo") || m.includes("Restaura") ? m : "No se restauró el archivo. Revisa su formato; tus datos actuales se conservan.", "error");
    }
  }

  async function checkpoint(kind: "expenses" | "finance") {
    const pw = await passwordDialog(true);
    if (!pw) return;
    attempt(() => engine.downloadCheckpoint(kind, pw), "Copia descargada.");
  }

  return (
    <div className="stack">
      <div className="report-grid">
        <section className="card report-card">
          <span className="report-icon">📄</span>
          <h3>Reporte del mes</h3>
          <p className="muted">Gastos de {monthLabel(s.period)} en {s.currency === "PEN" ? "soles" : "dólares"}, listos para imprimir o compartir.</p>
          <div className="row wrap gap">
            <button className="btn primary sm" onClick={printPdf}>Descargar PDF</button>
            <button className="btn ghost sm" onClick={() => attempt(() => engine.exportExcel())}>Excel (.xlsx)</button>
          </div>
        </section>
        <section className="card report-card">
          <span className="report-icon">📊</span>
          <h3>Finanzas en Excel</h3>
          <p className="muted">Ingresos, deudas, pagos y cronogramas de cuotas con su estado.</p>
          <button className="btn ghost sm" onClick={() => attempt(() => engine.exportFinanceExcel())}>Exportar finanzas</button>
        </section>
        <section className="card report-card">
          <span className="report-icon">🔐</span>
          <h3>Respaldos cifrados</h3>
          <p className="muted">Guarda una copia de tus datos protegida con tu contraseña. Recomendado una vez al mes.</p>
          <div className="row wrap gap">
            <button className="btn ghost sm" disabled={loggedOutCloud} onClick={() => backup("expenses")}>Gastos y fotos</button>
            <button className="btn ghost sm" disabled={loggedOutCloud} onClick={() => backup("finance")}>Finanzas</button>
            <button className="btn link sm" disabled={loggedOutCloud} onClick={() => fileRef.current?.click()}>Restaurar…</button>
          </div>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { restore(e.target.files?.[0]); e.target.value = ""; }} />
          <small className="muted">Para restaurar compras con tarjeta, restaura primero Finanzas y luego Gastos.</small>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h3>Papelera</h3>
          <span className="row gap">
            <button className="btn link sm" onClick={() => checkpoint("expenses")}>Gastos antes de restaurar</button>
            <button className="btn link sm" onClick={() => checkpoint("finance")}>Finanzas antes de restaurar</button>
          </span>
        </div>
        {deleted.length ? (
          <div className="tx-list">
            {deleted.map((e) => (
              <div key={e.id} className="tx static">
                <span className="tx-icon">{categoryMeta(e.category).icon}</span>
                <span className="tx-main"><b>{e.merchant}</b><small>{dateLabel(e.date)} · {money(e.amount, e.currency ?? "PEN")}</small></span>
                <button className="btn ghost sm" onClick={() => attempt(() => engine.recoverExpense(e.id), "Gasto recuperado.")}>Recuperar</button>
              </div>
            ))}
          </div>
        ) : (
          <Empty icon="🗑" title="La papelera está vacía" text="Los gastos eliminados aparecerán aquí para recuperarlos." />
        )}
      </section>
      {printing && createPortal(<PrintReport />, document.body)}
    </div>
  );
}

function PrintReport() {
  const s = engine.state;
  const rows = engine.periodExpenses();
  const total = rows.reduce((a, e) => a + Number(e.amount), 0);
  const byCat: Record<string, number> = {};
  rows.forEach((e) => (byCat[e.category] = (byCat[e.category] || 0) + Number(e.amount)));
  const fmt = (v: number) => money(v, s.currency);
  return (
    <div className="print-only">
      <header>
        <h1>BAP Gastos · Reporte de {monthLabel(s.period)}</h1>
        <p>{s.user?.email || ""} · Moneda: {s.currency} · Generado el {dateLabel(new Date().toISOString())}</p>
      </header>
      <div className="print-summary">
        <div><small>Total gastado</small><b>{fmt(total)}</b></div>
        <div><small>Movimientos</small><b>{rows.length}</b></div>
        <div><small>Promedio</small><b>{fmt(rows.length ? total / rows.length : 0)}</b></div>
      </div>
      <h2>Por categoría</h2>
      <table>
        <tbody>
          {Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => (
            <tr key={c}><td>{c}</td><td className="num">{fmt(v)}</td><td className="num">{Math.round((v / total) * 100)}%</td></tr>
          ))}
        </tbody>
      </table>
      <h2>Detalle</h2>
      <table>
        <thead><tr><th>Fecha</th><th>Comercio</th><th>Categoría</th><th>Método</th><th className="num">Monto</th></tr></thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id}><td>{e.date}</td><td>{e.merchant}</td><td>{e.category}</td><td>{e.payment}</td><td className="num">{fmt(Number(e.amount))}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
