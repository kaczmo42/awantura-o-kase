'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Room } = require('../game');
const { matchAnswer } = require('../matcher');

const CAT_LIST = [{
  name: 'W lodówce',
  answers: [
    { text: 'Mleko', points: 27, aliases: [] },
    { text: 'Masło', points: 18, aliases: [] },
    { text: 'Jajka', points: 15, aliases: ['jajko', 'jaja'] },
    { text: 'Ser', points: 13, aliases: ['ser zolty'] },
    { text: 'Wędlina', points: 10, aliases: ['szynka'] },
    { text: 'Jogurt', points: 7, aliases: [] },
  ],
}];
const PACKS = [{ id: 'test', name: 'Test', emoji: '', categories: CAT_LIST }];
const timing = { introMs: 0, revealMs: 5, buzzMs: 20, pauseMs: 5, absentMs: 5 };
const rooms = [];
test.after(() => rooms.forEach(r => r.destroy()));
const wait = ms => new Promise(r => setTimeout(r, ms));

function setup() {
  const room = new Room('TEST', () => {}, { timing, packs: PACKS });
  room.settings.mode = 'familiada';
  room.addPlayer('A', 'Ania'); room.addPlayer('B', 'Bartek'); room.addPlayer('C', 'Celina');
  room.start('A');
  rooms.push(room);
  return room;
}
async function faceoff(room, order, answers) {
  order.forEach(id => room.buzz(id));          // wszyscy się zgłosili -> pojedynek
  for (let i = 0; i < order.length; i++) {
    assert.equal(room.round.turn, order[i]);
    room.answer(order[i], answers[i]);
  }
  await wait(15);                               // pauza „X gra kategorię”
}

test('dopasowanie odpowiedzi', () => {
  const a = CAT_LIST[0].answers;
  assert.equal(matchAnswer('MASŁO', a).index, 1);
  assert.equal(matchAnswer('maslo', a).index, 1);
  assert.equal(matchAnswer('masła', a).index, 1);
  assert.equal(matchAnswer('jajko', a).index, 2);
  assert.equal(matchAnswer('żółty ser', a).index, 3);
  assert.equal(matchAnswer('wedliny', a).index, 4);
  assert.equal(matchAnswer('ketchup', a).index, -1);
});

test('scenariusz z opisu: masło przejmuje, grający pudłuje, przejęcie zabiera pulę', async () => {
  const room = setup();
  await faceoff(room, ['A', 'B', 'C'], ['ketchup', 'wędlina', 'masło']);
  const r = room.round;
  assert.equal(r.stage, 'control');
  assert.equal(r.controllerId, 'C');                 // masło (#2) > wędlina (#5)
  assert.deepEqual(r.stealQueue, ['B', 'A']);        // najpierw trafienie, potem pudło
  assert.equal(r.turn, 'C');
  room.answer('C', 'mleko');                         // trafia
  room.answer('C', 'ketchup'); room.answer('C', 'musztarda'); room.answer('C', 'mleko'); // 3 błędy (w tym powtórka)
  await wait(15);
  assert.equal(r.stage, 'steal');
  assert.equal(r.turn, 'B');
  room.answer('B', 'cebula');                        // pudło -> kolej A
  assert.equal(r.turn, 'A');
  room.answer('A', 'jogurt');                        // trafia -> zabiera całą pulę
  assert.equal(r.stage, 'end');
  assert.equal(r.winnerId, 'A');
  assert.equal(r.stolen, true);
  assert.equal(r.award, 18 + 10 + 27 + 7);
  assert.equal(room.player('A').score, 62);
  assert.equal(room.player('C').score, 0);
});

test('nikt nie przejmie -> pula dla grającego', async () => {
  const room = setup();
  await faceoff(room, ['B', 'C', 'A'], ['ser', 'nic', 'mleko']);
  const r = room.round;
  assert.equal(r.controllerId, 'A');
  ['x', 'y', 'z'].forEach(t => room.answer('A', t));
  await wait(15);
  room.answer('B', 'qqq');
  room.answer('C', 'www');
  assert.equal(r.stage, 'end');
  assert.equal(r.winnerId, 'A');
  assert.equal(room.player('A').score, 27 + 13);
});

