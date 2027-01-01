# Mi DJ

Un DJ con inteligencia artificial y algo de humor. Le dices el plan ("salsa vieja para bailar en la casa"), arma la lista con tus gustos y la deja lista en tu YouTube Music.

![El DJ en un celular](vista-previa.png)

## Qué hace

- Lee tus canciones con "me gusta" de YouTube y escoge entre ellas. Si pides un estilo que casi no tienes, completa con canciones nuevas de ese estilo.
- Crea la lista, privada, en tu cuenta. La oyes en la app de YouTube Music, así que suena en segundo plano como siempre.
- Aprende: con un pulgar arriba busca más de ese estilo, con uno abajo saca la canción y no la vuelve a poner. También le puedes anotar reglas.
- Guarda todas las listas que te ha hecho. Cuando ya no quieras una, la borras desde la página y también sale de YouTube Music.
- Un enlace por lista para tus invitados: sugieren canciones, el DJ aprueba, rechaza o propone otra, y tú puedes cambiar lo que decidió.
- **Modo reunión**, para el computador conectado al parlante: la música suena en la página con el reproductor oficial de YouTube. El DJ sabe qué sonó y qué falta, mete las sugerencias aprobadas entre las que siguen y guarda el historial. Puedes volver a la anterior, repetir una que ya sonó o quitar la que está sonando. El historial se borra aparte. Tú también puedes buscar y poner canciones, y cuando la cola se acaba el DJ sigue solo, según lo que sonó, lo que saltaste y lo que quitaste. Si una lista no quedó como querías, le pides un cambio ("quita la salsa") y la rehace.

## Cómo está hecho

| Carpeta | Qué hay |
| --- | --- |
| `docs/` | La página. HTML, CSS y JavaScript sin dependencias, publicada con GitHub Pages. |
| `servidor/` | Una función de Supabase (Deno) que habla con YouTube y con Gemini. |
| `base-de-datos/` | Las tablas, en un esquema que no está expuesto a internet. |
| `pruebas/` | Prueba completa del servidor con un Google y una IA simulados. |

## Haz tu propio DJ

Cada copia es de una sola persona: la primera cuenta de YouTube que entra queda como dueña. Necesitas cuentas gratis de GitHub, [Supabase](https://supabase.com) y Google.

1. Haz un fork de este repositorio. En **Settings > Pages**, elige la rama `main` y la carpeta `/docs`.
2. Crea un proyecto en Supabase y ejecuta en **SQL Editor**, en orden, los archivos de `base-de-datos/`.
3. Publica la función con el nombre `dj` y sin verificación de JWT, porque ella misma revisa quién entra. Copia `servidor/` a `supabase/functions/dj/` y ejecuta `supabase functions deploy dj --no-verify-jwt`.
4. En [Google Cloud](https://console.cloud.google.com), crea un proyecto, activa **YouTube Data API v3** y crea un cliente de OAuth de tipo aplicación web. Su URI de redireccionamiento es `https://TU-PROYECTO.supabase.co/functions/v1/dj/volver`. Agrega tu correo como usuario de prueba.
5. Crea una clave de Gemini en [Google AI Studio](https://aistudio.google.com/apikey).
6. En los secretos de las funciones de Supabase guarda `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GEMINI_API_KEY` y `DJ_PAGINA` (la dirección de tu página, con la barra final).
7. En `docs/config.js` pon la dirección de tu servidor, la región de tu base de datos y tu clave pública ("publishable"). Cambia también la dirección en `docs/index.html`: en la línea `Content-Security-Policy` (dos veces) y en `preconnect`.

## Límites

- Mientras la app de Google esté en modo de prueba, el permiso de YouTube vence cada 7 días y hay que volver a entrar.
- YouTube da 10.000 unidades al día y agregar cada canción cuesta 50. Alcanza para unas 7 listas diarias de 25 canciones.
- También da 100 búsquedas al día y cada canción nueva gasta una. Una lista de un estilo que no tienes puede usar unas 25.
- YouTube no entrega el historial de lo que escuchas, así que el DJ se guía por tus "me gusta" y tus correcciones.
- En el nivel gratis de Gemini, Google puede usar lo que se le envía para mejorar sus productos. El DJ solo le manda canciones, reglas y pedidos, nunca nombres ni datos de la cuenta.
- En el modo reunión el video debe quedar a la vista, porque así lo piden las reglas de YouTube, y algunas canciones no dejan que se oigan fuera de YouTube: el DJ se las salta.
- Cada invitado puede sugerir 5 canciones al día. Hay un tope de 40 por lista y 80 en total, para cuidar los cupos gratis.

## Seguridad

- Las claves privadas viven en los secretos de Supabase. La página solo lleva la clave pública, que abre los avisos en vivo. Esos avisos van vacíos: dicen que algo cambió, no qué.
- El servidor trabaja con un rol que solo ve el esquema `dj`, y de cada sesión guarda solo una huella (SHA-256).
- La página solo ejecuta su propio código y solo se conecta a tu Supabase (Content Security Policy). La única excepción es el reproductor oficial de YouTube, que se carga al empezar una reunión.
- Se puede cerrar la sesión en un aparato o en todos, y ahí mismo deja de servir. Si no, vence a los 30 días.
- Solo entra la cuenta de YouTube dueña. Cualquier otra persona que abra la página ve la portada y nada más.
- El enlace de invitados es al azar y se puede anular: al hacerlo salen todos los que entraron con él. Un invitado solo ve lo que ya sonó, las 3 que siguen y sus propias sugerencias.

## Probar el servidor

Con Node y [Deno](https://deno.com) instalados: `npm install && npm run prueba`.
