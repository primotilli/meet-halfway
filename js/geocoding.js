import { ENDPOINTS, TIMEOUTS } from './config.js';
import { fetchJson, throttleQueue } from './utils.js';

// Nominatim: massimo 1 richiesta al secondo (usage policy).
const queue = throttleQueue(1100);
const cache = new Map();

/**
 * Cerca indirizzi/luoghi per l'autocompletamento.
 * @returns {Promise<Array<{label:string, detail:string, lat:number, lon:number}>>}
 */
export function searchAddress(query, { near = null, limit = 5 } = {}) {
  const q = query.trim();
  if (q.length < 3) return Promise.resolve([]);

  const key = `s:${q}:${limit}:${near ? `${near.lat.toFixed(2)},${near.lon.toFixed(2)}` : ''}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key));

  return queue(async () => {
    if (cache.has(key)) return cache.get(key);

    const params = new URLSearchParams({
      format: 'jsonv2',
      addressdetails: '1',
      limit: String(limit),
      'accept-language': navigator.language || 'it',
      q,
    });
    // Un riquadro attorno al primo partecipante alza la pertinenza dei risultati locali.
    if (near) {
      const d = 0.6;
      params.set('viewbox', [near.lon - d, near.lat + d, near.lon + d, near.lat - d].join(','));
      params.set('bounded', '0');
    }

    const raw = await fetchJson(`${ENDPOINTS.nominatim}/search?${params}`, {
      timeout: TIMEOUTS.geocode,
      headers: { Accept: 'application/json' },
    });

    const results = raw.map(toResult);
    cache.set(key, results);
    return results;
  });
}

/** Dal punto alle coordinate: nome leggibile del luogo. */
export function reverseGeocode(lat, lon, zoom = 18) {
  const key = `r:${lat.toFixed(5)},${lon.toFixed(5)},${zoom}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key));

  return queue(async () => {
    if (cache.has(key)) return cache.get(key);
    const params = new URLSearchParams({
      format: 'jsonv2',
      addressdetails: '1',
      zoom: String(zoom),
      'accept-language': navigator.language || 'it',
      lat: String(lat),
      lon: String(lon),
    });
    const raw = await fetchJson(`${ENDPOINTS.nominatim}/reverse?${params}`, {
      timeout: TIMEOUTS.geocode,
      headers: { Accept: 'application/json' },
    });
    const result = toResult(raw);
    cache.set(key, result);
    return result;
  });
}

/** Posizione del dispositivo, tradotta in indirizzo. */
export function locateMe() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocalizzazione non disponibile su questo dispositivo.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        const { latitude: lat, longitude: lon } = coords;
        try {
          const place = await reverseGeocode(lat, lon);
          resolve({ ...place, lat, lon });
        } catch {
          resolve({ label: 'La mia posizione', detail: '', lat, lon });
        }
      },
      () => reject(new Error('Non riesco a leggere la tua posizione. Controlla i permessi.')),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });
}

function toResult(item) {
  if (!item || !item.lat) return { label: 'Luogo sconosciuto', detail: '', lat: NaN, lon: NaN };
  const a = item.address || {};
  const primary =
    item.name ||
    [a.road, a.house_number].filter(Boolean).join(' ') ||
    a.suburb || a.village || a.town || a.city ||
    (item.display_name || '').split(',')[0];

  const detailParts = (item.display_name || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== primary);

  return {
    label: primary,
    detail: detailParts.slice(0, 3).join(', '),
    city: a.city || a.town || a.village || a.municipality || '',
    lat: parseFloat(item.lat),
    lon: parseFloat(item.lon),
  };
}
