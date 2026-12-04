// Texto de los avisos de cambios en un viaje compartido. Lo usa la función rumbo-avisos del servidor; está en la raíz
// para probarlo con la lógica de la app, y va sin depender de nada para subirlo solo.
const texto = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const corto = (t, max = 50) => {
  const limpio = String(t ?? '').replace(/\s+/g, ' ').trim();
  return limpio.length > max ? `${limpio.slice(0, max - 1)}…` : limpio;
};
const entre = (t) => `«${corto(t)}»`;
const alDia = (d) => (d ? `al día ${d}` : 'a «Sin día»');
/** «A», «B» y «C»; con más de tres, los dos primeros y cuántos más. */
const nombres = (lista, campo = 'nombre') => {
  const n = lista.map((x) => entre(x[campo]));
  if (n.length > 3) return `${n.slice(0, 2).join(', ')} y ${n.length - 2} más`;
  return n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} y ${n.at(-1)}`;
};
const minutosTexto = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`);
const fechaTexto = (f) => new Date(`${f}T12:00:00Z`).toLocaleDateString('es', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const CATEGORIAS = {
  monumento: 'Monumentos', iglesia: 'Iglesias', museo: 'Museos', comida: 'Restaurantes', cafe: 'Cafeterías', copas: 'Bares', helado: 'Helados',
  cerveceria: 'Cervecerías', nocturno: 'Ocio nocturno', mercado: 'Mercados', mirador: 'Miradores', naturaleza: 'Parques y playas', compras: 'Tiendas',
  otro: 'Otros',
};
// Los mismos apartados que TIPOS_CONSEJO de logica.js (una prueba avisa si se separan).
export const APARTADOS = {
  comida: '🍽️ Comida', evitar: '⚠️ Dónde no comprar', transporte: '🚇 Transporte', dinero: '💶 Dinero y propinas', seguridad: '🛡️ Seguridad', otro: '📝 Otros',
};
// Vacío y ausente cuentan igual: un viaje recién validado trae los campos sin datos que antes no estaban.
const valor = (x) => (x == null || x === '' || (Array.isArray(x) && !x.length) || (typeof x === 'object' && !Array.isArray(x) && !Object.keys(x).length) ? null : x);
const igual = (a, b) => JSON.stringify(valor(a)) === JSON.stringify(valor(b));

function vuelo(tipo, antes, ahora) {
  if (igual(antes, ahora)) return null;
  const cual = tipo === 'ida' ? 'de ida' : 'de vuelta';
  if (!valor(ahora?.numero) && !valor(ahora?.salida) && !valor(ahora?.llegada)) return `ha quitado el vuelo ${cual}`;
  const detalle = [ahora.numero, tipo === 'ida' && ahora.llegada ? `llega a las ${ahora.llegada}` : '', tipo === 'vuelta' && ahora.salida ? `sale a las ${ahora.salida}` : '']
    .filter(Boolean).join(', ');
  return `ha cambiado el vuelo ${cual}${detalle ? ` (${detalle})` : ''}`;
}

function hoteles(antes = [], ahora = []) {
  const partes = [];
  const de = (lista) => new Map((Array.isArray(lista) ? lista : []).map((h) => [h.nombre, h]));
  const [a, b] = [de(antes), de(ahora)];
  for (const [nombre, h] of b) {
    if (!a.has(nombre)) partes.push(`ha añadido el hotel ${entre(nombre)}${h.desde > 1 ? ` desde el día ${h.desde}` : ''}`);
    else if (!igual(a.get(nombre), h)) partes.push(`ha cambiado los datos del hotel ${entre(nombre)}`);
  }
  for (const nombre of a.keys()) if (!b.has(nombre)) partes.push(`ha quitado el hotel ${entre(nombre)}`);
  return partes;
}

/**
 * Texto del aviso con lo que alguien ha cambiado en un viaje compartido desde `antes` hasta `ahora`
 * («Marta ha añadido «Sephora» al día 1»), o null si no hay nada que contar.
 */
export function describirCambio(antes, ahora) {
  if (!ahora) return null;
  const quien = texto(ahora.editadoPor, 40) || 'Alguien';
  if (!antes) return `${quien} ha cambiado el viaje`;
  const partes = [];
  const porId = (l) => new Map((Array.isArray(l) ? l : []).map((x) => [x.id, x]));
  const comparar = (clave) => {
    const [a, b] = [porId(antes[clave]), porId(ahora[clave])];
    return {
      nuevos: [...b.values()].filter((x) => !a.has(x.id)),
      quitados: [...a.values()].filter((x) => !b.has(x.id)),
      siguen: [...b.values()].filter((x) => a.has(x.id)).map((x) => [a.get(x.id), x]),
    };
  };

  // Datos del viaje.
  if (!igual(antes.nombre, ahora.nombre)) partes.push(`ha cambiado el nombre del viaje de ${entre(antes.nombre)} a ${entre(ahora.nombre)}`);
  if (!igual(antes.destino, ahora.destino)) partes.push(`ha cambiado el destino a ${entre(ahora.destino)}`);
  if (!igual(antes.dias, ahora.dias)) partes.push(`ha cambiado el viaje a ${ahora.dias} ${ahora.dias === 1 ? 'día' : 'días'}`);
  if (!igual(antes.fecha, ahora.fecha)) partes.push(ahora.fecha ? `ha cambiado el primer día al ${fechaTexto(ahora.fecha)}` : 'ha quitado la fecha del viaje');
  if (!igual(antes.movilidad ?? 'coche', ahora.movilidad ?? 'coche')) {
    partes.push(ahora.movilidad === 'publico' ? 'ha elegido moverse en transporte público' : 'ha elegido moverse en coche o taxi');
  }
  for (const tipo of ['ida', 'vuelta']) {
    const p = vuelo(tipo, antes[tipo], ahora[tipo]);
    if (p) partes.push(p);
  }
  partes.push(...hoteles(antes.hoteles, ahora.hoteles));

  // Lugares.
  const l = comparar('lugares');
  if (l.nuevos.length) {
    const dias = new Set(l.nuevos.map((x) => x.dia ?? 0));
    partes.push(dias.size === 1 ? `ha añadido ${nombres(l.nuevos)} ${alDia([...dias][0])}` : `ha añadido ${nombres(l.nuevos)}`);
  }
  if (l.quitados.length) partes.push(`ha quitado ${nombres(l.quitados)}`);
  const movidos = l.siguen.filter(([a, b]) => (a.dia ?? 0) !== (b.dia ?? 0)).map(([, b]) => b);
  if (movidos.length) {
    const dias = new Set(movidos.map((x) => x.dia ?? 0));
    partes.push(dias.size === 1 ? `ha movido ${nombres(movidos)} ${alDia([...dias][0])}` : `ha movido de día ${nombres(movidos)}`);
  }
  for (const [a, b] of l.siguen) {
    if ((a.nota ?? '') !== (b.nota ?? '')) partes.push(b.nota ? `ha cambiado la nota de ${entre(b.nombre)}: ${entre(b.nota)}` : `ha borrado la nota de ${entre(b.nombre)}`);
    if ((a.estancia || 0) !== (b.estancia || 0) && b.estancia) partes.push(`ha puesto ${minutosTexto(b.estancia)} en ${entre(b.nombre)}`);
    if (a.tipo !== b.tipo && CATEGORIAS[b.tipo]) partes.push(`ha pasado ${entre(b.nombre)} a ${CATEGORIAS[b.tipo]}`);
    if (a.nombre !== b.nombre) partes.push(`ha cambiado ${entre(a.nombre)} por ${entre(b.nombre)}`);
    const videos = (x) => (Array.isArray(x.videos) ? x.videos.length : x.enlace ? 1 : 0);
    if (videos(b) > videos(a)) partes.push(`ha añadido ${videos(b) - videos(a) === 1 ? 'un vídeo' : `${videos(b) - videos(a)} vídeos`} a ${entre(b.nombre)}`);
    // Más de unos 20 m: es otra dirección (u otra tienda de la cadena), no un redondeo.
    if (Math.abs((a.lat ?? 0) - (b.lat ?? 0)) > 0.0002 || Math.abs((a.lon ?? 0) - (b.lon ?? 0)) > 0.0003) partes.push(`ha cambiado dónde está ${entre(b.nombre)}`);
  }
  if (!partes.length) {
    const orden = (lista, dia) => (Array.isArray(lista) ? lista : []).filter((x) => (x.dia ?? 0) === dia && l.siguen.some(([, b]) => b.id === x.id)).map((x) => x.id);
    const dias = [...new Set(l.siguen.map(([, b]) => b.dia ?? 0))].filter((d) => JSON.stringify(orden(antes.lugares, d)) !== JSON.stringify(orden(ahora.lugares, d)));
    if (dias.length === 1) partes.push(dias[0] ? `ha cambiado el orden del día ${dias[0]}` : 'ha cambiado el orden de «Sin día»');
    else if (dias.length) partes.push('ha reordenado el itinerario');
  }

  // Notas, consejos, pendientes y platos.
  if ((antes.nota ?? '') !== (ahora.nota ?? '')) partes.push(ahora.nota ? `ha cambiado la nota del viaje: ${entre(ahora.nota)}` : 'ha borrado la nota del viaje');
  const dias = [...new Set([...Object.keys(antes.notasDia ?? {}), ...Object.keys(ahora.notasDia ?? {})])]
    .filter((d) => (antes.notasDia?.[d] ?? '') !== (ahora.notasDia?.[d] ?? ''));
  for (const d of dias) partes.push(ahora.notasDia?.[d] ? `ha cambiado la nota del día ${d}: ${entre(ahora.notasDia[d])}` : `ha borrado la nota del día ${d}`);

  const c = comparar('consejos');
  if (c.nuevos.length) {
    // Si todos van al mismo apartado, se dice cuál: «ha añadido a 🍽️ Comida el consejo «…»».
    const [apartado, ...otros] = new Set(c.nuevos.map((x) => APARTADOS[x.tipo] ?? APARTADOS.otro));
    const a = otros.length ? '' : `a ${apartado} `;
    partes.push(c.nuevos.length === 1 ? `ha añadido ${a}el consejo ${entre(c.nuevos[0].texto)}` : `ha añadido ${a}${c.nuevos.length} consejos: ${nombres(c.nuevos, 'texto')}`);
  }
  if (c.quitados.length) partes.push(c.quitados.length === 1 ? `ha quitado el consejo ${entre(c.quitados[0].texto)}` : `ha quitado ${c.quitados.length} consejos`);
  const editados = c.siguen.filter(([a, b]) => a.texto !== b.texto);
  if (editados.length) partes.push(`ha cambiado un consejo: ${entre(editados[0][1].texto)}`);

  const t = comparar('tareas');
  if (t.nuevos.length) partes.push(t.nuevos.length === 1 ? `ha añadido el pendiente ${entre(t.nuevos[0].texto)}` : `ha añadido los pendientes ${nombres(t.nuevos, 'texto')}`);
  if (t.quitados.length) partes.push(t.quitados.length === 1 ? `ha quitado el pendiente ${entre(t.quitados[0].texto)}` : `ha quitado ${t.quitados.length} pendientes`);
  const tachadas = t.siguen.filter(([a, b]) => !a.hecha && b.hecha).map(([, b]) => b);
  if (tachadas.length) partes.push(`ha tachado ${nombres(tachadas, 'texto')}`);
  const desmarcadas = t.siguen.filter(([a, b]) => a.hecha && !b.hecha).map(([, b]) => b);
  if (desmarcadas.length) partes.push(`ha vuelto a dejar pendiente ${nombres(desmarcadas, 'texto')}`);

  const p = comparar('probar');
  if (p.nuevos.length) partes.push(`ha añadido ${nombres(p.nuevos)} para probar`);
  if (p.quitados.length) partes.push(`ha quitado ${nombres(p.quitados)} de para probar`);
  const probados = p.siguen.filter(([a, b]) => !a.probado && b.probado).map(([, b]) => b);
  if (probados.length) partes.push(`ha probado ${nombres(probados)}`);

  if (!partes.length) return null;
  if (partes.length === 1) return `${quien} ${partes[0]}`;
  if (partes.length === 2) return `${quien} ${partes[0]} y ${partes[1]}`;
  return `${quien} ${partes[0]}, ${partes[1]} y ${partes.length - 2 === 1 ? 'una cosa más' : `${partes.length - 2} cosas más`}`;
}
