-- =====================================================================
--  Reservas de las quintas · pagos y comprobantes
--  Pegar en Supabase → SQL Editor → New query → Run. Se puede correr más de una vez.
--
--  Cada turno puede tener varios pagos (seña, saldo, depósito, devolución),
--  cada uno con su medio (efectivo, transferencia, Mercado Pago) y, si hay,
--  la foto o PDF del comprobante. Los archivos van a un espacio PRIVADO:
--  solo la familia puede verlos.
-- =====================================================================

create table if not exists public.pagos (
  id           uuid primary key default gen_random_uuid(),
  reserva_id   uuid not null references public.reservas(id) on delete cascade,
  fecha        date not null default public.hoy_ar(),
  concepto     text not null check (concepto in ('sena','saldo','deposito','devolucion','otro')),
  medio        text not null default 'transferencia' check (medio in ('efectivo','transferencia','mercadopago','otro')),
  monto        numeric(12,0) not null default 0 check (monto >= 0),
  nota         text not null default '',
  archivo      text not null default '',
  archivo_kb   int  not null default 0,
  creado_por   text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  created_at   timestamptz not null default now()
);
create index if not exists pagos_reserva_idx on public.pagos (reserva_id);

alter table public.pagos enable row level security;
revoke all on public.pagos from anon;
grant select, insert, update, delete on public.pagos to authenticated;

drop policy if exists pagos_select on public.pagos;
create policy pagos_select on public.pagos for select to authenticated
  using (public.my_role() in ('admin','editor','viewer'));
drop policy if exists pagos_write on public.pagos;
create policy pagos_write on public.pagos for all to authenticated
  using (public.my_role() in ('admin','editor')) with check (public.my_role() in ('admin','editor'));

-- Espacio privado para los comprobantes (hasta 5 MB por archivo; la app achica las fotos).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes', 'comprobantes', false, 5242880, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do nothing;

drop policy if exists comprobantes_ver on storage.objects;
create policy comprobantes_ver on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and public.my_role() in ('admin','editor','viewer'));
drop policy if exists comprobantes_subir on storage.objects;
create policy comprobantes_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes' and public.my_role() in ('admin','editor'));
drop policy if exists comprobantes_borrar on storage.objects;
create policy comprobantes_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'comprobantes' and public.my_role() in ('admin','editor'));

-- Cuánto espacio ocupan los comprobantes (el plan gratis trae 1 GB).
create or replace function public.espacio_comprobantes()
returns table (archivos bigint, megas numeric)
language sql stable security definer set search_path = public, storage as $$
  select count(*), round(coalesce(sum((metadata ->> 'size')::bigint), 0) / 1048576.0, 1)
  from storage.objects
  where bucket_id = 'comprobantes' and public.my_role() in ('admin','editor','viewer')
$$;
revoke all on function public.espacio_comprobantes() from public;
grant execute on function public.espacio_comprobantes() to authenticated;
