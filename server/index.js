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

// Statik fayllar (client/)
app.use(express.static(path.join(__dirname, '../client')));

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
  socket.on('create_room', ({ name }, cb) => {
    getOrCleanRooms();
    if (rooms.size >= MAX_ROOMS) return cb?.({ ok: false, error: 'Juda ko\'p xona, keyinroq urinib ko\'ring' });

    const room = new GameRoom(null, io);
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
  socket.on('join_room', ({ name, roomCode }, cb) => {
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

  /* -------------------- Harakat yangilash -------------------- */
  socket.on('player_move', (data) => {
    const room = findRoomBySocket(socket.id);
    if (!room) return;
    const p = room.players.get(socket.id);
    if (!p || p.finished) return;
    // Avtoritar server: faqat client ma'lumotini qabul qilib, boshqalarga yuboring
    if (data.x != null) p.x = data.x;
    if (data.y != null) p.y = data.y;
    if (data.vx != null) p.vx = data.vx;
    if (data.vy != null) p.vy = data.vy;
    if (data.dir != null) p.dir = data.dir;
  });

  /* -------------------- Tuzoq qo'yish -------------------- */
  socket.on('place_trap', (data, cb) => {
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
  socket.on('trap_effect', (data) => {
    const room = findRoomBySocket(socket.id);
    if (room) room.applyTrapEffect(socket.id, data);
  });

  /* -------------------- Coin yig'ish -------------------- */
  socket.on('collect_coin', ({ coinId }) => {
    const room = findRoomBySocket(socket.id);
    if (room) room.collectCoin(socket.id, coinId);
  });

  /* -------------------- Power-up olish -------------------- */
  socket.on('collect_powerup', ({ puId }) => {
    const room = findRoomBySocket(socket.id);
    if (room) room.collectPowerup(socket.id, puId);
  });

  /* -------------------- Finish -------------------- */
  socket.on('player_finish', (_, cb) => {
    const room = findRoomBySocket(socket.id);
    if (room) room.playerFinish(socket.id);
    cb?.({ ok: true });
  });

  /* -------------------- Chat -------------------- */
  socket.on('chat_msg', ({ text }) => {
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
