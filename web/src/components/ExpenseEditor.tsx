import { useEffect, useRef, useState } from "react";
import { AccessError, engine } from "../lib/engine";
import { useEngine } from "../lib/hooks";
import { CATEGORIES, PAYMENTS, money, today } from "../lib/format";
import type { Currency, Expense } from "../lib/types";
import { Model } from "../lib/legacy";
import { Field, Modal, attempt, confirmDialog } from "./ui";

const TESSERACT = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";

export function ExpenseEditor({ open, expense, onClose }: { open: boolean; expense: Expense | null; onClose: () => void }) {
  const s = useEngine();
  const [form, setForm] = useState(() => blank(s.currency));
  const [busy, setBusy] = useState(false);
  const [ocr, setOcr] = useState("");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setError("");
    setOcr("");
    setForm(
      expense
        ? {
            date: expense.date,
            amount: String(expense.amount),
            currency: (expense.currency ?? "PEN") as Currency,
            merchant: expense.merchant,
            category: expense.category,
            payment: expense.payment,
            note: expense.note || "",
            photo: expense.photo || "",
            credit_id: expense.credit_id || "",
          }
        : blank(engine.state.currency),
    );
    setTimeout(() => amountRef.current?.focus(), 60);
  }, [open, expense]);

  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const cards = engine.cards(form.currency);
  const isCredit = form.payment === "Tarjeta de crédito";

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    try {
      set({ photo: await compress(file) });
      setOcr("Foto lista. Puedes leerla automáticamente.");
    } catch (e) {
      setError((e as Error).message || "No se pudo procesar la imagen.");
    }
  }

  async function scan() {
    if (!form.photo) return;
    if (!navigator.onLine) return setOcr("La lectura automática necesita internet.");
    setOcr("Preparando lector…");
    try {
      await loadScript(TESSERACT);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const T = (window as any).Tesseract;
      const worker = await T.createWorker("spa+eng", 1, {
        logger: (m: { status: string; progress: number }) => {
          if (m.status === "recognizing text") setOcr(`Leyendo boleta… ${Math.round(m.progress * 100)}%`);
        },
      });
      try {
        const result = await worker.recognize(form.photo);
        const parsed = parseReceipt(result.data.text);
        set({
          ...(parsed.date ? { date: parsed.date } : {}),
          ...(parsed.merchant && !form.merchant ? { merchant: parsed.merchant } : {}),
          ...(parsed.amount ? { amount: parsed.amount } : {}),
        });
        setOcr(parsed.amount || parsed.date ? "✓ Lectura lista: revisa fecha, comercio y monto." : "No encontramos el total. Complétalo manualmente.");
      } finally {
        await worker.terminate();
      }
    } catch {
      setOcr("No se pudo leer la boleta. Ingresa los datos manualmente.");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { scheduleNotice } = await engine.saveExpense({
        id: expense?.id,
        date: form.date,
        amount: Number(form.amount),
        currency: form.currency,
        merchant: form.merchant,
        category: form.category,
        payment: form.payment,
        note: form.note,
        photo: form.photo,
        credit_id: isCredit ? form.credit_id || null : null,
      });
      engine.notify(scheduleNotice || (expense ? "Gasto actualizado." : "Gasto guardado."), "ok");
      onClose();
    } catch (err) {
      if (err instanceof AccessError) {
        engine.notify(err.message);
        onClose();
      } else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!expense) return;
    if (!(await confirmDialog({ title: "¿Eliminar este gasto?", text: "Podrás recuperarlo desde Reportes → Papelera.", ok: "Eliminar", danger: true }))) return;
    if (await attempt(() => engine.deleteExpense(expense.id), "Gasto eliminado.")) onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title={expense ? "Editar gasto" : "Nuevo gasto"} eyebrow={expense ? "EDITAR REGISTRO" : "REGISTRO RÁPIDO"}>
      <form className="form expense-form" onSubmit={submit}>
        <div className="amount-row">
          <div className="seg small" role="group" aria-label="Moneda del gasto">
            {(["PEN", "USD"] as Currency[]).map((c) => (
              <button type="button" key={c} className={form.currency === c ? "on" : ""} disabled={!!expense} onClick={() => set({ currency: c, credit_id: "" })}>
                {c === "PEN" ? "S/" : "US$"}
              </button>
            ))}
          </div>
          <input
            ref={amountRef}
            className="amount-input"
            type="number"
            inputMode="decimal"
            min="0.01"
            max="999999999"
            step="0.01"
            required
            placeholder="0.00"
            aria-label="Monto"
            value={form.amount}
            onChange={(e) => set({ amount: e.target.value })}
          />
        </div>

        <div className="chips" role="radiogroup" aria-label="Categoría">
          {CATEGORIES.map((c) => (
            <button
              type="button"
              key={c.name}
              role="radio"
              aria-checked={form.category === c.name}
              className={"chip" + (form.category === c.name ? " on" : "")}
              style={form.category === c.name ? { borderColor: c.color, background: c.color + "1a" } : undefined}
              onClick={() => set({ category: c.name })}
            >
              <span>{c.icon}</span>
              {c.name}
            </button>
          ))}
        </div>

        <div className="grid2">
          <Field label="Comercio o descripción">
            <input required maxLength={100} placeholder="Ej. Plaza Vea" value={form.merchant} onChange={(e) => set({ merchant: e.target.value })} list="merchants" />
          </Field>
          <Field label="Fecha">
            <input type="date" required max={today()} value={form.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <Field label="Método de pago">
            <select value={form.payment} onChange={(e) => set({ payment: e.target.value })}>
              {PAYMENTS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
          {isCredit ? (
            <Field label="¿Con qué tarjeta?" hint={cards.length ? "Actualiza la deuda y programa el pago." : "Registra tus tarjetas en Finanzas para controlar su deuda."}>
              <select value={form.credit_id} onChange={(e) => set({ credit_id: e.target.value })} disabled={!cards.length}>
                <option value="">{cards.length ? "Elige una tarjeta" : "Sin tarjetas registradas"}</option>
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.data.name} · {Model.currency(c.data)}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Nota (opcional)">
              <input maxLength={200} value={form.note} onChange={(e) => set({ note: e.target.value })} />
            </Field>
          )}
          {isCredit && (
            <Field label="Nota (opcional)" wide>
              <input maxLength={200} value={form.note} onChange={(e) => set({ note: e.target.value })} />
            </Field>
          )}
        </div>
        <datalist id="merchants">
          {[...new Set(s.expenses.filter((x) => !x.deleted).map((x) => x.merchant))].slice(0, 60).map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>

        <div className="photo-box">
          {form.photo ? (
            <img src={form.photo} alt="Comprobante" />
          ) : (
            <div className="photo-placeholder">🧾</div>
          )}
          <div className="photo-actions">
            <strong>{form.photo ? "Comprobante adjunto" : "¿Tienes la boleta?"}</strong>
            <small>{ocr || "Toma una foto y BAP puede leer el total por ti."}</small>
            <div className="row">
              <button type="button" className="btn ghost sm" onClick={() => fileRef.current?.click()}>
                📷 {form.photo ? "Cambiar" : "Foto / archivo"}
              </button>
              {form.photo && (
                <>
                  <button type="button" className="btn ghost sm" onClick={scan}>✨ Leer boleta</button>
                  <button type="button" className="btn link sm" onClick={() => { set({ photo: "" }); setOcr(""); }}>Quitar</button>
                </>
              )}
            </div>
          </div>
          <input ref={fileRef} hidden type="file" accept="image/*" capture="environment" onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
        </div>

        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          {expense && (
            <button type="button" className="btn danger-ghost" onClick={remove}>Eliminar</button>
          )}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={busy}>
            {busy ? "Guardando…" : expense ? "Guardar cambios" : `Guardar ${form.amount ? money(form.amount, form.currency) : "gasto"}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function blank(currency: Currency) {
  return {
    date: today(),
    amount: "",
    currency,
    merchant: "",
    category: "Alimentación",
    payment: "Tarjeta de débito",
    note: "",
    photo: "",
    credit_id: "",
  };
}

async function compress(file: File) {
  const bitmap = await createImageBitmap(file);
  if (bitmap.width * bitmap.height > 40000000) {
    bitmap.close();
    throw Error("Imagen demasiado grande.");
  }
  const ratio = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * ratio);
  canvas.height = Math.round(bitmap.height * ratio);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let data = canvas.toDataURL("image/jpeg", 0.76);
  if (data.length > 1048576) data = canvas.toDataURL("image/jpeg", 0.45);
  if (data.length > 1048576) throw Error("La imagen supera el límite de 1 MB.");
  return data;
}

export function parseReceipt(text: string) {
  const out: { date?: string; merchant?: string; amount?: string } = {};
  const lines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const d = text.match(/\b(\d{2})[/.-](\d{2})[/.-](\d{4})\b/);
  if (d) {
    const day = `${d[3]}-${d[2]}-${d[1]}`;
    if (!Number.isNaN(Date.parse(day)) && new Date(`${day}T12:00:00`).getDate() === Number(d[1]) && day <= today()) out.date = day;
  }
  const merchant = lines.find((s) => s.length > 3 && !/RUC|BOLETA|FACTURA|\d{2}[/.-]\d{2}/i.test(s));
  if (merchant) out.merchant = merchant.slice(0, 100);
  const totals = lines.filter((s) => /\b(?:TOTAL(?:\s+A\s+PAGAR)?|IMPORTE\s+TOTAL)\b/i.test(s) && !/SUBTOTAL|IGV|DESCUENTO/i.test(s));
  const value = (totals.at(-1) || "").match(/\d{1,6}(?:[.,]\d{3})*[.,]\d{2}\b/g)?.at(-1);
  if (value) {
    const n = Number(value.includes(",") && value.lastIndexOf(",") > value.lastIndexOf(".") ? value.replaceAll(".", "").replace(",", ".") : value.replaceAll(",", ""));
    if (Number.isFinite(n) && n > 0) out.amount = n.toFixed(2);
  }
  return out;
}

function loadScript(src: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if ((window as any).Tesseract) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(Error("No se pudo descargar el lector de boletas."));
    document.head.append(s);
  });
}
