import { useEffect, useMemo, useState } from "react";
import { AccessError, engine } from "../lib/engine";
import { Model as M } from "../lib/legacy";
import { money, today } from "../lib/format";
import type { Currency, FinanceKind, FinanceRecord } from "../lib/types";
import { Field, Modal, confirmDialog } from "./ui";

export type FinanceFormKind = FinanceKind | "schedule";
export interface FinanceFormTarget {
  kind: FinanceFormKind;
  id?: string | null;
  debtId?: string | null;
}

type Spec = {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "select";
  required?: boolean;
  min?: string;
  max?: string;
  step?: string;
  options?: [string, string][];
  hint?: string;
  wide?: boolean;
};

const NUMERIC = ["amount", "principal", "balance", "minimum", "tea", "limit", "cut", "payment_day", "income", "expenses", "reserve", "emergency", "targetMonths", "debtPercent", "monthly_budget", "monthly_base", "installments", "paid_before", "installment_amount"];
const MONEY = { type: "number" as const, min: "0", max: "999999999", step: "0.01" };

export function FinanceForm({ target, onClose }: { target: FinanceFormTarget | null; onClose: () => void }) {
  const open = !!target;
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const ctx = useMemo(() => {
    if (!target) return null;
    const active = engine.activeRecords();
    const edit = target.id ? active.find((r) => r.id === target.id) || null : null;
    let kind: FinanceFormKind = target.kind;
    if (edit?.data.schedule_only) kind = "schedule";
    const debtId = target.debtId || edit?.data.debt_id || null;
    const account = debtId ? active.find((r) => r.id === debtId) || null : null;
    const currency: Currency =
      kind === "settings" ? engine.state.currency : account ? M.currency(account.data) : edit ? M.currency(edit.data) : engine.state.currency;
    return { kind, edit, account, currency, active };
  }, [target]);

  const specs = useMemo(() => (ctx ? buildSpecs(ctx.kind, ctx.account, ctx.edit, ctx.active) : { title: "", help: "", fields: [] as Spec[] }), [ctx]);

  useEffect(() => {
    if (!ctx) return;
    setError("");
    const d = ctx.edit?.data || {};
    const init: Record<string, string> = { currency: ctx.currency };
    for (const f of specs.fields) {
      let v = d[f.name];
      if (f.name === "schedule_id" && d.payment_allocation === "other") v = "__other__";
      if (v == null) v = defaults(ctx.kind, f.name, ctx.account, ctx.active);
      init[f.name] = v == null ? "" : String(v);
    }
    setValues(init);
  }, [ctx, specs]);

  if (!ctx) return <Modal open={false} onClose={onClose} title="">{null}</Modal>;
  const { kind, edit, account } = ctx;
  const sym = values.currency === "USD" ? "US$" : "S/";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ctx) return;
    setError("");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: Record<string, any> = {};
    for (const f of specs.fields) data[f.name] = values[f.name] ?? "";
    for (const k of NUMERIC) if (k in data) data[k] = data[k] === "" ? null : Number(data[k]);
    if (data.note === "") delete data.note;
    if (data.due === "") delete data.due;
    if ("schedule_id" in data) {
      if (data.schedule_id === "__other__") {
        delete data.schedule_id;
        data.payment_allocation = "other";
      } else if (data.schedule_id) data.payment_allocation = "schedule";
      else delete data.schedule_id;
    }
    data.currency = kind === "settings" ? engine.state.currency : account ? M.currency(account.data) : values.currency || "PEN";
    if (account) data.debt_id = account.id;
    if (data.principal != null && (data.principal < 0 || data.principal > data.amount)) return setError("El capital debe estar entre cero y el importe total.");
    const active = engine.activeRecords();
    if (kind === "schedule" && account) {
      data.schedule_only = true;
      data.date = edit?.data.date || today();
      if (account.data.type === "card") {
        const purchase = engine.myExpenses().find((x) => x.id === data.expense_id && x.credit_id === account.id);
        if (!purchase) return setError("Compra vinculada no disponible.");
        if (active.some((r) => r.id !== edit?.id && r.data.schedule_only && r.data.expense_id === purchase.id)) return setError("Esta compra ya tiene un cronograma.");
        if (M.currency(purchase) !== data.currency) return setError("La compra y el cronograma deben tener la misma moneda.");
        data.amount = purchase.amount;
      }
      if (data.paid_before >= data.installments) return setError("Las cuotas ya pagadas deben ser menos que el total.");
      if (data.tea == null && data.installment_amount == null) return setError("Completa la TEA o la cuota que te indicó el banco.");
      if (edit && active.some((r) => r.kind === "payment" && r.data.schedule_id === edit.id)) {
        const keys = ["amount", "installments", "paid_before", "first_due", "tea", "installment_amount", "expense_id"];
        if (keys.some((k) => (data[k] ?? null) !== (edit.data[k] ?? null))) return setError("Este cronograma tiene pagos. Desvincula esos pagos antes de modificar sus condiciones.");
      }
    }
    if (kind === "payment" && data.schedule_id && account) {
      const plan = active.find((r) => r.id === data.schedule_id && r.data.schedule_only && r.data.debt_id === account.id);
      if (!plan) return setError("Cronograma no disponible.");
      const summary = M.schedules(account, engine.visibleRecords().filter((r) => r.id !== edit?.id), engine.myExpenses(), today().slice(0, 7), today()).find((p) => p.id === plan.id);
      if (!summary || summary.stale || summary.invalid) return setError("Corrige el cronograma antes de asignar un pago.");
      const pending = M.round(summary.items.reduce((s: number, i: { remaining: number }) => s + i.remaining, 0));
      if (data.amount > pending + 0.005) return setError("El importe supera las cuotas pendientes. Registra el excedente como pago a otro saldo.");
    }
    if (kind === "payment" && account) {
      const b = M.balance(account, engine.visibleRecords().filter((r) => r.id !== edit?.id), engine.myExpenses());
      if (data.principal > b + 0.005) return setError("El capital supera el saldo registrado.");
    }
    if (data.payment_day === null) delete data.payment_day;
    if (typeof data.name === "string") data.name = data.name.trim();
    if (["income", "debt", "receivable"].includes(kind) && !data.name) return setError("Escribe un nombre o alias.");
    if (
      kind === "payment" &&
      !edit &&
      active.some(
        (r) =>
          r.kind === "payment" && r.data.debt_id === data.debt_id && r.data.date === data.date && M.currency(r.data) === data.currency &&
          Number(r.data.amount) === Number(data.amount) && (r.data.principal ?? null) === (data.principal ?? null) && (r.data.schedule_id || "") === (data.schedule_id || ""),
      )
    ) {
      const ok = await confirmDialog({ title: "¿Pago duplicado?", text: "Ya existe un pago con la misma cuenta, fecha, importe y asignación. ¿Es otra operación real?", ok: "Sí, registrar" });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const id = kind === "settings" ? edit?.id || (await engine.budgetId(data.currency)) : edit?.id;
      await engine.saveRecord(kind === "schedule" ? "charge" : (kind as FinanceKind), data, id);
      engine.notify("Guardado.", "ok");
      onClose();
    } catch (err) {
      if (err instanceof AccessError) {
        engine.notify(err.message);
        onClose();
      } else setError((err as Error).message || "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={specs.title} eyebrow={account ? account.data.name.toUpperCase() : "FINANZAS"}>
      <form className="form" onSubmit={submit}>
        {!account && kind !== "settings" && (
          <Field label="Moneda">
            <div className="seg">
              {(["PEN", "USD"] as Currency[]).map((c) => (
                <button type="button" key={c} disabled={!!edit} className={values.currency === c ? "on" : ""} onClick={() => setValues((v) => ({ ...v, currency: c }))}>
                  {c === "PEN" ? "Soles" : "Dólares"}
                </button>
              ))}
            </div>
          </Field>
        )}
        <div className="grid2">
          {specs.fields.map((f) => (
            <Field key={f.name} label={f.label.replace("(S/)", `(${sym})`)} hint={f.hint} wide={f.wide}>
              {f.type === "select" ? (
                <select value={values[f.name] ?? ""} required={f.required} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}>
                  {f.options!.map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
              ) : (
                <input
                  type={f.type || "text"}
                  inputMode={f.type === "number" ? "decimal" : undefined}
                  required={f.required}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  maxLength={f.type ? undefined : f.name === "note" ? 200 : 100}
                  value={values[f.name] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                />
              )}
            </Field>
          ))}
        </div>
        {specs.help && <p className="help">{specs.help}</p>}
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={busy}>{busy ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
    </Modal>
  );
}

function defaults(kind: FinanceFormKind, name: string, account: FinanceRecord | null, _active: FinanceRecord[]): string | number | null {
  const d = today();
  if (name === "date") return d;
  if (kind === "settings") return ({ expenses: 0, reserve: 0, emergency: 0, targetMonths: 3, debtPercent: 80, strategy: "avalanche" } as Record<string, string | number>)[name] ?? null;
  if (kind === "debt" && name === "type") return "card";
  if (kind === "debt" && name === "balance") return 0;
  if (kind === "receivable" && name === "balance") return 0;
  if (kind === "income" && name === "source") return "Sueldo";
  if (kind === "schedule") {
    if (name === "installments") return 1;
    if (name === "paid_before") return 0;
    if (name === "first_due") return account?.data.due || d;
    if (name === "tea") return account?.data.tea ?? null;
    if (name === "name") return account?.data.name ?? null;
    if (name === "amount") return account?.data.balance ?? null;
  }
  return null;
}

function buildSpecs(kind: FinanceFormKind, account: FinanceRecord | null, edit: FinanceRecord | null, active: FinanceRecord[]) {
  const d = today();
  const fields: Spec[] = [];
  let title = "",
    help = "";
  if (kind === "income") {
    title = edit ? "Editar ingreso" : "Registrar ingreso";
    fields.push(
      { name: "name", label: "Descripción o fuente", required: true },
      { name: "amount", label: "Monto recibido (S/)", ...MONEY, min: "0.01", required: true },
      { name: "date", label: "Fecha de cobro", type: "date", required: true, max: d },
      { name: "source", label: "Tipo de ingreso", type: "select", options: [["Sueldo", "Sueldo"], ["Servicios", "Servicios / honorarios"], ["Ventas", "Ventas"], ["Otros", "Otros"]] },
    );
    help = "Solo dinero ganado y recibido. Los préstamos y devoluciones se registran en sus cuentas.";
  }
  if (kind === "debt" || kind === "receivable") {
    const debt = kind === "debt";
    title = edit ? "Editar cuenta" : debt ? "Agregar tarjeta, préstamo o deuda" : "Agregar dinero por cobrar";
    fields.push({ name: "name", label: debt ? "Alias (ej. Visa BCP)" : "Persona o entidad", required: true });
    if (debt) fields.push({ name: "type", label: "Tipo", type: "select", options: [["card", "Tarjeta de crédito"], ["loan", "Préstamo recibido"], ["other", "Otra deuda"]] });
    fields.push(
      { name: "balance", label: "Saldo pendiente hoy (S/)", ...MONEY, required: true },
      { name: "date", label: "Fecha de ese saldo", type: "date", required: true, max: d },
      { name: "minimum", label: debt ? "Pago mínimo o cuota mensual (S/)" : "Cuota acordada (S/)", ...MONEY, hint: "Opcional" },
      { name: "due", label: "Próximo vencimiento", type: "date", hint: "Opcional" },
      { name: "tea", label: "TEA %", type: "number", min: "0", max: "2000", step: "0.01", hint: "0 si no cobra intereses" },
    );
    if (debt)
      fields.push(
        { name: "limit", label: "Línea de crédito (S/)", ...MONEY, hint: "Solo tarjetas" },
        { name: "cut", label: "Día de corte", type: "number", min: "1", max: "31", step: "1", hint: "Solo tarjetas" },
        { name: "payment_day", label: "Día de pago", type: "number", min: "1", max: "31", step: "1", hint: "Solo tarjetas" },
        { name: "monthly_budget", label: "Presupuesto mensual para esta deuda (S/)", ...MONEY, hint: "Opcional" },
        { name: "monthly_base", label: "Otros cargos mensuales fijos (S/)", ...MONEY, hint: "Opcional" },
      );
    help = "El saldo inicial no se cuenta como gasto ni ingreso. Con día de corte y pago, cada compra con esta tarjeta se programa automáticamente.";
  }
  if (["payment", "disbursement", "charge"].includes(kind) && account) {
    const isDebt = account.kind === "debt";
    title =
      kind === "payment" ? (isDebt ? "Registrar pago" : "Registrar cobro") : kind === "disbursement" ? (isDebt ? "Dinero recibido del préstamo" : "Dinero prestado") : "Cargo adicional";
    fields.push({ name: "amount", label: kind === "charge" ? "Cargo que aumenta la deuda (S/)" : "Importe total (S/)", ...MONEY, min: "0.01", required: true });
    if (kind === "payment") fields.push({ name: "principal", label: "Parte que va a capital (S/)", ...MONEY, hint: "Mira tu voucher; vacío si no lo sabes" });
    fields.push({ name: "date", label: "Fecha", type: "date", required: true, max: d, min: account.data.date });
    if (kind === "payment" && isDebt) {
      const plans = active.filter((r) => r.kind === "charge" && r.data.schedule_only && r.data.debt_id === account.id);
      if (plans.length)
        fields.push({
          name: "schedule_id",
          label: "Aplicar a",
          type: "select",
          wide: true,
          options: [["", "Pendiente de asignar"], ...plans.map((p) => [p.id, p.data.name] as [string, string]), ["__other__", "Otro saldo (sin cronograma)"]],
        });
    }
    help = kind === "payment" ? "El capital es lo que reduce tu saldo; el resto son intereses o comisiones." : "";
  }
  if (kind === "schedule" && account) {
    const isCard = account.data.type === "card";
    title = isCard ? "Cuotas de una compra" : "Cronograma del préstamo";
    if (isCard) {
      const used = new Set(active.filter((r) => r.data.schedule_only && r.id !== edit?.id).map((r) => r.data.expense_id));
      const purchases = engine.myExpenses().filter((e) => e.credit_id === account.id && !used.has(e.id));
      fields.push({
        name: "expense_id",
        label: "Compra a programar",
        type: "select",
        wide: true,
        required: true,
        options: purchases.map((e) => [e.id, `${e.date} · ${e.merchant} · ${money(e.amount, e.currency ?? "PEN")}`] as [string, string]),
      });
    }
    fields.push({ name: "name", label: "Nombre", required: true });
    if (!isCard) fields.push({ name: "amount", label: "Capital original (S/)", ...MONEY, min: "0.01", required: true });
    fields.push(
      { name: "installments", label: "Número de cuotas", type: "number", min: "1", max: "360", step: "1", required: true },
      { name: "paid_before", label: "Cuotas ya pagadas antes", type: "number", min: "0", max: "359", step: "1", required: true },
      { name: "first_due", label: "Vencimiento de la cuota 1", type: "date", required: true },
      { name: "tea", label: "TEA % (0 = sin intereses)", type: "number", min: "0", max: "2000", step: "0.01" },
      { name: "installment_amount", label: "Cuota indicada por el banco (S/)", ...MONEY, hint: "Opcional, tiene prioridad sobre la TEA" },
    );
    help = "No agrega deuda nueva ni duplica el gasto: solo reparte el pago en el tiempo.";
  }
  if (kind === "settings") {
    title = "Tu presupuesto y estrategia";
    fields.push(
      { name: "income", label: "Ingreso mensual esperado (S/)", ...MONEY, hint: "Vacío = usar ingresos cobrados" },
      { name: "expenses", label: "Presupuesto de gastos efectivo/débito (S/)", ...MONEY, required: true },
      { name: "reserve", label: "Ahorro mensual para imprevistos (S/)", ...MONEY, required: true },
      { name: "emergency", label: "Fondo de emergencia actual (S/)", ...MONEY, required: true },
      { name: "targetMonths", label: "Meta: meses de gastos ahorrados", type: "number", min: "0", max: "24", step: "1", required: true },
      { name: "debtPercent", label: "% del excedente para pagar deudas", type: "number", min: "0", max: "100", step: "1", required: true },
      { name: "strategy", label: "Orden para pagar deudas", type: "select", wide: true, options: [["avalanche", "Avalancha: primero la de mayor interés (ahorras más)"], ["snowball", "Bola de nieve: primero la de menor saldo (motiva más)"]] },
    );
    help = "Este presupuesto aplica a la moneda seleccionada arriba. Soles y dólares se calculan por separado.";
  }
  if (kind !== "settings") fields.push({ name: "note", label: "Nota (opcional)", wide: true });
  return { title, help, fields };
}
