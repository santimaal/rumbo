import { test, expect } from '@playwright/test';
import { NOVEDADES } from '../novedades.js';
import { createServer } from 'node:http';
import { mkdtemp, readdir, readFile, writeFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';

const hoy = new Date().toLocaleDateString('sv');
const lugar = (id, nombre, lat, lon, dia, extra = {}) => ({ id, nombre, lat, lon, dia, foto: '', autoria: '', ...extra });
const ROMA = { lat: 41.89, lon: 12.49, radio: 15, pais: '' };
const viaje = (extra) => ({ id: 'roma', nombre: 'Roma', destino: 'Roma, Italia', pais: 'IT', zona: ROMA, dias: 2, lugares: [], hoteles: [], ...extra });

// Los servicios de fuera responden con datos fijos para que las pruebas no dependan de la red.
async function sinRed(page, { horarios = [], nube = false, avisos = false } = {}) {
  // La pregunta de los avisos al entrar solo sale en la prueba que la mira.
  if (!avisos) await page.addInitScript(() => localStorage.setItem('rumbo-avisos-no', '1'));
  await page.route(/^https?:\/\/(?!localhost)/, (route) => {
    const url = new URL(route.request().url());
    // Con una nube falsa instalada en el contexto, Supabase la atiende ella.
    if (nube && url.host.endsWith('supabase.co')) return route.fallback();
    const json = (cuerpo) => route.fulfill({ json: cuerpo });
    if (url.host === 'api.open-meteo.com' && !url.searchParams.get('start_date')) return json({ timezone: 'Europe/Prague', utc_offset_seconds: 3600 });
    if (url.host === 'open.er-api.com') return json({ result: 'success', rates: { EUR: 1, CZK: 24.5, USD: 1.08 } });
    if (url.host === 'api.open-meteo.com') {
      const desde = new Date(`${url.searchParams.get('start_date')}T12:00:00Z`);
      const hasta = new Date(`${url.searchParams.get('end_date')}T12:00:00Z`);
      const time = [];
      for (let d = desde; d <= hasta; d = new Date(d.getTime() + 864e5)) time.push(d.toISOString().slice(0, 10));
      return json({ daily: { time, weather_code: time.map(() => 61), temperature_2m_max: time.map(() => 24.4), temperature_2m_min: time.map(() => 15), precipitation_probability_max: time.map(() => 70) } });
    }
    if (url.host === 'geocoding-api.open-meteo.com') {
      return json({ results: [{ name: 'Roma', country: 'Italia', country_code: 'IT', feature_code: 'PPLC', latitude: 41.89, longitude: 12.49, population: 2e6 }] });
    }
    if (url.host === 'routing.openstreetmap.de') {
      // En coche cada tramo son 8 km y 15 min; andando, 600 m y 8 min.
      const coche = url.pathname.includes('routed-car');
      const piernas = url.pathname.split('/').at(-1).split(';').length - 1;
      const pierna = coche ? { distance: 8000, duration: 900 } : { distance: 600, duration: 480 };
      const legs = Array.from({ length: piernas }, () => pierna);
      return json({ routes: [{ distance: pierna.distance * piernas, duration: pierna.duration * piernas, geometry: '_p~iF~ps|U_ulLnnqC', legs }] });
    }
    if (url.host === 'api.transitous.org') {
      // En transporte público, 13 minutos con el metro A en medio.
      const tramo = (mode, distance, duration, extra = {}) => ({ mode, distance, duration, ...extra });
      return json({ direct: [{ duration: 3600, legs: [tramo('WALK', 4000, 3600)] }], itineraries: [{ duration: 780, legs: [
        tramo('WALK', 300, 300), tramo('SUBWAY', 5000, 300, { routeShortName: 'A' }), tramo('WALK', 200, 180)] }] });
    }
    if (url.host === 'overpass-api.de') return json({ elements: horarios });
    if (url.host === 'www.wikidata.org') return json({ query: { pages: [] }, entities: {} });
    if (url.host === 'photon.komoot.io') return json({ features: [] });
    return route.abort();
  });
}

async function sembrar(page, viajes, { novedadesVistas = true } = {}) {
  await page.addInitScript(([datos, vistas]) => {
    if (sessionStorage.getItem('sembrado')) return;
    localStorage.setItem('rumbo', JSON.stringify({ viajes: datos }));
    // En las pruebas no estorba la ventana de novedades, salvo en la suya.
    if (vistas) localStorage.setItem('rumbo-novedades', '999');
    sessionStorage.setItem('sembrado', '1');
  }, [viajes, novedadesVistas]);
}

const guardados = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('rumbo')).viajes);

test('la portada muestra la bandera y los ajustes cambian el tema', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje(), viaje({ id: 'viejo', nombre: 'Lisboa', destino: 'Roma, Italia', pais: '' })]);
  await page.goto('/');
  await expect(page.locator('.viaje').first().locator('.bandera')).toHaveText('🇮🇹');
  // El viaje sin país lo busca por su destino.
  await expect(page.locator('.viaje').nth(1).locator('.bandera')).toHaveText('🇮🇹');

  await page.getByRole('button', { name: 'Ajustes' }).click();
  await expect(page.getByRole('button', { name: 'Exportar copia' })).toBeVisible();
  await page.getByLabel('Apariencia').selectOption('oscuro');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(14, 24, 29)');
  await page.getByLabel('Apariencia').selectOption('claro');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.getByLabel('Abrir lugares y rutas en').selectOption('waze');
  expect(await page.evaluate(() => localStorage.getItem('rumbo-mapas'))).toBe('waze');
});

test('al abrir ajustes no se despliega ningún selector', async ({ page }) => {
  await sinRed(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeFocused();
  await expect(page.getByLabel('Apariencia')).not.toBeFocused();
});

test('con Waze, los lugares y los tramos en coche se abren en Waze', async ({ page }) => {
  await sinRed(page);
  await page.addInitScript(() => localStorage.setItem('rumbo-mapas', 'waze'));
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Ostia Antica', 41.7558, 12.2916, 1)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await expect(page.getByRole('link', { name: 'Coliseo' })).toHaveAttribute('href', /^https:\/\/waze\.com\/ul\?/);
  await expect(page.locator('.dia').first().locator('a.ruta')).toHaveAttribute('href', /^https:\/\/waze\.com\/ul\?ll=41\.7558,12\.2916&navigate=yes/);
});

test('consejos por categoría con buscador que tolera erratas', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ consejos: [
    { tipo: 'comida', texto: 'Cacio e pepe en Trastevere' },
    { tipo: 'evitar', texto: 'No compres agua junto al Coliseo' },
    { tipo: 'transporte', texto: 'Billete de metro antes de subir' },
  ] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  // Los consejos tienen su propia pantalla; la del viaje queda para el mapa y las rutas.
  await expect(page.getByText('Cacio e pepe en Trastevere')).toHaveCount(0);
  await page.getByRole('button', { name: /Notas y consejos/ }).click();
  await expect(page.getByRole('heading', { name: 'Notas y consejos' })).toBeVisible();
  await page.getByRole('button', { name: '+ Consejo' }).click();
  await page.getByLabel('Tipo').selectOption('dinero');
  await page.getByLabel('Consejo', { exact: true }).fill('La propina no es obligatoria en los restaurantes');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('heading', { name: '💶 Dinero y propinas' })).toBeVisible();

  await page.getByLabel('Buscar en los consejos').fill('restaurnte');
  await expect(page.locator('.consejos .nota:visible')).toHaveText(['La propina no es obligatoria en los restaurantes']);
  await page.getByLabel('Buscar en los consejos').fill('taxi');
  await expect(page.getByText('Ningún consejo se parece a eso.')).toBeVisible();
  await page.getByRole('button', { name: '‹ Roma' }).click();
  await expect(page.getByRole('button', { name: /Notas y consejos.*4 consejos/ })).toBeVisible();
});

test('cada día muestra ruta real, tiempo y horarios', async ({ page }) => {
  await sinRed(page, { horarios: [
    { type: 'node', lat: 41.8902, lon: 12.4922, tags: { name: 'Colosseo', 'name:es': 'Coliseo', opening_hours: '09:00-19:00' } },
    { type: 'way', center: { lat: 41.8986, lon: 12.4769 }, tags: { name: 'Pantheon', 'name:es': 'Panteón', opening_hours: 'Mo-Su off' } },
  ] });
  // Hotel lejos del centro: se va en coche al Coliseo y de ahí andando al Panteón.
  await sembrar(page, [viaje({ fecha: hoy, hoteles: [{ nombre: 'Hotel Ostia', lat: 41.7558, lon: 12.2916, desde: 1 }],
    lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1)] })]);
  // Es de hoy: se abre solo.
  await page.goto('/');
  const dia1 = page.locator('.dia').first();
  await expect(dia1).toContainText('🚗 16 km (30 min) + 🚶 600 m (8 min)');
  await expect(dia1.locator('.parada', { hasText: 'Coliseo' }).locator('.tramo')).toHaveText('🚗 15 min · 8 km');
  await expect(dia1.locator('.parada', { hasText: 'Panteón' }).locator('.tramo')).toHaveText('🚶 8 min · 600 m');
  // La línea del tramo no puede tapar el nombre de la parada.
  const panteon = dia1.locator('.parada', { hasText: 'Panteón' });
  const tramo = await panteon.locator('.tramo').boundingBox();
  const nombre = await panteon.locator('.titulo').boundingBox();
  expect(tramo.y + tramo.height).toBeLessThanOrEqual(nombre.y);
  await expect(dia1.locator('a.ruta')).toHaveText(['🚗 Ruta 1', '🚶 Ruta 2', '🚗 Ruta 3']);
  await expect(dia1).toContainText('🌧️ 24°/15° lluvia, 70% lluvia');
  await expect(dia1).toContainText('Ese día abre 09:00–19:00');
  await expect(dia1).toContainText('⚠ Cerrado ese día');
});

test('los sitios sin horario se vuelven a buscar y vale el nombre corto del mapa', async ({ page }) => {
  await sinRed(page, { horarios: [
    { type: 'node', lat: 41.8902, lon: 12.4922, tags: { name: 'Sasy', opening_hours: 'Mo-Su 12:00-23:00' } },
    // Un «Bar» cualquiera al lado no cuenta como el Charm Bar.
    { type: 'node', lat: 41.8986, lon: 12.4769, tags: { name: 'Bar', opening_hours: 'Mo-Su 08:00-12:00' } },
  ] });
  await sembrar(page, [viaje({ lugares: [
    lugar('a', 'SASY pizzeria napoletana', 41.8902, 12.4922, 1, { horario: '' }),
    lugar('b', 'Charm Bar Prague', 41.8986, 12.4769, 1, { horario: '' }),
  ] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await expect.poll(async () => (await guardados(page))[0].lugares.map((l) => l.horario)).toEqual(['Mo-Su 12:00-23:00', '']);
});

test('organizar solo los días elegidos deja el resto tal cual', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ dias: 3, lugares: [
    lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('t', 'Trevi', 41.9009, 12.4833, 1),
    // El día 2 va en un orden puesto a mano que Organizar cambiaría.
    lugar('p', 'Panteón', 41.8986, 12.4769, 2), lugar('v', 'Vaticano', 41.9065, 12.4536, 2), lugar('n', 'Navona', 41.8992, 12.4731, 2),
    lugar('b', 'Villa Borghese', 41.9142, 12.4923, 3)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Organizar' }).click();
  await page.getByRole('button', { name: /Solo los días que elija/ }).click();
  await page.getByLabel(/Día 2/).uncheck();
  await page.getByRole('button', { name: 'Organizar 2 días' }).click();
  const dia2 = async () => (await guardados(page))[0].lugares.filter((l) => l.dia === 2).map((l) => l.nombre);
  await expect.poll(dia2).toEqual(['Panteón', 'Vaticano', 'Navona']);
  await expect(page.locator('#aviso')).toContainText('Días 1, 3 reorganizados.');
});

test('la cena marcada cuenta como cena y cada día puede empezar a otra hora', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ fecha: '2030-05-06', lugares: [
    lugar('a', 'Coliseo', 41.8902, 12.4922, 1, { estancia: 120 }), lugar('c', 'Da Enzo', 41.8885, 12.4775, 1, { tipo: 'comida', nota: 'Cena típica' }),
    lugar('b', 'Panteón', 41.8986, 12.4769, 2)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const dia1 = page.locator('.dia[data-dia="1"]');
  // No propone buscar dónde cenar: ya está Da Enzo, a su hora y con el tiempo libre de antes.
  await expect(dia1.locator('.aviso-comida', { hasText: 'hora de cenar' })).toHaveCount(0);
  await expect(dia1.locator('.parada', { hasText: 'Da Enzo' })).toContainText('libres: aquí sobre las 20:00'); // En Italia se cena a las 20.
  // El día 2 se desayuna en el hotel y se sale a las 8:15.
  const dia2 = page.locator('.dia[data-dia="2"]');
  await dia2.getByRole('button', { name: 'Hora de salida del día 2: 9:00' }).click();
  await page.getByLabel('Hora de salida del día 2', { exact: true }).fill('08:15');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(dia2.getByRole('button', { name: 'Hora de salida del día 2: 08:15' })).toBeVisible();
  await expect(dia2.locator('.parada', { hasText: 'Panteón' })).toContainText('🕐 08:');
  expect((await guardados(page))[0].salidas).toEqual({ 2: '08:15' });
});

test('si los servidores de horarios fallan, se buscan en Nominatim', async ({ page }) => {
  await sinRed(page);
  // Overpass caído en sus tres servidores; Nominatim contesta con el horario del sitio (y de otro con nombre distinto al lado).
  await page.route(/overpass|maps\.mail\.ru/, (r) => r.fulfill({ status: 502, body: 'Bad Gateway' }));
  await page.route('https://nominatim.openstreetmap.org/**', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q');
    return r.fulfill({ json: q === 'Candy Miners'
      ? [{ name: 'Otro sitio', lat: '41.8902', lon: '12.4922', extratags: { opening_hours: 'Mo-Su 00:00-01:00' } },
        { name: 'Candy miners', lat: '41.8903', lon: '12.4921', extratags: { opening_hours: 'Mo-Su 08:00-23:00' } }]
      : [] });
  });
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Candy Miners', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await expect.poll(async () => (await guardados(page))[0].lugares.map((l) => l.horario), { timeout: 15000 }).toEqual(['Mo-Su 08:00-23:00', '']);
});

test('arrastrar una parada la mueve a otro día', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 2)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const asa = page.getByRole('button', { name: 'Arrastrar Coliseo' });
  const destino = page.locator('.parada', { hasText: 'Panteón' });
  // Centrada para que no quede debajo de la barra fija de abajo.
  await asa.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const a = await asa.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  // Cerca del borde inferior la página baja sola hasta el día 2.
  await page.mouse.move(a.x + 100, page.viewportSize().height - 20, { steps: 5 });
  await expect.poll(() => destino.boundingBox().then((c) => c.y + c.height <= page.viewportSize().height)).toBe(true);
  const b = await destino.boundingBox();
  await page.mouse.move(b.x + 100, b.y + b.height - 5, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await guardados(page))[0].lugares.map((l) => `${l.nombre}:${l.dia}`)).toEqual(['Panteón:2', 'Coliseo:2']);
  await expect(page.locator('.dia').nth(1)).toContainText('Coliseo');
});

