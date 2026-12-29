'use strict';
const SR_SUPPORT = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
const MIC_OK = SR_SUPPORT && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');
if (!MIC_OK && document.body) document.body.classList.add('no-speech');
const socket = io();
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Identyfikator gracza – osobny dla każdej karty, przetrwa odświeżenie strony
let pid = localStorage.getItem('fam_pid') || sessionStorage.getItem('fam_pid');
if (!pid) {
  pid = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now());
}
localStorage.setItem('fam_pid', pid);
sessionStorage.setItem('fam_pid', pid);

// Tryb wyświetlacza (TV): ?display=1 albo ?tv=1 — bez logowania, sam widok gry
const urlParams = new URLSearchParams(location.search);
const displayMode = urlParams.get('display') === '1' || urlParams.get('tv') === '1' || location.pathname === '/tv' || location.pathname === '/t' || location.pathname.endsWith('/tv') || location.pathname.endsWith('/t');
if (displayMode) {
  sessionStorage.setItem('fam_display', '1');
} else {
  sessionStorage.removeItem('fam_display');
}
if (displayMode) {
  if (!localStorage.getItem('fam_name')) localStorage.setItem('fam_name', '📺 TV');
  // Odblokuj lektora po pierwszym kliknięciu (wymóg przeglądarki)
  const unlockVoice = () => {
    try { window.speechSynthesis?.resume(); } catch (e) {}
    if (Voice.supported && !Voice.enabled) Voice.toggle();
    if (Voice.enabled) Voice.say('Głos prowadzącego włączony.', { interrupt: true });
    startNoSleep();
    try { navigator.wakeLock?.request('screen').catch(() => {}); } catch (e) {}
    document.removeEventListener('click', unlockVoice);
    document.removeEventListener('keydown', unlockVoice);
  };
  document.addEventListener('click', unlockVoice);
  document.addEventListener('keydown', unlockVoice);
  // Zapobiegaj wygaszaniu ekranu: ukryte wideo w pętli + Wake Lock
  const noSleepVideo = document.createElement('video');
  noSleepVideo.src = '/nosleep.mp4';
  noSleepVideo.muted = true;
  noSleepVideo.loop = true;
  noSleepVideo.playsInline = true;
  noSleepVideo.setAttribute('playsinline', '');
  noSleepVideo.style.position = 'fixed';
  noSleepVideo.autoplay = true;
  noSleepVideo.style.top = '0';
  noSleepVideo.style.left = '0';
  noSleepVideo.style.width = '100%';
  noSleepVideo.style.height = '100%';
  noSleepVideo.style.opacity = '0.02';
  noSleepVideo.style.pointerEvents = 'none';
  noSleepVideo.style.zIndex = '-1';
  document.body.appendChild(noSleepVideo);
  // Ruchomy element przeciw wygaszaczowi (zmiana pikseli)
  const keepAlive = document.createElement('div');
  keepAlive.className = 'keep-alive';
  keepAlive.style.opacity = '0.05';
  document.body.appendChild(keepAlive);
  const startNoSleep = () => { try { noSleepVideo.play().catch(() => {}); } catch (e) {} };
  startNoSleep();
  setInterval(startNoSleep, 5000);
  // Symulacja aktywności (dla TV ignorujących Wake Lock)
  setInterval(() => {
    try { document.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, bubbles: true })); } catch (e) {}
  }, 20000);
  // Utrzymaj ekran TV włączony (Wake Lock)
  (async () => {
    try {
      if ('wakeLock' in navigator) {
        let wake = await navigator.wakeLock.request('screen');
        document.addEventListener('visibilitychange', async () => {
          if (document.visibilityState === 'visible' && (!wake || wake.released)) {
            try { wake = await navigator.wakeLock.request('screen'); } catch (e) {}
          }
        });
        // Ponawiaj co 30 s (niektóre TV zrywają blokadę)
        setInterval(async () => {
          if (document.visibilityState === 'visible') {
            try { wake = await navigator.wakeLock.request('screen'); } catch (e) {}
          }
        }, 30000);
      }
    } catch (e) { console.warn('wakeLock', e); }
  })();
  document.body.classList.add('display-mode');
  // Przycisk pełnego ekranu dla TV
  const fsBtn = document.createElement('button');
  fsBtn.textContent = '⛶ Pełny ekran';
  fsBtn.className = 'btn small fs-btn';
  fsBtn.style.position = 'fixed';
  fsBtn.style.bottom = '8px';
  fsBtn.style.right = '8px';
  fsBtn.style.zIndex = '1000';
  fsBtn.onclick = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.();
    try { navigator.wakeLock?.request('screen').catch(() => {}); } catch (e) {}
  };
  document.body.appendChild(fsBtn);
  // Przycisk testu głosu na TV
  const voiceTestBtn = document.createElement('button');
  voiceTestBtn.textContent = '🗣️ Testuj głos';
  voiceTestBtn.className = 'btn small';
  voiceTestBtn.style.position = 'fixed';
  voiceTestBtn.style.bottom = '8px';
  voiceTestBtn.style.left = '8px';
  voiceTestBtn.style.zIndex = '1000';
  voiceTestBtn.onclick = () => {
    toast('Test głosu…', true);
    setTimeout(() => Voice.say('To jest test lektora. Jeśli mnie słyszysz, głos działa.', { interrupt: true }), 100);
  };
  document.body.appendChild(voiceTestBtn);
}

const COLORS = ['#ffd23f', '#5ce1e6', '#ff8fab', '#9bf6a0', '#c3a6ff'];
let S = null;             // aktualny stan z serwera
let P = null;             // poprzedni stan (do wykrywania zdarzeń)
let clockOffset = 0;
let actionKey = '';
let roundKey = '';
let seenRevealed = new Set();
let lastHistory = 0;
let qrFor = '';
let qrFloatFor = '';
let currentScreen = 'home';
const TRACK_FOR = { lobby: 'lobby', playing: 'game', final: 'final', gameover: 'lobby', wheel: 'game', awantura: 'game', kalambury: 'game', macao: 'game', partycrashers: 'game' };
let lastTickSecond = null;
let answersKey = '';
let lastSpokenKey = '';

// ---------- start ----------
const urlRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
$('name').value = localStorage.getItem('fam_name') || '';
if (urlRoom) {
  $('code').value = urlRoom;
  $('create-box').classList.add('hidden');
}
if (displayMode) {
  const nameField = $('name')?.closest('.field');
  if (nameField) nameField.classList.add('hidden');
  if (urlRoom) $('home-error').textContent = 'Łączenie z pokojem jako ekran TV…';
  else $('home-error').textContent = 'Wpisz kod pokoju, aby wyświetlić grę na telewizorze.';
}

function show(name) {
  if (name !== 'partycrashers' && name !== 'over') document.body.classList.remove('pc-theme');
  if (name !== 'over' && $('screen-over')) $('screen-over').classList.remove('pc-final');
  if (name === currentScreen) return;
  currentScreen = name;
  document.querySelectorAll('.screen').forEach(s => {
    const on = s.id === 'screen-' + name;
    s.classList.toggle('hidden', !on);
    if (on) { s.classList.remove('enter'); void s.offsetWidth; s.classList.add('enter'); }
  });
}

function readName() {
  if (displayMode) return '📺 TV';
  const n = $('name').value.trim();
  if (!n) { $('home-error').textContent = 'Podaj swoje imię.'; $('name').focus(); return null; }
  localStorage.setItem('fam_name', n);
  return n;
}

function onJoined(res) {
  if (!res || res.error) { $('home-error').textContent = res ? res.error : 'Błąd połączenia.'; return; }
  localStorage.setItem('fam_room', res.code);
  sessionStorage.setItem('fam_room', res.code);
  history.replaceState(null, '', '?room=' + res.code + (displayMode ? '&display=1' : ''));
}

