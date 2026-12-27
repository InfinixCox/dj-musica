-- El dueño también pone canciones, y el DJ alarga la reunión cuando la cola se acaba.
alter table dj.lista_canciones add column del_dueno boolean not null default false;
alter table dj.reuniones add column siguiendo_en timestamptz;          -- desde cuándo busca más música, para no hacerlo dos veces a la vez
