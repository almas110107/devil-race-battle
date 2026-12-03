const C = require('./constants');
const Player = require('./Player');

/** Xona kodini yaratish (4 harf) */
function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

/**
 * GameRoom — bitta o'yin xonasining to'liq holati va mantiqi.
 * Server avtoritar: coin, tuzoq narxi, o'lim, finish, chaos.
 */
class GameRoom {
  constructor(code, io) {
    this.code = code || makeCode();
    this.io = io;                 // socket.io instance
    this.players = new Map();      // socketId -> Player
    this.state = 'lobby';         // lobby | playing | finished
    this.map = null;
    this.traps = [];              // aktiv tuzoqlar
    this.coins = [];              // aktiv coinlar {id, x, y, taken}
    this.powerups = [];           // aktiv power-uplar
    this.rankings = [];           // finish tartibi
    this.chaos = null;            // {type, endsAt}
    this.nextChaosAt = 0;
    this._tickTimer = null;
    this._chaosTimer = null;
    this._powerupTimer = null;
    this._lastBroadcast = 0;
    this.createdAt = Date.now();
  }

  /* ------------------------------ Lobby ------------------------------ */

  addPlayer(socketId, name) {
    if (this.players.size >= C.MAX_PLAYERS) return { ok: false, error: 'Xona to\'lgan (max 10 kishi)' };
    if (this.state === 'playing') return { ok: false, error: 'O\'yin allaqachon boshlangan' };
    if (this.state === 'finished') return { ok: false, error: 'O\'yin tugagan, yangi xona oching' };
    const p = new Player(socketId, (name || 'O\'yinchi').slice(0, 12));
    this.players.set(socketId, p);
    return { ok: true, player: p };
  }

  removePlayer(socketId) {
    const p = this.players.get(socketId);
    this.players.delete(socketId);
    if (this.players.size === 0) return 'empty';
    this.broadcast('player_left', { id: socketId });
    if (this.state === 'playing') {
      const alive = [...this.players.values()].filter(pl => !pl.finished);
      // Hamma finishga yetgan, yoki 1 kishi qolgan va allaqachon kimdir finishga yetgan
      if (alive.length === 0 && this.rankings.length > 0) this.finishGame();
      else if (this.players.size === 1 && this.rankings.length > 0) {
        // Yolg'iz qoldi va kimdir allaqachon finishga yetgan — tugatamiz
        this.finishGame();
      }
    }
    return p ? p.name : null;
  }

  get hostId() {
    // Birinchi qo'shilgan o'yinchi — host
    return this.players.keys().next().value || null;
  }

  /* ------------------------------- Map ------------------------------- */

