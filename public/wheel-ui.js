'use strict';
/* =====================================================================
   KOŁO FORTUNY – ekran gry (korzysta z pomocników z app.js)
   ===================================================================== */
const ALPHABET = 'AĄBCĆDEĘFGHIJKLŁMNŃOÓPQRSŚTUVWXYZŹŻ'.split('');
const WCOLORS = ['#e8443a', '#f6a623', '#36b15a', '#2f8fe0', '#9b59d0', '#f05a9c', '#17b3ad', '#f2cf2b'];
let wheelBuilt = false;
let wheelSpinAt = 0;
let wheelShownRotation = null;
let wheelBoardKey = '';
let wheelPrevBoard = null;
let wheelLastEvent = 0;
let wheelActionKey = '';
let wheelRoundKey = '';
let wheelSending = false;

const zl = n => `${Number(n).toLocaleString('pl-PL')} zł`;
const W = () => S.wheel;
const wheelCur = () => W().final || W().round;

// ---------- koło (SVG) ----------
function buildWheel(segments) {
  const n = segments.length;
  const deg = 360 / n;
  const R = 100;
  const pt = (a, r) => {
    const rad = (a - 90) * Math.PI / 180;
    return [(r * Math.cos(rad)).toFixed(2), (r * Math.sin(rad)).toFixed(2)];
  };
  let color = 0;
  const parts = segments.map((v, i) => {
    const a0 = i * deg - deg / 2, a1 = i * deg + deg / 2;
    const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R);
    let fill, txt = '#fff', label = String(v);
    if (v === 'BANKRUT') { fill = '#111'; }
    else if (v === 'STOP') { fill = '#f4f4f4'; txt = '#d0142f'; }
    else { fill = WCOLORS[color++ % WCOLORS.length]; label = String(v); }
    const fs = label.length > 5 ? 8.2 : 11;
    return `<path d="M0 0 L${x0} ${y0} A${R} ${R} 0 0 1 ${x1} ${y1} Z" fill="${fill}" stroke="rgba(0,0,0,.25)" stroke-width=".6"/>
      <text transform="rotate(${i * deg}) translate(0 -${label.length > 5 ? 60 : 66}) rotate(-90)" text-anchor="middle" dominant-baseline="central"
        font-family="Rubik, sans-serif" font-weight="800" font-size="${fs}" fill="${txt}" letter-spacing=".3">${label}</text>`;
  }).join('');
  const pegs = segments.map((_, i) => { const [x, y] = pt(i * deg - deg / 2, R - 3); return `<circle cx="${x}" cy="${y}" r="1.8" fill="#ffe9a8"/>`; }).join('');
  return `<svg viewBox="-104 -104 208 208" class="wheel-svg">
    <circle r="104" fill="#ffd23f"/><circle r="101" fill="#8a5a00"/>
    <g class="wheel-rot" id="w-rot">${parts}${pegs}
      <circle r="17" fill="#ffd23f" stroke="#8a5a00" stroke-width="2"/><text text-anchor="middle" dominant-baseline="central" font-size="15">🎡</text></g>
  </svg>`;
}

function spinTicks(ms) {
  // kliknięcia zwalniają razem z kołem
  const t0 = performance.now();
  (function next() {
    const k = (performance.now() - t0) / ms;
    if (k >= 1) return;
    Sound.tick(false);
    setTimeout(next, 45 + 320 * k * k);
  })();
}

function applyRotation() {
  const rot = $('w-rot');
  if (!rot) return;
  const r = W().round;
  const spin = r && r.stage === 'spinning' ? r.spin : null;
  if (spin && spin.at !== wheelSpinAt) {
    wheelSpinAt = spin.at;
    const remaining = spin.at + spin.ms - (Date.now() + clockOffset);
    if (remaining > 250) {
      rot.style.transition = `transform ${remaining}ms cubic-bezier(.12,.65,.1,1)`;
      spinTicks(remaining);
    } else rot.style.transition = 'none';
    rot.style.transform = `rotate(${spin.rotation}deg)`;
    wheelShownRotation = spin.rotation;
    return;
  }
  if (!spin && wheelShownRotation !== W().rotation) {
    rot.style.transition = 'none';
    rot.style.transform = `rotate(${W().rotation}deg)`;
    wheelShownRotation = W().rotation;
  }
}

