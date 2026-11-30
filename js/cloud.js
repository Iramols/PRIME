// ========== SUPABASE CLOUD SYNC ==========
// localStorage blijft de snelle lees-cache voor de rest van de app
// (state.js leest nog steeds gewoon uit localStorage); dit bestand is
// de enige plek die met Supabase praat. Bij inloggen wordt de data van
// de actieve klant hierheen gekopieerd (hydrateFromCloud), en elke
// schrijfactie gaat voortaan via syncSet() i.p.v. rechtstreeks
// localStorage.setItem(), zodat lokaal en cloud gelijk blijven.

const SUPABASE_URL = 'https://thxknfjjcxuiktrehjyg.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_9HrqUSQL_kQ_rBJCHDm44w_24g7HB7U';

// De prime_*-sleutels die naar de cloud gesynchroniseerd worden.
// prime_custom_photos blijft bewust lokaal (gedeelde coach-content, niet klant-specifiek).
const CLOUD_KEYS = [
  'prime_profile',
  'prime_history',
  'prime_today',
  'prime_exdone',
  'prime_planning',
  'prime_wp_done',
  'prime_wp_removed',
  'prime_wp_ex_overrides',
  'prime_weekplan',
  'prime_programmas',
  'prime_custom_products',
  'prime_spraak_correcties',
  'prime_custom_meals',
  'prime_food_days',
  'prime_portiegewicht',
  'prime_dagstatus',
  'prime_voedingsfase',
  'prime_water',
  'prime_notes',
  'prime_weekmenus',
  'prime_weights',
  'prime_coach_reacties',
  'prime_reacties_gelezen',
  'prime_klant_antwoorden',
  'prime_reacties_verborgen',
  'prime_mijn_feedback',
  'prime_exercise_notes',
  'prime_custom_exercises',
  'prime_training_days',
  'prime_consent',
  'prime_onboarding'
];

// Sleutels waarvoor de SERVER altijd gelijk heeft: een lokale kopie mag hier nooit
// naar de cloud teruggeduwd worden. Toestemming en uitleg-gezien horen bij wat
// de coach/de database vastlegt: haalt de coach een akkoord weg (bv. om opnieuw
// te laten geven), dan moet dat ook op een apparaat gelden dat het lokaal nog
// onthoudt. Verschil met gewone data, waar een lokaal nog niet aangekomen
// wijziging juist beschermd wordt (zie hydrateFromCloud).
const SERVER_LEIDEND_KEYS = ['prime_consent', 'prime_onboarding', 'prime_coach_reacties'];

let _sb = null;
let activeClientId = null;

function getSupabase() {
  if (!_sb) {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      throw new Error('Supabase is nog niet geconfigureerd — vul SUPABASE_URL en SUPABASE_ANON_KEY in js/cloud.js in.');
    }
    _sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return _sb;
}

// ── Lokale "laatst zelf geschreven"-tijdstippen per sleutel ──
// Bugmelding: afgevinkte oefeningen (en andere voortgang) "resetten"
// soms vanzelf, zonder dat er iets in Training is aangepast. Oorzaak:
// syncSet() hieronder stuurt de cloud-upsert async en zonder wachten
// weg; als de pagina kort daarna herlaadt (bv. om een nieuwe versie te
// zien, of gewoon een normale refresh) VOORDAT die upsert de server
// heeft bereikt, werd dat verzoek door de paginanavigatie afgebroken --
// en haalde hydrateFromCloud() bij het opnieuw opstarten gewoon de oude
// (nog niet bijgewerkte) rij weer op en overschreef daarmee domweg de
// lokale, net gemaakte wijziging. Met een per-sleutel tijdstip van de
// laatste LOKALE schrijfactie kan hydrateFromCloud() zo'n lokaal-nog-
// niet-bevestigde wijziging herkennen en met rust laten i.p.v. hem te
// verliezen. Per klant-id genamespaced, want switchClient() herlaadt de
// pagina met een andere clientId -- zonder die scheiding zou het
// tijdstip van klant A anders ten onrechte klant B's cloud-data kunnen
// blokkeren (of, erger, klant A's lokale rommel naar klant B pushen).
function _syncTsKey(key, clientId) { return key + '__synctime__' + clientId; }
function _localSyncTs(key, clientId) {
  const v = localStorage.getItem(_syncTsKey(key, clientId));
  const n = v ? parseInt(v, 10) : 0;
  return isNaN(n) ? 0 : n;
}
function _markLocalSyncTs(key, clientId, ts) {
  try { localStorage.setItem(_syncTsKey(key, clientId), String(ts)); } catch (e) {}
}

// ---- "Nog niet bevestigd"-markering per sleutel (veilige synchronisatie, coach en klanten) ----
// Bugmelding: een telefoon die PRIME al open had en later opnieuw opstartte (bv. door
// automatisch opnieuw inloggen), overschreef de voeding die intussen op een ander
// apparaat was bijgewerkt. Oorzaak: hydrateFromCloud() liet "lokaal wint" afhangen van
// een vergelijking van tijdstippen van twee verschillende apparaatklokken. Veiliger:
// een toestel mag de cloud alleen overschrijven als het zelf een wijziging heeft die de
// cloud nog niet bevestigd heeft. Die markering wordt gezet in syncSet()/syncRemove()
// en pas gewist als de cloud de opslag bevestigt. Een toestel zonder zo'n openstaande
// wijziging neemt bij het opstarten altijd de cloud over, wat de klokken ook zeggen.
// Het token zorgt dat een bevestiging van een oudere opslag een nieuwere niet wist.
function _dirtyKey(clientId) { return 'prime_dirty__' + clientId; }
function _readDirty(clientId) {
  try { return JSON.parse(localStorage.getItem(_dirtyKey(clientId)) || '{}'); } catch (e) { return {}; }
}
function _writeDirty(clientId, d) {
  try { localStorage.setItem(_dirtyKey(clientId), JSON.stringify(d)); } catch (e) {}
}
function _markDirty(clientId, key) {
  const d = _readDirty(clientId);
  const tok = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  d[key] = tok;
  _writeDirty(clientId, d);
  return tok;
}
function _clearDirty(clientId, key, tok) {
  const d = _readDirty(clientId);
  if (d[key] !== undefined && d[key] === tok) { delete d[key]; _writeDirty(clientId, d); }
}
// Heeft dit toestel voor deze sleutel een wijziging die de cloud nog niet bevestigd heeft?
// De wachtrij van mislukte opslagen telt ook mee.
function _isDirty(clientId, key) {
  return _readDirty(clientId)[key] !== undefined || !!_readSyncQueue(clientId)[key];
}
// Geldt voor coach en klanten. (De oude regel op basis van klok-tijdstippen is vervangen.)
function _veiligeSyncActief() {
  return true;
}

