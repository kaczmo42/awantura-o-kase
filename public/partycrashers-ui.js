'use strict';
let pcActionKey = '';
let pcSending = false;
let pcSel = null;
let pcVoteKey = '';
const PC = () => S.partycrashers;

function pcSend(action, value) {
  if (pcSending) return;
  pcSending = true;
  socket.emit('partycrashers', { action, value }, res => {
    pcSending = false;
    if (res?.error) toast(res.error);
  });
}

// Panel oczekiwania: telefon czeka, gracz patrzy na duży ekran.
function pcWait(sub) {
  const me = S.players.find(p => p.id === pid);
  return `<div class="pc-wait">
    <div class="pc-wait-user">
      <span class="pc-wait-ava">${avatar(pid)}<span class="pc-hat" aria-hidden="true">👑</span></span>
      <span class="pc-wait-name">${esc(me ? me.name : '')}</span>
    </div>
    <div class="pc-wait-tv" aria-hidden="true">
      <div class="pc-tv-frame"><div class="pc-tv-screen"></div></div>
      <span class="pc-tv-leg l"></span><span class="pc-tv-leg r"></span>
    </div>
    <div class="pc-wait-text">Spójrz na duży ekran</div>
    ${sub ? `<div class="pc-wait-sub">${sub}</div>` : ''}
  </div>`;
}

function renderPcScores() {
  const g = PC(); if (!g) return;
  const sorted = [...S.players].sort((a, b) => (g.total[b.id] || 0) - (g.total[a.id] || 0));
  $('pc-scores').innerHTML = sorted.map(p => {
    return `<li data-id="${esc(p.id)}" class="${p.connected ? '' : 'off'}">
      ${avatar(p.id)}<span class="grow"><span class="nm">${esc(p.name)}</span>${p.id === pid ? '<span class="tag">TY</span>' : ''}</span>
      <span class="score">${g.total[p.id] || 0}</span></li>`;
  }).join('');
}

function renderPcBoard() {
  const g = PC(); if (!g || !g.round) return;
  const r = g.round;
  const reveal = r.stage === 'reveal';
  const el = $('pc-board');
  el.innerHTML = (r.items || []).map(it => {
    const isSecret = reveal && it.label === r.word;
    return `<div class="pc-item ${isSecret ? 'secret' : ''}">
      <span class="pc-emoji">${esc(it.emoji)}</span>
      <span class="pc-label">${esc(it.label)}</span>
    </div>`;
  }).join('');
}

function renderPcPlayers() {
  const g = PC(); if (!g || !g.round) return;
  const r = g.round;
  const reveal = r.stage === 'reveal';
  const el = $('pc-players');
  el.innerHTML = g.order.map(id => {
    const p = S.players.find(x => x.id === id); if (!p) return '';
    const hint = (r.hints || []).find(h => h.playerId === id);
    const isCrasher = reveal && id === r.crasherId;
    const isMe = id === pid;
    const sus = hint && r.susPcts && r.susPcts[hint.order] >= 50;
    const hasVoted = r.stage === 'vote' && (r.voted || []).includes(id);
    const vc = r.voteCounts ? (r.voteCounts[id] || 0) : 0;
    return `<div class="pc-player ${isCrasher ? 'crasher' : ''} ${isMe ? 'me' : ''} ${p.connected ? '' : 'off'}">
      <div class="pc-bubble ${hint ? 'show' : ''}">${sus ? '<span class="pc-sus-face">😡</span>' : ''}${hint ? esc(hint.text) : '…'}</div>
      <div class="pc-ava">${avatar(id)}${hasVoted ? '<span class="pc-voted">🗳️</span>' : ''}</div>
      <div class="pc-name">${esc(p.name)} · ${g.total[id] || 0} pkt</div>
      ${vc > 0 ? `<div class="pc-vote-count"><span>${vc}</span></div>` : ''}
      ${isCrasher ? '<div class="pc-crasher-tag">INTRUZ</div>' : ''}
    </div>`;
  }).join('');
}

function pcVoteCounts(r) {
  const counts = {};
  for (const t of Object.values(r.votes || {})) counts[t] = (counts[t] || 0) + 1;
  const crasherVotes = counts[r.crasherId] || 0;
  const voters = S.players.filter(p => p.id !== r.crasherId);
  return { counts, crasherVotes, voters, caught: voters.length > 0 && crasherVotes > voters.length / 2 };
}

