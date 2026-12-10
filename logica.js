const MARCA_LISTA = /^(?:\d{1,2}️?⃣|\d{1,2}[.)]|[-•*–▪])\s*/u;
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}️‍⃣]/gu;

function limpiar(trozo) {
  return trozo
    .replace(MARCA_LISTA, '')
    .replace(/^\s*@/, '')
    .replace(EMOJI, '')
    .split(/\s[-–—|]\s|[:(#@]/)[0]
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;]+|[\s.,;]+$/g, '');
}

/** Saca nombres de lugares del texto de una publicación. */
export function extraerLugares(texto) {
  const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let trozos = lineas.flatMap((l) => {
    if (l.includes('📍')) return l.split('📍').slice(1);
    return MARCA_LISTA.test(l) ? [l] : [];
  });
  if (!trozos.length) trozos = lineas;
  const vistos = new Set();
  return trozos.map(limpiar).filter((n) => {
    const clave = n.toLowerCase();
    if (n.length < 3 || n.length > 70 || /^https?$/.test(clave) || vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });
}

export function distanciaKm(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export const enZona = (punto, zona, km) => distanciaKm(punto, zona) < km;

const palabras = (t) => new Set(t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]{3,}/gu) ?? []);

/** Parecido entre dos nombres, de 0 a 1: palabras comunes entre palabras totales. */
export function parecido(a, b) {
  const x = palabras(a);
  const y = palabras(b);
  const comunes = [...x].filter((p) => y.has(p)).length;
  return comunes ? comunes / (x.size + y.size - comunes) : 0;
}

// Misma palabra con otra terminación (Průhonice/Průhonický, Kafka/Kafky): comparten casi todo el principio.
const mismaRaiz = (a, b) => {
  if (a === b) return true;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i >= 4 && i >= Math.min(a.length, b.length) - 3;
};

/** Como `parecido`, pero cuenta como iguales las palabras que solo cambian en la terminación. Para fotos, donde el nombre viene en otro idioma o declinado. */
export function parecidoFlexible(a, b) {
  const x = [...palabras(a)];
  const y = [...palabras(b)];
  const libres = [...y];
  let comunes = 0;
  for (const p of x) {
    const i = libres.findIndex((q) => mismaRaiz(p, q));
    if (i >= 0) {
      libres.splice(i, 1);
      comunes++;
    }
  }
  return comunes ? comunes / (x.length + y.length - comunes) : 0;
}

const tramo = (a, b) => (a && b ? distanciaKm(a, b) : 0);
export const largo = (puntos) => puntos.slice(1).reduce((s, p, i) => s + tramo(puntos[i], p), 0);

const EXACTO = 10;

/**
 * Para cada grupo de lugares y cada uno de ellos como último, el camino más corto saliendo de `desde` que pasa por
 * todos los del grupo y acaba en ese (programación dinámica sobre los subconjuntos). `camino(m, i)` lo reconstruye.
 */
function caminos(lugares, desde) {
  const n = lugares.length;
  const M = 1 << n;
  const coste = new Float64Array(M * n).fill(Infinity);
  const previo = new Int8Array(M * n).fill(-1);
  for (let i = 0; i < n; i++) coste[(1 << i) * n + i] = tramo(desde, lugares[i]);
  for (let m = 1; m < M; m++) {
    for (let i = 0; i < n; i++) {
      const c = coste[m * n + i];
      if (!(m & (1 << i)) || c === Infinity) continue;
      for (let j = 0; j < n; j++) {
        if (m & (1 << j)) continue;
        const nm = m | (1 << j);
        const valor = c + distanciaKm(lugares[i], lugares[j]);
        if (valor < coste[nm * n + j] - 1e-12) {
          coste[nm * n + j] = valor;
          previo[nm * n + j] = i;
        }
      }
    }
  }
  const camino = (mascara, ultimo) => {
    const orden = [];
    for (let m = mascara, i = ultimo; i !== -1;) {
      orden.unshift(lugares[i]);
      const anterior = previo[m * n + i];
      m &= ~(1 << i);
      i = anterior;
    }
    return orden;
  };
  return { coste: (m, i) => coste[m * n + i], camino };
}

/**
 * El orden más corto de verdad para pasar por todos los lugares, de `inicio` a `fin` (si los hay), probando todas las
 * combinaciones de forma eficiente. Con muchos lugares tardaría demasiado: entonces se usa el orden aproximado.
 */
export function rutaCorta(lugares, inicio = null, fin = null) {
  const n = lugares.length;
  if (n < 3 || n > EXACTO + 1) return ordenarRuta(lugares, inicio, fin);
  const { coste, camino } = caminos(lugares, inicio);
  const todos = (1 << n) - 1;
  let ultimo = 0;
  for (let i = 1; i < n; i++) {
    if (coste(todos, i) + tramo(lugares[i], fin) < coste(todos, ultimo) + tramo(lugares[ultimo], fin) - 1e-12) ultimo = i;
  }
  return camino(todos, ultimo);
}

/**
 * El orden más corto de `inicio` a `fin` pasando por todos los lugares y por `parada` (la comida), con la condición
 * `vale(orden)` (que se llegue a ella a su hora). Se prueba qué lugares van antes y cuáles después, cada parte en su
 * orden más corto, de la combinación más corta a la más larga, y vale la primera que cumple. null si ninguna cumple
 * o hay demasiados lugares para probarlo todo.
 */
export function rutaConParada(lugares, parada, inicio, fin, vale) {
  const n = lugares.length;
  if (n > EXACTO) return null;
  const ida = caminos(lugares, inicio);
  const vuelta = caminos(lugares, fin);
  const todos = (1 << n) - 1;
  const opciones = [];
  for (let m = 0; m <= todos; m++) {
    const resto = todos & ~m;
    const ultimos = m ? [...Array(n).keys()].filter((i) => m & (1 << i)) : [-1];
    const primeros = resto ? [...Array(n).keys()].filter((j) => resto & (1 << j)) : [-1];
    for (const i of ultimos) {
      const antes = i < 0 ? tramo(inicio, parada) : ida.coste(m, i) + distanciaKm(lugares[i], parada);
      for (const j of primeros) {
        const despues = j < 0 ? tramo(parada, fin) : distanciaKm(parada, lugares[j]) + vuelta.coste(resto, j);
        opciones.push([antes + despues, m, i, resto, j]);
      }
    }
  }
  opciones.sort((a, b) => a[0] - b[0]);
  for (const [, m, i, resto, j] of opciones.slice(0, 5000)) {
    const orden = [...(i < 0 ? [] : ida.camino(m, i)), parada, ...(j < 0 ? [] : vuelta.camino(resto, j).reverse())];
    if (vale(orden)) return orden;
  }
  return null;
}

/** Orden corto para visitar los lugares, saliendo de `inicio` y acabando en `fin` si los hay. */
// shortcut: distancias en línea recta, cambiar si hacen falta horarios o rutas reales
export function ordenarRuta(lugares, inicio = null, fin = null) {
  if (!lugares.length) return [];
  const quedan = [...lugares];
  let actual = inicio;
  if (!actual) {
    const centro = {
      lat: lugares.reduce((s, l) => s + l.lat, 0) / lugares.length,
      lon: lugares.reduce((s, l) => s + l.lon, 0) / lugares.length,
    };
    actual = quedan.reduce((a, b) => (distanciaKm(b, centro) > distanciaKm(a, centro) ? b : a));
  }
  const ruta = [];
  while (quedan.length) {
    const cerca = quedan.reduce((a, b) => (distanciaKm(b, actual) < distanciaKm(a, actual) ? b : a));
    quedan.splice(quedan.indexOf(cerca), 1);
    ruta.push(cerca);
    actual = cerca;
  }
  // 2-opt: invierte tramos mientras la ruta se acorte, para quitar cruces.
  for (let mejora = true; mejora;) {
    mejora = false;
    for (let i = 0; i < ruta.length - 1; i++) {
      for (let j = i + 1; j < ruta.length; j++) {
        const antes = ruta[i - 1] ?? inicio;
        const despues = ruta[j + 1] ?? fin;
        const ahorro = tramo(antes, ruta[i]) + tramo(ruta[j], despues) - tramo(antes, ruta[j]) - tramo(ruta[i], despues);
        if (ahorro > 1e-9) {
          ruta.splice(i, j - i + 1, ...ruta.slice(i, j + 1).reverse());
          mejora = true;
        }
      }
    }
  }
  return ruta;
}

const minutos = (hora) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hora ?? '');
  return m ? m[1] * 60 + Number(m[2]) : null;
};

/** Dónde empieza y acaba el día: el hotel (aunque cambie ese día) o, sin hotel, el aeropuerto. */
export function extremosDelDia(v, dia) {
  const hotel = (d) => v.hoteles.filter((h) => h.desde <= d).reduce((a, b) => (a && a.desde > b.desde ? a : b), null);
  const fin = hotel(dia);
  return {
    inicio: hotel(dia - 1) ?? fin ?? (dia === 1 ? v.ida?.hasta ?? null : null),
    fin: fin ?? (dia === v.dias ? v.vuelta?.desde ?? null : null),
  };
}

const DE = 9 * 60;
const A = 20 * 60;
/**
 * A qué hora se empieza cada día: la salida elegida para ese día o, si no, a las 9 (desayunando en el hotel se puede
 * salir antes). El día de llegada, nunca antes de hora y media después de aterrizar.
 */
export function inicioDelDia(v, dia) {
  const salida = minutos(v.salidas?.[dia]);
  const aterriza = dia === 1 ? minutos(v.ida?.llegada) : null;
  if (aterriza !== null) return Math.max(aterriza + 90, salida ?? 0);
  return salida ?? DE;
}

/** Minutos útiles de cada día: desde que se empieza hasta las 20 y hasta 3 h antes de volver. */
export function minutosUtiles(v) {
  return Array.from({ length: v.dias }, (_, i) => {
    const sale = i === v.dias - 1 ? minutos(v.vuelta?.salida) : null;
    const desde = i === 0 && minutos(v.ida?.llegada) !== null ? Math.max(DE, inicioDelDia(v, 1)) : inicioDelDia(v, i + 1);
    const hasta = sale === null ? A : Math.min(A, sale - 180);
    return Math.max(0, hasta - desde);
  });
}

// Hora típica de comer y de cenar en cada país (minutos desde medianoche): en España se come a las 14 y se cena a las
// 21; en Centroeuropa, a las 12 y a las 18:30. Sin país conocido, a las 13 y a las 19:30.
// shortcut: una hora por país, aproximada; si hace falta afinar, que cada viaje pueda cambiarla.
const HORAS_COMIDA = {
  ES: [840, 1260], GR: [840, 1260], PT: [780, 1200], IT: [780, 1200], FR: [750, 1170], BE: [750, 1140], NL: [750, 1140], LU: [750, 1140],
  GB: [750, 1140], IE: [750, 1140], DE: [720, 1110], AT: [720, 1110], CH: [720, 1110], CZ: [720, 1110], SK: [720, 1110], PL: [720, 1110],
  HU: [720, 1110], SE: [720, 1080], NO: [720, 1080], DK: [720, 1080], FI: [720, 1080], IS: [720, 1080], US: [720, 1110], CA: [720, 1110],
  MX: [870, 1230], AR: [810, 1290], JP: [720, 1140],
};
export function horasDeComer(v) {
  const [comida, cena] = HORAS_COMIDA[v.pais || v.zona?.pais] ?? [780, 1170];
  return { comida, cena };
}
/** Si a esa hora toca comer: desde una hora antes de la de comer hasta hora y media después. */
const aMediodiaEn = (v, h) => {
  const { comida } = horasDeComer(v);
  return h >= comida - 60 && h <= comida + 90;
};

// Los sitios de comer y beber se reparten aparte de las visitas y van a su hora.
const PARA_COMER = ['comida', 'cafe', 'copas', 'cerveceria', 'nocturno'];
const esParaComer = (l) => PARA_COMER.includes(l.tipo);
const centro = (lista) => (lista.length
  ? { lat: lista.reduce((s, l) => s + l.lat, 0) / lista.length, lon: lista.reduce((s, l) => s + l.lon, 0) / lista.length } : null);

/** Día de la semana (0 = domingo) del día n del viaje, o null sin fecha. */
const semanaDe = (v, n) => (v.fecha ? new Date(Date.parse(`${v.fecha}T12:00:00Z`) + (n - 1) * 864e5).getUTCDay() : null);
const cierraEse = (v, l, n) => {
  const semana = semanaDe(v, n);
  return semana !== null && Boolean(l.horario) && horarioDelDia(l.horario, semana)?.length === 0;
};

