import { useState } from "react";
import { engine } from "../lib/engine";
import { useEngine } from "../lib/hooks";
import { config } from "../lib/legacy";
import { PRICING } from "../lib/pricing";
import { Field, Modal } from "./ui";

export function AuthDialog() {
  const { authOpen } = useEngine();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const close = () => {
    engine.openAuth(false);
    setMsg("");
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg("");
    try {
      await fn();
    } catch (e) {
      const m = (e as Error).message || "";
      setMsg(/rate|seconds/i.test(m) ? "Espera unos segundos antes de pedir otro código." : /expired|invalid/i.test(m) ? "El código no es válido o venció. Pide uno nuevo." : "No se pudo completar. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={authOpen} onClose={close} title="Crea tu cuenta o inicia sesión" eyebrow={`PRUEBA GRATIS DE ${PRICING.trialDays} DÍAS`}>
      <div className="auth">
        <p className="muted">Un solo acceso para tu celular y tu computadora. Sin tarjeta y sin cobros automáticos.</p>
        {config.googleLoginEnabled !== false && (
          <button className="btn google block" disabled={busy} onClick={() => run(() => engine.signInGoogle())}>
            <GoogleIcon /> Continuar con Google
          </button>
        )}
        <div className="divider"><span>o con tu correo</span></div>
        {!sent ? (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await engine.sendEmailCode(email);
                setSent(true);
              });
            }}
          >
            <Field label="Correo electrónico" wide>
              <input type="email" required autoComplete="email" inputMode="email" placeholder="tu@correo.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <button className="btn primary block" disabled={busy}>{busy ? "Enviando…" : "Enviarme un código"}</button>
          </form>
        ) : (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => engine.verifyEmailCode(email, code));
            }}
          >
            <p className="muted small">
              Enviamos un código y un enlace a <b>{email}</b>. Escribe el código o abre el enlace en este mismo navegador. Revisa también spam.
            </p>
            <Field label="Código de verificación" wide>
              <input inputMode="numeric" autoComplete="one-time-code" required maxLength={10} value={code} onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))} autoFocus />
            </Field>
            <button className="btn primary block" disabled={busy}>{busy ? "Verificando…" : "Entrar"}</button>
            <button type="button" className="btn link" onClick={() => { setSent(false); setCode(""); }}>Usar otro correo</button>
          </form>
        )}
        {msg && <p className="form-error">{msg}</p>}
        <p className="legal small">
          Al continuar aceptas los <a href="#/terminos" onClick={close}>Términos</a> y el <a href="./privacy.html">Aviso de privacidad</a>. BAP nunca recibe tu contraseña de Google.
        </p>
      </div>
    </Modal>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
