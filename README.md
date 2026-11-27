# Administración de la galería letart

Panel privado (`web/`) para crear categorías, subir obras con su texto y proceso, editarlas y
eliminarlas. Datos y archivos en Supabase. La galería pública es el repo `galeria-letart`.

## Puesta en marcha (una sola vez)

1. La galería comparte el proyecto Supabase `ArturoChulo` (`wvnwsmmaastsakoweksx`) con el blog de
   otro cliente, para no pagar dos. Todo lo de la galería lleva el prefijo `letart_`; no toques
   `admins`, `es_admin()`, `textos`, `comentarios` ni el bucket `textos`. La cuota gratuita
   (almacenamiento y tráfico) es común a las dos webs.
2. **SQL Editor**: ejecuta `supabase/schema.sql` y después `supabase/seed.sql` (las 22 obras actuales).
   En una base creada antes de la descripción por paso, ejecuta `supabase/migracion-02-proceso.sql`; para los diseños de sala nuevos, `migracion-03-temas.sql`.
3. El registro de cuentas nuevas ya está cerrado en este proyecto; déjalo así.
4. **Authentication → Users → Add user**: crea el correo y la contraseña de quien administra
   (marca *Auto Confirm User*). Usa una contraseña larga y única.
5. **SQL Editor**, con ese correo:

   ```sql
   insert into public.letart_admins select id from auth.users where email = 'CORREO';
   ```

6. La URL y la clave pública ya están en `web/config.js` (aquí) y `js/config.js` (galería).

**Nunca** pongas la clave `service_role` o `secret` en estos archivos.

## Seguridad

La dirección del panel es pública, pero sin iniciar sesión con una cuenta incluida en
`public.letart_admins` no se puede escribir nada: lo impiden las políticas de la base, no la página.
Los archivos subidos son de lectura pública (la galería los muestra).

Para quitar a alguien: `delete from public.letart_admins where user_id = (select id from auth.users where email = 'CORREO');`

## Pruebas

```bash
sh supabase/test.sh
```

```bash
node test/e2e.js
```

`seed.sql` se regenera con `node supabase/generar-seed.mjs ../galeria-letart/js/data.js`.
