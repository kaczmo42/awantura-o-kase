'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Room } = require('../game');
const { layout, SEGMENTS } = require('../wheel');

const wait = ms => new Promise(r => setTimeout(r, ms));
const timing = { intro: 5, spin: 10, decide: 2000, letter: 2000, solve: 2000, pause: 5, finalPick: 2000, finalSolve: 2000 };
const rooms = [];
test.after(() => rooms.forEach(r => r.destroy()));

// wymusza pole koła o danej wartości
function forceSegment(value) {
  const idx = SEGMENTS.indexOf(value);
  const orig = Math.random;
  let calls = 0;
  Math.random = () => (calls++ === 0 ? (idx + 0.5) / SEGMENTS.length : 0.5);
  return () => { Math.random = orig; };
}
async function spinTo(room, id, value) {
  const restore = forceSegment(value);
  const res = room.wheel.spin(id);
  restore();
  await wait(20);
  return res;
}

function setup(puzzle = 'ALA MA KOTA', extra = {}) {
  const room = new Room('KOLO', () => {}, { wheel: { timing, puzzles: [{ category: 'Test', text: puzzle }] } });
  room.addPlayer('A', 'Ania'); room.addPlayer('B', 'Bartek');
  room.settings.mode = 'wheel';
  Object.assign(room.settings, extra);
  room.start('A');
  rooms.push(room);
  return room;
}

test('układ tablicy 4×14', () => {
  const g = layout('NIE MA TEGO ZŁEGO CO BY NA DOBRE NIE WYSZŁO');
  assert.equal(g.length, 4);
  assert.ok(g.every(r => r.length === 14));
  assert.equal(layout('X'.repeat(15)), null);
  const all = require('../data/puzzles.json');
  assert.ok(all.every(p => layout(p.text)), 'każde hasło mieści się na tablicy');
});

test('spółgłoska: kwota × liczba wystąpień, gracz gra dalej', async () => {
  const room = setup();
  await wait(15);
  const w = room.wheel;
  assert.equal(w.round.turn, 'A');
  await spinTo(room, 'A', 300);
  assert.equal(w.round.stage, 'letter');
  assert.ok(w.letter('A', 'A').error);                       // samogłoska po kręceniu – nie
  w.letter('A', 'K');                                         // 1× K
  assert.equal(w.round.money.A, 300);
  assert.equal(w.round.turn, 'A');
  assert.equal(w.round.stage, 'decide');
  // stan nie zdradza zakrytych liter
  const flat = w.state().round.board.flat();
  assert.ok(flat.includes('K') && !flat.includes('L') && !flat.includes('T'));
});

test('brak litery = tura przechodzi; BANKRUT zeruje; STOP oddaje turę', async () => {
  const room = setup();
  await wait(15);
  const w = room.wheel;
  await spinTo(room, 'A', 500);
  w.letter('A', 'M');                                         // 500
  await spinTo(room, 'A', 400);
  w.letter('A', 'Z');                                         // brak Z
  await wait(20);
  assert.equal(w.round.turn, 'B');
  await spinTo(room, 'B', 'STOP');
  await wait(20);
  assert.equal(w.round.turn, 'A');
  await spinTo(room, 'A', 'BANKRUT');
  await wait(20);
  assert.equal(w.round.money.A, 0);
  assert.equal(w.round.turn, 'B');
});

test('samogłoska kosztuje 200 zł, odgadnięcie hasła daje pieniądze rundy', async () => {
  const room = setup();
  await wait(15);
  const w = room.wheel;
  assert.ok(w.vowel('A', 'A').error);                         // brak pieniędzy
  await spinTo(room, 'A', 1000);
  w.letter('A', 'L');                                         // 1000
  w.vowel('A', 'A');                                          // -200, 4× A
  assert.equal(w.round.money.A, 800);
  w.startSolve('A');
  w.solve('A', 'ala ma kota');                                // bez polskich znaków i wielkości liter – OK
  assert.equal(w.round.stage, 'end');
  assert.equal(w.total.A, 800);
  assert.equal(room.publicState().players.find(p => p.id === 'A').score, 800);
});

test('błędne hasło oddaje turę; odgadnięcie bez pieniędzy daje minimum 500 zł', async () => {
  const room = setup();
  await wait(15);
  const w = room.wheel;
  w.startSolve('A');
  w.solve('A', 'ala ma psa');
  await wait(20);
  assert.equal(w.round.turn, 'B');
  w.startSolve('B');
  w.solve('B', 'Ala ma kota!');
  assert.equal(w.total.B, 500);
});

test('rundy i finał: wybór 3 spółgłosek + samogłoski, potem hasło', async () => {
  const room = setup('ALA MA KOTA', { wheelRounds: 1 });
  await wait(15);
  const w = room.wheel;
  w.startSolve('A'); w.solve('A', 'ala ma kota');
  w.next('A');
  assert.ok(w.final);
  assert.equal(w.final.finalistId, 'A');
  await wait(15);
  assert.equal(w.final.stage, 'pick');
  assert.ok(w.finalPick('A', 'R').error);                     // R jest podane
  w.finalPick('A', 'K'); w.finalPick('A', 'L'); w.finalPick('A', 'M');
  assert.ok(w.finalPick('A', 'P').error);                     // czwarta spółgłoska – nie
  w.finalPick('A', 'O');
  assert.equal(w.final.stage, 'reveal');
  await wait(2600);
  assert.equal(w.final.stage, 'solve');
  assert.equal(w.finalSolve('A', 'ola ma kota').error, 'wrong');
  w.finalSolve('A', 'ALA MA KOTA');
  assert.equal(w.final.stage, 'done');
  assert.equal(w.final.won, true);
  w.finish('A');
  assert.equal(room.phase, 'gameover');
});
