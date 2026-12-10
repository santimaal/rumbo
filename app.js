import {
  extraerLugares, parecido, organizar, distanciaKm, largo, extremosDelDia, minutosUtiles, enlaceLugar, enlacesRuta,
  enlaceSeguro, fotoDe, diasValidos, validarViajes, TIPOS_CONSEJO, coincide, tramosRuta, claveRuta, duracion, horarioDelDia, tiempoDe, bandera,
  empaquetar, desempaquetar, mismoViaje, actualizarViaje, CATEGORIAS, adivinarCategoria, mejorHueco,
  ordenarDias, estanciaDe, minutosTramo, hora, agenda, datosNube, fusionar, resumenCambios, detallarCambios, anotarCambios, videosDe, deshacerCambio, turnoDe, meterMarcados, mismoContenido,
  mismoSitio, atardecer, salidaAeropuerto, monedaDe, avisoHorario, teselasDe, enlaceTrayecto, traslados, puntosCercanos, lejania, ordenarSedes, otrasSedes, sedeMasCercana, cambiarSede,
  pasesDe, siguientePase,
} from './logica.js';
import {
  IDIOMA, paradasCerca, buscarCiudades, buscarLugar, buscarFoto, fotosOsm, buscarIdeas, buscarVuelo, calcularLlegada, recomendar, estiloMapa, rutaReal, rutaPublica, guardarSinConexion, CACHE_MAPAS, avisos, buscarHorarios, prevision, buscarComida, nube, escucharViaje, avisarCambio, estarEn, husoDe, cambiosDelEuro,
} from './fuentes.js';
import { NOVEDADES } from './novedades.js';

const CLAVE = 'rumbo';
// Tonos oscuros para que el número blanco se lea encima.
const COLORES = ['#c2362b', '#1f6fb2', '#2f7d3b', '#8a3fa8', '#a85a00', '#00757a', '#b02a6b'];
const color = (dia) => (dia ? COLORES[(dia - 1) % COLORES.length] : '#5d7079');
const $ = (id) => document.getElementById(id);
const CLAVE_MAPAS = 'rumbo-mapas';
// Google Maps por defecto: es el único que abre la ruta con todas las paradas.
const appMapas = () => (['apple', 'waze'].includes(localStorage.getItem(CLAVE_MAPAS)) ? localStorage.getItem(CLAVE_MAPAS) : 'google');

let temporizador;
let viajes = cargar();
let abierto = null;
let pantalla = null;
let filtro = null;
const categoria = (id) => CATEGORIAS.find((c) => c.id === id) ?? CATEGORIAS.at(-1);
let mapa = null;

function cargar() {
  const crudo = localStorage.getItem(CLAVE);
  if (!crudo) return [];
  try {
    return validarViajes(JSON.parse(crudo));
  } catch {
    localStorage.setItem(`${CLAVE}-dañado-${Date.now()}`, crudo);
    avisar('No se pudieron leer los viajes. He guardado aparte los datos originales.');
    return [];
  }
}

function persistir() {
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ viajes }));
  } catch {
    avisar('No se pudo guardar: no queda espacio. Exporta una copia ahora.');
  }
}

// Solo cuenta como cambio lo que cambia el contenido: no el orden de los campos ni quién lo guardó la última vez.
const tieneCambios = (v) => v.nube && !mismoContenido(datosNube(v), v.nube.base);
// La base se guarda aparte: si compartiera listas con el viaje, cambiaría con él y no se notaría nada.
const copiaNube = (v) => structuredClone(datosNube(v));

function guardar() {
  for (const v of viajes) if (tieneCambios(v)) programarSubida(v);
  persistir();
  pintar();
}

// ===== Viajes compartidos
const CLAVE_NOMBRE = 'rumbo-nombre';
const miNombre = () => localStorage.getItem(CLAVE_NOMBRE) ?? '';
const subidas = new Map();
const subiendo = new Set();
const estados = new Map();
const TEXTO_ESTADO = {
  'al-dia': 'al día', guardando: 'guardando…', pendiente: 'cambios sin subir', 'sin-conexion': 'sin conexión, se subirá al volver',
};

/** Muestra cómo va la sincronización sin repintar la pantalla (repintar mueve el mapa). */
function ponerEstado(v, estado) {
  estados.set(v.id, estado);
  if (abierto === v.id && $('estado-nube')) $('estado-nube').textContent = TEXTO_ESTADO[estado];
}

function programarSubida(v) {
  v.nube.pendiente = true;
  ponerEstado(v, 'pendiente');
  clearTimeout(subidas.get(v.id));
  subidas.set(v.id, setTimeout(() => subir(v.id), 1500));
}

/**
 * Pone en el viaje la versión de la nube. Si aquí había cambios sin subir, junta los de los dos
 * a partir de la última versión común; si no, se queda la de la nube tal cual.
 */
function aplicarRemoto(v, actual) {
  const codigo = v.nube.id;
  const baseAntes = v.nube.base;
  const mia = datosNube(v);
  const suya = datosNube(validarViajes({ viajes: [{ lugares: [], ...actual.datos, id: v.id }] })[0]);
  const propios = !mismoContenido(mia, baseAntes);
  const [final] = validarViajes({ viajes: [{ ...(propios ? fusionar(baseAntes, mia, suya) : suya), id: v.id }] });
  actualizarViaje(v, final);
  v.nube = { id: codigo, version: actual.version, pendiente: propios, base: structuredClone(suya) };
  return { suya, baseAntes };
}

function avisarDeOtro(v, { suya, baseAntes }) {
  if (suya.editadoPor === miNombre() && miNombre()) return;
  const quien = suya.editadoPor || 'Alguien';
  const cambios = detallarCambios(baseAntes, suya);
  if (!cambios.length) {
    avisar(`${quien} ${resumenCambios(baseAntes, suya)} en «${v.nombre}».`);
    return;
  }
  anotarCambios(v, quien, cambios);
  const entrada = v.historial.at(-1);
  // Un cambio lleva directo a él; varios, a la lista para elegir.
  const [uno] = cambios;
  avisar(cambios.length === 1 ? `${quien} ${uno.texto} en «${v.nombre}».` : `${quien} ha hecho ${cambios.length} cambios en «${v.nombre}».`,
    { texto: 'Ver', hacer: () => (cambios.length === 1 ? irACambio(v, uno) : abrirCambios(v, entrada)) });
}

/** Lista de lo que han cambiado otros (o solo una tanda); cada cambio lleva a donde está. */
function abrirCambios(v, solo = null) {
  const entradas = solo ? [solo] : [...v.historial].reverse();
  const cuando = (f) => new Date(f).toLocaleString(IDIOMA, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  $('cambios-titulo').textContent = solo ? `Cambios de ${solo.quien}` : 'Cambios de los demás';
  $('lista-cambios').replaceChildren(...(entradas.length ? entradas.map((e) => el('section', { className: 'tanda-cambios' },
    el('h3', { textContent: `${e.quien} · ${cuando(e.fecha)}` }),
    el('ul', {}, ...e.cambios.map((c) => el('li', {},
      el('button', { type: 'button', className: 'cambio', onclick: () => irACambio(v, c) },
        el('span', { textContent: c.texto }),
        c.antes !== undefined || c.ahora !== undefined ? antesAhora(c) : null)))))) : [el('p', { className: 'tenue', textContent: 'Aún nadie ha cambiado nada en los últimos 30 días.' })]),
    solo && v.historial.length > 1 ? boton('Ver todos los cambios', () => abrirCambios(v), 'texto') : '');
  if (!$('dlg-cambios').open) $('dlg-cambios').showModal();
}

const antesAhora = (c) => el('small', { className: 'antes-ahora' },
  c.antes !== undefined ? el('s', { textContent: c.antes }) : null, c.antes !== undefined && c.ahora !== undefined ? ' → ' : null,
  c.ahora !== undefined ? el('strong', { textContent: c.ahora }) : null);

/** En qué día está un lugar del viaje, con su fecha si la tiene. */
const dondeEsta = (v, l) => (l.dia ? [`Día ${l.dia}`, fechaDelDia(v, l.dia)].filter(Boolean).join(' · ') : 'Sin día');

/** Cierra lo que haya abierto (Ideas, Añadir…) y lleva al lugar en el itinerario, resaltado. */
function irALugar(v, l) {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  irACambio(v, { lugar: l.id });
}

/** «Ya en tu viaje · Día 2» con un botón que lleva a él. */
const yaEnViaje = (v, l) => el('p', { className: 'ya-en-viaje' },
  el('span', { textContent: `✓ Ya en tu viaje · ${dondeEsta(v, l)}` }),
  boton('Ver dónde ›', () => irALugar(v, l), 'texto'));

/** Lleva a lo que cambió: lo enseña (aunque estuviera oculto o filtrado), lo resalta un momento y dice cómo estaba. */
function irACambio(v, c) {
  if ($('dlg-cambios').open) $('dlg-cambios').close();
  if (c.pantalla === 'consejos') {
    ir(v.id, 'consejos');
    return;
  }
  const lugar = c.lugar && v.lugares.find((l) => l.id === c.lugar);
  const dia = lugar ? lugar.dia : c.dia;
  filtro = null;
  if (dia !== undefined && v.ocultos.includes(dia)) {
    v.ocultos = v.ocultos.filter((d) => d !== dia);
    persistir();
  }
  if (abierto !== v.id || pantalla) ir(v.id);
  else pintar();
  const destino = (lugar && document.querySelector(`.parada[data-id="${CSS.escape(lugar.id)}"]`))
    ?? (dia !== undefined && document.querySelector(`.dia[data-dia="${dia}"]`));
  if (!destino) {
    avisar('Eso ya no está en el viaje.');
    return;
  }
  if (c.antes !== undefined || c.ahora !== undefined) destino.append(antesAhora(c));
  destino.classList.add('resaltado');
  destino.scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => destino.classList.remove('resaltado'), 3000);
}

async function subir(id) {
  subidas.delete(id);
  const v = viajes.find((x) => x.id === id);
  if (!v?.nube || subiendo.has(id)) return;
  subiendo.add(id);
  ponerEstado(v, 'guardando');
  try {
    v.editadoPor = miNombre();
    let version = await nube.guardar(v.nube.id, datosNube(v), v.nube.version);
    // El otro móvil guardó antes: se juntan los cambios de los dos y se vuelve a guardar.
    if (version === null) {
      const actual = await nube.leer(v.nube.id);
      if (!actual) {
        yaNoCompartido(v);
        return;
      }
      avisarDeOtro(v, aplicarRemoto(v, actual));
      version = await nube.guardar(v.nube.id, datosNube(v), actual.version);
      pintar();
    }
    if (version === null) {
      programarSubida(v);
      return;
    }
    // Lo que se acaba de subir también queda en el historial de este móvil, como propio.
    anotarCambios(v, miNombre() || 'Tú', detallarCambios(v.nube.base, datosNube(v)), new Date(), true);
    v.nube = { ...v.nube, version, pendiente: false, base: copiaNube(v) };
    persistir();
    ponerEstado(v, 'al-dia');
    avisarCambio(v.nube.id);
    programarAviso(v.nube.id);
  } catch {
    ponerEstado(v, 'sin-conexion');
  } finally {
    subiendo.delete(id);
  }
}

/** Trae la versión de la nube si es más nueva, junta lo que haya aquí sin subir y avisa de quién cambió qué. */
async function bajar(id) {
  const v = viajes.find((x) => x.id === id);
  if (!v?.nube || subidas.has(id) || subiendo.has(id)) return;
  let actual;
  try {
    actual = await nube.leer(v.nube.id);
  } catch {
    return;
  }
  if (actual === null) {
    yaNoCompartido(v);
    return;
  }
  if (actual.version <= v.nube.version || subiendo.has(id)) return;
  avisarDeOtro(v, aplicarRemoto(v, actual));
  guardar();
  if (!v.nube.pendiente) ponerEstado(v, 'al-dia');
}

// ===== Avisos en el centro de notificaciones de los demás
// Cada tanda de cambios se cuenta en un solo aviso: se envía unos segundos después del último cambio (o al salir de la
// app) y nunca antes de 31 s desde el anterior, que es lo que el servidor deja entre dos avisos de la misma persona.
const avisosPendientes = new Map();
const ultimoAviso = new Map();
function programarAviso(id) {
  clearTimeout(avisosPendientes.get(id));
  const espera = Math.max(10000, 31000 - (Date.now() - (ultimoAviso.get(id) ?? 0)));
  avisosPendientes.set(id, setTimeout(() => enviarAviso(id), espera));
}
function enviarAviso(id) {
  clearTimeout(avisosPendientes.get(id));
  avisosPendientes.delete(id);
  ultimoAviso.set(id, Date.now());
  avisos.enviar(id);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') [...avisosPendientes.keys()].forEach(enviarAviso);
});

// Recibir avisos en este móvil.
const CLAVE_AVISOS = 'rumbo-avisos';
const CLAVE_SIN_AVISOS = 'rumbo-avisos-no';
const avisosPosibles = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const esIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const deBase64url = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const textoSinAvisos = () => (esIOS() && !instalada()
  ? 'En el iPhone los avisos solo llegan con Rumbo en la pantalla de inicio: en Safari, Compartir → «Añadir a la pantalla de inicio».'
  : 'Este navegador no permite avisos.');

async function suscribirAvisos() {
  const registro = await navigator.serviceWorker.ready;
  const sub = await registro.pushManager.getSubscription()
    ?? await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deBase64url(await avisos.clavePublica()) });
  let clave = localStorage.getItem(CLAVE_AVISOS);
  if (!clave) localStorage.setItem(CLAVE_AVISOS, (clave = `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, '')));
  if (await avisos.suscribir(sub.toJSON(), clave) === false) throw new Error('Suscripción de otro');
}

async function activarAvisos() {
  if (!avisosPosibles()) {
    avisar(textoSinAvisos());
    return false;
  }
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') {
    avisar(permiso === 'denied' ? 'Los avisos están bloqueados: actívalos para Rumbo en los ajustes del móvil.' : 'Sin permiso no puedo avisarte.');
    return false;
  }
  try {
    await suscribirAvisos();
    avisar('Avisos activados: te llegará uno cuando alguien cambie un viaje compartido.');
    return true;
  } catch {
    avisar('No se pudieron activar los avisos. Inténtalo con conexión.');
    return false;
  }
}

async function desactivarAvisos() {
  const registro = await navigator.serviceWorker.ready;
  await (await registro.pushManager.getSubscription())?.unsubscribe();
  const clave = localStorage.getItem(CLAVE_AVISOS);
  if (clave) await avisos.borrar(clave).catch(() => {});
  localStorage.removeItem(CLAVE_AVISOS);
  avisar('Avisos desactivados.');
}

/** Estado de los avisos en este móvil: 'imposible', 'bloqueados', 'activos' o 'apagados'. */
async function estadoAvisos() {
  if (!avisosPosibles()) return 'imposible';
  if (Notification.permission === 'denied') return 'bloqueados';
  if (Notification.permission !== 'granted' || !localStorage.getItem(CLAVE_AVISOS)) return 'apagados';
  const registro = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => { setTimeout(r, 3000); })]);
  return (await registro?.pushManager.getSubscription()) ? 'activos' : 'apagados';
}

/**
 * Al abrir la app, con el permiso ya dado, se suscribe o renueva la suscripción (el servicio la cambia de vez en
 * cuando), sin preguntar nada.
 */
async function renovarAvisos() {
  if (avisosPosibles() && Notification.permission === 'granted') suscribirAvisos().catch(() => {});
}

/**
 * Si hay algún viaje compartido, pregunta por los avisos una sola vez en este móvil, se responda lo que se responda
 * (o se cierre sin responder): después quedan en Ajustes → Avisos. Espera a que se cierre la hoja de novedades.
 */
function preguntarAvisos() {
  if (!viajes.some((v) => v.nube) || !avisosPosibles() || Notification.permission !== 'default' || localStorage.getItem(CLAVE_SIN_AVISOS)) return;
  const dlg = $('dlg-avisos');
  if (dlg.open) return;
  if ($('dlg-novedades').open) {
    $('dlg-novedades').addEventListener('close', preguntarAvisos, { once: true });
    return;
  }
  // El permiso se pide en el mismo toque del botón: si no, el iPhone no enseña la pregunta del sistema.
  $('avisos-si').onclick = async () => {
    dlg.close();
    await activarAvisos();
  };
  $('avisos-no').onclick = () => {
    dlg.close();
    avisar('Vale. Si cambias de idea, los tienes en Ajustes → Avisos.');
  };
  localStorage.setItem(CLAVE_SIN_AVISOS, '1');
  dlg.showModal();
}

/** El viaje ya no está en la nube (lo borraron todos los demás o llevaba un año sin usarse): queda como copia propia. */
function yaNoCompartido(v) {
  v.nube = null;
  guardar();
  avisar(`«${v.nombre}» ya no está compartido: lo borraron los demás. Tu copia sigue aquí.`);
}

// Cada móvil se apunta una vez por sesión en los viajes compartidos que tiene, para saber cuándo ya no lo tiene nadie.
const apuntados = new Set();
function apuntarme(v) {
  if (!v.nube || apuntados.has(v.nube.id)) return;
  const { id } = v.nube;
  apuntados.add(id);
  nube.unirse(id).catch(() => apuntados.delete(id));
}

const presentes = new Map();
const textoPresentes = (nombres) => {
  if (!nombres?.length) return '';
  const quien = nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`;
  return ` · 👀 ${quien} ${nombres.length === 1 ? 'también está aquí' : 'también están aquí'}`;
};

function escuchar(v) {
  escucharViaje(v.nube.id, () => bajar(v.id), (nombres) => {
    presentes.set(v.id, nombres);
    if (abierto === v.id && $('presentes')) $('presentes').textContent = textoPresentes(nombres);
  });
}

/** Cuenta a los demás qué viaje compartido está abierto aquí, solo mientras la app está a la vista. */
function anunciarPresencia() {
  const v = viajes.find((x) => x.id === abierto);
  estarEn(v?.nube && document.visibilityState === 'visible' ? v.nube.id : null, miNombre());
}

/** Al abrir o volver a la app: sube lo pendiente y trae lo que hayan cambiado los demás. */
function ponerAlDia() {
  for (const v of viajes.filter((x) => x.nube)) {
    if (v.nube.pendiente) subir(v.id);
    else bajar(v.id);
  }
}

function iniciarNube() {
  for (const v of viajes.filter((x) => x.nube)) {
    // Los compartidos antes de guardar la base parten de lo que hay ahora.
    if (!v.nube.base && !v.nube.pendiente) v.nube.base = copiaNube(v);
    ponerEstado(v, v.nube.pendiente ? 'pendiente' : 'al-dia');
    escuchar(v);
    apuntarme(v);
  }
  ponerAlDia();
  addEventListener('online', ponerAlDia);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') ponerAlDia();
    anunciarPresencia();
  });
}

function avisar(mensaje, accion = null) {
  $('aviso').replaceChildren(mensaje, ...(accion ? [' ', el('button', { type: 'button', className: 'texto accion-aviso', textContent: accion.texto, onclick: () => {
    $('aviso').textContent = '';
    accion.hacer();
  } })] : []));
  clearTimeout(temporizador);
  temporizador = setTimeout(() => { $('aviso').textContent = ''; }, accion ? 10000 : 5000);
}

/** Reorganiza los lugares del viaje dejando unos segundos para deshacerlo. */
function reorganizar(v, lugares, mensaje) {
  const antes = v.lugares;
  v.lugares = lugares;
  guardar();
  avisar(mensaje, { texto: 'Deshacer', hacer: () => {
    v.lugares = antes;
    guardar();
    avisar('Orden recuperado.');
  } });
}