/**
 * Reparte las visitas entre los días por tiempo y no por número: sigue la ruta y cada día se lleva una parte de las
 * horas (estancia más trayecto) proporcional a las horas libres que tiene.
 */
function repartir(lugares, dias, pesos, inicio = null, largo = 'coche') {
  const ruta = ordenarRuta(lugares, inicio);
  const coste = ruta.map((l, i) => {
    const previo = ruta[i - 1] ?? inicio;
    return (previo ? minutosTramo(previo, l, largo) : 0) + estanciaDe(l);
  });
  const total = coste.reduce((s, c) => s + c, 0) || 1;
  const libre = dias.reduce((s, d) => s + pesos[d - 1], 0);
  const peso = (d) => (libre ? pesos[d - 1] / libre : 1 / dias.length);
  let hecho = 0;
  return ruta.map((l, i) => {
    const mitad = (hecho + coste[i] / 2) / total;
    hecho += coste[i];
    let acumulado = 0;
    const dia = dias.find((d) => (acumulado += peso(d)) > mitad + 1e-9) ?? dias.at(-1);
    return { ...l, dia };
  });
}

/** Lo que cierra el día que le toca pasa al día abierto en el que queda más cerca de lo demás. */
function moverCerrados(v, lugares, dias) {
  for (const l of lugares) {
    if (!cierraEse(v, l, l.dia)) continue;
    const abiertos = dias.filter((d) => d !== l.dia && !cierraEse(v, l, d));
    if (!abiertos.length) continue;
    const lejos = (d) => tramo(l, centro(lugares.filter((x) => x !== l && x.dia === d)));
    l.dia = abiertos.reduce((a, b) => (lejos(b) < lejos(a) ? b : a));
  }
}

// Cada día, como mucho, dos sitios de comer (comida y cena), un café, un bar, una cervecería y un sitio de noche.
const CUPO = { comida: 2, cafe: 1, copas: 1, cerveceria: 1, nocturno: 1 };
/**
 * Lleva cada sitio de comer al día abierto cuyas visitas le quedan más cerca y aún tiene hueco para él.
 * Los que no caben en ningún día se quedan sin día, como alternativas.
 */
function repartirComidas(v, comidas, visitas, dias, hotel) {
  const usados = new Map();
  return comidas.map((l) => {
    const lejos = (d) => tramo(l, centro(visitas.filter((x) => x.dia === d)) ?? hotel);
    const abiertos = dias.filter((d) => !cierraEse(v, l, d));
    const conHueco = (abiertos.length ? abiertos : dias).filter((d) => (usados.get(`${d}${l.tipo}`) ?? 0) < CUPO[l.tipo]);
    if (!conHueco.length) return { ...l, dia: 0 };
    const dia = conHueco.reduce((a, b) => (lejos(b) < lejos(a) ? b : a));
    usados.set(`${dia}${l.tipo}`, (usados.get(`${dia}${l.tipo}`) ?? 0) + 1);
    return { ...l, dia };
  });
}

/** Hora de llegada y salida de cada parada siguiendo la ruta, desde que empieza el día. */
function relojDe(v, dia, lista, inicio) {
  let reloj = inicioDelDia(v, dia);
  return lista.map((l, i) => {
    const previo = lista[i - 1] ?? inicio;
    reloj += previo ? minutosTramo(previo, l, v.movilidad) : 0;
    const llega = empezarEn(v, dia, l, reloj);
    reloj = llega + estanciaDe(l);
    return { llega, sale: reloj };
  });
}

/**
 * Tramos [abre, cierra] en minutos en que un sitio está abierto el día n del viaje, según su horario. null si no se
 * sabe (sin fecha, sin horario, formato que no se entiende) o si cierra ese día: entonces no pone condiciones.
 */
export function aperturaDe(v, n, l) {
  const semana = semanaDe(v, n);
  const rangos = semana === null || !l.horario ? null : horarioDelDia(l.horario, semana);
  if (!rangos?.length) return null;
  const tramos = rangos.map((r) => {
    const [a, b] = r.split('-').map(minutos);
    return [a, b <= a ? b + 1440 : b];
  }).filter(([a, b]) => a !== null && b !== null);
  return tramos.length ? tramos : null;
}

/**
 * Horas fijas de un sitio (un espectáculo, un pase, algo que se mueve) en minutos del día, de menor a mayor.
 * «:00» es cada hora en punto y «:00, :30», cada media hora; «12:00, 18:30», a esas horas. Se pueden mezclar.
 * null si no hay o no se entiende.
 */
export function pasesDe(texto) {
  const trozos = String(texto ?? '').split(/[,;\s]+/).filter(Boolean);
  if (!trozos.length) return null;
  const pases = new Set();
  for (const t of trozos) {
    const cada = /^:([0-5]\d)$/.exec(t);
    const fija = /^([01]?\d|2[0-3])[:.h]([0-5]\d)$/.exec(t);
    if (cada) for (let h = 0; h < 24; h++) pases.add(h * 60 + Number(cada[1]));
    else if (fija) pases.add(Number(fija[1]) * 60 + Number(fija[2]));
    else return null;
  }
  return [...pases].sort((a, b) => a - b);
}

/** El primer pase de `l` a partir de la hora `desde` (en minutos), dentro de lo que abre ese día si se sabe. null si no tiene o ya no quedan. */
export function siguientePase(v, n, l, desde) {
  const pases = pasesDe(l.pases);
  if (!pases) return null;
  const tramos = aperturaDe(v, n, l);
  return pases.find((p) => p >= desde - 1e-9 && (!tramos || tramos.some(([a, b]) => p >= a && p < b))) ?? null;
}

/** A qué hora se empieza la visita llegando a `llega`: si aún no ha abierto ese día, cuando abra; si tiene horas fijas, en el siguiente pase. */
function empezarEn(v, n, l, llega) {
  const luego = (aperturaDe(v, n, l) ?? []).filter(([a, b]) => llega < a && b > a).sort((x, y) => x[0] - y[0])[0];
  const dentro = (aperturaDe(v, n, l) ?? []).some(([a, b]) => llega >= a && llega < b);
  const empieza = !dentro && luego ? luego[0] : llega;
  return siguientePase(v, n, l, empieza) ?? empieza;
}

/**
 * El orden más corto para pasar por todos los lugares de `inicio` a `fin`, empezando a la hora `empieza`, que respeta
 * los horarios: se espera si se llega antes de que abra y hay que poder acabar la visita antes de que cierre.
 * `franja(l)` da, si hace falta, entre qué horas empezar esa visita ([desde, hasta]: comer a mediodía, el mirador al
 * atardecer); también se puede esperar a que empiece.
 * Se busca por programación dinámica sobre los subconjuntos, guardando para cada uno las opciones que no son peores en
 * distancia y en hora a la vez. Esperar cuenta como 1 km por hora para no perder la tarde en una puerta.
 * null si no hay forma de cumplirlo todo o hay demasiados lugares.
 */
export function rutaConHoras(lugares, { v, dia, inicio = null, fin = null, empieza, franja = () => null, pausa = 0 }) {
  const n = lugares.length;
  if (!n || n > EXACTO + 1) return null;
  const ventanas = lugares.map((l) => aperturaDe(v, dia, l));
  // `pausa`: los minutos para comer que la agenda añade tras la primera visita que acaba a partir de media hora después
  // de la hora de comer del país (13:30 sin país), si el día no tiene sitio para comer.
  const [[, desdeComer]] = franjas(horasDeComer(v));
  const visitar = (i, llega) => {
    const l = lugares[i];
    const dura = estanciaDe(l);
    const tramos = ventanas[i] ?? [[-Infinity, Infinity]];
    const [desde, hasta] = franja(l) ?? [-Infinity, Infinity];
    const conPases = pasesDe(l.pases);
    for (const [a, b] of tramos) {
      const pronto = Math.max(llega, a, desde);
      // Con horas fijas, se empieza en el siguiente pase; si ya no queda ninguno ese día, no se puede.
      const empiezo = conPases ? conPases.find((p) => p >= pronto - 1e-9) ?? Infinity : pronto;
      if (empiezo + dura <= b && empiezo <= hasta) {
        const sale = empiezo + dura;
        return { empiezo, espera: empiezo - llega, sale: pausa && sale >= desdeComer && llegaAntesDeComer(llega) ? sale + pausa : sale };
      }
    }
    return null;
  };
  // Si aún no se ha hecho la pausa: se sale de la visita anterior antes de la hora de comer.
  let salidaPrevia = null;
  const llegaAntesDeComer = () => salidaPrevia === null || salidaPrevia < desdeComer;
  const M = 1 << n;
  const estados = new Array(M * n);
  const meter = (clave, nueva) => {
    const lista = estados[clave] ?? (estados[clave] = []);
    if (lista.some((x) => x.coste <= nueva.coste + 1e-9 && x.hora <= nueva.hora)) return;
    estados[clave] = [...lista.filter((x) => !(nueva.coste <= x.coste + 1e-9 && nueva.hora <= x.hora)), nueva].slice(-6);
  };
  for (let i = 0; i < n; i++) {
    salidaPrevia = null;
    const r = visitar(i, empieza + (inicio ? minutosTramo(inicio, lugares[i], v.movilidad) : 0));
    if (r) meter((1 << i) * n + i, { coste: tramo(inicio, lugares[i]) + r.espera / 60, hora: r.sale, i, previa: null });
  }
  for (let m = 1; m < M; m++) {
    for (let i = 0; i < n; i++) {
      for (const e of estados[m * n + i] ?? []) {
        for (let j = 0; j < n; j++) {
          if (m & (1 << j)) continue;
          salidaPrevia = e.hora;
          const r = visitar(j, e.hora + minutosTramo(lugares[i], lugares[j], v.movilidad));
          if (r) meter((m | (1 << j)) * n + j, { coste: e.coste + distanciaKm(lugares[i], lugares[j]) + r.espera / 60, hora: r.sale, i: j, previa: e });
        }
      }
    }
  }
  let mejor = null;
  for (let i = 0; i < n; i++) {
    for (const e of estados[(M - 1) * n + i] ?? []) {
      const total = e.coste + tramo(lugares[i], fin);
      if (!mejor || total < mejor.total - 1e-9 || (Math.abs(total - mejor.total) < 1e-9 && e.hora < mejor.e.hora)) mejor = { total, e };
    }
  }
  if (!mejor) return null;
  const orden = [];
  for (let e = mejor.e; e; e = e.previa) orden.unshift(lugares[e.i]);
  return orden;
}

/**
 * Orden de un día: el café a primera hora, las visitas en ruta corta, la comida a mediodía (antes de una visita
 * larga que se coma la hora), los miradores hacia el atardecer, la cena después, luego bares y cervecerías y la noche lo último.
 * `puesta` es la hora local de la puesta de sol en minutos; sin ella, los miradores van al final de la tarde.
 */
