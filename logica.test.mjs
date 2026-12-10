import assert from 'node:assert/strict';
import { TIPOS_CONSEJO, inicioDelDia, horasDeComer, extraerLugares, parecido, organizar, ordenarRuta, largo, extremosDelDia, minutosUtiles, estimarLlegada, enlacesRuta, validarViajes, distanciaKm, diasValidos, coincide, tramosRuta, fotoDe, enlaceLugar, horarioDelDia, decodificarPolilinea, claveRuta, duracion, tiempoDe, bandera, empaquetar, desempaquetar, mismoViaje, actualizarViaje, adivinarCategoria, mejorHueco, ordenarDias, agenda, hora, minutosTramo, datosNube, fusionar, resumenCambios, atardecer, salidaAeropuerto, monedaDe, avisoHorario, teselasDe, categoriaOsm, ordenarSedes, otrasSedes, sedeMasCercana, cambiarSede, puntosCercanos, traslados, enlaceTrayecto, videosDe, detallarCambios, anotarCambios, deshacerCambio, rutaCorta, rutaConParada, turnoDe, meterMarcados, aperturaDe, rutaConHoras, mismoContenido, fotoOsm, parecidoFlexible, mismoSitio, pasesDe, siguientePase } from './logica.js';
import { describirCambio, APARTADOS } from './cambios.js';
// Como al empezar un viaje: se reparten también todos los que no tienen día.
const organizarTodo = (v, o = {}) => organizar(v, { ...o, todos: true });

assert.deepEqual(
  extraerLugares('Lo mejor de Roma 😍\n📍 Trattoria Da Enzo - la mejor pasta\n📍Panteón 📍 Coliseo (reserva!)\n#roma #viajes'),
  ['Trattoria Da Enzo', 'Panteón', 'Coliseo']);
assert.deepEqual(extraerLugares('Guarda esto\n1. Café Central: brunch\n2️⃣ Museo del Prado 🖼️\n3) café central'), ['Café Central', 'Museo del Prado']);
assert.deepEqual(extraerLugares('Alhambra\nMirador de San Nicolás'), ['Alhambra', 'Mirador de San Nicolás']);
assert.deepEqual(extraerLugares('📍 @bar_pepe'), ['bar_pepe']);
assert.deepEqual(extraerLugares('  \n#solo #hashtags\nhttps://tiktok.com/x'), []);

const p = (id, lat, lon) => ({ id, lat, lon });
const viaje = (lugares, dias, extra = {}) => ({ lugares, dias, hoteles: [], ...extra });

// Organizar solo algunos días: los demás no cambian ni de día ni de orden, y nada entra en ellos.
{
  const lugares = [['a', 0.3, 1], ['b', 0, 2], ['c', 0.2, 2], ['d', 0.1, 2], ['e', 0.5, 3]].map(([id, lon, dia]) => ({ ...p(id, 0, lon), dia }));
  const r = organizar(viaje(lugares, 3), { dias: [1, 3] });
  assert.deepEqual(r.filter((l) => l.dia === 2).map((l) => l.id), ['b', 'c', 'd']);
  assert.ok(r.filter((l) => ['a', 'e'].includes(l.id)).every((l) => [1, 3].includes(l.dia)));
  assert.equal(r.length, 5);
}
const r = organizarTodo(viaje([p('a', 0, 0), p('z', 0, 10), p('b', 0, 0.1), p('y', 0, 10.1)], 2));
const dia = Object.fromEntries(r.map((l) => [l.id, l.dia]));
assert.equal(dia.a, dia.b);
assert.equal(dia.z, dia.y);
assert.notEqual(dia.a, dia.z);
const desorden = [5, 2, 8, 1, 7, 3, 6, 4].map((n) => p(n, 0, n / 100));
const ordenados = organizarTodo(viaje(desorden, 1)).map((l) => l.id);
assert.ok([ordenados, [...ordenados].reverse()].some((o) => o.join() === '1,2,3,4,5,6,7,8'));
const nube = Array.from({ length: 40 }, (_, i) => p(i, Math.sin(i * 7.3), Math.cos(i * 3.1)));
assert.equal(new Set(organizarTodo(viaje(nube, 4)).map((l) => l.id)).size, 40);
assert.deepEqual(organizarTodo(viaje([], 3)), []);
assert.ok(organizarTodo(viaje([p('a', 1, 1), p('b', 2, 2)], 5)).every((l) => l.dia >= 1 && l.dia <= 5));

// Ruta circular: un rectángulo con el hotel en una esquina se recorre sin cruzarse.
const hotel = p('h', 0, 0);
const circular = ordenarRuta([p('c', 0.01, 0.01), p('a', 0, 0.01), p('b', 0.01, 0)], hotel, hotel);
assert.ok(Math.abs(largo([hotel, ...circular, hotel]) - 4 * distanciaKm(hotel, p('', 0, 0.01))) < 0.01);

// Cambio de hotel: ese día se sale del viejo y se duerme en el nuevo.
const dos = { dias: 4, ida: { hasta: p('aer', 5, 5) }, vuelta: { desde: p('aer2', 6, 6) }, hoteles: [{ id: 2, desde: 3, lat: 0, lon: 9 }, { id: 1, desde: 1, lat: 0, lon: 0 }] };
const ext = (d, v = dos) => { const e = extremosDelDia(v, d); return [e.inicio?.id, e.fin?.id]; };
assert.deepEqual([1, 2, 3, 4].map((d) => ext(d)), [[1, 1], [1, 1], [1, 2], [2, 2]]);
assert.deepEqual(ext(1, { ...dos, hoteles: [] }), ['aer', undefined]);
assert.deepEqual(ext(4, { ...dos, hoteles: [] }), [undefined, 'aer2']);
const ciudades = Object.fromEntries(organizarTodo(viaje([p('x', 0, 9.1), p('y', 0, 0.1)], 4, dos)).map((l) => [l.id, l.dia]));
assert.ok(ciudades.y <= 2 && ciudades.x >= 3);

// Llegar tarde o salir pronto deja esos días con menos sitios, o ninguno.
assert.deepEqual(minutosUtiles({ dias: 3, ida: { llegada: '18:00' }, vuelta: { salida: '10:00' } }), [30, 660, 0]);
assert.deepEqual(minutosUtiles({ dias: 1 }), [660]);
const porDia = organizarTodo(viaje(nube, 3, { ida: { llegada: '22:00' }, vuelta: { salida: '08:00' } }));
assert.ok(porDia.every((l) => l.dia === 2));
assert.equal(organizarTodo(viaje(nube, 1, { ida: { llegada: '22:00' } })).length, 40);

assert.deepEqual(estimarLlegada('10:00', 1770, 60, 60), { hora: '12:45', masDias: 0 });
assert.deepEqual(estimarLlegada('23:30', 1350, 0, 0), { hora: '01:45', masDias: 1 });
assert.equal(estimarLlegada('', 100, 0, 0), null);

const puntos = Array.from({ length: 13 }, (_, i) => p(i, 0, i / 100));
assert.equal(enlacesRuta('google', puntos).length, 2);
assert.equal(new URL(enlacesRuta('google', puntos)[0].href).searchParams.get('waypoints').split('|').length, 9);
assert.equal(new URL(enlacesRuta('google', puntos)[1].href).searchParams.get('origin'), '0,0.1');
assert.equal(new URL(enlacesRuta('apple', puntos)[0].href).searchParams.getAll('waypoint').length, 9);
assert.equal(enlacesRuta('apple', puntos.slice(0, 11)).length, 1);
assert.equal(new URL(enlacesRuta('apple', [p('', 0, 0), p('', 0, 1)])[0].href).searchParams.get('mode'), 'driving');
assert.deepEqual(enlacesRuta('apple', [puntos[0]]), []);

assert.ok(Math.abs(distanciaKm(p('', 40.4168, -3.7038), p('', 41.3874, 2.1686)) - 505) < 5);
assert.deepEqual([diasValidos('0'), diasValidos('x'), diasValidos('99'), diasValidos('4')], [1, 1, 30, 4]);

assert.equal(parecido('Coliseo', 'Coliseo'), 1);
assert.ok(parecido('Panteón', 'Panteon de Agripa') >= 0.5);
assert.ok(parecido('Coliseo', 'Juegos inaugurales del Coliseo') < 0.5);
assert.equal(parecido('', ''), 0);
assert.throws(() => validarViajes({}));
assert.throws(() => validarViajes({ viajes: [{ lugares: [{ lat: 'x', lon: 1 }] }] }));
const [v] = validarViajes({ viajes: [{ nombre: 'N', dias: 2, lugares: [{ nombre: 'L', lat: 1, lon: 1, dia: 9, enlace: 'javascript:alert(1)' }] }] });
assert.equal(v.lugares[0].dia, 0);
assert.equal(v.lugares[0].enlace, '');
const conFoto = (foto) => validarViajes({ viajes: [{ dias: 1, zona: { lat: 1, lon: 'x', radio: 5 }, lugares: [{ lat: 1, lon: 1, foto }] }] })[0];
assert.equal(conFoto('https://malo.example/x.png').lugares[0].foto, '');
assert.equal(conFoto('https://thumb.wikimedia.org/x.png').lugares[0].foto, 'https://thumb.wikimedia.org/x.png');
assert.equal(conFoto(undefined).lugares[0].foto, undefined);
assert.equal(conFoto('').zona, null);
const [antiguo] = validarViajes({ viajes: [{ dias: 2, lugares: [], ida: { salida: '25', desde: { lat: 'x' } }, hoteles: [{ lat: 1, lon: 1, desde: 9 }, {}], notasDia: { 1: 'hola', x: 'no' }, fecha: 'ayer' }] });
assert.deepEqual([antiguo.ida.salida, antiguo.ida.desde, antiguo.hoteles.length, antiguo.hoteles[0].desde, antiguo.notasDia, antiguo.fecha], ['', null, 1, 2, { 1: 'hola' }, '']);
assert.deepEqual(validarViajes({ viajes: [{ dias: 1, lugares: [] }] })[0].hoteles, []);
console.log('todo correcto');

