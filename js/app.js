// ========== TOAST (korte melding: succes of fout) ==========
// Generiek herbruikbaar over de hele app, bv. na het kopiëren van
// maaltijden in Weekplanning. Bouwt het element bij eerste gebruik op
// en hergebruikt het daarna gewoon. isError=true (bv. "opslaan mislukt")
// toont 'm in rood i.p.v. de standaard salie-groene succeskleur -- die twee
// zagen er anders bijna hetzelfde uit, waardoor een mislukking nauwelijks
// opviel tussen alle gewone succesmeldingen.
let _toastTimer = null;
function showToast(msg, isError) {
  // Laat een eventueel actief invoerveld los (bv. het datumveld van de
  // kopieer-modal), zodat een mobiel toetsenbord meteen dichtklapt i.p.v.
  // de melding te verbergen tot na de timeout.
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();

  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.toggle('error', !!isError);
  el.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

// ========== NAVIGATIE ==========
function go(screen) {
  if (screen !== 'voeding' && typeof wmClearContext === 'function') wmClearContext();
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('screen-' + screen).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach((b, i) => {
    b.classList.toggle('active', ['home','voeding','training','coach','history','signalen','beheer','config'][i] === screen);
  });
  document.querySelectorAll('.bnav-btn[data-screen]').forEach(b => b.classList.toggle('active', b.dataset.screen === screen));
  const _bnavMore = document.getElementById('bnav-more');
  if (_bnavMore) _bnavMore.classList.toggle('active', screen === 'signalen' || screen === 'beheer' || screen === 'config' || screen === 'coach');
  closeMoreMenu();
  // Zonder dit bleef het Dashboard een bevroren momentopname tonen (bv. een
  // inmiddels verwijderde oefening) totdat de pagina werd herladen -- elk
  // ander scherm hieronder ververst zichzelf al wel bij elke tabwissel.
  // renderHome() is al veilig herhaaldelijk aan te roepen (gebeurt al bij
  // een taalwissel, zie rerenderCurrentScreen() in i18n.js).
  if (screen === 'home') renderHome();
  if (screen === 'history') renderHistory();
  if (screen === 'signalen') renderSignalenTab();
  if (screen === 'training') switchTrainingTab('dag');
  if (screen === 'beheer') { switchBeheerTab('training'); }
  if (screen === 'config') { renderConfigTab(); }
  if (screen === 'voeding') {
    // Voeding is altijd direct toegankelijk, ook zonder dat de dagelijkse
    // check-in is gedaan -- renderFood() toont het scherm zelf (geen
    // "eerst check-in doen"-blokkade meer) en zet o.a. het kcal-doel.
    renderFood();
    // Herbouw welke Voeding-tab nu ook actief is (bv. bij taalwissel),
    // i.p.v. altijd terug te springen naar de eerste tab.
    if (document.getElementById('foodtab-basis')?.style.display !== 'none') renderProducts();
    if (document.getElementById('foodtab-log')?.style.display !== 'none') renderDayLog();
    if (document.getElementById('foodtab-week')?.style.display !== 'none') renderFoodWeek();
    if (document.getElementById('foodtab-add')?.style.display !== 'none') renderAddProductTab();
    if (document.getElementById('foodtab-addmeal')?.style.display !== 'none') renderAddMealTab();
    updateLogDateBanner();
  }
}


// Coach-menu "Meer" van de onderbalk (telefoon).
function toggleMoreMenu() {
  const open = document.getElementById('more-menu').style.display === 'block';
  document.getElementById('more-menu').style.display = open ? 'none' : 'block';
  document.getElementById('more-backdrop').style.display = open ? 'none' : 'block';
}
function closeMoreMenu() {
  const m = document.getElementById('more-menu'), b = document.getElementById('more-backdrop');
  if (m) m.style.display = 'none';
  if (b) b.style.display = 'none';
}

// ========== HOMESCHERM ==========
// Losgetrokken uit init() zodat een taalwissel (setLang() -> rerenderCurrentScreen())
// dit scherm opnieuw kan opbouwen zonder de hele app-boot te herhalen.
let _checkoutObserverAttached = false;

function renderHome() {
  // Date greeting
  const h = new Date().getHours();
  const greetKey = h < 12 ? 'greeting.morning' : h < 17 ? 'greeting.afternoon' : 'greeting.evening';
  document.getElementById('hero-date').textContent = dayName(new Date().getDay()) + ' · ' + new Date().toLocaleDateString(dateLocale(), { day:'numeric', month:'long', year:'numeric' });
  const _voornaam = profielVoornaam(profile);
  document.getElementById('hero-greeting').textContent = t(greetKey) + (_voornaam ? ', ' + _voornaam : '') + '! 👋';

  // Stats
  updateStreak();
  updateHomePlannedSummary();

  // Check of vandaag al volledig is afgesloten (checkout gedaan, dus als
  // laatste/eerste item in history staat) -- dan check-in/checkout niet
  // opnieuw tonen, ook niet als renderHome() om wat voor reden dan ook
  // opnieuw draait (bv. bij taalwissel, zie i18n.js). Los van de
  // todayData-check hieronder: die alleen dekte de lopende dag (nog niet
  // afgesloten) en werd voorheen ten onrechte ook hergebruikt ná checkout,
  // waardoor je een dag meermaals kon afsluiten.
  const today = localDateStr();
  const alDagAfgesloten = history.length > 0 && history[0].date === today;
  const isVandaagActief = !alDagAfgesloten && todayData && todayData.date === today;

  document.getElementById('already-done-section').style.display = alDagAfgesloten ? 'block' : 'none';
  document.getElementById('day-section').style.display = isVandaagActief ? 'block' : 'none';
  if (typeof updateHomeWeightRows === 'function') updateHomeWeightRows();
  document.getElementById('checkin-section').style.display = (alDagAfgesloten || isVandaagActief) ? 'none' : 'block';
  // De ondertitel in de hero-banner ("Doe je check-in...") is anders
  // statische tekst die nooit meebeweegt met de staat van de dag -- klopte
  // dan niet meer zodra de dag al ingecheckt/afgesloten was (zie de kaart
  // eronder, die dat wél goed toont). Voor de "ingecheckt"-staat wordt hij
  // hieronder, samen met #day-summary, pas gezet zodra we weten of er ook
  // écht een training gepland staat -- anders beweert de tekst ten onrechte
  // dat alles al klaarstaat (zie #day-summary hieronder).
  if (alDagAfgesloten) {
    document.getElementById('hero-sub').innerHTML = t('home.alreadyDone.sub');
  } else if (!isVandaagActief) {
    document.getElementById('hero-sub').innerHTML = t('home.sub');
  }

  if (isVandaagActief) {
    trainingType = todayData.trainingType;
    checkin = todayData.checkin;
    const _wpEntry = (JSON.parse(localStorage.getItem('prime_planning') || '[]')).find(p => p.date === today) || null;
    if (_wpEntry) {
      const _wpDisp = wpGetDisplay(_wpEntry.schemaId);
      document.getElementById('day-title').textContent = t('home.pilotThanks');
      document.getElementById('home-training-badge').innerHTML = '<div class="training-type-badge badge-normal">' + _wpDisp.icon + ' ' + dispName(_wpDisp) + '</div>';
      // wpGetZichtbareOefeningen() i.p.v. wpGetOefeningen(): die laatste geeft
      // het hele programma-sjabloon terug, zonder rekening te houden met
      // oefeningen die voor déze specifieke dag verwijderd zijn (zie
      // wpGetRemoved() in weekplanning.js) -- zonder dit bleef een
      // verwijderde oefening dus gewoon in deze Dashboard-preview staan.
      const _wpOef = wpGetZichtbareOefeningen(today, _wpEntry.schemaId);
      document.getElementById('home-training-preview').innerHTML = homeTrainingPreviewHtml(today, _wpOef);
      document.getElementById('day-summary').innerHTML = t('day.summary.default');
      document.getElementById('hero-sub').innerHTML = t('day.summary.default');
    } else {
      document.getElementById('day-title').textContent = t('home.pilotThanks');
      document.getElementById('home-training-badge').innerHTML = homeNoPlanBadgeHtml(today);
      document.getElementById('home-training-preview').innerHTML = homeTrainingPreviewHtml(today, []);
      // Zelfde 2-regelige instructietekst als wanneer er wél een training
      // gepland staat -- of er een training gepland is, zie je al aan de
      // trainingskaart hierboven (badge + preview), dus dat hoeft hier niet
      // herhaald te worden.
      document.getElementById('day-summary').innerHTML = t('day.summary.default');
      document.getElementById('hero-sub').innerHTML = t('day.summary.default');
    }
    renderTraining();
    renderFood();
    buildTrainingSummary();
    buildFoodSummary();
    updateHomeMacros();
    updateTrainingDagBadge();
    applyCustomPhotos(); // Laad eigen foto's van coach
  }

  // Herbereken training summary zodra checkout zichtbaar wordt (eenmalig koppelen)
  const checkoutCard = document.getElementById('checkout-card');
  if (checkoutCard && 'IntersectionObserver' in window && !_checkoutObserverAttached) {
    _checkoutObserverAttached = true;
    const obs = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting && document.getElementById('day-section').style.display !== 'none') {
          buildTrainingSummary();
          buildFoodSummary();
        }
      });
    }, { threshold: 0.1 });
    obs.observe(checkoutCard);
  }

  // Dagstatus (Normaal/Rustdag/Ziek/Vrij): kaart bovenin, vraag bij de check-out en een zachtere toon.
  renderDagStatusKaart();
  renderCheckoutDagStatus();
  applyDagStatusTone();
  applyDagStatusTraining();
  try { renderNoteUI(); } catch (e) { console.error('renderNoteUI:', e); }
  try { msgBadgeVernieuw(); } catch (e) { console.error('msgBadgeVernieuw:', e); }
}

