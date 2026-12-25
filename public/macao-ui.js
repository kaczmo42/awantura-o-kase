'use strict';
function M() { return S?.macao; }

function macaoCardHtml(card, clickable) {
  if (!card) return '';
  const red = card.suit === '♥' || card.suit === '♦';
  return `<button class="macao-card ${red ? 'red' : 'black'} ${clickable ? 'playable' : ''}" data-card="${card.suit}${card.rank}">${card.rank}<span>${card.suit}</span></button>`;
}

let macaoPendingCardIndex = null;
let macaoPendingDemanded = false;

function color(s) { return (s === '♥' || s === '♦') ? 'red' : 'black'; }

function isPlayable(card, g, pid) {
  const top = g.discardTop;
  const pending = g.pending;
  if (pending && pending.owner === pid) {
    if (pending.type === 'draw23') return (card.rank === '2' || card.rank === '3') && card.suit === pending.suit;
    if (pending.type === 'skip4') return card.rank === '4';
    if (pending.type === 'king') {
      if (pending.king === 'hearts') return (card.rank === 'K' && card.suit === '♠') || (card.rank === 'Q' && card.suit === '♥');
      if (pending.king === 'spades') return (card.rank === 'K' && card.suit === '♥') || (card.rank === 'Q' && card.suit === '♠');
    }
    if (pending.type === 'jackDemand') return card.rank === pending.demanded || card.rank === 'J';
    return false;
  }
  if (g.turn !== pid) return false;
  if (top && top.rank === 'Q') return true;
  if (card.rank === 'J' || card.rank === 'Joker') return true;
  return color(card.suit) === color(g.currentSuit) || card.rank === (top ? top.rank : '');
}

function renderMacao() {
  show('macao');
  const g = M();
  if (!g) return;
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
    return `<button class="macao-card ${c.suit === '♥' || c.suit === '♦' ? 'red' : 'black'} ${playable ? 'playable' : ''}" data-idx="${i}">${c.rank}<span>${c.suit}</span></button>`;
  }).join('');
  container.querySelectorAll('button').forEach(btn => {
    btn.onclick = () => {
      const idx = parseInt(btn.dataset.idx, 10);
      const card = hand[idx];
      if (!card) return;
      if (card.rank === 'J') {
        const dem = prompt('Żądaj karty (5,6,7,8,9,10,K):', '5');
        if (dem === null) return;
        socket.emit('macao', { action: 'play', cardIndex: idx, demanded: dem.trim().toUpperCase() }, () => {});
        return;
      }
      if (card.rank === 'A') {
        macaoPendingCardIndex = idx;
        $('m-suitpicker').classList.remove('hidden');
        return;
      }
      if (card.rank === 'Joker') {
        const dem = prompt('Zadeklaruj kartę (np. 5, K♥):', '5');
        socket.emit('macao', { action: 'play', cardIndex: idx, declared: dem ? dem.trim() : '', chosenSuit: null }, () => {});
        return;
      }
      socket.emit('macao', { action: 'play', cardIndex: idx }, () => {});
    };
  });
  // suit picker for Ace (and maybe chosen suit)
  $('m-suitpicker').querySelectorAll('button').forEach(b => {
    b.onclick = () => {
      if (macaoPendingCardIndex !== null) {
        socket.emit('macao', { action: 'play', cardIndex: macaoPendingCardIndex, chosenSuit: b.dataset.suit }, () => {});
        macaoPendingCardIndex = null;
        $('m-suitpicker').classList.add('hidden');
      }
    };
  });
  // draw button
  $('m-draw').onclick = () => socket.emit('macao', { action: 'draw' }, () => {});
  const hasPlayable = hand.some(c => isPlayable(c, g, pid));
  const pendingOwner = g.pending && g.pending.owner === pid;
  if (pendingOwner && g.pending.type === 'skip4') {
    $('m-draw').disabled = true;
  } else if (pendingOwner && (g.pending.draw > 0 || g.pending.type === 'jackDemand' || g.pending.type === 'king')) {
    $('m-draw').disabled = false;
  } else {
    $('m-draw').disabled = g.turn !== pid || hasPlayable;
  }
  // scores
  const ul = $('m-scores');
  ul.innerHTML = g.players.map(id => {
    const p = S.players.find(x => x.id === id);
    return `<li>${avatar(id)}<span class="grow">${esc(p?.name || '?')}</span><span class="tag">${g.counts[id]} kart</span></li>`;
  }).join('');
  if (g.winner) {
    toast(`${nameOf(g.winner)} wygrywa Macao!`, true);
  }
}

function macaoEvents(prev, cur) { return; }
window.renderMacao = renderMacao;
window.macaoEvents = macaoEvents;