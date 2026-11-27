// Prueba de extremo a extremo del panel y de la galería, con un Supabase simulado.
// Uso: node test/e2e.js   (PLAYWRIGHT=/ruta/a/playwright si no está instalado en el proyecto)
// Los permisos reales se prueban aparte con supabase/test.sh.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ADMIN = path.join(__dirname, '../web');
const GALERIA = path.join(__dirname, '../../galeria-letart');
const API = 'https://prueba.supabase.co';
const FOTO = path.join(GALERIA, 'img/libre-pastel.jpg');
// Video de prueba de 3 s generado con ffmpeg
const MP4 = path.join(process.env.CAPTURAS || require('os').tmpdir(), 'prueba.mp4');
require('child_process').execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', MP4]);
const VIDEO = fs.readFileSync(MP4);
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png' };

// Imita la parte de supabase-js que usa el panel
const FALSO = `(() => {
  const db = { categorias: [], obras: [], procesos: [] }, archivos = new Set();
  let n = 0, sesion = null;
  const uid = () => 'id-' + (++n);
  window.__falso = { db, archivos };
  function consulta(t) {
    let op = 'select', valor, filtro = () => true;
    const q = {
      select: () => q, order: () => q,
      insert: v => (op = 'insert', valor = v, q), update: v => (op = 'update', valor = v, q), delete: () => (op = 'delete', q),
      eq: (k, v) => (filtro = x => x[k] === v, q),
      then(ok, mal) {
        let data;
        if (op === 'insert') { data = [{ id: uid(), orden: 0, subtitulo: '', creado: String(n), creada: String(n), ...valor }]; db[t].push(...data); }
        else if (op === 'update') { data = db[t].filter(filtro); data.forEach(x => Object.assign(x, valor)); }
        else if (op === 'delete') {
          data = db[t].filter(filtro); db[t] = db[t].filter(x => !filtro(x));
          if (t === 'obras') db.procesos = db.procesos.filter(p => !data.some(o => o.id === p.obra_id));
        } else data = [...db[t]].sort((a, b) => a.orden - b.orden);
        return Promise.resolve({ data: structuredClone(data), error: null }).then(ok, mal);
      },
    };
    return q;
  }
  window.supabase = { createClient: () => ({
    from: t => consulta(t.replace(/^letart_/, '')),
    rpc: async () => ({ data: sesion === 'admin@prueba.test', error: null }),
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => {},
      signInWithPassword: async ({ email, password }) => password === 'clave-de-prueba' ? (sesion = email, { error: null }) : { error: {} },
      signOut: async () => { sesion = null; return {}; },
    },
    storage: { from: () => ({
      upload: async ruta => (archivos.add(ruta), { data: {}, error: null }),
      getPublicUrl: ruta => ({ data: { publicUrl: '${API}/storage/v1/object/public/letart/' + ruta } }),
      remove: async rutas => (rutas.forEach(r => archivos.delete(r)), { error: null }),
    }) },
  }) };
})();`;

async function servir(ctx, origen, carpeta, extra = {}) {
  await ctx.route(origen + '/**', r => {
    const ruta = new URL(r.request().url()).pathname.replace(/^\/$/, '/index.html');
    if (extra[ruta]) return r.fulfill({ body: extra[ruta], contentType: 'text/javascript' });
    const f = path.join(carpeta, ruta);
    if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ path: f, contentType: TIPOS[path.extname(f)] });
  });
  await ctx.route(API + '/storage/**', r => r.request().url().includes('.mp4')
    ? r.fulfill({ body: VIDEO, contentType: 'video/mp4' }) : r.fulfill({ path: FOTO, contentType: 'image/jpeg' }));
}

