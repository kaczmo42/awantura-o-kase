'use strict';
function M() { return S?.macao; }

function macaoCardHtml(card, clickable) {
  if (!card) return '';
  const red = card.suit === '♥' || card.suit === '♦';
  return `<button class="macao-card ${red ? 'red' : 'black'} ${clickable ? 'playable' : ''}" data-card="${card.suit}${card.rank}">${card.rank}<span>${card.suit}</span></button>`;
}

let macaoSelected = new Set();
let macaoPendingCardIndex = null;

function color(s) { return s; }

function isPlayable(card, g, pid) {
  const top = g.discardTop;
  const pending = g.pending;
  if (pending && pending.owner === pid) {
    if (pending.type === 'draw23') return (card.rank === '2' || card.rank === '3') && card.suit === pending.suit;
    if (pending.type === 'skip4') return card.rank === '4';
    if (pending.type === 'king') {
      if (pending.king === 'hearts') {
        if (card.rank === 'Q' && card.suit === '♥') return true;
        if (card.rank === 'K' && card.suit === '♠' && (pending.draw || 5) < 10) return true;
        return false;
      }
      if (pending.king === 'spades') {
        if (card.rank === 'Q' && card.suit === '♠') return true;
        if (card.rank === 'K' && card.suit === '♥' && (pending.draw || 5) < 10) return true;
        return false;
      }
    }
    if (pending.type === 'jackDemand') return card.rank === pending.demanded || card.rank === 'J';
    return false;
  }
  if (g.turn !== pid) return false;
  if (top && top.rank === 'Q') return true;
  if (card.rank === 'Joker' || card.rank === 'Q') return true;
  return card.suit === g.currentSuit || card.rank === (top ? top.rank : '');
}

function renderMacao() {
  show('macao');
  const g = M();
  if (!g) return;
  if (g.turn !== pid && !(g.pending && g.pending.owner === pid)) macaoSelected.clear();
  $('m-code').textContent = S.code;
  const top = g.discardTop;
  $('m-discard').innerHTML = top ? macaoCardHtml(top, false) : '';
  $('m-suit').textContent = g.currentSuit || '-';
  $('m-turn').textContent = nameOf(g.turn);
  $('m-dir').textContent = g.direction === 1 ? '→' : '←';
  const hand = g.myHand || [];
  const container = $('m-hand');
  container.innerHTML = hand.map((c, i) => {
    const playable = isPlayable(c, g, pid);
    const selected = macaoSelected.has(i);
    return `<button class="macao-card ${c.suit === '♥' || c.suit === '♦' ? 'red' : 'black'} ${playable ? 'playable' : ''} ${selected ? 'selected' : ''}" data-idx="${i}">${c.rank}<span>${c.suit}</span></button>`;
  }).join('');
  container.querySelectorAll('button').forEach(btn => {
    btn.onclick = () => {
      const idx = parseInt(btn.dataset.idx, 10);
      if (macaoSelected.has(idx)) { macaoSelected.delete(idx); renderMacao(); return; }
      // wielokrotny wybór tylko dla kart o tej samej figurze
      const card = hand[idx];
      const selectedRanks = new Set([...macaoSelected].map(i => hand[i].rank));
      if (macaoSelected.size > 0 && !selectedRanks.has(card.rank)) {
        macaoSelected.clear();
      }
      macaoSelected.add(idx);
      renderMacao();
    };
  });

  // suit picker for Ace
  $('m-suitpicker').querySelectorAll('button').forEach(b => {
    btn.onclick = () => {
      if (macaoPendingCardIndex !== null) {
        const idxs = [macaoPendingCardIndex];
        socket.emit('macao', { action: 'play', cardIndex: idxs, chosenSuit: b.dataset.suit }, () => {});
        macaoPendingCardIndex = null;
        macaoSelected.clear();
        $('m-suitpicker').classList.add('hidden');
      }
    };
  });

  $('m-play').onclick = () => {
    const idxs = [...macaoSelected];
    if (!idxs.length) { toast('Wybierz karty.'); return; }
    const selectedCards = idxs.map(i => hand[i]);
    // Jack demand
    if (selectedCards.length === 1 && selectedCards[0].rank === 'J') {
      const dem = prompt('Żądaj karty (5,6,7,8,9,10,K):', '5');
      if (dem === null) return;
      socket.emit('macao', { action: 'play', cardIndex: idxs, demanded: dem.trim().toUpperCase() }, () => {});
      macaoSelected.clear();
      return;
    }
    // Ace suit picker
    if (selectedCards.length === 1 && selectedCards[0].rank === 'A') {
      macaoPendingCardIndex = idxs[0];
      $('m-suitpicker').classList.remove('hidden');
      return;
    }
    // Joker
    if (selectedCards.length === 1 && selectedCards[0].rank === 'Joker') {
      const dem = prompt('Zadeklaruj kartę (np. 5, K♥):', '5');
      socket.emit('macao', { action: 'play', cardIndex: idxs, declared: dem ? dem.trim() : '' }, () => {});
      macaoSelected.clear();
      return;
    }
    socket.emit('macao', { action: 'play', cardIndex: idxs }, () => {});
    macaoSelected.clear();
  };

  $('m-draw').onclick = () => { macaoSelected.clear(); socket.emit('macao', { action: 'draw' }, () => {}); };
  const hasPlayable = hand.some(c => isPlayable(c, g, pid));
  const pendingOwner = g.pending && g.pending.owner === pid;
  if (pendingOwner && g.pending.type === 'skip4') {
    $('m-draw').disabled = false;
  } else if (pendingOwner && (g.pending.draw > 0 || g.pending.type === 'jackDemand' || g.pending.type === 'king')) {
    $('m-draw').disabled = false;
  } else {
    $('m-draw').disabled = g.turn !== pid || hasPlayable;
  }

  $('m-macao').onclick = () => socket.emit('macao', { action: 'callMacao' }, () => {});
  $('m-report').onclick = () => {
    // report first opponent with 1 card
    const target = g.players.find(id => id !== pid && g.counts[id] === 1 && !(g.macaoCalled && g.macaoCalled[id]));
    if (!target) { toast('Brak gracza do zgłoszenia.'); return; }
    socket.emit('macao', { action: 'play', cardIndex: idxs, demanded: dem.trim().toUpperCase() }, () => {});
    socket.emit('macao', { action: 'reportMacao', target }, () => {});
  };

  const ul = $('m-scores');
  ul.innerHTML = g.players.map(id => {
    const p = S.players.find(x => x.id === id);
    const called = g.macaoCalled && g.macaoCalled[id] ? ' 📣' : '';
    return `<li>${avatar(id)}<span class="grow">${esc(p?.name || '?')}${called}</span><span class="tag">${g.counts[id]} kart</span></li>`;
  }).join('');
  if (g.winner) {
    toast(`${nameOf(g.winner)} wygrywa Macao!`, true);
  }
}

function macaoEvents(prev, cur) { return; }
window.renderMacao = renderMacao;
window.macaoEvents = macaoEvents;