$('btn-create').onclick = () => {
  const name = readName(); if (!name) return;
  socket.emit('create', { name, pid }, onJoined);
};
$('btn-join').onclick = () => {
  const name = readName(); if (!name) return;
  const code = $('code').value.trim().toUpperCase();
  if (code.length !== 4) { $('home-error').textContent = 'Kod pokoju ma 4 litery.'; return; }
  socket.emit('join', { code, name, pid, display: displayMode }, onJoined);
};
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') $('btn-join').click(); });
$('code').addEventListener('input', () => {
  const el = $('code');
  const v = el.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  if (el.value !== v) el.value = v;
  if (displayMode && v.length === 4) $('btn-join').click();
});
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') (urlRoom ? $('btn-join') : $('btn-create')).click(); });

// Dźwięk wł./wył.
function updateMute() {
  const bm = $('btn-mute'); if (bm) bm.textContent = Sound.muted ? '🔇' : '🔊';
  const bv = $('btn-voice'); if (bv) bv.classList.toggle('off', !Voice.enabled);
  const bmus = $('btn-music'); if (bmus) { bmus.classList.toggle('off', !Music.enabled); bmus.title = Music.enabled ? 'Muzyka: włączona' : 'Muzyka: wyłączona'; }
  if (bv) bv.title = Voice.enabled ? 'Głos prowadzącego: włączony' : 'Głos prowadzącego wyłączony';
}
if ($('btn-mute')) $('btn-mute').onclick = () => { Sound.toggle(); updateMute(); };
if ($('btn-voice')) $('btn-voice').onclick = () => { Voice.toggle(); updateMute(); toast(Voice.enabled ? 'Głos prowadzącego włączony' : 'Głos prowadzącego wyłączony', true); };
if ($('btn-voice') && !Voice.supported) $('btn-voice').classList.add('hidden');
if ($('btn-music')) $('btn-music').onclick = () => { Music.toggle(); updateMute(); toast(Music.enabled ? 'Muzyka włączona' : 'Muzyka wyłączona', true); };

socket.on('kicked', () => {
  localStorage.removeItem('fam_room');
  sessionStorage.removeItem('fam_room');
  S = null; P = null;
  show('home');
  $('create-box').classList.remove('hidden');
  $('home-error').textContent = 'Host usunął Cię z pokoju.';
  history.replaceState(null, '', location.pathname);
});
updateMute();
Music.playPhase('lobby');

function tryAutoJoin() {
  const code = localStorage.getItem('fam_room') || sessionStorage.getItem('fam_room');
  const name = localStorage.getItem('fam_name');
  const isDisp = displayMode;
  if (code && name) {
    socket.emit('join', { code, name, pid, display: isDisp }, res => {
      if (res && res.error) { localStorage.removeItem('fam_room'); sessionStorage.removeItem('fam_room'); S = null; show('home'); }
    });
  } else if (isDisp && urlRoom) {
    const n = localStorage.getItem('fam_name') || '📺 TV';
    socket.emit('join', { code: urlRoom, name: n, pid, display: true }, onJoined);
  }
}
socket.on('connect', tryAutoJoin);
if (socket.connected) tryAutoJoin();

// Podgląd wpisywanej odpowiedzi na żywo (TV i inni gracze)
let typingTimer = null;
socket.on('typing', ({ pid, text }) => {
  const el = $('typing-live');
  if (!el) return;
  if (pid === window.pid) { return; }
  if (S && S.phase === 'final') { el.classList.add('hidden'); return; }
  if (text) {
    el.textContent = `${pid && S ? (nameOf(pid) || 'Ktoś') : 'Ktoś'} wpisuje: "${text}"`;
    el.classList.remove('hidden');
    if (typingTimer) clearTimeout(typingTimer);
    typingTimer = setTimeout(() => el.classList.add('hidden'), 3000);
  } else {
    el.classList.add('hidden');
  }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t && (t.id === 'answer' || t.id === 'a-ans-in' || t.id === 'a-stake-in' || t.id === 'w-solve-in')) {
    socket.emit('typing', { text: t.value });
  }
});
document.addEventListener('submit', e => {
  const form = e.target;
  if (form && (form.id === 'answer-form' || form.id === 'a-ans' || form.id === 'w-solve' || form.id === 'a-stake-form')) {
    socket.emit('typing', { text: '' });
  }
});

// Wprowadzanie odpowiedzi głosem (mikrofon)
function voiceInputFor(input) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Ta przeglądarka nie obsługuje mowy.'); return; }
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
    toast('Mikrofon działa tylko przez HTTPS lub localhost.');
  }
  const rec = new SR();
  rec.lang = 'pl-PL';
  rec.interimResults = true;
  rec.continuous = false;
  rec.onresult = e => {
    const t = Array.from(e.results).map(r => r[0].transcript).join(' ');
    input.value = t;
    socket.emit('typing', { text: t });
  };
  rec.onend = () => { toast('Koniec nagrywania.', true); };
  rec.onerror = (e) => { toast('Błąd mikrofonu: ' + (e.error || 'nieznany')); };
  try { rec.start(); toast('Mów teraz…', true); }
  catch (e) { toast('Nie udało się uruchomić mikrofonu.'); }
}
document.addEventListener('click', e => {
  const b = e.target.closest('.btn-mic');
  if (!b) return;
  const input = b.closest('form')?.querySelector('input');
  if (input) voiceInputFor(input);
});

socket.on('state', st => {
  clockOffset = st.serverNow - Date.now();
  if (!S) { Voice.initDefault(st.hostId === pid || displayMode); Music.initDefault(st.hostId === pid || displayMode); updateMute(); }
  P = S;
  S = st;
  try { events(P, S); } catch (e) { console.error(e); }
  render();
  if (displayMode) try { speakDisplay(S); } catch (e) { console.error(e); }
});

// ---------- lobby ----------
for (let i = 1; i <= 10; i++) $('set-rounds').add(new Option(i, i));
for (let i = 1; i <= 8; i++) $('set-wheel-rounds').add(new Option(i, i));
for (let i = 2; i <= 12; i++) $('set-aw-rounds').add(new Option(i, i));
[10, 15, 20, 30, 45, 60].forEach(s => $('set-time').add(new Option(s + ' s', s)));
[20, 25, 30, 40, 50, 60].forEach(s => $('set-final-time').add(new Option(s + ' s', s)));