async function panel(b) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await servir(ctx, 'https://admin.test', ADMIN, {
    '/config.js': `window.CONFIG={SUPABASE_URL:'${API}',SUPABASE_ANON_KEY:'x',GALERIA_URL:'https://letart.test/'}`,
  });
  await ctx.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ body: FALSO, contentType: 'text/javascript' }));
  const p = await ctx.newPage();
  const errores = [];
  p.on('pageerror', e => errores.push(e.message));
  p.on('console', m => m.type() === 'error' && errores.push(m.text()));
  p.on('dialog', d => d.accept());
  await p.goto('https://admin.test/');
  const falso = f => p.evaluate(f);
  const aviso = texto => p.waitForFunction(t => document.querySelector('#aviso').textContent.includes(t) && !document.body.hasAttribute('aria-busy'), texto);
  const entrar = async (correo, clave) => {
    await p.fill('[name=email]', correo); await p.fill('[name=password]', clave); await p.click('#form-acceso button');
  };
  assert(await p.isHidden('#panel'));
  await entrar('admin@prueba.test', 'mala'); await aviso('incorrectos');
  await entrar('otro@prueba.test', 'clave-de-prueba'); await aviso('no tiene permiso');
  assert(await p.isHidden('#panel'), 'sin permiso no entra');
  await entrar('admin@prueba.test', 'clave-de-prueba'); await p.waitForSelector('#panel', { state: 'visible' });
  assert(await p.isDisabled('#nueva-obra'), 'sin categorías no hay obras');

  await p.click('[data-vista=categorias]');
  for (const nombre of ['Cerámica', 'Murales', 'Cerámica']) {
    await p.fill('#form-categoria [name=nombre]', nombre); await p.click('#form-categoria button');
    await p.waitForFunction(() => !document.body.hasAttribute('aria-busy') && !document.querySelector('#form-categoria [name=nombre]').value);
  }
  assert.deepStrictEqual(await falso(() => __falso.db.categorias.map(c => c.slug)), ['ceramica', 'murales', 'ceramica-2']);
  assert.deepStrictEqual(await falso(() => __falso.db.categorias.map(c => c.tema)), ['mascotas', 'mascotas', 'mascotas'], 'el diseño se conserva tras crear');
  await p.click('[aria-label="Subir MURALES"]');
  await p.waitForFunction(() => __falso.db.categorias.find(c => c.slug === 'murales').orden === 0 && !document.body.hasAttribute('aria-busy'));
  await p.locator('#lista-categorias .fila').last().getByRole('button', { name: 'Eliminar' }).click(); await aviso('eliminada');

  // Obra nueva con imagen y proceso
  await p.click('[data-vista=obras]'); await p.click('#nueva-obra');
  await p.setInputFiles('[name=imagen]', FOTO);
  await p.fill('#form-obra [name=titulo]', '<img src=x onerror=alert(1)>');
  await p.selectOption('[name=categoria_id]', { label: 'CERÁMICA' });
  await p.fill('[name=texto]', 'Mi historia');
  await p.setInputFiles('[name=proceso]', [{ name: 'f.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(FOTO) }, { name: 'v.mov', mimeType: 'video/quicktime', buffer: VIDEO }]);
  assert.strictEqual(await p.locator('#nuevos-proceso li').count(), 2);
  await p.fill('#nuevos-proceso li:nth-child(1) textarea', 'Boceto a lápiz');
  await p.fill('#nuevos-proceso li:nth-child(2) textarea', 'Primera capa');
  await p.click('#form-obra button[type=submit]'); await aviso('Obra guardada');
  assert.deepStrictEqual(await falso(() => [__falso.db.obras.length, __falso.db.procesos.length, __falso.archivos.size]), [1, 2, 3]);
  assert.strictEqual(await p.locator('#lista-obras img[src="x"]').count(), 0, 'el título no se interpreta como HTML');

  assert.deepStrictEqual(await falso(() => __falso.db.procesos.map(p => [p.texto, p.archivo.split('.').pop()])), [['Boceto a lápiz', 'jpg'], ['Primera capa', 'mp4']]);
  assert(await p.isHidden('#editor'), 'al guardar se cierra');
  const reabrir = () => p.locator('#lista-obras .abrir').first().click();
  await reabrir();
  assert.strictEqual(await p.locator('#nuevos-proceso li').count(), 0);
  await p.fill('#lista-proceso li:nth-child(2) textarea', 'Capa corregida');
  await p.click('#form-obra button[type=submit]');
  await p.waitForFunction(() => __falso.db.procesos[1].texto === 'Capa corregida' && !document.body.hasAttribute('aria-busy'));
  await reabrir();
  // Reordenar pasos del proceso
  await p.click('[aria-label="Subir el paso 2"]');
  await p.waitForFunction(() => __falso.db.procesos[1].orden === 0 && !document.body.hasAttribute('aria-busy'));
  assert.strictEqual(await p.inputValue('#lista-proceso li:first-child textarea'), 'Capa corregida');
  // Un video ilegible se rechaza sin subirlo
  await p.setInputFiles('[name=proceso]', { name: 'roto.mp4', mimeType: 'video/mp4', buffer: Buffer.from('x') });
  await p.click('#form-obra button[type=submit]'); await aviso('No se puede reproducir');
  assert.deepStrictEqual(await falso(() => [__falso.db.procesos.length, __falso.archivos.size]), [2, 3]);

  // Editar: agregar proceso a una obra ya publicada, quitar uno y cambiar de categoría
  await p.setInputFiles('[name=proceso]', FOTO);
  await p.selectOption('[name=categoria_id]', { label: 'MURALES' });
  await p.click('#form-obra button[type=submit]'); await p.waitForFunction(() => __falso.db.procesos.length === 3 && !document.body.hasAttribute('aria-busy'));
  await reabrir();
  await p.locator('#lista-proceso .peligro').first().click(); await aviso('Archivo quitado');
  assert.deepStrictEqual(await falso(() => [__falso.db.obras.length, __falso.db.procesos.length, __falso.archivos.size]), [1, 2, 3]);
  await p.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'admin-editor.png') });
  // Búsqueda sin acentos y aviso al descartar cambios
  await p.fill('#form-obra [name=nota]', 'sin guardar');
  await p.click('#cerrar-x');   // el diálogo de confirmación se acepta
  assert(await p.isHidden('#editor'));
  await p.fill('#buscar', 'no existe');
  assert.strictEqual(await p.locator('#lista-obras .obra').count(), 0);
  await p.fill('#buscar', 'ONERROR');
  assert.strictEqual(await p.locator('#lista-obras .obra').count(), 1);
  await p.fill('#buscar', '');
  await p.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'admin-obras.png'), fullPage: true });
  await p.click('[data-vista=categorias]');
  await p.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'admin-categorias.png'), fullPage: true });
  assert(await p.locator('#lista-categorias .primario').first().isDisabled(), 'guardar solo con cambios');
  await p.locator('#lista-categorias .fila input').first().fill('Barro');
  await p.locator('#lista-categorias .fila').first().locator('summary').click();
  await p.locator('#lista-categorias .fila').first().getByText('Noche estrellada').click();
  await p.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'admin-temas.png') });
  await p.locator('#lista-categorias .primario').first().click(); await aviso('Categoría guardada');
  assert(await falso(() => __falso.db.categorias.some(c => c.nombre === 'BARRO' && c.tema === 'estrellas')));
  await p.click('[data-vista=obras]');
  await reabrir();
  assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'sin desborde en móvil');
  await p.click('#eliminar-obra'); await aviso('Obra eliminada');
  assert.deepStrictEqual(await falso(() => [__falso.db.obras.length, __falso.db.procesos.length, __falso.archivos.size]), [0, 0, 0]);
  await p.click('#salir');
  assert(await p.isVisible('#acceso') && await p.isHidden('#panel'));
  assert.deepStrictEqual(errores, []);
  await ctx.close();
  console.log('panel: ok');
}

