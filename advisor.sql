-- BAP Asesor con IA (nivel Plus). Aplicar después de trial.sql. Idempotente.
-- No asigna planes, no registra pagos ni cambia accesos existentes.
begin;

-- Nivel del plan: basic (control de gastos) o plus (incluye asesor con IA).
alter table public.bap_plans add column if not exists tier text not null default 'basic';
do $$ begin
 if not exists(select 1 from pg_constraint where conname='bap_plans_tier_check') then
  alter table public.bap_plans add constraint bap_plans_tier_check check(tier in ('basic','plus'));
 end if;
end $$;
insert into public.bap_plans(id,name,days,price_pen,published,tier) values
 ('plus_monthly','Plus mensual',30,19.90,true,'plus'),
 ('plus_annual','Plus anual',365,169.00,true,'plus')
 on conflict (id) do nothing;

-- Interruptor general del asesor (mantenimiento o control de costos).
alter table public.bap_commercial_settings add column if not exists ai_enabled boolean not null default true;
-- Consentimiento explícito para enviar un resumen financiero al proveedor de IA (Ley 29733).
alter table public.bap_access add column if not exists ai_consent_at timestamptz;

create table if not exists public.bap_ai_usage (
 user_id uuid not null references auth.users(id) on delete cascade,
 month text not null check(month ~ '^\d{4}-\d{2}$'),
 plans integer not null default 0 check(plans >= 0),
 messages integer not null default 0 check(messages >= 0),
 primary key(user_id, month)
);
create table if not exists public.bap_ai_plans (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 period text not null check(period ~ '^\d{4}-\d{2}$'),
 currency text not null check(currency in ('PEN','USD')),
 content text not null check(length(content) between 1 and 20000),
 score integer check(score between 0 and 100),
 flagged boolean not null default false,
 created_at timestamptz not null default now()
);
create index if not exists bap_ai_plans_user_idx on public.bap_ai_plans(user_id, created_at desc);
alter table public.bap_ai_usage enable row level security;
alter table public.bap_ai_plans enable row level security;
revoke all on public.bap_ai_usage, public.bap_ai_plans from public, anon, authenticated;
drop policy if exists "Users read own AI plans" on public.bap_ai_plans;
create policy "Users read own AI plans" on public.bap_ai_plans for select to authenticated using ((select auth.uid()) = user_id);
grant select on public.bap_ai_plans to authenticated;

create or replace function bap_private.ai_month()
returns text language sql stable set search_path=''
as $$ select to_char(now() at time zone 'America/Lima','YYYY-MM') $$;

-- plus: plan Plus vigente o administrador con MFA · trial: prueba gratuita vigente · none: sin asesor
create or replace function bap_private.ai_tier(u uuid)
returns text language sql stable security definer set search_path=''
as $$ select case
 when exists(select 1 from public.bap_admins where user_id=u) and coalesce((select auth.jwt())->>'aal','aal1')='aal2' then 'plus'
 when exists(select 1 from public.bap_access a join public.bap_plans p on p.id=a.plan_id
   where a.user_id=u and a.status='active' and a.starts_at<=now() and a.ends_at>now() and p.tier='plus') then 'plus'
 when exists(select 1 from public.bap_access where user_id=u and status='pending' and trial_ends_at>now()) then 'trial'
 else 'none' end $$;

-- Límites mensuales por nivel: [planes, mensajes]
create or replace function bap_private.ai_limits(t text)
returns integer[] language sql immutable set search_path=''
as $$ select case t when 'plus' then array[8,150] when 'trial' then array[2,20] else array[0,0] end $$;

create or replace function public.bap_ai_status()
returns jsonb language plpgsql stable security definer set search_path=''
as $$ declare u uuid := bap_private.require_user(); t text := bap_private.ai_tier(u); l integer[] := bap_private.ai_limits(t); us public.bap_ai_usage; begin
 select * into us from public.bap_ai_usage where user_id=u and month=bap_private.ai_month();
 return jsonb_build_object('tier',t,'enabled',coalesce((select ai_enabled from public.bap_commercial_settings where id),true),
  'consent',(select ai_consent_at from public.bap_access where user_id=u) is not null,
  'month',bap_private.ai_month(),'plans_used',coalesce(us.plans,0),'messages_used',coalesce(us.messages,0),
  'plans_limit',l[1],'messages_limit',l[2]);
end $$;

create or replace function public.bap_ai_consent(p_accept boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare u uuid := bap_private.require_user(); begin
 if p_accept is null then raise exception 'Respuesta requerida'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,417));
 insert into public.bap_access(user_id,last_seen_at) values(u,now()) on conflict(user_id) do nothing;
 update public.bap_access set ai_consent_at=case when p_accept then now() else null end,updated_at=now() where user_id=u;
 insert into public.bap_audit(id,actor_id,user_id,action,detail) values(gen_random_uuid(),u,u,'ai_consent',jsonb_build_object('accepted',p_accept));
 return public.bap_ai_status();
