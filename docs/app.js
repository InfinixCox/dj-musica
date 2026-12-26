{
if (top !== self) { document.body.textContent = 'Abre el DJ directamente, no dentro de otra página.'; throw new Error('dentro de un marco'); } // evita que otra web lo muestre por debajo
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// La sesión llega en la dirección al volver de Google. Se guarda en este navegador y se borra de la barra.
let llave = '';
try { llave = localStorage.getItem('dj-sesion') || ''; } catch { /* navegador sin almacenamiento */ }
const llega = location.hash.match(/^#sesion=([\w-]+)$/);
if (llega) { llave = llega[1]; try { localStorage.setItem('dj-sesion', llave); } catch { /* igual sirve esta vez */ } history.replaceState(null, '', location.pathname); }

let D = null, fallo = '', reloj, avisoT, abierta = null, enviando = false;
const DICHOS = ['Dime qué hay para hoy y yo pongo la música. Tú pones la casa.', 'Cuéntame el plan. Entre más chisme, mejor sale la lista.', 'Aquí estoy, con los parlantes calientes.'];
const saludo = DICHOS[Math.floor(Math.random() * DICHOS.length)];
const IDEAS = ['Salsa vieja para bailar', 'Boleros y despecho', 'Bachata para cocinar', 'Lo más reciente de mis me gusta'];

async function pedirAlServidor(ruta, cuerpo) {
  let r;
  try { r = await fetch(SERVIDOR + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + llave, ...(cuerpo && { 'content-type': 'application/json' }) }, body: cuerpo && JSON.stringify(cuerpo) }); }
  catch { throw new Error('No hay conexión con el DJ. Revisa tu internet.'); }
  const j = await r.json().catch(() => ({}));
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
const canciones = l => `<ol>${l.canciones.map(c => `<li class="can">${cara(c.v)}<div><b>${esc(c.t)}</b><small>${esc(c.a)}${c.nueva ? ' <i>Nueva para ti</i>' : ''}</small></div>${l.estado === 'lista' ? `<div class="fila"><button type="button" aria-label="Más como ${esc(c.t)}" aria-pressed="${c.voto === 1}" data-a="voto" data-l="${l.id}" data-v="${esc(c.v)}" data-n="${c.voto === 1 ? 0 : 1}">${ico('mas')}</button><button type="button" aria-label="Quitar ${esc(c.t)} y no ponerla más" data-a="voto" data-l="${l.id}" data-v="${esc(c.v)}" data-n="-1">${ico('menos')}</button></div>` : ''}</li>`).join('')}</ol>`;
const cuando = f => new Date(f).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
const nombre = l => esc(l.nombre || l.pedido);

function actual(l) {
  if (!l) return '<h2>Tu primera lista sale de aquí</h2><p class="nota">Pídele algo al DJ y la verás en este lugar.</p>';
  if (l.estado === 'fallo') return `<h2>${nombre(l)}</h2><p style="margin:10px 0 16px">${esc(l.error || 'Me enredé a mitad de camino.')}</p><div class="fila">${/vuelve a entrar/i.test(l.error) ? '<button class="fuerte" type="button" data-a="entrar">Volver a conectar YouTube</button>' : `<button class="fuerte" type="button" data-a="reintentar" data-i="${l.id}">Intentar otra vez</button>`}</div>${canciones(l)}`;
  if (l.estado === 'armando') { const n = l.canciones.length, van = l.canciones.filter(c => c.e === 'agregada').length; return `<h2>${nombre(l)}</h2><p class="nota" role="status">${n ? `Pasándola a YouTube Music: ${van} de ${n}.` : 'Escogiendo las canciones. Puede tardar un minuto; si quieres, cierra la página y vuelve luego.'}</p>${n ? canciones(l) : ''}`; }
  return `<div class="cab"><h2>${nombre(l)}</h2><a class="boton azul" href="${enlace(l)}" target="_blank" rel="noopener">Oír en YouTube Music</a></div><p class="nota">Pediste: ${esc(l.pedido)}</p>${canciones(l)}`;
}
const VISTAS = {
  dj: () => { const l = D.listas[0], arma = l?.estado === 'armando'; return `<section class="escena"><div>${ondas(l?.canciones[0]?.v, arma)}</div><div class="dice"><h1>¿Qué ponemos hoy?</h1><p class="dicho">${esc(arma ? (l.comentario || 'Déjame buscar en la maleta de los discos…') : l?.comentario || saludo)}</p>
    <form class="pedir" data-f="pedir"><input id="pedido" aria-label="Qué quieres oír" placeholder="Salsa para cocinar" maxlength="500" autocomplete="off" enterkeyhint="send"><button class="fuerte" ${arma || enviando ? 'disabled' : ''}>Pedir</button></form>
    <div class="fila">${IDEAS.map(t => `<button type="button" data-a="idea" data-k="${t}">${t}</button>`).join('')}</div></div></section>
    <section class="banda">${actual(l)}</section>`; },
  listas: () => `<section class="sala"><h1>Tus listas</h1><p class="dicho" style="margin-top:10px">Todo lo que te ha armado el DJ.</p></section><section class="banda">${D.listas.filter(l => l.estado === 'lista').map(l => `<details data-l="${l.id}" ${abierta === l.id ? 'open' : ''}><summary><h2>${nombre(l)}</h2><span>${cuando(l.creada_en)}, ${l.canciones.length} canciones</span></summary><p class="nota">${esc(l.comentario || l.pedido)}</p><div class="fila"><a class="boton azul" href="${enlace(l)}" target="_blank" rel="noopener">Oír en YouTube Music</a><button type="button" data-a="parecida" data-i="${l.id}">Pedir otra parecida</button></div>${canciones(l)}</details>`).join('') || '<p>Todavía no hay listas.</p>'}</section>`,
  gustos: () => { const veto = a => D.reglas.find(r => r.texto === `No pongas a ${a}.`); return `<section class="sala"><h1>Esto sé de tus gustos</h1><p class="dicho" style="margin-top:10px">Corrígeme lo que haga falta. Prometo no ofenderme.</p></section>
    <section class="banda"><h2>Lo que más tienes en “me gusta”</h2><p class="nota">Toca un artista para que no te lo ponga.</p><div class="gustos">${D.artistas.map(({ a }) => `<button type="button" aria-pressed="${!veto(a)}" data-a="artista" data-k="${esc(a)}">${esc(a)}</button>`).join('')}</div>
    <h2>Lo que debo recordar</h2><form class="pedir" data-f="regla" style="margin:14px 0;max-width:640px"><input id="regla" aria-label="Algo que el DJ debe recordar" placeholder="Casi nunca me pongas reguetón" maxlength="200" autocomplete="off"><button class="azul">Anotar</button></form>
    <ul class="reglas">${D.reglas.map(r => `<li><span>${esc(r.texto)}</span><button type="button" data-a="olvidar" data-i="${r.id}" aria-label="Olvidar: ${esc(r.texto)}">Olvidar</button></li>`).join('')}</ul>
    <div class="fila" style="margin-top:32px"><button class="linea" type="button" data-a="salir">Cerrar sesión aquí</button><button class="linea" type="button" data-a="salir" data-k="todas">Cerrar en todos los aparatos</button></div></section>`; },
};
const SECC = { dj: 'DJ', listas: 'Listas', gustos: 'Gustos' };
const ruta = () => VISTAS[location.hash.slice(1)] ? location.hash.slice(1) : 'dj';

function pintar() {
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
  clearTimeout(reloj);
  if (!llave) return pintar();
  try { D = await pedirAlServidor('datos'); fallo = ''; } catch (e) { fallo = e.message; if (D) avisar(fallo); }
  pintar();
  if (llave && (D?.listas.some(l => l.estado === 'armando'))) reloj = setTimeout(cargar, 3000);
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
  olvidar: d => hacer('olvidar', { id: +d.i }, 'Olvidado'),
  parecida: d => { const l = D.listas.find(x => x.id == d.i); ir('dj'); pedir(`Una lista parecida a "${l.nombre}" (${l.pedido}), pero con canciones distintas`.slice(0, 500)); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) ACC[b.dataset.a](b.dataset, b); });
document.addEventListener('toggle', e => { const d = e.target; if (d.matches?.('details[data-l]')) { if (d.open) abierta = +d.dataset.l; else if (abierta === +d.dataset.l) abierta = null; } }, true);
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target.dataset.f, i = e.target.querySelector('input'), t = i.value.trim();
  if (!t) return i.focus();
  if (f === 'pedir') { if (!D.listas.some(l => l.estado === 'armando')) pedir(t); return; }
  i.value = ''; if (!await hacer('regla', { texto: t }, 'Anotado') && $('#regla')) $('#regla').value = t;
});
addEventListener('hashchange', () => { pintar(); scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && D) cargar(); });
pintar(); cargar();
}
