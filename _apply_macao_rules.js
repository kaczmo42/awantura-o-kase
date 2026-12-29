'use strict';
const fs = require('fs');
const dir = 'C:/Users/kaczm/awantura-o-kase/';

function edit(file, pairs) {
  const p = dir + file;
  let s = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  const orig = s;
  for (const [a, b] of pairs) {
    if (!s.includes(a)) throw new Error(file + ': not found:\n' + a);
    s = s.replace(a, b);
  }
  if (s === orig) throw new Error(file + ': no change');
  fs.writeFileSync(p, s);
  console.log(file + ': ok');
}

edit('macao.js', [
  // 1a. playable(): po królu ♠ bez obrony Q♠
  [
`        if (p.king === 'spades') {
          if (card.rank === 'Q' && card.suit === '♠') return true;
          if (card.rank === 'K' && card.suit === '♥') return true; // obrona K♠
          return false;
        }`,
`        if (p.king === 'spades') {
          // po królu ♠ nie można bronić się damą pik — tylko król ♥ przebija karę
          if (card.rank === 'K' && card.suit === '♥') return true; // obrona K♠
          return false;
        }`
  ],
  // 1b. walidacja zagrania obrony po królu ♠
  [
`        if (p.king === 'spades') {
          if (firstCard.rank === 'Q' && firstCard.suit === '♠') valid = true;
          if (firstCard.rank === 'K' && firstCard.suit === '♥') valid = true;
        }`,
`        if (p.king === 'spades') {
          if (firstCard.rank === 'K' && firstCard.suit === '♥') valid = true;
        }`
  ],
  // 2. przy żądaniu waleta można rzucić każdą liczbę kart (1, 2, 3, ...)
  [
`    // nie można zagrać dokładnie 2 kart
    if (indices.length === 2) return { error: 'Nie można zagrać dokładnie 2 kart.' };
    const firstCard = cards[0];
    const pendingOwner = this.pending && this.pending.owner === by;`,
`    const firstCard = cards[0];
    const pendingOwner = this.pending && this.pending.owner === by;
    // nie można zagrać dokładnie 2 kart (wyjątek: odpowiedź na żądanie waleta — można rzucić 1, 2, 3, ... kart)
    if (indices.length === 2 && !(pendingOwner && this.pending.type === 'jackDemand')) return { error: 'Nie można zagrać dokładnie 2 kart.' };`
  ],
]);

edit('public/macao-ui.js', [
  [
`      if (pending.king === 'spades') {
        if (card.rank === 'Q' && card.suit === '♠') return true;
        if (card.rank === 'K' && card.suit === '♥') return true;
        return false;
      }`,
`      if (pending.king === 'spades') {
        if (card.rank === 'K' && card.suit === '♥') return true;
        return false;
      }`
  ],
]);
