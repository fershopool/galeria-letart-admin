-- Galería letart: tablas, permisos y almacenamiento.
-- Comparte proyecto con otra web: todo lleva el prefijo letart_ y no toca nada existente.
-- Pegar en Supabase → SQL Editor → Run.
-- Seguridad: cualquiera puede LEER la galería; solo quien esté en public.letart_admins puede escribir.

begin;

create table public.letart_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
-- Sin políticas: nadie la lee ni la escribe desde la web (solo desde el SQL Editor)
alter table public.letart_admins enable row level security;

create function public.letart_es_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.letart_admins where user_id = auth.uid()) $$;

create table public.letart_categorias (
  id        uuid primary key default gen_random_uuid(),
  slug      text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  nombre    text not null check (char_length(btrim(nombre)) between 1 and 20),
  subtitulo text not null default '',
  tema      text not null default 'mascotas'
            check (tema in ('mascotas', 'naturaleza', 'replicas', 'digital', 'libre', 'textiles', 'oceano', 'estrellas', 'mexicano', 'blanca', 'atardecer', 'ladrillo')),
  orden     integer not null default 0
);

create table public.letart_obras (
  id           uuid primary key default gen_random_uuid(),
  -- restrict: no se puede borrar una categoría que todavía tiene obras
  categoria_id uuid not null references public.letart_categorias (id) on delete restrict,
  titulo       text not null check (char_length(btrim(titulo)) between 1 and 120),
  tecnica      text not null default '',
  medidas      text not null default '',
  nota         text not null default '',
  texto        text not null default '',
  alt          text not null default '',
  imagen       text not null check (imagen ~ '^https://'),
  orden        integer not null default 0,
  creada       timestamptz not null default now()
);
create index on public.letart_obras (categoria_id);

create table public.letart_procesos (
  id      uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.letart_obras (id) on delete cascade,
  archivo text not null check (archivo ~ '^https://'),
  texto   text not null default '' check (length(texto) <= 600),
  orden   integer not null default 0,
  creado  timestamptz not null default now()
);
create index on public.letart_procesos (obra_id);

do $$
declare t text;
begin
  foreach t in array array['letart_categorias', 'letart_obras', 'letart_procesos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create policy letart_lectura on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy letart_admin_inserta on public.%I for insert to authenticated with check (public.letart_es_admin())', t);
    execute format('create policy letart_admin_edita on public.%I for update to authenticated using (public.letart_es_admin()) with check (public.letart_es_admin())', t);
    execute format('create policy letart_admin_borra on public.%I for delete to authenticated using (public.letart_es_admin())', t);
  end loop;
end $$;

-- Archivos: bucket público de lectura, 50 MB por archivo, solo fotos y video web
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('letart', 'letart', true, 52428800,
        array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']);

create policy letart_admin_lee on storage.objects for select to authenticated
  using (bucket_id = 'letart' and public.letart_es_admin());
create policy letart_admin_sube on storage.objects for insert to authenticated
  with check (bucket_id = 'letart' and public.letart_es_admin());
create policy letart_admin_cambia on storage.objects for update to authenticated
  using (bucket_id = 'letart' and public.letart_es_admin()) with check (bucket_id = 'letart' and public.letart_es_admin());
create policy letart_admin_borra on storage.objects for delete to authenticated
  using (bucket_id = 'letart' and public.letart_es_admin());

commit;
