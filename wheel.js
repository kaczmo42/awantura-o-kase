'use strict';
/**
 * KOŁO FORTUNY – tryb gry.
 *
 * Runda:
 *  - Na tablicy (4 rzędy × 14 pól) jest zakryte hasło i jego kategoria.
 *  - Gracz w swojej turze może:
 *      • zakręcić kołem: wypada kwota, BANKRUT albo STOP.
 *        Przy kwocie wybiera spółgłoskę. Każde jej wystąpienie daje kwotę na konto rundy.
 *        Jeśli litery nie ma, tura przechodzi dalej.
 *      • kupić samogłoskę za 200 zł (z konta rundy). Jeśli jej nie ma, tura przechodzi.
 *      • odgadnąć hasło. Dobrze: zgarnia pieniądze z rundy (min. 500 zł). Źle: tura przechodzi.
 *  - BANKRUT zeruje konto rundy i oddaje turę, STOP tylko oddaje turę.
 *  - Pieniądze z rund sumują się. Na koniec lider gra finał o nagrodę.
 *
 * Finał: na tablicy od razu są litery R S T N E. Finalista wybiera 3 spółgłoski
 * i 1 samogłoskę, a potem ma 15 sekund na odgadnięcie hasła.
 */
const PUZZLES = require('./data/puzzles.json');

const COLS = 14;
const ROWS = 4;
const VOWEL_COST = 200;
const MIN_WIN = 500;
const FINAL_PRIZE = 10000;
const FINAL_GIVEN = ['R', 'S', 'T', 'N', 'E'];
const CONSONANTS = 'BCĆDFGHJKLŁMNŃPRSŚTWZŹŻQVX'.split('');
const VOWELS = 'AĄEĘIOÓUY'.split('');
const LETTERS = new Set([...CONSONANTS, ...VOWELS]);

// 24 pola koła (kolejność zgodnie z ruchem wskazówek zegara, pole 0 na górze)
const SEGMENTS = [
  2500, 300, 'BANKRUT', 400, 500, 250, 600, 'STOP', 300, 750, 200, 1000,
  400, 'BANKRUT', 500, 350, 150, 800, 300, 450, 600, 200, 1500, 400,
];
const SEG_DEG = 360 / SEGMENTS.length;

const T = { intro: 3600, spin: 5200, decide: 25000, letter: 15000, solve: 30000, pause: 1600, finalPick: 25000, finalSolve: 15000 };

const shuffle = a => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
const norm = s => String(s || '').toUpperCase().replace(/[^A-ZĄĆĘŁŃÓŚŹŻ0-9]+/g, ' ').trim();
const loose = s => norm(s).replace(/Ą/g, 'A').replace(/Ć/g, 'C').replace(/Ę/g, 'E').replace(/Ł/g, 'L')
  .replace(/Ń/g, 'N').replace(/Ó/g, 'O').replace(/Ś/g, 'S').replace(/[ŹŻ]/g, 'Z').replace(/ /g, '');

/** Układa hasło na tablicy 4×14: zawijanie po słowach, wyśrodkowanie. */
function layout(text) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (w.length > COLS) return null;
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= COLS) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > ROWS) return null;
  const top = lines.length <= 2 ? 1 : 0;   // krótkie hasła w środkowych rzędach
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  lines.forEach((line, r) => {
    const start = Math.floor((COLS - line.length) / 2);
    [...line].forEach((ch, c) => { grid[r + top][start + c] = ch === ' ' ? null : ch; });
  });
  return grid;
}

class WheelGame {
  constructor(room, options = {}) {
    this.room = room;
    this.t = { ...T, ...(options.timing || {}) };
    this.puzzles = options.puzzles || PUZZLES;
    this.rounds = room.settings.wheelRounds || 4;
    this.withFinal = room.settings.wheelFinal !== false;
    this.order = room.players.map(p => p.id);
    this.total = Object.fromEntries(this.order.map(id => [id, 0]));
    this.roundNo = 0;
    this.rotation = 0;           // skumulowany obrót koła (stopnie)
    this.used = new Set();
    this.event = null;           // ostatnie zdarzenie dla efektów klienta
    this.eventId = 0;
    this.final = null;
    room.wheel = this;   // pokój musi znać grę, zanim wyśle pierwszy stan
    this.nextRound();
  }

  // ---------- narzędzia ----------
  changed() { this.room.changed(); }
  schedule(ms, fn) { this.room.schedule(ms, fn); }
  clear() { this.room.clearTimer(); }
  player(id) { return this.room.player(id); }
  emit(type, data = {}) { this.event = { id: ++this.eventId, type, ...data }; }
  get r() { return this.round; }