  /** Procedural xarita yaratish — zamin, platformalar, spike/lava, coin joylari */
  generateMap() {
    const W = C.MAP_WIDTH, H = C.MAP_HEIGHT;
    const tiles = [];
    for (let y = 0; y < H; y++) tiles.push(new Array(W).fill(0));

    // Pastki qatlam: yer (har tile uchun balandlik 2 qatlam)
    const groundHeights = [];
    let gh = 2;
    for (let x = 0; x < W; x++) {
      if (x > 4 && x < W - 4 && Math.random() < 0.22) gh = 2 + Math.floor(Math.random() * 3); // tepaliklar
      else if (Math.random() < 0.1) gh = 2;
      groundHeights.push(gh);
    }
    groundHeights[0] = 2; groundHeights[W - 1] = 2;

    for (let x = 0; x < W; x++) {
      const h = groundHeights[x];
      for (let y = H - h; y < H; y++) tiles[y][x] = 1;
    }

    // Uchsuz tuynuklar (xavfli sakrash joylari)
    for (let i = 0; i < 10; i++) {
      const gx = 15 + Math.floor(Math.random() * (W - 30));
      const w = 1 + Math.floor(Math.random() * 2);
      for (let dx = 0; dx < w; dx++) for (let y = 0; y < H; y++) tiles[y][gx + dx] = 0;
    }

    // Suzuvchi platformalar (2-qatlam)
    for (let i = 0; i < 26; i++) {
      const px = 8 + Math.floor(Math.random() * (W - 16));
      const py = 6 + Math.floor(Math.random() * (H - 10));
      const len = 2 + Math.floor(Math.random() * 3);
      for (let dx = 0; dx < len && px + dx < W - 2; dx++) tiles[py][px + dx] = 2;
    }

    // Spike (3) va lava (4) bo'laklari
    for (let i = 0; i < 14; i++) {
      const gx = 12 + Math.floor(Math.random() * (W - 24));
      // zamin ustiga qo'yish
      let gy = -1;
      for (let y = H - 1; y >= 0; y--) { if (tiles[y][gx] === 1) { gy = y - 1; break; } }
      if (gy > 2 && gy < H - 1 && tiles[gy][gx] === 0) {
        tiles[gy][gx] = Math.random() < 0.6 ? 3 : 4;
      }
    }

    // Spawn nuqtalar — boshlanishda yonma-yon
    const spawnPoints = [];
    for (let i = 0; i < C.MAX_PLAYERS; i++) {
      spawnPoints.push({ x: 1 + (i % 5), y: H - 4 });
    }

    // Coin joylari — yuqoridan pastga skanerlab, eng yuqori qattiq sirt ustidagi bo'sh katak
    const coinSpots = [];
    for (let i = 0; i < 45; i++) {
      const gx = 6 + Math.floor(Math.random() * (W - 12));
      let gy = -1;
      for (let y = 1; y < H; y++) {
        const t = tiles[y][gx];
        if (t === 1 || t === 2) { gy = y - 1; break; }
      }
      if (gy > 1 && tiles[gy][gx] === 0 && tiles[gy - 1]?.[gx] !== 3 && tiles[gy - 1]?.[gx] !== 4) {
        coinSpots.push({ x: gx, y: gy });
      }
    }

    this.map = {
      width: W, height: H, tileSize: C.TILE_SIZE,
      tiles, spawnPoints,
      finishLine: { x: W - 3, y: H - 4 },
      coinSpots,
    };
    return this.map;
  }

  /* ---------------------------- O'yin flow ---------------------------- */

  startGame() {
    if (this.state === 'playing') return false;
    try {
      this.generateMap();
    } catch(e) {
      console.error('[startGame] generateMap xato:', e);
      return false;
    }
    this.traps = [];
    this.rankings = [];
    this.coins = [];
    this.map.coinSpots.forEach((s, i) => {
      this.coins.push({ id: 'c' + i, x: s.x, y: s.y, taken: false });
    });
    this.powerups = [];

    let i = 0;
    for (const p of this.players.values()) {
      const spawn = this.map.spawnPoints[i % this.map.spawnPoints.length];
      const px = spawn.x * C.TILE_SIZE;
      const py = spawn.y * C.TILE_SIZE;
      p.reset({ x: px, y: py });
      i++;
    }

    this.state = 'playing';
    this.nextChaosAt = Date.now() + C.CHAOS_MIN_INTERVAL + Math.random() * (C.CHAOS_MAX_INTERVAL - C.CHAOS_MIN_INTERVAL);

    this.broadcast('game_start', {
      map: this.map,
      players: [...this.players.values()].map(p => p.toState()),
      hostId: this.hostId,
    });

    this.startLoops();
    return true;
  }

  startLoops() {
    this.stopLoops();

    // game_state broadcast (holat sinkronizatsiyasi)
    this._tickTimer = setInterval(() => this.tick(), 1000 / C.STATE_BROADCAST_RATE);

    // Power-up spawner
    this._powerupTimer = setInterval(() => {
      if (this.state !== 'playing' || this.powerups.length >= C.MAX_POWERUPS) return;
      const spot = this.map.coinSpots[Math.floor(Math.random() * this.map.coinSpots.length)];
      if (!spot) return;
      const type = C.POWERUPS[Math.floor(Math.random() * C.POWERUPS.length)];
      const pu = { id: 'p' + Math.random().toString(36).slice(2, 8), type, x: spot.x, y: spot.y - 1, taken: false };
      this.powerups.push(pu);
      this.broadcast('powerup_spawned', pu);
    }, C.POWERUP_INTERVAL);
  }

