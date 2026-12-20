import { DEFAULT_MODE, MODES, STORAGE_KEY } from './config.js';
import { searchAddress, reverseGeocode, locateMe } from './geocoding.js';
import { findMeetingPoint } from './routing.js';
import { findPlaces } from './places.js';
import { createMap, renderResult, focusPlace } from './map.js';
import { buildShareText, share, shareOnWhatsApp, mapsLink } from './share.js';
import {
  debounce, escapeHtml, formatDistance, formatDuration, initials, uid,
} from './utils.js';

/* ───────────────── Stato ───────────────── */

const state = {
  participants: [],
  result: null,
};

const el = {
  screens: {
    home: document.getElementById('screen-home'),
    loading: document.getElementById('screen-loading'),
    result: document.getElementById('screen-result'),
  },
  list: document.getElementById('participants'),
  addBtn: document.getElementById('add-participant'),
  findBtn: document.getElementById('find-center'),
  error: document.getElementById('home-error'),
  loadingStatus: document.getElementById('loading-status'),
  title: document.getElementById('result-title'),
  address: document.getElementById('result-address'),
  times: document.getElementById('result-times'),
  fairness: document.getElementById('result-fairness'),
  places: document.getElementById('places'),
  placesEmpty: document.getElementById('places-empty'),
  sharePoint: document.getElementById('share-point'),
  openMaps: document.getElementById('open-maps'),
  back: document.getElementById('back-home'),
  template: document.getElementById('tpl-participant'),
};

const displayName = (p, index) => p.name.trim() || `Persona ${index + 1}`;

/* ───────────────── Partecipanti ───────────────── */

function addParticipant(data = {}) {
  const participant = {
    id: uid(),
    name: '',
    address: '',
    detail: '',
    lat: null,
    lon: null,
    mode: DEFAULT_MODE,
    ...data,
  };
  state.participants.push(participant);
  mountParticipant(participant);
  updateListState();
  return participant;
}

function removeParticipant(id) {
  state.participants = state.participants.filter((p) => p.id !== id);
  el.list.querySelector(`[data-id="${id}"]`)?.remove();
  updateListState();
  persist();
}

function updateListState() {
  el.list.dataset.count = String(state.participants.length);
  el.list.querySelectorAll('[data-id]').forEach((node, i) => {
    const participant = state.participants[i];
    if (!participant) return;
    node.querySelector('[data-avatar]').textContent = initials(participant.name, String(i + 1));
    node.querySelector('[data-name]').placeholder = `Persona ${i + 1}`;
  });
}

function mountParticipant(participant) {
  const node = el.template.content.firstElementChild.cloneNode(true);
  node.dataset.id = participant.id;

  const nameInput = node.querySelector('[data-name]');
  const addressInput = node.querySelector('[data-address]');
  const suggestions = node.querySelector('[data-suggestions]');
  const locateBtn = node.querySelector('[data-locate]');

  nameInput.value = participant.name;
  addressInput.value = participant.address;
  if (participant.lat != null) addressInput.dataset.state = 'ok';

  node.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.setAttribute('aria-checked', String(btn.dataset.mode === participant.mode));
    btn.addEventListener('click', () => {
      participant.mode = btn.dataset.mode;
      node.querySelectorAll('[data-mode]').forEach((b) =>
        b.setAttribute('aria-checked', String(b === btn)));
      persist();
    });
  });

  nameInput.addEventListener('input', () => {
    participant.name = nameInput.value;
    updateListState();
    persist();
  });

  node.querySelector('[data-remove]').addEventListener('click', () => {
    if (state.participants.length <= 2) return;
    removeParticipant(participant.id);
  });

  wireAutocomplete({ participant, addressInput, suggestions });

  locateBtn.addEventListener('click', async () => {
    locateBtn.dataset.busy = '1';
    try {
      const place = await locateMe();
      applyPlace(participant, addressInput, place);
      hide(suggestions);
    } catch (err) {
      showError(err.message);
    } finally {
      delete locateBtn.dataset.busy;
    }
  });

  el.list.appendChild(node);
}

/* ───────────────── Autocomplete ───────────────── */

