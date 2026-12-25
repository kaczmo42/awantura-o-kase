'use strict';
/**
 * Dopasowywanie odpowiedzi graczy do odpowiedzi na tablicy.
 *
 * Poziomy (od najpewniejszego):
 *  1. całość: ta sama odpowiedź albo alias, z tolerancją literówek
 *     („MASŁO” = „maslo”, „masła” = „masło”)
 *  2. słowa: odmiana i inne formy tego samego słowa, z pominięciem słów
 *     typu „z”, „na”, „się”. Zalicza, gdy zgadza się kluczowe słowo odpowiedzi
 *     (zwykle ostatnie, np. „psa” w „Wyprowadzanie psa”) albo wszystkie jej słowa.
 *     Wygrywa odpowiedź, która wyjaśnia najwięcej słów gracza.
 *     „wychodzić z psem” = „Wyprowadzanie psa”, „ser żółty” = „Ser”,
 *     ale „piję herbatę” ≠ „Piję kawę”.
 * Gdy dwie zakryte odpowiedzi pasują tak samo dobrze – nie zaliczamy (niejednoznaczne),
 * więc wyliczanka „mleko masło jajka” nic nie daje.
 */

function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function lev(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

// Ile literówek dopuszczamy w zależności od długości hasła
function tolerance(len) {
  if (len <= 4) return 0;
  if (len <= 8) return 1;
  return 2;
}

// ---------- rdzenie słów ----------
const STOP = new Set(('z ze w we na do sie i o od po za przy dla a oraz lub albo to ten ta te jest sa ' +
  'moj moja moje moim swoj swoja swoje ja ty on ona my wy oni jak co nie tak bardzo duzo troche ' +
  'cos ktos jakis jakas jakies jego jej ich u pod nad przed przez bez').split(' '));

// Formy nieregularne (z wymianą w rdzeniu) -> wspólny rdzeń
const LEMMA = {
  pies: 'ps', psa: 'ps', psem: 'ps', psy: 'ps', psu: 'ps', psow: 'ps', psami: 'ps', piesek: 'ps', pieski: 'ps', pieskiem: 'ps',
  czlowiek: 'ludz', ludzie: 'ludz', ludzi: 'ludz', ludzmi: 'ludz',
  dziecko: 'dziec', dzieci: 'dziec', dzieckiem: 'dziec', dziecmi: 'dziec',
  kot: 'kot', kotek: 'kot', kotem: 'kot', koty: 'kot',
  oko: 'ocz', oczy: 'ocz', ucho: 'usz', uszy: 'usz',
  rece: 'rek', reka: 'rek', dom: 'dom', domu: 'dom', domem: 'dom',
  idz: 'chodz', ide: 'chodz', isc: 'chodz', idzie: 'chodz', chodze: 'chodz', chodzic: 'chodz',
  jem: 'jed', jesc: 'jed', je: 'jed', jedzenie: 'jed', zjadam: 'jed', zjesc: 'jed',
  spie: 'spa', spac: 'spa', spanie: 'spa', spi: 'spa', sen: 'spa', snu: 'spa',
};

// Końcówki fleksyjne (bez polskich znaków), od najdłuższych
const SUFFIXES = ['owaniem', 'owanie', 'owania', 'aniem', 'eniem', 'anie', 'enie', 'ania', 'enia', 'owac', 'ywac', 'iwac',
  'owie', 'ami', 'ach', 'ego', 'emu', 'ych', 'ymi', 'ich', 'imi', 'owi', 'uje', 'uja', 'esz', 'asz', 'ow', 'om', 'ej',
  'em', 'ie', 'ia', 'iu', 'ac', 'ec', 'ic', 'yc', 'am', 'a', 'e', 'i', 'o', 'u', 'y'];

function stem(word) {
  if (LEMMA[word]) return LEMMA[word];
  for (const suf of SUFFIXES) {
    if (word.length - suf.length >= 3 && word.endsWith(suf)) return word.slice(0, -suf.length);
  }
  return word;
}

function contentStems(text) {
  return normalize(text).split(' ').filter(w => w && !STOP.has(w)).map(stem);
}

function stemsMatch(a, b) {
  if (a === b) return true;
  const min = Math.min(a.length, b.length);
  if (min < 3) return false;
  // ten sam początek słowa (np. „telewiz” / „telewizj”)
  const shorter = a.length <= b.length ? a : b;
  const longer = shorter === a ? b : a;
  if (shorter.length >= 5 && longer.startsWith(shorter) && longer.length - shorter.length <= 2) return true;
  // literówka w dłuższym słowie
  return min >= 7 && a[0] === b[0] && lev(a, b) <= 1;
}

// ---------- poziom 1: całe hasło (z literówkami) ----------
function wholeScore(input, cand) {
  if (!cand) return Infinity;
  if (input === cand) return 0;
  if (input[0] !== cand[0]) return Infinity;      // literówka rzadko jest w pierwszej literze
  const d = lev(input, cand);
  return d <= tolerance(cand.length) ? d : Infinity;
}

// ---------- poziom 2: słowa i ich rdzenie ----------
// Zwraca ocenę dopasowania albo null:
//  covered – ile znaczących słów gracza „wyjaśnia” ta odpowiedź
//  last    – czy pasuje ostatnie słowo gracza (zwykle rzeczownik, np. „psem”)
//  full    – czy pasują wszystkie słowa odpowiedzi (inaczej: tylko kluczowe)
function wordScore(inStems, cand, isMain = true) {
  const cs = contentStems(cand);
  if (!cs.length || !inStems.length) return null;
  const candHit = cs.map(c => inStems.some(i => stemsMatch(i, c)));
  const full = candHit.every(Boolean);
  let key = cs.length - 1;
  while (key > 0 && cs[key].length < 3) key--;
  // samo kluczowe słowo wystarcza tylko dla głównej odpowiedzi (aliasy muszą pasować w całości)
  if (!full && !(isMain && candHit[key])) return null;
  const inHit = inStems.map(i => cs.some(c => stemsMatch(i, c)));
  return { covered: inHit.filter(Boolean).length, last: inHit[inHit.length - 1], full };
}
const better = (a, b) =>   // czy ocena a jest lepsza od b
  a.covered !== b.covered ? a.covered > b.covered
    : a.last !== b.last ? a.last
      : a.full !== b.full ? a.full : false;
const same = (a, b) => a.covered === b.covered && a.last === b.last && a.full === b.full;

/** Zwraca { index } najlepiej pasującej odpowiedzi albo { index: -1 }. */
function matchAnswer(text, answers) {
  const input = normalize(text);
  if (input.length < 2) return { index: -1 };

  // poziom 1 – całe hasło albo alias
  let best = -1;
  let bestScore = Infinity;
  answers.forEach((a, i) => {
    for (const c of [a.text, ...(a.aliases || [])]) {
      const s = wholeScore(input, normalize(c));
      if (s < bestScore || (s === bestScore && s !== Infinity && answers[best].revealed && !a.revealed)) {
        bestScore = s; best = i;
      }
    }
  });
  if (bestScore !== Infinity) return { index: best, score: bestScore };

  // poziom 2 – słowa (wyliczanka wielu słów nie przejdzie)
  const inStems = contentStems(input);
  if (!inStems.length || inStems.length > 4) return { index: -1 };
  if (/(^| )nie( |$)/.test(input)) return { index: -1 };   // „nie śpię” to nie „śpię”
  const scored = [];
  answers.forEach((a, i) => {
    let top = null;
    for (const [k, c] of [a.text, ...(a.aliases || [])].entries()) {
      const sc = wordScore(inStems, c, k === 0);
      if (sc && (!top || better(sc, top))) top = sc;
    }
    if (top) scored.push({ i, sc: top });
  });
  if (!scored.length) return { index: -1 };
  // wyliczanka: gracz wpisał kilka różnych odpowiedzi naraz
  //  – „mleko masło jajka” (słowa to wprost osobne odpowiedzi)
  //  – „kawa i prysznic”, „mleko, masło” (spójnik lub przecinek)
  // ale „spacer z psem” albo „stołowy tenis” to jedna odpowiedź
  const coverage = (cand) => inStems.map(st => contentStems(cand).some(c => stemsMatch(st, c)));
  const disjoint = (a, b) => a.every((x, k) => !(x && b[k]));
  const listed = /,|;|\/|\+|&| i | oraz | lub | albo /.test(' ' + String(text).toLowerCase() + ' ');
  const pool = scored.map(({ i }) => {
    const a = answers[i];
    const forms = listed ? [a.text, ...(a.aliases || [])] : [a.text];
    const cover = forms.filter(f => listed || wordScore(inStems, f)?.full).map(coverage)
      .reduce((acc, c) => acc ? acc.map((x, k) => x || c[k]) : c, null);
    return cover && cover.some(Boolean) ? cover : null;
  }).filter(Boolean);
  for (let x = 0; x < pool.length; x++)
    for (let y = x + 1; y < pool.length; y++)
      if (disjoint(pool[x], pool[y])) return { index: -1 };
  scored.sort((x, y) => (better(x.sc, y.sc) ? -1 : better(y.sc, x.sc) ? 1 : 0));
  const [first, second] = scored;
  if (second && same(first.sc, second.sc)) {
    // remis: wolimy jeszcze nieodkrytą odpowiedź, a jeśli obie zakryte – nie zgadujemy
    const fr = answers[first.i].revealed, sr = answers[second.i].revealed;
    if (fr === sr) return { index: -1 };
    return { index: fr ? second.i : first.i, score: 2 };
  }
  return { index: first.i, score: 2 };
}

module.exports = { normalize, lev, stem, matchAnswer, contentStems, stemsMatch, tolerance };
