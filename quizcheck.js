'use strict';
/**
 * Sprawdzanie odpowiedzi w quizach (Awantura o kasę) – ostrzej niż w Familiadzie:
 *  - liczby porównujemy dokładnie („w 1410 roku” = 1410, ale 1411 ≠ 1410),
 *  - zaliczamy całą odpowiedź lub alias z literówkami albo gdy padły WSZYSTKIE
 *    znaczące słowa odpowiedzi (np. „Sobieski” jest aliasem, „Jan Sobieski” też przejdzie),
 *  - jeśli wpis pasuje do któregoś z błędnych wariantów – to błąd
 *    („tenis stołowy” to nie „tenis”, „biegi narciarskie” to nie „skoki narciarskie”).
 */
const { normalize, lev, contentStems, stemsMatch, tolerance } = require('./matcher');

const digits = s => (normalize(s).match(/\d+/g) || []).join(' ');

function fits(input, cand) {
  const a = normalize(input), b = normalize(cand);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a[0] === b[0] && lev(a, b) <= tolerance(b.length)) return true;
  const ins = contentStems(a), cs = contentStems(b);
  return cs.length > 0 && cs.every(c => ins.some(i => stemsMatch(i, c)));
}

function isCorrect(input, q) {
  const text = String(input || '').trim();
  if (!text) return false;
  // pytanie liczbowe
  if (/^\d+$/.test(normalize(q.a))) {
    const want = [q.a, ...(q.aliases || [])].map(digits).filter(Boolean);
    const got = digits(text);
    if (got) return want.includes(got);
  }
  const forms = [q.a, ...(q.aliases || [])];
  if (!forms.some(f => fits(text, f))) return false;
  // dokładne trafienie w poprawną formę zawsze wygrywa
  if (forms.some(f => normalize(f) === normalize(text))) return true;
  return !(q.wrong || []).some(w => fits(text, w));
}

module.exports = { isCorrect };
