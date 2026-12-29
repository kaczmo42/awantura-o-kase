'use strict';
const fs = require('fs');
const dir = 'C:/Users/kaczm/awantura-o-kase/';

function edit(file, pairs) {
  const p = dir + file;
  let s = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  for (const [a, b] of pairs) {
    if (!s.includes(a)) throw new Error(file + ': not found:\n' + a);
    s = s.replace(a, b);
  }
  fs.writeFileSync(p, s);
  console.log(file + ': ok');
}

edit('macao.js', [
  // playable(): 2 na stosie 2 — dowolny kolor, kara się sumuje
  [
`      if (p.type === 'draw23') {
        if (card.suit !== p.suit) return false;
        if (card.rank === '2' || card.rank === '3') {
          // 2 można obronić 2 lub 3; 3 tylko 3 (nie 2)
          if (p.rank === '3' && card.rank === '2') return false;
          return true;
        }
        // król♥/król♠ dokłada się do kary 2/3, gdy ma ten sam znaczek
        if (card.rank === 'K' && (card.suit === '♥' || card.suit === '♠')) return true;
        return false;
      }`,
`      if (p.type === 'draw23') {
        // 2 na stosie 2 można przykryć dwójką w dowolnym kolorze — kara się sumuje dla kolejnego gracza
        if (card.rank === '2') return p.rank !== '3';
        if (card.suit !== p.suit) return false;
        if (card.rank === '3') return true;
        // król♥/król♠ dokłada się do kary 2/3, gdy ma ten sam znaczek
        if (card.rank === 'K' && (card.suit === '♥' || card.suit === '♠')) return true;
        return false;
      }`
  ],
  // walidacja zagrania obrony
  [
`      if (p.type === 'draw23' && (firstCard.rank === '2' || firstCard.rank === '3') && firstCard.suit === p.suit) {
        if (!(p.rank === '3' && firstCard.rank === '2')) valid = true;
      }`,
`      if (p.type === 'draw23' && firstCard.rank === '2' && p.rank !== '3') valid = true;
      if (p.type === 'draw23' && firstCard.rank === '3' && firstCard.suit === p.suit) valid = true;`
  ],
  // przejście stosu 2/3 dalej
  [
`      if (p.type === 'draw23' && (card.rank === '2' || card.rank === '3') && card.suit === p.suit && !(p.rank === '3' && card.rank === '2')) {`,
`      if (p.type === 'draw23' && ((card.rank === '2' && p.rank !== '3') || (card.rank === '3' && card.suit === p.suit))) {`
  ],
]);

edit('public/macao-ui.js', [
  [
`    if (pending.type === 'draw23') {
      if (card.suit !== pending.suit) return false;
      if (card.rank === '2' || card.rank === '3') {
        if (pending.rank === '3' && card.rank === '2') return false;
        return true;
      }
      if (card.rank === 'K' && (card.suit === '♥' || card.suit === '♠')) return true;
      return false;
    }`,
`    if (pending.type === 'draw23') {
      // 2 na stosie 2 — dowolny kolor
      if (card.rank === '2') return pending.rank !== '3';
      if (card.suit !== pending.suit) return false;
      if (card.rank === '3') return true;
      if (card.rank === 'K' && (card.suit === '♥' || card.suit === '♠')) return true;
      return false;
    }`
  ],
]);