function sendSettings(extra = {}) {
  socket.emit('settings', {
    rounds: +$('set-rounds').value,
    answerSeconds: +$('set-time').value,
    stakes: $('set-stakes').value,
    final: $('set-final').checked,
    finalSeconds: +$('set-final-time').value,
    wheelRounds: +$('set-wheel-rounds').value,
    wheelFinal: $('set-wheel-final').checked,
    awRounds: +$('set-aw-rounds').value,
    awFinal: $('set-aw-final').checked,
    macaoHighlight: $('set-macao-highlight').checked,
    kalamburyDuel: $('set-kalambury-duel').checked,
    mode: S?.settings.mode,
    packs: S?.settings.packs,
    ...extra,
  });
}
const SETTING_IDS = ['set-rounds', 'set-time', 'set-stakes', 'set-final', 'set-final-time', 'set-wheel-rounds', 'set-wheel-final', 'set-aw-rounds', 'set-aw-final', 'set-macao-highlight'];
$('modes').addEventListener('click', e => {
  const b = e.target.closest('[data-mode]');
  if (!b || S?.hostId !== pid) return;
  sendSettings({ mode: b.dataset.mode });
});
SETTING_IDS.forEach(id => $(id).addEventListener('change', () => sendSettings()));
$('set-kalambury-duel')?.addEventListener('change', () => sendSettings());
$('packs').addEventListener('click', e => {
  const btn = e.target.closest('[data-pack]');
  if (!btn || S?.hostId !== pid) return;
  const id = btn.dataset.pack;
  const cur = new Set(S.settings.packs);
  if (cur.has(id)) { if (cur.size > 1) cur.delete(id); } else cur.add(id);
  sendSettings({ packs: [...cur] });
});
$('btn-start').onclick = () => socket.emit('start', null, res => res?.error && toast(res.error));
$('btn-copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('invite').value); }
  catch { $('invite').select(); document.execCommand('copy'); }
  toast('Link skopiowany!', true);
};
$('btn-leave').onclick = () => {
  socket.emit('leave');
  localStorage.removeItem('fam_room');
  sessionStorage.removeItem('fam_room');
  location.href = location.pathname;
};
document.addEventListener('click', e => {
  const b = e.target.closest('.leave-btn');
  if (!b) return;
  if (S && S.phase !== 'lobby' && !confirm('Wyjść z pokoju?')) return;
  socket.emit('leave');
  localStorage.removeItem('fam_room');
  sessionStorage.removeItem('fam_room');
  location.href = location.pathname;
});
const btnEndgame = $('btn-endgame');
if (btnEndgame) btnEndgame.onclick = () => {
  if (confirm('Zakończyć grę i wrócić do poczekalni?')) socket.emit('lobby');
};

// ---------- pomocnicze ----------
const nameOf = id => S.players.find(p => p.id === id)?.name ?? '?';
const colorOf = id => COLORS[Math.max(0, S.players.findIndex(p => p.id === id)) % COLORS.length];
const avatar = id => {
  const p = S.players.find(x => x.id === id);
  const face = p?.avatar || nameOf(id).charAt(0).toUpperCase();
  return `<span class="avatar" style="background:${colorOf(id)}">${esc(face)}</span>`;
};
const isSpectator = () => !!S && !S.players.some(p => p.id === pid) && S.spectators.some(s => s.id === pid);

// przyciski hosta przy graczu: przekaż hosta / usuń (drugie kliknięcie potwierdza)
function hostTools(p) {
  if (S.hostId !== pid || p.id === pid) return '';
  return `<span class="host-tools">
    ${p.connected ? `<button class="tool" data-act="host" data-id="${esc(p.id)}" title="Przekaż hosta">👑</button>` : ''}
    <button class="tool danger" data-act="kick" data-id="${esc(p.id)}" title="Usuń z pokoju">✕</button></span>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('.tool[data-act]');
  if (!b) return;
  if (b.dataset.act === 'host') {
    if (!b.classList.contains('confirm')) { b.classList.add('confirm'); b.textContent = 'Przekazać?'; setTimeout(() => render(), 2500); return; }
    socket.emit('host', { id: b.dataset.id }, res => res?.error && toast(res.error));
  } else {
    if (!b.classList.contains('confirm')) { b.classList.add('confirm'); b.textContent = 'Usunąć?'; setTimeout(() => render(), 2500); return; }
    socket.emit('kick', { id: b.dataset.id }, res => res?.error && toast(res.error));
  }
});
function renderSpectators(el) {
  const sp = S.spectators.filter(s => s.connected);
  el.classList.toggle('hidden', !sp.length);
  el.innerHTML = sp.length ? `👀 Widzowie: ${sp.map(s => `<span class="spec">${esc(s.name)}${
    S.hostId === pid ? ` <button class="tool danger" data-act="kick" data-id="${esc(s.id)}" title="Usuń">✕</button>` : ''}</span>`).join(', ')}` : '';
}

function toast(msg, good = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast show' + (good ? ' good' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.className = 'toast'; }, 2200);
}
function bigX() {
  const x = $('bigx');
  x.classList.remove('show'); void x.offsetWidth; x.classList.add('show');
  const board = document.querySelector('#screen-game .board-frame');
  board?.classList.remove('shake'); void board?.offsetWidth; board?.classList.add('shake');
}

$('avatar-picker').addEventListener('click', e => {
  const b = e.target.closest('[data-av]');
  if (b && !b.disabled) socket.emit('avatar', { emoji: b.dataset.av }, res => res?.error && toast(res.error));
});

// ---------- zdarzenia: dźwięki i efekty przy zmianie stanu ----------
function events(prev, cur) {
  // nowy gracz w poczekalni
  if (prev && cur.phase === 'lobby' && cur.players.length > prev.players.length) Sound.join();

  // koniec gry
  if (prev && prev.phase !== 'gameover' && cur.phase === 'gameover') {
    Sound.finale();
    FX.confetti(260);
    setTimeout(() => FX.confetti(160), 900);
    const best = [...cur.players].sort((a, b) => b.score - a.score)[0];
    if (best) setTimeout(() => Voice.gameOver(best.name), 1500);
    return;
  }
  if (cur.phase === 'final') return finalEvents(prev?.final, cur.final);
  if (cur.phase === 'wheel') return wheelEvents(prev?.phase === 'wheel' ? prev : null, cur);
  if (cur.phase === 'awantura') return awEvents(prev?.phase === 'awantura' ? prev : null, cur);
  if (cur.phase === 'macao') return macaoEvents(prev?.phase === 'macao' ? prev : null, cur);
  if (cur.phase === 'kalambury') return kalamburyEvents(prev?.phase === 'kalambury' ? prev : null, cur);
  if (cur.phase === 'partycrashers') return partyCrashersEvents(prev?.phase === 'partycrashers' ? prev : null, cur);
  const r = cur.round;
  const pr = prev?.round;
  if (cur.phase !== 'playing' || !r) return;
  const sameRound = pr && prev.roundNo === cur.roundNo && pr.category === r.category;

  // początek rundy
  if (r.stage === 'intro' && !(sameRound && pr.stage === 'intro')) {
    Sound.intro();
    Music.duck(true); setTimeout(() => Music.duck(false), 3600);
    const last = cur.roundNo >= cur.settings.rounds && cur.settings.rounds > 1;
    setTimeout(() => Voice.round(cur.roundNo, last, r.category, r.multiplier), 700);
    return;
  }
  if (!sameRound) return;

  // zgłoszenia
  if (r.buzzOrder.length > pr.buzzOrder.length) Sound.buzz();
  if (r.stage === 'buzz' && pr.stage === 'intro') { Sound.whoosh(); Voice.buzz(); }

  // nowe odpowiedzi
  if (r.history.length > pr.history.length) {
    const h = r.history[r.history.length - 1];
    const who = h.playerId === pid ? 'Ty' : nameOf(h.playerId);
    if (h.status === 'hit') {
      if (h.stage === 'faceoff' && h.index === 0) {
        Sound.topHit();
        FX.flash('NAJLEPSZA ODPOWIEDŹ!', 'gold');
        Voice.topHit(r.answers[0].text);
      } else {
        Sound.hit();
        Voice.hit(r.answers[h.index]?.text || h.text);
      }
      toast(`${who}: „${h.text}” — jest! +${h.points}`, true);
    } else {
      Sound.wrong();
      bigX();
      Voice.miss(h.status);
      const why = { miss: 'nie ma na tablicy', duplicate: 'już jest na tablicy', timeout: 'czas minął', absent: 'gracz nieobecny' }[h.status];
      toast(`${who}${h.text ? `: „${h.text}”` : ''} — ${why}`);
    }
  }

  // przejęcie kategorii po pojedynku
  if (r.stage === 'control' && pr.stage === 'faceoff') {
    setTimeout(() => { Sound.whoosh(); FX.flash(`GRA: ${nameOf(r.controllerId).toUpperCase()}`, 'blue'); Voice.control(nameOf(r.controllerId)); }, 700);
  }
  // trzy błędy -> przejęcie
  if (r.stage === 'steal' && pr.stage !== 'steal') {
    setTimeout(() => { Sound.drumroll(); FX.flash('PRZEJĘCIE!', 'red'); Voice.steal(nameOf(r.stealQueue[0])); }, 800);
  } else if (r.stage === 'steal' && r.turn && r.turn !== pr.turn && r.si > 0) {
    setTimeout(() => Voice.stealTurn(nameOf(r.turn)), 900);
  }
  // nikt nie trafił w pojedynku
  if (r.banner && !pr.banner && r.stage === 'faceoff') { Sound.whoosh(); Voice.noHit(r.pass > 1); }

  // koniec rundy
  if (r.stage === 'end' && pr.stage !== 'end') {
    const late = r.answers.filter((a, i) => a.late && !pr.answers[i].text).length;
    for (let i = 0; i < late; i++) setTimeout(() => Sound.reveal(), 1100 + i * 260);
    setTimeout(() => {
      Sound.fanfare();
      FX.confetti(r.winnerId === pid ? 220 : 110);
      if (r.stolen) FX.flash('PULA PRZEJĘTA!', 'red');
      const row = document.querySelector(`#g-scores li[data-id="${r.winnerId}"] .score`);
      FX.floatText(row, '+' + r.award);
      Voice.roundEnd(nameOf(r.winnerId), r.award, r.stolen);
      party();
    }, 900);
  }
}

