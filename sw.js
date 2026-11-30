const CACHE = 'rumbo-22';
const MAPLIBRE = 'https://unpkg.com/maplibre-gl@5.24.1/dist/';
const QR = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
const ARCHIVOS = ['./', 'estilo.css', 'app.js', 'logica.js', 'fuentes.js', 'novedades.js', 'manifest.webmanifest', 'icono-180.png', `${MAPLIBRE}maplibre-gl.js`, `${MAPLIBRE}maplibre-gl.css`];

// cache: 'reload' salta la caché HTTP para no guardar los archivos de la versión anterior.
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' }))))));

self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((claves) => Promise.all(
  claves.filter((c) => c.startsWith('rumbo-') && c !== CACHE && c !== MAPAS).map((c) => caches.delete(c)),
)).then(() => self.clients.claim())));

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

// Avisos de cambios en viajes compartidos (los envía la función rumbo-avisos). Cada viaje tiene uno solo:
// el nuevo sustituye al anterior. Al tocarlo se abre el viaje.
self.addEventListener('push', (e) => {
  let aviso = {};
  try {
    aviso = e.data?.json() ?? {};
  } catch { /* sin datos legibles: aviso genérico */ }
  e.waitUntil(self.registration.showNotification(aviso.titulo || 'Rumbo', {
    body: aviso.texto || 'Han cambiado un viaje compartido.',
    icon: 'icono-512.png',
    badge: 'icono-180.png',
    tag: aviso.viaje ? `viaje-${aviso.viaje}` : 'rumbo',
    data: { viaje: aviso.viaje },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { viaje } = e.notification.data ?? {};
  const url = new URL(viaje ? `./#v=${viaje}` : './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (ventanas) => {
    const ventana = ventanas.find((v) => v.url.startsWith(self.registration.scope));
    if (!ventana) return self.clients.openWindow(url);
    await ventana.focus();
    return ventana.navigate(url).catch(() => ventana.postMessage({ abrir: viaje }));
  }));
});
