// Servidor del DJ: conecta la cuenta de YouTube del dueño, lee sus "me gusta" y crea las listas que arma la IA.
// Rutas: GET /dj/estado, GET /dj/entrar, GET /dj/volver, POST /dj/gustos, POST /dj/listas
//   y para la página: GET /dj/datos, POST /dj/pedir, reintentar, voto, regla, olvidar, salir
import postgres from "npm:postgres@3.4.7";
import { elegir, hayIA } from "./ia.ts";

const env = (n: string) => Deno.env.get(n) ?? "";
const ID = env("GOOGLE_CLIENT_ID"), SECRETO = env("GOOGLE_CLIENT_SECRET");
const PAGINA = env("DJ_PAGINA") || "https://infinixcox.github.io/dj-musica/"; // si haces tu copia, pon la tuya en el secreto DJ_PAGINA
const RAIZ = env("DJ_RAIZ") || `${env("SUPABASE_URL")}/functions/v1/dj`;
const G_ENTRAR = env("DJ_G_ENTRAR") || "https://accounts.google.com/o/oauth2/v2/auth"; // las pruebas usan un Google simulado
const G_TOKEN = env("DJ_G_TOKEN") || "https://oauth2.googleapis.com/token";
const YT = env("DJ_YT") || "https://www.googleapis.com/youtube/v3";

const db = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 1 });
// Todo pasa por aquí: con este rol el servidor no puede ver nada fuera del esquema "dj".
// deno-lint-ignore no-explicit-any
const enDj = (f: (q: any) => Promise<any>): Promise<any> => db.begin(async (q) => { await q`set local role dj_app`; return await f(q); });

