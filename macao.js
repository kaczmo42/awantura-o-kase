'use strict';
const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];

function makeDeck() {
  const d = [];
  for (const s of SUITS) for (const r of RANKS) d.push({ suit: s, rank: r });
  return d;
}
function shuffle(a) { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }

function isOrdinary(card) {
  if (['5','6','7','8','9','10'].includes(card.rank)) return true;
  if (card.rank === 'K' && (card.suit === '♦' || card.suit === '♣')) return true;
  return false;
}
const NONFUNC_RANKS = ['5','6','7','8','9','10','K'];
const JACK_DEMANDS = ['5','6','7','8','9','10'];
function normDemand(d) {
  if (d === null || d === undefined) return null;
  const s = String(d).trim().toUpperCase();
  return JACK_DEMANDS.includes(s) ? s : null;
}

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
    // przy większej liczbie graczy gramy dwiema taliami
    const decks = this.players.length >= 5 ? 2 : 1;
    const all = [];
    for (let d = 0; d < decks; d++) all.push(...makeDeck());
    this.stock = shuffle(all);
    this.discard = [];
    this.turnIndex = 0;
    this.direction = 1;
    this.currentSuit = null;
    this.pending = null; // {owner,type,draw,skip,suit,demanded,king,startedBy,rank}
    this.macaoCalled = {};
    this.finished = [];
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
        // 2 można przykryć inną 2 w dowolnym kolorze (kara się sumuje)
        if (card.rank === '2') return p.rank !== '3';
        // 3 można przykryć inną 3 w dowolnym kolorze
        if (card.rank === '3') {
          if (p.rank === '3') return true;
          // eskalacja 2 -> 3 tylko w tym samym kolorze
          return card.suit === p.suit;
        }
        if (card.suit !== p.suit) return false;
        // król♥/król♠ dokłada się do kary 2/3, gdy ma ten sam znaczek
        if (card.rank === 'K' && (card.suit === '♥' || card.suit === '♠')) return true;
        return false;
      }
      if (p.type === 'skip4') return card.rank === '4';
      if (p.type === 'king') {
        if (p.king === 'hearts') {
          if (card.rank === 'Q' && card.suit === '♥') return true;
          if (card.rank === 'K' && card.suit === '♦') return true;
          if (card.rank === 'K' && card.suit === '♠') return true; // obrona K♥
          return false;
        }
        if (p.king === 'spades') {
          // po królu ♠ nie można bronić się damą pik — tylko król ♥ przebija karę
          if (card.rank === 'K' && card.suit === '♥') return true; // obrona K♠
          return false;
        }
      }
      if (p.type === 'jackDemand') return card.rank === p.demanded || card.rank === 'J';
      if (p.type === 'suitDemand') return card.suit === p.suit;
      return false;
    }
    if (this.players[this.turnIndex] !== player) return false;
    const top = this.top();
    const refSuit = this.currentSuit || (top && top.suit);
    if (card.rank === 'J') {
      if (refSuit && card.suit === refSuit) return true;
    }
    return (!!refSuit && card.suit === refSuit) || card.rank === (top ? top.rank : '');
  }

  hasPlayable(id) {
    return this.hands[id].some(c => this.playable(c, id));
  }

  skipAndResolve(by) {
    const p = this.pending;
    if (p.skip <= 1) {
      this.pending = null;
    } else {
      this.pending = { owner: by, type: 'skip4', skip: p.skip - 1 };
    }
    this.lastAction = { type: 'skip', playerId: by, skipped: [by], count: 1 };
    this.turnIndex = this.nextIdx();
    this.changed();
    return { skipped: true, count: 1, skipped: [by] };
  }

  draw(by) {
    if (this.winner) return { error: 'Gra skończona.' };
    if (this.players[this.turnIndex] !== by && !(this.pending && this.pending.owner === by)) return { error: 'To nie twoja tura.' };
    if (this.pending && this.pending.owner === by) {
      const p = this.pending;
      if (p.type === 'skip4') {
        return this.skipAndResolve(by);
      }
      if (p.type === 'king' && p.draw > 0) {
        const hand = this.hands[by];
        const drawOne = () => {
          if (this.stock.length === 0) this.reshuffle();
          if (!this.stock.length) return null;
          const c = this.stock.pop();
          hand.push(c);
          return c;
        };
        const takeRest = () => {
          let drawn = p.firstCard ? 1 : 0;
          for (let i = 1; i < p.draw; i++) { if (drawOne()) drawn++; }
          this.pending = null;
          this.lastAction = { type: 'draw', playerId: by, count: drawn };
          this.turnIndex = this.nextIdx();
          this.changed();
          return { penalty: true, count: p.draw };
        };
        if (!p.firstCard) {
          const c = drawOne();
          if (c) p.firstCard = c;
          if (c && this.playable(c, by)) {
            this.lastAction = { type: 'draw', playerId: by, count: 1 };
            this.changed();
            return { firstFits: true };
          }
          return takeRest();
        }
        return takeRest();
      }
      if (p.draw > 0) {
        const n = p.draw;
        const hand = this.hands[by];
        let drawn = 0;
        for (let i = 0; i < n; i++) {
          if (this.stock.length === 0) this.reshuffle();
          if (!this.stock.length) break;
          hand.push(this.stock.pop());
          drawn++;
        }
        this.pending = null;
        this.lastAction = { type: 'draw', playerId: by, count: drawn };
        this.turnIndex = this.nextIdx();
        this.changed();
        return {};
      }
      if (p.type === 'jackDemand') {
        const hand = this.hands[by];
        if (this.stock.length === 0) this.reshuffle();
        if (this.stock.length) hand.push(this.stock.pop());
        if (p.startedBy && by === p.startedBy) {
          this.pending = null;
        } else {
          const nextOwner = this.players[this.nextIdx()];
          this.pending = { owner: nextOwner, type: 'jackDemand', demanded: p.demanded, startedBy: p.startedBy || by };
        }
        this.lastAction = { type: 'draw', playerId: by, count: 1 };
        this.turnIndex = this.nextIdx();
        this.changed();
        return {};
      }
      if (p.type === 'suitDemand') {
        const hand = this.hands[by];
        if (this.stock.length === 0) this.reshuffle();
        if (this.stock.length) hand.push(this.stock.pop());
        if (p.startedBy && by === p.startedBy) {
          this.pending = null;
        } else {
          const nextOwner = this.players[this.nextIdx()];
          this.pending = { owner: nextOwner, type: 'suitDemand', suit: p.suit, startedBy: p.startedBy || by };
        }
        this.lastAction = { type: 'draw', playerId: by, count: 1 };
        this.turnIndex = this.nextIdx();
        this.changed();
        return {};
      }
    }
    const activePending = this.pending && this.pending.owner === by;
    if (!activePending && this.hasPlayable(by)) return { error: 'Masz kartę do wyrzucenia.' };
    const hand = this.hands[by];
    if (this.stock.length === 0) this.reshuffle();
    if (this.stock.length === 0) return { error: 'Brak kart.' };
    const drawn = this.stock.pop();
    hand.push(drawn);
    this.lastAction = { type: 'draw', playerId: by, count: 1 };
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
    if (indices.length > 1) {
      const ranks = new Set(cards.map(c => c.rank));
      if (ranks.size !== 1) return { error: 'Można zagrać wiele kart tylko o tej samej wartości.' };
    }
    const firstCard = cards[0];
    const pendingOwner = this.pending && this.pending.owner === by;
    // nie można zagrać dokładnie 2 kart (wyjątek: odpowiedź na żądanie waleta — można rzucić 1, 2, 3, ... kart)
    if (indices.length === 2 && !(pendingOwner && this.pending.type === 'jackDemand')) return { error: 'Nie można zagrać dokładnie 2 kart.' };
    if (!pendingOwner && firstCard.rank === 'A') {
      const chosen = parseSuit(chosenSuit);
      if (chosen && chosen === firstCard.suit) return { error: 'Musisz wybrać inny kolor niż kolor Asa albo „Bez żądania”.' };
    }
    if (pendingOwner) {
      for (const c of cards) {
        if (!this.playable(c, by)) return { error: 'Nie możesz zagrać tej karty.' };
      }
    } else {
      if (!this.playable(firstCard, by)) return { error: 'Nie możesz zagrać tej karty.' };
    }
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
          if (firstCard.rank === 'K' && firstCard.suit === '♦') valid = true;
          if (firstCard.rank === 'K' && firstCard.suit === '♠') valid = true;
        }
        if (p.king === 'spades') {
          if (firstCard.rank === 'K' && firstCard.suit === '♥') valid = true;
        }
      }
      if (p.type === 'jackDemand' && (firstCard.rank === p.demanded || firstCard.rank === 'J')) valid = true;
      if (p.type === 'suitDemand' && firstCard.suit === p.suit) valid = true;
      if (!valid) {
        if (p.type === 'skip4') {
          return this.skipAndResolve(by);
        }
        return { error: 'Nie możesz zagrać tej karty.' };
      }
    }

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
      } else if (p.type === 'draw23' && card.rank === 'K' && card.suit === '♥' && card.suit === p.suit) {
        this.pending = { owner: nextPlayer, type: 'king', king: 'hearts', draw: p.draw + 5, attacker: by };
      } else if (p.type === 'draw23' && card.rank === 'K' && card.suit === '♠' && card.suit === p.suit) {
        this.pending = { owner: prevPlayer, type: 'king', king: 'spades', draw: p.draw + 5, attacker: by };
      } else if (p.type === 'skip4' && card.rank === '4') {
        this.pending = { owner: nextPlayer, type: 'skip4', skip: p.skip * 2 };
      } else if (p.type === 'king') {
        if (card.rank === 'Q') {
          this.pending = null;
        } else if (p.king === 'hearts' && card.rank === 'K' && card.suit === '♦') {
          this.pending = null;
        } else if (p.king === 'hearts' && card.rank === 'K' && card.suit === '♠') {
          this.pending = { owner: prevPlayer, type: 'king', king: 'spades', draw: p.draw, attacker: by };
        } else if (p.king === 'spades' && card.rank === 'K' && card.suit === '♥' && (p.draw || 5) < 10) {
          this.pending = { owner: p.attacker, type: 'king', king: 'hearts', draw: 10, attacker: by };
        } else {
          this.pending = null;
        }
      } else if (p.type === 'jackDemand') {
        if (card.rank === 'J') {
          const dem = normDemand(demanded);
          if (dem) {
            this.pending = { owner: nextPlayer, type: 'jackDemand', demanded: dem, startedBy: by };
            this.currentSuit = card.suit;
          } else {
            this.pending = null;
            this.currentSuit = card.suit;
          }
        } else {
          // żądana figura zagrana: łańcuch do żądającego
          if (by === p.startedBy) {
            this.pending = null;
          } else {
            this.pending = { owner: nextPlayer, type: 'jackDemand', demanded: p.demanded, startedBy: p.startedBy };
          }
          this.currentSuit = card.suit;
        }
      } else if (p.type === 'suitDemand') {
        if (by === p.startedBy) {
          this.pending = null;
        } else {
          this.pending = { owner: nextPlayer, type: 'suitDemand', suit: p.suit, startedBy: p.startedBy };
        }
        this.currentSuit = card.suit;
      }
    } else {
      if (card.rank === 'J') {
        const dem = normDemand(demanded);
        if (dem) {
          this.pending = { owner: nextPlayer, type: 'jackDemand', demanded: dem, startedBy: by };
          this.currentSuit = card.suit;
        } else {
          this.pending = null;
          this.currentSuit = card.suit;
        }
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
        const chosen = parseSuit(chosenSuit);
        if (chosen && chosen !== card.suit) {
          this.pending = { owner: nextPlayer, type: 'suitDemand', suit: chosen, startedBy: by };
          this.currentSuit = chosen;
        } else {
          this.pending = null;
          this.currentSuit = card.suit;
        }
      } else if (card.rank === 'Q') {
        this.pending = null;
        this.currentSuit = card.suit;
      } else {
        this.pending = null;
        this.currentSuit = card.suit;
      }
    }

    if (pendingOwner && (card.rank === '2' || card.rank === '3' || card.rank === '4')) {
      this.currentSuit = card.suit;
    }
    if (pendingOwner && (card.rank === 'K' || card.rank === 'Q')) {
      this.currentSuit = card.suit;
    }

    if (hand.length === 1) {
      this.macaoCalled = this.macaoCalled || {};
      this.macaoCalled[by] = false;
    }
    if (hand.length === 0) {
      this.macaoCalled = this.macaoCalled || {};
      if (this.macaoCalled[by]) {
        // gracz kończy: usuwamy go z aktywnych, pozostali grają dalej
        if (!this.finished) this.finished = [];
        if (!this.finished.includes(by)) this.finished.push(by);
        const oldIndex = this.players.indexOf(by);
        let nextId = null;
        if (oldIndex >= 0 && this.players.length > 1) {
          const ni = (oldIndex + this.direction + this.players.length) % this.players.length;
          if (this.players[ni] !== by) nextId = this.players[ni];
        }
        if (this.pending && this.pending.owner === by) this.pending = null;
        this.players = this.players.filter(p => p !== by);
        if (this.players.length <= 1) {
          if (!this.winner) this.winner = this.finished[0] || by;
        }
        if (this.pending && this.pending.owner) {
          const idx = this.players.indexOf(this.pending.owner);
          this.turnIndex = idx >= 0 ? idx : 0;
        } else if (nextId && this.players.includes(nextId)) {
          this.turnIndex = this.players.indexOf(nextId);
        } else if (this.players.length > 0) {
          this.turnIndex = 0;
        }
        this.changed();
        return {};
      }
      for (let i = 0; i < 5; i++) {
        if (this.stock.length === 0) this.reshuffle();
        if (this.stock.length) hand.push(this.stock.pop());
      }
      this.lastAction = { type: 'penalty', playerId: by, count: 5 };
    }

    if (this.pending && this.pending.owner) {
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
      finished: this.finished,
      macaoCalled: this.macaoCalled,
      pendingDraw: this.pending && this.pending.draw ? this.pending.draw : 0,
      winner: this.winner,
      lastAction: this.lastAction,
    };
  }
}

module.exports = { MacaoGame };
