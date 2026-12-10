-- =====================================================================
--  Reservas de las quintas · 11 · Seguridad
--  Pegar en Supabase → SQL Editor → New query → Run. Se puede correr más de una vez.
--
--  1. Solo cuenta quien entró con Google (aunque alguien se registre con
--     mail y contraseña usando el mail de alguien de la familia, no entra).
--  2. Freno de pedidos web por conexión (5 por día), además de los de antes.
--  3. Registro de cambios: cada cambio o borrado de turnos, pagos, gastos,
--     quintas y familia queda guardado con quién lo hizo. Sirve para
--     recuperar algo borrado sin querer.
--  4. Los avisos solo pueden ir a servicios de notificación conocidos.
--  5. Ajustes de limpieza: funciones con search_path fijo, y las tablas y
--     funciones que se creen en el futuro no quedan abiertas al público.
-- =====================================================================

-- ---------- 1. Solo Google ----------
create or replace function public.my_role()
returns text
language sql stable security definer set search_path = public
as $$
  select case
    when (coalesce(auth.jwt() -> 'app_metadata' -> 'providers', '[]'::jsonb) ? 'google'
          or auth.jwt() -> 'app_metadata' ->> 'provider' = 'google')
     and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
    then coalesce((select role from public.members where email = lower(auth.jwt() ->> 'email')), '')
    else '' end;
$$;
revoke all on function public.my_role() from public, anon;
grant execute on function public.my_role() to authenticated;

-- Cada uno ve su fila de la familia solo si entró con Google.
drop policy if exists members_select on public.members;
create policy members_select on public.members for select to authenticated
  using (public.my_role() <> '' and (email = lower(auth.jwt() ->> 'email') or public.my_role() = 'admin'));

-- ---------- 2. Freno por conexión en la página pública ----------
create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;
create table if not exists privado.pedidos_web (
  ip_hash    text not null,
  created_at timestamptz not null default now()
);
create index if not exists pedidos_web_idx on privado.pedidos_web (ip_hash, created_at);
revoke all on privado.pedidos_web from public, anon, authenticated;
alter table privado.pedidos_web enable row level security;

create or replace function public.solicitar_turno(
  p_quinta uuid, p_fecha date, p_nombre text, p_telefono text, p_dni text,
  p_personas int, p_motivo text, p_origen text, p_horario text, p_mensaje text
) returns uuid
language plpgsql security definer set search_path = public, privado as $$
declare
  v_id uuid;
  v_hoy date := public.hoy_ar();
  v_tel text := left(trim(coalesce(p_telefono, '')), 30);
  v_origen text := case when p_origen in ('Facebook Marketplace','Mercado Libre','Recomendación','Ya vino antes','Otro') then p_origen else '' end;
  v_h json := nullif(current_setting('request.headers', true), '')::json;
  v_ip text := coalesce(v_h ->> 'cf-connecting-ip', v_h ->> 'x-real-ip', '');
  v_iph text := case when v_ip <> '' then md5('quintas:' || v_ip) end;   -- no se guarda la IP, solo una huella
