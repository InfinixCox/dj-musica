// Prueba el servidor con una base de datos y un Google simulados. No toca ninguna cuenta real.
import { PGlite } from '@electric-sql/pglite'; import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { spawn } from 'child_process'; import http from 'http'; import fs from 'fs'; import assert from 'assert';
const db = new PGlite(); await db.exec('create schema compras; create table compras.secreta(x int);' + fs.readFileSync('base-de-datos/1-esquema.sql', 'utf8') + fs.readFileSync('base-de-datos/2-listas.sql', 'utf8') + fs.readFileSync('base-de-datos/3-ia.sql', 'utf8') + fs.readFileSync('base-de-datos/4-pagina.sql', 'utf8') + fs.readFileSync('base-de-datos/5-invitados.sql', 'utf8') + fs.readFileSync('base-de-datos/6-reuniones.sql', 'utf8') + 'create schema realtime; create table realtime.avisos (id serial, tema text, publico boolean); create function realtime.send(p jsonb, e text, t text, privado boolean) returns void language sql as $$ insert into realtime.avisos (tema, publico) values (t, not privado) $$;' + fs.readFileSync('base-de-datos/7-en-vivo.sql', 'utf8') + fs.readFileSync('base-de-datos/8-borrar.sql', 'utf8') + fs.readFileSync('base-de-datos/9-seguir.sql', 'utf8') + "insert into dj.reglas (texto) values ('Nada de Morat');");
await db.exec(`insert into dj.listas (nombre) values ('Prueba'); insert into dj.lista_canciones (lista_id, posicion, video_id, titulo, canal) values (1,1,'a','A','X'),(1,2,'borrado','B','X'),(1,3,'corte','C','X'),(1,4,'d','D','X');
  insert into dj.listas (id, nombre, playlist_id, terminada_en) overriding system value values (-5, 'Fiesta', 'PL1', now());
  insert into dj.lista_canciones (lista_id, posicion, video_id, titulo, canal, estado, nueva) select -5, n, substr('mndop', n, 1), 'S' || n, 'X', 'agregada', true from generate_series(1, 5) n`);