function el(etiqueta, props = {}, ...hijos) {
  const { color: c, ...resto } = props;
  const nodo = Object.assign(document.createElement(etiqueta), resto);
  if (c) nodo.style.setProperty('--c', c);
  nodo.append(...hijos.filter((h) => h !== null));
  return nodo;
}
const boton = (textContent, onclick, className = 'suave') => el('button', { type: 'button', textContent, onclick, className });
const enlace = (texto, href, className = 'boton') => el('a', { className, target: '_blank', rel: 'noopener noreferrer', textContent: texto, href });
// Trazos de 24×24 con el color del texto.
const ICONOS = {
  editar: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  compartir: '<path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  borrar: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m6 6 1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14"/><path d="M10 11v6M14 11v6"/>',
  avion: '<path d="M2 16.5 22 9c-.5-1.8-2.3-2.6-4-2L14 8.5 7 4 5 5l4.5 5-4 1.5L3 10l-1.5 1L5 14z"/><path d="M3 21h18"/>',
  campana: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  ojo: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  solo: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="0.8" fill="currentColor"/>',
  ojoTachado: '<path d="M10.7 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="m2 2 20 20"/>',
  ajustes: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
};
function botonIcono(nombre, etiqueta, onclick, className = '') {
  const b = el('button', { type: 'button', className: `icono ${className}`.trim(), ariaLabel: etiqueta, title: etiqueta, onclick });
  b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONOS[nombre]}</svg>`;
  return b;
}
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function pintar() {
  mapa?.remove();
  mapa = null;
  const viaje = viajes.find((v) => v.id === abierto);
  anunciarPresencia();
  if (viaje && pantalla === 'consejos') pintarConsejos(viaje);
  else if (viaje && pantalla === 'cambios') pintarCambiosViaje(viaje);
  else if (viaje) pintarViaje(viaje);
  else pintarInicio();
}

const nivel = (id, a) => (a ? 2 : id ? 1 : 0);

// Al cambiar de pantalla, arriba del todo. Safari en el iPhone a veces no pinta lo nuevo (solo el mapa, que va en su
// propia capa) hasta que se hace scroll: un desplazamiento de un píxel, invisible, le obliga a pintarlo todo.
function arriba() {
  scrollTo(0, 0);
  requestAnimationFrame(() => {
    scrollTo(0, 1);
    requestAnimationFrame(() => scrollTo(0, 0));
  });
}

/** Cambia de pantalla anotándola en el historial, para que el gesto y el botón de atrás vuelvan a la anterior. */
function ir(id, a = null) {
  if (id !== abierto) filtro = null;
  const estado = { abierto: id, pantalla: a, nivel: nivel(id, a) };
  if (estado.nivel > (history.state?.nivel ?? 0)) history.pushState(estado, '');
  else history.replaceState(estado, '');
  abierto = id;
  pantalla = a;
  pintar();
  arriba();
}

function volver() {
  gesto = null;
  if (history.state?.nivel) history.back();
  else ir(null);
}

// Nivel al que lleva el último deslizamiento de Rumbo, mientras dura. Las versiones nuevas del iPhone también van
// atrás solas al deslizar desde el borde: sumado al de Rumbo, se retrocedía dos veces (a veces al tocar otra cosa).
let gesto = null;
const CLAVE_GESTO_NATIVO = 'rumbo-gesto-nativo';

addEventListener('popstate', (e) => {
  const llega = e.state?.nivel ?? 0;
  if (gesto && Date.now() < gesto.hasta && llega < gesto.objetivo) {
    // Un segundo paso atrás que nadie ha pedido: se deshace y, en adelante, solo vale el gesto del sistema.
    localStorage.setItem(CLAVE_GESTO_NATIVO, '1');
    gesto = null;
    history.forward();
    return;
  }
  abierto = e.state?.abierto ?? null;
  pantalla = e.state?.pantalla ?? null;
  pintar();
  arriba();
});

// En Safari el borde izquierdo ya va atrás con el historial; instalada en el iPhone no hay gesto, así que se hace aquí.
function gestoAtras() {
  if (!navigator.standalone && !matchMedia('(display-mode: standalone)').matches) return;
  const vista = $('vista');
  let toque = null;
  const soltar = (dx) => {
    const atras = toque?.activo && (dx > innerWidth / 3 || (dx > 40 && dx / (Date.now() - toque.t) > 0.5));
    toque = null;
    vista.style.transition = 'transform .2s ease-out';
    vista.style.transform = atras ? `translateX(${innerWidth}px)` : '';
    const objetivo = (history.state?.nivel ?? 0) - 1;
    setTimeout(() => {
      vista.style.transition = '';
      vista.style.transform = '';
      document.body.classList.remove('deslizando');
      if (!atras) return;
      // Si el sistema ya fue atrás por su cuenta, no se repite y, en adelante, solo vale el suyo (dos animaciones a la vez dejan un hueco).
      if ((history.state?.nivel ?? 0) > objetivo) volver();
      else localStorage.setItem(CLAVE_GESTO_NATIVO, '1');
      gesto = { objetivo, hasta: Date.now() + 3000 };
    }, 200);
  };
  addEventListener('touchstart', (e) => {
    const [t] = e.touches;
    if (localStorage.getItem(CLAVE_GESTO_NATIVO)) return;
    if (e.touches.length > 1 || t.clientX > 30 || !abierto || document.querySelector('dialog[open]') || e.target.closest('#mapa')) return;
    toque = { x: t.clientX, y: t.clientY, t: Date.now(), activo: false };
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!toque) return;
    const [t] = e.touches;
    const dx = t.clientX - toque.x;
    const dy = t.clientY - toque.y;
    if (!toque.activo) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > dx) toque = null;
      if (!toque || dx < 10) return;
      toque.activo = true;
      // La barra fija se movería con la pantalla al desplazarla: se esconde mientras dura el gesto.
      document.body.classList.add('deslizando');
    }
    e.preventDefault();
    vista.style.transform = `translateX(${Math.max(0, dx)}px)`;
  }, { passive: false });
  addEventListener('touchend', (e) => { if (toque?.activo) soltar(e.changedTouches[0].clientX - toque.x); else toque = null; });
  addEventListener('touchcancel', () => { if (toque?.activo) soltar(0); else toque = null; });
}

function pintarInicio() {
  $('vista').replaceChildren(
    el('div', { className: 'arriba' }, el('h1', { textContent: 'Rumbo' }), botonIcono('ajustes', 'Ajustes', abrirAjustes)),
    el('p', { className: 'tenue', textContent: 'Tus viajes, parada a parada.' }),
    viajes.length
      ? el('ul', { className: 'lista' }, ...viajes.map(filaViaje))
      : el('p', { textContent: 'Crea tu primer viaje: elige ciudad y te propongo qué ver.' }),
    boton('📥 Abrir enlace compartido', () => abrirEnlaceCompartido(), 'texto'),
    papelera.length ? boton(`🗑️ Papelera (${papelera.length})`, abrirPapelera, 'texto') : '',
    el('div', { className: 'barra' }, el('div', { className: 'fila' }, boton('Nuevo viaje', () => editarViaje(), 'fuerte'))),
  );
  completarPaises();
}

/** Viaje de la portada. Deslizándolo a la izquierda aparece la papelera para borrarlo. */
function filaViaje(v) {
  const papelera = botonIcono('borrar', `Borrar «${v.nombre}»`, () => borrarViaje(v), 'borrar-viaje');
  papelera.tabIndex = -1;
  const delante = el('button', { type: 'button', className: 'viaje' },
    v.pais ? el('span', { className: 'bandera', ariaHidden: 'true', textContent: bandera(v.pais) }) : null,
    el('span', { className: 'nombre' }, el('strong', { textContent: v.nombre }),
      el('small', { textContent: `${v.destino} · ${plural(v.dias, 'día', 'días')} · ${plural(v.lugares.length, 'lugar', 'lugares')}` })),
    el('span', { className: 'puntos', ariaHidden: 'true' }, ...Array.from({ length: Math.min(v.dias, 5) }, (_, i) => el('i', { color: color(i + 1) }))));
  const fila = el('li', { className: 'fila-viaje' }, papelera, delante);
  const ANCHO = 84;
  let inicio = null;
  let dx = 0;
  let horizontal = null;
  let movido = false;
  const abrir = (si) => {
    fila.classList.toggle('deslizada', si);
    delante.style.transform = si ? `translateX(-${ANCHO}px)` : '';
    papelera.tabIndex = si ? 0 : -1;
  };
  delante.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    inicio = { x: e.clientX, y: e.clientY, abierta: fila.classList.contains('deslizada') };
    horizontal = null;
    movido = false;
  });
  delante.addEventListener('pointermove', (e) => {
    if (!inicio) return;
    const mx = e.clientX - inicio.x;
    const my = e.clientY - inicio.y;
    if (horizontal === null && Math.hypot(mx, my) > 8) {
      horizontal = Math.abs(mx) > Math.abs(my);
      if (horizontal) {
        delante.setPointerCapture(e.pointerId);
        fila.classList.add('moviendose');
      }
    }
    if (!horizontal) return;
    movido = true;
    dx = Math.max(-(ANCHO + 40), Math.min(0, (inicio.abierta ? -ANCHO : 0) + mx));
    delante.style.transform = `translateX(${dx}px)`;
  });
  const soltar = () => {
    if (!inicio) return;
    inicio = null;
    fila.classList.remove('moviendose');
    if (horizontal) abrir(dx < -ANCHO / 2);
  };
  delante.addEventListener('pointerup', soltar);
  delante.addEventListener('pointercancel', soltar);
  delante.onclick = () => {
    // Tras deslizar no se abre el viaje; si estaba abierta la papelera, el toque la cierra.
    if (movido) return;
    if (fila.classList.contains('deslizada')) abrir(false);
    else ir(v.id);
  };
  return fila;
}

// Los viajes creados antes de guardar el país lo buscan por su destino, una vez por sesión.
let buscandoPaises = false;
async function completarPaises() {
  if (buscandoPaises) return;
  buscandoPaises = true;
  let alguno = false;
  for (const v of viajes.filter((x) => !x.pais && x.destino)) {
    try {
      const [ciudadGuardada, ...pais] = v.destino.split(',');
      const opciones = await buscarCiudades(ciudadGuardada.trim());
      const elegida = opciones.find((o) => pais.length && o.destino.endsWith(pais.at(-1).trim())) ?? opciones[0];
      if (elegida?.pais) {
        v.pais = elegida.pais;
        alguno = true;
      }
    } catch { /* sin conexión: queda sin bandera */ }
  }
  if (alguno) guardar();
}

// Durante el viaje, la primera vez que se abre cada día solo se ve ese día; con el ojo se enseñan los demás y ya no se vuelven
// a esconder hasta el día siguiente. Es de este móvil, como el resto de días ocultos.
const CLAVE_ENFOQUE = 'rumbo-hoy-';
function enfocarHoy(v) {
  const dia = diaDeHoy(v);
  if (!dia) return;
  const clave = `${CLAVE_ENFOQUE}${v.id}`;
  const hoy = ahoraEn(v).fecha;
  if (localStorage.getItem(clave) === hoy) return;
  localStorage.setItem(clave, hoy);
  v.ocultos = Array.from({ length: v.dias + 1 }, (_, d) => d).filter((d) => d !== dia);
  persistir();
}

function pintarViaje(v) {
  enfocarHoy(v);
  const dias = Array.from({ length: v.dias }, (_, i) => i + 1);
  const deDia = (d) => v.lugares.filter((l) => l.dia === d);
  const sueltos = deDia(0);
  const divMapa = v.lugares.length ? el('div', { id: 'mapa' }) : null;

  $('vista').replaceChildren(...[
    el('div', { className: 'arriba' },
      boton('‹ Viajes', volver, 'texto'),
      el('div', { className: 'iconos' },
        botonIcono('editar', 'Editar viaje', () => editarViaje(v)),
        v.nube ? botonIcono('campana', 'Cambios del viaje', () => ir(v.id, 'cambios')) : null,
        botonIcono('avion', 'Vuelos y hotel', () => abrirLogistica(v)),
        botonIcono('compartir', 'Compartir viaje', () => compartirViaje(v)),
        botonIcono('borrar', 'Borrar viaje', () => borrarViaje(v), 'peligro'))),
    el('h1', { textContent: v.nombre }),
    el('p', { className: 'tenue' }, `${v.destino} · ${plural(v.dias, 'día', 'días')}`,
      ...(v.nube ? [' · ☁️ compartido · ', el('span', { id: 'estado-nube', textContent: TEXTO_ESTADO[estados.get(v.id) ?? 'al-dia'] }),
        el('span', { id: 'presentes', textContent: textoPresentes(presentes.get(v.id)) })] : [])),
    el('button', { type: 'button', className: 'abrir-consejos', onclick: () => ir(v.id, 'consejos') },
      el('span', { textContent: '📝 Notas y consejos' }),
      el('small', { textContent: [
        v.tareas.some((t) => !t.hecha) ? plural(v.tareas.filter((t) => !t.hecha).length, 'pendiente', 'pendientes') : '',
        v.consejos.length ? plural(v.consejos.length, 'consejo', 'consejos') : '', v.nota ? 'nota' : '',
      ].filter(Boolean).join(' · ') || 'vacío' }),
      el('span', { ariaHidden: 'true', textContent: '›' })),
    v.nube && v.historial.length ? el('button', { type: 'button', className: 'abrir-consejos', onclick: () => ir(v.id, 'cambios') },
      el('span', { textContent: '🔔 Cambios' }),
      el('small', { textContent: `último: ${esMio(v.historial.at(-1).quien, v.historial.at(-1).mio) ? 'tú' : v.historial.at(-1).quien}, ${new Date(v.historial.at(-1).fecha).toLocaleDateString(IDIOMA, { day: 'numeric', month: 'short' })}` }),
      el('span', { ariaHidden: 'true', textContent: '›' })) : null,
    tarjetaHoy(v),
    botonCambio(v),
    botonSinConexion(v),
    avisoSolo(v),
    buscadorViaje(v),
    filtrosCategoria(v),
    divMapa,
    v.lugares.length ? null : el('p', { textContent: 'Aún no hay lugares. Mira las ideas o pega el texto de una publicación.' }),
    sueltos.length ? seccionDia(v, 0, sueltos) : null,
    ...dias.map((d) => seccionDia(v, d, deDia(d))),
    creditos(v),
    el('div', { className: 'barra' }, el('div', { className: 'fila' },
      v.lugares.length > 1 ? boton('Organizar', () => organizarViaje(v)) : null,
      boton('Ideas', () => abrirIdeas(v), 'fuerte'),
      boton('Añadir', () => abrirLugares(), 'fuerte'))),
  ].filter(Boolean));
  if (divMapa) pintarMapa(divMapa, v);
  completarFotos(v);
  situarPendientes(v);
  completarHorarios(v);
  completarRutas(v);
  completarTraslados(v);
  completarTiempo(v);
  completarHuso(v);
  completarCambio(v);
}

function puntosDelDia(v, dia, lugares) {
  const { inicio, fin } = extremosDelDia(v, dia);
  return [inicio, ...lugares, fin].filter(Boolean);
}

function fechaDelDia(v, dia) {
  if (!v.fecha) return '';
  const f = new Date(`${v.fecha}T12:00:00`);
  f.setDate(f.getDate() + dia - 1);
  return f.toLocaleDateString(IDIOMA, { weekday: 'short', day: 'numeric', month: 'short' });
}

function fechaISO(v, dia) {
  const f = new Date(`${v.fecha}T12:00:00Z`);
  f.setUTCDate(f.getUTCDate() + dia - 1);
  return f.toISOString().slice(0, 10);
}
const diaSemana = (v, dia) => (v.fecha ? new Date(`${fechaISO(v, dia)}T12:00:00Z`).getUTCDay() : null);

const husos = new Map();
const claveZona = (z) => `${z.lat.toFixed(2)},${z.lon.toFixed(2)}`;

/** Hora local de la puesta de sol del día, en la zona horaria del destino. */
function textoAtardecer(v, dia) {
  const huso = v.zona && husos.get(claveZona(v.zona));
  if (!v.fecha || !huso) return '';
  const puesta = atardecer(fechaISO(v, dia), v.zona.lat, v.zona.lon);
  return puesta ? `🌅 ${puesta.toLocaleTimeString('es', { timeZone: huso, hour: '2-digit', minute: '2-digit' })}` : '';
}

/** Para organizar: la hora local de la puesta de cada día en minutos, si se sabe la fecha y la zona horaria. */
function conPuesta(v) {
  const huso = v.zona && husos.get(claveZona(v.zona));
  return {
    puesta: (dia) => {
      const puesta = v.fecha && huso && atardecer(fechaISO(v, dia), v.zona.lat, v.zona.lon);
      if (!puesta) return null;
      const [h, m] = puesta.toLocaleTimeString('en-GB', { timeZone: huso, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number);
      return h * 60 + m;
    },
  };
}

async function completarHuso(v) {
  if (!v.fecha || !v.zona || husos.has(claveZona(v.zona))) return;
  husos.set(claveZona(v.zona), null);
  try {
    husos.set(claveZona(v.zona), await husoDe(v.zona));
    if (abierto === v.id) pintar();
  } catch {
    husos.delete(claveZona(v.zona));
  }
}

const tiempos = new Map();
function textoTiempo(v, dia) {
  const t = v.fecha && tiempos.get(v.id)?.[fechaISO(v, dia)];
  if (!t || t.max === null) return '';
  const { icono, nombre } = tiempoDe(t.codigo);
  return `${icono} ${Math.round(t.max)}°/${Math.round(t.min)}° ${nombre}${t.lluvia >= 20 ? `, ${t.lluvia}% lluvia` : ''}`;
}

/** Previsión de los días del viaje que caen en los próximos 16 días; una petición por viaje y hora. */
async function completarTiempo(v) {
  if (!v.fecha || !v.zona) return;
  const hoy = new Date().toISOString().slice(0, 10);
  const limite = new Date(Date.now() + 15 * 864e5).toISOString().slice(0, 10);
  const desde = [fechaISO(v, 1), hoy].sort()[1];
  const hasta = [fechaISO(v, v.dias), limite].sort()[0];
  const clave = `${v.zona.lat},${v.zona.lon},${desde},${hasta},${Math.floor(Date.now() / 36e5)}`;
  if (desde > hasta || tiempos.get(v.id)?.clave === clave) return;
  tiempos.set(v.id, { clave });
  try {
    tiempos.set(v.id, { clave, ...(await prevision(v.zona, desde, hasta)) });
    if (abierto === v.id) pintar();
  } catch { /* sin previsión: el día se muestra sin el tiempo */ }
}

// La 2 guarda cada tramo en coche o a pie por separado; la anterior se descarta.
const CLAVE_RUTAS = 'rumbo-rutas-2';
try { localStorage.removeItem('rumbo-rutas'); } catch { /* nada que limpiar */ }
const rutas = (() => {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_RUTAS)) ?? {};
  } catch {
    return {};
  }
})();
const rutasFallidas = new Set();
// Con transporte público la misma ruta da otros tiempos: se guarda aparte.
const claveDe = (v, puntos) => `${v.movilidad === 'publico' ? 'publico:' : ''}${claveRuta(puntos)}`;
const rutaDe = (v, puntos) => rutas[claveDe(v, puntos)];

/** Hora para consultar el transporte público: el mismo día de la semana que ese día del viaje, en los próximos 7 días. */
function cuandoPublico(v, dia) {
  const hoy = new Date();
  const objetivo = diaSemana(v, dia) ?? (hoy.getDay() + 1) % 7;
  const f = new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + (((objetivo - hoy.getDay() + 7) % 7) || 7), 9));
  return f.toISOString();
}

// shortcut: el orden sigue saliendo de la línea recta; la ruta real solo da tiempos y el dibujo.
let calculandoRutas = false;
async function completarRutas(v, { todos = false } = {}) {
  if (calculandoRutas) return;
  const pendientes = Array.from({ length: v.dias }, (_, i) => {
    const lugares = v.ocultos.includes(i + 1) && !todos ? [] : v.lugares.filter((l) => l.dia === i + 1);
    return { dia: i + 1, puntos: lugares.length ? puntosDelDia(v, i + 1, lugares) : [] };
  }).filter(({ puntos: p }) => p.length > 1 && p.length <= 50 && !rutaDe(v, p) && !rutasFallidas.has(claveDe(v, p)));
  if (!pendientes.length) return;
  calculandoRutas = true;
  for (const { dia, puntos } of pendientes) {
    const clave = claveDe(v, puntos);
    try {
      const tramos = [];
      for (const t of tramosRuta(puntos, v.movilidad)) {
        tramos.push(await (t.modo === 'publico' ? rutaPublica(t.puntos, cuandoPublico(v, dia)) : rutaReal(t.puntos, t.modo === 'pie')));
      }
      if (tramos.every(Boolean)) rutas[clave] = { tramos };
      else rutasFallidas.add(clave);
    } catch {
      rutasFallidas.add(clave);
    }
  }
  // Solo se guardan las 100 últimas para no llenar el almacenamiento.
  Object.keys(rutas).slice(0, -100).forEach((c) => delete rutas[c]);
  try {
    localStorage.setItem(CLAVE_RUTAS, JSON.stringify(rutas));
  } catch { /* sin espacio: se recalculan la próxima vez */ }
  calculandoRutas = false;
  if (abierto === v.id) pintar();
}

// Aeropuerto ↔ hotel: se calcula en transporte público, en taxi o coche y, si está cerca, andando.
const claveTraslado = (t) => `traslado:${claveRuta([t.desde, t.hasta])}`;
const trasladoDe = (t) => rutas[claveTraslado(t)];
const A_PIE_MAX = 5;

/** Hora ISO para consultar el transporte público a una hora concreta (en minutos) de un día del viaje. */
function cuandoA(v, dia, min) {
  const f = new Date(cuandoPublico(v, dia));
  f.setUTCHours(Math.floor(min / 60) % 24, Math.round(min % 60));
  return f.toISOString();
}

let calculandoTraslados = false;
async function completarTraslados(v) {
  const pendientes = traslados(v).filter((t) => !trasladoDe(t) && !rutasFallidas.has(claveTraslado(t)));
  if (calculandoTraslados || !pendientes.length) return;
  calculandoTraslados = true;
  for (const t of pendientes) {
    const puntos = [t.desde, t.hasta];
    // Al llegar, media hora después de aterrizar; al volver, a la hora de salir hacia el aeropuerto.
    const hacia = t.id === 'llegada' ? (minutosDe(v.ida?.llegada) ?? 12 * 60) + 30 : salidaAeropuerto(v)?.sale ?? 10 * 60;
    const intentar = (p) => p.catch(() => null);
    const coche = await intentar(rutaReal(puntos, false));
    const cuando = cuandoA(v, t.dia, hacia);
    let publico = await intentar(rutaPublica(puntos, cuando));
    // El punto del aeropuerto suele caer entre las pistas, lejos de las paradas: se prueba desde las de las terminales.
    // Las que están justo en ese punto suelen ser de vuelos, no de autobús o tren.
    if (!publico) {
      const aeropuerto = t.id === 'llegada' ? t.desde : t.hasta;
      const paradas = (await intentar(paradasCerca(aeropuerto)) ?? []).filter((s) => distanciaKm(s, aeropuerto) > 0.1).slice(0, 3);
      for (const s of paradas) {
        publico = await intentar(rutaPublica(t.id === 'llegada' ? [s, t.hasta] : [t.desde, s], cuando));
        if (publico) break;
      }
    }
    const pie = distanciaKm(t.desde, t.hasta) <= A_PIE_MAX ? await intentar(rutaReal(puntos, true)) : null;
    if (coche || publico || pie) rutas[claveTraslado(t)] = { coche, publico, pie };
    else rutasFallidas.add(claveTraslado(t));
  }
  try {
    localStorage.setItem(CLAVE_RUTAS, JSON.stringify(rutas));
  } catch { /* sin espacio: se recalculan la próxima vez */ }
  calculandoTraslados = false;
  if (abierto === v.id) pintar();
}

const minutosDe = (h) => (/^\d{2}:\d{2}$/.test(h ?? '') ? Number(h.slice(0, 2)) * 60 + Number(h.slice(3)) : null);
const nombreAeropuerto = (a) => `aeropuerto${a.iata ? ` (${a.iata})` : ''}`;

/** Tarjeta con el trayecto entre el aeropuerto y el hotel: cada forma de ir con su tiempo y su enlace, y verlo en el mapa. */
function tarjetaTraslado(v, t) {
  const llega = t.id === 'llegada';
  const titulo = llega ? `✈︎ Del ${nombreAeropuerto(t.desde)} a ${t.hasta.nombre}` : `🏨 De ${t.desde.nombre} al ${nombreAeropuerto(t.hasta)}`;
  const calculado = trasladoDe(t);
  const km = distanciaKm(t.desde, t.hasta);
  const formas = [
    ['publico', '🚇 Transporte público'],
    ['coche', '🚕 Taxi o coche'],
    ['pie', '🚶 Andando'],
  ].flatMap(([modo, nombre]) => {
    const r = calculado?.[modo];
    // Sin ruta calculada, el coche y el transporte público se estiman; andando solo si está cerca.
    // Si no hay horarios de transporte público, queda el enlace para mirarlo en la app de mapas.
    if (!r && modo === 'publico' && calculado) {
      return [el('li', { className: 'forma' },
        el('span', {}, el('strong', { textContent: nombre }), el('small', { textContent: 'Sin horarios aquí: míralo en la app de mapas' })),
        enlace('Ir', enlaceTrayecto(appMapas(), t.desde, t.hasta, modo)))];
    }
    if (!r && (calculado || modo === 'pie')) return [];
    const min = r ? r.min : minutosTramo(t.desde, t.hasta, modo);
    const detalle = r?.piernas?.[0]?.lineas || (r ? kmTexto(r.km) : `${kmTexto(km)} en línea recta`);
    return [el('li', { className: 'forma' },
      el('span', {}, el('strong', { textContent: `${nombre} · ${r ? '' : '~'}${duracion(min)}` }), el('small', { textContent: detalle })),
      enlace('Ir', enlaceTrayecto(appMapas(), t.desde, t.hasta, modo)))];
  });
  return el('section', { className: 'traslado', ariaLabel: titulo },
    el('div', { className: 'fila' },
      el('strong', { className: 'titulo-traslado', textContent: titulo }),
      v.lugares.length ? boton('Ver en el mapa', () => verTraslado(t), 'texto') : null),
    calculado ? null : el('small', { className: 'tenue', textContent: navigator.onLine ? 'Calculando los trayectos…' : 'Tiempos aproximados: sin conexión.' }),
    el('ul', { className: 'formas' }, ...formas));
}

/** Encuadra en el mapa de arriba el trayecto aeropuerto ↔ hotel. */
function verTraslado(t) {
  const div = $('mapa');
  if (!mapa || !div) return;
  div.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const linea = lineaTraslado(t);
  const limites = linea.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(linea[0], linea[0]));
  mapa.fitBounds(limites, { padding: 40, maxZoom: 15 });
}

const lineaTraslado = (t) => {
  const r = trasladoDe(t);
  return (r?.coche ?? r?.publico ?? r?.pie)?.linea ?? [[t.desde.lon, t.desde.lat], [t.hasta.lon, t.hasta.lat]];
};

let buscandoHorarios = false;
// Los que se quedaron sin horario se vuelven a buscar una vez cada vez que se abre la app: alguien puede
// haberlo añadido a OpenStreetMap desde entonces.
const horariosReintentados = new Set();
let proximoIntentoHorarios = 0;
let fallosHorarios = 0;
async function completarHorarios(v) {
  if (buscandoHorarios || Date.now() < proximoIntentoHorarios) return;
  const pendientes = v.lugares.filter((l) => (l.horario == null || l.horario === '') && !horariosReintentados.has(l.id));
  if (!pendientes.length) return;
  pendientes.forEach((l) => horariosReintentados.add(l.id));
  buscandoHorarios = true;
  try {
    const horarios = await buscarHorarios(pendientes);
    for (const [id, horario] of horarios) {
      const vigente = v.lugares.find((x) => x.id === id);
      if (vigente) vigente.horario = horario;
    }
    fallosHorarios = 0;
    buscandoHorarios = false;
    guardar();
  } catch {
    // Sin conexión o sin servidores: se reintenta solo, cada vez más espaciado (1, 3 y 9 minutos), no en cada repintado.
    buscandoHorarios = false;
    pendientes.forEach((l) => horariosReintentados.delete(l.id));
    if (++fallosHorarios > 3) {
      proximoIntentoHorarios = Infinity;
      return;
    }
    const tras = 60000 * 3 ** (fallosHorarios - 1);
    proximoIntentoHorarios = Date.now() + tras;
    setTimeout(() => {
      const vigente = viajes.find((x) => x.id === v.id);
      if (vigente) completarHorarios(vigente);
    }, tras);
  }
}

const kmTexto = (km) => (km < 1 ? `${Math.round(km * 100) * 10} m` : `${km.toLocaleString('es', { maximumFractionDigits: 1 })} km`);
const MODOS = { coche: '🚗', pie: '🚶', publico: '🚇' };

/** Totales del día en coche o transporte público y a pie. */
function textoRuta(real) {
  return ['coche', 'publico', 'pie'].map((modo) => {
    const tramos = real.tramos.filter((t) => t.modo === modo);
    if (!tramos.length) return '';
    const km = tramos.reduce((s, t) => s + t.km, 0);
    const min = tramos.reduce((s, t) => s + t.min, 0);
    return `${MODOS[modo]} ${kmTexto(km)} (${duracion(min)})`;
  }).filter(Boolean).join(' + ');
}

/** Cómo se llega a cada punto desde el anterior: en coche o andando, con distancia y tiempo. */
const llegadas = (real) => [null, ...real.tramos.flatMap((t) => t.piernas.map((p) => ({ ...p, modo: t.modo })))];
function lineaTramo(llegada) {
  if (!llegada) return null;
  const como = llegada.lineas ? llegada.lineas : kmTexto(llegada.km);
  return el('small', { className: `tramo tramo-${llegada.modo}`, textContent: `${MODOS[llegada.modo]} ${duracion(llegada.min)} · ${como}` });
}

function lineaHorario(v, l, plan = null) {
  if (!l.horario) return null;
  const semana = l.dia ? diaSemana(v, l.dia) : null;
  const horas = semana === null ? null : horarioDelDia(l.horario, semana);
  if (horas?.length === 0) return el('small', { className: 'horario cerrado', textContent: '⚠ Cerrado ese día' });
  // Con la hora prevista de llegada, avisa si aún no ha abierto, ya ha cerrado o cierra enseguida.
  const aviso = plan ? avisoHorario(horas, plan.llega) : null;
  if (plan?.espera > 0 && !aviso && !pasesDe(l.pases)) {
    return el('small', { className: 'horario cerrado', textContent: `⏳ Llegas a las ${hora(plan.llega - plan.espera)} y abre a las ${hora(plan.llega)}: esperas ${duracion(plan.espera)}` });
  }
  if (aviso) {
    const texto = {
      justo: `⚠ Cierra a las ${hora(aviso.cierra)}: llegas a las ${hora(plan.llega)} y solo tendrías ${duracion(aviso.cierra - plan.llega)}`,
      antes: `⚠ Llegas a las ${hora(plan.llega)} y no abre hasta las ${hora(aviso.abre)}`,
      cerrado: `⚠ Llegas a las ${hora(plan.llega)} y cierra a las ${hora(aviso.cierra)}`,
    }[aviso.tipo];
    return el('small', { className: 'horario cerrado', textContent: texto });
  }
  const bonito = (h) => h.replace('-', '–');
  return el('small', { className: 'horario', textContent: horas ? `Ese día abre ${horas.map(bonito).join(' y ')}` : `Horario: ${l.horario}` });
}

/** Si tiene horas fijas (un espectáculo, algo que se mueve): a qué pase se llega y cuánto toca esperar. */
function lineaPase(v, l, plan = null) {
  const pases = pasesDe(l.pases);
  if (!pases) return null;
  if (!plan || !l.dia) {
    const cada = /^:(\d\d)$/.exec(l.pases.trim());
    const texto = !cada ? l.pases : cada[1] === '00' ? 'cada hora en punto' : `cada hora a y ${Number(cada[1])}`;
    return el('small', { className: 'horario pase', textContent: `🕐 Hora fija: ${texto}` });
  }
  if (siguientePase(v, l.dia, l, plan.llega) !== plan.llega) {
    return el('small', { className: 'horario cerrado', textContent: `⚠ Llegas a las ${hora(plan.llega)} y ese día ya no quedan pases (${l.pases})` });
  }
  const llegas = plan.llega - plan.espera - (plan.libre ?? 0);
  return el('small', { className: 'horario pase', textContent: plan.espera >= 1
    ? `🕐 A las ${hora(plan.llega)}: llegas sobre las ${hora(llegas)} y esperas ${duracion(plan.espera)}`
    : `🕐 A las ${hora(plan.llega)}: llegas justo, mejor unos minutos antes` });
}

const lugarAeropuerto = (a) => (a ? `${a.ciudad || a.nombre} (${a.iata})` : '');
function lineaVuelo(v, dia) {
  const lineas = [];
  if (dia === 1 && v.ida) {
    const { llegada, estimada, numero, hasta } = v.ida;
    lineas.push(['Llegada', llegada && `${llegada}${estimada ? ' aprox.' : ''}`, numero, lugarAeropuerto(hasta)]);
  }
  if (dia === v.dias && v.vuelta) lineas.push(['Vuelo de vuelta', v.vuelta.salida, v.vuelta.numero, lugarAeropuerto(v.vuelta.desde)]);
  return [
    ...lineasHotel(v, dia),
    ...lineas.map((l) => el('p', { className: 'vuelo', textContent: `\u2708\uFE0E ${l.filter(Boolean).join(' · ')}` })),
    ...lineasSalida(v, dia),
  ];
}

/** Cuándo salir hacia el aeropuerto el último día, y el aviso de la víspera si es de madrugada. */
function lineasSalida(v, dia) {
  const s = salidaAeropuerto(v);
  if (!s) return [];
  const cuando = `${s.desdeHotel ? 'Sal del hotel' : 'Sal hacia el aeropuerto'} sobre las ${hora(s.sale)}`;
  const detalle = `para llegar 2 h antes del vuelo (trayecto de unos ${s.trayecto} min)`;
  const lineas = [];
  if (dia === v.dias && !s.anterior) lineas.push(`🚕 ${cuando}, ${detalle}.${s.madrugada && !s.cerca ? ' A esa hora hay poco transporte: mejor taxi reservado.' : ''}`);
  if (dia === v.dias - 1 && s.anterior) lineas.push(`🚕 Esta noche: ${cuando.toLowerCase()}, ${detalle}.`);
  if (dia === v.dias - 1 && s.madrugada && !s.anterior) lineas.push(`🌙 Mañana sales sobre las ${hora(s.sale)}: deja la maleta lista${s.cerca ? '' : ' y el taxi reservado'}.`);
  return lineas.map((t) => el('p', { className: 'vuelo aviso-salida', textContent: t }));
}

/** Check-in el primer día en cada alojamiento y check-out el día que se deja. */
function lineasHotel(v, dia) {
  const hoteles = [...v.hoteles].sort((a, b) => a.desde - b.desde);
  return hoteles.flatMap((h, i) => {
    const deja = hoteles[i + 1]?.desde ?? v.dias;
    return [
      h.desde === dia && (h.checkin || h.notas) ? `🏨 ${h.nombre}${h.checkin ? `: check-in desde las ${h.checkin}` : ''}${h.notas ? ` · ${h.notas}` : ''}` : '',
      deja === dia && h.checkout && (deja !== h.desde || v.dias === 1) ? `🏨 Check-out de ${h.nombre} hasta las ${h.checkout}` : '',
    ].filter(Boolean).map((t) => el('p', { className: 'vuelo', textContent: t }));
  });
}

let tasas = null;
const nombreMoneda = (m) => {
  try {
    return new Intl.DisplayNames(['es'], { type: 'currency' }).of(m);
  } catch {
    return m;
  }
};
const numero = (n, decimales = 2) => n.toLocaleString('es', { maximumFractionDigits: decimales });

async function completarCambio(v) {
  const moneda = monedaDe(v.pais);
  if (!moneda || moneda === 'EUR' || tasas) return;
  try {
    tasas = await cambiosDelEuro();
    if (abierto === v.id && tasas[moneda]) pintar();
  } catch { /* sin conexión: el conversor lo explica al abrirlo */ }
}

/** Botón del conversor para los destinos que no usan euros, con el cambio del día a la vista. */
// Viajes descargados para usar sin conexión: cuándo y con qué lugares, para saber si hay que volver a bajarlos.
const CLAVE_SIN_CONEXION = 'rumbo-sin-conexion';
const descargas = () => {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_SIN_CONEXION)) ?? {};
  } catch {
    return {};
  }
};
const puntosSinConexion = (v) => [...v.lugares, ...v.hoteles, v.ida?.hasta, v.vuelta?.desde].filter(Boolean);
const firmaSinConexion = (v) => claveRuta(puntosSinConexion(v));
let descargando = null;

/** Botón para bajar el mapa, las rutas y las fotos del viaje antes de salir, por si allí no hay datos. */
function botonSinConexion(v) {
  if (!v.lugares.length || !('caches' in window)) return null;
  const hecha = descargas()[v.id];
  const detalle = descargando?.id === v.id ? descargando.texto
    : !hecha ? 'Descarga el mapa, las rutas y las fotos'
      : hecha.firma === firmaSinConexion(v) ? `✅ Listo · descargado el ${new Date(hecha.fecha).toLocaleDateString(IDIOMA, { day: 'numeric', month: 'short' })}`
        : 'Hay cambios: vuelve a descargarlo';
  return el('button', { type: 'button', className: 'abrir-consejos', onclick: () => descargarViaje(v), disabled: Boolean(descargando) },
    el('span', { textContent: '📶 Sin conexión' }),
    el('small', { id: 'estado-sin-conexion', textContent: detalle }),
    el('span', { ariaHidden: 'true', textContent: '›' }));
}

async function descargarViaje(v) {
  if (descargando) return;
  const contar = (texto) => {
    descargando.texto = texto;
    if ($('estado-sin-conexion')) $('estado-sin-conexion').textContent = texto;
  };
  descargando = { id: v.id, texto: 'Calculando las rutas…' };
  pintar();
  try {
    while (calculandoRutas) await new Promise((r) => { setTimeout(r, 300); });
    await completarRutas(v, { todos: true });
    const fotos = v.lugares.filter((l) => l.foto).map((l) => fotoDe(l.foto, 250));
    const fallos = await guardarSinConexion(teselasDe(puntosSinConexion(v)), fotos, (hechas, total) => contar(`Descargando… ${Math.round(hechas / total * 100)} %`));
    localStorage.setItem(CLAVE_SIN_CONEXION, JSON.stringify({ ...descargas(), [v.id]: { fecha: Date.now(), firma: firmaSinConexion(v) } }));
    avisar(fallos ? `Descargado, salvo ${plural(fallos, 'archivo', 'archivos')} que no se pudieron bajar. Puedes reintentarlo.` : 'Listo: el viaje funciona sin conexión.');
  } catch {
    avisar('No se pudo descargar: hace falta conexión. Inténtalo con wifi.');
  }
  descargando = null;
  if (abierto === v.id) pintar();
}

async function borrarDescargas() {
  if (!confirm('¿Borrar los mapas y fotos descargados? Los viajes no se tocan.')) return;
  await caches.delete(CACHE_MAPAS);
  localStorage.removeItem(CLAVE_SIN_CONEXION);
  avisar('Descargas borradas.');
  pintar();
}

function botonCambio(v) {
  const moneda = monedaDe(v.pais);
  if (!moneda || moneda === 'EUR') return null;
  const tasa = tasas?.[moneda];
  return el('button', { type: 'button', className: 'abrir-consejos', onclick: () => abrirCambio(moneda) },
    el('span', { textContent: '💱 Conversor' }),
    el('small', { textContent: tasa ? `1 € = ${numero(tasa)} ${moneda}` : nombreMoneda(moneda) }),
    el('span', { ariaHidden: 'true', textContent: '›' }));
}

function abrirCambio(moneda) {
  const tasa = tasas?.[moneda];
  const f = $('form-cambio');
  f.reset();
  $('cambio-moneda').textContent = `${nombreMoneda(moneda)} (${moneda})`;
  $('cambio-tasa').textContent = tasa ? `1 € = ${numero(tasa, 4)} ${moneda} · 100 ${moneda} = ${numero(100 / tasa)} €` : 'El conversor necesita conexión la primera vez para saber el cambio del día.';
  const { euros, local } = f.elements;
  euros.disabled = !tasa;
  local.disabled = !tasa;
  const redondo = (n) => Math.round(n * 100) / 100;
  const desdeEuros = () => { local.value = euros.value ? redondo(euros.value * tasa) : ''; };
  const desdeLocal = () => { euros.value = local.value ? redondo(local.value / tasa) : ''; };
  // El campo en el que se escribe; el botón ⇅ lleva su número al otro, por si se empezó en el que no era.
  let escrito = local;
  const pasar = $('cambio-pasar');
  const rotular = () => {
    pasar.disabled = !tasa || !escrito.value;
    pasar.ariaLabel = escrito === euros ? `Pasar el número a ${moneda}` : 'Pasar el número a euros';
    pasar.title = pasar.ariaLabel;
  };
  euros.oninput = () => { escrito = euros; desdeEuros(); rotular(); };
  local.oninput = () => { escrito = local; desdeLocal(); rotular(); };
  // Sin esto, tocar el botón quita el foco del campo y el teclado se cierra y se vuelve a abrir.
  pasar.onpointerdown = (e) => e.preventDefault();
  pasar.onclick = () => {
    const otro = escrito === euros ? local : euros;
    otro.value = escrito.value;
    escrito = otro;
    if (otro === euros) desdeEuros(); else desdeLocal();
    otro.focus();
    rotular();
  };
  rotular();
  $('dlg-cambio').showModal();
  // Se abre escribiendo en la moneda del país, que es la de los precios que se ven allí.
  if (tasa) local.focus();
}

/**
 * Buscador de los lugares del viaje (también los de días ocultos o en «Sin día»): según se escribe salen los que encajan
 * con su día, y al tocar uno lleva a él. No se repinta la pantalla al escribir, para que no se cierre el teclado.
 */
function buscadorViaje(v) {
  if (v.lugares.length < 4) return null;
  const resultados = el('ul', { className: 'resultados-viaje', ariaLive: 'polite' });
  const campo = el('input', {
    type: 'search', className: 'buscar-viaje', placeholder: '🔎 Buscar en el viaje', ariaLabel: 'Buscar en el viaje',
    autocomplete: 'off', enterKeyHint: 'search',
  });
  campo.oninput = () => {
    const texto = simple(campo.value.trim());
    if (!texto) {
      resultados.replaceChildren();
      return;
    }
    const encajan = v.lugares
      .filter((l) => simple(`${l.nombre} ${l.direccion ?? ''} ${l.nota ?? ''}`).includes(texto))
      .sort((a, b) => (a.dia || Infinity) - (b.dia || Infinity));
    resultados.replaceChildren(...(encajan.length ? encajan.map((l) => el('li', {},
      el('button', { type: 'button', className: 'resultado-viaje', onclick: () => irALugar(v, l) },
        el('span', { textContent: `${categoria(l.tipo).icono} ${l.nombre}` }),
        el('small', { textContent: `${dondeEsta(v, l)} ›` }))))
      : [el('li', { className: 'tenue', textContent: `No hay nada con «${campo.value.trim()}» en el viaje.` })]));
  };
  campo.onkeydown = (e) => {
    if (e.key === 'Enter') campo.blur();
  };
  return el('div', { className: 'buscador-viaje' }, campo, resultados);
}

/** Botones para ver solo una categoría; aparecen cuando el viaje tiene lugares de más de una. */
function filtrosCategoria(v) {
  const presentes = CATEGORIAS.filter((c) => v.lugares.some((l) => l.tipo === c.id));
  if (presentes.length < 2) return null;
  const chip = (texto, id) => el('button', {
    type: 'button', className: 'chip', textContent: texto, ariaPressed: String(filtro === id),
    onclick: () => { filtro = filtro === id ? null : id; pintar(); },
  });
  return el('div', { className: 'filtros', role: 'group', ariaLabel: 'Ver solo una categoría' },
    chip('Todos', null), ...presentes.map((c) => chip(`${c.icono} ${c.nombre}`, c.id)));
}

/**
 * Cambia qué días se ven sin que salte la pantalla: el día `dia` se queda donde estaba, aunque los de encima
 * se plieguen o se desplieguen.
 */
function sinMoverse(dia, cambiar) {
  const cual = () => document.querySelector(`.dia[data-dia="${dia}"]`);
  const antes = cual()?.getBoundingClientRect().top;
  cambiar();
  const ahora = cual()?.getBoundingClientRect().top;
  if (antes !== undefined && ahora !== undefined) scrollBy(0, ahora - antes);
}

function alternarDia(v, dia) {
  // Al ocultar, el día se queda donde estaba. Al desplegar uno que tiene debajo un día abierto, lo que no se mueve es
  // ese día de debajo, que es el que se estaba mirando (abrir «Sin día» viendo solo el día 1 no aparta el día 1).
  const siguiente = v.ocultos.includes(dia) ? document.querySelector(`.dia[data-dia="${dia}"]`)?.nextElementSibling : null;
  const desplegado = siguiente?.classList.contains('dia') && !siguiente.classList.contains('oculto');
  const fijo = desplegado ? Number(siguiente.dataset.dia) : dia;
  sinMoverse(fijo, () => {
    v.ocultos = v.ocultos.includes(dia) ? v.ocultos.filter((d) => d !== dia) : [...v.ocultos, dia];
    guardar();
  });
}

/** Deja a la vista un solo día (y en el mapa solo su ruta); los demás quedan ocultos. */
function soloDia(v, dia) {
  sinMoverse(dia, () => {
    v.ocultos = Array.from({ length: v.dias + 1 }, (_, d) => d).filter((d) => d !== dia);
    guardar();
  });
}

/** Si solo se ve un día, cuál; null si se ven varios o ninguno. */
function diaSolo(v) {
  const visibles = Array.from({ length: v.dias + 1 }, (_, d) => d).filter((d) => !v.ocultos.includes(d) && (d || v.lugares.some((l) => !l.dia)));
  return v.dias > 1 && visibles.length === 1 ? visibles[0] : null;
}

function avisoSolo(v) {
  const dia = diaSolo(v);
  if (dia === null) return null;
  return el('div', { className: 'aviso-solo' },
    el('span', { textContent: `👁 Viendo solo ${dia ? `el día ${dia}` : 'los lugares sin día'}` }),
    boton('Ver todos', () => sinMoverse(dia, () => { v.ocultos = []; guardar(); }), 'texto'));
}

/** Un día oculto solo deja su cabecera, y desaparece del mapa, para centrarse en los demás. */
function diaOculto(v, dia, lugares) {
  const seccion = el('section', { className: 'dia oculto', color: color(dia) },
    el('div', { className: 'cabecera' },
      el('h2', { textContent: dia ? `Día ${dia}` : 'Sin día' }),
      el('small', { textContent: `Oculto · ${plural(lugares.length, 'lugar', 'lugares')}` }),
      botonIcono('ojoTachado', `Mostrar ${dia ? `el día ${dia}` : 'los lugares sin día'}`, () => alternarDia(v, dia))));
  seccion.dataset.dia = dia;
  return seccion;
}

/** Ruta, trayectos y horas previstas de un día. */
function calculoDia(v, dia, lugares) {
  const ends = dia ? extremosDelDia(v, dia) : {};
  const puntos = dia ? puntosDelDia(v, dia, lugares) : [];
  const real = lugares.length && puntos.length > 1 ? rutaDe(v, puntos) : null;
  const llega = real ? llegadas(real) : [];
  const desplazar = ends.inicio && lugares.length ? 1 : 0;
  const trayectos = lugares.map((l, i) => llega[i + desplazar]?.min
    ?? (i ? minutosTramo(lugares[i - 1], l, v.movilidad) : ends.inicio ? minutosTramo(ends.inicio, l, v.movilidad) : 0));
  const plan = dia && lugares.length ? agenda(v, dia, lugares, trayectos) : null;
  // El último día, lo que cae después de salir hacia el aeropuerto ya no se puede hacer.
  const salida = dia === v.dias ? salidaAeropuerto(v) : null;
  if (plan && salida && !salida.anterior) {
    plan.comidas = plan.comidas.filter((c) => c.hora < salida.sale);
    plan.horas.forEach((h) => { h.tarde = h.sale > salida.sale; });
  }
  return { ends, puntos, real, llega, desplazar, trayectos, plan };
}

/** Fecha y hora de ahora en el destino (o en el móvil si aún no se sabe su zona horaria). */
function ahoraEn(v) {
  const huso = v.zona && husos.get(claveZona(v.zona));
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: huso || undefined, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const de = (t) => partes.find((p) => p.type === t).value;
  return { fecha: `${de('year')}-${de('month')}-${de('day')}`, min: Number(de('hour')) * 60 + Number(de('minute')) };
}

/** Qué día del viaje es hoy, o null si hoy no se está de viaje. */
function diaDeHoy(v) {
  if (!v.fecha) return null;
  const dia = Math.round((Date.parse(`${ahoraEn(v).fecha}T12:00:00Z`) - Date.parse(`${v.fecha}T12:00:00Z`)) / 864e5) + 1;
  return dia >= 1 && dia <= v.dias ? dia : null;
}

function verDia(dia) {
  document.querySelector(`.dia[data-dia="${dia}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Durante el viaje: dónde toca estar ahora y cuál es la siguiente parada según el plan del día. */
function tarjetaHoy(v) {
  const dia = diaDeHoy(v);
  if (!dia) return null;
  const lugares = v.lugares.filter((l) => l.dia === dia);
  const { plan, trayectos } = calculoDia(v, dia, lugares);
  const ahora = ahoraEn(v).min;
  const i = plan ? plan.horas.findIndex((h) => h.sale > ahora) : -1;
  const actual = i >= 0 && plan.horas[i].llega <= ahora ? i : -1;
  const siguiente = actual >= 0 ? (actual + 1 < lugares.length ? actual + 1 : -1) : i;
  const linea = (texto) => el('p', { textContent: texto });
  const contenido = !lugares.length ? [linea('Hoy no tienes paradas.')]
    : i === -1 ? [linea('Por hoy ya está todo lo del plan. ¡A descansar!')]
      : [
        actual >= 0 ? linea(`Ahora: ${lugares[actual].nombre}, hasta las ${hora(plan.horas[actual].sale)}.`) : null,
        siguiente >= 0 ? el('div', { className: 'fila' },
          el('p', {},
            el('strong', { textContent: `Siguiente: ${lugares[siguiente].nombre}` }), el('br'),
            el('small', { textContent: [
              `en el plan, a las ${hora(plan.horas[siguiente].llega)}`,
              trayectos[siguiente] ? `${duracion(trayectos[siguiente])} de camino: sal a las ${hora(plan.horas[siguiente].llega - trayectos[siguiente])}` : '',
            ].filter(Boolean).join(' · ') })),
          enlace('Ir', comoIr(lugares[siguiente]))) : linea('Es la última parada del día.'),
      ];
  return el('section', { className: 'hoy', ariaLabel: 'Hoy' },
    el('div', { className: 'fila' },
      el('h2', { textContent: `📍 Hoy · Día ${dia}` }),
      boton('Ver el día', () => verDia(dia), 'texto')),
    ...contenido.filter(Boolean));
}

function seccionDia(v, dia, lugares) {
  if (v.ocultos.includes(dia)) return diaOculto(v, dia, lugares);
  const { ends, puntos, real, llega, desplazar, plan } = calculoDia(v, dia, lugares);
  const km = lugares.length ? largo(puntos) : 0;
  const rutas = lugares.length ? enlacesRuta(appMapas(), puntos, v.movilidad) : [];
  const ponerNota = (t) => { v.notasDia = { ...v.notasDia, [dia]: t }; };
  const resumen = [
    real ? textoRuta(real)
      : km ? `${km.toLocaleString('es', { maximumFractionDigits: 1 })} km en línea recta` : plural(lugares.length, 'lugar', 'lugares'),
    dia && textoTiempo(v, dia),
    dia && textoAtardecer(v, dia),
    dia && !minutosUtiles(v)[dia - 1] ? 'sin tiempo libre por el vuelo' : '',
    plan ? `acabas sobre las ${hora(plan.horas.at(-1).sale)}` : '',
  ].filter(Boolean).join(' · ');
  const seccion = el('section', { className: 'dia', color: color(dia) },
    // Arriba, el día y su fecha con los iconos de ver y ocultar; debajo, en píldoras, lo que se puede hacer con él.
    el('div', { className: 'cabecera' },
      el('h2', { textContent: dia ? `Día ${dia}` : 'Sin día' }),
      dia && v.fecha ? el('span', { className: 'fecha-dia', textContent: fechaDelDia(v, dia) }) : null,
      el('span', { className: 'iconos-dia' },
        diaSolo(v) === null ? botonIcono('solo', `Ver solo ${dia ? `el día ${dia}` : 'los lugares sin día'}`, () => soloDia(v, dia)) : null,
        botonIcono('ojo', `Ocultar ${dia ? `el día ${dia}` : 'los lugares sin día'}`, () => alternarDia(v, dia)))),
    dia ? el('div', { className: 'acciones-dia' },
      ...rutas.map(({ href, modo }, i) => enlace(`${MODOS[modo]} ${rutas.length > 1 ? `Ruta ${i + 1}` : 'Ruta'}`, href, 'boton ruta')),
      v.notasDia[dia] ? null : boton('📝 Nota', () => editarNota(`Nota del día ${dia}`, '', ponerNota), 'pildora'),
      lugares.length ? boton('🍽️ Comer cerca', () => abrirComer(v, dia), 'pildora') : null,
      botonSalida(v, dia)) : null,
    el('small', { textContent: resumen }),
    dia ? null : el('p', { className: 'tenue ayuda-sin-dia', textContent: lugares.some((l) => l.organizar)
      ? `${plural(lugares.filter((l) => l.organizar).length, 'marcado se repartirá', 'marcados se repartirán')} al pulsar Organizar; el resto se queda aquí como alternativa.`
      : 'Marca los que quieras repartir entre los días al pulsar Organizar; los demás se quedan aquí como alternativas.' }),
    ...lineaVuelo(v, dia),
    ...traslados(v).filter((t) => t.dia === dia).map((t) => tarjetaTraslado(v, t)),
    dia ? nota(v.notasDia[dia], `Nota del día ${dia}`, ponerNota) : null,
    el('ol', { className: 'paradas' },
      ends.inicio && lugares.length ? extremo(v, ends.inicio) : null,
      ...lugares.flatMap((l, i) => [
        filtro && l.tipo !== filtro ? null : parada(v, l, i, lugares, llega[i + desplazar], plan?.horas[i]),
        ...(plan?.comidas.filter((c) => c.despues === i).map((c) => avisoComida(v, dia, c, l)) ?? []),
      ]),
      ends.fin && lugares.length ? extremo(v, ends.fin, llega.at(-1)) : null));
  seccion.dataset.dia = dia;
  return seccion;
}

const comoIr = (p) => ({
  google: `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`,
  waze: `https://waze.com/ul?ll=${p.lat},${p.lon}&navigate=yes`,
  apple: `https://maps.apple.com/?daddr=${p.lat},${p.lon}`,
})[appMapas()];

function extremo(v, p, llegada = null) {
  return el('li', { className: 'parada extremo' },
    el('b', { textContent: p.iata ? '\u2708\uFE0E' : 'H' }),
    lineaTramo(llegada),
    el('div', { className: 'fila' }, el('strong', { textContent: p.nombre }), enlace('Ir', comoIr(p))));
}

function nota(texto, titulo, poner) {
  if (!texto) return null;
  return el('button', { type: 'button', className: 'nota', textContent: texto, title: 'Editar nota', onclick: () => editarNota(titulo, texto, poner) });
}

function editarNota(titulo, texto, poner) {
  const f = $('form-nota');
  $('nota-titulo').textContent = titulo;
  f.elements.texto.value = texto ?? '';
  f.onsubmit = () => {
    poner(f.elements.texto.value.trim());
    guardar();
  };
  $('dlg-nota').showModal();
}

// ===== Pestaña de la campanita: lo que se ha ido guardando en un viaje compartido, versión a versión, con quién lo
// hizo y un botón para deshacer cada tanda. Las versiones vienen de la nube; sin conexión se enseña lo apuntado aquí.
const versionesDe = new Map();
const datosDeVersion = (v, datos) => datosNube(validarViajes({ viajes: [{ lugares: [], ...datos, id: v.id }] })[0]);

async function cargarVersiones(v) {
  const id = v.id;
  versionesDe.set(id, { cargando: true, lista: versionesDe.get(id)?.lista ?? [] });
  try {
    const filas = await nube.versiones(v.nube.id);
    versionesDe.set(id, { lista: filas.map((f) => ({ version: f.version, guardado: f.guardado, datos: datosDeVersion(v, f.datos) })) });
  } catch {
    versionesDe.set(id, { fallo: true, lista: versionesDe.get(id)?.lista ?? [] });
  }
  if (abierto === id && pantalla === 'cambios') pintar();
}

// Qué cambios se ven en la pestaña de la campanita: todos, solo los míos o solo los de los demás.
let filtroCambios = 'todos';
const esMio = (quien, mio = false) => mio || (Boolean(miNombre()) && quien === miNombre());

function pintarCambiosViaje(v) {
  const estado = versionesDe.get(v.id);
  if (!estado) cargarVersiones(v);
  const lista = estado?.lista ?? [];
  const cuando = (f) => new Date(f).toLocaleString(IDIOMA, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const pasa = (mio) => filtroCambios === 'todos' || (filtroCambios === 'mios') === mio;
  // Cada versión, comparada con la anterior; la más vieja solo sirve de punto de partida.
  const tandas = lista.slice(0, -1).map((x, i) => ({ ...x, previa: lista[i + 1], cambios: detallarCambios(lista[i + 1].datos, x.datos) }))
    .filter((t) => t.cambios.length && pasa(esMio(t.datos.editadoPor)));
  const filtros = el('div', { className: 'filtros', role: 'group', ariaLabel: 'Qué cambios ver' },
    ...[['todos', 'Todos'], ['mios', 'Míos'], ['demas', 'De los demás']].map(([valor, texto]) => el('button', {
      type: 'button', className: 'chip', textContent: texto, ariaPressed: String(filtroCambios === valor),
      onclick: () => { filtroCambios = valor; pintar(); },
    })));
  const tanda = (t) => el('section', { className: 'tanda-cambios' },
    el('div', { className: 'fila' },
      el('h3', { textContent: `${esMio(t.datos.editadoPor) ? 'Tú' : t.datos.editadoPor || 'Alguien'} · ${cuando(t.guardado)}` }),
      boton('Deshacer', () => deshacerTanda(v, t), 'texto peligro')),
    el('ul', {}, ...t.cambios.map((c) => el('li', {},
      el('button', { type: 'button', className: 'cambio', onclick: () => irACambio(v, c) },
        el('span', { textContent: c.texto }),
        c.antes !== undefined || c.ahora !== undefined ? antesAhora(c) : null)))));
  const local = [...v.historial].reverse().filter((e) => pasa(esMio(e.quien, e.mio)));
  $('vista').replaceChildren(...[
    el('div', { className: 'arriba' }, boton(`‹ ${v.nombre}`, volver, 'texto'), botonIcono('campana', 'Actualizar los cambios', () => cargarVersiones(v))),
    el('h1', { textContent: '🔔 Cambios' }),
    el('p', { className: 'tenue', textContent: 'Lo que se ha guardado en el viaje los últimos 30 días. Toca un cambio para verlo, o deshaz una tanda si fue un error.' }),
    filtros,
    estado?.cargando || !estado ? el('p', { className: 'tenue', textContent: 'Cargando los cambios…' }) : null,
    estado?.fallo ? el('p', { className: 'tenue', textContent: 'No se pudieron cargar los cambios de la nube. Revisa la conexión.' }) : null,
    ...tandas.map(tanda),
    estado && !estado.cargando && !estado.fallo && !tandas.length
      ? el('p', { textContent: !lista.length ? 'Aún no hay historial en la nube.' : filtroCambios === 'mios' ? 'No has cambiado nada en los últimos 30 días.'
        : filtroCambios === 'demas' ? 'Nadie más ha cambiado nada en los últimos 30 días.' : 'Desde que se guarda el historial, nadie ha cambiado nada.' }) : null,
    // Sin la nube, al menos lo que llegó a este móvil (sin poder deshacerlo, que necesita las versiones).
    estado?.fallo && local.length ? el('h2', { className: 'apartado', textContent: 'Lo que llegó a este móvil' }) : null,
    ...(estado?.fallo ? local.map((e) => el('section', { className: 'tanda-cambios' },
      el('h3', { textContent: `${esMio(e.quien, e.mio) ? 'Tú' : e.quien} · ${cuando(e.fecha)}` }),
      el('ul', {}, ...e.cambios.map((c) => el('li', {}, el('button', { type: 'button', className: 'cambio', onclick: () => irACambio(v, c) },
        el('span', { textContent: c.texto }), c.antes !== undefined || c.ahora !== undefined ? antesAhora(c) : null)))))) : []),
  ].filter(Boolean));
}

/** Deshace una tanda de cambios (lo que pasó de la versión anterior a esa), respetando lo que se hizo después. */
async function deshacerTanda(v, t) {
  const quien = t.datos.editadoPor || 'alguien';
  const resumen = t.cambios.slice(0, 5).map((c) => `• ${c.texto}`).join('\n') + (t.cambios.length > 5 ? `\n• y ${t.cambios.length - 5} más` : '');
  if (!confirm(`¿Deshacer lo que hizo ${quien}?\n\n${resumen}\n\nLo que se haya cambiado después se queda como está.`)) return;
  const [final] = validarViajes({ viajes: [{ ...deshacerCambio(t.previa.datos, t.datos, datosNube(v)), id: v.id }] });
  actualizarViaje(v, final);
  guardar();
  versionesDe.delete(v.id);
  avisar(`Deshecho lo que hizo ${quien}.`, { texto: 'Ver', hacer: () => ir(v.id) });
  // Tras subirlo, la lista se recarga y el «deshacer» aparece como un cambio más (que también se puede deshacer).
  setTimeout(() => { if (abierto === v.id && pantalla === 'cambios') cargarVersiones(v); }, 4000);
}

function pintarConsejos(v) {
  const ponerNota = (t) => { v.nota = t; };
  $('vista').replaceChildren(...[
    el('div', { className: 'arriba' }, boton(`‹ ${v.nombre}`, volver, 'texto')),
    el('h1', { textContent: 'Notas y consejos' }),
    el('p', { className: 'tenue', textContent: v.destino }),
    el('h2', { className: 'apartado', textContent: 'Nota del viaje' }),
    v.nota ? nota(v.nota, 'Nota del viaje', ponerNota)
      : boton('+ Escribir una nota', () => editarNota('Nota del viaje', '', ponerNota), 'texto'),
    el('h2', { className: 'apartado', textContent: '✅ Pendientes' }),
    seccionTareas(v),
    el('h2', { className: 'apartado', textContent: '😋 Para probar' }),
    seccionProbar(v),
    el('h2', { className: 'apartado', textContent: 'Consejos' }),
    seccionConsejos(v) ?? el('p', { className: 'tenue', textContent: 'Apunta dónde comer, dónde no comprar, cómo moverte… Se ordenan solos por tipo.' }),
    el('div', { className: 'barra' }, el('div', { className: 'fila' }, boton('+ Consejo', () => editarConsejo(v), 'fuerte'))),
  ].filter(Boolean));
}

/** Campo para añadir a una lista; tras añadir, el foco vuelve al campo para seguir escribiendo. */
function campoNuevo(id, etiqueta, ejemplo, alAnadir) {
  const campo = el('input', { id, type: 'text', placeholder: ejemplo, ariaLabel: etiqueta, maxLength: 300, enterKeyHint: 'done', autocomplete: 'off' });
  const anadir = () => {
    const texto = campo.value.trim();
    if (!texto) return;
    alAnadir(texto);
    guardar();
    $(id)?.focus();
  };
  campo.onkeydown = (e) => { if (e.key === 'Enter') anadir(); };
  return el('div', { className: 'fila nueva' }, campo, boton('Añadir', anadir));
}

function seccionTareas(v) {
  const lista = [...v.tareas].sort((a, b) => a.hecha - b.hecha);
  return el('div', { className: 'tareas' },
    ...lista.map((t) => el('div', { className: `tarea${t.hecha ? ' hecha' : ''}` },
      el('label', {},
        el('input', { type: 'checkbox', checked: t.hecha, onchange: (e) => { t.hecha = e.target.checked; guardar(); } }),
        el('span', { textContent: t.texto })),
      botonIcono('borrar', `Quitar «${t.texto}»`, () => { v.tareas = v.tareas.filter((x) => x !== t); guardar(); }, 'peligro'))),
    campoNuevo('nuevo-pendiente', 'Nuevo pendiente', 'Reservar el barco, el taxi…', (texto) => v.tareas.push({ id: crypto.randomUUID(), texto, hecha: false })));
}

function seccionProbar(v) {
  return el('div', { className: 'probar' },
    el('div', { className: 'filtros' }, ...v.probar.map((p) => el('span', { className: `plato${p.probado ? ' probado' : ''}` },
      el('button', {
        type: 'button', className: 'chip', ariaPressed: String(p.probado), textContent: `${p.probado ? '✓ ' : ''}${p.nombre}`,
        title: p.probado ? 'Marcar como no probado' : 'Marcar como probado', onclick: () => { p.probado = !p.probado; guardar(); },
      }),
      el('button', { type: 'button', className: 'quitar-plato', textContent: '×', ariaLabel: `Quitar ${p.nombre}`, onclick: () => { v.probar = v.probar.filter((x) => x !== p); guardar(); } })))),
    campoNuevo('nuevo-plato', 'Nuevo plato para probar', 'Svíčková, trdelník…', (nombre) => v.probar.push({ id: crypto.randomUUID(), nombre, probado: false })));
}

function seccionConsejos(v) {
  if (!v.consejos.length) return null;
  const grupos = TIPOS_CONSEJO.map((t) => [t, v.consejos.filter((c) => c.tipo === t.id)]).filter(([, lista]) => lista.length);
  const secciones = grupos.map(([t, lista]) => {
    const botones = lista.map((c) => Object.assign(
      el('div', { className: 'consejo' },
        el('button', { type: 'button', className: 'nota', textContent: c.texto, title: 'Editar consejo', onclick: () => editarConsejo(v, c) }),
        c.enlace ? enlace('▶ Ver vídeo', c.enlace, 'boton video') : null),
      { buscable: `${t.nombre} ${c.texto}` }));
    return Object.assign(el('section', {}, el('h3', { textContent: `${t.icono} ${t.nombre}` }), ...botones), { botones });
  });
  const vacio = el('p', { className: 'tenue', hidden: true, textContent: 'Ningún consejo se parece a eso.' });
  // Filtra sin repintar para no perder el foco del buscador.
  const filtrar = (e) => {
    let alguno = false;
    for (const s of secciones) {
      for (const b of s.botones) b.hidden = !coincide(e.target.value, b.buscable);
      s.hidden = s.botones.every((b) => b.hidden);
      alguno ||= !s.hidden;
    }
    vacio.hidden = alguno;
  };
  return el('div', { className: 'consejos' },
    v.consejos.length > 3 ? el('input', { type: 'search', placeholder: 'Buscar en los consejos…', ariaLabel: 'Buscar en los consejos', autocomplete: 'off', enterKeyHint: 'search', oninput: filtrar }) : null,
    ...secciones, vacio);
}

/** `inicial` rellena un consejo nuevo, por ejemplo con el texto y el enlace de un reel. */
function editarConsejo(v, c = null, inicial = {}) {
  const f = $('form-consejo');
  $('consejo-titulo').textContent = c ? 'Editar consejo' : 'Nuevo consejo';
  f.elements.tipo.replaceChildren(...TIPOS_CONSEJO.map((t) => el('option', { value: t.id, textContent: `${t.icono} ${t.nombre}` })));
  f.elements.tipo.value = c?.tipo ?? f.dataset.ultimo ?? 'comida';
  f.elements.texto.value = c?.texto ?? inicial.texto ?? '';
  f.elements.enlace.value = c?.enlace ?? inicial.enlace ?? '';
  $('borrar-consejo').hidden = !c;
  $('borrar-consejo').onclick = () => {
    if (!confirm('¿Borrar este consejo?')) return;
    v.consejos = v.consejos.filter((x) => x !== c);
    $('dlg-consejo').close();
    guardar();
  };
  f.onsubmit = () => {
    const texto = f.elements.texto.value.trim();
    const tipo = f.elements.tipo.value;
    const enlaceVideo = enlaceSeguro(f.elements.enlace.value.trim());
    f.dataset.ultimo = tipo;
    if (c && !texto) v.consejos = v.consejos.filter((x) => x !== c);
    else if (c) Object.assign(c, { tipo, texto, enlace: enlaceVideo });
    else if (texto) v.consejos.push({ id: crypto.randomUUID(), tipo, texto, enlace: enlaceVideo });
    guardar();
  };
  $('dlg-consejo').showModal();
}

const opcionesCategoria = () => CATEGORIAS.map((c) => ({ texto: `${c.icono} ${c.nombre}`, valor: c.id }));
function botonCategoria(l) {
  const c = categoria(l.tipo);
  return el('button', {
    type: 'button', className: 'categoria', textContent: c.icono, title: c.nombre, ariaLabel: `Categoría de ${l.nombre}: ${c.nombre}`,
    onclick: async () => {
      const tipo = await preguntar(`¿Qué es ${l.nombre}?`, opcionesCategoria());
      if (tipo) {
        l.tipo = tipo;
        guardar();
      }
    },
  });
}

// De 15 minutos a 6 horas, de cuarto en cuarto.
const ESTANCIAS = Array.from({ length: 24 }, (_, i) => (i + 1) * 15);
/** La hora de la parada; tocarla abre el selector de rueda del móvil para el tiempo que se está allí. */
/** Antes de ir a comer o cenar a su hora, lo que sobra del día es tiempo libre (o para añadir algo más). */
function lineaLibre(horas) {
  if (!horas || horas.libre < 20) return null;
  return el('small', { className: 'horario libre', textContent: `🕗 Antes tienes ${duracion(horas.libre)} libres: aquí sobre las ${hora(horas.llega)}` });
}

/** Hora a la que se sale ese día (a las 9 si no se ha elegido otra). */
function botonSalida(v, dia) {
  const elegida = v.salidas[dia];
  const b = boton(`🕗 Salida ${elegida ?? '9:00'}`, () => elegirSalida(v, dia), 'pildora');
  b.ariaLabel = `Hora de salida del día ${dia}: ${elegida ?? '9:00'}`;
  return b;
}

function elegirSalida(v, dia) {
  const dlg = $('dlg-elegir');
  const campo = el('input', { type: 'time', value: v.salidas[dia] ?? '09:00', ariaLabel: `Hora de salida del día ${dia}` });
  const poner = (h) => {
    const { [dia]: _, ...resto } = v.salidas;
    v.salidas = h && h !== '09:00' ? { ...resto, [dia]: h } : resto;
    dlg.close();
    guardar();
  };
  $('elegir-titulo').textContent = `¿A qué hora salís el día ${dia}?`;
  $('elegir-opciones').replaceChildren(
    el('p', { className: 'tenue', textContent: 'Por ejemplo, desayunando en el hotel para llegar pronto a algo. Las horas y Organizar cuentan desde aquí.' }),
    campo,
    el('div', { className: 'fila' }, boton('Guardar', () => poner(campo.value), 'fuerte'), v.salidas[dia] ? boton('Volver a las 9:00', () => poner(''), 'texto') : null));
  dlg.onclose = null;
  dlg.showModal();
}

function botonHoras(l, horas) {
  const actual = estanciaDe(l);
  return el('label', { className: `horas${horas.tarde ? ' tarde' : ''}`, title: horas.tarde ? 'Acaba después de salir hacia el aeropuerto' : 'Cambiar el tiempo que estarás aquí' },
    el('span', { textContent: `${horas.tarde ? '⚠ Después de salir al aeropuerto · ' : '🕐 '}${hora(horas.llega)}–${hora(horas.sale)} · ${duracion(actual)}` }),
    el('select', {
      ariaLabel: `Tiempo en ${l.nombre}`,
      onchange: (e) => {
        l.estancia = Number(e.target.value);
        guardar();
      },
    }, ...[...new Set([...ESTANCIAS, actual])].sort((a, b) => a - b)
      .map((n) => el('option', { value: n, textContent: duracion(n), selected: n === actual }))));
}

function avisoComida(v, dia, comida, l) {
  const texto = comida.tipo === 'comida' ? 'hora de comer' : 'hora de cenar';
  return el('li', { className: 'aviso-comida' },
    el('b', { textContent: '🍽️', ariaHidden: 'true' }),
    el('div', { className: 'fila' },
      el('span', { textContent: `Sobre las ${hora(comida.hora)}, ${texto} cerca de ${l.nombre}` }),
      boton('Buscar sitio', () => abrirComer(v, dia, 'comida'), 'texto')));
}

/** Un botón por vídeo del lugar: «🎬 Vídeo» si hay uno, «🎬 1», «🎬 2»… si hay varios. */
function botonesVideo(l) {
  const { videos } = videosDe(l);
  return videos.map((u, i) => {
    const b = enlace(videos.length > 1 ? `🎬 ${i + 1}` : '🎬 Vídeo', u);
    b.ariaLabel = `Vídeo ${videos.length > 1 ? `${i + 1} ` : ''}de ${l.nombre}`;
    return b;
  });
}

/**
 * Campos para pegar enlaces de vídeos (uno por fila, con su botón de quitar y otro para añadir más) dentro de
 * `caja`. Devuelve una función que da los enlaces válidos escritos.
 */
function campoVideos(caja, videos, nombre) {
  const fila = (valor = '') => {
    const campo = el('input', { type: 'url', inputMode: 'url', placeholder: 'https://www.tiktok.com/…', autocomplete: 'off', value: valor, ariaLabel: `Enlace de vídeo de ${nombre}` });
    const quitar = boton('✕', () => { nodo.remove(); if (!caja.querySelector('input')) caja.prepend(fila()); }, 'texto quitar-video');
    quitar.ariaLabel = 'Quitar este vídeo';
    const nodo = el('div', { className: 'fila video' }, campo, quitar);
    return nodo;
  };
  const mas = boton('+ Añadir otro vídeo', () => {
    const nueva = fila();
    mas.before(nueva);
    nueva.querySelector('input').focus();
  }, 'texto');
  caja.replaceChildren(...(videos.length ? videos : ['']).map(fila), mas);
  return () => [...caja.querySelectorAll('input')].map((c) => enlaceSeguro(c.value.trim())).filter(Boolean);
}

/**
 * En «Sin día», para qué es un restaurante o café al repartirlo: si es para un turno concreto y ese día ya hay uno,
 * ocupa su sitio y el que había pasa a «Sin día».
 */
function selectorTurno(l) {
  const opciones = [['', l.tipo === 'cafe' ? 'Para desayunar' : 'Comida o cena'], ['desayuno', 'Desayuno'], ['comida', 'Comida'], ['cena', 'Cena']];
  return el('select', {
    className: 'turno', ariaLabel: `Para qué es ${l.nombre}`,
    onchange: (e) => {
      l.turno = e.target.value;
      guardar();
    },
  }, ...opciones.map(([valor, texto]) => el('option', { value: valor, textContent: texto, selected: (l.turno || '') === valor })));
}

/** En «Sin día», la casilla para que Organizar lo reparta entre los días; sin marcar se queda como alternativa. */
function casillaOrganizar(l) {
  return el('label', { className: 'marcar-organizar', title: 'Repartirlo entre los días al organizar' },
    el('input', {
      type: 'checkbox', checked: l.organizar === true, ariaLabel: `Repartir ${l.nombre} entre los días al organizar`,
      onchange: (e) => {
        l.organizar = e.target.checked;
        guardar();
      },
    }));
}

function parada(v, l, i, hermanos, llegada = null, horas = null) {
  const mover = el('select', {
    ariaLabel: `Día de ${l.nombre}`,
    onchange: (e) => {
      l.dia = Number(e.target.value);
      l.organizar = false;
      v.lugares = [...v.lugares.filter((x) => x !== l), l];
      guardar();
    },
  }, ...Array.from({ length: v.dias + 1 }, (_, d) => el('option', { value: d, textContent: d ? `Día ${d}` : 'Sin día', selected: d === l.dia })));
  const subir = boton('↑', () => {
    const a = v.lugares.indexOf(hermanos[i - 1]);
    const b = v.lugares.indexOf(l);
    [v.lugares[a], v.lugares[b]] = [v.lugares[b], v.lugares[a]];
    guardar();
  });
  subir.ariaLabel = `Subir ${l.nombre}`;
  const quitar = botonIcono('borrar', `Quitar ${l.nombre}`, () => {
    if (!confirm(`¿Quitar «${l.nombre}»?`)) return;
    v.lugares = v.lugares.filter((x) => x !== l);
    guardar();
  }, 'peligro');
  const ponerNota = (t) => { l.nota = t; };
  const asa = el('button', { type: 'button', className: 'asa', textContent: '⠿', ariaLabel: `Arrastrar ${l.nombre}`, title: 'Arrastra para mover' });
  const li = el('li', { className: 'parada' },
    el('b', { textContent: i + 1 }),
    asa,
    lineaTramo(llegada),
    el('div', { className: 'ficha' },
      el('div', {},
        el('div', { className: 'nombre-lugar' }, l.dia ? null : casillaOrganizar(l), botonCategoria(l), enlace(l.nombre, enlaceLugar(appMapas(), l, v.destino), 'titulo')),
        el('small', { textContent: l.direccion }), !l.dia && ['comida', 'cafe'].includes(l.tipo) ? selectorTurno(l) : null, avisoSede(v, l), lineaHorario(v, l, horas), lineaPase(v, l, horas), lineaLibre(horas), horas ? botonHoras(l, horas) : null),
      l.foto ? miniatura(l, v.destino) : null),
    nota(l.nota, `Nota de ${l.nombre}`, ponerNota),
    el('div', { className: 'fila' },
      enlace('Ir', comoIr(l)),
      ...botonesVideo(l),
      mover, i ? subir : null,
      botonIcono('editar', `Editar ${l.nombre}`, () => editarLugar(v, l)),
      quitar));
  li.dataset.id = l.id;
  asa.onpointerdown = (e) => arrastrar(e, v, l, li);
  return li;
}

const dondeCompara = (v, dia) => (dia ? 'de tus paradas de ese día' : v.hoteles.length ? 'del hotel' : 'del centro');

/** Si otra tienda de la misma cadena queda más cerca de lo demás de ese día, lo dice y deja cambiarla de un toque. */
function avisoSede(v, l) {
  const sede = sedeMasCercana(l, puntosCercanos(v, l));
  if (!sede) return null;
  const calle = sede.direccion.split(',')[0];
  return el('p', { className: 'otra-sede' },
    el('span', { textContent: `📍 Hay otro «${l.nombre}» a ${kmTexto(sede.km)} ${dondeCompara(v, l.dia)}${calle ? ` (${calle})` : ''}` }),
    boton('Cambiar', () => {
      cambiarSede(l, sede);
      guardar();
      avisar(`«${l.nombre}» cambiado al más cercano.`);
    }, 'texto'));
}

/** Hoja para cambiar todo de un lugar: nombre, categoría, día, tiempo, ubicación (u otra tienda de la cadena), enlace y nota. */
function editarLugar(v, l) {
  const f = $('form-lugar');
  f.reset();
  const { nombre, tipo, dia, estancia, turno, horario, pases, nota: campoNota, busca } = f.elements;
  // Horas fijas: el organizador hace llegar al siguiente pase.
  pases.value = l.pases ?? '';
  const explicarPases = () => {
    const texto = pases.value.trim();
    const lista = pasesDe(texto);
    $('lugar-pases-ayuda').textContent = !texto ? 'Para lo que pasa a una hora (un espectáculo, algo que se mueve). «:00» es cada hora en punto.'
      : !lista ? 'No lo entiendo. Ejemplos: :00 (cada hora en punto) · :00, :30 · 12:00, 18:30'
        : lista.length >= 24 ? `Cada hora: el plan te hace llegar al siguiente pase.` : `A las ${lista.map(hora).join(', ')}: el plan te hace llegar al siguiente.`;
  };
  pases.oninput = explicarPases;
  explicarPases();
  // El horario, como en OpenStreetMap; debajo, lo que la app entiende para el día elegido.
  horario.value = l.horario ?? '';
  const explicarHorario = () => {
    const texto = horario.value.trim();
    const d = Number(dia.value);
    const semana = d ? diaSemana(v, d) : null;
    const rangos = texto && semana !== null ? horarioDelDia(texto, semana) : null;
    $('lugar-horario-ayuda').textContent = !texto ? 'Sin horario: el organizador no pone condiciones. Días en inglés: Mo Tu We Th Fr Sa Su.'
      : !v.fecha || !d ? 'Con la fecha del viaje y un día elegido, el organizador lo tendrá en cuenta.'
        : rangos === null ? 'No entiendo ese formato. Ejemplos: 10:00-18:00 · Mo-Fr 09:00-20:00; Sa 10:00-18:00 · 24/7'
          : rangos.length ? `Ese día abre ${rangos.map((r) => r.replace('-', '–')).join(' y ')}.` : 'Ese día está cerrado.';
  };
  horario.oninput = explicarHorario;
  nombre.value = l.nombre;
  tipo.replaceChildren(...CATEGORIAS.map((c) => el('option', { value: c.id, textContent: `${c.icono} ${c.nombre}`, selected: c.id === l.tipo })));
  // Solo los restaurantes: si son para comer o para cenar (por defecto, lo que diga la nota).
  turno.value = turnoDe(l);
  const verTurno = () => { $('campo-turno').hidden = !['comida', 'cafe'].includes(tipo.value); };
  tipo.onchange = verTurno;
  verTurno();
  dia.replaceChildren(...Array.from({ length: v.dias + 1 }, (_, d) => el('option', { value: d, textContent: d ? `Día ${d}` : 'Sin día', selected: d === l.dia })));
  const tiempo = estanciaDe(l);
  estancia.replaceChildren(...[...new Set([...ESTANCIAS, tiempo])].sort((a, b) => a - b)
    .map((n) => el('option', { value: n, textContent: duracion(n), selected: n === tiempo })));
  const leerVideos = campoVideos($('lugar-videos'), videosDe(l).videos, l.nombre);
  campoNota.value = l.nota ?? '';
  busca.value = l.nombre;
  $('lugar-donde').textContent = l.direccion || 'Sin dirección';
  $('lugar-estado').textContent = '';

  // La ubicación nueva, si se elige otra; `opciones` son las encontradas con ella, para guardar las demás tiendas.
  let elegido = null;
  let opciones = [];
  const pintarOpciones = (lista, aviso = '') => {
    const puntos = puntosCercanos(v, { ...l, dia: Number(dia.value) });
    const donde = dondeCompara(v, Number(dia.value));
    $('lugar-estado').textContent = aviso;
    $('lugar-opciones').replaceChildren(...lista.map((o, i) => {
      const lejos = puntos.length ? ` · a ${kmTexto(lejania(o, puntos))} ${donde}` : '';
      return el('label', { className: 'sede' },
        el('input', { type: 'radio', name: 'sede', checked: o.actual === true, onchange: () => { elegido = o.actual ? null : o; } }),
        el('span', {},
          el('strong', { textContent: o.actual ? 'La de ahora' : o.nombre || `Opción ${i + 1}` }),
          el('small', { textContent: `${o.direccion || 'Sin dirección'}${lejos}` })));
    }));
  };
  // Si es de una cadena, se ven ya las otras tiendas que se encontraron al añadirla, de la más cercana a la más lejana.
  const conSedes = () => {
    const puntos = puntosCercanos(v, { ...l, dia: Number(dia.value) });
    const actual = { actual: true, nombre: '', direccion: l.direccion, lat: l.lat, lon: l.lon };
    const lista = [actual, ...(l.sedes ?? []).map((s) => ({ ...s, nombre: l.nombre, sede: true }))];
    return puntos.length ? lista.sort((a, b) => lejania(a, puntos) - lejania(b, puntos)) : lista;
  };
  if (l.sedes?.length) pintarOpciones(conSedes(), 'Otras tiendas de la cadena:');
  else $('lugar-opciones').replaceChildren();
  dia.onchange = () => {
    explicarHorario();
    if (!opciones.length && l.sedes?.length) pintarOpciones(conSedes(), 'Otras tiendas de la cadena:');
  };
  explicarHorario();

  let consulta = 0;
  const buscarOtra = async () => {
    const texto = busca.value.trim();
    if (!texto) return;
    const esta = ++consulta;
    elegido = null;
    $('lugar-estado').textContent = 'Buscando…';
    $('lugar-opciones').replaceChildren();
    try {
      const zona = await zonaDe(v);
      if (!zona) throw new Error('Sin zona');
      const { opciones: halladas } = await buscarLugar(texto, v.destino, zona);
      if (esta !== consulta) return;
      opciones = ordenarSedes(halladas, puntosCercanos(v, { ...l, dia: Number(dia.value) }));
      if (!opciones.length) {
        $('lugar-estado').textContent = 'No encuentro nada con ese nombre. Prueba con la calle y el número.';
        return;
      }
      pintarOpciones([{ actual: true, nombre: '', direccion: l.direccion, lat: l.lat, lon: l.lon }, ...opciones], 'Elige la ubicación buena:');
    } catch {
      if (esta === consulta) $('lugar-estado').textContent = 'No se pudo buscar. Revisa la conexión.';
    }
  };
  $('lugar-buscar').onclick = buscarOtra;
  busca.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    buscarOtra();
  };

  f.onsubmit = () => {
    if (elegido) {
      const lejos = distanciaKm(elegido, l) > 0.3;
      if (elegido.sede) cambiarSede(l, elegido);
      else {
        Object.assign(l, {
          direccion: elegido.direccion ?? '', lat: elegido.lat, lon: elegido.lon, horario: undefined,
          sedes: parecido(elegido.nombre, l.nombre) >= 0.5 ? otrasSedes(opciones, elegido) : [],
        });
      }
      // En otro sitio, la foto de antes ya no vale: se busca de nuevo.
      if (lejos) Object.assign(l, { foto: undefined, autoria: '' });
    }
    l.nombre = nombre.value.trim() || l.nombre;
    l.tipo = tipo.value;
    l.turno = ['comida', 'cafe'].includes(l.tipo) ? turno.value : '';
    // Si no se toca, el tiempo sigue al de la categoría.
    if (Number(estancia.value) !== tiempo) l.estancia = Number(estancia.value);
    // Vacío y no sin definir: así no se vuelve a buscar el de OpenStreetMap.
    l.horario = horario.value.trim();
    l.pases = pasesDe(pases.value) ? pases.value.trim() : '';
    Object.assign(l, videosDe({ videos: leerVideos() }));
    l.nota = campoNota.value.trim();
    const nuevoDia = Number(dia.value);
    if (nuevoDia !== l.dia) {
      l.dia = nuevoDia;
      v.lugares = [...v.lugares.filter((x) => x !== l), l];
    }
    guardar();
  };
  $('dlg-lugar').showModal();
}

/** Mueve una parada con el dedo o el ratón a otra posición o a otro día. */
function arrastrar(e, v, l, li) {
  if (e.button) return;
  e.preventDefault();
  const hueco = el('li', { className: 'hueco', ariaHidden: 'true' });
  const fantasma = li.cloneNode(true);
  const caja = li.getBoundingClientRect();
  const dy = e.clientY - caja.top;
  Object.assign(fantasma.style, { position: 'fixed', left: `${caja.left}px`, width: `${caja.width}px`, top: `${caja.top}px` });
  fantasma.classList.add('fantasma');
  li.after(hueco);
  li.classList.add('arrastrando');
  // La barra de abajo deja pasar el dedo para poder soltar debajo de ella.
  document.body.classList.add('moviendo');
  // Arriba, un botón por día para soltarla en cualquiera aunque no se vea (oculto, o viendo solo un día).
  const destinos = el('div', { className: 'destinos', ariaHidden: 'true' },
    ...Array.from({ length: v.dias + 1 }, (_, d) => {
      const chip = el('span', { textContent: d ? `Día ${d}` : 'Sin día' });
      chip.style.setProperty('--c', color(d));
      chip.dataset.dia = d;
      return chip;
    }));
  document.body.append(fantasma, destinos);
  let y = e.clientY;
  let encima = null;
  // Cerca de los bordes la página se desplaza sola para llegar a otros días.
  let marco = requestAnimationFrame(function desplazar() {
    const borde = 80;
    if (encima) { /* sobre un día de arriba: quieto */ } else if (y < borde + destinos.offsetHeight) scrollBy(0, -12);
    else if (y > innerHeight - borde) scrollBy(0, 12);
    marco = requestAnimationFrame(desplazar);
  });
  const mover = (ev) => {
    y = ev.clientY;
    fantasma.style.top = `${y - dy}px`;
    encima = [...destinos.children].find((c) => {
      const r = c.getBoundingClientRect();
      return ev.clientX >= r.left && ev.clientX <= r.right && y >= r.top && y <= r.bottom;
    }) ?? null;
    [...destinos.children].forEach((c) => c.classList.toggle('encima', c === encima));
    if (encima) return;
    const debajo = document.elementFromPoint(ev.clientX, y);
    const lista = debajo?.closest('.dia')?.querySelector('.paradas');
    if (!lista) return;
    const otra = debajo.closest('.parada:not(.extremo):not(.arrastrando)');
    if (otra) {
      const { top, height } = otra.getBoundingClientRect();
      otra[y < top + height / 2 ? 'before' : 'after'](hueco);
    } else if (!lista.contains(hueco)) {
      const fin = lista.querySelector('.extremo:last-child:not(:first-child)');
      if (fin) fin.before(hueco);
      else lista.append(hueco);
    }
  };
  const soltar = () => {
    cancelAnimationFrame(marco);
    removeEventListener('pointermove', mover);
    removeEventListener('pointerup', soltar);
    removeEventListener('pointercancel', soltar);
    fantasma.remove();
    destinos.remove();
    document.body.classList.remove('moviendo');
    if (encima) {
      hueco.remove();
      li.classList.remove('arrastrando');
      const dia = Number(encima.dataset.dia);
      if (dia === l.dia) return;
      l.dia = dia;
      v.lugares = [...v.lugares.filter((x) => x !== l), l];
      guardar();
      avisar(`${l.nombre}: ${dia ? `al día ${dia}` : 'sin día'}.`);
      return;
    }
    const dia = Number(hueco.closest('.dia').dataset.dia);
    let siguiente = hueco.nextElementSibling;
    while (siguiente && (!siguiente.dataset.id || siguiente === li)) siguiente = siguiente.nextElementSibling;
    const antes = siguiente && v.lugares.find((x) => x.id === siguiente.dataset.id);
    hueco.remove();
    li.classList.remove('arrastrando');
    const resto = v.lugares.filter((x) => x !== l);
    const sitio = antes ? resto.indexOf(antes) : resto.findLastIndex((x) => x.dia === dia) + 1 || resto.length;
    resto.splice(sitio, 0, l);
    const cambia = l.dia !== dia || resto.some((x, i) => x !== v.lugares[i]);
    l.dia = dia;
    v.lugares = resto;
    if (cambia) guardar();
  };
  addEventListener('pointermove', mover);
  addEventListener('pointerup', soltar);
  addEventListener('pointercancel', soltar);
}

/**
 * Lo que encuadra el mapa: la ruta de cada día que se ve, con el hotel en el que empieza y acaba (así, el día en que
 * se cambia de hotel salen los dos y los demás días solo el suyo), y los lugares sin día si se ven.
 * Si no se ve ninguna ruta, todo el viaje con sus hoteles.
 */
function puntosEncuadre(v) {
  const visibles = Array.from({ length: v.dias + 1 }, (_, d) => d).filter((d) => !v.ocultos.includes(d));
  const puntos = visibles.flatMap((d) => {
    const lugares = v.lugares.filter((l) => l.dia === d);
    if (!lugares.length) return [];
    return d ? puntosDelDia(v, d, lugares) : lugares;
  });
  return puntos.length ? puntos : [...v.lugares, ...v.hoteles];
}

// ===== Dónde estás, en el mapa del viaje
// Con el permiso de ubicación dado, un punto azul sigue tu posición sin mover el encuadre; el botón de la ubicación
// lo pide la primera vez y centra el mapa en ti. Instalada en el iPhone, iOS olvida el permiso al cerrar la app y su
// consulta de permisos dice siempre «preguntar»: por eso se recuerda aquí que ya se dio, y se sigue la posición desde
// que se abre, una sola vez por sesión (al volver a la app no se pide de nuevo; en segundo plano iOS ya la congela).
const CLAVE_UBICACION = 'rumbo-ubicacion';
let posicion = null;
let seguimiento = null;
let quiereSeguir = false;
let marcadorYo = null;
let centrarAlLlegar = false;

function pintarPosicion() {
  if (!mapa || !posicion) return;
  if (!marcadorYo || marcadorYo.mapa !== mapa) {
    marcadorYo?.remove();
    marcadorYo = new maplibregl.Marker({ element: el('div', { className: 'yo', title: 'Estás aquí' }) }).setLngLat([posicion.lon, posicion.lat]).addTo(mapa);
    marcadorYo.mapa = mapa;
  } else marcadorYo.setLngLat([posicion.lon, posicion.lat]);
  if (centrarAlLlegar) {
    centrarAlLlegar = false;
    mapa.easeTo({ center: [posicion.lon, posicion.lat], zoom: Math.max(mapa.getZoom(), 15) });
  }
}

function seguirPosicion() {
  quiereSeguir = true;
  if (seguimiento !== null || !navigator.geolocation) return;
  seguimiento = navigator.geolocation.watchPosition((p) => {
    posicion = { lat: p.coords.latitude, lon: p.coords.longitude };
    try { localStorage.setItem(CLAVE_UBICACION, '1'); } catch { /* sin almacenamiento: se pedirá con el botón */ }
    pintarPosicion();
  }, (error) => {
    navigator.geolocation.clearWatch(seguimiento);
    seguimiento = null;
    if (centrarAlLlegar) {
      centrarAlLlegar = false;
      avisar(error.code === error.PERMISSION_DENIED
        ? 'Rumbo no tiene permiso para ver tu ubicación. Actívalo en los ajustes del móvil.'
        : 'No se pudo saber dónde estás. Prueba otra vez en un momento.');
    }
    if (error.code === error.PERMISSION_DENIED) {
      quiereSeguir = false;
      try { localStorage.removeItem(CLAVE_UBICACION); } catch { /* da igual */ }
    }
  }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
}

// Si ya se dio permiso alguna vez, el punto sale solo; si no, hasta tocar el botón no se pregunta nada.
// Al volver a la app solo se reintenta si el seguimiento se cortó (sin cobertura, por ejemplo).
addEventListener('visibilitychange', () => {
  if (!document.hidden && quiereSeguir && seguimiento === null) seguirPosicion();
});
let ubicacionDada = false;
try { ubicacionDada = localStorage.getItem(CLAVE_UBICACION) === '1'; } catch { /* sin almacenamiento */ }
if (ubicacionDada) seguirPosicion();
else navigator.permissions?.query({ name: 'geolocation' }).then((p) => { if (p.state === 'granted') seguirPosicion(); }).catch(() => {});

async function pintarMapa(div, v) {
  let limites;
  try {
    const estilo = await estiloMapa(oscuro());
    if (!div.isConnected) return;
    const puntos = puntosEncuadre(v).map((l) => [l.lon, l.lat]);
    limites = puntos.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(puntos[0], puntos[0]));
    mapa = new maplibregl.Map({
      container: div, style: estilo, bounds: limites, fitBoundsOptions: { padding: 40, maxZoom: 15 },
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false,
    });
  } catch {
    div.replaceWith(el('p', { className: 'tenue', textContent: 'No se pudo cargar el mapa. Necesita conexión.' }));
    return;
  }
  const este = mapa;
  este.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
  // Tras moverse por el mapa, vuelve a encuadrar todas las rutas que se ven.
  const centrar = el('button', {
    type: 'button', className: 'centrar-mapa', ariaLabel: 'Centrar en las rutas', title: 'Centrar en las rutas',
    innerHTML: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
    onclick: () => este.fitBounds(limites, { padding: 40, maxZoom: 15 }),
  });
  const dondeEstoy = el('button', {
    type: 'button', className: 'donde-estoy', ariaLabel: 'Dónde estoy', title: 'Dónde estoy',
    innerHTML: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M21 3 3 10.5l7.5 3L13.5 21Z"/></svg>',
    onclick: () => {
      centrarAlLlegar = true;
      if (posicion) pintarPosicion();
      seguirPosicion();
    },
  });
  este.addControl({ onAdd: () => el('div', { className: 'maplibregl-ctrl maplibregl-ctrl-group' }, centrar, dondeEstoy), onRemove: () => {} }, 'top-left');
  pintarPosicion();
  const porDia = Array.from({ length: v.dias + 1 }, (_, dia) => (v.ocultos.includes(dia) ? [] : v.lugares.filter((l) => l.dia === dia)));
  porDia.forEach((lugares, dia) => lugares.forEach((l, i) => {
    if (filtro && l.tipo !== filtro) return;
    const pin = el('div', { className: 'pin', color: color(dia), textContent: i + 1, title: l.nombre });
    new maplibregl.Marker({ element: pin }).setLngLat([l.lon, l.lat])
      .setPopup(new maplibregl.Popup({ offset: 16, closeButton: false }).setDOMContent(el('strong', { textContent: l.nombre })))
      .addTo(este);
  }));
  // Aeropuerto ↔ hotel: aparte de las rutas de los días, en gris y a trazos, con el avión en cada aeropuerto.
  const idas = traslados(v);
  const aeropuertos = new Map(idas.map((t) => (t.id === 'llegada' ? t.desde : t.hasta)).map((a) => [`${a.lat},${a.lon}`, a]));
  for (const a of aeropuertos.values()) {
    new maplibregl.Marker({ element: el('div', { className: 'pin aeropuerto', textContent: '✈︎', title: a.nombre }) }).setLngLat([a.lon, a.lat])
      .setPopup(new maplibregl.Popup({ offset: 16, closeButton: false }).setDOMContent(el('strong', { textContent: a.nombre }))).addTo(este);
  }
  este.on('load', () => idas.forEach((t) => {
    const id = `traslado-${t.id}`;
    este.addSource(id, { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: lineaTraslado(t) } } });
    este.addLayer({ id, type: 'line', source: id, layout: { 'line-join': 'round' }, paint: { 'line-color': color(0), 'line-width': 4, 'line-dasharray': [2, 1.5] } });
  }));
  for (const h of v.hoteles) {
    new maplibregl.Marker({ element: el('div', { className: 'pin hotel', textContent: 'H', title: h.nombre }) }).setLngLat([h.lon, h.lat])
      .setPopup(new maplibregl.Popup({ offset: 16, closeButton: false }).setDOMContent(el('strong', { textContent: h.nombre }))).addTo(este);
  }
  // En un mapa pequeño la atribución abierta tapa la ruta; queda plegada en su botón.
  const atribucion = div.querySelector('.maplibregl-ctrl-attrib');
  este.once('load', () => {
    atribucion?.classList.remove('maplibregl-compact-show');
    atribucion?.removeAttribute('open');
  });
  este.on('load', () => porDia.forEach((lugares, dia) => {
    const puntos = dia ? puntosDelDia(v, dia, lugares) : [];
    if (!lugares.length || puntos.length < 2) return;
    // En coche, línea continua; andando, a trazos cortos; en transporte público, a trazos largos.
    const tramos = rutaDe(v, puntos)?.tramos ?? tramosRuta(puntos, v.movilidad).map((t) => ({ ...t, linea: t.puntos.map((l) => [l.lon, l.lat]) }));
    tramos.forEach((t, i) => {
      const id = `dia-${dia}-${i}`;
      este.addSource(id, { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: t.linea } } });
      este.addLayer({
        id, type: 'line', source: id, layout: { 'line-cap': t.modo === 'pie' ? 'butt' : 'round', 'line-join': 'round' },
        paint: {
          'line-color': color(dia), 'line-width': 5,
          ...(t.modo === 'pie' && { 'line-dasharray': [1.2, 1] }), ...(t.modo === 'publico' && { 'line-dasharray': [3, 1.2] }),
        },
      });
    });
  }));
}