  pickPuzzle(maxLen = Infinity) {
    let pool = this.puzzles.filter(p => !this.used.has(p.text) && p.text.length <= maxLen && layout(p.text));
    if (!pool.length) { this.used.clear(); pool = this.puzzles.filter(p => p.text.length <= maxLen && layout(p.text)); }
    const p = pool[Math.floor(Math.random() * pool.length)];
    this.used.add(p.text);
    return p;
  }

  hiddenLetters(r = this.round) {
    return r.grid.flat().filter((ch, i) => ch && LETTERS.has(ch) && !r.shown[i]);
  }
  consonantsLeft() { return this.hiddenLetters().some(ch => CONSONANTS.includes(ch)); }
  vowelsLeft() { return this.hiddenLetters().some(ch => VOWELS.includes(ch)); }

  // ---------- rundy ----------
  nextRound() {
    this.clear();
    this.roundNo++;
    const p = this.pickPuzzle();
    const grid = layout(p.text);
    const flat = grid.flat();
    this.round = {
      category: p.category,
      text: p.text,
      grid,
      shown: flat.map(ch => !!ch && !LETTERS.has(ch)),   // znaki inne niż litery od razu widoczne
      usedLetters: [],
      money: Object.fromEntries(this.order.map(id => [id, 0])),
      turn: this.order[(this.roundNo - 1) % this.order.length],
      stage: 'intro',          // intro | decide | spinning | letter | solve | end
      spin: null,              // { value, rotation }
      deadline: null,
      winnerId: null,
      won: 0,
    };
    this.ensureTurnPlayer();
    this.schedule(this.t.intro, () => this.beginTurn(this.round.turn));
    this.changed();
  }

  ensureTurnPlayer() {
    const r = this.round;
    if (this.player(r.turn)?.connected) return;
    const next = this.nextPlayer(r.turn);
    if (next) r.turn = next;
  }

  nextPlayer(from) {
    const n = this.order.length;
    const i = this.order.indexOf(from);
    for (let k = 1; k <= n; k++) {
      const id = this.order[(i + k) % n];
      if (this.player(id)?.connected) return id;
    }
    return null;
  }

  beginTurn(id) {
    const r = this.round;
    r.turn = id;
    r.stage = 'decide';
    r.spin = null;
    r.deadline = Date.now() + this.t.decide; r.window = this.t.decide;
    this.schedule(this.t.decide, () => { this.emit('timeout', { playerId: id }); this.passTurn(); });
    this.changed();
  }

  passTurn() {
    const r = this.round;
    if (!r || r.stage === 'end') return;
    const next = this.nextPlayer(r.turn) || r.turn;
    r.stage = 'pass';
    r.deadline = null;
    this.changed();
    this.schedule(this.t.pause, () => this.beginTurn(next));
  }

  // ---------- akcje ----------
  spin(id) {
    const r = this.round;
    if (r.turn !== id || r.stage !== 'decide') return { error: 'Teraz nie możesz kręcić.' };
    if (!this.consonantsLeft()) return { error: 'Zostały same samogłoski – kup je albo odgadnij hasło.' };
    this.clear();
    const seg = Math.floor(Math.random() * SEGMENTS.length);
    // obrót tak, żeby wylosowane pole stanęło pod wskaźnikiem (na górze)
    const target = -seg * SEG_DEG;
    const cur = ((this.rotation % 360) + 360) % 360;
    const delta = ((target - cur) % 360 + 360) % 360;
    const jitter = (Math.random() - 0.5) * (SEG_DEG * 0.6);
    this.rotation += 360 * 5 + delta + jitter;
    r.stage = 'spinning';
    r.spin = { value: SEGMENTS[seg], rotation: this.rotation, segment: seg, at: Date.now(), ms: this.t.spin - 400 };
    r.deadline = null;
    this.emit('spin', { playerId: id });
    this.changed();
    this.schedule(this.t.spin, () => this.afterSpin());
    return {};
  }

  afterSpin() {
    const r = this.round;
    const v = r.spin.value;
    if (v === 'BANKRUT') {
      r.money[r.turn] = 0;
      this.emit('bankrut', { playerId: r.turn });
      return this.passTurn();
    }
    if (v === 'STOP') {
      this.emit('stop', { playerId: r.turn });
      return this.passTurn();
    }
    r.stage = 'letter';
    r.deadline = Date.now() + this.t.letter; r.window = this.t.letter;
    this.schedule(this.t.letter, () => { this.emit('timeout', { playerId: r.turn }); this.passTurn(); });
    this.changed();
  }