// ========== TRAINING AAN/UIT (profielinstelling) ==========
// Verbergt de Training-tab én alle trainingsgerelateerde onderdelen
// elders (dashboard-kaart, check-out samenvatting, Voortgang-statistieken)
// wanneer de coach dit voor een klant uitzet in het profiel.
function applyTrainingVisibility() {
  const enabled = profile.trainingEnabled !== false;

  const navBtn = document.getElementById('nav-btn-training');
  if (navBtn) navBtn.style.display = enabled ? '' : 'none';
  const bnavTraining = document.getElementById('bnav-training');
  if (bnavTraining) bnavTraining.style.display = enabled ? '' : 'none';

  const homeCard = document.getElementById('home-training-card');
  if (homeCard) homeCard.style.display = enabled ? '' : 'none';

  const checkoutBlock = document.getElementById('training-summary-block');
  if (checkoutBlock) checkoutBlock.style.display = enabled ? '' : 'none';
  const checkoutDivider = document.getElementById('divider-after-training-summary');
  if (checkoutDivider) checkoutDivider.style.display = enabled ? '' : 'none';

  const hTrainingsCard = document.getElementById('h-trainings-card');
  if (hTrainingsCard) hTrainingsCard.style.display = enabled ? '' : 'none';
  const historyStats = document.getElementById('history-main-stats');
  if (historyStats) historyStats.style.gridTemplateColumns = enabled ? 'repeat(4,1fr)' : 'repeat(3,1fr)';

  const progTabBtn = document.getElementById('htab-programma');
  if (progTabBtn) progTabBtn.style.display = enabled ? '' : 'none';
  const progTabContent = document.getElementById('hstab-content-programma');
  if (!enabled && progTabContent && progTabContent.style.display !== 'none' && typeof switchHistoryTab === 'function') {
    switchHistoryTab('stats');
  }

  const trainingScreen = document.getElementById('screen-training');
  if (!enabled && trainingScreen && trainingScreen.classList.contains('active')) {
    go('home');
  }

  try { applyFoodVisibility(); } catch (e) { console.error('applyFoodVisibility:', e); }
  try { applyWeightVisibility(); } catch (e) { console.error('applyWeightVisibility:', e); }
}

