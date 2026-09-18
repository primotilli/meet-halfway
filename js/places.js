import { ENDPOINTS, TIMEOUTS, PLACES } from './config.js';
import { haversine } from './utils.js';

/** Categorie cercate su OpenStreetMap, con icona ed etichetta in italiano. */
const CATEGORIES = {
  cafe: { icon: '☕', label: 'Caffetteria' },
  bar: { icon: '🍸', label: 'Bar' },
  pub: { icon: '🍺', label: 'Pub' },
  biergarten: { icon: '🍻', label: 'Birreria' },
  restaurant: { icon: '🍝', label: 'Ristorante' },
  fast_food: { icon: '🍔', label: 'Street food' },
  ice_cream: { icon: '🍦', label: 'Gelateria' },
  park: { icon: '🌳', label: 'Parco' },
  garden: { icon: '🌷', label: 'Giardino' },
};

const AMENITIES = ['cafe', 'bar', 'pub', 'biergarten', 'restaurant', 'fast_food', 'ice_cream'];
const LEISURE = ['park', 'garden'];

/**
 * Locali e spazi pubblici attorno al punto d'incontro, via Overpass API (gratuita).
 * Allarga il raggio finché non trova abbastanza risultati.
 */
export async function findPlaces(point, { wanted = PLACES.wanted } = {}) {
  let lastError = null;

  for (const radius of PLACES.radii) {
    try {
      const elements = await overpass(buildQuery(point, radius));
      const places = rank(elements, point, wanted);
      if (places.length >= Math.min(wanted, 3) || radius === PLACES.radii.at(-1)) {
        return places;
      }
    } catch (err) {
      lastError = err;
    }
  }

  if (lastError) console.warn('Overpass non disponibile:', lastError.message);
  return [];
}

function buildQuery(point, radius) {
  const around = `(around:${radius},${point.lat.toFixed(6)},${point.lon.toFixed(6)})`;
  const amenity = `["amenity"~"^(${AMENITIES.join('|')})$"]`;
  const leisure = `["leisure"~"^(${LEISURE.join('|')})$"]`;
  return `[out:json][timeout:25];
(
  node${amenity}${around};
  way${amenity}${around};
  node${leisure}${around};
  way${leisure}${around};
);
out center tags 80;`;
}

/** Prova i mirror di Overpass in sequenza. */
async function overpass(query) {
  let lastError = null;
  for (const url of ENDPOINTS.overpass) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUTS.places);
    try {
      const res = await fetch(url, {
        method: 'POST',
        body: new URLSearchParams({ data: query }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return json.elements || [];
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error('Overpass irraggiungibile');
}

/**
 * Ordina per distanza e alterna le categorie, così la lista non è fatta di soli bar.
 */
function rank(elements, point, wanted) {
  const seen = new Set();
  const candidates = [];

  for (const el of elements) {
    const tags = el.tags || {};
    const name = tags.name;
    const key = tags.amenity || tags.leisure;
    const category = CATEGORIES[key];
    if (!name || !category) continue;

    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const dedupe = `${name.toLowerCase()}|${lat.toFixed(3)},${lon.toFixed(3)}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);

    candidates.push({
      id: `${el.type}/${el.id}`,
      name,
      category: key,
      icon: category.icon,
      categoryLabel: category.label,
      lat,
      lon,
      distance: haversine(point, { lat, lon }),
      address: [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' '),
      openingHours: tags.opening_hours || '',
      website: tags.website || tags['contact:website'] || '',
    });
  }

  candidates.sort((a, b) => a.distance - b.distance);

  // Giro a rotazione fra le categorie, poi riempimento con i più vicini rimasti.
  const byCategory = new Map();
  for (const place of candidates) {
    if (!byCategory.has(place.category)) byCategory.set(place.category, []);
    byCategory.get(place.category).push(place);
  }

  const picked = [];
  const queues = [...byCategory.values()];
  while (picked.length < wanted && queues.some((q) => q.length)) {
    for (const queue of queues) {
      if (picked.length >= wanted) break;
      const next = queue.shift();
      if (next) picked.push(next);
    }
  }

  return picked.sort((a, b) => a.distance - b.distance);
}
