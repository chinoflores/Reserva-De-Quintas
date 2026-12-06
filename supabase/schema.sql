-- =====================================================================
--  Reservas de las quintas · esquema de la base de datos
--  Pegar TODO este archivo en Supabase → SQL Editor → New query → Run.
--  Antes de correrlo, cambiá el mail de la línea marcada con  <<< TU MAIL
-- =====================================================================

-- ---------- Tablas ----------------------------------------------------

-- Quién puede entrar y con qué permiso.
--   admin  = ve todo, carga reservas y maneja la lista de la familia
--   editor = ve todo y carga / edita / borra reservas
--   viewer = solo mira
create table if not exists public.members (
  email       text primary key check (email = lower(email)),
  nombre      text not null default '',
  role        text not null default 'viewer' check (role in ('admin','editor','viewer')),
  created_at  timestamptz not null default now()
);

create table if not exists public.quintas (
  id      uuid primary key default gen_random_uuid(),
  nombre  text not null,
  estado  text not null default 'Alquilando' check (estado in ('Alquilando','En obra','Pausada')),
  color   text not null default '#1593c2' check (color ~ '^#[0-9a-fA-F]{6}$'),
  orden   int  not null default 1
);

-- Una reserva es un turno: un día, una quinta, de tal hora a tal hora.
create table if not exists public.reservas (
  id           uuid primary key default gen_random_uuid(),
  quinta_id    uuid not null references public.quintas(id) on delete restrict,
  fecha        date not null,
  hora_inicio  time not null,
  hora_fin     time not null,
  nombre       text not null,
  telefono     text not null default '',
  dni          text not null default '',
  personas     int  not null default 0 check (personas >= 0),
  total        numeric(12,0) not null default 0 check (total >= 0),
  pagado       numeric(12,0) not null default 0 check (pagado >= 0),
  estado       text not null default 'consulta' check (estado in ('consulta','confirmada','cancelada')),
  origen       text not null default '',
  notas        text not null default '',
  creado_por   text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (hora_fin > hora_inicio)
);

create index if not exists reservas_fecha_idx on public.reservas (fecha);

-- ---------- Funciones de ayuda ------------------------------------------

-- Rol de quien está conectado ('' si no está en la lista).
create or replace function public.my_role()
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select role from public.members where email = lower(auth.jwt() ->> 'email')),
    ''
  );
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists reservas_touch on public.reservas;
create trigger reservas_touch before update on public.reservas
for each row execute function public.touch_updated_at();

-- Nunca dejar la app sin ningún administrador.
create or replace function public.keep_one_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'DELETE' and old.role = 'admin')
     or (tg_op = 'UPDATE' and old.role = 'admin' and new.role <> 'admin') then
    if (select count(*) from public.members where role = 'admin' and email <> old.email) = 0 then
      raise exception 'Tiene que quedar al menos un administrador';
    end if;
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists members_keep_admin on public.members;
create trigger members_keep_admin before update or delete on public.members
for each row execute function public.keep_one_admin();

-- Guardar los mails siempre en minúscula.
create or replace function public.lower_email()
returns trigger language plpgsql as $$
begin new.email = lower(trim(new.email)); return new; end $$;

drop trigger if exists members_lower on public.members;
create trigger members_lower before insert or update on public.members
for each row execute function public.lower_email();

-- ---------- Permisos (RLS) ----------------------------------------------

alter table public.members  enable row level security;
alter table public.quintas  enable row level security;
alter table public.reservas enable row level security;

-- Nadie anónimo toca nada; los usuarios con sesión pasan por las políticas.
revoke all on public.members, public.quintas, public.reservas from anon;
grant select, insert, update, delete on public.members, public.quintas, public.reservas to authenticated;
grant execute on function public.my_role() to authenticated;

-- members: cada uno ve su propia fila; el admin ve y maneja todas.
drop policy if exists members_select on public.members;
create policy members_select on public.members for select to authenticated
  using (email = lower(auth.jwt() ->> 'email') or public.my_role() = 'admin');

drop policy if exists members_admin_write on public.members;
create policy members_admin_write on public.members for all to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- quintas: toda la familia las ve; solo el admin las cambia.
drop policy if exists quintas_select on public.quintas;
create policy quintas_select on public.quintas for select to authenticated
  using (public.my_role() in ('admin','editor','viewer'));

drop policy if exists quintas_admin_write on public.quintas;
create policy quintas_admin_write on public.quintas for all to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- reservas: toda la familia las ve; admin y editores las cargan.
drop policy if exists reservas_select on public.reservas;
create policy reservas_select on public.reservas for select to authenticated
  using (public.my_role() in ('admin','editor','viewer'));

drop policy if exists reservas_write on public.reservas;
create policy reservas_write on public.reservas for all to authenticated
  using (public.my_role() in ('admin','editor')) with check (public.my_role() in ('admin','editor'));

-- ---------- Señal de vida (la usa la tarea automática de GitHub) --------
-- Supabase pausa los proyectos gratis tras 7 días sin uso. Esta función no
-- devuelve ningún dato: solo responde 'ok' para que la base registre actividad.
create or replace function public.ping()
returns text language sql stable as $$ select 'ok'::text $$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

-- ---------- Tiempo real (los cambios aparecen solos en los otros celulares) --

do $$ begin
  alter publication supabase_realtime add table public.reservas, public.quintas;
exception when duplicate_object then null; end $$;

-- ---------- Datos iniciales ---------------------------------------------

insert into public.members (email, nombre, role)
values ('TU_MAIL@gmail.com', 'Lucas', 'admin')          -- <<< TU MAIL (el de Google)
on conflict (email) do update set role = 'admin';

insert into public.quintas (nombre, estado, color, orden)
select * from (values
  ('Quinta 1', 'Alquilando', '#1593c2', 1),
  ('Quinta 2', 'En obra',    '#e0663a', 2)
) as v(nombre, estado, color, orden)
where not exists (select 1 from public.quintas);