test('odkrycie całej tablicy daje pulę grającemu', async () => {
  const room = setup();
  await faceoff(room, ['B', 'C', 'A'], ['ser', 'nic', 'mleko']);
  ['masło', 'jajka', 'szynka', 'jogurt'].forEach(t => room.answer('A', t));
  assert.equal(room.round.stage, 'end');
  assert.equal(room.player('A').score, 90);
});

test('trafienie nr 1 w pojedynku od razu daje kategorię', async () => {
  const room = setup();
  ['B', 'A', 'C'].forEach(id => room.buzz(id));
  room.answer('B', 'ser');            // #4
  room.answer('A', 'mleko');          // #1 -> koniec pojedynku, C nie odpowiada
  await wait(15);
  const r = room.round;
  assert.equal(r.stage, 'control');
  assert.equal(r.controllerId, 'A');
  assert.equal(r.topHitId, 'A');
  assert.deepEqual(r.stealQueue, ['B', 'C']);
  assert.equal(r.turn, 'A');
});

test('czas minął = błąd', async () => {
  const room = setup();
  room.settings.answerSeconds = 0.02;
  ['A', 'B', 'C'].forEach(id => room.buzz(id));
  await wait(1400);                                  // 3 × (20 ms + 400 ms zapasu)
  assert.deepEqual(room.round.history.map(h => h.status), ['timeout', 'timeout', 'timeout']);
  assert.equal(room.round.pass, 2);                  // nikt nie trafił -> druga próba
  assert.ok(['buzz', 'faceoff'].includes(room.round.stage));
  room.destroy();
});

test('finał we dwoje: blokada powtórek, wspólne odsłanianie', async () => {
  const room = setup();
  room.settings.rounds = 1;
  await faceoff(room, ['B', 'C', 'A'], ['ser', 'nic', 'mleko']);
  ['masło', 'jajka', 'szynka', 'jogurt'].forEach(t => room.answer('A', t));   // A: 90 pkt
  room.next('A');
  assert.equal(room.phase, 'final');
  const f = room.final;
  assert.equal(f.finalists[0], 'A');
  await wait(15);
  assert.equal(f.stage, 'answer1');
  assert.ok(room.finalAnswer('B', 'mleko').error);            // to nie jego kolej
  ['mleko', 'masło', '', 'xyz', 'jajka'].forEach(t => room.finalAnswer('A', t));
  assert.equal(f.stage, 'handover');
  await wait(900);
  assert.equal(f.stage, 'answer2');
  const second = f.finalists[1];
  assert.equal(room.publicState().final.rows[0].a[0].text, undefined);   // nic nie wycieka
  assert.equal(room.finalAnswer(second, 'mleka').error, 'duplicate');   // ta sama odpowiedź co lider
  assert.equal(f.dups, 1);
  assert.equal(f.answers[1].length, 0);                       // trzeba odpowiedzieć ponownie
  room.finalAnswer(second, 'ser');                            // inna odpowiedź – OK
  room.finalAnswer(second, 'jogurt');
  room.finalAnswer(second, '');                               // pas nie jest powtórką
  room.finalAnswer(second, 'xyz');                            // ten sam tekst co lider -> powtórka
  assert.equal(f.dups, 2);
  room.finalAnswer(second, 'zzz');
  room.finalAnswer(second, 'szynka');
  assert.equal(f.stage, 'reveal');
  await wait(80);
  assert.equal(f.stage, 'done');
  assert.equal(f.total, (27 + 13) + (18 + 7) + 0 + 0 + (15 + 10));
  assert.equal(f.won, false);
  room.endFinal('A');
  assert.equal(room.phase, 'gameover');
});

test('mnożniki: rosnące stawki i podwójna ostatnia', () => {
  const room = new Room('X', () => {}, { timing, packs: PACKS });
  room.settings.rounds = 5;
  room.settings.stakes = 'rising';
  assert.deepEqual([1, 2, 3, 4, 5].map(n => room.multiplierFor(n)), [1, 1, 1, 2, 3]);
  room.settings.stakes = 'double';
  assert.deepEqual([1, 2, 3, 4, 5].map(n => room.multiplierFor(n)), [1, 1, 1, 1, 2]);
  room.settings.stakes = 'none';
  assert.equal(room.multiplierFor(5), 1);
});

