// Avisos de Rumbo en el centro de notificaciones (Web Push). La app la llama tras subir una tanda de cambios de un
// viaje compartido; aquí se cuenta qué ha cambiado desde el último aviso y se avisa a los demás móviles que lo tienen.
// GET devuelve la clave pública para suscribirse. Al desplegar se sube junto a una copia de cambios.js.
import webpush from 'npm:web-push@3.6.7';
import postgres from 'npm:postgres@3.4.5';
import { describirCambio } from './cambios.js';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL'), { prepare: false, max: 2 });
const APP = 'https://santimaal.github.io/rumbo/';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
};
const json = (datos, status = 200) => Response.json(datos, { status, headers: CORS });
const base64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Las claves de Web Push se crean la primera vez y se guardan donde la app no llega.
let claves = null;
async function vapid() {
  if (claves) return claves;
  const [guardada] = await sql`select valor from ajustes_privados where clave = 'vapid'`;
  if (!guardada) {
    const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const nuevas = { publica: base64url(await crypto.subtle.exportKey('raw', par.publicKey)), privada: (await crypto.subtle.exportKey('jwk', par.privateKey)).d };
    await sql`insert into ajustes_privados (clave, valor) values ('vapid', ${JSON.stringify(nuevas)}) on conflict (clave) do nothing`;
  }
  const [fila] = await sql`select valor from ajustes_privados where clave = 'vapid'`;
  claves = JSON.parse(fila.valor);
  return claves;
}

/**
 * Desde dónde contar lo que ha hecho quien guardó lo último: la última versión que guardó otra persona, o el último
 * aviso si es más reciente. Así no se le atribuye lo que cambió otro sin que se avisara (con el historial de versiones).
 */
async function baseDe(viaje, aviso) {
  const quien = aviso.ahora?.editadoPor ?? '';
  const [otra] = await sql`
    select version, datos from viajes_versiones
     where viaje = ${viaje} and coalesce(datos->>'editadoPor', '') <> ${quien}
     order by version desc limit 1`;
  if (!otra) return aviso.antes;
  if (aviso.antes) {
    const [avisada] = await sql`select max(version) as version from viajes_versiones where viaje = ${viaje} and datos = ${sql.json(aviso.antes)}`;
    if (avisada?.version != null && avisada.version >= otra.version) return aviso.antes;
  }
  return otra.datos;
}

async function avisar(viaje, autor) {
  const [{ preparar_aviso: aviso }] = await sql`select preparar_aviso(${viaje}, ${autor})`;
  if (!aviso) return { enviados: 0, motivo: 'sin aviso' };
  const cuerpo = describirCambio(await baseDe(viaje, aviso).catch(() => aviso.antes), aviso.ahora);
  if (!cuerpo || !aviso.destinos.length) return { enviados: 0, motivo: cuerpo ? 'nadie más con avisos' : 'sin cambios' };
  const { publica, privada } = await vapid();
  const carga = JSON.stringify({ titulo: aviso.ahora.nombre || 'Rumbo', cuerpo, viaje });
  const caducadas = [];
  let enviados = 0;
  await Promise.all(aviso.destinos.map(async ({ endpoint, p256dh, auth }) => {
    try {
      const peticion = webpush.generateRequestDetails({ endpoint, keys: { p256dh, auth } }, carga, {
        vapidDetails: { subject: APP, publicKey: publica, privateKey: privada },
        TTL: 24 * 3600, urgency: 'normal', topic: `viaje-${viaje}`,
      });
      const r = await fetch(peticion.endpoint, { method: peticion.method, headers: peticion.headers, body: peticion.body });
      if (r.status === 404 || r.status === 410) caducadas.push(endpoint);
      else if (r.ok) enviados++;
      else console.error('aviso rechazado', r.status, await r.text());
    } catch (e) {
      console.error('aviso fallido', e);
    }
  }));
  if (caducadas.length) await sql`select borrar_suscripciones_caducadas(${caducadas})`;
  return { enviados, de: aviso.destinos.length };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  try {
    if (req.method === 'GET') return json({ publica: (await vapid()).publica });
    if (req.method !== 'POST') return json({ error: 'Usa GET o POST' }, 405);
    const { viaje, dispositivo } = await req.json().catch(() => ({}));
    if (!/^[a-z0-9]{8,40}$/.test(viaje ?? '')) return json({ error: 'Viaje no válido' }, 400);
    // Sin dispositivo es el asistente de IA: avisa a todos los que tienen el viaje.
    const autor = /^[0-9a-f-]{36}$/.test(dispositivo ?? '') ? dispositivo : null;
    return json(await avisar(viaje, autor));
  } catch (e) {
    console.error(e);
    return json({ error: 'No se pudo avisar' }, 500);
  }
});
