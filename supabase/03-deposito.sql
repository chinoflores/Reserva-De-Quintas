-- =====================================================================
--  Reservas de las quintas · depósito de garantía
--  Pegar en Supabase → SQL Editor → New query → Run. Se puede correr más de una vez.
--
--  Cada turno guarda cuánto se pidió de depósito y en qué quedó:
--    pendiente = todavía no se cobró
--    cobrado   = lo tiene la familia (hay que devolverlo después del turno)
--    devuelto  = ya se devolvió
--    retenido  = no se devolvió todo (por daños); el detalle va en la nota
-- =====================================================================

alter table public.reservas
  add column if not exists deposito        numeric(12,0) not null default 0,
  add column if not exists deposito_estado text          not null default 'pendiente',
  add column if not exists deposito_nota   text          not null default '';

do $$ begin
  alter table public.reservas add constraint reservas_deposito_chk check (deposito >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.reservas add constraint reservas_deposito_estado_chk
    check (deposito_estado in ('pendiente','cobrado','devuelto','retenido'));
exception when duplicate_object then null; end $$;

-- Los turnos nuevos (también los pedidos de la página web) arrancan con $100.000 de depósito.
-- Los turnos que ya estaban cargados quedan en $0 para no generar avisos falsos.
alter table public.reservas alter column deposito set default 100000;