// Buscador de consejos: tolera acentos, erratas y palabras a medias.
assert.ok(coincide('restaurnte', 'El mejor restaurante del barrio'));
assert.ok(coincide('cafe', 'Café con churros'));
assert.ok(coincide('mercad', 'No compres en el mercado central'));
assert.ok(coincide('', 'cualquier cosa'));
assert.ok(!coincide('taxi', 'Pide el menú del día'));
assert.ok(!coincide('bar', 'Ve en tren'));
assert.equal(validarViajes({ viajes: [{ lugares: [], consejos: [{ tipo: 'raro', texto: 'x' }, { texto: ' ' }] }] })[0].consejos[0].tipo, 'otro');

// Horarios de OpenStreetMap: 0 es domingo.
assert.deepEqual(horarioDelDia('Mo-Fr 09:00-18:00; Sa 10:00-14:00', 1), ['09:00-18:00']);
assert.deepEqual(horarioDelDia('Mo-Fr 09:00-18:00; Sa 10:00-14:00', 6), ['10:00-14:00']);
assert.deepEqual(horarioDelDia('Mo-Fr 09:00-18:00; Sa 10:00-14:00', 0), []);
assert.deepEqual(horarioDelDia('Tu-Su 09:00-13:00,16:00-20:00; Mo off', 1), []);
assert.deepEqual(horarioDelDia('Tu-Su 09:00-13:00,16:00-20:00; PH off', 3), ['09:00-13:00', '16:00-20:00']);
assert.deepEqual(horarioDelDia('Fr-Mo 20:00-02:00', 0), ['20:00-02:00']);
assert.deepEqual(horarioDelDia('09:00-21:00; Su off', 2), ['09:00-21:00']);
assert.deepEqual(horarioDelDia('24/7', 4), ['00:00-24:00']);
assert.equal(horarioDelDia('Apr-Oct Mo-Su 09:00-19:00', 2), null);
assert.equal(horarioDelDia('sunrise-sunset', 2), null);