end $$;

-- Reserva una consulta antes de llamar al proveedor de IA (la Edge Function la invoca con el JWT del usuario).
create or replace function public.bap_ai_begin(p_kind text)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare u uuid := bap_private.require_user(); t text; l integer[]; m text := bap_private.ai_month(); us public.bap_ai_usage; begin
 if p_kind is null or p_kind not in ('plan','chat') then raise exception 'Solicitud inválida'; end if;
 if not coalesce((select ai_enabled from public.bap_commercial_settings where id),true) then raise exception 'El asesor está en mantenimiento. Inténtalo más tarde.'; end if;
 t := bap_private.ai_tier(u);
 if t='none' then raise exception 'El asesor con IA está incluido en BAP Plus.' using errcode='42501'; end if;
 if (select ai_consent_at from public.bap_access where user_id=u) is null then raise exception 'Acepta el uso del asesor con IA para continuar.' using errcode='42501'; end if;
 l := bap_private.ai_limits(t);
 perform pg_advisory_xact_lock(hashtextextended(u::text,420));
 insert into public.bap_ai_usage(user_id,month) values(u,m) on conflict do nothing;
 select * into us from public.bap_ai_usage where user_id=u and month=m for update;
 if p_kind='plan' and us.plans>=l[1] then raise exception 'Alcanzaste el límite de planes de este mes (%).', l[1]; end if;
 if p_kind='chat' and us.messages>=l[2] then raise exception 'Alcanzaste el límite de preguntas de este mes (%).', l[2]; end if;
 update public.bap_ai_usage set plans=plans+(p_kind='plan')::int, messages=messages+(p_kind='chat')::int where user_id=u and month=m;
 return public.bap_ai_status();
end $$;

-- Devuelve la consulta si el proveedor falló. Solo para la Edge Function (service_role): el usuario no puede reponerse cupo.
create or replace function public.bap_ai_refund(p_user uuid, p_kind text)
returns void language plpgsql security definer set search_path=''
as $$ begin
 if p_kind not in ('plan','chat') then return; end if;
 update public.bap_ai_usage set plans=greatest(0,plans-(p_kind='plan')::int), messages=greatest(0,messages-(p_kind='chat')::int)
 where user_id=p_user and month=bap_private.ai_month();
end $$;

create or replace function public.bap_ai_save_plan(p_period text,p_currency text,p_content text,p_score integer,p_flagged boolean default false)
returns uuid language plpgsql security definer set search_path=''
as $$ declare u uuid := bap_private.require_user(); t text := bap_private.ai_tier(u); id uuid; begin
 if t='none' then raise exception 'El asesor con IA está incluido en BAP Plus.' using errcode='42501'; end if;
 if p_period !~ '^\d{4}-\d{2}$' or p_currency not in ('PEN','USD') or p_content is null or length(p_content) not between 1 and 20000 or (p_score is not null and p_score not between 0 and 100) then raise exception 'Plan inválido'; end if;
 if (select count(*) from public.bap_ai_plans where user_id=u and created_at>now()-interval '31 days') >= (bap_private.ai_limits(t))[1]+2 then raise exception 'Límite de planes guardados'; end if;
 insert into public.bap_ai_plans(user_id,period,currency,content,score,flagged) values(u,p_period,p_currency,p_content,p_score,coalesce(p_flagged,false)) returning bap_ai_plans.id into id;
 return id;
end $$;

-- El titular (MFA) puede pausar el asesor.
create or replace function public.bap_admin_ai_enabled(p_enabled boolean)
returns void language plpgsql security definer set search_path=''
as $$ declare actor uuid := bap_private.require_admin(); begin
 if p_enabled is null then raise exception 'Estado requerido'; end if;
 update public.bap_commercial_settings set ai_enabled=p_enabled,updated_at=now() where id;
 insert into public.bap_audit(id,actor_id,action,detail) values(gen_random_uuid(),actor,'ai_enabled',jsonb_build_object('enabled',p_enabled));
end $$;

revoke all on function bap_private.ai_month(),bap_private.ai_tier(uuid),bap_private.ai_limits(text) from public,anon,authenticated;
revoke all on function public.bap_ai_status(),public.bap_ai_consent(boolean),public.bap_ai_begin(text),public.bap_ai_refund(uuid,text),public.bap_ai_save_plan(text,text,text,integer,boolean),public.bap_admin_ai_enabled(boolean) from public,anon,authenticated;
grant execute on function public.bap_ai_status(),public.bap_ai_consent(boolean),public.bap_ai_begin(text),public.bap_ai_save_plan(text,text,text,integer,boolean),public.bap_admin_ai_enabled(boolean) to authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='service_role') then
  execute 'grant execute on function public.bap_ai_refund(uuid,text) to service_role';
 end if;
end $$;
notify pgrst,'reload schema';
commit;