  stopLoops() {
    if (this._tickTimer) clearInterval(this._tickTimer), this._tickTimer = null;
    if (this._chaosTimer) clearTimeout(this._chaosTimer), this._chaosTimer = null;
    if (this._powerupTimer) clearInterval(this._powerupTimer), this._powerupTimer = null;
  }

  tick() {
    if (this.state !== 'playing') { this.stopLoops(); return; }
    const now = Date.now();

    // Effekt muddatlarini yopish
    for (const p of this.players.values()) {
      ['speed', 'ghost', 'magnet', 'frozen'].forEach(k => {
        if (p.effects[k] > 0 && p.effects[k] < now) p.effects[k] = 0;
      });
      // Respawn
      if (p.dead && p.respawnAt && now >= p.respawnAt) {
        p.dead = false;
        p.respawnAt = 0;
        p.x = p.spawn.x;
        p.y = p.spawn.y - 40;
        p.vy = 0; p.vx = 0;
        this.broadcast('player_respawn', { id: p.id, x: p.x, y: p.y });
      }
    }

    // Muddati o'tgan tuzoqlarni olib tashlash
    const before = this.traps.length;
    this.traps = this.traps.filter(t => !t.duration || t.placedAt + t.duration > now);
    if (this.traps.length !== before) {
      this.broadcast('traps_state', this.traps.map(t => this.trapToClient(t)));
    }

    // Chaos event tekshiruvi
    if (this.chaos && this.chaos.endsAt <= now) {
      this.broadcast('chaos_end', { type: this.chaos.type });
      this.chaos = null;
    }
    if (!this.chaos && now >= this.nextChaosAt) {
      this.triggerChaos();
    }

    // game_state
    this.broadcast('game_state', {
      players: [...this.players.values()].map(p => p.toState()),
      traps: this.traps.map(t => this.trapToClient(t)),
      chaos: this.chaos ? { type: this.chaos.type, endsAt: this.chaos.endsAt } : null,
    });
  }

  /* ------------------------------ Tuzoqlar ------------------------------ */

  placeTrap(socketId, { type, x, y }) {
    const p = this.players.get(socketId);
    if (!p || this.state !== 'playing' || p.dead || p.finished) return { ok: false, error: 'Hozir tuzoq qo\'yib bo\'lmaydi' };
    const cfg = C.TRAPS[type];
    if (!cfg) return { ok: false, error: 'Noma\'lum tuzoq' };
    if (p.coins < cfg.price) return { ok: false, error: 'Coin yetarli emas! (' + cfg.price + ' kerak)' };

    // Tuzoqni faqat o'yinchining yaqiniga qo'yish mumkin (anti-cheat)
    const maxDist = 12 * C.TILE_SIZE;
    const tx = x, ty = y;
    if (Math.abs(tx - p.x) > maxDist || Math.abs(ty - p.y) > maxDist) {
      return { ok: false, error: 'Juda uzoqqa qo\'yishga urinmoqdasiz' };
    }

    p.coins -= cfg.price;
    p.trapsPlaced++;

    const trap = {
      id: 't' + Math.random().toString(36).slice(2, 9),
      type, owner: socketId,
      x: tx, y: ty,
      placedAt: Date.now(),
      duration: cfg.duration,
    };
    this.traps.push(trap);
    this.broadcast('trap_placed', this.trapToClient(trap));
    return { ok: true, coins: p.coins };
  }

  trapToClient(t) {
    return { id: t.id, type: t.type, owner: t.owner, x: t.x, y: t.y, duration: t.duration, placedAt: t.placedAt };
  }

  /* --------------------------- O'lim / respawn --------------------------- */

