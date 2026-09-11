import { ENDPOINTS } from './config.js';
import { escapeHtml, formatDuration, initials } from './utils.js';

let map = null;
let layer = null;
const placeMarkers = new Map();

/** Attende Leaflet: se la CDN principale fallisce, il mirror arriva poco dopo. */
async function whenLeafletReady(timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (typeof window.L === 'undefined') {
    if (Date.now() > deadline) throw new Error('Leaflet non disponibile');
    await new Promise((r) => setTimeout(r, 60));
  }
}

export async function createMap(element) {
  if (map) return map;
  await whenLeafletReady();
  map = L.map(element, { zoomControl: false, attributionControl: true });
  L.tileLayer(ENDPOINTS.tiles, {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  layer = L.layerGroup().addTo(map);
  return map;
}

/** Disegna partenze, punto d'incontro e locali consigliati. */
export function renderResult({ participants, meeting, places = [], onPlaceClick }) {
  if (!map) return;
  layer.clearLayers();
  placeMarkers.clear();

  participants.forEach((p, i) => {
    L.marker([p.lat, p.lon], {
      icon: pin('pin--start', escapeHtml(initials(p.name, String(i + 1))), 34),
      title: p.name,
    })
      .bindPopup(
        `<strong>${escapeHtml(p.displayName)}</strong><br>${escapeHtml(p.address || '')}` +
        (p.seconds ? `<br>${p.modeIcon} ${formatDuration(p.seconds)}` : '')
      )
      .addTo(layer);

    L.polyline([[p.lat, p.lon], [meeting.lat, meeting.lon]], {
      color: '#0f766e',
      weight: 2,
      opacity: .5,
      dashArray: '4 7',
    }).addTo(layer);
  });

  L.marker([meeting.lat, meeting.lon], {
    icon: pin('pin--meet', '📍', 42),
    zIndexOffset: 1000,
    title: 'Punto d\'incontro',
  })
    .bindPopup(`<strong>Punto d'incontro</strong><br>${escapeHtml(meeting.label || '')}`)
    .addTo(layer);

  places.forEach((place, i) => {
    const marker = L.marker([place.lat, place.lon], {
      icon: pin('pin--place', String(i + 1), 28),
      title: place.name,
    })
      .bindPopup(`<strong>${escapeHtml(place.name)}</strong><br>${escapeHtml(place.categoryLabel)}`)
      .addTo(layer);
    marker.on('click', () => onPlaceClick?.(place));
    placeMarkers.set(place.id, marker);
  });

  const bounds = L.latLngBounds([
    ...participants.map((p) => [p.lat, p.lon]),
    [meeting.lat, meeting.lon],
  ]);
  map.fitBounds(bounds, { padding: [45, 45], maxZoom: 16 });
  // Leaflet misura male il contenitore se la mappa nasce nascosta.
  setTimeout(() => map.invalidateSize(), 60);
}

/** Centra e apre il popup di un locale scelto dalla lista. */
export function focusPlace(place) {
  if (!map) return;
  map.flyTo([place.lat, place.lon], 17, { duration: .6 });
  placeMarkers.get(place.id)?.openPopup();
}

function pin(modifier, content, size) {
  return L.divIcon({
    className: '',
    html: `<div class="pin ${modifier}"><span>${content}</span></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size],
    popupAnchor: [0, -size + 6],
  });
}
