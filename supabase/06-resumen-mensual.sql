-- =====================================================================
--  Reservas de las quintas · permiso de lectura para el resumen mensual
--  Pegar en Supabase → SQL Editor → New query → Run. Se puede correr más de una vez.
--
--  La tarea automática del día 1 lee la base con la clave secreta (rol service_role).
--  Como las tablas se crearon sin dar acceso automático, acá se lo damos: solo LECTURA.
-- =====================================================================
grant usage on schema public to service_role;
grant select on public.members, public.quintas, public.reservas, public.pagos to service_role;