// Polilínea de ejemplo de la documentación de Google.
assert.deepEqual(decodificarPolilinea('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
assert.equal(claveRuta([{ lat: 41.123456, lon: 2.1 }, { lat: 0, lon: -3 }]), '41.1235,2.1000;0.0000,-3.0000');
assert.equal(duracion(42), '42 min');
assert.equal(duracion(125), '2 h 05');
assert.equal(tiempoDe(61).nombre, 'lluvia');
assert.equal(tiempoDe(1234).icono, '🌡️');

assert.equal(bandera('ES'), '🇪🇸');
assert.equal(bandera(''), '');

// Un viaje compartido por enlace vuelve igual, sin fotos y con otro identificador.
const original = validarViajes({ viajes: [{ id: 'x', nombre: 'Roma', destino: 'Roma, Italia', pais: 'IT', dias: 2, consejos: [{ tipo: 'comida', texto: 'Cacio e pepe' }],
  lugares: [{ nombre: 'Coliseo', lat: 41.89, lon: 12.49, dia: 1, foto: 'https://upload.wikimedia.org/a.jpg', horario: 'Mo-Su 09:00-19:00' }] }] })[0];
const enlace = await empaquetar(original);
assert.match(enlace, /^[\w-]+$/);
const recibido = await desempaquetar(enlace);
assert.notEqual(recibido.id, 'x');
assert.equal(recibido.lugares[0].foto, undefined);
const sinIds = (cs) => cs.map(({ id, ...c }) => c);
assert.deepEqual({ ...recibido, id: 'x', lugares: [], consejos: sinIds(recibido.consejos) }, { ...original, origen: 'x', lugares: [], consejos: sinIds(original.consejos) });
// El horario no viaja en el enlace: se vuelve a buscar.
assert.equal(recibido.lugares[0].horario, undefined);
assert.equal(recibido.lugares[0].tipo, 'monumento');
await assert.rejects(desempaquetar('basura'));

// Rutas mixtas: en coche hasta la zona y andando entre lo que está cerca.
const mixta = tramosRuta([p('h', 0, 0), p('a', 0, 0.5), p('b', 0, 0.51), p('c', 0, 0.52), p('d', 0, 1)]);
assert.deepEqual(mixta.map((t) => `${t.modo}:${t.puntos.map((x) => x.id).join('')}`), ['coche:ha', 'pie:abc', 'coche:cd']);
const enlacesMixta = enlacesRuta('google', [p('h', 0, 0), p('a', 0, 0.5), p('b', 0, 0.51)]);
assert.deepEqual(enlacesMixta.map((e) => [e.modo, new URL(e.href).searchParams.get('travelmode')]), [['coche', 'driving'], ['pie', 'walking']]);
const enlacesWaze = enlacesRuta('waze', [p('h', 0, 0), p('a', 0, 0.5), p('b', 0, 0.51), p('c', 0, 1)]);
assert.deepEqual(enlacesWaze.map((e) => new URL(e.href).host), ['waze.com', 'www.google.com', 'waze.com']);
assert.match(enlaceLugar('waze', p('', 41.9, 12.5), 'Roma'), /^https:\/\/waze\.com\/ul\?ll=41\.9%2C12\.5/);
// En Google se busca por la calle si se sabe (en las cadenas, con solo la ciudad sale la lista de todos los locales).
const consulta = (l) => new URL(enlaceLugar('google', l, 'Praga, Chequia')).searchParams.get('query');
assert.equal(consulta({ nombre: 'Candy Miners', direccion: 'Na Můstku, Praha, Česko' }), 'Candy Miners, Na Můstku, Praha, Česko');
assert.equal(consulta({ nombre: 'Josefov', direccion: 'Prague, Czechia' }), 'Josefov, Praga, Chequia');
assert.equal(consulta({ nombre: 'Sin dirección' }), 'Sin dirección, Praga, Chequia');

assert.equal(fotoDe('https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/Colosseo.jpg/500px-Colosseo.jpg', 250),
  'https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/Colosseo.jpg/250px-Colosseo.jpg');
assert.equal(fotoDe('https://upload.wikimedia.org/wikipedia/commons/d/de/Colosseo.jpg', 250), 'https://upload.wikimedia.org/wikipedia/commons/d/de/Colosseo.jpg');

// Volver a compartir el mismo viaje actualiza la copia en vez de duplicarla, en los dos sentidos.
const copia = await desempaquetar(await empaquetar(original));
assert.equal(copia.origen, 'x');
assert.equal(mismoViaje([original], copia), original);
const deVuelta = await desempaquetar(await empaquetar(copia));
assert.equal(deVuelta.origen, 'x');
assert.equal(mismoViaje([copia], deVuelta), copia);
assert.equal(mismoViaje([validarViajes({ viajes: [{ id: 'otro', lugares: [] }] })[0]], copia), undefined);

const mia = validarViajes({ viajes: [{ id: 'mia', origen: 'x', nombre: 'Roma', dias: 3, ocultos: [1, 3],
  lugares: [{ id: 'col', nombre: 'Coliseo', lat: 41.89, lon: 12.49, dia: 1, foto: 'https://upload.wikimedia.org/c.jpg', autoria: 'https://commons.wikimedia.org/wiki/File:c.jpg' }] }] })[0];
const cambios = validarViajes({ viajes: [{ origen: 'x', nombre: 'Roma y Ostia', dias: 2, consejos: [{ tipo: 'comida', texto: 'Supplì' }],
  lugares: [{ id: 'col', nombre: 'Coliseo', lat: 41.89, lon: 12.49, dia: 2 }, { id: 'ost', nombre: 'Ostia', lat: 41.75, lon: 12.29, dia: 1 }] }] })[0];
actualizarViaje(mia, cambios);
assert.equal(mia.id, 'mia');
assert.equal(mia.nombre, 'Roma y Ostia');
assert.deepEqual(mia.ocultos, [1]);
assert.equal(mia.lugares.length, 2);
assert.equal(mia.lugares[0].foto, 'https://upload.wikimedia.org/c.jpg');
assert.equal(mia.lugares[0].dia, 2);
assert.equal(mia.lugares[1].foto, undefined);
assert.equal(mia.consejos[0].texto, 'Supplì');

// Categorías por el nombre, también sin acentos y en otros idiomas.
assert.equal(adivinarCategoria('Museo del Prado'), 'museo');
assert.equal(adivinarCategoria('Trattoria Da Enzo al 29'), 'comida');
assert.equal(adivinarCategoria('Café de Flore'), 'cafe');
assert.equal(adivinarCategoria('Gelateria del Teatro'), 'helado');
assert.equal(adivinarCategoria('Miradouro da Graça'), 'mirador');
assert.equal(adivinarCategoria('Panteón'), 'monumento');
assert.equal(adivinarCategoria('Castel Sant Angelo'), 'monumento');
assert.equal(adivinarCategoria('Jardins do Palácio de Cristal'), 'naturaleza');
assert.equal(adivinarCategoria('Livraria Lello'), 'compras');
assert.equal(adivinarCategoria('Barcelona'), 'otro');
assert.equal(validarViajes({ viajes: [{ lugares: [{ nombre: 'Basílica de San Pedro', lat: 41.9, lon: 12.45 }] }] })[0].lugares[0].tipo, 'iglesia');

// Un sitio nuevo va donde menos se desvía la ruta.
const linea = [p('a', 0, 0), p('b', 0, 0.01), p('c', 0, 0.02)];
assert.equal(mejorHueco(linea, p('x', 0, 0.015)), 2);
assert.equal(mejorHueco(linea, p('x', 0, 0.03)), 3);
assert.equal(mejorHueco([p('a', 0, 0)], p('x', 0, 1)), 1);

// Ordenar por días no cambia a nadie de día.
const desordenado = viaje([p('a', 0, 0.02), p('b', 0, 0), p('c', 0, 0.01), p('z', 1, 1)].map((l, i) => ({ ...l, dia: i < 3 ? 1 : 0 })), 2);
const porDias = ordenarDias(desordenado);
assert.deepEqual(porDias.map((l) => `${l.id}${l.dia}`).slice(-1), ['z0']);
assert.ok(['b1,c1,a1', 'a1,c1,b1'].includes(porDias.slice(0, 3).map((l) => `${l.id}${l.dia}`).join()));

// Horario del día: desde las 9, con estancias y trayectos; propone comer y cenar si no hay dónde.
const paradasDia = [{ tipo: 'museo' }, { tipo: 'monumento' }, { tipo: 'mirador', estancia: 30 }];
const plan = agenda({ dias: 1 }, 1, paradasDia, [0, 30, 15]);
assert.deepEqual(plan.horas.map((h) => `${hora(h.llega)}-${hora(h.sale)}`), ['09:00-11:00', '11:30-12:30', '12:45-13:15']);
assert.deepEqual(plan.comidas.map((c) => `${c.tipo}@${hora(c.hora)}#${c.despues}`), ['comida@13:30#2', 'cena@20:30#2']);
const conRestaurante = agenda({ dias: 1 }, 1, [{ tipo: 'museo', estancia: 240 }, { tipo: 'comida' }], [0, 10]);
assert.deepEqual(conRestaurante.comidas.map((c) => c.tipo), ['cena']);
// Al aterrizar a las 11:00 el día empieza a las 12:30, y la comida retrasa lo que viene detrás.
const llegada = agenda({ dias: 2, ida: { llegada: '11:00' } }, 1, [{ tipo: 'monumento' }, { tipo: 'monumento' }], [0, 0]);
// Un sitio marcado para cenar cuenta como la cena aunque se llegue pronto: se va a su hora y lo de antes es tiempo libre.
{
  const tarde = agenda({ dias: 1 }, 1, [{ tipo: 'monumento', estancia: 300 }, { tipo: 'comida', turno: 'cena', estancia: 60 }], [0, 15]);
  assert.equal(tarde.horas[1].llega, 19 * 60 + 30);
  // Las 5 h de visita, la comida de mediodía que se sugiere (1 h) y 15 min de camino: llega a las 15:15.
  assert.equal(tarde.horas[1].libre, 19 * 60 + 30 - (9 * 60 + 300 + 60 + 15));
  assert.ok(!tarde.comidas.some((c) => c.tipo === 'cena'));
  // Por la nota («Cena…») también vale.
  assert.ok(!agenda({ dias: 1 }, 1, [{ tipo: 'comida', nota: 'Cena con trenecitos' }], [0]).comidas.some((c) => c.tipo === 'cena'));
}
// Las horas de comer y cenar son las del país: en España a las 14 y a las 21; en Chequia a las 12 y a las 18:30.
{
  assert.deepEqual(horasDeComer({ pais: 'ES' }), { comida: 840, cena: 1260 });
  assert.deepEqual(horasDeComer({ pais: 'CZ' }), { comida: 720, cena: 1110 });
  assert.deepEqual(horasDeComer({}), { comida: 780, cena: 1170 });
  assert.deepEqual(horasDeComer({ zona: { pais: 'ES' } }), { comida: 840, cena: 1260 });
  const cena = [{ tipo: 'monumento' }, { tipo: 'comida', turno: 'cena' }];
  assert.equal(agenda({ dias: 1, pais: 'ES' }, 1, cena, [0, 0]).horas[1].llega, 21 * 60);
  assert.equal(agenda({ dias: 1, pais: 'CZ' }, 1, cena, [0, 0]).horas[1].llega, 18 * 60 + 30);
  // Sin sitio para comer, en España se propone a partir de las 14:30 (media hora después de su hora).
  const largo = [{ tipo: 'museo', estancia: 360 }, { tipo: 'monumento' }];
  assert.equal(agenda({ dias: 1, pais: 'ES' }, 1, largo, [0, 0]).comidas.find((c) => c.tipo === 'comida').hora, 15 * 60);
  assert.equal(agenda({ dias: 1, pais: 'CZ' }, 1, largo, [0, 0]).comidas.find((c) => c.tipo === 'comida').hora, 15 * 60);
  assert.equal(agenda({ dias: 1, pais: 'CZ' }, 1, [{ tipo: 'museo', estancia: 210 }, { tipo: 'monumento' }], [0, 0]).comidas.find((c) => c.tipo === 'comida').hora, 12 * 60 + 30);
}
// La hora de salida de cada día: desayunando en el hotel se sale a las 8:15 y el día cuenta desde ahí.
{
  const conSalida = { dias: 2, salidas: { 2: '08:15' } };
  assert.equal(inicioDelDia(conSalida, 2), 8 * 60 + 15);
  assert.equal(inicioDelDia(conSalida, 1), 9 * 60);
  assert.equal(agenda(conSalida, 2, [{ tipo: 'monumento' }], [20]).horas[0].llega, 8 * 60 + 35);
  assert.deepEqual(minutosUtiles(conSalida), [660, 705]);
  // El día de llegada, nunca antes de hora y media tras aterrizar.
  assert.equal(inicioDelDia({ dias: 2, ida: { llegada: '11:40' }, salidas: { 1: '08:00' } }, 1), 13 * 60 + 10);
  const [limpio] = validarViajes({ viajes: [{ dias: 2, lugares: [], salidas: { 2: '08:15', 5: '07:00', 1: 'pronto' } }] });
  assert.deepEqual(limpio.salidas, { 2: '08:15' });
}
assert.deepEqual(llegada.horas.map((h) => hora(h.llega)), ['12:30', '14:30']);
assert.ok(minutosTramo(p('', 0, 0), p('', 0, 0.01)) > 15 && minutosTramo(p('', 0, 0), p('', 0, 0.01)) < 25);

// El enlace de un viaje real de 8 lugares queda bastante más corto que antes (1087 caracteres).
const praga = validarViajes({ viajes: [{ id: 'cd801960-d101-4313-8b6c-e6dfbc286cd3', nombre: 'Marta', destino: 'Praga, Chequia', pais: 'CZ', dias: 5,
  zona: { lat: 50.08804, lon: 14.42076, radio: 15 }, consejos: [{ tipo: 'comida', texto: 'holaa' }], lugares: [
    ['Museo Nacional de Praga', 50.0798433, 14.4304172, 1, ''], ['Galería Nacional de Praga', 50.101111, 14.4325, 1, ''],
    ['Plaza de Wenceslao', 50.082308, 14.426141, 2, ''], ['Iglesia de Nuestra Señora en frente del Týn', 50.08771, 14.4227, 2, 'Iglesia en la ciudad vieja de Praga'],
    ['Plaza de la Ciudad Vieja', 50.0875, 14.42138889, 3, 'Plaza histórica situada en la ciudad vieja de Praga'], ['Puente Carlos', 50.08638889, 14.41194444, 4, 'Puente en Praga, República Checa'],
    ['Castillo de Praga', 50.09, 14.4, 4, ''], ['Catedral de San Vito', 50.09083333, 14.40055556, 5, 'Templo de Praga'],
  ].map(([nombre, lat, lon, dia, direccion]) => ({ nombre, lat, lon, dia, direccion, horario: 'Mo-Su 09:00-17:00', foto: 'https://upload.wikimedia.org/x.jpg' })) }] })[0];
const corto = await empaquetar(praga);
assert.ok(corto.length < 750, `enlace de ${corto.length} caracteres`);
const pragaRecibida = await desempaquetar(corto);
assert.deepEqual(pragaRecibida.lugares.map((l) => [l.nombre, l.dia, l.tipo]), praga.lugares.map((l) => [l.nombre, l.dia, l.tipo]));
assert.equal(pragaRecibida.consejos[0].texto, 'holaa');
assert.equal(pragaRecibida.zona.lat, 50.08804);

// Viajes compartidos: lo que es de cada móvil no se sube, y el código de la nube se valida.
const compartido = validarViajes({ viajes: [{ id: 'local', nombre: 'Roma', dias: 2, ocultos: [1], nube: { id: '4f773d3134004bd3', version: 3 }, lugares: [] }] })[0];
assert.deepEqual(compartido.nube, { id: '4f773d3134004bd3', version: 3, pendiente: false, base: null });
assert.deepEqual(Object.keys(datosNube(compartido)).filter((k) => ['id', 'nube', 'ocultos'].includes(k)), []);
assert.equal(validarViajes({ viajes: [{ lugares: [], nube: { id: '../otra', version: 1 } }] })[0].nube, null);

{
// Juntar cambios hechos a la vez en dos móviles.
const L = (id, extra = {}) => ({ id, nombre: id, dia: 1, ...extra });
const comun = { nombre: 'Roma', dias: 3, notasDia: {}, lugares: [L('a'), L('b'), L('c')], consejos: [{ id: 'k1', texto: 'uno' }] };
// Yo muevo «b» al día 2 y añado «d»; la otra persona añade un consejo, quita «c» y cambia el nombre.
const miaV = { ...comun, lugares: [L('a'), L('b', { dia: 2 }), L('c'), L('d')] };
const suyaV = { ...comun, nombre: 'Roma en mayo', lugares: [L('a'), L('b')], consejos: [...comun.consejos, { id: 'k2', texto: 'dos' }] };
const junto = fusionar(comun, miaV, suyaV);
assert.equal(junto.nombre, 'Roma en mayo');
assert.deepEqual(junto.lugares.map((l) => `${l.id}${l.dia}`), ['a1', 'b2', 'd1']);
assert.deepEqual(junto.consejos.map((c) => c.id), ['k1', 'k2']);
// Los dos tocan la misma parada en campos distintos: se quedan los dos cambios.
const dosCampos = fusionar(comun, { ...comun, lugares: [L('a', { nota: 'mía' }), L('b'), L('c')] }, { ...comun, lugares: [L('a', { estancia: 90 }), L('b'), L('c')] });
assert.deepEqual(dosCampos.lugares[0], L('a', { nota: 'mía', estancia: 90 }));
// El orden lo pone quien reordena, y lo nuevo del otro va detrás de su vecino.
const orden = fusionar(comun, { ...comun, lugares: [L('c'), L('b'), L('a')] }, { ...comun, lugares: [L('a'), L('x'), L('b'), L('c')] });
assert.deepEqual(orden.lugares.map((l) => l.id), ['c', 'b', 'a', 'x']);
assert.equal(fusionar(null, miaV, suyaV), miaV);
assert.equal(resumenCambios(comun, suyaV), 'ha quitado 1 lugar y ha añadido 1 consejo');
assert.equal(resumenCambios(comun, { ...comun, nombre: 'Otro' }), 'ha cambiado el viaje');
}

// La versión de la caché y la de las novedades van juntas: si no, no sale el aviso de actualización o sale mal.
{
  const { readFileSync } = await import('node:fs');
  const { NOVEDADES } = await import('./novedades.js');
  assert.match(readFileSync(new URL('./sw.js', import.meta.url), 'utf8'), new RegExp(`const CACHE = 'rumbo-${NOVEDADES[0].version}';`));
  assert.ok(NOVEDADES.every((n, i) => !i || n.version < NOVEDADES[i - 1].version));
}

// Un viaje grande del asistente no pierde lugares por situar (antes se cortaba en 40).
assert.equal(validarViajes({ viajes: [{ lugares: [], porSituar: Array.from({ length: 41 }, (_, i) => ({ nombre: `Sitio ${i}` })) }] })[0].porSituar.length, 41);

// Atardecer: en Praga el 10 de diciembre el sol se pone hacia las 15:58 (14:58 UTC); en Madrid el 21 de junio, hacia las 21:48 (19:48 UTC).
const enMinutosUTC = (d) => d.getUTCHours() * 60 + d.getUTCMinutes();
assert.ok(Math.abs(enMinutosUTC(atardecer('2026-12-10', 50.0875, 14.4213)) - (14 * 60 + 58)) <= 4);
assert.ok(Math.abs(enMinutosUTC(atardecer('2026-06-21', 40.4168, -3.7038)) - (19 * 60 + 48)) <= 4);
assert.equal(atardecer('2026-12-21', 78.2, 15.6), null);

// Salida al aeropuerto: vuelo a las 6:40, hotel a unos 12 km → hacia las 4:00, de madrugada.
const conVuelo = {
  dias: 5, hoteles: [{ lat: 50.0905, lon: 14.4290, desde: 1 }],
  vuelta: { salida: '06:40', desde: { iata: 'PRG', lat: 50.1008, lon: 14.26 } },
};
const salida = salidaAeropuerto(conVuelo);
assert.ok(salida.sale >= 3 * 60 + 50 && salida.sale <= 4 * 60 + 10, `sale ${salida.sale}`);
assert.equal(salida.madrugada, true);
assert.equal(salida.desdeHotel, true);
assert.equal(salidaAeropuerto({ dias: 2, hoteles: [], vuelta: { salida: '01:00' } }).anterior, true);
assert.equal(salidaAeropuerto({ dias: 2, hoteles: [], vuelta: null }), null);

assert.equal(monedaDe('CZ'), 'CZK');
assert.equal(monedaDe('ES'), 'EUR');
assert.equal(monedaDe('XX'), '');

// Pendientes, platos y datos del hotel se guardan y se juntan como el resto.
const conListas = validarViajes({ viajes: [{ dias: 2, lugares: [], tareas: [{ texto: 'Reservar barco' }, { texto: ' ' }], probar: [{ nombre: 'Svíčková', probado: true }],
  hoteles: [{ nombre: 'Bílá Labuť', lat: 50.09, lon: 14.43, checkin: '14:00', checkout: '12:00', notas: 'Consigna' }] }] })[0];
assert.deepEqual(conListas.tareas.map((t) => [t.texto, t.hecha]), [['Reservar barco', false]]);
assert.equal(conListas.probar[0].probado, true);
assert.deepEqual([conListas.hoteles[0].checkin, conListas.hoteles[0].checkout, conListas.hoteles[0].notas], ['14:00', '12:00', 'Consigna']);
{
  const t1 = { id: 't1', texto: 'Reservar barco', hecha: false };
  const juntas = fusionar({ tareas: [t1], probar: [] }, { tareas: [{ ...t1, hecha: true }], probar: [] }, { tareas: [t1, { id: 't2', texto: 'Taxi', hecha: false }], probar: [] });
  assert.deepEqual(juntas.tareas.map((t) => `${t.texto}:${t.hecha}`), ['Reservar barco:true', 'Taxi:false']);
}

// Dormir la última noche en un hotel del aeropuerto: trayecto corto y sin prisas de taxi.
{
  const ramada = salidaAeropuerto({ dias: 5, hoteles: [{ nombre: 'Bílá Labuť', lat: 50.09, lon: 14.43, desde: 1 }, { nombre: 'Ramada Airport Hotel Praha', lat: 50.0998, lon: 14.2867, desde: 4 }], vuelta: { salida: '06:50' } });
  assert.deepEqual([ramada.trayecto, ramada.sale, ramada.cerca], [15, 4 * 60 + 25, true]);
  // Aunque el aeropuerto esté a menos de 2 km, el traslado se cuenta en coche.
  const cerca = salidaAeropuerto({ dias: 1, hoteles: [{ nombre: 'Hotel', lat: 50.0998, lon: 14.2867, desde: 1 }], vuelta: { salida: '10:00', desde: { iata: 'PRG', lat: 50.1008, lon: 14.26 } } });
  assert.ok(cerca.trayecto <= 12 && cerca.cerca);
}

// Horas sin «:60» y una cena temprana cuenta como cena.
assert.equal(hora(16 * 60 + 59.7), '17:00');
assert.equal(hora(24 * 60 + 5), '00:05');
{
  const conCena = agenda({ dias: 1 }, 1, [{ tipo: 'monumento', estancia: 540 }, { tipo: 'comida' }], [0, 0]);
  assert.equal(conCena.horas[1].llega, 19 * 60);
  assert.deepEqual(conCena.comidas.map((c) => c.tipo), ['comida']);
}

// Organizar por horas: una visita de 4 horas se queda sola en su día y las cortas van juntas en el otro.
{
  const larga = { id: 'M', lat: 0, lon: 0, tipo: 'museo', estancia: 240 };
  const cortas = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, lat: 0, lon: 0.002 * (i + 1), tipo: 'otro', estancia: 20 }));
  const r = organizarTodo({ dias: 2, hoteles: [], lugares: [larga, ...cortas] });
  const diaDe = Object.fromEntries(r.map((l) => [l.id, l.dia]));
  assert.ok(cortas.every((c) => diaDe[c.id] !== diaDe.M), JSON.stringify(diaDe));
}
// Un sitio que cierra los jueves no cae en jueves (el viaje empieza un jueves).
{
  const lugares = [
    { id: 'x', lat: 0, lon: 0, tipo: 'museo', horario: 'Mo-We,Fr-Su 10:00-18:00' },
    { id: 'a', lat: 0, lon: 0.001, tipo: 'otro' }, { id: 'b', lat: 0, lon: 0.002, tipo: 'otro' },
    { id: 'c', lat: 0, lon: 0.003, tipo: 'otro' }, { id: 'd', lat: 0, lon: 0.004, tipo: 'otro' },
  ];
  const r = organizarTodo({ dias: 2, fecha: '2026-12-10', hoteles: [], lugares });
  assert.equal(r.find((l) => l.id === 'x').dia, 2);
}
// Las comidas a su hora: café al empezar, comida a mediodía entre visitas, cena al final y copas lo último.
{
  const hotel = { lat: 0, lon: 0 };
  const lugares = [
    { id: 'B', lat: 0, lon: 0.004, tipo: 'copas' }, { id: 'L1', lat: 0, lon: 0.005, tipo: 'comida' }, { id: 'L2', lat: 0, lon: 0.001, tipo: 'comida' },
    { id: 'V1', lat: 0, lon: 0.002, tipo: 'monumento', estancia: 90 }, { id: 'V2', lat: 0, lon: 0.003, tipo: 'monumento', estancia: 90 },
    { id: 'V3', lat: 0, lon: 0.006, tipo: 'monumento', estancia: 90 }, { id: 'V4', lat: 0, lon: 0.007, tipo: 'monumento', estancia: 90 },
    { id: 'C', lat: 0, lon: 0.008, tipo: 'cafe' }, { id: 'M', lat: 0, lon: 0.0035, tipo: 'mirador' },
  ];
  const orden = organizarTodo({ dias: 1, hoteles: [{ ...hotel, desde: 1 }], lugares }).map((l) => l.id);
  assert.equal(orden[0], 'C');
  assert.equal(orden.at(-1), 'B');
  const comer = orden.findIndex((id) => id.startsWith('L'));
  assert.ok(comer > 1 && comer < orden.length - 3, orden.join());
  assert.ok(orden.at(-2).startsWith('L') && orden.at(-3) === 'M', orden.join());
  // Ordenar cada día aplica lo mismo sin cambiar a nadie de día.
  assert.deepEqual(ordenarDias({ dias: 1, hoteles: [{ ...hotel, desde: 1 }], lugares: lugares.map((l) => ({ ...l, dia: 1 })) }).map((l) => l.id), orden);
}
// Los restaurantes se reparten: no se juntan cuatro en el mismo día habiendo otro.
{
  const lugares = [
    ...['V1', 'V2', 'V3', 'V4'].map((id, i) => ({ id, lat: 0, lon: i * 0.02, tipo: 'monumento' })),
    ...['R1', 'R2', 'R3', 'R4'].map((id) => ({ id, lat: 0, lon: 0.001, tipo: 'comida' })),
  ];
  const r = organizarTodo({ dias: 2, hoteles: [], lugares });
  const porDia = [1, 2].map((d) => r.filter((l) => l.dia === d && l.tipo === 'comida').length);
  assert.deepEqual(porDia, [2, 2]);
}
// Los que no caben en ningún día se quedan sin día, como alternativas.
{
  const lugares = [
    { id: 'V', lat: 0, lon: 0, tipo: 'monumento' },
    ...['R1', 'R2', 'R3', 'R4'].map((id) => ({ id, lat: 0, lon: 0.001, tipo: 'comida' })),
  ];
  const r = organizarTodo({ dias: 1, hoteles: [], lugares });
  assert.equal(r.length, 5);
  assert.equal(r.filter((l) => l.tipo === 'comida' && l.dia === 1).length, 2);
  assert.equal(r.filter((l) => !l.dia).length, 2);
}
// Con la hora de la puesta, el mirador no se deja para el final si así se vería de noche.
{
  const lugares = ['V1', 'V2', 'V3', 'V4'].map((id, i) => ({ id, lat: 0, lon: i * 0.002, tipo: 'monumento', estancia: 120 }));
  lugares.push({ id: 'M', lat: 0, lon: 0.003, tipo: 'mirador' });
  const v = { dias: 1, hoteles: [], lugares };
  assert.equal(organizarTodo(v).at(-1).id, 'M');
  const orden = organizarTodo(v, { puesta: () => 16 * 60 }).map((l) => l.id);
  assert.ok(orden.indexOf('M') < orden.length - 1, orden.join());
}
// Transporte público: los trayectos largos van en él, con su espera, y los mapas reciben un enlace por trayecto.
{
  const [a, b, c] = [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.1 }, { lat: 0, lon: 0.2 }];
  assert.ok(minutosTramo(a, b, 'publico') > minutosTramo(a, b));
  assert.equal(minutosTramo(a, { lat: 0, lon: 0.001 }, 'publico'), minutosTramo(a, { lat: 0, lon: 0.001 }));
  assert.deepEqual(tramosRuta([a, b, c], 'publico').map((t) => t.modo), ['publico']);
  const enlaces = enlacesRuta('google', [a, b, c], 'publico');
  assert.equal(enlaces.length, 2);
  assert.ok(enlaces.every((e) => e.href.includes('travelmode=transit') && !e.href.includes('waypoints')));
  assert.equal(validarViajes({ viajes: [{ lugares: [], movilidad: 'publico' }] })[0].movilidad, 'publico');
  assert.equal('movilidad' in validarViajes({ viajes: [{ lugares: [] }] })[0], false);
}
// Avisos de horario al llegar: cerrado, aún sin abrir o a punto de cerrar.
{
  assert.equal(avisoHorario(['10:00-18:00'], 12 * 60), null);
  assert.deepEqual(avisoHorario(['10:00-18:00'], 17 * 60 + 20), { tipo: 'justo', cierra: 18 * 60 });
  assert.deepEqual(avisoHorario(['10:00-18:00'], 9 * 60 + 15), { tipo: 'antes', abre: 10 * 60 });
  assert.deepEqual(avisoHorario(['10:00-18:00'], 19 * 60), { tipo: 'cerrado', cierra: 18 * 60 });
  assert.deepEqual(avisoHorario(['11:00-15:00', '18:00-23:00'], 16 * 60), { tipo: 'antes', abre: 18 * 60 });
  assert.equal(avisoHorario(['18:00-02:00'], 22 * 60), null);
  assert.equal(avisoHorario([], 12 * 60), null);
}
// Teselas para usar el mapa sin conexión: el recuadro con poco zoom y el entorno de cada punto con mucho.
{
  const t = teselasDe([{ lat: 50.087, lon: 14.421 }, { lat: 50.09, lon: 14.4 }]);
  const de = (z) => t.filter(([zz]) => zz === z);
  assert.ok(de(10).length >= 1 && de(16).length > de(14).length);
  assert.ok(t.some(([z, x, y]) => z === 16 && x === 35393 && y === 22201), 'la tesela del centro de Praga');
  assert.equal(new Set(t.map((x) => x.join('/'))).size, t.length);
  assert.ok(t.length < 1500, String(t.length));
  assert.deepEqual(teselasDe([]), []);
}
// Texto de los avisos de cambios en un viaje compartido: tiene que decir qué ha pasado exactamente.
{
  const base = {
    nombre: 'Praga', destino: 'Praga, Chequia', dias: 4, fecha: '2026-12-10', editadoPor: 'Santi', nota: '', notasDia: {},
    ida: { numero: 'FR1', salida: '08:00', llegada: '11:40' }, vuelta: null,
    hoteles: [{ nombre: 'Bila Labut', desde: 1, checkin: '14:00' }],
    lugares: [{ id: 'a', nombre: 'Karlův most', dia: 1, tipo: 'monumento' }, { id: 'b', nombre: 'Petřín', dia: 2, tipo: 'mirador' }, { id: 'c', nombre: 'Lennon', dia: 2, tipo: 'otro' }],
    consejos: [], tareas: [{ id: 't', texto: 'Reservar el barco', hecha: false }], probar: [{ id: 'p', nombre: 'Trdelník', probado: false }],
  };
  const con = (cambios) => ({ ...structuredClone(base), editadoPor: 'Marta', ...cambios });
  const lugares = (...extra) => [...base.lugares, ...extra];
  const d = (cambios) => describirCambio(base, con(cambios));
  assert.equal(d({ nombre: 'Primer viaje de novios' }), 'Marta ha cambiado el nombre del viaje de «Praga» a «Primer viaje de novios»');
  assert.equal(d({ fecha: '2026-12-12' }), 'Marta ha cambiado el primer día al 12 de diciembre');
  assert.equal(d({ dias: 5 }), 'Marta ha cambiado el viaje a 5 días');
  assert.equal(d({ movilidad: 'publico' }), 'Marta ha elegido moverse en transporte público');
  assert.equal(d({ vuelta: { numero: 'FR2', salida: '06:50' } }), 'Marta ha cambiado el vuelo de vuelta (FR2, sale a las 06:50)');
  assert.equal(d({ hoteles: [...base.hoteles, { nombre: 'Ramada Airport', desde: 4 }] }), 'Marta ha añadido el hotel «Ramada Airport» desde el día 4');
  assert.equal(d({ hoteles: [{ ...base.hoteles[0], checkin: '15:00' }] }), 'Marta ha cambiado los datos del hotel «Bila Labut»');
  assert.equal(d({ lugares: lugares({ id: 'x', nombre: 'Sephora', dia: 1 }) }), 'Marta ha añadido «Sephora» al día 1');
  assert.equal(d({ lugares: lugares({ id: 'x', nombre: 'Sephora', dia: 1 }, { id: 'y', nombre: 'Lego', dia: 1 }) }), 'Marta ha añadido «Sephora» y «Lego» al día 1');
  assert.equal(d({ lugares: [base.lugares[0]] }), 'Marta ha quitado «Petřín» y «Lennon»');
  assert.equal(d({ lugares: [base.lugares[0], { ...base.lugares[1], dia: 0 }, base.lugares[2]] }), 'Marta ha movido «Petřín» a «Sin día»');
  assert.equal(d({ lugares: [base.lugares[0], base.lugares[2], base.lugares[1]] }), 'Marta ha cambiado el orden del día 2');
  assert.equal(d({ lugares: [{ ...base.lugares[0], nota: 'Ir al amanecer' }, base.lugares[1], base.lugares[2]] }), 'Marta ha cambiado la nota de «Karlův most»: «Ir al amanecer»');
  assert.equal(d({ lugares: [{ ...base.lugares[0], estancia: 90 }, base.lugares[1], base.lugares[2]] }), 'Marta ha puesto 1 h 30 en «Karlův most»');
  assert.equal(d({ nota: 'Llevar adaptador' }), 'Marta ha cambiado la nota del viaje: «Llevar adaptador»');
  assert.equal(d({ notasDia: { 2: 'Subir en funicular' } }), 'Marta ha cambiado la nota del día 2: «Subir en funicular»');
  assert.equal(d({ tareas: [{ ...base.tareas[0], hecha: true }] }), 'Marta ha tachado «Reservar el barco»');
  assert.equal(d({ probar: [{ ...base.probar[0], probado: true }] }), 'Marta ha probado «Trdelník»');
  assert.equal(d({ probar: [...base.probar, { id: 'q', nombre: 'Svíčková' }] }), 'Marta ha añadido «Svíčková» para probar');
  // El aviso dice a qué apartado de consejos va lo añadido, si es uno solo.
  assert.equal(d({ consejos: [{ id: 'k', tipo: 'dinero', texto: 'Llevar coronas en efectivo' }] }), 'Marta ha añadido a 💶 Dinero y propinas el consejo «Llevar coronas en efectivo»');
  assert.equal(d({ consejos: [{ id: 'k', texto: 'Sin tipo' }] }), 'Marta ha añadido a 📝 Otros el consejo «Sin tipo»');
  assert.equal(d({ consejos: [{ id: 'k', tipo: 'comida', texto: 'Supplì' }, { id: 'j', tipo: 'comida', texto: 'Carbonara' }] }), 'Marta ha añadido a 🍽️ Comida 2 consejos: «Supplì» y «Carbonara»');
  assert.equal(d({ consejos: [{ id: 'k', tipo: 'comida', texto: 'Supplì' }, { id: 'j', tipo: 'transporte', texto: 'Metro A' }] }), 'Marta ha añadido 2 consejos: «Supplì» y «Metro A»');
  assert.deepEqual(APARTADOS, Object.fromEntries(TIPOS_CONSEJO.map((t) => [t.id, `${t.icono} ${t.nombre}`])));
  assert.equal(d({ nombre: 'Novios', nota: 'x', fecha: '2026-12-11' }), 'Marta ha cambiado el nombre del viaje de «Praga» a «Novios», ha cambiado el primer día al 11 de diciembre y una cosa más');
  // Lo que no cambia nada visible no avisa; sin la versión anterior, un aviso genérico.
  assert.equal(d({}), null);
  assert.equal(d({ notasDia: {}, consejos: null }), null);
  assert.equal(describirCambio(null, con({})), 'Marta ha cambiado el viaje');
  assert.equal(describirCambio(base, { ...con({ lugares: [base.lugares[0], base.lugares[1]] }), editadoPor: '' }), 'Alguien ha quitado «Lennon»');
}

