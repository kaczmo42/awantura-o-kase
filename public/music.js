'use strict';
/**
 * Muzyka w tle – oryginalne, zapętlone utwory generowane na żywo (Web Audio).
 * Trzy nastroje: poczekalnia (luźny groove), runda (lekki podkład), finał (napięcie).
 * Nie ma plików mp3. Domyślnie gra tylko u hosta, żeby przy grze w jednym pokoju
 * nie leciało kilka niezsynchronizowanych podkładów naraz. Przycisk 🎵 to zmienia.
 */
const Music = (() => {
  let stored = localStorage.getItem('fam_music'); // '1' | '0' | null
  let enabled = stored === '1';
  let want = null;        // utwór, który powinien grać
  let track = null;       // utwór, który faktycznie gra
  let bus = null;         // głośność muzyki
  let duckNode = null;    // ściszanie pod głos prowadzącego
  let timer = null;
  let nextTime = 0;
  let step = 0;           // numer szesnastki od początku utworu
  const LOOKAHEAD = 0.12;

  const f = m => 440 * Math.pow(2, (m - 69) / 12);   // nuta MIDI -> Hz

  // ---------- instrumenty ----------
  function env(c, t, a, d, peak) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    return g;
  }
  function osc(c, type, freq, t, dur, peak, { attack = 0.01, cutoff = null, detune = 0 } = {}) {
    const o = c.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune;
    const g = env(c, t, attack, dur, peak);
    let n = o;
    if (cutoff) { const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = cutoff; o.connect(fl); n = fl; }
    n.connect(g); g.connect(bus);
    o.start(t); o.stop(t + attack + dur + 0.05);
  }
  let noiseBuf = null;
  function noise(c, t, dur, peak, type, freq) {
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = c.createBufferSource(); s.buffer = noiseBuf;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = freq;
    const g = env(c, t, 0.002, dur, peak);
    s.connect(fl); fl.connect(g); g.connect(bus);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  const kick = (c, t, v = 0.55) => {
    const o = c.createOscillator(); const g = c.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + 0.25);
  };
  const clap = (c, t, v = 0.18) => noise(c, t, 0.1, v * 0.7, 'bandpass', 1500);
  const hat = (c, t, v = 0.05, open = false) => noise(c, t, open ? 0.12 : 0.03, v * 0.45, 'highpass', 8000);
  const bass = (c, t, m, dur, v = 0.22) => { osc(c, 'triangle', f(m), t, dur, v, { cutoff: 600 }); osc(c, 'sine', f(m - 12), t, dur, v * 0.6); };
  const pad = (c, t, notes, dur, v = 0.035) => notes.forEach(m => {
    v *= 1.7;
    osc(c, 'triangle', f(m), t, dur, v, { attack: 0.08 });
    osc(c, 'sawtooth', f(m), t, dur, v * 0.25, { attack: 0.12, cutoff: 1200, detune: 7 });
  });
  const pluck = (c, t, m, v = 0.06) => osc(c, 'square', f(m), t, 0.18, v, { cutoff: 2200, attack: 0.003 });
  const keys = (c, t, m, dur, v = 0.07) => {
    v *= 1.4; osc(c, 'sine', f(m), t, dur, v, { attack: 0.005 }); osc(c, 'triangle', f(m + 12), t, dur * 0.5, v * 0.25, { attack: 0.005 }); };
  const bell = (c, t, m, v = 0.05) => { osc(c, 'sine', f(m), t, 0.6, v, { attack: 0.003 }); osc(c, 'sine', f(m) * 2.76, t, 0.25, v * 0.3, { attack: 0.003 }); };

  // ---------- utwory (16 szesnastek na takt, 4 takty w pętli) ----------
  const _ = null;
  const TRACKS = {
    // Poczekalnia: pogodny groove I–vi–IV–V
    lobby: { phase: 'lobby',
      bpm: 108, volume: 0.9,
      chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]],
      roots: [36, 33, 41, 43],
      melody: [
        [72, _, 76, _, 79, _, 76, _, 74, _, 72, _, _, _, 67, _],
        [69, _, 72, _, 76, _, 72, _, 71, _, 69, _, _, _, 64, _],
        [65, _, 69, _, 72, _, 74, _, 72, _, 69, _, 67, _, 65, _],
        [67, _, 71, _, 74, _, 79, _, 77, _, 74, _, 71, _, _, _],
      ],
      play(c, t, s, bar, cycle) {
        const st = s % 16;
        if (st === 0) pad(c, t, this.chords[bar], this.spb * 16 * 0.95);
        if (st === 0 || st === 8) kick(c, t, 0.45);
        if (st === 4 || st === 12) clap(c, t, 0.12);
        if (st % 2 === 0) hat(c, t, st === 14 ? 0.05 : 0.035, st === 14);
        if ([0, 6, 8, 11].includes(st)) bass(c, t, this.roots[bar] + (st === 8 ? 12 : 0), this.spb * 1.6);
        if ([2, 10].includes(st)) this.chords[bar].forEach(m => keys(c, t, m, 0.25, 0.035));
        // melodia co drugi obieg, żeby nie męczyła
        const m = this.melody[bar][st];
        if (cycle % 2 === 1 && m) keys(c, t, m, this.spb * 1.8, 0.06);
      },
    },
    // Runda: cichy, lekki podkład z arpeggio – nie przeszkadza w myśleniu
    game: { phase: 'game',
      bpm: 116, volume: 0.75,
      chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]],
      roots: [36, 33, 41, 43],
      play(c, t, s, bar) {
        const st = s % 16;
        const ch = this.chords[bar];
        if (st % 2 === 0) pluck(c, t, ch[(st / 2) % 3] + (st >= 8 ? 12 : 0), 0.045);
        if (st === 0 || st === 8) { kick(c, t, 0.3); bass(c, t, this.roots[bar], this.spb * 3, 0.16); }
        if (st % 4 === 2) hat(c, t, 0.025);
        if (st === 0) pad(c, t, ch, this.spb * 16 * 0.95, 0.02);
      },
    },
    // Finał: moll, pulsujący bas, tykanie – napięcie
    final: { phase: 'final',
      bpm: 128, volume: 0.8,
      chords: [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]],
      roots: [33, 29, 38, 40],
      play(c, t, s, bar) {
        const st = s % 16;
        if (st % 4 === 0) kick(c, t, 0.4);
        if (st % 2 === 0) bass(c, t, this.roots[bar] + 12, this.spb * 0.9, 0.16);
        hat(c, t, st % 4 === 2 ? 0.04 : 0.018);
        if (st === 0) pad(c, t, this.chords[bar], this.spb * 16 * 0.95, 0.03);
        if (st === 12 && bar === 3) clap(c, t, 0.1);
        if (st === 6 || st === 14) bell(c, t, this.chords[bar][2] + 12, 0.035);
      },
    },
    // Poczekalnia 2: wolniejszy, spokojny (C-G-Am-F)
    lobby2: { phase: 'lobby', bpm: 96, volume: 0.85,
      chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
      roots: [36, 43, 33, 41],
      play(c, t, s, bar, cycle) {
        const st = s % 16;
        if (st === 0) pad(c, t, this.chords[bar], this.spb * 16 * 0.95);
        if (st === 0 || st === 8) kick(c, t, 0.35);
        if (st === 4 || st === 12) clap(c, t, 0.1);
        if (st % 2 === 0) hat(c, t, 0.03, st === 14);
        if ([0, 8].includes(st)) bass(c, t, this.roots[bar], this.spb * 3, 0.18);
        const m = [72, _, 69, _, 67, _, 65, _, 64, _, 62, _, 60, _, _, _][st];
        if (m) keys(c, t, m, this.spb * 1.6, 0.05);
      },
    },
    // Runda 2: bardziej rytmiczna, staccato
    game2: { phase: 'game', bpm: 124, volume: 0.7,
      chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
      roots: [36, 43, 33, 41],
      play(c, t, s, bar) {
        const st = s % 16;
        const ch = this.chords[bar];
        if (st % 2 === 0) pluck(c, t, ch[(st / 2) % 3] + (st >= 8 ? 12 : 0), 0.04);
        if (st === 0 || st === 8) { kick(c, t, 0.28); bass(c, t, this.roots[bar], this.spb * 2, 0.14); }
        if (st % 4 === 2) hat(c, t, 0.02);
        if (st === 0) pad(c, t, ch, this.spb * 16 * 0.9, 0.015);
      },
    },
    // Finał 2: szybszy, ostre akcenty
    final2: { phase: 'final', bpm: 136, volume: 0.8,
      chords: [[57, 60, 64], [52, 55, 59], [50, 53, 57], [55, 59, 62]],
      roots: [33, 40, 29, 36],
      play(c, t, s, bar) {
        const st = s % 16;
        if (st % 2 === 0) kick(c, t, 0.35);
        if (st % 2 === 0) bass(c, t, this.roots[bar] + 12, this.spb * 0.8, 0.15);
        hat(c, t, st % 4 === 2 ? 0.05 : 0.02);
        if (st === 0) pad(c, t, this.chords[bar], this.spb * 16 * 0.9, 0.025);
        if (st === 6 || st === 14) bell(c, t, this.chords[bar][1] + 12, 0.03);
      },
    },
    // Poczekalnia 3: funky disco
    lobby3: { phase: 'lobby', bpm: 112, volume: 0.9,
      chords: [[60, 64, 67], [65, 69, 72], [60, 64, 67], [62, 65, 69]],
      roots: [36, 41, 36, 38],
      play(c, t, s, bar, cycle) {
        const st = s % 16;
        if (st === 0) pad(c, t, this.chords[bar], this.spb * 16 * 0.95);
        if (st === 0 || st === 8) kick(c, t, 0.5);
        if (st === 4 || st === 12) clap(c, t, 0.15);
        if (st % 2 === 0) hat(c, t, 0.04, st === 14);
        if ([0, 3, 6, 8, 11, 14].includes(st)) bass(c, t, this.roots[bar] + (st >= 8 ? 12 : 0), this.spb * 1.2, 0.2);
        const m = [72, _, 76, 79, _, 76, 74, _, 72, _, 69, _, 71, _, 74, _][st];
        if (m && cycle % 2 === 0) pluck(c, t, m, 0.06);
      },
    },
    // Poczekalnia 4: chill lo-fi
    lobby4: { phase: 'lobby', bpm: 80, volume: 0.75,
      chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]],
      roots: [36, 33, 41, 43],
      play(c, t, s, bar) {
        const st = s % 16;
        if (st === 0) pad(c, t, this.chords[bar], this.spb * 16 * 0.95, 0.03);
        if (st === 0 || st === 8) kick(c, t, 0.25);
        if (st % 4 === 2) hat(c, t, 0.02);
        if (st === 0) bass(c, t, this.roots[bar] - 12, this.spb * 4, 0.14);
        if ([0, 4, 8, 12].includes(st)) keys(c, t, this.chords[bar][0] + 12, 0.6, 0.04);
      },
    },
    // Runda 3: 8-bit arcade
    game3: { phase: 'game', bpm: 150, volume: 0.7,
      chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]],
      roots: [36, 33, 41, 43],
      play(c, t, s, bar) {
        const st = s % 16;
        const ch = this.chords[bar];
        if (st % 2 === 0) pluck(c, t, ch[(st / 2) % 3] + (st >= 8 ? 12 : 0), 0.05);
        if (st === 0 || st === 8) { kick(c, t, 0.32); bass(c, t, this.roots[bar], this.spb * 1.5, 0.16); }
        if (st % 4 === 2) hat(c, t, 0.03);
        if (st === 0) pad(c, t, ch, this.spb * 16 * 0.9, 0.02);
      },
    },
    // Runda 4: driving rock
    game4: { phase: 'game', bpm: 132, volume: 0.8,
      chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
      roots: [36, 43, 33, 41],
      play(c, t, s, bar) {
        const st = s % 16;
        if (st % 4 === 0) kick(c, t, 0.4);
        if (st % 2 === 0) bass(c, t, this.roots[bar], this.spb * 1.0, 0.18);
        if (st % 2 === 1) hat(c, t, 0.03);
        if (st === 0) pad(c, t, this.chords[bar], this.spb * 16 * 0.9, 0.025);
        if (st === 0 || st === 8) clap(c, t, 0.12);
      },
    },
    // Finał 3: epic
    final3: { phase: 'final', bpm: 96, volume: 0.85,
      chords: [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]],
      roots: [33, 29, 38, 40],
      play(c, t, s, bar) {
        const st = s % 16;
        if (st === 0 || st === 8) kick(c, t, 0.45);
        if (st % 2 === 0) bass(c, t, this.roots[bar], this.spb * 1.8, 0.18);
        hat(c, t, st % 4 === 2 ? 0.04 : 0.02);
        if (st === 0) pad(c, t, this.chords[bar], this.spb * 16 * 0.95, 0.035);
        if (st === 4 || st === 12) bell(c, t, this.chords[bar][2] + 12, 0.04);
      },
    },
    // Finał 4: suspense
    final4: { phase: 'final', bpm: 70, volume: 0.7,
      chords: [[57, 60, 64], [52, 56, 59], [50, 53, 57], [55, 59, 62]],
      roots: [33, 40, 29, 36],
      play(c, t, s, bar) {
        const st = s % 16;
        if (st === 0 || st === 8) kick(c, t, 0.3);
        if (st % 4 === 0) bass(c, t, this.roots[bar] - 12, this.spb * 3, 0.16);
        hat(c, t, st % 4 === 2 ? 0.03 : 0.015);
        if (st === 0) pad(c, t, this.chords[bar], this.spb * 16 * 0.9, 0.025);
        if (st === 6 || st === 14) bell(c, t, this.chords[bar][0] + 24, 0.03);
      },
    },
  };
  Object.values(TRACKS).forEach(tr => { tr.spb = 60 / tr.bpm / 4; });

  // ---------- sekwencer ----------
  function tick() {
    const c = Sound.ctx;
    if (!c || c.state !== 'running' || !track) return;
    const tr = TRACKS[track];
    if (nextTime < c.currentTime) nextTime = c.currentTime + 0.05;
    while (nextTime < c.currentTime + LOOKAHEAD) {
      const bar = Math.floor(step / 16) % 4;
      const cycle = Math.floor(step / 64);
      try { tr.play(c, nextTime, step, bar, cycle); } catch (e) { /* pojedyncza nuta nie może zatrzymać muzyki */ }
      nextTime += tr.spb;
      step++;
    }
  }

  function ensureBus() {
    const c = Sound.ctx;
    if (!c) return null;
    if (!bus) {
      duckNode = c.createGain(); duckNode.gain.value = 1;
      bus = c.createGain(); bus.gain.value = 0;
      bus.connect(duckNode); duckNode.connect(Sound.out);
    }
    return c;
  }

  function fadeTo(v, sec = 0.6) {
    const c = ensureBus(); if (!c) return;
    bus.gain.cancelScheduledValues(c.currentTime);
    bus.gain.setValueAtTime(bus.gain.value, c.currentTime);
    bus.gain.linearRampToValueAtTime(v, c.currentTime + sec);
  }

  const BASE = 1.25;
  function apply() {
    const c = ensureBus(); if (!c) return;
    const target = enabled && !document.hidden ? want : null;
    if (target === track) return;
    if (!target) {                       // zatrzymanie
      fadeTo(0, 0.5);
      setTimeout(() => { if (!(enabled && want) || document.hidden) { track = null; clearInterval(timer); timer = null; } }, 550);
      return;
    }
    const start = () => {
      track = target; step = 0; nextTime = c.currentTime + 0.05;
      fadeTo(BASE * TRACKS[track].volume, 0.8);
      if (!timer) timer = setInterval(tick, 25);
    };
    if (track) { fadeTo(0, 0.4); setTimeout(start, 420); }   // płynne przejście między utworami
    else start();
  }

  // przeglądarka pozwala grać dopiero po kliknięciu – wtedy startujemy
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev =>
    window.addEventListener(ev, () => setTimeout(apply, 50), { passive: true }));
  document.addEventListener('visibilitychange', apply);

  return {
    tracks: Object.keys(TRACKS),
    get enabled() { return enabled; },
    initDefault(isHost) {
      if (stored !== null) return;
      enabled = !!isHost;
      stored = enabled ? '1' : '0';
      apply();
    },
    toggle() {
      enabled = !enabled;
      stored = enabled ? '1' : '0';
      localStorage.setItem('fam_music', stored);
      apply();
      return enabled;
    },
    play(name) { want = name; try { localStorage.setItem('fam_last_track', name); } catch (e) {} apply(); },
    playPhase(phase) {
      const candidates = Object.keys(TRACKS).filter(n => TRACKS[n].phase === phase);
      if (!candidates.length) return;
      // wybierz inny utwór niż aktualny, jeśli to możliwe
      // unikaj ostatniego utworu z poprzedniej sesji
      let last = null;
      try { last = localStorage.getItem('fam_last_track'); } catch (e) {}
      let pool = candidates;
      if (candidates.length > 1 && last && candidates.includes(last)) {
        pool = candidates.filter(n => n !== last);
      }
      let pick = pool[Math.floor(Math.random() * pool.length)];
      if (candidates.length > 1 && pick === track) {
        pick = candidates[(candidates.indexOf(pick) + 1) % candidates.length];
      }
      try { localStorage.setItem('fam_last_track', pick); } catch (e) {}
      want = pick;
      apply();
    },
    tracksForPhase(phase) { return Object.keys(TRACKS).filter(n => TRACKS[n].phase === phase); },
    // ściszenie pod głos prowadzącego i plansze
    duck(on) {
      const c = Sound.ctx; if (!c || !duckNode) return;
      duckNode.gain.cancelScheduledValues(c.currentTime);
      duckNode.gain.setValueAtTime(duckNode.gain.value, c.currentTime);
      duckNode.gain.linearRampToValueAtTime(on ? 0.3 : 1, c.currentTime + (on ? 0.15 : 0.6));
    },
  };
})();
