/*
 * Motor de datos de BAP Gastos v3.
 * Porta la lógica de app.js / finance.js / commercial.js (v2) sin cambiar el formato de datos:
 * mismas bases IndexedDB, tablas de Supabase, RPC y protocolo de sincronización incremental.
 * Los datos locales de la versión anterior se conservan al actualizar.
 */
import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import { Advisor, Backup, Model as M, Sync, Xlsx, config } from "./legacy";
import type { AccessSnapshot, AiPlan, AiStatus, CheckoutMethod, CloudUser, Currency, Expense, FinanceData, FinanceKind, FinanceRecord } from "./types";
import { download, monthLabel, thisMonth, today } from "./format";
import { demoExpenses, demoFinance } from "./demo";

export type Toast = { id: number; text: string; tone: "info" | "ok" | "error" };

export interface EngineState {
  ready: boolean;
  demo: boolean;
  configured: boolean;
  user: CloudUser | null;
  access: AccessSnapshot | null;
  accessLoading: boolean;
  accessError: boolean;
  expenses: Expense[];
  records: FinanceRecord[];
  currency: Currency;
  period: string;
  syncing: boolean;
  financeStatus: string;
  online: boolean;
  toasts: Toast[];
  authOpen: boolean;
  checkout: CheckoutMethod[] | null;
  ai: AiStatus | null;
  aiPlans: AiPlan[] | null;
}

const OWNER_KEY = "bap-gastos-owner";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function openDB(name: string, store: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const q = indexedDB.open(name, 1);
    q.onupgradeneeded = () => q.result.createObjectStore(store, { keyPath: "id" });
    q.onsuccess = () => resolve(q.result);
    q.onerror = () => reject(q.error);
  });
}
function getAll<T>(db: IDBDatabase, store: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const q = db.transaction(store).objectStore(store).getAll();
    q.onsuccess = () => resolve((q.result as { id: string }[]).filter((r) => !Sync.isMeta(r)) as T[]);
    q.onerror = () => reject(q.error);
  });
}
function removeRow(db: IDBDatabase, store: string, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => {};
  });
}

export class AccessError extends Error {}

class Engine {
  state: EngineState;
  private listeners = new Set<() => void>();
  private edb!: IDBDatabase;
  private fdb!: IDBDatabase;
  cloud: SupabaseClient | null = null;
  private clock = 0;
  private syncQueued = false;
  private financeBusy = false;
  private financeQueued = false;
  private autoRunning = false;
  private autoReadyOwner: string | null = null;
  private channels: RealtimeChannel[] = [];
  private realtimeTimer: ReturnType<typeof setTimeout> | undefined;
  private serverOffset = 0;
  private accessFlight: Promise<AccessSnapshot | null> | null = null;
  private registeredUser: string | null = null;
  private toastId = 0;
  private checkoutFetched = 0;

  constructor() {
    const demo = new URLSearchParams(location.search).get("demo") === "1" || location.hash.startsWith("#/demo");
    let currency: Currency = "PEN";
    try {
      if (localStorage.getItem("bap-currency") === "USD") currency = "USD";
    } catch {
      /* almacenamiento no disponible */
    }
    this.state = {
      ready: false,
      demo,
      configured: !demo && !!(config.url && config.publishableKey),
      user: null,
      access: null,
      accessLoading: false,
      accessError: false,
      expenses: [],
      records: [],
      currency,
      period: thisMonth(),
      syncing: false,
      financeStatus: "",
      online: navigator.onLine,
      toasts: [],
      authOpen: false,
      checkout: null,
      ai: null,
      aiPlans: null,
    };
  }

  // ---------- suscripción para React ----------
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;
  private set(patch: Partial<EngineState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  notify(text: string, tone: Toast["tone"] = "info") {
    const id = ++this.toastId;
    this.set({ toasts: [...this.state.toasts.slice(-2), { id, text, tone }] });
    setTimeout(() => this.set({ toasts: this.state.toasts.filter((t) => t.id !== id) }), tone === "error" ? 6000 : 3800);
  }
  setPeriod(period: string) {
    this.set({ period });
  }
  setCurrency(currency: Currency) {
    try {
      localStorage.setItem("bap-currency", currency);
    } catch {
      /* ignore */
    }
    this.set({ currency });
  }
  openAuth(open = true) {
    this.set({ authOpen: open });
  }

  // ---------- vistas filtradas ----------
  owner() {
    return this.state.user?.id || null;
  }
  myExpenses(includeDeleted = false) {
    const { configured, user } = this.state;
    return this.state.expenses.filter((e) => (includeDeleted || !e.deleted) && (!configured || e.owner_id === user?.id));
  }
  visibleRecords() {
    const { configured } = this.state;
    const o = this.owner();
    return this.state.records.filter((r) => r.owner_id === o && (!configured || !!o));
  }
  activeRecords() {
    return this.visibleRecords().filter((r) => !r.deleted);
  }
  cards(currency?: Currency) {
    return this.activeRecords().filter(
      (r) => r.kind === "debt" && r.data.type === "card" && (!currency || M.currency(r.data) === currency),
    );
  }
  pendingCount() {
    const o = this.owner();
    return (
      this.state.expenses.filter((e) => e.owner_id === o && e.dirty).length +
      this.visibleRecords().filter((r) => r.dirty).length
    );
  }

  // ---------- acceso comercial ----------
  canWrite() {
    const s = this.state;
    if (s.demo || !s.configured) return true;
    const a = s.access;
    if (!s.user || !a?.can_write) return false;
    const now = Date.now() + this.serverOffset;
    if (a.admin_verified) return true;
    if (a.enforcement && a.status === "active" && a.ends_at && now >= Date.parse(a.ends_at)) return false;
    if (a.enforcement && a.status !== "active" && a.trial_active && a.trial_ends_at && now >= Date.parse(a.trial_ends_at)) return false;
    return true;
  }
  /** Lanza AccessError con un mensaje para la interfaz. */
  requireWrite() {
    if (this.canWrite()) return;
    if (!this.state.user) {
      this.openAuth(true);
      throw new AccessError("Crea tu cuenta gratis o inicia sesión para empezar tu prueba de 14 días.");
    }
    throw new AccessError("Tu prueba o plan terminó. Elige un plan en Mi cuenta para seguir registrando; tus datos siguen disponibles.");
  }

  async refreshAccess(): Promise<AccessSnapshot | null> {
    const s = this.state;
    if (!s.user || !this.cloud) {
      this.set({ access: null, accessError: false });
      return null;
    }
    const id = s.user.id;
    if (this.accessFlight) return this.accessFlight;
    this.set({ accessLoading: true });
    this.accessFlight = (async () => {
      try {
        const cloud = this.cloud!;
        if (this.registeredUser !== id) {
          const claim = await cloud.rpc("bap_claim_admin_authorization");
          if (claim.error && !["PGRST202", "42883"].includes(claim.error.code)) throw claim.error;
          if (this.owner() !== id) return null;
          const reg = await cloud.rpc("bap_register_customer");
          if (reg.error) throw reg.error;
          this.registeredUser = id;
        }
        const { data, error } = await cloud.rpc("bap_my_access");
        if (error) throw error;
        if (this.owner() !== id) return null;
        this.serverOffset = Date.parse(data.server_now) - Date.now();
        this.set({ access: data, accessError: false });
        return data as AccessSnapshot;
      } catch (e) {
        console.error("Access", e);
        if (this.owner() === id) this.set({ access: null, accessError: true });
        return null;
      } finally {
        this.accessFlight = null;
        this.set({ accessLoading: false });
      }
    })();
    return this.accessFlight;
  }

  async rpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    if (this.state.demo) throw Error("Modo demostración: no se envían datos.");
    if (!this.cloud || !this.state.user) throw Error("Inicia sesión con tu cuenta de BAP.");
    const { data, error } = await this.cloud.rpc(name, args);
    if (error) throw Error(error.message || "No se pudo completar la operación.");
    return data as T;
  }

