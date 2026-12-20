# Meet Halfway 📍

Web app che trova il **punto d'incontro equo** per un gruppo di persone che partono da
posti diversi — e suggerisce dove fermarsi una volta lì.

Tre schermate, nessuna registrazione, nessuna API a pagamento: solo HTML, CSS e
JavaScript (moduli ES) serviti come file statici.

| Home (input) | Caricamento | Risultato |
|---|---|---|
| ![Home](docs/home.png) | ![Caricamento](docs/caricamento.png) | ![Risultato](docs/risultato.png) |

> Gli screenshot arrivano dal test end-to-end, quindi la mappa è simulata: in un browser
> vero al suo posto c'è la mappa Leaflet con i segnaposto.

## Come si usa

1. Aggiungi i partecipanti con il pulsante **+**, scrivi da dove parte ognuno
   (campo con autocompletamento, oppure ◎ per la posizione del dispositivo) e scegli
   il mezzo: 🚗 auto, 🚌 mezzi pubblici, 🚶 a piedi.
2. **Trova il Centro**.
3. Sul risultato: mappa con le partenze e il punto d'incontro, tempo di viaggio di
   ciascuno, e 4 locali (bar, caffetterie, ristoranti, parchi) proprio in quella zona.
   Ogni voce ha il pulsante **Condividi su WhatsApp** con il messaggio già pronto.

Gli indirizzi restano nel `localStorage` del browser: niente account, niente server,
niente dati che escono dal dispositivo (a parte le query ai servizi di mappe).

## Avvio locale

Serve un server HTTP qualsiasi — i moduli ES non funzionano da `file://`:

```bash
npm start                  # http://127.0.0.1:8080
# oppure
python3 -m http.server 8080
```

Per pubblicarla basta caricare la cartella su GitHub Pages, Netlify, Cloudflare Pages
o qualunque hosting statico: non c'è niente da compilare.

## Installarla sul telefono

È una PWA: si installa dalla pagina, non dagli store.

- **iPhone / iPad**: apri il sito **in Safari** → *Condividi* → **Aggiungi a Home**.
- **Android**: Chrome → menu **⋮** → **Installa app**.
- **Desktop**: icona di installazione nella barra degli indirizzi di Chrome o Edge.

Una volta installata parte a schermo intero e **si apre anche senza rete**: il
service worker tiene in cache il guscio dell'app, quindi rivedi la schermata di
partenza con i partecipanti già salvati. Ricerca indirizzi, calcolo del punto e
locali hanno comunque bisogno di internet — sono servizi esterni.

Se cambi qualcosa e l'app installata mostra ancora la versione vecchia: il
service worker si aggiorna alla riapertura successiva, perché ogni deploy
rinomina la cache col commit pubblicato.

## Come sceglie il punto

Il baricentro geografico è la risposta sbagliata: chi è a piedi o lontano dai mezzi
ci mette molto di più degli altri. L'app ragiona in **minuti**, non in chilometri
(`js/routing.js`):

1. **Punto di partenza della ricerca**: la *mediana geometrica* dei partecipanti
   (algoritmo di Weiszfeld), molto meno sensibile di una media a un partecipante isolato.
2. **Candidati**: il centro più due corone di 8 punti attorno, con raggio proporzionale
   a quanto è sparso il gruppo.
3. **Matrice dei tempi**: una sola chiamata al servizio `table` di OSRM restituisce
   tempi e distanze reali su strada da ogni partecipante a ogni candidato.
4. **Scelta**: vince il candidato che minimizza il tempo del partecipante *più
   sfortunato* (`max`), con il tempo medio come spareggio — è la definizione di "equo"
   che l'app adotta.
5. **Raffinamento**: un secondo giro di candidati più fitto attorno al vincitore.

Due chiamate di rete in tutto, e il risultato resta entro ~0,5% dall'ottimo calcolato
a forza bruta su una griglia fitta (verificato in `tests/routing.test.mjs`).

