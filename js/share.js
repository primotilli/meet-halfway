import { formatDuration, formatDistance } from './utils.js';

/** Link universale: apre Google Maps, Apple Maps o l'app di navigazione predefinita. */
export const mapsLink = ({ lat, lon }) =>
  `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lon.toFixed(6)}`;

/**
 * Messaggio pronto da incollare in chat: dove, quanto ci mette ognuno, link alla mappa.
 */
export function buildShareText({ meeting, participants, place = null }) {
  const lines = [];
  lines.push('🎯 Ci vediamo a metà strada!');
  lines.push('');

  if (place) {
    lines.push(`${place.icon} *${place.name}* — ${place.categoryLabel}`);
    const where = place.address || `nei pressi di ${meeting.label}`;
    lines.push(`📍 ${where} · ${formatDistance(place.distance)} dal punto d'incontro`);
  } else {
    lines.push(`📍 *${meeting.label}*`);
    if (meeting.detail) lines.push(meeting.detail);
  }

  lines.push('');
  lines.push('⏱️ Tempi stimati:');
  for (const p of participants) {
    lines.push(`• ${p.displayName}: ${formatDuration(p.seconds)} ${p.modeIcon}`);
  }

  lines.push('');
  lines.push(`🗺️ ${mapsLink(place || meeting)}`);
  return lines.join('\n');
}

/** Condivisione nativa dove supportata, altrimenti WhatsApp. */
export async function share(text, { title = "Punto d'incontro" } = {}) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text });
      return 'native';
    } catch (err) {
      if (err.name === 'AbortError') return 'cancelled';
    }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  return 'whatsapp';
}

/** Apre direttamente WhatsApp, senza passare dal foglio di condivisione del sistema. */
export function shareOnWhatsApp(text) {
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}
