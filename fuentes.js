import { distanciaKm, enZona, estimarLlegada, parecido, decodificarPolilinea, categoriaOsm, fotoOsm, parecidoFlexible, coincide } from './logica.js';

export const IDIOMA = (navigator.language || 'es').split('-')[0];

const espera = (ms) => new Promise((r) => { setTimeout(r, ms); });
const turnos = {};

// Son servicios gratuitos que cortan las ráfagas: peticiones espaciadas por servidor y un reintento.
async function pedir(url, params, pausa, reintento = false) {
  const ahora = Date.now();
  const { host } = new URL(url);
  const turno = Math.max(ahora, turnos[host] ?? 0);
  turnos[host] = turno + pausa;
  await espera(turno - ahora);
  try {
    const r = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(12000) });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
    return await r.json();
  } catch (error) {
    if (reintento) throw error;
    await espera(5000);
    return pedir(url, params, pausa, true);
  }
}

/** Ciudades, regiones, islas y países que encajan con el texto, en el idioma del dispositivo. */
export async function buscarCiudades(texto) {
  const { results = [] } = await pedir('https://geocoding-api.open-meteo.com/v1/search', { name: texto, language: IDIOMA, count: 10 }, 200);
  const vistas = new Set();
  return results
    .filter((r) => /^(PPL|ADM|ISL|PCL)/.test(r.feature_code))
    .sort((a, b) => (b.population ?? 0) - (a.population ?? 0))
    .map((r) => {
      const esPais = r.feature_code.startsWith('PCL');
      return {
        nombre: r.name,
        region: r.admin1 && r.admin1 !== r.name ? r.admin1 : '',
        destino: esPais || !r.country ? r.name : `${r.name}, ${r.country}`,
        pais: r.country_code ?? '',
        zona: {
          lat: r.latitude,
          lon: r.longitude,
          radio: esPais ? 1500 : /^(ADM|ISL)/.test(r.feature_code) ? 80 : 15,
          pais: esPais ? r.country_code : '',
        },
      };
    })
    .filter((c) => {
      const clave = `${c.destino}|${c.region}`;
      return !vistas.has(clave) && vistas.add(clave);
    })
    .slice(0, 6);
}

async function geocodificar(consulta, zona) {
  // Con pocos resultados, de una cadena (Sephora, Zara…) podía faltar justo la tienda más cercana.
  const params = { limit: 10, q: consulta };
  if (zona?.pais) params.countrycode = zona.pais;
  else if (zona) Object.assign(params, { lat: zona.lat, lon: zona.lon, zoom: 12, location_bias_scale: 0.2 });
  const { features } = (await pedir('https://photon.komoot.io/api/', params, 1100)) ?? { features: [] };
  return features.map(({ properties: p, geometry: g }) => ({
    nombre: p.name || p.street || consulta,
    direccion: [...new Set([[p.street, p.housenumber].filter(Boolean).join(' '), p.city, p.country].filter(Boolean))].join(', '),
    lon: g.coordinates[0],
    lat: g.coordinates[1],
    tipo: categoriaOsm(p.osm_key, p.osm_value),
  }));
}

// `seguro` es falso si hubo que mezclar el destino en la consulta: ahí salen parecidos que no son.
export async function buscarLugar(nombre, destino, zona) {
  const dentro = (o) => enZona(o, zona, zona.radio);
  const filtrar = (opciones) => opciones
    .filter((o) => enZona(o, zona, Math.max(100, zona.radio)))
    .sort((a, b) => dentro(b) - dentro(a));
  const opciones = filtrar(await geocodificar(nombre, zona));
  if (opciones.length && dentro(opciones[0])) return { opciones, seguro: true };
  return { opciones: filtrar(await geocodificar(`${nombre}, ${destino}`)), seguro: false };
}

const WIKIDATA = 'https://www.wikidata.org/w/api.php';
const wikidata = (params) => pedir(WIKIDATA, { origin: '*', format: 'json', formatversion: 2, ...params }, 400);

// Atracciones, museos, templos, palacios, plazas, parques, puentes, yacimientos, torres, playas, miradores, barrios…
const TIPOS = 'Q570116 Q33506 Q207694 Q16970 Q1088552 Q2977 Q163687 Q120560 Q16560 Q23413 Q174782 Q22698 Q12280 Q839954 Q12518 Q330284 Q40080 Q483453 Q1107656 Q44539 Q32815 Q34627 Q5393308 Q845945 Q44613 Q11303 Q24354 Q153562 Q6017969 Q57821 Q2319498 Q4989906 Q54831 Q43501 Q2281788 Q2416723 Q143912 Q162875 Q123705 Q79007 Q56242215 Q2031836 Q82117 Q751876 Q1081138 Q1440300 Q17431399 Q179700 Q46169 Q34038 Q35509 Q39614 Q3397526 Q158438 Q12570 Q537127'.split(' ');
// Universidades, pabellones deportivos y estaciones: a veces están marcados también como edificios de interés.
const FUERA = 'Q3918 Q875538 Q189004 Q641226 Q483110 Q55488'.split(' ');
const conTipo = (tipos) => `haswbstatement:${tipos.map((t) => `P31=${t}`).join('|')}`;

