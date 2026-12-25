'use strict';
/* =====================================================================
   AWANTURA O KASĘ – ekran gry (korzysta z pomocników z app.js)
   ===================================================================== */
let awLastEvent = 0;
let awActionKey = '';
let awSending = false;
let awCountTimer = null;

const AW = () => S.aw;
const kasa = n => `${Number(n || 0).toLocaleString('pl-PL')} zł`;

function awSend(action, value) {
  if (awSending) return;
  awSending = true;
  socket.emit('awantura', { action, value }, res => {
    awSending = false;
    if (res?.error) toast(res.error);
  });
}

// „po raz pierwszy… po raz drugi…” – liczone z czasu do końca licytacji
function awCountdown() {
  const r = S?.phase === 'awantura' ? AW()?.round : null;
  const el = $('a-count');
  if (!el) return;
  if (!r || r.stage !== 'auction' || !r.deadline) { if (el.dataset.t) { el.textContent = ''; el.dataset.t = ''; el.className = 'aw-count'; } return; }
  const left = r.deadline - (Date.now() + clockOffset);
  let t = '', cls = '';
  if (!r.high) t = 'Licytacja otwarta!';
  else if (left <= 2000) { t = 'Po raz drugi…'; cls = 'two'; }
  else if (left <= 4000) { t = 'Po raz pierwszy…'; cls = 'one'; }
  else t = `Prowadzi: ${nameOf(r.high.id)}`;
  if (el.dataset.t !== t) {
    el.dataset.t = t;
    el.textContent = t;
    el.className = 'aw-count ' + cls;
    void el.offsetWidth; el.classList.add('in');
    if (cls) Sound.tick(cls === 'two');
  }
}
setInterval(awCountdown, 150);

function renderAwScores() {
  const g = AW(), r = g.round;
  const sorted = [...S.players].sort((a, b) => (g.balance[b.id] || 0) - (g.balance[a.id] || 0));
  $('a-scores').innerHTML = sorted.map(p => {
    const bid = r ? r.bids[p.id] : undefined;
    const lead = r?.high?.id === p.id;
    const active = (r && (r.winnerId === p.id && ['question', 'box'].includes(r.stage))) || g.final?.playerId === p.id;
    const out = r && !r.players.includes(p.id);
    return `<li data-id="${esc(p.id)}" class="${lead || active ? 'turn' : ''} ${p.connected ? '' : 'off'} ${out ? 'out' : ''}">
      ${avatar(p.id)}<span class="grow"><span class="nm">${esc(p.name)}</span>${p.id === pid ? '<span class="tag">TY</span>' : ''}${out ? '<span class="tag">bez kasy</span>' : ''}</span>
      ${hostTools(p)}
      <span class="money"><b class="${lead ? 'lead' : ''}">${bid !== undefined && r.stage === 'auction' ? kasa(bid) : ''}</b><small>${kasa(g.balance[p.id])}</small></span></li>`;
  }).join('');
}

function awQuestionCard(text, cat) {
  return `<div class="aw-q"><div class="aw-q-cat">${esc(cat)}</div><div class="aw-q-text">${esc(text)}</div></div>`;
}

