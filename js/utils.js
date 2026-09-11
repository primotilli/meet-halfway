const EARTH_R = 6371008.8;

export const toRad = (deg) => (deg * Math.PI) / 180;
export const toDeg = (rad) => (rad * 180) / Math.PI;

/** Distanza in linea d'aria in metri. */
export function haversine(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.sqrt(h));
}

/** Sposta un punto di `meters` metri lungo un `bearing` in gradi. */
export function offsetPoint({ lat, lon }, meters, bearingDeg) {
  const dLat = (meters * Math.cos(toRad(bearingDeg))) / EARTH_R;
  const dLon =
    (meters * Math.sin(toRad(bearingDeg))) / (EARTH_R * Math.cos(toRad(lat)));
  return { lat: lat + toDeg(dLat), lon: lon + toDeg(dLon) };
}

export function debounce(fn, wait) {
  let timer;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

/** Coda seriale con intervallo minimo: rispetta le usage policy di Nominatim. */
export function throttleQueue(minIntervalMs) {
  let chain = Promise.resolve();
  let last = 0;
  return (task) => {
    chain = chain.then(async () => {
      const wait = Math.max(0, minIntervalMs - (Date.now() - last));
      if (wait) await sleep(wait);
      last = Date.now();
      return task();
    });
    return chain;
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** fetch JSON con timeout; lancia su HTTP non-2xx. */
export async function fetchJson(url, { timeout = 10000, ...options } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} — ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function formatDuration(seconds) {
  const min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

export function formatDistance(meters) {
  if (meters < 950) return `${Math.round(meters / 10) * 10} m`;
  return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}

export function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

export const uid = () => Math.random().toString(36).slice(2, 9);

export const initials = (name, fallback) =>
  (name || '').trim().charAt(0).toUpperCase() || fallback;

/** Media aritmetica di un array di numeri. */
export const mean = (nums) => nums.reduce((s, n) => s + n, 0) / nums.length;