// Haalt alle client_state-rijen van de opgegeven klant op en zet ze in
// localStorage onder dezelfde prime_*-sleutel, zodat de bestaande
// state.js/init()-flow ongewijzigd kan blijven werken.
async function hydrateFromCloud(clientId) {
  activeClientId = clientId;
  const sb = getSupabase();
  // probeOffline() is al eerder in het opstartproces gedraaid (zie
  // resolveSession() in auth.js) en hergebruikt hier dat resultaat i.p.v.
  // zelf opnieuw een netwerkpoging (met eigen tijdslimiet) te doen -- anders
  // stapelen de tijdslimieten van alle opstartstappen bij elkaar op.
  const { data, error } = (await probeOffline())
    ? { data: null, error: { message: 'Failed to fetch (offline)' } }
    : await withTimeout(
        sb.from('client_state').select('key, value, updated_at').eq('client_id', clientId),
        3000, { data: null, error: { message: 'Failed to fetch (timeout)' } }
      );

  if (error) {
    if (isNetworkError(error)) {
      // Geen internet: gewoon doorgaan met wat al lokaal staat (van de
      // laatste geslaagde synchronisatie), i.p.v. het opstarten van de app
      // hier af te breken. Zodra er weer verbinding is, lopen syncSet() en
      // een latere hydratie dit vanzelf weer bij.
      console.error('hydrateFromCloud: geen verbinding, ga door met lokale data:', error);
      return;
    }
    throw error;
  }

  // Veilige regel (nu alleen coach): lokaal wint alleen bij een echte, nog niet bevestigde wijziging.
  const veilig = _veiligeSyncActief();
  const serverKeys = new Set();
  const teHerpushen = []; // sleutels waar de lokale versie "wint" en dus nog naar de cloud moet

  (data || []).forEach(row => {
    if (!CLOUD_KEYS.includes(row.key)) return;
    serverKeys.add(row.key);
    const serverTs = row.updated_at ? new Date(row.updated_at).getTime() : 0;
    const localTs  = _localSyncTs(row.key, clientId);
    const lokaalWint = veilig ? _isDirty(clientId, row.key) : (localTs > serverTs);
    if (!SERVER_LEIDEND_KEYS.includes(row.key) && lokaalWint && localStorage.getItem(row.key) != null) {
      // Deze pagina heeft zelf recenter (mogelijk nog niet aangekomen)
      // lokaal geschreven dan wat er nu in de cloud staat -- niet
      // overschrijven, straks opnieuw proberen te versturen.
      teHerpushen.push(row.key);
      return;
    }
    try {
      localStorage.setItem(row.key, JSON.stringify(row.value));
      _markLocalSyncTs(row.key, clientId, serverTs);
    } catch (e) {
      // Bv. QuotaExceededError -- zonder deze try/catch brak dit de HELE
      // hydratie (en dus inloggen/klant kiezen) af zodra ook maar ÉÉN
      // sleutel te groot was (bv. eigen gerechten met veel foto's), met
      // een rauwe "Failed to execute 'setItem'"-melding op het
      // login-scherm tot gevolg. De cloud-waarde blijft intact (dat is de
      // bron van waarheid); alleen de lokale snelle cache voor DEZE ene
      // sleutel wordt overgeslagen, de rest van de hydratie gaat door.
      console.error('hydrateFromCloud: localStorage.setItem faalde voor ' + row.key + ':', e);
    }
  });

  // Sleutels zonder cloud-rij: alleen leegmaken als er ook geen "eigen,
  // nog te versturen" lokale claim op staat (dus een écht nieuw/leeg
  // account voor DEZE klant-id, geen slachtoffer van dezelfde race).
  CLOUD_KEYS.forEach(key => {
    if (serverKeys.has(key)) return;
    const lokaalClaim = veilig ? _isDirty(clientId, key) : (_localSyncTs(key, clientId) > 0);
    if (!SERVER_LEIDEND_KEYS.includes(key) && lokaalClaim && localStorage.getItem(key) != null) {
      teHerpushen.push(key);
      return;
    }
    localStorage.removeItem(key);
  });

  // Alsnog versturen wat lokaal won, zodat de cloud niet blijvend
  // achterloopt op wat deze pagina al lokaal heeft.
  teHerpushen.forEach(key => {
    try {
      const raw = localStorage.getItem(key);
      if (raw != null) syncSet(key, JSON.parse(raw));
    } catch (e) { console.error('hydrateFromCloud: herstel-push mislukt voor ' + key + ':', e); }
  });

  // Dit punt is alleen bereikt na een geslaagd cloud-verzoek hierboven --
  // een goed moment om ook meteen te kijken of er nog iets in de wachtrij
  // van een eerdere, mislukte sessie staat (bv. een vorige keer offline
  // afgesloten zonder dat alles al gesynchroniseerd was).
  flushSyncQueue();
}

// ========== WACHTRIJ VOOR MISLUKTE OPSLAG (fase 3: offline) ==========
// syncSet()/syncRemove() slaan altijd meteen lokaal op (zie hieronder), en
// proberen de cloud-kant async bij te werken. Mislukt die cloud-poging door
// geen internet, dan ging die wijziging tot nu toe VERLOREN richting de
// cloud -- pas bij een volgende hydrateFromCloud() (bv. een nieuwe
// paginalading) werd hij via teHerpushen hierboven alsnog opnieuw
// geprobeerd. Deze wachtrij lost dat sneller en betrouwbaarder op: een
// mislukte poging komt hier per sleutel in te staan (niet de waarde zelf --
// die staat al vers in localStorage, dus bij het opnieuw proberen wordt
// altijd de MEEST RECENTE lokale waarde verstuurd), en flushSyncQueue()
// probeert dat opnieuw zodra er weer verbinding lijkt te zijn. Eén open
// wachtrij per klant-id, zodat een coach die van klant wisselt de wachtrij
// van de vorige klant niet kwijtraakt of per ongeluk naar de verkeerde
// klant stuurt.
function _syncQueueKey(clientId) { return 'prime_sync_queue__' + clientId; }
function _readSyncQueue(clientId) {
  try { return JSON.parse(localStorage.getItem(_syncQueueKey(clientId)) || '{}'); } catch (e) { return {}; }
}
function _writeSyncQueue(clientId, q) {
  try { localStorage.setItem(_syncQueueKey(clientId), JSON.stringify(q)); } catch (e) {}
}
function _enqueueSync(clientId, key, type) {
  const q = _readSyncQueue(clientId);
  q[key] = { type: type, ts: Date.now() };
  _writeSyncQueue(clientId, q);
}
function _dequeueSync(clientId, key) {
  const q = _readSyncQueue(clientId);
  if (q[key]) { delete q[key]; _writeSyncQueue(clientId, q); }
}
// Voor fase 4 (zichtbaar maken wat nog wacht) en voor de verbindingsbanner.
function pendingSyncCount(clientId) {
  return Object.keys(_readSyncQueue(clientId || activeClientId)).length;
}

let _flushInProgress = false;
async function flushSyncQueue() {
  if (_flushInProgress) return;
  if (!activeClientId) return;
  const q = _readSyncQueue(activeClientId);
  const keys = Object.keys(q);
  if (!keys.length) return;
  _flushInProgress = true;
  const sb = getSupabase();
  for (const key of keys) {
    const entry = q[key];
    const tokVoor = _readDirty(activeClientId)[key];
    try {
      if (entry.type === 'delete' || localStorage.getItem(key) == null) {
        // 'delete' zelf, of inmiddels ook lokaal verwijderd (dan is de
        // oorspronkelijke 'upsert'-actie achterhaald): in beide gevallen
        // moet de cloud-rij weg.
        const { error } = await withTimeout(
          sb.from('client_state').delete().eq('client_id', activeClientId).eq('key', key),
          3000, { error: { message: 'Failed to fetch (timeout)' } }
        );
        if (error) throw error;
      } else {
        const value = JSON.parse(localStorage.getItem(key));
        const { error } = await withTimeout(
          sb.from('client_state').upsert({ client_id: activeClientId, key: key, value: value, updated_at: new Date().toISOString() }),
          3000, { error: { message: 'Failed to fetch (timeout)' } }
        );
        if (error) throw error;
      }
      _dequeueSync(activeClientId, key);
      _clearDirty(activeClientId, key, tokVoor);
    } catch (e) {
      console.error('flushSyncQueue: nog steeds mislukt voor ' + key + ':', e);
      // Niet stoppen: een andere sleutel zou wel kunnen lukken (bv. een
      // eerdere sleutel had toevallig een andere, inmiddels verholpen fout).
      // withTimeout() begrenst elke losse poging, dus een hele offline
      // wachtrij doorlopen kost nooit meer dan keys.length * 3s.
    }
  }
  _flushInProgress = false;
  noteSyncResult(pendingSyncCount(activeClientId) > 0 ? { message: 'pending' } : null);
}