function foto(pagina) {
  if (!pagina.thumbnail || !pagina.pageimage) return { foto: '', autoria: '' };
  return {
    foto: pagina.thumbnail.source.split('?')[0],
    autoria: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(pagina.pageimage)}`,
  };
}
const CON_FOTO = { piprop: 'thumbnail|name', pithumbsize: 330, pilimit: 50 };

async function nombresDe(ids) {
  const { entities = {} } = await wikidata({ action: 'wbgetentities', ids: ids.join('|'), props: 'labels|descriptions', languages: `${IDIOMA}|en`, languagefallback: 1 });
  return entities;
}
const mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);

async function filtroZona(zona) {
  if (!zona.pais) return `nearcoord:${zona.radio}km,${zona.lat},${zona.lon}`;
  const { query } = await wikidata({ action: 'query', list: 'search', srsearch: `haswbstatement:P297=${zona.pais}`, srlimit: 1 });
  if (!query.search.length) throw new Error('País sin datos');
  return `haswbstatement:P17=${query.search[0].title}`;
}

/** Los lugares más conocidos de la zona (por número de Wikipedias que hablan de ellos), con foto y coordenadas. */
export async function recomendar(zona) {
  const donde = await filtroZona(zona);
  const { query } = await wikidata({
    action: 'query', generator: 'search', gsrnamespace: 0, gsrlimit: 300, gsrsort: 'incoming_links_desc',
    gsrsearch: `${conTipo(TIPOS)} -${conTipo(FUERA)} haswbstatement:P18 ${donde}`,
    prop: 'pageprops', ppprop: 'wb-sitelinks',
  });
  const fama = (p) => Number(p.pageprops?.['wb-sitelinks'] ?? 0);
  return detallar((query?.pages ?? []).sort((a, b) => fama(b) - fama(a)).slice(0, 40));
}

/** Busca por nombre dentro de la zona: primero lo que tiene foto, luego cualquier sitio del mapa. */
export async function buscarIdeas(texto, zona, destino) {
  const limpio = texto.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
  const [conFoto, resto] = await Promise.allSettled([
    filtroZona(zona).then((donde) => wikidata({
      action: 'query', generator: 'search', gsrnamespace: 0, gsrlimit: 8, gsrsearch: `${limpio}* haswbstatement:P18 ${donde}`, prop: 'info',
    })).then(({ query }) => detallar((query?.pages ?? []).sort((a, b) => a.index - b.index))),
    buscarLugar(texto, destino, zona).then(({ opciones }) => opciones),
  ]);
  if (conFoto.status === 'rejected' && resto.status === 'rejected') throw resto.reason;
  const lista = conFoto.value ?? [];
  for (const o of resto.value ?? []) {
    if (!lista.some((l) => parecido(l.nombre, o.nombre) >= 0.5 && distanciaKm(l, o) < 0.5)) lista.push(o);
  }
  return lista;
}

async function detallar(mejores) {
  if (!mejores.length) return [];
  const [detalle, nombres] = await Promise.all([
    wikidata({ action: 'query', pageids: mejores.map((p) => p.pageid).join('|'), prop: 'pageimages|coordinates', colimit: 50, ...CON_FOTO }),
    nombresDe(mejores.map((p) => p.title)),
  ]);
  const paginas = new Map(detalle.query.pages.map((p) => [p.pageid, p]));
  return mejores.flatMap(({ pageid, title }) => {
    const p = paginas.get(pageid);
    const n = nombres[title];
    const nombre = n?.labels?.[IDIOMA]?.value;
    const c = p?.coordinates?.[0];
    if (!nombre || !c || !p.thumbnail) return [];
    const d = n.descriptions?.[IDIOMA];
    const direccion = d && (d.language ?? IDIOMA) === IDIOMA ? mayuscula(d.value) : '';
    return [{ nombre: mayuscula(nombre), direccion, lat: c.lat, lon: c.lon, ...foto(p) }];
  });
}

/** Foto de un lugar ya guardado; vacía si no hay ninguna cuyo nombre se parezca de verdad. */
export async function buscarFoto(lugar) {
  const nombre = lugar.nombre.replace(/[^\p{L}\p{N}\s]/gu, ' ');
  const { query } = await wikidata({
    action: 'query', generator: 'search', gsrnamespace: 0, gsrlimit: 4,
    gsrsearch: `${nombre} nearcoord:1km,${lugar.lat},${lugar.lon} haswbstatement:P18`,
    prop: 'pageimages', ...CON_FOTO,
  });
  const paginas = query?.pages ?? [];
  if (!paginas.length) return { foto: '', autoria: '' };
  // En todos los idiomas y con sus otros nombres: «Karlův most» (como sale en el mapa) no se parece a «Puente de Carlos».
  const { entities: nombres = {} } = await wikidata({ action: 'wbgetentities', ids: paginas.map((p) => p.title).join('|'), props: 'labels|aliases' });
  const todos = (e) => [...Object.values(e?.labels ?? {}), ...Object.values(e?.aliases ?? {}).flat()].map((n) => n.value);
  const [mejor] = paginas
    .map((p) => ({ p, nota: Math.max(0, ...todos(nombres[p.title]).map((n) => parecidoFlexible(lugar.nombre, n))) }))
    .sort((a, b) => b.nota - a.nota);
  return mejor.nota >= 0.5 ? foto(mejor.p) : { foto: '', autoria: '' };
}

const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const autoriaDe = (archivo) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(archivo.replace(/ /g, '_'))}`;

/** Miniaturas de 330 px de archivos de Commons, por nombre de archivo (sin «File:»). */
async function miniaturasCommons(archivos) {
  const fotos = new Map();
  for (let i = 0; i < archivos.length; i += 50) {
    const tanda = archivos.slice(i, i + 50);
    const { query = {} } = (await pedir(COMMONS, {
      origin: '*', format: 'json', formatversion: 2, action: 'query', titles: tanda.map((a) => `File:${a}`).join('|'),
      prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: 330,
    }, 400)) ?? {};
    // Commons normaliza los nombres (mayúscula inicial, «File:»…): se vuelve al que se pidió.
    const original = new Map(tanda.map((a) => [`File:${a}`, a]));
    for (const n of query.normalized ?? []) original.set(n.to, original.get(n.from));
    for (const p of query.pages ?? []) {
      const info = p.imageinfo?.[0];
      if (!info?.thumburl || !/^image\//.test(info.mime ?? '')) continue;
      fotos.set(original.get(p.title), { foto: info.thumburl, autoria: autoriaDe(p.title.replace(/^File:/, '')) });
    }
  }
  return fotos;
}

/**
 * Fotos a través de OpenStreetMap: lo que hay a menos de 80 m con un nombre parecido suele enlazar su ficha de Wikidata
 * (monumentos, museos…) y a veces una foto de Commons (bares, restaurantes, tiendas…). Primero la foto de la ficha.
 * Va por tandas, sin la búsqueda por nombre de Wikidata, que corta enseguida si se le piden muchas.
 * Devuelve las encontradas por id; si un servidor falla, lanza el error.
 */
export async function fotosOsm(lugares) {
  const halladas = new Map();
  for (let i = 0; i < lugares.length; i += 20) {
    const tanda = lugares.slice(i, i + 20);
    const consulta = `[out:json][timeout:20];(${tanda.map((l) => `nwr(around:80,${l.lat},${l.lon})["name"][~"^(image|wikimedia_commons|wikidata)$"~"."];`).join('')});out tags center;`;
    const { elements = [] } = (await overpass(consulta)) ?? {};
    const elegidos = new Map();
    for (const l of tanda) {
      const [mejor] = elements
        .map((e) => ({ origen: fotoOsm(e.tags), nota: Math.max(0, ...nombresOsm(e.tags ?? {}).map((n) => parecidoFlexible(l.nombre, n))), e }))
        .filter(({ origen, nota, e }) => (origen.archivo || origen.wikidata) && nota >= 0.5
          && distanciaKm(l, { lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon }) < 0.08)
        .sort((a, b) => b.nota - a.nota);
      if (mejor) elegidos.set(l.id, mejor.origen);
    }
    const fichas = [...new Set([...elegidos.values()].map((o) => o.wikidata).filter(Boolean))];
    const deFicha = new Map();
    for (let j = 0; j < fichas.length; j += 50) {
      const { query } = await wikidata({ action: 'query', titles: fichas.slice(j, j + 50).join('|'), prop: 'pageimages', ...CON_FOTO });
      for (const p of query?.pages ?? []) if (p.thumbnail && p.pageimage) deFicha.set(p.title, foto(p));
    }
    const archivos = await miniaturasCommons([...new Set([...elegidos.values()].map((o) => o.archivo).filter(Boolean))]);
    for (const [id, o] of elegidos) {
      // Primero la foto de su ficha de Wikidata; si no tiene, la que enlaza OpenStreetMap.
      const hallada = deFicha.get(o.wikidata) ?? archivos.get(o.archivo);
      if (hallada) halladas.set(id, hallada);
    }
  }
  return halladas;
}

const aeropuerto = (a) => ({ iata: a.iata_code, nombre: a.name, ciudad: a.municipality, lat: a.latitude, lon: a.longitude });

/** Aerolínea y aeropuertos de un número de vuelo, o null si no se conoce. No incluye horarios. */
export async function buscarVuelo(numero) {
  const datos = await pedir(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(numero)}`, {}, 500);
  const ruta = datos?.response?.flightroute;
  if (!ruta) return null;
  return { aerolinea: ruta.airline?.name ?? '', desde: aeropuerto(ruta.origin), hasta: aeropuerto(ruta.destination) };
}

function desfase(zonaHoraria, fecha) {
  const partes = new Intl.DateTimeFormat('en', { timeZone: zonaHoraria, timeZoneName: 'longOffset' }).formatToParts(fecha);
  const m = /([+-])(\d{2}):(\d{2})/.exec(partes.find((x) => x.type === 'timeZoneName').value);
  return m ? (m[1] === '-' ? -1 : 1) * (m[2] * 60 + Number(m[3])) : 0;
}

/** Llegada aproximada del vuelo en hora local del destino. */
export async function calcularLlegada({ salida, desde, hasta }, fecha) {
  const husos = await pedir('https://api.open-meteo.com/v1/forecast', {
    latitude: `${desde.lat},${hasta.lat}`, longitude: `${desde.lon},${hasta.lon}`, timezone: 'auto,auto', forecast_days: 1,
  }, 200);
  const cuando = fecha ? new Date(`${fecha}T12:00:00Z`) : new Date();
  const [a, b] = husos.map((h) => desfase(h.timezone, cuando));
  return estimarLlegada(salida, distanciaKm(desde, hasta), a, b);
}

const estilos = {};
/** Estilo del mapa con los rótulos en el idioma del dispositivo; si no hay traducción, el nombre local. */
export function estiloMapa(oscuro = false) {
  const nombre = oscuro ? 'dark' : 'bright';
  estilos[nombre] ??= pedir(`https://tiles.openfreemap.org/styles/${nombre}`, {}, 0).then((e) => {
    for (const { layout } of e.layers) {
      if (layout && JSON.stringify(layout['text-field'] ?? '').includes('name')) {
        layout['text-field'] = ['coalesce', ['get', `name:${IDIOMA}`], ['get', 'name:latin'], ['get', 'name']];
      }
    }
    return e;
  }).catch((error) => {
    delete estilos[nombre];
    throw error;
  });
  return estilos[nombre];
}

