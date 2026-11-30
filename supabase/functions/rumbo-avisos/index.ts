// Envía al centro de notificaciones de los demás móviles un aviso cuando alguien cambia un viaje compartido.
// La app la llama tras guardar con { viaje, dispositivo }; el conector MCP, con la clave de servicio y sin dispositivo.
// Necesita los secretos VAPID_PUBLICA y VAPID_PRIVADA. Al desplegar se sube junto a una copia de logica.js de la raíz.
import webpush from 'npm:web-push@3.6.7';
import { textoAviso } from './logica.js';

const SUPABASE = Deno.env.get('SUPABASE_URL')!;
const SERVICIO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
webpush.setVapidDetails('https://santimaal.github.io/rumbo/', Deno.env.get('VAPID_PUBLICA')!, Deno.env.get('VAPID_PRIVADA')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const responder = (estado: number, cuerpo: unknown = null) => new Response(cuerpo === null ? null : JSON.stringify(cuerpo), {
  status: estado, headers: { ...CORS, 'Content-Type': 'application/json' },
});

async function rpc(funcion: string, params: unknown) {
  const r = await fetch(`${SUPABASE}/rest/v1/rpc/${funcion}`, {
    method: 'POST',
    headers: { apikey: SERVICIO, Authorization: `Bearer ${SERVICIO}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return responder(204);
  if (req.method !== 'POST') return responder(405);
  const { viaje, dispositivo } = await req.json().catch(() => ({}));
  const deConfianza = req.headers.get('authorization') === `Bearer ${SERVICIO}`;
  if (typeof viaje !== 'string' || !/^[a-z0-9]{8,40}$/.test(viaje)) return responder(400, { error: 'Falta el viaje' });
  if (!deConfianza && (typeof dispositivo !== 'string' || !/^[0-9a-f-]{36}$/.test(dispositivo))) return responder(400, { error: 'Falta el dispositivo' });

  const aviso = await rpc('preparar_aviso', { p_viaje: viaje, p_autor: deConfianza ? null : dispositivo });
  if (!aviso?.destinos.length) return responder(200, { enviados: 0 });

  const { titulo, texto } = textoAviso(aviso.antes, aviso.ahora);
  const carga = JSON.stringify({ titulo, texto, viaje });
  const caducadas: string[] = [];
  let enviados = 0;
  await Promise.all(aviso.destinos.map(async (d: { endpoint: string; p256dh: string; auth: string }) => {
    try {
      await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, carga, { TTL: 86400, urgency: 'normal' });
      enviados++;
    } catch (e) {
      // 404 y 410: esa suscripción ya no existe.
      if ([404, 410].includes((e as { statusCode?: number }).statusCode ?? 0)) caducadas.push(d.endpoint);
      else console.error('No se pudo avisar', d.endpoint.slice(0, 40), e);
    }
  }));
  if (caducadas.length) await rpc('borrar_suscripciones_caducadas', { p_endpoints: caducadas });
  return responder(200, { enviados });
});
