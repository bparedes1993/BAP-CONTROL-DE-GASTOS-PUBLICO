-- BAP v3: prueba gratuita automática y precios de lanzamiento.
-- Aplicar al final, después de payment-methods.sql. Idempotente.
-- Si se reaplican commercial.sql, commercial-onboarding.sql o payment-methods.sql, reaplicar este archivo al final.
-- No concede planes pagados, no registra pagos ni asigna administradores.
begin;

-- Días de prueba configurables (0 desactiva la prueba para cuentas nuevas).
alter table public.bap_commercial_settings add column if not exists trial_days integer not null default 14;
do $$ begin
 if not exists(select 1 from pg_constraint where conname='bap_settings_trial_days_check') then
  alter table public.bap_commercial_settings add constraint bap_settings_trial_days_check check(trial_days between 0 and 90);
 end if;
end $$;

alter table public.bap_access add column if not exists trial_ends_at timestamptz;

-- Una prueba por correo verificado, aunque la cuenta se elimine y se vuelva a crear.
-- Solo se guarda un hash del correo normalizado; sin acceso para clientes.
create table if not exists bap_private.trial_claims (
 email_hash text primary key,
 claimed_at timestamptz not null default now()
);
revoke all on bap_private.trial_claims from public,anon,authenticated;

-- Precios de lanzamiento en soles. Solo completa precios vacíos: no sobrescribe los fijados por el titular.
update public.bap_plans set price_pen=9.90 where id='monthly' and price_pen is null;
update public.bap_plans set price_pen=79.00 where id='annual' and price_pen is null;
update public.bap_plans set published=false where id='semiannual' and price_pen is null;

create or replace function bap_private.grant_trial(u uuid)
returns void language plpgsql security definer set search_path=''
as $$ declare days integer; mail text; h text; a public.bap_access; inserted text; begin
 select trial_days into days from public.bap_commercial_settings where id;
 if coalesce(days,0)<=0 then return; end if;
 select * into a from public.bap_access where user_id=u for update;
 -- Solo cuentas que nunca tuvieron prueba, plan, pago ni sanción.
 if a.user_id is null or a.trial_ends_at is not null or a.plan_id is not null or a.status<>'pending'
  or exists(select 1 from public.bap_payments where user_id=u) then return; end if;
 select lower(trim(email)) into mail from auth.users where id=u and email_confirmed_at is not null;
 if mail is null or mail='' then return; end if;
 h:=md5('bap-trial:' || mail);
 insert into bap_private.trial_claims(email_hash) values(h) on conflict do nothing returning email_hash into inserted;
 if inserted is null then return; end if;
 update public.bap_access set trial_ends_at=now()+make_interval(days=>days),updated_at=now() where user_id=u;
 insert into public.bap_audit(id,actor_id,user_id,action,detail)
 values(gen_random_uuid(),u,u,'trial_started',jsonb_build_object('days',days));
end $$;

create or replace function public.bap_register_customer()
returns void language plpgsql security definer set search_path=''
as $$ declare u uuid := bap_private.require_user(); inserted_id uuid; begin
 perform pg_advisory_xact_lock(hashtextextended(u::text,417));
 insert into public.bap_access(user_id,last_seen_at) values(u,now())
 on conflict(user_id) do nothing returning user_id into inserted_id;
 if inserted_id is not null then
  insert into public.bap_audit(id,actor_id,user_id,action,detail)
  values(gen_random_uuid(),u,u,'account_registered',jsonb_build_object('status','pending'));
 else
  update public.bap_access set last_seen_at=now()
  where user_id=u and (last_seen_at is null or last_seen_at<now()-interval '15 minutes');
 end if;
 perform bap_private.grant_trial(u);
end $$;

create or replace function public.bap_can_write()
returns boolean language sql stable security definer set search_path=''
as $$ select (select auth.uid()) is not null and (
 not coalesce((select enforcement from public.bap_commercial_settings where id),true)
 or (bap_private.is_admin() and coalesce((select auth.jwt())->>'aal','aal1')='aal2')
 or exists(select 1 from public.bap_access where user_id=(select auth.uid())
  and status='active' and starts_at<=now() and ends_at>now())
 or exists(select 1 from public.bap_access where user_id=(select auth.uid())
  and status='pending' and trial_ends_at>now())) $$;

create or replace function public.bap_my_access()
returns jsonb language plpgsql stable security definer set search_path=''
as $$ declare u uuid := bap_private.require_user(); a public.bap_access; begin
 select * into a from public.bap_access where user_id=u;
 return jsonb_build_object('is_admin',bap_private.is_admin(),'admin_verified',bap_private.is_admin() and coalesce((select auth.jwt())->>'aal','aal1')='aal2',
 'enforcement',(select enforcement from public.bap_commercial_settings where id),
 'can_write',public.bap_can_write(),'status',case when a.status='active' and a.ends_at<=now() then 'expired' else coalesce(a.status,'not_requested') end,
 'plan_id',a.plan_id,'requested_plan',a.requested_plan,'starts_at',a.starts_at,'ends_at',a.ends_at,'server_now',now(),
 'requested_method',a.requested_method,'requested_reference',a.requested_reference,'requested_method_revision',a.requested_method_revision,'requested_price_pen',a.requested_price_pen,
 'trial_ends_at',a.trial_ends_at,'trial_active',coalesce(a.status='pending' and a.trial_ends_at>now(),false),
 'trial_days',(select trial_days from public.bap_commercial_settings where id),
 'features',jsonb_build_object('currencies',true,'checkout',true,'trial',true),
 'plans',(select coalesce(jsonb_agg(to_jsonb(p) order by p.days),'[]') from public.bap_plans p where p.published),
 'payments',(select coalesce(jsonb_agg(to_jsonb(p) order by p.paid_at desc),'[]') from (select id,amount_pen,method,reference,paid_at from public.bap_payments where user_id=u order by paid_at desc limit 20) p));
end $$;

-- Permite al titular (MFA) cambiar la duración de la prueba para cuentas nuevas.
create or replace function public.bap_admin_trial_days(p_days integer)
returns void language plpgsql security definer set search_path=''
as $$ declare actor uuid := bap_private.require_admin(); begin
 if p_days is null or p_days<0 or p_days>90 then raise exception 'Días de prueba inválidos'; end if;
 update public.bap_commercial_settings set trial_days=p_days,updated_at=now() where id;
 insert into public.bap_audit(id,actor_id,action,detail) values(gen_random_uuid(),actor,'trial_days',jsonb_build_object('days',p_days));
end $$;

revoke all on function bap_private.grant_trial(uuid) from public,anon,authenticated;
revoke all on function public.bap_register_customer(),public.bap_can_write(),public.bap_my_access(),public.bap_admin_trial_days(integer) from public,anon,authenticated;
grant execute on function public.bap_register_customer(),public.bap_can_write(),public.bap_my_access(),public.bap_admin_trial_days(integer) to authenticated;
notify pgrst,'reload schema';
commit;
