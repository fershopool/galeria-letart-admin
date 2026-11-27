/* Panel de la galería letart. Los permisos reales están en la base (supabase/schema.sql):
   este código solo ofrece los formularios. Todo texto se escribe con textContent. */
(() => {
  'use strict';

  const BUCKET = 'letart';
  const MARCA_PUBLICA = `/storage/v1/object/public/${BUCKET}/`;
  const MAX_BYTES = 50 * 1024 * 1024;
  const LADO_MAX = 2400;   // px: las fotos del teléfono se reducen antes de subir
  const ES_VIDEO = /\.(mp4|webm|mov|m4v)$/i;
  // .mov y .m4v son el mismo contenedor que mp4: se suben como mp4 para que Chrome los reproduzca
  const TIPOS_VIDEO = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mp4', 'video/x-m4v': 'mp4' };
  const TEMAS = {
    mascotas: 'Terracota y madera',
    naturaleza: 'Invernadero verde',
    replicas: 'Salón clásico',
    digital: 'Sala oscura digital',
    libre: 'Taller claro',
    textiles: 'Índigo y tela',
    oceano: 'Fondo del mar',
    estrellas: 'Noche estrellada',
    mexicano: 'Rosa mexicano',
    blanca: 'Galería blanca',
    atardecer: 'Atardecer',
    ladrillo: 'Muro de ladrillo',
  };

  const $ = s => document.querySelector(s);
  const el = (tag, props = {}, ...hijos) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...hijos);
    return e;
  };

  let avisoT = 0;
  function avisar(texto, error = false) {
    const a = $('#aviso');
    a.textContent = texto;
    a.classList.toggle('error', error);
    a.hidden = false;
    clearTimeout(avisoT);
    avisoT = setTimeout(() => { a.hidden = true; }, error ? 9000 : 3500);
  }

  const cfg = window.CONFIG || {};
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
    avisar('Falta configurar Supabase en config.js', true);
    clearTimeout(avisoT);
    return;
  }
  if (!window.supabase) { avisar('No se pudo cargar la librería de Supabase. Revisa tu conexión.', true); return; }

  // sessionStorage: al cerrar la pestaña se cierra la sesión
  const db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { storage: window.sessionStorage } });
  let categorias = [];
  let obras = [];
  let procesos = [];
  let editando = null;   // obra abierta en el editor (null = nueva)
  let ocupado = false;
  let sucio = false;     // hay cambios sin guardar en el editor
  let filtro = '';       // categoría elegida en la lista ('' = todas)

  async function pedir(consulta) {
    const { data, error } = await consulta;
    if (error) throw new Error(error.message);
    return data;
  }
  // Un update o delete sin permiso no da error: no toca filas. Se comprueba.
  async function cambiar(consulta) {
    const filas = await pedir(consulta.select());
    if (!filas.length) throw new Error('No se guardó: sin permiso o el elemento ya no existe.');
    return filas[0];
  }
  // Ejecuta una acción bloqueando dobles clics y mostrando el error si falla
  async function hacer(accion, exito) {
    if (ocupado) return false;
    ocupado = true;
    document.body.setAttribute('aria-busy', 'true');
    try {
      await accion();
      if (exito) avisar(exito);
      return true;
    } catch (e) {
      avisar(e.message, true);
      estado(e.message, true);
      return false;
    } finally {
      ocupado = false;
      document.body.removeAttribute('aria-busy');
    }
  }
  function estado(texto, error = false) {
    const p = $('#estado-editor');
    p.textContent = texto;
    p.classList.toggle('error', error);
  }

  /* ---------- Archivos ---------- */
  // Reduce fotos grandes (y quita los metadatos de ubicación al volver a codificarlas)
  async function prepararImagen(archivo) {
    const bmp = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
    const k = Math.min(1, LADO_MAX / Math.max(bmp.width, bmp.height));
    const lienzo = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.drawImage(bmp, 0, 0, lienzo.width, lienzo.height);
    const blob = await new Promise(r => lienzo.toBlob(r, 'image/jpeg', .9));
    if (!blob) throw new Error(`No se pudo leer ${archivo.name}`);
    return blob;
  }

  // Rechaza videos que el navegador no puede mostrar (códec raro o archivo dañado)
  function comprobarVideo(blob, nombre) {
    return new Promise((ok, mal) => {
      const v = el('video', { preload: 'metadata', muted: true });
      const url = URL.createObjectURL(blob);
      const fin = bien => {
        clearTimeout(t);
        v.onloadedmetadata = v.onerror = null;
        URL.revokeObjectURL(url);
        if (bien) ok(); else mal(new Error(`No se puede reproducir ${nombre}. Expórtalo como MP4 (H.264).`));
      };
      const t = setTimeout(fin, 15000, false);
      v.onloadedmetadata = () => fin(v.videoWidth > 0);
      v.onerror = () => fin(false);
      v.src = url;
    });
  }

  async function subir(archivo, carpeta) {
    const extVideo = TIPOS_VIDEO[archivo.type];
    if (!extVideo && !/^image\/(jpeg|png|webp)$/.test(archivo.type)) throw new Error(`Formato no admitido: ${archivo.name}`);
    const cuerpo = extVideo ? archivo.slice(0, archivo.size, `video/${extVideo}`) : await prepararImagen(archivo);
    if (cuerpo.size > MAX_BYTES) throw new Error(`${archivo.name} pesa más de 50 MB`);
    if (extVideo) await comprobarVideo(cuerpo, archivo.name);
    const ruta = `${carpeta}/${crypto.randomUUID()}.${extVideo || 'jpg'}`;
    await pedir(db.storage.from(BUCKET).upload(ruta, cuerpo, { contentType: cuerpo.type, cacheControl: '31536000' }));
    return db.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl;
  }

  // Solo borra lo que se subió desde aquí; las imágenes originales de la galería no se tocan
  async function borrarArchivos(urls) {
    const rutas = urls.filter(u => u.includes(MARCA_PUBLICA)).map(u => decodeURIComponent(u.split(MARCA_PUBLICA)[1]));
    if (!rutas.length) return;
    const { error } = await db.storage.from(BUCKET).remove(rutas);
    if (error) avisar('Se eliminó, pero quedó un archivo sin borrar en el almacenamiento.', true);
  }

  /* ---------- Datos ---------- */
  async function cargar() {
    [categorias, obras, procesos] = await Promise.all([
      pedir(db.from('letart_categorias').select('*').order('orden').order('nombre')),
      pedir(db.from('letart_obras').select('*').order('orden').order('creada')),
      pedir(db.from('letart_procesos').select('*').order('orden').order('creado')),
    ]);
    pintarObras();
    pintarCategorias();
  }

  const siguiente = lista => lista.reduce((m, x) => Math.max(m, x.orden + 1), 0);

  // Mueve un elemento un lugar y renumera a sus hermanos
  async function mover(tabla, lista, i, paso) {
    const nueva = [...lista];
    [nueva[i], nueva[i + paso]] = [nueva[i + paso], nueva[i]];
    await hacer(async () => {
      for (const [orden, x] of nueva.entries()) {
        if (x.orden !== orden) await cambiar(db.from('letart_' + tabla).update({ orden }).eq('id', x.id));
      }
    });
    await hacer(cargar);
    if ($('#editor').open) pintarEditor();
  }

  function flechas(tabla, lista, i, nombre, signos = ['↑', '↓'], verbos = ['Subir', 'Bajar']) {
    return [-1, 1].map((paso, k) => el('button', {
      type: 'button', textContent: signos[k], ariaLabel: `${verbos[k]} ${nombre}`, title: verbos[k],
      disabled: i + paso < 0 || i + paso >= lista.length,
      onclick: () => mover(tabla, lista, i, paso),
    }));
  }

  /* ---------- Obras ---------- */
  const plano = t => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const plural = (n, una, varias) => `${n} ${n === 1 ? una : varias}`;

  function tarjetaObra(o, lista, i, buscando) {
    const n = procesos.filter(p => p.obra_id === o.id).length;
    const abrir = el('button', { type: 'button', className: 'abrir', ariaLabel: `Editar ${o.titulo}`, onclick: () => abrirEditor(o) },
      el('img', { src: o.imagen, alt: '', loading: 'lazy' }),
      el('span', { className: 'datos' },
        el('span', { className: 'titulo', textContent: o.titulo }),
        el('small', { textContent: [o.tecnica, o.medidas].filter(Boolean).join(' · ') }),
        el('span', { className: 'etiquetas' },
          el('span', { className: o.texto ? 'etiqueta' : 'etiqueta falta', textContent: o.texto ? 'Con texto' : 'Sin texto' }),
          ...(n ? [el('span', { className: 'etiqueta', textContent: `Proceso: ${n}` })] : []))));
    const tarjeta = el('article', { className: 'obra' }, abrir);
    // Con una búsqueda activa no se ordena: faltan obras entre medias
    if (!buscando) {
      tarjeta.append(el('div', { className: 'orden' },
        ...flechas('obras', lista, i, o.titulo, ['←', '→'], ['Mover antes', 'Mover después'])));
    }
    return tarjeta;
  }

  function pintarObras() {
    const cont = $('#lista-obras');
    cont.textContent = '';
    $('#nueva-obra').disabled = !categorias.length;
    if (!categorias.some(c => c.id === filtro)) filtro = '';
    const sinTexto = obras.filter(o => !o.texto).length;
    $('#resumen').textContent = `${plural(obras.length, 'obra', 'obras')} en ${plural(categorias.length, 'categoría', 'categorías')}${sinTexto ? ` · ${sinTexto} sin texto` : ''}`;
    $('#filtros').replaceChildren(...[{ id: '', nombre: 'TODAS' }, ...categorias].map(c => el('button', {
      type: 'button', textContent: c.nombre, ariaPressed: String(c.id === filtro),
      onclick: () => { filtro = c.id; pintarObras(); },
    })));
    const q = plano($('#buscar').value.trim());
    for (const c of categorias) {
      if (filtro && c.id !== filtro) continue;
      const lista = obras.filter(o => o.categoria_id === c.id);
      const vistas = lista.map((o, i) => [o, i]).filter(([o]) => !q || plano(`${o.titulo} ${o.tecnica}`).includes(q));
      if (q && !vistas.length) continue;
      cont.append(el('section', { className: 'grupo' },
        el('div', { className: 'grupo-cabeza' },
          el('h2', { textContent: `${c.nombre} (${lista.length})` }),
          el('button', { type: 'button', textContent: '+ Añadir aquí', ariaLabel: `Añadir obra en ${c.nombre}`, onclick: () => abrirEditor(null, c.id) })),
        lista.length
          ? el('div', { className: 'rejilla' }, ...vistas.map(([o, i]) => tarjetaObra(o, lista, i, Boolean(q))))
          : el('p', { className: 'vacio', textContent: 'Sala vacía: todavía no se ve en la galería. Añade una obra.' })));
    }
    if (!categorias.length) cont.append(el('p', { className: 'vacio', textContent: 'Empieza creando una categoría en la pestaña «Categorías».' }));
    else if (!cont.childElementCount) cont.append(el('p', { className: 'vacio', textContent: 'No hay obras que coincidan con la búsqueda.' }));
  }
  $('#buscar').addEventListener('input', pintarObras);

  const formObra = $('#form-obra');

  function abrirEditor(obra, categoria = filtro) {
    editando = obra;
    sucio = false;
    formObra.reset();
    estado('');
    const campos = formObra.elements;
    campos.categoria_id.replaceChildren(...categorias.map(c => el('option', { value: c.id, textContent: c.nombre })));
    borradores.clear();
    textosNuevos.clear();
    for (const k of ['titulo', 'categoria_id', 'tecnica', 'medidas', 'nota', 'texto', 'alt']) {
      if (obra) campos[k].value = obra[k];
    }
    if (!obra && categoria) campos.categoria_id.value = categoria;
    pintarEditor();
    if (!$('#editor').open) $('#editor').showModal();
  }

  function pintarEditor() {
    $('#editor-titulo').textContent = editando ? 'Editar obra' : 'Nueva obra';
    $('#rotulo-imagen').textContent = editando ? 'Cambiar imagen (opcional)' : 'Imagen de la obra';
    formObra.elements.imagen.required = !editando;
    $('#eliminar-obra').hidden = !editando;
    const vista = $('#vista-imagen');
    if (!formObra.elements.imagen.files.length) {
      vista.hidden = !editando;
      if (editando) vista.src = editando.imagen; else vista.removeAttribute('src');
    }
    const propios = editando ? procesos.filter(p => p.obra_id === editando.id) : [];
    $('#lista-proceso').replaceChildren(...propios.map((p, i) => el('li', {},
      medio(p.archivo, ES_VIDEO.test(p.archivo), `Proceso ${i + 1}`),
      campoTexto(borradores.get(p.id) ?? p.texto ?? '', `Descripción del paso ${i + 1}`, v => borradores.set(p.id, v)),
      el('div', { className: 'paso-acciones' },
        el('span', { textContent: `Paso ${i + 1}` }),
        ...flechas('procesos', propios, i, `el paso ${i + 1}`),
        el('button', { type: 'button', className: 'peligro', textContent: 'Quitar', onclick: () => quitarProceso(p) })))));
    pintarNuevos();
  }

  // Lo escrito y aún sin guardar sobrevive a los repintados
  const borradores = new Map();     // id del paso → texto
  const textosNuevos = new Map();   // archivo por subir → texto
  const clave = a => `${a.name}|${a.size}|${a.lastModified}`;
  let vistas = [];                  // URLs temporales de las vistas previas

  const medio = (src, video, alt) => video
    ? el('video', { src, controls: true, preload: 'metadata' })
    : el('img', { src, alt });
  const campoTexto = (value, ariaLabel, alEscribir) => el('textarea', {
    value, ariaLabel, maxLength: 600, placeholder: 'Describe este paso (opcional)', oninput: e => alEscribir(e.target.value),
  });

  function pintarNuevos() {
    vistas.forEach(URL.revokeObjectURL);
    vistas = [];
    $('#nuevos-proceso').replaceChildren(...[...formObra.elements.proceso.files].map(a => {
      const video = a.type.startsWith('video/');
      const url = URL.createObjectURL(video ? a.slice(0, a.size, 'video/mp4') : a);
      vistas.push(url);
      return el('li', {}, medio(url, video, a.name),
        campoTexto(textosNuevos.get(clave(a)) || '', `Descripción de ${a.name}`, v => textosNuevos.set(clave(a), v)));
    }));
  }

  async function quitarProceso(p) {
    if (!confirm('¿Quitar este archivo del proceso? No se puede deshacer.')) return;
    await hacer(async () => {
      await cambiar(db.from('letart_procesos').delete().eq('id', p.id));
      await borrarArchivos([p.archivo]);
      await cargar();
      pintarEditor();   // sin reset: no se pierde lo escrito en el formulario
    }, 'Archivo quitado');
  }

  formObra.elements.proceso.addEventListener('change', pintarNuevos);

  formObra.addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = formObra.elements;
    const datos = Object.fromEntries(['titulo', 'categoria_id', 'tecnica', 'medidas', 'nota', 'texto', 'alt'].map(k => [k, f[k].value.trim()]));
    if (!datos.titulo) { estado('Escribe un título.', true); return; }
    if (!datos.alt) datos.alt = datos.titulo;
    const imagen = f.imagen.files[0];
    const extras = [...f.proceso.files];
    const grande = extras.find(a => a.type.startsWith('video/') && a.size > MAX_BYTES);
    if (grande) { estado(`${grande.name} pesa más de 50 MB`, true); return; }

    await hacer(async () => {
      let nuevaUrl = null;
      const anterior = editando;
      if (imagen) { estado('Subiendo imagen…'); nuevaUrl = await subir(imagen, 'obras'); }
      if (nuevaUrl) datos.imagen = nuevaUrl;
      // Una obra nueva o que cambia de categoría va al final de la categoría destino
      if (!anterior || anterior.categoria_id !== datos.categoria_id) {
        datos.orden = siguiente(obras.filter(o => o.categoria_id === datos.categoria_id));
      }
      try {
        editando = anterior
          ? await cambiar(db.from('letart_obras').update(datos).eq('id', anterior.id))
          : await cambiar(db.from('letart_obras').insert(datos));
      } catch (e) {
        if (nuevaUrl) await borrarArchivos([nuevaUrl]);
        throw e;
      }
      if (anterior && nuevaUrl) await borrarArchivos([anterior.imagen]);
      f.imagen.value = '';   // ya guardada: un reintento no la vuelve a subir

      try {
        for (const p of procesos.filter(p => p.obra_id === editando.id)) {
          const texto = borradores.get(p.id)?.trim();
          if (texto !== undefined && texto !== p.texto) await cambiar(db.from('letart_procesos').update({ texto }).eq('id', p.id));
        }
      } catch (e) {
        throw new Error(`La obra se guardó, pero no las descripciones del proceso: ${e.message}`);
      }

      const base = siguiente(procesos.filter(p => p.obra_id === editando.id));
      let hechos = 0;
      try {
        for (const archivo of extras) {
          estado(`Subiendo proceso ${hechos + 1} de ${extras.length}…`);
          const url = await subir(archivo, `proceso/${editando.id}`);
          try {
            await cambiar(db.from('letart_procesos').insert({ obra_id: editando.id, archivo: url, orden: base + hechos, texto: (textosNuevos.get(clave(archivo)) || '').trim() }));
          } catch (e) {
            await borrarArchivos([url]);
            throw e;
          }
          hechos++;
        }
        f.proceso.value = '';
      } catch (e) {
        // La obra ya quedó guardada: se dejan seleccionados solo los archivos que faltan
        const resto = new DataTransfer();
        extras.slice(hechos).forEach(a => resto.items.add(a));
        f.proceso.files = resto.files;
        throw new Error(`La obra se guardó, pero el proceso no terminó: ${e.message}`);
      } finally {
        await cargar();
        pintarEditor();
      }
      sucio = false;
      estado('');
      $('#editor').close();
    }, 'Obra guardada');
  });

  $('#eliminar-obra').addEventListener('click', async () => {
    const o = editando;
    if (!o || !confirm(`¿Eliminar «${o.titulo}» y todo su proceso? No se puede deshacer.`)) return;
    await hacer(async () => {
      const archivos = [o.imagen, ...procesos.filter(p => p.obra_id === o.id).map(p => p.archivo)];
      await cambiar(db.from('letart_obras').delete().eq('id', o.id));
      await borrarArchivos(archivos);
      $('#editor').close();
      await cargar();
    }, 'Obra eliminada');
  });

  function cerrarEditor() {
    if (ocupado || (sucio && !confirm('¿Descartar los cambios sin guardar?'))) return;
    sucio = false;
    $('#editor').close();
  }
  $('#nueva-obra').addEventListener('click', () => abrirEditor(null));
  $('#cerrar-editor').addEventListener('click', cerrarEditor);
  $('#cerrar-x').addEventListener('click', cerrarEditor);
  $('#editor').addEventListener('cancel', e => { e.preventDefault(); cerrarEditor(); });
  formObra.addEventListener('input', () => { sucio = true; });
  window.addEventListener('beforeunload', e => { if (sucio || ocupado) e.preventDefault(); });

  // Vista previa de la imagen elegida antes de subirla
  let vistaNueva = '';
  formObra.elements.imagen.addEventListener('change', e => {
    URL.revokeObjectURL(vistaNueva);
    const a = e.target.files[0];
    vistaNueva = a ? URL.createObjectURL(a) : '';
    const vista = $('#vista-imagen');
    const src = vistaNueva || editando?.imagen;
    vista.hidden = !src;
    if (src) vista.src = src;
  });

  /* ---------- Categorías ---------- */
  // Selector visual: una miniatura de cada diseño de sala
  function selectorTema(nombre, elegido) {
    return el('div', { className: 'temas' }, ...Object.entries(TEMAS).map(([id, texto]) => el('label', { className: 'tema' },
      el('input', { type: 'radio', name: nombre, value: id, defaultChecked: id === elegido }),   // default: así reset() lo conserva
      el('span', { className: `mini tema-${id}`, ariaHidden: 'true' }, el('i')),
      el('span', { textContent: texto }))));
  }
  const formCategoria = $('#form-categoria');
  $('#temas-nueva').append(selectorTema('tema', 'mascotas'));

  function slugLibre(nombre) {
    const base = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sala';
    let slug = base;
    for (let n = 2; categorias.some(c => c.slug === slug); n++) slug = `${base}-${n}`;
    return slug;
  }

  formCategoria.addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = formCategoria.elements;
    const nombre = f.nombre.value.trim().toUpperCase();
    if (!nombre) return;
    await hacer(async () => {
      await cambiar(db.from('letart_categorias').insert({
        nombre, slug: slugLibre(nombre), subtitulo: f.subtitulo.value.trim().toUpperCase(), tema: f.tema.value, orden: siguiente(categorias),
      }));
      formCategoria.reset();
      await cargar();
    }, 'Categoría creada');
  });

  function pintarCategorias() {
    $('#lista-categorias').replaceChildren(...categorias.map((c, i) => {
      const n = obras.filter(o => o.categoria_id === c.id).length;
      const nombre = el('input', { value: c.nombre, maxLength: 20, className: 'mayusculas' });
      const sub = el('input', { value: c.subtitulo, maxLength: 80, className: 'mayusculas' });
      const temas = selectorTema(`tema-${c.id}`, c.tema);
      const guardar = el('button', {
        type: 'button', className: 'primario', textContent: 'Guardar cambios', disabled: true,
        onclick: () => hacer(async () => {
          if (!nombre.value.trim()) throw new Error('La categoría necesita nombre.');
          await cambiar(db.from('letart_categorias').update({
            nombre: nombre.value.trim().toUpperCase(), subtitulo: sub.value.trim().toUpperCase(), tema: temas.querySelector('input:checked').value,
          }).eq('id', c.id));
          await cargar();
        }, 'Categoría guardada'),
      });
      const fila = el('div', { className: 'fila tarjeta' },
        el('div', { className: 'dos' }, el('label', {}, 'Nombre', nombre), el('label', {}, 'Subtítulo', sub)),
        el('details', {}, el('summary', { textContent: `Diseño de la sala: ${TEMAS[c.tema]}` }), temas),
        el('div', { className: 'fila-pie' },
          el('span', { className: n ? 'etiqueta' : 'etiqueta falta', textContent: n ? `${plural(n, 'obra', 'obras')} · visible` : 'Sin obras · oculta en la galería' }),
          ...flechas('categorias', categorias, i, c.nombre),
          // Solo se puede eliminar una sala vacía
          ...(n ? [] : [el('button', {
            type: 'button', className: 'peligro', textContent: 'Eliminar',
            onclick: () => confirm(`¿Eliminar la categoría «${c.nombre}»?`) && hacer(async () => {
              await cambiar(db.from('letart_categorias').delete().eq('id', c.id));
              await cargar();
            }, 'Categoría eliminada'),
          })]),
          guardar));
      fila.addEventListener('input', () => { guardar.disabled = false; });
      return fila;
    }));
  }

  /* ---------- Sesión ---------- */
  function mostrar(dentro) {
    $('#acceso').hidden = dentro;
    $('#panel').hidden = !dentro;
    if (!dentro) {
      categorias = []; obras = []; procesos = []; editando = null; sucio = false; filtro = '';
      $('#buscar').value = '';
      $('#filtros').textContent = '';
      $('#lista-obras').textContent = '';
      $('#lista-categorias').textContent = '';
      if ($('#editor').open) $('#editor').close();
    }
  }

  async function entrar() {
    const esAdmin = await pedir(db.rpc('letart_es_admin'));
    if (!esAdmin) {
      await db.auth.signOut();
      throw new Error('Esta cuenta no tiene permiso de administración.');
    }
    await cargar();
    mostrar(true);
  }

  $('#form-acceso').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = ev.target.elements;
    await hacer(async () => {
      const { error } = await db.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
      f.password.value = '';
      if (error) throw new Error('Correo o contraseña incorrectos.');
      await entrar();
    });
  });

  $('#salir').addEventListener('click', async () => { await db.auth.signOut(); mostrar(false); });
  $('#ver-clave').addEventListener('change', e => { $('#form-acceso').elements.password.type = e.target.checked ? 'text' : 'password'; });
  db.auth.onAuthStateChange(evento => { if (evento === 'SIGNED_OUT') mostrar(false); });

  document.querySelectorAll('[data-vista]').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('[data-vista]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    $('#vista-obras').hidden = b.dataset.vista !== 'obras';
    $('#vista-categorias').hidden = b.dataset.vista !== 'categorias';
  }));
  $('#ver-galeria').href = cfg.GALERIA_URL;

  (async () => {
    mostrar(false);
    const { data } = await db.auth.getSession();
    if (data.session) await hacer(entrar);
  })();
})();
