'use strict';
const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];

function makeDeck() {
  const d = [];
  for (const s of SUITS) for (const r of RANKS) d.push({ suit: s, rank: r });
  return d;
}
function shuffle(a) { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }

class MacaoGame {
  constructor(room) {
    this.room = room;
    this.players = room.players.map(p => p.id);
    this.hands = {};
    this.stock = shuffle(makeDeck());
    this.discard = [];
    this.turnIndex = 0;
    this.direction = 1;
    this.currentSuit = null;
    this.pendingDraw = 0; // kary do dobrania
    this.winner = null;
    this.lastAction = null;
    room.macao = this;
    // rozdaj 5 kart
    for (const id of this.players) {
      this.hands[id] = [];
      for (let i = 0; i < 5; i++) this.hands[id].push(this.stock.pop());
    }
    // pierwsza karta na stos (nie specjalna)
    const allowedFirst = ['5','6','7','8','9','10','Q'];
    let first;
    do { first = this.stock.pop(); } while (!allowedFirst.includes(first.rank));
    this.discard.push(first);
    this.currentSuit = first.suit;
    this.changed();
  }
  changed() { this.room.changed(); }
  player(id) { return this.room.player(id); }
  nameOf(id) { return this.player(id)?.name || '?'; }

  top() { return this.discard[this.discard.length - 1]; }

  color(suit) { return (suit === '♥' || suit === '♦') ? 'red' : 'black'; }
  playable(card) {
    if (this.pendingDraw > 0) return false; // musi dobrać
    if (card.rank === 'J') return true;
    return this.color(card.suit) === this.color(this.currentSuit) || card.rank === this.top().rank;
  }

  play(by, cardIndex, chosenSuit) {
    if (this.winner) return { error: 'Gra skończona.' };
    if (this.players[this.turnIndex] !== by) return { error: 'To nie twoja tura.' };
    const hand = this.hands[by];
    const card = hand[cardIndex];
    if (!card) return { error: 'Nie ma takiej karty.' };
    if (!this.playable(card)) return { error: 'Nie możesz zagrać tej karty.' };
    // usuń z ręki
    hand.splice(cardIndex, 1);
    this.discard.push(card);
    this.lastAction = { type: 'play', playerId: by, card };

    if (card.rank === 'J') {
      this.currentSuit = chosenSuit || card.suit;
    } else {
      this.currentSuit = card.suit;
    }

    // efekty
    const nextIdx = () => (this.turnIndex + this.direction + this.players.length) % this.players.length;
    if (hand.length === 0) {
      this.winner = by;
      this.changed();
      return {};
    }
    if (card.rank === '7') {
      const ni = nextIdx();
      this.pendingDraw = 2;
      // kara: następny gracz musi dobrać 2 (ustawiamy flagę i turę przechodzi)
      this.turnIndex = ni;
    } else if (card.rank === '8') {
      // pomiń następnego
      this.turnIndex = (this.turnIndex + 2 * this.direction + this.players.length) % this.players.length;
    } else if (card.rank === 'A') {
      this.direction = -this.direction;
      this.turnIndex = nextIdx();
    } else {
      this.turnIndex = nextIdx();
    }

    // jeśli pendingDraw ustawione, następny gracz nie może grać - musi dobrać; ustawiamy pendingDraw na nim
    if (this.pendingDraw > 0) {
      // zostaw pendingDraw; gracz przy swojej turze musi dobrać
    }
    this.changed();
    return {};
  }

  hasPlayable(id) {
    return this.hands[id].some(c => this.playable(c));
  }
  draw(by) {
    if (this.winner) return { error: 'Gra skończona.' };
    if (this.pendingDraw === 0 && this.hasPlayable(by)) return { error: 'Masz kartę do wyrzucenia.' };
    if (this.players[this.turnIndex] !== by) return { error: 'To nie twoja tura.' };
    const hand = this.hands[by];
    if (this.pendingDraw > 0) {
      const n = this.pendingDraw;
      this.pendingDraw = 0;
      for (let i = 0; i < n; i++) {
        if (this.stock.length === 0) this.reshuffle();
        if (this.stock.length) hand.push(this.stock.pop());
      }
      this.lastAction = { type: 'draw', playerId: by, count: n };
      // po karze tura przechodzi
      this.turnIndex = (this.turnIndex + this.direction + this.players.length) % this.players.length;
    } else {
      // zwykłe dobranie
      if (this.stock.length === 0) this.reshuffle();
      if (this.stock.length === 0) return { error: 'Brak kart.' };
      hand.push(this.stock.pop());
      this.lastAction = { type: 'draw', playerId: by, count: 1 };
      // jeśli po dobraniu można zagrać? Uproszczenie: tura przechodzi
      this.turnIndex = (this.turnIndex + this.direction + this.players.length) % this.players.length;
    }
    this.changed();
    return {};
  }

  playerGone(id) {
    // usun gracza z listy; jeśli za mało – Room zresetuje
    this.players = this.players.filter(p => p !== id);
    if (this.turnIndex >= this.players.length) this.turnIndex = 0;
    this.changed();
  }
  reshuffle() {
    // przenieś discard (oprócz top) do stock
    const top = this.discard.pop();
    this.stock = shuffle(this.discard);
    this.discard = [top];
  }

  state(viewer) {
    const hands = {};
    for (const id of this.players) {
      hands[id] = (id === viewer) ? this.hands[id] : this.hands[id].map(() => null);
    }
    return {
      players: this.players,
      hands,
      myHand: this.hands[viewer] || [],
      counts: Object.fromEntries(this.players.map(id => [id, this.hands[id].length])),
      discardTop: this.top(),
      currentSuit: this.currentSuit,
      stockCount: this.stock.length,
      turn: this.players[this.turnIndex],
      direction: this.direction,
      pendingDraw: this.pendingDraw,
      winner: this.winner,
      lastAction: this.lastAction,
    };
  }
}

module.exports = { MacaoGame };