// ---------- tablica ----------
function renderBoard(board, revealOrder) {
  const key = JSON.stringify(board);
  if (key === wheelBoardKey) return;
  const prev = wheelPrevBoard;
  wheelBoardKey = key;
  wheelPrevBoard = board;
  // nowo odkryte pola – odsłaniamy po kolei
  const fresh = [];
  $('w-board').innerHTML = board.map((row, r) => row.map((cell, c) => {
    const i = r * 14 + c;
    if (cell === 0) return '<div class="wcell off"></div>';
    if (cell === 1) return '<div class="wcell hid"></div>';
    const wasHidden = prev && prev[r] && prev[r][c] === 1;
    if (wasHidden) { fresh.push(i); return `<div class="wcell hid" data-i="${i}" data-ch="${esc(cell)}"></div>`; }
    return `<div class="wcell let"><span>${esc(cell)}</span></div>`;
  }).join('')).join('');
  const order = revealOrder && revealOrder.length ? revealOrder.filter(i => fresh.includes(i)).concat(fresh.filter(i => !revealOrder.includes(i))) : fresh;
  const many = order.length > 8;   // całe hasło naraz – szybciej
  order.forEach((i, n) => {
    const el = $('w-board').querySelector(`[data-i="${i}"]`);
    if (!el) return;
    setTimeout(() => el.classList.add('lit'), n * (many ? 60 : 420));
    setTimeout(() => {
      el.classList.remove('hid', 'lit');
      el.classList.add('let', 'pop');
      el.innerHTML = `<span>${esc(el.dataset.ch)}</span>`;
      if (!many || n % 4 === 0) Sound.reveal();
    }, n * (many ? 60 : 420) + (many ? 200 : 380));
  });
}

// ---------- klawiatura liter ----------
function renderKeys() {
  if (!$('w-keys')) return;
  const w = W(), r = w.round, f = w.final;
  const me = pid;
  let mode = 'none';
  let used = [];
  if (f) {
    used = [...f.given, ...f.picked];
    if (f.stage === 'pick' && f.finalistId === me) mode = 'final';
  } else if (r) {
    used = r.usedLetters;
    if (r.turn === me && r.stage === 'letter') mode = 'consonant';
    if (r.turn === me && r.stage === 'decide') mode = 'vowel';
  }
  const consCount = f ? f.picked.filter(x => w.consonants.includes(x)).length : 0;
  const vowCount = f ? f.picked.filter(x => w.vowels.includes(x)).length : 0;
  const money = r ? r.money[me] || 0 : 0;
  const key = [mode, used.join(''), money >= w.vowelCost, consCount, vowCount].join('|');
  if ($('w-keys').dataset.key === key) return;
  $('w-keys').dataset.key = key;
  $('w-keys').classList.toggle('hidden', mode === 'none' && !used.length);
  $('w-keys').innerHTML = ALPHABET.map(L => {
    const isV = w.vowels.includes(L);
    const isUsed = used.includes(L);
    let ok = false;
    if (!isUsed) {
      if (mode === 'consonant') ok = !isV;
      if (mode === 'vowel') ok = isV && money >= w.vowelCost;
      if (mode === 'final') ok = isV ? vowCount < 1 : consCount < 3;
    }
    return `<button class="key ${isV ? 'v' : ''} ${isUsed ? 'used' : ''}" data-l="${L}" ${ok ? '' : 'disabled'}>${L}</button>`;
  }).join('');
}

