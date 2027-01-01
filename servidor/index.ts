// Servidor del DJ: conecta la cuenta de YouTube del dueño, lee sus "me gusta" y crea las listas que arma la IA.
// Rutas: GET /dj/estado, GET /dj/entrar, GET /dj/volver, POST /dj/gustos, POST /dj/listas
//   y para la página: GET /dj/datos, POST /dj/pedir, reintentar, voto, regla, olvidar, salir, enlace, va, decidir
//   y para el modo reunión: POST /dj/reunion, suena, mover, terminar, seguir
//   y para que el dueño ponga canciones: POST /dj/buscar, agregar, y para pedirle un cambio a una lista: cambiar
//   y para borrar listas o historial: POST /dj/borrar
//   y para los invitados, que solo tienen el enlace de una lista: POST /dj/fiesta, unirme, sugerir
import postgres from "npm:postgres@3.4.7";
import { cambiar, type Eleccion, elegir, hayIA, juzgar } from "./ia.ts";

const env = (n: string) => Deno.env.get(n) ?? "";
const ID = env("GOOGLE_CLIENT_ID"), SECRETO = env("GOOGLE_CLIENT_SECRET");
const PAGINA = env("DJ_PAGINA") || "https://infinixcox.github.io/dj-musica/"; // si haces tu copia, pon la tuya en el secreto DJ_PAGINA
const RAIZ = env("DJ_RAIZ") || `${env("SUPABASE_URL")}/functions/v1/dj`;
const G_ENTRAR = env("DJ_G_ENTRAR") || "https://accounts.google.com/o/oauth2/v2/auth"; // las pruebas usan un Google simulado
const G_TOKEN = env("DJ_G_TOKEN") || "https://oauth2.googleapis.com/token";
const YT = env("DJ_YT") || "https://www.googleapis.com/youtube/v3";

const db = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 1, types: { entero: { to: 20, from: [20], parse: Number, serialize: String } } }); // los ids llegan como números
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
  if (metodo === "DELETE" && r.status === 404) return null; // ya no estaba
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
      if (v.snippet.categoryId === "10") musica.push({ video_id: v.id, titulo: v.snippet.title, canal: elCanal(v.snippet.channelTitle), orden: musica.length });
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