// Categorías nuevas, palabras checas y etiquetas de OpenStreetMap.
assert.equal(adivinarCategoria('Kostel sv. Mikuláše'), 'iglesia');
assert.equal(adivinarCategoria('Pivnice U Pinkasů'), 'cerveceria');
assert.equal(adivinarCategoria('Havelské tržiště'), 'mercado');
assert.equal(adivinarCategoria('Karlův most'), 'monumento');
assert.equal(adivinarCategoria('Sephora'), 'compras');
assert.equal(categoriaOsm('amenity', 'biergarten'), 'cerveceria');
assert.equal(categoriaOsm('amenity', 'nightclub'), 'nocturno');
assert.equal(categoriaOsm('shop', 'cosmetics'), 'compras');
assert.equal(categoriaOsm('shop', 'bakery'), 'cafe');
assert.equal(categoriaOsm('tourism', 'attraction'), '');
assert.equal(categoriaOsm(undefined, undefined), '');

// La noche va al final del día, detrás de bares y cervecerías.
{
  const v = { dias: 1, hoteles: [], lugares: [
    { id: 'n', nombre: 'Club', tipo: 'nocturno', lat: 50.08, lon: 14.42, dia: 1 },
    { id: 'c', nombre: 'Pivnice', tipo: 'cerveceria', lat: 50.081, lon: 14.421, dia: 1 },
    { id: 'm', nombre: 'Museo', tipo: 'museo', lat: 50.082, lon: 14.422, dia: 1 },
  ] };
  assert.deepEqual(ordenarDias(v).map((l) => l.id), ['m', 'c', 'n']);
}

