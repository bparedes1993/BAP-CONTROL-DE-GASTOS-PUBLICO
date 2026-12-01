import type { Currency } from "./types";

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const thisMonth = () => today().slice(0, 7);

const fmtCache = new Map<string, Intl.NumberFormat>();
export function money(v: unknown, currency: Currency = "PEN", compact = false) {
  const key = currency + compact;
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat("es-PE", {
      style: "currency",
      currency,
      ...(compact ? { notation: "compact", maximumFractionDigits: 1 } : {}),
    });
    fmtCache.set(key, f);
  }
  return f.format(Number(v) || 0);
}

export const pen = (v: unknown) => money(v, "PEN");

export function dateLabel(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!iso) return "—";
  const d = iso.length === 10 ? new Date(iso + "T12:00:00") : new Date(iso);
  return d.toLocaleDateString("es-PE", { timeZone: "America/Lima", ...opts });
}

export function monthLabel(period: string) {
  const d = new Date(period + "-15T12:00:00");
  const s = d.toLocaleDateString("es-PE", { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function shiftMonth(period: string, delta: number) {
  const [y, m] = period.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export const normalize = (v: unknown) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase();

export function daysUntil(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return 0;
  return Math.max(0, Math.ceil((Date.parse(iso) - now) / 864e5));
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}

export const CATEGORIES: { name: string; icon: string; color: string }[] = [
  { name: "Alimentación", icon: "🛒", color: "#14b87a" },
  { name: "Transporte", icon: "🚌", color: "#3b82f6" },
  { name: "Hogar", icon: "🏠", color: "#f59e0b" },
  { name: "Salud", icon: "💊", color: "#ef4444" },
  { name: "Educación", icon: "🎓", color: "#8b5cf6" },
  { name: "Servicios", icon: "💡", color: "#06b6d4" },
  { name: "Ocio", icon: "🎬", color: "#ec4899" },
  { name: "Otros", icon: "📦", color: "#64748b" },
];
export const PAYMENTS = [
  "Tarjeta de débito",
  "Tarjeta de crédito",
  "Tarjeta",
  "Efectivo",
  "Yape / Plin",
  "Transferencia",
  "Otro",
];
export const categoryMeta = (name: string) =>
  CATEGORIES.find((c) => c.name === name) || { name, icon: "📦", color: "#64748b" };
