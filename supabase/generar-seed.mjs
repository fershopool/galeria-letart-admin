// Genera seed.sql con las salas y obras que la galería ya tiene en js/data.js.
// Uso: node supabase/generar-seed.mjs ../galeria-letart/js/data.js
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const SITIO = 'https://fershopool.github.io/galeria-letart/';
const { OBRAS, SALAS } = new Function('window', readFileSync(process.argv[2], 'utf8') + '\nreturn { OBRAS, SALAS };')({});

// Salida solo ASCII: pbcopy sin UTF-8 en el locale corrompe los acentos al pegar en Supabase
const q = v => {
  const s = String(v ?? '').replace(/'/g, "''");
  if (!/[^\x20-\x7e]/.test(s)) return `'${s}'`;
  return `U&'${s.replace(/\\/g, '\\\\').replace(/[^\x20-\x7e]/gu, c => '\\+' + c.codePointAt(0).toString(16).padStart(6, '0'))}'`;
};
// uuid estable a partir del id antiguo, para poder repetir el seed sin duplicar
const uuid = s => createHash('md5').update(s).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
const abs = ruta => (/^https:/.test(ruta) ? ruta : SITIO + ruta);

const sql = ['-- Generado por generar-seed.mjs. Ejecutar una vez, después de schema.sql.', 'begin;'];
SALAS.forEach((s, i) => {
  sql.push(`insert into public.letart_categorias (id, slug, nombre, subtitulo, tema, orden) values (${q(uuid('sala:' + s.id))}, ${q(s.id)}, ${q(s.nombre)}, ${q(s.sub)}, ${q(s.id)}, ${i}) on conflict do nothing;`);
});
OBRAS.forEach((o, i) => {
  const id = uuid('obra:' + o.id);
  sql.push(`insert into public.letart_obras (id, categoria_id, titulo, tecnica, medidas, nota, texto, alt, imagen, orden) values (${q(id)}, ${q(uuid('sala:' + o.sala))}, ${q(o.titulo)}, ${q(o.tecnica)}, ${q(o.medidas)}, ${q(o.nota)}, ${q(o.texto)}, ${q(o.alt)}, ${q(abs(o.img))}, ${i}) on conflict do nothing;`);
  (o.proceso || []).forEach((p, n) => {
    sql.push(`insert into public.letart_procesos (id, obra_id, archivo, orden) values (${q(uuid(`proc:${o.id}:${n}`))}, ${q(id)}, ${q(abs(p))}, ${n}) on conflict do nothing;`);
  });
});
sql.push('commit;', '');
writeFileSync(new URL('seed.sql', import.meta.url), sql.join('\n'));
console.log(`${SALAS.length} categorías, ${OBRAS.length} obras`);