function ordenarDia(v, dia, lugares, puesta = null) {
  const { inicio, fin } = extremosDelDia(v, dia);
  const de = (tipo) => lugares.filter((l) => l.tipo === tipo);
  const sueltas = lugares.filter((l) => !esParaComer(l) && l.tipo !== 'mirador');
  const comidas = de('comida').filter((l) => turnoDe(l) !== 'desayuno');
  const empieza = inicioDelDia(v, dia);
  const aComer = (h) => aMediodiaEn(v, h);
  // Los cafés, a primera hora camino de las visitas.
  const cafes = ordenarRuta([...de('cafe'), ...de('comida').filter((l) => turnoDe(l) === 'desayuno')], inicio, centro(sueltas) ?? fin);
  const salida = cafes.at(-1) ?? inicio;

  /**
   * Un día posible eligiendo qué sitio es la comida (`comer`, o ninguno); los demás sitios de comer son cenas.
   * Las visitas se ordenan sabiendo dónde se empieza (el café) y dónde se acaba (la cena): así la ruta no da la
   * vuelta al hotel para luego cruzar hasta el restaurante. La comida va donde menos desvía, a hora de comer.
   */
  const miradores = de('mirador');
  const conHoras = [...sueltas, ...comidas, ...miradores].some((l) => aperturaDe(v, dia, l) || pasesDe(l.pases)) || (puesta !== null && miradores.length > 0);
  const probar = (comer) => {
    const cenas = comidas.filter((x) => x !== comer);
    const meta = cenas.length ? ordenarRuta(cenas, centro(sueltas) ?? salida, fin)[0] : fin;
    // Con horarios: el orden más corto que los cumple, con la comida a mediodía y los miradores hacia la puesta.
    if (conHoras) {
      const conPuesta = puesta !== null;
      const medio = [...sueltas, ...(comer ? [comer] : []), ...(conPuesta ? miradores : [])];
      const reloj = relojDe(v, dia, cafes, inicio);
      const franja = (l) => (l === comer ? [12 * 60, 14 * 60 + 30] : l.tipo === 'mirador' && conPuesta ? [puesta - 90, puesta - 30] : null);
      const orden = rutaConHoras(medio, { v, dia, inicio: salida, fin: meta, empieza: reloj.at(-1)?.sale ?? empieza, franja, pausa: comer ? 0 : franjas(horasDeComer(v))[0][3] });
      if (orden) {
        const r = [...cafes, ...orden];
        const conCenas = ordenarRuta(cenas, r.at(-1) ?? inicio, fin);
        return [{ ruta: r, cenas, km: largo([inicio, ...r, ...conCenas, fin].filter(Boolean)), conMiradores: conPuesta }];
      }
    }
    const opciones = [];
    // El orden más corto con la comida dentro, llegando a comer a su hora.
    if (comer) {
      const aSuHora = (orden) => {
        const ruta = [...cafes, ...orden];
        return aComer(relojDe(v, dia, ruta, inicio)[ruta.indexOf(comer)].llega);
      };
      const orden = rutaConParada(sueltas, comer, salida, meta, aSuHora);
      if (orden) opciones.push([...cafes, ...orden]);
    }
    // O con las visitas en orden óptimo y la comida metida en el hueco que menos desvía a hora de comer.
    const ruta = [...cafes, ...rutaCorta(sueltas, salida, meta)];
    if (comer) {
      const horas = relojDe(v, dia, ruta, inicio);
      const horaEn = (k) => (k ? horas[k - 1].sale : empieza);
      const { comida: aLas } = horasDeComer(v);
      let hueco = horas.findIndex((h) => h.llega >= aLas || (h.llega >= aLas - 60 && h.sale > aLas + 90));
      if (hueco === -1) hueco = ruta.length;
      const huecos = Array.from({ length: ruta.length + 1 }, (_, k) => k).filter((k) => k >= cafes.length && aComer(horaEn(k)));
      if (!huecos.length) huecos.push(Math.max(hueco, cafes.length));
      const desvio = (k) => {
        const [antes, despues] = [ruta[k - 1] ?? inicio, ruta[k] ?? meta];
        return tramo(antes, comer) + tramo(comer, despues) - tramo(antes, despues);
      };
      ruta.splice(huecos.reduce((a, b) => (desvio(b) < desvio(a) - 1e-9 ? b : a)), 0, comer);
    }
    opciones.push(ruta);
    return opciones.map((r) => {
      const conCenas = ordenarRuta(cenas, r.at(-1) ?? inicio, fin);
      return { ruta: r, cenas, km: largo([inicio, ...r, ...conCenas, fin].filter(Boolean)) };
    });
  };
  // Lo marcado como comida o como cena se respeta; lo demás se decide por la ruta.
  const paraComer = comidas.filter((x) => turnoDe(x) === 'comida');
  const candidatos = paraComer.length ? paraComer : comidas.filter((x) => turnoDe(x) !== 'cena');
  const mejor = (candidatos.length ? candidatos : [null]).flatMap(probar).reduce((a, b) => (b.km < a.km - 1e-9 ? b : a));
  const { ruta, cenas } = mejor;
  if (miradores.length && !mejor.conMiradores) {
    // Lo más tarde posible llegando al menos media hora antes de la puesta, si se sabe; si no, al final de la tarde.
    // Nunca antes de la comida, para no retrasarla.
    const reloj = relojDe(v, dia, ruta, inicio);
    const horas = [...reloj.map((h) => h.llega), reloj.at(-1)?.sale ?? DE];
    const ultimo = horas.findLastIndex((h) => h <= puesta - 30);
    const sitio = puesta === null ? ruta.length : Math.max(ultimo, ruta.findIndex((l) => l.tipo === 'comida') + 1);
    ruta.splice(sitio, 0, ...ordenarRuta(miradores, ruta[sitio - 1] ?? inicio, ruta[sitio] ?? fin));
  }
  ruta.push(...ordenarRuta(cenas, ruta.at(-1) ?? inicio, fin));
  ruta.push(...ordenarRuta([...de('copas'), ...de('cerveceria')], ruta.at(-1) ?? inicio, fin));
  return [...ruta, ...ordenarRuta(de('nocturno'), ruta.at(-1) ?? inicio, fin)];
}

/**
 * Si un sitio de comer es para comer a mediodía o para cenar: lo elegido al editarlo o, si no, lo que diga el principio
 * de su nota («Cena…», «Comida…»). Vacío si da igual.
 */
export function turnoDe(l) {
  if (TURNOS.includes(l.turno)) return l.turno;
  const nota = sinAcentos(l.nota ?? '').trim();
  if (/^(desayuno|desayunar)\b/.test(nota)) return 'desayuno';
  if (/^(cena|cenar)\b/.test(nota)) return 'cena';
  return /^(comida|comer|almuerzo)\b/.test(nota) ? 'comida' : '';
}
export const TURNOS = ['desayuno', 'comida', 'cena'];
/** Para qué es un sitio de comer o un café: su turno, y un café sin turno es para desayunar. Vacío si no es de eso. */
const turnoDeComer = (l) => (l.tipo === 'comida' || l.tipo === 'cafe' ? turnoDe(l) || (l.tipo === 'cafe' ? 'desayuno' : '') : '');

/** Ordena las paradas dentro de cada día sin cambiar ninguna de día; las que no tienen día quedan igual. */
export function ordenarDias(v, { puesta = () => null } = {}) {
  const dias = Array.from({ length: v.dias }, (_, i) => i + 1).flatMap((d) => ordenarDia(v, d, v.lugares.filter((l) => l.dia === d), puesta(d)));
  return [...dias, ...v.lugares.filter((l) => !l.dia)];
}

/**
 * Mete cada lugar marcado de «Sin día» en el día y el sitio de la ruta donde menos se desvía, sin cambiar el día ni
 * el orden de lo demás. Los sitios de comer van a su hora (el café al empezar, la comida a mediodía o la cena al
 * final) y los de copas o de noche, al final. Los días sin tiempo libre solo se usan si no hay otros.
 */
export function meterMarcados(v) {
  const lugares = [...v.lugares];
  const todos = Array.from({ length: v.dias }, (_, i) => i + 1);
  const pesos = minutosUtiles(v);
  const conTiempo = todos.filter((d) => pesos[d - 1] > 0);
  const dias = conTiempo.length ? conTiempo : todos;
  for (const l of v.lugares.filter((x) => !x.dia && x.organizar)) {
    let mejor = null;
    const turno = turnoDeComer(l);
    for (const d of dias) {
      const paradas = lugares.filter((x) => x.dia === d);
      const { inicio, fin } = extremosDelDia(v, d);
      // Para desayunar, comer o cenar: si ese día ya hay sitio para eso, se cambia por él (y no se suma otro).
      const viejo = turno && l.tipo === 'comida' || turno === 'desayuno' ? paradas.find((x) => turnoDeComer(x) === turno) : null;
      if (viejo) {
        const k = paradas.indexOf(viejo);
        const [antes, despues] = [paradas[k - 1] ?? inicio, paradas[k + 1] ?? fin];
        const coste = tramo(antes, l) + tramo(l, despues) - tramo(antes, viejo) - tramo(viejo, despues);
        if (!mejor || coste < mejor.coste - 1e-9) mejor = { coste, d, k, paradas, viejo };
        continue;
      }
      const horas = relojDe(v, d, paradas, inicio);
      const aAlguienHora = (k) => (k ? horas[k - 1].sale : (horas[0]?.llega ?? DE));
      const vale = (k) => {
        if (l.tipo === 'cafe' || turno === 'desayuno') return k === 0;
        if (['copas', 'cerveceria', 'nocturno'].includes(l.tipo)) return k === paradas.length;
        if (l.tipo !== 'comida') return true;
        const aMediodia = aMediodiaEn(v, aAlguienHora(k));
        return turno === 'comida' ? aMediodia : turno === 'cena' ? k === paradas.length : aMediodia || k === paradas.length;
      };
      for (let k = 0; k <= paradas.length; k++) {
        if (!vale(k)) continue;
        const [antes, despues] = [paradas[k - 1] ?? inicio, paradas[k] ?? fin];
        const coste = antes && despues ? tramo(antes, l) + tramo(l, despues) - tramo(antes, despues)
          : antes || despues ? tramo(antes ?? despues, l) : Infinity;
        if (!mejor || coste < mejor.coste - 1e-9) mejor = { coste, d, k, paradas };
      }
    }
    lugares.splice(lugares.indexOf(l), 1);
    const { organizar: _, ...limpio } = l;
    if (mejor?.viejo) {
      // Ocupa el sitio del que había; ese pasa a «Sin día» como alternativa.
      const i = lugares.indexOf(mejor.viejo);
      const { organizar: __, ...apartado } = mejor.viejo;
      lugares.splice(i, 1, { ...limpio, dia: mejor.d });
      lugares.push({ ...apartado, dia: 0 });
      continue;
    }
    // Sin hueco a su hora en ningún día (o sin días con tiempo), va al final del primero.
    const { d, k, paradas } = mejor ?? { d: dias[0], k: Infinity, paradas: lugares.filter((x) => x.dia === dias[0]) };
    const siguiente = paradas[k];
    const sitio = siguiente ? lugares.indexOf(siguiente) : paradas.length ? lugares.indexOf(paradas.at(-1)) + 1 : lugares.length;
    lugares.splice(sitio, 0, { ...limpio, dia: d });
  }
  return lugares;
}

/**
 * Asigna día y orden a los lugares: por hoteles, por las horas que ocupa cada visita y las libres de cada día,
 * evitando los días que cierran, y con los sitios de comer a su hora. `puesta(dia)` da la hora local de la puesta
 * de sol de cada día, si se sabe, para llevar los miradores al atardecer.
 * De los que no tienen día solo se reparten los marcados para organizar; los demás se quedan como alternativas.
 * Con `todos`, se reparten todos (al empezar el viaje, cuando aún no hay nada repartido).
 * Con `dias`, solo se reparten y ordenan esos días: lo de los demás se queda tal cual, en su día y en su orden.
 */
export function organizar(v, { puesta = () => null, todos = false, dias = null } = {}) {
  const fijos = dias ? v.lugares.filter((l) => l.dia && !dias.includes(l.dia)) : [];
  const alternativas = todos ? [] : v.lugares.filter((l) => !l.dia && !l.organizar);
  const repartidos = organizarLista({ ...v, lugares: v.lugares.filter((l) => !alternativas.includes(l) && !fijos.includes(l)) }, puesta, dias)
    // Ya repartido, deja de estar marcado: si vuelve a «Sin día», vuelve como alternativa.
    .map(({ organizar: _, ...l }) => l);
  return [...fijos, ...repartidos, ...alternativas];
}

function organizarLista(v, puesta, elegidos = null) {
  const dias = elegidos ?? Array.from({ length: v.dias }, (_, i) => i + 1);
  const pesos = minutosUtiles(v);
  // Con hoteles en ciudades distintas, cada lugar va a los días del hotel más cercano.
  const bases = [];
  for (const d of dias) {
    const { fin } = extremosDelDia({ ...v, vuelta: null }, d);
    const ultima = bases.at(-1);
    if (ultima && (!fin || !ultima.hotel || distanciaKm(fin, ultima.hotel) < 30)) {
      ultima.dias.push(d);
      ultima.hotel ??= fin;
    } else bases.push({ hotel: fin, dias: [d] });
  }
  const masCerca = (l) => bases.reduce((a, b) => (tramo(l, b.hotel) < tramo(l, a.hotel) ? b : a));
  const asignados = bases.flatMap((base) => {
    const suyos = v.lugares.filter((l) => masCerca(l) === base);
    // Los días sin tiempo libre (llegar de noche, volver de mañana) solo se usan si no hay otros.
    const conTiempo = base.dias.filter((d) => pesos[d - 1] > 0);
    const utiles = conTiempo.length ? conTiempo : base.dias;
    const visitas = repartir(suyos.filter((l) => !esParaComer(l)), base.dias, pesos, base.hotel, v.movilidad);
    moverCerrados(v, visitas, utiles);
    return [...visitas, ...repartirComidas(v, suyos.filter(esParaComer), visitas, utiles, base.hotel)];
  });
  return [...dias.flatMap((d) => ordenarDia(v, d, asignados.filter((l) => l.dia === d), puesta(d))), ...asignados.filter((l) => !l.dia)];
}