// Lo descargado para usar sin conexión: el service worker lo sirve cuando no hay red. No se borra al actualizar la app.
export const CACHE_MAPAS = 'rumbo-mapas';
const OFM = 'https://tiles.openfreemap.org';
const RANGOS_LETRAS = ['0-255', '256-511', '8192-8447'];

/**
 * Guarda el mapa de la zona (estilos claro y oscuro, letras, iconos y las teselas pedidas) y las fotos.
 * `avance(hechas, total)` cuenta cada archivo; devuelve cuántos no se pudieron bajar.
 */
export async function guardarSinConexion(teselas, fotos, avance = () => {}) {
  const cache = await caches.open(CACHE_MAPAS);
  const bajar = async (url, opciones) => {
    const r = await fetch(url, { ...opciones, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`${r.status}`);
    await cache.put(url, r.clone());
    return r;
  };
  const estilos = await Promise.all(['bright', 'dark'].map(async (n) => (await bajar(`${OFM}/styles/${n}?`)).json()));
  const fuente = estilos[0].sources.openmaptiles.url;
  const plantilla = (await (await bajar(fuente)).json()).tiles[0];
  const letras = new Set(estilos.flatMap((e) => e.layers.map((l) => l.layout?.['text-font'])
    .filter((t) => Array.isArray(t) && t.every((x) => typeof x === 'string')).map((t) => t.join(','))));
  const sprites = [...new Set(estilos.map((e) => e.sprite))].flatMap((s) => ['.json', '.png', '@2x.json', '@2x.png'].map((x) => `${s}${x}`));
  const urls = [
    ...sprites,
    ...[...letras].flatMap((f) => RANGOS_LETRAS.map((r) => estilos[0].glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', r))),
    ...teselas.map(([z, x, y]) => plantilla.replace('{z}', z).replace('{x}', x).replace('{y}', y)),
  ].map((url) => ({ url })).concat(fotos.map((url) => ({ url })));
  let hechas = 0;
  let fallos = 0;
  const cola = [...urls];
  // Unas pocas descargas a la vez, para no saturar el servidor gratuito de mapas.
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let t = cola.shift(); t; t = cola.shift()) {
      try {
        await bajar(t.url, t.opciones);
      } catch {
        fallos++;
      }
      avance(++hechas, urls.length);
    }
  }));
  return fallos;
}

