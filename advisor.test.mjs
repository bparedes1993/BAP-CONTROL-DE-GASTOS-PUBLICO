import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const M = require('./finance-model.js');
const A = require('./advisor-model.js');
let checks = 0;
const equal = (a,b) => {assert.deepEqual(a,b); checks++;};
const ok = v => {assert.ok(v); checks++;};

// ---------- Modelo determinista ----------
const rec = (id,kind,data) => ({id:`30000000-0000-4000-8000-${String(id).padStart(12,'0')}`,kind,data:{currency:'PEN',...data},owner_id:null,updated_at:'2026-12-01T00:00:00Z',deleted:false});
const records = [
  rec(1,'settings',{income:null,expenses:2000,reserve:300,emergency:1200,targetMonths:3,debtPercent:80,strategy:'avalanche'}),
  rec(2,'income',{name:'Sueldo',amount:4000,date:'2026-12-01',source:'Sueldo'}),
  rec(3,'debt',{name:'Visa',type:'card',balance:3000,date:'2026-10-01',minimum:200,tea:60,limit:5000,due:'2026-12-20'}),
];
const exp = (i,date,amount,category,extra={}) => ({id:`40000000-0000-4000-8000-${String(i).padStart(12,'0')}`,date,amount,category,currency:'PEN',payment:'Efectivo',deleted:false,...extra});
const expenses = [
  exp(1,'2026-12-01',800,'Alimentación'), exp(2,'2026-12-01',300,'Ocio'), exp(3,'2026-12-01',150,'Otros'),
  exp(4,'2026-11-05',700,'Alimentación'), exp(5,'2026-11-09',200,'Ocio'), exp(6,'2026-10-05',650,'Alimentación'),
  exp(7,'2026-09-05',600,'Alimentación'), exp(8,'2026-12-01',99,'Ocio',{currency:'USD'}), exp(9,'2026-12-01',50,'Ocio',{deleted:true}),
];
const a = M.analyze(records, expenses, '2026-12', '2026-12-01', 'PEN');
const s = A.buildSnapshot({analysis:a, expenses, period:'2026-12', currency:'PEN', model:M});
equal(s.income, 4000);
equal(s.spending.thisMonth, 1250);                 // excluye USD y eliminados
equal(s.spending.average3Months, round2((700+200+650+600)/3));
equal(s.spending.byCategory[0].name, 'Alimentación');
equal(s.spending.essentialMonthly, 800);
equal(s.emergency.target, 2400);
equal(s.emergency.gap, 1200);
equal(s.emergency.monthlyToReachIn12, 100);
equal(s.cuts.map(c=>c.category), ['Ocio','Otros']);
equal(s.cuts[0].saving, 60);
equal(s.debts.length, 1);
ok(s.debts[0].payoffMonths > 0);
equal(s.investReady, false);                       // deuda cara + fondo incompleto
ok(s.score.value >= 0 && s.score.value <= 100);
equal(s.score.factors.reduce((t,f)=>t+f.max,0), 100);
ok(JSON.stringify(s).indexOf('Efectivo') === -1); // sin método de pago ni comercios
// Sin datos: puntaje bajo y sin errores
const empty = A.buildSnapshot({analysis:M.analyze([],[], '2026-12','2026-12-01','PEN'), expenses:[], period:'2026-12', currency:'PEN', model:M});
equal(empty.rule503020, null);
equal([empty.score.value, empty.score.grade], [0, 'Sin datos']);
// Validador de cifras
equal(A.unsupportedFigures('Gastaste S/ 1,250.00 y tu ingreso es S/ 4,000.00.', s), []);
equal(A.unsupportedFigures('Ahorra S/ 60 en Ocio.', s), []);
equal(A.unsupportedFigures('Podrías invertir S/ 7,777.00 ya.', s), ['S/ 7,777.00']);
equal(A.unsupportedFigures('Te faltan S/ 1,200.00 (99% listo).', s), []);
// Plan de plantilla solo usa cifras permitidas
const tpl = A.templatePlan(s, 'diciembre');
ok(tpl.includes('## Tu plan para diciembre'));
equal(A.unsupportedFigures(tpl, s), []);
function round2(v){return Math.round(v*100)/100;}

