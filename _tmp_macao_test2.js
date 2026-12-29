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
const K = s => C('K', s);
let fails = 0;
function ok(cond, msg) { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) fails++; }

// 2♠ na 5♠ -> b przykrywa 2♥ (inny kolor), kara 4 na c
let g = mk({ a: [C('2', '♠'), C('9', '♥')], b: [C('2', '♥'), C('7', '♣')], c: [C('2', '♦'), C('3', '♥'), C('6', '♣')] }, C('5', '♠'), '♠');
ok(!g.play('a', [0]).error, 'a gra 2♠');
ok(g.pending && g.pending.owner === 'b' && g.pending.draw === 2 && g.pending.suit === '♠', 'kara 2 na b, kolor ♠');
ok(g.playable(C('2', '♥'), 'b') === true, 'b: 2♥ (inny kolor) jest playable');
ok(g.playable(C('3', '♣'), 'b') === false, 'b: 3♣ (inny kolor) nie jest playable');
ok(!g.play('b', [0]).error, 'b gra 2♥');
ok(g.pending && g.pending.owner === 'c' && g.pending.draw === 4 && g.pending.suit === '♥' && g.pending.rank === '2', 'kara 4 na c, stos ♥');
ok(g.playable(C('2', '♦'), 'c') === true, 'c: 2♦ jest playable');
ok(g.playable(C('3', '♥'), 'c') === true, 'c: 3♥ (kolor stosu) jest playable');
ok(!g.play('c', [0]).error, 'c gra 2♦');
ok(g.pending && g.pending.owner === 'a' && g.pending.draw === 6 && g.pending.suit === '♦', 'kara 6 na a, stos ♦');

// bez obrony: b bierze 2
g = mk({ a: [C('2', '♠'), C('9', '♥')], b: [C('7', '♣'), C('8', '♣')], c: [C('6', '♣')] }, C('5', '♠'), '♠');
g.play('a', [0]);
const before = g.hands.b.length;
const r = g.draw('b');
ok(!r.error && g.hands.b.length === before + 2 && g.pending === null, 'b bez obrony bierze 2 karty ' + JSON.stringify(r));

// 3♦ na stosie: 2 nadal nie może przykryć 3
g = mk({ a: [C('3', '♦'), C('9', '♥')], b: [C('2', '♠'), C('3', '♣'), C('4', '♠')], c: [C('6', '♣')] }, C('5', '♦'), '♦');
g.play('a', [0]);
ok(g.playable(C('3', '♣'), 'b') === true, 'b: 3♣ (inny kolor) jest playable po 3♦');
ok(g.playable(C('2', '♠'), 'b') === false, 'b: 2♠ nie jest playable po 3♦');

// K♥ na stosie 2♠ (ten sam kolor) — bez zmian: kara 2+5
g = mk({ a: [C('2', '♠'), C('9', '♥')], b: [C('K', '♠'), C('7', '♣')], c: [C('6', '♣')] }, C('5', '♠'), '♠');
g.play('a', [0]);
ok(g.playable(C('K', '♠'), 'b') === true, 'b: K♠ na 2♠ (ten sam kolor) playable');
ok(!g.play('b', [0]).error, 'b gra K♠');
ok(g.pending && g.pending.type === 'king' && g.pending.king === 'spades' && g.pending.draw === 7, 'K♠: kara 2+5=7, właściciel poprzedni gracz');

console.log(fails ? ('FAILS: ' + fails) : 'ALL OK');
process.exit(fails ? 1 : 0);