/** Ruta real a pie o en coche por las calles, con su línea para el mapa. */
export async function rutaReal(puntos, aPie) {
  const perfil = aPie ? 'routed-foot' : 'routed-car';
  const coordenadas = puntos.map((p) => `${p.lon},${p.lat}`).join(';');
  const datos = await pedir(`https://routing.openstreetmap.de/${perfil}/route/v1/driving/${coordenadas}`, { overview: 'simplified', geometries: 'polyline' }, 1100);
  const [ruta] = datos?.routes ?? [];
  if (!ruta) return null;
  return {
    km: ruta.distance / 1000, min: ruta.duration / 60, modo: aPie ? 'pie' : 'coche', linea: decodificarPolilinea(ruta.geometry),
    piernas: ruta.legs.map((l) => ({ km: l.distance / 1000, min: l.duration / 60 })),
  };
}

const VEHICULOS = { SUBWAY: 'Metro', TRAM: 'Tranvía', BUS: 'Bus', COACH: 'Autobús', FERRY: 'Barco', FUNICULAR: 'Funicular', AERIAL_LIFT: 'Teleférico' };
const vehiculo = (l) => `${VEHICULOS[l.mode] ?? 'Tren'} ${l.routeShortName || l.displayName || ''}`.trim();

/**
 * Trayectos en transporte público entre puntos seguidos (Transitous, con los horarios abiertos de cada ciudad).
 * `cuando` es la hora de salida en ISO; se elige el viaje más corto, o ir andando si tarda menos.
 */