// Tiendas de una cadena: la más cercana primero, aviso si hay otra más cerca y cambio de un toque.
{
  const hotel = { lat: 50.0893, lon: 14.4290 };
  const lejos = { nombre: 'Sephora', direccion: 'Plzeňská', lat: 50.0726, lon: 14.4019 };
  const cerca = { nombre: 'Sephora', direccion: 'Na Příkopě', lat: 50.0851, lon: 14.4252 };
  const otra = { nombre: 'Palladium', direccion: 'náměstí Republiky 1', lat: 50.0894, lon: 14.4296 };
  assert.deepEqual(ordenarSedes([lejos, otra, cerca], [hotel]), [cerca, lejos, otra]);
  assert.deepEqual(ordenarSedes([lejos, otra], [hotel]), [lejos, otra]);
  assert.deepEqual(ordenarSedes([lejos, cerca], []), [lejos, cerca]);
  assert.deepEqual(otrasSedes([lejos, otra, cerca], lejos), [{ direccion: 'Na Příkopě', lat: cerca.lat, lon: cerca.lon }]);

  const v = { dias: 2, zona: { lat: 50.08, lon: 14.43 }, hoteles: [{ nombre: 'Hotel', ...hotel, desde: 1 }], lugares: [] };
  const l = { id: 's', ...lejos, dia: 0, horario: 'Mo-Su 10:00-20:00', sedes: otrasSedes([lejos, cerca], lejos) };
  v.lugares.push(l);
  assert.deepEqual(puntosCercanos(v, l), v.hoteles);
  const sede = sedeMasCercana(l, puntosCercanos(v, l));
  assert.equal(sede.direccion, 'Na Příkopě');
  assert.ok(sede.km < 0.6);
  cambiarSede(l, sede);
  assert.equal(l.direccion, 'Na Příkopě');
  assert.equal(l.horario, undefined);
  assert.deepEqual(l.sedes, [{ direccion: 'Plzeňská', lat: lejos.lat, lon: lejos.lon }]);
  assert.equal(sedeMasCercana(l, puntosCercanos(v, l)), null);
  // En un día, cuenta lo cerca que queda de las demás paradas de ese día.
  l.dia = 1;
  v.lugares.push({ id: 'x', nombre: 'Plzeňská 8', lat: 50.0727, lon: 14.4020, dia: 1 });
  v.hoteles = [];
  assert.equal(sedeMasCercana(l, puntosCercanos(v, l)).direccion, 'Plzeňská');
  // Las tiendas se guardan y se validan con el viaje.
  const [guardado] = validarViajes({ viajes: [{ lugares: [{ ...l, sedes: [...l.sedes, { lat: 'mal' }] }] }] });
  assert.deepEqual(guardado.lugares[0].sedes, l.sedes);
}
console.log('tiendas y categorías: correcto');

