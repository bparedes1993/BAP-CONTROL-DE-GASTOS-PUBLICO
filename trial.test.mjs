import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
const uuid = n => `20000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const NEW=uuid(1), PAID=uuid(2), ADMIN=uuid(3), UNVERIFIED=uuid(4), SUSP=uuid(5), RECREATED=uuid(6), OFF=uuid(7);
const scalar = async (sql,p=[])=>Object.values((await db.query(sql,p)).rows[0])[0];
let checks=0;
const equal=(a,b)=>{assert.deepEqual(a,b);checks++;};
const ok=v=>{assert.ok(v);checks++;};
async function denied(sql,p=[]){await assert.rejects(db.query(sql,p));checks++;}
async function actor(id,aal='aal1'){
 await db.exec('reset role');
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,aal})]);
 await db.exec(`set role ${id?'authenticated':'anon'}`);
}
const migrate=async f=>db.exec(await readFile(new URL(f,import.meta.url),'utf8'));
await db.exec(`create role anon;create role authenticated;create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
grant usage on schema public,auth to anon,authenticated;grant execute on function auth.jwt(),auth.uid() to anon,authenticated;create publication supabase_realtime;`);
for(const f of ['supabase.sql','finance.sql','commercial.sql','commercial-onboarding.sql','incremental-sync.sql','currencies-installments.sql','payment-methods.sql','commercial-enforce.sql','trial.sql','trial.sql']) await migrate(f);
const now=new Date().toISOString();
for(const [id,mail,conf] of [[NEW,'Nuevo@Example.invalid',now],[PAID,'paid@example.invalid',now],[ADMIN,'admin@example.invalid',now],[UNVERIFIED,'unv@example.invalid',null],[SUSP,'susp@example.invalid',now],[OFF,'off@example.invalid',now]])
 await db.query('insert into auth.users values($1,$2,$3)',[id,mail,conf]);
await db.query('insert into public.bap_admins(user_id) values($1)',[ADMIN]);

// Precios de lanzamiento aplicados sin tocar planes ya configurados.
equal(Number(await scalar("select price_pen from public.bap_plans where id='monthly'")),9.9);
equal(Number(await scalar("select price_pen from public.bap_plans where id='annual'")),79);
equal(await scalar("select published from public.bap_plans where id='semiannual'"),false);
equal(await scalar('select enforcement from public.bap_commercial_settings'),true);

const expense = id => [id,NEW,'2026-12-01',12.5,'Bodega','Comida','Efectivo'];
const insertExpense='insert into public.expenses(id,user_id,date,amount,merchant,category,payment) values($1,$2,$3,$4,$5,$6,$7)';

// Antes de registrarse no puede escribir.
await actor(NEW); equal(await scalar('select public.bap_can_write()'),false);
await denied(insertExpense,expense(uuid(100)));
// Registro → prueba de 14 días y escritura permitida.
await scalar('select public.bap_register_customer()');
let me=await scalar('select public.bap_my_access()');
equal(me.trial_active,true); equal(me.can_write,true); equal(me.status,'pending'); equal(me.trial_days,14);
const days=(Date.parse(me.trial_ends_at)-Date.now())/864e5; ok(days>13.9&&days<=14.01);
await db.query(insertExpense,expense(uuid(101))); checks++;
// Registrar de nuevo no extiende la prueba.
const first=me.trial_ends_at; await scalar('select public.bap_register_customer()');
equal((await scalar('select public.bap_my_access()')).trial_ends_at,first);
// No puede alterar su propia prueba.
await denied("update public.bap_access set trial_ends_at=now()+interval '1 year'");
await denied("select bap_private.grant_trial($1)",[NEW]);
await denied('select public.bap_admin_trial_days(90)');
// Expiración: sin escritura, lectura conservada.
await db.exec('reset role'); await db.query("update public.bap_access set trial_ends_at=now()-interval '1 minute' where user_id=$1",[NEW]);
await actor(NEW); me=await scalar('select public.bap_my_access()');
equal(me.trial_active,false); equal(me.can_write,false);
await denied(insertExpense,expense(uuid(102)));
equal(Number(await scalar('select count(*) from public.expenses')),1);
// Una prueba por correo: eliminar y recrear la cuenta (mismo correo, otra mayúscula) no concede otra.
await db.exec('reset role'); await db.query('delete from auth.users where id=$1',[NEW]);
await db.query('insert into auth.users values($1,$2,$3)',[RECREATED,'  nuevo@example.INVALID',now]);
await actor(RECREATED); await scalar('select public.bap_register_customer()');
me=await scalar('select public.bap_my_access()'); equal(me.trial_active,false); equal(me.trial_ends_at,null); equal(me.can_write,false);
// Correo no verificado: sin registro ni prueba.
await actor(UNVERIFIED); await denied('select public.bap_register_customer()');
// Cuenta suspendida o con plan: no recibe prueba.
await db.exec('reset role');
await db.query("insert into public.bap_access(user_id,status) values($1,'suspended')",[SUSP]);
await actor(SUSP); await scalar('select public.bap_register_customer()');
equal((await scalar('select public.bap_my_access()')).trial_active,false);
await actor(PAID); await scalar('select public.bap_register_customer()'); // recibe prueba
await actor(ADMIN,'aal2'); await scalar("select public.bap_admin_decide($1,$2,'active','monthly',30,9.90,'yape','OP-1')",[uuid(200),PAID]);
await actor(PAID); me=await scalar('select public.bap_my_access()');
equal(me.status,'active'); equal(me.trial_active,false); equal(me.can_write,true);
// Administrador con MFA puede desactivar la prueba para cuentas nuevas.
await actor(ADMIN); await denied('select public.bap_admin_trial_days(0)');
await actor(ADMIN,'aal2'); await denied('select public.bap_admin_trial_days(91)');
await scalar('select public.bap_admin_trial_days(0)');
await actor(OFF); await scalar('select public.bap_register_customer()');
me=await scalar('select public.bap_my_access()'); equal(me.trial_active,false); equal(me.can_write,false);
// Anónimo sin acceso.
await actor(null); await denied('select public.bap_my_access()'); await denied('select public.bap_register_customer()');
await db.exec('reset role');
// La auditoría de la cuenta eliminada se borra en cascada; queda la de PAID.
equal(Number(await scalar("select count(*) from public.bap_audit where action='trial_started'")),1);
equal(Number(await scalar('select count(*) from bap_private.trial_claims')),2);
console.log(`Free trial: ${checks} checks passed (isolated PostgreSQL; no production data).`);
