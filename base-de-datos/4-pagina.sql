-- Lo que la página necesita: votos por canción y qué falló si una lista no se pudo crear.
create table dj.votos (
  video_id text primary key,
  titulo text not null,
  canal text not null,
  voto int not null check (voto in (1, -1)),
  votado_en timestamptz not null default now()
);
alter table dj.votos enable row level security;
create policy servidor on dj.votos to dj_app using (true) with check (true);
grant select, insert, update, delete on dj.votos to dj_app;
alter table dj.listas add column error text not null default '';
alter table dj.lista_canciones drop constraint lista_canciones_estado_check;
alter table dj.lista_canciones add constraint lista_canciones_estado_check check (estado in ('pendiente', 'agregada', 'no_disponible', 'quitada'));