// ---------- Servidor: nivel Plus, consentimiento y límites ----------
const db = new PGlite();
const uuid = n => `50000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const TRIAL=uuid(1), PLUS=uuid(2), BASIC=uuid(3), NONE=uuid(4), ADMIN=uuid(5);
const scalar = async (sql,p=[]) => Object.values((await db.query(sql,p)).rows[0])[0];
async function denied(sql,p=[]) {await assert.rejects(db.query(sql,p)); checks++;}
async function actor(id,aal='aal1',role) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,aal})]);
  await db.exec(`set role ${role || (id?'authenticated':'anon')}`);
}
const migrate = async f => db.exec(await readFile(new URL(f,import.meta.url),'utf8'));
await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
grant usage on schema public,auth to anon,authenticated,service_role;grant execute on function auth.jwt(),auth.uid() to anon,authenticated,service_role;create publication supabase_realtime;`);
for (const f of ['supabase.sql','finance.sql','commercial.sql','commercial-onboarding.sql','incremental-sync.sql','currencies-installments.sql','payment-methods.sql','commercial-enforce.sql','trial.sql','advisor.sql','advisor.sql']) await migrate(f);
const now = new Date().toISOString();
for (const [id,i] of [[TRIAL,1],[PLUS,2],[BASIC,3],[NONE,4],[ADMIN,5]]) await db.query('insert into auth.users values($1,$2,$3)',[id,`u${i}@example.invalid`,now]);
await db.query('insert into public.bap_admins(user_id) values($1)',[ADMIN]);
equal(Number(await scalar("select price_pen from public.bap_plans where id='plus_monthly'")), 19.9);
equal(await scalar("select tier from public.bap_plans where id='plus_annual'"), 'plus');
equal(await scalar("select tier from public.bap_plans where id='monthly'"), 'basic');
// Prueba gratuita: nivel trial con límites reducidos y consentimiento obligatorio
await actor(TRIAL); await scalar('select public.bap_register_customer()');
let st = await scalar('select public.bap_ai_status()');
equal([st.tier, st.consent, st.plans_limit, st.messages_limit], ['trial', false, 2, 20]);
await denied("select public.bap_ai_begin('plan')");                       // sin consentimiento
await scalar('select public.bap_ai_consent(true)');
await denied("select public.bap_ai_begin('hack')");
st = await scalar("select public.bap_ai_begin('plan')"); equal(st.plans_used, 1);
await scalar("select public.bap_ai_begin('plan')");
await denied("select public.bap_ai_begin('plan')");                       // límite de 2
await scalar("select public.bap_ai_begin('chat')");
equal((await scalar('select public.bap_ai_status()')).messages_used, 1);
// El usuario no puede devolverse cupo ni escribir uso/planes directamente
await denied(`select public.bap_ai_refund('${TRIAL}','plan')`);
await denied("update public.bap_ai_usage set plans=0");
await denied("insert into public.bap_ai_plans(user_id,period,currency,content) values(auth.uid(),'2026-12','PEN','x')");
// La Edge Function (service_role) sí puede devolver la consulta si el proveedor falla
await actor(null,'aal1','service_role'); await scalar(`select public.bap_ai_refund('${TRIAL}','plan')`);
await actor(TRIAL); equal((await scalar('select public.bap_ai_status()')).plans_used, 1);
// Guardar y leer solo planes propios
const planId = await scalar("select public.bap_ai_save_plan('2026-12','PEN','## Plan',72,false)");
ok(planId);
await denied("select public.bap_ai_save_plan('diciembre','PEN','x',50,false)");
await denied("select public.bap_ai_save_plan('2026-12','EUR','x',50,false)");
equal(Number(await scalar('select count(*) from public.bap_ai_plans')), 1);
// Plan básico pagado: sin asesor
await actor(BASIC); await scalar('select public.bap_register_customer()'); await scalar('select public.bap_ai_consent(true)');
await actor(ADMIN,'aal2');
await scalar("select public.bap_admin_decide($1,$2,'active','monthly',30)",[uuid(90),BASIC]);
await actor(BASIC);
equal((await scalar('select public.bap_ai_status()')).tier, 'none');
await denied("select public.bap_ai_begin('chat')");
await denied("select public.bap_ai_save_plan('2026-12','PEN','x',50,false)");
equal(Number(await scalar('select count(*) from public.bap_ai_plans')), 0);      // no ve planes ajenos
// Plus: límites completos (la cuenta debe existir antes de aprobar)
await actor(PLUS); await scalar('select public.bap_register_customer()'); await scalar('select public.bap_ai_consent(true)');
await actor(ADMIN,'aal2'); await scalar("select public.bap_admin_decide($1,$2,'active','plus_monthly',30,19.90,'yape','OP-PLUS-2')",[uuid(92),PLUS]);
await actor(PLUS); st = await scalar('select public.bap_ai_status()');
equal([st.tier, st.plans_limit, st.messages_limit], ['plus', 8, 150]);
await scalar("select public.bap_ai_begin('plan')");
// Sin prueba ni plan: sin asesor
await actor(NONE); equal((await scalar('select public.bap_ai_status()')).tier, 'none');
// Interruptor del administrador (requiere MFA)
await actor(ADMIN); await denied('select public.bap_admin_ai_enabled(false)');
await actor(ADMIN,'aal2'); await scalar('select public.bap_admin_ai_enabled(false)');
equal((await scalar('select public.bap_ai_status()')).tier, 'plus');
await actor(PLUS); await denied("select public.bap_ai_begin('chat')");
await actor(ADMIN,'aal2'); await scalar('select public.bap_admin_ai_enabled(true)');
// Anónimo
await actor(null); await denied('select public.bap_ai_status()'); await denied("select public.bap_ai_begin('plan')");
// Revocar consentimiento bloquea nuevas consultas
await actor(PLUS); await scalar('select public.bap_ai_consent(false)'); await denied("select public.bap_ai_begin('chat')");
console.log(`AI advisor: ${checks} checks passed (deterministic model + isolated PostgreSQL).`);
// Las copias de la Edge Function deben coincidir con los módulos de la raíz (npm run sync:advisor).
for (const f of ['finance-model.js','advisor-model.js']) {
  const a = await readFile(new URL(f, import.meta.url), 'utf8');
  const b = await readFile(new URL('supabase/functions/bap-advisor/' + f, import.meta.url), 'utf8');
  assert.equal(a, b, `${f} desincronizado: ejecuta npm run sync:advisor`);
}
console.log('Edge Function shared modules in sync.');
