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

## Conectar Rumbo a Claude

Con el conector, Claude puede **preparar un viaje entero** (lugares por días, sitios para comer, consejos) y darte el
enlace para abrirlo en el móvil, o **añadir cosas a un viaje que ya tienes**. No hace falta cuenta ni contraseña: solo
esta dirección.

```
https://centngtgakviminnkkva.supabase.co/functions/v1/rumbo-mcp
```

### 1. Añadir el conector (una sola vez)

**En claude.ai o en la app de escritorio de Claude**

1. Abre **Ajustes → Conectores**.
2. Pulsa **Añadir conector personalizado**.
3. Nombre: `Rumbo`. URL: la dirección de arriba.
4. Pulsa **Añadir**.

Una vez añadido en claude.ai, también aparece en la app del móvil con la misma cuenta. En los planes de empresa, puede
que solo quien administra la organización pueda añadir conectores.

**En Claude Code**

```bash
claude mcp add --transport http --scope user rumbo https://centngtgakviminnkkva.supabase.co/functions/v1/rumbo-mcp
```

`--scope user` lo deja disponible en todas tus carpetas. Para comprobarlo, escribe `/mcp` dentro de Claude Code:
`rumbo` debe salir como conectado.

### 2. Usarlo

En una conversación, comprueba que **Rumbo** está activado en el menú de herramientas del cuadro de texto, y pídeselo
con tus palabras:

- *«Prepárame en Rumbo 3 días en Oporto, con un sitio para comer cada día. Duermo en el Hotel Infante Sagres.»*
- *«Añade a este viaje dos miradores para ver el atardecer: https://santimaal.github.io/rumbo/#v=…»*
- *«¿Qué tengo el día 2 en este viaje? https://santimaal.github.io/rumbo/#v=…»*

**Para crear un viaje**, Claude te devuelve un enlace: ábrelo en el móvil y el viaje se añade a Rumbo.

**Para trabajar sobre un viaje que ya tienes**, compártelo primero: en el viaje, botón **Compartir viaje → copia el
enlace** y pégaselo a Claude. Lo que añada aparece al momento en los móviles que tengan el viaje.

> Cualquiera que tenga el enlace de un viaje compartido puede verlo y cambiarlo, también a través del conector.
> Compártelo solo con quien quieras.

### Qué puede hacer

| Herramienta | Para qué |
|---|---|
| `crear_viaje` | Crea un viaje con destino, días, hotel, lugares (situados en el mapa y repartidos por días), consejos, pendientes, platos para probar y nota. |
| `ver_viaje` | Lee un viaje compartido a partir de su enlace. |
| `anadir_al_viaje` | Añade lugares, consejos, pendientes, platos para probar o una nota a un viaje compartido. |

Si algún sitio no aparece en el mapa, Claude lo dice; los que no se pudieron buscar desde el servidor se sitúan solos al
abrir el viaje en el móvil.

### Para desarrolladores

El servidor está en `supabase/functions/rumbo-mcp` (MCP por HTTP, sin sesiones). Para desplegarlo basta con subir
`index.ts`: importa `logica.js` de un commit concreto del repositorio a través de jsDelivr (si cambia la lógica, se pone
el commit nuevo en el import). Cuando el asistente añade algo, también pide el aviso para los que tienen el viaje.

## Avisos

`supabase/functions/rumbo-avisos` envía los avisos (Web Push) cuando alguien cambia un viaje compartido. La app la
llama tras subir una tanda de cambios; la función cuenta lo cambiado desde el último aviso con `cambios.js` y avisa a
los demás móviles que tienen el viaje y han activado los avisos. Sus claves se crean solas la primera vez y se guardan
en `ajustes_privados`. Para desplegarla se suben `index.ts` y una copia de `cambios.js` de la raíz.
