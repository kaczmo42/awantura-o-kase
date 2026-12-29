'use strict';
const { matchAnswer, normalize } = require('./matcher');
const { WheelGame } = require('./wheel');
const { AuctionGame } = require('./awantura');
const { MacaoGame } = require('./macao');
const { PartyCrashersGame } = require('./partycrashers');
const { PictionaryGame } = require('./pictionary');
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const packsPath = path.join(__dirname, 'data', 'packs.json');
const packsGzPath = packsPath + '.gz';
let packsRaw;
try {
  packsRaw = fs.readFileSync(packsGzPath);
  packsRaw = zlib.gunzipSync(packsRaw).toString('utf8');
} catch (e) {
  packsRaw = fs.readFileSync(packsPath, 'utf8');
}
const PACKS = JSON.parse(packsRaw);

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 10;
const MAX_STRIKES = 3;
const FINAL_QUESTIONS = 5;
const FINAL_TARGET = 200;        // jak w TV: dwie osoby razem
const FINAL_EXTRA_SECONDS = 5;   // drugi finalista ma trochę więcej czasu
const MAX_SPECTATORS = 10;
const AVATARS = ['🦊', '🐼', '🐸', '🦁', '🐙', '🦄', '🐧', '🐯', '🐨', '🐵', '🦉', '🐝',
  '🦖', '🐳', '🍕', '🌵', '🍩', '🎸', '👽', '🤖', '👑', '🔥', '⚡', '🍀'];   // w TV jest 200 na dwie osoby – u nas finał gra jedna osoba

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Jeden pokój = jedna gra.
 *
 * Przebieg rundy (round.stage):
 *  buzz    – kilka sekund na „Zgłaszam się”; kolejność zgłoszeń = kolejność odpowiedzi
 *  faceoff – KAŻDY gracz podaje jedną odpowiedź (najpierw zgłoszeni, potem reszta)
 *  control – gracz z najwyżej punktowaną odpowiedzią gra kategorię do 3 błędów
 *  steal   – po 3 błędach pozostali (wg kolejności trafień) mają po 1 szansie;
 *            pierwsze trafienie zabiera całą pulę, brak trafień = pula dla grającego
 *  end     – podsumowanie, host przechodzi dalej
 */
class Room {
  constructor(code, onChange, options = {}) {
    this.code = code;
    this.onChange = onChange || (() => {});
    this.timing = { introMs: 3600, buzzMs: 6000, pauseMs: 2600, absentMs: 700, revealMs: 2400, ...(options.timing || {}) };
    this.packs = options.packs || PACKS;
    this.wheelOptions = options.wheel || {};
    this.awOptions = options.awantura || {};
    this.players = [];
    this.spectators = [];   // dołączyli w trakcie gry – oglądają, grają od następnej
    this.banned = new Set();
    this.hostId = null;
    this.settings = {
      mode: 'awantura',                      // familiada | wheel | awantura
      awRounds: 6, awFinal: true,
      wheelRounds: 4, wheelFinal: true,
      rounds: 5, answerSeconds: 20, stakes: 'rising', // none | double | rising
      packs: [this.packs[0].id], final: true, finalSeconds: 25,
      macaoHighlight: true,
      kalamburyDuel: false,
    };
    this.final = null;
    this.phase = 'lobby'; // lobby | playing | gameover
    this.roundNo = 0;
    this.round = null;
    this.used = new Set();
    this.timer = null;
  }

