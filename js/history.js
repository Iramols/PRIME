// ========== HISTORY ==========
function resetVoortgang() {
  if (!confirm(t('history.confirmReset'))) return;
  history = [];
  todayData = null;
  exerciseDone = [];
  dagDone = {};
  ['prime_history','prime_today','prime_exdone','prime_wp_done'].forEach(function(k) {
    syncRemove(k);
  });
  renderHistory();
  document.getElementById('checkin-section').style.display = 'block';
  document.getElementById('day-section').style.display = 'none';
}

function renderHistory() {
  try { histStatusNotes(); } catch (e) { console.error('histStatusNotes:', e); }
  const total = history.length;
  if (total === 0) {
    document.getElementById('h-username').textContent = t('history.defaultTitle');
    document.getElementById('h-goal').textContent = '';
    document.getElementById('h-period').textContent = '';
    ['h-streak','h-best-streak','h-total','h-trainings'].forEach(function(id) {
      const el = document.getElementById(id); if (el) el.textContent = '0';
    });
    ['h-food-ondoel','h-food-teveel','h-food-teweinig'].forEach(function(id) {
      const el = document.getElementById(id); if (!el) return;
      el.textContent = '—';
      el.style.color = 'var(--muted)';
    });
    const bar = document.getElementById('h-food-log-bar'); if (bar) bar.style.width = '0%';
    const pct = document.getElementById('h-food-log-pct'); if (pct) pct.textContent = t('history.foodLogPct.none');
    const sig = document.getElementById('h-signals'); if (sig) sig.innerHTML = '<div style="font-size:13px;color:var(--muted)">' + t('history.noData') + '</div>';
    // Ook zonder ingecheckte of afgesloten dag zijn gewicht, water, voeding en training al ingevuld: die gewoon tonen.
    try {
      const tr = document.getElementById('h-trainings'); if (tr) tr.textContent = wpVoortgangStats().volledigDagen;
    } catch (e) { console.error('wpVoortgangStats:', e); }
    [renderScores, renderWelzijnChart, renderEnergyChart, renderWeightChart, function() { renderWaterChart(); }, function() { renderVoortgangBerichten(); }, renderKcalTrendChart, renderMacroTrendChart].forEach(function(teken) {
      try { teken(); } catch (e) { console.error('renderHistory (zonder dagen):', e); }
    });
    return;
  }

  // ── Naam & doel ──
  document.getElementById('h-username').textContent = t('history.usernameStats', { name: profile.name || t('history.defaultUserName') });
  document.getElementById('h-goal').textContent = profile.goal || '';
  const eerste = new Date(history[history.length-1].date);
  const laatste = new Date(history[0].date);
  document.getElementById('h-period').textContent =
    eerste.toLocaleDateString(dateLocale(),{day:'numeric',month:'short'}) + ' → ' +
    laatste.toLocaleDateString(dateLocale(),{day:'numeric',month:'short',year:'numeric'});

  // ── Streak ──
  const streak = calcStreak();
  const bestStreak = calcBestStreak();
  document.getElementById('h-streak').textContent = streak;
  document.getElementById('h-best-streak').textContent = bestStreak;
  document.getElementById('h-total').textContent = total;

  // ── Training ── ("Trainingen voltooid" = zelfde telling als "Volledig"
  // op Programma voortgang: dagen waarvan ALLE oefeningen zijn afgevinkt,
  // i.p.v. het losse zelf-gerapporteerde antwoord bij de avond check-out.)
  const metCheckout = history.filter(h => h.checkout);
  const { verledenCount, volledigDagen } = wpVoortgangStats();
  const volledig = volledigDagen;
  document.getElementById('h-trainings').textContent = volledig;

  // ── Energie, slaap, stress ── De vakjes volgen de gekozen periode (renderScores). De signalen hieronder blijven op de
  // laatste 7 check-ins; zieke dagen vertekenen die, dus die tellen niet mee.
  const recent7 = history.filter(h => getDagStatus(h.date) !== 'ziek').slice(0, 7);
  const avg = (arr, key) => {
    const vals = arr.map(h => h.checkin?.[key]).filter(v => v > 0);
    return vals.length > 0 ? (vals.reduce((a,b) => a+b, 0) / vals.length).toFixed(1) : '—';
  };
  renderScores();

  // ── Voeding ── Live herberekend uit de daadwerkelijk gelogde data
  // (foodDays, state.js) tegen de huidige doelgrenzen (macroDoelRange() in
  // data.js) -- zelfde aanpak als het "Voeding"-tabblad
  // (renderVoedingVoortgang), i.p.v. de bevroren checkout.food-momentopname
  // van bij het afsluiten van die dag. Zo tonen beide tabbladen altijd
  // hetzelfde percentage, en werkt een latere aanpassing van je
  // caloriegrens (Profiel) ook meteen door in oudere dagen. De dagen die
  // meetellen blijven wel dezelfde als voorheen (elke dag met een
  // check-out), alleen de op-doel/teveel/teweinig-indeling per dag is nu
  // live berekend i.p.v. de oude vaste momentopname.
  // Per dag de band van die dag (voedingsfase, vastgelegd bij de check-out); zonder de optie is dat overal dezelfde gewone band.
  const kcalRangeVan = d => macroDoelRange(getDagDoel(d).kcal, 'kcal', undefined, d);
  // Alleen werkelijk gegeten (afgevinkt) telt; wat alleen gepland stond telt niet als inname.
  const kcalOpCheckoutDag = h => splitTotals(foodDays[h.date] || []).eaten.kcal;
  const foodDaysHist = metCheckout.filter(h => h.checkout.food > 0 && dagStatusVoedingTelt(h.date));
  const totalVoeding = metCheckout.filter(h => dagStatusVoedingTelt(h.date)).length; // alleen afgesloten dagen; ziek/vrij beoordelen we niet
  const opDoel   = foodDaysHist.filter(h => { const k = kcalOpCheckoutDag(h), r = kcalRangeVan(h.date); return k >= r.min && k <= r.max; }).length;
  const teveel   = foodDaysHist.filter(h => kcalOpCheckoutDag(h) > kcalRangeVan(h.date).max).length;
  const teweinig = foodDaysHist.filter(h => kcalOpCheckoutDag(h) < kcalRangeVan(h.date).min).length;
  const pctLog   = totalVoeding > 0 ? Math.round(foodDaysHist.length / totalVoeding * 100) : 0;
  document.getElementById('h-food-ondoel').textContent  = foodDaysHist.length > 0 ? Math.round(opDoel/foodDaysHist.length*100)   + '%' : '—';
  document.getElementById('h-food-teveel').textContent  = foodDaysHist.length > 0 ? Math.round(teveel/foodDaysHist.length*100)   + '%' : '—';
  document.getElementById('h-food-teweinig').textContent = foodDaysHist.length > 0 ? Math.round(teweinig/foodDaysHist.length*100) + '%' : '—';
  document.getElementById('h-food-log-bar').style.width = pctLog + '%';
  // Zonder afgesloten dag valt er geen percentage te geven ("0%" zou onjuist lijken terwijl er wel voeding is ingevuld).
  document.getElementById('h-food-log-pct').textContent = totalVoeding > 0 ? pctLog + t('history.pctFoodLoggedSuffix') : t('history.foodLogPct.none');

  // ── Signalen voor coach ──
  const signals = [];
  if (streak === 0 && total > 0) signals.push({ kleur:'#E24B4A', tekst:t('history.signal.streakBroken') });
  const dagenWeg = calcDagenZonderCheckin();
  if (dagenWeg >= 2) signals.push({ kleur:'#E24B4A', tekst:t('history.signal.daysNoCheckin', { n: dagenWeg }) });
  if (parseFloat(avg(recent7, 'energy')) < 2.0) signals.push({ kleur:'#f39c12', tekst:t('history.signal.lowEnergy') });
  if (parseFloat(avg(recent7, 'stress')) < 2.0) signals.push({ kleur:'#f39c12', tekst:t('history.signal.highStress') });
  if (verledenCount >= 3 && volledig / verledenCount < 0.4) signals.push({ kleur:'#f39c12', tekst:t('history.signal.lowTrainingCompletion') });
  const foodUit = profile.foodEnabled === false; // Voeding staat uit: geen voedingssignalen
  if (!foodUit && pctLog < 40 && metCheckout.length >= 3) signals.push({ kleur:'#f39c12', tekst:t('history.signal.foodRarelyLogged') });
  if (!foodUit && foodDaysHist.length >= 3) {
    const pctOpDoel = opDoel / foodDaysHist.length * 100;
    if (pctOpDoel < 65) signals.push({ kleur:'#E24B4A', tekst:t('history.signal.foodOnTargetLow') });
    else if (pctOpDoel <= 80) signals.push({ kleur:'#f39c12', tekst:t('history.signal.foodOnTargetMid') });
    else signals.push({ kleur:'var(--sage)', tekst:t('history.signal.foodOnTargetHigh') });
  }
  if (bestStreak >= 7) signals.push({ kleur:'var(--sage)', tekst:t('history.signal.bestStreak', { n: bestStreak }) });
  if (volledig >= 5) signals.push({ kleur:'var(--sage)', tekst:t('history.signal.trainingsCompleted', { n: volledig }) });
  if (streak >= 7) signals.push({ kleur:'var(--sage)', tekst:t('history.signal.activeStreak', { n: streak }) });

  document.getElementById('h-signals').innerHTML = signals.length > 0
    ? signals.map(s => `
        <div style="display:flex;align-items:flex-start;gap:10px;padding:10px 0;border-bottom:0.5px solid var(--sand-dark)">
          <div style="width:3px;min-height:20px;border-radius:2px;background:${s.kleur};flex-shrink:0;margin-top:2px"></div>
          <div style="font-size:13px;line-height:1.6">${s.tekst}</div>
        </div>`).join('')
    : '<div style="font-size:13px;color:var(--muted)">' + t('history.noSignals') + '</div>';

  // ── Energie trend grafiek ──
  try { renderWelzijnChart(); } catch (e) { console.error('renderWelzijnChart:', e); }
  renderEnergyChart();

  // ── Gewicht grafiek ──
  renderWeightChart();
  try { renderWaterChart(); } catch (e) { console.error('renderWaterChart:', e); }
  try { renderVoortgangBerichten(); } catch (e) { console.error('renderVoortgangBerichten:', e); }

  // ── Calorietrend grafiek (kcal) ──
  renderKcalTrendChart();

  // ── Macrotrend grafiek (eiwit/vet/koolhydraten) ──
  renderMacroTrendChart();
}

// ---- Periode-keuze voor de trendgrafieken energie, calorieën en macro's (zelfde knoppen als gewicht en water) ----
const _trendRange = { energy: 90, kcal: 90, macro: 90, welzijn: 90 };
function trendKiesRange(naam, n) {
  _trendRange[naam] = n;
  ({ energy: renderEnergyChart, kcal: renderKcalTrendChart, macro: renderMacroTrendChart, welzijn: renderWelzijnChart })[naam]();
}
function trendChips(naam) {
  return '<div class="wg-chips">' + [90, 180, 365].map(function(n) {
    return '<button type="button" class="wg-chip' + (n === _trendRange[naam] ? ' on' : '') + '" onclick="trendKiesRange(\'' + naam + '\',' + n + ')">' + t('weight.range.' + n) + '</button>';
  }).join('') + '</div>';
}
// punten: oplopend op datum. Beperkt tot de gekozen periode; bij 6 maanden en 1 jaar het gemiddelde per week, maar alleen als de
// gegevens minstens 4 weken beslaan (anders blijven er te weinig punten over). Per veld tellen alleen waarden die er zijn (niet null).
function trendPunten(punten, range, velden) {
  const grens = localDateStr(new Date(Date.now() - range * 86400000));
  const in_ = punten.filter(function(p) { return p.date >= grens; });
  if (range <= 90 || in_.length < 2) return { punten: in_, perWeek: false };
  const dagNr = function(d) { return Math.round(new Date(d + 'T12:00:00').getTime() / 86400000); };
  const start = dagNr(in_[0].date);
  if (dagNr(in_[in_.length - 1].date) - start + 1 < 28) return { punten: in_, perWeek: false };
  const weken = new Map();
  in_.forEach(function(p) {
    const w = Math.floor((dagNr(p.date) - start) / 7);
    if (!weken.has(w)) weken.set(w, []);
    weken.get(w).push(p);
  });
  const uit = Array.from(weken.values()).map(function(groep) {
    const punt = { date: groep[0].date };
    velden.forEach(function(v) {
      const w = groep.map(function(p) { return p[v]; }).filter(function(x) { return x != null; });
      punt[v] = w.length ? w.reduce(function(a, b) { return a + b; }, 0) / w.length : null;
    });
    return punt;
  });
  return { punten: uit, perWeek: true };
}
function trendSub(id, basis, perWeek) {
  const el = document.getElementById(id);
  if (el) el.textContent = t(basis + (perWeek ? 'Week' : 'Day'));
}
function trendMelding(naam, sleutel) {
  return trendChips(naam) + '<div style="text-align:center;padding:20px;color:var(--muted);font-size:13px">' + t(sleutel) + '</div>';
}

