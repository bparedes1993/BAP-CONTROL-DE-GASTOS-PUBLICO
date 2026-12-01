import { PRICING } from "../lib/pricing";
import { pen } from "../lib/format";
import { plusEnabled } from "../lib/pricing";
import { Logo } from "../components/Logo";

// Borrador base. Debe revisarlo un abogado y completarse con los datos del titular antes de cobrar.
export function Terms() {
  return (
    <div className="legal-page">
      <a className="l-brand" href="#/"><Logo /> <span>BAP <b>Gastos</b></span></a>
      <article className="card">
        <span className="eyebrow">BORRADOR · VERSIÓN 1</span>
        <h1>Términos y condiciones de uso</h1>
        <p className="muted">Última actualización: diciembre de 2026. [Completar razón social, RUC y domicilio del titular.]</p>
        <h2>1. El servicio</h2>
        <p>BAP Gastos es una herramienta para registrar y organizar gastos, ingresos, tarjetas y deudas personales. Los cálculos y recomendaciones son orientativos, se basan en los datos que tú registras y no constituyen asesoría financiera, legal ni tributaria. BAP no se conecta a tus cuentas bancarias, no mueve dinero y no emite comprobantes.</p>
        <h2>2. Cuenta</h2>
        <p>Accedes con Google o con un código enviado a tu correo. Eres responsable de mantener el acceso a ese correo. Una misma cuenta puede usarse en varios dispositivos.</p>
        <h2>3. Prueba gratuita y planes</h2>
        <p>Cada correo verificado puede usar una prueba gratuita de {PRICING.trialDays} días. Luego puedes contratar un plan mensual ({pen(PRICING.monthly)}) o anual ({pen(PRICING.annual)}), pagado en soles por Yape, Plin o transferencia. El plan se activa cuando BAP confirma el abono. No hay renovación ni cobro automático. Los precios pueden cambiar para periodos futuros; los periodos ya pagados se respetan.</p>
        {plusEnabled() && (<>
        <h2>3.1 BAP Plus y asesor con IA</h2>
        <p>BAP Plus ({pen(PRICING.plusMonthly)} al mes o {pen(PRICING.plusAnnual)} al año) incluye un asesor que usa inteligencia artificial para explicar tu situación y proponer un plan mensual con base en tus registros. Es orientación educativa: no es asesoría financiera, legal, tributaria ni de inversión, no recomienda productos ni entidades específicas y puede contener errores. Revisa las cifras antes de tomar decisiones. Cada plan tiene un límite mensual de consultas indicado en la app.</p>
        </>)}
        <h2>4. Fin del plan</h2>
        <p>Si tu prueba o plan termina, conservas el acceso de lectura y exportación de tus datos. No borramos tus datos por falta de pago. Puedes eliminar tu cuenta en cualquier momento desde “Mi cuenta”.</p>
        <h2>5. Reembolsos</h2>
        <p>[Definir política de reembolsos, por ejemplo: dentro de los 7 días siguientes al pago si no estás satisfecho.]</p>
        <h2>6. Uso aceptable</h2>
        <p>No uses BAP para actividades ilícitas ni intentes acceder a datos de otros usuarios. No registres números completos de tarjetas, CVV ni contraseñas.</p>
        <h2>7. Disponibilidad y respaldos</h2>
        <p>Trabajamos para mantener el servicio disponible, pero puede haber interrupciones. Te recomendamos descargar respaldos cifrados periódicamente.</p>
        <h2>8. Privacidad</h2>
        <p>El tratamiento de tus datos personales se describe en el <a href="./privacy.html">Aviso de privacidad</a>, conforme a la Ley N.º 29733 de Protección de Datos Personales.</p>
        <h2>9. Contacto</h2>
        <p>[Correo de soporte] · WhatsApp +51 904 170 143.</p>
        <p><a className="btn ghost sm" href="#/">← Volver</a></p>
      </article>
    </div>
  );
}
