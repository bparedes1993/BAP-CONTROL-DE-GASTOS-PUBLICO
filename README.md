# BAP Gastos v3

App web instalable (PWA) para controlar gastos, ingresos, tarjetas y deudas en soles y dólares, con sincronización entre celular y computadora, escáner de boletas, reportes PDF/Excel, respaldos cifrados y planes de pago con **prueba gratis de 14 días**.

- **Frontend:** React 19 + TypeScript + Vite (`web/`). Página de venta en `#/`, aplicación en `#/app`, demo con datos ficticios en `?demo=1#/app`.
- **Backend:** Supabase (Postgres + Auth + Realtime) con RLS, MFA para administración y validación en servidor (archivos `*.sql`).
- **Lógica compartida y probada:** `finance-model.js`, `sync-client.js`, `backup-crypto.js`, `xlsx.js` se reutilizan sin cambios desde la v2.
- **Compatibilidad:** misma base IndexedDB, mismas tablas y mismo protocolo de sincronización. Los datos locales y en la nube de la v2 se conservan al actualizar.
- **Versión clásica:** la v2 sigue disponible en `/clasico/` durante la transición.

## Desarrollo

```bash
npm ci
npm run dev        # http://localhost:5173
npm test           # 13 suites: modelo financiero, sincronización, seguridad SQL (PGlite), prueba gratis
npm run build      # genera dist/ (app, service worker, _headers, /clasico/)
```

## Publicar (Cloudflare Workers)

1. **Base de datos (una sola vez):** en Supabase → SQL Editor, ejecutar `trial.sql` (después de las migraciones existentes). Activa la prueba de 14 días por correo verificado y fija precios de lanzamiento (S/ 9.90 mensual, S/ 79 anual) solo si estaban vacíos. Es idempotente y no toca pagos ni accesos existentes.
2. **Cloudflare → Workers & Pages → bap-control-de-gastos-publico → Settings → Build:**
   - Build command: `npm ci && npm run build`
   - Deploy command: `npx wrangler deploy` (usa `wrangler.jsonc`, que publica `dist/`)
3. **Supabase → Authentication → URL Configuration:** mantener la URL actual y agregar `https://bap-control-de-gastos-publico.brparedes1993.workers.dev/clasico/` si se usará la versión clásica.
4. **Plantilla de correo:** el acceso por correo acepta código de 6 dígitos o enlace; la plantilla debe incluir `{{ .Token }}`.
5. Probar con una cuenta descartable: registro → prueba de 14 días → registrar gasto → solicitar plan → aprobar desde Administración con MFA.

`config.js` contiene solo la URL y la clave publicable de Supabase. Opcional: `supportWhatsApp: "51XXXXXXXXX"`. **Nunca** colocar `service_role`, claves SMTP ni secretos en el repositorio.

## Modelo comercial

| | Precio | Notas |
|---|---|---|
| Prueba | S/ 0 · 14 días | Automática al verificar el correo, una vez por correo (aplicada en el servidor). |
| Mensual | S/ 9.90 · 30 días | Pago por Yape, Plin o transferencia; aprobación manual con MFA. |
| Anual | S/ 79 · 365 días | ~33% de ahorro. |

Al terminar la prueba o el plan, la cuenta conserva lectura y exportación; nunca se borran datos por falta de pago. Los precios públicos de la página de venta están en `web/src/lib/pricing.ts`; los de cobro, en la tabla `bap_plans` (editables desde Administración).

## Asesor con IA (BAP Plus)

- `advisor-model.js`: puntaje de salud financiera (0–100) y resumen del mes, calculados sin IA. El puntaje es gratis para todos.
- `supabase/functions/bap-advisor/`: Edge Function que valida el nivel Plus o la prueba, el consentimiento y los límites; calcula las cifras con el motor y pide a Claude solo la redacción. Rechaza y reintenta si aparecen montos que no salen de los datos. Nunca recibe correo, fotos, notas ni comercios.
- `advisor.sql`: planes Plus (S/ 19.90 mensual, S/ 169 anual), límites (Plus: 8 planes y 150 preguntas al mes; prueba: 2 y 20), consentimiento, historial e interruptor para el administrador.
- Pruebas: `advisor.test.mjs` (Node + PostgreSQL aislado) y `supabase/functions/bap-advisor/advisor_test.ts` (`deno test -A`).

**Estado actual (01/12/2026): en pausa.** Para activarlo: guardar `ANTHROPIC_API_KEY` en Supabase, poner `aiAdvisor: true` en `config.js` (y `npm run build`), publicar los planes Plus (`update bap_plans set published=true where tier='plus'`) y activar el asesor en Administración → Planes y prueba.

Publicar desde cero: aplicar `advisor.sql` en Supabase, desplegar la función `bap-advisor` (verify_jwt desactivado: la función valida la sesión por sí misma) y guardar el secreto `ANTHROPIC_API_KEY` en Supabase → Edge Functions → Secrets. Opcional: `BAP_AI_MODEL` (por defecto `claude-sonnet-5-5`).