  async loadCheckout(force = false) {
    if (!this.state.user || this.state.demo || (!force && Date.now() - this.checkoutFetched < 600000 && this.state.checkout)) return;
    try {
      const data = await this.rpc<CheckoutMethod[]>("bap_checkout");
      this.checkoutFetched = Date.now();
      this.set({ checkout: data || [] });
    } catch (e) {
      console.error("Checkout", e);
      this.set({ checkout: [] });
    }
  }

  async requestPlan(plan: string, method: CheckoutMethod, reference: string) {
    const data = await this.rpc<AccessSnapshot>("bap_request_access_with_payment", {
      p_plan: plan,
      p_method: method.method,
      p_reference: reference.trim(),
      p_revision: method.revision,
    });
    this.set({ access: data });
    return data;
  }

  // ---------- inicio ----------
  async init() {
    const s = this.state;
    [this.edb, this.fdb] = await Promise.all([
      openDB(s.demo ? "bap-gastos-demo-v1" : "bap-gastos-v1", "expenses"),
      openDB(s.demo ? "bap-finance-demo-v1" : "bap-finance-v1", "records"),
    ]);
    let [expenses, records] = await Promise.all([
      getAll<Expense>(this.edb, "expenses"),
      getAll<FinanceRecord>(this.fdb, "records"),
    ]);
    if (s.demo && !expenses.length && !records.length) {
      const seed = demoFinance();
      await Sync.write(this.fdb, "records", seed);
      await Sync.write(this.edb, "expenses", demoExpenses(seed));
      [expenses, records] = await Promise.all([getAll<Expense>(this.edb, "expenses"), getAll<FinanceRecord>(this.fdb, "records")]);
    }
    this.set({ expenses, records, ready: true });
    addEventListener("online", () => {
      this.set({ online: true });
      this.syncAll();
    });
    addEventListener("offline", () => this.set({ online: false }));
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) this.syncAll();
    });
    if (!s.configured) {
      this.set({ financeStatus: s.demo ? "Demostración · datos ficticios" : "Solo en este dispositivo" });
      this.autoPurchases();
      return;
    }
    await this.initCloud();
  }

  private async initCloud() {
    const authParams = new URLSearchParams(location.search);
    const hashParams = new URLSearchParams(location.hash.slice(1));
    const callback =
      authParams.has("code") || authParams.has("error") || hashParams.has("error") || hashParams.has("access_token");
    this.cloud = createClient(config.url!, config.publishableKey!, {
      auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true },
    });
    this.cloud.auth.onAuthStateChange((_event, session) => {
      setTimeout(() => this.setUser(session?.user ? { id: session.user.id, email: session.user.email } : null), 0);
    });
    const { data, error } = await this.cloud.auth.getUser();
    if (callback) {
      const clean = new URL(location.href);
      for (const k of ["code", "error", "error_code", "error_description", "flow_id"]) clean.searchParams.delete(k);
      clean.hash = "#/app";
      history.replaceState(null, "", clean.pathname + clean.search + clean.hash);
      if (error || !data?.user) this.notify("No se pudo completar el acceso. Vuelve a iniciar sesión desde este navegador.", "error");
    }
    if (!error && data.user) await this.setUser({ id: data.user.id, email: data.user.email });
    else if (!navigator.onLine) {
      const { data: cached } = await this.cloud.auth.getSession();
      if (cached.session?.user) await this.setUser({ id: cached.session.user.id, email: cached.session.user.email });
    }
    if (!this.state.user) this.set({ financeStatus: "Inicia sesión para sincronizar" });
    setInterval(() => {
      if (this.state.user && navigator.onLine) this.syncAll();
    }, 30000);
  }

  private async setUser(user: CloudUser | null) {
    if (this.state.user?.id === user?.id) return;
    if (user) {
      let stored: string | null = null;
      try {
        stored = localStorage.getItem(OWNER_KEY);
      } catch {
        /* ignore */
      }
      if (stored && stored !== user.id) {
        this.notify("Este navegador contiene datos de otra cuenta. Usa otro perfil del navegador o restaura un respaldo.", "error");
        await this.cloud?.auth.signOut();
        return;
      }
    }
    this.stopRealtime();
    this.registeredUser = null;
    this.autoReadyOwner = null;
    this.set({ user, access: null, accessError: false, checkout: null, ai: null, aiPlans: null, authOpen: user ? false : this.state.authOpen });
    if (!user) {
      this.set({ financeStatus: "Inicia sesión para sincronizar" });
      return;
    }
    try {
      localStorage.setItem(OWNER_KEY, user.id);
    } catch {
      /* ignore */
    }
    // Asocia los gastos creados sin cuenta en este dispositivo.
    const orphans = this.state.expenses.filter((e) => !e.owner_id);
    if (orphans.length) {
      await Sync.write(
        this.edb,
        "expenses",
        orphans.map((e) => ({ ...e, owner_id: user.id, dirty: true, deleted: !!e.deleted, updated_at: e.updated_at || e.created || new Date().toISOString() })),
      );
      this.set({ expenses: await getAll<Expense>(this.edb, "expenses") });
    }
    this.set({ records: await getAll<FinanceRecord>(this.fdb, "records") });
    await this.refreshAccess();
    if (this.owner() !== user.id) return;
    await this.syncAll();
    this.startRealtime();
  }

  // ---------- autenticación ----------
  private redirectTo() {
    return location.origin + location.pathname;
  }
  async signInGoogle() {
    if (!this.cloud) throw Error("La nube no está configurada.");
    const { error } = await this.cloud.auth.signInWithOAuth({ provider: "google", options: { redirectTo: this.redirectTo() } });
    if (error) throw error;
  }
  async sendEmailCode(email: string) {
    if (!this.cloud) throw Error("La nube no está configurada.");
    const { error } = await this.cloud.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: this.redirectTo(), shouldCreateUser: true },
    });
    if (error) throw error;
  }
  async verifyEmailCode(email: string, token: string) {
    if (!this.cloud) throw Error("La nube no está configurada.");
    const { error } = await this.cloud.auth.verifyOtp({ email: email.trim(), token: token.trim(), type: "email" });
    if (error) throw error;
  }
  async signOut(force = false) {
    if (!this.cloud) return;
    if (!force && this.pendingCount()) return false;
    this.stopRealtime();
    await this.cloud.auth.signOut({ scope: "local" });
    return true;
  }
  async deleteAccount() {
    if (!this.cloud || !this.state.user || !config.accountDeletion) throw Error("Función no disponible.");
    if (!navigator.onLine) throw Error("Conéctate a internet para eliminar la cuenta.");
    const owner = this.state.user.id;
    const { error } = await this.cloud.rpc("delete_my_account");
    if (error) throw error;
    let localError = false;
    try {
      for (const r of this.state.records.filter((r) => r.owner_id === owner)) await removeRow(this.fdb, "records", r.id);
      for (const e of this.state.expenses.filter((e) => e.owner_id === owner)) await removeRow(this.edb, "expenses", e.id);
      await Sync.clearCursor(this.edb, "expenses", owner);
      await Sync.clearCheckpoint(this.edb, "expenses", owner);
      await Sync.clearCursor(this.fdb, "records", owner);
      await Sync.clearCheckpoint(this.fdb, "records", owner);
    } catch {
      localError = true;
    }
    this.stopRealtime();
    await this.cloud.auth.signOut({ scope: "local" }).catch(() => {});
    if (!localError)
      try {
        localStorage.removeItem(OWNER_KEY);
      } catch {
        /* ignore */
      }
    this.set({
      user: null,
      access: null,
      expenses: await getAll<Expense>(this.edb, "expenses").catch(() => []),
      records: await getAll<FinanceRecord>(this.fdb, "records").catch(() => []),
    });
    return localError;
  }

  // ---------- tiempo real ----------
  private startRealtime() {
    const cloud = this.cloud,
      id = this.owner();
    if (!cloud || !id || this.channels.length) return;
    const trigger = () => {
      if (this.owner() !== id) return;
      clearTimeout(this.realtimeTimer);
      this.realtimeTimer = setTimeout(() => this.syncAll(), 350);
    };
    for (const table of ["expenses", "finance_entries"]) {
      this.channels.push(
        cloud
          .channel(`bap-${table}-${id}`)
          .on("postgres_changes", { event: "*", schema: "public", table, filter: `user_id=eq.${id}` }, trigger)
          .subscribe(),
      );
    }
  }
  private stopRealtime() {
    clearTimeout(this.realtimeTimer);
    for (const c of this.channels) this.cloud?.removeChannel(c);
    this.channels = [];
  }

  // ---------- reloj de modificaciones ----------
  private stamp() {
    const rows: { updated_at: string }[] = [...this.state.expenses, ...this.state.records];
    this.clock = rows.reduce((c, r) => Math.max(c, (Date.parse(r.updated_at) || 0) + 1), Math.max(Date.now(), this.clock + 1));
    return new Date(this.clock).toISOString();
  }
  private async reloadExpenses() {
    this.set({ expenses: await getAll<Expense>(this.edb, "expenses") });
  }
  private async reloadRecords() {
    this.set({ records: await getAll<FinanceRecord>(this.fdb, "records") });
  }

  // ---------- sincronización ----------
  async syncAll() {
    await this.syncExpenses();
  }

  private async syncExpenses() {
    const cloud = this.cloud,
      user = this.state.user;
    if (!cloud || !user || !navigator.onLine) return;
    if (this.state.syncing) {
      this.syncQueued = true;
      return;
    }
    this.set({ syncing: true });
    const userId = user.id;
    try {
      const pending = this.canWrite() ? this.state.expenses.filter((e) => e.owner_id === userId && e.dirty) : [];
      for (const entry of pending) {
        if (this.owner() !== userId || !this.canWrite()) return;
        const { data: existing, error: readError } = await cloud.from("expenses").select("updated_at").eq("id", entry.id).maybeSingle();
        if (readError) throw readError;
        if (existing && Date.parse(existing.updated_at) > Date.parse(entry.updated_at)) continue;
        const { error } = await cloud.from("expenses").upsert(remoteExpense(entry, userId), { onConflict: "id" });
        if (error) throw error;
        await Sync.acknowledge(this.edb, "expenses", entry);
      }
      await Sync.pull({
        db: this.edb,
        store: "expenses",
        userId,
        cloud,
        kind: "expenses",
        active: () => this.owner() === userId,
        merge: (remote) => {
          const local = this.state.expenses.find((e) => e.id === remote.id);
          return !local || !local.dirty || Date.parse(remote.updated_at) > Date.parse(local.updated_at) ? localExpense(remote) : null;
        },
      });
      if (this.owner() !== userId) return;
      await this.reloadExpenses();
    } catch (err) {
      console.error("Sync error", err);
      this.notify("Sincronización pendiente. Se reintentará al recuperar la conexión.");
    } finally {
      this.set({ syncing: false });
      if (this.syncQueued) {
        this.syncQueued = false;
        this.syncExpenses();
      } else this.syncFinance();
    }
  }

  private async syncFinance() {
    const cloud = this.cloud,
      user = this.state.user;
    if (!cloud || !user || !navigator.onLine) return;
    if (this.financeBusy) {
      this.financeQueued = true;
      return;
    }
    this.financeBusy = true;
    const id = user.id;
    this.set({ financeStatus: "Sincronizando finanzas…" });
    try {
      const rank = (r: FinanceRecord) =>
        r.deleted && r.data.schedule_only ? 4 : ["debt", "receivable"].includes(r.kind) ? 0 : r.data.schedule_only ? 2 : ["payment", "disbursement", "charge"].includes(r.kind) ? 3 : 1;
      const dirty = this.state.records.filter((r) => r.owner_id === id && r.dirty && this.canWrite()).sort((a, b) => rank(a) - rank(b));
      for (const r of dirty) {
        if (this.owner() !== id || !this.canWrite()) return;
        try {
          const { data: remote, error } = await cloud.from("finance_entries").select("updated_at").eq("id", r.id).maybeSingle();
          if (error) throw error;
          if (remote && Date.parse(remote.updated_at) > Date.parse(r.updated_at)) continue;
          const result = await cloud
            .from("finance_entries")
            .upsert({ id: r.id, user_id: id, kind: r.kind, data: r.data, updated_at: r.updated_at, deleted: !!r.deleted }, { onConflict: "id" });
          if (result.error) throw result.error;
          await this.acknowledgeRecord(r);
        } catch (e) {
          console.warn("Finance record pending", r.id, e);
        }
      }
      await Sync.pull({
        db: this.fdb,
        store: "records",
        userId: id,
        cloud,
        kind: "finance",
        active: () => this.owner() === id,
        merge: (r) => {
          const local = this.state.records.find((x) => x.id === r.id);
          if (local?.dirty && Date.parse(r.updated_at) <= Date.parse(local.updated_at)) return null;
          return { id: r.id, owner_id: r.user_id, kind: r.kind, data: r.data, updated_at: r.updated_at, deleted: r.deleted, dirty: false };
        },
      });
      if (this.owner() !== id) return;
      await this.reloadRecords();
      this.autoReadyOwner = id;
      await this.autoPurchases();
      const left = this.state.records.filter((r) => r.owner_id === id && r.dirty).length;
      this.set({
        financeStatus: !this.canWrite() ? "Solo lectura" : left ? `${left} registro(s) por enviar` : "Sincronizado",
      });
    } catch (e) {
      console.error("Finance sync", e);
      const code = (e as { code?: string }).code;
      this.set({
        financeStatus: code && ["42P01", "PGRST205"].includes(code) ? "Finanzas solo locales" : "Pendiente · datos guardados aquí",
      });
    } finally {
      this.financeBusy = false;
      if (this.financeQueued) {
        this.financeQueued = false;
        this.syncFinance();
      }
    }
  }

  private acknowledgeRecord(sent: FinanceRecord) {
    return new Promise<void>((resolve, reject) => {
      const tx = this.fdb.transaction("records", "readwrite"),
        store = tx.objectStore("records"),
        req = store.get(sent.id);
      req.onsuccess = () => {
        const cur = req.result;
        if (cur?.updated_at === sent.updated_at && !!cur.deleted === !!sent.deleted && JSON.stringify(cur.data) === JSON.stringify(sent.data))
          store.put({ ...cur, dirty: false });
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => {};
    });
  }

  // ---------- gastos ----------
  validateExpenseChange(previous: Expense | null | undefined, next: Expense | null) {
    const active = this.activeRecords();
    if (next?.credit_id) {
      const card = active.find((r) => r.id === next.credit_id);
      if (card && next.date < card.data.date)
        return "La compra es anterior al saldo base de la tarjeta. Revisa la fecha base para evitar duplicarla en la deuda.";
    }
    if (!previous) return "";
    const changed = !next || next.deleted || previous.amount !== next.amount || previous.date !== next.date || previous.credit_id !== next.credit_id;
    if (!changed) return "";
    const plans = active.filter((r) => r.data.schedule_only && r.data.expense_id === previous.id);
    if (plans.some((p) => active.some((r) => r.kind === "payment" && r.data.schedule_id === p.id)))
      return "Esta compra tiene cuotas con pagos. Desvincula el cronograma antes de cambiar su importe, fecha, tarjeta o eliminarla.";
    if (plans.some((p) => !p.data.auto_purchase)) return "Esta compra tiene un cronograma manual. Revisa o elimina ese cronograma antes de cambiar la compra.";
    return "";
  }

  async saveExpense(input: {
    id?: string | null;
    date: string;
    amount: number;
    currency: Currency;
    merchant: string;
    category: string;
    payment: string;
    note: string;
    photo: string;
    credit_id: string | null;
  }) {
    this.requireWrite();
    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999 || !input.date) throw Error("Revisa la fecha y el monto.");
    const original = input.id ? this.state.expenses.find((x) => x.id === input.id && !x.deleted) : null;
    if (input.id && !original) throw Error("Este gasto ya no está disponible.");
    const item: Expense = {
      ...(original || {}),
      id: original?.id || crypto.randomUUID(),
      created: original?.created || new Date().toISOString(),
      date: input.date,
      amount: Math.round(amount * 100) / 100,
      currency: input.currency,
      merchant: input.merchant.trim().slice(0, 100),
      category: input.category,
      payment: input.payment,
      note: input.note.trim().slice(0, 200),
      photo: input.photo,
      credit_id: input.credit_id || null,
      owner_id: this.owner(),
      updated_at: this.stamp(),
      dirty: true,
      deleted: false,
    };
    if (!["PEN", "USD"].includes(item.currency!)) throw Error("Selecciona soles o dólares.");
    if (!item.merchant) throw Error("Escribe el comercio o la descripción.");
    const card = this.cards().find((c) => c.id === item.credit_id);
    if (item.credit_id && (!card || M.currency(card.data) !== item.currency)) throw Error("El gasto y la tarjeta deben tener la misma moneda.");
    if (item.credit_id) item.payment = "Tarjeta de crédito";
    if (item.payment === "Tarjeta de crédito" && !item.credit_id && this.cards(item.currency).length)
      throw Error("Selecciona qué tarjeta usaste para actualizar su deuda.");
    if (original && (original.currency ?? "PEN") !== item.currency) throw Error("La moneda de un registro guardado se conserva.");
    const err = this.validateExpenseChange(original, item);
    if (err) throw Error(err);
    await Sync.write(this.edb, "expenses", [item]);
    await this.reloadExpenses();
    let scheduleNotice = "";
    try {
      scheduleNotice = await this.syncExpenseSchedule(item);
    } catch (e) {
      console.error(e);
    }
    this.syncAll();
    return { item, scheduleNotice };
  }

  async deleteExpense(id: string) {
    this.requireWrite();
    const item = this.state.expenses.find((e) => e.id === id && !e.deleted);
    if (!item) return;
    const err = this.validateExpenseChange(item, null);
    if (err) throw Error(err);
    const next = { ...item, deleted: true, dirty: true, updated_at: this.stamp() };
    await Sync.write(this.edb, "expenses", [next]);
    await this.reloadExpenses();
    await this.syncExpenseSchedule(next);
    this.syncAll();
  }

  async recoverExpense(id: string) {
    this.requireWrite();
    const item = this.state.expenses.find((e) => e.id === id && e.deleted);
    if (!item) return;
    const card = this.cards().find((c) => c.id === item.credit_id);
    const restored = { ...item, credit_id: card ? item.credit_id : null, deleted: false, dirty: true, updated_at: this.stamp() };
    const err = this.validateExpenseChange(null, restored);
    if (err) throw Error(err);
    await Sync.write(this.edb, "expenses", [restored]);
    await this.reloadExpenses();
    await this.syncExpenseSchedule(restored);
    this.syncAll();
  }

  // ---------- finanzas ----------
  async budgetId(currency: Currency) {
    if (currency === "PEN") return this.owner() || "00000000-0000-4000-8000-000000000001";
    const bytes = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode("BAP finance budget|" + (this.owner() || "local") + "|USD")),
    ).slice(0, 16);
    bytes[6] = (bytes[6] & 15) | 128;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  async saveRecord(kind: FinanceKind, data: FinanceData, id?: string | null) {
    this.requireWrite();
    const account = this.owner();
    const r: FinanceRecord = {
      id: id || crypto.randomUUID(),
      kind,
      data,
      owner_id: account,
      updated_at: this.stamp(),
      deleted: false,
      dirty: true,
    };
    if (!M.validRecord(r)) throw Error("Revisa importes, fechas y condiciones del registro.");
    const active = this.activeRecords();
    const previous = active.find((x) => x.id === r.id);
    if (previous && M.currency(previous.data) !== M.currency(data)) throw Error("La moneda guardada no se puede cambiar.");
    const linked = active.find((x) => x.id === data.debt_id);
    if (data.debt_id && (!linked || M.currency(linked.data) !== M.currency(data))) throw Error("La cuenta y el movimiento deben tener la misma moneda.");
    await Sync.write(this.fdb, "records", [r]);
    await this.reloadRecords();
    if (kind === "debt") await this.autoPurchases();
    this.syncFinance();
    return r;
  }

  async deleteRecord(id: string) {
    this.requireWrite();
    const active = this.activeRecords();
    const r = active.find((x) => x.id === id);
    if (!r) return;
    if (
      ["debt", "receivable"].includes(r.kind) &&
      (active.some((x) => x.data.debt_id === r.id) || this.myExpenses().some((x) => x.credit_id === r.id))
    )
      throw Error("Elimina primero los movimientos vinculados o conserva la cuenta con saldo cero.");
    const linkedPayments = r.data.schedule_only ? active.filter((x) => x.kind === "payment" && x.data.schedule_id === r.id) : [];
    const stamp = this.stamp();
    await new Promise<void>((resolve, reject) => {
      const tx = this.fdb.transaction("records", "readwrite"),
        store = tx.objectStore("records");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => {};
      for (const p of linkedPayments) {
        const data = { ...p.data };
        delete data.schedule_id;
        delete data.payment_allocation;
        store.put({ ...p, data, dirty: true, updated_at: stamp });
      }
      store.put({ ...r, deleted: true, dirty: true, updated_at: stamp });
    });
    await this.reloadRecords();
    this.syncFinance();
    return linkedPayments.length;
  }

  /** Programa automáticamente una compra con tarjeta en su fecha de pago (idéntico a v2). */
  private async syncExpenseSchedule(expense: Expense): Promise<string> {
    if (!this.canWrite()) return "";
    const active = this.activeRecords();
    const existing = active.find((r) => r.data.schedule_only && r.data.expense_id === expense.id);
    if (!existing && this.cloud && this.owner() && this.autoReadyOwner !== this.owner())
      return "Compra vinculada. Su programación se completará al sincronizar las finanzas.";
    const card = active.find((r) => r.id === expense.credit_id && r.kind === "debt" && r.data.type === "card");
    if (existing && !existing.data.auto_purchase) return "";
    if (existing && active.some((r) => r.kind === "payment" && r.data.schedule_id === existing.id)) return "";
    if (existing && (expense.deleted || !card)) {
      await Sync.write(this.fdb, "records", [{ ...existing, deleted: true, dirty: true, updated_at: this.stamp() }]);
      await this.reloadRecords();
      this.syncFinance();
      return "";
    }
    if (expense.deleted || !card || expense.date < card.data.date) return "";
    if (M.currency(expense) !== M.currency(card.data)) return "La compra y la tarjeta deben tener la misma moneda.";
    const paymentDay = card.data.payment_day ?? Number(card.data.due?.slice(8, 10));
    const firstDue = M.cardDueDate(expense.date, card.data.cut, paymentDay);
    if (!firstDue) return "Configura el día de corte y de pago de la tarjeta para programar esta compra automáticamente.";
    if (!existing && this.visibleRecords().some((r) => r.id === expense.id || (r.deleted && r.data.schedule_only && r.data.expense_id === expense.id)))
      return "";
    const data = {
      name: expense.merchant || "Compra con tarjeta",
      date: expense.date,
      debt_id: card.id,
      expense_id: expense.id,
      amount: expense.amount,
      currency: M.currency(card.data),
      schedule_only: true,
      auto_purchase: true,
      installments: 1,
      paid_before: 0,
      first_due: firstDue,
      tea: 0,
      note: "Compra programada al corte; importe sin intereses, seguros ni comisiones.",
    };
    if (existing && JSON.stringify(existing.data) === JSON.stringify(data)) return "";
    await this.saveRecord("charge", data, existing?.id || expense.id);
    return "";
  }

  private async autoPurchases() {
    if (this.autoRunning || !this.canWrite()) return;
    this.autoRunning = true;
    try {
      for (const e of this.myExpenses().filter((e) => e.credit_id)) {
        if (this.activeRecords().some((r) => r.data.schedule_only && r.data.expense_id === e.id)) continue;
        await this.syncExpenseSchedule(e);
      }
    } catch (e) {
      console.error("Programación de compras", e);
    } finally {
      this.autoRunning = false;
    }
  }

  analyze(currency = this.state.currency, period = this.state.period) {
    return M.analyze(this.visibleRecords(), this.myExpenses(), period, today(), currency);
  }

  // ---------- asesor con IA ----------
  snapshot(currency = this.state.currency, period = this.state.period) {
    return Advisor.buildSnapshot({ analysis: this.analyze(currency, period), expenses: this.myExpenses(), period, currency, model: M });
  }

  async loadAi() {
    if (this.state.demo) {
      this.set({
        ai: { tier: "plus", enabled: true, consent: true, month: thisMonth(), plans_used: 0, messages_used: 0, plans_limit: 8, messages_limit: 150 },
        aiPlans: this.state.aiPlans || [],
      });
      return;
    }
    if (!this.cloud || !this.state.user) return;
    try {
      const ai = await this.rpc<AiStatus>("bap_ai_status");
      const { data, error } = await this.cloud
        .from("bap_ai_plans")
        .select("id,period,currency,content,score,flagged,created_at")
        .order("created_at", { ascending: false })
        .limit(12);
      if (error) throw error;
      this.set({ ai, aiPlans: (data as AiPlan[]) || [] });
    } catch (e) {
      console.error("AI status", e);
      this.set({ ai: null, aiPlans: [] });
    }
  }

  async aiConsent(accept: boolean) {
    if (this.state.demo) return;
    this.set({ ai: await this.rpc<AiStatus>("bap_ai_consent", { p_accept: accept }) });
  }

  /** Genera el plan del mes o responde una pregunta. En la demo usa el plan de plantilla, sin IA. */
  async aiAsk(mode: "plan" | "chat", messages: { role: "user" | "assistant"; content: string }[] = []) {
    const { currency, period } = this.state;
    if (this.state.demo) {
      await new Promise((r) => setTimeout(r, 900));
      const snap = this.snapshot();
      const content =
        mode === "plan"
          ? Advisor.templatePlan(snap, monthLabel(period).toLowerCase())
          : "En la demo el chat no usa IA real. Con BAP Plus, el asesor responde preguntas como esta usando tus propios ingresos, gastos y deudas.";
      if (mode === "plan") {
        const plan: AiPlan = { id: crypto.randomUUID(), period, currency, content, score: snap.score.value, flagged: false, created_at: new Date().toISOString() };
        this.set({ aiPlans: [plan, ...(this.state.aiPlans || [])] });
      }
      return { content, flagged: false };
    }
    if (!this.cloud || !this.state.user) throw new AccessError("Inicia sesión para usar el asesor.");
    if (!navigator.onLine) throw Error("El asesor necesita conexión a internet.");
    // Sincroniza antes, para que el servidor analice los datos más recientes.
    await this.syncAll();
    const { data: sess } = await this.cloud.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) throw new AccessError("Tu sesión venció. Vuelve a iniciar sesión.");
    const r = await fetch(`${config.url}/functions/v1/bap-advisor`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, apikey: config.publishableKey!, "Content-Type": "application/json" },
      body: JSON.stringify({ mode, currency, period, messages }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(body.error || "El asesor no pudo responder ahora.");
    if (body.status) this.set({ ai: body.status });
    if (mode === "plan") await this.loadAi();
    return body as { content: string; flagged: boolean };
  }

  // ---------- exportaciones ----------
  periodExpenses(period = this.state.period, currency = this.state.currency) {
    return this.myExpenses()
      .filter((e) => e.date.slice(0, 7) === period && (e.currency ?? "PEN") === currency)
      .sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created));
  }
  exportExcel() {
    const rows = this.periodExpenses();
    if (!rows.length) throw Error("No hay gastos en este período.");
    download(Xlsx.create(rows), `BAP_Gastos_${this.state.period}_${this.state.currency}.xlsx`);
  }
  exportFinanceExcel() {
    const period = this.state.period,
      active = this.activeRecords(),
      expenses = this.myExpenses();
    const name = (id: string) => active.find((d) => d.id === id)?.data.name || "";
    const dataRows = active
      .filter((r) => r.kind !== "settings" && (r.data.schedule_only || ["debt", "receivable"].includes(r.kind) || r.data.date?.slice(0, 7) === period))
      .map((r) => [
        r.data.date, r.kind, r.data.name || name(r.data.debt_id), r.data.amount ?? r.data.balance ?? 0, r.data.principal ?? "",
        r.data.minimum ?? "", r.data.tea ?? "", r.data.due || "", r.data.note || "",
        r.data.schedule_only ? r.data.installments : "", r.data.schedule_only ? r.data.paid_before : "", r.data.first_due || "",
        r.data.installment_amount ?? "", r.data.monthly_budget ?? "", name(r.data.schedule_id), "", "", M.currency(r.data),
      ]);
    const installmentRows = active
      .filter((r) => r.kind === "debt")
      .flatMap((d) =>
        M.schedules(d, active, expenses, period, today()).flatMap((p) =>
          p.items.map((i: { due: string; number: number; amount: number; principal?: number; status: string; paid: number; remaining: number }) => [
            i.due, `cuota ${i.number}/${p.data.installments}`, p.data.name, i.amount, i.principal ?? "", "", p.data.tea ?? "", i.due,
            i.status, p.data.installments, p.data.paid_before, p.data.first_due, p.data.installment_amount ?? "", "", d.data.name,
            i.paid, i.remaining, M.currency(d.data),
          ]),
        ),
      );
    const rows = [...dataRows, ...installmentRows];
    if (!rows.length) throw Error("No hay registros financieros para exportar.");
    download(
      Xlsx.createTable(
        ["Fecha", "Tipo", "Descripción / cuenta", "Monto o saldo base", "Capital", "Cuota", "TEA %", "Vencimiento", "Nota", "Total cuotas",
          "Cuotas históricas", "Primera cuota", "Cuota bancaria", "Presupuesto mensual", "Cronograma del pago", "Pagado cuota", "Pendiente cuota", "Moneda"],
        rows,
        [3, 4, 5, 6, 9, 10, 12, 13, 15, 16],
        "Finanzas",
        [3, 4, 5, 12, 13, 15, 16],
        "NUMBER",
      ),
      `BAP_Finanzas_${period}.xlsx`,
    );
  }

  // ---------- respaldos ----------
  async backupExpenses(password: string) {
    const records = this.myExpenses(true).map((e) => {
      const copy: Partial<Expense> = { ...e };
      delete copy.dirty;
      delete copy.owner_id;
      return copy;
    });
    const sealed = await Backup.encrypt({ format: "bap-gastos-v1", exported: new Date().toISOString(), expenses: records }, password);
    download(new Blob([JSON.stringify(sealed)], { type: "application/json" }), `BAP_Gastos_cifrado_${today()}.json`);
  }
  async backupFinance(password: string) {
    const sealed = await Backup.encrypt({ format: "bap-finance-v1", exported: new Date().toISOString(), records: this.visibleRecords() }, password);
    download(new Blob([JSON.stringify(sealed)], { type: "application/json" }), `BAP_Finanzas_cifrado_${today()}.json`);
  }

  /** Lee y valida un respaldo (cifrado o no). Devuelve un resumen y la acción para aplicarlo. */
  async readBackup(text: string, password: string | null) {
    let data = JSON.parse(text);
    if (data?.format === "bap-encrypted-v1") {
      if (!password) return { needsPassword: true as const };
      data = await Backup.decrypt(data, password);
    }
    if (data?.format === "bap-gastos-v1") return { needsPassword: false as const, kind: "expenses" as const, count: this.validateExpenseBackup(data), data };
    if (data?.format === "bap-finance-v1") return { needsPassword: false as const, kind: "finance" as const, count: this.validateFinanceBackup(data), data };
    throw Error("El archivo no es un respaldo de BAP.");
  }

  private validateExpenseBackup(data: { expenses: Expense[] }) {
    const list = data.expenses;
    if (!Array.isArray(list) || list.length > 50000 || new Set(list.map((r) => r.id)).size !== list.length) throw Error("Formato inválido");
    for (const item of list) {
      if (
        typeof item.id !== "string" || !UUID.test(item.id) || !["PEN", "USD"].includes(item.currency ?? "PEN") ||
        typeof item.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.date) || !Number.isFinite(Date.parse(item.date)) ||
        new Date(item.date).toISOString().slice(0, 10) !== item.date || !Number.isFinite(Number(item.amount)) || Number(item.amount) <= 0 ||
        typeof item.merchant !== "string" || typeof item.category !== "string" ||
        (item.photo && (typeof item.photo !== "string" || item.photo.length > 1048576 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(item.photo))) ||
        String(item.note || "").length > 200 || item.merchant.length > 100 || Number(item.amount) > 999999999
      )
        throw Error("Registro inválido en el respaldo.");
      const previous = this.state.expenses.find((x) => x.id === item.id);
      if (previous && (previous.currency ?? "PEN") !== (item.currency ?? "PEN")) throw Error("Moneda distinta para un ID existente.");
      const card = this.cards().find((x) => x.id === item.credit_id);
      if (!item.deleted && item.credit_id && (!card || M.currency(card.data) !== (item.currency ?? "PEN")))
        throw Error("El respaldo tiene compras con tarjetas que no existen aquí. Restaura primero tus finanzas.");
      const err = this.validateExpenseChange(previous, item);
      if (err) throw Error(err);
    }
    return list.length;
  }

  private validateFinanceBackup(backup: { records: FinanceRecord[] }) {
    const list = backup.records;
    if (!Array.isArray(list) || list.length > 50000 || new Set(list.map((r) => r.id)).size !== list.length) throw Error("Formato inválido");
    for (const r of list) if (!M.validRecord(r)) throw Error("Registro financiero inválido.");
    const active = this.activeRecords();
    const accountIds = new Set(
      [...active.filter((r) => ["debt", "receivable"].includes(r.kind)), ...list.filter((r) => !r.deleted && ["debt", "receivable"].includes(r.kind))].map((r) => r.id),
    );
    for (const r of list)
      if (!r.deleted && ["payment", "disbursement", "charge"].includes(r.kind) && !accountIds.has(r.data.debt_id)) throw Error("Cuenta vinculada ausente.");
    const merged = [
      ...active.filter((r) => !list.some((x) => x.id === r.id || (r.kind === "settings" && x.kind === "settings" && M.currency(r.data) === M.currency(x.data)))),
      ...list.filter((r) => !r.deleted),
    ];
    const budgets = new Set<string>();
    for (const r of merged) {
      const previous = active.find((x) => x.id === r.id);
      if (previous && M.currency(previous.data) !== M.currency(r.data)) throw Error("Moneda distinta para un ID existente.");
      if (r.kind === "settings") {
        if (budgets.has(M.currency(r.data))) throw Error("Presupuesto duplicado por moneda.");
        budgets.add(M.currency(r.data));
      }
      if (r.data.debt_id) {
        const acc = merged.find((x) => x.id === r.data.debt_id);
        if (!acc || M.currency(acc.data) !== M.currency(r.data)) throw Error("Moneda de la cuenta incompatible.");
      }
    }
    const linked = new Set<string>();
    for (const r of merged) {
      if (r.data.schedule_only) {
        if (!merged.find((d) => d.id === r.data.debt_id && d.kind === "debt")) throw Error("Cuenta de cronograma ausente.");
        if (r.data.expense_id) {
          if (linked.has(r.data.expense_id)) throw Error("Cronograma duplicado.");
          linked.add(r.data.expense_id);
        }
      }
      if (r.data.schedule_id && !merged.some((p) => p.id === r.data.schedule_id && p.data.schedule_only && p.data.debt_id === r.data.debt_id))
        throw Error("Cronograma de pago ausente.");
    }
    return list.length;
  }

  async applyBackup(kind: "expenses" | "finance", data: { expenses?: Expense[]; records?: FinanceRecord[] }) {
    this.requireWrite();
    const owner = this.owner();
    if (kind === "expenses") {
      const rows = data.expenses!.map((item) => ({ ...item, owner_id: owner, dirty: true, deleted: !!item.deleted, updated_at: this.stamp() }));
      await Sync.replaceWithCheckpoint(this.edb, "expenses", owner, rows);
      await this.reloadExpenses();
    } else {
      const active = this.activeRecords();
      const rows = await Promise.all(
        data.records!.map(async (r) => ({
          ...r,
          id: r.kind === "settings" ? active.find((x) => x.kind === "settings" && M.currency(x.data) === M.currency(r.data))?.id || (await this.budgetId(M.currency(r.data))) : r.id,
        })),
      );
      await Sync.replaceWithCheckpoint(this.fdb, "records", owner, rows.map((r) => ({ ...r, owner_id: owner, updated_at: this.stamp(), deleted: !!r.deleted, dirty: true })));
      await this.reloadRecords();
    }
    this.syncAll();
  }

  async downloadCheckpoint(kind: "expenses" | "finance", password: string) {
    const db = kind === "expenses" ? this.edb : this.fdb;
    const copy = await Sync.checkpoint(db, kind === "expenses" ? "expenses" : "records", this.owner());
    if (!copy) throw Error("No hay una copia previa a la última restauración.");
    const payload =
      kind === "expenses"
        ? { format: "bap-gastos-v1", exported: copy.exported, expenses: copy.rows }
        : { format: "bap-finance-v1", exported: copy.exported, records: copy.rows };
    const sealed = await Backup.encrypt(payload, password);
    download(new Blob([JSON.stringify(sealed)], { type: "application/json" }), `BAP_${kind === "expenses" ? "Gastos" : "Finanzas"}_antes_de_restaurar_${today()}.json`);
  }
}

function remoteExpense(e: Expense, userId: string) {
  return {
    id: e.id,
    user_id: userId,
    date: e.date,
    amount: Number(e.amount),
    currency: e.currency ?? "PEN",
    merchant: e.merchant,
    category: e.category,
    payment: e.payment,
    note: e.note || "",
    photo: e.photo || "",
    created: e.created || new Date().toISOString(),
    updated_at: e.updated_at || new Date().toISOString(),
    deleted: !!e.deleted,
    credit_id: e.credit_id || null,
  };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function localExpense(e: any): Expense {
  return {
    id: e.id,
    owner_id: e.user_id,
    date: e.date,
    amount: Number(e.amount),
    currency: e.currency ?? "PEN",
    merchant: e.merchant,
    category: e.category,
    payment: e.payment,
    note: e.note || "",
    photo: e.photo || "",
    created: e.created,
    updated_at: e.updated_at,
    deleted: e.deleted,
    credit_id: e.credit_id || null,
    dirty: false,
  };
}

export const engine = new Engine();