const pg = new PGLiteSocketServer({ db, port: 5499, host: '127.0.0.1', maxConnections: 5 }); await pg.start();
let agregadas = [], creadas = 0, corte = 5, preguntas = [], borradas = [], canal = 'UC1', alcance = 'https://www.googleapis.com/auth/youtube', CAMBIO, enYT = null;
http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), j = (o, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
  if (u.pathname === '/token') { let b = ''; q.on('data', d => b += d).on('end', () => { const p = new URLSearchParams(b); if (p.get('code') === 'malo') return j({ error: 'invalid_grant' }, 400); assert.equal(p.get('client_secret'), 'sec'); j({ access_token: 'acc', refresh_token: 'ref', scope: alcance }); }); return; }
  if (u.pathname === '/ia') { let b = ''; q.on('data', d => b += d).on('end', () => { b = JSON.parse(b); preguntas.push(b); const m = b.input.match(/El invitado sugiere: "(.*)"/); if (m) { const n = +(b.input.match(/(\d+)\. Ta \|/)?.[1] ?? 1); return j({ steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ buena: { titulo: 'Canción Buena', artista: 'Alguien', decision: 'si', otra: 0, razon: 'Va' }, larga: { titulo: 'Larga', artista: 'Alguien', decision: 'si', otra: 0, razon: 'Va' }, floja: { titulo: 'Floja', artista: 'Alguien', decision: 'otra', otra: n, razon: 'Mejor esta' } }[m[1]] ?? { titulo: 'X', artista: 'Y', decision: 'no', otra: 0, razon: 'No va' }) }] }] }); } if (/^Cambio que piden/.test(b.input)) return j({ steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ nombre: 'x', comentario: 'Listo', canciones: CAMBIO(b.input) }) }] }] }); if (/Ya sonaron, en orden/.test(b.input)) return j({ steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ nombre: 'x', comentario: 'Sigo', canciones: [{ n: 0, titulo: 'Canción Buena', artista: 'Alguien' }, { n: 0, titulo: 'Seguida', artista: 'Alguien' }] }) }] }] }); if (preguntas.length === 1) return j({ error: { message: 'lleno' } }, 429);
    j({ status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ nombre: 'Rumba', comentario: 'Ja', canciones: [{ n: 2, titulo: '', artista: '' }, { n: 2, titulo: '', artista: '' }, { n: 99, titulo: '', artista: '' }, { n: 0, titulo: 'Canción Buena', artista: 'Alguien' }, { n: 0, titulo: 'Inventada', artista: 'Nadie' }, { n: 0, titulo: 'Larga', artista: 'Alguien' }, { n: 1, titulo: 'Ta', artista: 'Joe Arroyo', encaja: false }] }) }] }] }); }); return; }
  assert.equal(q.headers.authorization, 'Bearer acc');
  if (u.pathname === '/yt/channels') return j({ items: [{ id: canal, snippet: { title: 'Prueba' } }] });
  if (enYT && u.pathname === '/yt/playlistItems' && !u.searchParams.get('videoId')) { // la lista de YouTube, con su orden
    if (q.method === 'GET') return j({ items: enYT.map(v => ({ id: 'it-' + v, snippet: { resourceId: { videoId: v } } })) });
    if (q.method === 'DELETE') { enYT = enYT.filter(v => 'it-' + v !== u.searchParams.get('id')); r.writeHead(204); return r.end(); }
    let b = ''; q.on('data', d => b += d).on('end', () => { b = JSON.parse(b); const v = b.snippet.resourceId.videoId; if (q.method === 'PUT') { assert.equal(b.id, 'it-' + v); enYT = enYT.filter(x => x !== v); } enYT.splice(b.snippet.position, 0, v); j({ id: 'it-' + v }); }); return;
  }
  if (q.method === 'DELETE') { borradas.push(u.searchParams.get('id')); if (u.pathname === '/yt/playlists') return j({ error: { errors: [{ reason: 'playlistNotFound' }] } }, 404); r.writeHead(204); return r.end(); }
  if (u.pathname === '/yt/playlistItems' && q.method === 'GET') return j({ items: [{ id: 'item-' + u.searchParams.get('videoId') }] });
  if (q.method === 'POST') { let b = ''; q.on('data', d => b += d).on('end', () => {
    b = JSON.parse(b); if (u.pathname === '/yt/playlists') { creadas++; assert.equal(b.status.privacyStatus, 'private'); return j({ id: 'PL1' }); }
    const id = b.snippet.resourceId.videoId; assert.equal(b.snippet.playlistId, 'PL1');
    if (id === 'borrado') return j({ error: { errors: [{ reason: 'videoNotFound' }] } }, 404);
    if (id === 'corte' && corte-- > 0) { return j({ error: { errors: [{ reason: 'SERVICE_UNAVAILABLE' }] } }, 409); }
    agregadas.push(id); j({ id: 'x' }); }); return; }
  if (u.searchParams.get('part') === 'snippet,status') return j({ items: u.searchParams.get('id') === 'nada' ? [] : [{ id: u.searchParams.get('id'), snippet: { title: 'Puesta', channelTitle: 'Alguien - Topic' }, status: { embeddable: true } }] });
  if (u.searchParams.get('part') === 'status') return j({ items: u.searchParams.get('id').split(',').map(id => ({ id, status: { embeddable: id !== 'd' } })) });
  if (u.searchParams.get('part') === 'contentDetails') return j({ items: u.searchParams.get('id').split(',').map(id => ({ id, contentDetails: { duration: id === 'larga1' ? 'PT2H3M' : 'PT4M1S' } })) });
  if (u.pathname === '/yt/search' && /Larga|Floja|Seguida/.test(u.searchParams.get('q'))) { const t = u.searchParams.get('q').match(/Larga|Floja|Seguida/)[0]; return j({ items: [{ id: { videoId: t.toLowerCase() + '1' }, snippet: { title: 'Alguien ' + t, channelTitle: 'Alguien' } }] }); }
  if (u.pathname === '/yt/search') return j({ items: [{ id: { videoId: 'nueva1' }, snippet: { title: 'ALGUIEN - Cancion buena (Video)', channelTitle: 'Alguien Oficial' } }] });
  const v = (id, c, ch) => ({ id, snippet: { title: 'T' + id, categoryId: c, channelTitle: ch } });
  j(u.searchParams.get('pageToken') ? { items: [v('c', '10', 'MarcAnthonyVEVO')] } : { items: [v('a', '10', 'Joe Arroyo - Topic'), v('b', '20', 'Juegos')], nextPageToken: 'p2' });
}).listen(8301);
const s = spawn(process.env.DENO || 'deno', ['run', '-A', '--node-modules-dir=none', 'servidor/index.ts'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, DJ_PUERTO: '8302', SUPABASE_DB_URL: 'postgres://postgres:postgres@127.0.0.1:5499/postgres?sslmode=disable', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'sec', DJ_RAIZ: 'http://localhost:8302/dj', DJ_G_TOKEN: 'http://localhost:8301/token', DJ_YT: 'http://localhost:8301/yt', DJ_IA: 'http://localhost:8301/ia', GEMINI_API_KEY: 'k', DJ_PAGINA: 'http://localhost:9/dj/' } });
let salida = ''; s.stderr.on('data', d => salida += d); s.stdout.on('data', d => salida += d);
const U = 'http://localhost:8302/dj/', f = (x, o) => fetch(U + x, { redirect: 'manual', ...o });
try {
  for (let i = 0; ; i++) { try { await f('nada'); break; } catch (e) { if (i > 80) throw e; await new Promise(r => setTimeout(r, 300)); } }
  assert.deepEqual(await (await f('estado')).json(), { claves: true, ia: true, conectado: false });
  const entrar = async () => { const r = await f('entrar'); assert.equal(r.status, 302); return [new URL(r.headers.get('location')).searchParams.get('state'), r.headers.get('set-cookie').split(';')[0]]; };
  let [e, c] = await entrar();
  assert.equal((await f(`volver?code=x&state=${e}`)).status, 400, 'sin la galleta del navegador no entra');
  assert.equal((await f('volver?code=x&state=otro', { headers: { cookie: c } })).status, 400, 'el estado debe ser el mismo'); assert.equal((await f('volver?code=x&state=', { headers: { cookie: '__Host-dj=' } })).status, 400);
  [e, c] = await entrar(); assert.equal((await f(`volver?code=malo&state=${e}`, { headers: { cookie: c } })).status, 401);
  alcance = 'openid'; [e, c] = await entrar(); assert.equal((await f(`volver?code=x&state=${e}`, { headers: { cookie: c } })).status, 400); alcance = 'https://www.googleapis.com/auth/youtube';
  [e, c] = await entrar(); let r = await f(`volver?code=x&state=${e}`, { headers: { cookie: c } }); assert.equal(r.status, 302, await r.text());
  const llave = r.headers.get('location').split('#sesion=')[1]; assert.ok(llave.length > 40);
  assert.equal((await f('gustos', { method: 'POST' })).status, 401);
  assert.deepEqual(await (await f('gustos', { method: 'POST', headers: { authorization: 'Bearer ' + llave } })).json(), { canciones: 2, vistos: 3 });
  const listas = () => f('listas', { method: 'POST', headers: { authorization: 'Bearer ' + llave } });
  assert.equal((await listas()).status, 502, 'YouTube se corta a mitad'); assert.deepEqual(await (await listas()).json(), { creada: 1, canciones: 2 });
  assert.deepEqual(agregadas, ['a', 'corte', 'd'], 'sigue donde quedó, en orden y sin repetir'); assert.equal(creadas, 1); assert.deepEqual(await (await listas()).json(), { pendientes: 0 });
  assert.equal((await f('pedir', { method: 'POST', body: '{"pedido":"rumba"}' })).status, 401, 'solo el dueño pide');
  const yo = (x, o) => f(x, { headers: { authorization: 'Bearer ' + llave }, ...(o && { method: 'POST', body: JSON.stringify(o) }) }).then(r => r.json());
  const lista = async () => { for (;;) { const l = (await yo('datos')).listas[0]; if (l.estado !== 'armando') return l; await new Promise(r => setTimeout(r, 200)); } };
  agregadas = []; assert.deepEqual(await yo('pedir', { pedido: 'rumba' }), { id: 2 }); let l = await lista(); assert.equal(l.estado, 'lista', l.error); assert.equal(l.nombre, 'Rumba');
  assert.deepEqual(agregadas, ['c', 'nueva1'], 'sin repetidas, sin números falsos, sin inventadas, sin mezclas de horas y sin las que no van con el pedido'); assert.notEqual(preguntas[0].model, preguntas[1].model);
  for (const x of ['datos', 'pedir', 'reintentar', 'voto', 'regla', 'olvidar', 'salir', 'listas', 'gustos', 'enlace', 'va', 'decidir', 'fiesta', 'unirme', 'sugerir', 'reunion', 'suena', 'mover', 'terminar', 'borrar', 'seguir', 'buscar', 'agregar', 'cambiar']) assert.equal((await f(x, x === 'datos' ? {} : { method: 'POST', body: '{"nombre":"x"}' })).status, 401, x);
  await yo('voto', { lista: 2, video: 'c', voto: -1 }); assert.deepEqual(borradas, ['item-c']); assert.deepEqual((await lista()).canciones.map(c => c.v), ['nueva1']);
  await yo('voto', { lista: 2, video: 'nueva1', voto: 1 }); assert.equal((await lista()).canciones[0].voto, 1);
  const regla = await yo('regla', { texto: 'Más bolero' }); await yo('pedir', { pedido: 'otra' }); l = await lista(); const p3 = preguntas.at(-1).input;
  assert.ok(p3.includes('Más bolero') && p3.includes('Le gustó que pusieras, busca ese estilo: Canción Buena') && !/\d+\. Tc/.test(p3), 'aprende de los votos');
  await yo('olvidar', { id: regla.id }); assert.equal((await yo('datos')).reglas.length, 1);
  assert.ok(preguntas[1].input.includes('Nada de Morat') && preguntas[1].input.includes('Pedido: rumba') && !JSON.stringify(preguntas).includes('UC1'));
  // Invitados
  const g = (x, o, ll) => f(x, { method: 'POST', body: JSON.stringify(o), headers: ll ? { authorization: 'Invitado ' + ll } : {} }), gj = async (...a) => (await g(...a)).json();
  const { codigo } = await yo('enlace', { lista: 1 }); assert.equal(codigo.length, 32); assert.equal((await yo('enlace', { lista: 1 })).codigo, codigo);
  const ana = (await gj('unirme', { codigo, nombre: ' Ana  <b> ' })).llave, beto = (await gj('unirme', { codigo, nombre: 'Beto' })).llave;
  let v = await gj('fiesta', { codigo }); assert.deepEqual([v.siguen.length, v.sonaron.length, v.mias], [3, 0, undefined]); assert.ok(!/PL1|pedido|regla/i.test(JSON.stringify(v)), 'no ve la lista de YouTube ni el pedido');
  await yo('va', { lista: 1, posicion: 3 }); v = await gj('fiesta', {}, ana); assert.deepEqual([v.yo, v.sonaron.map(c => c.v), v.suena.v, v.siguen.map(c => c.v), v.quedan], ['Ana <b>', ['a'], 'corte', ['d'], 5]);
  const sug = async (t, ll) => { const r = await g('sugerir', { texto: t }, ll); if (r.status !== 200) return r.status; for (;;) { const x = (await gj('fiesta', {}, ll)).mias[0]; if (x.d !== 'pensando') return x; await new Promise(r => setTimeout(r, 100)); } };
  agregadas = []; borradas = [];
  let x = await sug('buena', ana); assert.equal(x.d, 'si', x.razon); assert.deepEqual(agregadas, ['nueva1']);
  x = await sug('buena', beto); assert.ok(x.d === 'no' && /ya está/.test(x.razon)); x = await sug('larga', beto); assert.equal(x.d, 'no', 'nada de videos de horas');
  await yo('voto', { lista: 1, video: 'a', voto: -1 }); await yo('voto', { lista: 1, video: 'a', voto: 0 }); // queda libre en la música, pero vetada en esta lista
  x = await sug('floja', ana); assert.ok(['otra', 'no'].includes(x.d));
  assert.deepEqual((await gj('fiesta', {}, beto)).mias.map(s => s.texto), ['larga', 'buena'], 'cada uno ve solo lo suyo');
  let sg = (await yo('datos')).listas.find(l => l.id == 1).sugerencias; assert.equal(sg.length, 4); assert.equal(sg.at(-1).quien, 'Ana <b>');
  await yo('decidir', { id: sg.at(-1).id, poner: false }); assert.ok(borradas.includes('item-nueva1')); await yo('decidir', { id: sg.at(-1).id, poner: true });
  assert.ok((await yo('datos')).listas.find(l => l.id == 1).canciones.some(c => c.v === 'nueva1' && c.por === 'Ana <b>'));
  await yo('decidir', { id: sg[0].id, poner: true }); assert.ok(agregadas.includes('floja1'), 'el dueño puede poner la que el DJ no quiso');
  await sug('mala', ana); assert.ok(preguntas.at(-1).input.includes('El dueño te corrigió: sí puso Floja') && !JSON.stringify(preguntas).includes('Ana'), 'aprende y no manda nombres'); await sug('mala', ana); await sug('mala', ana); assert.equal(await sug('mala', ana), 429, 'cinco al día');
  for (const q of ['datos', 'pedir', 'voto', 'regla', 'decidir', 'enlace', 'salir', 'reunion', 'suena', 'mover', 'terminar', 'borrar', 'seguir', 'buscar', 'agregar', 'cambiar']) for (const h of ['Invitado ', 'Bearer ']) assert.equal((await f(q, { method: q === 'datos' ? 'GET' : 'POST', headers: { authorization: h + beto }, ...(q !== 'datos' && { body: '{}' }) })).status, 401, 'un invitado no puede ' + q);
  // Reunión, con una lista de cinco canciones: la 'd' no se deja oír fuera de YouTube
  const dana = (await gj('unirme', { codigo: (await yo('enlace', { lista: -5 })).codigo, nombre: 'Dana' })).llave;
  const cola = async () => (await yo('datos')).listas.find(l => l.id === -5).canciones.map(c => c.v).join();
  const { id: reu } = await yo('reunion', { lista: -5, aparato: 'pc' }); assert.equal(typeof reu, 'number');
  let D = await yo('datos'); assert.deepEqual([D.reuniones[0].viva, D.reuniones[0].lista, D.listas.find(l => l.id === -5).canciones.filter(c => !c.ok).map(c => c.v)], [true, -5, ['d']]);
  const suena = (video, o) => yo('suena', { reunion: reu, video, aparato: 'pc', ...o });
  await suena('m'); await suena('m'); v = await gj('fiesta', {}, dana); assert.deepEqual([v.vivo, v.suena.v, v.sonaron, v.siguen.map(c => c.v)], [true, 'm', [], ['n', 'o', 'p']], 'el invitado no ve la que se va a saltar');
  x = await sug('buena', dana); assert.equal(x.d, 'si', x.razon); assert.equal(await cola(), 'm,n,d,nueva1,o,p', 'la aprobada entra después de la que sigue');
  x = await sug('floja', dana); if (x.d === 'otra') assert.ok(/^m,n,d,nueva1,\w+,o,p$/.test(await cola()), 'y las siguientes, detrás: ' + await cola());
  await yo('mover', { lista: -5, video: 'p' }); assert.ok((await cola()).startsWith('m,p,n,d,nueva1')); assert.ok((await yo('mover', { lista: -5, video: 'm' })).error);
  await suena('n', { falla: true }); await suena('nueva1'); D = await yo('datos'); assert.deepEqual(D.reuniones[0].canciones.map(c => [c.v, c.por]), [['m', ''], ['nueva1', 'Dana']]);
  v = await gj('fiesta', {}, dana); assert.deepEqual([v.sonaron.map(c => c.v), v.suena.v], [['m'], 'nueva1'], 'solo lo que de verdad sonó');
  await yo('mover', { lista: -5, video: 'm' }); assert.ok(/nueva1,m,/.test(await cola()), 'repite una que ya sonó: ' + await cola()); assert.ok((await yo('mover', { lista: -5, video: 'nueva1' })).error, 'la que suena no se mueve');
  assert.deepEqual((await yo('buscar', { texto: 'ta' }))[0], { v: 'a', t: 'Ta', a: 'Joe Arroyo' }, 'primero en su música'); assert.ok(!(await yo('buscar', { texto: 'Larga' })).some(c => c.v === 'larga1'), 'sin mezclas de horas');
  const antesDe = await cola(); assert.deepEqual(await yo('agregar', { lista: -5, video: 'puesta1' }), { que: 'agregada' }); assert.deepEqual(await yo('agregar', { lista: -5, video: 'puesta2' }), { que: 'agregada' });
  assert.ok(/puesta1,puesta2/.test(await cola()) && antesDe !== await cola(), 'las del dueño entran en el orden en que las pone: ' + await cola()); assert.ok((await yo('datos')).listas.find(l => l.id === -5).canciones.find(c => c.v === 'puesta1').mia);
  assert.deepEqual(await yo('agregar', { lista: -5, video: 'puesta2' }), { que: 'movida' }); assert.ok(/nueva1,puesta2,/.test(await cola())); assert.ok((await yo('agregar', { lista: -5, video: 'nada' })).error);
  const [s1, s2] = await Promise.all([yo('seguir', { reunion: reu }), yo('seguir', { reunion: reu })]); assert.deepEqual([s1.agregadas + s2.agregadas, (await cola()).endsWith(',seguida1')], [1, true], 'alarga una sola vez y no repite');
  const p5 = preguntas.at(-1).input; assert.ok(/Las saltaron rápido:\n- S1/.test(p5) && /Las pidieron en la reunión y entraron:[^]*Puesta \| Alguien/.test(p5) && !p5.includes('Dana'), p5);
  // un cambio en plena reunión: deja lo que ya sonó, quita las demás menos dos y pone una nueva
  CAMBIO = (t) => [...t.split('Lista actual:\n')[1].split('\n\n')[0].split('\n').slice(-6).reverse().map(x => ({ n: parseInt(x), titulo: x.replace(/^\d+\. | \|.*$/g, ''), artista: 'x', encaja: true })), { n: 0, titulo: 'Floja', artista: 'Alguien', encaja: true }];
  const mia = async () => (await yo('datos')).listas.find(l => l.id === -5);
  const a1 = await mia(), v1 = a1.canciones.map(c => c.v), iva = a1.canciones.findIndex(c => c.p === a1.va), voto1 = preguntas.at(-1).input.match(/Quitó estas.*/)?.[0]; enYT = [...v1].sort();
  const ch = await yo('cambiar', { lista: -5, texto: 'menos ruido' }); assert.ok(!ch.error, JSON.stringify(ch)); const a2 = await mia(), v2 = a2.canciones.map(c => c.v), sonaron = v1.slice(0, iva + 1);
  assert.deepEqual(v2, [...sonaron, ...v1.slice(-6).reverse().filter(v => !sonaron.includes(v)), 'floja1'], 'lo que ya sonó no se toca; lo demás queda como dijo la IA'); assert.deepEqual(enYT, v2, 'en YouTube queda igual');
  assert.equal(a2.canciones.find(c => c.p === a2.va).v, v1[iva], 'sigue sonando la misma'); assert.equal(preguntas.at(-1).input.match(/Quitó estas.*/)?.[0], voto1); enYT = null;
  assert.ok(/Cambio: menos ruido$/.test(a2.pedido)); assert.ok((await yo('cambiar', { lista: -5, texto: '' })).error); assert.ok((await yo('cambiar', { lista: 999, texto: 'x' })).error);
  assert.ok((await yo('borrar', { lista: -5 })).error, 'no borra la que está sonando'); await yo('borrar', { reunion: 'todas' }); assert.equal((await yo('datos')).reuniones.length, 1, 'ni el historial de la reunión en curso');
  await yo('terminar', { reunion: reu }); assert.ok((await suena('o')).error); D = await yo('datos'); assert.deepEqual([D.reuniones[0].viva, D.reuniones[0].canciones.length], [false, 2]); assert.equal((await gj('fiesta', {}, dana)).vivo, false);
  borradas = []; assert.deepEqual(await yo('borrar', { lista: -5 }), { bien: true }, 'aunque ya no esté en YouTube'); assert.deepEqual(borradas, ['PL1']); assert.equal((await g('fiesta', {}, dana)).status, 401, 'el enlace muere con la lista');
  D = await yo('datos'); assert.ok(!D.listas.some(l => l.id === -5)); assert.deepEqual([D.reuniones[0].nombre, D.reuniones[0].canciones.length], ['Fiesta', 2], 'el historial queda');
  for (const [q, o] of [['borrar', { lista: -5 }], ['enlace', { lista: -5 }], ['reunion', { lista: -5, aparato: 'pc' }]]) assert.ok((await yo(q, o)).error, 'una lista borrada no vuelve con ' + q);
  await yo('borrar', { reunion: reu }); assert.equal((await yo('datos')).reuniones.length, 0);
  await yo('enlace', { lista: 1, anular: true }); assert.equal((await g('fiesta', {}, beto)).status, 401); assert.equal((await g('fiesta', { codigo })).status, 401); assert.equal(await sug('buena', beto), 401); assert.equal((await g('unirme', { codigo, nombre: 'Z' })).status, 401);
  assert.notEqual((await yo('enlace', { lista: 1 })).codigo, codigo); assert.equal((await g('fiesta', {}, beto)).status, 401, 'un enlace nuevo no revive a los de antes');
  await yo('salir', {}); assert.equal((await f('datos', { headers: { authorization: 'Bearer ' + llave } })).status, 401, 'al salir la llave deja de servir');
  canal = 'UC2'; [e, c] = await entrar(); assert.equal((await f(`volver?code=x&state=${e}`, { headers: { cookie: c } })).status, 403, 'otra cuenta no puede quedarse con el DJ');
  s.kill(); await pg.stop(); // la base simulada solo atiende una conexión a la vez
  assert.deepEqual((await db.query('select video_id,canal,orden from dj.gustos order by orden')).rows, [{ video_id: 'a', canal: 'Joe Arroyo', orden: 0 }, { video_id: 'c', canal: 'MarcAnthony', orden: 1 }]);
  const av = (await db.query('select tema, count(*)::int as n from realtime.avisos where publico group by tema')).rows; assert.ok(av.length === 2 && av.every(a => /^dj-[\w-]{32}$/.test(a.tema) && a.n > 5), 'avisa los cambios de cada lista');
  await db.exec('set role dj_app'); await assert.rejects(db.query('select * from compras.secreta')); await db.exec('reset role');
  console.log('Todo bien');
} catch (x) { console.error(x, salida); process.exitCode = 1; } finally { s.kill(); process.exit(); }
