'use strict';
const SETS = require('./data/partycrashers.json');
const RATE_SECONDS = 20;
const INTRUDER_SECONDS = 30;
const VOTE_SECONDS = 30;

const norm = s => String(s || '').toUpperCase().replace(/[^A-ZĄĆĘŁŃÓŚŹŻ0-9]+/g, ' ').trim();
// Premia za szybkość: +1 pkt za każde rozpoczęte 10 s pozostałego czasu.
const timeBonus = ms => Math.ceil(Math.max(0, ms) / 10000);

class PartyCrashersGame {
  constructor(room) {
    this.room = room;
    this.order = room.players.map(p => p.id);
    this.total = Object.fromEntries(this.order.map(id => [id, 0]));
    this.rounds = 4;
    this.roundNo = 0;
    this.used = new Set();
    this.round = null;
    room.partycrashers = this;
    this.nextRound();
  }
  changed() { this.room.changed(); }
  schedule(ms, fn) { this.room.schedule(ms, fn); }
  clear() { this.room.clearTimer(); }
  player(id) { return this.room.player(id); }

  pickSet() {
    let pool = SETS.filter(s => !this.used.has(s.name));
    if (!pool.length) { this.used.clear(); pool = SETS; }
    const s = pool[Math.floor(Math.random() * pool.length)];
    this.used.add(s.name);
    return s;
  }

  nextRound() {
    this.clear();
    this.roundNo++;
    if (this.roundNo > this.rounds) { this.finish(); return; }
    const set = this.pickSet();
    const secret = set.items[Math.floor(Math.random() * set.items.length)];
    const crasher = this.order[(this.roundNo - 1) % this.order.length];
    this.round = {
      setName: set.name,
      items: set.items,
      word: secret.label,
      crasherId: crasher,
      stage: 'hint',
      hints: [],
      submitted: new Set(),
      firstHintId: null,
      intruderGuess: null,
      intruderCorrect: false,
      rateIndex: 0,
      ratings: {},
      votes: {},
      deadline: null,
      window: 0,
      doubled: this.roundNo === this.rounds,
    };
    this.changed();
  }

  submitHint(id, text) {
    const r = this.round;
    if (!r || r.stage !== 'hint') return { error: 'Faza podpowiedzi się skończyła.' };
    if (r.submitted.has(id)) return { error: 'Już wysłałeś podpowiedź.' };
    const t = String(text || '').trim().slice(0, 80);
    if (!t) return { error: 'Wpisz podpowiedź.' };
    const mult = r.doubled ? 2 : 1;
    r.submitted.add(id);
    r.hints.push({ playerId: id, text: t, order: r.hints.length });
    if (r.firstHintId === null) { r.firstHintId = id; this.total[id] = (this.total[id] || 0) + 1 * mult; }
    if (r.submitted.size >= this.order.length) {
      this.startRate();
    }
    this.changed();
    return {};
  }

  startRate() {
    const r = this.round;
    if (!r) return;
    r.stage = 'rate';
    r.rateIndex = 0;
    this.startRateTimer();
    this.changed();
  }

  startRateTimer() {
    const r = this.round;
    if (!r) return;
    r.deadline = Date.now() + RATE_SECONDS * 1000;
    r.window = RATE_SECONDS * 1000;
    this.clear();
    this.schedule(RATE_SECONDS * 1000, () => this.nextRate());
  }

  submitRate(id, value) {
    const r = this.round;
    if (!r || r.stage !== 'rate') return { error: 'Ocena nie trwa.' };
    if (value !== 'clear' && value !== 'sus') return { error: 'Nieznana ocena.' };
    const hint = r.hints[r.rateIndex];
    if (!hint) return { error: 'Brak wskazówki.' };
    if (id === hint.playerId) return { error: 'Nie oceniasz własnej wskazówki.' };
    r.ratings[r.rateIndex] = r.ratings[r.rateIndex] || {};
    if (r.ratings[r.rateIndex][id]) return { error: 'Już oceniłeś tę wskazówkę.' };
    r.ratings[r.rateIndex][id] = value;
    const raters = this.order.filter(x => x !== hint.playerId);
    if (Object.keys(r.ratings[r.rateIndex]).length >= raters.length) {
      this.clear();
      this.nextRate();
    } else {
      this.changed();
    }
    return {};
  }

  nextRate() {
    const r = this.round;
    if (!r || r.stage !== 'rate') return;
    this.clear();
    r.rateIndex++;
    if (r.rateIndex >= r.hints.length) { this.endRate(); return; }
    this.startRateTimer();
    this.changed();
  }

  endRate() {
    const r = this.round;
    if (!r || r.stage !== 'rate') return;
    this.clear();
    r.rateIndex = null;
    this.startVote();
  }

  submitIntruderGuess(id, text) {
    const r = this.round;
    if (!r || r.stage !== 'intruder') return { error: 'To nie jest faza zgadywania intruza.' };
    if (id !== r.crasherId) return { error: 'Tylko intruz zgaduje hasło.' };
    if (r.intruderGuess) return { error: 'Już zgadywałeś.' };
    const t = String(text || '').trim().slice(0, 60);
    if (!t) return { error: 'Wybierz hasło.' };
    const remainingMs = r.deadline ? Math.max(0, r.deadline - Date.now()) : 0;
    const ok = norm(t) === norm(r.word);
    r.intruderGuess = t;
    r.intruderCorrect = ok;
    r.intruderRemainingMs = remainingMs;
    this.clear();
    this.reveal();
    return { correct: ok };
  }

  endIntruder() {
    const r = this.round;
    if (!r || r.stage !== 'intruder') return;
    this.clear();
    this.reveal();
  }

