/**
 * Test end-to-end dell'interfaccia con Playwright.
 * Tutte le chiamate esterne (Leaflet, Nominatim, OSRM, Overpass) sono simulate:
 * il test verifica il flusso a 3 schermate, non i servizi di terze parti.
 *
 *   npx playwright install chromium   # solo la prima volta
 *   node tests/e2e.mjs                # aggiungi SHOT=1 per salvare gli screenshot
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.SHOT ? path.join(ROOT, 'screenshots') : null;
if (OUT) await fs.mkdir(OUT, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
                '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

const server = http.createServer(async (req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  try {
    const body = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const LEAFLET_STUB = `
window.L = (function () {
  const chain = () => ({ addTo(){ return this; }, bindPopup(){ return this; }, on(){ return this; },
                          openPopup(){ window.__popups = (window.__popups||0)+1; }, clearLayers(){} });
  const mapObj = { fitBounds(b){ window.__fit = b; }, invalidateSize(){}, flyTo(ll){ window.__fly = ll; } };
  return {
    map(){ window.__mapCreated = true; return mapObj; },
    tileLayer(){ return chain(); },
    control: { zoom(){ return chain(); } },
    layerGroup(){ window.__layer = chain(); return window.__layer; },
    marker(ll, o){ window.__markers = (window.__markers||0)+1; return chain(); },
    polyline(){ window.__lines = (window.__lines||0)+1; return chain(); },
    divIcon(o){ return o; },
    latLngBounds(a){ return a; },
  };
})();`;

const CITY = { lat: 45.4642, lon: 9.19 };

const mkSearch = (q) => {
  const seed = [...q].reduce((s, c) => s + c.charCodeAt(0), 0);
  return Array.from({ length: 5 }, (_, i) => ({
    lat: String(CITY.lat + ((seed % 17) - 8) * 0.004 + i * 0.002),
    lon: String(CITY.lon + ((seed % 13) - 6) * 0.005 + i * 0.002),
    name: `${q} ${i + 1}`,
    display_name: `${q} ${i + 1}, Milano, Lombardia, Italia`,
    address: { road: `${q} ${i + 1}`, city: 'Milano' },
  }));
};

const browser = await chromium.launch();
// serviceWorkers 'block': questo test verifica l'interfaccia con i servizi
// simulati, e un service worker che risponde dalla cache lo renderebbe ballerino.
// L'offline ha un test suo: tests/offline.mjs.
const context = await browser.newContext({ viewport: { width: 414, height: 900 }, serviceWorkers: 'block' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

await page.route('**/leaflet.js', (r) => r.fulfill({ contentType: 'application/javascript', body: LEAFLET_STUB }));
await page.route('**/leaflet.css', (r) => r.fulfill({ contentType: 'text/css', body: '#map{background:#dfe}' }));

await page.route('**/nominatim.openstreetmap.org/search*', (r) => {
  const q = new URL(r.request().url()).searchParams.get('q');
  const limit = Number(new URL(r.request().url()).searchParams.get('limit') || 5);
  r.fulfill({ contentType: 'application/json', body: JSON.stringify(mkSearch(q).slice(0, limit)) });
});

await page.route('**/nominatim.openstreetmap.org/reverse*', (r) => {
  r.fulfill({ contentType: 'application/json', body: JSON.stringify({
    lat: '45.46', lon: '9.19', name: 'Piazza Affari',
    display_name: 'Piazza Affari, Centro, Milano, Lombardia, Italia',
    address: { road: 'Piazza Affari', city: 'Milano' },
  }) });
});

await page.route('**/router.project-osrm.org/**', async (r) => {
  await new Promise((res) => setTimeout(res, 250)); // piccolo ritardo: rende osservabile la schermata di caricamento
  const url = new URL(r.request().url());
  const coords = url.pathname.split('/driving/')[1].split(';').map((c) => c.split(',').map(Number));
  const src = url.searchParams.get('sources').split(';').map(Number);
  const dst = url.searchParams.get('destinations').split(';').map(Number);
  const d = (a, b) => Math.hypot((a[0] - b[0]) * 78000, (a[1] - b[1]) * 111000);
  const distances = src.map((i) => dst.map((j) => d(coords[i], coords[j]) * 1.25));
  r.fulfill({ contentType: 'application/json', body: JSON.stringify({
    code: 'Ok', distances, durations: distances.map((row) => row.map((x) => x / 8.3)),
  }) });
});

await page.route('**/api/interpreter', (r) => {
  r.fulfill({ contentType: 'application/json', body: JSON.stringify({ elements: [
    { type: 'node', id: 1, lat: 45.4638, lon: 9.1893, tags: { name: 'Caffè del Centro', amenity: 'cafe', 'addr:street': 'Via Meravigli', 'addr:housenumber': '12', opening_hours: '07:00-20:00' } },
    { type: 'node', id: 2, lat: 45.4650, lon: 9.1910, tags: { name: 'Bar Nove', amenity: 'bar' } },
    { type: 'way',  id: 3, center: { lat: 45.4629, lon: 9.1885 }, tags: { name: 'Parco delle Basiliche', leisure: 'park' } },
    { type: 'node', id: 4, lat: 45.4660, lon: 9.1875, tags: { name: 'Trattoria Bianca', amenity: 'restaurant' } },
    { type: 'node', id: 5, lat: 45.4645, lon: 9.1899, tags: { name: 'Gelateria Luna', amenity: 'ice_cream' } },
    { type: 'node', id: 6, lat: 45.4641, lon: 9.1902, tags: { amenity: 'cafe' } },
  ] }) });
});