const COCINAS = {
  pizza: 'pizza', italian: 'italiana', spanish: 'española', tapas: 'tapas', burger: 'hamburguesas', sushi: 'sushi', japanese: 'japonesa',
  chinese: 'china', mexican: 'mexicana', indian: 'india', kebab: 'kebab', seafood: 'marisco', vegetarian: 'vegetariana', vegan: 'vegana',
  coffee_shop: 'cafetería', ice_cream: 'helados', regional: 'regional', french: 'francesa', greek: 'griega', thai: 'tailandesa', portuguese: 'portuguesa',
};
const TIPOS_COMER = ['comida', 'cafe', 'copas', 'cerveceria', 'helado'];
let consultaComer = 0;

/** Mete un sitio en el día, entre las paradas donde menos se desvía la ruta. */
function meterEnDia(v, dia, nuevo) {
  const paradas = v.lugares.filter((l) => l.dia === dia);
  const { inicio } = extremosDelDia(v, dia);
  const k = Math.min(paradas.length, Math.max(0, mejorHueco(puntosDelDia(v, dia, paradas), nuevo) - (inicio ? 1 : 0)));
  const sitio = paradas[k] ? v.lugares.indexOf(paradas[k]) : paradas.length ? v.lugares.indexOf(paradas.at(-1)) + 1 : v.lugares.length;
  v.lugares.splice(sitio, 0, { id: crypto.randomUUID(), enlace: '', nota: '', ...nuevo, dia });
}

