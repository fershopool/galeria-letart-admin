insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'admin@test'), ('00000000-0000-0000-0000-00000000000b', 'otro@test'), ('00000000-0000-0000-0000-00000000000c', 'blog@test');
insert into public.admins values ('00000000-0000-0000-0000-00000000000c');
insert into public.letart_admins values ('00000000-0000-0000-0000-00000000000a');

-- Ayudante: la sentencia debe fallar o no tocar ninguna fila
create function public.debe_fallar(s text) returns void language plpgsql as $f$
declare n bigint;
begin
  begin
    execute s;
    get diagnostics n = row_count;
  exception when insufficient_privilege or foreign_key_violation or restrict_violation or check_violation then return;
  end;
  if n > 0 then raise exception 'PERMITIDO y no debía: %', s; end if;
end $f$;

-- Visitante anónimo y usuario con sesión pero sin ser admin: leen, no escriben
set role anon;
do $$ begin
  assert (select count(*) from public.letart_obras) = 22, 'anon lee las obras';
  assert (select count(*) from public.letart_categorias) = 6, 'sin duplicados tras repetir el seed';
  perform public.debe_fallar($q$insert into public.letart_categorias (slug, nombre) values ('x', 'X')$q$);
  perform public.debe_fallar($q$update public.letart_obras set titulo = 'hack'$q$);
  perform public.debe_fallar($q$delete from public.letart_obras$q$);
  perform public.debe_fallar($q$insert into public.letart_admins values ('00000000-0000-0000-0000-00000000000b')$q$);
  perform public.debe_fallar($q$insert into storage.objects (bucket_id, name) values ('letart', 'x.jpg')$q$);
end $$;
reset role;

set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert not public.letart_es_admin();
  perform public.debe_fallar($q$insert into public.letart_categorias (slug, nombre) values ('x', 'X')$q$);
  perform public.debe_fallar($q$update public.letart_obras set titulo = 'hack'$q$);
  perform public.debe_fallar($q$delete from public.letart_procesos$q$);
  perform public.debe_fallar($q$delete from public.letart_obras$q$);
  perform public.debe_fallar($q$insert into public.letart_admins values ('00000000-0000-0000-0000-00000000000b')$q$);
  perform public.debe_fallar($q$insert into storage.objects (bucket_id, name) values ('letart', 'x.jpg')$q$);
end $$;

-- Admin: crea, edita, borra
set test.uid = '00000000-0000-0000-0000-00000000000a';
do $$
declare c uuid; o uuid;
begin
  assert public.letart_es_admin();
  insert into public.letart_categorias (slug, nombre) values ('nueva', 'Nueva') returning id into c;
  insert into public.letart_obras (categoria_id, titulo, imagen) values (c, 'Obra', 'https://x/y.jpg') returning id into o;
  insert into public.letart_procesos (obra_id, archivo) values (o, 'https://x/p.mp4');
  update public.letart_procesos set texto = 'boceto' where obra_id = o;
  update public.letart_categorias set tema = 'estrellas' where slug = 'libre';
  update public.letart_categorias set tema = 'libre' where slug = 'libre';
  assert exists (select 1 from public.letart_procesos where obra_id = o and texto = 'boceto'), 'la admin edita la descripcion';
  insert into storage.objects (bucket_id, name) values ('letart', 'x.jpg');
  perform public.debe_fallar(format('delete from public.letart_categorias where id = %L', c));
  perform public.debe_fallar($q$insert into public.letart_categorias (slug, nombre) values ('Mal Slug"', 'X')$q$);
  perform public.debe_fallar(format($q$insert into public.letart_obras (categoria_id, titulo, imagen) values (%L, 'o', 'javascript:alert(1)')$q$, c));
  delete from public.letart_obras where id = o;
  assert not exists (select 1 from public.letart_procesos where obra_id = o), 'el proceso se borra con la obra';
  delete from public.letart_categorias where id = c;
  delete from storage.objects where name = 'x.jpg';
end $$;
reset role;

-- Convivencia con el blog: ni su admin toca la galería ni el de la galería toca el blog
set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert public.es_admin() and not public.letart_es_admin(), 'admin del blog';
  perform public.debe_fallar($q$update public.letart_obras set titulo = 'x'$q$);
  perform public.debe_fallar($q$insert into storage.objects (bucket_id, name) values ('letart', 'b.jpg')$q$);
end $$;
set test.uid = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert public.letart_es_admin() and not public.es_admin(), 'admin de la galería';
  perform public.debe_fallar($q$update public.textos set titulo = 'x'$q$);
  perform public.debe_fallar($q$insert into storage.objects (bucket_id, name) values ('textos', 'g.jpg')$q$);
end $$;
reset role;