export async function rutaPublica(puntos, cuando) {
  const piernas = [];
  const linea = [];
  for (let i = 1; i < puntos.length; i++) {
    const [a, b] = [puntos[i - 1], puntos[i]];
    const datos = await pedir('https://api.transitous.org/api/v1/plan', { fromPlace: `${a.lat},${a.lon}`, toPlace: `${b.lat},${b.lon}`, time: cuando }, 1000);
    const opciones = [...(datos?.itineraries ?? []), ...(datos?.direct ?? [])];
    if (!opciones.length) return null;
    const mejor = opciones.reduce((x, y) => (y.duration < x.duration ? y : x));
    const enVehiculo = mejor.legs.filter((l) => l.mode !== 'WALK');
    piernas.push({
      min: mejor.duration / 60,
      // Los tramos en vehículo no traen distancia: se estima por la línea recta entre sus paradas.
      km: mejor.legs.reduce((s, l) => s + (l.distance ? l.distance / 1000 : distanciaKm(l.from, l.to) * 1.2), 0),
      lineas: enVehiculo.map(vehiculo).join(' · '),
    });
    for (const l of mejor.legs) if (l.legGeometry?.points) linea.push(...decodificarPolilinea(l.legGeometry.points, l.legGeometry.precision ?? 5));
  }
  return {
    km: piernas.reduce((s, p) => s + p.km, 0), min: piernas.reduce((s, p) => s + p.min, 0), modo: 'publico',
    linea: linea.length > 1 ? linea : puntos.map((p) => [p.lon, p.lat]), piernas,
  };
}

/** Paradas de transporte público a menos de `km` de un punto, de la más cercana a la más lejana. */
export async function paradasCerca(p, km = 2) {
  const dLat = km / 111;
  const dLon = km / (111 * Math.cos(p.lat * Math.PI / 180));
  const lista = await pedir('https://api.transitous.org/api/v1/map/stops', {
    min: `${p.lat - dLat},${p.lon - dLon}`, max: `${p.lat + dLat},${p.lon + dLon}`,
  }, 1000);
  return (Array.isArray(lista) ? lista : []).map((s) => ({ nombre: s.name, lat: s.lat, lon: s.lon }))
    .sort((a, b) => distanciaKm(a, p) - distanciaKm(b, p));
}

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

// Los servidores públicos de Overpass van a ratos muy lentos: se pregunta a varios a la vez y vale el primero que contesta.
async function overpass(consulta) {
  const control = new AbortController();
  const senal = AbortSignal.any ? AbortSignal.any([control.signal, AbortSignal.timeout(45000)]) : control.signal;
  try {
    return await Promise.any(OVERPASS.map(async (url) => {
      const r = await fetch(`${url}?${new URLSearchParams({ data: consulta })}`, { signal: senal });
      if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
      return r.json();
    }));
  } finally {
    control.abort();
  }
}
const AMENIDADES = { restaurant: 'comida', fast_food: 'comida', food_court: 'comida', cafe: 'cafe', bar: 'copas', pub: 'copas', biergarten: 'cerveceria', ice_cream: 'helado' };