function party(ms = 3200) {
  document.querySelectorAll('.board-frame').forEach(el => {
    el.classList.add('party');
    clearTimeout(el._party);
    el._party = setTimeout(() => el.classList.remove('party'), ms);
  });
}

// ---------- czytanie pytań na wyświetlaczu TV ----------
function speakDisplay(st) {
  if (!st || !Voice.enabled) return;
  let key = '', text = '';
  if (st.phase === 'awantura' && st.aw) {
    const r = st.aw.round;
    const f = st.aw.final;
    if (r && r.question && r.stage === 'question') {
      key = 'aw-q-' + st.aw.roundNo + '-' + r.question;
      text = 'Pytanie. ' + r.question;
    } else if (f && f.question && f.stage === 'question') {
      key = 'aw-f-' + f.question;
      text = 'Pytanie finałowe. ' + f.question;
    }
  } else if (st.phase === 'playing' && st.round) {
    const r = st.round;
    if (r.stage === 'buzz' || r.stage === 'intro') {
      key = 'fam-cat-' + st.roundNo + '-' + r.category;
      text = 'Kategoria. ' + r.category;
    }
  } else if (st.phase === 'wheel' && st.wheel && st.wheel.round) {
    const r = st.wheel.round;
    if (r.stage === 'spin' || r.stage === 'intro') {
      key = 'wheel-cat-' + st.wheel.roundNo + '-' + r.category;
      text = 'Hasło z kategorii. ' + r.category;
    }
  }
  if (key && key !== lastSpokenKey && text) {
    lastSpokenKey = key;
    Voice.say(text, { interrupt: true });
  }
}

// ---------- render ----------
function render() {
  Music.playPhase(!S ? 'lobby' : (S.phase === 'wheel' && S.wheel?.final) || (S.phase === 'awantura' && S.aw?.final) ? 'final' : TRACK_FOR[S.phase]);
  if (!S) { $('qr-float')?.classList.add('hidden'); if ($('btn-endgame')) $('btn-endgame').classList.add('hidden'); return show('home'); }
  if ($('btn-endgame')) $('btn-endgame').classList.toggle('hidden', !(S.hostId === pid && S.phase !== 'lobby' && S.phase !== 'gameover'));
  const sb = $('spectator-badge'); if (sb) sb.classList.toggle('hidden', displayMode || !(isSpectator() && S.phase !== 'lobby'));
  const qf = $('qr-float');
  if (displayMode) {
    const qfi = $('qr-float-img'); if (qfi && qrFloatFor !== S.code) { qfi.src = '/qr/' + S.code; qrFloatFor = S.code; }
    if (qf) qf.classList.remove('hidden');
  } else {
    if (qf) qf.classList.add('hidden');
  }
  if (displayMode && sb) sb.classList.add('hidden');
  if (S.phase === 'lobby') return renderLobby();
  if (S.phase === 'playing') return renderGame();
  if (S.phase === 'final') return renderFinal();
  if (S.phase === 'wheel') return renderWheel();
  if (S.phase === 'awantura') return renderAw();
  if (S.phase === 'macao') return renderMacao();
  if (S.phase === 'kalambury') return renderKalambury();
  if (S.phase === 'partycrashers') return renderPartyCrashers();
  return renderOver();
}

function renderLobby() {
  show('lobby');
  $('intro').classList.remove('show');
  actionKey = ''; roundKey = '';
  const isHost = S.hostId === pid;
  $('lobby-code').textContent = S.code;
  $('lobby-code2').textContent = S.code;
  $('invite').value = `${location.origin}/?room=${S.code}`;
  if (qrFor !== S.code) { $('qr').src = '/qr/' + S.code; qrFor = S.code; }
  $('pcount').textContent = `${S.players.length}/${S.limits.max}`;
  const before = new Set([...$('lobby-players').querySelectorAll('li')].map(li => li.dataset.id));
  $('lobby-players').innerHTML = S.players.map(p => `
    <li data-id="${esc(p.id)}" class="${p.connected ? '' : 'off'} ${before.size && !before.has(p.id) ? 'pop' : ''}">
      ${avatar(p.id)}<span class="grow">${esc(p.name)}</span>
      ${p.id === S.hostId ? '<span class="tag gold">HOST</span>' : ''}
      ${p.id === pid ? '<span class="tag">TY</span>' : ''}
      ${hostTools(p)}
    </li>`).join('');
  renderSpectators($('lobby-spectators'));
  const me = S.players.find(p => p.id === pid);
  $('avatar-box').classList.toggle('hidden', !me);
  if (me) {
    const taken = new Set(S.players.filter(p => p.id !== pid).map(p => p.avatar));
    $('avatar-picker').innerHTML = S.avatars.map(a =>
      `<button class="av ${a === me.avatar ? 'on' : ''}" data-av="${a}" ${taken.has(a) ? 'disabled' : ''}>${a}</button>`).join('');
  }

  $('set-rounds').value = S.settings.rounds;
  $('set-time').value = S.settings.answerSeconds;
  $('set-stakes').value = S.settings.stakes;
  const mode = S.settings.mode;
  document.querySelectorAll('#modes .mode').forEach(b => {
    b.classList.toggle('on', b.dataset.mode === mode);
    b.disabled = !isHost;
  });
  $('familiada-settings').classList.toggle('hidden', mode !== 'familiada');
  $('wheel-settings').classList.toggle('hidden', mode !== 'wheel');
  $('aw-settings').classList.toggle('hidden', mode !== 'awantura');
  $('macao-settings').classList.toggle('hidden', mode !== 'macao');
  $('kalambury-settings').classList.toggle('hidden', mode !== 'kalambury');
  $('set-aw-rounds').value = S.settings.awRounds;
  $('set-aw-final').checked = S.settings.awFinal;
  $('set-wheel-rounds').value = S.settings.wheelRounds;
  $('set-wheel-final').checked = S.settings.wheelFinal;
  $('set-macao-highlight').checked = S.settings.macaoHighlight !== false;
  if ($('set-kalambury-duel')) $('set-kalambury-duel').checked = !!S.settings.kalamburyDuel;
  $('mult-preview').innerHTML = S.multipliers.map((m, i) =>
    `<span class="${m > 1 ? 'hot' : ''}" title="Runda ${i + 1}">×${m}</span>`).join('');
  $('set-final').checked = S.settings.final;
  $('set-final-time').value = S.settings.finalSeconds;
  $('row-final-time').classList.toggle('hidden', !S.settings.final);
  SETTING_IDS.forEach(id => { $(id).disabled = !isHost; });
  $('packs').innerHTML = S.packs.map(p => `
    <button class="pack ${S.settings.packs.includes(p.id) ? 'on' : ''}" data-pack="${esc(p.id)}" ${isHost ? '' : 'disabled'}>
      <span class="pack-emoji">${esc(p.emoji)}</span><span>${esc(p.name)}</span><small>${p.count}</small>
    </button>`).join('');

  const enough = S.players.filter(p => p.connected).length >= S.limits.min;
  $('btn-start').classList.toggle('hidden', !isHost);
  $('btn-start').disabled = !enough;
  $('lobby-wait').textContent = !enough
    ? `Czekamy na graczy (min. ${S.limits.min})…`
    : isHost ? '' : 'Czekamy, aż host rozpocznie grę…';
}

