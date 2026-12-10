-- =====================================================================
--  Reservas de las quintas · turnos de varios días
--  Pegar en Supabase → SQL Editor → New query → Run. Se puede correr más de una vez.
--
--  Cada turno pasa a tener un día de fin (fecha_fin). Un turno de un solo día
--  tiene fecha_fin = fecha. Una estadía va, por ejemplo, del 1/2 10:00 al 7/2 19:00.
-- =====================================================================

alter table public.reservas add column if not exists fecha_fin date;
update public.reservas set fecha_fin = fecha where fecha_fin is null;
alter table public.reservas alter column fecha_fin set not null;

-- Si alguien guarda sin día de fin (por ejemplo, un pedido web), se toma el mismo día.
create or replace function public.reservas_fecha_fin()
returns trigger language plpgsql as $$
begin
  if new.fecha_fin is null then new.fecha_fin := new.fecha; end if;
  return new;
end $$;
drop trigger if exists reservas_fecha_fin on public.reservas;
create trigger reservas_fecha_fin before insert or update on public.reservas
for each row execute function public.reservas_fecha_fin();

-- El fin tiene que ser después del comienzo (antes se pedía que fuera el mismo día).
alter table public.reservas drop constraint if exists reservas_check;
do $$ begin
  alter table public.reservas add constraint reservas_rango_chk
    check (fecha_fin > fecha or (fecha_fin = fecha and hora_fin > hora_inicio));
exception when duplicate_object then null; end $$;

create index if not exists reservas_fecha_fin_idx on public.reservas (fecha_fin);

-- Página pública: un día está ocupado si algún turno confirmado toca su horario de 10 a 19,
-- aunque el turno haya empezado días antes o termine días después.
create or replace function public.dias_ocupados(desde date, hasta date)
returns table (quinta_id uuid, fecha date)
language sql stable security definer set search_path = public as $$
  select distinct r.quinta_id, d::date
  from public.reservas r
  join public.quintas q on q.id = r.quinta_id
  cross join lateral generate_series(
      greatest(r.fecha, desde, public.hoy_ar()),
      least(r.fecha_fin, hasta, public.hoy_ar() + 400),
      interval '1 day') as d
  where q.estado = 'Alquilando'
    and r.estado = 'confirmada'
    and (r.fecha + r.hora_inicio) < (d::date + time '19:00')
    and (r.fecha_fin + r.hora_fin) > (d::date + time '10:00')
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
  if exists (select 1 from public.reservas
             where quinta_id = p_quinta and estado = 'confirmada'
               and (fecha + hora_inicio) < (p_fecha + time '19:00')
               and (fecha_fin + hora_fin) > (p_fecha + time '10:00')) then raise exception 'ocupado'; end if;
  if (select count(*) from public.reservas where creado_por = 'web' and created_at > now() - interval '1 day') >= 40
     or (select count(*) from public.reservas where creado_por = 'web' and telefono = v_tel and created_at > now() - interval '1 day') >= 3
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
  return v_id;
end $$;

revoke all on function public.dias_ocupados(date, date) from public;
revoke all on function public.solicitar_turno(uuid, date, text, text, text, int, text, text, text, text) from public;
grant execute on function public.dias_ocupados(date, date) to anon, authenticated;
grant execute on function public.solicitar_turno(uuid, date, text, text, text, int, text, text, text, text) to anon, authenticated;
