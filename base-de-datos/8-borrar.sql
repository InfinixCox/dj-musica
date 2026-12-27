-- Una lista borrada sale de YouTube y de la página. Aquí queda la fila para no perder el historial ni lo que el DJ aprendió de ella.
alter table dj.listas add column borrada_en timestamptz;
