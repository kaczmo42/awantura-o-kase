'use strict';
/**
 * AWANTURA O KASĘ – tryb gry.
 *
 * Runda:
 *  1. Każdy gracz, który ma co najmniej 200 zł, wpłaca 200 zł wpisowego do puli.
 *  2. Losujemy kategorię (czasem zamiast pytania jest CZARNA SKRZYNKA).
 *  3. Licytacja na żywo: każde przebicie (wielokrotność 100 zł) trafia do puli.
 *     VA BANQUE = cała kasa gracza. Po 6 s bez przebicia – „sprzedane!”.
 *  4. Zwycięzca licytacji odpowiada na pytanie (30 s). Może kupić podpowiedź
 *     (4 warianty odpowiedzi). Dobrze → zgarnia pulę. Źle → pula przechodzi dalej.
 *  5. Czarna skrzynka: zwycięzca dostaje niespodziankę zamiast pytania, pula zostaje.
 * Finał: lider stawia dowolną kwotę na ostatnie pytanie (va banque).
 */
const QUESTIONS = require('./data/questions.json');
const { isCorrect } = require('./quizcheck');

const START_MONEY = 5000;
const ENTRY = 200;
const STEP = 100;
const BOX_CHANCE = 0.15;
const BOX_PRIZES = [
  { type: 'empty', label: 'PUSTA SKRZYNKA', weight: 3 },
  { type: 'money', value: 1000, label: '1 000 zł', weight: 3 },
  { type: 'money', value: 2500, label: '2 500 zł', weight: 2 },
  { type: 'money', value: 5000, label: '5 000 zł', weight: 1 },
  { type: 'pot', label: 'CAŁA PULA', weight: 1 },
];
const T = { intro: 3600, open: 15000, idle: 6000, max: 60000, question: 30000, box: 3200, stake: 20000, finalQuestion: 30000 };

const shuffle = a => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
const round100 = n => Math.round(n / STEP) * STEP;

class AuctionGame {
  constructor(room, options = {}) {
    this.room = room;
    this.t = { ...T, ...(options.timing || {}) };
    this.questions = options.questions || QUESTIONS;
    this.random = options.random || Math.random;
    this.rounds = room.settings.awRounds || 6;
    this.withFinal = room.settings.awFinal !== false;
    this.order = room.players.map(p => p.id);
    this.balance = Object.fromEntries(this.order.map(id => [id, START_MONEY]));
    this.pot = 0;
    this.roundNo = 0;
    this.used = new Set();
    this.event = null;
    this.eventId = 0;
    this.final = null;
    room.aw = this;
    this.nextRound();
  }

  // ---------- narzędzia ----------
  changed() { this.room.changed(); }
  schedule(ms, fn) { this.room.schedule(ms, fn); }
  clear() { this.room.clearTimer(); }
  player(id) { return this.room.player(id); }
  emit(type, data = {}) { this.event = { id: ++this.eventId, type, ...data }; }
  deadline(obj, ms) { obj.deadline = Date.now() + ms; obj.window = ms; }

  pickQuestion() {
    let pool = this.questions.filter(q => !this.used.has(q.q));
    if (!pool.length) { this.used.clear(); pool = [...this.questions]; }
    const q = pool[Math.floor(this.random() * pool.length)];
    this.used.add(q.q);
    return q;
  }

  canPlay(id) { return this.player(id)?.connected && this.balance[id] >= ENTRY; }

  // ---------- runda ----------
  nextRound() {
    this.clear();
    this.roundNo++;
    const box = this.roundNo > 1 && this.random() < BOX_CHANCE;
    const q = box ? null : this.pickQuestion();
    // wpisowe
    const players = this.order.filter(id => this.canPlay(id));
    players.forEach(id => { this.balance[id] -= ENTRY; this.pot += ENTRY; });
    this.round = {
      category: box ? 'Czarna skrzynka' : q.category,
      box,
      q,
      players,                // kto bierze udział w licytacji
      stage: 'intro',         // intro | auction | question | box | result
      bids: Object.fromEntries(players.map(id => [id, 0])),
      high: null,             // { id, amount }
      deadline: null, window: null,
      startedAt: null,
      winnerId: null,
      hint: null,             // { price, options }
      hintPrice: 0,
      answer: null,           // { text, correct }
      prize: null,
      won: 0,
    };
    this.emit('round');
    this.schedule(this.t.intro, () => this.openAuction());
    this.changed();
  }

  openAuction() {
    const r = this.round;
    r.stage = 'auction';
    r.startedAt = Date.now();
    this.deadline(r, this.t.open);
    this.schedule(this.t.open, () => this.closeAuction());
    this.changed();
  }