## Estructura

```
web/src/lib/engine.ts       motor de datos: IndexedDB, sincronización, acceso, respaldos
web/src/views/              Landing, Dashboard, Movements, Finance, Reports, Account, Admin, Terms
web/src/components/         Shell, ExpenseEditor (foto + OCR), FinanceForm, AuthDialog, UI
web/scripts/postbuild.mjs   service worker, cabeceras CSP, versión clásica
trial.sql / trial.test.mjs  prueba gratuita en servidor y sus pruebas
```

## Pendientes antes de vender a escala

- Completar razón social/RUC y revisar con un abogado `Términos` (`web/src/views/Terms.tsx`) y `privacy.html` (Ley 29733).
- SMTP de producción en Supabase para el acceso por correo.
- Dominio propio (p. ej. `bapgastos.pe`) en lugar de `workers.dev`.
- Configurar Yape/Plin/transferencia en Administración → Medios de cobro.
- Emisión de comprobantes (boleta electrónica) según tu régimen tributario.

---

# Historial v2

Aplicación web adaptable e instalable para registrar gastos desde celular y computadora.

## Monedas y medios de cobro (20/10/2026)

Gastos, ingresos, préstamos, tarjetas, cuotas y pagos admiten soles y dólares, con presupuestos y totales separados por moneda. La solicitud de plan permite elegir Yape, Plin o transferencia y consultar el titular, número/cuenta y QR configurados por el administrador con MFA. Los medios están inicialmente desactivados hasta que el titular guarde datos reales. La referencia del cliente no aprueba ni certifica un pago. Los planes mantienen su precio en soles. Ver [MONEDAS_Y_COBROS.md](MONEDAS_Y_COBROS.md), incluidas las migraciones `currencies-installments.sql` y `payment-methods.sql`, que deben aplicarse al final.

## Control comercial (09/10/2026)

Incluye Mi acceso, catálogo de planes, registro de clientes al entrar, vigencias, pago manual registrado por el administrador y auditoría. Las decisiones administrativas exigen segundo factor; el backend valida el permiso para escribir. Consulta [COMERCIAL.md](COMERCIAL.md) y [SECURITY.md](SECURITY.md). La instalación base conserva modo piloto; en este proyecto el control obligatorio se activó en Supabase el 07/10/2026 por petición del titular mediante `commercial-enforce.sql`. Las cuentas sin plan aprobado conservan lectura/exportación y no pueden guardar cambios. Google está habilitado en Supabase y esta versión activa el botón de acceso; falta comprobar el ingreso completo con una cuenta real. Ver [GOOGLE.md](GOOGLE.md). El acceso alternativo admite código o enlace por correo; SMTP sigue requiriendo credencial y prueba de entrega. Incluye autorización administrativa reservada y sincronización incremental. Ver [SMTP.md](SMTP.md). No hay cobros automáticos.

Pruebas: `npm ci` y `npm test`. El SQL está documentado en `commercial.sql` y el rol inicial en `commercial-bootstrap.sql`; no ejecutar la asignación sin autorización del titular.

## Finanzas personales

Ingresos cobrados, tarjetas, deudas, préstamos otorgados, pagos/cobros con desglose, flujo de efectivo y distribución mensual de dinero. Incluye orientación de reducción de deuda, reserva e instrumentos de simulación con supuestos explícitos. Consulta [FINANZAS.md](FINANZAS.md) para registrar correctamente saldos base y movimientos.

`finance.sql` documenta la migración de Supabase para los nuevos registros, sus políticas RLS y el enlace de compras a crédito.

## Funciones

- Fotografía de comprobantes desde la cámara del móvil o archivo del equipo.
- Lectura OCR opcional de comercio, fecha y total con Tesseract.js (requiere internet; confirma los datos antes de guardar).
- Registro y edición de categoría, método de pago, notas y foto; resumen mensual y distribución por categoría.
- Exportación del mes a PDF mediante la opción **Guardar como PDF** del navegador y archivo Excel real `.xlsx`.
- Respaldo y restauración JSON de todos los gastos y fotos.
- Datos en IndexedDB del navegador y recursos de la app almacenados para uso sin conexión después de la primera visita. OCR requiere conexión.

## Ejecutar localmente

En la carpeta del proyecto, ejecutar `python -m http.server 8000` y abrir `http://localhost:8000`. En móvil, publicar en HTTPS (por ejemplo, un alojamiento HTTPS) para permitir instalación PWA y cámara. Abrir `index.html` directamente puede limitar el almacenamiento o la instalación.

## Privacidad y límites

La aplicación usa una cuenta verificada de Google o correo para sincronizar gastos cuando Supabase está configurado. También conserva una copia local para trabajar sin conexión. Haz respaldo JSON regularmente. Borrar los datos del navegador elimina los registros locales. La lectura OCR descarga Tesseract.js y sus modelos desde servicios externos y procesa la imagen en el navegador; no se envía a un backend de BAP. La precisión varía con la fotografía. El PDF se produce mediante impresión del navegador. Esta versión no importa movimientos bancarios, no emite comprobantes ni se conecta a SUNAT.

