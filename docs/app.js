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
// Lo último que se vio se muestra de una, mientras llega lo nuevo.
if (llave && !codigo) try { D = JSON.parse(localStorage.getItem('dj-datos')); } catch { /* se espera al servidor */ }
let vuelta = 0; // solo cuenta la respuesta del último pedido
let cambios = 0; // sube con cada cambio hecho aquí: así una respuesta vieja no lo deshace
const DICHOS = ['Dime qué hay para hoy y yo pongo la música. Tú pones la casa.', 'Cuéntame el plan. Entre más chisme, mejor sale la lista.', 'Aquí estoy, con los parlantes calientes.'];
const saludo = DICHOS[Math.floor(Math.random() * DICHOS.length)];
const IDEAS = ['Salsa vieja para bailar', 'Boleros y despecho', 'Bachata para cocinar', 'Lo más reciente de mis me gusta'];

async function pedirAlServidor(ruta, cuerpo) {
  const permiso = codigo ? (pase && 'Invitado ' + pase) : 'Bearer ' + llave;
  let r;
  try { r = await fetch(`${SERVIDOR}${ruta}?forceFunctionRegion=${REGION}`, { method: cuerpo ? 'POST' : 'GET', headers: { ...(permiso && { authorization: permiso }), ...(cuerpo && { 'content-type': 'application/json' }) }, body: cuerpo && JSON.stringify(cuerpo) }); }
  catch { throw new Error('No hay conexión con el DJ. Revisa tu internet.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && codigo) { V = null; clearTimeout(reloj); throw Object.assign(new Error(j.error || 'Este enlace ya no sirve.'), { fin: true }); }
  if (r.status === 401) { fallo = j.error || ''; salir(); throw new Error(j.error || 'Vuelve a entrar.'); }
  if (!r.ok) throw new Error(j.error || 'El DJ no respondió bien. Intenta otra vez.');
  return j;
}
function salir() { if (R) callar(); llave = ''; D = null; clearTimeout(reloj); Vivo.escuchar([]); try { localStorage.removeItem('dj-sesion'); localStorage.removeItem('dj-datos'); } catch { /* nada guardado */ } pintar(); }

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

// Modo reunión. R existe solo en la pestaña que está poniendo la música.
let R = null, terminando = 0, moviendo = false;
const APARATO = crypto.randomUUID();
const viva = () => D?.reuniones.find(r => r.viva);
const listaViva = () => { const v = viva(); return v && D.listas.find(l => l.id === v.lista); };
const enCola = (l, desde) => l.canciones.filter(c => c.p > desde && c.e === 'agregada');
const COMENTOS = ['Esto no lo para nadie. Bueno, los vecinos.', 'El que no baile, que por lo menos sirva hielo.', 'Suban un poquito, que esa se lo merece.', 'Anoten la hora: aquí empezó lo bueno.', 'Yo solo pongo la música. Lo demás es culpa de ustedes.'];

const enlace = l => `https://music.youtube.com/playlist?list=${encodeURIComponent(l.playlist_id)}`;
const canciones = l => { const marca = l.codigo && viva()?.lista !== l.id; return `<ol>${l.canciones.map(c => `<li class="can ${marca && c.p === l.va ? 'suena-ya' : marca && c.p < l.va ? 'sono' : ''}">${marca ? `<button type="button" class="aqui" aria-label="Marcar que va sonando ${esc(c.t)}" aria-pressed="${c.p === l.va}" data-a="va" data-l="${l.id}" data-p="${c.p === l.va ? 0 : c.p}">${cara(c.v)}</button>` : cara(c.v)}<div><b>${esc(c.t)}</b><small>${marca && c.p === l.va ? '<i>Sonando.</i> ' : ''}${esc(c.a)}${deQuien(c) || (c.nueva ? ' <i>Nueva para ti</i>' : '')}</small></div>${l.estado === 'lista' ? `<div class="fila"><button type="button" aria-label="Más como ${esc(c.t)}" aria-pressed="${c.voto === 1}" data-a="voto" data-l="${l.id}" data-v="${esc(c.v)}" data-n="${c.voto === 1 ? 0 : 1}">${ico('mas')}</button><button type="button" aria-label="Quitar ${esc(c.t)} y no ponerla más" data-a="voto" data-l="${l.id}" data-v="${esc(c.v)}" data-n="-1">${ico('menos')}</button></div>` : ''}</li>`).join('')}</ol>`; };
const SELLO = { si: ['Aprobada', ''], no: ['No va', 'no'], otra: ['Mejor esta', 'otra'], pensando: ['Pensando', 'espera'], fallo: ['Falló', 'espera'] };
const sugerencia = (s, dueno) => `<li class="sug"><div class="fila"><b>${esc(s.t || s.texto)}</b><span class="sello ${SELLO[s.d][1]}">${SELLO[s.d][0]}</span></div>${s.a ? `<p class="nota">${esc(s.a)}</p>` : ''}${s.otra ? `<p>Entró <b>${esc(s.otra)}</b>.</p>` : ''}
  <p class="nota">${dueno ? `La sugirió ${esc(s.quien)}. ` : ''}${s.d === 'pensando' ? 'Déjame oírla un segundo…' : esc(s.razon || (s.d === 'fallo' ? 'Se me cruzaron los cables.' : ''))}</p>
  ${dueno && /si|no|otra/.test(s.d) ? `<div class="fila"><button type="button" data-a="decidir" data-i="${s.id}" data-n="${s.d === 'si' ? '' : 1}">${s.d === 'si' ? 'Mejor sácala' : 'Ponla de todas formas'}</button></div>` : ''}</li>`;
const direccion = l => `${location.origin}${location.pathname}#lista=${l.codigo}`;
// El dueño busca una canción y la pone él mismo.
let hallazgo = null; // { lista, texto, items } de la última búsqueda; sin items mientras busca
const cambiando = new Set(); // listas que la IA está cambiando
const pedirCambio = l => `<form class="pedir" data-f="cambiar" data-l="${l.id}" style="margin:12px 0"><input id="cambio${l.id}" aria-label="Qué le cambio a la lista" placeholder="Pide un cambio: sin salsa" maxlength="300" autocomplete="off" enterkeyhint="send"><button class="azul" ${cambiando.has(l.id) ? 'disabled' : ''}>Cambiar</button></form>${cambiando.has(l.id) ? '<p class="nota" role="status">Revisando canción por canción. Puede tardar un par de minutos.</p>' : ''}`;
const ponerUna = l => { const h = hallazgo?.lista === l.id && hallazgo; return `${pedirCambio(l)}<form class="pedir" data-f="buscar" data-l="${l.id}" style="margin:12px 0"><input id="poner${l.id}" aria-label="Canción que quieres poner" placeholder="Pon tú una canción" maxlength="120" autocomplete="off" enterkeyhint="search"><button class="azul" ${h && !h.items ? 'disabled' : ''}>Buscar</button></form>
  ${h ? `<div class="hallazgo"><div class="fila"><p class="nota" role="status">${!h.items ? 'Buscando en la maleta…' : h.items.length ? '¿Cuál es?' : `No encontré "${esc(h.texto)}". Prueba escribiendo también el artista.`}</p>${h.items ? '<button type="button" data-a="cerrarBusqueda">Cerrar</button>' : ''}</div>${sonadas(h.items || [], c => `<div class="fila"><button type="button" class="texto" data-a="agregar" data-l="${l.id}" data-v="${esc(c.v)}" aria-label="Agregar ${esc(c.t)}, de ${esc(c.a)}">Agregar</button></div>`)}</div>` : ''}`; };
const deQuien = c => c.por ? ` <i>La sugirió ${esc(c.por)}</i>` : c.mia ? ' <i>La pusiste tú</i>' : '';
const invitados = l => l.codigo ? `<div class="cab"><h2>Lo que sugirieron</h2><button class="linea" type="button" data-a="compartir" data-i="${l.id}">Compartir enlace</button></div>
    <p class="nota">${viva()?.lista === l.id ? 'Las que aprueba el DJ entran después de la que sigue. Tus invitados ven en vivo lo que suena.' : 'Toca la carátula de la canción que va sonando y tus invitados verán lo que ya pasó y las 3 que siguen. En una reunión se marca sola.'}</p>
    <ul>${l.sugerencias.map(s => sugerencia(s, true)).join('') || '<li style="padding:14px 0">Nadie ha sugerido nada todavía.</li>'}</ul>
    <p style="margin-top:18px"><button type="button" data-a="anular" data-i="${l.id}">${seguro === 'enlace' + l.id ? 'Toca otra vez para anularlo' : 'Anular enlace'}</button></p>`
  : `<h2>Invita a tus amigos</h2><p class="nota" style="margin:8px 0 16px">Con un enlace podrán sugerir canciones para esta lista. El DJ decide si van y tú puedes cambiarlo.</p><button class="azul" type="button" data-a="invitar" data-i="${l.id}">Crear enlace para invitados</button>${l.sugerencias.length ? `<ul style="margin-top:14px">${l.sugerencias.map(s => sugerencia(s, true)).join('')}</ul>` : ''}`;
// Lo que no se puede deshacer pide dos toques. "seguro" es lo que espera el segundo.
let seguro = '', seguroT;
function confirmado(k) {
  clearTimeout(seguroT);
  if (seguro === k) { seguro = ''; return true; }
  seguro = k; pintar(); seguroT = setTimeout(() => { seguro = ''; pintar(); }, 5000);
}
const botonBorrar = l => viva()?.lista === l.id ? '' : `<button type="button" data-a="borrarLista" data-i="${l.id}">${seguro === 'lista' + l.id ? 'Toca otra vez para borrarla' : 'Borrar lista'}</button>`;
const botonOlvidar = (k, t) => `<button type="button" data-a="borrarHistorial" data-i="${k}">${seguro === 'historial' + k ? 'Toca otra vez para borrar' : t}</button>`;
const cuando = f => new Date(f).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
const nombre = l => esc(l.nombre || l.pedido);

const botonReunion = l => viva()?.lista === l.id ? '<button class="fuerte" type="button" data-a="ir" data-k="reunion">Ver la reunión</button>' : `<button class="fuerte" type="button" data-a="reunir" data-i="${l.id}">Empezar reunión</button>`;

function actual(l) {
  if (!l) return '<h2>Tu primera lista sale de aquí</h2><p class="nota">Pídele algo al DJ y la verás en este lugar.</p>';
  if (l.estado === 'fallo') return `<h2>${nombre(l)}</h2><p style="margin:10px 0 16px">${esc(l.error || 'Me enredé a mitad de camino.')}</p><div class="fila">${/vuelve a entrar/i.test(l.error) ? '<button class="fuerte" type="button" data-a="entrar">Volver a conectar YouTube</button>' : `<button class="fuerte" type="button" data-a="reintentar" data-i="${l.id}">Intentar otra vez</button>`}${botonBorrar(l)}</div>${canciones(l)}`;
  if (l.estado === 'armando') { const n = l.canciones.length, van = l.canciones.filter(c => c.e === 'agregada').length; return `<h2>${nombre(l)}</h2><p class="nota" role="status">${n ? `Pasándola a YouTube Music: ${van} de ${n}.` : 'Escogiendo las canciones. Puede tardar un minuto; si quieres, cierra la página y vuelve luego.'}</p>${n ? canciones(l) : ''}`; }
  return `<div class="dos"><div><div class="cab"><h2>${nombre(l)}</h2><div class="fila">${botonReunion(l)}<a class="boton azul" href="${enlace(l)}" target="_blank" rel="noopener">Oír en YouTube Music</a>${botonBorrar(l)}</div></div><p class="nota">Pediste: ${esc(l.pedido)}</p>${ponerUna(l)}${canciones(l)}</div><div>${invitados(l)}</div></div>`;
}
const VISTAS = {
  dj: () => { const l = D.listas[0], arma = l?.estado === 'armando'; return `<section class="escena"><div>${ondas(l?.canciones[0]?.v, arma)}</div><div class="dice"><h1>¿Qué ponemos hoy?</h1><p class="dicho">${esc(arma ? (l.comentario || 'Déjame buscar en la maleta de los discos…') : l?.comentario || saludo)}</p>
    <form class="pedir" data-f="pedir"><input id="pedido" aria-label="Qué quieres oír" placeholder="Salsa para cocinar" maxlength="500" autocomplete="off" enterkeyhint="send"><button class="fuerte" ${arma || enviando ? 'disabled' : ''}>Pedir</button></form>
    <div class="fila">${IDEAS.map(t => `<button type="button" data-a="idea" data-k="${t}">${t}</button>`).join('')}</div></div></section>
    <section class="banda">${actual(l)}</section>`; },
  listas: () => `<section class="sala"><h1>Tus listas</h1><p class="dicho" style="margin-top:10px">Todo lo que te ha armado el DJ.</p></section><section class="banda">${D.listas.filter(l => l.estado === 'lista').map(l => `<details data-l="${l.id}" ${abierta === l.id ? 'open' : ''}><summary><h2>${nombre(l)}</h2><span>${cuando(l.creada_en)}, ${l.canciones.length} canciones</span></summary><p class="nota">${esc(l.comentario || l.pedido)}</p><div class="fila">${botonReunion(l)}<a class="boton azul" href="${enlace(l)}" target="_blank" rel="noopener">Oír en YouTube Music</a><button type="button" data-a="parecida" data-i="${l.id}">Pedir otra parecida</button>${botonBorrar(l)}</div><div class="dos"><div>${ponerUna(l)}${canciones(l)}</div><div>${invitados(l)}</div></div></details>`).join('') || '<p>Todavía no hay listas.</p>'}${historial()}</section>`,
  reunion: () => {
    const v = viva(), l = listaViva(); if (!l) return '';
    const cola = enCola(l, l.va), primera = cola.find(c => c.ok), oidas = v.canciones.slice(0, -1).reverse(), ahora = l.canciones.find(c => c.p === l.va);
    const repetir = o => { const c = l.canciones.find(x => x.v === o.v); return c?.ok && c.e === 'agregada' && c !== ahora && c !== primera ? `<div class="fila"><button type="button" class="texto" data-a="mover" data-l="${l.id}" data-v="${esc(c.v)}" aria-label="Poner otra vez ${esc(c.t)} después de la que suena">Otra vez</button></div>` : ''; };
    return `${R ? '' : `<section class="sala"><h1>${nombre(l)}</h1><p class="dicho" style="margin:10px 0 18px">${v.canciones.length ? `Va en ${esc(v.canciones.at(-1).t)}. ` : ''}La música está en otra pestaña o en otro aparato. Desde aquí puedes mover la cola.</p><div class="fila"><button class="fuerte" type="button" data-a="seguir">Seguir la música aquí</button>${ahora ? botonFuera(l, ahora) : ''}${botonTerminar()}</div></section>`}
    <section class="banda dos"><div><h2>Lo que sigue</h2>${ponerUna(l)}<ol>${cola.map(c => `<li class="can ${c.ok ? '' : 'sono'}">${cara(c.v)}<div><b>${esc(c.t)}</b><small>${esc(c.a)}${deQuien(c)}${c.ok ? '' : ' <i>No deja sonar aquí, me la salto</i>'}</small></div><div class="fila">${c.ok && c !== primera ? `<button type="button" class="texto" data-a="mover" data-l="${l.id}" data-v="${esc(c.v)}" aria-label="Que ${esc(c.t)} sea la siguiente">Que siga</button>` : ''}<button type="button" aria-label="Quitar ${esc(c.t)} y no ponerla más" data-a="voto" data-l="${l.id}" data-v="${esc(c.v)}" data-n="-1">${ico('menos')}</button></div></li>`).join('') || '<li style="padding:14px 0">No queda nada en la cola. Pon tú una, o espera a que el DJ traiga más.</li>'}</ol>${R?.buscando ? '<p class="nota" role="status" style="padding-top:12px">Buscando más música según lo que ha sonado…</p>' : cola.length ? '<p class="nota" style="padding-top:12px">Cuando queden pocas, el DJ pone más.</p>' : ''}
      ${oidas.length ? `<h2 style="margin-top:34px">Ya sonaron</h2>${sonadas(oidas, repetir)}` : ''}</div><div>${invitados(l)}</div></section>`;
  },
  gustos: () => { const veto = a => D.reglas.find(r => r.texto === `No pongas a ${a}.`); return `<section class="sala"><h1>Esto sé de tus gustos</h1><p class="dicho" style="margin-top:10px">Corrígeme lo que haga falta. Prometo no ofenderme.</p></section>
    <section class="banda"><h2>Lo que más tienes en “me gusta”</h2><p class="nota">Toca un artista para que no te lo ponga.</p><div class="gustos">${D.artistas.map(({ a }) => `<button type="button" aria-pressed="${!veto(a)}" data-a="artista" data-k="${esc(a)}">${esc(a)}</button>`).join('')}</div>
    <h2>Lo que debo recordar</h2><form class="pedir" data-f="regla" style="margin:14px 0;max-width:640px"><input id="regla" aria-label="Algo que el DJ debe recordar" placeholder="Casi nunca me pongas reguetón" maxlength="200" autocomplete="off"><button class="azul">Anotar</button></form>
    <ul class="reglas">${D.reglas.map(r => `<li><span>${esc(r.texto)}</span><button type="button" data-a="olvidar" data-i="${r.id}" aria-label="Olvidar: ${esc(r.texto)}">Olvidar</button></li>`).join('')}</ul>
    <div class="fila" style="margin-top:32px"><button class="linea" type="button" data-a="salir">Cerrar sesión aquí</button><button class="linea" type="button" data-a="salir" data-k="todas">Cerrar en todos los aparatos</button></div></section>`; },
};
const SECC = { dj: 'DJ', reunion: 'Reunión', listas: 'Listas', gustos: 'Gustos' };
const ruta = () => { const k = location.hash.slice(1); return Object.hasOwn(VISTAS, k) && (k !== 'reunion' || listaViva()) ? k : 'dj'; };
const sonadas = (cs, boton = () => '') => `<ol>${cs.map(c => `<li class="can">${cara(c.v)}<div><b>${esc(c.t)}</b><small>${esc(c.a)}${c.por ? ` <i>La sugirió ${esc(c.por)}</i>` : ''}</small></div>${boton(c)}</li>`).join('')}</ol>`;
const historial = () => { const h = D.reuniones.filter(r => !r.viva); return h.length ? `<h2 style="margin-top:44px">Reuniones</h2><div class="cab"><p class="nota">Lo que sonó en cada una. Sigue aquí aunque borres la lista.</p>${h.length > 1 ? botonOlvidar('todas', 'Borrar todo el historial') : ''}</div>${h.map(r => `<details data-l="r${r.id}" ${abierta === 'r' + r.id ? 'open' : ''}><summary><h2>${esc(r.nombre)}</h2><span>${cuando(r.empezo)}, ${r.canciones.length === 1 ? '1 canción' : r.canciones.length + ' canciones'}</span></summary>${sonadas(r.canciones)}<p style="margin:16px 0 20px">${botonOlvidar(r.id, 'Borrar del historial')}</p></details>`).join('')}` : ''; };
const botonFuera = (l, c) => `<button type="button" class="conico" data-a="fuera" data-l="${l.id}" data-v="${esc(c.v)}" aria-label="No me gusta ${esc(c.t)}: quitarla y no ponerla más">${ico('menos')}No me gusta</button>`;
const botonTerminar = () => `<button type="button" class="linea" data-a="terminar">${terminando ? 'Toca otra vez para terminar' : 'Terminar reunión'}</button>`;

// La parte de arriba de la reunión. El video vive fuera de lo que se repinta, para que no se corte la canción.
let ahoraHtml = '';
function pintarReunion() {
  $('#reunion').hidden = !R; document.body.classList.toggle('en-reunion', !!R);
  if (!R) return;
  const l = listaViva() || D.listas.find(x => x.id === R.lista), c = l?.canciones.find(x => x.v === R.video) || R.cancion, sigue = l && enCola(l, l.canciones.find(x => x.v === R.video)?.p ?? R.p).find(x => x.ok);
  const dicho = R.vacia ? (R.buscando ? 'Dame un minuto, que estoy en la bodega buscando más discos.' : 'Me quedé sin discos. Pon algo tú, o en un momento busco más.') : c?.por ? `Esta la pidió ${c.por}. Los reclamos, por esa ventanilla.` : COMENTOS[numero(R.video) % COMENTOS.length];
  const html = `<h1>${R.vacia ? 'Se acabó la cola' : esc(c?.t || 'Prendiendo los parlantes')}</h1>${c && !R.vacia ? `<p class="dicho">${esc(c.a)}</p>` : ''}<p class="dicho">${esc(dicho)}</p>${sigue && !R.vacia ? `<p class="nota">Sigue: <b>${esc(sigue.t)}</b>, de ${esc(sigue.a)}</p>` : ''}
    <div class="fila"><button type="button" data-a="volver" ${anterior() ? '' : 'disabled'}>Anterior</button>${R.vacia ? '' : `<button class="azul" type="button" data-a="pausar">${R.pausa ? 'Seguir' : 'Pausar'}</button><button type="button" data-a="saltar">Siguiente</button>${c && l ? botonFuera(l, c) : ''}`}${botonTerminar()}</div>`;
  if (html !== ahoraHtml) { const f = document.activeElement?.closest?.('#ahora') && document.activeElement.dataset.a; $('#ahora').innerHTML = ahoraHtml = html; if (f) $(`#ahora [data-a="${f}"]`)?.focus(); }
}
function poner(c) {
  Object.assign(R, { video: c.v, p: c.p, cancion: c, vacia: false, pausa: false }); Reproductor.poner(c.v);
  const l = lista(R.lista), v = viva(); cambios++;
  if (l) l.va = c.p; if (v && v.canciones.at(-1)?.v !== c.v) v.canciones.push(c);
  pintar();
}
// Pasa de una a la que sigue. La cola ya está al día porque los cambios llegan por aviso.
function avanzar() {
  if (!R || moviendo || !D) return;
  const l = D.listas.find(x => x.id === R.lista), yo = l?.canciones.find(c => c.v === R.video);
  const c = l && enCola(l, yo?.p ?? R.p).find(x => x.ok);
  if (c) return poner(c);
  R.p = yo?.p ?? R.p; R.vacia = true; Reproductor.parar(); pintar();
}
// La que va antes en la lista. Al volver a ella, la que sonaba queda de siguiente.
function anterior() {
  const l = lista(R.lista), p = l?.canciones.find(c => c.v === R.video)?.p ?? R.p;
  return l && enCola(l, 0).filter(c => c.ok && (R.vacia ? c.p <= p : c.p < p)).at(-1);
}
// Cuando quedan 3 o menos, el DJ busca más según lo que ha sonado. Así no se alcanza a hacer silencio.
function surtir() {
  const yo = R, l = R && lista(R.lista);
  if (!l || !R.id || R.buscando || Date.now() < (R.descanso || 0) || enCola(l, l.canciones.find(c => c.v === R.video)?.p ?? R.p).filter(c => c.ok).length > 3) return;
  yo.buscando = true; pintar();
  pedirAlServidor('seguir', { reunion: yo.id }).then(r => { if (R === yo && r.agregadas) avisar(r.comentario); }, e => { if (R === yo) avisar(e.message); })
    .finally(() => { yo.buscando = false; yo.descanso = Date.now() + 60000; cambios++; if (R === yo) cargar(); });
}
async function anotar() {
  if (!R || !R.id || R.vacia || R.anotada === R.video) return;
  const v = R.anotada = R.video; guardando++;
  try { await pedirAlServidor('suena', { reunion: R.id, video: v, aparato: APARATO }).finally(() => { guardando--; cambios++; }); if (R) { R.mia = true; cargar(); } } catch (e) { if (R?.anotada === v) R.anotada = null; avisar(e.message); } // se reintenta al refrescar
}
const AVISOS = {
  suena: v => { if (!R || (v && v !== R.video)) return; R.fallas = 0; R.sono = R.video; anotar(); },
  pausa: si => { if (R && R.pausa !== si) { R.pausa = si; pintarReunion(); } },
  termina: v => { if (R && (!v || v === R.video)) avanzar(); },
  bloqueado: () => { if (R) { R.pausa = true; pintarReunion(); avisar('El navegador no dejó arrancar solo. Toca Seguir.'); } },
  falla: n => {
    if (!R || R.vacia) return;
    R.fallas = (R.fallas || 0) + 1;
    if (n === 153 || R.fallas > 4) { R.pausa = true; pintarReunion(); return avisar(`YouTube no dejó sonar las canciones aquí (error ${n}).`); }
    avisar(`"${R.cancion.t}" no quiso sonar aquí. Pongo la que sigue.`);
    if ([100, 101, 150].includes(n)) { const c = D.listas.find(l => l.id === R.lista)?.canciones.find(x => x.v === R.video); if (c) c.ok = false; if (R.id) pedirAlServidor('suena', { reunion: R.id, video: R.video, falla: true }).catch(() => {}); }
    avanzar();
  },
};
// Después de cada refresco: ¿otra pestaña tomó la música?, ¿sacaron la que suena?, ¿llegó algo nuevo a una cola vacía?
function revisar() {
  if (!R || !R.id || moviendo) return;
  const v = viva(), l = D.listas.find(x => x.id === R.lista);
  if (!v || v.id !== R.id || (R.mia && v.aparato !== APARATO)) { callar(); return avisar(v ? 'La música siguió en otra pestaña.' : 'La reunión terminó.'); }
  if (R.vacia ? enCola(l, R.p).some(c => c.ok) : !l.canciones.some(c => c.v === R.video)) avanzar();
  if (!R.pausa && R.sono === R.video) anotar();
  surtir();
}
let despierta = null;
const noDormir = async () => { try { if (R && !document.hidden) despierta = await navigator.wakeLock.request('screen'); } catch { /* el navegador no lo permite */ } };
function callar() { R = null; ahoraHtml = ''; Reproductor.parar(); despierta?.release().catch(() => {}); despierta = null; pintar(); }
async function arrancar(id, reunion) {
  if (R || moviendo) return;
  const l = lista(id), mia = { lista: id, id: reunion };
  R = mia; cambios++; guardando++; moviendo = true;
  if (!reunion) { l.va = 0; D.reuniones = [{ id: 0, lista: id, nombre: l.nombre, aparato: APARATO, empezo: new Date().toISOString(), viva: true, canciones: [] }, ...D.reuniones.map(r => ({ ...r, viva: false }))]; }
  location.hash = 'reunion'; pintar(); scrollTo(0, 0); // el video tiene que estar a la vista antes de sonar
  // La primera canción arranca mientras el servidor abre la reunión.
  const abierta = reunion ? Promise.resolve({ id: reunion }) : pedirAlServidor('reunion', { lista: id, aparato: APARATO });
  abierta.catch(() => {});
  try {
    await Reproductor.abrir(AVISOS);
    moviendo = false;
    if (R !== mia) return;
    const c = enCola(lista(id), lista(id).va - 1).find(x => x.ok);
    if (!c) throw new Error('Ninguna canción de esta lista deja sonar aquí. Prueba con otra lista.');
    noDormir(); poner(c);
    mia.id = (await abierta).id;
    if (R !== mia) return void pedirAlServidor('terminar', { reunion: mia.id }).catch(() => {});
    if (!reunion && viva()) viva().id = mia.id;
    if (R.sono === R.video) anotar();
  } catch (e) {
    moviendo = false; if (R === mia) callar(); avisar(e.message);
    if (!reunion) abierta.then(r => pedirAlServidor('terminar', { reunion: r.id })).catch(() => {});
  } finally { guardando--; cambios++; cargar(); }
}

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
    <section class="banda dos"><div>${V.suena ? `<h2>${V.vivo ? 'Sonando en vivo' : 'Está sonando'}</h2>${lineas([V.suena])}<br>` : ''}<h2>Lo que sigue</h2>${V.siguen.length ? `${lineas(V.siguen)}<p class="nota" style="margin:12px 0 30px">El resto es sorpresa.</p>` : '<p class="nota" style="margin:8px 0 30px">No queda nada en la cola. Buen momento para sugerir.</p>'}${V.sonaron.length ? `<h2>Ya sonaron</h2>${lineas(V.sonaron.slice().reverse(), 'sono')}` : ''}</div>
    <div>${V.yo ? `<h2>Tus sugerencias</h2><ul>${V.mias.map(s => sugerencia(s)).join('') || '<li class="nota" style="padding:12px 0">Aún no has sugerido nada. El DJ está esperando.</li>'}</ul>` : ''}</div></section>`;
  const c = id && $('#' + id); if (c) { c.value = val; if (foco) c.focus(); }
}
async function cargarInvitado() {
  clearTimeout(reloj); let fin = false; const antes = pase, n = ++vuelta;
  try { const v = await pedirAlServidor('fiesta', { codigo }); if (antes !== pase || n !== vuelta) return; V = v; fallo = ''; Vivo.escuchar([codigo], () => { if (!document.hidden) cargarInvitado(); }); } catch (e) { fin = e.fin; if (fin && pase) { pase = ''; try { localStorage.removeItem(cajon); } catch { /* nada guardado */ } return cargarInvitado(); } fallo = e.message; if (V) avisar(fallo); if (fin) Vivo.escuchar([]); }
  pintar(); clearTimeout(reloj);
  if (!fin && !document.hidden) reloj = setTimeout(cargarInvitado, Vivo.activo ? 30000 : V?.mias?.some(s => s.d === 'pensando') ? 2500 : V?.vivo ? 10000 : 20000);
}

function pintar() {
  if (codigo) return pintarInvitado();
  const v = ruta(), foco = document.activeElement?.id, escrito = [...document.querySelectorAll('.pedir input')].map(i => [i.id, i.value]);
  const [luz1, luz2] = color(R?.video || D?.listas[0]?.canciones[0]?.v), raiz = document.documentElement.style;
  raiz.setProperty('--luz1', luz1); raiz.setProperty('--luz2', luz2);
  pintarReunion();
  $('#nav').hidden = !D;
  $('#nav').innerHTML = Object.entries(SECC).filter(([k]) => k !== 'reunion' || listaViva()).map(([k, n]) => `<button type="button" data-a="ir" data-k="${k}" ${k === v ? 'aria-current="page"' : ''}>${n}</button>`).join('');
  if (!llave) $('#vista').innerHTML = `<section class="escena entrar"><div>${ondas()}</div><div class="dice"><h1>Tu DJ de confianza</h1><p class="dicho">Le dices el plan, arma la lista con tus gustos y la deja lista en tu YouTube Music.</p>${fallo ? `<p role="alert"><b>${esc(fallo)}</b></p>` : ''}<div class="fila"><button class="fuerte" type="button" data-a="entrar">Entrar con YouTube</button></div><p class="nota" style="color:inherit">Por ahora solo puede entrar la cuenta dueña de este DJ.</p></div></section>`;
  else if (!D) $('#vista').innerHTML = `<section class="escena entrar"><div>${ondas('', !fallo)}</div><div class="dice"><h1>${fallo ? 'No pude cargar tu música' : 'Conectando los parlantes'}</h1>${fallo ? `<p>${esc(fallo)}</p><div class="fila"><button class="fuerte" type="button" data-a="recargar">Intentar otra vez</button></div>` : ''}</div></section>`;
  else {
    $('#vista').innerHTML = VISTAS[v]();
    for (const [id, val] of escrito) { const c = $('#' + id); if (c) { c.value = val; if (foco === id) c.focus(); } }
  }
}
function avisar(t) { clearTimeout(avisoT); $('#aviso').textContent = t; avisoT = setTimeout(() => { $('#aviso').textContent = ''; }, 4000); }
const ir = k => { if (ruta() === k) pintar(); else location.hash = k; };

async function cargar() {
  if (codigo) return cargarInvitado();
  clearTimeout(reloj);
  if (!llave) return pintar();
  if (guardando) return; // al terminar de guardar se vuelve a pedir
  const c = cambios, n = ++vuelta;
  try {
    const d = await pedirAlServidor('datos');
    if (n !== vuelta) return;
    if (c !== cambios) { clearTimeout(reloj); reloj = setTimeout(cargar, 300); return; }
    D = d; fallo = '';
    try { localStorage.setItem('dj-datos', JSON.stringify(D)); } catch { /* sin espacio: la próxima vez espera */ }
    Vivo.escuchar(D.listas.filter(l => l.codigo).map(l => l.codigo), cargar);
  } catch (e) { fallo = e.message; if (D) avisar(fallo); }
  pintar(); if (D && !fallo) revisar();
  if (!llave || !D || (document.hidden && !R)) return;
  if (D.listas.some(l => l.estado === 'armando' || l.sugerencias.some(s => s.d === 'pensando'))) reloj = setTimeout(cargar, 3000);
  else if (viva()) reloj = setTimeout(cargar, listaViva()?.codigo && Vivo.activo ? 30000 : 8000);
  else if (D.listas.some(l => l.codigo)) reloj = setTimeout(cargar, Vivo.activo ? 60000 : 20000);
}
// "ya" aplica el cambio en la pantalla de una vez. Si el servidor no pudo, al refrescar vuelve a como estaba.
let guardando = 0;
async function hacer(ruta, cuerpo, bien, ya) {
  let salio = true;
  if (ya) { cambios++; ya(); pintar(); if (bien) avisar(bien); }
  guardando++;
  try { const r = await pedirAlServidor(ruta, cuerpo); if (bien && !ya) avisar(typeof bien === 'function' ? bien(r) : bien); } catch (e) { avisar(e.message); salio = false; }
  guardando--; cambios++;
  await cargar(); return salio;
}
const lista = id => D.listas.find(l => l.id === +id);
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
  voto: d => { return hacer('voto', { lista: +d.l, video: d.v, voto: +d.n }, { 1: 'Anotado: más como esa', 0: 'Listo, lo olvido', [-1]: 'Fuera de la lista. No la vuelvo a poner' }[d.n], () => { const l = lista(d.l), c = l.canciones.find(x => x.v === d.v); if (+d.n === -1) l.canciones = l.canciones.filter(x => x !== c); else c.voto = +d.n; }); },
  artista: d => { const r = D.reglas.find(x => x.texto === `No pongas a ${d.k}.`); return r ? hacer('olvidar', { id: r.id }, `${d.k} vuelve al juego`, () => { D.reglas = D.reglas.filter(x => x !== r); }) : hacer('regla', { texto: `No pongas a ${d.k}.` }, `Anotado: nada de ${d.k}`, () => { D.reglas.push({ id: 0, texto: `No pongas a ${d.k}.` }); }); },
  invitar: d => hacer('enlace', { lista: +d.i }, 'Enlace creado. Ya lo puedes compartir'),
  compartir: async d => {
    const l = D.listas.find(x => x.id == d.i), url = direccion(l);
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: l.nombre, text: `Sugiere canciones para "${l.nombre}". El DJ decide si pasan.`, url }); } catch { /* cerró el menú */ } return; }
    try { await navigator.clipboard.writeText(url); avisar('Enlace copiado'); } catch { prompt('Copia el enlace:', url); }
  },
  anular: d => confirmado('enlace' + d.i) && hacer('enlace', { lista: +d.i, anular: true }, 'Enlace anulado. Nadie más puede entrar con él'),
  borrarLista: (d, b) => { if (!confirmado('lista' + d.i)) return; b.disabled = true; return hacer('borrar', { lista: +d.i }, 'Lista borrada, también de YouTube Music'); },
  borrarHistorial: d => confirmado('historial' + d.i) && hacer('borrar', { reunion: d.i === 'todas' ? d.i : +d.i }, 'Historial borrado', () => { D.reuniones = D.reuniones.filter(r => r.viva || (d.i !== 'todas' && r.id !== +d.i)); }),
  cerrarBusqueda: () => { hallazgo = null; pintar(); },
  agregar: d => { hallazgo = null; pintar(); avisar('Agregándola…'); return hacer('agregar', { lista: +d.l, video: d.v }, r => ({ movida: 'Ya estaba en la lista. Ahora es la que sigue', repetida: 'Esa ya está en la lista' }[r.que] || 'Listo, entró a la lista')); },
  volver: () => { const c = R && !moviendo && anterior(); if (c) poner(c); },
  // Quita la que está sonando y sigue de una con la otra. Desde otro aparato, la pestaña que suena la salta al enterarse.
  fuera: d => hacer('voto', { lista: +d.l, video: d.v, voto: -1 }, 'Fuera de la lista. No la vuelvo a poner', () => { const l = lista(d.l); l.canciones = l.canciones.filter(c => c.v !== d.v); if (R?.video === d.v) avanzar(); }),
  reunir: d => arrancar(+d.i), seguir: () => { const v = viva(); if (v) arrancar(v.lista, v.id); },
  pausar: () => Reproductor.pausar(!R.pausa), saltar: () => avanzar(),
  mover: d => hacer('mover', { lista: +d.l, video: d.v }, 'Listo, esa es la que sigue', () => { const l = lista(d.l), c = l.canciones.find(x => x.v === d.v); l.canciones.forEach(x => { if (x.p > l.va) x.p++; }); c.p = l.va + 1; l.canciones.sort((a, b) => a.p - b.p); }),
  terminar: async () => {
    if (!terminando) { terminando = setTimeout(() => { terminando = 0; pintar(); }, 5000); return pintar(); }
    clearTimeout(terminando); terminando = 0; const id = R?.id || viva()?.id; if (R) callar();
    ir('listas'); hacer('terminar', { reunion: id }, 'Reunión guardada en Listas', () => { const v = viva(); if (v) v.viva = false; });
  },
  va: d => hacer('va', { lista: +d.l, posicion: +d.p }, '', () => { lista(d.l).va = +d.p; }),
  decidir: (d, b) => { b.disabled = true; return hacer('decidir', { id: +d.i, poner: !!d.n }, d.n ? 'Listo, entró a la lista' : 'Listo, salió de la lista'); },
  olvidar: d => hacer('olvidar', { id: +d.i }, 'Olvidado', () => { D.reglas = D.reglas.filter(r => r.id !== +d.i); }),
  parecida: d => { const l = D.listas.find(x => x.id == d.i); ir('dj'); pedir(`Una lista parecida a "${l.nombre}" (${l.pedido}), pero con canciones distintas`.slice(0, 500)); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) ACC[b.dataset.a](b.dataset, b); });
document.addEventListener('toggle', e => { const d = e.target; if (d.matches?.('details[data-l]')) { const k = d.dataset.l[0] === 'r' ? d.dataset.l : +d.dataset.l; if (d.open) abierta = k; else if (abierta === k) abierta = null; } }, true);
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target.dataset.f, i = e.target.querySelector('input'), t = i.value.trim();
  if (!t) return i.focus();
  if (f === 'unirme') { try { pase = (await pedirAlServidor('unirme', { codigo, nombre: t })).llave; try { localStorage.setItem(cajon, pase); } catch { /* sirve mientras no cierre */ } } catch (x) { avisar(x.message); } return cargar(); }
  if (f === 'sugerir') {
    if (mandando || !V.quedan || V.mias[0]?.d === 'pensando') return;
    mandando = true; i.value = ''; const b = await hacer('sugerir', { texto: t }); mandando = false; pintar(); if (!b && $('#sugerencia')) $('#sugerencia').value = t; return;
  }
  if (f === 'buscar') {
    const yo = hallazgo = { lista: +e.target.dataset.l, texto: t }; pintar();
    try { yo.items = await pedirAlServidor('buscar', { texto: t }); if (hallazgo === yo && i.id && $('#' + i.id)) $('#' + i.id).value = ''; }
    catch (x) { if (hallazgo === yo) hallazgo = null; avisar(x.message); }
    return pintar();
  }
  if (f === 'cambiar') {
    const l = +e.target.dataset.l; if (cambiando.has(l)) return;
    i.value = ''; cambiando.add(l); pintar();
    try { const r = await pedirAlServidor('cambiar', { lista: l, texto: t }); avisar(`Saqué ${r.quitadas} y puse ${r.nuevas}. ${r.comentario}`); }
    catch (x) { avisar(x.message); setTimeout(() => { const c = $('#cambio' + l); if (c && !c.value) c.value = t; }); }
    cambiando.delete(l); cambios++; pintar(); return cargar();
  }
  if (f === 'pedir') { if (!D.listas.some(l => l.estado === 'armando')) pedir(t); return; }
  i.value = ''; if (!await hacer('regla', { texto: t }, 'Anotado') && $('#regla')) $('#regla').value = t;
});
addEventListener('hashchange', () => { if (codigo || location.hash.startsWith('#lista=')) return location.reload(); pintar(); scrollTo(0, 0); });
addEventListener('beforeunload', e => { if (R) e.preventDefault(); }); // para no cortar la fiesta por accidente
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (!R) clearTimeout(reloj); } else { noDormir(); if (D || V || fallo) cargar(); } });
pintar(); cargar();
}
