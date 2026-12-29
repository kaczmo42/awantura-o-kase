'use strict';
/* =====================================================================
   KALAMBURY – ekran gry (rysuje telefon, zgadują inni)
   ===================================================================== */
let kActionKey = '';
let kLastEvent = 0;
let kSending = false;
let kColor = '#000000';
let kStrokes = [];
let kDrawing = false;
let kLast = null;
let kCanvasReady = false;

const K = () => S.kalambury;

function kSend(action, value) {
  if (kSending) return;
  kSending = true;
  socket.emit('kalambury', { action, value }, res => {
    kSending = false;
    if (res?.error) toast(res.error);
    if (res?.correct === false) toast('Nie to hasło — próbuj dalej!');
    if (res?.correct === true) toast('Brawo! Odgadłeś hasło!', true);
  });
}

function kCanvas() { return $('k-canvas'); }

function kResize() {
  const c = kCanvas();
  if (!c) return;
  // keep internal resolution fixed for simplicity
}

function kNorm(ev) {
  const c = kCanvas();
  const rect = c.getBoundingClientRect();
  const x = ( (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left) / rect.width;
  const y = ( (ev.touches ? ev.touches[0].clientY : ev.clientY) - rect.top) / rect.height;
  return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
}

function kDrawSeg(ctx, s, w, h) {
  ctx.strokeStyle = s.color || '#000';
  ctx.lineWidth = (s.width || 3) * (w / 600);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(s.x0 * w, s.y0 * h);
  ctx.lineTo(s.x1 * w, s.y1 * h);
  ctx.stroke();
}

function kApplyStroke(stroke) {
  const c = kCanvas();
  if (!c) return;
  kStrokes.push(stroke);
  const ctx = c.getContext('2d');
  kDrawSeg(ctx, stroke, c.width, c.height);
}

function kRedraw() {
  const c = kCanvas();
  if (!c) return;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  for (const s of kStrokes) kDrawSeg(ctx, s, c.width, c.height);
}

// pointer handlers (only drawer)
function kPointerDown(e) {
  if (!S || S.phase !== 'kalambury') return;
  const g = K();
  if (!g || g.round?.drawerId !== pid) return;
  if (g.round?.stage !== 'drawing') return;
  kDrawing = true;
  kLast = kNorm(e);
  if (e.preventDefault) e.preventDefault();
}
function kPointerMove(e) {
  if (!kDrawing) return;
  const p = kNorm(e);
  const stroke = { x0: kLast.x, y0: kLast.y, x1: p.x, y1: p.y, color: kColor, width: 4 };
  kApplyStroke(stroke);
  socket.emit('draw', { stroke });
  kLast = p;
  if (e.preventDefault) e.preventDefault();
}
function kPointerUp(e) {
  kDrawing = false;
  kLast = null;
}

function kClearCanvas() {
  kStrokes = [];
  kRedraw();
}

// socket listeners
socket.on('draw', ({ stroke }) => {
  if (stroke) kApplyStroke(stroke);
});
socket.on('clear-canvas', () => {
  kClearCanvas();
});
socket.on('undo', () => {
  if (kStrokes.length === 0) return;
  kStrokes.pop();
  kRedraw();
});

function renderKalamburyScores() {
  const g = K();
  if (!g) return;
  const sorted = [...S.players].sort((a, b) => (g.total[b.id] || 0) - (g.total[a.id] || 0));
  $('k-scores').innerHTML = sorted.map(p => {
    const isDrawer = g.round?.drawerId === p.id;
    return `<li data-id="${esc(p.id)}" class="${isDrawer ? 'turn' : ''} ${p.connected ? '' : 'off'}">
      ${avatar(p.id)}<span class="grow"><span class="nm">${esc(p.name)}</span>${p.id === pid ? '<span class="tag">TY</span>' : ''}${isDrawer ? '<span class="tag gold">RYSUJE</span>' : ''}</span>
      ${hostTools(p)}<span class="score">${g.total[p.id] || 0}</span></li>`;
  }).join('');
}

function renderKalamburyAction() {
  const g = K();
  if (!g) return;
  const r = g.round;
  const box = $('k-action');
  const isHost = S.hostId === pid;
  const key = [g.roundNo, r?.stage, r?.drawerId, r?.solvedBy, isHost].join('|');
  if (key === kActionKey) return;
  kActionKey = key;
  box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');

  if (!r) { box.innerHTML = ''; return; }
  if (r.stage === 'intro') { box.innerHTML = ''; return; }

  const isDrawer = r.drawerId === pid;
  // Kandydaci, których rysujący może oznaczyć jako zgadujących.
  let candidates = S.players.filter(p => p.id !== r.drawerId && p.connected);
  if (g.duel && r) {
    const pair = (g.pairs || []).find(p => p.includes(r.drawerId));
    const partner = pair ? pair.find(x => x !== r.drawerId) : null;
    candidates = partner ? S.players.filter(p => p.id === partner) : [];
  }
  if (r.stage === 'drawing') {
    if (isDrawer) {
      const candHtml = candidates.map(p =>
        `<button class="btn primary k-solve-btn" data-pid="${esc(p.id)}">${esc(p.name)}</button>`
      ).join(' ');
      box.innerHTML = `<div class="your-turn">Rysujesz! Hasło: <b>${esc(r.word)}</b></div>
        <div class="hint">Kategoria: ${esc(r.category)}</div>
        <div class="hint" style="margin-top:6px">Zgadł na głos? Oznacz gracza:</div>
        <div class="chips" style="margin-top:6px">${candHtml || '<span class="muted">Brak zgadujących</span>'}</div>`;
      box.querySelectorAll('.k-solve-btn').forEach(btn => {
        btn.addEventListener('click', () => kSend('solve', btn.dataset.pid));
      });
    } else {
      box.innerHTML = `<div class="your-turn">Zgaduj na głos!</div>
        <div class="hint">Rysuje: <b>${esc(nameOf(r.drawerId))}</b> · Kategoria: ${esc(r.category)}</div>`;
    }
    return;
  }
  // end
  box.innerHTML = `<div class="summary">Hasło: <b>${esc(r.word)}</b>${r.solvedBy ? ` — odgadł <b>${esc(nameOf(r.solvedBy))}</b>` : ' — nikt nie odgadł'}</div>
    ${isHost ? '<button class="btn primary" id="k-next">Następna runda</button>' : '<div class="waiting">Czekamy na hosta…</div>'}`;
  $('k-next')?.addEventListener('click', () => kSend('next'));
}

function renderKalamburyGuesses() {
  const g = K();
  if (!g || !g.round) return;
  const el = $('k-guesses');
  if (!el) return;
  const guesses = g.round.guesses || [];
  el.innerHTML = `<h3>Zgadnięcia</h3><ul class="feed">${guesses.slice().reverse().map(h =>
    `<li class="${h.correct ? 'hit' : 'bad'}">${esc(nameOf(h.playerId))}: <i>${esc(h.text)}</i> ${h.correct ? '✓' : '✕'}</li>`).join('') || '<li class="muted">Jeszcze nikt nie zgadywał</li>'}</ul>`;
}

function renderKalambury() {
  show('kalambury');
  const g = K();
  if (!g) return;
  const r = g.round;
  // Narzędzia rysowania (pisak, kolory, gumka) potrzebne tylko rysującemu.
  const isDrawer = !!(r && r.drawerId === pid);
  const toolsEl = $('k-tools');
  if (toolsEl) toolsEl.classList.toggle('hidden', !isDrawer || !!displayMode);
  if (r && r.stage === 'intro') {
    showIntro('kal-' + g.roundNo, g.roundNo >= g.rounds && g.rounds > 1 ? 'OSTATNIA RUNDA' : `RUNDA ${g.roundNo}`, r.category, '');
  } else $('intro').classList.remove('show');

  $('k-round').textContent = r ? (r.stage === 'intro' ? '' : `Runda ${g.roundNo}/${g.rounds}`) : '';
  $('k-category').textContent = r ? r.category : '';
  $('k-code').textContent = S.code;

  // word banner for drawer / TV
  const wb = $('k-word');
  if (r) {
    if (displayMode) {
      if (r.stage === 'drawing') {
        wb.innerHTML = `Rysuje: <b>${esc(nameOf(r.drawerId))}</b>`;
        wb.classList.remove('hidden');
      } else if (r.stage === 'end') {
        wb.innerHTML = `Hasło: <b>${esc(r.word)}</b>${r.solvedBy ? ` — odgadł <b>${esc(nameOf(r.solvedBy))}</b>` : ' — nikt nie odgadł'}`;
        wb.classList.remove('hidden');
      } else {
        wb.classList.add('hidden');
      }
    } else if (r.stage === 'drawing' && r.drawerId === pid) {
      wb.innerHTML = `Rysujesz: <b>${esc(r.word)}</b>`;
      wb.classList.remove('hidden');
    } else if (r.stage === 'end') {
      wb.innerHTML = `Hasło: <b>${esc(r.word)}</b>`;
      wb.classList.remove('hidden');
    } else {
      wb.classList.add('hidden');
    }
  }

  // attach canvas handlers once
  const c = kCanvas();
  if (c && !kCanvasReady) {
    kCanvasReady = true;
    c.addEventListener('mousedown', kPointerDown);
    c.addEventListener('mousemove', kPointerMove);
    window.addEventListener('mouseup', kPointerUp);
    c.addEventListener('touchstart', kPointerDown, { passive: false });
    c.addEventListener('touchmove', kPointerMove, { passive: false });
    c.addEventListener('touchend', kPointerUp);
  }

  // clear canvas on new round
  const rk = g.roundNo;
  if (c.dataset.round !== String(rk)) {
    c.dataset.round = String(rk);
    kClearCanvas();
  }

  const guessesEl = $('k-guesses');
  if (guessesEl) guessesEl.classList.add('hidden');
  if (displayMode) { const ab = $('k-action'); if (ab) ab.classList.add('hidden'); }
  else { const ab = $('k-action'); if (ab) ab.classList.remove('hidden'); renderKalamburyAction(); }
  renderKalamburyScores();
  renderKalamburyGuesses();

  // color buttons
  $('k-color-black').onclick = () => { kColor = '#000000'; };
  $('k-color-red').onclick = () => { kColor = '#e00000'; };
  $('k-color-blue').onclick = () => { kColor = '#0055ff'; };
  $('k-color-green').onclick = () => { kColor = '#00aa44'; };
  $('k-clear').onclick = () => {
    const gg = K();
    if (gg && gg.round?.drawerId === pid) {
      kClearCanvas();
      socket.emit('clear-canvas');
    }
  };
  $('k-undo').onclick = () => {
    const gg = K();
    if (gg && gg.round?.drawerId === pid && kStrokes.length > 0) {
      kStrokes.pop();
      kRedraw();
      socket.emit('undo');
    }
  };
}

function kalamburyEvents(prev, cur) {
  const g = cur.kalambury;
  if (!g) return;
  const pg = prev?.kalambury;
  const cr = g.round, pr = pg?.round;
  if (cr && cr.stage === 'intro' && !(pr && pr.stage === 'intro' && pg.roundNo === g.roundNo)) {
    Sound.intro();
    Music.duck(true); setTimeout(() => Music.duck(false), 2500);
    setTimeout(() => Voice.say(`Runda ${g.roundNo}. Kategoria: ${cr.category}.`, { interrupt: true }), 700);
  }
  if (cr && cr.stage === 'drawing' && pr && pr.stage === 'intro') {
    // start drawing
  }
  if (cr && cr.stage === 'end' && pr && pr.stage === 'drawing') {
    Sound.fanfare();
    if (cr.solvedBy) {
      FX.flash('ODGADNIĘTE!', 'gold');
      setTimeout(() => Voice.say(`${nameOf(cr.solvedBy)} odgadł hasło: ${cr.word}`, { interrupt: true }), 500);
    } else {
      Sound.wrong();
      setTimeout(() => Voice.say(`Czas minął. Hasło to: ${cr.word}`, { interrupt: true }), 500);
    }
  }
}