'use strict';
const _macaoDisplay = (typeof location !== 'undefined') && (new URLSearchParams(location.search).get('display') === '1' || new URLSearchParams(location.search).get('tv') === '1' || location.pathname === '/tv' || location.pathname === '/t' || location.pathname.endsWith('/tv') || location.pathname.endsWith('/t') || sessionStorage.getItem('fam_display') === '1');
function M() { return S?.macao; }

function macaoCardHtml(card, clickable) {
  if (!card) return '';
  const red = card.suit === '♥' || card.suit === '♦';
  return `<button class="macao-card ${red ? 'red' : 'black'} ${clickable ? 'playable' : ''}" data-card="${card.suit}${card.rank}">${card.rank}<span>${card.suit}</span></button>`;
}

let macaoSelected = new Set();
let macaoPendingCardIndex = null;
let macaoPendingJack = null;
let macaoPrevState = null;
let macaoInitialized = false;

function rectOf(el) { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; }

function tvPlayerRect(index, total) {
  const pile = document.getElementById('m-discard');
  const pr = pile ? pile.getBoundingClientRect() : { left: window.innerWidth/2, top: window.innerHeight/2, width: 88, height: 122 };
  const cx = pr.left + pr.width / 2;
  const cy = pr.top + pr.height / 2;
  const radius = Math.min(window.innerWidth, window.innerHeight) * 0.32;
  const t = total || 1;
  const angle = (index / t) * Math.PI * 2 - Math.PI / 2;
  return { left: cx + radius * Math.cos(angle) - 26, top: cy + radius * Math.sin(angle) - 36, width: 52, height: 72 };
}

function playerEl(id) {
  const el = document.querySelector('#m-scores li[data-id="' + (window.CSS ? CSS.escape(id) : id) + '"]');
  if (el) return el;
  if (_macaoDisplay) {
    const g = (typeof M === 'function') ? M() : null;
    const players = (g && g.players) || [];
    const idx = players.indexOf(id);
    const total = players.length || 1;
    const r = tvPlayerRect(idx < 0 ? 0 : idx, total);
    return { getBoundingClientRect: function () { return new DOMRect(r.left, r.top, r.width, r.height); } };
  }
  if (id === pid) { const h = document.getElementById('m-hand'); if (h) return h; }
  return null;
}