const dosCifras = (n) => String(n).padStart(2, '0');
/** Hora local de llegada aproximada: vuelo a 810 km/h más 35 minutos, y el cambio de huso. */
export function estimarLlegada(salida, km, desfaseOrigen, desfaseDestino) {
  const m = minutos(salida);
  if (m === null) return null;
  const total = Math.round((m + km / 13.5 + 35 + desfaseDestino - desfaseOrigen) / 5) * 5;
  const dia = ((total % 1440) + 1440) % 1440;
  return { hora: `${dosCifras(Math.floor(dia / 60))}:${dosCifras(dia % 60)}`, masDias: Math.floor(total / 1440) };
}

const A_PIE_KM = 2;
/** Parte la ruta en tramos seguidos en coche o andando: se anda cuando el salto en línea recta es corto. */
// shortcut: no cuenta con volver a por el coche después de andar; cada tramo en coche sale de donde se está
export function tramosRuta(puntos, largo = 'coche') {
  const tramos = [];
  for (let i = 1; i < puntos.length; i++) {
    const modo = distanciaKm(puntos[i - 1], puntos[i]) < A_PIE_KM ? 'pie' : largo;
    const ultimo = tramos.at(-1);
    if (ultimo?.modo === modo) ultimo.puntos.push(puntos[i]);
    else tramos.push({ modo, puntos: [puntos[i - 1], puntos[i]] });
  }
  return tramos;
}

/** Identifica una ruta por sus puntos, redondeados a unos 10 m. */
export const claveRuta = (puntos) => puntos.map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join(';');

/** Línea de OSRM (polilínea de Google con 5 decimales) como [lon, lat]. */
export function decodificarPolilinea(texto, precision = 5) {
  const puntos = [];
  let lat = 0;
  let lon = 0;
  for (let i = 0; i < texto.length;) {
    for (const eje of [0, 1]) {
      let valor = 0;
      let desplazar = 0;
      let byte;
      do {
        byte = texto.charCodeAt(i++) - 63;
        valor |= (byte & 0x1f) << desplazar;
        desplazar += 5;
      } while (byte >= 0x20);
      const delta = valor & 1 ? ~(valor >> 1) : valor >> 1;
      if (eje) lon += delta; else lat += delta;
    }
    puntos.push([lon / 10 ** precision, lat / 10 ** precision]);
  }
  return puntos;
}

export const duracion = (min) => (min < 60 ? `${Math.max(1, Math.round(min))} min` : `${Math.floor(min / 60)} h ${dosCifras(Math.round(min % 60))}`);

const DIAS_OSM = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const SELECTOR = /^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?(?:,(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)*)(?:\s+|$)/;

function incluyeDia(selector, dia) {
  return selector.split(',').some((trozo) => {
    const [a, b = a] = trozo.split('-').map((d) => DIAS_OSM.indexOf(d));
    return a <= b ? dia >= a && dia <= b : dia >= a || dia <= b;
  });
}

/**
 * Horas de apertura de un día de la semana (0 = domingo) según la etiqueta opening_hours de OpenStreetMap.
 * Devuelve [] si cierra y null si el formato es de los que no se entienden (meses, festivos, amanecer…).
 */
export function horarioDelDia(etiqueta, dia) {
  const limpia = etiqueta.trim();
  if (limpia === '24/7') return ['00:00-24:00'];
  let resultado = null;
  let entendidas = 0;
  for (const regla of limpia.split(';').map((r) => r.trim()).filter(Boolean)) {
    if (/^PH\b/.test(regla)) continue;
    const selector = SELECTOR.exec(regla);
    const horas = selector ? regla.slice(selector[0].length).trim() : regla;
    const cierra = /^(off|closed)$/i.test(horas);
    const tramos = horas.split(',').map((h) => h.trim());
    if (!cierra && !tramos.every((h) => /^\d{2}:\d{2}-\d{2}:\d{2}\+?$/.test(h))) return null;
    entendidas++;
    if (selector && !incluyeDia(selector[1], dia)) continue;
    resultado = cierra ? [] : tramos.map((h) => h.replace('+', ''));
  }
  return entendidas ? resultado ?? [] : null;
}

/**
 * Si al llegar a una parada aún no ha abierto, ya ha cerrado o cierra en menos de una hora.
 * `rangos` son las horas de ese día (de horarioDelDia) y `llega`, la hora de llegada en minutos.
 */
export function avisoHorario(rangos, llega) {
  if (!rangos?.length) return null;
  const tramos = rangos.map((r) => {
    const [a, b] = r.split('-').map(minutos);
    return [a, b <= a ? b + 1440 : b];
  }).filter(([a, b]) => a !== null && b !== null);
  if (!tramos.length) return null;
  const dentro = tramos.find(([a, b]) => llega >= a && llega < b);
  if (dentro) return dentro[1] - llega < 60 ? { tipo: 'justo', cierra: dentro[1] } : null;
  const luego = tramos.filter(([a]) => a > llega).sort((x, y) => x[0] - y[0])[0];
  return luego ? { tipo: 'antes', abre: luego[0] } : { tipo: 'cerrado', cierra: Math.max(...tramos.map(([, b]) => b)) };
}

const TIEMPOS = [
  [[0], '☀️', 'despejado'], [[1, 2], '🌤️', 'algo nuboso'], [[3], '☁️', 'nublado'], [[45, 48], '🌫️', 'niebla'],
  [[51, 53, 55, 56, 57], '🌦️', 'llovizna'], [[61, 63, 65, 66, 67], '🌧️', 'lluvia'], [[71, 73, 75, 77], '❄️', 'nieve'],
  [[80, 81, 82], '🌦️', 'chubascos'], [[85, 86], '🌨️', 'chubascos de nieve'], [[95, 96, 99], '⛈️', 'tormenta'],
];
/** Icono y palabra para un código del tiempo de la OMM. */
export function tiempoDe(codigo) {
  const [, icono, nombre] = TIEMPOS.find(([codigos]) => codigos.includes(codigo)) ?? [[], '🌡️', ''];
  return { icono, nombre };
}

/** Bandera emoji de un código de país ISO de dos letras. */
export const bandera = (pais) => (/^[A-Z]{2}$/.test(pais ?? '') ? String.fromCodePoint(...[...pais].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '');

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const desdeBase64url = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const pasar = async (bytes, flujo) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(flujo)).arrayBuffer());

const vacio = (x) => x === '' || x === null || x === undefined || x === 0 || x === false
  || (Array.isArray(x) && !x.length) || (typeof x === 'object' && !Array.isArray(x) && !Object.keys(x).length);
/** Quita lo vacío o por defecto (al validar vuelve) y deja las coordenadas en 5 decimales, más de un metro de precisión. */
const compactar = (x) => {
  if (Array.isArray(x)) return x.map(compactar);
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, compactar(v)]).filter(([, v]) => !vacio(v)));
  return typeof x === 'number' ? Math.round(x * 1e5) / 1e5 : x;
};

/**
 * Viaje comprimido para ir en un enlace. Se queda fuera lo que se puede volver a calcular o buscar: fotos,
 * horarios, identificadores internos y la categoría cuando coincide con la que sale del nombre.
 * `origen` es el viaje del que salió la primera copia, para reconocerlo si se vuelve a compartir.
 */
export async function empaquetar(viaje) {
  const { id, historial, ...resto } = viaje;
  const ligero = compactar({
    ...resto,
    origen: viaje.origen || id,
    lugares: viaje.lugares.map(({ id: _, foto, autoria, horario, tipo, ...l }) => ({
      ...l, tipo: tipo === adivinarCategoria(`${l.nombre} ${l.direccion ?? ''}`) ? '' : tipo,
    })),
    consejos: viaje.consejos?.map(({ id: _, ...c }) => c),
  });
  return base64url(await pasar(new TextEncoder().encode(JSON.stringify(ligero)), new CompressionStream('deflate-raw')));
}

/** El viaje de un enlace, ya validado y con identificador nuevo; lanza un error si el enlace está roto. */
export async function desempaquetar(texto) {
  let datos;
  try {
    datos = JSON.parse(new TextDecoder().decode(await pasar(desdeBase64url(texto), new DecompressionStream('deflate-raw'))));
  } catch {
    throw new Error('El enlace del viaje está incompleto o roto.');
  }
  return validarViajes({ viajes: [datos] })[0];
}

const par = (p) => `${p.lat},${p.lon}`;
export function enlaceLugar(app, l, destino) {
  // Con la calle, Google abre ese local; con solo la ciudad, en las cadenas sale una lista de todos.
  const donde = (l.direccion ?? '').split(',').length >= 3 ? l.direccion : destino;
  if (app === 'google') return `https://www.google.com/maps/search/?${new URLSearchParams({ api: 1, query: `${l.nombre}, ${donde}` })}`;
  if (app === 'waze') return `https://waze.com/ul?${new URLSearchParams({ ll: par(l), q: l.nombre })}`;
  return `https://maps.apple.com/?${new URLSearchParams({ q: `${l.nombre}, ${destino.split(',')[0]}`, sll: par(l) })}`;
}

/** Enlaces con la ruta: uno por tramo en coche o a pie, y más si pasa de las 9 paradas intermedias que admite Google. */
const MODO_MAPAS = { pie: 'walking', coche: 'driving', publico: 'transit' };
/** Enlace para ir de `a` a `b` de una forma concreta (pie, coche o publico). Waze solo guía en coche: lo demás, Google Maps. */
export function enlaceTrayecto(app, a, b, modo) {
  if (app === 'waze' && modo === 'coche') return `https://waze.com/ul?ll=${par(b)}&navigate=yes`;
  return enlacesTramo(app === 'waze' ? 'google' : app, [a, b], MODO_MAPAS[modo])[0];
}

/**
 * Trayectos entre el aeropuerto y el hotel, que van aparte de la ruta de cada día: al llegar, del aeropuerto de llegada
 * al primer hotel; al volver, del último hotel al aeropuerto de salida (la víspera si hay que salir de madrugada antes de las 0:00).
 */
export function traslados(v) {
  const lista = [];
  const hotelDe = (p) => (p && !p.iata ? p : null);
  const primero = hotelDe(extremosDelDia(v, 1).fin);
  if (v.ida?.hasta && primero && distanciaKm(v.ida.hasta, primero) > 0.3) {
    lista.push({ id: 'llegada', dia: 1, desde: v.ida.hasta, hasta: primero });
  }
  const { inicio, fin } = extremosDelDia(v, v.dias);
  const ultimo = hotelDe(v.dias > 1 ? inicio : fin) ?? hotelDe(fin);
  if (v.vuelta?.desde && ultimo && distanciaKm(ultimo, v.vuelta.desde) > 0.3) {
    const antes = salidaAeropuerto(v)?.anterior && v.dias > 1;
    lista.push({ id: 'salida', dia: antes ? v.dias - 1 : v.dias, desde: ultimo, hasta: v.vuelta.desde });
  }
  return lista;
}

export function enlacesRuta(app, puntos, largo = 'coche') {
  return tramosRuta(puntos, largo).flatMap((t) => enlacesTramo(app, t.puntos, MODO_MAPAS[t.modo])
    .map((href) => ({ href, modo: t.modo })));
}