test('arrastrando una parada a un día de arriba se lleva a un día que no se ve', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 2)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Ver solo el día 1' }).click();
  const asa = page.getByRole('button', { name: 'Arrastrar Coliseo' });
  await asa.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const a = await asa.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 20, a.y + 30, { steps: 3 });
  const chip = page.locator('.destinos span', { hasText: 'Día 2' });
  const c = await chip.boundingBox();
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 8 });
  await expect(chip).toHaveClass(/encima/);
  await page.mouse.up();
  await expect.poll(async () => (await guardados(page))[0].lugares.map((l) => `${l.nombre}:${l.dia}`)).toEqual(['Panteón:2', 'Coliseo:2']);
  await expect(page.locator('.destinos')).toHaveCount(0);
  await expect(page.getByText('Coliseo: al día 2.')).toBeVisible();
});

test('durante el viaje se abre en el día de hoy con la siguiente parada', async ({ page }) => {
  await sinRed(page);
  await page.clock.setFixedTime(new Date(`${hoy}T11:00:00`));
  await sembrar(page, [viaje({ fecha: hoy, lugares: [
    lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1), lugar('c', 'Trevi', 41.9009, 12.4833, 1)] })]);
  await page.goto('/');
  const tarjeta = page.getByRole('region', { name: 'Hoy' });
  await expect(tarjeta).toContainText('📍 Hoy · Día 1');
  // Sin hotel se empieza a las 9: a las 11 ya se ha visto el Coliseo y se está en el Panteón.
  await expect(tarjeta).toContainText('Ahora: Panteón');
  await expect(tarjeta).toContainText('Siguiente: Trevi');
  await expect(tarjeta.getByRole('link', { name: 'Ir' })).toHaveAttribute('href', /destination=41\.9009,12\.4833/);
  // Atrás vuelve a la lista de viajes.
  await page.getByRole('button', { name: '‹ Viajes' }).click();
  await expect(page.getByRole('heading', { name: 'Rumbo' })).toBeVisible();
});

test('durante el viaje solo se ve el día de hoy; el ojo enseña los demás hasta el día siguiente', async ({ page }) => {
  await sinRed(page);
  const ayer = new Date(Date.now() - 864e5).toLocaleDateString('sv');
  await page.clock.setFixedTime(new Date(`${hoy}T11:00:00`));
  // Empezó ayer: hoy es el día 2 de 3.
  await sembrar(page, [viaje({ fecha: ayer, dias: 3, lugares: [
    lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 2), lugar('c', 'Trevi', 41.9009, 12.4833, 3),
    lugar('d', 'Villa Borghese', 41.9142, 12.4923, 0)] })]);
  await page.goto('/');
  await expect(page.locator('.dia:not(.oculto)')).toHaveCount(1);
  await expect(page.locator('.dia:not(.oculto)')).toHaveAttribute('data-dia', '2');
  await expect(page.getByText('👁 Viendo solo el día 2')).toBeVisible();
  // Con el ojo se enseña otro día, y al volver a entrar ese mismo día no se esconde otra vez.
  await page.getByRole('button', { name: 'Mostrar el día 3' }).click();
  await expect(page.locator('.dia[data-dia="3"]')).not.toHaveClass(/oculto/);
  await page.reload();
  await expect(page.locator('.dia[data-dia="3"]')).not.toHaveClass(/oculto/);
  // Al día siguiente vuelve a centrarse en su día.
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('rumbo-hoy-')).forEach((k) => localStorage.setItem(k, '2000-01-01')));
  await page.reload();
  await expect(page.locator('.dia:not(.oculto)')).toHaveCount(1);
});

test('los trayectos largos pueden ir en transporte público', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Villa Adriana', 41.9420, 12.7740, 1)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Editar viaje' }).click();
  await page.getByLabel('Para lo que no se hace andando').selectOption('publico');
  await page.getByRole('button', { name: 'Guardar' }).click();
  const dia1 = page.locator('.dia').first();
  await expect(dia1.locator('.parada', { hasText: 'Villa Adriana' }).locator('.tramo')).toHaveText('🚇 13 min · Metro A');
  await expect(dia1.getByRole('link', { name: /🚇 Ruta/ }).first()).toHaveAttribute('href', /travelmode=transit/);
  await expect.poll(async () => (await guardados(page))[0].movilidad).toBe('publico');
});

test('comer cerca enseña más sitios al pedirlo y mide la distancia también al hotel', async ({ page }) => {
  const sitios = Array.from({ length: 45 }, (_, i) => ({
    type: 'node', id: 100 + i, lat: 41.8902 + (i + 1) * 0.0002, lon: 12.4922, tags: { amenity: 'restaurant', name: `Trattoria ${i + 1}` },
  }));
  sitios.push({ type: 'node', id: 9, lat: 41.9031, lon: 12.4960, tags: { amenity: 'restaurant', name: 'Junto al Hotel' } });
  await sinRed(page, { horarios: sitios });
  await sembrar(page, [viaje({ hoteles: [{ nombre: 'Hotel Roma', lat: 41.9030, lon: 12.4960, desde: 1 }], lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.locator('.dia').first().getByRole('button', { name: '🍽️ Comer cerca' }).click();
  const dialogo = page.getByRole('dialog', { name: /Comer cerca/ });
  await expect(dialogo.getByText('Junto al Hotel')).toBeVisible();
  await expect(dialogo.locator('.hallazgo', { hasText: 'Junto al Hotel' })).toContainText(/a .* de Hotel Roma/);
  await expect(dialogo.locator('.hallazgo')).toHaveCount(40);
  await dialogo.getByRole('button', { name: 'Ver más (quedan 6)' }).click();
  await expect(dialogo.locator('.hallazgo')).toHaveCount(46);
  await expect(dialogo.getByRole('button', { name: /Ver más/ })).toHaveCount(0);
});

test('los popups se abren sin sacar el teclado, salvo el conversor', async ({ page }) => {
  await sinRed(page);
  await page.route('https://open.er-api.com/**', (r) => r.fulfill({ json: { result: 'success', rates: { CZK: 24.4 } } }));
  await sembrar(page, [viaje({ pais: 'CZ', lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Editar viaje' }).click();
  await expect(page.getByRole('heading', { name: 'Editar viaje' })).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Añadir', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Añadir lugares' })).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Conversor/ }).click();
  await expect(page.getByLabel(/\(CZK\)/)).toBeFocused();
});

test('avisa si llegas a un sitio antes de que abra, cuando cierra o justo antes de cerrar', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ fecha: '2026-12-10', lugares: [
    lugar('a', 'Coliseo', 41.8902, 12.4922, 1, { horario: '10:00-18:00', estancia: 120 }),
    lugar('b', 'Foro', 41.8925, 12.4853, 1, { horario: '09:00-11:30', estancia: 60 }),
    lugar('c', 'Panteón', 41.8986, 12.4769, 1, { horario: '09:00-19:00' }),
  ] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const dia1 = page.locator('.dia').first();
  // Si se llega antes de que abra, se espera: la visita empieza al abrir y lo de después se retrasa.
  await expect(dia1.locator('.parada', { hasText: 'Coliseo' }).locator('.horario')).toHaveText('⏳ Llegas a las 09:00 y abre a las 10:00: esperas 1 h 00');
  await expect(dia1.locator('.parada', { hasText: 'Coliseo' }).locator('.horas span')).toHaveText('🕐 10:00–12:00 · 2 h 00');
  await expect(dia1.locator('.parada', { hasText: 'Foro' }).locator('.horario')).toHaveText(/⚠ Llegas a las 12:\d\d y cierra a las 11:30/);
  await expect(dia1.locator('.parada', { hasText: 'Panteón' }).locator('.horario')).toHaveText('Ese día abre 09:00–19:00');
});

test('los lugares sin foto la buscan por el mapa y si no, por nombre en Wikidata en todos los idiomas', async ({ page }) => {
  await sinRed(page, { horarios: [
    { type: 'node', lat: 41.8996, lon: 12.4718, tags: { name: 'Bar del Fico', amenity: 'bar', image: 'https://commons.wikimedia.org/wiki/File:Bar_del_Fico_(Roma).jpg' } },
    { type: 'node', lat: 41.8961, lon: 12.4721, tags: { name: 'Da Enzo', amenity: 'restaurant', wikidata: 'Q123' } },
    // Una foto de otra web no se usa: no se puede pedir reducida.
    { type: 'node', lat: 41.9009, lon: 12.4833, tags: { name: 'Caffè Tazza', amenity: 'cafe', image: 'https://example.com/enorme.jpg' } },
  ] });
  const miniatura = (nombre) => `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${nombre}/330px-${nombre}`;
  // Si la imagen no carga, la miniatura se quita: se sirve una de 1 px.
  await page.route('https://upload.wikimedia.org/**', (route) => route.fulfill({ contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') }));
  await page.route('https://commons.wikimedia.org/**', (route) => route.fulfill({ json: { query: {
    normalized: [{ from: 'File:Bar del Fico (Roma).jpg', to: 'File:Bar del Fico (Roma).jpg' }],
    pages: [{ title: 'File:Bar del Fico (Roma).jpg', imageinfo: [{ mime: 'image/jpeg', thumburl: miniatura('Bar_del_Fico_(Roma).jpg') }] }],
  } } }));
  await page.route('https://www.wikidata.org/**', (route) => {
    const q = new URL(route.request().url()).searchParams;
    const json = (cuerpo) => route.fulfill({ json: cuerpo });
    if (q.get('titles')?.includes('Q123')) return json({ query: { pages: [{ title: 'Q123', pageimage: 'Da_Enzo.jpg', thumbnail: { source: miniatura('Da_Enzo.jpg') } }] } });
    // El puente está en Wikidata, pero se llama «Karlův most» solo en checo: hay que mirar todos los idiomas.
    if (q.get('gsrsearch')?.startsWith('Karlův most')) return json({ query: { pages: [{ title: 'Q194144', pageimage: 'Karluv_most.jpg', thumbnail: { source: miniatura('Karluv_most.jpg') } }] } });
    // Wikidata corta la búsqueda por pedirle demasiado: lo encontrado se queda y lo que falta se busca otro día.
    if (q.get('gsrsearch')?.startsWith('Hlava Franze Kafky')) return route.fulfill({ status: 429, body: 'You are making too many requests to the API.' });
    if (q.get('ids') === 'Q194144') return json({ entities: { Q194144: { labels: { es: { value: 'Puente de Carlos' }, en: { value: 'Charles Bridge' }, cs: { value: 'Karlův most' } } } } });
    return json({ entities: {}, query: { pages: [] } });
  });
  // El bar y el puente se buscaron con la búsqueda de antes (foto vacía); el restaurante es nuevo (sin buscar).
  await sembrar(page, [viaje({ lugares: [
    lugar('a', 'Bar del Fico', 41.8996, 12.4718, 1), lugar('b', 'Da Enzo', 41.8961, 12.4721, 1, { foto: undefined }),
    lugar('c', 'Caffè Tazza', 41.9009, 12.4833, 1), lugar('d', 'Karlův most', 41.902, 12.47, 1),
    lugar('e', 'Hlava Franze Kafky', 41.903, 12.471, 1),
  ] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await expect(page.getByRole('img', { name: 'Ver Bar del Fico en el mapa' })).toHaveAttribute('src', miniatura('Bar_del_Fico_(Roma).jpg').replace('330px', '250px'));
  await expect(page.getByRole('img', { name: 'Ver Da Enzo en el mapa' })).toHaveAttribute('src', miniatura('Da_Enzo.jpg').replace('330px', '250px'));
  await expect(page.getByRole('img', { name: 'Ver Karlův most en el mapa' })).toHaveAttribute('src', miniatura('Karluv_most.jpg').replace('330px', '250px'));
  await expect(page.getByRole('img', { name: 'Ver Caffè Tazza en el mapa' })).toHaveCount(0);
  const [v] = await guardados(page);
  expect(v.lugares.find((l) => l.id === 'a').autoria).toBe('https://commons.wikimedia.org/wiki/File:Bar_del_Fico_(Roma).jpg');
  // Lo que no se pudo buscar no cuenta como mirado: se vuelve a intentar al abrir el viaje.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('rumbo-fotos-4') ?? '[]')), { timeout: 15000 }).toEqual(expect.arrayContaining(['a', 'b', 'c', 'd']));
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rumbo-fotos-4')))).not.toContain('e');
});

test('descarga el mapa, las rutas y las fotos para usar el viaje sin conexión', async ({ page }) => {
  await sinRed(page);
  const OFM = 'https://tiles.openfreemap.org';
  await page.route(`${OFM}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith('/styles/')) {
      return route.fulfill({ json: { version: 8, sources: { openmaptiles: { type: 'vector', url: `${OFM}/planet` } }, sprite: `${OFM}/sprites/x/ofm`,
        glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf`, layers: [{ id: 'fondo', type: 'background', layout: {}, paint: {} }] } });
    }
    if (pathname === '/planet') return route.fulfill({ json: { tilejson: '3.0.0', tiles: [`${OFM}/planet/v1/{z}/{x}/{y}.pbf`] } });
    return route.fulfill({ body: '' });
  });
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const boton = page.getByRole('button', { name: /Sin conexión/ });
  await expect(boton).toContainText('Descarga el mapa, las rutas y las fotos');
  await boton.click();
  await expect(page.getByRole('button', { name: /Sin conexión/ })).toContainText('✅ Listo', { timeout: 20000 });
  const guardados = await page.evaluate(async () => (await (await caches.open('rumbo-mapas')).keys()).map((r) => r.url));
  expect(guardados.filter((u) => /\/planet\/v1\/16\//.test(u)).length).toBeGreaterThan(10);
  expect(guardados).toContain(`${OFM}/styles/dark?`);
  // Si cambian los lugares, pide volver a descargar.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Quitar Panteón' }).click();
  await expect(page.getByRole('button', { name: /Sin conexión/ })).toContainText('Hay cambios: vuelve a descargarlo');
});

test('la página no se amplía con los dedos, el mapa sí', async ({ page }) => {
  await sinRed(page);
  await page.goto('/');
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /maximum-scale=1, user-scalable=no/);
  const bloqueado = (dentroDelMapa) => page.evaluate((dentro) => {
    const sitio = document.createElement('div');
    if (dentro) sitio.className = 'maplibregl-map';
    document.body.append(sitio);
    const gesto = new Event('gesturestart', { bubbles: true, cancelable: true });
    sitio.dispatchEvent(gesto);
    sitio.remove();
    return gesto.defaultPrevented;
  }, dentroDelMapa);
  expect(await bloqueado(false)).toBe(true);
  expect(await bloqueado(true)).toBe(false);
});

test('con el teclado abierto no se enseña la barra de abajo', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ consejos: [{ tipo: 'comida', texto: 'Supplì en Trastevere' }] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: /Notas y consejos/ }).click();
  const barra = page.getByRole('button', { name: '+ Consejo' });
  await expect(barra).toBeVisible();
  await page.evaluate(() => document.documentElement.classList.add('con-teclado'));
  await expect(barra).toBeHidden();
  await page.evaluate(() => document.documentElement.classList.remove('con-teclado'));
  await expect(barra).toBeVisible();
});

test('los viajes borrados van a la papelera una semana y se pueden recuperar', async ({ page }) => {
  await sinRed(page);
  page.on('dialog', (d) => d.accept());
  await sembrar(page, [viaje(), viaje({ id: 'lis', nombre: 'Lisboa', destino: 'Lisboa, Portugal', pais: 'PT' })]);
  // Uno que lleva ocho días en la papelera se borra del todo al abrir la app.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('papelera')) return;
    localStorage.setItem('rumbo-papelera', JSON.stringify([{ viaje: { id: 'viejo', nombre: 'Oporto', destino: 'Oporto', dias: 2, lugares: [] }, borrado: Date.now() - 8 * 864e5 }]));
    sessionStorage.setItem('papelera', '1');
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('rumbo-papelera')).length)).toBe(0);
  await expect(page.getByRole('button', { name: /Papelera/ })).toHaveCount(0);

  // Borrar desde dentro del viaje vuelve a la portada; «Deshacer» lo recupera al momento.
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Borrar viaje' }).click();
  await expect(page.getByRole('heading', { name: 'Rumbo' })).toBeVisible();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.getByText('Roma', { exact: true })).toBeVisible();

  // Desde la papelera se recupera o se borra para siempre.
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Borrar viaje' }).click();
  await page.getByRole('button', { name: '🗑️ Papelera (1)' }).click();
  const hoja = page.getByRole('dialog', { name: /Papelera/ });
  await expect(hoja).toContainText('Roma, Italia · se borra del todo en 7 días');
  await hoja.getByRole('button', { name: 'Recuperar' }).click();
  await expect(hoja).toBeHidden();
  expect((await guardados(page)).map((v) => v.nombre).sort()).toEqual(['Lisboa', 'Roma']);
  await page.getByText('Lisboa', { exact: true }).click();
  await page.getByRole('button', { name: 'Borrar viaje' }).click();
  await page.getByRole('button', { name: '🗑️ Papelera (1)' }).click();
  await hoja.getByRole('button', { name: 'Borrar ya' }).click();
  await expect(hoja).toBeHidden();
  await expect(page.getByRole('button', { name: /Papelera/ })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rumbo-papelera')))).toEqual([]);
});