/** Restaurantes, cafés, bares y heladerías cerca de las paradas de un día, para añadirlos a su ruta. */
async function abrirComer(v, dia, inicial = null) {
  const esta = ++consultaComer;
  const paradas = v.lugares.filter((l) => l.dia === dia);
  const semana = diaSemana(v, dia);
  const lista = $('comer-lista');
  const estado = $('estado-comer');
  const aceptar = $('anadir-comer');
  let tipo = 'comida';
  let sitios = [];
  let cuantos = 40;
  const marcados = new Set();
  $('comer-titulo').textContent = `Comer cerca · Día ${dia}`;
  aceptar.disabled = true;
  lista.replaceChildren();
  $('comer-tipos').replaceChildren();
  estado.textContent = 'Buscando sitios cerca de las paradas…';
  if (!$('dlg-comer').open) $('dlg-comer').showModal();

  const horas = (s) => (s.horario && semana !== null ? horarioDelDia(s.horario, semana) : null);
  const pintarLista = () => {
    $('comer-tipos').replaceChildren(...TIPOS_COMER.map((t) => {
      const n = sitios.filter((s) => s.tipo === t).length;
      return el('button', {
        type: 'button', className: 'chip', ariaPressed: String(tipo === t), disabled: !n,
        textContent: `${categoria(t).icono} ${categoria(t).nombre} (${n})`, onclick: () => { tipo = t; cuantos = 40; pintarLista(); },
      });
    }));
    // Primero lo que abre ese día y está más cerca; lo que cierra, al final.
    const busca = $('buscar-comer').value.trim();
    const todos = sitios.filter((s) => s.tipo === tipo && coincide(busca, `${s.nombre} ${s.cocinaTexto}`))
      .sort((a, b) => (horas(a)?.length === 0) - (horas(b)?.length === 0) || a.km - b.km);
    const visibles = todos.slice(0, cuantos);
    estado.textContent = visibles.length ? '' : busca ? 'Ningún sitio se parece a eso.' : 'No hay sitios de este tipo cerca.';
    lista.replaceChildren(...visibles.map((s, i) => {
      const h = horas(s);
      const detalle = [
        s.cocinaTexto,
        `a ${kmTexto(s.km)} de ${s.cerca}`,
        h === null ? '' : h.length ? `abre ${h.map((x) => x.replace('-', '–')).join(' y ')}` : 'cerrado ese día',
      ].filter(Boolean).join(' · ');
      const id = `comer-${i}`;
      return el('div', { className: 'hallazgo' },
        el('input', {
          type: 'checkbox', id, checked: marcados.has(s),
          onchange: (e) => { if (e.target.checked) marcados.add(s); else marcados.delete(s); aceptar.disabled = !marcados.size; },
        }),
        el('div', {},
          el('label', { htmlFor: id }, el('strong', { textContent: s.nombre }), el('small', { className: h?.length === 0 ? 'cerrado' : '', textContent: ` ${detalle}` })),
          // OpenStreetMap no tiene valoraciones: Google Maps enseña las estrellas, las fotos y la carta.
          enlace('⭐ Opiniones y fotos ↗', enlaceLugar('google', s, v.destino), 'opiniones')));
    }), todos.length > cuantos ? boton(`Ver más (quedan ${todos.length - cuantos})`, () => { cuantos += 40; pintarLista(); }) : '');
  };
  $('buscar-comer').value = '';
  $('buscar-comer').oninput = () => { cuantos = 40; pintarLista(); };

  const lento = setTimeout(() => {
    if (esta === consultaComer && !sitios.length) estado.textContent = 'Los servidores de mapas van lentos. Sigo buscando…';
  }, 10000);
  try {
    const encontrados = await buscarComida(puntosDelDia(v, dia, paradas));
    clearTimeout(lento);
    if (esta !== consultaComer) return;
    sitios = encontrados
      .filter((s) => !v.lugares.some((l) => distanciaKm(l, s) < 0.05 && parecido(l.nombre, s.nombre) >= 0.5))
      .map((s) => {
        // La distancia, a la parada más cercana o al hotel si está más a mano.
        const cerca = puntosDelDia(v, dia, paradas).reduce((a, b) => (distanciaKm(b, s) < distanciaKm(a, s) ? b : a));
        const cocinaTexto = s.cocina.split(';').map((c) => COCINAS[c.trim()] ?? c.trim().replace(/_/g, ' ')).filter(Boolean).join(', ');
        return { ...s, km: distanciaKm(cerca, s), cerca: cerca.nombre, cocinaTexto };
      });
  } catch {
    clearTimeout(lento);
    if (esta !== consultaComer) return;
    estado.textContent = 'No se pudo buscar: los servidores de mapas van lentos o no hay conexión.';
    lista.replaceChildren(boton('Reintentar', () => abrirComer(v, dia, inicial), 'suave'));
    return;
  }
  tipo = [inicial, ...TIPOS_COMER].find((t) => t && sitios.some((s) => s.tipo === t)) ?? 'comida';
  pintarLista();
  $('form-comer').onsubmit = () => {
    for (const { km, cerca, cocina, cocinaTexto, ...s } of marcados) meterEnDia(v, dia, s);
    guardar();
  };
}

