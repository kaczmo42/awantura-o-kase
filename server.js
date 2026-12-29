'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { Room } = require('./game');
const { MsEdgeTTS, OUTPUT_FORMAT, ProsodyOptions } = require('msedge-tts');

const PORT = process.env.PORT || 3000;
const LOBBY_LEAVE_MS = 30 * 1000;       // gracz rozłączony w lobby znika po 30 s
const EMPTY_ROOM_MS = 10 * 60 * 1000;   // pusty pokój usuwany po 10 min

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const rooms = new Map();

app.set('trust proxy', true); // za proxy hostingu (Render) link w QR będzie https://
app.use(express.static(path.join(__dirname, 'public'), { etag: false, lastModified: false, setHeaders: (res) => { res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate'); res.set('Pragma', 'no-cache'); res.set('Expires', '0'); } }));
app.get('/health', (req, res) => res.send('ok'));
// Krótkie adresy: /g (gracz na telefonie), /tv (ekran TV). Z kodem w ścieżce: /g/KOD, /tv/KOD
const sendIndex = (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html'));
app.get(['/tv', '/t'], sendIndex);
app.get(['/g', '/p', '/m'], sendIndex);
app.get(['/g/:code', '/p/:code', '/m/:code'], (req, res) => {
  const code = String(req.params.code).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  res.redirect(code ? `/?room=${code}` : '/');
});
app.get(['/tv/:code', '/t/:code'], (req, res) => {
  const code = String(req.params.code).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  res.redirect(code ? `/tv?room=${code}` : '/tv');
});
// TTS fallback (dla przeglądarek bez speechSynthesis, np. niektóre TV)
app.get('/tts', async (req, res) => {
  const text = String(req.query.text || '').slice(0, 200);
  if (!text) return res.sendStatus(400);
  // Naturalny kobiecy głos (Edge TTS, pl-PL-ZofiaNeural) z ciepłą intonacją.
  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata('pl-PL-ZofiaNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const prosody = new ProsodyOptions();
    prosody.rate = 0.95;    // nieco wolniej – cieplej
    prosody.pitch = '+1st'; // nieco wyżej – naturalnie dla głosu kobiecego
    const { audioStream } = tts.toStream(text, prosody);
    const chunks = [];
    await new Promise((resolve, reject) => {
      audioStream.on('data', d => chunks.push(d));
      audioStream.on('close', resolve);
      audioStream.on('error', reject);
    });
    const buf = Buffer.concat(chunks);
    if (!buf.length) throw new Error('empty');
    res.set('Content-Type', 'audio/mpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(buf);
    return;
  } catch (e) {
    console.warn('edge tts fail', e && e.message);
    res.sendStatus(502);
  }
});

// Kod QR z linkiem zaproszenia
app.get('/qr/:code', async (req, res) => {
  const code = String(req.params.code).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  const url = `${req.protocol}://${req.get('host')}/?room=${code}`;
  try {
    const png = await QRCode.toBuffer(url, { margin: 1, width: 260, color: { dark: '#0b1640', light: '#ffffff' } });
    res.type('png').send(png);
  } catch {
    res.sendStatus(500);
  }
});

function genCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // bez I i O, żeby się nie myliły
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  } while (rooms.has(code));
  return code;
}

// Każdy dostaje swój stan (w finale drugi finalista nie widzi odpowiedzi lidera)
function broadcast(room) {
  const ids = io.sockets.adapter.rooms.get(room.code);
  if (!ids) return;
  for (const id of ids) {
    const s = io.sockets.sockets.get(id);
    if (s) s.emit('state', room.publicState(s.data.pid));
  }
}

function getRoom(code) {
  return rooms.get(String(code || '').toUpperCase());
}

function checkEmpty(room) {
  clearTimeout(room.emptyTimer);
  if (!room.players.some(p => p.connected)) {
    room.emptyTimer = setTimeout(() => {
      if (!room.players.some(p => p.connected)) {
        room.destroy();
        rooms.delete(room.code);
      }
    }, EMPTY_ROOM_MS);
  }
}

io.on('connection', socket => {
  const ack = fn => (typeof fn === 'function' ? fn : () => {});

  function attach(room, pid) {
    socket.data.code = room.code;
    socket.data.pid = pid;
    socket.join(room.code);
    room.sockets = room.sockets || new Map();
    room.sockets.set(pid, (room.sockets.get(pid) || 0) + 1);
    clearTimeout(room.emptyTimer);
  }

  socket.on('create', ({ name, pid } = {}, cb) => {
    cb = ack(cb);
    if (!pid) return cb({ error: 'Brak identyfikatora gracza.' });
    const code = genCode();
    const room = new Room(code, broadcast);
    rooms.set(code, room);
    const res = room.addPlayer(pid, name);
    if (res.error) { rooms.delete(code); return cb(res); }
    attach(room, pid);
    cb({ code });
    broadcast(room);
  });

  socket.on('join', ({ code, name, pid, display } = {}, cb) => {
    cb = ack(cb);
    const room = getRoom(code);
    if (!room) return cb({ error: 'Nie ma pokoju o takim kodzie.' });
    if (!pid) return cb({ error: 'Brak identyfikatora gracza.' });
    // Powrót po rozłączeniu: jeśli gracz o tym nicku już jest w pokoju, użyj jego id (zachowaj karty)
    if (!display && name) {
      const existing = room.players.find(p => p.name.toLowerCase() === String(name).trim().toLowerCase());
      if (existing) pid = existing.id;
    }
    const res = room.addPlayer(pid, name, { display: !!display });
    if (res.error) return cb(res);
    attach(room, pid);
    cb({ code: room.code, spectator: !!res.spectator, display: !!res.display });
    broadcast(room);
  });

  // Akcje w trakcie gry
  const withRoom = handler => (payload, cb) => {
    cb = ack(cb);
    const room = getRoom(socket.data.code);
    if (!room) return cb({ error: 'Pokój nie istnieje.' });
    const res = handler(room, socket.data.pid, payload) || {};
    cb(res);
  };

  socket.on('settings', withRoom((room, pid, s) => room.updateSettings(pid, s)));
  socket.on('start', withRoom((room, pid) => room.start(pid)));
  socket.on('buzz', withRoom((room, pid) => room.buzz(pid)));
  socket.on('answer', withRoom((room, pid, p) => room.answer(pid, p && p.text)));
  socket.on('next', withRoom((room, pid) => room.next(pid)));
  socket.on('final-answer', withRoom((room, pid, p) => room.finalAnswer(pid, p && p.text)));
  socket.on('final-end', withRoom((room, pid) => room.endFinal(pid)));
  socket.on('avatar', withRoom((room, pid, p) => room.setAvatar(pid, p && p.emoji)));
  socket.on('host', withRoom((room, pid, p) => room.transferHost(pid, p && p.id)));
  socket.on('kick', withRoom((room, pid, p) => {
    const target = p && p.id;
    const res = room.kick(pid, target);
    // wyrzucony dostaje komunikat i zostaje odłączony od pokoju
    for (const [, s] of io.of('/').sockets) {
      if (s.data.code === room.code && s.data.pid === target) {
        s.emit('kicked');
        s.leave(room.code);
        s.data.code = null;
      }
    }
    room.sockets?.delete(target);
    return res;
  }));
  // Koło Fortuny: jedna wiadomość z nazwą akcji
  socket.on('wheel', withRoom((room, pid, p = {}) => {
    const w = room.wheel;
    if (!w || room.phase !== 'wheel') return { error: 'Gra nie trwa.' };
    switch (p.action) {
      case 'spin': return w.spin(pid);
      case 'letter': return w.letter(pid, p.value);
      case 'vowel': return w.vowel(pid, p.value);
      case 'solve-start': return w.startSolve(pid);
      case 'solve': return w.solve(pid, p.value);
      case 'next': return w.next(pid);
      case 'final-pick': return w.finalPick(pid, p.value);
      case 'final-solve': return w.finalSolve(pid, p.value);
      case 'finish': return w.finish(pid);
      default: return { error: 'Nieznana akcja.' };
    }
  }));
  // Macao
  socket.on('macao', withRoom((room, pid, p = {}) => {
    const g = room.macao;
    if (!g || room.phase !== 'macao') return { error: 'Gra nie trwa.' };
    switch (p.action) {
      case 'play': return g.play(pid, p.cardIndex, p.chosenSuit, p.demanded, p.declared);
      case 'draw': return g.draw(pid);
      case 'callMacao': return g.callMacao(pid);
      case 'reportMacao': return g.reportMacao(pid, p.target);
      default: return { error: 'Nieznana akcja.' };
    }
  }));
  // Party Crashers
  socket.on('partycrashers', withRoom((room, pid, p = {}) => {
    const g = room.partycrashers;
    if (!g || room.phase !== 'partycrashers') return { error: 'Gra nie trwa.' };
    switch (p.action) {
      case 'hint': return g.submitHint(pid, p.value);
      case 'rate': return g.submitRate(pid, p.value);
      case 'guess': return g.submitIntruderGuess(pid, p.value);
      case 'vote': return g.submitVote(pid, p.value);
      case 'continue': return g.proceed(pid);
      case 'next': return g.next(pid);
      default: return { error: 'Nieznana akcja.' };
    }
  }));
  // Kalambury
  socket.on('kalambury', withRoom((room, pid, p = {}) => {
    const g = room.kalambury;
    if (!g || room.phase !== 'kalambury') return { error: 'Gra nie trwa.' };
    switch (p.action) {
      case 'guess': return g.guess(pid, p.value);
      case 'solve': return g.solve(pid, p.value);
      case 'next': return g.next(pid);
      default: return { error: 'Nieznana akcja.' };
    }
  }));
  // Rysowanie (broadcast do pokoju) – tylko aktualny rysujący
  socket.on('draw', (payload) => {
    const room = getRoom(socket.data.code);
    const pid = socket.data.pid;
    if (!room || room.phase !== 'kalambury') return;
    const g = room.kalambury;
    if (!g || g.round?.drawerId !== pid) return;
    socket.to(room.code).emit('draw', { pid, stroke: payload && payload.stroke });
  });
  socket.on('clear-canvas', () => {
    const room = getRoom(socket.data.code);
    const pid = socket.data.pid;
    if (!room || room.phase !== 'kalambury') return;
    const g = room.kalambury;
    if (!g || g.round?.drawerId !== pid) return;
    socket.to(room.code).emit('clear-canvas', { pid });
  });
  socket.on('undo', () => {
    const room = getRoom(socket.data.code);
    const pid = socket.data.pid;
    if (!room || room.phase !== 'kalambury') return;
    const g = room.kalambury;
    if (!g || g.round?.drawerId !== pid) return;
    socket.to(room.code).emit('undo', { pid });
  });
  // Awantura o kasę
  socket.on('awantura', withRoom((room, pid, p = {}) => {
    const g = room.aw;
    if (!g || room.phase !== 'awantura') return { error: 'Gra nie trwa.' };
    switch (p.action) {
      case 'bid': return g.bid(pid, p.value);
      case 'vabanque': return g.vabanque(pid);
      case 'hint': return g.buyHint(pid);
      case 'answer': return g.answer(pid, p.value);
      case 'next': return g.next(pid);
      case 'stake': return g.setStake(pid, p.value);
      case 'final-answer': return g.finalAnswer(pid, p.value);
      case 'finish': return g.finish(pid);
      default: return { error: 'Nieznana akcja.' };
    }
  }));
  socket.on('lobby', withRoom((room, pid) => room.backToLobby(pid)));
  socket.on('leave', withRoom((room, pid) => {
    socket.leave(room.code);
    room.sockets?.delete(pid);
    room.leaveRoom(pid);
    socket.data.code = null;
    checkEmpty(room);
  }));

  // Podgląd wpisywanej odpowiedzi (live typing)
  socket.on('typing', (data) => {
    const text = String(data && data.text || '').slice(0, 80);
    if (!socket.data.code) return;
    io.to(socket.data.code).emit('typing', { pid: socket.data.pid, text });
  });

  socket.on('disconnect', () => {
    const room = getRoom(socket.data.code);
    const pid = socket.data.pid;
    if (!room || !pid || !room.sockets) return;
    const n = (room.sockets.get(pid) || 1) - 1;
    if (n > 0) { room.sockets.set(pid, n); return; }
    room.sockets.delete(pid);
    room.setConnected(pid, false);
    if (room.phase === 'lobby') {
      setTimeout(() => {
        const p = room.player(pid);
        if (p && !p.connected && room.phase === 'lobby') room.removePlayer(pid);
      }, LOBBY_LEAVE_MS);
    }
    checkEmpty(room);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Familiada online działa: http://localhost:${PORT}`);
});

module.exports = { server, rooms };