function showIntro(key, title, sub, badge) {
  const el = $('intro');
  if (el.classList.contains('show') && el.dataset.key === key) return;
  el.dataset.key = key;
  $('intro-round').textContent = title;
  $('intro-mult').textContent = badge || '';
  $('intro-mult').classList.toggle('hidden', !badge);
  // napis pojawia się litera po literze
  $('intro-cat').innerHTML = [...sub.toUpperCase()].map((ch, i) =>
    `<span style="animation-delay:${900 + i * 45}ms">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('');
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}

function renderIntro(r) {
  if (r.stage !== 'intro') { $('intro').classList.remove('show'); return; }
  const title = S.roundNo >= S.settings.rounds && S.settings.rounds > 1 ? 'OSTATNIA RUNDA' : `RUNDA ${S.roundNo}`;
  showIntro(roundKey, title, r.category, r.multiplier === 3 ? 'POTRÓJNE PUNKTY!' : r.multiplier === 2 ? 'PODWÓJNE PUNKTY!' : '');
}

function renderGame() {
  show('game');
  const r = S.round;
  const isHost = S.hostId === pid;

  const rk = S.roundNo + '|' + r.category;
  if (rk !== roundKey) {
    roundKey = rk; seenRevealed = new Set(); lastHistory = 0; actionKey = '';
    if (r.stage !== 'intro') dealTiles();
  }
  if (r.stage === 'buzz' && P?.round?.stage === 'intro') dealTiles();
  renderIntro(r);

  $('g-round').textContent = `${S.roundNo}/${S.settings.rounds}`;
  $('g-code').textContent = S.code;
  $('g-mult').classList.toggle('hidden', r.multiplier < 2);
  $('g-mult').textContent = '×' + r.multiplier;
  const catText = r.stage === 'intro' ? '' : r.category.toUpperCase();
  if ($('g-category').textContent !== catText) {
    $('g-category').textContent = catText;
    $('g-category').classList.remove('typing'); void $('g-category').offsetWidth; $('g-category').classList.add('typing');
  }

  // tablica – kafelki obracają się w 3D przy odkryciu
  const ak = roundKey + JSON.stringify(r.answers);
  if (ak !== answersKey) {
    answersKey = ak;
    const toOpen = [];      // [indeks, opóźnienie]
    let lateOrder = 0;
    $('g-answers').innerHTML = r.answers.map((a, i) => {
      const front = `<div class="face front"><span class="num">${a.n}</span><span class="bar"></span><span></span></div>`;
      if (!a.text) return tile(i, '', front, '');
      const isNew = !seenRevealed.has(i);
      seenRevealed.add(i);
      const by = a.by ? `<span class="by">${esc(nameOf(a.by))}</span>` : '';
      const back = `<div class="face back"><span class="num">${a.n}</span><span class="txt">${esc(a.text)}${by}</span><span class="pts">${a.points}</span></div>`;
      const cls = [a.late ? 'late' : '', i === 0 && !a.late ? 'top' : '', isNew && !a.late ? 'just' : ''].join(' ');
      if (isNew) { toOpen.push([i, a.late ? 1100 + lateOrder++ * 280 : 30]); return tile(i, cls, front, back); }
      return tile(i, cls + ' open', front, back);
    }).join('');
    const tiles = $('g-answers').children;
    toOpen.forEach(([i, delay]) => setTimeout(() => tiles[i]?.classList.add('open'), delay));
  }

  const strikes = ['control', 'steal', 'end'].includes(r.stage) ? r.strikes : 0;
  const prevStrikes = P?.round && P.round.category === r.category ? P.round.strikes : 0;
  $('g-strikes').innerHTML = Array.from({ length: S.limits.strikes }, (_, i) =>
    `<span class="${i < strikes ? 'on' : ''} ${i < strikes && i >= prevStrikes ? 'pop' : ''}">✕</span>`).join('');
  FX.count($('g-pot'), r.stage === 'end' ? r.award : r.pot);

  if (r.history.length > lastHistory) lastHistory = r.history.length;

  setBanner(bannerHtml(r));
  renderAction(r, isHost);
  renderScores(r);
  renderFeed(r);
}

function tile(i, cls, front, back, tag = 'li') {
  return `<${tag} class="tile ${cls}" style="--i:${i}"><div class="tile-in">${front}${back}</div></${tag}>`;
}

// tablica „rozkłada się” rząd po rzędzie na początku rundy
function dealTiles() {
  const el = $('g-answers');
  el.classList.add('deal');
  clearTimeout(dealTiles.t);
  dealTiles.t = setTimeout(() => el.classList.remove('deal'), 1400);
}

function setBanner(html) {
  const b = $('g-banner');
  if (b.dataset.html === html) return;
  b.dataset.html = html;
  b.innerHTML = html;
  b.classList.remove('in'); void b.offsetWidth; b.classList.add('in');
}

function bannerHtml(r) {
  if (r.banner) return esc(r.banner);
  switch (r.stage) {
    case 'intro': return 'Losujemy kategorię…';
    case 'buzz':
      return (r.pass > 1 ? 'Nikt nie trafił — druga próba! ' : '') +
        'Kto zgłasza się pierwszy?<small>Każdy i tak odpowie — kolejność zgłoszeń decyduje, kto zaczyna. Trafienie nr 1 od razu wygrywa pojedynek!</small>';
    case 'faceoff':
      return `Pojedynek — odpowiedź ${Math.min(r.qi + 1, r.queue.length)} z ${r.queue.length}` +
        '<small>Najwyżej punktowana odpowiedź przejmuje kategorię.</small>';
    case 'control':
      return `Kategorię gra <b>${esc(nameOf(r.controllerId))}</b>` +
        `<small>Pozostałe szanse: ${S.limits.strikes - r.strikes}</small>`;
    case 'steal':
      return 'Przejęcie! Każdy ma tylko jedną szansę' +
        `<small>Jedna dobra odpowiedź zabiera całą pulę (${r.pot} pkt).</small>`;
    default: return '';
  }
}

function renderAction(r, isHost) {
  const key = [r.stage, r.turn, r.history.length, r.buzzOrder.length, r.banner, isHost].join('|');
  if (key === actionKey) return;
  actionKey = key;
  const box = $('g-action');
  box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');

  if (r.stage === 'intro') { box.innerHTML = ''; return; }

  if (r.stage === 'buzz') {
    const pos = r.buzzOrder.indexOf(pid);
    if (isSpectator()) {
      box.innerHTML = '<div class="waiting">Gracze się zgłaszają…</div>' +
        `<div class="chips">${r.buzzOrder.map((id, i) => `<span class="chip">${i + 1}. ${esc(nameOf(id))}</span>`).join('')}</div>`;
      return;
    }
    const order = r.buzzOrder.map((id, i) => `<span class="chip">${i + 1}. ${esc(nameOf(id))}</span>`).join('');
    box.innerHTML = (pos >= 0
      ? `<div class="waiting">Zgłoszono! Jesteś <b>${pos + 1}.</b> w kolejce</div>`
      : '<button class="buzz" id="btn-buzz">ZGŁASZAM SIĘ!</button>') +
      `<div class="chips">${order}</div>`;
    $('btn-buzz')?.addEventListener('click', () => socket.emit('buzz'));
    return;
  }

  if (r.stage === 'end') {
    const last = S.roundNo >= S.settings.rounds;
    box.innerHTML = `
      <div class="summary">Pula <b>${r.award} pkt</b>${r.multiplier > 1 ? ` (×${r.multiplier})` : ''} trafia do
        <b>${esc(r.winnerId === pid ? 'Ciebie' : nameOf(r.winnerId))}</b>
        ${r.stolen ? '<span class="stolen">PRZEJĘCIE!</span>' : ''}</div>
      ${isHost
        ? `<button class="btn primary" id="btn-next">${last ? 'Pokaż wyniki' : 'Następna runda'}</button>`
        : '<div class="waiting">Czekamy na hosta…</div>'}`;
    $('btn-next')?.addEventListener('click', () => socket.emit('next'));
    return;
  }

  if (r.turn && r.turn === pid) {
    const label = r.stage === 'steal' ? 'Twoja jedyna szansa na przejęcie!'
      : r.stage === 'control' ? 'Grasz kategorię — podaj kolejną odpowiedź'
      : 'Twoja kolej — podaj odpowiedź';
    box.innerHTML = `
      <div class="your-turn">${label}</div>
      <form id="answer-form" autocomplete="off" class="glow">
        <input id="answer" maxlength="40" placeholder="Wpisz odpowiedź…" autofocus>
        <button type="button" class="btn btn-mic" title="Mów">🎤</button>
        <button class="btn primary">Odpowiedz</button>
      </form>`;
    const input = $('answer');
    input.focus();
    $('answer-form').addEventListener('submit', e => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      socket.emit('answer', { text }, res => res?.error && toast(res.error));
      input.disabled = true;
    });
    return;
  }

  box.innerHTML = r.turn
    ? `<div class="waiting">${avatar(r.turn)} Odpowiada: <b>${esc(nameOf(r.turn))}</b><span class="dots-anim"><i>.</i><i>.</i><i>.</i></span></div>`
    : '<div class="waiting"><span class="dots-anim"><i>.</i><i>.</i><i>.</i></span></div>';
}

function renderScores(r) {
  const list = $('g-scores');
  // pozycje przed zmianą (animacja przesuwania – FLIP)
  const before = {};
  list.querySelectorAll('li').forEach(li => { before[li.dataset.id] = li.getBoundingClientRect().top; });

  const sorted = [...S.players].sort((a, b) => b.score - a.score);
  const leaderId = sorted[0]?.score > 0 && sorted[0].score > (sorted[1]?.score ?? -1) ? sorted[0].id : null;
  list.innerHTML = sorted.map(p => {
    const tags = [];
    if (p.id === r.controllerId && !['intro', 'buzz', 'faceoff'].includes(r.stage)) tags.push('<span class="tag gold">GRA</span>');
    if (p.id === pid) tags.push('<span class="tag">TY</span>');
    if (!p.connected) tags.push('<span class="tag">offline</span>');
    if (p.id === S.hostId) tags.push('<span class="tag gold">HOST</span>');
    return `<li data-id="${esc(p.id)}" class="${p.id === r.turn ? 'turn' : ''} ${p.connected ? '' : 'off'} ${p.id === leaderId ? 'leader' : ''}">
      ${avatar(p.id)}<span class="grow"><span class="nm">${esc(p.name)}</span>${tags.join('')}</span>
      ${hostTools(p)}<span class="score">${p.score}</span></li>`;
  }).join('');
  renderSpectators($('g-spectators'));

  list.querySelectorAll('li').forEach(li => {
    const prevTop = before[li.dataset.id];
    const prevScore = P?.players.find(p => p.id === li.dataset.id)?.score;
    const score = S.players.find(p => p.id === li.dataset.id).score;
    const sc = li.querySelector('.score');
    if (prevScore !== undefined && prevScore !== score) {
      sc.textContent = prevScore;
      setTimeout(() => FX.count(sc, score, 1200), 900);
    }
    if (prevTop !== undefined) {
      const dy = prevTop - li.getBoundingClientRect().top;
      if (dy) {
        li.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }],
          { duration: 600, delay: 1800, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
      }
    }
  });
}

function renderFeed(r) {
  const label = { hit: '✓', miss: '✕', duplicate: '✕ powtórka', timeout: '✕ czas', absent: '✕ brak' };
  const prevLen = P?.round && P.round.category === r.category ? P.round.history.length : r.history.length;
  $('g-feed').innerHTML = [...r.history].map((h, i) => ({ h, i })).reverse().map(({ h, i }) => `
    <li class="${i >= prevLen ? 'pop' : ''}">${esc(nameOf(h.playerId))}: <i>${esc(h.text || '—')}</i>
      <span class="st ${h.status === 'hit' ? 'hit' : 'bad'}">${label[h.status]}${h.status === 'hit' ? ' +' + h.points : ''}</span></li>`
  ).join('') || '<li class="muted">Jeszcze nikt nie odpowiadał</li>';
}

function renderOver() {
  show('over');
  $('intro').classList.remove('show');
  const fr = $('final-result');
  const wf = S.wheel?.final;
  const af = S.aw?.final;
  if (af && af.stage === 'done') {
    fr.classList.remove('hidden');
    fr.innerHTML = `Finał va banque: <b>${esc(nameOf(af.playerId))}</b> ${af.answer?.correct
      ? `wygrywa <b>${af.stake.toLocaleString('pl-PL')} zł</b> <span class="won">BRAWO!</span>` : `traci ${af.stake.toLocaleString('pl-PL')} zł`}`;
  } else if (wf && wf.stage === 'done') {
    fr.classList.remove('hidden');
    fr.innerHTML = `Finał: <b>${esc(nameOf(wf.finalistId))}</b> — ${wf.won ? `wygrywa <b>${wf.prize.toLocaleString('pl-PL')} zł</b> <span class="won">BRAWO!</span>` : 'nie odgadł hasła'}`;
  } else if (S.final && S.final.stage === 'done') {
    fr.classList.remove('hidden');
    fr.innerHTML = `Finał: <b>${esc(S.final.finalists.map(nameOf).join(' i '))}</b> — ${S.final.total} pkt
      ${S.final.won ? '<span class="won">WYGRANA!</span>' : ''}`;
  } else fr.classList.add('hidden');
  const sorted = [...S.players].sort((a, b) => b.score - a.score);
  // Party Crashers: koronacja zwycięzcy po 4 rundach
  const cor = $('pc-coronation');
  const pcs = S.partycrashers;
  if (cor) cor.classList.toggle('hidden', !pcs);
  $('screen-over').classList.toggle('pc-final', !!pcs);
  document.body.classList.toggle('pc-theme', !!pcs);
  $('podium').classList.toggle('hidden', !!pcs);
  if (pcs) {
    const w = sorted[0];
    const others = sorted.slice(1);
    const HATS = ['🎩', '🧢', '👒', '🎓', '🪖'];
    const pieces = Array.from({ length: 60 }, (_, i) => {
      const left = (i * 37) % 100, delay = ((i * 13) % 28) / 10, dur = 2.6 + ((i * 7) % 15) / 10;
      const col = ['#ffd23f', '#fff', '#ff7ae0', '#7ce8ff', '#b6ff6e', '#ff9d5c'][i % 6];
      const wd = 7 + (i % 3) * 3, hg = 10 + (i % 4) * 4;
      return `<i style="left:${left}%;width:${wd}px;height:${hg}px;animation-delay:${delay}s;animation-duration:${dur}s;background:${col}"></i>`;
    }).join('');
    const crew = (list, start) => list.map((p, i) => `<div class="pc-cor-other" style="animation-delay:${0.9 + (start + i) * 0.14}s">
        <span class="pc-cor-hat" aria-hidden="true">${HATS[(start + i) % HATS.length]}</span>
        ${avatar(p.id)}
        <span class="pc-cor-oname">${esc(p.name)}</span>
      </div>`).join('');
    const left = others.filter((_, i) => i % 2 === 0);
    const right = others.filter((_, i) => i % 2 === 1);
    cor.innerHTML = `<div class="pc-cor-rays" aria-hidden="true"></div>
      <div class="pc-cor-static" aria-hidden="true"></div>
      <div class="pc-confetti" aria-hidden="true">${pieces}</div>
      <div class="pc-cor-stage">
        <div class="pc-cor-crew pc-cor-left">${crew(left, 0)}</div>
        <div class="pc-cor-throne">
          <span class="pc-cor-crown" aria-hidden="true">👑</span>
          <div class="pc-cor-ava">${avatar(w.id)}</div>
          <div class="pc-cor-seat" aria-hidden="true"></div>
        </div>
        <div class="pc-cor-crew pc-cor-right">${crew(right, 1)}</div>
      </div>
      <div class="pc-cor-name">${esc(w.name)}</div>
      <div class="pc-cor-pts">${w.score} pkt</div>
      <div class="pc-cor-sub">Wygrywa Party Crashers po 4 rundach!</div>`;
  } else if (cor) cor.innerHTML = '';
  // podium: 2. – 1. – 3.; najpierw rośnie trzecie miejsce, na końcu zwycięzca
  const order = [[1, 'p2', 600], [0, 'p1', 1300], [2, 'p3', 0]];
  $('podium').innerHTML = pcs ? '' : order.filter(([i]) => sorted[i]).map(([i, cls, delay]) => {
    const p = sorted[i];
    return `<div class="step ${cls}">
      <div class="who" style="animation-delay:${delay + 700}ms">${avatar(p.id)}<span class="name">${esc(p.name)}</span><span class="pts2">${p.score} pkt</span></div>
      <div class="block" style="animation-delay:${delay}ms">${i + 1}</div></div>`;
  }).join('');
  const rest = pcs ? [] : sorted.slice(3);
  $('final').innerHTML = rest.map((p, i) => `
    <li style="animation-delay:${2200 + i * 150}ms">
      <span class="medal">${i + 4}.</span>${avatar(p.id)}<span class="grow">${esc(p.name)}</span><b>${p.score} pkt</b></li>`).join('');
  $('final').classList.toggle('hidden', !rest.length);
  $('over-actions').innerHTML = S.hostId === pid
    ? '<button class="btn primary wide" id="btn-again">Zagraj ponownie</button>'
    : '<p class="hint center">Host może rozpocząć nową grę.</p>';
  $('btn-again')?.addEventListener('click', () => socket.emit('lobby'));
}

// ---------- FINAŁ (dwie osoby) ----------
let myFinal = [];
let finalKey = '';
let finalSending = false;

function finalEvents(pf, f) {
  if (!f) return;
  const [n1, n2] = f.finalists.map(nameOf);
  if (!pf) {
    Sound.intro(); myFinal = []; finalSending = false;
    Music.duck(true); setTimeout(() => Music.duck(false), 3600);
    setTimeout(() => Voice.finalIntro(f.finalists[1] ? `${n1} i ${n2}` : n1, S.limits.finalTarget), 700);
    return;
  }
  if (f.stage === 'answer1' && pf.stage === 'intro') { Sound.whoosh(); Voice.finalStart(n1); }
  if (f.stage === 'handover' && pf.stage !== 'handover') {
    myFinal = f.finalists[1] === pid ? [] : myFinal;
    Sound.whoosh();
    FX.flash(`TERAZ: ${n2.toUpperCase()}`, 'blue');
    Voice.finalHandover(n2);
  }
  if (f.stage === 'answer2' && pf.stage === 'handover') Voice.finalStart(n2);
  if (f.dups > pf.dups) {
    Sound.dup();
    FX.flash('POWTÓRKA!', 'red');
    bigX();
    Voice.duplicate();
  }
  if (f.stage === 'reveal' && pf.stage !== 'reveal') Sound.drumroll();
  if (f.revealed > pf.revealed) {
    const row = f.rows[f.revealed - 1];
    const pts = row.a.map(c => c?.points || 0);
    if (pts[0] + pts[1] > 0) Sound.hit(); else Sound.wrong();
    Voice.finalReveal2(row.a.map(c => c?.text || ''), pts, f.finalists[1] ? [n1, n2] : [n1]);
  }
  if (f.stage === 'done' && pf.stage !== 'done') {
    setTimeout(() => {
      Voice.finalEnd(f.won, f.total, S.limits.finalTarget - f.total);
      if (f.won) {
        Sound.finale();
        FX.flash('WYGRANA!', 'gold');
        party(5000);
        FX.confetti(260);
        setTimeout(() => FX.confetti(180), 900);
      } else {
        Sound.whoosh();
        FX.flash(`ZABRAKŁO ${S.limits.finalTarget - f.total} PKT`, 'red');
      }
    }, 1200);
  }
}

function renderFinal() {
  show('final');
  const f = S.final;
  const [p1, p2] = f.finalists;
  const myCol = f.finalists.indexOf(pid);        // 0, 1 albo -1 (widz)
  const names = f.finalists.map(nameOf);
  const both = names.length > 1 ? `${names[0]} i ${names[1]}` : names[0];

  if (f.stage === 'intro') showIntro('final', 'FINAŁ', `Grają ${both}`, `CEL: ${S.limits.finalTarget} PKT`);
  else $('intro').classList.remove('show');

  $('f-name').textContent = both;
  $('f-target').textContent = S.limits.finalTarget;
  FX.count($('f-total'), f.total);
  $('f-head').innerHTML = f.finalists.map((id, k) =>
    `<div class="fh ${(['answer1', 'answer2'][k] === f.stage) ? 'active' : ''}">${avatar(id)}<span>${esc(nameOf(id))}</span>${id === pid ? '<span class="tag">TY</span>' : ''}</div>`).join('');

  // tablica finału: pytanie + dwie kolumny (lider | drugi finalista)
  const rk = [f.stage, f.answered.join(), f.revealed, myFinal.join('|'), f.dups].join('#');
  if (rk !== finalKey) {
    const prevRevealed = Number($('f-rows').dataset.revealed || 0);
    $('f-rows').dataset.revealed = f.revealed;
    finalKey = rk;
    const toOpen = [];
    const activeCol = f.stage === 'answer1' ? 0 : f.stage === 'answer2' ? 1 : -1;
    $('f-rows').innerHTML = f.questions.map((q, i) => {
      const row = f.rows[i];
      const cells = f.finalists.map((id, k) => {
        const c = row.a[k];
        const current = activeCol === k && i === f.answered[k];
        const mine = myCol === k && myFinal[i] !== undefined ? `<span class="mine">${esc(myFinal[i] || '— pas —')}</span>` : '';
        const hidden = c?.answered && !mine ? '<span class="mine">• • •</span>' : '';
        const front = `<div class="face front"><span class="txt">${mine || hidden}</span><span class="pts">${c ? '?' : ''}</span></div>`;
        if (!c || c.answered) return tile(i, 'cell' + (current ? ' current' : ''), front, '', 'div');
        const back = `<div class="face back"><span class="txt">${esc(c.text || '— pas —')}</span><span class="pts">${c.points}</span></div>`;
        const cls = 'cell ' + (c.points ? '' : 'zero') + (c.index === 0 ? ' top' : '');
        if (i >= prevRevealed) { toOpen.push([i, k]); return tile(i, cls + ' just', front, back, 'div'); }
        return tile(i, cls + ' open', front, back, 'div');
      }).join('');
      const best = row.best && !row.a.some(c => c && c.index === 0)
        ? `<span class="best">najlepsza: ${esc(row.best.text)} (${row.best.points})</span>` : '';
      return `<li class="frow"><div class="fq"><span class="num">${i + 1}</span><span class="q">${esc(q)}</span>${best}</div>
        <div class="fcells n${f.finalists.length}">${cells}</div></li>`;
    }).join('');
    const rows = $('f-rows').children;
    toOpen.forEach(([i, k], n) => setTimeout(() => rows[i]?.querySelectorAll('.tile')[k]?.classList.add('open'), 30 + k * 450));
    const pct = Math.min(100, f.total / S.limits.finalTarget * 100);
    $('f-progress').style.width = pct + '%';
    $('f-progress').parentElement.classList.toggle('full', f.total >= S.limits.finalTarget);
  }

  // akcja
  const box = $('f-action');
  const ak = 'f|' + [f.stage, f.answered.join(), f.dups, S.hostId === pid, finalSending].join('|');
  if (ak === actionKey) return;
  actionKey = ak;
  box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');

  if (f.stage === 'intro') { box.innerHTML = ''; return; }
  if (f.stage === 'answer1' || f.stage === 'answer2') {
    const k = f.stage === 'answer1' ? 0 : 1;
    const who = f.finalists[k];
    if (who === pid) {
      const i = f.answered[k];
      const warn = k === 1 ? '<div class="hint">Nie widzisz odpowiedzi lidera — ale nie możesz ich powtórzyć!</div>' : '';
      box.innerHTML = `
        <div class="your-turn">Pytanie ${i + 1}/${f.questions.length}: ${esc(f.questions[i])}</div>
        <form id="final-form" autocomplete="off" class="glow">
          <input id="final-answer" maxlength="40" placeholder="Szybko! Wpisz odpowiedź…">
          <button type="button" class="btn btn-mic" title="Mów">🎤</button>
          <button class="btn primary">Dalej</button>
          <button type="button" class="btn" id="btn-pass">Pas</button>
        </form>${warn}`;
      const input = $('final-answer');
      input.focus();
      const send = text => {
        if (finalSending) return;
        finalSending = true;
        socket.emit('final-answer', { text }, res => {
          finalSending = false;
          if (res?.error === 'duplicate') { toast(res.message); actionKey = ''; render(); return; }
          if (res?.error) { toast(res.error); return; }
          myFinal[i] = text;
          Sound.buzz();
          actionKey = ''; render();
        });
      };
      $('final-form').addEventListener('submit', e => { e.preventDefault(); send(input.value.trim()); });
      $('btn-pass').addEventListener('click', () => send(''));
    } else {
      const dots = f.questions.map((_, i) => `<i class="${i < f.answered[k] ? 'on' : ''}"></i>`).join('');
      const note = k === 0 && f.finalists[1] === pid
        ? '<div class="hint">Za chwilę Twoja kolej. Nie zobaczysz odpowiedzi lidera, ale nie możesz ich powtórzyć!</div>' : '';
      box.innerHTML = `<div class="waiting">${avatar(who)} <b>${esc(nameOf(who))}</b> odpowiada
        <span class="dots-anim"><i>.</i><i>.</i><i>.</i></span></div><div class="progress-dots">${dots}</div>${note}`;
    }
    return;
  }
  if (f.stage === 'handover') {
    box.innerHTML = `<div class="waiting">Teraz odpowiada <b>${esc(nameOf(p2))}</b>…</div>`;
    return;
  }
  if (f.stage === 'reveal') { box.innerHTML = '<div class="waiting">Odsłaniamy odpowiedzi…</div>'; return; }
  box.innerHTML = `
    <div class="summary">${esc(both)} — razem <b>${f.total} pkt</b>
      ${f.won ? '<span class="won">WYGRANA!</span>' : `· zabrakło ${S.limits.finalTarget - f.total} pkt`}</div>
    ${S.hostId === pid
      ? '<button class="btn primary" id="btn-final-end">Wyniki końcowe</button>'
      : '<div class="waiting">Czekamy na hosta…</div>'}`;
  $('btn-final-end')?.addEventListener('click', () => socket.emit('final-end'));
}

// ---------- pasek czasu + tykanie ----------
(function tick() {
  let bar = $('g-timer');
  let r = S?.phase === 'playing' ? S.round : null;
  if (S?.phase === 'awantura' && S.aw) {
    const c = S.aw.final || S.aw.round;
    bar = $('a-timer');
    r = c ? { deadline: c.deadline, stage: 'final', turn: c.winnerId || c.playerId, total: c.window || 1 } : null;
  } else if (S?.phase === 'kalambury' && S.kalambury) {
    const c = S.kalambury.round;
    bar = $('k-timer');
    r = c ? { deadline: c.deadline, stage: 'drawing', turn: c.drawerId, total: c.window || 60000 } : null;
  } else if (S?.phase === 'partycrashers' && S.partycrashers) {
    const c = S.partycrashers.round;
    bar = $('pc-timer');
    r = c ? { deadline: c.deadline, stage: 'final', turn: '', total: c.window || 30000 } : null;
  } else if (S?.phase === 'wheel' && S.wheel) {
    const c = S.wheel.final || S.wheel.round;
    bar = $('w-timer');
    r = c ? { deadline: c.deadline, stage: 'final', turn: c.turn || c.finalistId, total: c.window || 1 } : null;
  } else if (S?.phase === 'final' && S.final) {
    bar = $('f-timer');
    const fk = S.final.stage === 'answer2' ? 1 : 0;
    r = { deadline: S.final.deadline, stage: 'final', turn: S.final.finalists[fk], total: S.final.seconds[fk] * 1000 };
  }
  if (r && r.deadline) {
    const total = r.stage === 'buzz' ? S.limits.buzzMs
      : r.stage === 'final' ? r.total : S.settings.answerSeconds * 1000;
    const left = Math.max(0, r.deadline - (Date.now() + clockOffset));
    const pct = Math.min(100, (left / total) * 100);
    bar.style.width = pct + '%';
    bar.style.backgroundPosition = (100 - pct) + '% 0';
    const sec = Math.ceil(left / 1000);
    bar.parentElement.classList.toggle('urgent', r.stage !== 'buzz' && sec <= 5);
    bar.parentElement.querySelector('.secs').textContent = sec + 's';
    bar.parentElement.classList.remove('idle');
    if (r.stage !== 'buzz' && sec <= 5 && sec > 0 && sec !== lastTickSecond) {
      lastTickSecond = sec;
      if (r.turn === pid) Sound.tick(sec <= 3);
    }
  } else {
    bar.style.width = '0%';
    bar.parentElement.classList.remove('urgent');
    bar.parentElement.querySelector('.secs').textContent = '';
    bar.parentElement.classList.add('idle');
    lastTickSecond = null;
  }
  requestAnimationFrame(tick);
})();

// Spacja / Enter = zgłoszenie
document.addEventListener('keydown', e => {
  if (S?.phase === 'playing' && S.round?.stage === 'buzz' && (e.code === 'Space' || e.key === 'Enter')
      && document.activeElement?.tagName !== 'INPUT') {
    e.preventDefault();
    socket.emit('buzz');
  }
});