class Fallo extends Error { constructor(public codigo: number, texto: string) { super(texto); } }
const azar = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" }[c]!));
const hash = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function pedirToken(datos: Record<string, string>) {
  const r = await fetch(G_TOKEN, { method: "POST", body: new URLSearchParams({ client_id: ID, client_secret: SECRETO, ...datos }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("Google rechazó el permiso:", j.error);
    throw new Fallo(401, j.error === "invalid_grant" ? "El permiso de YouTube venció. Vuelve a entrar." : "Google no aceptó la conexión. Revisa las claves del servidor.");
  }
  return j;
}
// deno-lint-ignore no-explicit-any
async function yt(ruta: string, acceso: string, cuerpo?: unknown, intento = 1, metodo = cuerpo ? "POST" : "GET"): Promise<any> {
  const r = await fetch(`${YT}/${ruta}`, { method: metodo, headers: { authorization: `Bearer ${acceso}`, "content-type": "application/json" }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const j = await r.json().catch(() => ({}));
  if (cuerpo && r.status === 404 && j.error?.errors?.[0]?.reason === "videoNotFound") return null;
  if (!r.ok) {
    const razon = j.error?.errors?.[0]?.reason;
    if (intento < 4 && (razon === "SERVICE_UNAVAILABLE" || r.status >= 500)) { // YouTube a veces se atora al agregar varias seguidas
      await new Promise((ok) => setTimeout(ok, intento * 1000));
      return yt(ruta, acceso, cuerpo, intento + 1, metodo);
    }
    console.error("YouTube respondió", r.status, razon);
    throw new Fallo(502, razon === "quotaExceeded" ? "Se acabó el cupo de YouTube por hoy." : "YouTube no respondió bien. Intenta en un momento.");
  }
  return j;
}

async function leerGustos(acceso: string) {
  const musica: { video_id: string; titulo: string; canal: string; orden: number }[] = [];
  let pagina = "", vistos = 0;
  do {
    const j = await yt(`videos?part=snippet&myRating=like&maxResults=50${pagina && `&pageToken=${pagina}`}`, acceso);
    for (const v of j.items ?? []) {
      vistos++;
      if (v.snippet.categoryId === "10") musica.push({ video_id: v.id, titulo: v.snippet.title, canal: v.snippet.channelTitle.replace(/( - Topic|VEVO)$/, ""), orden: musica.length });
    }
    pagina = j.nextPageToken ?? "";
  } while (pagina && vistos < 1000);
  await enDj(async (q) => { await q`delete from dj.gustos`; if (musica.length) await q`insert into dj.gustos ${q(musica)}`; });
  return { canciones: musica.length, vistos };
}

async function accesoDelDueno() {
  const [d] = await enDj((q) => q`select permiso from dj.dueno`);
  if (!d) throw new Fallo(409, "Primero conecta tu cuenta de YouTube.");
  return (await pedirToken({ grant_type: "refresh_token", refresh_token: d.permiso })).access_token as string;
}

const plano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[([].*$/, "").replace(/[^a-z0-9]+/g, " ").trim();

// Busca una canción nueva que propuso la IA. Si lo que aparece no se parece, se descarta.
async function buscar(titulo: string, artista: string, acceso: string) {
  const j = await yt(`search?part=snippet&type=video&videoCategoryId=10&maxResults=5&q=${encodeURIComponent(`${artista} ${titulo}`)}`, acceso);
  const t = plano(titulo), a = plano(artista).split(" ").filter((x) => x.length > 2);
  // deno-lint-ignore no-explicit-any
  return j.items?.find((v: any) => { const d = plano(v.snippet.title.replace(/[([]/g, " ")) + " " + plano(v.snippet.channelTitle); return t && d.includes(t) && a.some((x) => d.includes(x)); })?.id.videoId as string | undefined;
}

// La IA lee el pedido, las reglas y la música del dueño, y deja escrita la lista en la base.
// deno-lint-ignore no-explicit-any
async function armarConIA(l: any, acceso: string) {
  if (!hayIA) throw new Fallo(503, "Falta la clave de la IA en el servidor.");
  const [{ viejos }] = await enDj((q) => q`select coalesce(min(revisado_en) < now() - interval '7 days', true) as viejos from dj.gustos`);
  if (viejos) await leerGustos(acceso); // así siempre están al día y nunca pasan de 30 días guardados
  const [reglas, votos, todas] = await enDj(async (q) => [await q`select texto from dj.reglas order by id`,
    await q`select video_id, titulo, canal, voto from dj.votos order by votado_en desc limit 200`,
    await q`select video_id, titulo, canal from (select video_id, titulo, canal, 0 as grupo, orden from dj.gustos
      union all select video_id, titulo, canal, 1, posicion from dj.lista_canciones where estado = 'agregada' and not nueva) m order by grupo, orden`]);
  // deno-lint-ignore no-explicit-any
  const vetadas = votos.filter((v: any) => v.voto < 0), aprendido = [...reglas.map((x: any) => x.texto),
    ...[1, -1].map((n) => [n, votos.filter((v: any) => v.voto === n).slice(0, 40).map((v: any) => `${v.titulo} (${v.canal})`).join("; ")]).filter(([, t]) => t)
      .map(([n, t]) => n === 1 ? `Le gustó que pusieras, busca ese estilo: ${t}` : `Quitó estas, no las pongas: ${t}`)];
  // deno-lint-ignore no-explicit-any
  const vistas = new Set<string>(vetadas.flatMap((v: any) => [v.video_id, plano(v.titulo) + "|" + plano(v.canal)])), musica: { video_id: string; titulo: string; canal: string }[] = [];
  for (const m of todas) { const k = plano(m.titulo) + "|" + plano(m.canal); if (!vistas.has(k) && !vistas.has(m.video_id)) { vistas.add(k).add(m.video_id); musica.push(m); } }
  const e = await elegir(l.pedido, aprendido, musica).catch(() => { throw new Fallo(502, "La IA no respondió bien. Intenta en un momento."); });
  const filas: { lista_id: number; posicion: number; video_id: string; titulo: string; canal: string; nueva: boolean }[] = [], ya = new Set<string>();
  let nuevas = 0;
  for (const c of e.canciones.slice(0, 40)) {
    const m = c.n > 0 ? musica[c.n - 1] : undefined;
    if (c.n > 0 ? !m : ++nuevas > 5) continue;
    const video = m?.video_id ?? await buscar(c.titulo, c.artista, acceso);
    if (!video || ya.has(video) || (!m && vistas.has(video) && !musica.some((x) => x.video_id === video))) continue;
    ya.add(video);
    filas.push({ lista_id: l.id, posicion: filas.length + 1, video_id: video, titulo: m?.titulo ?? c.titulo, canal: m?.canal ?? c.artista, nueva: !m });
  }
  if (!filas.length) throw new Fallo(502, "La IA no encontró canciones para ese pedido. Pídelo con otras palabras.");
  l.nombre = e.nombre.slice(0, 60); l.descripcion = e.comentario.slice(0, 300);
  await enDj(async (q) => {
    await q`insert into dj.lista_canciones ${q(filas)}`;
    await q`update dj.listas set nombre = ${l.nombre}, descripcion = ${l.descripcion}, comentario = ${l.descripcion} where id = ${l.id}`;
  });
}

// Aparta una lista pendiente (la que se pida o la más vieja) para que nadie más la trabaje a la vez.
const tomar = async (id: number | null = null) => (await enDj((q) => q`update dj.listas set tomada_en = now(), intentos = intentos + 1, error = '' where id = (
    select id from dj.listas where terminada_en is null and (id = ${id} or (${id}::bigint is null and intentos < 8)) and (tomada_en is null or tomada_en < now() - interval '4 minutes')
    order by id limit 1 for update skip locked) returning *`))[0];

// Arma la lista con la IA si hace falta y la crea en YouTube. Si se corta, la siguiente vez sigue donde quedó.
// deno-lint-ignore no-explicit-any
async function crearLista(l: any) {
  try {
    const acceso = await accesoDelDueno();
    if (!l.nombre) await armarConIA(l, acceso);
    let lista = l.playlist_id;
    if (!lista) {
      lista = (await yt("playlists?part=snippet,status", acceso, { snippet: { title: l.nombre, description: l.descripcion }, status: { privacyStatus: "private" } })).id;
      await enDj((q) => q`update dj.listas set playlist_id = ${lista} where id = ${l.id}`);
    }
    const faltan = await enDj((q) => q`select posicion, video_id from dj.lista_canciones where lista_id = ${l.id} and estado = 'pendiente' order by posicion`);
    for (const c of faltan) {
      const ok = await yt("playlistItems?part=snippet", acceso, { snippet: { playlistId: lista, resourceId: { kind: "youtube#video", videoId: c.video_id } } });
      await enDj((q) => q`update dj.lista_canciones set estado = ${ok ? "agregada" : "no_disponible"} where lista_id = ${l.id} and posicion = ${c.posicion}`);
    }
    await enDj((q) => q`update dj.listas set terminada_en = now() where id = ${l.id}`);
    return { creada: Number(l.id), canciones: faltan.length };
  } catch (e) {
    const t = e instanceof Fallo ? e.message : "Algo falló en el servidor. Intenta otra vez.";
    await enDj((q) => q`update dj.listas set error = ${t} where id = ${l.id}`);
    throw e;
  } finally { await enDj((q) => q`update dj.listas set tomada_en = null where id = ${l.id}`); }
}

// Sigue trabajando después de contestar, para que la lista se arme aunque se apague la pantalla del celular.
function enSegundoPlano(p: Promise<unknown>) {
  const q = p.catch((e) => { if (!(e instanceof Fallo)) console.error(e); });
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil(q);
}
// deno-lint-ignore no-explicit-any
const cuerpoDe = async (req: Request): Promise<any> => await req.json().catch(() => ({})) ?? {};

async function exigirSesion(req: Request) {
  const llave = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const h = await hash(llave);
  const [s] = await enDj((q) => q`select 1 from dj.sesiones where llave_hash = ${h} and vence_en > now()`);
  if (!llave || !s) throw new Fallo(401, "Tienes que entrar con tu cuenta.");
}

const RUTAS: Record<string, (req: Request, url: URL) => Promise<Response>> = {
  async "GET estado"() {
    const [d] = await enDj((q) => q`select 1 from dj.dueno`);
    return Response.json({ claves: Boolean(ID && SECRETO), ia: hayIA, conectado: Boolean(d) });
  },
  async "GET entrar"() {
    if (!ID || !SECRETO) throw new Fallo(503, "Faltan las claves de Google en el servidor.");
    const estado = azar();
    const p = new URLSearchParams({ client_id: ID, redirect_uri: `${RAIZ}/volver`, response_type: "code", scope: "https://www.googleapis.com/auth/youtube", access_type: "offline", prompt: "consent", state: estado });
    return new Response(null, { status: 302, headers: { location: `${G_ENTRAR}?${p}`, "set-cookie": `__Host-dj=${estado}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax` } });
  },
  async "GET volver"(req, url) {
    const estado = url.searchParams.get("state") ?? "", codigo = url.searchParams.get("code");
    const galleta = req.headers.get("cookie")?.match(/__Host-dj=([^;]+)/)?.[1];
    // Solo sigue si el permiso se pidió desde este mismo navegador en los últimos 10 minutos (lo que dura la galleta).
    if (estado.length < 40 || galleta !== estado) throw new Fallo(400, "Este enlace ya venció. Vuelve a entrar desde el DJ.");
    if (!codigo) throw new Fallo(400, "No diste el permiso, así que no se conectó nada.");
    const t = await pedirToken({ grant_type: "authorization_code", code: codigo, redirect_uri: `${RAIZ}/volver` });
    if (!String(t.scope).split(" ").includes("https://www.googleapis.com/auth/youtube") || !t.refresh_token) throw new Fallo(400, "Faltó marcar el permiso de YouTube. Vuelve a entrar y márcalo.");
    const canal = (await yt("channels?part=snippet&mine=true", t.access_token)).items?.[0];
    if (!canal) throw new Fallo(400, "Esa cuenta no tiene canal de YouTube.");
    const llave = azar(), llaveHash = await hash(llave);
    const entro = await enDj(async (q) => {
      const [d] = await q`insert into dj.dueno (canal_id, canal_nombre, permiso) values (${canal.id}, ${canal.snippet.title}, ${t.refresh_token})
        on conflict (unico) do update set canal_nombre = excluded.canal_nombre, permiso = excluded.permiso, conectado_en = now() where dueno.canal_id = excluded.canal_id returning 1`;
      if (d) { await q`delete from dj.sesiones where vence_en < now()`; await q`insert into dj.sesiones (llave_hash) values (${llaveHash})`; }
      return Boolean(d);
    });
    if (!entro) throw new Fallo(403, "Este DJ ya tiene dueño, y es otra cuenta.");
    const g = await leerGustos(t.access_token);
    if (PAGINA) return new Response(null, { status: 302, headers: { location: `${PAGINA}#sesion=${llave}`, "cache-control": "no-store", "referrer-policy": "no-referrer", "set-cookie": "__Host-dj=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax" } });
    return texto(`Listo, tu cuenta quedó conectada. Encontré ${g.canciones} canciones con "me gusta". Ya puedes cerrar esta pestaña.`);
  },
  async "POST gustos"(req) {
    await exigirSesion(req);
    return Response.json(await leerGustos(await accesoDelDueno()));
  },
  async "GET datos"(req) {
    await exigirSesion(req);
    return Response.json(await enDj(async (q) => ({
      listas: await q`select l.id, l.nombre, l.comentario, l.pedido, l.playlist_id, l.creada_en, l.error,
          case when terminada_en is not null then 'lista' when tomada_en > now() - interval '4 minutes' then 'armando' else 'fallo' end as estado,
          coalesce((select json_agg(json_build_object('v', c.video_id, 't', c.titulo, 'a', c.canal, 'nueva', c.nueva, 'e', c.estado, 'voto', coalesce(v.voto, 0)) order by c.posicion)
            from dj.lista_canciones c left join dj.votos v using (video_id) where c.lista_id = l.id and c.estado in ('pendiente', 'agregada')), '[]') as canciones
        from dj.listas l order by l.id desc limit 30`,
      reglas: await q`select id, texto from dj.reglas order by id`,
      artistas: await q`select canal as a, count(*)::int as n from dj.gustos group by canal having count(*) > 2 order by n desc, a limit 24`,
    })));
  },
  async "POST pedir"(req) {
    await exigirSesion(req);
    const pedido = String((await cuerpoDe(req)).pedido ?? "").trim().slice(0, 500);
    if (!pedido) throw new Fallo(400, "Escribe qué quieres escuchar.");
    const [{ id }] = await enDj((q) => q`insert into dj.listas (pedido) values (${pedido}) returning id`);
    const l = await tomar(id);
    if (l) enSegundoPlano(crearLista(l));
    return Response.json({ id: Number(id) });
  },
  async "POST reintentar"(req) {
    await exigirSesion(req);
    const l = await tomar(Number((await cuerpoDe(req)).id) || 0);
    if (l) enSegundoPlano(crearLista(l));
    return Response.json({ sigue: Boolean(l) });
  },
  // voto 1: más como esta. voto -1: no la vuelvas a poner, y sale de la lista. voto 0: olvida lo que dije.
  async "POST voto"(req) {
    await exigirSesion(req);
    const { lista, video, voto } = await cuerpoDe(req);
    const [c] = await enDj((q) => q`select c.*, l.playlist_id from dj.lista_canciones c join dj.listas l on l.id = c.lista_id where lista_id = ${Number(lista) || 0} and video_id = ${String(video)}`);
    if (!c || ![1, 0, -1].includes(voto)) throw new Fallo(400, "Esa canción no está en la lista.");
    if (voto === -1 && c.estado === "agregada") {
      const acceso = await accesoDelDueno();
      const j = await yt(`playlistItems?part=id&playlistId=${c.playlist_id}&videoId=${c.video_id}`, acceso);
      for (const i of j.items ?? []) await yt(`playlistItems?id=${encodeURIComponent(i.id)}`, acceso, undefined, 1, "DELETE");
    }
    await enDj(async (q) => {
      if (voto) await q`insert into dj.votos (video_id, titulo, canal, voto) values (${c.video_id}, ${c.titulo}, ${c.canal}, ${voto}) on conflict (video_id) do update set voto = excluded.voto, votado_en = now()`;
      else await q`delete from dj.votos where video_id = ${c.video_id}`;
      if (voto === -1) await q`update dj.lista_canciones set estado = 'quitada' where lista_id = ${c.lista_id} and video_id = ${c.video_id}`;
    });
    return Response.json({ bien: true });
  },
  async "POST regla"(req) {
    await exigirSesion(req);
    const t = String((await cuerpoDe(req)).texto ?? "").trim().slice(0, 200);
    if (!t) throw new Fallo(400, "Escribe qué debo recordar.");
    const [r] = await enDj((q) => q`insert into dj.reglas (texto) select ${t} where (select count(*) from dj.reglas) < 60 returning id, texto`);
    if (!r) throw new Fallo(400, "Ya tengo 60 cosas anotadas. Borra alguna primero.");
    return Response.json(r);
  },
  async "POST olvidar"(req) {
    await exigirSesion(req);
    await enDj(async (q) => q`delete from dj.reglas where id = ${Number((await cuerpoDe(req)).id) || 0}`);
    return Response.json({ bien: true });
  },
  // Cierra la sesión en el servidor: la de este aparato o la de todos.
  async "POST salir"(req) {
    await exigirSesion(req);
    const h = await hash(req.headers.get("authorization")!.replace(/^Bearer /, "")), todas = (await cuerpoDe(req)).todas === true;
    await enDj((q) => q`delete from dj.sesiones where ${todas} or llave_hash = ${h}`);
    return Response.json({ bien: true });
  },
  // Termina la lista pendiente más vieja.
  async "POST listas"(req) {
    await exigirSesion(req);
    const l = await tomar();
    return Response.json(l ? await crearLista(l) : { pendientes: 0 });
  },
};
const texto = (t: string, status = 200) => new Response(t, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } });

async function atender(req: Request) {
  const url = new URL(req.url), origen = PAGINA ? new URL(PAGINA).origin : "";
  const cors: Record<string, string> = origen ? { "access-control-allow-origin": origen, "access-control-allow-headers": "authorization, content-type", vary: "Origin" } : {};
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const nombre = url.pathname.split("/").filter(Boolean).pop() ?? "", ruta = RUTAS[`${req.method} ${nombre}`];
  let r: Response;
  try { r = ruta ? await ruta(req, url) : texto("No existe.", 404); }
  catch (e) {
    const f = e instanceof Fallo ? e : new Fallo(500, "Algo falló en el servidor. Intenta otra vez.");
    if (f !== e) console.error(e);
    r = /^(entrar|volver)$/.test(nombre) ? texto(f.message, f.codigo) : Response.json({ error: f.message }, { status: f.codigo });
  }
  for (const [k, v] of Object.entries(cors)) r.headers.set(k, v);
  return r;
}
if (env("DJ_PUERTO")) Deno.serve({ port: Number(env("DJ_PUERTO")) }, atender); // solo en las pruebas
else Deno.serve(atender);
