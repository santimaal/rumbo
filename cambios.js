// Texto de los avisos de cambios en un viaje compartido. Lo usa la función rumbo-avisos del servidor; está en la raíz
// para probarlo con la lógica de la app, y va sin depender de nada para subirlo solo.
const texto = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const corto = (t) => {
  const limpio = String(t ?? '').replace(/\s+/g, ' ').trim();
  return limpio.length > 50 ? `${limpio.slice(0, 49)}…` : limpio;
};
const alDia = (d) => (d ? `al día ${d}` : 'a «Sin día»');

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
  const l = comparar('lugares');
  if (l.nuevos.length) partes.push(l.nuevos.length === 1 ? `ha añadido «${corto(l.nuevos[0].nombre)}» ${alDia(l.nuevos[0].dia)}` : `ha añadido ${l.nuevos.length} lugares`);
  if (l.quitados.length) partes.push(l.quitados.length === 1 ? `ha quitado «${corto(l.quitados[0].nombre)}»` : `ha quitado ${l.quitados.length} lugares`);
  const movidos = l.siguen.filter(([a, b]) => (a.dia ?? 0) !== (b.dia ?? 0));
  if (movidos.length) partes.push(movidos.length === 1 ? `ha movido «${corto(movidos[0][1].nombre)}» ${alDia(movidos[0][1].dia)}` : `ha movido ${movidos.length} lugares de día`);
  const conNota = l.siguen.filter(([a, b]) => (a.nota ?? '') !== (b.nota ?? ''));
  if (conNota.length) partes.push(conNota.length === 1 ? `ha cambiado la nota de «${corto(conNota[0][1].nombre)}»` : 'ha cambiado notas de lugares');
  const orden = (lista) => (Array.isArray(lista) ? lista : []).map((x) => x.id).filter((id) => l.siguen.some(([, b]) => b.id === id));
  if (!partes.length && JSON.stringify(orden(antes.lugares)) !== JSON.stringify(orden(ahora.lugares))) partes.push('ha reordenado el itinerario');

  const c = comparar('consejos');
  if (c.nuevos.length) partes.push(c.nuevos.length === 1 ? `ha añadido un consejo: «${corto(c.nuevos[0].texto)}»` : `ha añadido ${c.nuevos.length} consejos`);
  if (c.quitados.length) partes.push(c.quitados.length === 1 ? 'ha quitado un consejo' : `ha quitado ${c.quitados.length} consejos`);

  const t = comparar('tareas');
  if (t.nuevos.length) partes.push(t.nuevos.length === 1 ? `ha añadido el pendiente «${corto(t.nuevos[0].texto)}»` : `ha añadido ${t.nuevos.length} pendientes`);
  const tachadas = t.siguen.filter(([a, b]) => !a.hecha && b.hecha);
  if (tachadas.length) partes.push(tachadas.length === 1 ? `ha tachado «${corto(tachadas[0][1].texto)}»` : `ha tachado ${tachadas.length} pendientes`);

  const p = comparar('probar');
  if (p.nuevos.length) partes.push(p.nuevos.length === 1 ? `ha añadido «${corto(p.nuevos[0].nombre)}» para probar` : `ha añadido ${p.nuevos.length} platos para probar`);
  const probados = p.siguen.filter(([a, b]) => !a.probado && b.probado);
  if (probados.length) partes.push(probados.length === 1 ? `ha probado «${corto(probados[0][1].nombre)}»` : `ha probado ${probados.length} platos`);

  // Vacío y ausente cuentan igual: un viaje recién validado trae los campos sin datos que antes no estaban.
  const valor = (x) => (x == null || x === '' || (Array.isArray(x) && !x.length) || (typeof x === 'object' && !Array.isArray(x) && !Object.keys(x).length) ? null : x);
  const igualQue = (k) => JSON.stringify(valor(antes[k])) === JSON.stringify(valor(ahora[k]));
  if ((antes.nota ?? '') !== (ahora.nota ?? '')) partes.push('ha cambiado la nota del viaje');
  if (!igualQue('notasDia')) {
    const dias = [...new Set([...Object.keys(antes.notasDia ?? {}), ...Object.keys(ahora.notasDia ?? {})])]
      .filter((d) => (antes.notasDia?.[d] ?? '') !== (ahora.notasDia?.[d] ?? ''));
    if (dias.length) partes.push(dias.length === 1 ? `ha cambiado la nota del día ${dias[0]}` : 'ha cambiado notas de los días');
  }
  if (!['ida', 'vuelta', 'hoteles', 'fecha'].every(igualQue)) partes.push('ha cambiado los vuelos o el hotel');
  if (!['nombre', 'destino', 'dias', 'movilidad'].every(igualQue)) partes.push('ha cambiado los datos del viaje');

  if (!partes.length) return null;
  if (partes.length === 1) return `${quien} ${partes[0]}`;
  if (partes.length === 2) return `${quien} ${partes[0]} y ${partes[1]}`;
  return `${quien} ${partes[0]}, ${partes[1]} y ${partes.length - 2 === 1 ? 'una cosa más' : `${partes.length - 2} cosas más`}`;
}
