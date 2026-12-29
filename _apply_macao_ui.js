'use strict';
const fs = require('fs');
const p = 'C:/Users/kaczm/awantura-o-kase/public/macao-ui.js';
let s = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const a = `        return false;
      }
      if (card.rank === 'Q' && card.suit === '♠') return true;
      if (card.rank === 'K' && card.suit === '♥') return true;
      return false;
    }`;
const b = `        return false;
      }
      // po królu ♠ nie można bronić się damą pik — tylko król ♥
      if (card.rank === 'K' && card.suit === '♥') return true;
      return false;
    }`;
if (!s.includes(a)) throw new Error('not found');
s = s.replace(a, b);
fs.writeFileSync(p, s);
console.log('ui ok');