function renderPcRate() {
  const g = PC(); if (!g || !g.round) return;
  const r = g.round;
  const el = $('pc-rate');
  if (r.stage !== 'rate') { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.classList.remove('hidden');
  const hint = (r.hints || [])[r.rateIndex];
  if (!hint) { el.innerHTML = ''; return; }
  const rating = r.currentRating || {};
  const total = Object.keys(rating).length;
  const sus = Object.values(rating).filter(v => v === 'sus').length;
  const pct = total ? Math.round((sus / total) * 100) : 0;
  el.innerHTML = `<div class="pc-rate-title">STUKAJ, aby ocenić tę wskazówkę!</div>
    <div class="pc-rate-body">
      <div class="pc-thermo"><div class="pc-thermo-fill" style="height:${pct}%"></div><span class="pc-thermo-face">${pct >= 50 ? '😡' : '🙂'}</span></div>
      <div class="pc-rate-hint">
        <div class="pc-bubble show pc-rate-bubble">${esc(hint.text)}</div>
        <div class="pc-ava">${avatar(hint.playerId)}</div>
        <div class="pc-name">${esc(nameOf(hint.playerId))}</div>
      </div>
      <div class="pc-rate-pct">${pct}% kłamie</div>
    </div>`;
}

function renderPcBanner() {
  const g = PC(); if (!g || !g.round) return;
  const r = g.round;
  const el = $('pc-banner');
  if (r.stage === 'rate') {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  el.classList.remove('hidden');
  if (r.stage === 'hint') {
    el.innerHTML = `Wszyscy piszą podpowiedzi <small>Temat: ${esc(r.setName)}</small>`;
  } else if (r.stage === 'intruder') {
    el.innerHTML = `Intruzie, potrafisz <b>ODGADNĄĆ</b> tajne hasło?`;
  } else if (r.stage === 'vote') {
    el.innerHTML = `<span class="pc-vote-title">ZAGŁOSUJCIE na intruza!</span>`;
  } else if (r.stage === 'results') {
    el.innerHTML = `<span class="pc-vote-title">Oto wyniki GŁOSOWANIA!</span>`;
  } else {
    const { caught } = pcVoteCounts(r);
    el.innerHTML = `${caught ? 'Intruz złapany!' : 'Intruz uciekł!'} To <b>${esc(nameOf(r.crasherId))}</b>${r.intruderCorrect ? ' · odgadł hasło' : ''}`;
  }
}

function renderPcAction() {
  const g = PC(); if (!g) return;
  const r = g.round; if (!r) return;
  const box = $('pc-action');
  const isHost = S.hostId === pid;
  const rateKey = r.stage === 'rate' ? r.rateIndex + ':' + Object.entries(r.currentRating || {}).map(([k, v]) => k + v).join(',') : '';
  const key = [g.roundNo, r.stage, r.isCrasher, r.intruderGuess, (r.voted || []).length, r.myVote || '', (r.hints || []).length, rateKey, isHost].join('|');
  if (key === pcActionKey) return;
  pcActionKey = key;
  box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');

  if (r.stage === 'hint') {
    const submitted = (r.submitted || []).includes(pid);
    if (submitted) {
      const myHint = (r.hints || []).find(h => h.playerId === pid);
      box.innerHTML = pcWait(myHint ? `Wysłano: <i>${esc(myHint.text)}</i> · czekamy na innych…` : 'Czekamy na innych…');
    } else {
      box.innerHTML = `<div class="your-turn">${r.isCrasher ? 'Nie znasz hasła — zmyśl podpowiedź!' : 'Twoje hasło: <b>' + esc(r.word) + '</b>'}</div>
        <form id="pc-hint-form" class="glow" autocomplete="off">
          <input id="pc-hint" maxlength="80" placeholder="Twoja podpowiedź…" autofocus>
          <button class="btn primary">Wyślij</button>
        </form>`;
      const inp = $('pc-hint');
      inp?.focus();
      $('pc-hint-form')?.addEventListener('submit', e => {
        e.preventDefault();
        const v = inp.value.trim();
        if (v) { pcSend('hint', v); inp.value = ''; }
      });
    }
    return;
  }
  if (r.stage === 'rate') {
    const hint = (r.hints || [])[r.rateIndex];
    if (!hint) { box.innerHTML = ''; return; }
    if (hint.playerId === pid) {
      box.innerHTML = pcWait('Twoja wskazówka jest oceniana…');
      return;
    }
    const mine = (r.currentRating || {})[pid];
    if (mine) {
      box.innerHTML = pcWait(`Oceniono: <b>${mine === 'sus' ? 'Kłamie' : 'Prawda'}</b> · czekamy…`);
      return;
    }
    box.innerHTML = `<div class="your-turn">Czy ${esc(nameOf(hint.playerId))} mówi prawdę? <i>„${esc(hint.text)}”</i></div>
      <div class="chips" style="margin-top:8px">
        <button class="btn primary pc-rate-btn" data-val="clear">✓ Prawda</button>
        <button class="btn pc-rate-btn" data-val="sus">✗ Kłamie</button>
      </div>`;
    box.querySelectorAll('.pc-rate-btn').forEach(b => {
      b.addEventListener('click', () => pcSend('rate', b.dataset.val));
    });
    return;
  }
  if (r.stage === 'intruder') {
    if (!r.isCrasher) {
      box.innerHTML = pcWait('Intruz zgaduje hasło…');
      return;
    }
    if (r.intruderGuess) {
      box.innerHTML = `<div class="waiting">Wybrałeś: <i>${esc(r.intruderGuess)}</i>. Czekamy…</div>`;
      return;
    }
    const btns = (r.items || []).map(it =>
      `<button class="btn small pc-guess-btn" data-word="${esc(it.label)}">${esc(it.emoji)} ${esc(it.label)}</button>`
    ).join('');
    box.innerHTML = `<div class="your-turn">Zgadnij tajne hasło!</div>
      <div class="chips" style="margin-top:8px">${btns}</div>`;
    box.querySelectorAll('.pc-guess-btn').forEach(b => {
      b.addEventListener('click', () => pcSend('guess', b.dataset.word));
    });
    return;
  }
  if (r.stage === 'vote') {
    if (r.isCrasher) {
      box.innerHTML = pcWait('Jesteś intruzem — czekaj na głosy…');
      return;
    }
    const vk = g.roundNo + '|' + r.stage;
    if (vk !== pcVoteKey) { pcVoteKey = vk; pcSel = null; }
    if (r.myVote) {
      box.innerHTML = pcWait(`Zagłosowano na <b>${esc(nameOf(r.myVote))}</b> · czekamy na innych…`);
      return;
    }
    const others = g.order.map(id => S.players.find(p => p.id === id)).filter(p => p && p.id !== pid && p.connected);
    const cards = others.map(p => {
      const hint = (r.hints || []).find(h => h.playerId === p.id);
      return `<button class="pc-vote-card ${pcSel === p.id ? 'sel' : ''}" data-pid="${esc(p.id)}">
        <span class="pc-vote-bubble">${hint ? esc(hint.text) : ''}</span>
        ${avatar(p.id)}
        <span class="pc-vote-name">${esc(p.name)}</span>
      </button>`;
    }).join('');
    box.innerHTML = `<div class="pc-vote-me">${avatar(pid)}<b>${esc(nameOf(pid))}</b></div>
      <div class="your-turn">Wskaż intruza!</div>
      <div class="pc-vote-grid">${cards}</div>
      <button class="btn primary wide pc-confirm" id="pc-confirm" ${pcSel ? '' : 'disabled'}>POTWIERDŹ</button>`;
    box.querySelectorAll('.pc-vote-card').forEach(c => {
      c.addEventListener('click', () => {
        pcSel = c.dataset.pid;
        box.querySelectorAll('.pc-vote-card').forEach(x => x.classList.toggle('sel', x.dataset.pid === pcSel));
        const btn = $('pc-confirm'); if (btn) btn.disabled = false;
      });
    });
    $('pc-confirm')?.addEventListener('click', () => { if (pcSel) pcSend('vote', pcSel); });
    return;
  }
  if (r.stage === 'results') {
    box.innerHTML = isHost
      ? `<button class="btn primary wide" id="pc-continue">Dalej — intruz zgaduje hasło</button>`
      : pcWait('Czekamy, aż host przejdzie dalej…');
    $('pc-continue')?.addEventListener('click', () => pcSend('continue'));
    return;
  }
  // reveal
  const { caught } = pcVoteCounts(r);
  box.innerHTML = `<div class="summary">${caught ? 'Intruz złapany! To ' + esc(nameOf(r.crasherId)) : 'Intruz uciekł! To ' + esc(nameOf(r.crasherId))}</div>
    <div class="hint">Hasło: <b>${esc(r.word)}</b></div>
    ${isHost ? '<button class="btn primary" id="pc-next">Następna runda</button>' : '<div class="waiting">Czekamy na hosta…</div>'}`;
  $('pc-next')?.addEventListener('click', () => pcSend('next'));
}

function renderPartyCrashers() {
  show('partycrashers');
  document.body.classList.add('pc-theme');
  const g = PC(); if (!g) return;
  const r = g.round;
  $('pc-round').textContent = r ? `Runda ${g.roundNo}/${g.rounds}` : '';
  $('pc-topic').textContent = r ? r.setName : '';
  $('pc-code').textContent = S.code;

  renderPcScores();
  const rating = !!(r && r.stage === 'rate');
  const voting = !!(r && (r.stage === 'vote' || r.stage === 'results'));
  $('pc-board').classList.toggle('hidden', rating || voting);
  $('pc-players').classList.toggle('hidden', rating);
  $('pc-players').classList.toggle('vote', voting);
  renderPcRate();
  renderPcBoard();
  renderPcPlayers();
  renderPcBanner();
  renderPcAction();
}

function partyCrashersEvents(prev, cur) {
  const g = cur.partycrashers; if (!g) return;
  const pg = prev?.partycrashers;
  const cr = g.round, pr = pg?.round;
  if (cr && pr && cr.stage !== pr.stage) {
    if (cr.stage === 'intruder') { Sound.intro?.(); }
    if (cr.stage === 'reveal') { Sound.fanfare?.(); }
  }
}