function renderAwAction() {
  const g = AW(), r = g.round, f = g.final;
  const isHost = S.hostId === pid;
  const box = $('a-action');
  const stageBox = $('a-stage');
  const cur = f || r;
  const key = [f ? 'F' : 'R', g.roundNo, cur.stage, r?.high?.id, r?.high?.amount, g.balance[pid], r?.hint ? 1 : 0, f?.stake, isHost].join('|');
  if (key === awActionKey) return;
  awActionKey = key;
  box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');

  // ---------- finał ----------
  if (f) {
    const me = f.playerId === pid;
    const name = nameOf(f.playerId);
    if (f.stage === 'intro') { stageBox.innerHTML = ''; box.innerHTML = ''; return; }
    if (f.stage === 'stake') {
      stageBox.innerHTML = `<div class="aw-cat-big">Kategoria finału: <b>${esc(f.category)}</b></div>`;
      if (me) {
        const bal = g.balance[pid];
        const q = p => Math.max(100, Math.floor(bal * p / 100) * 100);
        box.innerHTML = `<div class="your-turn">Ile stawiasz? Masz ${kasa(bal)}</div>
          <div class="aw-bids">
            <button class="btn" data-stake="${q(0.25)}">${kasa(q(0.25))}</button>
            <button class="btn" data-stake="${q(0.5)}">${kasa(q(0.5))}</button>
            <button class="btn" data-stake="${q(0.75)}">${kasa(q(0.75))}</button>
            <button class="btn vb" data-stake="${Math.floor(bal / 100) * 100}">VA BANQUE!</button>
          </div>
          <form id="a-stake-form" class="aw-own" autocomplete="off"><input id="a-stake-in" type="number" step="100" min="100" max="${bal}" placeholder="Własna kwota"><button class="btn">Stawiam</button></form>`;
        box.querySelectorAll('[data-stake]').forEach(b => b.addEventListener('click', () => awSend('stake', +b.dataset.stake)));
        $('a-stake-form').addEventListener('submit', e => { e.preventDefault(); awSend('stake', +$('a-stake-in').value); });
      } else box.innerHTML = `<div class="waiting">${avatar(f.playerId)} <b>${esc(name)}</b> decyduje, ile postawić<span class="dots-anim"><i>.</i><i>.</i><i>.</i></span></div>`;
      return;
    }
    if (f.stage === 'question') {
      stageBox.innerHTML = awQuestionCard(f.question, f.category) + `<div class="aw-stake">Stawka: <b>${kasa(f.stake)}</b></div>`;
      if (me) {
        box.innerHTML = `<form id="a-ans" class="glow" autocomplete="off"><input id="a-ans-in" maxlength="80" placeholder="Twoja odpowiedź…"><button type="button" class="btn btn-mic" title="Mów">🎤</button><button class="btn primary">Odpowiadam</button></form>`;
        $('a-ans-in').focus();
        $('a-ans').addEventListener('submit', e => { e.preventDefault(); const v = $('a-ans-in').value.trim(); if (v) awSend('final-answer', v); });
      } else box.innerHTML = `<div class="waiting">${avatar(f.playerId)} <b>${esc(name)}</b> odpowiada…</div>`;
      return;
    }
    stageBox.innerHTML = awQuestionCard(f.question, f.category) + awResult(f.answer, f.solution, f.answer?.correct ? `+${kasa(f.stake)}` : `−${kasa(f.stake)}`);
    box.innerHTML = isHost ? '<button class="btn primary" id="a-finish">Wyniki końcowe</button>' : '<div class="waiting">Czekamy na hosta…</div>';
    $('a-finish')?.addEventListener('click', () => awSend('finish'));
    return;
  }

  // ---------- runda ----------
  if (r.stage === 'intro') { stageBox.innerHTML = ''; box.innerHTML = ''; return; }
  if (r.stage === 'auction') {
    stageBox.innerHTML = `<div class="aw-cat-big">${r.box ? '🎁 Do wylicytowania: <b>Czarna skrzynka</b>' : `Kategoria: <b>${esc(r.category)}</b>`}</div>`;
    const inAuction = r.players.includes(pid);
    if (!inAuction) { box.innerHTML = `<div class="waiting">${isSpectator() ? 'Gracze licytują…' : 'Nie masz pieniędzy na wpisowe — oglądasz tę rundę.'}</div>`; return; }
    const top = r.high ? r.high.amount : 0;
    const mine = r.bids[pid] || 0;
    const max = mine + (g.balance[pid] || 0);
    const leading = r.high?.id === pid;
    const btn = add => {
      const amt = top + add;
      const ok = !leading && amt <= max;
      return `<button class="btn" data-bid="${amt}" ${ok ? '' : 'disabled'}>+${add}<small>${kasa(amt)}</small></button>`;
    };
    box.innerHTML = `
      <div class="your-turn">${leading ? 'Prowadzisz! Czekaj, czy ktoś przebije…' : r.high ? `Przebij ${kasa(top)}!` : 'Licytuj!'}</div>
      <div class="aw-bids">${btn(100)}${btn(200)}${btn(500)}${btn(1000)}
        <button class="btn vb" id="a-vb" ${!leading && max > top ? '' : 'disabled'}>VA BANQUE<small>${kasa(max)}</small></button></div>`;
    box.querySelectorAll('[data-bid]').forEach(b => b.addEventListener('click', () => awSend('bid', +b.dataset.bid)));
    $('a-vb').addEventListener('click', () => awSend('vabanque'));
    return;
  }
  if (r.stage === 'box') {
    stageBox.innerHTML = '<div class="aw-box shaking">🎁</div>';
    box.innerHTML = `<div class="waiting"><b>${esc(nameOf(r.winnerId))}</b> otwiera czarną skrzynkę…</div>`;
    return;
  }
  if (r.stage === 'question') {
    const me = r.winnerId === pid;
    stageBox.innerHTML = awQuestionCard(r.question, r.category);
    if (!me) { box.innerHTML = `<div class="waiting">${avatar(r.winnerId)} <b>${esc(nameOf(r.winnerId))}</b> odpowiada za ${kasa(g.pot)}<span class="dots-anim"><i>.</i><i>.</i><i>.</i></span></div>`; return; }
    if (r.hint) {
      box.innerHTML = `<div class="your-turn">Wybierz odpowiedź</div><div class="aw-opts">${r.hint.options.map((o, i) =>
        `<button class="btn aw-opt" data-o="${esc(o)}"><span>${'ABCD'[i]}</span>${esc(o)}</button>`).join('')}</div>`;
      box.querySelectorAll('[data-o]').forEach(b => b.addEventListener('click', () => awSend('answer', b.dataset.o)));
      return;
    }
    const canHint = (g.balance[pid] || 0) >= r.hintPrice;
    box.innerHTML = `<div class="your-turn">Grasz o ${kasa(g.pot)}!</div>
      <form id="a-ans" class="glow" autocomplete="off"><input id="a-ans-in" maxlength="80" placeholder="Twoja odpowiedź…"><button type="button" class="btn btn-mic" title="Mów">🎤</button><button class="btn primary">Odpowiadam</button></form>
      <button class="btn small aw-hint" id="a-hint" ${canHint ? '' : 'disabled'}>💡 Kup podpowiedź (4 warianty) — ${kasa(r.hintPrice)}</button>`;
    $('a-ans-in').focus();
    $('a-ans').addEventListener('submit', e => { e.preventDefault(); const v = $('a-ans-in').value.trim(); if (v) awSend('answer', v); });
    $('a-hint').addEventListener('click', () => awSend('hint'));
    return;
  }
  // wynik rundy
  const last = g.roundNo >= g.rounds;
  if (r.box) {
    stageBox.innerHTML = `<div class="aw-box open">🎁</div><div class="aw-prize ${r.won ? 'good' : ''}">${esc(r.prize || '')}</div>
      <div class="hint center">${r.won ? `${esc(nameOf(r.winnerId))} zgarnia ${kasa(r.won)}` : 'Pula przechodzi do następnej rundy'}</div>`;
  } else if (!r.winnerId) {
    stageBox.innerHTML = '<div class="aw-result bad">Nikt nie licytował — pula przechodzi dalej</div>';
  } else {
    stageBox.innerHTML = awQuestionCard(r.question, r.category) +
      awResult(r.answer, r.solution, r.answer?.correct ? `${esc(nameOf(r.winnerId))} zgarnia ${kasa(r.won)}!` : `Kumulacja! W puli zostaje ${kasa(g.pot)}`);
  }
  box.innerHTML = isHost
    ? `<button class="btn primary" id="a-next">${last ? (S.settings.awFinal ? 'Finał!' : 'Wyniki') : 'Następna runda'}</button>`
    : '<div class="waiting">Czekamy na hosta…</div>';
  $('a-next')?.addEventListener('click', () => awSend('next'));
}