function enlacesTramo(app, puntos, modo) {
  // Waze solo guía en coche y hacia un destino: un enlace por parada, y los tramos a pie van a Google Maps.
  if (app === 'waze' && modo === 'driving') return puntos.slice(1).map((p) => `https://waze.com/ul?ll=${par(p)}&navigate=yes`);
  if (app === 'waze') return enlacesTramo('google', puntos, modo);
  // En transporte público los mapas no admiten paradas intermedias: un enlace por trayecto.
  if (modo === 'transit' && puntos.length > 2) return puntos.slice(1).flatMap((p, i) => enlacesTramo(app, [puntos[i], p], modo));
  const enlaces = [];
  for (let i = 0; i < puntos.length - 1; i += 10) {
    const trozo = puntos.slice(i, i + 11);
    const paradas = trozo.slice(1, -1).map(par);
    if (app === 'google') {
      const q = new URLSearchParams({ api: 1, origin: par(trozo[0]), destination: par(trozo.at(-1)), travelmode: modo });
      if (paradas.length) q.set('waypoints', paradas.join('|'));
      enlaces.push(`https://www.google.com/maps/dir/?${q}`);
    } else {
      const q = new URLSearchParams({ source: par(trozo[0]), destination: par(trozo.at(-1)), mode: modo });
      paradas.forEach((p) => q.append('waypoint', p));
      enlaces.push(`https://maps.apple.com/directions?${q}`);
    }
  }
  return enlaces;
}

/** Miniatura de Wikimedia del ancho pedido (de los tamaños que ya tiene hechos: 120, 250, 330, 500…). */
export const fotoDe = (url, ancho) => url.replace(/\/(\d+)px-([^/]+)$/, `/${ancho}px-$2`);

/**
 * De dónde sacar la foto de un sitio de OpenStreetMap: un archivo de Wikimedia Commons (de `wikimedia_commons` o de
 * `image` si apunta a Commons) o su ficha de Wikidata. Las fotos de otras webs no valen: no se pueden pedir reducidas.
 */
export function fotoOsm(tags = {}) {
  const limpio = (n) => {
    try { return decodeURIComponent(n).replace(/_/g, ' ').trim(); } catch { return n.replace(/_/g, ' ').trim(); }
  };
  const deUrl = (v = '') => {
    const t = v.trim();
    let m = /^(?:File|Image|Archivo):(.+\.\w{3,4})$/i.exec(t);
    if (m) return limpio(m[1]);
    m = /^https?:\/\/commons\.(?:m\.)?wikimedia\.org\/wiki\/(?:File|Image|Archivo):([^?#]+)/i.exec(t);
    if (m) return limpio(m[1]);
    // upload.wikimedia.org/wikipedia/commons/a/ab/X.jpg y su miniatura …/thumb/a/ab/X.jpg/330px-X.jpg
    m = /^https?:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/i.exec(t);
    return m ? limpio(m[1]) : '';
  };
  const archivo = deUrl(tags.wikimedia_commons) || deUrl(tags.image);
  const wikidata = /^Q\d+$/.test(tags.wikidata ?? '') ? tags.wikidata : '';
  return { archivo, wikidata };
}

/**
 * Si un sitio encontrado (en Ideas o al añadir) es uno que ya está en el viaje: la misma foto, o cerca y con un nombre
 * parecido (aunque cambie la terminación). Así «Museo Nacional» de las ideas reconoce el «Národní muzeum» guardado.
 */
export function mismoSitio(a, b) {
  if (a.foto && b.foto && fotoDe(a.foto, 330) === fotoDe(b.foto, 330)) return true;
  return distanciaKm(a, b) < 0.5 && parecidoFlexible(a.nombre ?? '', b.nombre ?? '') >= 0.5;
}

export const enlaceSeguro = (url) => (/^https?:\/\/\S+$/i.test(url ?? '') ? url : '');

const texto = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const urlDe = (url, hosts) => (hosts.some((h) => url.startsWith(`https://${h}/`)) ? url : '');
export const diasValidos = (v) => Math.min(30, Math.max(1, Math.trunc(Number(v)) || 1));

function zonaValida(z) {
  const bien = Number.isFinite(z?.lat) && Number.isFinite(z?.lon) && z.radio > 0 && z.radio <= 1500;
  return bien ? { lat: z.lat, lon: z.lon, radio: z.radio, pais: /^[A-Z]{2}$/.test(z.pais) ? z.pais : '' } : null;
}

const coordenadas = (p) => Number.isFinite(p?.lat) && Math.abs(p.lat) <= 90 && Number.isFinite(p?.lon) && Math.abs(p.lon) <= 180;
const horaValida = (h) => (minutos(h) === null ? '' : h);
const NOTA = 5000;

function aeropuertoValido(a) {
  return coordenadas(a) ? { iata: texto(a.iata, 4), nombre: texto(a.nombre), ciudad: texto(a.ciudad), lat: a.lat, lon: a.lon } : null;
}
function vueloValido(v) {
  if (!v || typeof v !== 'object') return null;
  return {
    numero: texto(v.numero, 10), aerolinea: texto(v.aerolinea), salida: horaValida(v.salida), llegada: horaValida(v.llegada),
    estimada: v.estimada === true, desde: aeropuertoValido(v.desde), hasta: aeropuertoValido(v.hasta),
  };
}
function notasValidas(notas) {
  return Object.fromEntries(Object.entries(notas && typeof notas === 'object' ? notas : {})
    .filter(([d, n]) => /^\d{1,2}$/.test(d) && typeof n === 'string' && n).map(([d, n]) => [d, n.slice(0, NOTA)]));
}

const sinAcentos = (t) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/** Pasos para convertir una palabra en otra, cortando en cuanto pasa de `tope`. */
function distancia(a, b, tope) {
  if (Math.abs(a.length - b.length) > tope) return tope + 1;
  let fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    for (let j = 1; j <= b.length; j++) nueva[j] = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + (a[i - 1] !== b[j - 1]));
    if (Math.min(...nueva) > tope) return tope + 1;
    fila = nueva;
  }
  return fila[b.length];
}

/** Si el texto encaja con la búsqueda aunque falten acentos, haya erratas o palabras a medias. */
export function coincide(busqueda, texto) {
  const buscadas = sinAcentos(busqueda).match(/[\p{L}\p{N}]+/gu) ?? [];
  const palabrasTexto = sinAcentos(texto).match(/[\p{L}\p{N}]+/gu) ?? [];
  return buscadas.every((b) => {
    const tope = b.length >= 8 ? 2 : b.length >= 4 ? 1 : 0;
    return palabrasTexto.some((p) => p.startsWith(b) || (tope && distancia(b, p.slice(0, b.length + tope), tope) <= tope));
  });
}

export const CATEGORIAS = [
  { id: 'monumento', nombre: 'Monumentos', icono: '🏛️' },
  { id: 'iglesia', nombre: 'Iglesias', icono: '⛪' },
  { id: 'museo', nombre: 'Museos', icono: '🖼️' },
  { id: 'mirador', nombre: 'Miradores', icono: '🌄' },
  { id: 'naturaleza', nombre: 'Parques y playas', icono: '🌳' },
  { id: 'mercado', nombre: 'Mercados', icono: '🧺' },
  { id: 'compras', nombre: 'Tiendas', icono: '🛍️' },
  { id: 'comida', nombre: 'Restaurantes', icono: '🍽️' },
  { id: 'cafe', nombre: 'Cafeterías', icono: '☕' },
  { id: 'helado', nombre: 'Helados', icono: '🍦' },
  { id: 'copas', nombre: 'Bares', icono: '🍸' },
  { id: 'cerveceria', nombre: 'Cervecerías', icono: '🍺' },
  { id: 'nocturno', nombre: 'Ocio nocturno', icono: '🪩' },
  { id: 'otro', nombre: 'Otros', icono: '📍' },
];

// Palabras del nombre o la descripción que delatan qué es un sitio, en los idiomas más habituales. El orden importa.
const PISTAS = [
  ['museo', /\b(museo|museu|museum|musee|muzeum|galeria|gallery|galleria|galerie|pinacoteca)/],
  ['mirador', /\b(mirador|miradouro|viewpoint|belvedere|vistas?|panoramic\w*|vyhlidka|aussichtspunkt)\b/],
  ['helado', /\b(heladeria|gelat\w*|ice cream|glacier|zmrzlina)\b/],
  ['cerveceria', /\b(cerveceria|brewery|brewpub|beer ?hall|beer ?garden|pivnice|pivovar|hospoda|biergarten|bierhalle|brauhaus|brasserie de biere)\b/],
  ['nocturno', /\b(discoteca|disco|nightclub|club nocturno|klub)\b/],
  ['cafe', /\b(cafe|caffe|coffee|cafeteria|kavarna|pasteleria|pastelaria|bakery|panaderia|brunch|churreria|pasticceria|cukrarna)\b/],
  ['copas', /\b(bar|pub|cocktails?|coctel\w*|rooftop|taberna|vinoteca|wine|vinarna)\b/],
  ['mercado', /\b(mercado|market|mercato|markt|trziste|trh|mercat)\b/],
  ['comida', /\b(restaurante?|ristorante|restaurace|trattoria|osteria|pizzeria|tasca|marisqueria|asador|sushi|burger|tapas|comida|food|bistro|brasserie|taqueria)\b/],
  ['naturaleza', /\b(parque|park|parco|jardin|jardines|jardins|garden|gardens|giardino|giardini|jardim|zahrada|sady|playa|beach|spiaggia|praia|lago|lake|bosque|monte)\b/],
  ['compras', /\b(tienda|shop|store|outlet|boutique|mall|centro comercial|libreria|livraria|bookshop|bookstore|sephora|zara|primark|mango|douglas)\b/],
  ['iglesia', /\b(catedral|cathedral|basilica|iglesia|church|chiesa|igreja|kostel|chram|katedrala|kirche|dom|templo|temple|mezquita|mosque|sinagoga|synagogue|synagoga|monasterio|monastery|klaster|ermita|capilla|chapel)\b/],
  ['monumento', /\b(palacio|palace|palazzo|castillo|castle|castel|castello|castelo|chateau|hrad|zamek|torre|tower|vez|puente|bridge|ponte|most|plaza|piazza|praca|square|namesti|coliseo|colosseo|fontana|fuente|arco|monumento|monument|pomnik|ruinas|foro|panteon|pantheon|alhambra|muralla|reloj|orloj)\b/],
];

// Qué es un sitio según sus etiquetas de OpenStreetMap (clave=valor), que es más fiable que adivinarlo por el nombre.
const OSM = {
  amenity: {
    restaurant: 'comida', fast_food: 'comida', food_court: 'comida', cafe: 'cafe', ice_cream: 'helado', bar: 'copas', pub: 'copas',
    biergarten: 'cerveceria', nightclub: 'nocturno', place_of_worship: 'iglesia', marketplace: 'mercado', arts_centre: 'museo', theatre: 'monumento',
  },
  // «attraction» no dice qué es: ahí manda el nombre.
  tourism: { museum: 'museo', gallery: 'museo', viewpoint: 'mirador', artwork: 'monumento', zoo: 'naturaleza' },
  historic: { castle: 'monumento', monument: 'monumento', memorial: 'monumento', ruins: 'monumento', church: 'iglesia', monastery: 'iglesia', building: 'monumento', city_gate: 'monumento', fort: 'monumento' },
  leisure: { park: 'naturaleza', garden: 'naturaleza', nature_reserve: 'naturaleza', beach_resort: 'naturaleza' },
  natural: { beach: 'naturaleza', peak: 'mirador', wood: 'naturaleza', water: 'naturaleza' },
  building: { cathedral: 'iglesia', church: 'iglesia', chapel: 'iglesia', mosque: 'iglesia', synagogue: 'iglesia', temple: 'iglesia', castle: 'monumento' },
  craft: { brewery: 'cerveceria' },
  man_made: { tower: 'monumento', bridge: 'monumento' },
  place: { square: 'monumento' },
};

/** Categoría de un sitio por su etiqueta de OpenStreetMap, o '' si la etiqueta no dice bastante. */
export function categoriaOsm(clave, valor) {
  if (clave === 'shop') return valor === 'bakery' || valor === 'pastry' || valor === 'confectionery' ? 'cafe' : 'compras';
  return OSM[clave]?.[valor] ?? '';
}

/** Categoría probable de un sitio por su nombre y descripción; 'otro' si no hay pistas. */
export const adivinarCategoria = (texto) => PISTAS.find(([, re]) => re.test(sinAcentos(texto)))?.[0] ?? 'otro';

/**
 * Puntos con los que comparar la cercanía de un lugar: las demás paradas de su día y el hotel de ese día.
 * Sin día, los hoteles del viaje (o el centro del destino si aún no hay).
 */
export function puntosCercanos(v, l) {
  if (!l.dia) return v.hoteles.length ? v.hoteles : [v.zona].filter(Boolean);
  const { inicio, fin } = extremosDelDia(v, l.dia);
  return [...v.lugares.filter((x) => x.dia === l.dia && x.id !== l.id), inicio, fin].filter(Boolean);
}