test('un viaje compartido solo se borra de la nube cuando lo borran todos', async ({ browser }) => {
  const falsa = nubeFalsa();
  const [movilA, movilB] = await Promise.all([browser.newContext(), browser.newContext()]);
  await falsa.instalar(movilA);
  await falsa.instalar(movilB);
  const a = await movilA.newPage();
  const b = await movilB.newPage();
  await sinRed(a, { nube: true });
  await sinRed(b, { nube: true });
  a.on('dialog', (d) => d.accept());
  b.on('dialog', (d) => d.accept());
  await a.addInitScript(() => { navigator.share = async ({ url }) => { window.compartido = url; }; });
  await sembrar(a, [viaje()]);
  await a.goto('/');
  await a.getByText('Roma', { exact: true }).click();
  await a.getByRole('button', { name: 'Compartir viaje' }).click();
  await a.getByRole('button', { name: 'Enviar enlace' }).click();
  await a.keyboard.press('Escape');
  const url = await a.waitForFunction(() => window.compartido).then((h) => h.jsonValue());
  await b.goto(url);
  await expect(b.getByText(/☁️ compartido/)).toBeVisible();
  await expect.poll(() => falsa.miembros.get('prueba0001')?.size).toBe(2);

  // A lo borra del todo: B sigue teniéndolo, así que sigue en la nube.
  await a.getByRole('button', { name: 'Borrar viaje' }).click();
  await a.getByRole('button', { name: '🗑️ Papelera (1)' }).click();
  await expect(a.getByRole('dialog', { name: /Papelera/ })).toContainText('☁️ compartido');
  await a.getByRole('button', { name: 'Borrar ya' }).click();
  await expect.poll(() => falsa.miembros.get('prueba0001')?.size).toBe(1);
  expect(falsa.viajes.has('prueba0001')).toBe(true);

  // B también: ya no lo tiene nadie y se borra de la nube.
  await b.getByRole('button', { name: 'Borrar viaje' }).click();
  await b.getByRole('button', { name: '🗑️ Papelera (1)' }).click();
  await b.getByRole('button', { name: 'Borrar ya' }).click();
  await expect.poll(() => falsa.viajes.has('prueba0001')).toBe(false);
  await movilA.close();
  await movilB.close();
});

test('si un viaje compartido ya no está en la nube, queda como copia propia', async ({ browser }) => {
  const falsa = nubeFalsa();
  const movil = await browser.newContext();
  await falsa.instalar(movil);
  const page = await movil.newPage();
  await sinRed(page, { nube: true });
  await sembrar(page, [viaje({ nube: { id: 'borrado00000001', version: 3, pendiente: false } })]);
  await page.goto('/');
  await expect(page.getByText('«Roma» ya no está compartido: lo borraron los demás. Tu copia sigue aquí.')).toBeVisible();
  await expect.poll(async () => (await guardados(page))[0].nube).toBeNull();
  await movil.close();
});

test('la barra de abajo de una hoja queda encima de lo que pasa por debajo', async ({ page }) => {
  await sinRed(page);
  await page.goto('/');
  const capas = await page.evaluate(() => {
    const pie = document.querySelector('#dlg-ideas .pie');
    const ver = Object.assign(document.createElement('a'), { className: 'ver' });
    document.getElementById('ideas').append(ver);
    const z = (e) => Number(getComputedStyle(e).zIndex) || 0;
    return { pie: z(pie), ver: z(ver) };
  });
  expect(capas.pie).toBeGreaterThan(capas.ver);
});

test('tras cambiar un viaje compartido se pide avisar a los demás, y se ofrece recibir avisos', async ({ browser }) => {
  const falsa = nubeFalsa();
  const [movilA, movilB] = await Promise.all([browser.newContext(), browser.newContext()]);
  await falsa.instalar(movilA);
  await falsa.instalar(movilB);
  const a = await movilA.newPage();
  const b = await movilB.newPage();
  await sinRed(a, { nube: true });
  await sinRed(b, { nube: true, avisos: true });
  a.on('dialog', (d) => d.accept());
  b.on('dialog', (d) => d.accept());
  await a.addInitScript(() => { navigator.share = async ({ url }) => { window.compartido = url; }; });
  // Un móvil que aún no ha decidido sobre los avisos (Chromium sin pantalla en Linux los da por bloqueados).
  await b.addInitScript(() => Object.defineProperty(Notification, 'permission', { get: () => 'default', configurable: true }));
  await sembrar(a, [viaje()]);
  await a.goto('/');
  await a.getByText('Roma', { exact: true }).click();
  await a.getByRole('button', { name: 'Compartir viaje' }).click();
  await a.getByRole('button', { name: 'Enviar enlace' }).click();
  await a.keyboard.press('Escape');
  const url = await a.waitForFunction(() => window.compartido).then((h) => h.jsonValue());
  await b.goto(url);
  await expect(b.getByText(/☁️ compartido/)).toBeVisible();

  // Con un viaje compartido, la app pregunta por los avisos una sola vez.
  expect(await b.evaluate(() => Notification.permission)).toBe('default');
  const pregunta = b.getByRole('dialog', { name: /¿Te aviso de los cambios\?/ });
  await expect(pregunta).toBeVisible();
  // Se cierra sin responder: aun así, no vuelve a preguntar.
  await b.keyboard.press('Escape');
  await expect(pregunta).toBeHidden();
  await b.reload();
  await expect(b.getByRole('heading', { name: 'Rumbo' })).toBeVisible();
  await b.waitForTimeout(1600);
  await expect(pregunta).toBeHidden();
  await b.getByText('Roma', { exact: true }).click();

  // B cambia algo y, al salir de la app, se pide el aviso para los demás.
  const antes = falsa.avisos.length;
  await b.getByRole('button', { name: /Notas y consejos/ }).click();
  await b.getByRole('button', { name: '+ Consejo' }).click();
  await b.getByLabel('Consejo', { exact: true }).fill('Supplì en Trastevere');
  await b.getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(() => falsa.viajes.get('prueba0001').version).toBe(2);
  expect(falsa.avisos.length).toBe(antes);
  await b.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => falsa.avisos.length).toBe(antes + 1);
  expect(falsa.avisos.at(-1)).toMatchObject({ viaje: 'prueba0001', dispositivo: expect.stringMatching(/^[0-9a-f-]{36}$/) });

  // En Ajustes está el apartado de avisos.
  await a.getByRole('button', { name: '‹ Viajes' }).click();
  await a.getByRole('button', { name: 'Ajustes' }).click();
  await expect(a.getByRole('group', { name: 'Avisos' })).toContainText(/centro de notificaciones|bloqueados|no permite/);
  await movilA.close();
  await movilB.close();
});