async function organizarViaje(v) {
  const sueltos = v.lugares.filter((l) => !l.dia);
  const marcados = sueltos.filter((l) => l.organizar).length;
  if (!v.lugares.some((l) => l.dia) && !marcados) {
    avisar('Marca en «Sin día» los lugares que quieras repartir entre los días.');
    return;
  }
  const quedan = sueltos.length - marcados;
  const como = await preguntar('¿Cómo lo organizo?', [
    {
      texto: '🗺️ Todo el viaje',
      detalle: `La ruta más corta: reparte los lugares entre los días y puede cambiarlos de día${quedan ? `. ${plural(quedan, 'alternativa sin marcar se queda', 'alternativas sin marcar se quedan')} en «Sin día»` : ''}`,
      valor: 'todo',
    },
    v.lugares.some((l) => l.dia) ? { texto: '📅 Cada día por separado', detalle: 'Solo ordena las paradas de cada día; ninguna cambia de día', valor: 'dias' } : null,
    v.dias > 1 ? { texto: '✅ Solo los días que elija', detalle: 'Reparte y ordena los días que marques; los demás no se tocan', valor: 'elegir' } : null,
    // Para añadir algo sin deshacer un orden puesto a mano.
    marcados && v.lugares.some((l) => l.dia) ? {
      texto: `📍 Solo añadir ${marcados === 1 ? 'el marcado' : `los ${marcados} marcados`}`,
      detalle: 'Los mete en el día y el sitio donde menos te desvías, sin tocar el orden de lo demás', valor: 'marcados',
    } : null,
  ]);
  if (!como) return;
  if (como === 'elegir') {
    const dias = await elegirDias(v);
    if (dias?.length) reorganizar(v, organizar(v, { ...conPuesta(v), dias }), `${dias.length === 1 ? 'Día' : 'Días'} ${dias.join(', ')} reorganizado${dias.length === 1 ? '' : 's'}.`);
    return;
  }
  if (como === 'marcados') {
    const nuevos = meterMarcados(v);
    // Los que ceden su sitio a uno marcado para el mismo turno (comida, cena, desayuno).
    const apartados = nuevos.filter((l) => !l.dia && v.lugares.find((x) => x.id === l.id)?.dia).map((l) => `«${l.nombre}»`);
    reorganizar(v, nuevos, `${plural(marcados, 'lugar añadido', 'lugares añadidos')} a la ruta.${apartados.length ? ` ${apartados.join(', ')} ${apartados.length === 1 ? 'pasa' : 'pasan'} a «Sin día».` : ''}`);
    return;
  }
  reorganizar(v, como === 'todo' ? organizar(v, conPuesta(v)) : ordenarDias(v, conPuesta(v)), como === 'todo' ? 'Viaje reorganizado.' : 'Paradas ordenadas en cada día.');
}

