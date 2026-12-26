{
if (top !== self) { document.body.textContent = 'Abre el DJ directamente, no dentro de otra página.'; throw new Error('dentro de un marco'); } // evita que otra web lo muestre por debajo
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// La sesión llega en la dirección al volver de Google. Se guarda en este navegador y se borra de la barra.
let llave = '';
try { llave = localStorage.getItem('dj-sesion') || ''; } catch { /* navegador sin almacenamiento */ }
const llega = location.hash.match(/^#sesion=([\w-]+)$/);
if (llega) { llave = llega[1]; try { localStorage.setItem('dj-sesion', llave); } catch { /* igual sirve esta vez */ } history.replaceState(null, '', location.pathname); }

// Con #lista=… la página se abre como invitado de esa lista, sin tocar la sesión del dueño.
const codigo = location.hash.match(/^#lista=([\w-]{32})$/)?.[1] || '', cajon = 'dj-invitado-' + codigo.slice(0, 12);
let pase = '', V = null, mandando = false;
if (codigo) try { pase = localStorage.getItem(cajon) || ''; } catch { /* navegador sin almacenamiento */ }

let D = null, fallo = '', reloj, avisoT, abierta = null, enviando = false;
const DICHOS = ['Dime qué hay para hoy y yo pongo la música. Tú pones la casa.', 'Cuéntame el plan. Entre más chisme, mejor sale la lista.', 'Aquí estoy, con los parlantes calientes.'];
const saludo = DICHOS[Math.floor(Math.random() * DICHOS.length)];
const IDEAS = ['Salsa vieja para bailar', 'Boleros y despecho', 'Bachata para cocinar', 'Lo más reciente de mis me gusta'];

async function pedirAlServidor(ruta, cuerpo) {
  const permiso = codigo ? (pase && 'Invitado ' + pase) : 'Bearer ' + llave;
  let r;
  try { r = await fetch(SERVIDOR + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { ...(permiso && { authorization: permiso }), ...(cuerpo && { 'content-type': 'application/json' }) }, body: cuerpo && JSON.stringify(cuerpo) }); }
  catch { throw new Error('No hay conexión con el DJ. Revisa tu internet.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && codigo) { V = null; clearTimeout(reloj); throw Object.assign(new Error(j.error || 'Este enlace ya no sirve.'), { fin: true }); }
  if (r.status === 401) { fallo = j.error || ''; salir(); throw new Error(j.error || 'Vuelve a entrar.'); }
  if (!r.ok) throw new Error(j.error || 'El DJ no respondió bien. Intenta otra vez.');
  return j;
}
function salir() { llave = ''; D = null; clearTimeout(reloj); try { localStorage.removeItem('dj-sesion'); } catch { /* nada guardado */ } pintar(); }

const ICO = { mas: '<path d="M7 10v10H3V10zM7 10l4-7c2 0 3 1 3 3l-1 4h6c1 0 2 1 2 2l-2 6c0 1-1 2-2 2H7"/>', menos: '<path d="M7 14V4H3v10zM7 14l4 7c2 0 3-1 3-3l-1-4h6c1 0 2-1 2-2l-2-6c0-1-1-2-2-2H7"/>' };
const ico = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${ICO[n]}</svg>`;
// Cada canción tiene dos colores fijos: pintan su carátula, las ondas y la luz del fondo.
const COL = [['#ff0033', '#ff7a00'], ['#7b2ff7', '#f107a3'], ['#0066ff', '#00c2ff'], ['#ff2d87', '#ffb199'], ['#ff8a00', '#ffd60a'], ['#5e17eb', '#3ba7ff'], ['#e11d48', '#7b2ff7'], ['#0aa5c2', '#3b5bff']];
const numero = v => [...(v || 'dj')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
const color = v => COL[numero(v) % COL.length];
let nGrad = 0;
function cara(v) {
  const [a, b] = color(v), n = numero(v) % 97, g = 'g' + nGrad++;
  const barras = [...Array(7)].map((_, i) => { const h = 8 + (n * 7 + i * i * 5 + i * 3) % 23; return `<rect x="${7 + i * 5}" y="${24 - h / 2}" width="3" height="${h}" rx="1.5" fill="#fff"/>`; }).join('');
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><linearGradient id="${g}" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><rect width="48" height="48" rx="4" fill="url(#${g})"/>${barras}</svg>`;
}
function ondas(v, trabajando) {
  const [a, b] = color(v);
  return `<svg class="dibujo ${trabajando ? 'trabajando' : ''}" viewBox="0 0 448 420" aria-hidden="true"><linearGradient id="onda" gradientUnits="userSpaceOnUse" x2="448"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>${[90, 150, 230, 130, 300, 210, 360, 260, 400, 180, 320, 240, 140, 210, 100].map((h, i) => `<rect class="barrita" style="animation-delay:-${(i * 37) % 100 / 50}s" x="${i * 30 + 4}" y="${420 - h}" width="20" height="${h}" rx="4" fill="url(#onda)"/>`).join('')}</svg>`;
}

const enlace = l => `https://music.youtube.com/playlist?list=${encodeURIComponent(l.playlist_id)}`;
const canciones = l => `<ol>${l.canciones.map(c => `<li class="can ${l.codigo && c.p === l.va ? 'suena-ya' : l.codigo && c.p < l.va ? 'sono' : ''}">${l.codigo ? `<button type="button" class="aqui" aria-label="Marcar que va sonando ${esc(c.t)}" aria-pressed="${c.p === l.va}" data-a="va" data-l="${l.id}" data-p="${c.p === l.va ? 0 : c.p}">${cara(c.v)}</button>` : cara(c.v)}<div><b>${esc(c.t)}</b><small>${l.codigo && c.p === l.va ? '<i>Sonando.</i> ' : ''}${esc(c.a)}${c.por ? ` <i>La sugirió ${esc(c.por)}</i>` : c.nueva ? ' <i>Nueva para ti</i>' : ''}</small></div>${l.estado === 'lista' ? `<div class="fila"><button type="button" aria-label="Más como ${esc(c.t)}" aria-pressed="${c.voto === 1}" data-a="voto" data-l="${l.id}" data-v="${esc(c.v)}" data-n="${c.voto === 1 ? 0 : 1}">${ico('mas')}</button><button type="button" aria-label="Quitar ${esc(c.t)} y no ponerla más" data-a="voto" data-l="${l.id}" data-v="${esc(c.v)}" data-n="-1">${ico('menos')}</button></div>` : ''}</li>`).join('')}</ol>`;
const SELLO = { si: ['Aprobada', ''], no: ['No va', 'no'], otra: ['Mejor esta', 'otra'], pensando: ['Pensando', 'espera'], fallo: ['Falló', 'espera'] };
const sugerencia = (s, dueno) => `<li class="sug"><div class="fila"><b>${esc(s.t || s.texto)}</b><span class="sello ${SELLO[s.d][1]}">${SELLO[s.d][0]}</span></div>${s.a ? `<p class="nota">${esc(s.a)}</p>` : ''}${s.otra ? `<p>Entró <b>${esc(s.otra)}</b>.</p>` : ''}
  <p class="nota">${dueno ? `La sugirió ${esc(s.quien)}. ` : ''}${s.d === 'pensando' ? 'Déjame oírla un segundo…' : esc(s.razon || (s.d === 'fallo' ? 'Se me cruzaron los cables.' : ''))}</p>
  ${dueno && /si|no|otra/.test(s.d) ? `<div class="fila"><button type="button" data-a="decidir" data-i="${s.id}" data-n="${s.d === 'si' ? '' : 1}">${s.d === 'si' ? 'Mejor sácala' : 'Ponla de todas formas'}</button></div>` : ''}</li>`;
const direccion = l => `${location.origin}${location.pathname}#lista=${l.codigo}`;
const invitados = l => l.codigo ? `<div class="cab"><h2>Lo que sugirieron</h2><button class="linea" type="button" data-a="compartir" data-i="${l.id}">Compartir enlace</button></div>
    <p class="nota">Toca la carátula de la canción que va sonando y tus invitados verán lo que ya pasó y las 3 que siguen.</p>
    <ul>${l.sugerencias.map(s => sugerencia(s, true)).join('') || '<li style="padding:14px 0">Nadie ha sugerido nada todavía.</li>'}</ul>
    <p style="margin-top:18px"><button type="button" data-a="anular" data-i="${l.id}">${anulando === l.id ? 'Toca otra vez para anularlo' : 'Anular enlace'}</button></p>`
  : `<h2>Invita a tus amigos</h2><p class="nota" style="margin:8px 0 16px">Con un enlace podrán sugerir canciones para esta lista. El DJ decide si van y tú puedes cambiarlo.</p><button class="azul" type="button" data-a="invitar" data-i="${l.id}">Crear enlace para invitados</button>${l.sugerencias.length ? `<ul style="margin-top:14px">${l.sugerencias.map(s => sugerencia(s, true)).join('')}</ul>` : ''}`;
let anulando = 0;
const cuando = f => new Date(f).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
const nombre = l => esc(l.nombre || l.pedido);

function actual(l) {
  if (!l) return '<h2>Tu primera lista sale de aquí</h2><p class="nota">Pídele algo al DJ y la verás en este lugar.</p>';
  if (l.estado === 'fallo') return `<h2>${nombre(l)}</h2><p style="margin:10px 0 16px">${esc(l.error || 'Me enredé a mitad de camino.')}</p><div class="fila">${/vuelve a entrar/i.test(l.error) ? '<button class="fuerte" type="button" data-a="entrar">Volver a conectar YouTube</button>' : `<button class="fuerte" type="button" data-a="reintentar" data-i="${l.id}">Intentar otra vez</button>`}</div>${canciones(l)}`;
  if (l.estado === 'armando') { const n = l.canciones.length, van = l.canciones.filter(c => c.e === 'agregada').length; return `<h2>${nombre(l)}</h2><p class="nota" role="status">${n ? `Pasándola a YouTube Music: ${van} de ${n}.` : 'Escogiendo las canciones. Puede tardar un minuto; si quieres, cierra la página y vuelve luego.'}</p>${n ? canciones(l) : ''}`; }
  return `<div class="dos"><div><div class="cab"><h2>${nombre(l)}</h2><a class="boton azul" href="${enlace(l)}" target="_blank" rel="noopener">Oír en YouTube Music</a></div><p class="nota">Pediste: ${esc(l.pedido)}</p>${canciones(l)}</div><div>${invitados(l)}</div></div>`;
}
const VISTAS = {
  dj: () => { const l = D.listas[0], arma = l?.estado === 'armando'; return `<section class="escena"><div>${ondas(l?.canciones[0]?.v, arma)}</div><div class="dice"><h1>¿Qué ponemos hoy?</h1><p class="dicho">${esc(arma ? (l.comentario || 'Déjame buscar en la maleta de los discos…') : l?.comentario || saludo)}</p>
    <form class="pedir" data-f="pedir"><input id="pedido" aria-label="Qué quieres oír" placeholder="Salsa para cocinar" maxlength="500" autocomplete="off" enterkeyhint="send"><button class="fuerte" ${arma || enviando ? 'disabled' : ''}>Pedir</button></form>
    <div class="fila">${IDEAS.map(t => `<button type="button" data-a="idea" data-k="${t}">${t}</button>`).join('')}</div></div></section>
    <section class="banda">${actual(l)}</section>`; },
  listas: () => `<section class="sala"><h1>Tus listas</h1><p class="dicho" style="margin-top:10px">Todo lo que te ha armado el DJ.</p></section><section class="banda">${D.listas.filter(l => l.estado === 'lista').map(l => `<details data-l="${l.id}" ${abierta === l.id ? 'open' : ''}><summary><h2>${nombre(l)}</h2><span>${cuando(l.creada_en)}, ${l.canciones.length} canciones</span></summary><p class="nota">${esc(l.comentario || l.pedido)}</p><div class="fila"><a class="boton azul" href="${enlace(l)}" target="_blank" rel="noopener">Oír en YouTube Music</a><button type="button" data-a="parecida" data-i="${l.id}">Pedir otra parecida</button></div><div class="dos"><div>${canciones(l)}</div><div>${invitados(l)}</div></div></details>`).join('') || '<p>Todavía no hay listas.</p>'}</section>`,
  gustos: () => { const veto = a => D.reglas.find(r => r.texto === `No pongas a ${a}.`); return `<section class="sala"><h1>Esto sé de tus gustos</h1><p class="dicho" style="margin-top:10px">Corrígeme lo que haga falta. Prometo no ofenderme.</p></section>
    <section class="banda"><h2>Lo que más tienes en “me gusta”</h2><p class="nota">Toca un artista para que no te lo ponga.</p><div class="gustos">${D.artistas.map(({ a }) => `<button type="button" aria-pressed="${!veto(a)}" data-a="artista" data-k="${esc(a)}">${esc(a)}</button>`).join('')}</div>
    <h2>Lo que debo recordar</h2><form class="pedir" data-f="regla" style="margin:14px 0;max-width:640px"><input id="regla" aria-label="Algo que el DJ debe recordar" placeholder="Casi nunca me pongas reguetón" maxlength="200" autocomplete="off"><button class="azul">Anotar</button></form>
    <ul class="reglas">${D.reglas.map(r => `<li><span>${esc(r.texto)}</span><button type="button" data-a="olvidar" data-i="${r.id}" aria-label="Olvidar: ${esc(r.texto)}">Olvidar</button></li>`).join('')}</ul>
    <div class="fila" style="margin-top:32px"><button class="linea" type="button" data-a="salir">Cerrar sesión aquí</button><button class="linea" type="button" data-a="salir" data-k="todas">Cerrar en todos los aparatos</button></div></section>`; },
};
const SECC = { dj: 'DJ', listas: 'Listas', gustos: 'Gustos' };
const ruta = () => VISTAS[location.hash.slice(1)] ? location.hash.slice(1) : 'dj';

// Lo que ve un invitado
const lineas = (cs, clase = '') => `<ol>${cs.map(c => `<li class="can ${clase}">${cara(c.v)}<div><b>${esc(c.t)}</b><small>${esc(c.a)}</small></div></li>`).join('')}</ol>`;
function pintarInvitado() {
  const campo = $('.pedir input'), val = campo?.value, id = campo?.id, foco = document.activeElement === campo;
  const ahora = V?.suena || V?.siguen[0], [luz1, luz2] = color(ahora?.v), raiz = document.documentElement.style;
  raiz.setProperty('--luz1', luz1); raiz.setProperty('--luz2', luz2); $('#nav').hidden = true;
  const ultima = V?.mias?.[0], pensando = ultima?.d === 'pensando';
  if (!V) $('#vista').innerHTML = `<section class="escena entrar"><div>${ondas('', !fallo)}</div><div class="dice"><h1>${fallo ? 'Hasta aquí llegó la fiesta' : 'Conectando los parlantes'}</h1>${fallo ? `<p class="dicho">${esc(fallo)}</p><div class="fila"><button type="button" data-a="recargar">Intentar otra vez</button></div>` : ''}</div></section>`;
  else $('#vista').innerHTML = `<section class="escena"><div>${ondas(ahora?.v, pensando)}</div><div class="dice"><h1>${esc(V.nombre)}</h1>
    <p class="dicho" role="status">${esc(!V.yo ? 'Hola, soy el DJ. Dime tu nombre y sugiéreme una canción, a ver si pasa la prueba.' : pensando ? 'Déjame oírla un segundo…' : ultima ? ultima.razon : `Hola, ${V.yo}. Sugiere algo y te digo si va con el ambiente.`)}</p>
    ${V.yo ? `<form class="pedir" data-f="sugerir"><input id="sugerencia" aria-label="Canción que sugieres" placeholder="Canción y artista" maxlength="120" autocomplete="off" enterkeyhint="send"><button class="fuerte" ${pensando || mandando || !V.quedan ? 'disabled' : ''}>Sugerir</button></form><p class="nota" style="color:inherit">${V.quedan ? `Te ${V.quedan === 1 ? 'queda 1 sugerencia' : `quedan ${V.quedan} sugerencias`} hoy.` : 'Ya usaste tus 5 de hoy. Deja algo para los demás.'}</p>`
      : '<form class="pedir" data-f="unirme"><input id="nombre" aria-label="Tu nombre" placeholder="Tu nombre" maxlength="30" autocomplete="given-name"><button class="fuerte">Entrar</button></form><p class="nota" style="color:inherit">Quien hizo la lista verá tu nombre y lo que sugieras. Tus sugerencias, sin tu nombre, las lee una IA de Google.</p>'}</div></section>
    <section class="banda dos"><div>${V.suena ? `<h2>Está sonando</h2>${lineas([V.suena])}<br>` : ''}<h2>Lo que sigue</h2>${V.siguen.length ? `${lineas(V.siguen)}<p class="nota" style="margin:12px 0 30px">El resto es sorpresa.</p>` : '<p class="nota" style="margin:8px 0 30px">No queda nada en la cola. Buen momento para sugerir.</p>'}${V.sonaron.length ? `<h2>Ya sonaron</h2>${lineas(V.sonaron.slice().reverse(), 'sono')}` : ''}</div>
    <div>${V.yo ? `<h2>Tus sugerencias</h2><ul>${V.mias.map(s => sugerencia(s)).join('') || '<li class="nota" style="padding:12px 0">Aún no has sugerido nada. El DJ está esperando.</li>'}</ul>` : ''}</div></section>`;
  const c = id && $('#' + id); if (c) { c.value = val; if (foco) c.focus(); }
}
async function cargarInvitado() {
  clearTimeout(reloj); let fin = false;
  try { V = await pedirAlServidor('fiesta', { codigo }); fallo = ''; } catch (e) { fin = e.fin; if (fin && pase) { pase = ''; try { localStorage.removeItem(cajon); } catch { /* nada guardado */ } return cargarInvitado(); } fallo = e.message; if (V) avisar(fallo); }
  pintar();
  if (!fin && !document.hidden) reloj = setTimeout(cargarInvitado, V?.mias?.some(s => s.d === 'pensando') ? 2500 : 20000);
}

function pintar() {
  if (codigo) return pintarInvitado();
  const v = ruta(), foco = document.activeElement?.id, campo = $('.pedir input'), val = campo?.value, id = campo?.id;
  const [luz1, luz2] = color(D?.listas[0]?.canciones[0]?.v), raiz = document.documentElement.style;
  raiz.setProperty('--luz1', luz1); raiz.setProperty('--luz2', luz2);
  $('#nav').hidden = !D;
  $('#nav').innerHTML = Object.entries(SECC).map(([k, n]) => `<button type="button" data-a="ir" data-k="${k}" ${k === v ? 'aria-current="page"' : ''}>${n}</button>`).join('');
  if (!llave) $('#vista').innerHTML = `<section class="escena entrar"><div>${ondas()}</div><div class="dice"><h1>Tu DJ de confianza</h1><p class="dicho">Le dices el plan, arma la lista con tus gustos y la deja lista en tu YouTube Music.</p>${fallo ? `<p role="alert"><b>${esc(fallo)}</b></p>` : ''}<div class="fila"><button class="fuerte" type="button" data-a="entrar">Entrar con YouTube</button></div><p class="nota" style="color:inherit">Por ahora solo puede entrar la cuenta dueña de este DJ.</p></div></section>`;
  else if (!D) $('#vista').innerHTML = `<section class="escena entrar"><div>${ondas('', !fallo)}</div><div class="dice"><h1>${fallo ? 'No pude cargar tu música' : 'Conectando los parlantes'}</h1>${fallo ? `<p>${esc(fallo)}</p><div class="fila"><button class="fuerte" type="button" data-a="recargar">Intentar otra vez</button></div>` : ''}</div></section>`;
  else {
    $('#vista').innerHTML = VISTAS[v]();
    const c = id && $('#' + id); if (c) { c.value = val; if (foco === id) c.focus(); }
  }
}
function avisar(t) { clearTimeout(avisoT); $('#aviso').textContent = t; avisoT = setTimeout(() => { $('#aviso').textContent = ''; }, 4000); }
const ir = k => { if (ruta() === k) pintar(); else location.hash = k; };

async function cargar() {
  if (codigo) return cargarInvitado();
  clearTimeout(reloj);
  if (!llave) return pintar();
  try { D = await pedirAlServidor('datos'); fallo = ''; } catch (e) { fallo = e.message; if (D) avisar(fallo); }
  pintar();
  if (!llave || !D || document.hidden) return;
  if (D.listas.some(l => l.estado === 'armando' || l.sugerencias.some(s => s.d === 'pensando'))) reloj = setTimeout(cargar, 3000);
  else if (D.listas.some(l => l.codigo)) reloj = setTimeout(cargar, 20000);
}
async function hacer(ruta, cuerpo, bien) { try { await pedirAlServidor(ruta, cuerpo); if (bien) avisar(bien); } catch (e) { avisar(e.message); await cargar(); return false; } await cargar(); return true; }
async function pedir(t) {
  if (enviando) return;
  enviando = true; const i = $('#pedido'); if (i) i.value = '';
  $('.pedir .fuerte')?.setAttribute('disabled', '');
  const bien = await hacer('pedir', { pedido: t });
  enviando = false; pintar(); if (!bien && $('#pedido')) $('#pedido').value = t;
}

const ACC = {
  ir: d => ir(d.k), entrar: () => { location.href = SERVIDOR + 'entrar'; }, recargar: () => { fallo = ''; pintar(); cargar(); }, salir: async d => { try { await pedirAlServidor('salir', { todas: d.k === 'todas' }); } catch (e) { return avisar(`No pude cerrar la sesión. ${e.message}`); } fallo = ''; salir(); },
  idea: d => { $('#pedido').value = d.k; $('#pedido').focus(); },
  reintentar: d => hacer('reintentar', { id: +d.i }),
  voto: (d, b) => { b.disabled = true; return hacer('voto', { lista: +d.l, video: d.v, voto: +d.n }, { 1: 'Anotado: más como esa', 0: 'Listo, lo olvido', [-1]: 'Fuera de la lista. No la vuelvo a poner' }[d.n]); },
  artista: d => { const r = D.reglas.find(x => x.texto === `No pongas a ${d.k}.`); return r ? hacer('olvidar', { id: r.id }, `${d.k} vuelve al juego`) : hacer('regla', { texto: `No pongas a ${d.k}.` }, `Anotado: nada de ${d.k}`); },
  invitar: d => hacer('enlace', { lista: +d.i }, 'Enlace creado. Ya lo puedes compartir'),
  compartir: async d => {
    const l = D.listas.find(x => x.id == d.i), url = direccion(l);
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: l.nombre, text: `Sugiere canciones para "${l.nombre}". El DJ decide si pasan.`, url }); } catch { /* cerró el menú */ } return; }
    try { await navigator.clipboard.writeText(url); avisar('Enlace copiado'); } catch { prompt('Copia el enlace:', url); }
  },
  anular: d => { if (anulando !== +d.i) { anulando = +d.i; pintar(); setTimeout(() => { if (anulando) { anulando = 0; pintar(); } }, 5000); return; } anulando = 0; return hacer('enlace', { lista: +d.i, anular: true }, 'Enlace anulado. Nadie más puede entrar con él'); },
  va: d => hacer('va', { lista: +d.l, posicion: +d.p }),
  decidir: (d, b) => { b.disabled = true; return hacer('decidir', { id: +d.i, poner: !!d.n }, d.n ? 'Listo, entró a la lista' : 'Listo, salió de la lista'); },
  olvidar: d => hacer('olvidar', { id: +d.i }, 'Olvidado'),
  parecida: d => { const l = D.listas.find(x => x.id == d.i); ir('dj'); pedir(`Una lista parecida a "${l.nombre}" (${l.pedido}), pero con canciones distintas`.slice(0, 500)); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) ACC[b.dataset.a](b.dataset, b); });