/** Lo que dista `p` del más cercano de `puntos`, en km (infinito si no hay puntos). */
export const lejania = (p, puntos) => Math.min(...puntos.map((x) => distanciaKm(p, x)));

/**
 * Si las opciones encontradas son tiendas de una cadena (varias con el nombre de la primera), esas van delante y de
 * la más cercana a `puntos` a la más lejana. Lo demás queda detrás, en su orden.
 */
export function ordenarSedes(opciones, puntos) {
  if (!opciones.length || !puntos.length) return opciones;
  const deCadena = (o) => parecido(o.nombre, opciones[0].nombre) >= 0.5;
  const sedes = opciones.filter(deCadena);
  if (sedes.length < 2) return opciones;
  return [...sedes.sort((a, b) => lejania(a, puntos) - lejania(b, puntos)), ...opciones.filter((o) => !deCadena(o))];
}

/** Las otras tiendas de la cadena de `elegida` entre las opciones, para poder cambiar luego sin buscar de nuevo. */
export const otrasSedes = (opciones, elegida) => opciones
  .filter((o) => o !== elegida && parecido(o.nombre, elegida.nombre) >= 0.5 && distanciaKm(o, elegida) > 0.05)
  .slice(0, 8).map(({ direccion, lat, lon }) => ({ direccion: direccion ?? '', lat, lon }));

/** La otra tienda de la cadena más cercana a `puntos` si queda al menos `margen` km más cerca que la elegida; si no, null. */
export function sedeMasCercana(l, puntos, margen = 0.15) {
  if (!l.sedes?.length || !puntos.length) return null;
  const actual = lejania(l, puntos);
  const mejor = l.sedes.reduce((a, b) => (lejania(b, puntos) < lejania(a, puntos) ? b : a));
  const km = lejania(mejor, puntos);
  return actual - km >= margen ? { ...mejor, km, ahorro: actual - km } : null;
}

/** Cambia el lugar a otra de sus tiendas; la que tenía pasa a la lista de las demás. */
export function cambiarSede(l, sede) {
  const resto = (l.sedes ?? []).filter((s) => distanciaKm(s, sede) > 0.01);
  Object.assign(l, {
    direccion: sede.direccion ?? '', lat: sede.lat, lon: sede.lon, horario: undefined,
    sedes: [{ direccion: l.direccion ?? '', lat: l.lat, lon: l.lon }, ...resto].slice(0, 8),
  });
}

/** Posición de `puntos` delante de la que meter `x` para desviarse lo menos posible (puede ser el final). */
export function mejorHueco(puntos, x) {
  if (puntos.length < 2) return puntos.length;
  let mejor = puntos.length;
  let coste = distanciaKm(puntos.at(-1), x);
  for (let i = 1; i < puntos.length; i++) {
    const c = distanciaKm(puntos[i - 1], x) + distanciaKm(x, puntos[i]) - distanciaKm(puntos[i - 1], puntos[i]);
    if (c < coste) {
      coste = c;
      mejor = i;
    }
  }
  return mejor;
}

// Minutos que se suele pasar en cada tipo de sitio, mientras no se ponga otro.
export const ESTANCIA = {
  monumento: 60, iglesia: 30, museo: 120, comida: 75, cafe: 30, copas: 60, cerveceria: 75, nocturno: 120, helado: 15, mirador: 20,
  naturaleza: 60, mercado: 60, compras: 45, otro: 45,
};
export const estanciaDe = (l) => l.estancia || ESTANCIA[l.tipo] || 45;

/** Minutos de un tramo sin ruta real, con un 30 % de rodeo: andando a 4,5 km/h si está cerca; si no, en coche a 30 km/h o en transporte público a 18 km/h con la espera. */
export function minutosTramo(a, b, largo = 'coche') {
  const km = distanciaKm(a, b);
  if (km < A_PIE_KM) return (km * 1.3 / 4.5) * 60;
  return largo === 'publico' ? (km * 1.3 / 18) * 60 + 12 : (km * 1.3 / 30) * 60 + 5;
}

// Se redondea antes de partir en horas y minutos: si no, 16:59,7 saldría como «16:60».
export const hora = (m) => {
  const r = Math.round(m);
  return `${dosCifras(Math.floor(r / 60) % 24)}:${dosCifras(r % 60)}`;
};

// Cuándo se propone comer o cenar si ninguna parada es para eso: de media hora a dos horas y media después de la hora
// típica, y la cena desde una hora después. Lo de cada país sale de horasDeComer.
const franjas = ({ comida, cena }) => [['comida', comida + 30, comida + 150, 60], ['cena', cena + 60, cena + 150, 75]];

/**
 * Hora aproximada de llegada y salida de cada parada, y dónde encaja comer y cenar si ninguna parada es para eso.
 * `trayectos[i]` son los minutos para llegar a la parada i desde el punto anterior. El día empieza a las 9,
 * o hora y media después de aterrizar, y cada comida sugerida retrasa lo que viene detrás.
 */
export function agenda(v, dia, paradas, trayectos) {
  // Lo más pronto a lo que se va a un sitio marcado para comer o cenar.
  const HORA_DE = horasDeComer(v);
  const calcular = (pausas) => {
    let reloj = inicioDelDia(v, dia);
    return paradas.map((l, i) => {
      const enLaPuerta = reloj + (trayectos[i] ?? 0);
      // A un sitio para comer o cenar se va a su hora: lo que sobra antes es tiempo libre, no hay que adelantar la cena.
      const suHora = Math.max(enLaPuerta, HORA_DE[turnoDeComer(l)] ?? 0);
      const llega = empezarEn(v, dia, l, suHora);
      reloj = llega + estanciaDe(l) + (pausas.get(i) ?? 0);
      // `espera`: lo que toca esperar si se llega antes de que abra (la visita empieza al abrir); `libre`, hasta la hora de comer o cenar.
      return { llega, sale: llega + estanciaDe(l), espera: llega - suHora, libre: suHora - enLaPuerta };
    });
  };
  let horas = calcular(new Map());
  const comidas = [];
  for (const [tipo, desde, hasta, dura] of franjas(HORA_DE)) {
    if (!paradas.length) break;
    // Cuenta lo marcado para eso (comida o cena) y cualquier sitio de comer al que se llega a esa hora (la cena, desde dos horas antes).
    const yaCome = paradas.some((l, i) => turnoDeComer(l) === tipo || (l.tipo === 'comida' && !turnoDeComer(l)
      && (tipo === 'cena' ? horas[i].llega >= HORA_DE.cena - 120 : horas[i].sale > desde && horas[i].llega < hasta)));
    if (yaCome) continue;
    // Tras la primera parada que acaba ya dentro de la franja; si el día termina antes, al final.
    const primera = horas.findIndex((h) => h.sale >= desde);
    const i = primera === -1 ? paradas.length - 1 : primera;
    comidas.push({ tipo, despues: i, hora: Math.max(desde, horas[i].sale), dura });
    horas = calcular(new Map(comidas.map((c) => [c.despues, c.dura])));
  }
  return { horas, comidas };
}

export const TIPOS_CONSEJO = [
  { id: 'comida', nombre: 'Comida', icono: '🍽️' },
  { id: 'evitar', nombre: 'Dónde no comprar', icono: '⚠️' },
  { id: 'transporte', nombre: 'Transporte', icono: '🚇' },
  { id: 'dinero', nombre: 'Dinero y propinas', icono: '💶' },
  { id: 'seguridad', nombre: 'Seguridad', icono: '🛡️' },
  { id: 'otro', nombre: 'Otros', icono: '📝' },
];

function consejosValidos(consejos) {
  return (Array.isArray(consejos) ? consejos : []).filter((c) => typeof c?.texto === 'string' && c.texto.trim()).map((c) => ({
    id: texto(c.id) || crypto.randomUUID(),
    tipo: TIPOS_CONSEJO.some((t) => t.id === c.tipo) ? c.tipo : 'otro',
    texto: c.texto.slice(0, NOTA),
    enlace: enlaceSeguro(texto(c.enlace, 2000)),
  }));
}

/** Lista de cosas con texto y casilla (pendientes, platos para probar). */
function listaValida(lista, campo, marca) {
  return (Array.isArray(lista) ? lista : []).filter((x) => texto(x?.[campo]).trim()).slice(0, 200).map((x) => ({
    id: texto(x.id) || crypto.randomUUID(), [campo]: texto(x[campo], 300).trim(), [marca]: x[marca] === true,
  }));
}

const MAX_VIDEOS = 10;
/** Los vídeos de un lugar o una idea, sin repetir y solo enlaces web; `enlace` queda como el primero. */
export function videosDe(l) {
  const lista = [...(Array.isArray(l?.videos) ? l.videos : []), l?.enlace]
    .map((u) => enlaceSeguro(texto(u, 2000).trim())).filter(Boolean);
  const videos = [...new Set(lista)].slice(0, MAX_VIDEOS);
  return { videos, enlace: videos[0] ?? '' };
}

const TREINTA_DIAS = 30 * 864e5;
function historialValido(h) {
  const desde = Date.now() - TREINTA_DIAS;
  const cambio = (c) => ({
    texto: texto(c.texto, 300),
    ...(texto(c.lugar, 100) && { lugar: texto(c.lugar, 100) }),
    ...(Number.isInteger(c.dia) && c.dia >= 0 && c.dia <= 30 && { dia: c.dia }),
    ...(c.pantalla === 'consejos' && { pantalla: 'consejos' }),
    ...(typeof c.antes === 'string' && { antes: c.antes.slice(0, 300) }),
    ...(typeof c.ahora === 'string' && { ahora: c.ahora.slice(0, 300) }),
  });
  return (Array.isArray(h) ? h : [])
    .filter((e) => Date.parse(e?.fecha) >= desde && Array.isArray(e.cambios))
    .slice(-100)
    .map((e) => ({
      fecha: new Date(e.fecha).toISOString(), quien: texto(e.quien, 40), ...(e.mio === true && { mio: true }),
      cambios: e.cambios.filter((c) => texto(c?.texto)).slice(0, 50).map(cambio),
    }))
    .filter((e) => e.cambios.length);
}

/** Añade al historial del viaje lo que ha cambiado alguien (`mio`: este móvil), quitando lo de hace más de 30 días. */
export function anotarCambios(v, quien, cambios, fecha = new Date(), mio = false) {
  if (!cambios.length) return;
  v.historial = historialValido([...(v.historial ?? []), { fecha: fecha.toISOString(), quien, cambios, mio }]);
}

