-- Mas disenos de sala. Se puede ejecutar mas de una vez.
alter table public.letart_categorias drop constraint if exists letart_categorias_tema_check,
  add constraint letart_categorias_tema_check check (tema in ('mascotas', 'naturaleza', 'replicas', 'digital', 'libre', 'textiles', 'oceano', 'estrellas', 'mexicano', 'blanca', 'atardecer', 'ladrillo'));
