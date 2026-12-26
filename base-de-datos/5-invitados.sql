-- Un enlace por lista. Quien lo tiene puede ver un poco de esa lista y sugerir canciones. Borrarlo saca a todos.
create table dj.enlaces (
  lista_id bigint primary key references dj.listas on delete cascade,
  codigo text not null unique,
  creado_en timestamptz not null default now()
);
create table dj.invitados (
  id bigint generated always as identity primary key,
  lista_id bigint not null references dj.listas on delete cascade,
  codigo text not null,                  -- el enlace con el que entró; si ya no es el vigente, no puede hacer nada
  nombre text not null,
  llave_hash text not null unique,
  creado_en timestamptz not null default now()
);
create table dj.sugerencias (
  id bigint generated always as identity primary key,
  lista_id bigint not null references dj.listas on delete cascade,
  invitado_id bigint not null references dj.invitados on delete cascade,
  texto text not null,                   -- lo que escribió
  titulo text not null default '',
  canal text not null default '',
  video_id text,
  decision text not null default 'pensando' check (decision in ('pensando', 'si', 'no', 'otra', 'fallo')),
  razon text not null default '',
  otra_video text,                       -- la que puso el DJ en su lugar
  cambiada boolean not null default false, -- el dueño cambió lo que decidió el DJ
  creada_en timestamptz not null default now()
);
create index on dj.invitados (lista_id);
create index on dj.sugerencias (lista_id);
create index on dj.sugerencias (invitado_id);
alter table dj.enlaces enable row level security;
alter table dj.invitados enable row level security;
alter table dj.sugerencias enable row level security;
create policy servidor on dj.enlaces to dj_app using (true) with check (true);
create policy servidor on dj.invitados to dj_app using (true) with check (true);
create policy servidor on dj.sugerencias to dj_app using (true) with check (true);
grant select, insert, update, delete on dj.enlaces, dj.invitados, dj.sugerencias to dj_app;
alter table dj.listas add column va int not null default 0;          -- posición de la canción que va sonando
alter table dj.lista_canciones add column invitado_id bigint references dj.invitados on delete set null;