function wheelSend(action, value) {
  if (wheelSending) return;
  wheelSending = true;
  socket.emit('wheel', { action, value }, res => {
    wheelSending = false;
    if (res?.error && res.error !== 'wrong') toast(res.error);
  });
}

if ($('w-keys')) $('w-keys').addEventListener('click', e => {
  const b = e.target.closest('.key');
  if (!b || b.disabled) return;
  const w = W();
  const L = b.dataset.l;
  if (w.final) return wheelSend('final-pick', L);
  if (w.round.stage === 'letter') return wheelSend('letter', L);
  if (w.round.stage === 'decide') return wheelSend('vowel', L);
});
document.addEventListener('keydown', e => {
  if (S?.phase !== 'wheel' || document.activeElement?.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey) return;
  const L = e.key.toUpperCase();
  const wk = $('w-keys'); if (!wk) return;
  const b = wk.querySelector(`.key[data-l="${L}"]`);
  if (b && !b.disabled) { e.preventDefault(); b.click(); }
  else if (e.code === 'Space' && $('btn-spin') && !$('btn-spin').disabled) { e.preventDefault(); $('btn-spin').click(); }
});

// ---------- panel akcji ----------
function renderWheelAction() {
  const w = W(), r = w.round, f = w.final;
  const isHost = S.hostId === pid;
  const box = $('w-action');
  const cur = f || r;
  const key = [f ? 'F' : 'R', cur.stage, f ? f.picked.join('') + f.guesses.length : r.turn, r ? r.money[pid] : '', r?.consonantsLeft, isHost, w.roundNo].join('|');
  if (key === wheelActionKey) return;
  wheelActionKey = key;
  box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');

  // --- finał ---
  if (f) {
    const me = f.finalistId === pid;
    const fname = nameOf(f.finalistId);
    if (f.stage === 'intro') { box.innerHTML = ''; return; }
    if (f.stage === 'pick') {
      box.innerHTML = me
        ? `<div class="your-turn">Wybierz 3 spółgłoski i 1 samogłoskę</div>
           <div class="chips">${f.picked.map(l => `<span class="chip big">${l}</span>`).join('') || '<span class="hint">Klikaj litery poniżej albo na klawiaturze</span>'}</div>`
        : `<div class="waiting">${avatar(f.finalistId)} <b>${esc(fname)}</b> wybiera litery<span class="dots-anim"><i>.</i><i>.</i><i>.</i></span></div>
           <div class="chips">${f.picked.map(l => `<span class="chip big">${l}</span>`).join('')}</div>`;
      return;
    }
    if (f.stage === 'reveal') { box.innerHTML = '<div class="waiting">Odsłaniamy litery…</div>'; return; }
    if (f.stage === 'solve') {
      const tries = f.guesses.length ? `<div class="hint">Nie: ${f.guesses.map(g => `„${esc(g)}”`).join(', ')}</div>` : '';
      if (me) {
        box.innerHTML = `<div class="your-turn">Jakie to hasło? Możesz próbować wiele razy!</div>
          <form id="w-solve" class="glow" autocomplete="off"><input id="w-solve-in" maxlength="60" placeholder="Wpisz całe hasło…"><button type="button" class="btn btn-mic" title="Mów">🎤</button><button class="btn primary">Sprawdź</button></form>${tries}`;
        $('w-solve-in').focus();
        $('w-solve').addEventListener('submit', e => { e.preventDefault(); const v = $('w-solve-in').value.trim(); if (v) { wheelSend('final-solve', v); $('w-solve-in').value = ''; } });
      } else box.innerHTML = `<div class="waiting">${avatar(f.finalistId)} <b>${esc(fname)}</b> zgaduje hasło…</div>${tries}`;
      return;
    }
    box.innerHTML = `<div class="summary">${f.won ? `<b>${esc(fname)}</b> wygrywa <b>${zl(f.prize)}</b>! <span class="won">BRAWO!</span>` : `Niestety! Hasło: <b>${esc(f.solution || '')}</b>`}</div>
      ${isHost ? '<button class="btn primary" id="w-finish">Wyniki końcowe</button>' : '<div class="waiting">Czekamy na hosta…</div>'}`;
    $('w-finish')?.addEventListener('click', () => wheelSend('finish'));
    return;
  }

  // --- runda ---
  const mine = r.turn === pid && !isSpectator();
  const tname = nameOf(r.turn);
  if (r.stage === 'intro') { box.innerHTML = ''; return; }
  if (r.stage === 'end') {
    const last = w.roundNo >= w.rounds;
    box.innerHTML = `<div class="solution">${esc(r.solution || '')}</div>
      <div class="summary"><b>${esc(r.winnerId === pid ? 'Ty' : nameOf(r.winnerId))}</b> ${r.winnerId === pid ? 'zgarniasz' : 'zgarnia'} <b>${zl(r.won)}</b></div>
      ${isHost ? `<button class="btn primary" id="w-next">${last ? (S.settings.wheelFinal ? 'Finał!' : 'Wyniki') : 'Następna runda'}</button>` : '<div class="waiting">Czekamy na hosta…</div>'}`;
    $('w-next')?.addEventListener('click', () => wheelSend('next'));
    return;
  }
  if (r.stage === 'spinning') { box.innerHTML = `<div class="waiting">${avatar(r.turn)} <b>${esc(tname)}</b> kręci kołem…</div>`; return; }
  if (r.stage === 'pass') { box.innerHTML = '<div class="waiting">Tura przechodzi dalej…</div>'; return; }
  if (!mine) {
    const what = { decide: 'decyduje', letter: `wybiera spółgłoskę za ${zl(r.spin?.value || 0)}`, solve: 'odgaduje hasło' }[r.stage] || '';
    box.innerHTML = `<div class="waiting">${avatar(r.turn)} <b>${esc(tname)}</b> ${what}<span class="dots-anim"><i>.</i><i>.</i><i>.</i></span></div>`;
    return;
  }
  if (r.stage === 'decide') {
    const canVowel = (r.money[pid] || 0) >= w.vowelCost && r.vowelsLeft;
    box.innerHTML = `<div class="your-turn">Twoja tura!</div>
      <div class="wbtns">
        <button class="btn primary big" id="btn-spin" ${r.consonantsLeft ? '' : 'disabled'}>🎡 Kręć kołem</button>
        <button class="btn big" id="btn-solve">💡 Odgaduję hasło</button>
      </div>
      <div class="hint">${!r.consonantsLeft ? 'Zostały same samogłoski. ' : ''}${canVowel ? `Albo kup samogłoskę za ${zl(w.vowelCost)} — kliknij ją poniżej.` : `Samogłoska kosztuje ${zl(w.vowelCost)} z konta rundy.`}</div>`;
    $('btn-spin').addEventListener('click', () => wheelSend('spin'));
    $('btn-solve').addEventListener('click', () => wheelSend('solve-start'));
    return;
  }
  if (r.stage === 'letter') {
    box.innerHTML = `<div class="your-turn">Wylosowano ${zl(r.spin.value)}! Wybierz spółgłoskę</div><div class="hint">Każde jej wystąpienie to ${zl(r.spin.value)}</div>`;
    return;
  }
  if (r.stage === 'solve') {
    box.innerHTML = `<div class="your-turn">Jakie to hasło?</div>
      <form id="w-solve" class="glow" autocomplete="off"><input id="w-solve-in" maxlength="60" placeholder="Wpisz całe hasło…"><button type="button" class="btn btn-mic" title="Mów">🎤</button><button class="btn primary">Sprawdź</button></form>
      <div class="hint">Polskie znaki i wielkość liter nie mają znaczenia. Pomyłka oddaje turę.</div>`;
    $('w-solve-in').focus();
    $('w-solve').addEventListener('submit', e => { e.preventDefault(); const v = $('w-solve-in').value.trim(); if (v) wheelSend('solve', v); });
  }
}