function macaoFly(fromRect, toRect, card, delay) {
  if (!fromRect || !toRect) return;
  const red = !!(card && (card.suit === '♥' || card.suit === '♦'));
  const el = document.createElement('div');
  el.className = 'macao-card fly-card' + (red ? ' red' : ' black');
  if (card) el.innerHTML = card.rank + '<span>' + card.suit + '</span>';
  else el.textContent = '🂠';
  const w = 52, h = 72;
  el.style.cssText = 'position:fixed;left:' + (fromRect.left + (fromRect.width - w) / 2) + 'px;top:' + (fromRect.top + (fromRect.height - h) / 2) + 'px;width:' + w + 'px;height:' + h + 'px;z-index:1001;pointer-events:none;';
  document.body.appendChild(el);
  const dx = (toRect.left + toRect.width / 2) - (fromRect.left + fromRect.width / 2);
  const dy = (toRect.top + toRect.height / 2) - (fromRect.top + fromRect.height / 2);
  const arc = Math.max(60, Math.min(160, Math.hypot(dx, dy) * 0.25));
  const anim = el.animate([
    { transform: 'translate(0,0) scale(1)', opacity: 1 },
    { transform: 'translate(' + (dx * 0.5) + 'px,' + (dy * 0.5 - arc) + 'px) scale(0.96)', opacity: 1 },
    { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(0.9)', opacity: 1 }
  ], { duration: 900, delay: delay || 0, easing: 'cubic-bezier(.15,.85,.25,1)', fill: 'forwards' });
  anim.onfinish = function () { el.style.transition = 'opacity .2s'; el.style.opacity = '0'; setTimeout(function () { el.remove(); }, 220); };
}

function color(s) { return s; }

function isPlayable(card, g, pid) {
  const top = g.discardTop;
  const pending = g.pending;
  if (pending && pending.owner === pid) {
    if (pending.type === 'draw23') {
      // 2 na stosie 2 — dowolny kolor
      if (card.rank === '2') return pending.rank !== '3';
      // 3 można przykryć inną 3 w dowolnym kolorze
      if (card.rank === '3') {
        if (pending.rank === '3') return true;
        return card.suit === pending.suit;
      }
      if (card.suit !== pending.suit) return false;
      if (card.rank === 'K' && (card.suit === '♥' || card.suit === '♠')) return true;
      return false;
    }
    if (pending.type === 'skip4') return card.rank === '4';
    if (pending.type === 'king') {
      if (pending.king === 'hearts') {
        if (card.rank === 'Q' && card.suit === '♥') return true;
        if (card.rank === 'K' && card.suit === '♦') return true;
        if (card.rank === 'K' && card.suit === '♠') return true;
        return false;
      }
      // po królu ♠ nie można bronić się damą pik — tylko król ♥
      if (card.rank === 'K' && card.suit === '♥') return true;
      return false;
    }
    if (pending.type === 'jackDemand') return card.rank === pending.demanded || card.rank === 'J';
    if (pending.type === 'suitDemand') return card.suit === pending.suit;
    return false;
  }
  if (g.turn !== pid) return false;
  const refSuit = g.currentSuit || (top ? top.suit : null);
  if (card.rank === 'J') {
    if (refSuit && card.suit === refSuit) return true;
  }
  return (!!refSuit && card.suit === refSuit) || card.rank === (top ? top.rank : '');
}

function macaoAnimate(g, prevState) {
  const curSnapshot = { counts: Object.assign({}, g.counts || {}), players: (g.players || []).slice() };
  if (!macaoInitialized) {
    macaoInitialized = true;
    const deckRect = rectOf(document.getElementById('m-deck'));
    let delay = 0;
    for (const id of (g.players || [])) {
      const tel = playerEl(id);
      if (!tel || !deckRect) continue;
      const tr = rectOf(tel);
      for (let i = 0; i < 5; i++) { macaoFly(deckRect, tr, null, delay); delay += 50; }
    }
  } else if (prevState) {
    const deckRect = rectOf(document.getElementById('m-deck'));
    const pileRect = rectOf(document.getElementById('m-discard'));
    const ids = new Set(Object.keys(prevState.counts || {}).concat(g.players || []));
    for (const id of ids) {
      const prevC = (prevState.counts && prevState.counts[id]) || 0;
      const curC = (g.counts && g.counts[id]) || 0;
      const d = curC - prevC;
      if (d === 0) continue;
      const pel = playerEl(id);
      if (!pel) continue;
      const pr = rectOf(pel);
      if (d < 0) {
        const n = -d;
        const card = (g.lastAction && g.lastAction.playerId === id && g.lastAction.card) ? g.lastAction.card : (g.discardTop || null);
        for (let i = 0; i < n; i++) macaoFly(pr, pileRect, card, i * 90);
      } else {
        const n = d;
        for (let i = 0; i < n; i++) macaoFly(deckRect, pr, null, i * 90);
      }
    }
  }
  macaoPrevState = curSnapshot;
}

function renderMacao() {
  show('macao');
    const g = M();
  if (!g) return;
  const prevState = macaoPrevState;
  if (g.turn !== pid && !(g.pending && g.pending.owner === pid)) macaoSelected.clear();
  $('m-code').textContent = S.code;
  const top = g.discardTop;
  $('m-discard').innerHTML = top ? macaoCardHtml(top, false) : '';
  if (_macaoDisplay) {
    const drawCount = (g.pending && (g.pending.draw || 0)) || 0;
    const _mt=$('m-turn'); if(_mt) _mt.textContent = drawCount ? `Dobierz: ${drawCount}` : (g.turn ? `Kolej: ${nameOf(g.turn)}` : '');
    const _ms=$('m-suit'); if(_ms) _ms.textContent = '';
    const _md=$('m-dir'); if(_md) _md.textContent = '';
    const _mi=$('m-info'); if(_mi){
      if (g.pending && g.pending.type === 'jackDemand' && g.pending.demanded) _mi.textContent = `Jopek żąda karty: ${g.pending.demanded}`;
      else if (g.pending && g.pending.type === 'suitDemand' && g.pending.suit) _mi.textContent = `As żąda koloru: ${g.pending.suit}`;
      else if (g.pending && g.pending.type === 'skip4' && g.pending.owner) _mi.textContent = `4 — przerwa: ${nameOf(g.pending.owner)} traci ${g.pending.skip || 1} tur`;
      else _mi.textContent = '';
    }
    $('m-hand').innerHTML = '';
    $('m-scores').innerHTML = '';
    ['m-play','m-draw','m-macao','m-report'].forEach(id => { const el = $(id); if (el) el.classList.add('hidden'); });
    $('m-suitpicker').classList.add('hidden');
    const _dk = $('m-deck-count'); if (_dk) _dk.textContent = (g.stockCount != null ? g.stockCount : 0);
    macaoAnimate(g, prevState);
    return;
  }
  const _ms2=$('m-suit'); if(_ms2){ _ms2.textContent = g.currentSuit || '-'; _ms2.className = (g.currentSuit === '♥' || g.currentSuit === '♦') ? 'suit-red' : 'suit-black'; }
  const _mt2=$('m-turn'); if(_mt2) _mt2.textContent = nameOf(g.turn);
  const _md2=$('m-dir'); if(_md2) _md2.textContent = g.direction === 1 ? '→' : '←';
  const info = $('m-info');
  if (info) {
    const turWord = k => k === 1 ? 'turę' : 'tur';
    if (g.pending && g.pending.type === 'skip4' && g.pending.owner) {
      const k = g.pending.skip || 1;
      info.textContent = `4 — przerwa: ${nameOf(g.pending.owner)} traci ${k} ${turWord(k)}`;
    } else if (g.pending && g.pending.type === 'jackDemand' && g.pending.demanded) {
      info.textContent = `Jopek żąda karty: ${g.pending.demanded}`;
    } else if (g.pending && g.pending.type === 'suitDemand' && g.pending.suit) {
      info.textContent = `As żąda koloru: ${g.pending.suit}`;
    } else if (g.lastAction && g.lastAction.type === 'play' && g.lastAction.card && g.lastAction.card.rank === 'A' && g.currentSuit && g.currentSuit !== g.lastAction.card.suit) {
      info.textContent = `As żąda koloru: ${g.currentSuit}`;
    } else if (g.discardTop && g.discardTop.rank === 'A' && g.currentSuit && g.currentSuit !== g.discardTop.suit) {
      info.textContent = `As żąda koloru: ${g.currentSuit}`;
    } else {
      info.textContent = '';
    }
  }
  const hand = g.myHand || [];
  const isMyTurn = g.turn === pid || !!(g.pending && g.pending.owner === pid);
  const yourTurnEl = $('m-yourturn');
  if (yourTurnEl) yourTurnEl.classList.toggle('hidden', !isMyTurn);
  const highlight = S?.settings?.macaoHighlight !== false;
  const container = $('m-hand');
  container.innerHTML = hand.map((c, i) => {
    const playable = isPlayable(c, g, pid);
    const selected = macaoSelected.has(i);
    return `<button class="macao-card ${c.suit === '♥' || c.suit === '♦' ? 'red' : 'black'} ${(playable && highlight) ? 'playable' : ''} ${selected ? 'selected' : ''}" data-idx="${i}">${c.rank}<span>${c.suit}</span></button>`;
  }).join('');
  container.querySelectorAll('button').forEach(btn => {
    btn.onclick = () => {
      const idx = parseInt(btn.dataset.idx, 10);
      const card = hand[idx];
      if (!isPlayable(card, g, pid)) return;
      if (macaoSelected.has(idx)) { macaoSelected.delete(idx); renderMacao(); return; }
      const selectedRanks = new Set([...macaoSelected].map(i => hand[i].rank));
      if (macaoSelected.size > 0 && !selectedRanks.has(card.rank)) macaoSelected.clear();
      macaoSelected.add(idx);
      // tap-to-play: gdy zaznaczona tylko ta jedna karta i nie ma innych grywalnych o tej samej figurze, zagraj od razu
      const sameRankPlayable = hand.filter((c, i) => i !== idx && c.rank === card.rank && isPlayable(c, g, pid));
      if (macaoSelected.size === 1 && sameRankPlayable.length === 0) {
        macaoPlaySelected();
        return;
      }
      renderMacao();
    };
  });

  // suit picker for Ace
  $('m-suitpicker').querySelectorAll('button').forEach(b => {
    b.onclick = () => {
      if (b.disabled) return;
      if (macaoPendingCardIndex !== null) {
        const idxs = [macaoPendingCardIndex];
        socket.emit('macao', { action: 'play', cardIndex: idxs, chosenSuit: b.dataset.suit || undefined }, res => {
          if (res?.error) { toast(res.error); }
          else { macaoPendingCardIndex = null; macaoSelected.clear(); $('m-suitpicker').classList.add('hidden'); renderMacao(); }
        });
      }
    };
  });

  function macaoPlaySelected() {
    const idxs = [...macaoSelected];
    if (!idxs.length) { toast('Wybierz karty.'); return; }
    const selectedCards = idxs.map(i => hand[i]);
    // Jack demand: walet żąda figury od 5 do 10 albo nie żąda nic (także przy kilku waletach)
    if (selectedCards.length >= 1 && selectedCards.every(c => c.rank === 'J')) {
      macaoPendingJack = idxs;
      const jp = $('m-jackpicker');
      if (jp) jp.classList.remove('hidden');
      return;
    }
    // Ace: wybór innego koloru albo brak żądania
    if (selectedCards.length === 1 && selectedCards[0].rank === 'A') {
      macaoPendingCardIndex = idxs[0];
      const aceSuit = selectedCards[0].suit;
      $('m-suitpicker').querySelectorAll('button').forEach(bt => {
        bt.disabled = (bt.dataset.suit === aceSuit);
      });
      $('m-suitpicker').classList.remove('hidden');
      return;
    }
    socket.emit('macao', { action: 'play', cardIndex: idxs }, res => {
      if (res?.error) { toast(res.error); }
      else { macaoSelected.clear(); renderMacao(); }
    });
  }
  const jp = $('m-jackpicker');
  if (jp) {
    jp.querySelectorAll('button').forEach(b => {
      b.onclick = () => {
        if (macaoPendingJack === null) return;
        const idxs = macaoPendingJack;
        const dem = b.dataset.dem || undefined;
        socket.emit('macao', { action: 'play', cardIndex: idxs, demanded: dem }, res => {
          if (res?.error) { toast(res.error); }
          else { macaoPendingJack = null; macaoSelected.clear(); jp.classList.add('hidden'); renderMacao(); }
        });
      };
    });
  }
  $('m-play').onclick = macaoPlaySelected;

  $('m-draw').onclick = () => {
    macaoSelected.clear();
    socket.emit('macao', { action: 'draw' }, res => {
      if (res?.error) toast(res.error);
      else if (res?.penalty) toast(`Karta nie pasuje — musisz wziąć wszystkie ${res.count} kart.`);
      else if (res?.skipped) toast(`4 — przerwa: tracisz ${res.count === 1 ? 'turę' : res.count + ' tur'}.`);
      renderMacao();
    });
  };
  const hasPlayable = hand.some(c => isPlayable(c, g, pid));
  const pendingOwner = g.pending && g.pending.owner === pid;
  const canDraw = pendingOwner || (g.turn === pid && !hasPlayable);
  $('m-draw').disabled = !canDraw;
  $('m-draw').textContent = (g.pending && g.pending.type === 'skip4' && g.pending.owner === pid) ? 'Strać turę (4)' : 'Dobierz kartę';

  $('m-macao').onclick = () => socket.emit('macao', { action: 'callMacao' }, () => {});
  if ($('m-report')) $('m-report').onclick = () => {
    // report first opponent with 1 card
    const target = g.players.find(id => id !== pid && g.counts[id] === 1 && !(g.macaoCalled && g.macaoCalled[id]));
    if (!target) { toast('Brak gracza do zgłoszenia.'); return; }
    socket.emit('macao', { action: 'reportMacao', target }, () => {});
  };

  const ul = $('m-scores');
    ul.innerHTML = g.players.map(id => {
    const p = S.players.find(x => x.id === id);
    const called = g.macaoCalled && g.macaoCalled[id] ? ' 📣' : '';
    const isCur = (g.turn === id);
    const cur = isCur ? ' macao-current' : '';
    return `<li data-id="${esc(id)}" class="${cur.trim()}" style="${isCur ? 'font-weight:bold' : ''}">${avatar(id)}<span class="grow">${esc(p?.name || '?')}${called}${isCur ? ' ←' : ''}</span><span class="tag">${g.counts[id]} kart</span></li>`;
  }).join('');
    if (g.winner) {
    // powiadomienie obslugiwane przez macaoEvents()
  }
  const _dk2 = $('m-deck-count'); if (_dk2) _dk2.textContent = (g.stockCount != null ? g.stockCount : 0);
  macaoAnimate(g, prevState);
}

function macaoEvents(prev, cur) {
  const g = cur?.macao; const pg = prev?.macao;
  if (!g) return;
  const nameOfId = (id) => (id === pid ? 'Ty' : (S?.players?.find(x => x.id === id)?.name || '?'));
  if (pg) {
    const prevCalled = pg.macaoCalled || {};
    const curCalled = g.macaoCalled || {};
    for (const id of (g.players || [])) {
      if (curCalled[id] && !prevCalled[id]) {
        toast(`${nameOfId(id)}: Makao!`, true);
      }
    }
    if (g.winner && (!pg.winner || pg.winner !== g.winner)) {
      toast(`${nameOfId(g.winner)}: Po Macale!`, true);
      try { if (typeof FX !== 'undefined' && FX.confetti) FX.confetti(220); } catch (e) {}
    }
  }
}
window.renderMacao = renderMacao;
window.macaoEvents = macaoEvents;