-- 10 · Consultas respondidas
-- Guarda cuándo y quién le escribió a cada consulta. La app lo marca sola
-- al tocar WhatsApp, o a mano con «Ya respondí». Se puede correr más de una vez.

alter table public.reservas add column if not exists respondida_at  timestamptz;
alter table public.reservas add column if not exists respondida_por text;

-- Las consultas que cargó la familia a mano ya estaban hablando con la persona:
-- se dan por respondidas. Las que llegaron por la página quedan por responder.
update public.reservas
   set respondida_at = coalesce(created_at, now()), respondida_por = 'cargada a mano'
 where estado = 'consulta' and coalesce(creado_por, '') <> 'web' and respondida_at is null;

select count(*) filter (where respondida_at is null)     as por_responder,
       count(*) filter (where respondida_at is not null) as respondidas
  from public.reservas where estado = 'consulta';