function wheelBanner() {
  const w = W(), r = w.round, f = w.final;
  if (f) {
    return { intro: '', pick: `Finał! Na tablicy są już litery ${f.given.join(' ')}`, reveal: 'Odsłaniamy wybrane litery…',
      solve: '15 sekund na odgadnięcie!', done: f.won ? 'Hasło odgadnięte!' : 'Koniec czasu' }[f.stage] || '';
  }
  if (!r) return '';
  if (r.stage === 'letter' || (r.stage !== 'spinning' && r.spin)) return '';
  return '';
}

function renderWheelScores() {
  const w = W(), r = w.round;
  const list = $('w-scores');
  const sorted = [...S.players].sort((a, b) => (w.total[b.id] || 0) - (w.total[a.id] || 0));
  list.innerHTML = sorted.map(p => {
    const turn = r && r.turn === p.id && r.stage !== 'end' && r.stage !== 'intro';
    const fin = w.final && w.final.finalistId === p.id;
    return `<li data-id="${esc(p.id)}" class="${turn || fin ? 'turn' : ''} ${p.connected ? '' : 'off'}">
      ${avatar(p.id)}<span class="grow"><span class="nm">${esc(p.name)}</span>${p.id === pid ? '<span class="tag">TY</span>' : ''}</span>
      ${hostTools(p)}
      <span class="money"><b>${r ? zl(r.money[p.id] || 0) : ''}</b><small>${zl(w.total[p.id] || 0)}</small></span></li>`;
  }).join('');
}