// Elke 30s proberen als er nog iets in de wachtrij staat -- niet alleen op
// het 'online'-event vertrouwen, want navigator.onLine bleek in fase 1 niet
// altijd betrouwbaar (meldt soms 'online' zonder echte verbinding). Deze
// timer is vrijwel gratis zolang de wachtrij leeg is (flushSyncQueue()
// stopt dan meteen).
setInterval(function() { flushSyncQueue(); }, 30000);

// Vervangt localStorage.setItem('prime_x', JSON.stringify(v)) call sites:
// slaat lokaal op (voor directe herlees-snelheid) én synchroniseert async
// naar Supabase voor de actieve klant.
// Eén plek om te herkennen of een mislukte Supabase-aanroep kwam doordat er
// simpelweg geen internet was (i.p.v. een echte fout, zoals een verkeerd
// wachtwoord of een serverprobleem) -- gebruikt bij inloggen, het ophalen
// van het profiel en het hydrateren vanuit de cloud, zodat die alle drie op
// dezelfde manier "geen internet" herkennen en daar hetzelfde (vriendelijk,
// niet-blokkerend) mee omgaan.
function isNetworkError(err) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = String((err && err.message) || err || '');
  return /failed to fetch|networkerror|load failed|network request failed|timeout/i.test(msg);
}

// Bindt een Supabase-aanroep aan een harde tijdslimiet, ONGEACHT wat
// navigator.onLine zegt -- die bleek in de praktijk niet betrouwbaar genoeg
// (meldt soms nog "online" terwijl er geen echte verbinding is), waardoor
// het eerdere vangnet (dat alleen op navigator.onLine vertrouwde) bij het
// opstarten alsnog de volle, lange netwerk-timeout kon afwachten. timeoutData
// is wat teruggegeven wordt als de tijd verstrijkt, in dezelfde vorm als een
// normaal Supabase-antwoord ({ data, error } of { data: { session } }).
function withTimeout(promise, ms, timeoutData) {
  return Promise.race([
    promise,
    new Promise(function (resolve) {
      setTimeout(function () { resolve(timeoutData); }, ms);
    })
  ]);
}

// Eén korte, verse verbindingstest (klein bestand, korte tijdslimiet) --
// gebruikt door zowel probeOffline() (opstarten, hieronder) als door schermen
// die je pas een tijd NA het opstarten kunt openen (bv. Signalen), die dus
// niet op een oude, bij het opstarten al bepaalde uitkomst mogen vertrouwen.
async function _checkOffline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  try {
    const res = await withTimeout(
      fetch('version.json?probe=' + Date.now(), { cache: 'no-store' }),
      1500, null
    );
    return !(res && res.ok);
  } catch (e) {
    return true;
  }
}

// Eenmalige, snelle verbindingstest voor het hele opstartproces. Zonder dit
// probeert elke stap apart (inlogsessie, profiel, gegevens, klantenlijst)
// het netwerk met zijn eigen tijdslimiet -- zonder internet stapelen die
// limieten dan op tot een veelvoud (4-5 stappen x enkele seconden), ook al
// is elke stap zelf begrensd. Nu wordt vóór resolveSession() precies één
// keer getest of er verbinding is, en gebruiken alle stappen daarna
// datzelfde resultaat i.p.v. het zelf opnieuw te ontdekken. Gememoriseerd
// per pagina-lading (niet daarna opnieuw gecontroleerd): een enkele test is
// voor het OPSTARTEN voldoende. Gebruik voor een latere, verse controle
// (een scherm dat je pas een tijd na het opstarten opent) probeOfflineNow()
// hieronder, niet deze -- anders krijg je precies het probleem dat Signalen
// had: een verouderde "online"-uitkomst van bij het opstarten, terwijl de
// verbinding inmiddels al was weggevallen.
let _offlineProbePromise = null;
function probeOffline() {
  if (_offlineProbePromise) return _offlineProbePromise;
  _offlineProbePromise = _checkOffline();
  return _offlineProbePromise;
}

// Niet-gememoriseerd: voor een controle op het moment zelf, ongeacht wat
// probeOffline() bij het opstarten heeft vastgesteld. Zie Signalen
// (renderSignalenTab e.a. in history.js).
function probeOfflineNow() {
  return _checkOffline();
}

// ---- Verbindingsstatus ----
// PRIME werkt bewust alleen online. Zonder deze melding lijkt het bij een
// wegvallende verbinding alsof afvinken/opslaan 'gewoon' werkt, terwijl het
// alleen lokaal staat. _connOffline volgt de browser (online/offline events),
// _connSaveFailed wordt gezet als een cloud-opslag mislukt terwijl de browser
// zichzelf wel online noemt (bv. zwakke 4G) en gaat weer uit na een geslaagde
// opslag.
let _connOffline = (typeof navigator !== 'undefined' && navigator.onLine === false);
let _connSaveFailed = false;

// Fase 4: laat zien HOEVEEL wijzigingen er nog wachten op synchronisatie
// (i.p.v. alleen "opslaan lukte niet"), zodat je bv. weet of het veilig is
// om nu van toestel te wisselen. pendingSyncCount() leest de fase 3-
// wachtrij (cloud.js) -- die telling is nauwkeuriger dan de kale
// _connSaveFailed-vlag hieronder, dus heeft voorrang zodra er echt iets in
// de wachtrij staat. _connSaveFailed blijft als vangnet voor het zeldzame
// geval dat opslaan mislukt om een andere reden dan het netwerk (dus niets
// in de wachtrij, wél een mislukking) -- zie isNetworkError()/syncSet().
function updateConnBanner() {
  const el = document.getElementById('conn-banner');
  if (!el) return;
  const pending = pendingSyncCount();
  let msg = '';
  if (_connOffline) {
    msg = pending > 0 ? t('conn.offlinePending', { n: pending }) : t('conn.offline');
  } else if (pending > 0) {
    msg = t('conn.pendingSync', { n: pending });
  } else if (_connSaveFailed) {
    msg = t('conn.saveFailed');
  }
  el.textContent = msg;
  el.style.display = msg ? '' : 'none';
  // De groene verversbalk (zelfde plek bovenin) verbergen zolang er een verbindings- of opslagmelding is,
  // en bij een rode update-melding: anders ligt hij over de donkere melding heen en zie je die niet meer.
  // Zonder verbinding kan Verversen toch niets, en met wachtende wijzigingen is verversen niet nuttig.
  const groen = document.getElementById('ververs-banner');
  if (groen) groen.style.display = (_verversBalkToegestaan && !msg && !_updateBeschikbaar) ? '' : 'none';
}

function noteSyncResult(error) {
  // Altijd verversen (niet alleen bij een wijzigende failed/niet-failed-
  // vlag): sinds fase 4 toont de banner ook het AANTAL nog wachtende
  // wijzigingen, en dat aantal kan best veranderen (bv. van 2 naar 1) zonder
  // dat de vlag zelf van waarde wisselt -- de oude kortsluiting hierboven
  // zou de banner dan met een verouderd aantal laten staan.
  _connSaveFailed = !!error;
  updateConnBanner();
}