**Tempi per mezzo di trasporto** (`js/config.js`): l'auto usa i tempi reali di OSRM.
Per mezzi pubblici e spostamenti a piedi non esiste un servizio pubblico gratuito
senza chiave, quindi sono *stime* derivate dal percorso stradale (fattori dichiarati
in `MODES` e segnalati anche nell'interfaccia). Si sostituiscono con un'API vera
cambiando solo quel file.

## Servizi usati (tutti gratuiti, nessuna chiave)

| Cosa | Servizio | Dove |
|---|---|---|
| Mappa e segnaposto | [Leaflet](https://leafletjs.com) + tile OpenStreetMap | `js/map.js` |
| Ricerca indirizzi e nome del luogo | [Nominatim](https://nominatim.org) | `js/geocoding.js` |
| Tempi e distanze su strada | [OSRM](https://project-osrm.org) (server demo) | `js/routing.js` |
| Bar, caffè, ristoranti, parchi | [Overpass API](https://overpass-api.de) | `js/places.js` |

Sono servizi offerti dalla comunità: l'app rispetta le loro *usage policy* (richieste
a Nominatim in coda, massimo una al secondo; risultati in cache; una sola chiamata a
OSRM per giro) e **degrada senza rompersi** se non rispondono — se OSRM non è
raggiungibile i tempi diventano stime geometriche, se Overpass tace resta comunque il
punto d'incontro. Per un uso serio conviene ospitare le proprie istanze di OSRM e
Overpass, o passare a un servizio con chiave.

## Struttura

```
index.html                 le tre schermate + il template di un partecipante
css/styles.css             stile mobile-first, tema chiaro
js/config.js               endpoint, modelli di viaggio per mezzo, costanti
js/utils.js                geometria (haversine, offset), debounce, code, formattazione
js/geocoding.js            Nominatim: autocomplete, reverse, posizione del dispositivo
js/routing.js              mediana geometrica, candidati, matrice OSRM, scelta del punto
js/places.js               Overpass: locali vicini, ordinati e alternati per categoria
js/map.js                  Leaflet: segnaposto, collegamenti, inquadratura
js/share.js                messaggio pronto e apertura di WhatsApp / condivisione nativa
js/app.js                  stato, interfaccia, flusso delle tre schermate
sw.js                      service worker: avvio senza rete, app installabile
manifest.webmanifest       nome, colori e icone dell'app installata
tests/routing.test.mjs     algoritmo del punto d'incontro (senza browser)
tests/e2e.mjs              flusso completo in Chromium, con i servizi simulati
tests/offline.mjs          avvio senza rete con il service worker attivo
```

## Test

```bash
npm test             # algoritmo: equità, area, fallback offline
npm run test:e2e     # flusso a 3 schermate in Chromium (richiede: npx playwright install chromium)
npm run test:offline # il service worker fa partire l'app con la rete staccata
npm run test:all     # tutti e tre
SHOT=1 node tests/e2e.mjs   # salva gli screenshot in screenshots/
```

Il test end-to-end simula Leaflet, Nominatim, OSRM e Overpass: verifica l'app, non i
servizi di terze parti, e gira senza rete.

## Pubblicazione

Il sito è fatto di soli file statici: si pubblica così com'è, senza build.

**La prima attivazione è manuale, una volta sola.** Nessun workflow può farla
al posto tuo: il token di GitHub Actions non ha il diritto di creare il sito
Pages (`configure-pages` risponde *Resource not accessible by integration*).
Si fa in *Settings → Pages*, scegliendo una delle due sorgenti:

- **Source: GitHub Actions** — da lì in poi ci pensa
  `.github/workflows/pages.yml`: a ogni push su `main` esegue il test
  dell'algoritmo e pubblica solo i file che servono a runtime (`index.html`,
  `css/`, `js/`, `assets/`, `manifest.webmanifest`), lasciando fuori test,
  screenshot e file di progetto. Finché Pages non è attivo il workflow non
  fallisce: si ferma con un avviso.
- **Source: Deploy from a branch**, ramo `main`, cartella `/ (root)` —
  pubblica l'intero repository senza passare dal workflow, che a quel punto è
  superfluo e conviene rimuovere. Il file `.nojekyll` nella radice evita che
  Pages passi i file per Jekyll.

In entrambi i casi il sito esce su `https://<utente>.github.io/meet-halfway/`.

Due cose da sapere prima di pubblicare:

- **Pages su un repository privato richiede un piano a pagamento** (GitHub Pro
  o superiore). Con un account gratuito il repository va reso pubblico.
- **Il sito pubblicato è raggiungibile da chiunque**, anche se il repository
  resta privato: i siti Pages ad accesso riservato esistono solo su Enterprise
  Cloud. Ed essendo un'app che gira nel browser, il suo JavaScript è comunque
  leggibile da chi apre la pagina. Non ci sono chiavi o segreti nel codice,
  quindi non c'è nulla da esporre, ma vale la pena saperlo.

Va bene lo stesso qualunque hosting statico (Netlify, Cloudflare Pages, un
server proprio): basta servire la radice del repository.

## Limiti noti e prossimi passi

- I tempi di mezzi pubblici e a piedi sono stime: il passo successivo è un'istanza
  OpenTripPlanner o un servizio GTFS per gli orari reali.
- Il server demo di OSRM è pensato per lo sviluppo, non per il traffico di produzione.
- Nessuna condivisione del link "da riaprire": il messaggio WhatsApp contiene il punto,
  non lo stato dell'app. Un link con i partecipanti codificati nell'URL sarebbe il
  modo più semplice per aggiungerla.
