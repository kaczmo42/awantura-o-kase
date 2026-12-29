const { MacaoGame } = require('./macao');
function mk(hands, top, suit) {
  const room = {
    players: ['a', 'b', 'c'].map(id => ({ id, name: id })),
    changed() {},
    player(id) { return this.players.find(p => p.id === id); },
  };
  const g = new MacaoGame(room);
  g.players = ['a', 'b', 'c'];
  g.hands = hands;
  g.discard = [top];
  g.currentSuit = suit;
  g.turnIndex = 0;
  g.pending = null;
  return g;
}
const C = (rank, suit) => ({ rank, suit });
const K = s => C('K', s), Q = s => C('Q', s), J = s => C('J', s);
let fails = 0;
function ok(cond, msg) { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) fails++; }

// 1) K♠ -> defender c; Q♠ nie broni, K♥ broni (10 kart dla a)
let g = mk({ a: [K('♠'), C('5', '♥')], b: [C('5', '♣')], c: [Q('♠'), K('♥'), C('6', '♥')] }, C('5', '♠'), '♠');
ok(!g.play('a', [0]).error, 'a gra K♠');
ok(g.pending && g.pending.king === 'spades' && g.pending.owner === 'c' && g.pending.draw === 5, 'kara 5 kart na c');
ok(g.playable(Q('♠'), 'c') === false, 'Q♠ nie jest playable po K♠');
ok(g.playable(K('♥'), 'c') === true, 'K♥ jest playable po K♠');
ok(!!g.play('c', [0]).error, 'c nie może zagrać Q♠');
ok(g.pending && g.pending.owner === 'c' && g.pending.draw === 5, 'kara nadal na c');
ok(!g.play('c', [1]).error, 'c gra K♥');
ok(g.pending && g.pending.king === 'hearts' && g.pending.owner === 'a' && g.pending.draw === 10, 'po K♥ kara 10 na a');

// 1b) bez obrony: c dobiera 5
g = mk({ a: [K('♠'), C('5', '♥')], b: [C('5', '♣')], c: [Q('♠'), C('6', '♥')] }, C('5', '♠'), '♠');
g.play('a', [0]);
const before = g.hands.c.length;
const dr = g.draw('c');
ok(dr.penalty === true && g.hands.c.length === before + 5 && g.pending === null, 'c bez obrony dobiera 5 kart');

// 2) żądanie J: można rzucić 1, 2, 3, 4, 5 kart żądanej wartości
for (const n of [1, 2, 3, 4, 5]) {
  const sevens = [];
  for (let i = 0; i < n; i++) sevens.push(C('7', ['♦', '♥', '♣', '♠', '♦'][i]));
  const bHand = sevens.concat([C('2', '♣')]);
  g = mk({ a: [J('♠'), C('5', '♥')], b: bHand, c: [C('6', '♥')] }, C('5', '♠'), '♠');
  g.play('a', [0], undefined, '7');
  const idxs = sevens.map((_, i) => i);
  const cntBefore = g.hands.b.length;
  const r = g.play('b', idxs);
  ok(!r.error && g.hands.b.length === cntBefore - n, 'żądanie J: b rzuca ' + n + ' kart (7) ' + (r.error || ''));
}

// 3) zwykła tura: dokładnie 2 karty nadal zabronione
g = mk({ a: [C('5', '♠'), C('5', '♥'), C('9', '♣')], b: [C('5', '♣')], c: [C('6', '♥')] }, C('5', '♦'), '♦');
let r3 = g.play('a', [0, 1]);
ok(!!r3.error && /dokładnie 2/.test(r3.error), 'zwykła tura: 2 karty zabronione');

console.log(fails ? ('FAILS: ' + fails) : 'ALL OK');
process.exit(fails ? 1 : 0);