function awResult(ans, solution, line) {
  const ok = ans?.correct;
  return `<div class="aw-result ${ok ? 'good' : 'bad'}">
    <div class="aw-verdict">${ok ? 'DOBRZE!' : ans?.text ? 'ŹLE!' : 'CZAS MINĄŁ!'}</div>
    ${ans?.text ? `<div class="aw-given">„${esc(ans.text)}”</div>` : ''}
    ${!ok ? `<div class="aw-sol">Poprawna odpowiedź: <b>${esc(solution || '')}</b></div>` : ''}
    <div class="aw-line">${line}</div></div>`;
}

function renderAw() {
  show('aw');
  const g = AW(), r = g.round, f = g.final;
  const cur = f || r;
  if (cur.stage === 'intro') {
    if (f) showIntro('aw-final', 'FINAŁ', `Va banque: ${nameOf(f.playerId)}`, `KATEGORIA: ${f.category.toUpperCase()}`);
    else showIntro('aw-' + g.roundNo, g.roundNo >= g.rounds && g.rounds > 1 ? 'OSTATNIA RUNDA' : `RUNDA ${g.roundNo}`,
      r.box ? 'Czarna skrzynka' : r.category, `PULA: ${kasa(g.pot).toUpperCase()}`);
  } else $('intro').classList.remove('show');

  $('a-round').textContent = f ? 'FINAŁ' : `Runda ${g.roundNo}/${g.rounds}`;
  $('a-category').textContent = cur.category;
  $('a-code').textContent = S.code;
  $('a-pot-label').textContent = f ? 'STAWKA' : 'PULA';
  FX.count($('a-pot'), f ? f.stake : g.pot);
  renderAwAction();
  renderAwScores();
  awCountdown();
}