  playerDied(socketId, { x, y }) {
    const p = this.players.get(socketId);
    if (!p || this.state !== 'playing' || p.dead || p.finished) return;
    p.deaths++;
    p.dead = true;
    p.respawnAt = Date.now() + C.RESPAWN_TIME;
    this.broadcast('player_died', { id: p.id, x: x ?? p.x, y: y ?? p.y, respawnIn: C.RESPAWN_TIME });
  }

  /* ------------------------------ Coin / power-up ------------------------------ */

  collectCoin(socketId, coinId) {
    const p = this.players.get(socketId);
    const coin = this.coins.find(c => c.id === coinId && !c.taken);
    if (!p || !coin || this.state !== 'playing' || p.dead || p.finished) return;
    coin.taken = true;
    p.coins += C.COIN_VALUE;
    p.coinCount++;
    this.broadcast('coin_taken', { id: coinId, by: p.id, coins: p.coins });

    // Coinlar qayta paydo bo'ladi (20 soniyadan keyin)
    setTimeout(() => {
      if (this.state !== 'playing') return;
      coin.taken = false;
      this.broadcast('coin_respawn', { id: coin.id, x: coin.x, y: coin.y });
    }, 20000);
  }

  collectPowerup(socketId, puId) {
    const p = this.players.get(socketId);
    const pu = this.powerups.find(u => u.id === puId && !u.taken);
    if (!p || !pu || this.state !== 'playing' || p.dead || p.finished) return;
    pu.taken = true;
    this.powerups = this.powerups.filter(u => u.id !== puId);
    const now = Date.now();
    if (pu.type === 'shield') p.effects.shield = true;
    if (pu.type === 'speed') p.effects.speed = now + 4000;
    if (pu.type === 'ghost') p.effects.ghost = now + 3000;
    if (pu.type === 'magnet') p.effects.magnet = now + 5000;
    this.broadcast('powerup_taken', { id: puId, by: p.id, type: pu.type });
  }

  /** Tuzoq ta'sirini o'yinchiga qo'llash (muz, shamol, kapkon, olov — client hisoblab yuboradi) */
  applyTrapEffect(socketId, { trapId, effect }) {
    const p = this.players.get(socketId);
    const trap = this.traps.find(t => t.id === trapId);
    if (!p || !trap) return;

    // Shield bo'lsa — himoya, bir marta sarflanadi
    if (p.effects.shield && effect !== 'walk') {
      p.effects.shield = false;
      this.broadcast('shield_saved', { id: p.id, trapId });
      return;
    }
    // Ghost — o'tib ketadi
    if (p.effects.ghost > Date.now()) return;

    if (effect === 'fire') {
      this.playerDied(socketId, { x: p.x, y: p.y });
    } else if (effect === 'ice') {
      // faqat sirpanish — client tomonida
    } else if (effect === 'wind') {
      p.x -= 5 * C.TILE_SIZE; // orqaga 5 tile
      p.vy = -300;
      this.broadcast('player_blown', { id: p.id, x: p.x });
    } else if (effect === 'cage') {
      p.effects.frozen = Date.now() + 3000;
      this.broadcast('player_frozen', { id: p.id, duration: 3000 });
    }
    if (trap.type === 'wind' || trap.type === 'cage') {
      // bir martalik tuzoqlar — sarflandi
      this.traps = this.traps.filter(t => t.id !== trapId);
      this.broadcast('traps_state', this.traps.map(t => this.trapToClient(t)));
    }
  }

  /* ------------------------------- Finish ------------------------------- */

  playerFinish(socketId) {
    const p = this.players.get(socketId);
    if (!p || this.state !== 'playing' || p.finished) return;
    // Anti-cheat: finish chizig'iga yaqin bo'lishi kerak
    const fx = this.map.finishLine.x * C.TILE_SIZE;
    const fy = this.map.finishLine.y * C.TILE_SIZE;
    if (Math.abs(p.x - fx) > 8 * C.TILE_SIZE || Math.abs(p.y - fy) > 12 * C.TILE_SIZE) return;

    p.finished = true;
    p.rank = this.rankings.length + 1;
    p.score = C.SCORES[p.rank - 1] || 0;
    this.rankings.push(p.id);
    this.broadcast('player_finished', { id: p.id, rank: p.rank, name: p.name });

    const alive = [...this.players.values()].filter(pl => !pl.finished && !pl.dead).length;
    if (this.rankings.length >= C.FINISH_TOP || alive === 0) this.finishGame();
  }

