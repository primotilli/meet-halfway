/**
 * Service worker: fa partire l'app anche senza rete e la rende installabile
 * come applicazione vera (su Android sblocca "Installa app" al posto della
 * semplice scorciatoia).
 *
 * Cosa funziona offline: il guscio dell'app, cioè la schermata di partenza con
 * i partecipanti già salvati. Ricerca indirizzi, rotte, locali e mappa hanno
 * bisogno di internet per forza: sono servizi esterni.
 */

// Sostituita dal commit in fase di pubblicazione: ogni deploy invalida la cache.
const VERSIONE = '__VERSION__';
const CACHE_APP = `meet-halfway-app-${VERSIONE}`;
const CACHE_CDN = 'meet-halfway-cdn-v1';

/** Tutto ciò che serve a mostrare la schermata iniziale. */
const GUSCIO = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/config.js',
  './js/geocoding.js',
  './js/map.js',
  './js/places.js',
  './js/routing.js',
  './js/share.js',
  './js/utils.js',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/apple-touch-icon.png',
  './assets/favicon-32.png',
];

/** Librerie con la versione nell'URL: immutabili, quindi si tengono per sempre. */
const CDN = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_APP);
    // Uno per uno: un file mancante non deve far fallire l'installazione intera.
    await Promise.all(GUSCIO.map((url) =>
      cache.add(url).catch((err) => console.warn('[sw] non messo in cache:', url, err.message))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const nomi = await caches.keys();
    await Promise.all(nomi
      .filter((n) => n.startsWith('meet-halfway-app-') && n !== CACHE_APP)
      .map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const richiesta = event.request;
  if (richiesta.method !== 'GET') return;

  const url = new URL(richiesta.url);

  // Apertura dell'app: prima la rete, così gli aggiornamenti arrivano subito.
  if (richiesta.mode === 'navigate') {
    event.respondWith(retePoiCache(richiesta));
    return;
  }

  // File dell'app: risposta immediata dalla cache, aggiornamento in background.
  if (url.origin === self.location.origin) {
    event.respondWith(cachePoiRete(richiesta));
    return;
  }

  // Librerie fissate a una versione.
  if (CDN.includes(url.href)) {
    event.respondWith(immutabile(richiesta));
    return;
  }

  // Nominatim, OSRM, Overpass e le tile della mappa passano sempre dalla rete:
  // metterli in cache darebbe risultati vecchi e consumerebbe spazio.
});

async function retePoiCache(richiesta) {
  const cache = await caches.open(CACHE_APP);
  try {
    const risposta = await fetch(richiesta);
    if (risposta && risposta.ok) cache.put('./index.html', risposta.clone());
    return risposta;
  } catch {
    return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
  }
}

async function cachePoiRete(richiesta) {
  const cache = await caches.open(CACHE_APP);
  const inCache = await cache.match(richiesta);
  const dallaRete = fetch(richiesta)
    .then((risposta) => {
      if (risposta && risposta.ok) cache.put(richiesta, risposta.clone());
      return risposta;
    })
    .catch(() => null);
  return inCache || (await dallaRete) || Response.error();
}

async function immutabile(richiesta) {
  const cache = await caches.open(CACHE_CDN);
  const inCache = await cache.match(richiesta);
  if (inCache) return inCache;
  try {
    const risposta = await fetch(richiesta);
    if (risposta && risposta.ok) cache.put(richiesta, risposta.clone());
    return risposta;
  } catch {
    return Response.error();
  }
}
