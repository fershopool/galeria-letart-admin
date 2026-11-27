-- Solo para pruebas locales: lo mínimo de Supabase que usa schema.sql. NO ejecutar en Supabase.
create role anon;
create role authenticated;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id serial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema auth, storage, public to anon, authenticated;
grant all on storage.objects to anon, authenticated;
grant usage on sequence storage.objects_id_seq to anon, authenticated;

-- Lo que ya existe en el proyecto compartido (resumen de la otra web)
create table public.admins (id uuid primary key references auth.users);
alter table public.admins enable row level security;
create function public.es_admin() returns boolean language sql stable security definer set search_path = ''
  as $$ select exists (select 1 from public.admins where id = auth.uid()) $$;
create table public.textos (id serial primary key, titulo text);
alter table public.textos enable row level security;
grant select, insert, update, delete on public.textos to authenticated;
create policy "textos: admin todo" on public.textos for all to authenticated using (public.es_admin()) with check (public.es_admin());
insert into public.textos (titulo) values ('t');
create policy "textos storage: admin inserta" on storage.objects for insert to authenticated
  with check (bucket_id = 'textos' and public.es_admin());