  // ---------- narzędzia ----------
  player(id) { return this.players.find(p => p.id === id); }
  changed() { this.onChange(this); }
  clearTimer() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }
  schedule(ms, fn) {
    this.clearTimer();
    this.timer = setTimeout(() => { this.timer = null; fn(); }, ms);
  }
  destroy() { this.clearTimer(); }
  connectedPlayers() { return this.players.filter(p => p.connected); }
  allRevealed() { return this.round.answers.every(a => a.revealed); }
  isHost(id) { return this.hostId === id; }
  // Mnożnik punktów w rundzie:
  //  double – ostatnia runda ×2
  //  rising – ostatnia ×3, przedostatnia ×2 (przy 2 rundach: ostatnia ×2)
  multiplierFor(n) {
    const total = this.settings.rounds;
    const fromEnd = total - n; // 0 = ostatnia
    if (total < 2 || this.settings.stakes === 'none') return 1;
    if (this.settings.stakes === 'double') return fromEnd === 0 ? 2 : 1;
    if (total === 2) return fromEnd === 0 ? 2 : 1;
    return fromEnd === 0 ? 3 : fromEnd === 1 ? 2 : 1;
  }
  pool() {
    const chosen = this.packs.filter(p => this.settings.packs.includes(p.id));
    return (chosen.length ? chosen : [this.packs[0]]).flatMap(p => p.categories);
  }
  pickCategory() {
    const all = this.pool();
    let free = all.filter(c => !this.used.has(c.name));
    if (!free.length) { this.used.clear(); free = [...all]; }
    const cat = free[Math.floor(Math.random() * free.length)];
    this.used.add(cat.name);
    return cat;
  }

  // ---------- gracze ----------
  freeAvatar() {
    const taken = new Set(this.players.map(p => p.avatar));
    const free = AVATARS.filter(a => !taken.has(a));
    return free[Math.floor(Math.random() * free.length)] || AVATARS[0];
  }

  addPlayer(id, rawName, opts = {}) {
    if (this.banned.has(id)) return { error: 'Host usunął Cię z tego pokoju.' };
    // Tryb wyświetlacza (TV): dołącza bez imienia, zawsze jako widz.
    if (opts.display) {
      // TV zawsze jest widzem – jeśli wcześniej był w graczach, przenosimy go do widzów
      const existingPlayer = this.player(id);
      if (existingPlayer) {
        this.players = this.players.filter(p => p.id !== id);
        if (this.hostId === id) this.hostId = this.players[0]?.id || this.spectators[0]?.id || null;
        if (!this.spectators.some(s => s.id === id)) {
          this.spectators.push({ id, name: existingPlayer.name, connected: true, display: true });
        } else {
          const sp = this.spectators.find(s => s.id === id);
          sp.connected = true; sp.display = true;
        }
        this.changed();
        return { spectator: true, display: true };
      }
      const existingSpec = this.spectators.find(s => s.id === id);
      if (existingSpec) { existingSpec.connected = true; existingSpec.display = true; this.changed(); return { spectator: true, display: true }; }
      let name = String(rawName || '').trim().slice(0, 16) || '📺 TV';
      const taken = new Set([...this.players, ...this.spectators].map(p => p.name.toLowerCase()));
      if (taken.has(name.toLowerCase())) {
        let i = 2;
        while (taken.has((name + ' ' + i).toLowerCase())) i++;
        name = name + ' ' + i;
      }
      this.spectators.push({ id, name, connected: true, display: true });
      this.changed();
      return { spectator: true, display: true };
    }
    const name = String(rawName || '').trim().slice(0, 16);
    const existing = this.player(id);
    if (existing) {
      existing.connected = true;
      if (!this.player(this.hostId)?.connected) this.hostId = id;
      this.changed();
      return {};
    }
    const spec = this.spectators.find(s => s.id === id);
    if (spec) {
      spec.connected = true;
      // Jeśli dołącza jako zwykły gracz (nie TV), zdejmij flagę wyświetlacza.
      if (!opts.display && spec.display) spec.display = false;
      // W poczekalni recovered widz staje się graczem od razu.
      if (this.phase === 'lobby' && !opts.display && !spec.display && this.players.length < MAX_PLAYERS) {
        const nameTaken = this.players.some(p => p.name.toLowerCase() === spec.name.toLowerCase());
        if (!nameTaken) {
          this.spectators = this.spectators.filter(s => s.id !== id);
          this.players.push({ id: spec.id, name: spec.name, score: 0, connected: true, avatar: spec.avatar || this.freeAvatar() });
          if (!this.hostId) this.hostId = id;
          this.changed();
          return {};
        }
      }
      this.changed();
      return { spectator: true, display: !!spec.display };
    }
    if (!name) return { error: 'Podaj imię.' };
    const nameTaken = [...this.players, ...this.spectators].some(p => p.name.toLowerCase() === name.toLowerCase());
    if (nameTaken) return { error: 'To imię jest już zajęte w tym pokoju.' };
    if (this.phase !== 'lobby') {
      if (this.spectators.length >= MAX_SPECTATORS) return { error: 'Za dużo widzów w pokoju.' };
      this.spectators.push({ id, name, connected: true });
      this.changed();
      return { spectator: true };
    }
    if (this.players.length >= MAX_PLAYERS) return { error: `Pokój jest pełny (max ${MAX_PLAYERS} graczy).` };
    this.players.push({ id, name, score: 0, connected: true, avatar: this.freeAvatar() });
    if (!this.hostId) this.hostId = id;
    this.changed();
    return {};
  }

  setAvatar(id, emoji) {
    const p = this.player(id);
    if (!p || this.phase !== 'lobby' || !AVATARS.includes(emoji)) return;
    if (this.players.some(o => o.id !== id && o.avatar === emoji)) return { error: 'Ten avatar jest już zajęty.' };
    p.avatar = emoji;
    this.changed();
  }

  transferHost(by, target) {
    if (!this.isHost(by) || by === target) return;
    const p = this.player(target);
    if (!p || !p.connected) return { error: 'Ten gracz jest offline.' };
    this.hostId = target;
    this.changed();
  }

  // Usunięcie gracza przez hosta – działa też w trakcie gry
  kick(by, target) {
    if (!this.isHost(by) || by === target) return;
    if (!this.player(target) && !this.spectators.some(s => s.id === target)) return;
    this.banned.add(target);
    this.removeFromRoom(target);
  }

  // Wyjście gracza z pokoju (własne) – działa w każdej fazie gry
  leaveRoom(id) {
    if (!this.player(id) && !this.spectators.some(s => s.id === id)) return;
    this.removeFromRoom(id);
  }

  removeFromRoom(target) {
    this.spectators = this.spectators.filter(s => s.id !== target);
    this.players = this.players.filter(p => p.id !== target);
    const r = this.round;
    if (this.phase === 'playing' && r) {
      if (r.turn === target) this.schedule(this.timing.absentMs, () => this.resolveTurn(target, null, 'absent'));
      if (r.stage === 'buzz') { r.buzzOrder = r.buzzOrder.filter(id => id !== target); this.checkAllBuzzed(); }
    }
    if (this.phase === 'final') this.finalPlayerGone(target);
    if (this.phase === 'wheel') this.wheel?.playerGone(target);
    if (this.phase === 'awantura') this.aw?.playerGone(target);
    if (this.phase === 'macao') this.macao?.playerGone(target);
    if (this.phase === 'kalambury') this.kalambury?.playerGone(target);
    if (this.phase === 'partycrashers') this.partycrashers?.playerGone(target);
    if (this.phase !== 'lobby' && this.players.length < MIN_PLAYERS) {
      // za mało graczy – wracamy do poczekalni
      this.clearTimer();
      this.phase = 'lobby'; this.round = null; this.final = null; this.wheel = null; this.aw = null; this.macao = null; this.kalambury = null; this.partycrashers = null; this.roundNo = 0;
      this.players.forEach(p => { p.score = 0; });
    }
    if (this.hostId === target) this.hostId = this.players[0]?.id || this.spectators[0]?.id || null;
    this.changed();
  }

  removePlayer(id) {
    this.spectators = this.spectators.filter(s => s.id !== id);
    if (this.phase !== 'lobby') return this.changed();
    this.players = this.players.filter(p => p.id !== id);
    if (this.hostId === id) this.hostId = this.players[0]?.id || null;
    this.changed();
  }

  setConnected(id, connected) {
    const spec = this.spectators.find(s => s.id === id);
    if (spec) { spec.connected = connected; this.changed(); return; }
    const p = this.player(id);
    if (!p) return;
    p.connected = connected;
    if (!connected && this.hostId === id) {
      const other = this.connectedPlayers()[0];
      if (other) this.hostId = other.id;
    }
    const r = this.round;
    if (!connected && r && this.phase === 'playing') {
      if (r.turn === id && r.deadline) this.schedule(this.timing.absentMs, () => this.resolveTurn(id, null, 'absent'));
      if (r.stage === 'buzz') this.checkAllBuzzed();
    }
    if (!connected && this.phase === 'final') this.finalPlayerGone(id);
    if (!connected && this.phase === 'wheel') this.wheel?.playerGone(id);
    if (!connected && this.phase === 'awantura') this.aw?.playerGone(id);
    // Macao: przy rozłączeniu zachowaj karty gracza (może wrócić); usuwamy tylko przy kick
    if (!connected && this.phase === 'macao') { /* nie usuwaj — karty zachowane */ }
    this.changed();
  }

  updateSettings(by, s = {}) {
    if (!this.isHost(by) || this.phase !== 'lobby') return;
    const clamp = (v, min, max, def) => {
      const n = parseInt(v, 10);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
    };
    this.settings.rounds = clamp(s.rounds, 1, 15, this.settings.rounds);
    this.settings.answerSeconds = clamp(s.answerSeconds, 5, 90, this.settings.answerSeconds);
    if (['none', 'double', 'rising'].includes(s.stakes)) this.settings.stakes = s.stakes;
    if (['familiada', 'wheel', 'awantura', 'macao', 'kalambury', 'partycrashers'].includes(s.mode)) this.settings.mode = s.mode;
    this.settings.awRounds = clamp(s.awRounds, 2, 12, this.settings.awRounds);
    if (typeof s.awFinal === 'boolean') this.settings.awFinal = s.awFinal;
    this.settings.wheelRounds = clamp(s.wheelRounds, 1, 8, this.settings.wheelRounds);
    if (typeof s.wheelFinal === 'boolean') this.settings.wheelFinal = s.wheelFinal;
    if (typeof s.macaoHighlight === 'boolean') this.settings.macaoHighlight = s.macaoHighlight;
    if (typeof s.kalamburyDuel === 'boolean') this.settings.kalamburyDuel = s.kalamburyDuel;
    if (typeof s.final === 'boolean') this.settings.final = s.final;
    this.settings.finalSeconds = clamp(s.finalSeconds, 10, 90, this.settings.finalSeconds);
    if (Array.isArray(s.packs)) {
      const ids = s.packs.filter(id => this.packs.some(p => p.id === id));
      if (ids.length) this.settings.packs = ids;
    }
    this.changed();
  }

  // ---------- przebieg gry ----------
  start(by) {
    if (!this.isHost(by)) return { error: 'Tylko host może rozpocząć grę.' };
    if (this.phase !== 'lobby') return { error: 'Gra już trwa.' };
    this.players = this.players.filter(p => p.connected);
    if (this.players.length < MIN_PLAYERS) return { error: `Potrzeba co najmniej ${MIN_PLAYERS} graczy.` };
    this.players.forEach(p => { p.score = 0; });
    this.used.clear();
    this.final = null;
    this.wheel = null;
    this.aw = null;
    this.macao = null;
    this.kalambury = null;
    if (this.settings.mode === 'awantura') {
      this.phase = 'awantura';
      new AuctionGame(this, this.awOptions);
      return {};
    }
    if (this.settings.mode === 'wheel') {
      this.phase = 'wheel';
      this.wheel = new WheelGame(this, this.wheelOptions);
      return {};
    }
    if (this.settings.mode === 'macao') {
      this.phase = 'macao';
      new MacaoGame(this);
      return {};
    }
    if (this.settings.mode === 'kalambury') {
      this.phase = 'kalambury';
      new PictionaryGame(this);
      return {};
    }
    if (this.settings.mode === 'partycrashers') {
      this.phase = 'partycrashers';
      new PartyCrashersGame(this);
      return {};
    }
    this.phase = 'playing';
    this.roundNo = 1;
    this.startRound();
    return {};
  }

  startRound() {
    const cat = this.pickCategory();

    this.round = {
      category: cat.name,
      answers: [...cat.answers]
        .sort((a, b) => b.points - a.points)
        .map(a => ({ text: a.text, points: a.points, aliases: a.aliases || [], revealed: false, by: null, late: false })),
      multiplier: this.multiplierFor(this.roundNo),
      pot: 0,
      stage: 'buzz',
      pass: 1,
      buzzOrder: [],
      queue: [], qi: 0,
      faceoff: {},          // playerId -> indeks trafionej odpowiedzi albo null
      controllerId: null,
      strikes: 0,
      stealQueue: [], si: 0,
      turn: null,
      deadline: null,
      winnerId: null,
      stolen: false,
      award: 0,
      banner: null,
      history: [],
      topHitId: null,
    };
    if (this.timing.introMs > 0) {
      // Plansza „RUNDA X” + odsłonięcie kategorii
      this.round.stage = 'intro';
      this.schedule(this.timing.introMs, () => this.beginBuzz());
      this.changed();
    } else {
      this.beginBuzz();
    }
  }

  beginBuzz() {
    const r = this.round;
    r.stage = 'buzz';
    r.buzzOrder = [];
    r.faceoff = {};
    r.turn = null;
    r.deadline = Date.now() + this.timing.buzzMs;
    this.schedule(this.timing.buzzMs, () => this.beginFaceoff());
    this.changed();
  }

  buzz(id) {
    const r = this.round;
    if (this.phase !== 'playing' || !r || r.stage !== 'buzz' || !this.player(id)) return;
    if (r.buzzOrder.includes(id)) return;
    r.buzzOrder.push(id);
    if (!this.checkAllBuzzed()) this.changed();
  }

  checkAllBuzzed() {
    const r = this.round;
    const everyone = this.connectedPlayers().every(p => r.buzzOrder.includes(p.id));
    if (everyone) { this.beginFaceoff(); return true; }
    return false;
  }

  beginFaceoff() {
    const r = this.round;
    if (r.stage !== 'buzz') return;
    this.clearTimer();
    const rest = shuffle(this.players.filter(p => !r.buzzOrder.includes(p.id)).map(p => p.id));
    r.queue = [...r.buzzOrder, ...rest];
    r.qi = 0;
    r.stage = 'faceoff';
    this.giveTurn(r.queue[0]);
  }

  giveTurn(id) {
    const r = this.round;
    r.turn = id;
    const p = this.player(id);
    if (!p || !p.connected) {
      // Nieobecny gracz automatycznie traci szansę
      r.deadline = null;
      this.schedule(this.timing.absentMs, () => this.resolveTurn(id, null, 'absent'));
    } else {
      const ms = this.settings.answerSeconds * 1000;
      r.deadline = Date.now() + ms;
      this.schedule(ms + 400, () => this.resolveTurn(id, null, 'timeout'));
    }
    this.changed();
  }

  answer(id, text) {
    const r = this.round;
    if (this.phase !== 'playing' || !r || r.turn !== id) return { error: 'To nie Twoja kolej.' };
    if (!['faceoff', 'control', 'steal'].includes(r.stage)) return { error: 'Teraz nie można odpowiadać.' };
    const t = String(text || '').trim().slice(0, 40);
    if (!t) return { error: 'Wpisz odpowiedź.' };
    this.resolveTurn(id, t, null);
    return {};
  }

  resolveTurn(id, text, forced) {
    const r = this.round;
    if (!r || r.turn !== id) return;
    this.clearTimer();

    let status;
    let index = -1;
    if (forced) {
      status = forced; // 'timeout' | 'absent'
    } else {
      const m = matchAnswer(text, r.answers);
      if (m.index < 0) status = 'miss';
      else if (r.answers[m.index].revealed) { status = 'duplicate'; index = m.index; }
      else {
        status = 'hit';
        index = m.index;
        const a = r.answers[index];
        a.revealed = true;
        a.by = id;
        r.pot += a.points;
      }
    }
    const hit = status === 'hit';
    r.history.push({
      playerId: id, text: text || '', status, index, stage: r.stage,
      points: hit ? r.answers[index].points : 0,
    });
    r.turn = null;
    r.deadline = null;

    if (r.stage === 'faceoff') {
      r.faceoff[id] = hit ? index : null;
      r.qi++;
      // Trafienie odpowiedzi nr 1 kończy pojedynek – kategoria od razu dla tego gracza
      if (hit && index === 0) { r.topHitId = id; return this.resolveFaceoff(); }
      if (r.qi < r.queue.length && !this.allRevealed()) return this.giveTurn(r.queue[r.qi]);
      return this.resolveFaceoff();
    }

    if (r.stage === 'control') {
      if (hit) {
        if (this.allRevealed()) return this.finishRound(id, false);
        return this.giveTurn(id);
      }
      r.strikes++;
      if (r.strikes >= MAX_STRIKES) return this.beginSteal();
      return this.giveTurn(id);
    }

    if (r.stage === 'steal') {
      if (hit) return this.finishRound(id, true);
      r.si++;
      if (r.si < r.stealQueue.length) return this.giveTurn(r.stealQueue[r.si]);
      return this.finishRound(r.controllerId, false);
    }
  }

  resolveFaceoff() {
    const r = this.round;
    // Gracze, którzy trafili, posortowani od najwyżej punktowanej odpowiedzi
    const hits = r.queue
      .filter(id => r.faceoff[id] !== null && r.faceoff[id] !== undefined)
      .sort((a, b) => r.faceoff[a] - r.faceoff[b]);

    if (!hits.length) {
      if (r.pass < 2) {
        r.pass++;
        r.banner = 'Nikt nie trafił – jeszcze jedna próba!';
        return this.pause(() => { r.banner = null; this.beginBuzz(); });
      }
      r.banner = 'Znowu pudło – losujemy inną kategorię';
      return this.pause(() => this.startRound());
    }

    r.controllerId = hits[0];
    // Kolejka przejęcia: najpierw trafienia wg miejsca na tablicy, potem pudła wg kolejności odpowiedzi
    r.stealQueue = [
      ...hits.slice(1),
      ...r.queue.filter(id => r.faceoff[id] === null || r.faceoff[id] === undefined),
    ];
    if (this.allRevealed()) return this.finishRound(r.controllerId, false);
    r.stage = 'control';
    r.strikes = 0;
    r.banner = r.topHitId
      ? `${this.player(r.controllerId).name} trafia NAJLEPSZĄ odpowiedź i gra kategorię!`
      : `${this.player(r.controllerId).name} gra kategorię!`;
    this.pause(() => { r.banner = null; this.giveTurn(r.controllerId); });
  }

  beginSteal() {
    const r = this.round;
    r.stage = 'steal';
    r.si = 0;
    if (!r.stealQueue.length) return this.finishRound(r.controllerId, false);
    r.banner = 'Trzy błędy! Szansa na przejęcie puli';
    this.pause(() => { r.banner = null; this.giveTurn(r.stealQueue[0]); });
  }

  pause(fn) {
    const r = this.round;
    r.turn = null;
    r.deadline = null;
    this.schedule(this.timing.pauseMs, fn);
    this.changed();
  }

  finishRound(winnerId, stolen) {
    const r = this.round;
    this.clearTimer();
    r.stage = 'end';
    r.turn = null;
    r.deadline = null;
    r.banner = null;
    r.winnerId = winnerId;
    r.stolen = stolen;
    r.award = r.pot * r.multiplier;
    const w = this.player(winnerId);
    if (w) w.score += r.award;
    r.answers.forEach(a => { if (!a.revealed) { a.revealed = true; a.late = true; } });
    this.changed();
  }

  next(by) {
    const r = this.round;
    if (!this.isHost(by) || this.phase !== 'playing' || !r || r.stage !== 'end') return;
    if (this.roundNo >= this.settings.rounds) {
      this.round = null;
      if (this.settings.final) return this.startFinal();
      this.phase = 'gameover';
      this.changed();
      return;
    }
    this.roundNo++;
    this.startRound();
  }

  // ---------- FINAŁ (dwie osoby, jak w TV) ----------
  // 1. Lider odpowiada na 5 pytań.
  // 2. Drugi finalista odpowiada na te same pytania. Nie widzi odpowiedzi lidera,
  //    ale nie może ich powtórzyć (powtórka = brzęczyk i trzeba odpowiedzieć jeszcze raz).
  // 3. Odsłaniamy pytanie po pytaniu – odpowiedzi obu finalistów naraz.
  //    Razem 200 pkt = wygrana.
  startFinal() {
    this.clearTimer();
    const ranking = [...this.players].filter(p => p.connected).sort((a, b) => b.score - a.score);
    const finalists = ranking.slice(0, 2).map(p => p.id);
    const questions = Array.from({ length: FINAL_QUESTIONS }, () => {
      const cat = this.pickCategory();
      return { category: cat.name, answers: [...cat.answers].sort((a, b) => b.points - a.points) };
    });
    this.phase = 'final';
    this.final = {
      finalists,
      questions,
      answers: [[], []],     // [gracz][pytanie] = { text, index, points }
      stage: 'intro',        // intro | answer1 | handover | answer2 | reveal | done
      deadline: null,
      revealed: 0,           // ile pytań już odsłonięto (oba finalistów naraz)
      total: 0,
      dups: 0,               // licznik powtórek (klient gra wtedy brzęczyk)
      won: false,
    };
    this.schedule(this.timing.introMs, () => this.beginFinalAnswers(0));
    this.changed();
  }

  beginFinalAnswers(k) {
    const f = this.final;
    f.stage = k === 0 ? 'answer1' : 'answer2';
    const p = this.player(f.finalists[k]);
    if (!p || !p.connected) return this.finishFinalAnswers(k);
    const ms = (this.settings.finalSeconds + (k === 1 ? FINAL_EXTRA_SECONDS : 0)) * 1000;
    f.deadline = Date.now() + ms;
    this.schedule(ms + 400, () => this.finishFinalAnswers(k));
    this.changed();
  }

  finalAnswer(id, text) {
    const f = this.final;
    if (this.phase !== 'final' || !f) return { error: 'Teraz nie można odpowiadać.' };
    const k = f.stage === 'answer1' ? 0 : f.stage === 'answer2' ? 1 : -1;
    if (k < 0 || f.finalists[k] !== id) return { error: 'Teraz nie można odpowiadać.' };
    const i = f.answers[k].length;
    if (i >= FINAL_QUESTIONS) return {};
    const t = String(text || '').trim().slice(0, 40);
    const q = f.questions[i];
    const m = t ? matchAnswer(t, q.answers) : { index: -1 };
    if (k === 1 && t) {
      const first = f.answers[0][i];
      const sameAnswer = first && first.index >= 0 && m.index === first.index;
      const sameText = first && first.text && normalize(first.text) === normalize(t);
      if (sameAnswer || sameText) {
        f.dups++;
        this.changed();
        return { error: 'duplicate', message: 'Ta odpowiedź już padła! Podaj inną.' };
      }
    }
    f.answers[k].push({ text: t, index: m.index, points: m.index >= 0 ? q.answers[m.index].points : 0 });
    if (f.answers[k].length >= FINAL_QUESTIONS) this.finishFinalAnswers(k);
    else this.changed();
    return {};
  }

  finishFinalAnswers(k) {
    const f = this.final;
    const want = k === 0 ? ['intro', 'answer1'] : ['handover', 'answer2'];
    if (!f || !want.includes(f.stage)) return;
    this.clearTimer();
    while (f.answers[k].length < FINAL_QUESTIONS) f.answers[k].push({ text: '', index: -1, points: 0 });
    f.deadline = null;
    if (k === 0 && f.finalists[1]) {
      f.stage = 'handover';   // teraz drugi finalista
      this.changed();
      return this.schedule(this.timing.pauseMs + 800, () => this.beginFinalAnswers(1));
    }
    while (f.answers[1].length < FINAL_QUESTIONS) f.answers[1].push({ text: '', index: -1, points: 0 });
    f.stage = 'reveal';
    this.changed();
    const step = () => {
      const i = f.revealed;
      f.total += f.answers[0][i].points + f.answers[1][i].points;
      f.revealed++;
      if (f.revealed < FINAL_QUESTIONS) {
        this.changed();
        return this.schedule(this.timing.revealMs, step);
      }
      f.stage = 'done';
      f.won = f.total >= FINAL_TARGET;
      this.changed();
    };
    this.schedule(this.timing.revealMs, step);
  }

  finalPlayerGone(id) {
    const f = this.final;
    if (!f) return;
    if (f.stage === 'answer1' && f.finalists[0] === id) this.finishFinalAnswers(0);
    if (f.stage === 'answer2' && f.finalists[1] === id) this.finishFinalAnswers(1);
  }

  endFinal(by) {
    if (!this.isHost(by) || this.phase !== 'final' || this.final?.stage !== 'done') return;
    this.phase = 'gameover';
    this.changed();
  }

  backToLobby(by) {
    if (!this.isHost(by)) return;
    this.clearTimer();
    this.phase = 'lobby';
    this.round = null;
    this.final = null;
    this.wheel = null;
    this.aw = null;
    this.macao = null;
    this.kalambury = null;
    this.partycrashers = null;
    this.roundNo = 0;
    this.players = this.players.filter(p => p.connected);
    for (const sp of this.spectators.filter(x => x.connected && !x.display)) {
      if (this.players.length >= MAX_PLAYERS) break;
      this.players.push({ id: sp.id, name: sp.name, score: 0, connected: true, avatar: this.freeAvatar() });
    }
    this.spectators = this.spectators.filter(x => x.connected && !this.player(x.id));
    this.players.forEach(p => { p.score = 0; });
    if (!this.player(this.hostId)) this.hostId = this.players[0]?.id || null;
    this.changed();
  }

  // Stan finału: odpowiedzi są tajne aż do odsłonięcia (finalista widzi swoje u siebie).
  finalState() {
    const f = this.final;
    if (!f) return null;
    const cell = (k, i) => {
      const a = f.answers[k][i];
      if (!a) return null;
      if (i >= f.revealed) return { answered: true };
      return { text: a.text, points: a.points, index: a.index };
    };
    return {
      finalists: f.finalists,
      stage: f.stage,
      deadline: f.deadline,
      answered: f.answers.map(a => a.length),
      revealed: f.revealed,
      total: f.total,
      dups: f.dups,
      won: f.won,
      seconds: [this.settings.finalSeconds, this.settings.finalSeconds + FINAL_EXTRA_SECONDS],
      questions: f.questions.map(q => q.category),
      rows: f.questions.map((q, i) => ({
        a: [cell(0, i), cell(1, i)],
        best: i < f.revealed ? { text: q.answers[0].text, points: q.answers[0].points } : null,
      })),
    };
  }

  // ---------- stan wysyłany do klientów (bez nieodkrytych odpowiedzi!) ----------
  publicState(viewer) {
    const r = this.round;
    return {
      code: this.code,
      hostId: this.hostId,
      phase: this.phase,
      settings: this.settings,
      roundNo: this.roundNo,
      packs: this.packs.map(p => ({ id: p.id, name: p.name, emoji: p.emoji, count: p.categories.length })),
      final: this.finalState(),
      limits: { finalTarget: FINAL_TARGET, finalQuestions: FINAL_QUESTIONS, revealMs: this.timing.revealMs, min: MIN_PLAYERS, max: MAX_PLAYERS, strikes: MAX_STRIKES, buzzMs: this.timing.buzzMs, introMs: this.timing.introMs },
      players: this.players.map(({ id, name, score, connected, avatar }) => ({
        id, name, connected, avatar,
                  score: this.wheel ? (this.wheel.total[id] || 0) : this.aw ? (this.aw.balance[id] ?? 0) : this.partycrashers ? (this.partycrashers.total[id] || 0) : score,
      })),
      wheel: this.wheel ? this.wheel.state() : null,
      aw: this.aw ? this.aw.state() : null,
      macao: this.macao ? this.macao.state(viewer) : null,
      kalambury: this.kalambury ? this.kalambury.state(viewer) : null,
      partycrashers: this.partycrashers ? this.partycrashers.state(viewer) : null,
      spectators: this.spectators.map(({ id, name, connected }) => ({ id, name, connected })),
      avatars: AVATARS,
      multipliers: Array.from({ length: this.settings.rounds }, (_, i) => this.multiplierFor(i + 1)),
      round: r && {
        category: r.category,
        multiplier: r.multiplier,
        pot: r.pot,
        stage: r.stage,
        pass: r.pass,
        buzzOrder: r.buzzOrder,
        queue: r.queue,
        qi: r.qi,
        faceoff: r.faceoff,
        controllerId: r.controllerId,
        strikes: r.strikes,
        stealQueue: r.stealQueue,
        si: r.si,
        turn: r.turn,
        deadline: r.deadline,
        winnerId: r.winnerId,
        stolen: r.stolen,
        award: r.award,
        topHitId: r.topHitId,
        banner: r.banner,
        history: r.history,
        answers: r.answers.map((a, i) => a.revealed
          ? { n: i + 1, text: a.text, points: a.points, by: a.by, late: a.late }
          : { n: i + 1 }),
      },
      serverNow: Date.now(),
    };
  }
}

module.exports = { Room, MIN_PLAYERS, MAX_PLAYERS };
