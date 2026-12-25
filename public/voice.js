'use strict';
/**
 * Głos prowadzącego – synteza mowy wbudowana w przeglądarkę (po polsku).
 * Domyślnie mówi tylko u hosta, żeby przy graniu w jednym pokoju
 * nie gadało pięć telefonów naraz. Każdy może to zmienić przyciskiem 🗣️.
 */
const Voice = (() => {
  const synth = window.speechSynthesis;
  const supported = !!synth && typeof SpeechSynthesisUtterance !== 'undefined';
  let stored = localStorage.getItem('fam_voice'); // '1' | '0' | null (jeszcze nie ustawiono)
  let enabled = stored === '1';
  let voice = null;

  function pickVoice() {
    if (!supported) return;
    const voices = synth.getVoices();
    const pl = voices.filter(v => v.lang && v.lang.toLowerCase().startsWith('pl'));
    const pool = pl.length ? pl : voices;
    const maleTokens = ['adam', 'piotr', 'marek', 'tomasz', 'jan', 'pawel', 'paweł', 'krzysztof', 'michal', 'michał', 'andrzej', 'male', 'meski', 'męski'];
    const femaleTokens = ['paulina', 'anna', 'ewa', 'kasia', 'katarzyna', 'female', 'kobieta'];
    let best = null, bestScore = -Infinity;
    for (const v of pool) {
      const n = (v.name || '').toLowerCase();
      let sc = v.lang === 'pl-PL' ? 10 : 5;
      if (maleTokens.some(t => n.includes(t))) sc += 20;
      if (femaleTokens.some(t => n.includes(t))) sc -= 30;
      if (/google/i.test(n)) sc += 3;
      if (/natural|online/i.test(n)) sc += 2;
      if (sc > bestScore) { bestScore = sc; best = v; }
    }
    voice = best;
  }
  if (supported) {
    pickVoice();
    synth.addEventListener?.('voiceschanged', pickVoice);
  }

  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  let useFallback = false;
  let fallbackSrc = null;
  async function sayFallback(text) {
    if (Sound.muted || !text) return;
    try {
      if (fallbackSrc) { try { fallbackSrc.stop(); } catch (e) {} }
      window.Music?.duck(true);
      const r = await fetch('/tts?text=' + encodeURIComponent(text));
      if (!r.ok) { window.Music?.duck(false); try { alert('Serwer TTS błąd: ' + r.status); } catch (x) {} return; }
      const buf = await r.arrayBuffer();
      const ctx = window.Sound?.ctx;
      if (!ctx) { window.Music?.duck(false); try { alert('Brak kontekstu audio. Kliknij gdziekolwiek na TV.'); } catch (x) {} return; }
      const audioBuf = await ctx.decodeAudioData(buf);
      const src = ctx.createBufferSource();
      src.buffer = audioBuf;
      const g = ctx.createGain(); g.gain.value = 0.9;
      src.connect(g); g.connect(ctx.destination);
      src.onended = () => { window.Music?.duck(false); };
      src.start();
      fallbackSrc = src;
    } catch (e) { console.warn('tts fallback', e); window.Music?.duck(false); try { alert('Błąd lektora: ' + (e && e.message ? e.message : e)); } catch (x) {} }
  }
  function testSynth() {
    if (!supported || useFallback) return;
    try {
      const u = new SpeechSynthesisUtterance('test');
      u.lang = 'pl-PL';
      u.volume = 0;
      let started = false;
      u.onstart = () => { started = true; };
      synth.speak(u);
      setTimeout(() => { synth.cancel(); if (!started) useFallback = true; }, 700);
    } catch (e) { useFallback = true; }
  }
  function say(text, { interrupt = false, rate = 1.05, pitch = 1 } = {}) {
    if (!enabled || Sound.muted || !text) return;
    if (useFallback || !supported) { sayFallback(text); return; }
    if (interrupt) synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'pl-PL';
    if (voice) u.voice = voice;
    u.rate = rate;
    u.pitch = pitch;
    // muzyka cichnie, gdy mówi prowadzący
    u.onstart = () => window.Music?.duck(true);
    u.onend = u.onerror = () => { if (!synth.speaking) window.Music?.duck(false); };
    // jeśli synth nie zacznie mówić, przełącz na fallback
    let started = false;
    const prevStart = u.onstart;
    u.onstart = () => { started = true; prevStart(); };
    synth.speak(u);
    setTimeout(() => {
      if (!started && !synth.speaking) {
        synth.cancel();
        useFallback = true;
        sayFallback(text);
      }
    }, 900);
  }

  const ORD = ['', 'pierwsza', 'druga', 'trzecia', 'czwarta', 'piąta', 'szósta', 'siódma', 'ósma', 'dziewiąta', 'dziesiąta'];

  return {
    supported,
    testSynth,
    get enabled() { return enabled; },
    // pierwsze ustawienie: włączony tylko dla hosta
    initDefault(isHost) {
      if (stored !== null) return;
      enabled = !!isHost;
      stored = enabled ? '1' : '0';
    },
    toggle() {
      enabled = !enabled;
      stored = enabled ? '1' : '0';
      localStorage.setItem('fam_voice', stored);
      if (!enabled && supported) synth.cancel();
      else say('Głos prowadzącego włączony.', { interrupt: true });
      return enabled;
    },
    say,
    // --- gotowe kwestie prowadzącego ---
    round(n, last, category, mult) {
      const head = last ? 'Ostatnia runda!' : `Runda ${ORD[n] || n}.`;
      const bonus = mult === 3 ? ' Punkty razy trzy!' : mult === 2 ? ' Punkty razy dwa!' : '';
      say(`${head}${bonus} Kategoria: ${category}.`, { interrupt: true });
    },
    buzz() { say(pick(['Kto pierwszy?', 'Zgłaszajcie się!', 'Kto zna odpowiedź?'])); },
    hit(text) { say(pick([`${text}. Jest!`, `${text}. Mamy to!`, `${text}. Jest na tablicy!`]), { interrupt: true }); },
    topHit(text) { say(`${text}! Najlepsza odpowiedź!`, { interrupt: true, pitch: 1.1 }); },
    miss(status) {
      const t = {
        miss: ['Nie ma takiej odpowiedzi!', 'Niestety, nie ma!', 'Pudło!'],
        duplicate: ['Ta odpowiedź już padła!'],
        timeout: ['Czas minął!'],
        absent: ['Gracza nie ma, tracimy szansę.'],
      }[status] || ['Niestety!'];
      say(pick(t), { interrupt: true });
    },
    control(name) { say(`Kategorię gra ${name}!`); },
    steal(name) { say(`Trzy błędy! Przejęcie. ${name}, masz jedną szansę!`, { interrupt: true }); },
    stealTurn(name) { say(`${name}, Twoja kolej.`); },
    roundEnd(name, points, stolen) {
      say(stolen ? `Przejęcie udane! ${points} punktów dla: ${name}!` : `${points} punktów dla: ${name}!`);
    },
    noHit(again) { say(again ? 'Nikt nie trafił. Jeszcze jedna próba!' : 'Nikt nie trafił. Losujemy inną kategorię.'); },
    finalIntro(names, target) { say(`Wielki finał! Grają: ${names}. Cel: ${target} punktów.`, { interrupt: true }); },
    finalStart(name) { say(name ? `${name}, czas start!` : 'Czas start!', { interrupt: true }); },
    finalHandover(name) { say(`Teraz ${name}. Pamiętaj, nie możesz powtórzyć odpowiedzi!`, { interrupt: true }); },
    duplicate() { say('Powtórka! Podaj inną odpowiedź.', { interrupt: true }); },
    finalReveal2(texts, pts, names) {
      const part = (k) => pts[k] > 0 ? `${texts[k] || 'pas'}, ${pts[k]}.` : `${texts[k] || 'pas'}, zero.`;
      say(names.length > 1 ? `${part(0)} ${part(1)}` : part(0), { interrupt: true });
    },
    finalReveal(text, points) {
      say(points > 0 ? `${text || 'pas'}. ${points} punktów.` : `${text || 'Pas'}. Niestety, zero.`, { interrupt: true });
    },
    finalEnd(won, total, missing) {
      say(won ? `${total} punktów! Wygrana!` : `${total} punktów. Zabrakło ${missing}.`);
    },
    gameOver(name) { say(`Koniec gry! Wygrywa ${name}! Gratulacje!`); },
  };
})();