## Sincronización automática (opcional)

La aplicación incluye inicio de sesión con Google, acceso alternativo por código/enlace al correo y sincronización en ambos sentidos. Para activarla:

1. El proyecto Supabase ya está creado. La tabla `expenses` y sus políticas de acceso por usuario ya están configuradas; `supabase.sql` documenta el esquema.
2. `config.js` ya contiene la URL del proyecto y la clave publicable. **Nunca coloques una `service_role` o `secret key` en el navegador ni en GitHub.**
3. La aplicación está disponible en https://bap-control-de-gastos-publico.brparedes1993.workers.dev/; esta dirección figura como Site URL y Redirect URL en Supabase. La anterior de GitHub Pages permanece temporalmente en Redirect URLs. El proveedor Email está habilitado.
4. Abre la aplicación en cada dispositivo, pulsa **Sincronización**, inicia sesión con la misma cuenta verificada en ambos equipos (Google, o correo con SMTP). Con un plan vigente, el primer dispositivo asociará sus registros locales a la cuenta y los subirá. El segundo descargará esos registros. Comprueba que aparecen en ambos antes de borrar datos locales.

Los cambios pendientes se guardan localmente y se reintentan al volver internet, al volver a abrir la pestaña y cada 30 segundos mientras la app está abierta. Cuando la tabla está habilitada en Supabase Realtime, el otro dispositivo recibe una señal y consulta enseguida los cambios autorizados; el temporizador sigue como respaldo. Las eliminaciones se sincronizan mediante registros de borrado. Si dos dispositivos modifican el mismo registro a la vez, prevalece el cambio con la fecha de modificación más reciente. El inicio de sesión y la primera descarga requieren conexión. No uses perfiles compartidos entre distintas cuentas; conserva un respaldo antes de cambiar de cuenta. Las fotografías comprimidas se almacenan con el gasto en la base en línea; vigila el espacio del proyecto. Los gastos existentes pueden editarse desde el botón **Editar** de cada movimiento.

Si `config.js` queda vacío, la aplicación continúa en modo local. El repositorio de publicación es público y Cloudflare sirve la aplicación por HTTPS. La sincronización entre dos dispositivos debe comprobarse entrando con el mismo correo en ambos. Sin inicio de sesión, los datos en línea no se muestran. La clave publicable es visible por diseño; las reglas RLS protegen los datos de cada usuario.

## Preparación para comercializar

La publicación en GitHub Pages queda para demostración y uso personal; el servicio comercial utiliza la dirección de Cloudflare indicada arriba. Antes de ofrecerlo a clientes, prueba el ingreso real con Google según GOOGLE.md y el flujo de alta y sincronización con dos dispositivos reales. Configura SMTP si ofrecerás acceso alternativo por correo. No hay cobros automáticos. El módulo comercial implementa planes y límites en el servidor; el control obligatorio está activo, pero faltan la prueba completa de Google real, administrador con MFA y las pruebas de salida antes de vender. Prepara aviso de privacidad, términos y contacto de soporte y verifica el procedimiento de eliminación de cuenta antes de invitar clientes.

## Estado de publicación y privacidad

`privacy.html` describe el tratamiento técnico de la versión piloto y enlaza el soporte. Falta identificar formalmente al responsable y revisar el aviso legal antes de aceptar clientes de pago. La función `account-deletion.sql` permite al usuario autenticado eliminar su propia cuenta; la FK borra sus gastos de la nube mediante `ON DELETE CASCADE`. La migración está aplicada y el botón está habilitado mediante `accountDeletion: true` en `config.js`. La comprobación de permisos confirmó que `authenticated` puede ejecutar la función y `anon` no. La eliminación efectiva debe verificarse con una cuenta de prueba descartable antes de invitar clientes. El soporte sigue disponible si falla el proceso. El usuario debe borrar por separado sus copias locales y respaldos descargados. Nunca incluir una clave administrativa en código público.

La caché PWA consulta la red cuando hay conexión y conserva la última versión disponible para uso sin conexión. Para probar una versión nueva, recarga la página conectada.

La URL `workers.dev` sirve para validar el piloto; Cloudflare recomienda usar un dominio propio para servicios comerciales importantes.

## Tiempo real

La app escucha únicamente cambios de `expenses` filtrados por el ID de la cuenta; la lectura real continúa protegida por RLS. Para habilitar eventos de la tabla, ejecutar una sola vez `realtime.sql` en SQL Editor. Si falla la conexión WebSocket, la sincronización periódica continúa. No confundir una notificación en tiempo real con confirmación de entrega de cada modificación: la fuente de verdad sigue siendo la tabla.

## Siguiente etapa comercial

Consulta [ARQUITECTURA_Y_VENTA.md](ARQUITECTURA_Y_VENTA.md) para la separación de Gastos, Legal y Contable, los requisitos previos a la venta y las pruebas de salida del piloto.