await page.addInitScript(() => {
  window.__opened = [];
  window.open = (url) => { window.__opened.push(url); return null; };
  if (!sessionStorage.getItem('__cleared')) { localStorage.clear(); sessionStorage.setItem('__cleared', '1'); }
});

await page.goto(`${BASE}/index.html`, { waitUntil: 'networkidle' });
assert.match(await page.title(), /Meet Halfway/);
assert.equal(await page.locator('.participant').count(), 2, 'si parte con due partecipanti');

if (OUT) await page.screenshot({ path: `${OUT}/01-home.png` });

async function fill(index, name, address) {
  const card = page.locator('.participant').nth(index);
  await card.locator('[data-name]').fill(name);
  await card.locator('[data-address]').fill(address);
  await card.locator('.suggestions li').first().waitFor({ state: 'visible', timeout: 8000 });
  await card.locator('.suggestions li').first().click();
  await card.locator('[data-address][data-state="ok"]').waitFor({ timeout: 3000 });
}

await fill(0, 'Anna', 'Via Torino');
await fill(1, 'Bruno', 'Corso Buenos Aires');

// terzo partecipante + mezzo pubblico
await page.click('#add-participant');
await fill(2, 'Carla', 'Piazzale Loreto');
await page.locator('.participant').nth(2).locator('[data-mode="transit"]').click();
assert.equal(await page.locator('.participant').nth(2).locator('[aria-checked="true"]').getAttribute('data-mode'), 'transit',
  'il mezzo selezionato resta attivo');
if (OUT) await page.screenshot({ path: `${OUT}/02-compilato.png`, fullPage: true });

await page.click('#find-center');
await page.locator('#screen-loading.screen--active').waitFor({ timeout: 3000 });
await page.waitForTimeout(600);
assert.ok((await page.locator('#loading-status').textContent()).length > 0, 'la schermata di caricamento spiega cosa sta facendo');
if (OUT) await page.screenshot({ path: `${OUT}/04-loading.png` });
await page.locator('#screen-result.screen--active').waitFor({ timeout: 20000 });
await page.locator('.place').first().waitFor({ timeout: 20000 });

const times = (await page.locator('.times li').allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim());
const places = await page.locator('.place__name').allTextContents();
assert.equal(await page.locator('#result-title').textContent(), 'Piazza Affari', 'il punto ha un nome leggibile');
assert.equal(times.length, 3, 'un tempo di viaggio per partecipante');
assert.ok(times.every((t) => /\d+ (min|h)/.test(t)), 'i tempi sono formattati');
assert.equal(places.length, 4, 'quattro locali consigliati');
assert.equal(new Set(places).size, 4, 'nessun doppione fra i locali');
assert.ok(await page.evaluate(() => window.__mapCreated), 'la mappa viene creata');
assert.ok(await page.evaluate(() => window.__lines) >= 3, 'una linea per partecipante');
console.log('punto:', await page.locator('#result-title').textContent(), '|', await page.locator('#result-address').textContent());
console.log('tempi:', times.join(' · '));
console.log('locali:', places.join(' · '));
if (OUT) await page.screenshot({ path: `${OUT}/03-risultato.png`, fullPage: true });

// interazione: click su un locale -> mappa centrata
await page.locator('.place').nth(1).click();
assert.ok(await page.evaluate(() => window.__fly), 'il click su un locale centra la mappa');
assert.match(await page.locator('.place[data-active="true"] .place__name').textContent(), /Gelateria/, 'la card cliccata è evidenziata');

// condivisione WhatsApp
await page.locator('.place__share').first().click();
await page.locator('#share-point').click();
const opened = await page.evaluate(() => window.__opened);
assert.equal(opened.length, 2, 'due condivisioni aperte (locale + punto d\'incontro)');
assert.ok(opened.every((u) => u.startsWith('https://wa.me/?text=')), 'la condivisione punta a WhatsApp');
const message = decodeURIComponent(opened[0].split('text=')[1]);
assert.match(message, /Bar Nove/, 'il messaggio cita il locale');
assert.match(message, /Anna: \d+ min/, 'il messaggio riporta i tempi');
assert.match(message, /google\.com\/maps/, 'il messaggio contiene il link alla mappa');
console.log('messaggio WhatsApp:\n' + message.split('\n').map((l) => '  ' + l).join('\n'));

// ritorno alla home e persistenza
await page.click('#back-home');
assert.ok(await page.locator('#screen-home.screen--active').isVisible(), 'il tasto indietro torna alla home');
await page.reload({ waitUntil: 'networkidle' });
assert.equal(await page.locator('.participant').count(), 3, 'i partecipanti sopravvivono al reload');
assert.match(await page.locator('.participant [data-address]').first().inputValue(), /Via Torino/, 'anche gli indirizzi');

// validazione: campo vuoto
await page.locator('.participant').nth(0).locator('[data-address]').fill('');
await page.click('#find-center');
assert.match(await page.locator('#home-error').textContent(), /indirizzo/i, 'campo vuoto segnalato');

assert.deepEqual(errors, [], 'nessun errore JavaScript in pagina');
console.log('\nTutti i test passati.');
await browser.close();
server.close();
