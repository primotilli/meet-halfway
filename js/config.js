/**
 * Endpoint pubblici e gratuiti (OpenStreetMap ecosystem).
 * Nessuna chiave API: se un servizio non risponde, l'app degrada su stime geometriche.
 */
export const ENDPOINTS = {
  nominatim: 'https://nominatim.openstreetmap.org',
  osrm: 'https://router.project-osrm.org',
  overpass: [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ],
  tiles: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
};

export const TIMEOUTS = {
  geocode: 8000,
  routing: 12000,
  places: 20000,
};

/**
 * Modelli di viaggio.
 * `car` usa i tempi reali di OSRM (profilo driving del server demo).
 * `transit` e `foot` non hanno un servizio pubblico gratuito senza chiave, quindi li
 * stimiamo: sono approssimazioni dichiarate come tali nell'interfaccia.
 */
export const MODES = {
  car: {
    id: 'car',
    label: 'Auto',
    icon: '🚗',
    // tempo = durata OSRM in auto
    fromDriving: (duration) => duration,
    // fallback senza rete: velocità media urbana + tempo di parcheggio
    fallback: (meters) => (meters * 1.3) / 9.7 + 180,
  },
  transit: {
    id: 'transit',
    label: 'Mezzi',
    icon: '🚌',
    // i mezzi seguono la rete stradale ma con fermate e attese
    fromDriving: (duration) => duration * 1.9 + 300,
    fallback: (meters) => (meters * 1.4) / 5.0 + 300,
  },
  foot: {
    id: 'foot',
    label: 'A piedi',
    icon: '🚶',
    // a piedi si taglia rispetto al percorso in auto (sensi unici, isole pedonali)
    fromDriving: (_duration, meters) => (meters * 0.85) / 1.35,
    fallback: (meters) => (meters * 1.2) / 1.35,
  },
};

export const DEFAULT_MODE = 'car';

/** Ricerca dei locali attorno al punto d'incontro. */
export const PLACES = {
  radii: [400, 700, 1200],   // raggi crescenti finché non troviamo abbastanza risultati
  wanted: 4,
};

export const STORAGE_KEY = 'meet-halfway:participants:v1';