// Sin día solo se reparten los marcados; el resto se queda como alternativa y lo repartido deja de estar marcado.
{
  const v = { dias: 2, hoteles: [], lugares: [
    { id: 'a', nombre: 'A', lat: 0, lon: 0, dia: 1, tipo: 'museo' },
    { id: 'm', nombre: 'M', lat: 0, lon: 0.01, dia: 0, tipo: 'museo', organizar: true },
    { id: 'x', nombre: 'X', lat: 0, lon: 0.02, dia: 0, tipo: 'museo' },
    { id: 'y', nombre: 'Y', lat: 0, lon: 0.03, dia: 0, tipo: 'museo', organizar: false },
  ] };
  const r = organizar(v);
  const de = (id) => r.find((l) => l.id === id);
  assert.ok(de('m').dia >= 1);
  assert.equal(de('m').organizar, undefined);
  assert.equal(de('x').dia, 0);
  assert.equal(de('y').dia, 0);
  assert.deepEqual(r.slice(-2).map((l) => l.id), ['x', 'y']);
  assert.ok(organizar(v, { todos: true }).every((l) => l.dia >= 1));
  assert.equal(validarViajes({ viajes: [{ lugares: [{ ...v.lugares[1] }] }] })[0].lugares[0].organizar, true);
  assert.equal(validarViajes({ viajes: [{ lugares: [{ ...v.lugares[2] }] }] })[0].lugares[0].organizar, false);
}
console.log('alternativas sin día: correcto');

// Aeropuerto ↔ hotel: al llegar al primer hotel y al volver desde el último, aunque los aeropuertos sean distintos.
{
  const prg = { iata: 'PRG', nombre: 'Václav Havel', lat: 50.1008, lon: 14.26 };
  const bru = { iata: 'BRQ', nombre: 'Brno', lat: 49.1513, lon: 16.6944 };
  const praga = { nombre: 'Hotel Praga', lat: 50.0893, lon: 14.429, desde: 1 };
  const brno = { nombre: 'Hotel Brno', lat: 49.195, lon: 16.608, desde: 3 };
  const v = { dias: 4, hoteles: [praga, brno], lugares: [], ida: { hasta: prg, llegada: '10:00' }, vuelta: { desde: bru, salida: '18:00' } };
  assert.deepEqual(traslados(v), [
    { id: 'llegada', dia: 1, desde: prg, hasta: praga },
    { id: 'salida', dia: 4, desde: brno, hasta: bru },
  ]);
  // Si hay que salir antes de medianoche (vuelo a las 01:00), el trayecto de vuelta va la víspera.
  assert.equal(traslados({ ...v, vuelta: { desde: bru, salida: '01:00' } })[1].dia, 3);
  // Sin hotel o sin vuelos, no hay trayecto.
  assert.deepEqual(traslados({ ...v, hoteles: [] }), []);
  assert.deepEqual(traslados({ ...v, ida: null, vuelta: null }), []);
  assert.equal(traslados({ ...v, dias: 1, hoteles: [praga], vuelta: { desde: prg, salida: '20:00' } }).length, 2);
  assert.match(enlaceTrayecto('google', prg, praga, 'publico'), /travelmode=transit/);
  assert.match(enlaceTrayecto('waze', prg, praga, 'pie'), /google\.com.*travelmode=walking/);
  assert.match(enlaceTrayecto('waze', prg, praga, 'coche'), /^https:\/\/waze\.com/);
}
console.log('aeropuerto y hotel: correcto');

// Vídeos: varios por lugar, sin repetir, solo enlaces web, y el primero también como `enlace`.
assert.deepEqual(videosDe({ enlace: 'https://tiktok.com/a', videos: ['https://tiktok.com/b', 'https://tiktok.com/a', 'javascript:alert(1)', ''] }),
  { videos: ['https://tiktok.com/b', 'https://tiktok.com/a'], enlace: 'https://tiktok.com/b' });
assert.deepEqual(videosDe({}), { videos: [], enlace: '' });
{
  const [l] = validarViajes({ viajes: [{ lugares: [{ nombre: 'Bar', lat: 1, lon: 1, enlace: 'https://www.instagram.com/reel/x' }] }] })[0].lugares;
  assert.deepEqual(l.videos, ['https://www.instagram.com/reel/x']);
  assert.equal(l.enlace, 'https://www.instagram.com/reel/x');
}

// Cambios de otro, uno a uno y con dónde están, y el historial de 30 días que no va a la nube.
{
  const base = {
    nombre: 'Roma', dias: 2, hoteles: [], notasDia: {}, consejos: [], tareas: [], probar: [],
    lugares: [
      { id: 'a', nombre: 'Coliseo', lat: 41.89, lon: 12.49, dia: 1, tipo: 'monumento', nota: '' },
      { id: 'b', nombre: 'Panteón', lat: 41.898, lon: 12.476, dia: 1, tipo: 'monumento', nota: '' },
      { id: 'c', nombre: 'Foro', lat: 41.892, lon: 12.485, dia: 2, tipo: 'monumento', nota: '' },
    ],
  };
  const ahora = structuredClone(base);
  ahora.lugares[0].dia = 2;
  ahora.lugares[1].nota = 'Entrada gratis';
  ahora.lugares[1].videos = ['https://tiktok.com/v'];
  ahora.lugares = ahora.lugares.filter((l) => l.id !== 'c');
  ahora.lugares.push({ id: 'd', nombre: 'Trevi', lat: 41.9, lon: 12.48, dia: 0, tipo: 'monumento' });
  ahora.consejos.push({ id: 'k', texto: 'Agua en las fuentes' });
  const c = detallarCambios(base, ahora);
  const busca = (t) => c.find((x) => x.texto.includes(t));
  assert.deepEqual(busca('ha movido «Coliseo»'), { texto: 'ha movido «Coliseo»', lugar: 'a', dia: 2, antes: 'Día 1', ahora: 'Día 2' });
  assert.deepEqual(busca('nota de «Panteón»'), { texto: 'ha cambiado la nota de «Panteón»', lugar: 'b', dia: 1, antes: 'sin nota', ahora: 'Entrada gratis' });
  assert.equal(busca('un vídeo a «Panteón»').lugar, 'b');
  assert.deepEqual(busca('ha añadido «Trevi»'), { texto: 'ha añadido «Trevi» a «Sin día»', lugar: 'd', dia: 0 });
  assert.deepEqual(busca('ha quitado «Foro»'), { texto: 'ha quitado «Foro»', dia: 2, antes: 'Día 2' });
  assert.equal(busca('consejo «Agua').pantalla, 'consejos');
  assert.deepEqual(detallarCambios(base, structuredClone(base)), []);
  const soloOrden = structuredClone(base);
  soloOrden.lugares = [soloOrden.lugares[1], soloOrden.lugares[0], soloOrden.lugares[2]];
  assert.deepEqual(detallarCambios(base, soloOrden), [{ texto: 'ha cambiado el orden del día 1', dia: 1 }]);

  const v = { historial: [] };
  anotarCambios(v, 'Marta', [{ texto: 'viejo' }], new Date(Date.now() - 31 * 864e5));
  anotarCambios(v, 'Marta', c);
  assert.equal(v.historial.length, 1);
  assert.equal(v.historial[0].quien, 'Marta');
  const [conHistorial] = validarViajes({ viajes: [{ ...base, historial: v.historial }] });
  assert.equal(conHistorial.historial[0].cambios.length, c.length);
  assert.equal('historial' in datosNube(conHistorial), false);
  const mio = { ...conHistorial };
  actualizarViaje(mio, { ...validarViajes({ viajes: [base] })[0] });
  assert.equal(mio.historial.length, 1);
  // Deshacer o recibir datos de otro nunca le quita al viaje su enlace con la nube (si no, se duplicaba al tocar un aviso).
  const compartido = { ...conHistorial, nube: { id: 'abcdefgh12345678', version: 3, pendiente: false, base: null } };
  actualizarViaje(compartido, validarViajes({ viajes: [base] })[0]);
  assert.equal(compartido.nube?.id, 'abcdefgh12345678');
}
console.log('vídeos y cambios: correcto');

