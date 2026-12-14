require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const GameRoom = require('./GameRoom');

const PORT = process.env.PORT || 3000;
const MAX_ROOMS = parseInt(process.env.MAX_ROOMS) || 50;

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' },
  transports: ['websocket', 'polling'],
});

// Statik fayllar (client/) — deploydan keyin eski JS keshi multiplayerni buzmasin.
app.use(express.static(path.join(__dirname, '../client'), {
  etag: false,
  setHeaders(res, filePath) {
    if (/\.(?:html|js|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  },
}));

// Xonalar ro'yxati: roomCode -> GameRoom
const rooms = new Map();

function getOrCleanRooms() {
  // 10 soatdan eski xonalarni tozalash
  for (const [code, room] of rooms.entries()) {
    if (Date.now() - room.createdAt > 10 * 60 * 60 * 1000) {
      room.destroy();
      rooms.delete(code);
    }
  }
}

function findRoomBySocket(socketId) {
  for (const room of rooms.values()) {
    if (room.players.has(socketId)) return room;
  }
  return null;
}

io.on('connection', (socket) => {
  console.log('[+] Ulandi:', socket.id);

  /* -------------------- Xona yaratish -------------------- */
  socket.on('create_room', ({ name } = {}, cb) => {
    getOrCleanRooms();
    if (rooms.size >= MAX_ROOMS) return cb?.({ ok: false, error: 'Juda ko\'p xona, keyinroq urinib ko\'ring' });

    let room = new GameRoom(null, io);
    while (rooms.has(room.code)) room = new GameRoom(null, io);
    const result = room.addPlayer(socket.id, name);
    if (!result.ok) return cb?.({ ok: false, error: result.error });

    rooms.set(room.code, room);
    socket.join(room.code);

    console.log(`[Room] Yaratildi: ${room.code} (${name})`);
    cb?.({
      ok: true,
      roomCode: room.code,
      player: result.player.toLobby(),
      players: [result.player.toLobby()],
      hostId: socket.id,
    });
  });

  /* -------------------- Xonaga kirish -------------------- */
  socket.on('join_room', ({ name, roomCode } = {}, cb) => {
    const code = (roomCode || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return cb?.({ ok: false, error: 'Xona topilmadi: ' + code });

    const result = room.addPlayer(socket.id, name);
    if (!result.ok) return cb?.({ ok: false, error: result.error });

    socket.join(code);
    socket.to(code).emit('player_joined', {
      player: result.player.toLobby(),
      players: [...room.players.values()].map(p => p.toLobby()),
    });

    console.log(`[Room] ${code}: ${name} kirdi`);
    cb?.({
      ok: true,
      roomCode: code,
      player: result.player.toLobby(),
      players: [...room.players.values()].map(p => p.toLobby()),
      hostId: room.hostId,
    });
  });

  /* -------------------- O'yinni boshlash (faqat host) -------------------- */
  socket.on('start_game', (_, cb) => {
    const room = findRoomBySocket(socket.id);
    if (!room) return cb?.({ ok: false, error: 'Xonangiz topilmadi' });
    if (room.hostId !== socket.id) return cb?.({ ok: false, error: 'Faqat host boshlashi mumkin' });
    if (room.players.size < 1) return cb?.({ ok: false, error: 'Kamida 1 kishi kerak' });

    console.log(`[start_game] ${room.code} — ${room.players.size} kishi`);
    const started = room.startGame();
    console.log(`[start_game] natija: ${started}`);
    cb?.({ ok: started, error: started ? null : 'O\'yin boshlanmadi' });
  });

  /* -------------------- O'yin snapshoti -------------------- */
  socket.on('get_game_snapshot', (_, cb) => {
    const room = findRoomBySocket(socket.id);
    if (!room) return cb?.({ ok: false, error: 'Xonangiz topilmadi' });
    cb?.({ ok: true, snapshot: room.getSnapshot() });
  });

  /* -------------------- Harakat yangilash -------------------- */
  socket.on('player_move', (data = {}) => {
    const room = findRoomBySocket(socket.id);
    if (!room || room.state !== 'playing') return;
    const p = room.players.get(socket.id);
    if (!p || p.finished || p.dead || Date.now() < room.startedAt) return;

    const x = Number(data.x), y = Number(data.y);
    const vx = Number(data.vx), vy = Number(data.vy);
    if (![x, y, vx, vy].every(Number.isFinite)) return;
    if (Math.abs(x - p.x) > 420 || Math.abs(y - p.y) > 500) return;

    const maxX = room.map.width * room.map.tileSize;
    const maxY = room.map.height * room.map.tileSize + 160;
    p.x = Math.max(0, Math.min(maxX, x));
    p.y = Math.max(-200, Math.min(maxY, y));
    p.vx = Math.max(-900, Math.min(900, vx));
    p.vy = Math.max(-1200, Math.min(1600, vy));
    p.dir = data.dir === -1 ? -1 : 1;
    p.lastMoveAt = Date.now();
  });

  /* -------------------- Tuzoq qo'yish -------------------- */
  socket.on('place_trap', (data = {}, cb) => {
    const room = findRoomBySocket(socket.id);
    if (!room) return cb?.({ ok: false, error: 'Xonangiz topilmadi' });
    const result = room.placeTrap(socket.id, data);
    cb?.(result);
  });

  /* -------------------- O'yinchi o'ldi -------------------- */
  socket.on('player_died', (data) => {
    const room = findRoomBySocket(socket.id);
    if (room) room.playerDied(socket.id, data || {});
  });

  /* -------------------- Tuzoq effekti -------------------- */
  socket.on('trap_effect', (data = {}) => {
    const room = findRoomBySocket(socket.id);
    if (room) room.applyTrapEffect(socket.id, data);
  });

  /* -------------------- Coin yig'ish -------------------- */
  socket.on('collect_coin', ({ coinId } = {}) => {
    const room = findRoomBySocket(socket.id);
    if (room) room.collectCoin(socket.id, coinId);
  });

  /* -------------------- Power-up olish -------------------- */
  socket.on('collect_powerup', ({ puId } = {}) => {
    const room = findRoomBySocket(socket.id);
    if (room) room.collectPowerup(socket.id, puId);
  });

  /* -------------------- Checkpoint -------------------- */
  socket.on('checkpoint_reached', ({ checkpointId } = {}) => {
    const room = findRoomBySocket(socket.id);
    if (room) room.reachCheckpoint(socket.id, checkpointId);
  });

  /* -------------------- Finish -------------------- */
  socket.on('player_finish', (_, cb) => {
    const room = findRoomBySocket(socket.id);
    const ok = room ? room.playerFinish(socket.id) : false;
    cb?.({ ok });
  });

  /* -------------------- Chat -------------------- */
  socket.on('chat_msg', ({ text } = {}) => {
    const room = findRoomBySocket(socket.id);
    if (!room) return;
    const p = room.players.get(socket.id);
    if (!p) return;
    const safe = String(text || '').replace(/<[^>]*>/g, '').trim().slice(0, 120);
    if (!safe) return;
    room.broadcast('chat_msg', { name: p.name, text: safe, id: p.id });
  });

  /* -------------------- Rematch -------------------- */
  socket.on('rematch', () => {
    const room = findRoomBySocket(socket.id);
    if (room) room.requestRematch(socket.id);
  });

  /* -------------------- Chiqib ketish -------------------- */
  socket.on('disconnect', () => {
    console.log('[-] Uzildi:', socket.id);
    const room = findRoomBySocket(socket.id);
    if (!room) return;
    const result = room.removePlayer(socket.id);
    if (result === 'empty') {
      room.destroy();
      rooms.delete(room.code);
      console.log(`[Room] O'chirildi: ${room.code}`);
    }
  });

  /* -------------------- Qo'l uchirish (debug) -------------------- */
  socket.on('ping_test', (_, cb) => cb?.({ pong: true, t: Date.now() }));
});

httpServer.listen(PORT, () => {
  console.log(`\nDevil Race Battle server ishlayapti!`);
  console.log(`   http://localhost:${PORT}\n`);
});