// Mientras no haya días asignados, la ruta se calcula sola; después se respeta lo que haya.
function anadir(v, nuevos) {
  const sinOrganizar = v.lugares.every((l) => !l.dia);
  v.lugares.push(...nuevos.map((l) => ({
    nota: '', ...l, ...videosDe(l), tipo: l.tipo || adivinarCategoria(`${l.nombre} ${l.direccion ?? ''}`), id: crypto.randomUUID(), dia: 0,
  })));
  if (sinOrganizar) v.lugares = organizar(v, { ...conPuesta(v), todos: true });
  guardar();
}

function miniatura(l, destino) {
  const img = el('img', { src: fotoDe(l.foto, 250), alt: `Ver ${l.nombre} en el mapa`, loading: 'lazy', decoding: 'async', width: 88, height: 88 });
  const ver = enlace('', enlaceLugar(appMapas(), l, destino), 'foto');
  ver.append(img);
  img.onerror = () => ver.remove();
  return ver;
}

function creditos(v) {
  const conAutor = v.lugares.filter((l) => l.foto && l.autoria);
  if (!conAutor.length) return null;
  return el('details', { className: 'creditos' }, el('summary', { textContent: 'Autoría de las fotos (Wikimedia Commons)' }),
    ...conAutor.map((l) => enlace(l.nombre, l.autoria, '')));
}

// Los lugares que el asistente de IA no pudo situar se buscan aquí, con el mismo buscador que al añadirlos a mano.
let situando = false;
async function situarPendientes(v) {
  if (situando || !v.porSituar.length) return;
  situando = true;
  try {
    const zona = await zonaDe(v);
    if (!zona) return;
    const sinDias = v.lugares.every((l) => !l.dia);
    const situados = [];
    const perdidos = [];
    for (const p of v.porSituar) {
      const { opciones } = await buscarLugar(p.nombre, v.destino, zona).catch(() => ({ opciones: [] }));
      if (!opciones.length) {
        perdidos.push(p.nombre);
        continue;
      }
      const [sitio] = opciones;
      situados.push({
        id: crypto.randomUUID(), enlace: '', nombre: p.nombre, direccion: sitio.direccion, lat: sitio.lat, lon: sitio.lon,
        dia: p.dia, nota: p.nota, estancia: p.estancia, tipo: p.tipo || adivinarCategoria(`${p.nombre} ${sitio.direccion}`),
      });
    }
    const vigente = viajes.find((x) => x.id === v.id);
    if (!vigente) return;
    vigente.lugares.push(...situados);
    vigente.porSituar = [];
    // Si no traían días, se reparten como al pulsar Organizar.
    if (sinDias && vigente.lugares.length && vigente.lugares.every((l) => !l.dia)) vigente.lugares = organizar(vigente, { ...conPuesta(vigente), todos: true });
    avisar([
      situados.length ? `Situados en el mapa ${plural(situados.length, 'lugar nuevo', 'lugares nuevos')}.` : '',
      perdidos.length ? `No encontré: ${perdidos.join(', ')}.` : '',
    ].filter(Boolean).join(' '));
    guardar();
  } finally {
    situando = false;
  }
}

// Lugares sin foto que ya se han vuelto a buscar en este móvil con la búsqueda de la v34 (por el mapa y, si no, por nombre en Wikidata en todos los idiomas,
// tolerando terminaciones). Antes una sola respuesta de «demasiadas peticiones» de Wikidata dejaba sin buscar todo.
const CLAVE_FOTOS_MIRADAS = 'rumbo-fotos-4';
const fotosMiradas = () => {
  try { return new Set(JSON.parse(localStorage.getItem(CLAVE_FOTOS_MIRADAS)) ?? []); } catch { return new Set(); }
};

let completando = false;
async function completarFotos(v) {
  if (completando) return;
  completando = true;
  let alguna = false;
  // Organizar sustituye los objetos mientras se busca: se guarda en el vigente.
  const poner = (id, hallada) => {
    const vigente = v.lugares.find((x) => x.id === id);
    if (vigente && vigente.foto !== hallada.foto) {
      Object.assign(vigente, hallada);
      alguna = true;
    }
  };
  const miradas = fotosMiradas();
  const mirar = (id) => miradas.add(id);
  try {
    const pendientes = v.lugares.filter((x) => x.foto === undefined || (x.foto === '' && !miradas.has(x.id)));
    if (pendientes.length) {
      // De golpe, por el mapa: la ficha de Wikidata que enlaza cada sitio (su foto primero) o la foto de Commons que enlaza él.
      const porMapa = await fotosOsm(pendientes).catch(() => null);
      for (const [id, hallada] of porMapa ?? []) {
        poner(id, hallada);
        mirar(id);
      }
      // Se enseñan ya, sin esperar a la búsqueda por nombre, que va despacio.
      if (alguna) {
        guardar();
        alguna = false;
      }
      // Los demás, por nombre en Wikidata, uno a uno. Si Wikidata corta por pedirle demasiado, se sigue otro día.
      for (const l of pendientes.filter((x) => !porMapa?.has(x.id))) {
        const hallada = await buscarFoto(l);
        poner(l.id, hallada);
        if (hallada.foto || porMapa) mirar(l.id);
        if (hallada.foto) {
          guardar();
          alguna = false;
        }
      }
    }
  } catch { /* sin conexión o Wikidata ocupado: lo que falta se busca al volver a abrir el viaje */ }
  try { localStorage.setItem(CLAVE_FOTOS_MIRADAS, JSON.stringify([...miradas].slice(-2000))); } catch { /* sin espacio: se mirará otra vez */ }
  completando = false;
  if (alguna) guardar();
}

/** Zona del viaje. Los creados antes del buscador de ciudades la resuelven aquí por su nombre. */
async function zonaDe(v) {
  if (v.zona) return v.zona;
  const [ciudadGuardada, ...pais] = v.destino.split(',');
  const opciones = await buscarCiudades(ciudadGuardada.trim());
  const elegida = opciones.find((o) => pais.length && o.destino.endsWith(pais.at(-1).trim())) ?? opciones[0];
  if (!elegida) return null;
  Object.assign(v, { zona: elegida.zona, destino: elegida.destino });
  guardar();
  return v.zona;
}

// ===== Papelera: los viajes borrados se pueden recuperar durante una semana.
const CLAVE_PAPELERA = 'rumbo-papelera';
const DIAS_PAPELERA = 7;
let papelera = (() => {
  try {
    const lista = (JSON.parse(localStorage.getItem(CLAVE_PAPELERA)) ?? []).filter((x) => x?.viaje && Number.isFinite(x.borrado));
    const validos = validarViajes({ viajes: lista.map((x) => x.viaje) });
    return validos.map((viaje, i) => ({ viaje, borrado: lista[i].borrado }));
  } catch {
    return [];
  }
})();
function guardarPapelera() {
  try {
    localStorage.setItem(CLAVE_PAPELERA, JSON.stringify(papelera));
  } catch { /* sin espacio: la papelera es lo menos importante */ }
}

function borrarViaje(v) {
  viajes = viajes.filter((x) => x !== v);
  papelera.unshift({ viaje: v, borrado: Date.now() });
  guardarPapelera();
  if (abierto === v.id) volver();
  guardar();
  avisar(`«${v.nombre}» está en la papelera ${DIAS_PAPELERA} días.`, { texto: 'Deshacer', hacer: () => recuperar(v.id) });
}

function recuperar(id) {
  const item = papelera.find((x) => x.viaje.id === id);
  if (!item) return;
  papelera = papelera.filter((x) => x !== item);
  guardarPapelera();
  const v = item.viaje;
  viajes.unshift(v);
  guardar();
  if (v.nube) {
    escuchar(v);
    apuntarme(v);
    if (v.nube.pendiente) subir(v.id);
    else bajar(v.id);
  }
  avisar(`«${v.nombre}» recuperado.`);
}

/** Lo borra del todo; si es compartido, este móvil lo deja y, si era el último que lo tenía, se borra de la nube. */
async function borrarDelTodo(item) {
  if (item.viaje.nube) await nube.dejar(item.viaje.nube.id);
  papelera = papelera.filter((x) => x !== item);
  guardarPapelera();
}

/** Vacía lo que lleva más de una semana en la papelera. Sin conexión, los compartidos esperan a la próxima vez. */
async function limpiarPapelera() {
  const caducados = papelera.filter((x) => Date.now() - x.borrado > DIAS_PAPELERA * 864e5);
  for (const item of caducados) await borrarDelTodo(item).catch(() => {});
  if (caducados.length && !abierto) pintar();
}

function abrirPapelera() {
  const quedan = (x) => {
    const dias = Math.ceil((x.borrado + DIAS_PAPELERA * 864e5 - Date.now()) / 864e5);
    return dias <= 1 ? 'se borra del todo mañana' : `se borra del todo en ${dias} días`;
  };
  const pintarLista = () => {
    if (!papelera.length) {
      $('dlg-papelera').close();
      pintar();
      return;
    }
    $('papelera-lista').replaceChildren(...papelera.map((x) => el('div', { className: 'en-papelera' },
      el('div', {}, el('strong', { textContent: x.viaje.nombre }),
        el('small', { textContent: `${x.viaje.destino} · ${quedan(x)}${x.viaje.nube ? ' · ☁️ compartido' : ''}` })),
      el('div', { className: 'fila' },
        boton('Recuperar', () => {
          recuperar(x.viaje.id);
          pintarLista();
        }),
        boton('Borrar ya', async () => {
          const aviso = x.viaje.nube ? ' Si nadie más lo tiene, también se borra de la nube.' : '';
          if (!confirm(`¿Borrar «${x.viaje.nombre}» para siempre? No se puede deshacer.${aviso}`)) return;
          try {
            await borrarDelTodo(x);
          } catch {
            avisar('No se pudo borrar de la nube: hace falta conexión.');
          }
          pintarLista();
        }, 'texto peligro')))));
  };
  pintarLista();
  $('dlg-papelera').showModal();
}

let ciudad = null;
let pulsacion;
let consultaCiudad = 0;

function elegirCiudad(opcion) {
  const campo = $('form-viaje').elements.destino;
  ciudad = opcion;
  consultaCiudad++;
  campo.value = opcion.destino;
  campo.setCustomValidity('');
  $('ciudades').replaceChildren();
}

async function sugerirCiudades() {
  const texto = $('form-viaje').elements.destino.value.trim();
  const esta = ++consultaCiudad;
  if (texto.length < 2) {
    $('ciudades').replaceChildren();
    return;
  }
  let contenido;
  try {
    const opciones = await buscarCiudades(texto);
    contenido = opciones.length
      ? opciones.map((o) => el('button', { type: 'button', className: 'ciudad', onclick: () => elegirCiudad(o) },
        el('span', { textContent: o.destino }), o.region ? el('small', { textContent: o.region }) : null))
      : [el('p', { className: 'tenue', textContent: 'No encuentro esa ciudad.' })];
  } catch {
    contenido = [el('p', { className: 'tenue', textContent: 'No se pudo buscar. Revisa la conexión.' })];
  }
  if (esta === consultaCiudad) $('ciudades').replaceChildren(...contenido);
}

$('form-viaje').elements.destino.oninput = (e) => {
  ciudad = null;
  e.target.setCustomValidity('Elige una ciudad de la lista.');
  clearTimeout(pulsacion);
  pulsacion = setTimeout(sugerirCiudades, 300);
};

function editarViaje(v) {
  const f = $('form-viaje');
  f.reset();
  ciudad = null;
  consultaCiudad++;
  clearTimeout(pulsacion);
  $('ciudades').replaceChildren();
  f.elements.destino.setCustomValidity('');
  $('viaje-titulo').textContent = v ? 'Editar viaje' : 'Nuevo viaje';
  if (v) for (const campo of ['nombre', 'destino', 'dias']) f.elements[campo].value = v[campo];
  f.elements.movilidad.value = v?.movilidad ?? 'coche';
  f.onsubmit = () => {
    const datos = {
      nombre: f.elements.nombre.value.trim() || ciudad?.nombre || v?.nombre || 'Viaje',
      dias: diasValidos(f.elements.dias.value),
      ...(ciudad && { destino: ciudad.destino, zona: ciudad.zona, pais: ciudad.pais }),
      // Solo se guarda si se cambia, para no tocar los viajes de quien no lo usa.
      ...((v?.movilidad || f.elements.movilidad.value === 'publico') && { movilidad: f.elements.movilidad.value }),
    };
    if (v) {
      Object.assign(v, datos);
      v.lugares.forEach((l) => { if (l.dia > v.dias) l.dia = 0; });
      v.hoteles.forEach((h) => { h.desde = Math.min(h.desde, v.dias); });
      v.ocultos = v.ocultos.filter((d) => d <= v.dias);
      guardar();
      return;
    }
    const [nuevo] = validarViajes({ viajes: [{ ...datos, lugares: [] }] });
    viajes.unshift(nuevo);
    guardar();
    ir(nuevo.id);
    abrirIdeas(nuevo);
  };
  $('dlg-viaje').showModal();
}

const ideasDe = new Map();
let consultaIdeas = 0;
let consultaBusqueda = 0;
let pulsacionIdeas;
const simple = (t) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

