'use strict';
/**
 * Dźwięki generowane w przeglądarce (Web Audio) – bez żadnych plików mp3.
 * Przeglądarka pozwala grać dźwięk dopiero po pierwszym kliknięciu, więc
 * kontekst audio tworzymy przy pierwszej interakcji.
 */
const Sound = (() => {
  let ctx = null;
  let master = null;
  let muted = localStorage.getItem('fam_muted') === '1';

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.55;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev =>
    window.addEventListener(ev, ensure, { passive: true }));

  function tone(freq, start, dur, { type = 'sine', vol = 0.4, attack = 0.005, slideTo = null, filter = null } = {}) {
    const c = ensure(); if (!c || muted) return;
    const t0 = c.currentTime + start;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = osc;
    if (filter) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = filter;
      osc.connect(f); node = f;
    }
    node.connect(g); g.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  function noise(start, dur, { vol = 0.3, filter = 1200 } = {}) {
    const c = ensure(); if (!c || muted) return;
    const t0 = c.currentTime + start;
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = filter;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0);
  }

  const notes = { C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, B5: 987.77, C6: 1046.5, E6: 1318.5, G6: 1568 };

  return {
    get muted() { return muted; },
    // wspólny kontekst audio i wyjście (z wyciszaniem) – używa ich też muzyka
    get ctx() { return ensure(); },
    get out() { ensure(); return master; },
    toggle() {
      muted = !muted;
      localStorage.setItem('fam_muted', muted ? '1' : '0');
      if (master) master.gain.value = muted ? 0 : 0.55;
      return muted;
    },
    // trafienie – charakterystyczne „dzyń”
    hit() {
      tone(1318.5, 0, 0.9, { type: 'sine', vol: 0.35 });
      tone(1975.5, 0, 0.6, { type: 'sine', vol: 0.12 });
      tone(659.25, 0, 0.5, { type: 'triangle', vol: 0.15 });
    },
    // najlepsza odpowiedź – podwójne „dzyń” + akord
    topHit() {
      this.hit();
      tone(1568, 0.18, 0.9, { vol: 0.3 });
      [notes.C5, notes.E5, notes.G5, notes.C6].forEach((f, i) => tone(f, 0.3 + i * 0.07, 0.8, { type: 'triangle', vol: 0.18 }));
    },
    // błąd – brzęczyk
    wrong() {
      tone(98, 0, 0.75, { type: 'sawtooth', vol: 0.3, filter: 900 });
      tone(104, 0, 0.75, { type: 'square', vol: 0.18, filter: 700 });
    },
    // powtórka w finale – podwójny, niski brzęczyk
    dup() {
      tone(140, 0, 0.18, { type: 'square', vol: 0.25, filter: 800 });
      tone(140, 0.24, 0.32, { type: 'square', vol: 0.25, filter: 800 });
      tone(70, 0, 0.56, { type: 'sawtooth', vol: 0.2, filter: 500 });
    },
    // młotek licytatora
    gavel() {
      noise(0, 0.08, { vol: 0.5, filter: 700 }); tone(180, 0, 0.12, { type: 'sine', vol: 0.35, slideTo: 90 });
      noise(0.16, 0.08, { vol: 0.6, filter: 650 }); tone(170, 0.16, 0.16, { type: 'sine', vol: 0.4, slideTo: 80 });
    },
    // brzęk monet
    cash() {
      [0, 0.06, 0.11, 0.18, 0.24, 0.33].forEach((t, i) => tone(2000 + (i % 3) * 420, t, 0.25, { type: 'sine', vol: 0.12 }));
      tone(1318.5, 0.4, 0.7, { type: 'triangle', vol: 0.15 });
    },
    // zgłoszenie
    buzz() { tone(740, 0, 0.12, { type: 'square', vol: 0.18, slideTo: 1100 }); },
    // tykanie zegara
    tick(urgent) { tone(urgent ? 1800 : 1300, 0, 0.05, { type: 'square', vol: urgent ? 0.1 : 0.05 }); },
    // początek rundy
    intro() {
      const seq = [notes.G5, notes.C6, notes.E6, notes.G6];
      seq.forEach((f, i) => tone(f / 2, i * 0.12, 0.35, { type: 'triangle', vol: 0.25 }));
      tone(notes.C5, 0.5, 1.0, { type: 'triangle', vol: 0.2 });
      tone(notes.E5, 0.5, 1.0, { type: 'triangle', vol: 0.15 });
      tone(notes.G5, 0.5, 1.0, { type: 'triangle', vol: 0.15 });
    },
    // przejęcie – werbel
    drumroll() {
      for (let i = 0; i < 18; i++) noise(i * 0.05, 0.06, { vol: 0.12 + i * 0.012, filter: 1800 });
      noise(0.95, 0.4, { vol: 0.4, filter: 300 });
      tone(65, 0.95, 0.5, { type: 'sine', vol: 0.4 });
    },
    // przejście / nowy etap
    whoosh() { noise(0, 0.35, { vol: 0.15, filter: 2500 }); tone(300, 0, 0.3, { type: 'sine', vol: 0.08, slideTo: 900 }); },
    // odsłanianie nieodgadniętych odpowiedzi
    reveal() { tone(520, 0, 0.18, { type: 'triangle', vol: 0.12 }); },
    // wygrana rundy
    fanfare() {
      const seq = [notes.C5, notes.E5, notes.G5, notes.C6, notes.G5, notes.C6];
      const t = [0, 0.12, 0.24, 0.36, 0.56, 0.68];
      seq.forEach((f, i) => tone(f, t[i], i === 5 ? 1.1 : 0.22, { type: 'square', vol: 0.12, filter: 3000 }));
      [notes.C5, notes.E5, notes.G5].forEach(f => tone(f, 0.68, 1.1, { type: 'triangle', vol: 0.12 }));
    },
    // koniec gry
    finale() {
      this.fanfare();
      [notes.F5, notes.A5, notes.C6, notes.F5 * 2].forEach((f, i) => tone(f, 1.3 + i * 0.13, 0.3, { type: 'square', vol: 0.1, filter: 3000 }));
      [notes.C5, notes.E5, notes.G5, notes.C6].forEach(f => tone(f, 1.9, 1.6, { type: 'triangle', vol: 0.12 }));
    },
    join() { tone(880, 0, 0.1, { vol: 0.15 }); tone(1320, 0.08, 0.15, { vol: 0.15 }); },
  };
})();