// ========== GEWICHT AAN/UIT (instelling van de coach in Config) ==========
// Verbergt de gewichtsvraag in de check-in, de gewichtsregel op het Dashboard en de gewichtskaart bij Voortgang. Al ingevulde
// gewichten blijven bewaard.
function applyWeightVisibility() {
  const enabled = profile.weightEnabled !== false;
  const toon = function(id, display) { const el = document.getElementById(id); if (el) el.style.display = enabled ? (display || '') : 'none'; };
  toon('cq-weight-card');
  toon('day-weight-row', 'flex');
  toon('done-weight-row', 'flex');
  toon('h-weight-card');
}

// ========== VOEDING AAN/UIT (instelling van de coach in Config) ==========
// Verbergt de Voeding-tab en alle voedingsonderdelen elders (dashboard, check-out, Voortgang) wanneer de coach dit voor een
// klant uitzet. De gegevens zelf blijven bewaard.
function applyFoodVisibility() {
  const enabled = profile.foodEnabled !== false;
  const toon = function(id, display) { const el = document.getElementById(id); if (el) el.style.display = enabled ? (display || '') : 'none'; };
  toon('nav-btn-voeding');
  toon('bnav-voeding');
  toon('home-food-card');
  toon('food-summary-block');
  toon('divider-after-food-summary');
  toon('h-kcal-card');
  toon('h-macro-card');
  toon('h-food-card');
  toon('htab-voeding');
  const plan = document.getElementById('home-planned-summary');
  if (plan && !enabled) plan.style.display = 'none';
  else if (typeof updateHomePlannedSummary === 'function') { try { updateHomePlannedSummary(); } catch (e) { console.error(e); } }
  const hVoeding = document.getElementById('hstab-content-voeding');
  if (!enabled && hVoeding && hVoeding.style.display !== 'none' && typeof switchHistoryTab === 'function') switchHistoryTab('stats');
  const voedingScreen = document.getElementById('screen-voeding');
  if (!enabled && voedingScreen && voedingScreen.classList.contains('active')) go('home');
}