const nombreDia = (d) => (d ? `Día ${d}` : 'Sin día');
const minutosLegibles = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`);
const entreComillas = (t) => `«${String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)}»`;

/**
 * Lo que alguien ha cambiado en un viaje compartido, cambio a cambio y con dónde está cada uno (lugar, día o pantalla
 * de consejos) para poder ir a verlo. Cada cambio trae, si tiene sentido, cómo estaba antes y cómo está ahora.
 */
export function detallarCambios(antes, ahora) {
  if (!antes || !ahora) return [];
  const lista = [];
  const poner = (c) => lista.push(c);
  const porId = (l) => new Map((Array.isArray(l) ? l : []).map((x) => [x.id, x]));
  const cmp = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');

  if (!cmp(antes.nombre, ahora.nombre)) poner({ texto: `ha cambiado el nombre del viaje`, antes: antes.nombre, ahora: ahora.nombre });
  if (!cmp(antes.destino, ahora.destino)) poner({ texto: 'ha cambiado el destino', antes: antes.destino, ahora: ahora.destino });
  if (!cmp(antes.dias, ahora.dias)) poner({ texto: 'ha cambiado los días del viaje', antes: `${antes.dias} días`, ahora: `${ahora.dias} días` });
  if (!cmp(antes.fecha, ahora.fecha)) poner({ texto: 'ha cambiado la fecha', antes: antes.fecha || 'sin fecha', ahora: ahora.fecha || 'sin fecha' });
  for (const [k, cual] of [['ida', 'de ida'], ['vuelta', 'de vuelta']]) {
    const resumen = (x) => [x?.numero, k === 'ida' ? x?.llegada && `llega ${x.llegada}` : x?.salida && `sale ${x.salida}`].filter(Boolean).join(', ') || 'sin vuelo';
    if (resumen(antes[k]) !== resumen(ahora[k])) poner({ texto: `ha cambiado el vuelo ${cual}`, dia: k === 'ida' ? 1 : ahora.dias, antes: resumen(antes[k]), ahora: resumen(ahora[k]) });
  }
  const hoteles = (v) => (v.hoteles ?? []).map((h) => `${h.nombre}${h.desde > 1 ? ` (desde el día ${h.desde})` : ''}`).join(', ') || 'sin alojamiento';
  if (hoteles(antes) !== hoteles(ahora)) poner({ texto: 'ha cambiado el alojamiento', dia: 1, antes: hoteles(antes), ahora: hoteles(ahora) });

  const [a, b] = [porId(antes.lugares), porId(ahora.lugares)];
  for (const l of b.values()) {
    const x = a.get(l.id);
    if (!x) {
      poner({ texto: `ha añadido ${entreComillas(l.nombre)} a ${nombreDia(l.dia ?? 0).toLowerCase().replace('sin día', '«Sin día»')}`, lugar: l.id, dia: l.dia ?? 0 });
      continue;
    }
    const sitio = { lugar: l.id, dia: l.dia ?? 0 };
    if ((x.dia ?? 0) !== (l.dia ?? 0)) poner({ texto: `ha movido ${entreComillas(l.nombre)}`, ...sitio, antes: nombreDia(x.dia ?? 0), ahora: nombreDia(l.dia ?? 0) });
    if (x.nombre !== l.nombre) poner({ texto: 'ha cambiado el nombre de un lugar', ...sitio, antes: x.nombre, ahora: l.nombre });
    if ((x.nota ?? '') !== (l.nota ?? '')) poner({ texto: `ha cambiado la nota de ${entreComillas(l.nombre)}`, ...sitio, antes: x.nota || 'sin nota', ahora: l.nota || 'sin nota' });
    if ((x.estancia || 0) !== (l.estancia || 0) && l.estancia) {
      poner({ texto: `ha cambiado el tiempo en ${entreComillas(l.nombre)}`, ...sitio, antes: x.estancia ? minutosLegibles(x.estancia) : 'el de siempre', ahora: minutosLegibles(l.estancia) });
    }
    if (x.tipo !== l.tipo) {
      const cat = (t) => CATEGORIAS.find((c) => c.id === t)?.nombre ?? 'Otros';
      poner({ texto: `ha cambiado la categoría de ${entreComillas(l.nombre)}`, ...sitio, antes: cat(x.tipo), ahora: cat(l.tipo) });
    }
    if (distanciaKm(x, l) > 0.02) poner({ texto: `ha cambiado dónde está ${entreComillas(l.nombre)}`, ...sitio, antes: x.direccion || 'otra ubicación', ahora: l.direccion || 'nueva ubicación' });
    const [va, vb] = [videosDe(x).videos, videosDe(l).videos];
    if (vb.length > va.length) poner({ texto: `ha añadido ${vb.length - va.length === 1 ? 'un vídeo' : `${vb.length - va.length} vídeos`} a ${entreComillas(l.nombre)}`, ...sitio });
    else if (!cmp(va, vb)) poner({ texto: `ha cambiado los vídeos de ${entreComillas(l.nombre)}`, ...sitio });
  }
  for (const x of a.values()) if (!b.has(x.id)) poner({ texto: `ha quitado ${entreComillas(x.nombre)}`, dia: x.dia ?? 0, antes: nombreDia(x.dia ?? 0) });
  // Si solo ha cambiado el orden dentro de un día, se dice qué día.
  const orden = (v, d) => (v.lugares ?? []).filter((x) => (x.dia ?? 0) === d && a.has(x.id) && b.has(x.id)).map((x) => x.id).join();
  for (let d = 0; d <= (ahora.dias ?? 0); d++) {
    const reordenado = orden(antes, d) !== orden(ahora, d) && !lista.some((c) => c.lugar && c.antes && c.dia === d);
    if (reordenado) poner({ texto: d ? `ha cambiado el orden del día ${d}` : 'ha cambiado el orden de «Sin día»', dia: d });
  }

  if ((antes.nota ?? '') !== (ahora.nota ?? '')) poner({ texto: 'ha cambiado la nota del viaje', pantalla: 'consejos', antes: antes.nota || 'sin nota', ahora: ahora.nota || 'sin nota' });
  for (const d of new Set([...Object.keys(antes.notasDia ?? {}), ...Object.keys(ahora.notasDia ?? {})])) {
    const [na, nb] = [antes.notasDia?.[d] ?? '', ahora.notasDia?.[d] ?? ''];
    if (na !== nb) poner({ texto: `ha cambiado la nota del día ${d}`, dia: Number(d), antes: na || 'sin nota', ahora: nb || 'sin nota' });
  }
  for (const [k, uno, campo] of [['consejos', 'consejo', 'texto'], ['tareas', 'pendiente', 'texto'], ['probar', 'plato para probar', 'nombre']]) {
    const [ca, cb] = [porId(antes[k]), porId(ahora[k])];
    for (const c of cb.values()) {
      const x = ca.get(c.id);
      const apartado = k === 'consejos' ? TIPOS_CONSEJO.find((t) => t.id === c.tipo) : null;
      if (!x) poner({ texto: `ha añadido ${apartado ? `a ${apartado.icono} ${apartado.nombre} ` : ''}el ${uno} ${entreComillas(c[campo])}`, pantalla: 'consejos' });
      else if (x[campo] !== c[campo]) poner({ texto: `ha cambiado un ${uno}`, pantalla: 'consejos', antes: x[campo], ahora: c[campo] });
      else if (k === 'tareas' && x.hecha !== c.hecha) poner({ texto: `${c.hecha ? 'ha tachado' : 'ha vuelto a dejar pendiente'} ${entreComillas(c.texto)}`, pantalla: 'consejos' });
      else if (k === 'probar' && x.probado !== c.probado) poner({ texto: `${c.probado ? 'ha probado' : 'ha desmarcado'} ${entreComillas(c.nombre)}`, pantalla: 'consejos' });
    }
    for (const x of ca.values()) if (!cb.has(x.id)) poner({ texto: `ha quitado el ${uno} ${entreComillas(x[campo])}`, pantalla: 'consejos' });
  }
  return lista;
}

/** Valida datos de una copia o del almacenamiento; lanza un error si no son de Rumbo. */
export function validarViajes(datos) {
  if (!Array.isArray(datos?.viajes)) throw new Error('El archivo no es una copia de Rumbo.');
  return datos.viajes.map((v) => {
    if (!v || typeof v !== 'object' || !Array.isArray(v.lugares)) throw new Error('La copia está dañada.');
    const dias = diasValidos(v.dias);
    return {
      id: texto(v.id) || crypto.randomUUID(),
      origen: texto(v.origen, 100),
      nombre: texto(v.nombre) || 'Viaje',
      destino: texto(v.destino),
      pais: /^[A-Z]{2}$/.test(v.pais) ? v.pais : '',
      dias,
      zona: zonaValida(v.zona),
      fecha: /^\d{4}-\d{2}-\d{2}$/.test(v.fecha) ? v.fecha : '',
      // Cómo se hacen los trayectos que no son a pie. Solo se guarda si alguien lo ha elegido.
      ...(v.movilidad && { movilidad: v.movilidad === 'publico' ? 'publico' : 'coche' }),
      ida: vueloValido(v.ida),
      vuelta: vueloValido(v.vuelta),
      hoteles: (Array.isArray(v.hoteles) ? v.hoteles : []).filter(coordenadas).map((h) => ({
        nombre: texto(h.nombre) || 'Hotel', direccion: texto(h.direccion, 300), lat: h.lat, lon: h.lon,
        desde: Number.isInteger(h.desde) ? Math.min(dias, Math.max(1, h.desde)) : 1,
        checkin: horaValida(h.checkin), checkout: horaValida(h.checkout), notas: texto(h.notas, 500),
      })),
      nota: texto(v.nota, NOTA),
      notasDia: notasValidas(v.notasDia),
      // Hora de salida de cada día que no empieza a las 9 (p. ej. desayunando en el hotel para llegar pronto a algo).
      salidas: Object.fromEntries(Object.entries(v.salidas && typeof v.salidas === 'object' ? v.salidas : {})
        .filter(([d, h]) => Number(d) >= 1 && Number(d) <= dias && minutos(h) !== null)),
      // Viaje compartido en la nube: su código y la última versión que se conoce.
      // `base` es lo último que había en la nube y aquí a la vez: con ella se sabe qué ha cambiado cada uno.
      nube: /^[a-z0-9]{8,40}$/.test(v.nube?.id ?? '') && Number.isInteger(v.nube.version)
        ? {
          id: v.nube.id, version: v.nube.version, pendiente: v.nube.pendiente === true,
          base: v.nube.base && typeof v.nube.base === 'object' && !Array.isArray(v.nube.base) ? v.nube.base : null,
        } : null,
      editadoPor: texto(v.editadoPor, 40),
      // Lugares que alguien añadió sin poder situarlos en el mapa (el asistente de IA): los sitúa el móvil al abrir el viaje.
      porSituar: (Array.isArray(v.porSituar) ? v.porSituar : []).filter((l) => texto(l?.nombre).trim()).slice(0, 200).map((l) => ({
        nombre: texto(l.nombre).trim(),
        dia: Number.isInteger(l.dia) && l.dia >= 1 && l.dia <= dias ? l.dia : 0,
        tipo: CATEGORIAS.some((c) => c.id === l.tipo) ? l.tipo : '',
        nota: texto(l.nota, NOTA),
        estancia: Number.isInteger(l.estancia) && l.estancia >= 5 && l.estancia <= 600 ? l.estancia : 0,
      })),
      consejos: consejosValidos(v.consejos),
      // Cosas por hacer antes o durante el viaje, y platos que se quieren probar.
      tareas: listaValida(v.tareas, 'texto', 'hecha'),
      probar: listaValida(v.probar, 'nombre', 'probado'),
      // Días que no se muestran; por defecto se ven todos.
      ocultos: [...new Set(Array.isArray(v.ocultos) ? v.ocultos : [])].filter((d) => Number.isInteger(d) && d >= 0 && d <= dias),
      // Lo que han cambiado otros en un viaje compartido, los últimos 30 días. Es de cada móvil: no va a la nube.
      historial: historialValido(v.historial),
      lugares: v.lugares.map((l) => {
        if (!coordenadas(l)) {
          throw new Error('La copia tiene un lugar sin coordenadas válidas.');
        }
        return {
          id: texto(l.id) || crypto.randomUUID(),
          nombre: texto(l.nombre) || 'Lugar',
          direccion: texto(l.direccion, 300),
          lat: l.lat,
          lon: l.lon,
          // Varios vídeos (TikTok, reels…); `enlace` es el primero, para las versiones anteriores de la app.
          ...videosDe(l),
          // Sin definir significa que aún no se ha buscado; vacía, que no hay.
          foto: typeof l.foto === 'string' ? urlDe(l.foto, ['upload.wikimedia.org', 'thumb.wikimedia.org']) : undefined,
          autoria: urlDe(texto(l.autoria, 1000), ['commons.wikimedia.org']),
          nota: texto(l.nota, NOTA),
          // Igual que la foto: sin definir es que aún no se ha buscado.
          horario: typeof l.horario === 'string' ? l.horario.slice(0, 300) : undefined,
          // Horas fijas (un espectáculo o algo que se mueve a una hora): «:00» es cada hora en punto.
          pases: pasesDe(l.pases) ? texto(l.pases, 100).trim() : '',
          // Los guardados antes de haber categorías la reciben por su nombre.
          estancia: Number.isInteger(l.estancia) && l.estancia >= 5 && l.estancia <= 600 ? l.estancia : 0,
          tipo: CATEGORIAS.some((c) => c.id === l.tipo) ? l.tipo : adivinarCategoria(`${texto(l.nombre)} ${texto(l.direccion, 300)}`),
          dia: Number.isInteger(l.dia) && l.dia >= 1 && l.dia <= dias ? l.dia : 0,
          // Sin día: si está marcado para repartirlo entre los días al organizar (si no, es una alternativa).
          organizar: l.organizar === true,
          // Sitio de comer: para comer a mediodía o para cenar (vacío: lo decide la ruta, o la nota).
          turno: TURNOS.includes(l.turno) ? l.turno : '',
          // Otras tiendas de la misma cadena, por si alguna queda más cerca.
          sedes: (Array.isArray(l.sedes) ? l.sedes : []).filter(coordenadas).slice(0, 8)
            .map((s) => ({ direccion: texto(s.direccion, 300), lat: s.lat, lon: s.lon })),
        };
      }),
    };
  });
}

/** El viaje guardado que corresponde a uno recibido por enlace: el original o una copia anterior del mismo. */
export const mismoViaje = (viajes, recibido) => viajes.find((v) => v.id === recibido.origen || (v.origen && v.origen === recibido.origen));

/**
 * Pone en `mio` los datos de un viaje recibido, sin perder su identificador, sus fotos, los días que tenía ocultos ni su
 * enlace con la nube (lo recibido nunca lo trae: sin él, el viaje dejaría de estar compartido sin avisar).
 */
export function actualizarViaje(mio, recibido) {
  // Los lugares no viajan con su identificador: se reconocen por nombre y sitio.
  const mismo = (a, b) => a.id === b.id || (a.nombre === b.nombre && distanciaKm(a, b) < 0.05);
  for (const l of recibido.lugares) {
    const previo = mio.lugares.find((x) => mismo(x, l));
    if (previo?.foto !== undefined) Object.assign(l, { foto: previo.foto, autoria: previo.autoria });
  }
  Object.assign(mio, {
    ...recibido, id: mio.id, origen: mio.origen, nube: mio.nube, ocultos: mio.ocultos.filter((d) => d <= recibido.dias), historial: mio.historial ?? [],
  });
}

const canonico = (x) => (Array.isArray(x) ? x.map(canonico)
  : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => [k, canonico(x[k])])) : x);

/**
 * Si dos versiones de un viaje compartido tienen lo mismo, aunque cambie el orden de los campos o quién lo guardó por
 * última vez. Sirve para no subir (ni avisar a los demás) cuando no ha cambiado nada de verdad.
 */
export function mismoContenido(a, b) {
  const { editadoPor: _a, ...x } = a ?? {};
  const { editadoPor: _b, ...y } = b ?? {};
  return JSON.stringify(canonico(x)) === JSON.stringify(canonico(y));
}

/** Lo que se guarda en la nube de un viaje compartido: todo menos lo que es de cada móvil. */
export function datosNube(v) {
  const { id, nube, ocultos, historial, ...resto } = v;
  return resto;
}

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Cada campo se queda con el lado que lo cambió desde `base`; si cambiaron los dos, con el mío. */
function fusionarCampos(base = {}, mia = {}, suya = {}) {
  const r = {};
  for (const k of new Set([...Object.keys(mia), ...Object.keys(suya)])) {
    const valor = igual(mia[k], base[k]) ? suya[k] : mia[k];
    if (valor !== undefined) r[k] = valor;
  }
  return r;
}

/** Une dos listas de piezas con identificador (lugares, consejos) cambiadas a la vez desde `base`. */
function fusionarLista(base = [], mia = [], suya = []) {
  const porId = (l) => new Map(l.map((x) => [x.id, x]));
  const [b, m, s] = [porId(base), porId(mia), porId(suya)];
  const juntas = new Map();
  for (const id of new Set([...m.keys(), ...s.keys()])) {
    const [enBase, enMia, enSuya] = [b.get(id), m.get(id), s.get(id)];
    // Lo que borra cualquiera se borra; lo nuevo de un lado se queda.
    if (enBase && (!enMia || !enSuya)) continue;
    if (!enMia || !enSuya) juntas.set(id, enMia ?? enSuya);
    else juntas.set(id, enBase ? fusionarCampos(enBase, enMia, enSuya) : enMia);
  }
  // El orden lo pone quien haya reordenado; lo nuevo del otro lado va detrás de la pieza que tenía delante.
  const comunes = (l) => l.map((x) => x.id).filter((id) => b.has(id) && juntas.has(id));
  const reordenada = (l) => !igual(comunes(l), comunes(base));
  const [primera, segunda] = reordenada(mia) || !reordenada(suya) ? [mia, suya] : [suya, mia];
  const orden = primera.map((x) => x.id).filter((id) => juntas.has(id));
  segunda.forEach((x, i) => {
    if (!juntas.has(x.id) || orden.includes(x.id)) return;
    const delante = segunda.slice(0, i).reverse().find((y) => orden.includes(y.id));
    orden.splice(delante ? orden.indexOf(delante.id) + 1 : 0, 0, x.id);
  });
  return orden.map((id) => juntas.get(id));
}

/**
 * Junta los cambios de dos móviles hechos a la vez sobre el mismo viaje compartido. `base` es la versión que
 * tenían los dos en común; sin ella no se puede saber quién cambió qué y se queda lo propio.
 */
export function fusionar(base, mia, suya) {
  if (!base) return mia;
  return {
    ...fusionarCampos(base, mia, suya),
    notasDia: fusionarCampos(base.notasDia, mia.notasDia, suya.notasDia),
    lugares: fusionarLista(base.lugares, mia.lugares, suya.lugares),
    consejos: fusionarLista(base.consejos, mia.consejos, suya.consejos),
    tareas: fusionarLista(base.tareas, mia.tareas, suya.tareas),
    probar: fusionarLista(base.probar, mia.probar, suya.probar),
  };
}

/**
 * Deshace lo que cambió de `antes` a `despues` sobre el viaje de ahora, sin tocar lo que se haya cambiado luego:
 * es juntar «volver a antes» con lo de ahora, tomando `despues` como la versión común. Lo que se añadió se quita,
 * lo que se quitó vuelve y lo que se cambió recupera su valor, salvo que alguien lo haya vuelto a cambiar después.
 */
export const deshacerCambio = (antes, despues, ahora) => fusionar(despues, ahora, antes);

/** Qué ha cambiado otra persona, en pocas palabras: "ha añadido 2 lugares y ha quitado 1 consejo". */
export function resumenCambios(antes, despues) {
  const ids = (l) => new Set((l ?? []).map((x) => x.id));
  const cuenta = (k) => {
    const [a, d] = [ids(antes?.[k]), ids(despues?.[k])];
    return [[...d].filter((x) => !a.has(x)).length, [...a].filter((x) => !d.has(x)).length];
  };
  const n = (num, uno, varios) => `${num} ${num === 1 ? uno : varios}`;
  const [masL, menosL] = cuenta('lugares');
  const [masC, menosC] = cuenta('consejos');
  const partes = [
    masL && `ha añadido ${n(masL, 'lugar', 'lugares')}`, menosL && `ha quitado ${n(menosL, 'lugar', 'lugares')}`,
    masC && `ha añadido ${n(masC, 'consejo', 'consejos')}`, menosC && `ha quitado ${n(menosC, 'consejo', 'consejos')}`,
  ].filter(Boolean);
  if (!partes.length) return 'ha cambiado el viaje';
  return partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`;
}