const comidas = new Map();
/** Restaurantes, cafés, bares y heladerías con nombre a menos de 400 m de la ruta que une los puntos. */
export async function buscarComida(puntos) {
  // Se recuerda durante la sesión: volver a abrir la lista del mismo día no espera a los servidores.
  const clave = puntos.map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join(';');
  if (!comidas.has(clave)) comidas.set(clave, buscarComidaSinGuardar(puntos).catch((e) => { comidas.delete(clave); throw e; }));
  return comidas.get(clave);
}

async function buscarComidaSinGuardar(puntos) {
  const tipos = Object.keys(AMENIDADES).join('|');
  // Un solo filtro alrededor de la línea entera es mucho más rápido que un círculo por parada.
  const linea = puntos.slice(0, 30).map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(',');
  // En un centro histórico salen más de mil: el tope es alto para no dejar fuera ninguno cercano.
  const consulta = `[out:json][timeout:25];nwr["amenity"~"^(${tipos})$"]["name"](around:400,${linea});out center 3000;`;
  const { elements = [] } = (await overpass(consulta)) ?? {};
  const vistos = new Set();
  return elements.flatMap(({ type, id, lat, lon, center, tags = {} }) => {
    const clave = `${type}${id}`;
    if (vistos.has(clave) || !AMENIDADES[tags.amenity]) return [];
    vistos.add(clave);
    return [{
      nombre: tags[`name:${IDIOMA}`] || tags.name,
      direccion: [[tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' '), tags['addr:city']].filter(Boolean).join(', '),
      lat: lat ?? center?.lat,
      lon: lon ?? center?.lon,
      tipo: AMENIDADES[tags.amenity],
      cocina: tags.cuisine ?? '',
      horario: tags.opening_hours ?? '',
    }];
  }).filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon));
}

const nombresOsm = (tags) => Object.entries(tags).filter(([k]) => k === 'name' || k.startsWith('name:')).map(([, v]) => v);

// También vale el nombre corto del mapa dentro del nuestro («Sasy» en «SASY pizzeria napoletana»), si no es una palabra genérica de 3 letras.
const notaNombre = (l, n) => Math.max(parecido(l.nombre, n), /[\p{L}\p{N}]{4}/u.test(n) && coincide(n, l.nombre) ? 0.5 : 0);

/**
 * Horario de OpenStreetMap de cada lugar: el de algo cercano con un nombre parecido, o vacío. Primero con Overpass, todos
 * de golpe; si sus servidores no responden (pasa a menudo), se pregunta por cada uno a Nominatim.
 */
export async function buscarHorarios(lugares) {
  try {
    return await horariosOverpass(lugares);
  } catch {
    return horariosNominatim(lugares);
  }
}

// Nominatim pide no pasar de una búsqueda por segundo. Si falla con un lugar, ese se queda sin buscar para otra vez.
async function horariosNominatim(lugares) {
  const horarios = new Map();
  let fallos = 0;
  for (const l of lugares) {
    const d = 0.003;
    try {
      const lista = (await pedir('https://nominatim.openstreetmap.org/search', {
        q: l.nombre, format: 'jsonv2', extratags: 1, limit: 5, viewbox: [l.lon - d, l.lat + d, l.lon + d, l.lat - d].join(','), bounded: 1,
      }, 1100)) ?? [];
      const [mejor] = lista
        .filter((x) => x.extratags?.opening_hours && distanciaKm(l, { lat: Number(x.lat), lon: Number(x.lon) }) < 0.12)
        .map((x) => ({ x, nota: notaNombre(l, x.name ?? '') }))
        .filter(({ nota }) => nota >= 0.5)
        .sort((a, b) => b.nota - a.nota);
      horarios.set(l.id, mejor?.x.extratags.opening_hours ?? '');
    } catch {
      fallos++;
    }
  }
  if (fallos && !horarios.size) throw new Error('Sin servidores de horarios');
  return horarios;
}

async function horariosOverpass(lugares) {
  const horarios = new Map();
  for (let i = 0; i < lugares.length; i += 20) {
    const tanda = lugares.slice(i, i + 20);
    const consulta = `[out:json][timeout:20];(${tanda.map((l) => `nwr(around:80,${l.lat},${l.lon})["opening_hours"];`).join('')});out center;`;
    const { elements = [] } = await overpass(consulta);
    for (const l of tanda) {
      const [mejor] = elements
        .map((e) => ({ e, nota: Math.max(0, ...nombresOsm(e.tags ?? {}).map((n) => notaNombre(l, n))) }))
        .filter(({ e, nota }) => nota >= 0.5 && distanciaKm(l, { lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon }) < 0.08)
        .sort((a, b) => b.nota - a.nota);
      horarios.set(l.id, mejor?.e.tags.opening_hours ?? '');
    }
  }
  return horarios;
}

