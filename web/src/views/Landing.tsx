import { useState } from "react";
import { PRICING, annualMonthly, annualSaving, plusEnabled } from "../lib/pricing";
import { pen } from "../lib/format";
import { engine } from "../lib/engine";
import { config } from "../lib/legacy";
import { Logo } from "../components/Logo";

const FEATURES = [
  { icon: "📸", title: "Escanea tus boletas", text: "Toma una foto y BAP lee el comercio, la fecha y el total. Tú solo confirmas." },
  { icon: "💳", title: "Tarjetas sin sorpresas", text: "Registra el día de corte y de pago: cada compra se programa sola en tu próxima fecha de pago." },
  { icon: "📉", title: "Sal de deudas con un plan", text: "Método avalancha o bola de nieve: te dice cuánto abonar y a qué deuda primero." },
  { icon: "🇵🇪", title: "Soles y dólares", text: "Presupuestos y reportes separados por moneda, sin conversiones inventadas." },
  { icon: "🔄", title: "Celular y computadora", text: "Tus datos se sincronizan entre dispositivos y funcionan sin internet." },
  { icon: "🔒", title: "Tus datos son tuyos", text: "Cada cuenta está aislada, respaldos cifrados con tu contraseña y exportación a Excel y PDF." },
];

const FAQ = [
  ["¿Necesito tarjeta para la prueba gratis?", `No. Creas tu cuenta con Google o tu correo y usas todo BAP durante ${PRICING.trialDays} días sin pagar nada. No hay cobros automáticos.`],
  ["¿Cómo pago después de la prueba?", "Con Yape, Plin o transferencia bancaria en soles. Eliges tu plan dentro de la app, ves los datos de pago y activamos tu acceso al confirmar el abono."],
  ["¿Qué pasa con mis datos si no renuevo?", "Nada se borra. Puedes seguir consultando y exportando tus registros; solo se pausa el registro de nuevos movimientos hasta que renueves."],
  ["¿BAP se conecta a mi banco?", "No. BAP nunca te pide claves bancarias. Tú registras tus movimientos (o los escaneas) y BAP organiza todo por ti."],
  ["¿Funciona en iPhone y Android?", "Sí. BAP es una app web instalable: ábrela en tu navegador y elige “Agregar a pantalla de inicio”. También funciona en computadora."],
  ["¿Qué hace el asesor con IA de BAP Plus?", "Cada mes analiza tus ingresos, gastos y deudas y te entrega un plan claro: cuánto gastar, qué deuda pagar primero, cuánto ahorrar y 3 acciones concretas. Además puedes hacerle preguntas. Las cifras salen de tus propios registros y nunca te recomienda productos financieros específicos."],
  ["¿Puedo cancelar cuando quiera?", "Sí. No hay suscripción automática: cada periodo lo pagas tú. Si no renuevas, simplemente no se cobra nada."],
];

