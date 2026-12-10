-- =====================================================================
--  Reservas de las quintas · avisos al celular (Web Push, sin apps extra)
--  Pegar en Supabase → SQL Editor → New query → Run. Se puede correr más de una vez.
--
--  · Guarda qué celulares activaron los avisos (tabla push_subs).
--  · Cuando entra un pedido desde la página, llama a la función «avisos».
--  · Todos los días a las 9 la llama para el resumen del día.
--  Al final muestra la CLAVE que hay que copiar en los secretos de la función
--  (AVISO_SECRET) y si quedó programado el resumen diario.
-- =====================================================================

do $$ begin create extension if not exists pg_net with schema extensions;
exception when others then raise notice 'pg_net: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron with schema pg_catalog;
exception when others then raise notice 'pg_cron: %', sqlerrm; end $$;

-- ---------- Si se había instalado la versión con ntfy, se saca ----------
drop trigger if exists reservas_aviso_web on public.reservas;
do $$ begin perform cron.unschedule('quintas-aviso-diario');
exception when others then null; end $$;
drop function if exists public.aviso_pedido_web();
drop function if exists public.aviso_diario();
drop function if exists public.probar_aviso();
drop function if exists public.avisar(text, text, int);
drop function if exists public.dia_corto(date);
do $$ begin
  if to_regclass('public.ajustes') is not null then delete from public.ajustes where clave = 'ntfy_topic'; end if;
end $$;

-- ---------- Configuración privada (nadie de afuera la puede leer) ----------
create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;
create table if not exists privado.config (clave text primary key, valor text not null);
revoke all on privado.config from public, anon, authenticated;
alter table privado.config enable row level security;   -- capa extra: nadie la lee salvo la función interna
insert into privado.config values
  ('aviso_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')),
  ('funcion_url', 'https://cpxfnlzswylrixxfhdtw.supabase.co/functions/v1/avisos')
on conflict (clave) do nothing;

-- ---------- Celulares que activaron los avisos ----------
create table if not exists public.push_subs (
  endpoint    text primary key,
  p256dh      text not null,
  auth        text not null,
  email       text not null check (email = lower(email)),
  dispositivo text not null default '',
  created_at  timestamptz not null default now()
);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon;
grant select, insert, update, delete on public.push_subs to authenticated;
grant select, delete on public.push_subs to service_role;
grant select on public.members, public.quintas, public.reservas to service_role;

-- Cada uno maneja solo los suyos, y solo si puede cargar turnos.
drop policy if exists push_subs_propios on public.push_subs;
create policy push_subs_propios on public.push_subs for all to authenticated
  using (email = lower(auth.jwt() ->> 'email') and public.my_role() in ('admin','editor'))
  with check (email = lower(auth.jwt() ->> 'email') and public.my_role() in ('admin','editor'));

-- ---------- Llamar a la función de avisos ----------
create or replace function public.llamar_avisos(cuerpo jsonb)
returns void language plpgsql security definer set search_path = public, privado as $$
declare u text; s text;
begin
  select valor into u from privado.config where clave = 'funcion_url';
  select valor into s from privado.config where clave = 'aviso_secret';
  perform net.http_post(
    url := u,
    body := cuerpo,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-aviso-secret', s)
  );
exception when others then
  raise notice 'aviso no enviado: %', sqlerrm;   -- nunca frena el guardado del pedido
end $$;
revoke all on function public.llamar_avisos(jsonb) from public, anon, authenticated;

-- Al instante, cuando entra un pedido desde la página.
create or replace function public.aviso_push_web()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.creado_por = 'web' and new.estado = 'consulta' then
    perform public.llamar_avisos(jsonb_build_object('tipo', 'consulta', 'id', new.id));
  end if;
  return new;
end $$;
drop trigger if exists reservas_aviso_push on public.reservas;
create trigger reservas_aviso_push after insert on public.reservas
for each row execute function public.aviso_push_web();

-- Todos los días a las 9 de Argentina (12 UTC).
do $$ begin
  perform cron.schedule('quintas-avisos-diario', '0 12 * * *', $c$select public.llamar_avisos('{"tipo":"diario"}'::jsonb)$c$);
exception when others then raise notice 'cron: %', sqlerrm; end $$;

-- ---------- Resultado ----------
select (select valor from privado.config where clave = 'aviso_secret') as "AVISO_SECRET (copiala en los secretos de la función)",
       (select count(*) from cron.job where jobname = 'quintas-avisos-diario') = 1 as "Resumen diario programado";