  bid(id, amount) {
    const r = this.round;
    if (!r || r.stage !== 'auction') return { error: 'Licytacja nie trwa.' };
    if (!r.players.includes(id)) return { error: 'Nie bierzesz udziału w tej licytacji.' };
    amount = Math.floor(Number(amount));
    const top = r.high ? r.high.amount : 0;
    const max = r.bids[id] + this.balance[id];
    if (!Number.isFinite(amount) || amount % STEP !== 0) return { error: 'Licytujemy co 100 zł.' };
    if (amount <= top) return { error: `Trzeba przebić ${top} zł.` };
    if (amount > max) return { error: 'Nie masz tyle pieniędzy.' };
    if (r.high && r.high.id === id) return { error: 'Prowadzisz już w licytacji.' };
    const delta = amount - r.bids[id];
    this.balance[id] -= delta;
    this.pot += delta;
    r.bids[id] = amount;
    r.high = { id, amount };
    const vb = this.balance[id] === 0;
    this.emit('bid', { playerId: id, amount, vabanque: vb });
    // każde przebicie daje innym 6 s, ale licytacja nie trwa dłużej niż limit
    const left = r.startedAt + this.t.max - Date.now();
    const ms = Math.max(Math.min(1500, this.t.idle), Math.min(this.t.idle, left));
    this.clear();
    this.deadline(r, ms);
    this.schedule(ms, () => this.closeAuction());
    // nikt nie jest w stanie przebić – kończymy od razu
    const canBeat = r.players.some(p => p !== id && r.bids[p] + this.balance[p] > amount);
    if (!canBeat) { this.clear(); this.schedule(1200, () => this.closeAuction()); }
    this.changed();
    return {};
  }

  vabanque(id) {
    const r = this.round;
    if (!r || r.stage !== 'auction' || !r.players.includes(id)) return { error: 'Licytacja nie trwa.' };
    return this.bid(id, r.bids[id] + this.balance[id]);
  }

  closeAuction() {
    const r = this.round;
    if (r.stage !== 'auction') return;
    this.clear();
    r.deadline = null;
    if (!r.high) {
      r.stage = 'result';
      this.emit('nobid');
      return this.changed();
    }
    r.winnerId = r.high.id;
    this.emit('sold', { playerId: r.winnerId, amount: r.high.amount });
    if (r.box) {
      r.stage = 'box';
      this.changed();
      return this.schedule(this.t.box, () => this.openBox());
    }
    r.stage = 'question';
    r.hintPrice = Math.max(300, round100(this.pot * 0.25));
    this.deadline(r, this.t.question);
    this.schedule(this.t.question, () => { this.emit('timeout', { playerId: r.winnerId }); this.resolve('', false); });
    this.changed();
  }

  openBox() {
    const r = this.round;
    const total = BOX_PRIZES.reduce((s, p) => s + p.weight, 0);
    let x = this.random() * total;
    const prize = BOX_PRIZES.find(p => (x -= p.weight) < 0) || BOX_PRIZES[0];
    r.prize = prize.label;
    if (prize.type === 'money') { this.balance[r.winnerId] += prize.value; r.won = prize.value; }
    if (prize.type === 'pot') { r.won = this.pot; this.balance[r.winnerId] += this.pot; this.pot = 0; }
    r.stage = 'result';
    this.emit('box', { playerId: r.winnerId, prize: prize.label, type: prize.type });
    this.changed();
  }

  buyHint(id) {
    const r = this.round;
    if (!r || r.stage !== 'question' || r.winnerId !== id) return { error: 'Teraz nie możesz kupić podpowiedzi.' };
    if (r.hint) return { error: 'Podpowiedź już kupiona.' };
    if (this.balance[id] < r.hintPrice) return { error: `Podpowiedź kosztuje ${r.hintPrice} zł.` };
    this.balance[id] -= r.hintPrice;        // pieniądze za podpowiedź przepadają
    r.hint = { options: shuffle([r.q.a, ...r.q.wrong]) };
    this.emit('hint', { playerId: id, price: r.hintPrice });
    this.changed();
    return {};
  }

  answer(id, text) {
    const r = this.round;
    if (!r || r.stage !== 'question' || r.winnerId !== id) return { error: 'Teraz nie możesz odpowiadać.' };
    const t = String(text || '').trim().slice(0, 80);
    if (!t) return { error: 'Wpisz odpowiedź.' };
    this.resolve(t, isCorrect(t, r.q));
    return {};
  }

  resolve(text, correct) {
    const r = this.round;
    this.clear();
    r.deadline = null;
    r.answer = { text, correct };
    if (correct) {
      r.won = this.pot;
      this.balance[r.winnerId] += this.pot;
      this.pot = 0;
    }
    r.stage = 'result';
    this.emit(correct ? 'correct' : 'wrong', { playerId: r.winnerId, text, won: r.won });
    this.changed();
  }