window.addEventListener('offline', function() { _connOffline = true; updateConnBanner(); });

// Zelfde controle als het zelf-ververs-scriptje bovenin index.html, maar dat
// draait maar één keer, bij het laden van de pagina -- een tabblad dat al een
// tijdje open staat merkt een nieuwe push dus nooit vanzelf op. Hier wordt
// diezelfde controle herhaald zolang de app open blijft (elke 5 minuten, en
// bij elke reconnect), maar in plaats van stil te herladen (dat zou midden in
// iets kunnen gebeuren) tonen we een banner met een knop, zodat de gebruiker
// zelf kiest wanneer hij herlaadt.
let _updateBeschikbaar = false;
// Wordt true na het inloggen (zie bootApp in auth.js): vanaf dan mag de groene verversbalk getoond worden.
let _verversBalkToegestaan = false;
async function checkForNewBuild() {
  if (_updateBeschikbaar || typeof window.PRIME_BUILD === 'undefined') return;
  try {
    const res = await fetch('version.json?ts=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return;
    const v = await res.json();
    if (!v || !v.build || v.build === window.PRIME_BUILD) return;
    _updateBeschikbaar = true;
    const el = document.getElementById('update-banner');
    if (el) el.style.display = '';
    const groen = document.getElementById('ververs-banner');
    if (groen) groen.style.display = 'none'; // rood (nieuwe versie) gaat voor groen
  } catch (e) {}
}
setInterval(checkForNewBuild, 5 * 60 * 1000);

// Ruwe momentopname (géén parsing nodig) van alles wat hieronder ververst
// wordt, puur om na afloop te kunnen zien of er ECHT iets veranderd is --
// zie de 'online'-listener hieronder.   als scheidingsteken sluit
// toevallige overlap tussen twee sleutels uit.
function _clientDataSnapshot() {
  return CLOUD_KEYS.concat(['prime_prime_meals', 'prime_prime_programmas', 'prime_prime_products'])
    .map(function(k) { return localStorage.getItem(k) || ''; })
    .join(' ');
}

window.addEventListener('online', function() {
  _connOffline = false;
  updateConnBanner();
  checkForNewBuild();
  // _connSaveFailed wordt bewust NIET hier al op false gezet: pas nadat
  // flushSyncQueue() de wachtrij ook echt heeft leeggekregen (of er was
  // toch niets in de wachtrij, in welk geval flushSyncQueue() zelf meteen
  // klaar is). Anders verdwijnt de melding soms al vóór de wachtrij
  // daadwerkelijk is bijgewerkt.
  flushSyncQueue();
  // De app kan tijdens een internet-onderbreking gewoon open zijn
  // gebleven (dus geen nieuwe opstart, waar dit anders vanzelf bij zou
  // gebeuren) -- daarom hier dezelfde volledige ververs opnieuw uitvoeren
  // als bij het opstarten, zodat gemiste wijzigingen (van jezelf op een
  // ander toestel, of -- voor de gedeelde PRIME-inhoud -- van de coach)
  // alsnog binnenkomen. hydrateFromCloud() overschrijft een lokale, nog
  // niet verzonden wijziging nooit zomaar (zie teHerpushen hierboven), dus
  // dit is ook veilig als er nog iets in de wachtrij stond.
  //
  // hydrateFromCloud() gebruikt zelf probeOffline() -- die onthoudt zijn
  // uitkomst voor de rest van de pagina-lading (bedoeld zodat het
  // opstarten zelf niet steeds opnieuw hoeft te proberen). Was de pagina
  // ooit tijdens het opstarten al als offline vastgesteld, dan zou
  // hydrateFromCloud() hier anders die verouderde "offline"-uitkomst
  // blijven hergebruiken, ook al meldt de browser nu juist weer online te
  // zijn -- vandaar dat die herinnering hier expliciet gewist wordt, zodat
  // deze aanroep een eigen, verse controle doet.
  _offlineProbePromise = null;

  if (!activeClientId) return; // nog niet ingelogd/gehydrateerd: niets om te verversen

  // Ververste data komt alleen in localStorage terecht -- de app leest
  // gewone klantgegevens (voedingslog, trainingslog, weekplanning, etc.)
  // maar één keer in, bij het opstarten, in vaste variabelen (bv.
  // foodDays/dayLog in state.js). Een achtergrond-ververs zonder herlaad
  // zou dus wél de opslag bijwerken, maar niet het scherm dat je al open
  // hebt staan. Om dat te vermijden: bij een ECHTE wijziging (dus niet bij
  // elke online-flikkering zonder gevolg) de pagina herladen, zodat alles
  // gegarandeerd vers wordt ingelezen -- dezelfde, al beproefde weg als bij
  // het opstarten zelf. De twee PRIME-ververs-functies bestaan pas na
  // inloggen (lazy-geladen app-scripts, zie APP_SCRIPTS), vandaar de
  // typeof-check.
  const voorSnapshot = _clientDataSnapshot();
  const taken = [hydrateFromCloud(activeClientId).catch(function(e) { console.error('online: hydrateFromCloud faalde:', e); })];
  if (typeof primeMealsRefreshFromCloud === 'function') {
    taken.push(primeMealsRefreshFromCloud().catch(function(e) { console.error('online: primeMealsRefreshFromCloud faalde:', e); }));
  }
  if (typeof primeProductsRefreshFromCloud === 'function') {
    taken.push(primeProductsRefreshFromCloud().catch(function(e) { console.error('online: primeProductsRefreshFromCloud faalde:', e); }));
  }
  if (typeof primeProgRefreshFromCloud === 'function') {
    taken.push(primeProgRefreshFromCloud().catch(function(e) { console.error('online: primeProgRefreshFromCloud faalde:', e); }));
  }
  Promise.all(taken).then(function() {
    if (_clientDataSnapshot() !== voorSnapshot) location.reload();
  });
});
document.addEventListener('DOMContentLoaded', updateConnBanner);

// ========== AUTOMATISCH VERVERSEN BIJ TERUGKEREN NAAR DE APP ==========
// Gebruik je PRIME op meerdere apparaten (telefoon, werk-pc, prive-pc), dan
// toont een toestel dat al open stond nog de gegevens van het moment waarop
// het geladen werd. Zodra je terugkeert naar de app (tabblad/venster weer
// actief, telefoon uit de zak) wordt hier gecontroleerd of de cloud nieuwere
// gegevens heeft. Zo ja: de pagina wordt herladen (dezelfde bewezen weg als
// bij het opstarten en bij het terugkomen van internet), tenzij je midden in
// een invoer zit; dan verschijnt alleen een banner met een knop.
// Geldt voor coach en klanten.
const TERUG_VERVERS_MIN_MS = 15000; // niet vaker dan eens per 15 seconden
let _terugVerversBezig = false;
let _terugVerversLaatst = 0;

// Vergelijkt gegevens op inhoud, niet op tekst: Postgres (jsonb) geeft de
// velden van een object in een andere volgorde terug dan JSON.stringify ze
// lokaal wegschreef. Zonder dit zou elke keer terugkeren na een eigen
// wijziging ten onrechte als "nieuwe gegevens" tellen.
function _canonJson(v) {
  if (Array.isArray(v)) return '[' + v.map(_canonJson).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map(function(k) { return JSON.stringify(k) + ':' + _canonJson(v[k]); }).join(',') + '}';
  }
  return JSON.stringify(v);
}
function _clientDataSnapshotCanon() {
  return CLOUD_KEYS.concat(['prime_prime_meals', 'prime_prime_programmas', 'prime_prime_products'])
    .map(function(k) {
      const raw = localStorage.getItem(k);
      if (raw == null) return '';
      try { return _canonJson(JSON.parse(raw)); } catch (e) { return raw; }
    })
    .join('|');
}

