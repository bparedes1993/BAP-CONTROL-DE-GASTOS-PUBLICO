import { useEffect, useState } from "react";
import { AccessError, engine } from "./lib/engine";
import { useEngine, useRoute } from "./lib/hooks";
import { Model as M } from "./lib/legacy";
import type { Expense } from "./lib/types";
import { Shell } from "./components/Shell";
import { Toasts } from "./components/ui";
import { AuthDialog } from "./components/AuthDialog";
import { ExpenseEditor } from "./components/ExpenseEditor";
import { FinanceForm, type FinanceFormKind, type FinanceFormTarget } from "./components/FinanceForm";
import { Landing } from "./views/Landing";
import { Dashboard } from "./views/Dashboard";
import { Movements } from "./views/Movements";
import { Finance } from "./views/Finance";
import { Reports } from "./views/Reports";
import { Account } from "./views/Account";
import { Admin } from "./views/Admin";
import { Terms } from "./views/Terms";
import { Advisor } from "./views/Advisor";

const TITLES: Record<string, string> = {
  "/app": "Inicio",
  "/app/movimientos": "Movimientos",
  "/app/finanzas": "Finanzas",
  "/app/asesor": (window as unknown as { BAP_CLOUD_CONFIG?: { aiAdvisor?: boolean } }).BAP_CLOUD_CONFIG?.aiAdvisor ? "Mi asesor" : "Salud financiera",
  "/app/reportes": "Reportes y respaldos",
  "/app/cuenta": "Mi cuenta",
  "/app/admin": "Administración",
};

export function App() {
  const s = useEngine();
  const route = useRoute();
  const [editor, setEditor] = useState<{ open: boolean; expense: Expense | null }>({ open: false, expense: null });
  const [finance, setFinance] = useState<FinanceFormTarget | null>(null);

  const standalone = matchMedia("(display-mode: standalone)").matches;
  const inApp = route.startsWith("/app") || ((s.demo || standalone) && route === "/");

  const addExpense = () => {
    try {
      engine.requireWrite();
      setEditor({ open: true, expense: null });
    } catch (e) {
      if (e instanceof AccessError) {
        engine.notify(e.message);
        if (engine.state.user) location.hash = "#/app/cuenta";
      }
    }
  };
  const editExpense = (expense: Expense) => setEditor({ open: true, expense });
  const openFinance = (t: FinanceFormTarget) => {
    try {
      engine.requireWrite();
      setFinance(t);
    } catch (e) {
      if (e instanceof AccessError) {
        engine.notify(e.message);
        if (engine.state.user) location.hash = "#/app/cuenta";
      }
    }
  };
  const quickFinance = (kind: string) => {
    if (kind === "settings") {
      const r = engine.activeRecords().find((x) => x.kind === "settings" && M.currency(x.data) === engine.state.currency);
      return openFinance({ kind: "settings", id: r?.id });
    }
    openFinance({ kind: kind as FinanceFormKind });
  };

  useEffect(() => {
    if (route === "/app/nuevo" && s.ready) {
      history.replaceState(null, "", "#/app");
      dispatchEvent(new HashChangeEvent("hashchange"));
      addExpense();
    }
    window.scrollTo({ top: 0 });
  }, [route, s.ready]);

  if (route === "/terminos") return (<><Terms /><Toasts /></>);
  if (!inApp)
    return (
      <>
        <Landing />
        <AuthDialog />
        <Toasts />
      </>
    );

  const path = route === "/" ? "/app" : route.replace(/\/$/, "");
  let view;
  switch (path) {
    case "/app/movimientos":
      view = <Movements onEdit={editExpense} onAdd={addExpense} />;
      break;
    case "/app/finanzas":
      view = <Finance open={openFinance} />;
      break;
    case "/app/asesor":
      view = <Advisor />;
      break;
    case "/app/reportes":
      view = <Reports />;
      break;
    case "/app/cuenta":
      view = <Account />;
      break;
    case "/app/admin":
      view = <Admin />;
      break;
    default:
      view = <Dashboard onAdd={addExpense} onEdit={editExpense} onFinance={quickFinance} />;
  }

  return (
    <>
      <Shell route={path} title={TITLES[path] || "Inicio"} onAdd={addExpense}>
        {s.ready ? view : <div className="loading"><span className="spinner" /> Cargando tus datos…</div>}
      </Shell>
      <ExpenseEditor open={editor.open} expense={editor.expense} onClose={() => setEditor({ open: false, expense: null })} />
      <FinanceForm target={finance} onClose={() => setFinance(null)} />
      <AuthDialog />
      <Toasts />
    </>
  );
}