document.addEventListener('toggle', e => { const d = e.target; if (d.matches?.('details[data-l]')) { if (d.open) abierta = +d.dataset.l; else if (abierta === +d.dataset.l) abierta = null; } }, true);
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target.dataset.f, i = e.target.querySelector('input'), t = i.value.trim();
  if (!t) return i.focus();
  if (f === 'unirme') { try { pase = (await pedirAlServidor('unirme', { codigo, nombre: t })).llave; try { localStorage.setItem(cajon, pase); } catch { /* sirve mientras no cierre */ } } catch (x) { avisar(x.message); } return cargar(); }
  if (f === 'sugerir') {
    if (mandando || !V.quedan || V.mias[0]?.d === 'pensando') return;
    mandando = true; i.value = ''; const b = await hacer('sugerir', { texto: t }); mandando = false; pintar(); if (!b && $('#sugerencia')) $('#sugerencia').value = t; return;
  }
  if (f === 'pedir') { if (!D.listas.some(l => l.estado === 'armando')) pedir(t); return; }
  i.value = ''; if (!await hacer('regla', { texto: t }, 'Anotado') && $('#regla')) $('#regla').value = t;
});
addEventListener('hashchange', () => { if (codigo || location.hash.startsWith('#lista=')) return location.reload(); pintar(); scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(reloj); else if (D || V) cargar(); });
pintar(); cargar();
}
