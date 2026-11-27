-- Descripcion para cada foto o video del proceso. Se puede ejecutar mas de una vez.
alter table public.letart_procesos add column if not exists texto text not null default '' check (length(texto) <= 600);