// Is dit element echt zichtbaar (niet verborgen op een ander scherm of tab)?
function _zichtbaar(el) {
  return !!(el && (el.offsetWidth || el.offsetHeight || (el.getClientRects && el.getClientRects().length)));
}

// Staat er in dit zichtbare tekstveld iets dat je zou kwijtraken bij een herlaad?
function _tekstveldMetInhoud(el) {
  if (!el || !_zichtbaar(el)) return false;
  const tag = el.tagName;
  if (el.isContentEditable) return !!(el.textContent || '').trim();
  if (tag === 'TEXTAREA') return !!(el.value || '').trim();
  if (tag === 'INPUT') {
    const t = (el.type || 'text').toLowerCase();
    if (t === 'text' || t === 'search' || t === 'email' || t === 'url' || t === 'tel') return !!(el.value || '').trim();
  }
  return false;
}

// True als je nu midden in iets zit dat een herlaad zou wegvegen: een zichtbaar tekstveld met tekst erin, een
// zichtbaar open venster, of een zichtbaar formulier waar al iets is ingevuld. Verborgen of lege formulieren
// (bv. een formulier dat op een ander scherm open is blijven staan) tellen niet mee.
function _invoerBezig() {
  if (_tekstveldMetInhoud(document.activeElement)) return true;
  const open = document.querySelectorAll('.overlay.open, .portion-modal-wrap.open');
  for (let i = 0; i < open.length; i++) { if (_zichtbaar(open[i])) return true; }
  const formulieren = ['am-form-wrap', 'ap-form-card', 'apr-form-wrap', 'ae-form-wrap'];
  for (let k = 0; k < formulieren.length; k++) {
    const f = document.getElementById(formulieren[k]);
    if (!f || !_zichtbaar(f)) continue;
    const velden = f.querySelectorAll('input, textarea');
    for (let j = 0; j < velden.length; j++) { if (_tekstveldMetInhoud(velden[j])) return true; }
  }
  return false;
}

// Onthoudt waar je was (scherm, subtab, gekozen datum, scrollstand) zodat
// herstelSchermStaat() in app.js je na het herladen op dezelfde plek terugzet.
// sessionStorage: geldt alleen voor dit tabblad en alleen voor die ene herlaad.
function bewaarSchermStaat(zonderDatums) {
  try {
    const st = { scroll: Math.round(window.scrollY || 0) };
    const scr = document.querySelector('.screen.active');
    st.screen = scr ? scr.id.replace('screen-', '') : 'home';
    if (st.screen === 'voeding') {
      st.foodTab = ['basis', 'primemeals', 'log', 'add', 'addmeal', 'week'].find(function(x) {
        const e = document.getElementById('foodtab-' + x);
        return e && e.style.display !== 'none';
      }) || null;
      if (!zonderDatums && typeof currentLogDate !== 'undefined') st.foodDate = currentLogDate;
    }
    if (st.screen === 'training') {
      if (typeof activeTrainingTab !== 'undefined') st.trainTab = activeTrainingTab;
      if (!zonderDatums && typeof currentTrainingDate !== 'undefined') st.trainDate = currentTrainingDate;
    }
    if (st.screen === 'history') {
      st.histTab = ['stats', 'voeding', 'programma'].find(function(x) {
        const b = document.getElementById('htab-' + x);
        return b && b.classList.contains('active');
      }) || null;
    }
    if (st.screen === 'beheer') {
      st.beheerTab = ['training', 'producten'].find(function(x) {
        const b = document.getElementById('btab-' + x);
        return b && b.classList.contains('active');
      }) || null;
    }
    sessionStorage.setItem('prime_scherm_staat', JSON.stringify(st));
  } catch (e) {}
}

// Herlaadt de pagina en keert daarna terug op dezelfde plek. Gebruikt door de
// automatische verversing en door de knoppen in de update- en datameldingen.
function verversNu(zonderMelding, zonderDatums) {
  bewaarSchermStaat(zonderDatums);
  if (!zonderMelding) { try { sessionStorage.setItem('prime_data_ververst', '1'); } catch (e) {} }
  location.reload();
}

// Haalt de nieuwste gegevens uit de cloud op. Geeft true terug als er iets
// nieuws binnenkwam (dan moet het scherm opnieuw ingelezen worden).
async function _haalNieuwsteGegevensOp() {
  _offlineProbePromise = null; // verse verbindingscheck, zie de 'online'-listener hierboven
  const voor = _clientDataSnapshotCanon();
  const taken = [hydrateFromCloud(activeClientId)];
  if (typeof primeMealsRefreshFromCloud === 'function') taken.push(primeMealsRefreshFromCloud());
  if (typeof primeProductsRefreshFromCloud === 'function') taken.push(primeProductsRefreshFromCloud());
  if (typeof primeProgRefreshFromCloud === 'function') taken.push(primeProgRefreshFromCloud());
  await Promise.all(taken.map(function(p) {
    return Promise.resolve(p).catch(function(e) { console.error('ververs:', e); });
  }));
  return _clientDataSnapshotCanon() !== voor;
}

// Zit je midden in een invoer terwijl er nieuwere gegevens zijn: de groene
// verversbalk krijgt dan een andere tekst, i.p.v. dat de pagina herlaadt.
function zetVerversBalkOpNieuw() {
  const txt = document.getElementById('ververs-text');
  if (txt) {
    txt.setAttribute('data-i18n', 'app.dataNewer');
    txt.textContent = t('app.dataNewer');
  }
}

async function verversBijTerugkeer() {
  if (_terugVerversBezig || !activeClientId) return;
  if (navigator.onLine === false) return;
  const nu = Date.now();
  if (nu - _terugVerversLaatst < TERUG_VERVERS_MIN_MS) return;
  _terugVerversLaatst = nu;
  _terugVerversBezig = true;
  try {
    if (!(await _haalNieuwsteGegevensOp())) return; // niets nieuws
    if (_invoerBezig()) { zetVerversBalkOpNieuw(); return; }
    verversNu();
  } catch (e) {
    console.error('verversBijTerugkeer faalde:', e);
  } finally {
    _terugVerversBezig = false;
  }
}

// De knop "Verversen" in de groene balk bovenin: altijd direct ophalen, ook
// midden in een invoer (je tikt er bewust op) en zonder wachttijd.
async function verversKnop() {
  if (_terugVerversBezig || !activeClientId) return;
  if (_datumNu() !== _appDatum) { verversNu(true, true); return; } // nieuwe dag: scherm van gisteren vervangen
  _terugVerversBezig = true;
  const btn = document.getElementById('ververs-btn');
  if (btn) btn.disabled = true;
  try {
    _offlineProbePromise = null;
    if (navigator.onLine === false || await probeOffline()) {
      showToast(t('app.refreshOffline'), true);
      return;
    }
    if (await _haalNieuwsteGegevensOp()) { verversNu(); return; }
    showToast(t('app.upToDate'));
  } catch (e) {
    console.error('verversKnop faalde:', e);
    try { showToast(t('app.refreshFailed'), true); } catch (e2) {}
  } finally {
    _terugVerversBezig = false;
    if (btn) btn.disabled = false;
  }
}

// ---- Nieuwe dag: de app is blijven openstaan over middernacht ----
// Het Dashboard bepaalt "vandaag" alleen bij het opbouwen van het scherm. Blijft de app open staan, dan
// toonde hij 's ochtends nog de avond van gisteren. Daarom onthouden we de datum waarop de pagina is
// geladen en vergelijken die bij terugkeren naar de app en elke minuut.
function _datumNu() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
let _appDatum = _datumNu();