begin
  if p_fecha is null or p_fecha < v_hoy or p_fecha > v_hoy + 365 then raise exception 'fecha_invalida'; end if;
  if not exists (select 1 from public.quintas where id = p_quinta and estado = 'Alquilando') then raise exception 'quinta_invalida'; end if;
  if length(trim(coalesce(p_nombre, ''))) < 3 then raise exception 'nombre_invalido'; end if;
  if length(regexp_replace(v_tel, '\D', '', 'g')) < 8 then raise exception 'telefono_invalido'; end if;
  if exists (select 1 from public.reservas
             where quinta_id = p_quinta and estado = 'confirmada'
               and (fecha + hora_inicio) < (p_fecha + time '19:00')
               and (fecha_fin + hora_fin) > (p_fecha + time '10:00')) then raise exception 'ocupado'; end if;
  -- Frenos contra el spam: 40 por día en total, 3 por teléfono y 5 por conexión.
  if (select count(*) from public.reservas where creado_por = 'web' and created_at > now() - interval '1 day') >= 40
     or (select count(*) from public.reservas where creado_por = 'web' and telefono = v_tel and created_at > now() - interval '1 day') >= 3
     or (v_iph is not null and (select count(*) from privado.pedidos_web where ip_hash = v_iph and created_at > now() - interval '1 day') >= 5)
  then raise exception 'limite'; end if;

  insert into public.reservas (quinta_id, fecha, fecha_fin, hora_inicio, hora_fin, nombre, telefono, dni, personas,
                               estado, origen, notas, creado_por)
  values (p_quinta, p_fecha, p_fecha, time '10:00', time '19:00',
          left(trim(p_nombre), 80), v_tel, left(trim(coalesce(p_dni, '')), 15),
          greatest(0, least(coalesce(p_personas, 0), 300)),
          'consulta', v_origen,
          concat_ws(E'\n',
            'Pedido desde la página web.',
            case when trim(coalesce(p_motivo, '')) <> '' then 'Motivo: ' || left(trim(p_motivo), 60) end,
            case when trim(coalesce(p_horario, '')) <> '' then 'Pide otro horario: ' || left(trim(p_horario), 80) end,
            nullif(left(trim(coalesce(p_mensaje, '')), 600), '')),
          'web')
  returning id into v_id;
  if v_iph is not null then insert into privado.pedidos_web (ip_hash) values (v_iph); end if;
  delete from privado.pedidos_web where created_at < now() - interval '2 days';
  return v_id;
end $$;
revoke all on function public.solicitar_turno(uuid, date, text, text, text, int, text, text, text, text) from public;
grant execute on function public.solicitar_turno(uuid, date, text, text, text, int, text, text, text, text) to anon, authenticated;

-- ---------- 3. Registro de cambios ----------
create table if not exists privado.auditoria (
  id      bigserial primary key,
  cuando  timestamptz not null default now(),
  quien   text not null,
  tabla   text not null,
  accion  text not null,
  antes   jsonb,
  despues jsonb
);
create index if not exists auditoria_cuando_idx on privado.auditoria (cuando);
revoke all on privado.auditoria from public, anon, authenticated;
revoke all on sequence privado.auditoria_id_seq from public, anon, authenticated;
alter table privado.auditoria enable row level security;

create or replace function privado.registrar_cambio()
returns trigger language plpgsql security definer set search_path = public, privado as $$
begin
  insert into privado.auditoria (quien, tabla, accion, antes, despues)
  values (coalesce(nullif(lower(auth.jwt() ->> 'email'), ''), auth.jwt() ->> 'role', current_user), tg_table_name, tg_op,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return null;
end $$;
revoke all on function privado.registrar_cambio() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['reservas','pagos','gastos','quintas','members','ajustes'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_auditoria', t);
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function privado.registrar_cambio()', t || '_auditoria', t);
    end if;
  end loop;
end $$;

-- Se guarda un año y medio de historia.
do $$ begin
  perform cron.schedule('quintas-limpiar-auditoria', '30 6 1 * *', $c$delete from privado.auditoria where cuando < now() - interval '18 months'$c$);
exception when others then raise notice 'cron: %', sqlerrm; end $$;

-- ---------- 4. Avisos solo a servicios conocidos ----------
do $$ begin
  if to_regclass('public.push_subs') is not null then
    delete from public.push_subs
     where endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com)/';
    alter table public.push_subs drop constraint if exists push_subs_endpoint_chk;
    alter table public.push_subs add constraint push_subs_endpoint_chk check (
      endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com)/'
      and length(endpoint) < 1000 and length(p256dh) < 200 and length(auth) < 100 and length(dispositivo) < 200);
  end if;
end $$;

-- ---------- 5. Limpieza ----------
do $$ declare f text; begin
  foreach f in array array['public.touch_updated_at()','public.lower_email()','public.reservas_fecha_fin()','public.hoy_ar()','public.ping()'] loop
    begin execute format('alter function %s set search_path = public', f);
    exception when undefined_function then null; end;
  end loop;
end $$;
-- Lo que se cree de acá en adelante arranca cerrado para el público (hay que darle permiso a mano).
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from public, anon;

-- ---------- Resultado ----------
select
  (select count(*) from public.members) as "Personas de la familia",
  (select count(distinct event_object_table) from information_schema.triggers where trigger_name like '%\_auditoria' escape '\') as "Tablas con registro de cambios",
  exists (select 1 from pg_constraint where conname = 'push_subs_endpoint_chk') as "Avisos protegidos";