type Cancion = { video_id: string; titulo: string; canal: string };
const plano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[([].*$/, "").replace(/[^a-z0-9]+/g, " ").trim();

// Lo que aparece en YouTube al buscar. Los títulos llegan con códigos como &#39; en vez de los signos.
const sinCodigos = (t: string) => t.replace(/&(amp|quot|lt|gt|#39);/g, (_, c) => ({ amp: "&", quot: '"', lt: "<", gt: ">", "#39": "'" }[c as string]!));
const elCanal = (t: string) => t.replace(/( - Topic|VEVO)$/, "");
async function enYouTube(q: string, acceso: string): Promise<Cancion[]> {
  const j = await yt(`search?part=snippet&type=video&videoCategoryId=10&videoEmbeddable=true&videoSyndicated=true&maxResults=5&q=${encodeURIComponent(q)}`, acceso);
  // deno-lint-ignore no-explicit-any
  return (j.items ?? []).map((v: any) => ({ video_id: v.id.videoId, titulo: sinCodigos(v.snippet.title), canal: elCanal(sinCodigos(v.snippet.channelTitle)) }));
}

// Busca una canción nueva que propuso la IA. Si lo que aparece no se parece, se descarta.
// Con "flexible" basta el título, porque la IA a veces confunde quién la grabó; entonces el artista es el canal.
async function buscar(titulo: string, artista: string, acceso: string, flexible = false): Promise<Cancion | undefined> {
  const t = plano(titulo), a = plano(artista).split(" ").filter((x) => x.length > 2);
  const con = (v: Cancion) => plano(v.titulo.replace(/[([]/g, " ")) + " " + plano(v.canal), iguales = t ? (await enYouTube(`${artista} ${titulo}`, acceso)).filter((v) => con(v).includes(t)) : [];
  const suya = iguales.find((v) => a.some((x) => con(v).includes(x)));
  if (suya) return { video_id: suya.video_id, titulo, canal: artista };
  const otra = flexible && t.includes(" ") ? iguales[0] : undefined; // con una sola palabra podría ser cualquier cosa
  return otra && { ...otra, titulo };
}

// Lo que el DJ sabe del dueño: reglas, pulgares y su música sin repetidas ni vetadas.
async function suMusica(acceso: string) {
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
  return { aprendido, musica, vistas };
}

const quitarDeYT = async (playlist: string, video: string, acceso: string) => {
  const j = await yt(`playlistItems?part=id&playlistId=${playlist}&videoId=${video}`, acceso);
  for (const i of j.items ?? []) await yt(`playlistItems?id=${encodeURIComponent(i.id)}`, acceso, undefined, 1, "DELETE");
};
const ponerEnYT = (playlist: string, video: string, acceso: string) =>
  yt("playlistItems?part=snippet", acceso, { snippet: { playlistId: playlist, resourceId: { kind: "youtube#video", videoId: video } } });

const VIVA = "r.terminada_en is null and r.ultima_en > now() - interval '3 hours'";
const enVivo = async (lista: number) => Boolean((await enDj((q) => q`select 1 from dj.reuniones r where r.lista_id = ${lista} and ${q.unsafe(VIVA)}`))[0]);

// Cuáles de estos videos pueden sonar dentro de la página.
async function incrustables(videos: string[], acceso: string) {
  const si = new Set<string>();
  for (let i = 0; i < videos.length; i += 50) {
    const j = await yt(`videos?part=status&maxResults=50&id=${videos.slice(i, i + 50).map(encodeURIComponent).join(",")}`, acceso);
    for (const v of j.items ?? []) if (v.status?.embeddable) si.add(v.id);
  }
  return si;
}

// Corre las canciones desde esa posición para que quepa otra. En dos pasos, porque no puede haber dos en la misma posición.
// deno-lint-ignore no-explicit-any
async function abrirHueco(q: any, lista: number, posicion: number) {
  await q`update dj.lista_canciones set posicion = -(posicion + 1) where lista_id = ${lista} and posicion >= ${posicion}`;
  await q`update dj.lista_canciones set posicion = -posicion where lista_id = ${lista} and posicion < 0`;
}

// Pone una canción de la lista justo después de la que está sonando. No sirve con la que suena ni con una que ya no está.
// deno-lint-ignore no-explicit-any
async function siguiente(q: any, lista: number, video: string): Promise<boolean> {
  const [l] = await q`select va from dj.listas where id = ${lista} for update`;
  const [m] = l ? await q`update dj.lista_canciones set posicion = 0 where lista_id = ${lista} and video_id = ${video} and posicion <> ${l.va} and estado = 'agregada' returning 1` : [];
  if (!m) return false;
  await abrirHueco(q, lista, l.va + 1);
  await q`update dj.lista_canciones set posicion = ${l.va + 1} where lista_id = ${lista} and posicion = 0`;
  await q`select dj.avisar(${lista})`;
  return true;
}

// Agrega a una lista ya creada la canción que sugirió un invitado (o el dueño, sin invitado) y devuelve qué pasó. Va al final; en plena reunión,
// después de la que sigue y de las otras sugerencias que esperan turno.
// deno-lint-ignore no-explicit-any
async function sumar(l: any, c: { video_id: string; titulo: string; canal: string }, invitado: number | null, acceso: string, vivo: boolean, forzar = false) {
  const [ya] = await enDj((q) => q`select estado from dj.lista_canciones where lista_id = ${l.id} and video_id = ${c.video_id}`);
  if (ya?.estado === "agregada") return "repetida";
  if (ya && !forzar) return "quitada";
  if (!await ponerEnYT(l.playlist_id, c.video_id, acceso)) return "no_disponible";
  await enDj(async (q) => {
    await q`select dj.avisar(${l.id})`;
    const [{ va }] = await q`select va from dj.listas where id = ${l.id} for update`;
    await q`delete from dj.lista_canciones where lista_id = ${l.id} and video_id = ${c.video_id}`;
    let turno: number | null = null;
    if (vivo) {
      const faltan = await q`select posicion, invitado_id is not null or del_dueno as pedida from dj.lista_canciones where lista_id = ${l.id} and posicion > ${va} and estado = 'agregada' and incrustable order by posicion`;
      let i = 1;
      while (faltan[i]?.pedida) i++;
      if (faltan[i]) { turno = faltan[i].posicion; await abrirHueco(q, l.id, turno!); }
    }
    await q`insert into dj.lista_canciones (lista_id, posicion, video_id, titulo, canal, estado, nueva, invitado_id, del_dueno)
      select ${l.id}, coalesce(${turno}::int, max(posicion) + 1, 1), ${c.video_id}, ${c.titulo}, ${c.canal}, 'agregada', ${invitado !== null}, ${invitado}::bigint, ${invitado === null} from dj.lista_canciones where lista_id = ${l.id}`;
  });
  return "agregada";
}

function laMisma(titulo: string, artista: string, musica: Cancion[]) {
  const t = plano(titulo), a = plano(artista).split(" ").filter((x) => x.length > 2);
  return t ? musica.find((m) => plano(m.titulo) === t && a.some((x) => plano(m.canal).includes(x))) : undefined;
}

// Encuentra el video de una canción: primero en la música del dueño, que no gasta búsquedas, y luego en YouTube.
async function ubicar(titulo: string, artista: string, musica: { video_id: string; titulo: string; canal: string }[], acceso: string, vivo: boolean) {
  const mia = laMisma(titulo, artista, musica);
  if (mia && (!vivo || (await incrustables([mia.video_id], acceso)).size)) return mia.video_id;
  const video = (await buscar(titulo, artista, acceso))?.video_id;
  if (!video) return;
  return (await mezclas([video], acceso)).has(video) ? undefined : video;
}

// De estos videos (máximo 50), los que duran 12 minutos o más: suelen ser mezclas, no una canción.
async function mezclas(videos: string[], acceso: string) {
  const j = videos.length ? await yt(`videos?part=contentDetails&maxResults=50&id=${videos.map(encodeURIComponent).join(",")}`, acceso) : {};
  // deno-lint-ignore no-explicit-any
  return new Set<string>((j.items ?? []).filter((v: any) => { const [, d, h, m] = (v.contentDetails?.duration ?? "").match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/) ?? []; return d || h || Number(m ?? 0) >= 12; }).map((v: any) => v.id));
}

// El DJ decide si una sugerencia va con la lista.
async function decidirSugerencia(id: number) {
  try {
    const [s] = await enDj((q) => q`select s.*, l.nombre, l.playlist_id from dj.sugerencias s join dj.listas l on l.id = s.lista_id where s.id = ${id}`);
    const l = { id: s.lista_id, playlist_id: s.playlist_id }, acceso = await accesoDelDueno(), { aprendido, musica } = await suMusica(acceso), vivo = await enVivo(l.id);
    const [canciones, cambios] = await enDj(async (q) => [await q`select video_id, titulo, canal from dj.lista_canciones where lista_id = ${l.id} and estado = 'agregada' order by posicion`,
      await q`select titulo, canal, decision from dj.sugerencias where cambiada order by id desc limit 20`]);
    // deno-lint-ignore no-explicit-any
    const antes = cambios.map((c: any) => `El dueño te corrigió: ${c.decision === "si" ? "sí puso" : "sacó"} ${c.titulo} (${c.canal})`);
    // deno-lint-ignore no-explicit-any
    const libres = musica.filter((m) => !canciones.some((c: any) => c.video_id === m.video_id)).slice(0, 250);
    const j = await juzgar(s.texto, { nombre: s.nombre, canciones }, [...aprendido, ...antes], libres);
    const c = { titulo: j.titulo.slice(0, 120), canal: j.artista.slice(0, 120) };
    let decision = j.decision, razon = j.razon.slice(0, 200), video: string | null = null, otra: string | null = null;
    if (decision === "si") {
      video = await ubicar(c.titulo, c.canal, musica, acceso, vivo) ?? null;
      const que = video ? await sumar(l, { video_id: video, ...c }, s.invitado_id, acceso, vivo) : "no_disponible";
      if (que !== "agregada") {
        decision = "no";
        razon = ({ repetida: "Esa ya está en la lista. Buen gusto, pero llegaste tarde.", quitada: "Esa ya la sacaron de esta lista. No insistamos." } as Record<string, string>)[que] ?? "Me gusta la idea, pero no la encontré en YouTube. Prueba escribiendo también el artista.";
      }
    } else if (decision === "otra") {
      const o = libres[j.otra - 1];
      const v = o && vivo ? await ubicar(o.titulo, o.canal, musica, acceso, true) : o?.video_id;
      if (v && await sumar(l, { ...o, video_id: v }, s.invitado_id, acceso, vivo) === "agregada") otra = v; else decision = "no";
    }
    await enDj(async (q) => { await q`update dj.sugerencias set decision = ${decision}, razon = ${razon}, titulo = ${c.titulo}, canal = ${c.canal}, video_id = ${video}, otra_video = ${otra} where id = ${id}`; await q`select dj.avisar(${l.id})`; });
  } catch (e) {
    await enDj(async (q) => { const [s] = await q`update dj.sugerencias set decision = 'fallo', razon = 'Se me cruzaron los cables. Inténtalo otra vez, esta no te la cuento.' where id = ${id} returning lista_id`; if (s) await q`select dj.avisar(${s.lista_id})`; });
    throw e;
  }
}

// Busca en YouTube lo que escogió la IA. "ya" trae los videos y los títulos que no se pueden repetir.
async function hallarTodas(e: Eleccion, musica: Cancion[], vistas: Set<string>, acceso: string, ya = new Set<string>()) {
  const escogidas: (Cancion & { nueva: boolean })[] = [];
  const antes: Cancion[] = await enDj((q) => q`select video_id, titulo, canal from dj.lista_canciones where nueva and estado = 'agregada'`);
  let busquedas = 0, sinCupo: unknown;
  // Una canción nueva se busca primero entre lo que ya se encontró antes: YouTube solo da 100 búsquedas al día.
  const hallar = async (c: { n: number; titulo: string; artista: string }): Promise<(Cancion & { nueva: boolean }) | undefined> => {
    const palabras = plano(c.titulo).split(" ").filter((x) => x.length > 2), m = musica[c.n - 1];
    if (m && (!palabras.length || palabras.some((x) => plano(m.titulo.replace(/[([]/g, " ")).includes(x)))) return { ...m, nueva: false }; // el número y el título hablan de la misma
    const mia = laMisma(c.titulo, c.artista, musica);
    if (mia) return { ...mia, nueva: false };
    if (!palabras.length || vistas.has(plano(c.titulo) + "|" + plano(c.artista))) return; // sin título, o vetada
    const vieja = laMisma(c.titulo, c.artista, antes);
    if (vieja) return { ...vieja, nueva: true };
    if (sinCupo || ++busquedas > 30) return;
    const hallada = await buscar(c.titulo, c.artista, acceso, true).catch((x) => { sinCupo = x; return undefined; });
    return hallada && { ...hallada, nueva: !musica.some((x) => x.video_id === hallada.video_id) };
  };
  const elegidas = e.canciones.filter((c) => c.encaja !== false).slice(0, 40);
  for (let i = 0; i < elegidas.length; i += 5) {
    for (const c of await Promise.all(elegidas.slice(i, i + 5).map(hallar))) {
      if (!c || ya.has(c.video_id) || ya.has(plano(c.titulo)) || (c.nueva && vistas.has(c.video_id))) continue;
      ya.add(c.video_id);
      escogidas.push(c);
    }
  }
  const largas = await mezclas(escogidas.filter((c) => c.nueva).map((c) => c.video_id), acceso);
  return { escogidas: escogidas.filter((c) => !largas.has(c.video_id)), sinCupo };
}

// Alarga una reunión que se queda sin cola: mira qué sonó, qué saltaron y qué quitaron, y suma canciones al final.
async function alargar(reunion: number, lista: number) {
  const acceso = await accesoDelDueno(), { aprendido, musica, vistas } = await suMusica(acceso);
  const [[l], todas, oidas] = await enDj(async (q) => [await q`select pedido, nombre, playlist_id, va from dj.listas where id = ${lista}`,
    await q`select video_id, titulo, canal, posicion, estado, invitado_id is not null or del_dueno as pedida from dj.lista_canciones where lista_id = ${lista} order by posicion`,
    // Si la siguiente empezó antes de 45 segundos, la saltaron.
    await q`select titulo, canal, coalesce(lead(sono_en) over (order by id) - sono_en < interval '45 seconds', false) as saltada from dj.sonadas where reunion_id = ${reunion} order by id`]);
  // deno-lint-ignore no-explicit-any
  const decir = (cs: any[]) => cs.slice(-60).map((c) => `${c.titulo} | ${c.canal}`), estan = todas.filter((c: any) => c.estado === "agregada");
  // deno-lint-ignore no-explicit-any
  const saltadas = oidas.filter((c: any) => c.saltada), deLargo = saltadas.length > oidas.length / 2; // si saltaron casi todo, iban de paso: no dice nada de sus gustos
  // deno-lint-ignore no-explicit-any
  const ya = new Set<string>(todas.flatMap((c: any) => [c.video_id, plano(c.titulo)])), libres = musica.filter((m) => !ya.has(m.video_id) && !ya.has(plano(m.titulo)));
  const e = await elegir(l.pedido || l.nombre, aprendido, libres, {
    // deno-lint-ignore no-explicit-any
    sonaron: decir(deLargo ? oidas : oidas.filter((c: any) => !c.saltada)), saltadas: deLargo ? [] : decir(saltadas), quitadas: decir(todas.filter((c: any) => c.estado === "quitada")),
    // deno-lint-ignore no-explicit-any
    sugeridas: decir(estan.filter((c: any) => c.pedida)), faltan: decir(estan.filter((c: any) => c.posicion > l.va)),
  }).catch(() => { throw new Fallo(502, "Quise poner más música, pero la IA está ocupada. Lo intento otra vez en un minuto."); });
  const { escogidas, sinCupo } = await hallarTodas(e, libres, vistas, acceso, ya), suenan = await incrustables(escogidas.map((c) => c.video_id), acceso);
  let agregadas = 0;
  for (const c of escogidas.filter((c) => suenan.has(c.video_id)).slice(0, 12)) {
    if (!await enVivo(lista)) break; // terminaron la reunión mientras tanto
    const puso = await ponerEnYT(l.playlist_id, c.video_id, acceso).catch((x) => { if (!agregadas) throw x; });
    if (!puso) continue;
    await enDj(async (q) => {
      await q`select 1 from dj.listas where id = ${lista} for update`;
      await q`insert into dj.lista_canciones (lista_id, posicion, video_id, titulo, canal, estado, nueva)
        select ${lista}, max(posicion) + 1, ${c.video_id}, ${c.titulo}, ${c.canal}, 'agregada', ${c.nueva} from dj.lista_canciones where lista_id = ${lista} on conflict do nothing`;
      await q`select dj.avisar(${lista})`;
    });
    agregadas++;
  }
  if (!agregadas && await enVivo(lista)) throw sinCupo ?? new Fallo(502, "No encontré más canciones que vayan con esto. Sugiere algo y sigo.");
  return { agregadas, comentario: e.comentario.slice(0, 200) };
}

// Rehace una lista según el cambio que pide el dueño ("quita la salsa"), aquí y en YouTube. Lo que se quita no queda vetado.
// deno-lint-ignore no-explicit-any
async function cambiarLista(l: any, cambio: string) {
  const acceso = await accesoDelDueno(), { aprendido, musica, vistas } = await suMusica(acceso), vivo = await enVivo(l.id);
  const actuales = await enDj((q) => q`select video_id, titulo, canal, nueva, posicion from dj.lista_canciones where lista_id = ${l.id} and estado = 'agregada' order by posicion`);
  // deno-lint-ignore no-explicit-any
  const son = new Set<string>(actuales.map((c: any) => c.video_id)), todas: Cancion[] = [...actuales, ...musica.filter((m) => !son.has(m.video_id))];
  const e = await cambiar(l.pedido, cambio, aprendido, todas, actuales.length).catch(() => { throw new Fallo(502, "La IA está ocupada. Intenta otra vez en un minuto."); });
  const { escogidas, sinCupo } = await hallarTodas(e, todas, vistas, acceso);
  // deno-lint-ignore no-explicit-any
  const suenan = vivo ? await incrustables(escogidas.filter((c) => !son.has(c.video_id)).map((c) => c.video_id), acceso) : null, fijas = vivo ? actuales.filter((c: any) => c.posicion <= l.va) : []; // lo que ya sonó no se toca
  // deno-lint-ignore no-explicit-any
  const final: any[] = [...fijas, ...escogidas.filter((c) => !fijas.some((f: any) => f.video_id === c.video_id) && (!suenan || son.has(c.video_id) || suenan.has(c.video_id)))];
  if (final.length < Math.min(8, actuales.length)) throw sinCupo ?? new Fallo(502, "No encontré suficientes canciones para ese cambio. Dilo con otras palabras.");

  // En YouTube: quita las que sobran y deja las demás en su puesto.
  const quedan = new Set<string>(final.map((c) => c.video_id)), enYT: { id: string; v: string }[] = [];
  let pagina = "";
  do {
    const j = await yt(`playlistItems?part=snippet&maxResults=50&playlistId=${l.playlist_id}${pagina && `&pageToken=${pagina}`}`, acceso);
    for (const x of j.items ?? []) enYT.push({ id: x.id, v: x.snippet.resourceId.videoId });
    pagina = j.nextPageToken ?? "";
  } while (pagina);
  for (const x of enYT.filter((x) => son.has(x.v) && !quedan.has(x.v))) await yt(`playlistItems?id=${encodeURIComponent(x.id)}`, acceso, undefined, 1, "DELETE");
  const orden = enYT.filter((x) => !son.has(x.v) || quedan.has(x.v)), puestas: typeof final = [];
  for (const c of final) {
    const i = puestas.length, k = orden.findIndex((x) => x.v === c.video_id), snippet = { playlistId: l.playlist_id, position: i, resourceId: { kind: "youtube#video", videoId: c.video_id } };
    if (k < 0) {
      const n = await yt("playlistItems?part=snippet", acceso, { snippet }).catch(() => null);
      if (!n) continue; // esa no se dejó agregar
      orden.splice(i, 0, { id: n.id, v: c.video_id });
    } else if (k !== i) {
      await yt("playlistItems?part=snippet", acceso, { id: orden[k].id, snippet }, 1, "PUT").catch(() => null); // si falla, solo queda en otro puesto
      orden.splice(i, 0, orden.splice(k, 1)[0]);
    }
    puestas.push(c);
  }

  await enDj(async (q) => {
    const [{ va }] = await q`select va from dj.listas where id = ${l.id} for update`;
    const filas = await q`select video_id, posicion, estado from dj.lista_canciones where lista_id = ${l.id} order by posicion`;
    // deno-lint-ignore no-explicit-any
    const sonando = filas.find((f: any) => f.posicion === va)?.video_id, van = new Set(puestas.map((c) => c.video_id));
    await q`update dj.lista_canciones set posicion = -posicion where lista_id = ${l.id}`;
    let p = 0;
    for (const c of puestas) {
      p++;
      // deno-lint-ignore no-explicit-any
      if (filas.some((f: any) => f.video_id === c.video_id)) await q`update dj.lista_canciones set posicion = ${p}, estado = 'agregada' where lista_id = ${l.id} and video_id = ${c.video_id}`;
      else await q`insert into dj.lista_canciones (lista_id, posicion, video_id, titulo, canal, estado, nueva) values (${l.id}, ${p}, ${c.video_id}, ${c.titulo}, ${c.canal}, 'agregada', ${c.nueva})`;
    }
    // Las que salieron quedan como quitadas. Si alguien agregó otra mientras tanto, esa se queda.
    // La que suena ahora tampoco se quita, aunque haya cambiado mientras la IA pensaba.
    for (const f of filas) if (!van.has(f.video_id)) await q`update dj.lista_canciones set posicion = ${++p}, estado = ${son.has(f.video_id) && !(vivo && f.video_id === sonando) ? "quitada" : f.estado} where lista_id = ${l.id} and video_id = ${f.video_id}`;
    await q`update dj.listas set pedido = ${`${l.pedido}. Cambio: ${cambio}`.slice(-900)}, va = coalesce((select posicion from dj.lista_canciones where lista_id = ${l.id} and video_id = ${sonando ?? null}), 0) where id = ${l.id}`;
    await q`select dj.avisar(${l.id})`;
  });
  return { quitadas: actuales.filter((c: { video_id: string }) => !quedan.has(c.video_id)).length, nuevas: puestas.filter((c) => !son.has(c.video_id)).length, comentario: String(e.comentario ?? "").slice(0, 200) };
}

// La IA lee el pedido, las reglas y la música del dueño, y deja escrita la lista en la base.
// deno-lint-ignore no-explicit-any
async function armarConIA(l: any, acceso: string) {
  if (!hayIA) throw new Fallo(503, "Falta la clave de la IA en el servidor.");
  const { aprendido, musica, vistas } = await suMusica(acceso);
  const e = await elegir(l.pedido, aprendido, musica).catch(() => { throw new Fallo(502, "La IA no respondió bien. Intenta en un momento."); });
  const { escogidas, sinCupo } = await hallarTodas(e, musica, vistas, acceso);
  const filas = escogidas.map((c, i) => ({ lista_id: l.id, posicion: i + 1, ...c }));
  if (sinCupo && filas.length < 8) throw sinCupo; // mejor avisar que entregar una lista a medias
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
      const ok = await ponerEnYT(lista, c.video_id, acceso);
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

// Un invitado vale mientras exista el enlace con el que entró.
// deno-lint-ignore no-explicit-any
async function exigirInvitado(req: Request): Promise<any> {
  const h = await hash(req.headers.get("authorization")?.replace(/^Invitado /, "") ?? "");
  const [i] = await enDj((q) => q`select i.id, i.lista_id, i.nombre from dj.invitados i join dj.enlaces e using (lista_id, codigo) where i.llave_hash = ${h}`);
  if (!i) throw new Fallo(401, "Este enlace ya no sirve. Pide uno nuevo.");
  return i;
}
const HOY = "date_trunc('day', now() at time zone 'America/Bogota') at time zone 'America/Bogota'";
const POR_DIA = 5;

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
      listas: await q`select l.id, l.nombre, l.comentario, l.pedido, l.playlist_id, l.creada_en, l.error, l.va, (select codigo from dj.enlaces e where e.lista_id = l.id) as codigo,
          case when terminada_en is not null then 'lista' when tomada_en > now() - interval '4 minutes' then 'armando' else 'fallo' end as estado,
          coalesce((select json_agg(json_build_object('v', c.video_id, 't', c.titulo, 'a', c.canal, 'nueva', c.nueva, 'e', c.estado, 'voto', coalesce(v.voto, 0), 'p', c.posicion, 'por', i.nombre, 'mia', c.del_dueno, 'ok', c.incrustable) order by c.posicion)
            from dj.lista_canciones c left join dj.votos v using (video_id) left join dj.invitados i on i.id = c.invitado_id where c.lista_id = l.id and c.estado in ('pendiente', 'agregada')), '[]') as canciones,
          coalesce((select json_agg(json_build_object('id', s.id, 'quien', i.nombre, 'texto', s.texto, 't', s.titulo, 'a', s.canal, 'd', case when s.decision = 'pensando' and s.creada_en < now() - interval '4 minutes' then 'fallo' else s.decision end, 'razon', s.razon, 'cambiada', s.cambiada,
              'otra', (select c.titulo || ', de ' || c.canal from dj.lista_canciones c where c.lista_id = s.lista_id and c.video_id = s.otra_video)) order by s.id desc)
            from dj.sugerencias s join dj.invitados i on i.id = s.invitado_id where s.lista_id = l.id), '[]') as sugerencias
        from dj.listas l where l.borrada_en is null order by l.id desc limit 30`,
      reglas: await q`select id, texto from dj.reglas order by id`,
      artistas: await q`select canal as a, count(*)::int as n from dj.gustos group by canal having count(*) > 2 order by n desc, a limit 24`,
      // La que está viva va primero, si la hay. Las demás son el historial.
      reuniones: await q`select r.id, r.lista_id as lista, l.nombre, r.aparato, r.empezada_en as empezo, coalesce(${q.unsafe(VIVA)}, false) as viva,
          coalesce((select json_agg(json_build_object('v', s.video_id, 't', s.titulo, 'a', s.canal, 'por', s.por) order by s.id) from dj.sonadas s where s.reunion_id = r.id), '[]') as canciones
        from dj.reuniones r join dj.listas l on l.id = r.lista_id where ${q.unsafe(VIVA)} or exists (select 1 from dj.sonadas s where s.reunion_id = r.id) order by viva desc, r.id desc limit 30`,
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
      await quitarDeYT(c.playlist_id, c.video_id, await accesoDelDueno());
    }
    await enDj(async (q) => {
      if (voto) await q`insert into dj.votos (video_id, titulo, canal, voto) values (${c.video_id}, ${c.titulo}, ${c.canal}, ${voto}) on conflict (video_id) do update set voto = excluded.voto, votado_en = now()`;
      else await q`delete from dj.votos where video_id = ${c.video_id}`;
      if (voto === -1) await q`update dj.lista_canciones set estado = 'quitada' where lista_id = ${c.lista_id} and video_id = ${c.video_id}`;
      if (voto === -1) await q`select dj.avisar(${c.lista_id})`;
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
  // Crea el enlace de invitados de una lista, o lo anula. Al anularlo salen todos los que entraron con él.
  async "POST enlace"(req) {
    await exigirSesion(req);
    const { lista, anular } = await cuerpoDe(req), id = Number(lista) || 0;
    if (anular) { await enDj(async (q) => { await q`select dj.avisar(${id})`; await q`delete from dj.enlaces where lista_id = ${id}`; }); return Response.json({ bien: true }); }
    const [e] = await enDj((q) => q`insert into dj.enlaces (lista_id, codigo) select id, ${azar().slice(0, 32)} from dj.listas where id = ${id} and terminada_en is not null and borrada_en is null
      on conflict (lista_id) do update set codigo = enlaces.codigo returning codigo`);
    if (!e) throw new Fallo(400, "Esa lista todavía no está lista.");
    return Response.json(e);
  },
  // Marca la canción que va sonando, para que los invitados vean lo que ya pasó.
  async "POST va"(req) {
    await exigirSesion(req);
    const { lista, posicion } = await cuerpoDe(req);
    await enDj(async (q) => { await q`update dj.listas set va = ${Math.max(0, Math.trunc(Number(posicion)) || 0)} where id = ${Number(lista) || 0}`; await q`select dj.avisar(${Number(lista) || 0})`; });
    return Response.json({ bien: true });
  },
  // Empieza una reunión con una lista ya creada, desde la primera canción. Solo hay una a la vez.
  async "POST reunion"(req) {
    await exigirSesion(req);
    const c = await cuerpoDe(req), lista = Number(c.lista) || 0, aparato = String(c.aparato ?? "").slice(0, 40);
    const videos = await enDj((q) => q`select c.video_id from dj.lista_canciones c join dj.listas l on l.id = c.lista_id where l.id = ${lista} and l.terminada_en is not null and l.borrada_en is null and c.estado = 'agregada'`);
    if (!videos.length || !aparato) throw new Fallo(400, "Esa lista no tiene canciones para una reunión.");
    // deno-lint-ignore no-explicit-any
    const si = [...await incrustables(videos.map((v: any) => v.video_id), await accesoDelDueno())];
    const id = await enDj(async (q) => {
      await q`update dj.lista_canciones set incrustable = video_id = any(${si}) where lista_id = ${lista}`;
      await q`update dj.reuniones set terminada_en = now() where terminada_en is null`;
      await q`update dj.listas set va = 0 where id = ${lista}`;
      await q`select dj.avisar(${lista})`;
      return (await q`insert into dj.reuniones (lista_id, aparato) values (${lista}, ${aparato}) returning id`)[0].id;
    });
    return Response.json({ id });
  },
  // La página avisa qué canción empezó a sonar, o que esa no se deja oír fuera de YouTube.
  async "POST suena"(req) {
    await exigirSesion(req);
    const c = await cuerpoDe(req), id = Number(c.reunion) || 0, video = String(c.video ?? "");
    const bien = await enDj(async (q) => {
      const [m] = await q`select r.lista_id, m.posicion, m.titulo, m.canal, coalesce(i.nombre, '') as por, (select video_id from dj.sonadas s where s.reunion_id = r.id order by s.id desc limit 1) as ultima
        from dj.reuniones r join dj.lista_canciones m on m.lista_id = r.lista_id and m.video_id = ${video} left join dj.invitados i on i.id = m.invitado_id where r.id = ${id} and ${q.unsafe(VIVA)}`;
      if (!m) return false;
      await q`select dj.avisar(${m.lista_id})`;
      if (c.falla) { await q`update dj.lista_canciones set incrustable = false where lista_id = ${m.lista_id} and video_id = ${video}`; return true; }
      await q`update dj.listas set va = ${m.posicion} where id = ${m.lista_id}`;
      await q`update dj.reuniones set ultima_en = now(), aparato = ${String(c.aparato ?? "").slice(0, 40)} where id = ${id}`;
      if (m.ultima !== video) await q`insert into dj.sonadas (reunion_id, video_id, titulo, canal, por) values (${id}, ${video}, ${m.titulo}, ${m.canal}, ${m.por})`;
      return true;
    });
    if (!bien) throw new Fallo(400, "Esa reunión ya terminó.");
    return Response.json({ bien });
  },
  // Pone una canción justo después de la que está sonando: una de la cola o una que ya pasó.
  async "POST mover"(req) {
    await exigirSesion(req);
    const c = await cuerpoDe(req), lista = Number(c.lista) || 0, video = String(c.video ?? "");
    await enDj(async (q) => {
      if (!await siguiente(q, lista, video)) throw new Fallo(400, "Esa canción está sonando o ya no está en la lista.");
    });
    return Response.json({ bien: true });
  },
  // La cola se está acabando: el DJ pone más. Contesta cuando termina, y sigue aunque se cierre la página.
  async "POST seguir"(req) {
    await exigirSesion(req);
    const id = Number((await cuerpoDe(req)).reunion) || 0;
    const [r] = await enDj((q) => q`update dj.reuniones r set siguiendo_en = now() where r.id = ${id} and ${q.unsafe(VIVA)} and (r.siguiendo_en is null or r.siguiendo_en < now() - interval '3 minutes') returning lista_id`);
    if (!r) return Response.json({ agregadas: 0 });
    const p = alargar(id, r.lista_id).finally(() => enDj((q) => q`update dj.reuniones set siguiendo_en = null where id = ${id}`));
    enSegundoPlano(p);
    return Response.json(await p);
  },
  // El dueño busca una canción para ponerla él mismo: primero en su música y luego en YouTube.
  async "POST buscar"(req) {
    await exigirSesion(req);
    const t = String((await cuerpoDe(req)).texto ?? "").trim().slice(0, 120), palabras = plano(t).split(" ").filter(Boolean);
    if (!palabras.length) throw new Fallo(400, "Escribe el nombre de una canción.");
    const gustos: Cancion[] = await enDj((q) => q`select video_id, titulo, canal from dj.gustos order by orden`);
    const mias = gustos.filter((m) => { const d = ` ${plano(m.titulo.replace(/[([]/g, " "))} ${plano(m.canal)}`; return palabras.every((x) => d.includes(" " + x)); }).slice(0, 3);
    const acceso = await accesoDelDueno(), otras = await enYouTube(t, acceso).catch((e) => { if (!mias.length) throw e; return []; }); // sin cupo, al menos las suyas
    const largas = await mezclas(otras.map((c) => c.video_id), acceso);
    return Response.json([...mias, ...otras.filter((c) => !largas.has(c.video_id) && !mias.some((m) => m.video_id === c.video_id))].slice(0, 6).map((c) => ({ v: c.video_id, t: c.titulo, a: c.canal })));
  },
  // Contesta cuando termina, y sigue aunque se cierre la página.
  async "POST cambiar"(req) {
    await exigirSesion(req);
    const c = await cuerpoDe(req), id = Number(c.lista) || 0, texto = String(c.texto ?? "").trim().slice(0, 300);
    if (!texto) throw new Fallo(400, "Escribe qué le cambio.");
    const [l] = await enDj((q) => q`update dj.listas set tomada_en = now() where id = ${id} and terminada_en is not null and borrada_en is null and playlist_id is not null and (tomada_en is null or tomada_en < now() - interval '4 minutes') returning *`);
    if (!l) throw new Fallo(400, "Esa lista ya no está o todavía la estoy cambiando.");
    const p = cambiarLista(l, texto).finally(() => enDj((q) => q`update dj.listas set tomada_en = null where id = ${id}`));
    enSegundoPlano(p);
    return Response.json(await p);
  },
  // La pone sin preguntarle a la IA. En plena reunión, si ya estaba en la lista, la deja de siguiente.
  async "POST agregar"(req) {
    await exigirSesion(req);
    const c = await cuerpoDe(req), id = Number(c.lista) || 0, video = String(c.video ?? "").slice(0, 20);
    const [l] = await enDj((q) => q`select id, playlist_id from dj.listas where id = ${id} and terminada_en is not null and borrada_en is null`);
    if (!l) throw new Fallo(400, "Esa lista ya no está.");
    const acceso = await accesoDelDueno(), vivo = await enVivo(id), v = (await yt(`videos?part=snippet,status&id=${encodeURIComponent(video)}`, acceso)).items?.[0];
    if (!v || (vivo && !v.status?.embeddable)) throw new Fallo(400, "Esa no deja sonar aquí. Prueba con otra versión.");
    const que = await sumar(l, { video_id: v.id, titulo: v.snippet.title, canal: elCanal(v.snippet.channelTitle) }, null, acceso, vivo, true);
    if (que === "no_disponible") throw new Fallo(400, "YouTube no dejó agregar esa. Prueba con otra versión.");
    const movida = que === "repetida" && vivo && await enDj((q) => siguiente(q, id, v.id));
    await enDj((q) => q`delete from dj.votos where video_id = ${v.id} and voto = -1`); // si la pone, ya no está vetada
    return Response.json({ que: movida ? "movida" : que });
  },
  async "POST terminar"(req) {
    await exigirSesion(req);
    const id = Number((await cuerpoDe(req)).reunion) || 0;
    await enDj(async (q) => { const [r] = await q`update dj.reuniones set terminada_en = now() where id = ${id} and terminada_en is null returning lista_id`; if (r) await q`select dj.avisar(${r.lista_id})`; });
    return Response.json({ bien: true });
  },
  // Borra una lista, también de YouTube, o lo que sonó en una reunión o en todas. Lo uno no toca lo otro.
  async "POST borrar"(req) {
    await exigirSesion(req);
    const c = await cuerpoDe(req);
    if (c.reunion) {
      await enDj((q) => q`delete from dj.reuniones r where (${c.reunion === "todas"} or r.id = ${Number(c.reunion) || 0}) and (${q.unsafe(VIVA)}) is not true`);
      return Response.json({ bien: true });
    }
    const id = Number(c.lista) || 0;
    if (await enVivo(id)) throw new Fallo(400, "Esa lista está sonando. Termina primero la reunión.");
    const [l] = await enDj((q) => q`select playlist_id from dj.listas where id = ${id} and borrada_en is null and (tomada_en is null or tomada_en < now() - interval '4 minutes')`);
    if (!l) throw new Fallo(400, "Esa lista ya no está o todavía se está armando.");
    if (l.playlist_id) await yt(`playlists?id=${encodeURIComponent(l.playlist_id)}`, await accesoDelDueno(), undefined, 1, "DELETE");
    await enDj(async (q) => {
      await q`select dj.avisar(${id})`;
      await q`delete from dj.enlaces where lista_id = ${id}`;
      await q`update dj.listas set borrada_en = now(), terminada_en = coalesce(terminada_en, now()) where id = ${id}`;
    });
    return Response.json({ bien: true });
  },
  // El dueño cambia lo que decidió el DJ sobre una sugerencia. El DJ lo recuerda para las próximas.
  async "POST decidir"(req) {
    await exigirSesion(req);
    const { id, poner } = await cuerpoDe(req);
    const [s] = await enDj((q) => q`select s.*, l.playlist_id from dj.sugerencias s join dj.listas l on l.id = s.lista_id where s.id = ${Number(id) || 0} and decision in ('si', 'no', 'otra')`);
    if (!s || typeof poner !== "boolean") throw new Fallo(400, "Esa sugerencia ya no está.");
    const l = { id: s.lista_id, playlist_id: s.playlist_id }, acceso = await accesoDelDueno(), vivo = await enVivo(l.id);
    const sacar = async (video: string | null) => {
      if (!video) return;
      await quitarDeYT(l.playlist_id, video, acceso);
      await enDj((q) => q`update dj.lista_canciones set estado = 'quitada' where lista_id = ${l.id} and video_id = ${video}`);
    };
    let video = s.video_id;
    if (poner) {
      video ??= s.titulo ? await ubicar(s.titulo, s.canal, (await suMusica(acceso)).musica, acceso, vivo) : undefined;
      const que = video ? await sumar(l, { video_id: video, titulo: s.titulo, canal: s.canal }, s.invitado_id, acceso, vivo, true) : "no_disponible";
      if (que === "no_disponible") throw new Fallo(400, "No encontré esa canción en YouTube.");
      if (s.otra_video !== video) await sacar(s.otra_video);
    } else await sacar(s.video_id);
    await enDj(async (q) => { await q`select dj.avisar(${l.id})`; await q`update dj.sugerencias set decision = ${poner ? "si" : "no"}, cambiada = true, video_id = ${video ?? null}, otra_video = null,
      razon = ${poner ? "La puso el dueño de la fiesta. Yo solo trabajo aquí." : "La sacó el dueño de la fiesta. Reclamos, con él."} where id = ${s.id}`; });
    return Response.json({ bien: true });
  },
  // Lo que ve un invitado: el nombre de la lista, lo que ya sonó, las 3 que siguen y sus propias sugerencias. Nada más.
  async "POST fiesta"(req) {
    const conLlave = req.headers.get("authorization")?.startsWith("Invitado "), yo = conLlave ? await exigirInvitado(req) : null;
    const codigo = String((await cuerpoDe(req)).codigo ?? "");
    const [l] = await enDj((q) => q`select l.id, l.nombre, l.comentario, l.va from dj.listas l join dj.enlaces e on e.lista_id = l.id where ${yo ? q`l.id = ${yo.lista_id}` : q`e.codigo = ${codigo}`}`);
    if (!l) throw new Fallo(401, "Este enlace ya no sirve. Pide uno nuevo.");
    return Response.json(await enDj(async (q) => {
      const cs = await q`select posicion as p, video_id as v, titulo as t, canal as a from dj.lista_canciones where lista_id = ${l.id} and estado = 'agregada' and incrustable order by posicion`;
      const [viva] = await q`select r.id from dj.reuniones r where r.lista_id = ${l.id} and ${q.unsafe(VIVA)}`;
      const oidas = viva && await q`select video_id as v, titulo as t, canal as a from dj.sonadas where reunion_id = ${viva.id} order by id`;
      const base = {
        vivo: Boolean(viva),
        nombre: l.nombre, comentario: l.comentario, yo: yo?.nombre ?? null,
        // deno-lint-ignore no-explicit-any
        sonaron: oidas ? oidas.slice(0, -1) : cs.filter((c: any) => c.p < l.va), suena: cs.find((c: any) => c.p === l.va) ?? null, siguen: cs.filter((c: any) => c.p > l.va).slice(0, 3),
      };
      if (!yo) return base;
      const mias = await q`select s.id, s.texto, s.titulo as t, s.canal as a, s.razon, case when s.decision = 'pensando' and s.creada_en < now() - interval '4 minutes' then 'fallo' else s.decision end as d,
          (select c.titulo || ', de ' || c.canal from dj.lista_canciones c where c.lista_id = s.lista_id and c.video_id = s.otra_video) as otra, s.creada_en >= ${q.unsafe(HOY)} as hoy
        from dj.sugerencias s where s.invitado_id = ${yo.id} order by s.id desc limit 30`;
      // deno-lint-ignore no-explicit-any
      return { ...base, mias, quedan: Math.max(0, POR_DIA - mias.filter((s: any) => s.hoy && s.d !== "fallo").length) };
    }));
  },
  async "POST unirme"(req) {
    const c = await cuerpoDe(req), nombre = String(c.nombre ?? "").replace(/\s+/g, " ").trim().slice(0, 30), llave = azar(), h = await hash(llave);
    if (!nombre) throw new Fallo(400, "Escribe tu nombre.");
    const [i] = await enDj((q) => q`insert into dj.invitados (lista_id, codigo, nombre, llave_hash) select lista_id, codigo, ${nombre}, ${h} from dj.enlaces e
      where codigo = ${String(c.codigo ?? "")} and (select count(*) from dj.invitados i where i.lista_id = e.lista_id) < 80 returning id`);
    if (!i) throw new Fallo(401, "Este enlace ya no sirve o ya entró demasiada gente.");
    return Response.json({ llave });
  },
  async "POST sugerir"(req) {
    const yo = await exigirInvitado(req), texto = String((await cuerpoDe(req)).texto ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (texto.length < 2) throw new Fallo(400, "Escribe el nombre de una canción.");
    // Topes: 5 al día por persona, 40 por lista y 80 entre todas, para cuidar los cupos gratis de YouTube y de la IA.
    const s = await enDj(async (q) => {
      await q`select pg_advisory_xact_lock(4207)`;
      const [n] = await q`select count(*) filter (where invitado_id = ${yo.id} and decision <> 'fallo')::int as mias, count(*) filter (where lista_id = ${yo.lista_id})::int as lista, count(*)::int as todas
        from dj.sugerencias where creada_en >= ${q.unsafe(HOY)}`;
      if (n.mias >= POR_DIA) return "Ya usaste tus 5 de hoy. Deja algo para los demás.";
      if (n.lista >= 40 || n.todas >= 80) return "Por hoy ya me sugirieron de todo. Vuelve mañana.";
      await q`select dj.avisar(${yo.lista_id})`;
      return (await q`insert into dj.sugerencias (lista_id, invitado_id, texto) values (${yo.lista_id}, ${yo.id}, ${texto}) returning id`)[0];
    });
    if (typeof s === "string") throw new Fallo(429, s);
    enSegundoPlano(decidirSugerencia(s.id));
    return Response.json({ id: Number(s.id) });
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
  const cors: Record<string, string> = origen ? { "access-control-allow-origin": origen, "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "7200", vary: "Origin" } : {};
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
