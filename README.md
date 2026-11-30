# Rumbo

Tus viajes, parada a parada. App web instalable (PWA) en https://santimaal.github.io/rumbo/.

## Pruebas

```bash
npm install
npm test
```

`npm test` lanza las pruebas de la lógica y las de la interfaz con Playwright. Para usar Edge en vez del navegador que descarga Playwright: `PW_CANAL=msedge npx playwright test`.

## Publicar una versión

1. Añade lo nuevo arriba del todo en `novedades.js`, con el número de versión siguiente.
2. Pon el mismo número en `CACHE` de `sw.js` (una prueba avisa si no coinciden).
3. Sube `main`: GitHub Pages la publica y la app avisa a quien la tenga abierta.

## Viajes compartidos (Supabase)

Los viajes compartidos se guardan en Supabase. La estructura de la base de datos está en `supabase/migrations/`.
La clave que lleva la app es la pública: solo deja usar las funciones `crear_viaje`, `leer_viaje` y `guardar_viaje`,
que piden el código de cada viaje; la tabla no se puede leer ni listar.

## Conector MCP para asistentes de IA

`supabase/functions/rumbo-mcp` es un servidor MCP que deja a un asistente de IA crear viajes, leerlos y añadirles
lugares, consejos o notas. Dirección:

```
https://centngtgakviminnkkva.supabase.co/functions/v1/rumbo-mcp
```

- **Claude (web o app):** Ajustes → Conectores → Añadir conector personalizado, con esa dirección.
- **Claude Code:** `claude mcp add --transport http rumbo https://centngtgakviminnkkva.supabase.co/functions/v1/rumbo-mcp`

Para desplegarlo se suben `index.ts` y una copia de `logica.js` de la raíz (en el repositorio, `logica.js` de la función solo la reexporta).

## Avisos en el centro de notificaciones

Cuando alguien cambia un viaje compartido, los demás móviles que lo tienen reciben un aviso (Web Push). La app lo pide
a la función `supabase/functions/rumbo-avisos` al acabar cada tanda de cambios; el conector MCP también la llama.
Las suscripciones se guardan con la migración `0004_avisos_push.sql`.

Para desplegarla:

1. Aplica la migración `0004_avisos_push.sql`.
2. Crea los secretos `VAPID_PUBLICA` (la misma clave que `VAPID_PUBLICA` de `fuentes.js`) y `VAPID_PRIVADA` (su pareja, que no está en el repositorio).
3. Sube `index.ts` y una copia de `logica.js` de la raíz, sin verificación de JWT (la llama la app con la clave pública).
4. Vuelve a desplegar `rumbo-mcp` para que también avise de lo que añade la IA.

En el iPhone solo llegan con Rumbo instalado en la pantalla de inicio (iOS 16.4 o posterior).