  reveal() {
    const r = this.round;
    if (!r) return;
    const mult = r.doubled ? 2 : 1;
    // Punkty intruza za odgadnięcie hasła na końcu.
    if (r.intruderCorrect) {
      const pts = (2 + timeBonus(r.intruderRemainingMs || 0)) * mult;
      this.total[r.crasherId] = (this.total[r.crasherId] || 0) + pts;
    }
    // Punkty za głosowanie (złapanie intruza).
    const vr = r.voteResult;
    if (vr) {
      if (vr.majority) {
        const pts = (2 + timeBonus(vr.remainingMs)) * mult;
        for (const [voter, target] of Object.entries(r.votes)) {
          if (target === r.crasherId) this.total[voter] = (this.total[voter] || 0) + pts;
        }
      } else {
        this.total[r.crasherId] = (this.total[r.crasherId] || 0) + 3 * mult;
      }
    }
    r.stage = 'reveal';
    r.deadline = null;
    this.changed();
  }

  // Na końcu rundy intruz zgaduje prawidłowe hasło (po głosowaniu).
  startFinalGuess() {
    const r = this.round;
    if (!r) return;
    r.stage = 'intruder';
    r.deadline = Date.now() + INTRUDER_SECONDS * 1000;
    r.window = INTRUDER_SECONDS * 1000;
    this.schedule(INTRUDER_SECONDS * 1000, () => this.endIntruder());
    this.changed();
  }

  startVote() {
    const r = this.round;
    if (!r) return;
    r.stage = 'vote';
    r.deadline = Date.now() + VOTE_SECONDS * 1000;
    r.window = VOTE_SECONDS * 1000;
    this.schedule(VOTE_SECONDS * 1000, () => this.endVote());
    this.changed();
  }

  submitVote(id, targetId) {
    const r = this.round;
    if (!r || r.stage !== 'vote') return { error: 'Głosowanie nie trwa.' };
    if (id === r.crasherId) return { error: 'Intruz nie głosuje.' };
    if (targetId === id) return { error: 'Nie możesz głosować na siebie.' };
    if (!this.order.includes(targetId)) return { error: 'Nieznany gracz.' };
    r.votes[id] = targetId;
    this.changed();
    const voters = this.order.filter(x => x !== r.crasherId);
    if (Object.keys(r.votes).length >= voters.length) {
      this.clear();
      this.endVote();
    }
    return {};
  }

  endVote() {
    const r = this.round;
    if (!r || r.stage !== 'vote') return;
    const remainingMs = r.deadline ? Math.max(0, r.deadline - Date.now()) : 0;
    this.clear();
    const counts = {};
    for (const t of Object.values(r.votes)) counts[t] = (counts[t] || 0) + 1;
    const crasherVotes = counts[r.crasherId] || 0;
    const voters = this.order.filter(x => x !== r.crasherId);
    const majority = voters.length > 0 && crasherVotes > voters.length / 2;
    r.voteCounts = counts;
    r.voteResult = { majority, remainingMs };
    // Najpierw tablica wyników głosowania.
    r.stage = 'results';
    r.deadline = null;
    this.changed();
  }

  proceed(by) {
    if (!this.room.isHost(by)) return { error: 'Tylko host może przejść dalej.' };
    const r = this.round;
    if (!r || r.stage !== 'results') return { error: 'Nie teraz.' };
    this.startFinalGuess();
    return {};
  }

  next(by) {
    if (!this.room.isHost(by)) return { error: 'Tylko host może przejść dalej.' };
    const r = this.round;
    if (!r || r.stage !== 'reveal') return { error: 'Runda się jeszcze nie skończyła.' };
    if (this.roundNo >= this.rounds) { this.finish(); return {}; }
    this.nextRound();
    return {};
  }

  finish() {
    this.clear();
    this.round = null;
    this.room.phase = 'gameover';
    this.changed();
  }

  playerGone(id) {
    const r = this.round;
    if (!r || r.crasherId !== id) return;
    if (r.stage === 'intruder') this.endIntruder();
    else if (r.stage === 'vote') this.endVote();
  }

  state(viewer) {
    const r = this.round;
    return {
      roundNo: this.roundNo,
      rounds: this.rounds,
      total: this.total,
      order: this.order,
      round: r && {
        setName: r.setName,
        items: r.items,
        word: (viewer !== r.crasherId || r.stage === 'reveal') ? r.word : null,
        crasherId: r.stage === 'reveal' ? r.crasherId : null,
        isCrasher: viewer === r.crasherId,
        stage: r.stage,
        hints: r.hints,
        submitted: [...r.submitted],
        voted: Object.keys(r.votes),
        myVote: r.votes[viewer] || null,
        voteCounts: (r.stage === 'results' || r.stage === 'reveal') ? (r.voteCounts || {}) : null,
        susPcts: r.hints.map((_, i) => {
          const rat = r.ratings[i] || {};
          const t = Object.keys(rat).length;
          const s = Object.values(rat).filter(v => v === 'sus').length;
          return t ? Math.round((s / t) * 100) : 0;
        }),
        votes: r.stage === 'reveal' ? r.votes : {},
        firstHintId: r.firstHintId,
        rateIndex: r.stage === 'rate' ? r.rateIndex : null,
        currentRating: r.stage === 'rate' ? (r.ratings[r.rateIndex] || {}) : null,
        intruderGuess: r.stage === 'reveal' ? r.intruderGuess : null,
        intruderCorrect: r.stage === 'reveal' ? r.intruderCorrect : false,
        deadline: r.deadline,
        window: r.window,
        doubled: r.doubled,
      },
    };
  }
}

module.exports = { PartyCrashersGame };
module.exports.default = PartyCrashersGame;