// Geeft true terug als het een nieuwe dag is (en de pagina dus herlaadt of de balk getoond wordt).
function controleerNieuweDag() {
  if (!activeClientId) return false;
  if (_datumNu() === _appDatum) return false;
  if (_invoerBezig()) {
    const txt = document.getElementById('ververs-text');
    if (txt) { txt.setAttribute('data-i18n', 'app.newDay'); txt.textContent = t('app.newDay'); }
    const knop = document.getElementById('ververs-btn');
    if (knop) knop.onclick = function() { verversNu(true, true); };
    return true;
  }
  verversNu(true, true);
  return true;
}
setInterval(controleerNieuweDag, 60000);

document.addEventListener('visibilitychange', function() {
  if (!document.hidden && !controleerNieuweDag()) verversBijTerugkeer();
});
window.addEventListener('focus', function() { if (!controleerNieuweDag()) verversBijTerugkeer(); });
window.addEventListener('pageshow', function(e) { if (e.persisted && !controleerNieuweDag()) verversBijTerugkeer(); });

function syncSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // Bv. QuotaExceededError als de lokale opslag van de browser vol zit
    // (5-10MB per site). Laat dit bewust NIET de aanroeper laten crashen
    // — de cloud-sync hieronder heeft die beperking niet en kan de data
    // dus nog steeds veilig wegschrijven, ook al lukt de lokale cache niet.
    console.error('localStorage.setItem faalde voor ' + key + ':', e);
  }

  if (!CLOUD_KEYS.includes(key)) return;
  if (!activeClientId) return; // nog niet ingelogd/gehydrateerd

  // Meteen (synchroon, dus ook als de pagina vlak hierna herlaadt vóórdat
  // de upsert hieronder is aangekomen) vastleggen dat DEZE klant-sessie
  // deze sleutel zojuist lokaal heeft bijgewerkt -- zie hydrateFromCloud().
  _markLocalSyncTs(key, activeClientId, Date.now());
  const cid = activeClientId;
  const dirtyTok = _markDirty(cid, key);

  // De cloud-sync hieronder mag NOOIT de aanroeper laten crashen: syncSet()
  // wordt overal aangeroepen vlak vóór een DOM-update (bv. toggleFoodEaten,
  // addProductToLog), en een niet-opgevangen fout hier (bv. Supabase nog
  // niet geconfigureerd, of een synchrone fout in de query-opbouw) zou die
  // DOM-update anders stilletjes overslaan -- de klik lijkt dan "niets te
  // doen", terwijl de lokale opslag (hierboven) al wel gelukt is.
  try {
    const sb = getSupabase();
    sb.from('client_state')
      .upsert({ client_id: activeClientId, key, value, updated_at: new Date().toISOString() })
      .then(({ error }) => {
        if (!error) _clearDirty(cid, key, dirtyTok); // cloud heeft de opslag bevestigd
        if (error) console.error('syncSet upsert error voor ' + key + ':', error);
        // Netwerkfout: niet zomaar loggen en vergeten, maar in de wachtrij
        // zetten zodat flushSyncQueue() dit later (met de dan actuele
        // localStorage-waarde) alsnog verstuurt.
        if (error && isNetworkError(error)) _enqueueSync(activeClientId, key, 'upsert');
        noteSyncResult(error);
      }, (e) => {
        console.error('syncSet upsert faalde voor ' + key + ':', e);
        if (isNetworkError(e)) _enqueueSync(activeClientId, key, 'upsert');
        noteSyncResult(e);
      });
  } catch (e) {
    console.error('syncSet cloud-sync faalde voor ' + key + ':', e);
  }
}

// Vervangt localStorage.removeItem('prime_x') call sites: verwijdert
// lokaal én de bijbehorende rij in Supabase voor de actieve klant.
function syncRemove(key) {
  localStorage.removeItem(key);

  if (!CLOUD_KEYS.includes(key)) return;
  if (!activeClientId) return;

  // Meteen vastleggen dat DEZE sessie de sleutel zojuist lokaal heeft
  // verwijderd -- zelfde reden als in syncSet() hierboven.
  _markLocalSyncTs(key, activeClientId, Date.now());
  const cid = activeClientId;
  const dirtyTok = _markDirty(cid, key);

  const sb = getSupabase();
  sb.from('client_state')
    .delete()
    .eq('client_id', activeClientId)
    .eq('key', key)
    .then(({ error }) => {
      if (!error) _clearDirty(cid, key, dirtyTok);
      if (error) console.error('syncRemove delete error voor ' + key + ':', error);
      if (error && isNetworkError(error)) _enqueueSync(activeClientId, key, 'delete');
      noteSyncResult(error);
    }, (e) => {
      console.error('syncRemove delete faalde voor ' + key + ':', e);
      if (isNetworkError(e)) _enqueueSync(activeClientId, key, 'delete');
      noteSyncResult(e);
    });
}

// Coach-only: lijst van alle klant-profielen voor de klantkiezer.
// Bewaart bij een geslaagde ophaling een kopie in localStorage, en gebruikt
// die als vangnet zonder internet -- vooral voor de coach: de "welke klant
// bekeek je"-keuze staat alleen in sessionStorage (wist bij het écht
// afsluiten van PRIME, zie resolveSession() in auth.js), dus zonder dit zou
// de coach zonder internet nooit meer bij een klantscherm kunnen komen, ook
// niet bij een klant die hij/zij al eerder online bekeken heeft.
async function fetchClientList() {
  const sb = getSupabase();
  // Hergebruikt probeOffline(): zie de toelichting bij hydrateFromCloud() hierboven.
  const { data, error } = (await probeOffline())
    ? { data: null, error: { message: 'Failed to fetch (offline)' } }
    : await withTimeout(
        sb.from('profiles').select('id, display_name, role').eq('role', 'client').order('display_name'),
        3000, { data: null, error: { message: 'Failed to fetch (timeout)' } }
      );
  if (error) {
    if (isNetworkError(error)) {
      console.error('fetchClientList: geen verbinding, gebruik bewaarde lijst:', error);
      try { return JSON.parse(localStorage.getItem('prime_cached_clientlist') || '[]'); } catch (e) { return []; }
    }
    throw error;
  }
  try { localStorage.setItem('prime_cached_clientlist', JSON.stringify(data || [])); } catch (e) {}
  return data || [];
}

// Coach-only: haalt een paar specifieke client_state-sleutels op van EEN
// ANDERE klant dan de actieve, voor de Signalen-tab (overzicht over alle
// klanten heen). Schrijft NERGENS naar localStorage of activeClientId --
// alleen lezen, dus de lokale staat van de huidige (actieve) klant blijft
// volledig ongemoeid.
async function fetchClientStateFor(clientId, keys) {
  const sb = getSupabase();
  // Wordt in renderSignalenTab() per klant apart aangeroepen -- zonder
  // tijdslimiet zou dat bij meerdere klanten en geen internet oplopen tot
  // meerdere keren de volle netwerk-timeout. renderSignalenTab() zelf test
  // eerst al probeOffline() en slaat deze aanroep dan helemaal over; dit is
  // het vangnet voor als dat ooit ergens anders zonder die check gebeurt.
  const { data, error } = await withTimeout(
    sb.from('client_state').select('key, value').eq('client_id', clientId).in('key', keys),
    3000, { data: null, error: { message: 'Failed to fetch (timeout)' } }
  );
  if (error) { console.error('fetchClientStateFor faalde voor ' + clientId + ':', error); return {}; }
  const result = {};
  (data || []).forEach(row => { result[row.key] = row.value; });
  return result;
}

