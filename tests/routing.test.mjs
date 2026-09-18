/**
 * Test dell'algoritmo del punto d'incontro, senza browser.
 * Sostituisce OSRM con una matrice sintetica e verifica che il punto scelto
 * sia (a) dentro l'area del gruppo, (b) vicino all'ottimo calcolato a forza bruta.
 *
 *   node tests/routing.test.mjs
 */
import assert from 'node:assert/strict';
import { MODES } from '../js/config.js';
import { findMeetingPoint, geometricMedian } from '../js/routing.js';
import { haversine, mean, formatDuration } from '../js/utils.js';

const participants = [
  { name: 'Anna', lat: 45.4642, lon: 9.1900, mode: 'car' },
  { name: 'Bruno', lat: 45.4850, lon: 9.2040, mode: 'transit' },
  { name: 'Carla', lat: 45.4410, lon: 9.1600, mode: 'foot' },
];

// Finto OSRM: percorso stradale = 1,25 × linea d'aria, a 30 km/h.
const roadDistance = (a, b) => haversine(a, b) * 1.25;
const SPEED = 8.3;

let osrmCalls = 0;
globalThis.fetch = async (url) => {
  osrmCalls++;
  const [coordPart, qs] = url.split('/table/v1/driving/')[1].split('?');
  const coords = coordPart.split(';').map((c) => {
    const [lon, lat] = c.split(',').map(Number);
    return { lat, lon };
  });
  const params = new URLSearchParams(qs);
  const sources = params.get('sources').split(';').map(Number);
  const destinations = params.get('destinations').split(';').map(Number);
  const distances = sources.map((i) => destinations.map((j) => roadDistance(coords[i], coords[j])));
  return {
    ok: true,
    status: 200,
    json: async () => ({ code: 'Ok', distances, durations: distances.map((r) => r.map((d) => d / SPEED)) }),
  };
};

const cost = (point) => {
  const times = participants.map((p) => {
    const dist = roadDistance(p, point);
    return MODES[p.mode].fromDriving(dist / SPEED, dist);
  });
  return Math.max(...times) + 0.35 * mean(times);
};

/* ── 1. mediana geometrica ────────────────────────────────────────────────── */
const median = geometricMedian(participants);
assert.ok(Number.isFinite(median.lat) && Number.isFinite(median.lon), 'mediana valida');

/* ── 2. punto scelto ──────────────────────────────────────────────────────── */
const best = await findMeetingPoint(participants);
assert.equal(best.source, 'osrm', 'usa la matrice OSRM quando disponibile');
assert.equal(best.times.length, participants.length);

const lats = participants.map((p) => p.lat);
const lons = participants.map((p) => p.lon);
assert.ok(best.point.lat > Math.min(...lats) - 0.02 && best.point.lat < Math.max(...lats) + 0.02, 'latitudine nell\'area del gruppo');
assert.ok(best.point.lon > Math.min(...lons) - 0.02 && best.point.lon < Math.max(...lons) + 0.02, 'longitudine nell\'area del gruppo');

/* ── 3. qualità rispetto all'ottimo su griglia fitta ──────────────────────── */
let optimum = Infinity;
for (let lat = 45.435; lat <= 45.49; lat += 0.0005) {
  for (let lon = 9.15; lon <= 9.215; lon += 0.0006) {
    optimum = Math.min(optimum, cost({ lat, lon }));
  }
}
const gap = cost(best.point) / optimum - 1;
assert.ok(gap < 0.05, `entro il 5% dall'ottimo (gap ${(gap * 100).toFixed(1)}%)`);
assert.ok(osrmCalls <= 4, `poche chiamate di rete (${osrmCalls})`);

/* ── 4. fallback senza rete ───────────────────────────────────────────────── */
globalThis.fetch = async () => { throw new Error('offline'); };
const offline = await findMeetingPoint(participants);
assert.equal(offline.source, 'estimate', 'ricade sulle stime geometriche');
assert.ok(offline.times.every((t) => Number.isFinite(t) && t > 0), 'tempi stimati validi');

console.log('✓ punto scelto:', best.point.lat.toFixed(5), best.point.lon.toFixed(5),
  '| gap dall\'ottimo', `${(gap * 100).toFixed(1)}%`, '| chiamate OSRM', osrmCalls);
console.log('✓ tempi:', participants.map((p, i) => `${p.name} ${formatDuration(best.times[i])}`).join(', '));
console.log('✓ fallback offline:', offline.times.map(formatDuration).join(', '));
console.log('\nTutti i test passati.');