function renderWheel() {
  show('wheel');
  const w = W(), r = w.round, f = w.final;
  if (!wheelBuilt) { $('w-wheel').innerHTML = buildWheel(w.segments); wheelBuilt = true; wheelShownRotation = null; }
  const cur = f || r;

  // plansza na początku rundy / finału
  const rk = f ? 'final' : 'r' + w.roundNo;
  if (cur.stage === 'intro') {
    if (f) showIntro('wf-final', 'FINAŁ', `Gra ${nameOf(f.finalistId)}`, `NAGRODA: ${zl(f.prize)}`);
    else showIntro('wf-' + w.roundNo, w.roundNo >= w.rounds && w.rounds > 1 ? 'OSTATNIA RUNDA' : `RUNDA ${w.roundNo}`, r.category, '');
  } else $('intro').classList.remove('show');
  if (rk !== wheelRoundKey) { wheelRoundKey = rk; wheelPrevBoard = null; wheelBoardKey = ''; }

  $('w-round').textContent = f ? 'FINAŁ' : `Runda ${w.roundNo}/${w.rounds}`;
  $('w-category').textContent = cur.category;
  $('w-code').textContent = S.code;

  applyRotation();
  const sv = $('w-spin-value');
  const showVal = r && r.spin && r.stage !== 'spinning' && r.stage !== 'decide' && r.stage !== 'end';
  const val = showVal ? (typeof r.spin.value === 'number' ? zl(r.spin.value) : r.spin.value) : '';
  if (sv.textContent !== val) {
    sv.textContent = val;
    sv.className = 'spin-value' + (val ? ' show' : '') + (r?.spin?.value === 'BANKRUT' ? ' bankrut' : r?.spin?.value === 'STOP' ? ' stop' : '');
  }

  const ev = w.event;
  renderBoard(cur.board, ev && (ev.type === 'letter' || ev.type === 'vowel') ? ev.positions : null);
  const banner = wheelBanner();
  if ($('w-banner').textContent !== banner) { $('w-banner').textContent = banner; $('w-banner').classList.remove('in'); void $('w-banner').offsetWidth; $('w-banner').classList.add('in'); }
  renderKeys();
  renderWheelAction();
  renderWheelScores();
}