// Deshacer una tanda de cambios sin perder lo que se hizo después.
{
  const lugar = (id, dia, extra = {}) => ({ id, nombre: id, lat: 41.9, lon: 12.5, dia, ...extra });
  const v1 = { nombre: 'Praga', notasDia: {}, consejos: [], tareas: [], probar: [], lugares: [lugar('a', 3), lugar('b', 3), lugar('c', 1)] };
  // Marta mueve «a» al día 2, quita «c» y añade «d».
  const v2 = { ...structuredClone(v1), lugares: [lugar('a', 2), lugar('b', 3), lugar('d', 1)] };
  // Después, alguien pone una nota en «b».
  const ahora = { ...structuredClone(v2), lugares: [lugar('a', 2), lugar('b', 3, { nota: 'Reservar' }), lugar('d', 1)] };
  const r = deshacerCambio(v1, v2, ahora);
  const de = (id) => r.lugares.find((l) => l.id === id);
  assert.equal(de('a').dia, 3);
  assert.equal(de('b').nota, 'Reservar');
  assert.ok(de('c'));
  assert.equal(de('d'), undefined);
  // Si lo cambiado se volvió a cambiar luego, se respeta lo último.
  const otraVez = { ...structuredClone(v2), lugares: [lugar('a', 4), lugar('b', 3), lugar('d', 1)] };
  assert.equal(deshacerCambio(v1, v2, otraVez).lugares.find((l) => l.id === 'a').dia, 4);
}
console.log('deshacer: correcto');

// Avisos: vídeos nuevos y cambio de sitio de un lugar.
{
  const lugar = { id: 'a', nombre: 'Sephora', lat: 50.0726, lon: 14.4019, dia: 1 };
  const antes = { editadoPor: 'Marta', lugares: [lugar] };
  assert.equal(describirCambio(antes, { editadoPor: 'Marta', lugares: [{ ...lugar, videos: ['https://tiktok.com/x'] }] }), 'Marta ha añadido un vídeo a «Sephora»');
  assert.equal(describirCambio(antes, { editadoPor: 'Marta', lugares: [{ ...lugar, lat: 50.0851, lon: 14.4252 }] }), 'Marta ha cambiado dónde está «Sephora»');
  assert.equal(describirCambio(antes, { editadoPor: 'Marta', lugares: [{ ...lugar, lat: 50.07261 }] }), null);
}
console.log('avisos nuevos: correcto');

// Si ya es hora de comer al empezar el día, la comida va en el hueco que menos desvía, no delante de todo.
{
  const hotel = { nombre: 'Hotel', lat: 50.0907, lon: 14.4339, desde: 1 };
  const l = (id, tipo, lat, lon, estancia = 0) => ({ id, nombre: id, tipo, lat, lon, dia: 1, estancia });
  const v = {
    dias: 1, hoteles: [hotel], ida: { llegada: '11:40' }, lugares: [
      l('koruna', 'comida', 50.0855, 14.4217), l('republiky', 'compras', 50.0888, 14.4306, 45),
      l('plaza', 'monumento', 50.0874, 14.421, 60), l('puente', 'monumento', 50.0862, 14.4136, 45), l('cipu', 'comida', 50.0859, 14.4199),
    ],
  };
  assert.deepEqual(ordenarDias(v).map((x) => x.id), ['republiky', 'koruna', 'plaza', 'puente', 'cipu']);
}
console.log('comida en ruta: correcto');

// El orden exacto: coincide con probar todas las combinaciones, y la parada de la comida cumple su condición.
{
  let semilla = 7;
  const azar = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };
  const punto = (id) => ({ id, lat: 50 + azar() * 0.05, lon: 14.4 + azar() * 0.08 });
  function* perms(a, n = a.length) { if (n <= 1) { yield a.slice(); return; } for (let i = 0; i < n; i++) { yield* perms(a, n - 1); const j = n % 2 ? 0 : i; [a[j], a[n - 1]] = [a[n - 1], a[j]]; } }
  for (let prueba = 0; prueba < 5; prueba++) {
    const [ini, fin, ...ps] = Array.from({ length: 9 }, (_, i) => punto(`p${i}`));
    let mejor = Infinity;
    for (const p of perms([...ps])) mejor = Math.min(mejor, largo([ini, ...p, fin]));
    assert.ok(Math.abs(largo([ini, ...rutaCorta(ps, ini, fin), fin]) - mejor) < 1e-9);
    // La comida tiene que ir la tercera: de las rutas que lo cumplen, la más corta.
    const [comer, ...resto] = ps;
    const vale = (orden) => orden.indexOf(comer) === 2;
    let mejorConParada = Infinity;
    for (const p of perms([...ps])) if (vale(p)) mejorConParada = Math.min(mejorConParada, largo([ini, ...p, fin]));
    const orden = rutaConParada(resto, comer, ini, fin, vale);
    assert.ok(vale(orden));
    assert.ok(Math.abs(largo([ini, ...orden, fin]) - mejorConParada) < 1e-9);
  }
  assert.equal(rutaConParada([], { lat: 1, lon: 1 }, null, null, () => false), null);
}
console.log('orden exacto: correcto');

// Restaurantes para comer o para cenar: lo elegido, o lo que diga la nota; el organizador lo respeta.
{
  assert.equal(turnoDe({ nota: 'Cena (la comida llega en trenecitos).' }), 'cena');
  assert.equal(turnoDe({ nota: 'Comida rápida, o Ribs of Prague.' }), 'comida');
  assert.equal(turnoDe({ nota: 'Cocina casera.' }), '');
  assert.equal(turnoDe({ nota: 'Cena.', turno: 'comida' }), 'comida');
  const hotel = { nombre: 'Hotel', lat: 50.0907, lon: 14.4339, desde: 1 };
  const l = (id, tipo, lat, lon, extra = {}) => ({ id, nombre: id, tipo, lat, lon, dia: 1, ...extra });
  // La cena está de camino y la comida lejos: sin marcar, el organizador las cambiaría.
  const lugares = [l('visita', 'monumento', 50.075, 14.42, { estancia: 120 }), l('tren', 'comida', 50.077, 14.421, { nota: 'Cena.' }), l('bocata', 'comida', 50.089, 14.43, { nota: 'Comida.' })];
  const r = ordenarDias({ dias: 1, hoteles: [hotel], lugares });
  assert.equal(r.at(-1).id, 'tren');
  assert.ok(r.findIndex((x) => x.id === 'bocata') < r.findIndex((x) => x.id === 'tren'));
  assert.equal(validarViajes({ viajes: [{ lugares: [{ ...lugares[1], turno: 'cena' }] }] })[0].lugares[0].turno, 'cena');
  assert.equal(validarViajes({ viajes: [{ lugares: [{ ...lugares[1], turno: 'merienda' }] }] })[0].lugares[0].turno, '');
}
console.log('comida o cena: correcto');

// Añadir solo los marcados: cada uno al día y al hueco que menos desvía, sin tocar el orden de lo demás.
{
  const hotel = { nombre: 'Hotel', lat: 50.09, lon: 14.43, desde: 1 };
  const l = (id, dia, lat, lon, extra = {}) => ({ id, nombre: id, tipo: 'monumento', lat, lon, dia, ...extra });
  const v = { dias: 2, hoteles: [hotel], lugares: [
    l('a1', 1, 50.09, 14.40), l('a2', 1, 50.09, 14.38),
    l('b1', 2, 50.06, 14.43), l('b2', 2, 50.05, 14.43),
    l('marcado', 0, 50.09, 14.39, { organizar: true }), l('alternativa', 0, 50.055, 14.43),
    l('cena', 0, 50.051, 14.431, { tipo: 'comida', nota: 'Cena.', organizar: true }),
  ] };
  const r = meterMarcados(v);
  const de = (id) => r.find((x) => x.id === id);
  assert.deepEqual(r.filter((x) => x.dia === 1).map((x) => x.id), ['a1', 'marcado', 'a2']);
  assert.deepEqual(r.filter((x) => x.dia === 2).map((x) => x.id), ['b1', 'b2', 'cena']);
  assert.equal(de('alternativa').dia, 0);
  assert.equal(de('marcado').organizar, undefined);
}
console.log('añadir marcados: correcto');