async function galeria(b, modo) {
  const ctx = await b.newContext({ viewport: modo === 'movil' ? { width: 390, height: 844 } : { width: 1440, height: 800 }, hasTouch: modo === 'movil', isMobile: modo === 'movil' });
  await servir(ctx, 'https://letart.test', GALERIA, { '/js/config.js': modo === 'local' ? "const SUPABASE={url:'',clave:''};" : `const SUPABASE={url:'${API}',clave:'x'};` });
  const cat = (id, slug, nombre, tema, orden) => ({ id, slug, nombre, subtitulo: 'SUB', tema, orden });
  const obra = (id, categoria_id, titulo, procesos = []) => ({ id, categoria_id, titulo, tecnica: 'Óleo', medidas: '', nota: '', texto: 'Texto remoto', alt: '', imagen: `${API}/storage/v1/object/public/letart/${id}.jpg`, orden: 0, procesos });
  await ctx.route(API + '/rest/v1/**', r => {
    if (modo === 'caido') return r.fulfill({ status: 500, body: '' });
    const body = r.request().url().includes('/letart_categorias?')
      ? [cat('a', 'ceramica', '<b>CERÁMICA</b>', 'replicas', 0), cat('b', 'vacia', 'VACÍA', 'libre', 1), cat('c', 'murales', 'MURALES', 'replicas', 2)]
      : [obra('2', 'c', 'Segunda'), obra('1', 'a', 'Primera', [{ archivo: `${API}/storage/v1/object/public/letart/p.jpg`, texto: '<i>Boceto</i>', orden: 0, creado: '1' }, { archivo: `${API}/storage/v1/object/public/letart/v.mp4`, texto: 'Pintando', orden: 1, creado: '2' }])];
    return r.fulfill({ json: body, headers: { 'access-control-allow-origin': '*' } });
  });
  const p = await ctx.newPage();
  const errores = [];
  p.on('pageerror', e => errores.push(e.message));
  await p.goto('https://letart.test/', { waitUntil: 'networkidle' });
  await p.click('#btn-entrar');
  await p.waitForSelector('#intro[open]');
  await p.waitForTimeout(3200);
  assert.strictEqual(await p.locator('.puerta').count(), modo === 'local' || modo === 'caido' ? 6 : 2);
  const comenzar = await p.locator('#intro-comenzar').boundingBox();
  assert(comenzar.y + comenzar.height <= p.viewportSize().height, 'botón de comenzar a la vista');
  await p.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', `intro-${modo}.png`) });
  assert(await p.isHidden('#deslizar-aviso'));
  await p.click('#intro-comenzar');
  await p.waitForSelector('#intro', { state: 'hidden' });
  assert(await p.isHidden('#entrada'));
  assert.strictEqual(await p.isVisible('#deslizar-aviso'), modo === 'movil', 'guía solo en móvil');
  if (modo === 'movil') {
    await p.waitForTimeout(700);
    await p.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'guia-movil.png') });
    await p.$eval('#pista', e => e.scrollTo({ left: 200, behavior: 'instant' }));
    await p.waitForSelector('#deslizar-aviso', { state: 'hidden' });
    await p.$eval('#pista', e => e.scrollTo({ left: 0, behavior: 'instant' }));
  }
  await p.waitForTimeout(600);
  const salas = await p.$$eval('.sala[data-sala]', s => s.map(x => [x.dataset.sala, x.dataset.tema]));
  const obras = await p.$$eval('.obra', o => o.length);
  if (modo === 'local' || modo === 'caido') {
    assert.strictEqual(salas.length, 6); assert.strictEqual(obras, 22);
  } else {
    assert.deepStrictEqual(salas, [['ceramica', 'replicas'], ['murales', 'replicas']]);
    assert.strictEqual(obras, 2);
    assert.strictEqual(await p.locator('.indice-item b').count(), 0, 'nombre escapado');
    assert.strictEqual(await p.evaluate(() => document.documentElement.dataset.salaActiva), 'replicas');
    assert.strictEqual(await p.$eval('.sala[data-sala="murales"]', e => getComputedStyle(e, '::before').content !== 'none'), true);
    await p.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', `galeria-${modo}.png`) });
    await p.evaluate(() => document.querySelector('.obra-btn').click());
    await p.waitForTimeout(900);
    assert.strictEqual(await p.textContent('#visor-titulo'), 'Primera');
    assert.strictEqual(await p.textContent('#visor-artista'), 'Texto remoto');
    await p.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', `visor-${modo}.png`) });
    await p.click('#visor-proceso');
    assert.strictEqual(await p.locator('.visor-mini').count(), 3);
    assert.strictEqual(await p.textContent('#paso-texto'), '<i>Boceto</i>');
    assert(await p.isDisabled('#paso-anterior') && await p.isHidden('#reproductor'));
    await p.keyboard.press('ArrowRight');
    await p.waitForFunction(() => !document.querySelector('#visor-video').paused && document.querySelector('#visor-video').currentTime > 0);
    assert(await p.isVisible('#reproductor'));
    await p.click('#video-play');
    assert.strictEqual(await p.$eval('#visor-video', v => v.paused), true);
    const caja = await p.locator('#reproductor').boundingBox();
    assert(caja.x >= 0 && caja.x + caja.width <= p.viewportSize().width && caja.y + caja.height <= p.viewportSize().height, 'controles dentro de la pantalla');
    await p.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', `proceso-video-${modo}.png`) });
    assert(await p.isVisible('#video-grande'), 'botón central al pausar');
    await p.$eval('#video-volumen', i => { i.value = 30; i.dispatchEvent(new Event('input')); });
    await p.waitForFunction(() => Math.abs(document.querySelector('#visor-video').volume - .3) < .01);
    await p.click('#video-sonido');
    await p.waitForFunction(() => document.querySelector('#video-volumen').value === '0');
    await p.click('#video-sonido');
    await p.waitForFunction(() => document.querySelector('#video-volumen').value === '30');
    await p.focus('#video-volumen'); await p.keyboard.press('ArrowRight');
    assert.strictEqual(await p.textContent('#paso-numero'), 'Paso 2 de 2', 'las flechas en el volumen no cambian de paso');
    await p.click('#video-grande');
    await p.waitForFunction(() => !document.querySelector('#visor-video').paused);
    await p.waitForSelector('#video-grande', { state: 'hidden' });
    await p.click('#paso-siguiente');
    assert.strictEqual(await p.textContent('#paso-numero'), 'Obra terminada');
    await p.locator('.visor-mini').first().click(); await p.waitForTimeout(600);
    await p.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', `proceso-foto-${modo}.png`) });
    await p.keyboard.press('Escape');
    assert(await p.isHidden('#visor-pasos') && await p.isVisible('#visor-titulo'));
    await p.keyboard.press('Escape');
    assert(await p.isHidden('#visor'));
  }
  assert.deepStrictEqual(errores, []);
  await ctx.close();
  console.log(`galería ${modo}: ok`);
}

(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  try {
    await panel(b);
    for (const modo of ['local', 'caido', 'escritorio', 'movil']) await galeria(b, modo);
  } finally {
    await b.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
