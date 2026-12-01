"use strict";
// BAP Asesor: cálculos deterministas que alimentan al asesor con IA.
// La IA nunca calcula: solo explica las cifras que produce este módulo y finance-model.js.
// Se usa en el navegador (puntaje gratuito y demo), en la Edge Function y en las pruebas de Node.
(function (root) {
  const n = (v) => Number(v) || 0;
  const round = (v) => Math.round(n(v) * 100) / 100;
  const ESSENTIAL = ["Alimentación", "Transporte", "Hogar", "Salud", "Educación", "Servicios"];
  const cur = (e) => (e && e.currency === "USD" ? "USD" : "PEN");
  function shift(period, delta) {
    const [y, m] = period.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    return d.toISOString().slice(0, 7);
  }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (v, bad, good, max) => {
    if (bad === good) return max;
    const t = clamp((v - bad) / (good - bad), 0, 1);
    return Math.round(t * max);
  };

  /** Puntaje 0–100 con factores explicables. */
  function score(s) {
    const f = [];
    const income = s.income;
    // 1. Flujo del mes (25)
    let p = 0,
      note = "";
    if (income <= 0) note = "Sin ingresos registrados este mes.";
    else if (s.plan.deficit > 0) note = "El presupuesto no alcanza para todos los gastos y pagos.";
    else {
      const r = s.plan.available / income;
      p = lerp(r, 0, 0.2, 25);
      note = `Te sobra el ${Math.round(r * 100)}% del ingreso después de gastos y deudas.`;
    }
    f.push({ key: "flow", name: "Flujo del mes", points: p, max: 25, note });
    // 2. Carga de deuda (25)
    if (!s.debts.length) f.push({ key: "debt", name: "Carga de deudas", points: 25, max: 25, note: "No tienes deudas registradas." });
    else if (s.debtRatio == null) f.push({ key: "debt", name: "Carga de deudas", points: 8, max: 25, note: "Registra tus ingresos para medir tu carga de deudas." });
    else
      f.push({
        key: "debt",
        name: "Carga de deudas",
        points: lerp(s.debtRatio, 0.5, 0.15, 25),
        max: 25,
        note: `Tus cuotas usan el ${Math.round(s.debtRatio * 100)}% de tu ingreso (lo sano es menos de 30%).`,
      });
    // 3. Fondo de emergencia (20)
    const e = s.emergency;
    f.push({
      key: "emergency",
      name: "Fondo de emergencia",
      points: e.target > 0 ? lerp(e.have / e.target, 0, 1, 20) : e.have > 0 ? 20 : 0,
      max: 20,
      note: e.target > 0 ? `Tienes ${e.monthsCovered} de ${e.targetMonths} meses de gastos esenciales ahorrados.` : "Define tu fondo de emergencia en tu presupuesto.",
    });
    // 4. Pagos al día (15)
    const late = s.debts.filter((d) => d.overdue);
    f.push({ key: "late", name: "Pagos al día", points: late.length ? 0 : 15, max: 15, note: late.length ? `${late.length} deuda(s) con pagos vencidos.` : "Sin pagos vencidos registrados." });
    // 5. Uso de tarjetas (10)
    const cards = s.debts.filter((d) => d.type === "card" && d.limit > 0);
    const util = cards.length ? cards.reduce((a, d) => a + d.balance, 0) / cards.reduce((a, d) => a + d.limit, 0) : null;
    f.push({
      key: "cards",
      name: "Uso de tarjetas",
      points: util == null ? 10 : lerp(util, 0.9, 0.3, 10),
      max: 10,
      note: util == null ? "Sin línea de tarjeta registrada." : `Usas el ${Math.round(util * 100)}% de tu línea de crédito (ideal: menos de 30%).`,
    });
    // 6. Datos completos (5)
    f.push({
      key: "data",
      name: "Plan completo",
      points: s.plan.planReady ? 5 : s.plan.hasBudget ? 3 : 0,
      max: 5,
      note: s.plan.planReady ? "Tu presupuesto tiene todos los datos." : "Completa tu presupuesto y deudas para un plan exacto.",
    });
    const hasData = s.income > 0 || s.spending.thisMonth > 0 || s.debts.length > 0;
    if (!hasData) return { value: 0, grade: "Sin datos", factors: f.map((x) => ({ ...x, points: 0 })) };
    const value = f.reduce((a, x) => a + x.points, 0);
    const grade = value >= 80 ? "Excelente" : value >= 65 ? "Buena" : value >= 45 ? "En construcción" : "En riesgo";
    return { value, grade, factors: f };
  }

  /**
   * Resumen compacto y anónimo de la situación del mes (sin nombres de comercios, notas ni fotos).
   * @param {{analysis:any, expenses:any[], period:string, currency:"PEN"|"USD", model:any}} input
   */
  function buildSnapshot({ analysis: a, expenses, period, currency, model }) {
    const mine = expenses.filter((e) => !e.deleted && cur(e) === currency);
    const sumMonth = (m, filter = () => true) => round(mine.filter((e) => e.date.slice(0, 7) === m && filter(e)).reduce((t, e) => t + n(e.amount), 0));
    const prev = [1, 2, 3].map((k) => shift(period, -k));
    const cats = {};
    for (const e of mine) {
      const m = e.date.slice(0, 7);
      if (m !== period && !prev.includes(m)) continue;
      const c = (cats[e.category] ||= { name: e.category, amount: 0, prev: 0 });
      if (m === period) c.amount += n(e.amount);
      else c.prev += n(e.amount);
    }
    const byCategory = Object.values(cats)
      .map((c) => ({
        name: c.name,
        essential: ESSENTIAL.includes(c.name),
        amount: round(c.amount),
        average3: round(c.prev / 3),
        changePct: c.prev > 0 ? Math.round(((c.amount - c.prev / 3) / (c.prev / 3)) * 100) : null,
      }))
      .sort((x, y) => y.amount - x.amount || y.average3 - x.average3)
      .slice(0, 8);
    const spent = sumMonth(period);
    const avg3 = round(prev.reduce((t, m) => t + sumMonth(m), 0) / 3);
    const essentialMonthly = round(
      Math.max(
        sumMonth(period, (e) => ESSENTIAL.includes(e.category)),
        prev.reduce((t, m) => t + sumMonth(m, (e) => ESSENTIAL.includes(e.category)), 0) / 3,
      ),
    );
    const income = round(a.incomeBase);
    const extraBy = Object.fromEntries((a.allocations || []).map((x) => [x.id, x.extra]));
    const debts = (a.debts || [])
      .filter((d) => d.balance > 0 || d.remaining > 0)
      .map((d) => {
        const now = model.project(d, 0);
        const faster = extraBy[d.id] ? model.project(d, extraBy[d.id]) : null;
        return {
          name: d.data.name,
          type: d.data.type || "other",
          balance: round(d.balance),
          tea: d.data.tea ?? null,
          minimum: d.data.minimum ?? null,
          dueThisMonth: round(d.remaining),
          overdue: !!d.overdue,
          limit: n(d.data.limit),
          extraSuggested: round(extraBy[d.id] || 0),
          payoffMonths: now.status === "estimated" ? now.months : null,
          payoffInterest: now.status === "estimated" ? now.interest : null,
          payoffMonthsWithExtra: faster?.status === "estimated" ? faster.months : null,
          interestSaved: now.status === "estimated" && faster?.status === "estimated" ? round(now.interest - faster.interest) : null,
          projection: now.status,
        };
      });
    const debtMonthly = round((a.debts || []).reduce((t, d) => t + n(d.required), 0));
    const settings = a.settings || {};
    const targetMonths = n(settings.targetMonths ?? 3);
    const have = n(settings.emergency);
    const target = round(essentialMonthly * targetMonths);
    const gap = Math.max(0, target - have);
    // Recortes sugeridos: 20% de cada categoría no esencial con gasto este mes.
    const cuts = byCategory
      .filter((c) => !c.essential && c.amount > 0)
      .map((c) => ({ category: c.name, current: c.amount, suggested: round(c.amount * 0.8), saving: round(c.amount * 0.2) }));
    const snap = {
      period,
      currency,
      income,
      incomeIsScenario: settings.income != null,
      earnedThisMonth: round(a.earned),
      spending: {
        thisMonth: spent,
        average3Months: avg3,
        cashOrDebit: round(a.cashExpenses),
        withCreditCards: round(a.purchases - a.cashExpenses),
        essentialMonthly,
        byCategory,
      },
      debts,
      totalDebt: round(a.totalDebt),
      debtMonthly,
      debtRatio: a.ratio == null ? null : Math.round(a.ratio * 1000) / 1000,
      receivables: (a.receivables || []).filter((r) => r.balance > 0).map((r) => ({ name: r.data.name, balance: round(r.balance) })),
      plan: {
        hasBudget: settings.expenses != null,
        budgetCashOrDebit: round(a.cashBudget),
        debtPaymentsMade: round(a.payments),
        debtPaymentsPending: round(a.pending),
        reserve: round(a.reserve),
        surplus: round(a.surplus),
        available: round(n(a.surplus) + n(a.reserve)),
        deficit: round(a.deficit),
        extraToDebts: round(a.extra),
        savings: round(a.savings),
        strategy: settings.strategy || "avalanche",
        planReady: !!a.planReady,
        warnings: (a.warnings || []).slice(0, 6),
      },
      emergency: {
        have: round(have),
        targetMonths,
        target,
        gap: round(gap),
        monthsCovered: essentialMonthly > 0 ? Math.round((have / essentialMonthly) * 10) / 10 : 0,
        monthlyToReachIn12: round(gap / 12),
      },
      rule503020: income > 0 ? { needs: round(income * 0.5), wants: round(income * 0.3), savingsAndDebt: round(income * 0.2) } : null,
      cuts,
      cutsTotal: round(cuts.reduce((t, c) => t + c.saving, 0)),
    };
    snap.investReady = !snap.plan.deficit && !debts.some((d) => n(d.tea) >= 20 || d.overdue) && snap.emergency.gap === 0 && have > 0;
    snap.score = score(snap);
    return snap;
  }

  const NON_MONEY = new Set(["changePct", "debtRatio", "tea", "payoffMonths", "payoffMonthsWithExtra", "targetMonths", "monthsCovered", "value", "points", "max"]);
  /** Todas las cifras monetarias que la IA puede citar. */
  function allowedFigures(snap) {
    const out = new Set([0]);
    const walk = (v, key = "") => {
      if (typeof v === "number" && Number.isFinite(v) && !NON_MONEY.has(key)) out.add(round(v));
      else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
    };
    walk(snap);
    return [...out];
  }

  /** Montos con S/ o US$ en el texto que no salen de las cifras permitidas. */
  function unsupportedFigures(text, snap) {
    const allowed = allowedFigures(snap);
    const bad = [];
    const re = /(S\/|US\$|\$)\s?(\d{1,3}(?:[,\s]\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/g;
    let m;
    while ((m = re.exec(text))) {
      const v = Number(m[2].replace(/[,\s]/g, ""));
      if (!Number.isFinite(v)) continue;
      const ok = allowed.some((x) => Math.abs(x - v) <= Math.max(1, Math.abs(x) * 0.01));
      if (!ok) bad.push(m[0]);
    }
    return [...new Set(bad)];
  }

  /** Plan de ejemplo sin IA (demo y respaldo cuando el servicio no está disponible). */
  function templatePlan(s, monthName) {
    const sym = s.currency === "USD" ? "US$" : "S/";
    const f = (v) => `${sym} ${round(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const lines = [];
    lines.push(`## Tu mes en una frase`);
    lines.push(
      s.plan.deficit > 0
        ? `Este mes tus compromisos superan tus ingresos por ${f(s.plan.deficit)}: la prioridad es recortar y no endeudarte más.`
        : `Tu puntaje es ${s.score.value}/100 (${s.score.grade}) y puedes destinar ${f(s.plan.available)} a ahorro y deudas.`,
    );
    lines.push(`## Diagnóstico`);
    lines.push(`- Ingreso considerado: ${f(s.income)}. Gastos del mes: ${f(s.spending.thisMonth)} (promedio de 3 meses: ${f(s.spending.average3Months)}).`);
    if (s.debts.length) lines.push(`- Deuda total: ${f(s.totalDebt)}; cuotas del mes: ${f(s.debtMonthly)}.`);
    lines.push(`- Fondo de emergencia: ${f(s.emergency.have)} de ${f(s.emergency.target)}.`);
    lines.push(`## Tu plan para ${monthName}`);
    if (s.rule503020) lines.push(`- Referencia 50/30/20: necesidades ${f(s.rule503020.needs)}, gustos ${f(s.rule503020.wants)}, ahorro y deudas ${f(s.rule503020.savingsAndDebt)}.`);
    lines.push(`- Gastos con efectivo o débito: hasta ${f(s.plan.budgetCashOrDebit)}.`);
    lines.push(`- Reserva para imprevistos: ${f(s.plan.reserve)}.`);
    if (s.plan.extraToDebts > 0) lines.push(`- Abono extra a deudas: ${f(s.plan.extraToDebts)}.`);
    if (s.plan.savings > 0) lines.push(`- Ahorro para metas: ${f(s.plan.savings)}.`);
    const target = s.debts.find((d) => d.extraSuggested > 0);
    if (target) {
      lines.push(`## Deudas`);
      lines.push(
        `Paga primero **${target.name}**: con ${f(target.extraSuggested)} extra al mes${target.payoffMonthsWithExtra ? ` terminas en ${target.payoffMonthsWithExtra} meses` : ""}${target.interestSaved ? ` y ahorras ${f(target.interestSaved)} en intereses` : ""}.`,
      );
    }
    lines.push(`## 3 acciones para esta semana`);
    const acts = [];
    if (s.cuts[0]) acts.push(`Baja ${s.cuts[0].category} de ${f(s.cuts[0].current)} a ${f(s.cuts[0].suggested)} y ahorra ${f(s.cuts[0].saving)}.`);
    if (s.emergency.gap > 0) acts.push(`Separa ${f(s.emergency.monthlyToReachIn12)} al mes para completar tu fondo de emergencia en un año.`);
    if (s.debts.some((d) => d.overdue)) acts.push(`Ponte al día con los pagos vencidos antes de cualquier abono extra.`);
    acts.push(`Registra todos tus gastos de la semana para que el próximo plan sea más preciso.`);
    acts.slice(0, 3).forEach((x, i) => lines.push(`${i + 1}. ${x}`));
    return lines.join("\n\n");
  }

  const api = { score, buildSnapshot, allowedFigures, unsupportedFigures, templatePlan, shift };
  root.BAP_ADVISOR_MODEL = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