function wireAutocomplete({ participant, addressInput, suggestions }) {
  let items = [];
  let cursor = -1;

  const run = debounce(async (query) => {
    try {
      const near = state.participants.find((p) => p.lat != null && p.id !== participant.id);
      items = await searchAddress(query, { near });
      cursor = -1;
      renderSuggestions();
    } catch {
      hide(suggestions);
    }
  }, 350);

  function renderSuggestions() {
    if (!items.length) {
      suggestions.innerHTML = '<li class="is-empty">Nessun risultato</li>';
      suggestions.hidden = false;
      return;
    }
    suggestions.innerHTML = items
      .map((item, i) => `
        <li role="option" data-index="${i}" aria-selected="${i === cursor}">
          <strong>${escapeHtml(item.label)}</strong>
          <small>${escapeHtml(item.detail)}</small>
        </li>`)
      .join('');
    suggestions.hidden = false;
  }

  addressInput.addEventListener('input', () => {
    participant.address = addressInput.value;
    participant.lat = null;
    participant.lon = null;
    delete addressInput.dataset.state;
    const query = addressInput.value.trim();
    if (query.length < 3) {
      run.cancel();
      hide(suggestions);
      return;
    }
    run(query);
  });

  addressInput.addEventListener('keydown', (event) => {
    if (suggestions.hidden || !items.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      cursor = (cursor + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      renderSuggestions();
    } else if (event.key === 'Enter' && cursor >= 0) {
      event.preventDefault();
      choose(items[cursor]);
    } else if (event.key === 'Escape') {
      hide(suggestions);
    }
  });

  suggestions.addEventListener('mousedown', (event) => {
    const li = event.target.closest('[data-index]');
    if (!li) return;
    event.preventDefault();
    choose(items[Number(li.dataset.index)]);
  });

  addressInput.addEventListener('blur', () => setTimeout(() => hide(suggestions), 120));

  function choose(item) {
    if (!item) return;
    applyPlace(participant, addressInput, item);
    hide(suggestions);
  }
}

function applyPlace(participant, input, place) {
  participant.address = [place.label, place.detail].filter(Boolean).join(', ');
  participant.detail = place.detail || '';
  participant.lat = place.lat;
  participant.lon = place.lon;
  input.value = participant.address;
  input.dataset.state = 'ok';
  hideError();
  persist();
}

const hide = (node) => {
  node.hidden = true;
  node.innerHTML = '';
};

/* ───────────────── Flusso principale ───────────────── */

async function handleFindCenter() {
  hideError();

  const missing = [];
  for (const [index, participant] of state.participants.entries()) {
    if (participant.lat != null) continue;
    if (!participant.address.trim()) {
      showError('Inserisci l\'indirizzo di partenza di tutti i partecipanti.');
      return;
    }
    missing.push({ participant, index });
  }

  el.findBtn.disabled = true;
  try {
    // Indirizzi digitati ma non confermati dal menu: li risolviamo al volo.
    if (missing.length) {
      setStatus('Cerco gli indirizzi');
      showScreen('loading');
      for (const { participant, index } of missing) {
        const [first] = await searchAddress(participant.address, { limit: 1 });
        if (!first) {
          showScreen('home');
          showError(`Non trovo l'indirizzo di ${displayName(participant, index)}. Prova a essere più specifico.`);
          return;
        }
        participant.lat = first.lat;
        participant.lon = first.lon;
        participant.detail = first.detail;
        const input = el.list.querySelector(`[data-id="${participant.id}"] [data-address]`);
        if (input) input.dataset.state = 'ok';
      }
      persist();
    }

    showScreen('loading');
    setStatus('Metto insieme le partenze');

    const best = await findMeetingPoint(state.participants, setStatus);

    setStatus('Guardo cosa c\'è in zona');
    const meeting = { lat: best.point.lat, lon: best.point.lon, label: 'Punto d\'incontro', detail: '' };
    try {
      const place = await reverseGeocode(meeting.lat, meeting.lon, 17);
      meeting.label = place.label || meeting.label;
      meeting.detail = place.detail || '';
    } catch {
      /* il nome è un dettaglio: senza, mostriamo comunque le coordinate */
    }

    state.result = {
      meeting,
      source: best.source,
      participants: state.participants.map((p, i) => ({
        ...p,
        displayName: displayName(p, i),
        modeIcon: (MODES[p.mode] || MODES.car).icon,
        seconds: best.times[i],
      })),
    };

    showScreen('result');
    renderMeeting();

    // Prima la mappa con partenze e punto d'incontro, poi i locali quando arrivano.
    let mapReady = true;
    try {
      await createMap(document.getElementById('map'));
      renderResult({ participants: state.result.participants, meeting, places: [] });
    } catch (mapErr) {
      mapReady = false;
      console.warn('Mappa non disponibile:', mapErr.message);
    }

    const places = await findPlaces(meeting);
    state.result.places = places;
    renderPlaces(places);
    if (mapReady) {
      renderResult({
        participants: state.result.participants,
        meeting,
        places,
        onPlaceClick: highlightPlaceCard,
      });
    }
  } catch (err) {
    console.error(err);
    showScreen('home');
    showError(err.message || 'Qualcosa è andato storto. Riprova fra un momento.');
  } finally {
    el.findBtn.disabled = false;
  }
}

/* ───────────────── Risultato ───────────────── */

function renderMeeting() {
  const { meeting, participants, source } = state.result;

  el.title.textContent = meeting.label;
  el.address.textContent = meeting.detail;
  el.openMaps.href = mapsLink(meeting);

  const slowest = Math.max(...participants.map((p) => p.seconds));
  el.times.innerHTML = participants
    .map((p) => `
      <li${p.seconds === slowest ? ' data-slowest="1"' : ''}>
        <span aria-hidden="true">${p.modeIcon}</span>
        ${escapeHtml(p.displayName)} <b>${formatDuration(p.seconds)}</b>
      </li>`)
    .join('');

  const fastest = Math.min(...participants.map((p) => p.seconds));
  const gap = Math.round((slowest - fastest) / 60);
  const fairness = gap <= 3
    ? 'Viaggio praticamente uguale per tutti.'
    : `Differenza massima fra i partecipanti: ${gap} min.`;
  el.fairness.textContent = source === 'osrm'
    ? `${fairness} Tempi su strada calcolati con OSRM (auto); mezzi e a piedi sono stime.`
    : `${fairness} Servizio di routing non raggiungibile: tempi stimati sulle distanze.`;

  el.places.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
  el.placesEmpty.hidden = true;
}

function renderPlaces(places) {
  if (!places.length) {
    el.places.innerHTML = '';
    el.placesEmpty.hidden = false;
    return;
  }

  el.placesEmpty.hidden = true;
  el.places.innerHTML = places
    .map((place, i) => `
      <div class="place" data-place="${escapeHtml(place.id)}" role="button" tabindex="0">
        <span class="place__icon" aria-hidden="true">${place.icon}</span>
        <div class="place__body">
          <p class="place__name">${i + 1}. ${escapeHtml(place.name)}</p>
          <p class="place__meta">${escapeHtml(place.categoryLabel)} · ${formatDistance(place.distance)} dal centro${
            place.openingHours ? ` · ${escapeHtml(place.openingHours)}` : ''
          }</p>
        </div>
        <button class="place__share" type="button" data-share="${escapeHtml(place.id)}"
                aria-label="Condividi ${escapeHtml(place.name)} su WhatsApp">💬</button>
      </div>`)
    .join('');
}

function highlightPlaceCard(place) {
  el.places.querySelectorAll('[data-place]').forEach((card) => {
    card.dataset.active = String(card.dataset.place === place.id);
  });
}

el.places.addEventListener('click', (event) => {
  const shareBtn = event.target.closest('[data-share]');
  if (shareBtn) {
    const place = state.result?.places?.find((p) => p.id === shareBtn.dataset.share);
    if (place) {
      shareOnWhatsApp(buildShareText({
        meeting: state.result.meeting,
        participants: state.result.participants,
        place,
      }));
    }
    return;
  }

  const card = event.target.closest('[data-place]');
  if (!card) return;
  const place = state.result?.places?.find((p) => p.id === card.dataset.place);
  if (place) {
    highlightPlaceCard(place);
    focusPlace(place);
  }
});

el.places.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const card = event.target.closest('[data-place]');
  if (!card) return;
  event.preventDefault();
  card.click();
});