  revealLetter(L) {
    const r = this.round;
    r.usedLetters.push(L);
    const positions = [];
    r.grid.flat().forEach((ch, i) => { if (ch === L && !r.shown[i]) { r.shown[i] = true; positions.push(i); } });
    return positions;
  }

  letter(id, raw) {
    const r = this.round;
    const L = String(raw || '').toUpperCase();
    if (r.turn !== id || r.stage !== 'letter') return { error: 'Teraz nie możesz wybrać litery.' };
    if (!CONSONANTS.includes(L)) return { error: 'Po zakręceniu wybierasz spółgłoskę.' };
    if (r.usedLetters.includes(L)) return { error: 'Ta litera już była.' };
    this.clear();
    const positions = this.revealLetter(L);
    const gain = positions.length * r.spin.value;
    r.money[id] += gain;
    this.emit('letter', { playerId: id, letter: L, count: positions.length, gain, positions });
    if (!positions.length) return this.passTurn();
    if (!this.hiddenLetters().length) return this.winRound(id);
    this.beginTurn(id);
    return {};
  }

  vowel(id, raw) {
    const r = this.round;
    const V = String(raw || '').toUpperCase();
    if (r.turn !== id || r.stage !== 'decide') return { error: 'Teraz nie możesz kupić samogłoski.' };
    if (!VOWELS.includes(V)) return { error: 'To nie jest samogłoska.' };
    if (r.usedLetters.includes(V)) return { error: 'Ta litera już była.' };
    if (r.money[id] < VOWEL_COST) return { error: `Samogłoska kosztuje ${VOWEL_COST} zł.` };
    this.clear();
    r.money[id] -= VOWEL_COST;
    const positions = this.revealLetter(V);
    this.emit('vowel', { playerId: id, letter: V, count: positions.length, positions });
    if (!positions.length) return this.passTurn();
    if (!this.hiddenLetters().length) return this.winRound(id);
    this.beginTurn(id);
    return {};
  }

  startSolve(id) {
    const r = this.round;
    if (r.turn !== id || r.stage !== 'decide') return { error: 'Teraz nie możesz odgadywać.' };
    this.clear();
    r.stage = 'solve';
    r.deadline = Date.now() + this.t.solve; r.window = this.t.solve;
    this.schedule(this.t.solve, () => { this.emit('timeout', { playerId: id }); this.passTurn(); });
    this.changed();
    return {};
  }

  solve(id, text) {
    const r = this.round;
    if (r.turn !== id || r.stage !== 'solve') return { error: 'Teraz nie możesz odgadywać.' };
    this.clear();
    if (loose(text) === loose(r.text)) return this.winRound(id, text);
    this.emit('wrong', { playerId: id, text: String(text || '').slice(0, 60) });
    this.passTurn();
    return {};
  }

  winRound(id, text) {
    const r = this.round;
    this.clear();
    r.shown = r.shown.map((s, i) => s || !!r.grid.flat()[i]);
    r.stage = 'end';
    r.deadline = null;
    r.winnerId = id;
    r.won = Math.max(r.money[id], MIN_WIN);
    this.total[id] += r.won;
    this.emit('solved', { playerId: id, text, won: r.won });
    this.changed();
    return {};
  }

  next(by) {
    if (!this.room.isHost(by)) return;
    if (this.final) return;
    if (!this.round || this.round.stage !== 'end') return;
    if (this.roundNo >= this.rounds) {
      if (this.withFinal) return this.startFinal();
      return this.finish();
    }
    this.nextRound();
  }

  // ---------- finał ----------
  startFinal() {
    this.clear();
    const ranking = [...this.order].filter(id => this.player(id)?.connected).sort((a, b) => this.total[b] - this.total[a]);
    const finalist = ranking[0] || this.order[0];
    const p = this.pickPuzzle(28);
    const grid = layout(p.text);
    const flat = grid.flat();
    this.final = {
      finalistId: finalist,
      category: p.category,
      text: p.text,
      grid,
      shown: flat.map(ch => !!ch && (!LETTERS.has(ch) || FINAL_GIVEN.includes(ch))),
      given: FINAL_GIVEN,
      picked: [],
      stage: 'intro',        // intro | pick | reveal | solve | done
      deadline: null,
      won: false,
      guesses: [],
    };
    this.round = null;
    this.emit('final');
    this.schedule(this.t.intro, () => {
      const f = this.final;
      f.stage = 'pick';
      f.deadline = Date.now() + this.t.finalPick; f.window = this.t.finalPick;
      this.schedule(this.t.finalPick, () => this.finalReveal());
      this.changed();
    });
    this.changed();
  }