  next(by) {
    if (!this.room.isHost(by) || this.final) return;
    const r = this.round;
    if (!r || r.stage !== 'result') return;
    const able = this.order.filter(id => this.canPlay(id)).length;
    if (this.roundNo >= this.rounds || able < 2) {
      if (this.withFinal) return this.startFinal();
      return this.finish();
    }
    this.nextRound();
  }

  // ---------- finał: va banque ----------
  startFinal() {
    this.clear();
    const ranking = this.order.filter(id => this.player(id)?.connected).sort((a, b) => this.balance[b] - this.balance[a]);
    const leader = ranking[0];
    if (!leader || this.balance[leader] < STEP) return this.finish();
    const q = this.pickQuestion();
    this.round = null;
    this.final = { playerId: leader, category: q.category, q, stage: 'intro', stake: 0, deadline: null, window: null, answer: null };
    this.emit('final');
    this.schedule(this.t.intro, () => {
      const f = this.final;
      f.stage = 'stake';
      this.deadline(f, this.t.stake);
      this.schedule(this.t.stake, () => this.setStake(f.playerId, STEP, true));
      this.changed();
    });
    this.changed();
  }

  setStake(id, amount, auto = false) {
    const f = this.final;
    if (!f || f.stage !== 'stake' || f.playerId !== id) return { error: 'Teraz nie możesz obstawiać.' };
    amount = Math.floor(Number(amount));
    if (!auto && (!Number.isFinite(amount) || amount < STEP || amount % STEP !== 0 || amount > this.balance[id])) {
      return { error: `Postaw od ${STEP} zł do ${this.balance[id]} zł (co 100 zł).` };
    }
    this.clear();
    f.stake = Math.min(amount, this.balance[id]);
    f.stage = 'question';
    this.deadline(f, this.t.finalQuestion);
    this.schedule(this.t.finalQuestion, () => this.finalResolve('', false));
    this.emit('stake', { amount: f.stake, vabanque: f.stake === this.balance[id] });
    this.changed();
    return {};
  }

  finalAnswer(id, text) {
    const f = this.final;
    if (!f || f.stage !== 'question' || f.playerId !== id) return { error: 'Teraz nie możesz odpowiadać.' };
    const t = String(text || '').trim().slice(0, 80);
    if (!t) return { error: 'Wpisz odpowiedź.' };
    this.finalResolve(t, isCorrect(t, f.q));
    return {};
  }

  finalResolve(text, correct) {
    const f = this.final;
    if (f.stage !== 'question') return;
    this.clear();
    f.deadline = null;
    f.answer = { text, correct };
    this.balance[f.playerId] += correct ? f.stake : -f.stake;
    f.stage = 'done';
    this.emit(correct ? 'final-won' : 'final-lost', { amount: f.stake });
    this.changed();
  }

  finish(by) {
    if (by !== undefined && !this.room.isHost(by)) return;
    if (this.final && this.final.stage !== 'done') return;
    this.clear();
    this.room.phase = 'gameover';
    this.changed();
  }

  playerGone(id) {
    const r = this.round;
    if (r && r.stage === 'question' && r.winnerId === id) this.resolve('', false);
    if (this.final && this.final.playerId === id) {
      if (this.final.stage === 'stake') this.setStake(id, STEP, true);
      if (this.final.stage === 'question') this.finalResolve('', false);
    }
  }

  // ---------- stan dla klientów (pytanie i odpowiedź dopiero wtedy, gdy trzeba) ----------
  state() {
    const r = this.round, f = this.final;
    const showQ = r && ['question', 'result'].includes(r.stage) && r.q;
    return {
      roundNo: this.roundNo,
      rounds: this.rounds,
      pot: this.pot,
      balance: this.balance,
      order: this.order,
      entry: ENTRY,
      step: STEP,
      event: this.event,
      round: r && {
        category: r.category,
        box: r.box,
        players: r.players,
        stage: r.stage,
        bids: r.bids,
        high: r.high,
        deadline: r.deadline,
        window: r.window,
        winnerId: r.winnerId,
        question: showQ ? r.q.q : null,
        hintPrice: r.hintPrice,
        hint: r.hint,
        answer: r.answer,
        solution: r.stage === 'result' && r.q ? r.q.a : null,
        prize: r.prize,
        won: r.won,
      },
      final: f && {
        playerId: f.playerId,
        category: f.category,
        stage: f.stage,
        stake: f.stake,
        deadline: f.deadline,
        window: f.window,
        question: ['question', 'done'].includes(f.stage) ? f.q.q : null,
        answer: f.answer,
        solution: f.stage === 'done' ? f.q.a : null,
      },
    };
  }
}

module.exports = { AuctionGame, START_MONEY, ENTRY };
