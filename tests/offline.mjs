/**
 * Verifica che il service worker faccia partire l'app senza rete.
 *
 *   node tests/offline.mjs
 *
 * Carica il sito, aspetta che il service worker prenda il controllo, stacca la
 * rete e ricarica: la schermata iniziale deve comparire lo stesso.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json',
};

const server = http.createServer(async (req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  try {
    const body = await fs.readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    }).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 414, height: 900 } });
const page = await context.newPage();
const errori = [];
page.on('pageerror', (e) => errori.push(e.message));

// Leaflet viene da una CDN: qui non serve, e offline fallirebbe comunque.
await page.route('**/leaflet.*', (r) => r.fulfill({ status: 200, body: '' }));

await page.goto(BASE, { waitUntil: 'load' });

// 1. Il service worker si registra e prende il controllo della pagina.
await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 });
console.log('✓ service worker attivo e in controllo');

// 2. Ha messo in cache il guscio dell'app.
const inCache = await page.evaluate(async () => {
  const nomi = await caches.keys();
  const cache = await caches.open(nomi.find((n) => n.startsWith('meet-halfway-app-')));
  return (await cache.keys()).map((r) => new URL(r.url).pathname).sort();
});
for (const atteso of ['/index.html', '/css/styles.css', '/js/app.js', '/js/routing.js', '/manifest.webmanifest']) {
  assert.ok(inCache.includes(atteso), `${atteso} deve essere in cache`);
}
console.log('✓ guscio in cache:', inCache.length, 'file');

// 3. Rete staccata: l'app deve comunque aprirsi.
await context.setOffline(true);
await page.reload({ waitUntil: 'load' });

const partecipanti = await page.locator('.participant').count();
assert.equal(partecipanti, 2, 'la schermata iniziale si apre offline');
assert.ok(await page.locator('#find-center').isVisible(), 'il pulsante principale è visibile');
assert.match(await page.locator('.hero__title').textContent(), /Meet/, 'il titolo è renderizzato');

// Lo stile viene dalla cache, non da un fallback del browser.
const sfondo = await page.locator('#find-center').evaluate((el) => getComputedStyle(el).backgroundImage);
assert.match(sfondo, /gradient/, 'il CSS è stato servito dalla cache');
console.log('✓ offline: schermata iniziale, stili e interazione presenti');

// 4. Offline i servizi esterni falliscono, ma senza rompere la pagina.
await page.locator('.participant').first().locator('[data-address]').fill('Via Torino');
await page.waitForTimeout(1200);
assert.ok(await page.locator('#screen-home.screen--active').isVisible(), 'la home resta usabile anche se la ricerca fallisce');
console.log('✓ offline: la ricerca indirizzi fallisce senza rompere nulla');

await context.setOffline(false);
assert.deepEqual(errori, [], 'nessun errore JavaScript');
console.log('\nTutti i test passati.');

await browser.close();
server.close();