// Horarios: el organizador espera a que abra, acaba antes de que cierre y lo tiene en cuenta al ordenar.
{
  // Sábado 12 de diciembre de 2026 es el día 3 de un viaje que empieza el jueves 10.
  const base = { dias: 3, fecha: '2026-12-10', hoteles: [{ nombre: 'Hotel', lat: 50.0907, lon: 14.4339, desde: 1 }] };
  assert.deepEqual(aperturaDe(base, 3, { horario: 'Mo-Fr 09:00-20:00; Sa 10:00-18:00' }), [[600, 1080]]);
  assert.equal(aperturaDe(base, 3, { horario: 'Mo-Fr 09:00-20:00' }), null);
  assert.equal(aperturaDe({ ...base, fecha: '' }, 3, { horario: '10:00-18:00' }), null);
  const l = (id, lat, lon, extra = {}) => ({ id, nombre: id, tipo: 'monumento', lat, lon, dia: 3, ...extra });
  // El museo (2 h, cierra a las 18:00) estaba el último por cercanía; con su horario va antes.
  const museo = l('museo', 50.0789, 14.431, { horario: '10:00-18:00', estancia: 120 });
  const otros = [l('a', 50.087, 14.421, { estancia: 120 }), l('b', 50.0865, 14.4114, { estancia: 120 }), l('c', 50.082, 14.427, { estancia: 90 })];
  const v = { ...base, lugares: [...otros, museo] };
  const r = ordenarDias(v).filter((x) => x.dia === 3);
  const plan = agenda(v, 3, r, r.map((x, i) => minutosTramo(i ? r[i - 1] : base.hoteles[0], x)));
  const i = r.indexOf(r.find((x) => x.id === 'museo'));
  assert.ok(plan.horas[i].sale <= 18 * 60, `el museo acaba a las ${hora(plan.horas[i].sale)}`);
  // Si se llega antes de que abra, la visita empieza al abrir.
  const pronto = rutaConHoras([l('callejon', 50.092, 14.404, { horario: '16:00-22:00', estancia: 30 })], { v: base, dia: 3, empieza: 15 * 60 });
  assert.equal(pronto.length, 1);
  const espera = agenda(base, 3, pronto, [0]);
  assert.equal(espera.horas[0].llega, 16 * 60);
  // Imposible de cumplir: null (y el organizador sigue como antes).
  assert.equal(rutaConHoras([l('x', 50, 14, { horario: '10:00-10:30', estancia: 60 })], { v: base, dia: 3, empieza: 9 * 60 }), null);
}
console.log('horarios: correcto');

// Mismo contenido aunque cambie el orden de los campos o quién lo guardó: no se sube ni se avisa.
assert.ok(mismoContenido({ nombre: 'Praga', dias: 5, editadoPor: 'IA' }, { dias: 5, nombre: 'Praga', editadoPor: 'Marta' }));
assert.ok(mismoContenido({ lugares: [{ id: 'a', nota: 'x', foto: undefined }] }, { lugares: [{ nota: 'x', id: 'a' }] }));
assert.ok(!mismoContenido({ lugares: [{ id: 'a', dia: 2 }] }, { lugares: [{ id: 'a', dia: 3 }] }));
assert.ok(!mismoContenido({ lugares: [{ id: 'a' }, { id: 'b' }] }, { lugares: [{ id: 'b' }, { id: 'a' }] }));
console.log('mismo contenido: correcto');

// Marcado para comer (o cenar, o desayunar): si ese día ya hay uno, ocupa su sitio y el otro pasa a «Sin día».
{
  const hotel = { nombre: 'Hotel', lat: 50.09, lon: 14.43, desde: 1 };
  const l = (id, dia, lat, lon, extra = {}) => ({ id, nombre: id, tipo: 'monumento', lat, lon, dia, ...extra });
  const v = { dias: 2, hoteles: [hotel], lugares: [
    l('museo', 1, 50.079, 14.431, { estancia: 120 }), l('porks', 1, 50.086, 14.41, { tipo: 'comida', nota: 'Comida.' }), l('plaza', 1, 50.087, 14.421),
    l('castillo', 2, 50.09, 14.40), l('glaubic', 2, 50.0876, 14.4035, { tipo: 'comida', turno: 'comida' }),
    l('mcdonalds', 0, 50.0805, 14.428, { tipo: 'comida', turno: 'comida', organizar: true }),
  ] };
  const r = meterMarcados(v);
  const de = (id) => r.find((x) => x.id === id);
  assert.deepEqual(r.filter((x) => x.dia === 1).map((x) => x.id), ['museo', 'mcdonalds', 'plaza']);
  assert.equal(de('porks').dia, 0);
  assert.equal(de('glaubic').dia, 2);
  // «Comida o cena»: se suma sin quitar nada.
  const sinTurno = meterMarcados({ ...v, lugares: v.lugares.map((x) => (x.id === 'mcdonalds' ? { ...x, turno: '' } : x)) });
  assert.equal(sinTurno.find((x) => x.id === 'porks').dia, 1);
  // Lo de desayunar va con los cafés, a primera hora, al organizar el día.
  assert.equal(turnoDe({ nota: 'Desayuno. Comprar el abono.' }), 'desayuno');
  const dia = ordenarDias({ dias: 1, hoteles: [hotel], lugares: [l('a', 1, 50.087, 14.421), l('b', 1, 50.0865, 14.4114), l('bocata', 1, 50.0875, 14.42, { tipo: 'comida', turno: 'desayuno' })] });
  assert.equal(dia[0].id, 'bocata');
}
console.log('turnos al añadir: correcto');

// Fotos que enlaza OpenStreetMap: solo de Wikimedia Commons (se piden reducidas) o la de su ficha de Wikidata.
assert.deepEqual(fotoOsm({ wikimedia_commons: 'File:Bar_Pepe.jpg' }), { archivo: 'Bar Pepe.jpg', wikidata: '' });
assert.deepEqual(fotoOsm({ wikimedia_commons: 'Category:Bars in Rome', wikidata: 'Q42' }), { archivo: '', wikidata: 'Q42' });
assert.equal(fotoOsm({ image: 'https://commons.wikimedia.org/wiki/File:Caf%C3%A9_Central.JPG' }).archivo, 'Café Central.JPG');
assert.equal(fotoOsm({ image: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/X_y.jpg/330px-X_y.jpg' }).archivo, 'X y.jpg');
assert.equal(fotoOsm({ image: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Bar%20Z.png' }).archivo, 'Bar Z.png');
assert.deepEqual(fotoOsm({ image: 'https://example.com/foto.jpg', wikidata: 'nada' }), { archivo: '', wikidata: '' });
assert.deepEqual(fotoOsm(), { archivo: '', wikidata: '' });
console.log('fotos de OpenStreetMap: correcto');

// Para las fotos, la misma palabra con otra terminación cuenta igual; palabras distintas, no.
assert.equal(parecidoFlexible('Zámek Průhonice', 'Průhonický zámek'), 1);
assert.equal(parecidoFlexible('Hlava Franze Kafky', 'Hlava Franze Kafka'), 1);
assert.equal(parecidoFlexible('Karlův most', 'Karlův most'), 1);
assert.ok(parecidoFlexible('Museo del Prado', 'Museo Reina Sofía') < 0.5);
assert.ok(parecidoFlexible('Santa María', 'Santo Tomás') < 0.5);
assert.equal(parecidoFlexible('Bar Pepe', 'Café Central'), 0);
console.log('parecido para fotos: correcto');

// Ya en el viaje: la misma foto (en cualquier tamaño) o cerca y con un nombre parecido.
{
  const foto = (px) => `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Narodni.jpg/${px}px-Narodni.jpg`;
  const guardado = { nombre: 'Národní muzeum', lat: 50.0789, lon: 14.4309, foto: foto(250) };
  assert.ok(mismoSitio({ nombre: 'Museo Nacional de Praga', lat: 50.0791, lon: 14.4312, foto: foto(330) }, guardado));
  assert.ok(mismoSitio({ nombre: 'Narodni muzeum', lat: 50.079, lon: 14.431 }, guardado));
  assert.ok(!mismoSitio({ nombre: 'Museo Nacional de Praga', lat: 50.0791, lon: 14.4312 }, guardado));
  assert.ok(!mismoSitio({ nombre: 'Národní muzeum', lat: 50.2, lon: 14.6 }, { ...guardado, foto: '' }));
}
console.log('ya en el viaje: correcto');

// Horas fijas: un espectáculo o algo que se mueve a una hora.
assert.deepEqual(pasesDe('12:00, 18:30'), [720, 1110]);
assert.equal(pasesDe(':00').length, 24);
assert.equal(pasesDe(':00, :30').length, 48);
assert.equal(pasesDe('a las doce'), null);
assert.equal(pasesDe(''), null);
assert.equal(siguientePase({ dias: 1 }, 1, { pases: ':00' }, 12 * 60 + 40), 13 * 60);
assert.equal(siguientePase({ dias: 1 }, 1, { pases: ':00' }, 13 * 60), 13 * 60);
assert.equal(siguientePase({ dias: 1 }, 1, { pases: '12:00' }, 12 * 60 + 5), null);
assert.equal(siguientePase({ dias: 1 }, 1, {}, 600), null);
{
  // La agenda hace llegar al siguiente pase y cuenta la espera.
  const [, kafka] = agenda({ dias: 1 }, 1, [{ tipo: 'monumento', estancia: 50 }, { tipo: 'monumento', estancia: 15, pases: ':00' }], [0, 0]).horas;
  assert.equal(kafka.llega, 10 * 60);
  assert.equal(kafka.espera, 10);
  // Con horario, solo cuentan los pases mientras está abierto.
  const v = { dias: 1, fecha: '2027-12-09' };
  assert.equal(siguientePase(v, 1, { pases: ':00', horario: '09:00-19:00' }, 19 * 60 + 10), null);
  assert.equal(siguientePase(v, 1, { pases: ':00', horario: '09:00-19:00' }, 7 * 60), 9 * 60);
  // Valida y se queda solo si se entiende.
  const base = { id: 'x', destino: 'Praga', dias: 1, lugares: [{ nombre: 'A', lat: 50, lon: 14, pases: ':00' }, { nombre: 'B', lat: 50, lon: 14, pases: 'mañana' }] };
  const [ok] = validarViajes({ viajes: [base] });
  assert.equal(ok.lugares[0].pases, ':00');
  assert.equal(ok.lugares[1].pases, '');
  // El organizador encaja la visita en un pase.
  const orden = rutaConHoras([{ id: 'k', lat: 50, lon: 14, estancia: 15, pases: '12:00' }, { id: 'm', lat: 50.001, lon: 14, estancia: 45 }], { v: { dias: 1 }, dia: 1, empieza: 11 * 60 });
  assert.deepEqual(orden.map((l) => l.id), ['m', 'k']);
}
console.log('horas fijas: correcto');
