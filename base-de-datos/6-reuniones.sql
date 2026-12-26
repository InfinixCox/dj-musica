-- Modo reunión: la música suena dentro de la página, así que el DJ sabe qué suena y guarda lo que sonó.
create table dj.reuniones (
  id bigint generated always as identity primary key,
  lista_id bigint not null references dj.listas on delete cascade,
  aparato text not null,                 -- la pestaña que está sonando; si otra sigue la música, esta se calla
  empezada_en timestamptz not null default now(),
  ultima_en timestamptz not null default now(), -- a las 3 horas sin canciones nuevas se da por terminada
  terminada_en timestamptz
);
create table dj.sonadas (
  id bigint generated always as identity primary key,
  reunion_id bigint not null references dj.reuniones on delete cascade,
  video_id text not null,
  titulo text not null,
  canal text not null,
  por text not null default '',          -- el invitado que la sugirió
  sono_en timestamptz not null default now()
);
create index on dj.reuniones (lista_id);
create index on dj.sonadas (reunion_id);
alter table dj.reuniones enable row level security;
alter table dj.sonadas enable row level security;
create policy servidor on dj.reuniones to dj_app using (true) with check (true);
create policy servidor on dj.sonadas to dj_app using (true) with check (true);
grant select, insert, update, delete on dj.reuniones, dj.sonadas to dj_app;
alter table dj.lista_canciones add column incrustable boolean not null default true; -- si su dueño deja que suene fuera de YouTube
