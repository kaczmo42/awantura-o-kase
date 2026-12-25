'use strict';
function M() { return S?.macao; }

function macaoCardHtml(card, clickable) {
  if (!card) return '';
  const red = card.suit === '♥' || card.suit === '♦';
  return `<button class="macao-card ${red ? 'red' : 'black'} ${clickable ? 'playable' : ''}" data-card="${card.suit}${card.rank}">${card.rank}<span>${card.suit}</span></button>`;
}

let macaoPendingCardIndex = null;

function renderMacao() {
  show('macao');
  const g = M();
  if (!g) return;
  $('m-code').textContent = S.code;
  // discard top
  const top = g.discardTop;
  $('m-discard').innerHTML = top ? macaoCardHtml(top, false) : '';
  $('m-suit').textContent = g.currentSuit || '-';
  $('m-turn').textContent = nameOf(g.turn);
  $('m-dir').textContent = g.direction === 1 ? '→' : '←';
  // hand
  const hand = g.myHand || [];
  const container = $('m-hand');
  container.innerHTML = hand.map((c, i) => {
    const color = s => (s === '♥' || s === '♦') ? 'red' : 'black';
    const playable = g.turn === pid && (g.pendingDraw > 0 ? false : (c.rank === 'J' || color(c.suit) === color(g.currentSuit) || c.rank === top.rank));
    return `<button class="macao-card ${c.suit === '♥' || c.suit === '♦' ? 'red' : 'black'} ${playable ? 'playable' : ''}" data-idx="${i}">${c.rank}<span>${c.suit}</span></button>`;
  }).join('');
  container.querySelectorAll('button').forEach(btn => {
    btn.onclick = () => {
      const idx = parseInt(btn.dataset.idx, 10);
      const card = hand[idx];
      if (card && card.rank === 'J') {
        macaoPendingCardIndex = idx;
        $('m-suitpicker').classList.remove('hidden');
      } else {
        socket.emit('macao', { action: 'play', cardIndex: idx }, () => {});
      }
    };
  });
  // suit picker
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
  const myHand = g.myHand || [];
  const color = s => (s === '♥' || s === '♦') ? 'red' : 'black';
  const hasPlayable = myHand.some(c => c.rank === 'J' || color(c.suit) === color(g.currentSuit) || c.rank === top.rank);
  $('m-draw').disabled = g.turn !== pid || (g.pendingDraw === 0 && hasPlayable);
  // scores
  const ul = $('m-scores');
  ul.innerHTML = g.players.map(id => {
    const p = S.players.find(x => x.id === id);
    return `<li>${avatar(id)}<span class="grow">${esc(p?.name || '?')}</span><span class="tag">${g.counts[id]} kart</span></li>`;
  }).join('');
  // winner
  if (g.winner) {
    toast(`${nameOf(g.winner)} wygrywa Macao!`, true);
  }
}

function macaoEvents(prev, cur) {
  // minimal: re-render handled by render()
  return;
}
window.renderMacao = renderMacao;
window.macaoEvents = macaoEvents;