el.sharePoint.addEventListener('click', () => {
  if (!state.result) return;
  share(buildShareText({
    meeting: state.result.meeting,
    participants: state.result.participants,
  }));
});

/* ───────────────── Schermate ───────────────── */

function showScreen(name) {
  Object.entries(el.screens).forEach(([key, node]) => {
    node.classList.toggle('screen--active', key === name);
  });
  window.scrollTo({ top: 0 });
  if (name === 'result' && history.state?.screen !== 'result') {
    history.pushState({ screen: 'result' }, '');
  }
}

const setStatus = (text) => { el.loadingStatus.textContent = text; };

function showError(message) {
  el.error.textContent = message;
  el.error.hidden = false;
}

const hideError = () => { el.error.hidden = true; };

el.back.addEventListener('click', () => history.state?.screen === 'result' ? history.back() : showScreen('home'));
window.addEventListener('popstate', () => showScreen('home'));

/* ───────────────── Persistenza locale (niente account) ───────────────── */

function persist() {
  try {
    const data = state.participants.map(({ name, address, detail, lat, lon, mode }) =>
      ({ name, address, detail, lat, lon, mode }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* modalità privata o storage pieno: l'app funziona lo stesso */
  }
}

function restore() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(data) && data.length >= 2) {
      data.slice(0, 8).forEach((p) => addParticipant(p));
      return true;
    }
  } catch {
    /* dati illeggibili: si riparte da zero */
  }
  return false;
}

/* ───────────────── Avvio ───────────────── */

el.addBtn.addEventListener('click', () => {
  if (state.participants.length >= 8) {
    showError('Per ora il massimo è 8 partecipanti.');
    return;
  }
  addParticipant();
  el.list.lastElementChild?.querySelector('[data-address]')?.focus();
});

el.findBtn.addEventListener('click', handleFindCenter);

if (!restore()) {
  addParticipant();
  addParticipant();
}

/* ───────────────── Installazione come app ───────────────── */

// Il service worker rende l'app installabile e la fa partire senza rete.
// 'sw.js' senza barra iniziale: si risolve sul percorso del sito, che su
// GitHub Pages è una sottocartella.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('Service worker non registrato:', err.message);
    });
  });
}