// ---------- dźwięki, napisy i głos przy zdarzeniach ----------
function wheelEvents(prev, cur) {
  const w = cur.wheel;
  if (!w) return;
  const pw = prev?.wheel;
  // początek rundy / finału
  const cr = w.final || w.round;
  const pr = pw && (pw.final || pw.round);
  if (cr?.stage === 'intro' && !(pr?.stage === 'intro' && pw.roundNo === w.roundNo && !!pw.final === !!w.final)) {
    Sound.intro();
    Music.duck(true); setTimeout(() => Music.duck(false), 3600);
    if (w.final) setTimeout(() => Voice.say(`Wielki finał! Gra ${nameOf(w.final.finalistId)}. Do wygrania ${w.final.prize} złotych!`, { interrupt: true }), 700);
    else setTimeout(() => Voice.say(`Runda ${w.roundNo}. Kategoria: ${w.round.category}.`, { interrupt: true }), 700);
  }
  if (w.round && pw?.round && w.round.stage === 'decide' && w.round.turn !== pw.round.turn && w.round.turn === pid) Sound.buzz();

  const ev = w.event;
  if (!ev || ev.id === wheelLastEvent) return;
  const first = !prev;
  wheelLastEvent = ev.id;
  if (first) return;   // nie odtwarzamy starych zdarzeń po wejściu do gry
  const who = ev.playerId ? (ev.playerId === pid ? 'Ty' : nameOf(ev.playerId)) : '';
  switch (ev.type) {
    case 'bankrut':
      setTimeout(() => { Sound.wrong(); FX.flash('BANKRUT!', 'red'); bigX(); Voice.say('Bankrut!', { interrupt: true }); }, 50); break;
    case 'stop':
      Sound.wrong(); FX.flash('STOP!', 'red'); Voice.say('Stop! Tracisz kolejkę.', { interrupt: true }); break;
    case 'letter':
    case 'vowel':
      if (ev.count > 0) {
        toast(ev.type === 'letter' ? `${who}: ${ev.letter} × ${ev.count} — +${zl(ev.gain)}` : `${who}: samogłoska ${ev.letter} × ${ev.count}`, true);
        Voice.say(ev.count === 1 ? `Jest jedna litera ${ev.letter}.` : `Liter ${ev.letter}: ${ev.count}!`, { interrupt: true });
      } else {
        Sound.wrong(); bigX();
        toast(`${who}: nie ma litery ${ev.letter}`);
        Voice.say(`Niestety, nie ma litery ${ev.letter}.`, { interrupt: true });
      }
      break;
    case 'wrong':
      Sound.wrong(); bigX(); toast(`${who}: „${ev.text}” — to nie to hasło`);
      Voice.say('Niestety, to nie to hasło.', { interrupt: true }); break;
    case 'timeout':
      Sound.wrong(); toast(`${who}: czas minął`); break;
    case 'solved':
      Sound.fanfare(); FX.confetti(ev.playerId === pid ? 220 : 120); party();
      FX.flash('BRAWO!', 'gold');
      setTimeout(() => Voice.say(`Brawo! ${nameOf(ev.playerId)} zgarnia ${ev.won} złotych!`), 600); break;
    case 'final-reveal': Sound.drumroll(); break;
    case 'final-wrong': Sound.dup(); toast(`„${ev.text}” — nie!`); break;
    case 'final-won':
      Sound.finale(); FX.flash('WYGRANA!', 'gold'); party(5000); FX.confetti(260); setTimeout(() => FX.confetti(180), 900);
      Voice.say(`Brawo! Wygrywasz ${w.final.prize} złotych!`, { interrupt: true }); break;
    case 'final-lost':
      Sound.whoosh(); FX.flash('NIESTETY!', 'red'); Voice.say('Niestety, czas minął.', { interrupt: true }); break;
  }
}
