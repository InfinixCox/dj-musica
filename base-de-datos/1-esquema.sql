-- Datos del DJ. Viven en su propio esquema, que no está expuesto a la API pública de Supabase.
-- El servidor trabaja con el rol "dj_app", que solo tiene permiso sobre este esquema.
create schema dj;
create role dj_app nologin;
grant dj_app to postgres;
grant usage on schema dj to dj_app;

-- La cuenta de YouTube que manda. Solo puede haber una.
create table dj.dueno (
  unico boolean primary key default true check (unico),
  canal_id text not null,
  canal_nombre text not null,
  permiso text not null,               -- permiso de Google para renovar el acceso
  conectado_en timestamptz not null default now()
);
-- Intentos de entrar que están esperando la respuesta de Google.
create table dj.entradas (
  estado_hash text primary key,
  creada_en timestamptz not null default now()
);
create table dj.sesiones (
  llave_hash text primary key,
  creada_en timestamptz not null default now(),
  vence_en timestamptz not null default now() + interval '30 days'
);
-- Canciones con "me gusta". Las reglas de YouTube piden renovarlas o borrarlas antes de 30 días.
create table dj.gustos (
  video_id text primary key,
  titulo text not null,
  canal text not null,
  orden int not null,                  -- 0 es el "me gusta" más reciente
  revisado_en timestamptz not null default now()
);

alter table dj.dueno enable row level security;
alter table dj.entradas enable row level security;
alter table dj.sesiones enable row level security;
alter table dj.gustos enable row level security;
create policy servidor on dj.dueno to dj_app using (true) with check (true);
create policy servidor on dj.entradas to dj_app using (true) with check (true);
create policy servidor on dj.sesiones to dj_app using (true) with check (true);
create policy servidor on dj.gustos to dj_app using (true) with check (true);
grant select, insert, update, delete on all tables in schema dj to dj_app;