test('un viaje compartido por enlace se puede añadir en otro móvil', async ({ page, browser }) => {
  await sinRed(page);
  await page.addInitScript(() => { navigator.share = async ({ url }) => { window.compartido = url; }; });
  await sembrar(page, [viaje({ consejos: [{ tipo: 'comida', texto: 'Supplì en Trastevere' }], lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Compartir viaje' }).click();
  await page.getByRole('button', { name: 'Enviar enlace' }).click();
  await page.keyboard.press('Escape');
  const url = await page.waitForFunction(() => window.compartido).then((h) => h.jsonValue());
  expect(url).toMatch(/#viaje=[\w-]+$/);

  const otro = await browser.newPage();
  await sinRed(otro);
  otro.on('dialog', (d) => d.accept());
  await otro.goto(url);
  await expect(otro.getByRole('heading', { name: 'Roma' })).toBeVisible();
  await expect(otro.getByRole('button', { name: /Notas y consejos.*1 consejo/ })).toBeVisible();
  await expect(otro.getByRole('link', { name: 'Coliseo' })).toBeVisible();
  expect(new URL(otro.url()).hash).toBe('');
});

test('lo compartido desde otra app abre el formulario de lugares', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje(), viaje({ id: 'lis', nombre: 'Lisboa', destino: 'Lisboa, Portugal', pais: 'PT' })]);
  const texto = 'Lo mejor de Lisboa\n📍 Miradouro da Graça\n📍 Time Out Market https://www.instagram.com/reel/abc';
  await page.goto(`/?compartir&${new URLSearchParams({ texto })}`);
  await page.getByRole('dialog').getByRole('button', { name: /Lisboa/ }).click();
  await page.getByRole('button', { name: /Buscar lugares/ }).click();
  await expect(page.getByRole('heading', { name: 'Añadir lugares' })).toBeVisible();
  await expect(page.getByLabel('Enlace del reel o TikTok (opcional)')).toHaveValue('https://www.instagram.com/reel/abc');
  await expect(page.getByLabel('Texto de la publicación')).toHaveValue(/📍 Miradouro da Graça/);
  await expect(page.locator('h1')).toHaveText('Lisboa');
});

// Playwright no intercepta las peticiones del propio service worker: se sirve una copia cuyo sw.js se puede cambiar.
async function copiaServida() {
  const dir = await mkdtemp(join(tmpdir(), 'rumbo-'));
  for (const f of await readdir('.')) if (/\.(html|js|css|webmanifest|png)$/.test(f)) await cp(f, join(dir, f));
  const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
  const servidor = createServer(async (req, res) => {
    const ruta = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
    try {
      const cuerpo = await readFile(join(dir, ruta));
      res.writeHead(200, { 'content-type': tipos[extname(ruta)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(cuerpo);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => { servidor.listen(0, r); });
  const original = await readFile('sw.js', 'utf8');
  return {
    url: `http://localhost:${servidor.address().port}/`,
    // Sin maplibre en la lista: la prueba no debe depender de unpkg.
    version: (n) => writeFile(join(dir, 'sw.js'), original.replace(/rumbo-\d+/, `rumbo-${n}`).replace(/, `\$\{MAPLIBRE\}[^`]+`/g, '')),
    cerrar: () => new Promise((r) => { servidor.close(r); }),
  };
}

test('avisa de una versión nueva y la aplica sin reinstalar', async ({ browser }) => {
  const copia = await copiaServida();
  const contexto = await browser.newContext({ serviceWorkers: 'allow' });
  const page = await contexto.newPage();
  await sinRed(page);
  try {
    await copia.version(6);
    await page.goto(copia.url);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await expect(page.locator('#actualizacion')).toBeHidden();

    await copia.version(7);
    await page.getByRole('button', { name: 'Ajustes' }).click();
    await page.getByRole('button', { name: 'Buscar actualizaciones' }).click();
    await expect(page.getByText('Hay una versión nueva de Rumbo.')).toBeVisible();
    await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Actualizar' }).click()]);
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(['rumbo-7']);
    await expect(page.locator('#actualizacion')).toBeHidden();

    await page.getByRole('button', { name: 'Ajustes' }).click();
    await expect(page.getByText('Versión 7')).toBeVisible();
  } finally {
    await contexto.close();
    await copia.cerrar();
  }
});

test('un día se puede ocultar y volver a mostrar', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 2)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const dia1 = page.locator('.dia').first();
  await expect(dia1).toContainText('Coliseo');
  await page.getByRole('button', { name: 'Ocultar el día 1' }).click();
  await expect(dia1).toContainText('Oculto · 1 lugar');
  await expect(dia1).not.toContainText('Coliseo');
  await expect(page.locator('.dia').nth(1)).toContainText('Panteón');
  expect((await guardados(page))[0].ocultos).toEqual([1]);

  await page.reload();
  await page.getByText('Roma', { exact: true }).click();
  await expect(page.locator('.dia').first()).toContainText('Oculto');
  await page.getByRole('button', { name: 'Mostrar el día 1' }).click();
  await expect(page.locator('.dia').first()).toContainText('Coliseo');
  expect((await guardados(page))[0].ocultos).toEqual([]);
});

test('el botón Ir y el selector de día miden lo mismo', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const fila = page.locator('.parada', { hasText: 'Coliseo' }).locator('.fila');
  const ir = await fila.getByRole('link', { name: 'Ir' }).boundingBox();
  const selector = await fila.locator('select').boundingBox();
  expect(selector.height).toBe(ir.height);
  expect(await fila.locator('select').evaluate((e) => getComputedStyle(e).appearance)).toBe('none');
});

test('el botón de atrás del navegador vuelve a la pantalla anterior', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ consejos: [{ tipo: 'comida', texto: 'Supplì' }] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: /Notas y consejos/ }).click();
  await expect(page.getByRole('heading', { name: 'Notas y consejos' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Roma' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Rumbo' })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Roma' })).toBeVisible();
  // El botón ‹ de la app hace lo mismo y no apila pantallas.
  await page.getByRole('button', { name: '‹ Viajes' }).click();
  await expect(page.getByRole('heading', { name: 'Rumbo' })).toBeVisible();
});

// Toques reales por CDP: Playwright no tiene un gesto de deslizar.
async function deslizar(page, desde, hasta, pasos = 8) {
  const cdp = await page.context().newCDPSession(page);
  const tocar = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: 400 }] });
  await tocar('touchStart', desde);
  for (let i = 1; i <= pasos; i++) await tocar('touchMove', desde + ((hasta - desde) * i) / pasos);
  await tocar('touchEnd', hasta);
}

test.describe('instalada en el móvil', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('deslizar desde el borde izquierdo va atrás', async ({ page }) => {
    await sinRed(page);
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await sembrar(page, [viaje()]);
    await page.goto('/');
    await page.getByText('Roma', { exact: true }).click();
    await page.getByRole('button', { name: /Notas y consejos/ }).click();

    // Un deslizamiento corto no cuenta, aunque sea rápido.
    await deslizar(page, 5, 35);
    await page.waitForTimeout(300);
    await expect(page.getByRole('heading', { name: 'Notas y consejos' })).toBeVisible();
    // Empezar lejos del borde tampoco.
    await deslizar(page, 150, 380);
    await page.waitForTimeout(300);
    await expect(page.getByRole('heading', { name: 'Notas y consejos' })).toBeVisible();

    await deslizar(page, 5, 300);
    await expect(page.getByRole('heading', { name: 'Roma' })).toBeVisible();
    await deslizar(page, 5, 300);
    await expect(page.getByRole('heading', { name: 'Rumbo' })).toBeVisible();
    await expect(page.locator('#vista')).toHaveAttribute('style', /transform: none|^$|transform: ;/);
  });

  // Los iPhone nuevos también van atrás solos con ese gesto: sumado al de Rumbo, se acababa en la portada.
  for (const [cuando, espera] of [['después', 600], ['antes', 0]]) {
    test(`si el sistema también va atrás (${cuando} que Rumbo), solo se retrocede una vez`, async ({ page }) => {
      await sinRed(page);
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
      await sembrar(page, [viaje()]);
      await page.goto('/');
      await page.getByText('Roma', { exact: true }).click();
      await page.getByRole('button', { name: /Notas y consejos/ }).click();
      await deslizar(page, 5, 300);
      await page.waitForTimeout(espera);
      await page.evaluate(() => history.back());
      await page.waitForTimeout(500);
      await expect(page.getByRole('heading', { name: 'Roma', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Compartir viaje' }).tap();
      await expect(page.locator('#dlg-compartir')).toBeVisible();
      await page.waitForTimeout(300);
      await expect(page.getByRole('heading', { name: 'Roma', exact: true })).toBeVisible();
      // Desde entonces manda el gesto del sistema: el de Rumbo ya no mueve la pantalla (si no, queda un hueco entre las dos).
      expect(await page.evaluate(() => localStorage.getItem('rumbo-gesto-nativo'))).toBe('1');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /Notas y consejos/ }).click();
      await deslizar(page, 5, 300);
      await page.waitForTimeout(300);
      await expect(page.getByRole('heading', { name: 'Notas y consejos' })).toBeVisible();
      await page.evaluate(() => history.back());
      await expect(page.getByRole('heading', { name: 'Roma', exact: true })).toBeVisible();
      // Y el botón ‹ sigue llevando a la portada.
      await page.getByRole('button', { name: '‹ Viajes' }).click();
      await expect(page.getByRole('heading', { name: 'Rumbo' })).toBeVisible();
    });
  }
});

test('volver a compartir un viaje actualiza la copia de la otra persona', async ({ page, browser }) => {
  await sinRed(page);
  await page.addInitScript(() => { navigator.share = async ({ url }) => { window.compartido = url; }; });
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1)] })]);
  const compartir = async () => {
    await page.evaluate(() => { window.compartido = null; });
    await page.getByRole('button', { name: 'Compartir viaje' }).click();
    await page.getByRole('button', { name: 'Enviar enlace' }).click();
    await page.keyboard.press('Escape');
    return page.waitForFunction(() => window.compartido).then((h) => h.jsonValue());
  };
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const primero = await compartir();

  const otro = await browser.newPage();
  await sinRed(otro);
  const preguntas = [];
  otro.on('dialog', (d) => { preguntas.push(d.message()); d.accept(); });
  await otro.goto(primero);
  await expect(otro.getByRole('heading', { name: 'Roma' })).toBeVisible();

  // Quien lo compartió añade un consejo y vuelve a mandar el enlace.
  await page.getByRole('button', { name: /Notas y consejos/ }).click();
  await page.getByRole('button', { name: '+ Consejo' }).click();
  await page.getByLabel('Consejo', { exact: true }).fill('Reservar el Coliseo con antelación');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('button', { name: '‹ Roma' }).click();
  const segundo = await compartir();

  await otro.goto(segundo);
  await expect(otro.getByRole('button', { name: /Notas y consejos.*1 consejo/ })).toBeVisible();
  expect(preguntas.at(-1)).toContain('Ya tienes «Roma»');
  expect((await guardados(otro)).length).toBe(1);
});

test('por defecto los lugares y las rutas se abren en Google Maps', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await expect(page.getByRole('link', { name: 'Coliseo' })).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\//);
  await expect(page.locator('a.ruta').first()).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/dir\//);
  await page.getByRole('button', { name: '‹ Viajes' }).click();
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await expect(page.getByLabel('Abrir lugares y rutas en')).toHaveValue('google');
});

test('un reel se puede guardar como consejo con su enlace', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje()]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Añadir', exact: true }).click();
  await page.getByLabel('Enlace del reel o TikTok (opcional)').fill('https://www.tiktok.com/@roma/video/123');
  await page.getByLabel('Texto de la publicación').fill('Dónde comer barato en Roma: supplì en Trastevere');
  await page.getByRole('button', { name: 'Guardar como consejo' }).click();

  await expect(page.getByRole('heading', { name: 'Nuevo consejo' })).toBeVisible();
  await expect(page.getByLabel('Consejo', { exact: true })).toHaveValue('Dónde comer barato en Roma: supplì en Trastevere');
  await expect(page.getByLabel('Enlace del vídeo (opcional)')).toHaveValue('https://www.tiktok.com/@roma/video/123');
  await page.getByLabel('Tipo').selectOption('comida');
  await page.getByRole('button', { name: 'Guardar' }).click();

  await page.getByRole('button', { name: /Notas y consejos/ }).click();
  await expect(page.getByRole('link', { name: '▶ Ver vídeo' })).toHaveAttribute('href', 'https://www.tiktok.com/@roma/video/123');
  expect((await guardados(page))[0].consejos[0]).toMatchObject({ tipo: 'comida', enlace: 'https://www.tiktok.com/@roma/video/123' });
});

test('lo compartido se puede guardar como nota de un sitio del viaje', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1)] })]);
  await page.goto(`/?compartir&${new URLSearchParams({ texto: 'Entrad por la puerta de Via Sacra, hay menos cola https://www.tiktok.com/@roma/video/9' })}`);
  await page.getByRole('button', { name: /Nota de un sitio/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Coliseo/ }).click();
  await expect(page.getByRole('heading', { name: 'Nota de Coliseo' })).toBeVisible();
  await expect(page.locator('#form-nota textarea')).toHaveValue(/Via Sacra[\s\S]*tiktok\.com/);
  await page.locator('#form-nota').getByRole('button', { name: 'Guardar' }).click();
  const coliseo = (await guardados(page))[0].lugares.find((l) => l.id === 'a');
  expect(coliseo.nota).toContain('Via Sacra');
  expect(coliseo.enlace).toBe('https://www.tiktok.com/@roma/video/9');
  await expect(page.locator('.parada', { hasText: 'Coliseo' }).getByRole('link', { name: 'Vídeo' })).toBeVisible();
});

test('los lugares tienen categoría y se puede filtrar por ella', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Trattoria Da Enzo', 41.8886, 12.4772, 1), lugar('c', 'Museos Vaticanos', 41.9065, 12.4536, 2)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Categoría de Trattoria Da Enzo: Restaurantes' })).toBeVisible();

  await page.getByRole('button', { name: '🍽️ Restaurantes', exact: true }).click();
  await expect(page.locator('.parada', { hasText: 'Trattoria' })).toBeVisible();
  await expect(page.locator('.parada', { hasText: 'Coliseo' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Todos' }).click();
  await expect(page.locator('.parada', { hasText: 'Coliseo' })).toBeVisible();

  await page.getByRole('button', { name: 'Categoría de Coliseo: Monumentos' }).click();
  await page.getByRole('button', { name: '🌄 Miradores' }).click();
  await expect(page.getByRole('button', { name: 'Categoría de Coliseo: Miradores' })).toBeVisible();
  expect((await guardados(page))[0].lugares.find((l) => l.id === 'a').tipo).toBe('mirador');
});

test('busca dónde comer cerca de la ruta y lo mete entre las paradas', async ({ page }) => {
  await sinRed(page, { horarios: [
    { type: 'node', id: 1, lat: 41.8912, lon: 12.4890, tags: { amenity: 'restaurant', name: 'Osteria del Foro', cuisine: 'italian;pizza', opening_hours: '12:00-23:00' } },
    { type: 'node', id: 2, lat: 41.8990, lon: 12.4780, tags: { amenity: 'cafe', name: 'Tazza Doro', opening_hours: '07:00-20:00' } },
    { type: 'node', id: 3, lat: 41.9500, lon: 12.6000, tags: { amenity: 'bar', name: 'Bar Lontano' } },
  ] });
  await sembrar(page, [viaje({ fecha: hoy, lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1)] })]);
  await page.goto('/');
  await page.locator('.dia').first().getByRole('button', { name: '🍽️ Comer cerca' }).click();
  const dialogo = page.getByRole('dialog', { name: /Comer cerca/ });
  await expect(dialogo.getByText('Osteria del Foro')).toBeVisible();
  await expect(dialogo.getByText(/italiana, pizza · a .* de Coliseo · abre 12:00–23:00/)).toBeVisible();
  await expect(dialogo.getByRole('link', { name: /Opiniones y fotos/ }).first()).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/search\/.*Osteria/);
  // El buscador tolera erratas y busca también por tipo de cocina.
  await dialogo.getByLabel('Buscar entre los sitios').fill('piza');
  await expect(dialogo.getByText('Osteria del Foro')).toBeVisible();
  await dialogo.getByLabel('Buscar entre los sitios').fill('sushi');
  await expect(dialogo.getByText('Ningún sitio se parece a eso.')).toBeVisible();
  await dialogo.getByLabel('Buscar entre los sitios').fill('');
  await dialogo.getByText('Osteria del Foro').click();
  await dialogo.getByRole('button', { name: 'Añadir a la ruta' }).click();
  // Queda entre el Coliseo y el Panteón, que es donde menos se desvía.
  await expect.poll(async () => (await guardados(page))[0].lugares.map((l) => l.nombre)).toEqual(['Coliseo', 'Osteria del Foro', 'Panteón']);
  const osteria = (await guardados(page))[0].lugares[1];
  expect(osteria).toMatchObject({ dia: 1, tipo: 'comida', horario: '12:00-23:00' });
});

test('organizar pregunta si todo el viaje o solo el orden de cada día', async ({ page }) => {
  await sinRed(page);
  // El día 1 está desordenado y el Vaticano, lejos, está en el día 1 aunque encajaría mejor en otro.
  await sembrar(page, [viaje({ lugares: [
    lugar('c', 'Panteón', 41.8986, 12.4769, 1), lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Foro Romano', 41.8925, 12.4853, 1),
    lugar('v', 'Museos Vaticanos', 41.9065, 12.4536, 2)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Organizar' }).click();
  await expect(page.getByRole('button', { name: /Todo el viaje/ })).toBeVisible();
  await page.getByRole('button', { name: /Cada día por separado/ }).click();
  await expect.poll(async () => (await guardados(page))[0].lugares.map((l) => `${l.id}${l.dia}`).filter((x) => x.endsWith('1')).join())
    .toMatch(/^(a1,b1,c1|c1,b1,a1)$/);
  const tras = (await guardados(page))[0].lugares;
  expect(tras.find((l) => l.id === 'v').dia).toBe(2);
});

test('cada parada muestra su hora y avisa de cuándo toca comer', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ dias: 1, lugares: [
    lugar('a', 'Museos Vaticanos', 41.9065, 12.4536, 1), lugar('b', 'Castel Sant Angelo', 41.9031, 12.4663, 1, { tipo: 'monumento' })] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const vaticano = page.locator('.parada', { hasText: 'Museos Vaticanos' });
  await expect(vaticano.locator('.horas span')).toHaveText('🕐 09:00–11:00 · 2 h 00');
  // Es un selector nativo: en el móvil abre la rueda.
  await vaticano.getByLabel('Tiempo en Museos Vaticanos').selectOption('180');
  await expect(vaticano.locator('.horas span')).toHaveText('🕐 09:00–12:00 · 3 h 00');
  await expect(page.locator('.aviso-comida').first()).toContainText('hora de comer cerca de Castel Sant Angelo');
  expect((await guardados(page))[0].lugares[0].estancia).toBe(180);
});

test('las hojas de opciones se cierran tocando fuera', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: /Categoría de Coliseo/ }).click();
  await expect(page.locator('#dlg-elegir')).toBeVisible();
  await page.mouse.click(20, 20);
  await expect(page.locator('#dlg-elegir')).toBeHidden();
  expect((await guardados(page))[0].lugares[0].tipo).toBe('monumento');
});

// Supabase de mentira para dos móviles: las tres funciones de viajes y los avisos de Realtime entre ellos.
function nubeFalsa() {
  const viajes = new Map();
  const salas = new Map();
  const presencias = new Map();
  const miembros = new Map();
  const avisos = [];
  let n = 0;
  const instalar = async (contexto) => {
    await contexto.route('https://centngtgakviminnkkva.supabase.co/functions/v1/rumbo-avisos', (route) => {
      if (route.request().method() === 'POST') avisos.push(route.request().postDataJSON());
      return route.fulfill({ json: route.request().method() === 'GET' ? { publica: 'BFalsa' } : { enviados: 1 } });
    });
    await contexto.route('https://centngtgakviminnkkva.supabase.co/rest/v1/rpc/*', (route) => {
      const funcion = route.request().url().split('/').at(-1);
      const p = route.request().postDataJSON();
      if (funcion === 'crear_viaje') {
        const id = `prueba${String(++n).padStart(4, '0')}`;
        viajes.set(id, { datos: p.p_datos, version: 1 });
        return route.fulfill({ json: id });
      }
      if (funcion === 'unirse_viaje') {
        if (viajes.has(p.p_id)) miembros.set(p.p_id, new Set([...(miembros.get(p.p_id) ?? []), p.p_dispositivo]));
        return route.fulfill({ status: 204, body: '' });
      }
      if (funcion === 'dejar_viaje') {
        miembros.get(p.p_id)?.delete(p.p_dispositivo);
        if (miembros.get(p.p_id)?.size) return route.fulfill({ json: false });
        return route.fulfill({ json: viajes.delete(p.p_id) });
      }
      const v = viajes.get(p.p_id);
      if (funcion === 'leer_viaje') return route.fulfill({ json: v ? [structuredClone(v)] : [] });
      if (!v || v.version !== p.p_version) return route.fulfill({ json: null });
      Object.assign(v, { datos: p.p_datos, version: v.version + 1 });
      return route.fulfill({ json: v.version });
    });
    await contexto.routeWebSocket(/supabase\.co\/realtime/, (ws) => {
      const claves = new Map();
      const atodos = (topic, event, payload) => { for (const otro of salas.get(topic) ?? []) otro.send(JSON.stringify({ topic, event, payload })); };
      const salir = (topic) => {
        const clave = claves.get(topic);
        const meta = presencias.get(topic)?.get(clave);
        if (!meta) return;
        presencias.get(topic).delete(clave);
        atodos(topic, 'presence_diff', { joins: {}, leaves: { [clave]: { metas: [meta] } } });
      };
      ws.onMessage((mensaje) => {
        const { topic, event, payload, ref } = JSON.parse(mensaje);
        if (event === 'phx_join') {
          if (!salas.has(topic)) salas.set(topic, new Set());
          if (!presencias.has(topic)) presencias.set(topic, new Map());
          salas.get(topic).add(ws);
          claves.set(topic, payload.config.presence.key);
          ws.send(JSON.stringify({ topic, event: 'phx_reply', payload: { status: 'ok', response: {} }, ref }));
          ws.send(JSON.stringify({ topic, event: 'presence_state', payload: Object.fromEntries([...presencias.get(topic)].map(([c, m]) => [c, { metas: [m] }])) }));
        }
        if (event === 'broadcast') {
          for (const otro of salas.get(topic) ?? []) if (otro !== ws) otro.send(JSON.stringify({ topic, event, payload }));
        }
        if (event === 'presence' && payload.event === 'track') {
          presencias.get(topic).set(claves.get(topic), payload.payload);
          atodos(topic, 'presence_diff', { joins: { [claves.get(topic)]: { metas: [payload.payload] } }, leaves: {} });
        }
        if (event === 'presence' && payload.event === 'untrack') salir(topic);
      });
      ws.onClose(() => { for (const topic of claves.keys()) { salir(topic); salas.get(topic)?.delete(ws); } });
    });
  };
  return { viajes, miembros, avisos, instalar };
}

test('un viaje compartido se sincroniza solo entre dos móviles', async ({ browser }) => {
  const falsa = nubeFalsa();
  const [movilA, movilB] = await Promise.all([browser.newContext(), browser.newContext()]);
  await falsa.instalar(movilA);
  await falsa.instalar(movilB);
  const a = await movilA.newPage();
  const b = await movilB.newPage();
  await sinRed(a, { nube: true });
  await sinRed(b, { nube: true });

  a.on('dialog', (d) => d.accept());
  b.on('dialog', (d) => d.accept());
  await a.addInitScript(() => { navigator.share = async ({ url }) => { window.compartido = url; }; });
  await sembrar(a, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1)] })]);

  await a.goto('/');
  await a.getByText('Roma', { exact: true }).click();
  await a.getByRole('button', { name: 'Compartir viaje' }).click();
  await a.getByRole('button', { name: 'Enviar enlace' }).click();
  await a.keyboard.press('Escape');
  const url = await a.waitForFunction(() => window.compartido).then((h) => h.jsonValue());
  expect(url).toMatch(/\/#v=prueba0001$/);
  await expect(a.getByText('Roma, Italia · 2 días · ☁️ compartido')).toBeVisible();

  await b.goto(url);
  await expect(b.getByRole('heading', { name: 'Roma' })).toBeVisible();
  await expect(b.getByText(/☁️ compartido/)).toBeVisible();

  // B añade un consejo y A lo ve sin recargar.
  await b.getByRole('button', { name: /Notas y consejos/ }).click();
  await b.getByRole('button', { name: '+ Consejo' }).click();
  await b.getByLabel('Consejo', { exact: true }).fill('Supplì en Trastevere');
  await b.getByRole('button', { name: 'Guardar' }).click();
  await expect(a.getByRole('button', { name: /Notas y consejos.*1 consejo/ })).toBeVisible({ timeout: 10000 });
  expect(falsa.viajes.get('prueba0001').version).toBe(2);

  // A quita una parada y desaparece también en B.
  await b.getByRole('button', { name: '‹ Roma' }).click();
  await a.getByRole('button', { name: 'Quitar Coliseo' }).click();
  await expect(b.locator('.parada', { hasText: 'Coliseo' })).toHaveCount(0, { timeout: 10000 });
  await expect(b.locator('.parada', { hasText: 'Panteón' })).toBeVisible();

  // Ocultar un día es cosa de cada móvil: no se comparte.
  await a.getByRole('button', { name: 'Ocultar el día 1' }).click();
  await b.waitForTimeout(2500);
  await expect(b.locator('.dia').first()).not.toContainText('Oculto');
  await movilA.close();
  await movilB.close();
});

test('sin conexión con la nube, compartir usa el enlace largo', async ({ page }) => {
  await sinRed(page);
  await page.addInitScript(() => { navigator.share = async ({ url }) => { window.compartido = url; }; });
  await sembrar(page, [viaje()]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Compartir viaje' }).click();
  await expect(page.getByText(/copia del viaje que no se actualizará sola/)).toBeVisible();
  await page.getByRole('button', { name: 'Enviar enlace' }).click();
  await page.keyboard.press('Escape');
  const url = await page.waitForFunction(() => window.compartido).then((h) => h.jsonValue());
  expect(url).toMatch(/#viaje=[\w-]+$/);
});

test('cambios a la vez en dos móviles se juntan y se avisa de quién cambió qué', async ({ browser }) => {
  const falsa = nubeFalsa();
  const [movilA, movilB] = await Promise.all([browser.newContext(), browser.newContext()]);
  await falsa.instalar(movilA);
  await falsa.instalar(movilB);
  const a = await movilA.newPage();
  const b = await movilB.newPage();
  await sinRed(a, { nube: true });
  await sinRed(b, { nube: true });
  a.on('dialog', (d) => d.accept('Santi'));
  b.on('dialog', (d) => d.accept());
  await b.addInitScript(() => localStorage.setItem('rumbo-nombre', 'Marta'));
  await a.addInitScript(() => { navigator.share = async ({ url }) => { window.compartido = url; }; });
  await sembrar(a, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1)] })]);
  await a.goto('/');
  await a.getByText('Roma', { exact: true }).click();
  await a.getByRole('button', { name: 'Compartir viaje' }).click();
  await a.getByRole('button', { name: 'Enviar enlace' }).click();
  await a.keyboard.press('Escape');
  const url = await a.waitForFunction(() => window.compartido).then((h) => h.jsonValue());
  await b.goto(url);
  await expect(b.getByRole('heading', { name: 'Roma' })).toBeVisible();

  // Casi a la vez: Marta añade un consejo y Santi quita el Panteón.
  await b.getByRole('button', { name: /Notas y consejos/ }).click();
  await b.getByRole('button', { name: '+ Consejo' }).click();
  await b.getByLabel('Consejo', { exact: true }).fill('Supplì en Trastevere');
  await b.getByRole('button', { name: 'Guardar' }).click();
  await a.getByRole('button', { name: 'Quitar Panteón' }).click();

  await expect.poll(() => {
    const d = falsa.viajes.get('prueba0001').datos;
    return `${d.consejos.length} consejo, ${d.lugares.map((l) => l.nombre).join('+')}`;
  }, { timeout: 15000 }).toBe('1 consejo, Coliseo');
  await expect(a.locator('#aviso')).toContainText('Marta ha añadido a 🍽️ Comida el consejo «Supplì en Trastevere» en «Roma».');
  await expect(a.locator('#aviso').getByRole('button', { name: 'Ver' })).toBeVisible();
  // Mientras Marta está en Notas y consejos del mismo viaje, Santi la ve dentro.
  await expect(a.locator('#presentes')).toHaveText(' · 👀 Marta también está aquí');
  await expect(a.getByRole('button', { name: /Notas y consejos.*1 consejo/ })).toBeVisible({ timeout: 10000 });
  await b.getByRole('button', { name: '‹ Roma' }).click();
  await expect(b.locator('.parada', { hasText: 'Panteón' })).toHaveCount(0, { timeout: 10000 });
  await expect(a.locator('#estado-nube')).toHaveText('al día');
  // Marta vuelve a la lista de viajes: ya no está dentro.
  await b.getByRole('button', { name: '‹ Viajes' }).click();
  await expect(a.locator('#presentes')).toHaveText('');
  await movilA.close();
  await movilB.close();
});

test('compartir enseña el QR y el enlace', async ({ page }) => {
  await sinRed(page);
  // La librería del QR viene de un CDN: en la prueba se sirve la misma copia desde el disco.
  await page.route('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js', (r) => r.fulfill({ path: 'pruebas/qrcode-1.4.4.js', headers: { 'access-control-allow-origin': '*', 'content-type': 'text/javascript' } }));
  await sembrar(page, [viaje()]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Compartir viaje' }).click();
  const hoja = page.getByRole('dialog', { name: 'Compartir «Roma»' });
  await expect(hoja.locator('#qr svg')).toBeVisible();
  await expect(hoja.locator('#compartir-enlace')).toHaveText(/#viaje=/);
  await page.mouse.click(10, 10);
  await expect(hoja).toBeHidden();
});

test('los lugares que el asistente no pudo situar los sitúa la app al abrir el viaje', async ({ browser }) => {
  const falsa = nubeFalsa();
  const movil = await browser.newContext();
  await falsa.instalar(movil);
  falsa.viajes.set('asistente0001', { version: 1, datos: {
    nombre: 'Oporto', destino: 'Oporto, Portugal', dias: 2, zona: { lat: 41.15, lon: -8.61, radio: 15 }, lugares: [], hoteles: [],
    editadoPor: 'Asistente IA', porSituar: [{ nombre: 'Torre dos Clérigos' }, { nombre: 'Ponte Luís I' }, { nombre: 'Sitio inexistente' }],
  } });
  const page = await movil.newPage();
  await sinRed(page, { nube: true });
  await page.route('https://photon.komoot.io/**', (route) => {
    const q = new URL(route.request().url()).searchParams.get('q');
    const sitios = { 'Torre dos Clérigos': [-8.6146, 41.1458], 'Ponte Luís I': [-8.6094, 41.1399] };
    const c = sitios[q];
    return route.fulfill({ json: { features: c ? [{ properties: { name: q, city: 'Porto' }, geometry: { coordinates: c } }] : [] } });
  });
  page.on('dialog', (d) => d.accept());
  await page.goto('/#v=asistente0001');
  await expect(page.locator('.parada', { hasText: 'Torre dos Clérigos' })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.parada', { hasText: 'Ponte Luís I' })).toBeVisible();
  await expect.poll(() => falsa.viajes.get('asistente0001').datos.porSituar?.length ?? 0, { timeout: 10000 }).toBe(0);
  const lugares = falsa.viajes.get('asistente0001').datos.lugares;
  expect(lugares.map((l) => l.nombre).sort()).toEqual(['Ponte Luís I', 'Torre dos Clérigos']);
  expect(lugares.every((l) => l.dia >= 1)).toBe(true);
  await movil.close();
});

test('tras actualizar se enseñan las novedades una sola vez', async ({ page }) => {
  // Con la versión anterior ya vista, solo sale lo de la última (sin depender de qué número sea).
  const [ultima, anterior] = NOVEDADES;
  const trozo = (n) => n.cosas[0].slice(2, 40);
  await sinRed(page);
  await sembrar(page, [viaje()], { novedadesVistas: false });
  await page.addInitScript((vista) => { if (!sessionStorage.getItem('vista')) { localStorage.setItem('rumbo-novedades', String(vista)); sessionStorage.setItem('vista', '1'); } }, anterior.version);
  await page.goto('/');
  const ventana = page.getByRole('dialog', { name: /Novedades de Rumbo/ });
  await expect(ventana).toBeVisible();
  // Con una sola versión no hay título por versión, ni restos como «null».
  await expect(ventana).toContainText(trozo(ultima));
  await expect(ventana).not.toContainText('null');
  await expect(ventana).not.toContainText(trozo(anterior));
  await ventana.getByRole('button', { name: 'Entendido' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Rumbo' })).toBeVisible();
  await expect(ventana).toBeHidden();
  // Desde Ajustes se pueden volver a ver, también las de antes.
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByRole('button', { name: 'Ver novedades' }).click();
  await expect(ventana).toContainText(trozo(anterior));
});

test('a quien estrena la app no se le enseñan novedades', async ({ page }) => {
  await sinRed(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Rumbo' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: /Novedades/ })).toBeHidden();
});

test('el último día dice cuándo salir hacia el aeropuerto y el hotel enseña su check-in', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({
    nombre: 'Praga', destino: 'Praga, Chequia', pais: 'CZ', zona: { lat: 50.0875, lon: 14.4213, radio: 15 }, dias: 3, fecha: '2027-12-09',
    hoteles: [{ nombre: 'Bílá Labuť', lat: 50.0905, lon: 14.4290, desde: 1, checkin: '14:00', checkout: '12:00', notas: 'Consigna de equipaje' }],
    vuelta: { numero: 'IB1', salida: '06:40', desde: { iata: 'PRG', nombre: 'Václav Havel', ciudad: 'Praga', lat: 50.1008, lon: 14.26 } },
    lugares: [lugar('a', 'Karlův most', 50.0865, 14.4114, 1), lugar('b', 'Petřín', 50.0833, 14.3950, 2), lugar('c', 'Klementinum', 50.0864, 14.4161, 3)],
  })]);
  await page.goto('/');
  await page.getByText('Praga', { exact: true }).click();
  const [d1, d2, d3] = [0, 1, 2].map((i) => page.locator('.dia').nth(i));
  await expect(d1).toContainText('🏨 Bílá Labuť: check-in desde las 14:00 · Consigna de equipaje');
  await expect(d2).toContainText(/🌙 Mañana sales sobre las 0\d:\d\d: deja la maleta lista y el taxi reservado/);
  await expect(d3).toContainText(/🚕 Sal del hotel sobre las 0\d:\d\d, para llegar 2 h antes del vuelo/);
  await expect(d3).toContainText('A esa hora hay poco transporte');
  await expect(d3).toContainText('🏨 Check-out de Bílá Labuť hasta las 12:00');
  // Lo del último día que cae después de irse queda avisado, y no se propone comer ni cenar.
  await expect(d3.locator('.horas span')).toContainText('⚠ Después de salir al aeropuerto');
  await expect(d3.locator('.aviso-comida')).toHaveCount(0);
  // Atardecer en hora de Praga: el 10 de diciembre, hacia las 15:58.
  await expect(d1).toContainText(/🌅 15:5\d|🌅 16:0\d/);
});

test('los datos del alojamiento se editan en Vuelos y hotel', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ hoteles: [{ nombre: 'Hotel Roma', lat: 41.9, lon: 12.49, desde: 1 }] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Vuelos y hotel' }).click();
  // Al abrir no se despliega el calendario de la fecha: el foco va al título.
  await expect(page.getByRole('heading', { name: 'Vuelos y hotel' })).toBeFocused();
  await page.getByLabel('Check-in en Hotel Roma desde').fill('15:00');
  await page.getByLabel('Check-out hasta').fill('11:00');
  await page.getByLabel('Notas del alojamiento').fill('Recepción 24 h');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(async () => (await guardados(page))[0].hoteles[0]).toMatchObject({ checkin: '15:00', checkout: '11:00', notas: 'Recepción 24 h' });
  await expect(page.locator('.dia').first()).toContainText('🏨 Hotel Roma: check-in desde las 15:00 · Recepción 24 h');
});

test('pendientes con casillas y platos para probar', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje()]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: /Notas y consejos/ }).click();
  await page.getByLabel('Nuevo pendiente').fill('Reservar el barco');
  await page.getByLabel('Nuevo pendiente').press('Enter');
  // El foco vuelve al campo para seguir apuntando.
  await expect(page.getByLabel('Nuevo pendiente')).toBeFocused();
  await page.getByLabel('Nuevo pendiente').fill('Reservar el taxi');
  await page.getByRole('button', { name: 'Añadir' }).first().click();
  await page.getByRole('checkbox', { name: 'Reservar el barco' }).check();
  await expect(page.locator('.tarea').last()).toHaveClass(/hecha/);

  await page.getByLabel('Nuevo plato para probar').fill('Svíčková');
  await page.getByLabel('Nuevo plato para probar').press('Enter');
  await page.getByRole('button', { name: 'Svíčková', exact: true }).click();
  await expect(page.getByRole('button', { name: '✓ Svíčková' })).toHaveAttribute('aria-pressed', 'true');

  const v = (await guardados(page))[0];
  expect(v.tareas.map((t) => `${t.texto}:${t.hecha}`)).toEqual(['Reservar el barco:true', 'Reservar el taxi:false']);
  expect(v.probar).toMatchObject([{ nombre: 'Svíčková', probado: true }]);
  await page.getByRole('button', { name: '‹ Roma' }).click();
  await expect(page.getByRole('button', { name: /Notas y consejos.*1 pendiente/ })).toBeVisible();
});

test('el conversor pasa de euros a coronas y al revés', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ nombre: 'Praga', destino: 'Praga, Chequia', pais: 'CZ' })]);
  await page.goto('/');
  await page.getByText('Praga', { exact: true }).click();
  await page.getByRole('button', { name: /Conversor.*1 € = 24,5 CZK/ }).click();
  await page.getByLabel('Euros (€)').fill('10');
  await expect(page.getByLabel(/corona checa/i)).toHaveValue('245');
  await page.getByLabel(/corona checa/i).fill('120');
  await expect(page.getByLabel('Euros (€)')).toHaveValue('4.9');
});

test('el conversor se abre en la moneda del país y ⇅ pasa el número a la otra', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ nombre: 'Praga', destino: 'Praga, Chequia', pais: 'CZ' })]);
  await page.goto('/');
  await page.getByText('Praga', { exact: true }).click();
  await page.getByRole('button', { name: /Conversor/ }).click();
  const coronas = page.getByLabel(/corona checa/i);
  const euros = page.getByLabel('Euros (€)');
  await expect(coronas).toBeFocused();
  await expect(page.getByRole('button', { name: 'Pasar el número a euros' })).toBeDisabled();
  // Se empezó a escribir en euros un precio que era en coronas.
  await euros.fill('245');
  await page.getByRole('button', { name: 'Pasar el número a CZK' }).click();
  await expect(coronas).toHaveValue('245');
  await expect(euros).toHaveValue('10');
  await expect(coronas).toBeFocused();
  await page.keyboard.type('0');
  await expect(euros).toHaveValue('100');
});

const PRAGA = { lat: 50.08, lon: 14.43, radio: 15, pais: '' };
const HOTEL_PRAGA = { nombre: 'Hotel', direccion: '', lat: 50.0893, lon: 14.4290, desde: 1 };
const sephora = (calle, lat, lon) => ({
  type: 'Feature', geometry: { coordinates: [lon, lat] },
  properties: { name: 'Sephora', street: calle, city: 'Praha', country: 'Česko', osm_key: 'shop', osm_value: 'cosmetics' },
});

test('al añadir una cadena sale primero la tienda más cercana y avisa si eliges otra', async ({ page }) => {
  await sinRed(page);
  await page.route('https://photon.komoot.io/**', (r) => r.fulfill({ json: { features: [sephora('Plzeňská', 50.0726, 14.4019), sephora('Na Příkopě', 50.0851, 14.4252)] } }));
  await sembrar(page, [viaje({ nombre: 'Praga', destino: 'Praga, Chequia', pais: 'CZ', zona: PRAGA, hoteles: [HOTEL_PRAGA] })]);
  await page.goto('/');
  await page.getByText('Praga', { exact: true }).click();
  await page.getByRole('button', { name: 'Añadir', exact: true }).click();
  await page.getByLabel('Texto de la publicación').fill('Sephora');
  await page.getByRole('button', { name: 'Buscar lugares' }).click();
  const direccion = page.getByLabel('Dirección de Sephora');
  await expect(direccion.locator('option').first()).toHaveText(/Na Příkopě.*a \d+ m del hotel/);
  await expect(page.getByLabel('Categoría de Sephora')).toHaveValue('compras');
  await direccion.selectOption({ index: 1 });
  await expect(page.getByText(/Hay otro a \d+ m del hotel/)).toBeVisible();
  await page.getByRole('button', { name: 'Usar ese' }).click();
  await expect(direccion).toHaveValue('0');
  await expect(page.getByText(/Hay otro a/)).toBeHidden();
  await direccion.selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Añadir', exact: true }).last().click();
  const [l] = (await guardados(page))[0].lugares;
  expect(l.direccion).toContain('Plzeňská');
  expect(l.tipo).toBe('compras');
  expect(l.sedes).toEqual([{ direccion: 'Na Příkopě, Praha, Česko', lat: 50.0851, lon: 14.4252 }]);
});

test('un lugar se edita entero y avisa si otra tienda de la cadena queda más cerca', async ({ page }) => {
  await sinRed(page);
  await page.route('https://photon.komoot.io/**', (r) => r.fulfill({ json: { features: [sephora('náměstí Republiky 1', 50.0894, 14.4296)] } }));
  const tienda = lugar('s', 'Sephora', 50.0726, 14.4019, 0, { direccion: 'Plzeňská, Praha', tipo: 'compras', sedes: [{ direccion: 'Na Příkopě, Praha', lat: 50.0851, lon: 14.4252 }] });
  await sembrar(page, [viaje({ nombre: 'Praga', destino: 'Praga, Chequia', pais: 'CZ', zona: PRAGA, hoteles: [HOTEL_PRAGA], lugares: [tienda] })]);
  await page.goto('/');
  await page.getByText('Praga', { exact: true }).click();
  const parada = page.locator('.parada', { hasText: 'Sephora' });
  await expect(parada.getByText(/Hay otro «Sephora» a \d+ m del hotel \(Na Příkopě\)/)).toBeVisible();
  await parada.getByRole('button', { name: 'Cambiar' }).click();
  await expect(parada).toContainText('Na Příkopě, Praha');
  await expect(parada.getByText(/Hay otro/)).toHaveCount(0);

  await parada.getByRole('button', { name: 'Editar Sephora' }).click();
  const hoja = page.getByRole('dialog', { name: 'Editar lugar' });
  // Las otras tiendas de la cadena ya salen para elegir.
  await expect(hoja.getByText('Plzeňská, Praha')).toBeVisible();
  await hoja.getByLabel('Nombre').fill('Sephora Palladium');
  await hoja.getByRole('combobox', { name: /^Día/ }).selectOption('1');
  await hoja.getByLabel('Buscar otra dirección o tienda').fill('Sephora Palladium');
  await hoja.getByRole('button', { name: 'Buscar', exact: true }).click();
  await hoja.getByText('náměstí Republiky 1, Praha, Česko').click();
  await hoja.getByLabel('Enlace de vídeo de Sephora').fill('https://www.tiktok.com/@x/video/1');
  await hoja.getByLabel('Nota').fill('Dentro del Palladium');
  await hoja.getByRole('button', { name: 'Guardar' }).click();
  const [l] = (await guardados(page))[0].lugares;
  expect(l).toMatchObject({ nombre: 'Sephora Palladium', dia: 1, lat: 50.0894, lon: 14.4296, direccion: 'náměstí Republiky 1, Praha, Česko', enlace: 'https://www.tiktok.com/@x/video/1', nota: 'Dentro del Palladium', tipo: 'compras' });
});

test('en la portada, deslizar un viaje a la izquierda deja borrarlo', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje(), viaje({ id: 'lis', nombre: 'Lisboa', destino: 'Lisboa, Portugal', pais: 'PT' })]);
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  const fila = page.locator('.fila-viaje', { hasText: 'Lisboa' });
  const caja = await fila.boundingBox();
  await page.mouse.move(caja.x + caja.width - 40, caja.y + caja.height / 2);
  await page.mouse.down();
  await page.mouse.move(caja.x + caja.width - 160, caja.y + caja.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(fila).toHaveClass(/deslizada/);
  // Deslizar no abre el viaje.
  await expect(page.getByRole('heading', { name: 'Rumbo' })).toBeVisible();
  await page.getByRole('button', { name: 'Borrar «Lisboa»' }).click();
  await expect(page.locator('.fila-viaje', { hasText: 'Lisboa' })).toHaveCount(0);
  expect((await guardados(page)).map((v) => v.nombre)).toEqual(['Roma']);
  await expect(page.getByText('«Lisboa» está en la papelera 7 días.')).toBeVisible();
  await expect(page.getByRole('button', { name: '🗑️ Papelera (1)' })).toBeVisible();
  // Un toque normal sigue abriendo el viaje.
  await page.getByText('Roma', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Roma' })).toBeVisible();
});

test('un enlace abierto en el navegador del móvil se puede llevar a la app instalada', async ({ browser }) => {
  const falsa = nubeFalsa();
  falsa.viajes.set('compartido01', { version: 1, datos: { nombre: 'Praga', destino: 'Praga, Chequia', dias: 2, lugares: [], hoteles: [] } });
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const contexto = await browser.newContext({ userAgent: iphone, viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await falsa.instalar(contexto);
  // En Safari: elige llevarlo a la app y el enlace queda copiado.
  const safari = await contexto.newPage();
  await sinRed(safari, { nube: true });
  await safari.goto('/#v=compartido01');
  await safari.getByRole('button', { name: /En la app Rumbo instalada/ }).click();
  await expect(safari.locator('#aviso')).toContainText('Enlace copiado');
  expect(await safari.evaluate(() => navigator.clipboard.readText())).toMatch(/#v=compartido01$/);
  expect(await safari.evaluate(() => JSON.parse(localStorage.getItem('rumbo') ?? '{"viajes":[]}').viajes.length)).toBe(0);
  await safari.close();
  // En la app instalada: pega el enlace y el viaje se añade.
  const app = await contexto.newPage();
  await sinRed(app, { nube: true });
  await app.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  app.on('dialog', (d) => d.accept());
  await app.goto('/');
  await app.getByRole('button', { name: '📥 Abrir enlace compartido' }).click();
  await app.getByRole('button', { name: '📋 Pegar' }).click();
  await expect(app.getByLabel('Enlace del viaje', { exact: true })).toHaveValue(/#v=compartido01$/);
  await app.getByRole('button', { name: 'Abrir', exact: true }).click();
  await expect(app.getByRole('heading', { name: 'Praga' })).toBeVisible();
  await expect(app.getByText(/☁️ compartido/)).toBeVisible();
  await contexto.close();
});

test('cambiar vuelos u hoteles no reorganiza el itinerario salvo que se pida, y reorganizar se puede deshacer', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ dias: 2, lugares: [
    lugar('c', 'Panteón', 41.8986, 12.4769, 1), lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('v', 'Museos Vaticanos', 41.9065, 12.4536, 2), lugar('t', 'Tívoli', 41.96, 12.80, 0)] })]);
  const orden = async () => (await guardados(page))[0].lugares.map((l) => `${l.dia}:${l.id}`).join(' ');
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const original = await orden();
  await page.getByRole('button', { name: 'Vuelos y hotel' }).click();
  await page.fill('[name="ida-llegada"]', '11:40');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('button', { name: /Dejarlo como está/ }).click();
  expect((await guardados(page))[0].ida.llegada).toBe('11:40');
  expect(await orden()).toBe(original);

  await page.getByRole('button', { name: 'Organizar' }).click();
  await page.getByRole('button', { name: /Todo el viaje/ }).click();
  await expect.poll(orden).not.toBe(original);
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect.poll(orden).toBe(original);
  await expect(page.locator('#aviso')).toContainText('Orden recuperado');
});

test('se puede ver solo un día y volver a verlos todos', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ dias: 3, lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 2), lugar('c', 'Vaticano', 41.9065, 12.4536, 3)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Ver solo el día 2' }).click();
  await expect(page.locator('.aviso-solo')).toContainText('Viendo solo el día 2');
  await expect(page.locator('.dia[data-dia="1"]')).toContainText('Oculto');
  await expect(page.locator('.dia[data-dia="3"]')).toContainText('Oculto');
  await expect(page.locator('.parada', { hasText: 'Panteón' })).toBeVisible();
  // Mientras se ve uno solo, no hace falta el botón de «solo este».
  await expect(page.getByRole('button', { name: /Ver solo el día/ })).toHaveCount(0);
  expect((await guardados(page))[0].ocultos.sort()).toEqual([0, 1, 3]);
  await page.getByRole('button', { name: 'Ver todos' }).click();
  await expect(page.locator('.aviso-solo')).toHaveCount(0);
  await expect(page.locator('.parada', { hasText: 'Coliseo' })).toBeVisible();
  await expect(page.locator('.parada', { hasText: 'Vaticano' })).toBeVisible();
});

test('ver solo un día, ocultarlo o volver a verlos todos no mueve la pantalla', async ({ page }) => {
  await sinRed(page);
  await page.setViewportSize({ width: 390, height: 700 });
  const muchos = (dia) => Array.from({ length: 5 }, (_, i) => lugar(`${dia}${i}`, `Sitio ${dia}-${i}`, 41.89 + i * 0.002, 12.48 + dia * 0.01, dia));
  await sembrar(page, [viaje({ dias: 3, lugares: [...muchos(1), ...muchos(2), ...muchos(3)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const dia2 = page.locator('.dia[data-dia="2"]');
  // Se espera a que estén las rutas, que repintan la pantalla al llegar.
  await expect(page.locator('.dia[data-dia="3"] .tramo').first()).toBeVisible();
  await page.evaluate(() => scrollBy(0, document.querySelector('.dia[data-dia="2"]').getBoundingClientRect().top - 200));
  const arriba = async () => Math.round((await dia2.boundingBox()).y);
  expect(Math.abs(await arriba() - 200)).toBeLessThanOrEqual(2);
  await page.getByRole('button', { name: 'Ver solo el día 2' }).click();
  await expect(page.locator('.aviso-solo')).toBeVisible();
  expect(Math.abs(await arriba() - 200)).toBeLessThanOrEqual(2);
  // Sin desplazarse hasta el botón, para medir solo lo que hace la app.
  await page.getByRole('button', { name: 'Ver todos' }).dispatchEvent('click');
  await expect(page.locator('.aviso-solo')).toHaveCount(0);
  expect(Math.abs(await arriba() - 200)).toBeLessThanOrEqual(2);
  // Ocultar el día de encima tampoco hace saltar el que se está mirando.
  await page.getByRole('button', { name: 'Ocultar el día 2' }).click();
  expect(Math.abs(await arriba() - 200)).toBeLessThanOrEqual(2);
});

test('viendo solo el día 1, abrir «Sin día» no aparta el día 1 de la pantalla', async ({ page }) => {
  await sinRed(page);
  await page.setViewportSize({ width: 390, height: 700 });
  const muchos = (dia, n) => Array.from({ length: n }, (_, i) => lugar(`${dia}${i}`, `Sitio ${dia}-${i}`, 41.89 + i * 0.002, 12.48 + dia * 0.01, dia));
  await sembrar(page, [viaje({ dias: 2, ocultos: [0, 2], lugares: [...muchos(0, 4), ...muchos(1, 5), ...muchos(2, 3)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await expect(page.locator('.dia[data-dia="1"] .tramo').first()).toBeVisible();
  const dia1 = page.locator('.dia[data-dia="1"]');
  await page.evaluate(() => scrollBy(0, document.querySelector('.dia[data-dia="1"]').getBoundingClientRect().top - 250));
  const arriba = async () => Math.round((await dia1.boundingBox()).y);
  expect(Math.abs(await arriba() - 250)).toBeLessThanOrEqual(2);
  await page.getByRole('button', { name: 'Mostrar los lugares sin día' }).dispatchEvent('click');
  await expect(page.locator('.parada', { hasText: 'Sitio 0-0' })).toBeAttached();
  expect(Math.abs(await arriba() - 250)).toBeLessThanOrEqual(2);
  // Un día de debajo que estaba oculto se despliega hacia abajo: su cabecera no se mueve.
  const dia2 = page.locator('.dia[data-dia="2"]');
  const antes = Math.round((await dia2.boundingBox()).y);
  await page.getByRole('button', { name: 'Mostrar el día 2' }).dispatchEvent('click');
  await expect(page.locator('.parada', { hasText: 'Sitio 2-0' })).toBeAttached();
  expect(Math.abs(Math.round((await dia2.boundingBox()).y) - antes)).toBeLessThanOrEqual(2);
});

test('en «Sin día» solo se reparten al organizar los marcados; los demás se quedan como alternativas', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [
    lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('p', 'Panteón', 41.8986, 12.4769, 0), lugar('f', 'Foro Romano', 41.8925, 12.4853, 0),
    lugar('v', 'Museos Vaticanos', 41.9065, 12.4536, 0)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const sinDia = page.locator('.dia').first();
  await expect(sinDia).toContainText('Marca los que quieras repartir');
  await page.getByLabel('Repartir Panteón entre los días al organizar').check();
  await expect(sinDia).toContainText('1 marcado se repartirá al pulsar Organizar');
  await page.getByRole('button', { name: 'Organizar' }).click();
  await expect(page.getByRole('button', { name: /Todo el viaje/ })).toContainText('2 alternativas sin marcar se quedan en «Sin día»');
  await page.getByRole('button', { name: /Todo el viaje/ }).click();
  await expect.poll(async () => (await guardados(page))[0].lugares.find((l) => l.id === 'p').dia).toBeGreaterThan(0);
  const tras = (await guardados(page))[0].lugares;
  expect(tras.find((l) => l.id === 'f').dia).toBe(0);
  expect(tras.find((l) => l.id === 'v').dia).toBe(0);
  expect(tras.find((l) => l.id === 'p').organizar).toBeFalsy();
});

test('sin nada repartido ni marcado, organizar pide marcar los lugares', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('p', 'Panteón', 41.8986, 12.4769, 0), lugar('f', 'Foro Romano', 41.8925, 12.4853, 0)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Organizar' }).click();
  await expect(page.locator('#aviso')).toContainText('Marca en «Sin día» los lugares');
});

test('el trayecto del aeropuerto al hotel y del hotel al aeropuerto va aparte, con cada forma de ir', async ({ page }) => {
  await sinRed(page);
  const prg = { iata: 'PRG', nombre: 'Václav Havel', ciudad: 'Praga', lat: 50.1008, lon: 14.26 };
  await sembrar(page, [viaje({
    nombre: 'Praga', destino: 'Praga, Chequia', pais: 'CZ', zona: PRAGA, dias: 2,
    hoteles: [{ nombre: 'Bílá Labuť', lat: 50.0905, lon: 14.4290, desde: 1 }],
    ida: { numero: 'IB2', llegada: '10:00', hasta: prg }, vuelta: { numero: 'IB1', salida: '18:00', desde: prg },
    lugares: [lugar('a', 'Karlův most', 50.0865, 14.4114, 1), lugar('b', 'Petřín', 50.0833, 14.3950, 2)],
  })]);
  await page.goto('/');
  await page.getByText('Praga', { exact: true }).click();
  const [d1, d2] = [0, 1].map((i) => page.locator('.dia').nth(i));
  const llegada = d1.locator('.traslado');
  await expect(llegada).toContainText('✈︎ Del aeropuerto (PRG) a Bílá Labuť');
  await expect(llegada).toContainText('🚇 Transporte público · 13 min');
  await expect(llegada).toContainText('Metro A');
  await expect(llegada).toContainText('🚕 Taxi o coche · 15 min');
  await expect(llegada.getByRole('link', { name: 'Ir' }).first()).toHaveAttribute('href', /travelmode=transit/);
  await expect(d2.locator('.traslado')).toContainText('🏨 De Bílá Labuť al aeropuerto (PRG)');
  // No se mezcla con la ruta del día, que sigue saliendo del hotel.
  await expect(d1.locator('.paradas .extremo').first()).toContainText('Bílá Labuť');
  await expect(llegada.getByRole('button', { name: 'Ver en el mapa' })).toBeVisible();
});

test('un lugar puede tener varios vídeos', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1, { enlace: 'https://www.tiktok.com/@a/video/1' })] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const parada = page.locator('.parada', { hasText: 'Coliseo' });
  await expect(parada.getByRole('link', { name: 'Vídeo de Coliseo' })).toHaveAttribute('href', 'https://www.tiktok.com/@a/video/1');
  await parada.getByRole('button', { name: 'Editar Coliseo' }).click();
  const hoja = page.getByRole('dialog', { name: 'Editar lugar' });
  await hoja.getByRole('button', { name: '+ Añadir otro vídeo' }).click();
  await hoja.getByLabel('Enlace de vídeo de Coliseo').last().fill('https://www.instagram.com/reel/2');
  await hoja.getByRole('button', { name: 'Guardar' }).click();
  await expect(parada.getByRole('link', { name: 'Vídeo 2 de Coliseo' })).toHaveAttribute('href', 'https://www.instagram.com/reel/2');
  const [l] = (await guardados(page))[0].lugares;
  expect(l.videos).toEqual(['https://www.tiktok.com/@a/video/1', 'https://www.instagram.com/reel/2']);
  expect(l.enlace).toBe('https://www.tiktok.com/@a/video/1');
});

test('en Qué ver se le puede poner un vídeo a una idea y va con ella al añadirla', async ({ page }) => {
  await sinRed(page);
  await page.route('https://photon.komoot.io/**', (r) => r.fulfill({ json: { features: [{
    type: 'Feature', geometry: { coordinates: [12.4699, 41.8892] },
    properties: { name: 'Da Enzo', street: 'Via dei Vascellari', city: 'Roma', country: 'Italia', osm_key: 'amenity', osm_value: 'restaurant' },
  }] } }));
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Ideas' }).click();
  await page.getByLabel('Buscar un sitio').fill('Da Enzo');
  await page.getByRole('button', { name: 'Vídeos de Da Enzo' }).click();
  await page.getByLabel('Enlace de vídeo de Da Enzo').fill('https://www.tiktok.com/@platos/video/9');
  await page.getByRole('dialog', { name: 'Vídeos de Da Enzo' }).getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('button', { name: 'Vídeos de Da Enzo' })).toHaveText('🎬 1 vídeo');
  await page.getByRole('button', { name: 'Añadir 1 lugar' }).click();
  const enzo = (await guardados(page))[0].lugares.find((l) => l.nombre === 'Da Enzo');
  expect(enzo.videos).toEqual(['https://www.tiktok.com/@platos/video/9']);
  expect(enzo.tipo).toBe('comida');
});

test('en Qué ver y en Añadir, lo que ya está en el viaje dice en qué día está y lleva a él', async ({ page }) => {
  await sinRed(page);
  await page.route('https://photon.komoot.io/**', (r) => r.fulfill({ json: { features: [{
    type: 'Feature', geometry: { coordinates: [12.4922, 41.8902] },
    properties: { name: 'Colosseo', city: 'Roma', country: 'Italia', osm_key: 'tourism', osm_value: 'attraction' },
  }] } }));
  // El día 2 está oculto: al ir al museo se enseña.
  await sembrar(page, [viaje({ fecha: '2027-03-10', ocultos: [2], lugares: [
    lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('m', 'Národní muzeum', 41.8986, 12.4769, 2),
  ] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();

  await page.getByRole('button', { name: 'Ideas' }).click();
  await page.getByLabel('Buscar un sitio').fill('muzeum');
  const museo = page.getByRole('button', { name: /^Národní muzeum: ya en tu viaje, Día 2/ });
  await expect(museo).toContainText('✓ Ya en tu viaje · Día 2 · ');
  await museo.click();
  await expect(page.getByRole('dialog', { name: /Qué ver/ })).toBeHidden();
  const parada = page.locator('.parada[data-id="m"]');
  await expect(parada).toBeInViewport();
  await expect(parada).toHaveClass(/resaltado/);

  await page.getByRole('button', { name: 'Añadir' }).click();
  await page.getByLabel('Texto de la publicación').fill('Coliseo');
  await page.getByRole('button', { name: 'Buscar lugares' }).click();
  const hallazgo = page.locator('.hallazgo', { hasText: 'Coliseo' });
  await expect(hallazgo).toContainText('✓ Ya en tu viaje · Día 1');
  // No se marca para no repetirlo.
  await expect(page.getByRole('checkbox', { name: 'Añadir Coliseo' })).not.toBeChecked();
  await hallazgo.getByRole('button', { name: 'Ver dónde ›' }).click();
  await expect(page.getByRole('dialog', { name: 'Añadir lugares' })).toBeHidden();
  await expect(page.locator('.parada[data-id="a"]')).toHaveClass(/resaltado/);
});

test('el buscador del viaje encuentra un lugar aunque su día esté oculto y lleva a él', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ fecha: '2027-03-10', dias: 3, ocultos: [3], lugares: [
    lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 2, { nota: 'Entrada gratis' }),
    lugar('c', 'Fontana di Trevi', 41.9009, 12.4833, 2), lugar('m', 'Museo Nazionale Romano', 41.901, 12.498, 3),
    lugar('s', 'Musei Capitolini', 41.893, 12.482, 0),
  ] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const campo = page.getByLabel('Buscar en el viaje');
  await campo.fill('muse');
  const resultados = page.locator('.resultado-viaje');
  // Primero los que tienen día, en orden; los de «Sin día», al final.
  await expect(resultados).toHaveText([/Museo Nazionale Romano.*Día 3 · /, /Musei Capitolini.*Sin día/]);
  // También busca en las notas.
  await campo.fill('gratis');
  await expect(resultados).toHaveText([/Panteón.*Día 2/]);
  await campo.fill('xyz');
  await expect(page.locator('.resultados-viaje')).toContainText('No hay nada con «xyz» en el viaje.');
  await campo.fill('nazionale');
  await resultados.first().click();
  const museo = page.locator('.parada[data-id="m"]');
  await expect(museo).toBeInViewport();
  await expect(museo).toHaveClass(/resaltado/);
  await expect(page.getByLabel('Buscar en el viaje')).toHaveValue('');
});

// MapLibre de mentira para las pruebas que miran el mapa: los marcadores se pintan dentro del mapa y lo demás no hace nada.
async function mapaFalso(page) {
  await page.addInitScript(() => {
    const nada = (base) => new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => nada({})) });
    window.centroMapa = null;
    window.maplibregl = {
      Map: function Map(o) {
        return nada({ c: o.container, addControl(ctl) { this.c.append(ctl.onAdd?.(this) ?? ''); return this; },
          remove() { this.c.replaceChildren(); }, getZoom: () => 12, easeTo(x) { window.centroMapa = x.center; } });
      },
      Marker: function Marker(o = {}) {
        const e = o.element ?? document.createElement('div');
        return nada({ setLngLat(p) { e.dataset.pos = p.join(','); return this; }, setPopup() { return this; },
          addTo(m) { m.c.append(e); return this; }, remove() { e.remove(); } });
      },
      LngLatBounds: function LngLatBounds() { return nada({ extend() { return this; } }); },
      NavigationControl: function NavigationControl() { return { onAdd: () => document.createElement('div') }; },
      Popup: function Popup() { return nada({ setDOMContent() { return this; } }); },
    };
  });
  await page.route('https://tiles.openfreemap.org/**', (route) => route.fulfill({ json: { version: 8, sources: {}, layers: [] } }));
}

test('con permiso de ubicación, el mapa enseña dónde estás y el botón centra en ti', async ({ page, context }) => {
  await sinRed(page);
  await mapaFalso(page);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 41.8955, longitude: 12.4823 });
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 2)] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  // Con el permiso ya dado, el punto sale solo y el mapa no se mueve.
  const yo = page.locator('#mapa .yo');
  await expect(yo).toHaveAttribute('data-pos', '12.4823,41.8955');
  expect(await page.evaluate(() => window.centroMapa)).toBeNull();
  await page.getByRole('button', { name: 'Dónde estoy' }).click();
  await expect.poll(() => page.evaluate(() => window.centroMapa)).toEqual([12.4823, 41.8955]);
  // Al repintar el viaje (filtrar por categoría), el punto sigue en el mapa nuevo.
  await page.getByRole('button', { name: /Monumentos|Otros/ }).first().click();
  await expect(yo).toHaveCount(1);
});

test('el punto de dónde estás se mueve contigo', async ({ page }) => {
  await sinRed(page);
  await mapaFalso(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1)] })]);
  await page.addInitScript(() => {
    navigator.geolocation.watchPosition = (bien) => { window.moverme = (lat, lon) => bien({ coords: { latitude: lat, longitude: lon } }); return 1; };
    navigator.geolocation.clearWatch = () => {};
  });
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Dónde estoy' }).click();
  await page.evaluate(() => window.moverme(41.8955, 12.4823));
  const yo = page.locator('#mapa .yo');
  await expect(yo).toHaveAttribute('data-pos', '12.4823,41.8955');
  await page.evaluate(() => window.moverme(41.9, 12.48));
  await expect(yo).toHaveAttribute('data-pos', '12.48,41.9');
  await expect(yo).toHaveCount(1);
});

test('si ya se dio permiso de ubicación, al abrir la app sigue la posición sin tocar nada, y no vuelve a pedirla al volver', async ({ page }) => {
  await sinRed(page);
  await mapaFalso(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1)] })]);
  await page.addInitScript(() => {
    // Como iOS instalada: la consulta de permisos dice «preguntar» aunque ya se diera.
    navigator.permissions.query = async () => ({ state: 'prompt' });
    window.preguntas = 0;
    navigator.geolocation.watchPosition = (bien) => { window.preguntas++; setTimeout(() => bien({ coords: { latitude: 41.8955, longitude: 12.4823 } })); return 1; };
    navigator.geolocation.clearWatch = () => {};
    if (!sessionStorage.getItem('ya')) { localStorage.setItem('rumbo-ubicacion', '1'); sessionStorage.setItem('ya', '1'); }
  });
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await expect(page.locator('#mapa .yo')).toHaveAttribute('data-pos', '12.4823,41.8955');
  // Salir de la app y volver no la pide otra vez.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(await page.evaluate(() => window.preguntas)).toBe(1);
});

test('sin permiso de ubicación no se pregunta nada hasta tocar el botón', async ({ page }) => {
  await sinRed(page);
  await mapaFalso(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 1)] })]);
  await page.addInitScript(() => {
    window.preguntas = 0;
    navigator.geolocation.watchPosition = (_bien, mal) => { window.preguntas++; setTimeout(() => mal({ code: 1, PERMISSION_DENIED: 1 })); return 1; };
    navigator.geolocation.clearWatch = () => {};
  });
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Dónde estoy' })).toBeVisible();
  expect(await page.evaluate(() => window.preguntas)).toBe(0);
  await page.getByRole('button', { name: 'Dónde estoy' }).click();
  await expect(page.locator('#aviso')).toContainText('no tiene permiso para ver tu ubicación');
  expect(await page.evaluate(() => window.preguntas)).toBe(1);
  // Denegado, no se recuerda como dado.
  expect(await page.evaluate(() => localStorage.getItem('rumbo-ubicacion'))).toBeNull();
});

test('los cambios de los demás se guardan 30 días y cada uno lleva a lo cambiado', async ({ page }) => {
  await sinRed(page);
  const hace = (min) => new Date(Date.now() - min * 60000).toISOString();
  await sembrar(page, [viaje({
    nube: { id: 'prueba0001', version: 3 }, ocultos: [2],
    lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Panteón', 41.8986, 12.4769, 2, { nota: 'Entrada gratis' })],
    historial: [{ fecha: hace(5), quien: 'Marta', cambios: [
      { texto: 'ha cambiado la nota de «Panteón»', lugar: 'b', dia: 2, antes: 'sin nota', ahora: 'Entrada gratis' },
      { texto: 'ha añadido a 📝 Otros el consejo «Agua»', pantalla: 'consejos' },
    ] }],
  })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  // Sin conexión con la nube, la pestaña de la campanita enseña lo que llegó a este móvil.
  await page.getByRole('button', { name: /^🔔 Cambios/ }).click();
  await expect(page.getByRole('heading', { name: 'Lo que llegó a este móvil' })).toBeVisible();
  await expect(page.locator('.tanda-cambios')).toContainText('Marta ·');
  await page.getByRole('button', { name: /nota de «Panteón»/ }).click();
  // El día 2 estaba oculto: se enseña para ver el cambio, que queda resaltado con cómo estaba antes.
  const panteon = page.locator('.parada', { hasText: 'Panteón' });
  await expect(panteon).toHaveClass(/resaltado/);
  await expect(panteon.locator('.antes-ahora')).toHaveText('sin nota → Entrada gratis');
  await page.getByRole('button', { name: 'Cambios del viaje' }).click();
  await page.getByRole('button', { name: /consejo «Agua»/ }).click();
  await expect(page.getByRole('heading', { name: 'Notas y consejos' })).toBeVisible();
});

test('la campanita enseña los cambios de cada versión y deja deshacer una tanda', async ({ page }) => {
  await sinRed(page);
  const base = { nombre: 'Roma', destino: 'Roma, Italia', dias: 3, hoteles: [], consejos: [], tareas: [], probar: [], notasDia: {} };
  const l = (id, nombre, dia, extra = {}) => ({ id, nombre, lat: 41.89, lon: 12.49, dia, ...extra });
  const v91 = { ...base, editadoPor: 'Santi', lugares: [l('a', 'Coliseo', 1), l('w', 'Plaza', 3)] };
  const v92 = { ...base, editadoPor: 'Marta', lugares: [l('a', 'Coliseo', 1), l('w', 'Plaza', 2)] };
  const v93 = { ...base, editadoPor: 'Santi', lugares: [l('a', 'Coliseo', 1, { nota: 'Entradas compradas' }), l('w', 'Plaza', 2)] };
  await page.route('**/rest/v1/rpc/leer_versiones', (r) => r.fulfill({ json: [
    { version: 93, datos: v93, guardado: new Date().toISOString() },
    { version: 92, datos: v92, guardado: new Date(Date.now() - 6e5).toISOString() },
    { version: 91, datos: v91, guardado: new Date(Date.now() - 12e5).toISOString() },
  ] }));
  await sembrar(page, [viaje({ ...v93, nube: { id: 'prueba0001', version: 93 } })]);
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Cambios del viaje' }).click();
  await expect(page.getByRole('heading', { name: '🔔 Cambios' })).toBeVisible();
  const marta = page.locator('.tanda-cambios', { hasText: 'Marta ·' });
  await expect(marta).toContainText('ha movido «Plaza»');
  await expect(marta).toContainText('Día 3 → Día 2');
  await expect(page.locator('.tanda-cambios', { hasText: 'Santi ·' })).toContainText('ha cambiado la nota de «Coliseo»');
  await marta.getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.locator('#aviso')).toContainText('Deshecho lo que hizo Marta');
  const lugares = (await guardados(page))[0].lugares;
  expect(lugares.find((x) => x.id === 'w').dia).toBe(3);
  // Lo que se hizo después (la nota de Santi) se queda.
  expect(lugares.find((x) => x.id === 'a').nota).toBe('Entradas compradas');
});

test('un restaurante se puede marcar para comer o para cenar al editarlo', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('t', 'Trattoria', 41.8886, 12.4772, 1, { tipo: 'comida', nota: 'Cena.' })] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Editar Coliseo' }).click();
  const hoja = page.getByRole('dialog', { name: 'Editar lugar' });
  // En lo que no es un restaurante no sale.
  await expect(hoja.getByRole('combobox', { name: /^Para/ })).toBeHidden();
  await hoja.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Editar Trattoria' }).click();
  // Lo que dice la nota sale ya elegido.
  await expect(hoja.getByRole('combobox', { name: /^Para/ })).toHaveValue('cena');
  await hoja.getByRole('combobox', { name: /^Para/ }).selectOption('comida');
  await hoja.getByRole('button', { name: 'Guardar' }).click();
  expect((await guardados(page))[0].lugares.find((x) => x.id === 't').turno).toBe('comida');
});

test('organizar puede añadir solo los marcados sin día, sin tocar el orden del resto', async ({ page }) => {
  await sinRed(page);
  // El día 1 está en un orden puesto a mano (no el más corto): no debe cambiar.
  await sembrar(page, [viaje({ lugares: [
    lugar('c', 'Panteón', 41.8986, 12.4769, 1), lugar('a', 'Coliseo', 41.8902, 12.4922, 1), lugar('b', 'Foro Romano', 41.8925, 12.4853, 1),
    lugar('v', 'Museos Vaticanos', 41.9065, 12.4536, 2), lugar('s', 'Castel Sant Angelo', 41.9031, 12.4663, 0), lugar('t', 'Trevi', 41.9009, 12.4833, 0),
  ] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByLabel('Repartir Castel Sant Angelo entre los días al organizar').check();
  await page.getByRole('button', { name: 'Organizar' }).click();
  await page.getByRole('button', { name: /Solo añadir el marcado/ }).click();
  await expect(page.locator('#aviso')).toContainText('1 lugar añadido a la ruta');
  const lugares = (await guardados(page))[0].lugares;
  // Va al principio del día 1, junto al Panteón (1,0 km; el Vaticano queda a 1,1), y el resto sigue igual.
  expect(lugares.filter((l) => l.dia === 1).map((l) => l.id)).toEqual(['s', 'c', 'a', 'b']);
  expect(lugares.filter((l) => l.dia === 2).map((l) => l.id)).toEqual(['v']);
  expect(lugares.find((l) => l.id === 't').dia).toBe(0);
});

test('el horario de un lugar se puede poner a mano y la app dice cómo lo entiende', async ({ page }) => {
  await sinRed(page);
  // Una fecha que no sea hoy: durante el viaje solo se enseña el día de hoy.
  await sembrar(page, [viaje({ fecha: '2027-12-09', dias: 3, lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 3, { horario: '' })] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Editar Coliseo' }).click();
  const hoja = page.getByRole('dialog', { name: 'Editar lugar' });
  const campo = hoja.getByRole('textbox', { name: /^Horario/ });
  await campo.fill('Mo-Fr 09:00-20:00; Sa 10:00-18:00');
  // El día 3 es sábado 11 de diciembre.
  await expect(hoja.locator('#lugar-horario-ayuda')).toHaveText('Ese día abre 10:00–18:00.');
  await campo.fill('Mo-Fr 09:00-20:00');
  await expect(hoja.locator('#lugar-horario-ayuda')).toHaveText('Ese día está cerrado.');
  await campo.fill('abierto siempre');
  await expect(hoja.locator('#lugar-horario-ayuda')).toContainText('No entiendo ese formato');
  await campo.fill('16:00-22:00');
  await hoja.getByRole('button', { name: 'Guardar' }).click();
  expect((await guardados(page))[0].lugares[0].horario).toBe('16:00-22:00');
  await expect(page.locator('.parada', { hasText: 'Coliseo' }).locator('.horario')).toContainText('abre a las 16:00');
});

test('en la campanita los cambios propios salen como «Tú» y se pueden filtrar', async ({ page }) => {
  await sinRed(page);
  await page.addInitScript(() => localStorage.setItem('rumbo-nombre', 'Santi'));
  const base = { nombre: 'Roma', destino: 'Roma, Italia', dias: 3, hoteles: [], consejos: [], tareas: [], probar: [], notasDia: {} };
  const l = (id, nombre, dia, extra = {}) => ({ id, nombre, lat: 41.89, lon: 12.49, dia, ...extra });
  const v1 = { ...base, editadoPor: 'Marta', lugares: [l('a', 'Coliseo', 1), l('w', 'Plaza', 3)] };
  const v2 = { ...base, editadoPor: 'Marta', lugares: [l('a', 'Coliseo', 1), l('w', 'Plaza', 2)] };
  const v3 = { ...base, editadoPor: 'Santi', lugares: [l('a', 'Coliseo', 1, { nota: 'Entradas compradas' }), l('w', 'Plaza', 2)] };
  await page.route('**/rest/v1/rpc/leer_versiones', (r) => r.fulfill({ json: [
    { version: 3, datos: v3, guardado: new Date().toISOString() },
    { version: 2, datos: v2, guardado: new Date(Date.now() - 6e5).toISOString() },
    { version: 1, datos: v1, guardado: new Date(Date.now() - 12e5).toISOString() },
  ] }));
  await sembrar(page, [viaje({ ...v3, nube: { id: 'prueba0001', version: 3 } })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByRole('button', { name: 'Cambios del viaje' }).click();
  await expect(page.locator('.tanda-cambios', { hasText: 'Tú ·' })).toContainText('ha cambiado la nota de «Coliseo»');
  await expect(page.locator('.tanda-cambios', { hasText: 'Marta ·' })).toContainText('ha movido «Plaza»');
  await page.getByRole('button', { name: 'Míos', exact: true }).click();
  await expect(page.locator('.tanda-cambios')).toHaveCount(1);
  await expect(page.locator('.tanda-cambios')).toContainText('Tú ·');
  await page.getByRole('button', { name: 'De los demás' }).click();
  await expect(page.locator('.tanda-cambios')).toHaveCount(1);
  await expect(page.locator('.tanda-cambios')).toContainText('Marta ·');
});

test('al añadir un restaurante marcado para comer, ocupa el sitio de la comida de ese día', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ dias: 1, lugares: [
    lugar('a', 'Coliseo', 41.8902, 12.4922, 1, { estancia: 180 }), lugar('t', 'Trattoria', 41.8925, 12.4853, 1, { tipo: 'comida', nota: 'Comida.' }),
    lugar('c', 'Panteón', 41.8986, 12.4769, 1), lugar('m', 'Mc donalds', 41.8910, 12.4900, 0, { tipo: 'comida' }),
  ] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  await page.getByLabel('Para qué es Mc donalds').selectOption('comida');
  await page.getByLabel('Repartir Mc donalds entre los días al organizar').check();
  await page.getByRole('button', { name: 'Organizar' }).click();
  await page.getByRole('button', { name: /Solo añadir el marcado/ }).click();
  await expect(page.locator('#aviso')).toContainText('«Trattoria» pasa a «Sin día»');
  const lugares = (await guardados(page))[0].lugares;
  expect(lugares.filter((l) => l.dia === 1).map((l) => l.id)).toEqual(['a', 'm', 'c']);
  expect(lugares.find((l) => l.id === 't').dia).toBe(0);
});

test('un lugar con hora fija hace llegar al siguiente pase', async ({ page }) => {
  await sinRed(page);
  await sembrar(page, [viaje({ fecha: '2027-12-09', lugares: [lugar('a', 'Coliseo', 41.8902, 12.4922, 1, { estancia: 50 }), lugar('b', 'Panteón', 41.8903, 12.4923, 1, { estancia: 15 })] })]);
  await page.goto('/');
  await page.getByText('Roma', { exact: true }).click();
  const parada = page.locator('.parada', { hasText: 'Panteón' });
  await parada.getByRole('button', { name: 'Editar Panteón' }).click();
  const hoja = page.getByRole('dialog', { name: 'Editar lugar' });
  await hoja.getByLabel('Hora fija').fill('mañana');
  await expect(hoja).toContainText('No lo entiendo');
  await hoja.getByLabel('Hora fija').fill(':00');
  await expect(hoja).toContainText('Cada hora');
  await hoja.getByRole('button', { name: 'Guardar' }).click();
  await expect(parada).toContainText(/🕐 A las 10:00: llegas sobre las 09:5\d y esperas \d+ min/);
  expect((await guardados(page))[0].lugares[1].pases).toBe(':00');
});
