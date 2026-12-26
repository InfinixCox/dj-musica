-- Lo que el DJ ha aprendido del dueño, en frases cortas. La IA las lee antes de armar cada lista.
create table dj.reglas (
  id bigint generated always as identity primary key,
  texto text not null,
  creada_en timestamptz not null default now()
);
alter table dj.reglas enable row level security;
create policy servidor on dj.reglas to dj_app using (true) with check (true);
grant select, insert, update, delete on dj.reglas to dj_app;
-- Una lista con pedido y sin nombre todavía la tiene que armar la IA.
alter table dj.listas alter column nombre set default '';
alter table dj.listas add column comentario text not null default '';  -- lo que dice el DJ al entregarla
alter table dj.listas add column intentos int not null default 0;
alter table dj.lista_canciones add column nueva boolean not null default false; -- no estaba en la música del dueño