// Maximale bestandsgrootte van een geüploade foto (alle uploadplekken
// controleren hierop en tonen anders een melding zonder op te slaan).
const MAX_PHOTO_BYTES = 200 * 1024;

// ========== FEEDBACK (tabel 'feedback', zie supabase/feedback.sql) ==========
// Deelnemers sturen alleen; de coach leest, markeert en verwijdert.
async function sendFeedback(kind, message) {
  const sb = getSupabase();
  const { data: sessionData } = await withTimeout(
    sb.auth.getSession(), 3000, { data: { session: null } }
  );
  const session = sessionData.session;
  if (!session) return { error: { message: 'niet ingelogd' } };
  const nieuwId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : null;
  const verstuur = function(clientId) {
    return withTimeout(
      sb.from('feedback').insert({
        ...(nieuwId ? { id: nieuwId } : {}),
        client_id: clientId,
        kind: kind,
        message: message,
        app_build: window.PRIME_BUILD || null,
        user_agent: (navigator.userAgent || '').slice(0, 200)
      }),
      3000, { error: { message: 'Failed to fetch (timeout)' } }
    );
  };
  // De coach die bij een klant is ingelogd geeft feedback namens die klant (zie supabase/feedback_coach_insert.sql); lukt dat niet
  // (de regel is nog niet in Supabase gezet), dan blijft het bericht op naam van de coach staan i.p.v. verloren te gaan.
  const namens = (isPrimeCoach() && kind !== 'delete_request' && activeClientId && activeClientId !== session.user.id) ? activeClientId : null;
  let { error } = await verstuur(namens || session.user.id);
  if (error && namens) ({ error } = await verstuur(session.user.id));
  return { error: error || null, id: nieuwId };
}
// Coach-only: de naam die elke deelnemer zelf in Profiel heeft ingevuld
// (prime_profile.name), voor alle klanten in één vraag. Geeft {client_id: naam}.
// De inlognaam (profiles.display_name, bv. miep.tiep@client.local) blijft de
// terugval als iemand nog geen naam heeft ingevuld.
async function fetchProfileNames() {
  const { data, error } = await withTimeout(
    getSupabase().from('client_state').select('client_id, value').eq('key', 'prime_profile'),
    3000, { data: null, error: { message: 'Failed to fetch (timeout)' } }
  );
  if (error) { console.error('fetchProfileNames:', error); return {}; }
  const map = {};
  (data || []).forEach(r => { if (r.value && r.value.name && String(r.value.name).trim()) map[r.client_id] = String(r.value.name).trim(); });
  return map;
}

// Coach-only: wanneer elke deelnemer akkoord is gegaan met de voorwaarden
// (client_state.prime_consent = {version, date}). Geeft {client_id: {version, date}}.
async function fetchConsents() {
  const { data, error } = await withTimeout(
    getSupabase().from('client_state').select('client_id, value').eq('key', 'prime_consent'),
    3000, { data: null, error: { message: 'Failed to fetch (timeout)' } }
  );
  if (error) { console.error('fetchConsents:', error); return {}; }
  const map = {};
  (data || []).forEach(r => { if (r.value && r.value.date) map[r.client_id] = r.value; });
  return map;
}

async function fetchFeedbackList() {
  const sb = getSupabase();
  const { data, error } = await withTimeout(
    sb.from('feedback').select('*').order('created_at', { ascending: false }).limit(100),
    3000, { data: null, error: { message: 'Failed to fetch (timeout)' } }
  );
  return { data: data || [], error: error || null };
}
async function setFeedbackHandled(id, handled) {
  const { error } = await withTimeout(
    getSupabase().from('feedback').update({ handled: handled }).eq('id', id),
    3000, { error: { message: 'Failed to fetch (timeout)' } }
  );
  return error || null;
}
async function deleteFeedbackRow(id) {
  const { error } = await withTimeout(
    getSupabase().from('feedback').delete().eq('id', id),
    3000, { error: { message: 'Failed to fetch (timeout)' } }
  );
  return error || null;
}

// Zorgt dat een lijst foto-URL's alvast door de service worker gecachet
// wordt voor offline gebruik, zonder dat er ergens een <img> voor
// gerenderd hoeft te zijn -- sw.js kijkt bij het cachen alleen naar de
// URL zelf, niet naar hoe het verzoek is ontstaan, dus een kale fetch()
// triggert dezelfde cache-eerst-logica als een <img src>. Een foto die al
// gecachet is, komt zo meteen (goedkoop, geen download) terug -- er hoeft
// dus niet apart bijgehouden te worden welke foto's al bekend zijn, deze
// functie mag gerust steeds de hele actuele lijst opnieuw krijgen.
// Gebruikt na elke ververs van de gedeelde PRIME-gerechten/-programma's
// (primeMealsRefreshFromCloud() in food.js, primeProgRefreshFromCloud() in
// programmas.js), zodat een gerecht/programma dat nog nooit bekeken is
// straks ook zijn foto al klaar heeft staan i.p.v. alleen zijn gegevens.
function warmPhotoCache(urls) {
  (urls || []).forEach(function(url) {
    if (!url || url.indexOf('data:') === 0) return; // base64: al lokaal, niets te cachen
    fetch(url).catch(function() {});
  });
}