/** Previsión por fecha (AAAA-MM-DD) entre dos días; Open-Meteo solo llega a 16 días vista. */
export async function prevision(zona, desde, hasta) {
  const { daily } = await pedir('https://api.open-meteo.com/v1/forecast', {
    latitude: zona.lat, longitude: zona.lon, timezone: 'auto', start_date: desde, end_date: hasta,
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  }, 200);
  return Object.fromEntries(daily.time.map((fecha, i) => [fecha, {
    codigo: daily.weather_code[i], max: daily.temperature_2m_max[i], min: daily.temperature_2m_min[i], lluvia: daily.precipitation_probability_max[i],
  }]));
}

// Viajes compartidos en Supabase. La clave es pública a propósito: solo deja usar las tres funciones
// de viajes compartidos, que piden el código de cada viaje; la tabla no se puede leer ni listar.
const SUPABASE = 'https://centngtgakviminnkkva.supabase.co';
const CLAVE_SUPABASE = 'sb_publishable_dVqHWB9XsMJZ8AOVrFVGrw_1goCCoFT';

async function rpc(funcion, params) {
  const r = await fetch(`${SUPABASE}/rest/v1/rpc/${funcion}`, {
    method: 'POST',
    headers: { apikey: CLAVE_SUPABASE, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
  // Las funciones que no devuelven nada responden 204 sin cuerpo.
  return r.status === 204 ? null : r.json();
}

export const nube = {
  crear: (datos) => rpc('crear_viaje', { p_datos: datos }),
  leer: async (id) => (await rpc('leer_viaje', { p_id: id }))[0] ?? null,
  /** Devuelve la versión nueva, o null si alguien lo cambió desde `version`. */
  guardar: (id, datos, version) => rpc('guardar_viaje', { p_id: id, p_datos: datos, p_version: version }),
  /** Las últimas versiones guardadas del viaje, de la más nueva a la más vieja: { version, datos, guardado }. */
  versiones: async (id, cuantas = 26) => (await rpc('leer_versiones', { p_id: id, p_cuantas: cuantas })) ?? [],
  /** Apunta este móvil entre los que tienen el viaje. */
  unirse: (id) => rpc('unirse_viaje', { p_id: id, p_dispositivo: DISPOSITIVO }),
  /** Este móvil deja el viaje; si era el último que lo tenía, se borra de la nube. Devuelve true si se borró. */
  dejar: (id) => rpc('dejar_viaje', { p_id: id, p_dispositivo: DISPOSITIVO }),
};

// Avisos en el centro de notificaciones (Web Push), a través de la función rumbo-avisos.
const AVISOS = `${SUPABASE}/functions/v1/rumbo-avisos`;
export const avisos = {
  clavePublica: async () => (await (await fetch(AVISOS, { signal: AbortSignal.timeout(15000) })).json()).publica,
  /** Guarda dónde avisar a este móvil; `clave` es su secreto para poder cambiarlo o quitarlo luego. */
  suscribir: (s, clave) => rpc('guardar_suscripcion', { p_dispositivo: DISPOSITIVO, p_clave: clave, p_endpoint: s.endpoint, p_p256dh: s.keys.p256dh, p_auth: s.keys.auth }),
  borrar: (clave) => rpc('borrar_suscripcion', { p_dispositivo: DISPOSITIVO, p_clave: clave }),
  /** Pide que se cuente a los demás lo cambiado en el viaje. `keepalive` hace que llegue aunque se cierre la app. */
  enviar: (viaje) => fetch(AVISOS, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ viaje, dispositivo: DISPOSITIVO }), keepalive: true,
  }).catch(() => {}),
};

// Avisos al instante entre móviles con Supabase Realtime: un canal por viaje, por WebSocket y sin librerías.
const canales = new Map();
const presentes = new Map();
let enViaje = null;
let socket = null;
let latido;
let referencia = 0;
const enviar = (topic, event, payload) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ topic, event, payload, ref: String(++referencia) }));
};
// Cada móvil se identifica en la presencia con un código propio que no cambia.
const DISPOSITIVO = (() => {
  let id = localStorage.getItem('rumbo-dispositivo');
  if (!id) localStorage.setItem('rumbo-dispositivo', (id = crypto.randomUUID()));
  return id;
})();
const unirse = (id) => enviar(`realtime:viaje-${id}`, 'phx_join', { config: { broadcast: { self: false }, presence: { key: DISPOSITIVO, enabled: true }, private: false } });
const marcar = (id, evento, nombre) => enviar(`realtime:viaje-${id}`, 'presence', { type: 'presence', event: evento, ...(nombre === undefined ? {} : { payload: { nombre } }) });

