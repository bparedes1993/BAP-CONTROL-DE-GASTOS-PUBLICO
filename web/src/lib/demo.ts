import type { Expense, FinanceRecord } from "./types";

// Datos ficticios para la demostración (base separada, nunca se sincroniza).
const pad = (n: number) => String(n).padStart(2, "0");
function dayOf(offsetMonths: number, day: number) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const max = offsetMonths === 0 ? Math.min(now.getDate(), last) : last;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(Math.min(day, max))}`;
}
const stamp = () => new Date().toISOString();
const CARD = "d0000000-0000-4000-8000-0000000000c1";
const LOAN = "d0000000-0000-4000-8000-0000000000c2";

export function demoFinance(): FinanceRecord[] {
  const base = (id: string, kind: FinanceRecord["kind"], data: FinanceRecord["data"]): FinanceRecord => ({
    id, kind, data: { currency: "PEN", ...data }, owner_id: null, updated_at: stamp(), deleted: false, dirty: false,
  });
  return [
    base("00000000-0000-4000-8000-000000000001", "settings", {
      income: null, expenses: 2200, reserve: 300, emergency: 1500, targetMonths: 3, debtPercent: 70, strategy: "avalanche",
    }),
    base("d0000000-0000-4000-8000-0000000000a1", "income", { name: "Sueldo", amount: 4200, date: dayOf(0, 1), source: "Sueldo" }),
    base("d0000000-0000-4000-8000-0000000000a2", "income", { name: "Proyecto freelance", amount: 850, date: dayOf(0, 1), source: "Servicios" }),
    base("d0000000-0000-4000-8000-0000000000a3", "income", { name: "Sueldo", amount: 4200, date: dayOf(-1, 1), source: "Sueldo" }),
    base(CARD, "debt", {
      name: "Visa Oro", type: "card", balance: 1250, date: dayOf(-2, 1), minimum: 180, tea: 64.5, limit: 6000, cut: 20, payment_day: 10,
    }),
    base(LOAN, "debt", { name: "Préstamo personal", type: "loan", balance: 6800, date: dayOf(-2, 1), minimum: 520, tea: 22.9, due: dayOf(1, 15) }),
    base("d0000000-0000-4000-8000-0000000000b1", "receivable", { name: "Préstamo a Carlos", balance: 400, date: dayOf(-1, 1), minimum: 100 }),
  ];
}

const ITEMS: [number, number, string, string, string, number, boolean?][] = [
  [0, 1, "Plaza Vea", "Alimentación", "Tarjeta de débito", 186.4],
  [0, 1, "Uber", "Transporte", "Yape / Plin", 18.5],
  [0, 1, "Luz del Sur", "Servicios", "Transferencia", 96.2],
  [0, 1, "Netflix", "Ocio", "Tarjeta de crédito", 44.9, true],
  [0, 1, "Inkafarma", "Salud", "Efectivo", 32.0],
  [0, 1, "Tambo", "Alimentación", "Yape / Plin", 12.8],
  [0, 1, "Metropolitano", "Transporte", "Efectivo", 10.0],
  [0, 1, "Sodimac", "Hogar", "Tarjeta de crédito", 239.9, true],
  [0, 1, "Wong", "Alimentación", "Tarjeta de crédito", 312.6, true],
  [0, 1, "Movistar internet", "Servicios", "Transferencia", 109.0],
  [0, 1, "Cineplanet", "Ocio", "Yape / Plin", 58.0],
  [0, 1, "Curso online", "Educación", "Tarjeta de crédito", 129.0, true],
  [-1, 3, "Plaza Vea", "Alimentación", "Tarjeta de débito", 402.3],
  [-1, 6, "Sedapal", "Servicios", "Transferencia", 64.1],
  [-1, 9, "Grifo Primax", "Transporte", "Tarjeta de crédito", 150.0, true],
  [-1, 12, "Clínica", "Salud", "Tarjeta de débito", 180.0],
  [-1, 15, "Promart", "Hogar", "Efectivo", 88.5],
  [-1, 18, "Restaurante", "Ocio", "Tarjeta de crédito", 136.0, true],
  [-1, 22, "Mercado", "Alimentación", "Efectivo", 145.7],
  [-1, 26, "Librería", "Educación", "Yape / Plin", 45.0],
  [-2, 5, "Plaza Vea", "Alimentación", "Tarjeta de débito", 365.0],
  [-2, 14, "Luz del Sur", "Servicios", "Transferencia", 102.4],
  [-2, 21, "Uber", "Transporte", "Yape / Plin", 96.0],
];

export function demoExpenses(_finance: FinanceRecord[]): Expense[] {
  const now = new Date();
  return ITEMS.map(([m, d, merchant, category, payment, amount, credit], i) => {
    // Repartir los gastos del mes actual entre los días transcurridos.
    const day = m === 0 ? Math.max(1, Math.round(((i + 1) / 12) * now.getDate())) : d;
    return {
      id: `e0000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      owner_id: null,
      date: dayOf(m, day),
      amount,
      currency: "PEN" as const,
      merchant,
      category,
      payment,
      note: "",
      photo: "",
      created: stamp(),
      updated_at: stamp(),
      deleted: false,
      dirty: false,
      credit_id: credit ? CARD : null,
    };
  });
}