export function Landing() {
  const plus = plusEnabled();
  const [open, setOpen] = useState<number | null>(0);
  const start = () => {
    location.hash = "#/app";
    if (engine.state.configured && !engine.state.user) engine.openAuth(true);
  };
  const whatsapp = config.supportWhatsApp || "51904170143";
  return (
    <div className="landing">
      <header className="l-nav">
        <a href="#/" className="l-brand" aria-label="BAP Gastos">
          <Logo /> <span>BAP <b>Gastos</b></span>
        </a>
        <nav>
          <a href="#funciones" onClick={scrollTo("funciones")}>Funciones</a>
          <a href="#precios" onClick={scrollTo("precios")}>Precios</a>
          <a href="#preguntas" onClick={scrollTo("preguntas")}>Preguntas</a>
        </nav>
        <div className="l-nav-cta">
          <a className="btn ghost sm hide-sm" href="#/app" onClick={(e) => { e.preventDefault(); engine.state.user ? (location.hash = "#/app") : start(); }}>
            {engine.state.user ? "Abrir app" : "Ingresar"}
          </a>
          <button className="btn primary sm" onClick={start}>Prueba gratis</button>
        </div>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <span className="pill">✨ {PRICING.trialDays} días gratis · sin tarjeta</span>
          <h1>
            Tu dinero bajo control, <span className="grad">en minutos al día.</span>
          </h1>
          <p className="lead">
            BAP Gastos ordena tus gastos, tarjetas y deudas en un solo lugar. Escanea boletas, conoce tu fecha de pago y
            recibe un plan claro para ahorrar y salir de deudas. Hecho para el Perú, en soles y dólares.
          </p>
          <div className="hero-cta">
            <button className="btn primary lg" onClick={start}>Empieza gratis</button>
            <a className="btn ghost lg" href="?demo=1#/app">Ver demo en vivo →</a>
          </div>
          <ul className="hero-checks">
            <li>✓ Sin claves bancarias</li>
            <li>✓ Funciona sin internet</li>
            <li>✓ Paga con Yape o Plin</li>
          </ul>
        </div>
        <div className="hero-visual" aria-hidden="true">
          <PhoneMock />
        </div>
      </section>

      <section className="strip">
        <div><strong>100%</strong><span>tus datos aislados por cuenta</span></div>
        <div><strong>PEN · USD</strong><span>presupuesto por moneda</span></div>
        <div><strong>PDF · Excel</strong><span>reportes en un clic</span></div>
        <div><strong>{pen(PRICING.monthly)}</strong><span>al mes, después de la prueba</span></div>
      </section>

      <section className="l-section" id="funciones">
        <span className="eyebrow center">TODO LO QUE NECESITAS</span>
        <h2 className="center">Deja de preguntarte a dónde se fue tu sueldo</h2>
        <p className="center muted l-sub">Las apps de banco muestran movimientos. BAP te dice qué hacer con tu dinero.</p>
        <div className="features">
          {FEATURES.map((f) => (
            <article key={f.title} className="feature">
              <div className="feature-icon">{f.icon}</div>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      {plus && (<section className="l-section ai-section">
        <div className="ai-copy">
          <span className="eyebrow">✦ NUEVO · BAP PLUS</span>
          <h2>Tu asesor financiero personal, con inteligencia artificial</h2>
          <p className="lead">Cada mes revisa tus ingresos, gastos y deudas, y te dice qué hacer: cuánto gastar, qué deuda pagar primero y cuánto ahorrar. Como un asesor, pero a tu ritmo y por menos de S/ 1 al día.</p>
          <ul className="checks">
            <li>Puntaje de salud financiera de 0 a 100</li>
            <li>Plan mensual con montos reales, no consejos genéricos</li>
            <li>Fecha estimada para salir de deudas y cuánto ahorras en intereses</li>
            <li>Chat “Pregúntale a BAP”: “¿me alcanza para comprar esto en cuotas?”</li>
          </ul>
          <div className="hero-cta">
            <button className="btn primary lg" onClick={start}>Probarlo gratis</button>
            <a className="btn ghost lg" href="?demo=1#/app/asesor">Ver ejemplo</a>
          </div>
        </div>
        <div className="ai-visual" aria-hidden="true">
          <div className="ai-score"><b>72</b><small>Salud financiera · Buena</small></div>
          <div className="bubble assistant"><b>Tu mes en una frase</b><br />Puedes destinar S/ 1,744 a ahorro y deudas. Abona S/ 1,220 extra a tu Visa y terminas de pagarla 9 meses antes.</div>
          <div className="bubble user">¿Me alcanza para un celular de S/ 1,500 en cuotas?</div>
          <div className="bubble assistant">Te alcanza, pero tu Visa cobra 64.5% TEA. Mejor separa S/ 500 al mes y cómpralo al contado en marzo.</div>
        </div>
      </section>)}

      <section className="l-section steps-wrap">
        <span className="eyebrow center">ASÍ DE SIMPLE</span>
        <h2 className="center">Empieza en 3 pasos</h2>
        <ol className="steps">
          <li><b>1</b><h3>Crea tu cuenta</h3><p>Con Google o tu correo. Tu prueba de {PRICING.trialDays} días empieza al instante.</p></li>
          <li><b>2</b><h3>Registra o escanea</h3><p>Agrega tus gastos, ingresos, tarjetas y préstamos en segundos.</p></li>
          <li><b>3</b><h3>Sigue tu plan</h3><p>Ve cuánto puedes gastar, qué pagar primero y cuánto ahorrar este mes.</p></li>
        </ol>
      </section>

      <section className="l-section" id="precios">
        <span className="eyebrow center">PRECIOS CLAROS</span>
        <h2 className="center">Menos que un café al mes</h2>
        <p className="center muted l-sub">{plus ? "Control completo en todos los planes; el asesor con IA en Plus." : "Todas las funciones en todos los planes."} Sin cobros automáticos.</p>
        <div className={"pricing" + (plus ? "" : " three")}>
          <article className="price-card">
            <h3>Prueba gratis</h3>
            <div className="price"><strong>S/ 0</strong><span>{PRICING.trialDays} días</span></div>
            <ul><li>Todas las funciones</li><li>Sin tarjeta de crédito</li><li>Tus datos se conservan</li></ul>
            <button className="btn ghost block" onClick={start}>Empezar prueba</button>
          </article>
          <article className="price-card">
            <h3>Mensual</h3>
            <div className="price"><strong>{pen(PRICING.monthly)}</strong><span>por mes</span></div>
            <ul><li>Gastos, ingresos y deudas</li><li>Sincronización ilimitada</li><li>Escáner de boletas</li><li>Reportes PDF y Excel</li></ul>
            <button className="btn ghost block" onClick={start}>Elegir mensual</button>
          </article>
          <article className={"price-card" + (plus ? "" : " featured")}>
            <span className="badge">Ahorra {annualSaving}%</span>
            <h3>Anual</h3>
            <div className="price"><strong>{pen(PRICING.annual)}</strong><span>por año · {pen(annualMonthly)}/mes</span></div>
            <ul><li>Todo lo del plan mensual</li><li>Paga una vez al año</li><li>Soporte prioritario por WhatsApp</li></ul>
            <button className={"btn block " + (plus ? "ghost" : "primary")} onClick={start}>Elegir anual</button>
          </article>
          {plus && <article className="price-card featured">
            <span className="badge">✦ Con IA</span>
            <h3>Plus</h3>
            <div className="price"><strong>{pen(PRICING.plusMonthly)}</strong><span>por mes · o {pen(PRICING.plusAnnual)} al año</span></div>
            <ul><li>Todo lo del plan anual</li><li>Asesor financiero con IA</li><li>Plan mensual personalizado</li><li>Chat “Pregúntale a BAP”</li></ul>
            <button className="btn primary block" onClick={start}>Elegir Plus</button>
          </article>}
        </div>
        <p className="center muted small">Pagos en soles con Yape, Plin o transferencia bancaria.</p>
      </section>

      <section className="l-section" id="preguntas">
        <span className="eyebrow center">PREGUNTAS FRECUENTES</span>
        <h2 className="center">¿Tienes dudas?</h2>
        <div className="faq">
          {FAQ.filter(([q]) => plus || !q.includes("asesor con IA")).map(([q, a], i) => (
            <div key={q} className={"faq-item" + (open === i ? " open" : "")}>
              <button onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
                {q}
                <span>{open === i ? "−" : "+"}</span>
              </button>
              {open === i && <p>{a}</p>}
            </div>
          ))}
        </div>
      </section>

      <section className="final-cta">
        <h2>Empieza hoy. Tu yo del próximo mes te lo agradecerá.</h2>
        <p>{PRICING.trialDays} días gratis, sin tarjeta y sin compromiso.</p>
        <div className="hero-cta center">
          <button className="btn light lg" onClick={start}>Crear mi cuenta gratis</button>
          <a className="btn outline-light lg" href={`https://wa.me/${whatsapp}?text=${encodeURIComponent("Hola, quiero saber más de BAP Gastos")}`} target="_blank" rel="noopener">Hablar por WhatsApp</a>
        </div>
      </section>

      <footer className="l-foot">
        <div className="l-brand"><Logo /> <span>BAP <b>Gastos</b></span></div>
        <nav>
          <a href="./privacy.html">Privacidad</a>
          <a href="#/terminos">Términos</a>
          <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener">Soporte</a>
          <a href="?demo=1#/app">Demo</a>
        </nav>
        <small>© {new Date().getFullYear()} BAP · Hecho en Perú 🇵🇪</small>
      </footer>
    </div>
  );
}

function scrollTo(id: string) {
  return (e: React.MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };
}

function PhoneMock() {
  const cats = [
    ["Alimentación", 42, "#14b87a"],
    ["Hogar", 21, "#f59e0b"],
    ["Servicios", 17, "#06b6d4"],
    ["Transporte", 12, "#3b82f6"],
  ] as const;
  return (
    <div className="phone">
      <div className="phone-notch" />
      <div className="phone-screen">
        <div className="pm-head"><small>Diciembre</small><b>Hola 👋</b></div>
        <div className="pm-balance">
          <small>Puedes gastar este mes</small>
          <strong>S/ 1,284.50</strong>
          <div className="pm-bar"><span style={{ width: "58%" }} /></div>
          <small>58% del presupuesto usado</small>
        </div>
        <div className="pm-cats">
          {cats.map(([n, p, c]) => (
            <div key={n}><span style={{ background: c }} />{n}<b>{p}%</b></div>
          ))}
        </div>
        <div className="pm-alert">💳 Visa Oro vence el 10 · S/ 480.00</div>
        <div className="pm-list">
          <div><i>🛒</i><span>Plaza Vea<small>Alimentación</small></span><b>-S/ 186.40</b></div>
          <div><i>🚌</i><span>Uber<small>Transporte</small></span><b>-S/ 18.50</b></div>
          <div><i>💡</i><span>Luz del Sur<small>Servicios</small></span><b>-S/ 96.20</b></div>
        </div>
      </div>
      <div className="float-card fc1">📸 Boleta leída<br /><b>S/ 54.90</b></div>
      <div className="float-card fc2">🎯 Plan de deudas<br /><b>Libre en 14 meses</b></div>
    </div>
  );
}