  finalPick(id, raw) {
    const f = this.final;
    const L = String(raw || '').toUpperCase();
    if (!f || f.stage !== 'pick' || f.finalistId !== id) return { error: 'Teraz nie możesz wybierać.' };
    if (!LETTERS.has(L) || f.given.includes(L) || f.picked.includes(L)) return { error: 'Tej litery nie możesz wybrać.' };
    const cons = f.picked.filter(x => CONSONANTS.includes(x)).length;
    const vows = f.picked.filter(x => VOWELS.includes(x)).length;
    if (CONSONANTS.includes(L) && cons >= 3) return { error: 'Masz już 3 spółgłoski.' };
    if (VOWELS.includes(L) && vows >= 1) return { error: 'Masz już samogłoskę.' };
    f.picked.push(L);
    if (f.picked.length >= 4) this.finalReveal();
    else this.changed();
    return {};
  }

  finalReveal() {
    const f = this.final;
    if (f.stage !== 'pick') return;
    this.clear();
    f.stage = 'reveal';
    f.deadline = null;
    const flat = f.grid.flat();
    f.shown = f.shown.map((s, i) => s || f.picked.includes(flat[i]));
    this.emit('final-reveal');
    this.changed();
    this.schedule(2500, () => {
      f.stage = 'solve';
      f.deadline = Date.now() + this.t.finalSolve; f.window = this.t.finalSolve;
      this.schedule(this.t.finalSolve, () => this.finalEnd(false));
      this.changed();
    });
  }

  finalSolve(id, text) {
    const f = this.final;
    if (!f || f.stage !== 'solve' || f.finalistId !== id) return { error: 'Teraz nie możesz odgadywać.' };
    if (loose(text) === loose(f.text)) { this.finalEnd(true); return {}; }
    f.guesses.push(String(text || '').slice(0, 60));
    this.emit('final-wrong', { text: String(text || '').slice(0, 60) });
    this.changed();
    return { error: 'wrong' };
  }

  finalEnd(won) {
    const f = this.final;
    if (f.stage === 'done') return;
    this.clear();
    f.stage = 'done';
    f.deadline = null;
    f.won = won;
    f.shown = f.shown.map((s, i) => s || !!f.grid.flat()[i]);
    this.emit(won ? 'final-won' : 'final-lost');
    this.changed();
  }

  finish(by) {
    if (by !== undefined && !this.room.isHost(by)) return;
    if (this.final && this.final.stage !== 'done') return;
    this.clear();
    this.room.phase = 'gameover';
    this.changed();
  }

  // gracz wyszedł albo został usunięty
  playerGone(id) {
    const r = this.round;
    if (r && r.turn === id && r.stage !== 'end' && r.stage !== 'intro') { this.clear(); this.passTurn(); }
    if (this.final && this.final.finalistId === id && ['pick', 'solve'].includes(this.final.stage)) {
      if (this.final.stage === 'pick') this.finalReveal(); else this.finalEnd(false);
    }
  }

  // ---------- stan dla klientów (bez zakrytych liter!) ----------
  boardState(grid, shown) {
    return grid.map((row, r) => row.map((ch, c) => {
      if (ch === null) return 0;                         // puste pole
      const i = r * COLS + c;
      return shown[i] ? ch : 1;                          // 1 = zakryta litera
    }));
  }

  state() {
    const r = this.round;
    const f = this.final;
    return {
      roundNo: this.roundNo,
      rounds: this.rounds,
      rotation: this.rotation,
      segments: SEGMENTS,
      vowelCost: VOWEL_COST,
      consonants: CONSONANTS,
      vowels: VOWELS,
      total: this.total,
      order: this.order,
      event: this.event,
      round: r && {
        category: r.category,
        board: this.boardState(r.grid, r.shown),
        usedLetters: r.usedLetters,
        money: r.money,
        turn: r.turn,
        stage: r.stage,
        spin: r.spin,
        deadline: r.deadline,
        window: r.window,
        winnerId: r.winnerId,
        won: r.won,
        consonantsLeft: this.consonantsLeft(),
        vowelsLeft: this.vowelsLeft(),
        solution: r.stage === 'end' ? r.text : null,
      },
      final: f && {
        finalistId: f.finalistId,
        category: f.category,
        board: this.boardState(f.grid, f.shown),
        given: f.given,
        picked: f.picked,
        stage: f.stage,
        deadline: f.deadline,
        window: f.window,
        won: f.won,
        prize: FINAL_PRIZE,
        guesses: f.guesses,
        solution: f.stage === 'done' ? f.text : null,
      },
    };
  }
}

module.exports = { WheelGame, layout, SEGMENTS, CONSONANTS, VOWELS, loose };