async function abrirIdeas(v) {
  const esta = ++consultaIdeas;
  const lista = $('ideas');
  const campo = $('buscar-ideas');
  const estado = $('estado-ideas');
  const aceptar = $('anadir-ideas');
  const elegidas = new Set();
  const tarjetas = new Map();
  // En el mapa: cada idea es un punto gris; las elegidas, en color y con su número (el orden en que se eligieron).
  const puntos = new Map();
  let mapaIdeas = null;
  const pintarPuntos = () => {
    const orden = [...elegidas];
    for (const [idea, { nodo }] of puntos) {
      const n = orden.indexOf(idea) + 1;
      nodo.classList.toggle('elegida', n > 0);
      nodo.textContent = n || '';
      nodo.hidden = Boolean(tarjetas.get(idea)?.hidden) && !n;
      nodo.ariaLabel = `${idea.nombre}${n ? `, elegida (${n})` : ''}`;
    }
  };
  const contar = () => {
    aceptar.disabled = !elegidas.size;
    aceptar.textContent = elegidas.size ? `Añadir ${plural(elegidas.size, 'lugar', 'lugares')}` : 'Añadir';
    pintarPuntos();
  };
  const repetida = (i, otros) => otros.some((l) => parecido(l.nombre, i.nombre) >= 0.5 && distanciaKm(l, i) < 0.5);

  const tarjeta = (idea) => {
    const marca = el('input', { type: 'checkbox' });
    marca.onchange = () => {
      if (marca.checked) elegidas.add(idea);
      else elegidas.delete(idea);
      contar();
    };
    const ver = enlace('↗', enlaceLugar(appMapas(), idea, v.destino), 'ver');
    ver.ariaLabel = `Ver ${idea.nombre} en el mapa, con valoraciones`;
    // Un TikTok o un reel de ese sitio: va con él al añadirlo (y lo deja elegido).
    const video = boton('', () => pedirVideos(idea, () => {
      rotularVideo();
      if (idea.videos.length && !marca.checked) {
        marca.checked = true;
        marca.onchange();
      }
    }), 'texto video-idea');
    const rotularVideo = () => {
      const n = idea.videos?.length ?? 0;
      video.textContent = n ? `🎬 ${plural(n, 'vídeo', 'vídeos')}` : '🎬 + Vídeo';
      video.ariaLabel = `Vídeos de ${idea.nombre}`;
    };
    rotularVideo();
    return el('div', { className: 'idea' },
      el('label', {}, marca,
        idea.foto ? el('img', { src: fotoDe(idea.foto, 330), alt: '', loading: 'lazy', decoding: 'async' }) : el('span', { className: 'sinfoto', textContent: idea.nombre.charAt(0) }),
        el('span', { textContent: idea.nombre }), el('small', { textContent: idea.direccion })),
      video, ver);
  };
  // Lo que ya está en el viaje no se puede elegir otra vez: dice en qué día está y lleva a él.
  const tarjetaYa = (idea, l) => {
    const foto = idea.foto || l.foto;
    const ir = boton('', () => irALugar(v, l), 'tarjeta-ya');
    ir.ariaLabel = `${l.nombre}: ya en tu viaje, ${dondeEsta(v, l)}. Ver dónde está`;
    ir.append(foto ? el('img', { src: fotoDe(foto, 330), alt: '', loading: 'lazy', decoding: 'async' }) : el('span', { className: 'sinfoto', textContent: l.nombre.charAt(0) }),
      el('span', { textContent: idea.nombre }),
      el('small', { className: 'ya', textContent: `✓ Ya en tu viaje · ${dondeEsta(v, l)}` }),
      el('small', { className: 'ver-donde', textContent: 'Ver dónde está ›' }));
    return el('div', { className: 'idea ya' }, ir);
  };
  const yaMostrados = new Map();
  const poner = (idea, hallada) => {
    const enViaje = v.lugares.find((l) => mismoSitio(idea, l));
    if (enViaje ? yaMostrados.has(enViaje.id) : repetida(idea, [...tarjetas.keys()])) return;
    const nodo = enViaje ? tarjetaYa(idea, enViaje) : tarjeta(idea);
    tarjetas.set(idea, nodo);
    nodo.hallada = hallada;
    if (enViaje) {
      yaMostrados.set(enViaje.id, idea);
      lista.append(nodo);
    } else {
      // Las ideas nuevas, delante de las que ya tienes.
      lista.insertBefore(nodo, lista.querySelector('.idea.ya'));
      ponerPunto(idea, nodo);
    }
  };
  // Tocar un punto del mapa es como tocar su tarjeta: la elige o la quita, y la enseña en la lista.
  const ponerPunto = (idea, tarjetaIdea) => {
    if (!mapaIdeas || puntos.has(idea) || !tarjetaIdea.querySelector('input')) return;
    const nodo = el('button', { type: 'button', className: 'punto-idea', title: idea.nombre });
    nodo.onclick = (e) => {
      e.stopPropagation();
      const marca = tarjetaIdea.querySelector('input');
      marca.checked = !marca.checked;
      marca.onchange();
      tarjetaIdea.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    puntos.set(idea, { nodo, marcador: new maplibregl.Marker({ element: nodo }).setLngLat([idea.lon, idea.lat]).addTo(mapaIdeas) });
    pintarPuntos();
  };
  const quitarPunto = (idea) => {
    puntos.get(idea)?.marcador.remove();
    puntos.delete(idea);
  };
  // Lo elegido nunca se oculta ni se borra al cambiar la búsqueda.
  const filtrar = (texto) => {
    for (const [idea, nodo] of tarjetas) {
      const encaja = simple(idea.nombre).includes(simple(texto));
      if (nodo.hallada && !elegidas.has(idea)) {
        nodo.remove();
        tarjetas.delete(idea);
        quitarPunto(idea);
        for (const [id, i] of yaMostrados) if (i === idea) yaMostrados.delete(id);
      } else nodo.hidden = !encaja && !elegidas.has(idea);
    }
    // Lo del viaje cuyo nombre encaja, aunque no salga entre las ideas: para ver rápido si ya lo tienes.
    if (texto.length > 1) {
      for (const l of v.lugares) if (simple(l.nombre).includes(simple(texto))) poner({ ...l }, true);
    }
    pintarPuntos();
  };
  const buscar = async (texto) => {
    const turno = ++consultaBusqueda;
    estado.textContent = 'Buscando…';
    try {
      const zona = await zonaDe(v);
      const halladas = zona ? await buscarIdeas(texto, zona, v.destino) : [];
      if (turno !== consultaBusqueda || esta !== consultaIdeas) return;
      halladas.forEach((i) => poner(i, true));
      encuadrar(halladas);
      const visibles = [...tarjetas].some(([i, n]) => !n.hidden && !elegidas.has(i));
      estado.textContent = visibles ? '' : 'No encuentro ese sitio.';
    } catch {
      if (turno === consultaBusqueda && esta === consultaIdeas) estado.textContent = 'No se pudo buscar. Revisa la conexión.';
    }
  };

  campo.value = '';
  campo.oninput = () => {
    const texto = campo.value.trim();
    consultaBusqueda++;
    clearTimeout(pulsacionIdeas);
    estado.textContent = '';
    filtrar(texto);
    if (texto.length > 2) pulsacionIdeas = setTimeout(() => buscar(texto), 600);
  };
  $('ideas-titulo').textContent = `Qué ver en ${v.destino.split(',')[0]}`;
  $('form-ideas').onsubmit = () => anadir(v, [...elegidas]);
  lista.replaceChildren();
  estado.textContent = 'Buscando los lugares más conocidos…';
  if (!$('dlg-ideas').open) $('dlg-ideas').showModal();
  mapaIdeas = await crearMapaIdeas(v);
  if (esta !== consultaIdeas) return;
  for (const [i, n] of tarjetas) ponerPunto(i, n);
  // Encuadra las ideas que se ven y los hoteles, para saber qué queda cerca.
  function encuadrar(lista2) {
    const sitios = [...lista2, ...elegidas, ...v.hoteles].filter((p) => Number.isFinite(p?.lat));
    if (!mapaIdeas || !sitios.length) return;
    const limites = sitios.reduce((b, p) => b.extend([p.lon, p.lat]), new maplibregl.LngLatBounds([sitios[0].lon, sitios[0].lat], [sitios[0].lon, sitios[0].lat]));
    mapaIdeas.fitBounds(limites, { padding: 24, maxZoom: 15, duration: 0 });
  }
  contar();
  let ideas;
  try {
    const zona = await zonaDe(v);
    const clave = JSON.stringify(zona);
    ideas = zona ? ideasDe.get(clave) ?? await recomendar(zona) : [];
    if (zona) ideasDe.set(clave, ideas);
  } catch {
    if (esta === consultaIdeas) estado.replaceChildren('No se pudieron cargar las ideas. ', boton('Reintentar', () => abrirIdeas(v)));
    return;
  }
  if (esta !== consultaIdeas) return;
  ideas.forEach((i) => poner(i, false));
  encuadrar(ideas);
  filtrar(campo.value.trim());
  if (!campo.value) estado.textContent = tarjetas.size ? '' : 'No tengo más ideas para esta zona. Usa el buscador.';
}

// Intro en el buscador cierra el teclado en vez de enviar el formulario.
$('buscar-ideas').onkeydown = (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  e.target.blur();
};

$('dlg-ideas').onclose = () => {
  consultaIdeas++;
  clearTimeout(pulsacionIdeas);
  $('ideas').replaceChildren();
  mapaDeIdeas?.remove();
  mapaDeIdeas = null;
};

let mapaDeIdeas = null;
/** El mapa pequeño de «Qué ver», con los hoteles; null si no se puede cargar (sin conexión). */
async function crearMapaIdeas(v) {
  mapaDeIdeas?.remove();
  mapaDeIdeas = null;
  const div = $('mapa-ideas');
  div.replaceChildren();
  div.hidden = false;
  try {
    const centro = v.hoteles[0] ?? v.zona ?? v.lugares[0];
    mapaDeIdeas = new maplibregl.Map({
      container: div, style: await estiloMapa(oscuro()), center: centro ? [centro.lon, centro.lat] : [0, 0], zoom: centro ? 12 : 1,
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false,
    });
  } catch {
    div.hidden = true;
    return null;
  }
  for (const h of v.hoteles) {
    new maplibregl.Marker({ element: el('div', { className: 'pin hotel', textContent: 'H', title: h.nombre }) }).setLngLat([h.lon, h.lat]).addTo(mapaDeIdeas);
  }
  mapaDeIdeas.once('load', () => div.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
  return mapaDeIdeas;
}

/** Hoja para poner los vídeos de una idea antes de añadirla; `listo` se llama al guardarlos. */
function pedirVideos(idea, listo) {
  $('videos-titulo').textContent = `Vídeos de ${idea.nombre}`;
  const leer = campoVideos($('ideas-videos'), idea.videos ?? [], idea.nombre);
  $('form-videos').onsubmit = () => {
    idea.videos = leer();
    listo();
  };
  $('dlg-videos').showModal();
}

let borrador = null;
let pendientes = 0;
const campoVuelo = (tipo, campo) => $('form-logistica').elements[`${tipo}-${campo}`];

async function conEspera(tarea) {
  pendientes++;
  $('guardar-logistica').disabled = true;
  try {
    return await tarea();
  } finally {
    pendientes--;
    $('guardar-logistica').disabled = pendientes > 0;
  }
}

function describirVuelo(v, tipo, aviso = '') {
  const vuelo = borrador[tipo];
  const partes = [];
  if (vuelo.desde) partes.push(`${vuelo.aerolinea}: ${lugarAeropuerto(vuelo.desde)} → ${lugarAeropuerto(vuelo.hasta)}.`);
  if (vuelo.estimada && vuelo.llegada) partes.push('Llegada calculada por la distancia: corrígela si sabes la exacta.');
  const aeropuerto = tipo === 'ida' ? vuelo.hasta : vuelo.desde;
  if (aeropuerto && v.zona && distanciaKm(aeropuerto, v.zona) > Math.max(150, v.zona.radio)) {
    partes.push(`Ojo: ese aeropuerto está lejos de ${v.destino.split(',')[0]}. Revisa el número.`);
  }
  partes.push(aviso);
  $(`info-${tipo}`).replaceChildren(partes.filter(Boolean).join(' '),
    ...(vuelo.numero ? [' ', enlace('Ver horario', `https://www.google.com/search?${new URLSearchParams({ q: `vuelo ${vuelo.numero}` })}`, '')] : []));
}

async function calcularVuelo(v, tipo) {
  const mio = borrador;
  const vuelo = mio[tipo];
  if (!vuelo.desde || !vuelo.salida || (vuelo.llegada && !vuelo.estimada)) return;
  let aviso = '';
  try {
    const r = await conEspera(() => calcularLlegada(vuelo, $('form-logistica').elements.fecha.value));
    if (mio !== borrador) return;
    Object.assign(vuelo, { llegada: r.hora, estimada: true });
    campoVuelo(tipo, 'llegada').value = r.hora;
    if (r.masDias) aviso = r.masDias > 0 ? 'Llega al día siguiente de salir.' : 'Llega el día anterior, por el cambio de hora.';
  } catch {
    aviso = 'No pude calcular la llegada.';
  }
  if (mio === borrador) describirVuelo(v, tipo, aviso);
}

async function cambiarNumero(v, tipo) {
  const mio = borrador;
  const numero = campoVuelo(tipo, 'numero').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  campoVuelo(tipo, 'numero').value = numero;
  const vuelo = Object.assign(mio[tipo], { numero, aerolinea: '', desde: null, hasta: null });
  if (vuelo.estimada) {
    Object.assign(vuelo, { llegada: '', estimada: false });
    campoVuelo(tipo, 'llegada').value = '';
  }
  if (!numero) {
    describirVuelo(v, tipo);
    return;
  }
  if (!/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(numero)) {
    describirVuelo(v, tipo, 'Escribe el número como IB3150.');
    return;
  }
  $(`info-${tipo}`).textContent = 'Buscando el vuelo…';
  let aviso = 'No conozco ese vuelo. Puedes poner las horas a mano.';
  try {
    const datos = await conEspera(() => buscarVuelo(numero));
    if (mio !== borrador || vuelo.numero !== numero) return;
    if (datos) {
      Object.assign(vuelo, datos);
      aviso = vuelo.salida || vuelo.llegada ? '' : 'Pon la hora de salida y calculo la llegada.';
    }
  } catch {
    aviso = 'No se pudo buscar el vuelo. Puedes poner las horas a mano.';
  }
  if (mio !== borrador) return;
  describirVuelo(v, tipo, aviso);
  await calcularVuelo(v, tipo);
}

function pintarHoteles(v) {
  $('hoteles').replaceChildren(...borrador.hoteles.map((h) => {
    const quitar = boton('Quitar', () => {
      borrador.hoteles = borrador.hoteles.filter((x) => x !== h);
      pintarHoteles(v);
    }, 'texto peligro');
    const desde = el('select', { ariaLabel: `Primer día en ${h.nombre}`, onchange: (e) => { h.desde = Number(e.target.value); } },
      ...Array.from({ length: v.dias }, (_, i) => el('option', { value: i + 1, textContent: `Desde el día ${i + 1}`, selected: h.desde === i + 1 })));
    const horaHotel = (campo, texto) => el('label', {}, texto,
      el('input', { type: 'time', value: h[campo] ?? '', onchange: (e) => { h[campo] = e.target.value; } }));
    return el('div', { className: 'hotel-fila' }, el('strong', { textContent: h.nombre }), el('small', { textContent: h.direccion }),
      el('div', { className: 'dos' }, horaHotel('checkin', `Check-in en ${h.nombre} desde`), horaHotel('checkout', 'Check-out hasta')),
      el('label', {}, 'Notas del alojamiento',
        el('input', { value: h.notas ?? '', maxLength: 500, placeholder: 'Recepción 24 h, consigna de equipaje…', onchange: (e) => { h.notas = e.target.value.trim(); } })),
      el('div', { className: 'fila' }, desde, quitar));
  }));
}

async function buscarHotel(v) {
  const mio = borrador;
  const texto = $('hotel-texto').value.trim();
  const caja = $('hoteles-encontrados');
  if (texto.length < 3) return;
  caja.textContent = 'Buscando…';
  try {
    const zona = await zonaDe(v);
    const { opciones } = zona ? await buscarLugar(texto, v.destino, zona) : { opciones: [] };
    if (mio !== borrador) return;
    caja.replaceChildren(...(opciones.length ? opciones.map((o) => el('button', {
      type: 'button', className: 'ciudad', onclick: () => {
        const ultimo = Math.max(0, ...borrador.hoteles.map((h) => h.desde));
        borrador.hoteles.push({ ...o, desde: Math.min(v.dias, ultimo + 1) });
        $('hotel-texto').value = '';
        caja.replaceChildren();
        pintarHoteles(v);
      },
    }, el('span', { textContent: o.nombre }), el('small', { textContent: o.direccion }))) : ['No lo encuentro. Prueba con la calle y el número.']));
  } catch {
    if (mio === borrador) caja.textContent = 'No se pudo buscar. Revisa la conexión.';
  }
}

function abrirLogistica(v) {
  const f = $('form-logistica');
  f.reset();
  f.elements.fecha.value = v.fecha;
  borrador = structuredClone({ ida: v.ida, vuelta: v.vuelta, hoteles: v.hoteles });
  for (const tipo of ['ida', 'vuelta']) {
    borrador[tipo] ??= { numero: '', aerolinea: '', salida: '', llegada: '', estimada: false, desde: null, hasta: null };
    for (const campo of ['numero', 'salida', 'llegada']) campoVuelo(tipo, campo).value = borrador[tipo][campo];
    campoVuelo(tipo, 'numero').onchange = () => cambiarNumero(v, tipo);
    campoVuelo(tipo, 'salida').onchange = (e) => {
      borrador[tipo].salida = e.target.value;
      calcularVuelo(v, tipo);
    };
    campoVuelo(tipo, 'llegada').onchange = (e) => {
      Object.assign(borrador[tipo], { llegada: e.target.value, estimada: false });
      describirVuelo(v, tipo);
    };
    describirVuelo(v, tipo);
  }
  pintarHoteles(v);
  $('hoteles-encontrados').replaceChildren();
  $('hotel-buscar').onclick = () => buscarHotel(v);
  $('hotel-texto').onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    buscarHotel(v);
  };
  f.onsubmit = async () => {
    const antes = JSON.stringify([v.ida, v.vuelta, v.hoteles]);
    const lleno = (x) => (x.numero || x.salida || x.llegada ? x : null);
    Object.assign(v, { fecha: f.elements.fecha.value, ida: lleno(borrador.ida), vuelta: lleno(borrador.vuelta), hoteles: borrador.hoteles });
    const cambia = antes !== JSON.stringify([v.ida, v.vuelta, v.hoteles]);
    guardar();
    if (!cambia || !v.lugares.some((l) => l.dia)) return;
    // Lo normal es conservar el itinerario: la primera opción no toca nada.
    const como = await preguntar('Vuelos y hotel guardados. ¿Toco el itinerario?', [
      { texto: '✋ Dejarlo como está', detalle: 'Las horas de cada día ya tienen en cuenta los vuelos y hoteles', valor: 'nada' },
      { texto: '📅 Ordenar cada día', detalle: 'Reordena las paradas de cada día desde el hotel; ninguna cambia de día', valor: 'dias' },
      { texto: '🗺️ Reorganizar todo el viaje', detalle: 'Reparte de nuevo todos los lugares entre los días', valor: 'todo' },
    ]);
    if (como === 'dias') reorganizar(v, ordenarDias(v, conPuesta(v)), 'Paradas ordenadas en cada día.');
    if (como === 'todo') reorganizar(v, organizar(v, conPuesta(v)), 'Viaje reorganizado.');
  };
  $('dlg-logistica').showModal();
}
$('dlg-logistica').onclose = () => { borrador = null; };

let busqueda = 0;
let hallazgos = [];

function vaciarResultados(...contenido) {
  busqueda++;
  hallazgos = [];
  $('resultados').replaceChildren(...contenido);
  $('buscar').disabled = false;
  $('anadir').disabled = true;
}

function abrirLugares() {
  $('form-lugares').reset();
  vaciarResultados();
  $('dlg-lugares').showModal();
}

const actualizarAnadir = () => { $('anadir').disabled = !hallazgos.some((h) => h.marca.checked); };

async function buscar() {
  const v = viajes.find((x) => x.id === abierto);
  const nombres = extraerLugares($('form-lugares').elements.texto.value);
  vaciarResultados();
  if (!nombres.length) {
    vaciarResultados(el('p', { textContent: 'No veo ningún lugar en ese texto. Escribe un nombre por línea.' }));
    return;
  }
  const esta = busqueda;
  const estado = el('p', { className: 'tenue' });
  $('resultados').append(estado);
  $('buscar').disabled = true;
  const zona = await zonaDe(v).catch(() => null);
  if (esta !== busqueda) return;
  if (!zona) {
    vaciarResultados(el('p', { textContent: 'No encuentro la ciudad del viaje. Revisa la conexión o edita el viaje y elígela de la lista.' }));
    return;
  }
  for (const [i, nombre] of nombres.entries()) {
    estado.textContent = `Buscando ${i + 1} de ${nombres.length}…`;
    let hallado = { opciones: [], seguro: false };
    let fallo = '';
    try {
      hallado = await buscarLugar(nombre, v.destino, zona);
      if (!hallado.opciones.length) fallo = 'No encontrado';
    } catch {
      fallo = 'No se pudo buscar. Revisa la conexión.';
    }
    if (esta !== busqueda) return;
    mostrarHallazgo(v, nombre, hallado, fallo);
  }
  estado.textContent = 'Revisa las direcciones antes de añadir.';
  $('buscar').disabled = false;
}

function mostrarHallazgo(v, nombre, hallado, fallo) {
  const { seguro } = hallado;
  // De una cadena, primero la tienda más cercana al hotel; cada opción dice a cuánto queda.
  const puntos = puntosCercanos(v, { dia: 0 });
  const opciones = ordenarSedes(hallado.opciones, puntos);
  const deCadena = (o) => opciones.length > 1 && parecido(o.nombre, opciones[0].nombre) >= 0.5;
  const cadena = opciones.filter(deCadena).length > 1;
  const donde = dondeCompara(v, 0);
  const marca = el('input', { type: 'checkbox', checked: seguro, disabled: !opciones.length, onchange: actualizarAnadir, ariaLabel: `Añadir ${nombre}` });
  const elegir = el('select', { ariaLabel: `Dirección de ${nombre}` },
    ...opciones.map((o, i) => el('option', {
      value: i, textContent: [o.nombre, o.direccion, cadena && puntos.length && deCadena(o) ? `a ${kmTexto(lejania(o, puntos))} ${donde}` : ''].filter(Boolean).join(' · '),
    })));
  const proponer = (o) => o?.tipo || adivinarCategoria(`${nombre} ${o?.direccion ?? ''}`);
  const tipo = el('select', { ariaLabel: `Categoría de ${nombre}` },
    ...CATEGORIAS.map((c) => el('option', { value: c.id, textContent: `${c.icono} ${c.nombre}`, selected: c.id === proponer(opciones[0]) })));
  // Si se elige una tienda de la cadena que no es la más cercana, se avisa y se puede volver a esa de un toque.
  const aviso = el('p', { className: 'otra-sede', hidden: true });
  let tipoTocado = false;
  tipo.onchange = () => { tipoTocado = true; };
  elegir.onchange = () => {
    const o = opciones[elegir.value];
    if (!tipoTocado) tipo.value = proponer(o);
    const ahorro = cadena && deCadena(o) && puntos.length ? lejania(o, puntos) - lejania(opciones[0], puntos) : 0;
    aviso.hidden = ahorro < 0.15;
    if (!aviso.hidden) {
      aviso.replaceChildren(el('span', { textContent: `📍 Hay otro a ${kmTexto(lejania(opciones[0], puntos))} ${donde}` }),
        boton('Usar ese', () => { elegir.value = 0; elegir.onchange(); }, 'texto'));
    }
  };
  // Si ya está en el viaje, no se marca para no repetirlo, y se dice en qué día está.
  const enViaje = v.lugares.find((l) => opciones.some((o) => mismoSitio({ ...o, nombre }, l) || mismoSitio(o, l)));
  if (enViaje) marca.checked = false;
  $('resultados').append(el('div', { className: 'hallazgo' }, marca,
    el('div', {}, el('strong', { textContent: nombre }), enViaje ? yaEnViaje(v, enViaje) : null,
      !enViaje && (fallo || !seguro) ? el('p', { className: 'tenue', textContent: fallo || 'Dudoso: elige la opción correcta y márcala.' }) : null,
      fallo ? null : elegir, fallo ? null : aviso, fallo ? null : tipo)));
  if (opciones.length) {
    hallazgos.push({
      nombre, marca, elegido: () => opciones[elegir.value], tipo: () => tipo.value,
      sedes: () => (deCadena(opciones[elegir.value]) ? otrasSedes(opciones, opciones[elegir.value]) : []),
    });
  }
  actualizarAnadir();
}

$('buscar').onclick = buscar;
// Un reel con recomendaciones (dónde comer, qué evitar…) se guarda entero como consejo, con su enlace.
$('como-consejo').onclick = () => {
  const v = viajes.find((x) => x.id === abierto);
  const f = $('form-lugares');
  const inicial = { texto: f.elements.texto.value.trim(), enlace: enlaceSeguro(f.elements.enlace.value.trim()) };
  $('dlg-lugares').close();
  editarConsejo(v, null, inicial);
};
$('form-lugares').elements.texto.oninput = () => vaciarResultados();
$('dlg-lugares').onclose = () => vaciarResultados();
$('form-lugares').onsubmit = (e) => {
  const v = viajes.find((x) => x.id === abierto);
  const elegidos = hallazgos.filter((h) => h.marca.checked);
  if (!elegidos.length) { e.preventDefault(); return; }
  const enlace = enlaceSeguro($('form-lugares').elements.enlace.value.trim());
  anadir(v, elegidos.map((h) => ({ ...h.elegido(), nombre: h.nombre, enlace, tipo: h.tipo(), sedes: h.sedes() })));
};
document.querySelectorAll('[data-cerrar]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
// Las hojas en las que solo se elige algo se cierran tocando fuera, como en el resto de apps.
for (const id of ['dlg-elegir', 'dlg-ajustes', 'dlg-comer', 'dlg-compartir', 'dlg-novedades', 'dlg-cambio', 'dlg-enlace', 'dlg-cambios']) {
  $(id).addEventListener('click', (e) => {
    if (e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.currentTarget.close();
  });
}

const CLAVE_TEMA = 'rumbo-tema';
const oscuro = () => {
  const tema = document.documentElement.dataset.tema;
  return tema ? tema === 'oscuro' : matchMedia('(prefers-color-scheme: dark)').matches;
};
function ponerTema(tema) {
  if (tema) document.documentElement.dataset.tema = tema;
  else delete document.documentElement.dataset.tema;
  try {
    if (tema) localStorage.setItem(CLAVE_TEMA, tema);
    else localStorage.removeItem(CLAVE_TEMA);
  } catch { /* sin almacenamiento: vale para esta sesión */ }
  document.querySelectorAll('meta[name=theme-color]').forEach((m) => {
    m.media = tema ? 'all' : m.dataset.media;
    if (tema) m.content = oscuro() ? '#0e181d' : '#ffffff';
    else m.content = m.dataset.color;
  });
  pintar();
}

async function pintarAvisosAjustes() {
  const estado = await estadoAvisos();
  $('estado-avisos').textContent = {
    imposible: textoSinAvisos(),
    bloqueados: 'Los avisos están bloqueados: actívalos para Rumbo en los ajustes del móvil.',
    activos: '✅ Activados: te avisaré cuando alguien cambie un viaje compartido, aunque no tengas la app abierta.',
    apagados: 'Te aviso en el centro de notificaciones cuando alguien cambie un viaje compartido.',
  }[estado];
  const b = $('boton-avisos');
  b.hidden = estado === 'imposible' || estado === 'bloqueados';
  b.textContent = estado === 'activos' ? 'Desactivar avisos' : 'Activar avisos';
  b.onclick = async () => {
    b.disabled = true;
    if (estado === 'activos') await desactivarAvisos();
    else await activarAvisos();
    b.disabled = false;
    pintarAvisosAjustes();
  };
}

function abrirAjustes() {
  const f = $('form-ajustes');
  f.elements.mapas.value = appMapas();
  f.elements.nombre.value = miNombre();
  f.elements.nombre.onchange = (e) => localStorage.setItem(CLAVE_NOMBRE, e.target.value.trim().slice(0, 40));
  f.elements.tema.value = document.documentElement.dataset.tema ?? '';
  f.elements.mapas.onchange = (e) => localStorage.setItem(CLAVE_MAPAS, e.target.value);
  f.elements.tema.onchange = (e) => ponerTema(e.target.value);
  $('exportar').onclick = exportar;
  $('borrar-descargas').onclick = () => { $('dlg-ajustes').close(); borrarDescargas(); };
  pintarAvisosAjustes();
  $('espacio-descargas').textContent = '';
  navigator.storage?.estimate?.().then(({ usage }) => {
    if (usage) $('espacio-descargas').textContent = `Rumbo ocupa ${(usage / 1e6).toLocaleString(IDIOMA, { maximumFractionDigits: 0 })} MB en este dispositivo.`;
  });
  $('importar').onclick = () => { $('dlg-ajustes').close(); $('archivo').click(); };
  $('buscar-version').onclick = () => { $('dlg-ajustes').close(); buscarVersion(); };
  $('ver-novedades').onclick = () => { $('dlg-ajustes').close(); abrirNovedades(NOVEDADES.slice(0, 3)); };
  $('version').textContent = '';
  versionActual().then((n) => { $('version').textContent = n ? `Versión ${n}` : ''; });
  $('dlg-ajustes').showModal();
}
document.querySelectorAll('meta[name=theme-color]').forEach((m) => Object.assign(m.dataset, { media: m.media, color: m.content }));

let registro = null;
let recargando = false;

function ofrecerVersion(nueva) {
  if (!nueva || !navigator.serviceWorker.controller) return;
  $('actualizar').onclick = () => {
    recargando = true;
    $('actualizar').disabled = true;
    nueva.postMessage('actualizar');
  };
  $('actualizacion').hidden = false;
}

/** Avisa cuando hay una versión publicada más nueva y la aplica al pulsar, sin reinstalar la app. */
async function vigilarVersiones() {
  if (!navigator.serviceWorker) return;
  registro = await navigator.serviceWorker.register('sw.js').catch(() => null);
  if (!registro) return;
  ofrecerVersion(registro.waiting);
  registro.onupdatefound = () => {
    const nueva = registro.installing;
    nueva.onstatechange = () => { if (nueva.state === 'installed') ofrecerVersion(nueva); };
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (recargando) location.reload(); });
  // Las apps instaladas pasan días abiertas en segundo plano: se mira al volver a ellas.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') registro.update().catch(() => {});
  });
}