test('widz dołącza w trakcie, wyrzucenie gracza, przekazanie hosta', async () => {
  const room = setup();
  room.addPlayer('D', 'Darek');
  assert.equal(room.publicState().spectators.length, 1);
  assert.equal(room.players.length, 3);
  room.transferHost('A', 'B');
  assert.equal(room.hostId, 'B');
  ['A', 'B', 'C'].forEach(id => room.buzz(id));
  assert.equal(room.round.turn, 'A');
  room.kick('B', 'A');                                 // wyrzucenie gracza, który ma turę
  assert.equal(room.players.length, 2);
  assert.ok(room.addPlayer('A', 'Ania').error);        // nie może wrócić
  await wait(15);
  assert.notEqual(room.round.turn, 'A');
  room.kick('B', 'C');                                 // zostaje 1 gracz -> poczekalnia
  assert.equal(room.phase, 'lobby');
  room.backToLobby('B');
  assert.ok(room.player('D'));                         // widz staje się graczem
});

test('krótsza tablica (4 odpowiedzi) działa do końca rundy', async () => {
  const packs = [{ id: 'hp', name: 'HP', emoji: '', categories: [require('../data/packs.json').find(p => p.id === 'potter').categories[0]] }];
  const room = new Room('HP', () => {}, { timing, packs });
  room.settings.mode = 'familiada';
  room.addPlayer('A', 'Ania'); room.addPlayer('B', 'Bartek');
  room.start('A');
  ['A', 'B'].forEach(id => room.buzz(id));
  room.answer('A', 'slytherin');
  room.answer('B', 'gryfindor');            // literówka, ale nr 1 -> od razu kontrola
  await wait(15);
  assert.equal(room.round.controllerId, 'B');
  room.answer('B', 'ravenclaw');
  room.answer('B', 'hufflepuff');
  assert.equal(room.round.stage, 'end');
  assert.equal(room.player('B').score, 92);
  room.destroy();
});

test('dopasowanie podobnych odpowiedzi (rdzenie słów, wyliczanki, zaprzeczenia)', () => {
  const all = require('../data/packs.json').flatMap(p => p.categories);
  const cat = n => all.find(c => c.name === n).answers;
  const hit = (c, input) => { const m = matchAnswer(input, cat(c)); return m.index < 0 ? null : cat(c)[m.index].text; };
  const cases = [
    ['Co się robi w parku', 'wychodzić z psem', 'Wyprowadzanie psa'],
    ['Co się robi w parku', 'spacer z psem', 'Wyprowadzanie psa'],
    ['Co się robi w parku', 'karmię kaczki', 'Karmienie kaczek'],
    ['Co robisz rano po przebudzeniu', 'piję herbatę', null],
    ['Co robisz rano po przebudzeniu', 'mycie zębów', 'Myję zęby'],
    ['Co robisz rano po przebudzeniu', 'idę pod prysznic', 'Biorę prysznic'],
    ['Co robisz rano po przebudzeniu', 'kawa i prysznic', null],
    ['Co robisz w weekend', 'spotkania ze znajomymi', 'Spotykam się ze znajomymi'],
    ['Co robi się na siłowni', 'podnoszenie ciężarów', 'Dźwiga ciężary'],
    ['Co robisz, gdy pada deszcz', 'zostaję w domu', 'Siedzę w domu'],
    ['Co można znaleźć w lodówce', 'mleko masło jajka ser', null],
    ['Co można znaleźć w lodówce', 'żółty ser', 'Ser'],
    ['Co można znaleźć w lodówce', 'mlelo', 'Mleko'],
    ['Sport z rakietą', 'stołowy tenis', 'Tenis stołowy'],
    ['Kamień Nieskończoności', 'kamień', null],
    ['Szkoła wiedźmińska', 'wilk', 'Szkoła Wilka'],
    ['Szkoła wiedźmińska', 'piłka', null],
    ['Co robisz w niedzielę', 'nie śpię', null],
    ['Coś okrągłego', 'słoń', null],
  ];
  for (const [c, input, exp] of cases) assert.equal(hit(c, input), exp, `${c}: "${input}"`);
});