// Trend van de check-in: ochtendenergie, slaap en stress (1-4, hoger is beter), elk aan en uit te tikken. Ook niet-afgesloten dagen
// en de check-in van vandaag tellen mee; zieke dagen niet (net als bij de gemiddelden van 7 dagen).
const welzijnZichtbaar = { energy: true, sleep: true, stress: true };
function welzijnToggle(key) { welzijnZichtbaar[key] = !welzijnZichtbaar[key]; renderWelzijnChart(); }
function welzijnPunten() {
  const per = {};
  const neem = function(h) {
    if (!h || !h.date || !h.checkin || getDagStatus(h.date) === 'ziek') return;
    const c = h.checkin;
    const p = { date: h.date, energy: c.energy > 0 ? c.energy : null, sleep: c.sleep > 0 ? c.sleep : null, stress: c.stress > 0 ? c.stress : null };
    if (p.energy != null || p.sleep != null || p.stress != null) per[h.date] = p;
  };
  history.forEach(neem);
  neem(todayData);
  return Object.keys(per).sort().map(function(d) { return per[d]; });
}
function renderWelzijnChart() {
  const el = document.getElementById('welzijn-chart');
  if (!el) return;
  // versch = klein verticaal verschil, zodat lijnen met dezelfde waarde niet onder elkaar verdwijnen
  const SERIES = [
    { key: 'energy', color: '#1B7FA8', bg: '#e5f0f5', versch: -1.6 },
    { key: 'sleep',  color: '#B8823D', bg: '#f5ece0', versch: 0 },
    { key: 'stress', color: '#9C4F6E', bg: '#f2e5ea', versch: 1.6 }
  ];
  const toggles = document.getElementById('welzijn-toggles');
  if (toggles) {
    toggles.innerHTML = SERIES.map(function(s) {
      const aan = welzijnZichtbaar[s.key];
      return '<button type="button" aria-pressed="' + aan + '" onclick="welzijnToggle(\'' + s.key + '\')" style="border:none;font-family:inherit;font-size:12px;font-weight:600;padding:6px 12px;border-radius:12px;cursor:pointer;background:' +
        (aan ? s.bg : 'var(--sand)') + ';color:' + (aan ? s.color : 'var(--muted)') + '">' + t('history.welzijn.' + s.key) + '</button>';
    }).join('');
  }
  const keuze = trendPunten(welzijnPunten(), _trendRange.welzijn, ['energy', 'sleep', 'stress']);
  const data = keuze.punten;
  trendSub('welzijn-chart-sub', 'history.welzijn.sub', keuze.perWeek);
  if (data.length < 2) { el.innerHTML = trendMelding('welzijn', 'history.welzijn.hint'); return; }
  const actief = SERIES.filter(function(s) { return welzijnZichtbaar[s.key]; });
  if (!actief.length) { el.innerHTML = trendMelding('welzijn', 'history.welzijn.none'); return; }

  const W = 300, H = 120, padL = 18, padR = 10, padT = 10, padB = 22;
  const cW = W - padL - padR, cH = H - padT - padB, n = data.length;
  const X = function(i) { return padL + i * cW / (n - 1); };
  const Y = function(v) { return padT + cH - ((v - 1) / 3) * cH; };
  const grid = [1, 2, 3, 4].map(function(v) {
    return '<line x1="' + padL + '" y1="' + Y(v) + '" x2="' + (W - padR) + '" y2="' + Y(v) + '" stroke="#efece4" stroke-width="0.5"/>' +
      '<text x="' + (padL - 5) + '" y="' + (Y(v) + 3) + '" text-anchor="end" font-size="9" fill="#aaa">' + v + '</text>';
  }).join('');
  const lijnen = actief.map(function(s) {
    const pts = [];
    data.forEach(function(d, i) { if (d[s.key] != null) pts.push([X(i), Y(d[s.key]) + s.versch]); });
    const stippen = n <= 31 ? pts.map(function(p) { return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="1.8" fill="' + s.color + '"/>'; }).join('') : '';
    return '<polyline points="' + pts.map(function(p) { return p.join(','); }).join(' ') + '" fill="none" stroke="' + s.color + '" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>' + stippen;
  }).join('');
  const stap = Math.max(1, Math.floor(n / 6));
  const xLabels = data.map(function(d, i) {
    if (i !== n - 1 && (i % stap !== 0 || n - 1 - i < stap)) return '';
    const dt = new Date(d.date + 'T12:00:00');
    return '<text x="' + X(i) + '" y="' + (H - 5) + '" text-anchor="middle" font-size="8" fill="#aaa">' + dt.getDate() + '/' + (dt.getMonth() + 1) + '</text>';
  }).join('');
  el.innerHTML = trendChips('welzijn') + '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block">' + grid + lijnen + xLabels + '</svg>';
}

// ---- Scores energie/slaap/stress: gemiddelde over een zelf gekozen periode in kalenderdagen (vandaag meegeteld) ----
let _scoreRange = 7;
const SCORE_PERIODES = [7, 30, 90, 180, 365];
function scoreKiesRange(n) { _scoreRange = n; renderScores(); }
// Gemiddelde van één waarde over de dagen van `van` t/m `tot`; zieke dagen tellen niet. null = niets ingevuld.
function scoreGemiddelde(bron, van, tot, key) {
  const vals = bron.filter(h => h.date >= van && h.date <= tot && getDagStatus(h.date) !== 'ziek').map(h => h[key]).filter(v => v > 0);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
function renderScores() {
  const chips = document.getElementById('h-score-chips');
  if (chips) {
    chips.innerHTML = '<div class="wg-chips">' + SCORE_PERIODES.map(n =>
      '<button type="button" class="wg-chip' + (n === _scoreRange ? ' on' : '') + '" onclick="scoreKiesRange(' + n + ')">' + t('history.periode.' + n) + '</button>').join('') + '</div>';
  }
  const ochtend = welzijnPunten(); // check-ins, ook niet-afgesloten dagen en vandaag
  const avond = history.filter(h => h.checkout).map(h => ({ date: h.date, energy: h.checkout.energy }));
  const dagTerug = n => { const d = new Date(localDateStr() + 'T12:00:00'); d.setDate(d.getDate() - n); return localDateStr(d); };
  const van = dagTerug(_scoreRange - 1), tot = localDateStr();

  // Leesbare kwalificatie in rood/geel/groen, met het gemiddelde als "3.4/4" eronder.
  const KLEUR = { laag: '#E24B4A', midden: '#f39c12', hoog: 'var(--sage)' };
  const LABEL = { laag: 'Low', midden: 'Mid', hoog: 'High' };
  const zet = (id, metric, v) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (v === null) { el.textContent = '—'; el.style.color = 'var(--muted)'; return; }
    const afgerond = parseFloat(v.toFixed(1));
    const tier = afgerond < 1.8 ? 'laag' : afgerond < 2.5 ? 'midden' : 'hoog';
    el.innerHTML = t('history.score.' + metric + LABEL[tier]) +
      '<span style="display:block;font-size:11px;font-weight:400;color:var(--muted);margin-top:2px">' + v.toFixed(1) + '/4</span>';
    el.style.color = KLEUR[tier];
  };
  zet('h-avg-energy', 'energy', scoreGemiddelde(ochtend, van, tot, 'energy'));
  zet('h-avg-sleep', 'sleep', scoreGemiddelde(ochtend, van, tot, 'sleep'));
  zet('h-avg-stress', 'stress', scoreGemiddelde(ochtend, van, tot, 'stress'));
  zet('h-avg-energy-out', 'energy', scoreGemiddelde(avond, van, tot, 'energy'));

  // Pijl: ochtendenergie in deze periode tegenover de even lange periode ervoor.
  const trend = document.getElementById('h-energy-trend');
  if (trend) {
    const nu = scoreGemiddelde(ochtend, van, tot, 'energy');
    const eerder = scoreGemiddelde(ochtend, dagTerug(2 * _scoreRange - 1), dagTerug(_scoreRange), 'energy');
    trend.textContent = (nu === null || eerder === null) ? '' :
      t(nu > eerder + 0.3 ? 'history.trend.up' : nu < eerder - 0.3 ? 'history.trend.down' : 'history.trend.stable');
  }
}

function renderEnergyChart() {
  const el = document.getElementById('energy-chart');
  if (!el) return;

  const alle = history
    .filter(h => h.checkout && h.checkout.energy > 0)
    .map(h => ({ date: h.date, energie: h.checkout.energy }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const { punten: data, perWeek } = trendPunten(alle, _trendRange.energy, ['energie']);
  trendSub('energy-chart-sub', 'history.energyTrendSub', perWeek);

  if (data.length < 2) {
    el.innerHTML = trendMelding('energy', 'history.energyChartHint');
    return;
  }

  const W = 300, H = 110;
  const padL = 28, padR = 10, padT = 10, padB = 22;
  const cW = W - padL - padR;
  const cH = H - padT - padB;
  const n = data.length;

  const xPos = i => padL + (n === 1 ? cW / 2 : i * cW / (n - 1));
  const yPos = v => padT + cH - ((v - 1) / 3) * cH;

  // Grid + y-labels
  const levels = [
    { v: 1, emoji: '🪫' },
    { v: 2, emoji: '😑' },
    { v: 3, emoji: '⚡' },
    { v: 4, emoji: '🔥' },
  ];
  const grid = levels.map(({ v, emoji }) => `
    <line x1="${padL}" y1="${yPos(v)}" x2="${W - padR}" y2="${yPos(v)}" stroke="#efece4" stroke-width="0.5"/>
    <text x="${padL - 4}" y="${yPos(v) + 4}" text-anchor="end" font-size="9" fill="#aaa">${emoji}</text>
  `).join('');

  // Polyline + subtel verloop-vlak eronder (zelfde sage als de lijn, zie
  // toelichting bij de nieuwe look van de Voortgang-grafieken hieronder).
  const pts = data.map((h, i) => `${xPos(i)},${yPos(h.energie)}`).join(' ');
  const vlak = `${padL},${yPos(1)} ` + pts + ` ${xPos(n - 1)},${yPos(1)}`;

  // X-labels: toon max 6 datums
  const step = Math.max(1, Math.floor(n / 6));
  const xLabels = data.map((h, i) => {
    if (i !== n - 1 && (i % step !== 0 || n - 1 - i < step)) return ''; // laatste datum altijd; een stapdatum vlak ervoor overslaan
    const d = new Date(h.date);
    return `<text x="${xPos(i)}" y="${H - 4}" text-anchor="middle" font-size="8" fill="#aaa">${d.getDate()}/${d.getMonth() + 1}</text>`;
  }).join('');

  el.innerHTML = trendChips('energy') + `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">
      <defs><linearGradient id="egyFill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#4a7c59" stop-opacity="0.14"/>
        <stop offset="100%" stop-color="#4a7c59" stop-opacity="0"/>
      </linearGradient></defs>
      ${grid}
      <polygon points="${vlak}" fill="url(#egyFill)"/>
      <polyline points="${pts}" fill="none" stroke="#4a7c59" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${xLabels}
    </svg>`;
}

// Gewichtspunten { date, checkin: { weight } } uit logboek, dagrecords en vandaag, oplopend op datum.
let _wgRange = 365; // aantal dagen dat de grafiek toont
function wgKiesRange(n) { _wgRange = n; renderWeightChart(); }
function weightPunten() {
  const per = {};
  history.forEach(h => { if (h.checkin && h.checkin.weight > 0) per[h.date] = h.checkin.weight; });
  if (todayData && todayData.date && todayData.checkin && todayData.checkin.weight > 0) per[todayData.date] = todayData.checkin.weight;
  Object.keys(weightLog).forEach(d => { if (weightLog[d] > 0) per[d] = weightLog[d]; });
  return Object.keys(per).sort().map(d => ({ date: d, checkin: { weight: per[d] } }));
}

function renderWeightChart() {
  const el = document.getElementById('weight-chart');
  if (!el) return;

  // Gewichten uit het logboek (nooit ingekort) aangevuld met wat nog alleen in een dagrecord of vandaag staat; één punt per dag.
  const grens = localDateStr(new Date(Date.now() - _wgRange * 86400000));
  const data = weightPunten().filter(h => h.date >= grens);
  const chips = '<div class="wg-chips">' + [90, 180, 365].map(n =>
    '<button type="button" class="wg-chip' + (n === _wgRange ? ' on' : '') + '" onclick="wgKiesRange(' + n + ')">' + t('weight.range.' + n) + '</button>').join('') + '</div>';

  if (data.length < 2) {
    el.innerHTML = chips + '<div style="text-align:center;padding:20px;color:var(--muted);font-size:13px">' + t('history.weightChartHint') + '</div>';
    return;
  }

  const weights = data.map(h => h.checkin.weight);
  const minW = Math.min(...weights);
  const maxW = Math.max(...weights);
  const padding = Math.max((maxW - minW) * 0.3, 1);
  const yMin = Math.floor(minW - padding);
  const yMax = Math.ceil(maxW + padding);

  const W = 300, H = 110;
  const padL = 34, padR = 10, padT = 10, padB = 22;
  const cW = W - padL - padR;
  const cH = H - padT - padB;
  const n = data.length;

  const xPos = i => padL + (n === 1 ? cW / 2 : i * cW / (n - 1));
  const yPos = v => padT + cH - ((v - yMin) / (yMax - yMin)) * cH;

  const totalRange = yMax - yMin;
  const stepSize = totalRange <= 4 ? 1 : totalRange <= 10 ? 2 : 5;
  const gridStart = Math.ceil(yMin / stepSize) * stepSize;
  const gridLines = [];
  for (let v = gridStart; v <= yMax; v += stepSize) gridLines.push(v);

  const grid = gridLines.map(v => `
    <line x1="${padL}" y1="${yPos(v)}" x2="${W - padR}" y2="${yPos(v)}" stroke="#efece4" stroke-width="0.5"/>
    <text x="${padL - 4}" y="${yPos(v) + 4}" text-anchor="end" font-size="9" fill="#aaa">${v} kg</text>
  `).join('');

  const pts = data.map((h, i) => `${xPos(i)},${yPos(h.checkin.weight)}`).join(' ');
  const vlak = `${padL},${yPos(yMin)} ` + pts + ` ${xPos(n - 1)},${yPos(yMin)}`;

  const step = Math.max(1, Math.floor(n / 6));
  const xLabels = data.map((h, i) => {
    if (i !== n - 1 && (i % step !== 0 || n - 1 - i < step)) return ''; // laatste datum altijd; een stapdatum vlak ervoor overslaan
    const d = new Date(h.date);
    return `<text x="${xPos(i)}" y="${H - 4}" text-anchor="middle" font-size="8" fill="#aaa">${d.getDate()}/${d.getMonth() + 1}</text>`;
  }).join('');

  const latest = weights[weights.length - 1];
  const diff = +(latest - weights[0]).toFixed(1);
  const diffStr = diff === 0 ? '' : (diff > 0 ? `+${diff}` : `${diff}`);
  const eersteInfo = t('history.firstMeasurementInfo', { kg: weights[0], datum: new Date(data[0].date + 'T12:00:00').toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) });
  const diffColor = diff < 0 ? 'var(--sage)' : diff > 0 ? 'var(--accent)' : 'var(--muted)';

  el.innerHTML = chips + `
    <div style="font-size:12px;color:var(--muted);margin-bottom:10px">
      ${t('history.latestMeasurement')} <strong style="color:var(--charcoal)">${latest} kg</strong>
      ${diffStr ? `&nbsp;<span style="color:${diffColor};font-weight:600">${diffStr} kg</span> ${t('history.vsFirstMeasurement')} ${eersteInfo}` : ''}
    </div>
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">
      <defs><linearGradient id="wgtFill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#4a7c59" stop-opacity="0.14"/>
        <stop offset="100%" stop-color="#4a7c59" stop-opacity="0"/>
      </linearGradient></defs>
      ${grid}
      <polygon points="${vlak}" fill="url(#wgtFill)"/>
      <polyline points="${pts}" fill="none" stroke="#4a7c59" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${xLabels}
    </svg>`;
}

// Calorietrend-grafiek: totaal gelogde kcal per dag. Bron is foodDays
// (state.js) -- de daadwerkelijk gelogde producten/gerechten per datum --
// zelfde inline-SVG-stijl als de Energie-/Gewichtgrafiek hierboven. Toont
// ook het kcal-doel (getDagDoel()) als min/max-band met stippellijnen
// (macroDoelRange() in data.js: automatisch ±10%, of de handmatige onder-/
// bovengrens uit Profiel -- dezelfde marge als de "Doel: X–Y kcal"-weergave
// bij Voeding), zodat in één oogopslag te zien is welke dagen binnen of
// buiten die band vielen.
function renderKcalTrendChart() {
  const el = document.getElementById('kcal-trend-chart');
  if (!el) return;

  const _tmVandaag = localDateStr();
  // Alleen werkelijk gegeten (afgevinkt) -- zelfde regel als de macrotrend-grafiek hieronder en de
  // Voeding-voortgang: een plan is geen inname.
  const data = Object.keys(foodDays)
    .filter(dateStr => foodDays[dateStr] && foodDays[dateStr].length && dateStr <= _tmVandaag && sumItems(foodDays[dateStr].filter(isEatenItem)).kcal > 0)
    .sort();
  // De grenslijnen volgen de band van elke dag (voedingsfase); zonder de optie zijn het twee vaste lijnen.
  const alle = data.map(dateStr => {
    const band = macroDoelRange(getDagDoel(dateStr).kcal, 'kcal', undefined, dateStr);
    return { date: dateStr, kcal: Math.round(sumItems(foodDays[dateStr].filter(isEatenItem)).kcal), min: band.min, max: band.max };
  });
  const keuze = trendPunten(alle, _trendRange.kcal, ['kcal', 'min', 'max']);
  const punten = keuze.punten.map(p => ({ date: p.date, kcal: Math.round(p.kcal), min: Math.round(p.min), max: Math.round(p.max) }));
  trendSub('kcal-chart-sub', 'history.calorieTrendSub', keuze.perWeek);

  if (punten.length < 2) {
    el.innerHTML = trendMelding('kcal', 'history.calorieChartHint');
    return;
  }

  const bands = punten;
  const maxLimiet = Math.max(...bands.map(b => b.max));

  const W = 300, H = 110;
  // Rechts extra ruimte (padR 28) voor de limiet-getallen, zodat ze naast de
  // grafiek staan i.p.v. over de lijn heen.
  const padL = 46, padR = 28, padT = 10, padB = 22;
  const cW = W - padL - padR;
  const cH = H - padT - padB;
  const n = punten.length;

  // yMax houdt ook rekening met de limietlijnen, anders vallen die buiten
  // beeld als alle gelogde dagen (ver) onder het doel zaten.
  const maxKcal = Math.max(...punten.map(d => d.kcal), maxLimiet, 1);
  const yMax = Math.max(Math.ceil(maxKcal * 1.15 / 500) * 500, 500);
  const stepSize = yMax <= 2000 ? 500 : 1000;

  const xPos = i => padL + (n === 1 ? cW / 2 : i * cW / (n - 1));
  const yPos = v => padT + cH - (v / yMax) * cH;

  const gridLines = [];
  for (let v = 0; v <= yMax; v += stepSize) gridLines.push(v);

  // Eenheid ("kcal") achter elk getal i.p.v. kaal -- behalve bij 0, dat
  // blijft gewoon "0". Iets kleiner lettertype (8 i.p.v. 9) zodat dit
  // past zonder de linkerkant van de grafiek te laten overlappen.
  const grid = gridLines.map(v => `
    <line x1="${padL}" y1="${yPos(v)}" x2="${W - padR}" y2="${yPos(v)}" stroke="#efece4" stroke-width="0.5"/>
    <text x="${padL - 4}" y="${yPos(v) + 4}" text-anchor="end" font-size="8" fill="#aaa">${v === 0 ? '0' : v + ' kcal'}</text>
  `).join('');

  const stapPad = key => {
    let pad = '';
    bands.forEach((bd, i) => {
      if (i === 0) pad += 'M' + padL + ',' + yPos(bd[key]);
      else pad += ' H' + ((xPos(i - 1) + xPos(i)) / 2) + ' V' + yPos(bd[key]);
    });
    return pad + ' H' + (W - padR);
  };
  const limietLijnen = ['min', 'max'].map(key => '<path d="' + stapPad(key) + '" fill="none" stroke="#c8855a" stroke-width="1" stroke-dasharray="4,3"/>' +
    '<text x="' + (W - padR + 3) + '" y="' + (yPos(bands[n - 1][key]) + 3) + '" text-anchor="start" font-size="8" fill="#c8855a">' + bands[n - 1][key] + '</text>').join('');

  const pts = punten.map((d, i) => `${xPos(i)},${yPos(d.kcal)}`).join(' ');
  const vlak = `${padL},${yPos(0)} ` + pts + ` ${xPos(n - 1)},${yPos(0)}`;

  const step = Math.max(1, Math.floor(n / 6));
  const xLabels = punten.map((d, i) => {
    if (i !== n - 1 && (i % step !== 0 || n - 1 - i < step)) return ''; // laatste datum altijd; een stapdatum vlak ervoor overslaan
    const dt = new Date(d.date + 'T00:00:00');
    return `<text x="${xPos(i)}" y="${H - 4}" text-anchor="middle" font-size="8" fill="#aaa">${dt.getDate()}/${dt.getMonth() + 1}</text>`;
  }).join('');

  el.innerHTML = trendChips('kcal') + `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">
      <defs><linearGradient id="kcalFill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#4a7c59" stop-opacity="0.14"/>
        <stop offset="100%" stop-color="#4a7c59" stop-opacity="0"/>
      </linearGradient></defs>
      ${grid}
      ${limietLijnen}
      <polygon points="${vlak}" fill="url(#kcalFill)"/>
      <polyline points="${pts}" fill="none" stroke="#4a7c59" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${xLabels}
    </svg>`;
}

// Zichtbaarheid van de drie macro-lijnen in de macrotrend-grafiek
// (Statistieken). Op module-niveau onthouden zodat aan/uitvinken alleen de
// grafiek zelf herrendert, niet de hele Voortgang-pagina.
let macroTrendVisible = { prot: true, fat: true, carb: true };

function toggleMacroTrendSeries(key) {
  macroTrendVisible[key] = !macroTrendVisible[key];
  renderMacroTrendChart();
}

// Macrotrend-grafiek: eiwit/vet/koolhydraten per dag (in gram), elk apart
// aan/uit te vinken. Zelfde bron (foodDays) als de calorietrend hierboven,
// los getrokken in een eigen grafiek omdat gram en kcal te ver uit elkaar
// liggen om leesbaar samen op één as te tonen.
function renderMacroTrendChart() {
  const toggleEl = document.getElementById('macro-trend-toggles');
  const chartEl = document.getElementById('macro-trend-chart');
  if (!chartEl) return;

  // Gedempte, volwassen kleuren i.p.v. de felle basiskleuren van hiervoor --
  // zelfde reden als bij de andere Voortgang-grafieken (zie geschiedenis).
  const SERIES = [
    { key:'prot', label:'E', color:'#1B7FA8', bg:'#e5f0f5' },
    { key:'fat',  label:'V', color:'#B8823D', bg:'#f5ece0' },
    { key:'carb', label:'K', color:'#9C4F6E', bg:'#f2e5ea' },
  ];

  if (toggleEl) {
    // Chip-achtige knopjes i.p.v. kale checkboxjes: actief = gekleurd
    // vlakje, uit = grijs -- de checkbox zelf blijft functioneel maar
    // onzichtbaar (visually-hidden, niet display:none, zodat toetsenbord-
    // focus/labeltoegankelijkheid behouden blijft).
    toggleEl.innerHTML = SERIES.map(s => {
      const actief = macroTrendVisible[s.key];
      return `
      <label style="display:inline-flex;align-items:center;font-size:11px;font-weight:600;padding:4px 11px;border-radius:10px;cursor:pointer;background:${actief ? s.bg : 'var(--sand)'};color:${actief ? s.color : 'var(--muted)'}">
        <input type="checkbox" ${actief ? 'checked' : ''} onchange="toggleMacroTrendSeries('${s.key}')" style="position:absolute;opacity:0;width:1px;height:1px">${s.label}
      </label>`;
    }).join('');
  }

  const _tmVandaag = localDateStr();
  const alle = Object.keys(foodDays)
    .filter(dateStr => foodDays[dateStr] && foodDays[dateStr].some(isEatenItem) && dateStr <= _tmVandaag)
    .sort()
    .map(dateStr => {
      const tot = foodDays[dateStr].filter(isEatenItem).reduce((a,i) => ({
        prot: a.prot + (i.prot||0), carb: a.carb + (i.carb||0), fat: a.fat + (i.fat||0)
      }), { prot:0, carb:0, fat:0 });
      return { date: dateStr, prot: Math.round(tot.prot), carb: Math.round(tot.carb), fat: Math.round(tot.fat) };
    });

  const keuze = trendPunten(alle, _trendRange.macro, ['prot', 'fat', 'carb']);
  const data = keuze.punten;
  trendSub('macro-chart-sub', 'history.macroTrendSub', keuze.perWeek);

  if (data.length < 2) {
    chartEl.innerHTML = trendMelding('macro', 'history.calorieChartHint');
    return;
  }

  const actieveSeries = SERIES.filter(s => macroTrendVisible[s.key]);
  if (!actieveSeries.length) {
    chartEl.innerHTML = trendMelding('macro', 'history.calorieChartNoneSelected');
    return;
  }

  const alleWaarden = data.flatMap(d => actieveSeries.map(s => d[s.key]));
  const maxV = Math.max(...alleWaarden, 1);

  const W = 300, H = 130;
  const padL = 40, padR = 10, padT = 10, padB = 22;
  const cW = W - padL - padR;
  const cH = H - padT - padB;
  const n = data.length;

  const yMax = Math.max(Math.ceil(maxV * 1.15 / 20) * 20, 20);
  const xPos = i => padL + (n === 1 ? cW / 2 : i * cW / (n - 1));
  const yPos = v => padT + cH - (v / yMax) * cH;

  const stepSize = yMax <= 100 ? 20 : yMax <= 300 ? 50 : 100;
  const gridLines = [];
  for (let v = 0; v <= yMax; v += stepSize) gridLines.push(v);

  // Eenheid ("gr") achter elk getal i.p.v. kaal -- behalve bij 0. Iets
  // kleiner lettertype (8 i.p.v. 9) zodat dit past.
  const grid = gridLines.map(v => `
    <line x1="${padL}" y1="${yPos(v)}" x2="${W - padR}" y2="${yPos(v)}" stroke="#efece4" stroke-width="0.5"/>
    <text x="${padL - 4}" y="${yPos(v) + 4}" text-anchor="end" font-size="8" fill="#aaa">${v === 0 ? '0' : v + ' gr'}</text>
  `).join('');

  const lijnen = actieveSeries.map(s => {
    const pts = data.map((d, i) => `${xPos(i)},${yPos(d[s.key])}`).join(' ');
    return `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  }).join('');

  const step = Math.max(1, Math.floor(n / 6));
  const xLabels = data.map((d, i) => {
    if (i !== n - 1 && (i % step !== 0 || n - 1 - i < step)) return ''; // laatste datum altijd; een stapdatum vlak ervoor overslaan
    const dt = new Date(d.date + 'T00:00:00');
    return `<text x="${xPos(i)}" y="${H - 4}" text-anchor="middle" font-size="8" fill="#aaa">${dt.getDate()}/${dt.getMonth() + 1}</text>`;
  }).join('');

  chartEl.innerHTML = trendChips('macro') + `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">
      ${grid}
      ${lijnen}
      ${xLabels}
    </svg>`;
}

function calcBestStreak() {
  if (!history.length) return 0;
  // Ontdubbel eerst op datum -- een dag kon (vóór de fix die dubbel
  // afsluiten voorkwam, zie eerdere commit) meerdere keren in history
  // terechtkomen. Zo'n duplicaat gaf hier een dagverschil van 0 tussen
  // twee identieke datums, wat de opeenvolgende-dagenteller ten onrechte
  // liet resetten en de beste streak te laag liet uitkomen (bv. 13 i.p.v.
  // de daadwerkelijke, langere streak die calcStreak() wél correct telt).
  const datums = [...new Set(history.map(h => h.date))].sort();
  let best = 0, current = 0;
  for (let i = 0; i < datums.length; i++) {
    if (i === 0) { current = 1; }
    else {
      const prev = new Date(datums[i-1] + 'T00:00:00');
      const curr = new Date(datums[i] + 'T00:00:00');
      const diff = Math.round((curr - prev) / (1000*60*60*24));
      current = dagStatusGatOverbrugd(datums[i-1], datums[i], dagStatus) ? current + 1 : 1;
    }
    if (current > best) best = current;
  }
  return best;
}

function calcDagenZonderCheckin() {
  if (!history.length) return 0;
  const laatste = new Date(history[0].date);
  const vandaag = new Date();
  vandaag.setHours(0,0,0,0);
  laatste.setHours(0,0,0,0);
  // Dagen met rust, ziek of vrij tellen niet als "zonder check-in".
  const totaal = Math.round((vandaag - laatste) / (1000*60*60*24));
  let n = 0;
  for (let i = 1; i <= totaal; i++) {
    const d = new Date(laatste); d.setDate(laatste.getDate() + i);
    if (!dagStatusAfwijkend(localDateStr(d))) n++;
  }
  return n;
}


// ========== PROGRAMMA VOORTGANG TAB ==========
function switchHistoryTab(tab) {
  ['stats','voeding','programma'].forEach(t => {
    const btn = document.getElementById('htab-' + t);
    const con = document.getElementById('hstab-content-' + t);
    if (btn) btn.classList.toggle('active', t === tab);
    if (con) con.style.display = t === tab ? 'block' : 'none';
  });
  if (tab === 'voeding') renderVoedingVoortgang();
  if (tab === 'programma') renderProgrammaVoortgang();
}

// ========== VOEDING VOORTGANG TAB ==========
// Zelfde opzet/stijl als renderProgrammaVoortgang() hieronder (overzichtskaart
// + per-week dagrijen), maar dan voor Voeding. Anders dan Training heeft
// Voeding geen apart "weekplanning"-schema per dag (prime_planning) -- elke
// dag met minstens 1 voedingsitem in foodDays telt gewoon mee, of dat nou een
// dag in het verleden, vandaag, of een voor-later geplande dag is.
function renderVoedingVoortgang() {
  const el = document.getElementById('voeding-voortgang-content');
  if (!el) return;

  // Alleen verleden + vandaag: toekomstige/geplande dagen tellen hier bewust
  // niet mee (was eerder een aparte "Gepland"-teller + rij, op verzoek
  // weggehaald -- deze tab gaat puur over wat je al gegeten/gepland hebt
  // t/m vandaag, niet over wat er nog aankomt).
  const vandaag = localDateStr();
  // Alleen dagen waarop echt iets is gegeten (afgevinkt); wat alleen gepland stond telt niet als inname.
  // Dagen waarop voeding niet meetelt (ziek, vrij) staan er ook in als er niets is gegeten, met het label van de dagstatus.
  const dagen = Object.keys(foodDays).filter(d => d <= vandaag && (foodDays[d] || []).some(isEatenItem))
    .concat(Object.keys(dagStatus).filter(d => d <= vandaag && !dagStatusVoedingTelt(d) && !(foodDays[d] || []).some(isEatenItem))).sort();
  if (!dagen.length) {
    el.innerHTML = voortgangVandaagStatusHtml('voeding') + '<div class="card" style="text-align:center;padding:40px 20px">' +
      '<div style="font-size:40px;margin-bottom:12px">\u{1F37D}️</div>' +
      '<div style="font-family:\'DM Serif Display\',serif;font-size:20px;margin-bottom:8px">' + t('history.noFoodTitle') + '</div>' +
      '<div style="font-size:13px;color:var(--muted)">' + t('history.noFoodHint') + '</div>' +
      '</div>';
    return;
  }

  const doel = getDagDoel();
  // Zelfde marges als de balkjes op Voeding zelf (macroDoelRange in data.js:
  // kcal ±10%, eiwit/koolhydraten/vet ±20%). De groene/rode badge bovenaan
  // een dag gaat puur over calorieën -- Eiwit/Koolh/Vet staan er als losse
  // detailregel bij (zie macroRij hieronder) zodat je altijd ziet wat er
  // wel/niet binnen de marge viel, zonder dat die drie meetellen voor de
  // badge zelf.
  const inRange = (val, doelVal, key, dag) => { const r = macroDoelRange(doelVal, key, undefined, dag); return val >= r.min && val <= r.max; };
  const macroDef = [
    { key: 'kcal', label: t('history.macro.cal'), unit: '' },
    { key: 'prot', label: t('history.macro.protein'), unit: 'g' },
    { key: 'carb', label: t('history.macro.carbs'), unit: 'g' },
    { key: 'fat',  label: t('history.macro.fat'), unit: 'g' },
  ];

  const dagenTelt = dagen.filter(d => dagStatusVoedingTelt(d)); // ziek/vrij worden niet beoordeeld
  let doelGehaaldDagen = 0;
  const dagInfo = {};
  const dagPlan = {}; // kcal die die dag wel gepland maar niet afgevinkt was
  dagen.forEach(d => {
    const items = foodDays[d] || [];
    const split = splitTotals(items);
    const tot = { kcal: split.eaten.kcal, prot: split.eaten.prot, carb: split.eaten.carb, fat: split.eaten.fat };
    dagPlan[d] = Math.round(split.planned.kcal);
    if (dagStatusVoedingTelt(d) && inRange(tot.kcal, getDagDoel(d).kcal, 'kcal', d)) doelGehaaldDagen++;
    dagInfo[d] = tot;
  });
  const pct = dagenTelt.length > 0 ? Math.round(doelGehaaldDagen / dagenTelt.length * 100) : 0;

  const statsHtml =
    '<div class="card" style="margin-bottom:14px">' +
    '<div class="card-label" style="margin-bottom:14px">' + t('history.foodOverview') + '</div>' +
    '<div class="stats-row" style="grid-template-columns:repeat(2,1fr);margin-bottom:10px">' +
      '<div class="stat-card"><div class="stat-val" style="font-size:24px">' + dagenTelt.length + '</div><div class="stat-lbl">' + t('history.stat.logged') + '</div></div>' +
      '<div class="stat-card"><div class="stat-val" style="font-size:24px">' + doelGehaaldDagen + '</div><div class="stat-lbl">' + t('history.stat.goalMet') + '</div></div>' +
    '</div>' +
    '<div style="font-size:12px;color:var(--muted);margin-bottom:6px">' + t('history.foodGoalMetSummary', { done: doelGehaaldDagen, total: dagenTelt.length, pct }) + '</div>' +
    '<div style="height:6px;background:var(--sand-dark);border-radius:100px;overflow:hidden">' +
      '<div style="height:100%;background:var(--sage);border-radius:100px;width:' + pct + '%;transition:width 0.5s"></div>' +
    '</div>' +
    '</div>';

  // ── Per week, zelfde groepering als renderProgrammaVoortgang() ──
  const weken = new Map();
  dagen.forEach(d => {
    const dt = new Date(d + 'T00:00:00');
    const wd = dt.getDay();
    const mon = new Date(dt);
    mon.setDate(dt.getDate() - (wd === 0 ? 6 : wd - 1));
    const key = localDateStr(mon);
    if (!weken.has(key)) weken.set(key, []);
    weken.get(key).push(d);
  });

  const wekenHtml = [...weken.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([monStr, dagenInWeek]) => {
    const mon = new Date(monStr + 'T00:00:00');
    const zo  = new Date(mon); zo.setDate(mon.getDate() + 6);
    const label = mon.toLocaleDateString(dateLocale(),{day:'numeric',month:'short'}) + ' – ' +
                  zo.toLocaleDateString(dateLocale(),{day:'numeric',month:'short'});

    const rijen = [...dagenInWeek].sort().reverse().map(d => {
      const dt = new Date(d + 'T00:00:00');
      const tot = dagInfo[d];
      const isVandaag = d === vandaag;
      const isVerleden = d < vandaag;
      const kcalTekst = (tot.kcal > 0 ? Math.round(tot.kcal) + ' kcal' : '—') + (dagPlan[d] > 0 ? ' <span style="font-size:10px;font-weight:400;color:var(--muted)">' + t('history.plannedNotTicked', { kcal: dagPlan[d] }) + '</span>' : '');
      const doelD = getDagDoel(d); // het doel van die dag (voedingsfase)
      const geslaagd = inRange(tot.kcal, doelD.kcal, 'kcal', d);
      const bg = geslaagd ? 'var(--sage)' : '#c0392b';
      const telt = dagStatusVoedingTelt(d);
      const badge = !telt ? dagStatusBadgeHtml(getDagStatus(d)) : '<span style="font-size:11px;padding:2px 9px;border-radius:10px;font-weight:600;background:' + bg + ';color:white;flex-shrink:0">' +
        (geslaagd ? '✓' : '✗') + ' ' + t('history.foodGoalBadge') + '</span>';

      const macroRij = macroDef.map(m => {
        const doelVal = doelD[m.key];
        const { min: rmin, max: rmax } = macroDoelRange(doelVal, m.key, undefined, d);
        const val = Math.round(tot[m.key]);
        const ok = inRange(tot[m.key], doelVal, m.key, d);
        const kleur = ok ? 'var(--sage)' : '#c0392b';
        return '<div style="font-size:10px;color:' + kleur + '">' + m.label + ' ' + (ok ? '✓' : '✗') +
          '<br><span style="color:var(--muted)">' + val + m.unit + ' (' + rmin + '–' + rmax + ')</span></div>';
      }).join('');

      return '<div style="padding:10px 0;border-bottom:0.5px solid var(--sand-dark);opacity:' + (isVerleden && !isVandaag ? '0.55' : '1') + '">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">' +
        '<div style="width:26px;font-size:11px;font-weight:700;color:var(--muted);flex-shrink:0">' + wpGetDayKort(dt.getDay()) + '</div>' +
        '<div style="font-size:11px;color:var(--muted);width:54px;flex-shrink:0">' + dt.toLocaleDateString(dateLocale(),{day:'numeric',month:'short'}) + '</div>' +
        '<span style="font-size:16px;flex-shrink:0">\u{1F37D}️</span>' +
        '<div style="flex:1;min-width:0">' +
          '<div style="font-size:13px;font-weight:' + (isVandaag ? '600' : '400') + ';color:' + (isVandaag ? 'var(--sage)' : 'var(--charcoal)') + '">' +
            kcalTekst +
            (isVandaag ? ' <span style="font-size:10px;background:var(--sage);color:white;padding:2px 7px;border-radius:8px;vertical-align:middle">' + t('weekplan.today') + '</span>' : '') +
          '</div>' +
        '</div>' +
        badge +
        '</div>' +
        (telt ? '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding-left:90px">' + macroRij + '</div>' : '') +
        '</div>';
    }).join('');

    return '<div style="margin-bottom:18px">' +
      '<div style="font-size:11px;font-weight:700;color:var(--sage);letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px">' + label + '</div>' +
      rijen +
      '</div>';
  }).join('');

  el.innerHTML = voortgangVandaagStatusHtml('voeding') + statsHtml + '<div class="card">' + wekenHtml + '</div>';
}

function renderProgrammaVoortgang() {
  const el = document.getElementById('programma-voortgang-content');
  if (!el) return;

  let geplanning = [];
  try { geplanning = JSON.parse(localStorage.getItem('prime_planning') || '[]'); } catch(e) {}

  if (!geplanning.length) {
    el.innerHTML = voortgangVandaagStatusHtml('training') + '<div class="card" style="text-align:center;padding:40px 20px">' +
      '<div style="font-size:40px;margin-bottom:12px">\u{1F4C5}</div>' +
      '<div style="font-family:\'DM Serif Display\',serif;font-size:20px;margin-bottom:8px">' + t('history.noWeekplanTitle') + '</div>' +
      '<div style="font-size:13px;color:var(--muted)">' + t('history.noWeekplanHint') + '</div>' +
      '</div>';
    return;
  }

  const vandaag = localDateStr();

  // (De eenmalige v1/v2/v3-snapshot-resets die hier stonden zijn
  // verwijderd: ze dienden om oude, inmiddels allang gerepareerde bugs
  // (premature bevriezing, per-dag-verwijderde oefeningen niet gefilterd,
  // gelijknamige-oefeningen-botsing) één keer per apparaat recht te
  // trekken. Die migratie is intussen overal handmatig/via de app zelf al
  // gebeurd. Het bleek zelf een risico geworden: op een browser/apparaat
  // dat de lokale vlag nog nooit had gezet (bv. na het wissen van
  // browserdata, of gewoon een nieuw apparaat) wiste dit blok alsnog ALLE
  // bevroren tellingen en schreef dat direct, ongebeveiligd terug --
  // precies het "trainingen zijn weer gereset"-patroon. Zie
  // wpFreezeSnapshotKeys()/wpApplyPlanningChanges() (weekplanning.js) voor
  // hoe bevriezen/wijzigen nu wél veilig gebeurt.)

  // Bevries het aantal oefeningen voor een dag pas zodra die dag definitief
  // in het verleden ligt -- daarvoor kan de oefeningenlijst nog wijzigen
  // (oefeningen doorschuiven/naar voren halen naar een andere dag) en moet
  // "voortgang" dus gewoon de actuele (nog niet bevroren) lijst volgen.
  // Eenmaal bevroren blijft dit staan, ook als het programma zelf later
  // nog wordt aangepast. Gebruikt de per-dag ZICHTBARE lijst (dus mét een
  // eventuele "voor deze dag verwijderd"-oefening eruit gefilterd, zie
  // wpGetZichtbareOefeningen()) -- niet het kale, ongefilterde sjabloon.
  // Toegepast via wpFreezeSnapshotKeys() (weekplanning.js), die vlak vóór
  // het opslaan zelf altijd eerst vers vanuit localStorage ververst --
  // zie die functie voor waarom (voorkomt dat een verouderde/andere
  // sessie een net elders bevroren snapshot overschrijft).
  const teBevriezen = [];
  geplanning.forEach(item => {
    if (item.date < vandaag && item.oefSnapshotKeys == null) {
      item.oefSnapshotKeys = wpGetZichtbareOefeningen(item.date, item.schemaId).map(wpOefKey);
      teBevriezen.push({ date: item.date, oefSnapshotKeys: item.oefSnapshotKeys });
    }
  });
  if (teBevriezen.length) wpFreezeSnapshotKeys(teBevriezen);

  // ── Stats ── (gedeelde telling met "Trainingen voltooid" op de
  // Statistieken-tab, zie wpVoortgangStats() in weekplanning.js)
  const { verledenCount, volledigDagen, totaalOef, gedaanOef } = wpVoortgangStats();
  const pct = totaalOef > 0 ? Math.round(gedaanOef / totaalOef * 100) : 0;

  const statsHtml =
    '<div class="card" style="margin-bottom:14px">' +
    '<div class="card-label" style="margin-bottom:14px">' + t('history.programOverview') + '</div>' +
    '<div class="stats-row" style="grid-template-columns:repeat(2,1fr);margin-bottom:14px">' +
      '<div class="stat-card"><div class="stat-val" style="font-size:24px">' + verledenCount + '</div><div class="stat-lbl">' + t('history.stat.past') + '</div></div>' +
      '<div class="stat-card"><div class="stat-val" style="font-size:24px">' + volledigDagen + '</div><div class="stat-lbl">' + t('history.stat.complete') + '</div></div>' +
    '</div>' +
    '<div style="font-size:12px;color:var(--muted);margin-bottom:6px">' + t('history.exercisesCompletedSummary', { done: gedaanOef, total: totaalOef, pct }) + '</div>' +
    '<div style="height:6px;background:var(--sand-dark);border-radius:100px;overflow:hidden">' +
      '<div style="height:100%;background:var(--sage);border-radius:100px;width:' + pct + '%;transition:width 0.5s"></div>' +
    '</div>' +
    '</div>';

  // ── Per week ──
  const weken = new Map();
  // Dagen waarop training niet meetelt (rustdag, ziek, vrij) staan er ook in als er niets gepland was, met het label van de dagstatus.
  const statusDagen = Object.keys(dagStatus).filter(d => d <= vandaag && !dagStatusTrainingTelt(d) && !geplanning.some(p => p.date === d)).map(d => ({ date: d, statusOnly: true }));
  geplanning.concat(statusDagen).filter(item => item.date <= vandaag).forEach(item => { // nieuwste eerst; geplande dagen in de toekomst horen niet bij de voortgang
    const d  = new Date(item.date + 'T00:00:00');
    const wd = d.getDay();
    const mon = new Date(d);
    mon.setDate(d.getDate() - (wd === 0 ? 6 : wd - 1));
    const key = localDateStr(mon);
    if (!weken.has(key)) weken.set(key, []);
    weken.get(key).push(item);
  });

  // Op datum sorteren i.p.v. op toevoegvolgorde in prime_planning -- die
  // volgorde klopt niet altijd (bv. een dag die later alsnog is toegevoegd,
  // zoals bij een handmatige correctie, staat dan achteraan in de array en
  // zou anders ook als laatste week/rij getoond worden, ook al ligt hij
  // chronologisch veel eerder).
  const wekenHtml = [...weken.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([monStr, items]) => {
    const mon = new Date(monStr + 'T00:00:00');
    const zo  = new Date(mon); zo.setDate(mon.getDate() + 6);
    const label = mon.toLocaleDateString(dateLocale(),{day:'numeric',month:'short'}) + ' – ' +
                  zo.toLocaleDateString(dateLocale(),{day:'numeric',month:'short'});

    const rijen = [...items].sort((a, b) => b.date.localeCompare(a.date)).map(item => {
      if (item.statusOnly) {
        const dS = new Date(item.date + 'T00:00:00'), stS = getDagStatus(item.date), isV = item.date === vandaag;
        return '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:0.5px solid var(--sand-dark);opacity:' + (isV ? '1' : '0.55') + '">' +
          '<div style="width:26px;font-size:11px;font-weight:700;color:var(--muted);flex-shrink:0">' + wpGetDayKort(dS.getDay()) + '</div>' +
          '<div style="font-size:11px;color:var(--muted);width:54px;flex-shrink:0">' + dS.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }) + '</div>' +
          '<div style="flex:1;min-width:0;font-size:13px;color:var(--muted)">' + (isV ? '<span style="font-size:10px;background:var(--sage);color:white;padding:2px 7px;border-radius:8px">' + t('weekplan.today') + '</span>' : '') + '</div>' +
          dagStatusBadgeHtml(stS) + '</div>';
      }
      const d         = new Date(item.date + 'T00:00:00');
      const disp      = wpGetDisplay(item.schemaId);
      // Bevroren lijst (oefSnapshotKeys) voor dagen waar al afgevinkt is,
      // anders gewoon de actuele (per-dag zichtbare) oefeningen uit het
      // programma -- zie de toelichting hierboven bij de eenmalige
      // reparatiepas.
      const oefsNu       = wpGetZichtbareOefeningen(item.date, item.schemaId);
      const snapshotKeys = item.oefSnapshotKeys != null ? item.oefSnapshotKeys : oefsNu.map(wpOefKey);
      const doneRaw      = wpGetDone(item.date);
      const done         = doneRaw.filter(k => snapshotKeys.includes(k));
      const total        = snapshotKeys.length;
      const isVandaag = item.date === vandaag;
      const isVerleden= item.date < vandaag;

      let badge = '';
      if (!dagStatusTrainingTelt(item.date)) {
        badge = dagStatusBadgeHtml(getDagStatus(item.date)); // rust/ziek/vrij: niet als gemist tonen
      } else if (total > 0) {
        if (isVerleden || isVandaag) {
          const allDone  = done.length >= total;
          const noneDone = done.length === 0;
          const bg = allDone ? 'var(--sage)' : noneDone ? 'var(--sand-dark)' : '#f39c12';
          const fg = (allDone || !noneDone) ? 'white' : 'var(--muted)';
          badge = '<span style="font-size:11px;padding:2px 9px;border-radius:10px;font-weight:600;background:' + bg + ';color:' + fg + ';flex-shrink:0">' +
            (allDone ? '✓ ' : '') + done.length + '/' + total + '</span>';
        } else {
          badge = '<span style="font-size:11px;color:var(--muted);flex-shrink:0">' + t('history.exercisesShort', { n: total }) + '</span>';
        }
      }

      return '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:0.5px solid var(--sand-dark);opacity:' + (isVerleden && !isVandaag ? '0.55' : '1') + '">' +
        '<div style="width:26px;font-size:11px;font-weight:700;color:var(--muted);flex-shrink:0">' + wpGetDayKort(d.getDay()) + '</div>' +
        '<div style="font-size:11px;color:var(--muted);width:54px;flex-shrink:0">' + d.toLocaleDateString(dateLocale(),{day:'numeric',month:'short'}) + '</div>' +
        '<span style="font-size:16px;flex-shrink:0">' + disp.icon + '</span>' +
        '<div style="flex:1;min-width:0">' +
          '<div style="font-size:13px;font-weight:' + (isVandaag ? '600' : '400') + ';color:' + (isVandaag ? 'var(--sage)' : 'var(--charcoal)') + '">' +
            disp.naam +
            (isVandaag ? ' <span style="font-size:10px;background:var(--sage);color:white;padding:2px 7px;border-radius:8px;vertical-align:middle">' + t('weekplan.today') + '</span>' : '') +
          '</div>' +
          (disp.sub ? '<div style="font-size:11px;color:var(--muted)">' + disp.sub + '</div>' : '') +
        '</div>' +
        badge +
        '</div>';
    }).join('');

    return '<div style="margin-bottom:18px">' +
      '<div style="font-size:11px;font-weight:700;color:var(--sage);letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px">' + label + '</div>' +
      rijen +
      '</div>';
  }).join('');

  el.innerHTML = voortgangVandaagStatusHtml('training') + statsHtml + '<div class="card">' + wekenHtml + '</div>';
}

// ========== STREAK & STATS ==========
function calcStreak() {
  if (!history.length) return 0;
  let streak = 0;
  const today = localDateStr();
  const dates = history.map(h => h.date);
  let check = today;
  for (let i = 0; i < HISTORY_MAX_DAGEN; i++) { // zo ver terug als history bewaard wordt (vroeger vast 60 dagen)
    if (dates.includes(check)) { streak++; }
    else if (i > 0 && !dagStatusAfwijkend(check)) break; // rust-, ziekte- of vrije dag onderbreekt de reeks niet
    const d = new Date(check + 'T00:00:00'); d.setDate(d.getDate() - 1);
    check = localDateStr(d);
  }
  return streak;
}

// Check-ins = aantal bewaarde dagen (history.length: afgesloten dagen plus niet-afgesloten check-ins) -- vroeger
// stond hier een onvoorwaardelijke "+ 1" (bedoeld om een nog niet
// afgesloten "vandaag" vast mee te tellen), maar die telde ook mee als er
// nog NOOIT was ingecheckt, waardoor een gloednieuw account al "1"
// check-in liet zien. Er bestond daarnaast nog een losse, bijna
// identieke updateStats() (zonder de +1, wel het juiste getal) die na
// checkout werd aangeroepen -- maar renderHome() riep bij de eerstvolgende
// Dashboard-weergave alweer deze functie (mét de +1) aan, dus die correcte
// waarde was toch meteen weer overschreven. Nu nog maar één functie.
function updateStreak() {
  const streak = calcStreak();
  document.getElementById('s-streak').textContent = streak;
  document.getElementById('s-checkins').textContent = history.length;
  const dicht = history.filter(h => h.checkout).slice(0, 7); // avondenergie bestaat alleen voor afgesloten dagen
  const energyAvg = dicht.length > 0 ? Math.round(dicht.reduce((a,h) => a + (h.checkout.energy||0), 0) / dicht.length) : 0;
  document.getElementById('s-avg').textContent = energyAvg > 0 ? ['','🪫','😑','⚡','🔥'][energyAvg] : '—';
}

// ========== SIGNALEN-TAB (coach-only, overzicht over alle klanten) ==========
// Zelfde berekeningen als de "Signalen voor coach"-kaart in renderHistory()
// hierboven, maar hier bewust losgetrokken tot pure functies die expliciete
// data als parameter krijgen (i.p.v. de globale history/foodDays/localStorage
// van de ACTIEVE klant te lezen) -- zodat we per andere klant kunnen
// doorrekenen zonder ooit de lokale staat van de huidige klant aan te raken.

// Zelfde formule als wpVoortgangStats() (weekplanning.js), maar dan met
// meegegeven data i.p.v. rechtstreeks localStorage te lezen. Gebruikt
// bewust alleen al BEVROREN oefSnapshotKeys (die staan al gewoon in de
// meegestuurde prime_planning-data van de andere klant) -- zonder bevroren
// snapshot kunnen we een dag niet narekenen zonder ook de programma's van
// die andere klant op te halen, dus die tellen we dan simpelweg niet mee.
function calcTrainingCompletionVoorKlant(geplanningArr, wpDoneObj, statusObj) {
  const vandaag = localDateStr();
  const verleden = (geplanningArr || []).filter(p => p.date < vandaag && dagStatusTeltAlsNormaal(statusObj, p.date));
  let volledigDagen = 0;
  verleden.forEach(p => {
    if (p.oefSnapshotKeys == null || !p.oefSnapshotKeys.length) return;
    const doneRaw = (wpDoneObj && wpDoneObj[p.date]) || [];
    const done = doneRaw.filter(k => p.oefSnapshotKeys.includes(k));
    if (done.length >= p.oefSnapshotKeys.length) volledigDagen++;
  });
  return { verledenCount: verleden.length, volledigDagen };
}

// Aantal van de laatste 7 dagen (zonder vandaag) waarop de klant de app wel gebruikte (gegeten, getraind, water of check-in)
// maar de dag niet afsloot. Dagen met ziek of vrij tellen niet.
function nietAfgeslotenDagen(hist, wpDoneObj, foodDaysObj, statusObj, todayObj, waterObj) {
  let n = 0;
  const d = new Date(localDateStr() + 'T12:00:00');
  for (let i = 0; i < 7; i++) {
    d.setDate(d.getDate() - 1);
    const dag = localDateStr(d);
    if (['normaal', 'rust', 'voedingvrij'].indexOf(dagStatusVan(statusObj, dag)) < 0) continue;
    if (hist.some(h => h.date === dag && h.checkout)) continue;
    const actief = ((foodDaysObj || {})[dag] || []).some(isEatenItem) ||
      ((wpDoneObj || {})[dag] || []).length > 0 ||
      (((waterObj || {}).dagen || {})[dag] || []).length > 0 ||
      hist.some(h => h.date === dag) ||
      !!(todayObj && todayObj.date === dag);
    if (actief) n++;
  }
  return n;
}

function calcSignalenVoorKlant(hist, geplanningArr, wpDoneObj, foodDaysObj, profielObj, statusObj, faseObj, todayObj, waterObj) {
  const signals = [];
  hist = (hist || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const total = hist.length;
  const open = nietAfgeslotenDagen(hist, wpDoneObj, foodDaysObj, statusObj, todayObj, waterObj);
  if (open >= 3) signals.push({ kleur: '#f39c12', tekst: t('history.signal.notClosing', { n: open }) });
  if (!total) return signals;
  const vandaag = localDateStr();

  let streak = 0;
  {
    const dates = hist.map(h => h.date);
    let check = vandaag;
    for (let i = 0; i < HISTORY_MAX_DAGEN; i++) {
      if (dates.includes(check)) streak++;
      else if (i > 0 && dagStatusTeltAlsNormaal(statusObj, check)) break; // rust/ziek/vrij onderbreekt niet (voeding vrij wel)
      const d = new Date(check + 'T00:00:00'); d.setDate(d.getDate() - 1);
      check = localDateStr(d);
    }
  }
  if (streak === 0) signals.push({ kleur: '#E24B4A', tekst: t('history.signal.streakBroken') });

  const laatste = new Date(hist[0].date + 'T00:00:00');
  const vd = new Date(vandaag + 'T00:00:00');
  let dagenWeg = 0;
  for (let i = 1; i <= Math.round((vd - laatste) / (1000 * 60 * 60 * 24)); i++) {
    const dd = new Date(laatste); dd.setDate(laatste.getDate() + i);
    if (dagStatusTeltAlsNormaal(statusObj, localDateStr(dd))) dagenWeg++; // dagen met rust/ziek/vrij tellen niet
  }
  if (dagenWeg >= 2) signals.push({ kleur: '#E24B4A', tekst: t('history.signal.daysNoCheckin', { n: dagenWeg }) });

  const recent7 = hist.filter(h => dagStatusVan(statusObj, h.date) !== 'ziek').slice(0, 7);
  const avg = key => {
    const vals = recent7.map(h => h.checkin?.[key]).filter(v => v > 0);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  const energie = avg('energy'), stress = avg('stress');
  if (energie !== null && energie < 2.0) signals.push({ kleur: '#f39c12', tekst: t('history.signal.lowEnergy') });
  if (stress !== null && stress < 2.0) signals.push({ kleur: '#f39c12', tekst: t('history.signal.highStress') });

  const { verledenCount, volledigDagen } = calcTrainingCompletionVoorKlant(geplanningArr, wpDoneObj, statusObj);
  if (verledenCount >= 3 && volledigDagen / verledenCount < 0.4) signals.push({ kleur: '#f39c12', tekst: t('history.signal.lowTrainingCompletion') });

  // Live herberekend uit de gelogde data van DEZE klant tegen ZIJN/HAAR
  // eigen doelgrenzen -- zelfde aanpak als renderHistory() (het eigen
  // Statistieken-tabblad), i.p.v. de bevroren checkout.food-momentopname.
  // profielOverride op macroDoelRange() is hier nodig: de globale `profile`
  // is die van de klant die de coach nu toevallig bekijkt, niet van elke
  // klant in dit Signalen-overzicht.
  const foodDaysKlant = foodDaysObj || {};
  const kcalDoelKlant = (profielObj && profielObj.calorieBehoefte && profielObj.calorieBehoefte > 0) ? profielObj.calorieBehoefte : 2000;
  const kcalRangeKlantVan = d => macroDoelRange(kcalDoelKlant, 'kcal', profielObj || {}, d, faseObj || {});
  const kcalOpCheckoutDagKlant = h => splitTotals(foodDaysKlant[h.date] || []).eaten.kcal; // alleen werkelijk gegeten
  const metCheckout = hist.filter(h => h.checkout);
  const foodDaysArr = metCheckout.filter(h => h.checkout.food > 0 && ['normaal', 'rust'].indexOf(dagStatusVan(statusObj, h.date)) >= 0);
  const totalVoedingKlant = metCheckout.filter(h => ['normaal', 'rust'].indexOf(dagStatusVan(statusObj, h.date)) >= 0).length;
  const opDoel = foodDaysArr.filter(h => { const k = kcalOpCheckoutDagKlant(h), r = kcalRangeKlantVan(h.date); return k >= r.min && k <= r.max; }).length;
  const pctLog = totalVoedingKlant > 0 ? foodDaysArr.length / totalVoedingKlant * 100 : 0;
  const foodUitKlant = !!(profielObj && profielObj.foodEnabled === false); // Voeding staat uit voor deze klant: geen voedingssignalen
  if (!foodUitKlant && pctLog < 40 && metCheckout.length >= 3) signals.push({ kleur: '#f39c12', tekst: t('history.signal.foodRarelyLogged') });
  if (!foodUitKlant && foodDaysArr.length >= 3) {
    const pctOpDoel = opDoel / foodDaysArr.length * 100;
    if (pctOpDoel < 65) signals.push({ kleur: '#E24B4A', tekst: t('history.signal.foodOnTargetLow') });
    else if (pctOpDoel <= 80) signals.push({ kleur: '#f39c12', tekst: t('history.signal.foodOnTargetMid') });
    else signals.push({ kleur: 'var(--sage)', tekst: t('history.signal.foodOnTargetHigh') });
  }

  const datums = [...new Set(hist.map(h => h.date))].sort();
  let bestStreak = 0, cur = 0;
  for (let i = 0; i < datums.length; i++) {
    if (i === 0) cur = 1;
    else {
      const prev = new Date(datums[i-1] + 'T00:00:00'), curr = new Date(datums[i] + 'T00:00:00');
      const diff = Math.round((curr - prev) / (1000 * 60 * 60 * 24));
      cur = dagStatusGatOverbrugd(datums[i-1], datums[i], statusObj) ? cur + 1 : 1;
    }
    if (cur > bestStreak) bestStreak = cur;
  }
  if (bestStreak >= 7) signals.push({ kleur: 'var(--sage)', tekst: t('history.signal.bestStreak', { n: bestStreak }) });
  if (volledigDagen >= 5) signals.push({ kleur: 'var(--sage)', tekst: t('history.signal.trainingsCompleted', { n: volledigDagen }) });
  if (streak >= 7) signals.push({ kleur: 'var(--sage)', tekst: t('history.signal.activeStreak', { n: streak }) });

  return signals;
}

function _signalenErnst(signals) {
  if (signals.some(s => s.kleur === '#E24B4A')) return 0;
  if (signals.some(s => s.kleur === '#f39c12')) return 1;
  return 2;
}

// ========== FEEDBACK VAN DEELNEMERS (coach, onder Signalen) ==========
function _fbEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
// Overzicht van ALLE deelnemers met wanneer ze akkoord zijn gegaan (of nog niet).
async function renderConsentOverview() {
  const el = document.getElementById('consent-overzicht-content');
  if (!el) return;
  // Zie de toelichting bij renderSignalenTab(): dit gaat over andere klanten,
  // dus geen offline-vangnet mogelijk -- snel en duidelijk melden i.p.v. lang
  // laten wachten.
  if (await probeOfflineNow()) {
    el.innerHTML = '<div class="card" style="text-align:center;padding:24px;color:var(--muted)">' + t('signalen.offline') + '</div>';
    return;
  }
  let clients = [], namen = {}, consents = {};
  try { clients = await fetchClientList(); } catch (e) { return; }
  try { namen = await fetchProfileNames(); } catch (e) {}
  try { consents = await fetchConsents(); } catch (e) {}
  const head = '<div style="font-family:\'DM Serif Display\',serif;font-size:20px;margin-bottom:12px">' + t('consent.coach.title') + '</div>';
  if (!clients.length) { el.innerHTML = ''; return; }
  el.innerHTML = head + '<div class="card">' + clients.map(c => {
    const naam = _fbEsc(namen[c.id] || c.display_name || c.id);
    const cs = consents[c.id];
    let status;
    if (cs) {
      const d = new Date(cs.date);
      const oud = cs.version < CONSENT_VERSION;
      status = '<span style="color:' + (oud ? '#c0392b' : 'var(--sage)') + '">' + t('consent.coach.agreed', { date: d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) }) + ' · v' + _fbEsc(cs.version) + (oud ? ' ' + t('consent.coach.outdated') : '') + '</span>';
    } else {
      status = '<span style="color:var(--coach-only);font-weight:600">' + t('consent.coach.none') + '</span>';
    }
    return '<div class="fb-item" style="display:flex;justify-content:space-between;gap:10px;font-size:13px"><b>' + naam + '</b>' + status + '</div>';
  }).join('') + '</div>';
}

// Rendert twee aparte lijsten uit dezelfde tabel: gewone feedback (idee, tip,
// iets dat niet werkt) en, apart, verzoeken tot verwijdering van gegevens.
function _fbItemsHtml(items, nameOf, kindLabel, reactieVan, antwoordVan) {
  return '<div class="card">' + items.map(f => {
    const d = new Date(f.created_at);
    const antwDraad = antwoordVan ? (antwoordVan(f.client_id) || {})['fb:' + f.id] : null;
    const nieuwAntw = !!(reactieVan && antwDraad && antwDraad.length && msgThreadNieuw(f.client_id, 'fb:' + f.id, 0, reactieVan(f.client_id), antwoordVan(f.client_id)));
    return '<div class="fb-item' + (kindLabel ? ' fb-paars' + (nieuwAntw ? ' nieuw' : '') : '') + '">' + (kindLabel ? '<div class="note-soort">' + t('fb.label') + '</div>' : '') +
      '<div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;color:var(--muted);margin-bottom:4px">' +
        '<span><b style="color:var(--charcoal)">' + _fbEsc(nameOf(f.client_id)) + '</b> · ' + d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) + '</span>' +
        '<span>' + (nieuwAntw ? '<span class="fb-nieuwantw">' + t('fb.newReply') + '</span> ' : '') +
        (kindLabel ? '<span class="fb-soort fb-soort-' + _fbEsc(f.kind) + '">' + _fbEsc(kindLabel[f.kind] || f.kind) + '</span>' : '') + '</span>' +
      '</div>' +
      '<div style="font-size:14px;line-height:1.5;margin-bottom:8px;white-space:pre-wrap">' + _fbEsc(f.message) + '</div>' +
      '<div style="display:flex;gap:8px">' +
        '<button class="btn-sm" onclick="toggleFeedbackHandled(\'' + f.id + '\',' + (!f.handled) + ')">' + (f.handled ? t('feedback.coach.reopen') : t('feedback.coach.handled')) + '</button>' +
        '<button class="btn-sm" onclick="removeFeedback(\'' + f.id + '\')">' + t('feedback.coach.delete') + '</button>' +
        (nieuwAntw ? '<button class="btn-sm" onclick="fbAntwoordGelezen(this, \'' + f.client_id + '\', \'' + f.id + '\')">' + t('note.coach.markRead') + '</button>' : '') +
      '</div>' + (reactieVan ? msgReactieBlokHtml(f.client_id, 'fb:' + f.id, 'fb', f.message, reactieVan(f.client_id), antwoordVan ? antwoordVan(f.client_id) : {}) : '') + '</div>';
  }).join('') + '</div>';
}
async function renderFeedbackList() {
  const el = document.getElementById('feedback-overzicht-content');
  const elDel = document.getElementById('delete-requests-content');
  if (!el && !elDel) return;
  const kop = key => '<div style="font-family:\'DM Serif Display\',serif;font-size:20px;margin-bottom:12px">' + t(key) + '</div>';
  // Zie de toelichting bij renderSignalenTab(): geen offline-vangnet mogelijk
  // voor andermans feedback/verwijderverzoeken -- snel en duidelijk melden.
  if (await probeOfflineNow()) {
    const offlineHtml = '<div class="card" style="text-align:center;padding:24px;color:var(--muted)">' + t('signalen.offline') + '</div>';
    if (el) el.innerHTML = kop('feedback.coach.title') + offlineHtml;
    if (elDel) elDel.innerHTML = kop('deleteRequests.title') + offlineHtml;
    return;
  }
  let res;
  try { res = await fetchFeedbackList(); } catch (e) { res = { data: [], error: e }; }
  const leeg = key => '<div class="card" style="text-align:center;color:var(--muted);padding:24px">' + t(key) + '</div>';
  if (res.error) {
    const melding = '<div class="card" style="font-size:13px;color:var(--muted)">' + t('feedback.coach.noTable') + '</div>';
    if (el) el.innerHTML = kop('feedback.coach.title') + melding;
    if (elDel) elDel.innerHTML = kop('deleteRequests.title') + melding;
    return;
  }
  let clients = [], namen = {};
  try { clients = await fetchClientList(); } catch (e) {}
  try { namen = await fetchProfileNames(); } catch (e) {}
  const nameOf = id => namen[id] || (clients.find(c => c.id === id) || {}).display_name || 'Coach';
  const kindLabel = { bug: t('feedback.kind.bug'), idea: t('feedback.kind.idea'), other: t('feedback.kind.other') };
  let reactieBulk = null;
  try { reactieBulk = await msgCoachBulk(false); } catch (e) { console.error('msgCoachBulk:', e); }
  const reactieVan = reactieBulk ? (cid => reactieBulk.reacties[cid] || {}) : null;
  const antwoordVan = reactieBulk ? (cid => reactieBulk.antwoorden[cid] || {}) : null;
  const verzoeken = res.data.filter(f => f.kind === 'delete_request');
  const feedback = res.data.filter(f => f.kind !== 'delete_request');
  if (elDel) elDel.innerHTML = kop('deleteRequests.title') + (verzoeken.length ? _fbItemsHtml(verzoeken, nameOf, null) : leeg('deleteRequests.none'));
  if (el) el.innerHTML = kop('feedback.coach.title') + (feedback.length ? _fbItemsHtml(feedback, nameOf, kindLabel, reactieVan, antwoordVan) : leeg('feedback.coach.none'));
}
async function toggleFeedbackHandled(id, handled) {
  const err = await setFeedbackHandled(id, handled);
  if (err) {
    console.error('toggleFeedbackHandled:', err);
    // Zonder dit leek de knop niets te doen: de lijst bleef ongewijzigd
    // (de wijziging was immers niet aangekomen), maar er verscheen nergens
    // een melding waarom.
    try { showToast(t('feedback.coach.actionFailed'), true); } catch (e) {}
  }
  renderFeedbackList();
  coachTellingVernieuw(true);
}
async function removeFeedback(id) {
  if (!confirm(t('feedback.coach.deleteConfirm'))) return;
  const err = await deleteFeedbackRow(id);
  if (err) {
    console.error('removeFeedback:', err);
    try { showToast(t('feedback.coach.actionFailed'), true); } catch (e) {}
  }
  renderFeedbackList();
  coachTellingVernieuw(true);
}

// Toelichtingen van klanten (alleen coach). De gelezen-status staat in de cloud (zie berichten.js); de oude, per apparaat bewaarde
// markering blijft als vangnet meetellen.
function _noteGelezen() { try { return JSON.parse(localStorage.getItem('prime_notes_gelezen') || '{}'); } catch (e) { return {}; } }
function _notesVoorCoach(clientId, notes, reactiesObj, antwObj, alles) {
  const grens = alles ? '' : localDateStr(new Date(Date.now() - 14 * 86400000));
  return Object.keys(notes || {}).filter(function(d) { return d >= grens && notes[d] && notes[d].text && !(((reactiesObj && reactiesObj.verborgen || {})['note:' + d]) >= (notes[d].ts || 0)); }).sort().reverse().slice(0, alles ? 400 : 5).map(function(d) {
    const ts = notes[d].ts || 0;
    return { date: d, text: notes[d].text, ts: ts, nieuw: msgNoteNieuw(clientId, d, ts, reactiesObj, antwObj) };
  });
}
function _noteRijHtml(clientId, n, reactiesObj, antwObj) {
  const dag = new Date(n.date + 'T12:00:00').toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
  const tijd = n.ts ? ', ' + new Date(n.ts).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) : '';
  return '<div class="note-coachrij' + (n.nieuw ? ' nieuw' : '') + '" onclick="event.stopPropagation()">' +
    '<div class="note-soort">' + t('note.coach.label') + '</div>' +
    '<div class="note-coachtekst">' + _fbEsc(n.text).replace(/\n/g, '<br>') + '</div>' +
    '<div class="note-coachmeta"><span>' + _fbEsc(dag + tijd) + '</span>' +
    '<span class="note-acties"><button type="button" class="note-gelezen" onclick="noteGelezenToggle(event, \'' + clientId + '\', \'' + n.date + '\', ' + n.ts + ', this)">' +
    t(n.nieuw ? 'note.coach.markRead' : 'note.coach.read') + '</button>' +
    '<button type="button" class="note-gelezen note-del" onclick="noteVerberg(event, \'' + clientId + '\', \'' + n.date + '\', this)">' + t('note.coach.delete') + '</button></span></div>' +
    msgReactieBlokHtml(clientId, 'note:' + n.date, 'note', n.text, reactiesObj || {}, antwObj || {}) + '</div>';
}
async function noteGelezenToggle(ev, clientId, datum, ts, knop) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const rij = knop && knop.closest('.note-coachrij');
  if (!rij) return;
  const wordtGelezen = rij.classList.contains('nieuw'); // nu ongelezen: wordt gelezen
  rij.classList.toggle('nieuw', !wordtGelezen);
  knop.textContent = t(wordtGelezen ? 'note.coach.read' : 'note.coach.markRead');
  try {
    await msgGelezenZet(clientId, 'note:' + datum, ts, wordtGelezen);
  } catch (e) {
    console.error('noteGelezenToggle:', e);
    rij.classList.toggle('nieuw', wordtGelezen); // terugdraaien
    knop.textContent = t(wordtGelezen ? 'note.coach.markRead' : 'note.coach.read');
    try { showToast(t('msg.coach.failed'), true); } catch (e2) { /* geen melding */ }
  }
}

// Coach: een toelichting van een klant verwijderen. Leest de toelichtingen van die klant vers uit de cloud, haalt alleen
// deze dag eruit en schrijft het terug (zoals Config doet met het profiel).
async function noteVerwijder(ev, clientId, datum, knop) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  if (!isPrimeCoach()) return;
  const dag = new Date(datum + 'T12:00:00').toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long' });
  if (!confirm(t('note.coach.confirmDelete', { datum: dag }))) return;
  if (await probeOfflineNow()) { try { showToast(t('config.offline'), true); } catch (e) {} return; }
  if (knop) knop.disabled = true;
  try {
    const data = await fetchClientStateFor(clientId, ['prime_notes']);
    const notes = Object.assign({}, data.prime_notes || {});
    delete notes[datum];
    const res = await getSupabase().from('client_state').upsert({ client_id: clientId, key: 'prime_notes', value: notes, updated_at: new Date().toISOString() });
    if (res.error) throw res.error;
    if (clientId === activeClientId) { // deze klant staat open in deze sessie: ook lokaal bijwerken
      dagNotes = notes;
      syncSet('prime_notes', dagNotes);
      try { renderNoteUI(true); } catch (e) { console.error(e); }
    }
    const gelezen = _noteGelezen();
    delete gelezen[clientId + '|' + datum];
    try { localStorage.setItem('prime_notes_gelezen', JSON.stringify(gelezen)); } catch (e) {}
    const rij = knop && knop.closest('.note-coachrij');
    const kaart = rij && rij.closest('.card');
    if (rij) rij.remove();
    // Een klant zonder signalen en zonder toelichtingen hoort niet meer in de lijst.
    if (kaart && !kaart.querySelector('.note-coachrij') && !kaart.querySelector('[data-signaal]')) kaart.remove();
    try { showToast(t('note.coach.deleted')); } catch (e) {}
    const hs = document.getElementById('screen-history');
    if (hs && hs.classList.contains('active') && typeof renderVoortgangBerichten === 'function') renderVoortgangBerichten();
  } catch (e) {
    console.error('noteVerwijder:', e);
    if (knop) knop.disabled = false;
    try { showToast(t('config.saveFailed'), true); } catch (e2) {}
  }
}

async function renderSignalenTab() {
  const el = document.getElementById('signalen-overzicht-content');
  if (!el) return;
  // Signalen toont live gegevens van ANDERE klanten (niet je eigen,
  // offline-gecachete data) -- dat kan per definitie niet zonder internet.
  // Eerst één keer snel testen (probeOffline(), fase 1) i.p.v. hier en in elk
  // van de aparte fetch-aanroepen hieronder de volle netwerk-timeout af te
  // wachten, dat gaf eerder een lange wachttijd bij meerdere klanten.
  if (await probeOfflineNow()) {
    const offlineHtml = '<div class="card" style="text-align:center;padding:24px;color:var(--muted)">' + t('signalen.offline') + '</div>';
    document.getElementById('consent-overzicht-content') && (document.getElementById('consent-overzicht-content').innerHTML = offlineHtml);
    document.getElementById('feedback-overzicht-content') && (document.getElementById('feedback-overzicht-content').innerHTML = offlineHtml);
    document.getElementById('delete-requests-content') && (document.getElementById('delete-requests-content').innerHTML = offlineHtml);
    el.innerHTML = offlineHtml;
    const elToel = document.getElementById('sig-toelichting-content');
    if (elToel) elToel.innerHTML = offlineHtml;
    return;
  }
  renderConsentOverview();
  renderFeedbackList();
  coachTellingVernieuw(true); // badge en balk bovenaan
  el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--muted)">' + t('signalen.loading') + '</div>';

  let clients;
  try { clients = await fetchClientList(); }
  catch (e) { console.error('renderSignalenTab, fetchClientList:', e); el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--muted)">' + t('signalen.loadError') + '</div>'; return; }

  let namen = {};
  try { namen = await fetchProfileNames(); } catch (e) {}
  const resultaten = [];
  for (const c of clients) {
    const data = await fetchClientStateFor(c.id, ['prime_history', 'prime_planning', 'prime_wp_done', 'prime_food_days', 'prime_profile', 'prime_dagstatus', 'prime_notes', 'prime_coach_reacties', 'prime_klant_antwoorden', 'prime_voedingsfase', 'prime_today', 'prime_water']);
    const signals = calcSignalenVoorKlant(data.prime_history || [], data.prime_planning || [], data.prime_wp_done || {}, data.prime_food_days || {}, data.prime_profile || {}, data.prime_dagstatus || {}, data.prime_voedingsfase || {}, data.prime_today || null, data.prime_water || {});
    const reacties = data.prime_coach_reacties || {};
    const antw = data.prime_klant_antwoorden || {};
    resultaten.push({ client: c, signals, notesRaw: data.prime_notes || {}, reacties, antw });
  }
  _sigData = { resultaten, namen };
  sigRenderTrends();
  sigRenderToelichting();
}

// ========== SIGNALEN IN TABS ==========
let _sigTab = 'trends';
let _sigToonAlles = false;
let _sigData = null;
const SIG_TABS = ['trends', 'toelichting', 'feedback', 'toestemming', 'verwijder', 'export'];

function switchSignalenTab(tab) {
  if (SIG_TABS.indexOf(tab) < 0) tab = 'trends';
  _sigTab = tab;
  SIG_TABS.forEach(function(k) {
    const btn = document.getElementById('sigbtn-' + k);
    const pane = document.getElementById('sigpane-' + k);
    if (btn) btn.classList.toggle('active', k === tab);
    if (pane) pane.style.display = k === tab ? 'block' : 'none';
  });
}
// 💬-bolletje van de coach: naar het tabblad waar iets nieuws staat
function sigOpenMeestRelevant() {
  const d = (typeof _coachDetail !== 'undefined' && _coachDetail) || {};
  if ((d.notes || 0) + (d.antw || 0) - (d.antwFb || 0) > 0) switchSignalenTab('toelichting');
  else if ((d.feedback || 0) + (d.antwFb || 0) > 0) switchSignalenTab('feedback');
  else if ((d.verwijder || 0) > 0) switchSignalenTab('verwijder');
}
function sigToonAllesToggle() {
  _sigToonAlles = !_sigToonAlles;
  sigRenderToelichting();
}

function sigRenderTrends() {
  const el = document.getElementById('signalen-overzicht-content');
  if (!el || !_sigData) return;
  const namen = _sigData.namen;
  const lijst = _sigData.resultaten.filter(r => r.signals.length).sort((a, b) => _signalenErnst(a.signals) - _signalenErnst(b.signals));
  if (!lijst.length) {
    el.innerHTML = '<div class="card" style="text-align:center;padding:40px 20px;color:var(--muted)">' + t('signalen.none') + '</div>';
    return;
  }
  el.innerHTML = lijst.map(r => `
    <div class="card" style="cursor:pointer;margin-bottom:12px" onclick="switchToClient('${r.client.id}')">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px"><div style="font-weight:700;font-size:15px;color:var(--charcoal)">${_fbEsc(namen[r.client.id] || r.client.display_name || r.client.id)}</div></div>
      ${r.signals.map(s => `<div data-signaal="1" style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:6px;color:var(--charcoal)"><span style="width:8px;height:8px;border-radius:50%;background:${s.kleur};flex-shrink:0"></span>${s.tekst}</div>`).join('')}
    </div>
  `).join('');
}

// Tabblad Toelichting voor coach: per klant de toelichtingen en gesprekken.
// Standaard: nieuw en lopend (toelichtingen van 14 dagen, eigen berichten van 30 dagen, gesprekken met een ongelezen antwoord);
// met "Toon alles" ook de oudere die niet door jou zijn verwijderd.
function sigRenderToelichting() {
  const el = document.getElementById('sig-toelichting-content');
  if (!el || !_sigData) return;
  const alles = _sigToonAlles;
  const grensMsg = Date.now() - 30 * 86400000;
  const groepen = [];
  _sigData.resultaten.forEach(function(r) {
    const reacties = r.reacties, antw = r.antw;
    const notes = _notesVoorCoach(r.client.id, r.notesRaw, reacties, antw, alles);
    const getoond = notes.map(n => 'note:' + n.date);
    const draden = msgGespreksIds(reacties).concat(Object.keys(antw)).filter((id, i, arr) => arr.indexOf(id) === i).filter(id => {
      if (getoond.indexOf(id) >= 0 || id.indexOf('fb:') === 0) return false; // staat al als toelichting; gesprekken over feedback staan bij Feedback
      const draad = msgDraad(reacties, antw, id, reacties.verborgen);
      if (!draad.length) return false;
      if (alles) return true;
      const laatsteKlant = msgLaatsteTs(draad, 'klant');
      const ongelezenAntwoord = laatsteKlant > ((reacties.gelezen || {})[id] || 0);
      return ongelezenAntwoord || (id.indexOf('msg:') === 0 && msgLaatsteTs(draad) >= grensMsg);
    });
    if (!notes.length && !draden.length) return;
    const nieuw = notes.some(n => n.nieuw) || draden.some(id => msgLaatsteTs(msgDraad(reacties, antw, id, reacties.verborgen), 'klant') > ((reacties.gelezen || {})[id] || 0));
    let laatste = 0;
    notes.forEach(n => { laatste = Math.max(laatste, n.ts || 0); });
    draden.forEach(id => { laatste = Math.max(laatste, msgLaatsteTs(msgDraad(reacties, antw, id, reacties.verborgen)) || 0); });
    groepen.push({ r, notes, draden, nieuw, laatste });
  });
  groepen.sort((a, b) => (a.nieuw === b.nieuw ? b.laatste - a.laatste : (a.nieuw ? -1 : 1)));
  const namen = _sigData.namen;
  const knop = '<div class="sig-filter"><button type="button" class="btn-sm" onclick="sigToonAllesToggle()">' + t(alles ? 'sig.toel.showNew' : 'sig.toel.showAll') + '</button></div>';
  if (!groepen.length) {
    el.innerHTML = knop + '<div class="card" style="text-align:center;padding:40px 20px;color:var(--muted)">' + t('sig.toel.none') + '</div>';
    return;
  }
  el.innerHTML = knop + groepen.map(g => `
    <div class="card" style="cursor:pointer;margin-bottom:12px" onclick="switchToClient('${g.r.client.id}')">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px"><div style="font-weight:700;font-size:15px;color:var(--charcoal)">${_fbEsc(namen[g.r.client.id] || g.r.client.display_name || g.r.client.id)}</div><button type="button" class="btn-sm coach-only-btn" style="flex-shrink:0" onclick="event.stopPropagation();msgNieuwOpen('${g.r.client.id}')">✉️</button></div>
      ${g.notes.map(n => _noteRijHtml(g.r.client.id, n, g.r.reacties, g.r.antw)).join('')}
      ${g.draden.map(id => msgDraadKaartHtml(g.r.client.id, id, g.r.reacties, g.r.antw)).join('')}
    </div>
  `).join('');
}

// Bovenaan Voortgang Training en Voeding: als vandaag niet meetelt (rustdag, ziek, vrij), staat dat er, ook als er niets gepland of gelogd is.
function voortgangVandaagStatusHtml(soort) {
  const dag = localDateStr();
  const telt = soort === 'training' ? dagStatusTrainingTelt(dag) : dagStatusVoedingTelt(dag);
  if (telt) return '';
  const vandaag = t('weekplan.today');
  return '<div class="card" style="margin-bottom:14px"><div class="card-label" style="margin-bottom:6px">' + vandaag.charAt(0).toUpperCase() + vandaag.slice(1) + '</div>' +
    '<div class="ds-niettelt" style="margin:0">' + _nietTeltTekst(getDagStatus(dag), soort === 'training' ? 'training' : 'voeding') + '</div></div>';
}

// Statistieken: staat er bij training of voeding niets omdat vandaag niet meetelt (rustdag, ziek, vrij), dan staat dat er.
function histStatusNotes() {
  const dag = localDateStr();
  const st = getDagStatus(dag);
  const vandaag = t('weekplan.today');
  const vandaagKop = vandaag.charAt(0).toUpperCase() + vandaag.slice(1);
  const tr = document.getElementById('h-training-niettelt');
  if (tr) {
    const toon = !dagStatusTrainingTelt(dag) && profile.trainingEnabled !== false;
    tr.style.display = toon ? '' : 'none';
    tr.innerHTML = toon ? '<div class="card-label" style="margin-bottom:6px">' + t('home.trainingToday') + '</div><div class="ds-niettelt" style="margin:0">' + _nietTeltTekst(st, 'training') + '</div>' : '';
  }
  const vd = document.getElementById('h-food-niettelt');
  if (vd) {
    const toon = !dagStatusVoedingTelt(dag);
    vd.style.display = toon ? '' : 'none';
    vd.innerHTML = toon ? '<b>' + vandaagKop + '</b> ' + _nietTeltTekst(st, 'voeding') : '';
  }
}