// Zet je na een automatische verversing (zie verversNu()/bewaarSchermStaat() in cloud.js) terug op het scherm, de subtab, de datum en de scrollstand waar je was.
function herstelSchermStaat() {
  let st = null;
  try {
    st = JSON.parse(sessionStorage.getItem('prime_scherm_staat') || 'null');
    sessionStorage.removeItem('prime_scherm_staat');
  } catch (e) {}
  if (!st || !st.screen || st.screen === 'home' || !document.getElementById('screen-' + st.screen)) return;
  try {
    go(st.screen);
    if (st.screen === 'voeding' && st.foodTab) {
      switchFoodTab(st.foodTab);
      if (st.foodTab === 'log' && st.foodDate && st.foodDate !== fdTodayStr()) { switchLogDate(st.foodDate); renderDayLog(); }
    }
    if (st.screen === 'training' && st.trainTab) {
      switchTrainingTab(st.trainTab);
      if (st.trainTab === 'dag' && st.trainDate && st.trainDate !== _trainingToday()) { switchTrainingLogDate(st.trainDate); renderTrainingDag(); }
    }
    if (st.screen === 'history' && st.histTab) switchHistoryTab(st.histTab);
    if (st.screen === 'beheer' && st.beheerTab) switchBeheerTab(st.beheerTab);
  } catch (e) { console.error('herstelSchermStaat:', e); }
  const scroll = st.scroll || 0;
  if (scroll > 0) {
    setTimeout(function() { window.scrollTo(0, scroll); }, 150);
    setTimeout(function() { window.scrollTo(0, scroll); }, 600);
  }
}

