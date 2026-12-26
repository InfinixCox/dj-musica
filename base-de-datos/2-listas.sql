-- Listas que arma el DJ. Se escriben aquí y luego el servidor las crea en YouTube, canción por canción.
create table dj.listas (
  id bigint generated always as identity primary key,
  nombre text not null,
  descripcion text not null default '',
  pedido text not null default '',       -- lo que pidió el dueño, con sus palabras
  playlist_id text,                      -- vacío mientras no exista en YouTube
  creada_en timestamptz not null default now(),
  tomada_en timestamptz,                 -- evita que dos llamadas trabajen la misma lista
  terminada_en timestamptz
);
create table dj.lista_canciones (
  lista_id bigint not null references dj.listas on delete cascade,
  posicion int not null,
  video_id text not null,
  titulo text not null,
  canal text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'agregada', 'no_disponible')),
  primary key (lista_id, posicion),
  unique (lista_id, video_id)
);
alter table dj.listas enable row level security;
alter table dj.lista_canciones enable row level security;
create policy servidor on dj.listas to dj_app using (true) with check (true);
create policy servidor on dj.lista_canciones to dj_app using (true) with check (true);
grant select, insert, update, delete on dj.listas, dj.lista_canciones to dj_app;