// ---------- zdarzenia: dźwięki, napisy, głos ----------
function awEvents(prev, cur) {
  const g = cur.aw;
  if (!g) return;
  const pg = prev?.aw;
  const cr = g.final || g.round, pr = pg && (pg.final || pg.round);
  if (cr?.stage === 'intro' && !(pr?.stage === 'intro' && pg.roundNo === g.roundNo && !!pg.final === !!g.final)) {
    Sound.intro();
    Music.duck(true); setTimeout(() => Music.duck(false), 3600);
    if (g.final) setTimeout(() => Voice.say(`Finał! ${nameOf(g.final.playerId)} gra va banque. Kategoria: ${g.final.category}.`, { interrupt: true }), 700);
    else setTimeout(() => Voice.say(g.round.box ? `Runda ${g.roundNo}. Czarna skrzynka!` : `Runda ${g.roundNo}. Kategoria: ${g.round.category}. W puli ${g.pot} złotych.`, { interrupt: true }), 700);
  }
  if (cr?.stage === 'auction' && pr?.stage === 'intro') { Sound.whoosh(); }

  const ev = g.event;
  if (!ev || ev.id === awLastEvent) return;
  const first = !prev;
  awLastEvent = ev.id;
  awCountTimer = null;
  if (first) return;
  const who = ev.playerId ? nameOf(ev.playerId) : '';
  switch (ev.type) {
    case 'bid':
      Sound.buzz();
      if (ev.vabanque) { FX.flash('VA BANQUE!', 'gold'); Voice.say(`${who}, va banque!`, { interrupt: true }); }
      break;
    case 'sold':
      Sound.gavel(); FX.flash('SPRZEDANE!', 'gold');
      Voice.say(`Sprzedane! Za ${ev.amount} złotych gra ${who}.`, { interrupt: true });
      break;
    case 'nobid': Sound.wrong(); break;
    case 'hint': Sound.cash(); toast(`${who} kupuje podpowiedź za ${kasa(ev.price)}`, true); break;
    case 'correct':
      Sound.cash(); setTimeout(() => Sound.fanfare(), 300); FX.confetti(ev.playerId === pid ? 200 : 110); party();
      FX.flash('DOBRZE!', 'gold');
      Voice.say(`Dobra odpowiedź! ${who} zgarnia ${ev.won} złotych!`, { interrupt: true });
      break;
    case 'wrong':
    case 'timeout':
      Sound.wrong(); bigX();
      Voice.say(`Niestety, zła odpowiedź. Pula przechodzi do następnej rundy!`, { interrupt: true });
      break;
    case 'box':
      if (ev.type === 'box' && ev.prize) {
        if (ev.prize === 'PUSTA SKRZYNKA') { Sound.wrong(); FX.flash('PUSTA!', 'red'); }
        else { Sound.cash(); FX.flash(ev.prize, 'gold'); FX.confetti(120); }
        Voice.say(`W skrzynce: ${ev.prize.toLowerCase()}!`, { interrupt: true });
      }
      break;
    case 'stake':
      if (ev.vabanque) { FX.flash('VA BANQUE!', 'gold'); Voice.say('Va banque!', { interrupt: true }); }
      break;
    case 'final-won':
      Sound.finale(); FX.flash('WYGRANA!', 'gold'); party(5000); FX.confetti(260);
      Voice.say(`Brawo! Wygrywasz ${ev.amount} złotych!`, { interrupt: true });
      break;
    case 'final-lost':
      Sound.wrong(); FX.flash('NIESTETY!', 'red'); Voice.say('Niestety, to nie ta odpowiedź.', { interrupt: true });
      break;
  }
}