const rad = Math.PI / 180;
/**
 * Momento de la puesta de sol de un día en un sitio (fórmula de la NOAA simplificada, con un minuto o dos de error).
 * Devuelve null en los días sin puesta (noche o día polar).
 */
export function atardecer(fechaISO, lat, lon) {
  const n = Math.round((Date.parse(`${fechaISO}T12:00:00Z`) - Date.UTC(2000, 0, 1, 12)) / 864e5);
  const j = n - lon / 360;
  const m = (357.5291 + 0.98560028 * j) % 360;
  const centro = 1.9148 * Math.sin(m * rad) + 0.02 * Math.sin(2 * m * rad) + 0.0003 * Math.sin(3 * m * rad);
  const eclip = (m + centro + 180 + 102.9372) % 360;
  const transito = 2451545 + j + 0.0053 * Math.sin(m * rad) - 0.0069 * Math.sin(2 * eclip * rad);
  const decl = Math.asin(Math.sin(eclip * rad) * Math.sin(23.44 * rad));
  const cosH = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(decl)) / (Math.cos(lat * rad) * Math.cos(decl));
  if (Math.abs(cosH) > 1) return null;
  return new Date((transito + Math.acos(cosH) / rad / 360 - 2440587.5) * 864e5);
}

/**
 * Teselas de mapa [z, x, y] para tener la zona sin conexión: con poco zoom, el recuadro de todos los puntos;
 * con mucho zoom, solo lo que queda a `radioKm` de cada punto, para no descargar el campo de alrededor.
 */
export function teselasDe(puntos, { lejos = [10, 13], cerca = [14, 16], radioKm = 0.8 } = {}) {
  if (!puntos.length) return [];
  const tesela = (lat, lon, z) => {
    const n = 2 ** z;
    const y = (1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2 * n;
    return [Math.floor((lon + 180) / 360 * n), Math.floor(y)];
  };
  const vistas = new Set();
  const cubrir = (sur, oeste, norte, este, z) => {
    const [x1, y1] = tesela(norte, oeste, z);
    const [x2, y2] = tesela(sur, este, z);
    for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) vistas.add(`${z}/${x}/${y}`);
  };
  const lats = puntos.map((p) => p.lat);
  const lons = puntos.map((p) => p.lon);
  for (let z = lejos[0]; z <= lejos[1]; z++) cubrir(Math.min(...lats) - 0.02, Math.min(...lons) - 0.03, Math.max(...lats) + 0.02, Math.max(...lons) + 0.03, z);
  for (let z = cerca[0]; z <= cerca[1]; z++) {
    for (const p of puntos) {
      const dLat = radioKm / 111;
      const dLon = radioKm / (111 * Math.cos(p.lat * rad));
      cubrir(p.lat - dLat, p.lon - dLon, p.lat + dLat, p.lon + dLon, z);
    }
  }
  return [...vistas].map((t) => t.split('/').map(Number));
}

const ANTES_DEL_VUELO = 120;
const HOTEL_AEROPUERTO = /\b(airport|aeropuerto|aeroport|aeroporto|flughafen|letiste|letisti)\b/;
/**
 * A qué hora salir hacia el aeropuerto el último día: dos horas antes del vuelo, más el trayecto desde el hotel
 * (en coche, o 45 minutos si no se sabe dónde están) y diez de margen. `anterior` si toca salir la víspera.
 */
export function salidaAeropuerto(v) {
  const vuelo = minutos(v.vuelta?.salida);
  if (vuelo === null) return null;
  const hotel = extremosDelDia(v, v.dias).inicio;
  const aeropuerto = v.vuelta.desde;
  const desdeHotel = Boolean(hotel && !hotel.iata);
  // Al aeropuerto se va en coche o taxi aunque esté cerca; desde un hotel «del aeropuerto», unos 15 minutos.
  const enCoche = (a, b) => (distanciaKm(a, b) * 1.3 / 30) * 60 + 5;
  const trayecto = Math.round(desdeHotel && aeropuerto ? enCoche(hotel, aeropuerto)
    : desdeHotel && HOTEL_AEROPUERTO.test(sinAcentos(hotel.nombre ?? '')) ? 15 : 45);
  const sale = Math.floor((vuelo - ANTES_DEL_VUELO - trayecto - 10) / 5) * 5;
  return { sale: (sale + 1440) % 1440, anterior: sale < 0, trayecto, madrugada: sale < 7 * 60, desdeHotel, cerca: trayecto <= 20 };
}

// Moneda de cada país, para el conversor. Los que no estén se quedan sin él.
const EURO = 'AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK AD MC SM VA ME XK'.split(' ');
const MONEDAS = {
  CZ: 'CZK', GB: 'GBP', US: 'USD', CH: 'CHF', HU: 'HUF', PL: 'PLN', DK: 'DKK', SE: 'SEK', NO: 'NOK', IS: 'ISK', RO: 'RON',
  BG: 'BGN', RS: 'RSD', BA: 'BAM', AL: 'ALL', MK: 'MKD', TR: 'TRY', MA: 'MAD', TN: 'TND', EG: 'EGP', JP: 'JPY', CN: 'CNY',
  KR: 'KRW', TH: 'THB', VN: 'VND', ID: 'IDR', IN: 'INR', AE: 'AED', MX: 'MXN', AR: 'ARS', BR: 'BRL', CL: 'CLP', CO: 'COP',
  PE: 'PEN', CA: 'CAD', AU: 'AUD', NZ: 'NZD', ZA: 'ZAR', IL: 'ILS', JO: 'JOD', GE: 'GEL', AM: 'AMD', CU: 'CUP', DO: 'DOP',
};
export const monedaDe = (pais) => (EURO.includes(pais) ? 'EUR' : MONEDAS[pais] ?? '');
