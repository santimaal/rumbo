const CACHE = 'rumbo-45';
const MAPLIBRE = 'https://unpkg.com/maplibre-gl@5.24.1/dist/';
const QR = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
const ARCHIVOS = ['./', 'estilo.css', 'app.js', 'logica.js', 'fuentes.js', 'novedades.js', 'manifest.webmanifest', 'icono-180.png', `${MAPLIBRE}maplibre-gl.js`, `${MAPLIBRE}maplibre-gl.css`];

// cache: 'reload' salta la caché HTTP para no guardar los archivos de la versión anterior.
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' }))))));

self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((claves) => Promise.all(
  claves.filter((c) => c.startsWith('rumbo-') && c !== CACHE && c !== MAPAS).map((c) => caches.delete(c)),
)).then(() => self.clients.claim())));

// Avisos de cambios en viajes compartidos: se enseñan en el centro de notificaciones, uno por viaje (el nuevo
// sustituye al anterior). Al tocarlo se abre ese viaje con la lista de lo que ha cambiado.
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data?.json() ?? {};
  } catch { /* aviso sin datos: se enseña el genérico */ }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Rumbo', {
    body: d.cuerpo || 'Hay cambios en un viaje compartido.', icon: 'icono-180.png', badge: 'icono-180.png',
    tag: d.viaje ? `viaje-${d.viaje}` : 'rumbo', data: { viaje: d.viaje },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { viaje } = e.notification.data ?? {};
  e.waitUntil((async () => {
    const [abierta] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (abierta) {
      await abierta.focus();
      if (viaje) abierta.postMessage({ abrir: viaje, cambios: true });
      return;
    }
    await self.clients.openWindow(new URL(viaje ? `./#v=${viaje}&cambios` : './', self.registration.scope).href);
  })());
});

// La versión nueva espera hasta que la app pide actualizar, para no cambiarla a mitad de uso.
self.addEventListener('message', (e) => {
  if (e.data === 'actualizar') self.skipWaiting();
});

// El mapa y las fotos que se descargaron para usar sin conexión. Las teselas no cambian nunca (su dirección
// lleva la fecha del mapa): se sirven de lo guardado aunque haya red. Lo demás, de la red y si falla, de lo guardado.
const MAPAS = 'rumbo-mapas';
const GUARDABLES = ['https://tiles.openfreemap.org/', 'https://upload.wikimedia.org/', 'https://thumb.wikimedia.org/'];
async function sinConexion(peticion) {
  const guardada = await caches.match(peticion, { cacheName: MAPAS, ignoreSearch: true });
  if (guardada && /\/\d+\/\d+\/\d+\.pbf$/.test(peticion.url)) return guardada;
  try {
    return await fetch(peticion);
  } catch {
    return guardada ?? Response.error();
  }
}

// Red primero para recibir cambios; la copia local solo se usa sin conexión.
self.addEventListener('fetch', (e) => {
  const { url, method } = e.request;
  if (method === 'GET' && GUARDABLES.some((g) => url.startsWith(g))) {
    e.respondWith(sinConexion(e.request));
    return;
  }
  if (method !== 'GET' || !(url.startsWith(self.registration.scope) || url.startsWith(MAPLIBRE) || url === QR)) return;
  e.respondWith(fetch(e.request).then(async (r) => {
    if (r.ok) await caches.open(CACHE).then((c) => c.put(e.request, r.clone()));
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error()));
});
