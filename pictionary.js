'use strict';
/**
 * KALAMBURY (Pictionary) – tryb gry.
 *
 * Runda:
 *  - Jeden gracz (rysuje) dostaje hasło i rysuje je na telefonie.
 *  - Pozostali gracze wpisują swoje zgadnięcia.
 *  - Pierwsze trafienie daje 100 pkt zgadującemu i 50 pkt rysującemu.
 *  - Rysowanie trwa 60 s; po czasie lub po trafieniu runda się kończy.
 *  - Każdy gracz rysuje raz (liczba rund = liczba graczy).
 */
const PUZZLES = require('./data/puzzles.json');

const DRAW_SECONDS = 60;

const shuffle = a => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
const norm = s => String(s || '').toUpperCase().replace(/[^A-ZĄĆĘŁŃÓŚŹŻ0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

class PictionaryGame {
  constructor(room) {
    this.room = room;
    this.order = room.players.map(p => p.id);
    this.total = Object.fromEntries(this.order.map(id => [id, 0]));
    this.rounds = Math.max(2, this.order.length);
    this.roundNo = 0;
    this.used = new Set();
    this.round = null;
    this.duel = !!room.settings?.kalamburyDuel && (this.order.length % 2 === 0);
    this.pairs = null;
    if (this.duel) {
      this.pairs = [];
      for (let i = 0; i < this.order.length; i += 2) this.pairs.push([this.order[i], this.order[i + 1]]);
    }
    room.kalambury = this;
    this.nextRound();
  }

  changed() { this.room.changed(); }
  schedule(ms, fn) { this.room.schedule(ms, fn); }
  clear() { this.room.clearTimer(); }
  player(id) { return this.room.player(id); }

  pickWord() {
    let pool = PUZZLES.filter(p => !this.used.has(p.text) && p.text.length <= 28);
    if (!pool.length) { this.used.clear(); pool = PUZZLES.filter(p => p.text.length <= 28); }
    if (!pool.length) pool = PUZZLES;
    const p = pool[Math.floor(Math.random() * pool.length)];
    this.used.add(p.text);
    return p;
  }

  nextRound() {
    this.clear();
    this.roundNo++;
    if (this.roundNo > this.rounds) { this.finish(); return; }
    // znajdź rysującego (pomiń rozłączonych)
    let drawer = this.order[(this.roundNo - 1) % this.order.length];
    // jeśli rozłączony, szukaj kolejnego dostępnego
    let tries = 0;
    while (!this.player(drawer)?.connected && tries < this.order.length) {
      this.roundNo++;
      if (this.roundNo > this.rounds) { this.finish(); return; }
      drawer = this.order[(this.roundNo - 1) % this.order.length];
      tries++;
    }
    const w = this.pickWord();
    this.round = {
      drawerId: drawer,
      category: w.category,
      text: w.text,
      stage: 'intro',
      deadline: null,
      window: DRAW_SECONDS * 1000,
      guesses: [],
      solvedBy: null,
    };
    this.schedule(2500, () => this.startDrawing());
    this.changed();
  }

  startDrawing() {
    const r = this.round;
    if (!r) return;
    r.stage = 'drawing';
    r.deadline = Date.now() + DRAW_SECONDS * 1000;
    this.schedule(DRAW_SECONDS * 1000, () => this.endRound(false));
    this.changed();
  }

  guess(id, text) {
    const r = this.round;
    if (!r || r.stage !== 'drawing') return { error: 'Rysowanie nie trwa.' };
    if (id === r.drawerId) return { error: 'Rysujesz — nie zgadujesz.' };
    if (this.duel && this.pairs) {
      const pair = this.pairs.find(p => p.includes(r.drawerId));
      const partner = pair ? pair.find(x => x !== r.drawerId) : null;
      if (id !== partner) return { error: 'W trybie 1 na 1 zgaduje tylko partner.' };
    }
    if (r.solvedBy) return { error: 'Już odgadnięto.' };
    const t = String(text || '').trim().slice(0, 60);
    if (!t) return { error: 'Wpisz odpowiedź.' };
    const ok = norm(t) === norm(r.text);
    r.guesses.push({ playerId: id, text: t, correct: ok });
    if (ok) {
      r.solvedBy = id;
      r.stage = 'end';
      this.clear();
      r.deadline = null;
      this.total[id] = (this.total[id] || 0) + 100;
      this.total[r.drawerId] = (this.total[r.drawerId] || 0) + 50;
      this.changed();
      return { correct: true };
    }
    this.changed();
    return { correct: false };
  }

  solve(drawerId, solverId) {
    const r = this.round;
    if (!r || r.stage !== 'drawing') return { error: 'Rysowanie nie trwa.' };
    if (drawerId !== r.drawerId) return { error: 'Tylko rysujący może oznaczyć zgadnięcie.' };
    if (solverId === r.drawerId) return { error: 'Rysujący nie może być zgadującym.' };
    if (this.duel && this.pairs) {
      const pair = this.pairs.find(p => p.includes(r.drawerId));
      const partner = pair ? pair.find(x => x !== r.drawerId) : null;
      if (solverId !== partner) return { error: 'W trybie 1 na 1 zgaduje tylko partner.' };
    }
    if (r.solvedBy) return { error: 'Już odgadnięto.' };
    const solver = this.player(solverId);
    if (!solver) return { error: 'Nieznany gracz.' };
    r.solvedBy = solverId;
    r.stage = 'end';
    this.clear();
    r.deadline = null;
    this.total[solverId] = (this.total[solverId] || 0) + 100;
    this.total[r.drawerId] = (this.total[r.drawerId] || 0) + 50;
    this.changed();
    return {};
  }

  endRound() {
    const r = this.round;
    if (!r || r.stage !== 'drawing') return;
    this.clear();
    r.stage = 'end';
    r.deadline = null;
    this.changed();
  }

  next(by) {
    if (!this.room.isHost(by)) return { error: 'Tylko host może przejść dalej.' };
    const r = this.round;
    if (!r || r.stage !== 'end') return { error: 'Runda się jeszcze nie skończyła.' };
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
    if (r && r.drawerId === id && r.stage === 'drawing') this.endRound();
  }

  state(viewer) {
    const r = this.round;
    return {
      roundNo: this.roundNo,
      rounds: this.rounds,
      total: this.total,
      order: this.order,
      duel: this.duel,
      pairs: this.pairs,
      round: r && {
        drawerId: r.drawerId,
        category: r.category,
        word: (viewer === r.drawerId || r.stage === 'end') ? r.text : null,
        stage: r.stage,
        deadline: r.deadline,
        window: r.window,
        guesses: r.guesses,
        solvedBy: r.solvedBy,
      },
    };
  }
}

module.exports = { PictionaryGame };
module.exports.default = PictionaryGame;