  finishGame() {
    if (this.state === 'finished') return;
    this.state = 'finished';
    this.stopLoops();
    this.broadcast('chaos_end', { type: this.chaos?.type });
    this.chaos = null;

    // Ballar: finish qilmaganlarga 0
    for (const p of this.players.values()) {
      if (!p.finished) { p.rank = null; p.score = 0; }
    }

    // Coin bonusi: har 5 coin = +10 ball
    for (const p of this.players.values()) {
      p.score += Math.floor(p.coinCount / 5) * 10;
    }

    const rankings = [...this.players.values()]
      .sort((a, b) => (b.score - a.score) || ((a.rank || 99) - (b.rank || 99)))
      .map(p => p.toLobby());

    this.broadcast('game_over', { rankings });
  }

  /* --------------------------------- Chaos --------------------------------- */

  triggerChaos() {
    const types = ['flip', 'low_gravity', 'coin_rain', 'darkness', 'speed_rush'];
    const durations = { flip: 10000, low_gravity: 12000, coin_rain: 5000, darkness: 8000, speed_rush: 6000 };
    const type = types[Math.floor(Math.random() * types.length)];
    const duration = durations[type];
    this.chaos = { type, endsAt: Date.now() + duration };
    this.nextChaosAt = this.chaos.endsAt + C.CHAOS_MIN_INTERVAL + Math.random() * (C.CHAOS_MAX_INTERVAL - C.CHAOS_MIN_INTERVAL);
    this.broadcast('chaos_event', { type, duration });

    if (type === 'coin_rain') {
      // Qo'shimcha coinlar yomg'irdek tushadi
      const extra = [];
      for (let i = 0; i < 12; i++) {
        const gx = 5 + Math.floor(Math.random() * (C.MAP_WIDTH - 10));
        let gy = -1;
        for (let y = 1; y < C.MAP_HEIGHT; y++) {
          const t = this.map.tiles[y][gx];
          if (t === 1 || t === 2) { gy = y - 1; break; }
        }
        if (gy > 1 && this.map.tiles[gy][gx] === 0) {
          const c = { id: 'r' + Math.random().toString(36).slice(2, 8), x: gx, y: gy, taken: false, temp: true };
          this.coins.push(c);
          extra.push(c);
        }
      }
      this.broadcast('coin_rain_spawn', extra.map(c => ({ id: c.id, x: c.x, y: c.y })));
      // Vaqtinchalik coinlar 30 soniyadan keyin yo'qoladi
      setTimeout(() => {
        extra.forEach(c => {
          const i = this.coins.indexOf(c);
          if (i >= 0) this.coins.splice(i, 1);
        });
        if (this.state === 'playing') this.broadcast('coin_rain_end', { ids: extra.map(c => c.id) });
      }, 30000);
    }
  }

  /* -------------------------------- Rematch -------------------------------- */

  requestRematch(socketId) {
    const p = this.players.get(socketId);
    if (!p) return;
    p.ready = true;
    this.broadcast('player_ready', { id: p.id, name: p.name });

    const all = [...this.players.values()];
    const readyCount = all.filter(pl => pl.ready).length;
    if (all.length >= 1 && readyCount === all.length) {
      for (const pl of all) pl.ready = false;
      this.startGame();
    }
  }

  /* ------------------------------- Utility ------------------------------- */

  broadcast(event, data) {
    this.io.to(this.code).emit(event, data);
  }

  isEmpty() {
    return this.players.size === 0;
  }

  destroy() {
    this.stopLoops();
  }
}

module.exports = GameRoom;