/** Avisa de quién más tiene abierto el viaje, sin contar este móvil. */
function avisarPresentes(id) {
  const otros = [...(presentes.get(id) ?? new Map())].filter(([clave]) => clave !== DISPOSITIVO).map(([, nombre]) => nombre || 'Alguien');
  canales.get(id)?.alPresencia?.(otros);
}

function conectar() {
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  socket = new WebSocket(`${SUPABASE.replace('https', 'wss')}/realtime/v1/websocket?apikey=${CLAVE_SUPABASE}&vsn=1.0.0`);
  socket.onopen = () => {
    for (const id of canales.keys()) unirse(id);
    if (enViaje) marcar(enViaje.id, 'track', enViaje.nombre);
    latido = setInterval(() => enviar('phoenix', 'heartbeat', {}), 25000);
  };
  socket.onmessage = (m) => {
    const { topic, event, payload } = JSON.parse(m.data);
    const id = topic.replace('realtime:viaje-', '');
    if (event === 'broadcast') canales.get(id)?.alCambiar();
    if (event === 'presence_state') presentes.set(id, new Map(Object.entries(payload).map(([clave, { metas }]) => [clave, metas[0]?.nombre])));
    if (event === 'presence_diff') {
      const lista = presentes.get(id) ?? new Map();
      for (const [clave, { metas }] of Object.entries(payload.joins)) lista.set(clave, metas[0]?.nombre);
      for (const clave of Object.keys(payload.leaves)) lista.delete(clave);
      presentes.set(id, lista);
    }
    if (event.startsWith('presence_')) avisarPresentes(id);
  };
  // Sin conexión se reintenta cada poco; al volver, cada viaje se pone al día por su cuenta.
  socket.onclose = () => {
    clearInterval(latido);
    presentes.clear();
    for (const id of canales.keys()) avisarPresentes(id);
    if (canales.size) setTimeout(conectar, 15000);
  };
}

/** Llama a `alCambiar` cuando otro móvil avisa de un cambio y a `alPresencia` con quién más lo tiene abierto. */
export function escucharViaje(id, alCambiar, alPresencia) {
  const nuevo = !canales.has(id);
  canales.set(id, { alCambiar, alPresencia });
  conectar();
  if (nuevo) unirse(id);
}

/** Dice a los demás qué viaje compartido tiene abierto este móvil (null si ninguno). */
export function estarEn(id, nombre) {
  if (enViaje?.id === id && enViaje?.nombre === nombre) return;
  if (enViaje) marcar(enViaje.id, 'untrack');
  enViaje = id ? { id, nombre } : null;
  if (id) marcar(id, 'track', nombre);
}

export const avisarCambio = (id) => enviar(`realtime:viaje-${id}`, 'broadcast', { type: 'broadcast', event: 'cambio', payload: {} });

/** Zona horaria de un sitio (Europe/Prague…), guardada para no volver a preguntarla. */
export async function husoDe(zona) {
  const clave = `${zona.lat.toFixed(2)},${zona.lon.toFixed(2)}`;
  let guardados = {};
  try {
    guardados = JSON.parse(localStorage.getItem('rumbo-husos')) ?? {};
  } catch { /* se vuelve a preguntar */ }
  if (guardados[clave]) return guardados[clave];
  const { timezone } = await pedir('https://api.open-meteo.com/v1/forecast', { latitude: zona.lat, longitude: zona.lon, timezone: 'auto', forecast_days: 1 }, 200);
  guardados[clave] = timezone;
  try {
    localStorage.setItem('rumbo-husos', JSON.stringify(guardados));
  } catch { /* sin espacio: se pregunta otra vez la próxima */ }
  return timezone;
}

/** Cuánto vale un euro en cada moneda, de ExchangeRate-API; se pide una vez al día y se guarda para usarlo sin conexión. */
export async function cambiosDelEuro() {
  const hoy = new Date().toISOString().slice(0, 10);
  let guardado = null;
  try {
    guardado = JSON.parse(localStorage.getItem('rumbo-cambio'));
  } catch { /* se pide de nuevo */ }
  if (guardado?.dia === hoy) return guardado.tasas;
  try {
    const { rates } = await pedir('https://open.er-api.com/v6/latest/EUR', {}, 0);
    localStorage.setItem('rumbo-cambio', JSON.stringify({ dia: hoy, tasas: rates }));
    return rates;
  } catch (e) {
    if (guardado) return guardado.tasas;
    throw e;
  }
}
