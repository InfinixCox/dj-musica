-- Avisa por Realtime que algo cambió en una lista con enlace. El aviso va vacío: cada página pide luego lo que le toca ver.
-- El canal lleva el código del enlace, así que solo lo conoce quien ya puede entrar.
create function dj.avisar(lista bigint) returns void language sql security definer set search_path = '' as
$$ select realtime.send('{}'::jsonb, 'cambio', 'dj-' || e.codigo, false) from dj.enlaces e where e.lista_id = avisar.lista $$;
revoke all on function dj.avisar(bigint) from public;
grant execute on function dj.avisar(bigint) to dj_app;
