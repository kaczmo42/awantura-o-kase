'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Room } = require('../game');

const wait = ms => new Promise(r => setTimeout(r, ms));
const timing = { intro: 5, open: 2000, idle: 60, max: 5000, question: 2000, box: 5, stake: 2000, finalQuestion: 2000 };
const Q = [{ category: 'Geografia', q: 'Jaka jest najdłuższa rzeka w Polsce?', a: 'Wisła', aliases: [], wrong: ['Odra', 'Warta', 'Bug'] }];
const rooms = [];
test.after(() => rooms.forEach(r => r.destroy()));

function setup(extra = {}, random = () => 0.9) {
  const room = new Room('AWAN', () => {}, { awantura: { timing, questions: Q, random } });
  room.addPlayer('A', 'Ania'); room.addPlayer('B', 'Bartek'); room.addPlayer('C', 'Celina');
  room.settings.mode = 'awantura';
  Object.assign(room.settings, extra);
  room.start('A');
  rooms.push(room);
  return room;
}

test('wpisowe 200 zł od każdego trafia do puli', async () => {
  const room = setup();
  const g = room.aw;
  assert.equal(g.pot, 600);
  assert.equal(g.balance.A, 4800);
  await wait(15);
  assert.equal(g.round.stage, 'auction');
  assert.equal(g.state().round.question, null);         // pytanie ukryte w czasie licytacji
});

test('licytacja: przebicia idą do puli, zwycięzca dostaje pytanie i pulę', async () => {
  const room = setup();
  const g = room.aw;
  await wait(15);
  assert.ok(g.bid('A', 150).error);                      // nie co 100
  g.bid('A', 300);
  assert.ok(g.bid('B', 300).error);                      // trzeba przebić
  g.bid('B', 500);
  g.bid('A', 700);                                       // A dopłaca 400
  assert.equal(g.balance.A, 4800 - 700);
  assert.equal(g.balance.B, 4800 - 500);
  assert.equal(g.pot, 600 + 700 + 500);
  await wait(120);                                       // 6 s bez przebicia (w teście 60 ms)
  assert.equal(g.round.stage, 'question');
  assert.equal(g.round.winnerId, 'A');
  assert.ok(g.state().round.question);
  assert.ok(g.answer('B', 'Wisła').error);               // tylko zwycięzca odpowiada
  g.answer('A', 'wisla');
  assert.equal(g.round.answer.correct, true);
  assert.equal(g.balance.A, 4100 + 1800);
  assert.equal(g.pot, 0);
  assert.equal(room.publicState().players.find(p => p.id === 'A').score, 5900);
});

test('zła odpowiedź = kumulacja; podpowiedź kosztuje i daje 4 warianty', async () => {
  const room = setup();
  const g = room.aw;
  await wait(15);
  g.bid('C', 1000);
  await wait(120);
  const price = g.round.hintPrice;
  assert.equal(price, Math.max(300, Math.round(1600 * 0.25 / 100) * 100));
  g.buyHint('C');
  assert.equal(g.balance.C, 4800 - 1000 - price);
  assert.equal(g.state().round.hint.options.length, 4);
  g.answer('C', 'Odra');
  assert.equal(g.round.answer.correct, false);
  assert.equal(g.pot, 1600);                             // pula zostaje
  g.next('A');
  assert.equal(g.pot, 1600 + 600);                       // + nowe wpisowe
});

test('va banque: cała kasa do puli, licytacja kończy się, gdy nikt nie przebije', async () => {
  const room = setup();
  const g = room.aw;
  await wait(15);
  g.balance.B = 3000; g.balance.C = 3000;                // pozostali mają mniej
  g.vabanque('A');
  assert.equal(g.balance.A, 0);
  assert.equal(g.round.high.amount, 4800);
  await wait(1300);
  assert.equal(g.round.stage, 'question');
});

test('finał va banque dla lidera', async () => {
  const room = setup({ awRounds: 2 });
  const g = room.aw;
  await wait(15);
  g.bid('A', 100); await wait(120); g.answer('A', 'Wisła');
  g.next('A'); await wait(15);
  g.bid('B', 100); await wait(120); g.answer('B', 'Bug');
  g.next('A');
  assert.ok(g.final);
  assert.equal(g.final.playerId, 'A');
  await wait(15);
  assert.ok(g.setStake('A', 999999).error);
  const before = g.balance.A;
  g.setStake('A', 1000);
  g.finalAnswer('A', 'Wisła');
  assert.equal(g.balance.A, before + 1000);
  g.finish('A');
  assert.equal(room.phase, 'gameover');
});

test('czarna skrzynka zamiast pytania', async () => {
  let n = 0;
  // runda 2: losowanie skrzynki (0.01 < 0.15), potem nagroda „CAŁA PULA” (ostatnia na liście)
  const seq = [0.01, 0.999];
  const room = setup({}, () => (n < 1 ? (n++, 0.9) : seq.shift() ?? 0.5));
  const g = room.aw;
  await wait(15);
  g.bid('A', 100); await wait(120); g.answer('A', 'Odra');   // kumulacja
  const pot = g.pot;
  g.next('A');
  assert.equal(g.round.box, true);
  await wait(15);
  g.bid('B', 200); await wait(150);
  assert.equal(g.round.stage, 'result');
  assert.equal(g.round.prize, 'CAŁA PULA');
  assert.equal(g.pot, 0);
  assert.equal(g.round.won, pot + 600 + 200);
});
