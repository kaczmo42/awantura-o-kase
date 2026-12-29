'use strict';
const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];

function makeDeck() {
  const d = [];
  for (const s of SUITS) for (const r of RANKS) d.push({ suit: s, rank: r });
  // 2 jokery
  d.push({ suit: '★', rank: 'Joker' });
  d.push({ suit: '★', rank: 'Joker' });
  return d;
}
function shuffle(a) { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }

function isOrdinary(card) {
  if (['5','6','7','8','9','10'].includes(card.rank)) return true;
  if (card.rank === 'K' && (card.suit === '♦' || card.suit === '♣')) return true;
  return false;
}
const NONFUNC_RANKS = ['5','6','7','8','9','10','K']; // K only ordinary for ♦♣ but demand allows K (treated as non-func)

function parseSuit(str) {
  if (!str) return null;
  const s = String(str).toLowerCase();
  if (s.includes('♥') || s.includes('kier')) return '♥';
  if (s.includes('♦') || s.includes('karo')) return '♦';
  if (s.includes('♠') || s.includes('pik')) return '♠';
  if (s.includes('♣') || s.includes('trefl')) return '♣';
  return null;
}
function parseRank(str) {
  if (!str) return null;
  const s = String(str).toLowerCase();
  if (s.includes('joker')) return 'Joker';
  if (s.includes('walet') || /\bj\b/.test(s)) return 'J';
  if (s.includes('dama') || /\bq\b/.test(s)) return 'Q';
  if (s.includes('król') || s.includes('krol') || /\bk\b/.test(s)) return 'K';
  if (s.includes('as') || /\ba\b/.test(s)) return 'A';
  const m = s.match(/\b(10|[2-9])\b/);
  if (m) return m[1];
  return null;
}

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
    this.pending = null; // {owner,type,draw,skip,suit,demanded,king}
    this.macaoCalled = {};
    this.winner = null;
    this.lastAction = null;
    room.macao = this;
    for (const id of this.players) {
      this.hands[id] = [];
      for (let i = 0; i < 5; i++) this.hands[id].push(this.stock.pop());
    }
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
  color(suit) { return suit; }

  nextIdx() { return (this.turnIndex + this.direction + this.players.length) % this.players.length; }
  prevIdx() { return (this.turnIndex - this.direction + this.players.length) % this.players.length; }

  playable(card, player) {
    if (this.pending && this.pending.owner === player) {
      const p = this.pending;
      if (p.type === 'draw23') {
        if (card.rank === '2') return p.rank !== '3';
        if (card.rank === '3') {
          if (p.rank === '3') return true;
          return card.suit === p.suit;
        }
        if (card.suit !== p.suit) return false;
        if (card.rank === 'K' && (card.suit === '♥' || card.suit === '♠')) return true;
        return false;
      }
      if (p.type === 'skip4') return card.rank === '4';
      if (p.type === 'king') {
        if (p.king === 'hearts') {
          if (card.rank === 'Q' && card.suit === '♥') return true;
          if (card.rank === 'K' && card.suit === '♠' && (p.draw || 5) < 10) return true;
          return false;
        }
        if (p.king === 'spades') {
          // po królu ♠ nie można bronić się damą pik — tylko król ♥ przebija karę
          if (card.rank === 'K' && card.suit === '♥' && (p.draw || 5) < 10) return true;
          return false;
        }
      }
      if (p.type === 'jackDemand') return card.rank === p.demanded || card.rank === 'J';
      return false;
    }
    if (this.players[this.turnIndex] !== player) return false;
    const top = this.top();
    if (top.rank === 'Q') return true;
    if (card.rank === 'Joker' || card.rank === 'Q') return true;
    return card.suit === this.currentSuit || card.rank === top.rank;
  }

  hasPlayable(id) {
    return this.hands[id].some(c => this.playable(c, id));
  }

  draw(by) {
    if (this.winner) return { error: 'Gra skończona.' };
    if (this.players[this.turnIndex] !== by && !(this.pending && this.pending.owner === by)) return { error: 'To nie twoja tura.' };
    // pending owner actions
    if (this.pending && this.pending.owner === by) {
      const p = this.pending;
      if (p.type === 'skip4') {
        const owner = p.owner;
        p.skip -= 1;
        if (p.skip <= 0) {
          this.pending = null;
          const idx = this.players.indexOf(owner);
          this.turnIndex = (idx >= 0 ? (idx + this.direction + this.players.length) % this.players.length : this.nextIdx());
        } else {
          const idx = this.players.indexOf(owner);
          const nextIdx = (idx >= 0 ? (idx + this.direction + this.players.length) % this.players.length : this.nextIdx());
          p.owner = this.players[nextIdx];
          this.resolveSkip4();
        }
        if (this.pending && this.pending.type === 'skip4') this.resolveSkip4();
        this.changed();
        return { skipped: true };
      }
      if (p.draw > 0) {
        const n = p.draw;
        this.pending = null;
        const hand = this.hands[by];
        for (let i = 0; i < n; i++) {
          if (this.stock.length === 0) this.reshuffle();
          if (this.stock.length) hand.push(this.stock.pop());
        }
        this.lastAction = { type: 'draw', playerId: by, count: n };
        this.turnIndex = this.nextIdx();
        this.changed();
        return { penalty: true };
      }
      if (p.type === 'jackDemand') {
        const hand = this.hands[by];
        if (this.stock.length === 0) this.reshuffle();
        if (this.stock.length) hand.push(this.stock.pop());
        this.pending = null;
        this.lastAction = { type: 'draw', playerId: by, count: 1 };
        this.turnIndex = this.nextIdx();
        this.changed();
        return {};
      }
    }
    // normal draw: only if no playable card (when no active pending for this player)
    const activePending = this.pending && this.pending.owner === by;
    if (!activePending && this.hasPlayable(by)) return { error: 'Masz kartę do wyrzucenia.' };
    const hand = this.hands[by];
    if (this.stock.length === 0) this.reshuffle();
    if (this.stock.length === 0) return { error: 'Brak kart.' };
    const drawn = this.stock.pop();
    hand.push(drawn);
    this.lastAction = { type: 'draw', playerId: by, count: 1 };
    // jeśli dobrana karta pasuje, gracz może ją od razu zagrać
    if (this.playable(drawn, by)) {
      // zostaw turę
    } else {
      this.turnIndex = this.nextIdx();
    }
    this.changed();
    return {};
  }

  play(by, cardIndices, chosenSuit, demanded, declared) {
    if (this.winner) return { error: 'Gra skończona.' };
    if (this.players[this.turnIndex] !== by && !(this.pending && this.pending.owner === by)) return { error: 'To nie twoja tura.' };
    const hand = this.hands[by];
    const indices = Array.isArray(cardIndices) ? cardIndices : [cardIndices];
    if (!indices.length) return { error: 'Nie wybrano karty.' };
    const cards = indices.map(i => hand[i]);
    if (cards.some(c => !c)) return { error: 'Nie ma takiej karty.' };
    // wielokrotne karty: muszą mieć tę samą wartość
    if (indices.length > 1) {
      const ranks = new Set(cards.map(c => c.rank));
      if (ranks.size !== 1) return { error: 'Można zagrać wiele kart tylko o tej samej wartości.' };
    }
    const firstCard = cards[0];
    const pendingOwner = this.pending && this.pending.owner === by;
    if (indices.length === 2 && !(pendingOwner && this.pending && this.pending.type === 'jackDemand')) return { error: 'Nie można zagrać dokładnie 2 kart.' };
    // grywalność: przy aktywnej karze wszystkie karty muszą być grywalne;
    // w zwykłej turze wystarczy, że pierwsza karta pasuje, reszta ma tę samą wartość
    if (pendingOwner) {
      for (const c of cards) {
        if (!this.playable(c, by)) return { error: 'Nie możesz zagrać tej karty.' };
      }
    } else {
      if (!this.playable(firstCard, by)) return { error: 'Nie możesz zagrać tej karty.' };
    }
    // validate pending defense/stack
    if (pendingOwner) {
      const p = this.pending;
      let valid = false;
      if (p.type === 'draw23' && firstCard.rank === '2' && p.rank !== '3') valid = true;
      if (p.type === 'draw23' && firstCard.rank === '3' && (p.rank === '3' || firstCard.suit === p.suit)) valid = true;
      if (p.type === 'draw23' && firstCard.rank === 'K' && (firstCard.suit === '♥' || firstCard.suit === '♠') && firstCard.suit === p.suit) valid = true;
      if (p.type === 'skip4' && firstCard.rank === '4') valid = true;
      if (p.type === 'king') {
        if (p.king === 'hearts') {
          if (firstCard.rank === 'Q' && firstCard.suit === '♥') valid = true;
          if (firstCard.rank === 'K' && firstCard.suit === '♠' && (p.draw || 5) < 10) valid = true;
        }
        if (p.king === 'spades') {
          if (firstCard.rank === 'K' && firstCard.suit === '♥' && (p.draw || 5) < 10) valid = true;
        }
      }
      if (p.type === 'jackDemand' && (firstCard.rank === p.demanded || firstCard.rank === 'J')) valid = true;
      if (!valid) {
        if (p.type === 'skip4') {
          p.skip -= 1;
          if (p.skip <= 0) this.pending = null;
          this.turnIndex = this.nextIdx();
          this.changed();
          return { skipped: true };
        }
        return { error: 'Nie możesz zagrać tej karty.' };
      }
    }

    // remove cards (sort descending to keep indices valid)
    const sortedIdx = [...indices].sort((a, b) => b - a);
    for (const i of sortedIdx) hand.splice(i, 1);
    for (const c of cards) this.discard.push(c);
    const card = cards[cards.length - 1];
    this.lastAction = { type: 'play', playerId: by, card };

    const nextPlayer = this.players[this.nextIdx()];
    const prevPlayer = this.players[this.prevIdx()];

    if (pendingOwner) {
      const p = this.pending;
      if (p.type === 'draw23' && ((card.rank === '2' && p.rank !== '3') || (card.rank === '3' && (p.rank === '3' || card.suit === p.suit)))) {
        const mult = card.rank === '2' ? 2 : 3;
        const count = cards.length;
        this.pending = { owner: nextPlayer, type: 'draw23', draw: p.draw + mult * count, suit: card.suit, rank: card.rank };
      } else if (p.type === 'draw23' && card.rank === 'K' && (card.suit === '♥' || card.suit === '♠') && card.suit === p.suit) {
        const draw = (p.draw || 0) + 5;
        if (card.suit === '♥') {
          this.pending = { owner: nextPlayer, type: 'king', king: 'hearts', draw, attacker: by };
        } else {
          this.pending = { owner: prevPlayer, type: 'king', king: 'spades', draw, attacker: by };
        }
      } else if (p.type === 'skip4' && card.rank === '4') {
        this.pending = { owner: nextPlayer, type: 'skip4', skip: p.skip + cards.length };
      } else if (p.type === 'king') {
        if (card.rank === 'Q') {
          this.pending = null;
        } else if (card.rank === 'K') {
          if ((p.draw || 5) < 10 && p.attacker) {
            const newKing = (p.king === 'hearts') ? 'spades' : 'hearts';
            this.pending = { owner: p.attacker, type: 'king', king: newKing, draw: 10, attacker: by };
          } else {
            this.pending = null;
          }
        } else {
          this.pending = null;
        }
      } else if (p.type === 'jackDemand') {
        if (card.rank === 'J') {
          const dem = demanded || '5';
          this.pending = { owner: nextPlayer, type: 'jackDemand', demanded: dem };
        } else {
          this.pending = null;
        }
      }
    } else {
      // new effect
      if (card.rank === 'J') {
        const dem = demanded || '5';
        this.pending = { owner: nextPlayer, type: 'jackDemand', demanded: dem };
        this.currentSuit = card.suit;
      } else if (card.rank === '2') {
        this.pending = { owner: nextPlayer, type: 'draw23', draw: 2 * cards.length, suit: card.suit, rank: '2' };
        this.currentSuit = card.suit;
      } else if (card.rank === '3') {
        this.pending = { owner: nextPlayer, type: 'draw23', draw: 3 * cards.length, suit: card.suit, rank: '3' };
        this.currentSuit = card.suit;
      } else if (card.rank === '4') {
        this.pending = { owner: nextPlayer, type: 'skip4', skip: cards.length };
        this.currentSuit = card.suit;
      } else if (card.rank === 'K' && card.suit === '♥') {
        this.pending = { owner: nextPlayer, type: 'king', king: 'hearts', draw: 5, attacker: by };
        this.currentSuit = card.suit;
      } else if (card.rank === 'K' && card.suit === '♠') {
        this.pending = { owner: prevPlayer, type: 'king', king: 'spades', draw: 5, attacker: by };
        this.currentSuit = card.suit;
      } else if (card.rank === 'A') {
        this.pending = null;
        this.currentSuit = chosenSuit || card.suit;
      } else if (card.rank === 'Q') {
        this.pending = null;
        this.currentSuit = card.suit;
      } else if (card.rank === 'Joker') {
        this.pending = null;
        const js = parseSuit(declared) || chosenSuit || this.currentSuit;
        this.currentSuit = js;
      } else {
        this.pending = null;
        this.currentSuit = card.suit;
      }
    }

    // for pending stack cases where currentSuit not set above (draw23/skip4 already set currentSuit? set)
    if (pendingOwner && (card.rank === '2' || card.rank === '3' || card.rank === '4')) {
      this.currentSuit = card.suit;
    }
    if (pendingOwner && (card.rank === 'K' || card.rank === 'Q')) {
      this.currentSuit = card.suit;
    }

    // Makao: jeśli została 1 karta, trzeba wywołać Makao; jeśli zagrano ostatnią bez wywołania -> kara
    if (hand.length === 1) {
      this.macaoCalled = this.macaoCalled || {};
      this.macaoCalled[by] = false;
    }
    if (hand.length === 0) {
      this.macaoCalled = this.macaoCalled || {};
      if (this.macaoCalled[by]) {
        this.winner = by;
        this.changed();
        return {};
      }
      // kara: dobranie 5 kart, brak wygranej (brak Makao)
      for (let i = 0; i < 5; i++) {
        if (this.stock.length === 0) this.reshuffle();
        if (this.stock.length) hand.push(this.stock.pop());
      }
      this.lastAction = { type: 'penalty', playerId: by, count: 5 };
      // nie wygrywa
    }

    if (this.pending && this.pending.type === 'skip4') {
      this.resolveSkip4();
    } else if (this.pending && this.pending.owner) {
      const idx = this.players.indexOf(this.pending.owner);
      if (idx >= 0) this.turnIndex = idx;
      else this.turnIndex = this.nextIdx();
    } else {
      this.turnIndex = this.nextIdx();
    }
    this.changed();
    return {};
  }

  callMacao(by) {
    if (this.winner) return { error: 'Gra skończona.' };
    if (!this.macaoCalled) this.macaoCalled = {};
    if ((this.hands[by] || []).length !== 1) return { error: 'Makao wołasz z jedną kartą.' };
    this.macaoCalled[by] = true;
    this.changed();
    return {};
  }
  reportMacao(by, target) {
    if (this.winner) return { error: 'Gra skończona.' };
    if (!this.macaoCalled) this.macaoCalled = {};
    if ((this.hands[target] || []).length !== 1) return { error: 'Gracz nie ma jednej karty.' };
    if (this.macaoCalled[target]) return { error: 'Makao zostało wywołane.' };
    // kara: 5 kart
    const hand = this.hands[target];
    for (let i = 0; i < 5; i++) {
      if (this.stock.length === 0) this.reshuffle();
      if (this.stock.length) hand.push(this.stock.pop());
    }
    this.lastAction = { type: 'penalty', playerId: target, count: 5 };
    this.changed();
    return {};
  }

  playerGone(id) {
    this.players = this.players.filter(p => p !== id);
    if (this.pending && this.pending.owner === id) this.pending = null;
    if (this.turnIndex >= this.players.length) this.turnIndex = 0;
    this.changed();
  }
  reshuffle() {
    const top = this.discard.pop();
    this.stock = shuffle(this.discard);
    this.discard = [top];
  }

  resolveSkip4() {
    const len = this.players.length;
    while (this.pending && this.pending.type === 'skip4' && this.pending.skip > 0) {
      const owner = this.pending.owner;
      const idx = this.players.indexOf(owner);
      if (idx < 0) { this.pending = null; this.turnIndex = 0; return; }
      if (this.hasPlayable(owner)) {
        this.turnIndex = idx;
        return;
      }
      // skip this player automatically
      this.pending.skip -= 1;
      if (this.pending.skip <= 0) {
        this.pending = null;
        this.turnIndex = (idx + this.direction + len) % len;
      } else {
        const nextIdx = (idx + this.direction + len) % len;
        this.pending.owner = this.players[nextIdx];
      }
    }
    if (!this.pending) return;
    if (this.pending.type === 'skip4') {
      const idx = this.players.indexOf(this.pending.owner);
      if (idx >= 0) this.turnIndex = idx;
    }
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
      pending: this.pending,
      macaoCalled: this.macaoCalled,
      pendingDraw: this.pending && this.pending.draw ? this.pending.draw : 0,
      winner: this.winner,
      lastAction: this.lastAction,
    };
  }
}

module.exports = { MacaoGame };
