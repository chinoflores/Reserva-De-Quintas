-- =====================================================================
--  Reservas de las quintas · página pública para clientes
--  Pegar en Supabase → SQL Editor → New query → Run. Se puede correr más de una vez.
--
--  El público NO lee las tablas. Solo puede usar estas tres funciones:
--    quintas_publicas()  → nombre de las quintas que se están alquilando
--    dias_ocupados()     → qué días tienen un turno CONFIRMADO (sin nombres ni datos)
--    solicitar_turno()   → deja un pedido que entra como «Consulta» en la app familiar
-- =====================================================================

-- Fecha de hoy en Argentina (la base corre en hora UTC).
create or replace function public.hoy_ar()
returns date language sql stable as $$
  select (now() at time zone 'America/Argentina/Buenos_Aires')::date
$$;

create or replace function public.quintas_publicas()
returns table (id uuid, nombre text, orden int)
language sql stable security definer set search_path = public as $$
  select q.id, q.nombre, q.orden from public.quintas q
  where q.estado = 'Alquilando' order by q.orden
$$;

-- Un día está ocupado si tiene un turno confirmado que toque el horario de 10 a 19.
-- Las consultas sin seña no ocupan el día.
create or replace function public.dias_ocupados(desde date, hasta date)
returns table (quinta_id uuid, fecha date)
language sql stable security definer set search_path = public as $$
  select distinct r.quinta_id, r.fecha
  from public.reservas r join public.quintas q on q.id = r.quinta_id
  where q.estado = 'Alquilando'
    and r.estado = 'confirmada'
    and r.fecha between greatest(desde, public.hoy_ar()) and least(hasta, public.hoy_ar() + 400)
    and r.hora_inicio < time '19:00' and r.hora_fin > time '10:00'
$$;

create or replace function public.solicitar_turno(
  p_quinta uuid, p_fecha date, p_nombre text, p_telefono text, p_dni text,
  p_personas int, p_motivo text, p_origen text, p_horario text, p_mensaje text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_hoy date := public.hoy_ar();
  v_tel text := left(trim(coalesce(p_telefono, '')), 30);
  v_origen text := case when p_origen in ('Facebook Marketplace','Mercado Libre','Recomendación','Ya vino antes','Otro') then p_origen else '' end;
begin
  if p_fecha is null or p_fecha < v_hoy or p_fecha > v_hoy + 365 then raise exception 'fecha_invalida'; end if;
  if not exists (select 1 from public.quintas where id = p_quinta and estado = 'Alquilando') then raise exception 'quinta_invalida'; end if;
  if length(trim(coalesce(p_nombre, ''))) < 3 then raise exception 'nombre_invalido'; end if;
  if length(regexp_replace(v_tel, '\D', '', 'g')) < 8 then raise exception 'telefono_invalido'; end if;
  if exists (select 1 from public.reservas where quinta_id = p_quinta and fecha = p_fecha and estado = 'confirmada'
             and hora_inicio < time '19:00' and hora_fin > time '10:00') then raise exception 'ocupado'; end if;
  -- Frenos contra el spam: hasta 40 pedidos web por día en total y 3 por teléfono.
  if (select count(*) from public.reservas where creado_por = 'web' and created_at > now() - interval '1 day') >= 40
     or (select count(*) from public.reservas where creado_por = 'web' and telefono = v_tel and created_at > now() - interval '1 day') >= 3
  then raise exception 'limite'; end if;

  insert into public.reservas (quinta_id, fecha, hora_inicio, hora_fin, nombre, telefono, dni, personas,
                               estado, origen, notas, creado_por)
  values (p_quinta, p_fecha, time '10:00', time '19:00',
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
  return v_id;
end $$;

revoke all on function public.quintas_publicas() from public;
revoke all on function public.dias_ocupados(date, date) from public;
revoke all on function public.solicitar_turno(uuid, date, text, text, text, int, text, text, text, text) from public;
grant execute on function public.hoy_ar() to anon, authenticated;
grant execute on function public.quintas_publicas() to anon, authenticated;
grant execute on function public.dias_ocupados(date, date) to anon, authenticated;
grant execute on function public.solicitar_turno(uuid, date, text, text, text, int, text, text, text, text) to anon, authenticated;
