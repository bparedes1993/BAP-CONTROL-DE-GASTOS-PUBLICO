import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { engine } from "../lib/engine";
import { useEngine } from "../lib/hooks";

export function Modal({
  open,
  onClose,
  title,
  eyebrow,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  eyebrow?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={"modal" + (wide ? " modal-wide" : "")}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="modal-body">
          <header className="modal-head">
            <div>
              {eyebrow && <span className="eyebrow">{eyebrow}</span>}
              <h2>{title}</h2>
            </div>
            <button className="icon-btn" type="button" aria-label="Cerrar" onClick={onClose}>
              ✕
            </button>
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function Toasts() {
  const { toasts } = useEngine();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={"toast toast-" + t.tone}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={"field" + (wide ? " wide" : "")}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Empty({ icon, title, text, action }: { icon: string; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Donut({ parts, size = 168, label, value }: { parts: { value: number; color: string }[]; size?: number; label?: string; value?: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const r = 15.9155;
  let offset = 25;
  return (
    <div className="donut" style={{ width: size, height: size }}>
      <svg viewBox="0 0 42 42" width={size} height={size} aria-hidden="true">
        <circle cx="21" cy="21" r={r} fill="none" stroke="var(--line)" strokeWidth="5" />
        {total > 0 &&
          parts.map((p, i) => {
            const pct = (p.value / total) * 100;
            const el = (
              <circle
                key={i}
                cx="21"
                cy="21"
                r={r}
                fill="none"
                stroke={p.color}
                strokeWidth="5"
                strokeDasharray={`${Math.max(0, pct - 0.6)} ${100 - Math.max(0, pct - 0.6)}`}
                strokeDashoffset={offset}
              />
            );
            offset -= pct;
            return el;
          })}
      </svg>
      {(label || value) && (
        <div className="donut-center">
          <strong>{value}</strong>
          <small>{label}</small>
        </div>
      )}
    </div>
  );
}

export function Bars({ data, format }: { data: { label: string; value: number; highlight?: boolean }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="bars">
      {data.map((d) => (
        <div key={d.label} className={"bar" + (d.highlight ? " on" : "")} title={`${d.label}: ${format(d.value)}`}>
          <span className="bar-value">{d.value ? format(d.value) : ""}</span>
          <div className="bar-track">
            <div className="bar-fill" style={{ height: `${Math.max(2, (d.value / max) * 100)}%` }} />
          </div>
          <span className="bar-label">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Progress({ value, max, tone }: { value: number; max: number; tone?: "ok" | "warn" | "bad" }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const t = tone || (pct >= 100 ? "bad" : pct >= 80 ? "warn" : "ok");
  return (
    <div className={"progress progress-" + t}>
      <span style={{ width: pct + "%" }} />
    </div>
  );
}

/** Diálogos imperativos (confirmación y contraseña) con el mismo estilo de la app. */
function mountDialog<T>(render: (done: (v: T) => void) => ReactNode): Promise<T> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const done = (v: T) => {
      root.unmount();
      host.remove();
      resolve(v);
    };
    root.render(render(done));
  });
}

export function confirmDialog(opts: { title: string; text: ReactNode; ok?: string; danger?: boolean; typeToConfirm?: string }) {
  return mountDialog<boolean>((done) => <ConfirmView {...opts} done={done} />);
}
function ConfirmView({ title, text, ok, danger, typeToConfirm, done }: Parameters<typeof confirmDialog>[0] & { done: (v: boolean) => void }) {
  const [typed, setTyped] = useState("");
  return (
    <Modal open onClose={() => done(false)} title={title}>
      <div className="confirm-text">{text}</div>
      {typeToConfirm && (
        <Field label={`Escribe ${typeToConfirm} para confirmar`}>
          <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
        </Field>
      )}
      <div className="modal-actions">
        <button className="btn ghost" type="button" onClick={() => done(false)}>
          Cancelar
        </button>
        <button
          className={"btn " + (danger ? "danger" : "primary")}
          type="button"
          disabled={!!typeToConfirm && typed !== typeToConfirm}
          onClick={() => done(true)}
          autoFocus={!typeToConfirm}
        >
          {ok || "Confirmar"}
        </button>
      </div>
    </Modal>
  );
}

export function passwordDialog(confirm: boolean) {
  return mountDialog<string | null>((done) => <PasswordView confirm={confirm} done={done} />);
}
function PasswordView({ confirm, done }: { confirm: boolean; done: (v: string | null) => void }) {
  const [p, setP] = useState("");
  const [r, setR] = useState("");
  const [err, setErr] = useState("");
  return (
    <Modal open onClose={() => done(null)} title="Respaldo protegido" eyebrow="CIFRADO AES-256">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (p.length < 12) return setErr("Usa al menos 12 caracteres.");
          if (confirm && p !== r) return setErr("Las contraseñas no coinciden.");
          done(p);
        }}
      >
        <p className="muted">
          {confirm
            ? "Elige una contraseña para cifrar tu copia. Guárdala bien: sin ella no podrás recuperar el archivo. Nunca se envía al servidor."
            : "Escribe la contraseña con la que cifraste este respaldo."}
        </p>
        <Field label="Contraseña (mínimo 12 caracteres)" wide>
          <input type="password" autoComplete={confirm ? "new-password" : "current-password"} autoFocus value={p} onChange={(e) => setP(e.target.value)} />
        </Field>
        {confirm && (
          <Field label="Repite la contraseña" wide>
            <input type="password" autoComplete="new-password" value={r} onChange={(e) => setR(e.target.value)} />
          </Field>
        )}
        {err && <p className="form-error">{err}</p>}
        <div className="modal-actions">
          <button className="btn ghost" type="button" onClick={() => done(null)}>
            Cancelar
          </button>
          <button className="btn primary" type="submit">
            Continuar
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Ejecuta una acción mostrando su error como aviso. */
export async function attempt(fn: () => unknown, success?: string) {
  try {
    await fn();
    if (success) engine.notify(success, "ok");
    return true;
  } catch (e) {
    engine.notify((e as Error).message || "No se pudo completar la acción.", "error");
    return false;
  }
}
