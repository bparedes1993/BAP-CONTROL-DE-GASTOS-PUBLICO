// Precios públicos mostrados en la página de venta.
// El cobro real usa los precios guardados en Supabase (tabla bap_plans, editable desde Administración).
// Si cambias precios en Administración, actualiza también estos valores.
export const PRICING = {
  trialDays: 14,
  monthly: 9.9,
  annual: 79,
  plusMonthly: 19.9,
  plusAnnual: 169,
};
/** BAP Plus (asesor con IA) visible solo si config.js tiene aiAdvisor: true. */
export const plusEnabled = () => !!(window as unknown as { BAP_CLOUD_CONFIG?: { aiAdvisor?: boolean } }).BAP_CLOUD_CONFIG?.aiAdvisor;
export const annualMonthly = Math.round((PRICING.annual / 12) * 100) / 100;
export const annualSaving = Math.round((1 - PRICING.annual / (PRICING.monthly * 12)) * 100);
