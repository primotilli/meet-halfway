import { ENDPOINTS, TIMEOUTS, MODES } from './config.js';
import { fetchJson, haversine, offsetPoint, mean } from './utils.js';

const BEARINGS = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * Trova il punto d'incontro più equo fra i partecipanti.
 *
 * Strategia: generiamo dei candidati attorno alla mediana geometrica, chiediamo a OSRM
 * la matrice dei tempi/distanze reali su strada e scegliamo il candidato che minimizza
 * il tempo del partecipante più sfortunato (con il tempo medio come spareggio).
 * Un secondo giro più fitto raffina il vincitore.
 *
 * @param {Array<{lat:number, lon:number, mode:string}>} participants
 * @param {(step:string) => void} [onProgress]
 */
export async function findMeetingPoint(participants, onProgress = () => {}) {
  const points = participants.map((p) => ({ lat: p.lat, lon: p.lon }));
  const center = geometricMedian(points);
  const spread = Math.max(300, mean(points.map((p) => haversine(p, center))));

  onProgress('Calcolo le rotte di ognuno');
  const coarse = [center, ...ring(center, spread * 0.35), ...ring(center, spread * 0.7)];
  let best = await evaluate(participants, coarse);

  onProgress('Affino il punto più equo');
  const fine = [
    best.point,
    ...ring(best.point, Math.max(120, spread * 0.16)),
    ...ring(best.point, Math.max(60, spread * 0.07)),
  ];
  const refined = await evaluate(participants, fine);
  if (refined.score < best.score) best = refined;

  return best;
}

/** Valuta una lista di candidati e restituisce il migliore. */
async function evaluate(participants, candidates) {
  const matrix = await travelMatrix(participants, candidates);

  let best = null;
  candidates.forEach((point, j) => {
    const times = participants.map((_, i) => matrix.times[i][j]);
    if (times.some((t) => !Number.isFinite(t))) return;

    const worst = Math.max(...times);
    const avg = mean(times);
    const score = worst + 0.35 * avg;
    if (!best || score < best.score) {
      best = { point, times, score, worst, avg, source: matrix.source };
    }
  });

  if (!best) throw new Error('Non riesco a calcolare un punto d\'incontro per questi indirizzi.');
  return best;
}

/**
 * Matrice dei tempi partecipanti → candidati, tradotta nel mezzo di trasporto di ognuno.
 * Se OSRM non risponde ricadiamo su una stima geometrica (l'app resta usabile offline dal servizio).
 */
async function travelMatrix(participants, candidates) {
  const straight = participants.map((p) => candidates.map((c) => haversine(p, c)));

  let table = null;
  try {
    table = await osrmTable(participants, candidates);
  } catch (err) {
    console.warn('OSRM non disponibile, uso le stime geometriche:', err.message);
  }

  const times = participants.map((p, i) => {
    const model = MODES[p.mode] || MODES.car;
    return candidates.map((_, j) => {
      const duration = table?.durations?.[i]?.[j];
      const distance = table?.distances?.[i]?.[j];
      if (Number.isFinite(duration) && Number.isFinite(distance)) {
        return model.fromDriving(duration, distance);
      }
      return model.fallback(straight[i][j]);
    });
  });

  return { times, source: table ? 'osrm' : 'estimate' };
}

/** Chiamata al servizio `table` di OSRM (profilo driving, pubblico e gratuito). */
async function osrmTable(participants, candidates) {
  const coords = [...participants, ...candidates]
    .map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`)
    .join(';');

  const sources = participants.map((_, i) => i).join(';');
  const destinations = candidates.map((_, j) => participants.length + j).join(';');
  const url =
    `${ENDPOINTS.osrm}/table/v1/driving/${coords}` +
    `?sources=${sources}&destinations=${destinations}&annotations=duration,distance`;

  const data = await fetchJson(url, { timeout: TIMEOUTS.routing });
  if (data.code !== 'Ok') throw new Error(`OSRM: ${data.code}`);
  return data;
}

/** Corona di candidati attorno a un punto. */
function ring(center, radius) {
  return BEARINGS.map((b) => offsetPoint(center, radius, b));
}

/**
 * Mediana geometrica (Weiszfeld): il punto che minimizza la somma delle distanze.
 * Rispetto al baricentro è molto meno sensibile a un partecipante lontano.
 */
export function geometricMedian(points, iterations = 60) {
  let current = {
    lat: mean(points.map((p) => p.lat)),
    lon: mean(points.map((p) => p.lon)),
  };
  if (points.length <= 2) return current;

  for (let k = 0; k < iterations; k++) {
    let wSum = 0;
    let lat = 0;
    let lon = 0;
    for (const p of points) {
      const d = Math.max(1, haversine(p, current));
      const w = 1 / d;
      wSum += w;
      lat += p.lat * w;
      lon += p.lon * w;
    }
    const next = { lat: lat / wSum, lon: lon / wSum };
    const shift = haversine(current, next);
    current = next;
    if (shift < 1) break;
  }
  return current;
}
