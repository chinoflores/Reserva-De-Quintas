-- =====================================================================
--  Reservas de las quintas · gastos, checklist y ajustes privados
--  Pegar en Supabase → SQL Editor → New query → Run. Se puede correr más de una vez.
-- =====================================================================

-- ---------- Ajustes privados (por ejemplo, la dirección de la quinta) ----------
-- Se guardan en la base y no en el código, porque el código es público.
create table if not exists public.ajustes (
  clave  text primary key,
  valor  text not null default ''
);
alter table public.ajustes enable row level security;
revoke all on public.ajustes from anon;
grant select, insert, update, delete on public.ajustes to authenticated;
drop policy if exists ajustes_select on public.ajustes;
create policy ajustes_select on public.ajustes for select to authenticated
  using (public.my_role() in ('admin','editor','viewer'));
drop policy if exists ajustes_write on public.ajustes;
create policy ajustes_write on public.ajustes for all to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- ---------- Checklist de entrega y devolución de cada turno ----------
alter table public.reservas add column if not exists checklist jsonb not null default '{}'::jsonb;

-- ---------- Gastos ----------
create table if not exists public.gastos (
  id          uuid primary key default gen_random_uuid(),
  fecha       date not null default public.hoy_ar(),
  categoria   text not null,
  monto       numeric(12,0) not null default 0 check (monto >= 0),
  quinta_id   uuid references public.quintas(id) on delete set null,
  fijo        boolean not null default false,
  nota        text not null default '',
  archivo     text not null default '',
  creado_por  text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  created_at  timestamptz not null default now()
);
create index if not exists gastos_fecha_idx on public.gastos (fecha);
alter table public.gastos enable row level security;
revoke all on public.gastos from anon;
grant select, insert, update, delete on public.gastos to authenticated;
drop policy if exists gastos_select on public.gastos;
create policy gastos_select on public.gastos for select to authenticated
  using (public.my_role() in ('admin','editor','viewer'));
drop policy if exists gastos_write on public.gastos;
create policy gastos_write on public.gastos for all to authenticated
  using (public.my_role() in ('admin','editor')) with check (public.my_role() in ('admin','editor'));

-- ---------- El resumen mensual también lee gastos (solo lectura) ----------
grant select on public.gastos to service_role;