// ========== FOTO-OPSLAG (Supabase Storage) ==========
// Foto's van eigen producten/gerechten/oefeningen/programma's staan als los
// bestand in de bucket 'prime-photos' (zie supabase/photo_storage.sql); in
// de app-data komt alleen de publieke URL. Geeft die URL terug, of null als
// uploaden niet lukt (geen sessie, bucket nog niet aangemaakt, offline...) --
// aanroepers houden dan gewoon hun lokale base64-voorbeeld als terugval,
// dus een mislukte upload breekt nooit het opslaan zelf.
async function uploadPhotoToStorage(file) {
  try {
    const sb = getSupabase();
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return null;
    const ext = ((file.name || '').split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = session.user.id + '/' + Date.now() + '-' + Math.floor(Math.random() * 1e6) + '.' + ext;
    const { error } = await sb.storage.from('prime-photos').upload(path, file, { contentType: file.type || undefined, cacheControl: '31536000' });
    if (error) { console.error('uploadPhotoToStorage:', error); return null; }
    return sb.storage.from('prime-photos').getPublicUrl(path).data.publicUrl;
  } catch (e) {
    console.error('uploadPhotoToStorage faalde:', e);
    return null;
  }
}

// Eenmalige, idempotente omzetting van al opgeslagen base64-foto's
// (data:image/...) naar Storage-URL's, zodat ze bijna geen ruimte meer in
// de data/lokale opslag innemen. Werkt op de CLOUD-waarde van de sleutels van
// de actieve klant (niet op de lokale cache, die door een eerdere
// quota-fout verouderd kan zijn), en schrijft alleen terug als er echt iets
// vervangen is. Een foto die niet geüpload kan worden blijft gewoon base64.
// De coach ruimt daarbij ook de gedeelde PRIME-gerechten/-programma's op.
let _fotoMigratieBezig = false;
async function migrateBase64PhotosToStorage() {
  if (_fotoMigratieBezig || !activeClientId) return 0;
  _fotoMigratieBezig = true;
  const isData = v => typeof v === 'string' && v.startsWith('data:image/');
  const cache = {};
  let aantal = 0;
  const toUrl = async function(dataUrl) {
    if (cache[dataUrl] !== undefined) return cache[dataUrl];
    let url = null;
    try {
      const blob = await (await fetch(dataUrl)).blob();
      const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
      url = await uploadPhotoToStorage(new File([blob], 'foto.' + ext, { type: blob.type }));
    } catch (e) { console.error('foto-migratie: omzetten mislukt:', e); }
    cache[dataUrl] = url;
    if (url) aantal++;
    return url;
  };
  // Vervangt in-place; geeft terug of er iets veranderd is.
  const vervang = async function(node) {
    let changed = false;
    if (node && typeof node === 'object') {
      for (const k of Object.keys(node)) {
        const v = node[k];
        if (isData(v)) {
          const url = await toUrl(v);
          if (url) { node[k] = url; changed = true; }
        } else if (v && typeof v === 'object') {
          if (await vervang(v)) changed = true;
        }
      }
    }
    return changed;
  };
  try {
    const setters = {
      prime_custom_products: v => { customProducts = v; },
      prime_custom_meals: v => { customMeals = v; },
      prime_custom_exercises: v => { customExercises = v; },
      prime_training_days: v => { trainingDays = v; trainingDagLog = trainingDays[currentTrainingDate] || []; },
      prime_programmas: v => {},
      // Een gelogd product/gerecht bewaart zijn foto als eigen kopie op het
      // moment van loggen (zie food.js) -- die kopie leeft dus los van het
      // bronproduct en wordt NOOIT vanzelf gemigreerd als alleen dat
      // bronproduct hierboven wordt aangepakt. Bij dagelijks loggen kan dit
      // flink oplopen; vandaar hier apart meegenomen.
      prime_food_days: v => { foodDays = v; dayLog = foodDays[currentLogDate] || []; }
    };
    const rows = await fetchClientStateFor(activeClientId, Object.keys(setters));
    for (const key of Object.keys(rows)) {
      const waarde = rows[key];
      if (await vervang(waarde)) { syncSet(key, waarde); setters[key](waarde); }
    }
    if (typeof isPrimeCoach === 'function' && isPrimeCoach()) {
      const meals = await fetchPrimeMealsFromCloud();
      if (meals) {
        for (const m of meals) { if (await vervang(m)) await savePrimeMealToCloud(m); }
        primeMeals = meals;
        try { localStorage.setItem('prime_prime_meals', JSON.stringify(meals)); } catch (e) {}
      }
      const progs = await fetchPrimeProgramsFromCloud();
      if (progs) {
        for (const p of progs) { if (await vervang(p)) await savePrimeProgramToCloud(p); }
        primeProgLijst = progs;
        try { localStorage.setItem('prime_prime_programmas', JSON.stringify(progs)); } catch (e) {}
      }
    }
  } catch (e) {
    console.error('foto-migratie faalde:', e);
  }
  _fotoMigratieBezig = false;
  if (aantal > 0) console.log('foto-migratie: ' + aantal + " foto('s) naar Storage verplaatst");
  return aantal;
}

// ========== PRIME-PROGRAMMA'S (gedeeld, coach-only bewerkbaar) ==========
// Deze lopen bewust NIET via CLOUD_KEYS/syncSet (dat is per-klant-scoped in
// client_state), maar via een eigen, voor iedereen leesbare Supabase-tabel
// (prime_programs, zie supabase/prime_programs.sql), zodat elke klant
// dezelfde PRIME-programma's ziet ongeacht welk klant-account actief is.
// localStorage blijft wel gebruikt als snelle cache/offline-fallback.

// Gedeelde programma's, gerechten en weekmenu's kregen vroeger het voorvoegsel "PRIME-"; dat is nu "HP-".
// Oude namen worden bij het laden omgezet (de opgeslagen naam in de cloud verandert pas als de coach het item opnieuw opslaat).
const DELEN_PREFIX = 'HP-';
function delenNaam(naam) { return String(naam || '').replace(/^PRIME-[ ]*/i, DELEN_PREFIX); }
function heeftDelenPrefix(naam) { return /^(prime|hp)-/i.test(String(naam || '').trim()); }
function delenNamen(lijst) {
  return (Array.isArray(lijst) ? lijst : []).map(function(x) {
    if (!x || typeof x !== 'object') return x;
    const k = Object.assign({}, x);
    if (typeof k.naam === 'string') k.naam = delenNaam(k.naam);
    if (typeof k.name === 'string') k.name = delenNaam(k.name);
    return k;
  });
}

async function fetchPrimeProgramsFromCloud() {
  const sb = getSupabase();
  const { data, error } = await withTimeout(
    sb.from('prime_programs').select('id, value'),
    3000, { data: null, error: { message: 'Failed to fetch (timeout)' } }
  );
  if (error) { console.error('fetchPrimeProgramsFromCloud:', error); return null; }
  const list = delenNamen((data || []).map(row => row.value));
  try { localStorage.setItem('prime_prime_programmas', JSON.stringify(list)); } catch (e) { console.error(e); }
  return list;
}

// Geeft de fout terug (of null bij succes) -- zie de toelichting bij
// savePrimeMealToCloud() hierboven.
async function savePrimeProgramToCloud(prog) {
  const sb = getSupabase();
  const { error } = await withTimeout(
    sb.from('prime_programs').upsert({ id: prog.id, value: prog, updated_at: new Date().toISOString() }),
    3000, { error: { message: 'Failed to fetch (timeout)' } }
  );
  if (error) console.error('savePrimeProgramToCloud:', error);
  return error || null;
}

async function deletePrimeProgramFromCloud(id) {
  const sb = getSupabase();
  const { error } = await withTimeout(
    sb.from('prime_programs').delete().eq('id', id),
    3000, { error: { message: 'Failed to fetch (timeout)' } }
  );
  if (error) console.error('deletePrimeProgramFromCloud:', error);
  return error || null;
}

// ========== PRIME-GERECHTEN (gedeeld, coach-only bewerkbaar) ==========
// Zelfde opzet als hierboven, maar dan voor "Voeding > PRIME gerechten"
// (zie supabase/prime_meals.sql).

async function fetchPrimeMealsFromCloud() {
  const sb = getSupabase();
  const { data, error } = await withTimeout(
    sb.from('prime_meals').select('id, value'),
    3000, { data: null, error: { message: 'Failed to fetch (timeout)' } }
  );
  if (error) { console.error('fetchPrimeMealsFromCloud:', error); return null; }
  const list = delenNamen((data || []).map(row => row.value));
  try { localStorage.setItem('prime_prime_meals', JSON.stringify(list)); } catch (e) { console.error(e); }
  return list;
}

// Geeft de fout terug (of null bij succes) -- de aanroeper kan zo een
// "opgeslagen"-melding tonen die ook echt klopt i.p.v. altijd succes te
// beweren, ongeacht of de cloud-kant is gelukt (zie confirmPrimeMealSave()
// in food.js).
async function savePrimeMealToCloud(meal) {
  const sb = getSupabase();
  const { error } = await withTimeout(
    sb.from('prime_meals').upsert({ id: meal.id, value: meal, updated_at: new Date().toISOString() }),
    3000, { error: { message: 'Failed to fetch (timeout)' } }
  );
  if (error) console.error('savePrimeMealToCloud:', error);
  return error || null;
}

async function deletePrimeMealFromCloud(id) {
  const sb = getSupabase();
  const { error } = await withTimeout(
    sb.from('prime_meals').delete().eq('id', id),
    3000, { error: { message: 'Failed to fetch (timeout)' } }
  );
  if (error) console.error('deletePrimeMealFromCloud:', error);
  return error || null;
}