// ========== INIT ==========
function init() {
  try { initInner(); } finally { revealApp(); }
}

function initInner() {
  try { weightLogMigreer(); } catch (e) { console.error('weightLogMigreer:', e); }
  try { msgStart(); } catch (e) { console.error('msgStart:', e); }
  const _wgBtn = document.getElementById('wg-import-btn'); // gewichten importeren: alleen voor de coach
  if (_wgBtn) _wgBtn.style.display = isPrimeCoach() ? '' : 'none';
  // Laad eigen foto's van coach als eerste stap
  applyCustomPhotos();

  // Eenmalige opschoning: verwijder eventuele al opgeslagen foto's uit
  // foodDays van vóór deze wijziging (konden de localStorage-quota
  // opvullen). Zie de toelichting bij stripPhotosFromFoodDays() in food.js.
  stripPhotosFromFoodDays();

  // "Mijn dag" start altijd op vandaag, gevuld met wat er voor die datum
  // al eerder gelogd was (bv. via Weekplanning, of van eerder vandaag).
  switchLogDate(fdTodayStr());

  applyTrainingVisibility();
  renderHome();

  // Niet-afgesloten check-in van een eerdere dag bewaren. Alleen met verbinding: dan is de lokale stand net uit de cloud gehaald.
  probeOffline().then(function(offline) {
    if (!offline && bewaarOpenCheckin()) renderHome();
  }).catch(function(e) { console.error('bewaarOpenCheckin:', e); });

  // HP-programma's (gedeeld) meteen ophalen: zonder deze lijst weet de app niet welke oefeningen bij een ingeplande HP-dag
  // horen en bleven dashboard en check-out leeg tot je bij Training was geweest. Alleen opnieuw tekenen als er iets veranderde.
  probeOffline().then(function(offline) {
    if (offline) return;
    const voor = localStorage.getItem('prime_prime_programmas') || '';
    return primeProgRefreshFromCloud().then(function() {
      if ((localStorage.getItem('prime_prime_programmas') || '') !== voor) refreshNaSessieWijziging();
    });
  }).catch(function(e) { console.error('HP-programmas bij opstarten:', e); });

  // Na een automatische verversing (zie verversBijTerugkeer() in cloud.js) even melden dat er nieuwe gegevens zijn binnengehaald.
  try {
    if (sessionStorage.getItem('prime_data_ververst')) {
      sessionStorage.removeItem('prime_data_ververst');
      setTimeout(function() { try { showToast(t('app.dataRefreshed')); } catch (e) {} }, 1200);
    }
  } catch (e) {}

  herstelSchermStaat();

  // Init coach chat
  const chat = document.getElementById('chat-area');
  if (!chat.children.length) {
    addMsg('coach', t('coach.greeting', { name: profile.name ? ' ' + profile.name : '' }));
  }

  // Net klaar met de uitleg en nog geen naam ingevuld: meteen Profiel openen.
  if (window._primeOpenProfile) { window._primeOpenProfile = false; try { openProfile(); } catch (e) {} }

  // Bestaande base64-foto's op de achtergrond naar Storage verplaatsen
  // (idempotent, zie migrateBase64PhotosToStorage() in cloud.js). Even
  // wachten zodat het opstarten zelf niet vertraagd wordt.
  setTimeout(function() {
    migrateBase64PhotosToStorage().then(function(n) {
      if (n > 0 && isPrimeCoach()) { try { showToast(t('photos.migrated', { n: n })); } catch (e) {} }
    });
  }, 4000);
}

loadPhotosFromFile(init);
