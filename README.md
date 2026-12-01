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

Para desplegarlo basta con subir `index.ts`: importa `logica.js` de un commit concreto del repositorio a través de jsDelivr (si cambia la lógica, se pone el commit nuevo en el import). Cuando el asistente añade algo, también pide el aviso para los que tienen el viaje.

## Avisos

`supabase/functions/rumbo-avisos` envía los avisos (Web Push) cuando alguien cambia un viaje compartido. La app la
llama tras subir una tanda de cambios; la función cuenta lo cambiado desde el último aviso con `cambios.js` y avisa a
los demás móviles que tienen el viaje y han activado los avisos. Sus claves se crean solas la primera vez y se guardan
en `ajustes_privados`. Para desplegarla se suben `index.ts` y una copia de `cambios.js` de la raíz.