const CLAVE_NOVEDADES = 'rumbo-novedades';

function abrirNovedades(versiones) {
  $('lista-novedades').replaceChildren(...versiones.flatMap(({ version, cosas }) => [
    versiones.length > 1 ? el('h3', { textContent: `Versión ${version}` }) : null,
    el('ul', {}, ...cosas.map((c) => el('li', { textContent: c }))),
  ].filter(Boolean)));
  $('dlg-novedades').showModal();
}

/** Tras una actualización, enseña una vez lo nuevo. A quien estrena la app no se le enseña nada. */
function enseñarNovedades() {
  const actual = NOVEDADES[0].version;
  let vista = Number(localStorage.getItem(CLAVE_NOVEDADES));
  // Quien ya tenía viajes antes de que existiera esta ventana viene de la versión anterior.
  if (!vista && viajes.length) vista = actual - 1;
  localStorage.setItem(CLAVE_NOVEDADES, actual);
  const nuevas = vista ? NOVEDADES.filter((n) => n.version > vista) : [];
  if (nuevas.length) abrirNovedades(nuevas);
}

async function buscarVersion() {
  if (!registro) {
    avisar('Las actualizaciones necesitan abrir Rumbo desde su web.');
    return;
  }
  try {
    await registro.update();
  } catch {
    avisar('No se pudo comprobar. Revisa la conexión.');
    return;
  }
  if (!registro.installing && !registro.waiting) avisar('Ya tienes la última versión.');
}

async function versionActual() {
  const claves = (await caches?.keys().catch(() => [])) ?? [];
  return claves.filter((c) => c.startsWith('rumbo-')).map((c) => Number(c.slice(6))).sort((a, b) => b - a)[0];
}

/** Sube el viaje a la nube la primera vez; el enlace corto lleva solo su código. */
async function enlaceCompartido(v) {
  if (!v.nube) {
    if (!miNombre()) {
      const nombre = prompt('¿Cómo te llamas? Lo verá la persona con la que compartes el viaje cuando cambies algo.')?.trim();
      if (nombre) localStorage.setItem(CLAVE_NOMBRE, nombre.slice(0, 40));
    }
    v.editadoPor = miNombre();
    const datos = copiaNube(v);
    v.nube = { id: await nube.crear(datos), version: 1, pendiente: false, base: datos };
    ponerEstado(v, 'al-dia');
    persistir();
    escuchar(v);
    apuntarme(v);
    pintar();
    $('dlg-compartir').addEventListener('close', preguntarAvisos, { once: true });
  }
  return `${location.origin}${location.pathname}#v=${v.nube.id}`;
}

const QR = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
let qrListo = null;
// La librería del QR solo se descarga la primera vez que se pide, con su huella fijada.
const cargarQr = () => (qrListo ??= new Promise((resolver, fallar) => {
  const script = Object.assign(document.createElement('script'), {
    src: QR, integrity: 'sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k', crossOrigin: 'anonymous',
  });
  script.onload = () => resolver(window.qrcode);
  script.onerror = () => {
    qrListo = null;
    script.remove();
    fallar(new Error('Sin QR'));
  };
  document.head.append(script);
}));

async function enviarEnlace(titulo, texto, url) {
  if (navigator.share) {
    try {
      await navigator.share({ title: titulo, text: texto, url });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  copiarEnlace(url);
}

async function copiarEnlace(url) {
  try {
    await navigator.clipboard.writeText(url);
    avisar('Enlace copiado.');
  } catch {
    avisar('No se pudo copiar el enlace.');
  }
}

/** Hoja de compartir: el QR para enseñarlo en persona y el enlace para enviarlo. */
async function compartirViaje(v) {
  let url;
  let texto = `Mi viaje a ${v.destino} en Rumbo. Lo que cambiemos se verá en los dos móviles.`;
  let explicacion = 'Quien lo abra podrá verlo y editarlo contigo. Que lo escanee con la cámara o envíale el enlace.';
  try {
    url = await enlaceCompartido(v);
  } catch {
    // Sin conexión: el enlace largo lleva el viaje dentro, pero es una copia que no se sincroniza.
    url = `${location.origin}${location.pathname}#viaje=${await empaquetar(v)}`;
    texto = `Mi viaje a ${v.destino} en Rumbo`;
    explicacion = 'Sin conexión: este enlace lleva una copia del viaje que no se actualizará sola.';
  }
  $('compartir-titulo').textContent = `Compartir «${v.nombre}»`;
  $('compartir-texto').textContent = explicacion;
  $('compartir-enlace').textContent = url;
  $('enviar-enlace').onclick = () => enviarEnlace(v.nombre, texto, url);
  $('copiar-enlace').onclick = () => copiarEnlace(url);
  const caja = $('qr');
  caja.replaceChildren(el('p', { className: 'tenue', textContent: 'Preparando el código QR…' }));
  $('dlg-compartir').showModal();
  try {
    const qrcode = await cargarQr();
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    caja.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  } catch {
    caja.replaceChildren(el('p', { className: 'tenue', textContent: 'El código QR necesita conexión la primera vez.' }));
  }
}

// El viaje va tras # para que nunca llegue al servidor.
const instalada = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const esMovil = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/**
 * En el móvil los enlaces se abren en el navegador, que guarda sus viajes aparte de la app instalada
 * (en iPhone no hay forma de que un enlace abra la app). Se pregunta dónde se quiere el viaje.
 */
async function aquiOEnLaApp(hash) {
  if (instalada() || !esMovil()) return true;
  history.replaceState(null, '', location.pathname);
  const donde = await preguntar('¿Dónde quieres este viaje?', [
    { texto: '📲 En la app Rumbo instalada', detalle: 'Copio el enlace y lo pegas en la app con «Abrir enlace compartido»', valor: 'app' },
    { texto: '🌐 Aquí, en el navegador', detalle: 'Si no tienes la app instalada', valor: 'aqui' },
  ]);
  if (donde !== 'app') return donde === 'aqui';
  const url = `${location.origin}${location.pathname}${hash}`;
  try {
    await navigator.clipboard.writeText(url);
    avisar('Enlace copiado. Abre Rumbo desde tu pantalla de inicio y pulsa «📥 Abrir enlace compartido».');
  } catch {
    abrirEnlaceCompartido(url);
  }
  return false;
}

async function recibirViaje(hash = location.hash) {
  if (!/^#(v|viaje)=/.test(hash) || !(await aquiOEnLaApp(hash))) return;
  // «&cambios» viene de tocar un aviso: además de abrir el viaje, se enseña lo que ha cambiado.
  const [, codigo, cambios] = /^#v=([a-z0-9]{8,40})(&cambios)?$/.exec(hash) ?? [];
  if (codigo) {
    recibirCompartido(codigo, { cambios: Boolean(cambios) });
    return;
  }
  const [, paquete] = /^#viaje=([\w-]+)$/.exec(hash) ?? [];
  if (!paquete) return;
  history.replaceState(null, '', location.pathname);
  try {
    const v = await desempaquetar(paquete);
    // Un enlace del mismo viaje que ya está guardado lo actualiza en vez de añadirlo otra vez.
    const mio = mismoViaje(viajes, v);
    if (mio) {
      if (!confirm(`Ya tienes «${mio.nombre}». ¿Lo actualizo con los cambios de este enlace? Lo que tengas en tu copia se sustituirá.`)) return;
      actualizarViaje(mio, v);
      guardar();
      ir(mio.id);
      avisar('Viaje actualizado.');
      return;
    }
    if (!confirm(`¿Añadir «${v.nombre}» (${v.destino}) a tus viajes?`)) return;
    viajes.unshift(v);
    guardar();
    ir(v.id);
    avisar('Viaje añadido.');
  } catch (error) {
    avisar(error.message);
  }
}

/** Abre un viaje compartido por enlace corto: si ya está guardado lo pone al día, si no lo añade. */
/** Hoja para pegar un enlace de viaje en la app instalada (o para copiarlo si el navegador no deja). */
function abrirEnlaceCompartido(sugerido = '') {
  const f = $('form-enlace');
  f.reset();
  f.elements.enlace.value = sugerido;
  $('pegar-enlace').hidden = !navigator.clipboard?.readText || Boolean(sugerido);
  $('pegar-enlace').onclick = async () => {
    try {
      f.elements.enlace.value = (await navigator.clipboard.readText()).trim();
    } catch {
      avisar('No se pudo leer lo copiado. Mantén pulsado el campo y elige Pegar.');
    }
  };
  f.onsubmit = () => {
    const texto = f.elements.enlace.value.trim();
    const hash = /#(v|viaje)=[\w-]+/.exec(texto)?.[0] ?? (/^[a-z0-9]{16}$/.test(texto) ? `#v=${texto}` : '');
    if (hash) recibirViaje(hash);
    else avisar('Eso no parece un enlace de viaje de Rumbo.');
  };
  $('dlg-enlace').showModal();
}

async function recibirCompartido(codigo, { cambios = false } = {}) {
  history.replaceState(null, '', location.pathname);
  const mio = viajes.find((x) => x.nube?.id === codigo);
  if (mio) {
    ir(mio.id);
    await bajar(mio.id);
    if (cambios && mio.historial.length) abrirCambios(mio, mio.historial.at(-1));
    return;
  }
  let actual;
  try {
    actual = await nube.leer(codigo);
  } catch {
    avisar('No se pudo abrir el viaje compartido. Revisa la conexión.');
    return;
  }
  if (!actual) {
    avisar('Ese viaje compartido ya no existe.');
    return;
  }
  const [v] = validarViajes({ viajes: [{ lugares: [], ...actual.datos, id: '', nube: { id: codigo, version: actual.version } }] });
  if (!confirm(`¿Añadir «${v.nombre}» (${v.destino})? Es un viaje compartido: lo que cambie cualquiera se verá en los dos móviles.`)) return;
  // Mientras se leía o se preguntaba, otra llamada (otro aviso, otro enlace) puede haberlo añadido ya.
  const yaEsta = viajes.find((x) => x.nube?.id === codigo);
  if (yaEsta) {
    ir(yaEsta.id);
    return;
  }
  v.nube.base = copiaNube(v);
  viajes.unshift(v);
  guardar();
  ir(v.id);
  escuchar(v);
  apuntarme(v);
  avisar('Viaje compartido añadido.');
  setTimeout(preguntarAvisos, 800);
}

/** Hoja con una casilla por día; devuelve los días marcados o null si se cancela. */
function elegirDias(v) {
  return new Promise((resolver) => {
    const dlg = $('dlg-elegir');
    let elegidos = null;
    const casillas = Array.from({ length: v.dias }, (_, i) => el('input', { type: 'checkbox', checked: true, value: i + 1 }));
    const aceptar = boton('Organizar', () => { elegidos = casillas.filter((c) => c.checked).map((c) => Number(c.value)); dlg.close(); }, 'fuerte');
    const contar = () => {
      const n = casillas.filter((c) => c.checked).length;
      aceptar.disabled = !n;
      aceptar.textContent = n ? `Organizar ${plural(n, 'día', 'días')}` : 'Marca algún día';
    };
    casillas.forEach((c) => { c.onchange = contar; });
    $('elegir-titulo').textContent = '¿Qué días organizo?';
    $('elegir-opciones').replaceChildren(...casillas.map((c, i) => el('label', { className: 'ciudad casilla-dia' }, c,
      el('span', { textContent: [`Día ${i + 1}`, fechaDelDia(v, i + 1)].filter(Boolean).join(' · ') }),
      el('small', { textContent: plural(v.lugares.filter((l) => l.dia === i + 1).length, 'lugar', 'lugares') }))), aceptar);
    contar();
    dlg.onclose = () => resolver(elegidos);
    dlg.showModal();
  });
}

/** Lista de opciones en una hoja; devuelve el valor elegido o null si se cancela. */
function preguntar(titulo, opciones) {
  return new Promise((resolver) => {
    const dlg = $('dlg-elegir');
    let valor = null;
    $('elegir-titulo').textContent = titulo;
    $('elegir-opciones').replaceChildren(...opciones.filter(Boolean).map((o) => el('button', {
      type: 'button', className: 'ciudad', onclick: () => { valor = o.valor; dlg.close(); },
    }, el('span', { textContent: o.texto }), o.detalle ? el('small', { textContent: o.detalle }) : null)));
    dlg.onclose = () => resolver(valor);
    dlg.showModal();
  });
}

// Lo que llega desde el botón de compartir de otra app (Instagram, TikTok…), con la app instalada en Android.
async function recibirPublicacion() {
  const q = new URLSearchParams(location.search);
  if (!q.has('compartir')) return;
  history.replaceState(null, '', location.pathname);
  const todo = [q.get('titulo'), q.get('texto'), q.get('enlace')].filter(Boolean).join('\n');
  const enlaceVisto = enlaceSeguro(q.get('enlace') ?? '') || enlaceSeguro(/https?:\/\/\S+/.exec(todo)?.[0] ?? '');
  const texto = todo.replace(/https?:\/\/\S+/g, '').trim();
  if (!viajes.length) {
    avisar('Crea primero un viaje para guardar lo que compartes.');
    return;
  }
  const v = viajes.length === 1 ? viajes[0] : await preguntar('¿A qué viaje lo añado?',
    viajes.map((x) => ({ texto: `${bandera(x.pais)} ${x.nombre}`.trim(), detalle: x.destino, valor: x })));
  if (!v) return;
  ir(v.id);
  const que = await preguntar('¿Qué hago con esto?', [
    { texto: '📍 Buscar lugares', detalle: 'Saca los sitios del texto y los añade al viaje', valor: 'lugares' },
    { texto: '💡 Guardar como consejo', detalle: 'Dónde comer, qué evitar, cómo moverse…', valor: 'consejo' },
    v.lugares.length ? { texto: '📝 Nota de un sitio', detalle: 'Lo guarda en un lugar que ya está en el viaje', valor: 'nota' } : null,
  ]);
  if (que === 'consejo') editarConsejo(v, null, { texto, enlace: enlaceVisto });
  if (que === 'lugares') {
    abrirLugares();
    const f = $('form-lugares');
    f.elements.enlace.value = enlaceVisto;
    f.elements.texto.value = texto;
    if (texto) buscar();
  }
  if (que === 'nota') {
    const l = await preguntar('¿En qué sitio?', v.lugares.map((x) => ({
      texto: `${categoria(x.tipo).icono} ${x.nombre}`, detalle: x.dia ? `Día ${x.dia}` : 'Sin día', valor: x,
    })));
    if (!l) return;
    const nueva = [l.nota, texto, enlaceVisto].filter(Boolean).join('\n\n');
    editarNota(`Nota de ${l.nombre}`, nueva, (t) => {
      l.nota = t;
      if (!l.enlace && enlaceVisto) l.enlace = enlaceVisto;
    });
  }
}

async function exportar() {
  const archivo = new File([JSON.stringify({ viajes }, null, 2)], `rumbo-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo] });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(archivo);
  el('a', { href: url, download: archivo.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

$('archivo').onchange = async (e) => {
  const archivo = e.target.files[0];
  if (!archivo) return;
  try {
    const nuevos = validarViajes(JSON.parse(await archivo.text()));
    if (viajes.length && !confirm(`Se sustituirán tus ${plural(viajes.length, 'viaje', 'viajes')} por los ${nuevos.length} de la copia. ¿Seguir?`)) return;
    viajes = nuevos;
    abierto = null;
    guardar();
    avisar('Copia importada.');
  } catch (error) {
    avisar(error instanceof SyntaxError ? 'El archivo no es una copia de Rumbo.' : error.message);
  } finally {
    $('archivo').value = '';
  }
};

// La página no se amplía con dos dedos (Safari no siempre hace caso a la etiqueta viewport); el mapa sí.
const fueraDelMapa = (e) => !e.target.closest?.('.maplibregl-map');
for (const gesto of ['gesturestart', 'gesturechange']) {
  document.addEventListener(gesto, (e) => { if (fueraDelMapa(e)) e.preventDefault(); }, { passive: false });
}
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 && fueraDelMapa(e)) e.preventDefault(); }, { passive: false });

// En el móvil el teclado tapa la parte de abajo sin encoger la página: las hojas suben por encima de él.
function ajustarAlTeclado() {
  const vista = window.visualViewport;
  if (!vista) return;
  const tapa = Math.max(0, Math.round(innerHeight - vista.height - vista.offsetTop));
  const raiz = document.documentElement;
  raiz.style.setProperty('--teclado', `${tapa}px`);
  raiz.style.setProperty('--visible', `${Math.round(vista.height)}px`);
  raiz.classList.toggle('con-teclado', tapa > 80);
}
window.visualViewport?.addEventListener('resize', ajustarAlTeclado);
window.visualViewport?.addEventListener('scroll', ajustarAlTeclado);
// El campo en el que se escribe queda a la vista dentro de la hoja cuando sale el teclado.
addEventListener('focusin', (e) => {
  if (e.target.matches('dialog input, dialog textarea')) setTimeout(() => e.target.scrollIntoView({ block: 'nearest' }), 350);
});

ponerTema(document.documentElement.dataset.tema);
gestoAtras();
// Si se está de viaje, la app se abre directamente en el día de hoy.
const deViaje = location.hash ? null : viajes.find((v) => diaDeHoy(v));
if (deViaje) {
  ir(deViaje.id);
  requestAnimationFrame(() => verDia(diaDeHoy(deViaje)));
}
recibirViaje();
// Si Rumbo ya estaba abierto, un enlace nuevo solo cambia lo que va tras # y no recarga la página.
addEventListener('hashchange', () => recibirViaje());
recibirPublicacion();
navigator.storage?.persist?.();
vigilarVersiones();
iniciarNube();
limpiarPapelera();
renovarAvisos();
setTimeout(preguntarAvisos, 1200);
// Al tocar un aviso con la app ya abierta, el service worker pide abrir ese viaje.
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (/^[a-z0-9]{8,40}$/.test(e.data?.abrir ?? '')) recibirCompartido(e.data.abrir, { cambios: e.data.cambios === true });
});
enseñarNovedades();
