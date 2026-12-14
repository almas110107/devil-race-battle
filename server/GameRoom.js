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
    this.chaos = null;
    this.chaosWarning = null;
    this.lastChaosType = null;
    this.nextChaosAt = 0;
    this.startedAt = 0;
    this.matchEndsAt = 0;
    this.overtimeEndsAt = 0;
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
    const tiles = Array.from({ length: H }, () => new Array(W).fill(0));
    const checkpointColumns = Array.from(
      { length: C.CHECKPOINT_COUNT },
      (_, i) => Math.floor(((i + 1) * W) / (C.CHECKPOINT_COUNT + 1))
    );
    const isSafeColumn = (x, radius = 5) =>
      x < 10 || x > W - 10 || checkpointColumns.some(cp => Math.abs(cp - x) <= radius);

    // Silliq tepaliklar: balandlik bir qadamdan ko'p o'zgarmaydi.
    const groundHeights = [];
    let height = 2;
    for (let x = 0; x < W; x++) {
      if (!isSafeColumn(x, 4) && Math.random() < 0.14) {
        const maxHeight = x < W * 0.45 ? 3 : 4;
        height = Math.max(2, Math.min(maxHeight, height + (Math.random() < 0.5 ? -1 : 1)));
      }
      if (isSafeColumn(x, 4)) height = 2;
      groundHeights.push(height);
      for (let y = H - height; y < H; y++) tiles[y][x] = 1;
    }

    // Sakrab o'tish mumkin bo'lgan 1-2 tilelik chuqurlar.
    const gapCount = Math.floor(W / 10);
    const gapColumns = new Set();
    for (let i = 0; i < gapCount; i++) {
      const gx = 14 + Math.floor(Math.random() * (W - 28));
      if (isSafeColumn(gx, 6) || [...gapColumns].some(col => Math.abs(col - gx) < 5)) continue;
      const progress = gx / W;
      const gapWidth = progress < 0.42 ? 1 : (Math.random() < 0.58 ? 1 : 2);
      for (let dx = 0; dx < gapWidth && gx + dx < W - 8; dx++) {
        gapColumns.add(gx + dx);
        for (let y = 0; y < H; y++) tiles[y][gx + dx] = 0;
      }
    }

    // Yuqori yo'llar va coin uchun xavfli alternativ platformalar.
    const platformCount = Math.floor(W / 4);
    for (let i = 0; i < platformCount; i++) {
      const px = 9 + Math.floor(Math.random() * (W - 18));
      if (isSafeColumn(px, 4)) continue;
      const py = 8 + Math.floor(Math.random() * 6);
      const len = 2 + Math.floor(Math.random() * 4);
      for (let dx = 0; dx < len && px + dx < W - 5; dx++) {
        if (tiles[py][px + dx] === 0) tiles[py][px + dx] = 2;
      }
    }

    // Xavflar safe-zone va checkpointlardan uzoqda turadi.
    const hazardCount = Math.floor(W / 3.5);
    const hazardColumns = new Set();
    for (let i = 0; i < hazardCount; i++) {
      const gx = 14 + Math.floor(Math.random() * (W - 28));
      const progress = gx / W;
      if (isSafeColumn(gx, 5) || [...gapColumns].some(col => Math.abs(col - gx) < 3)) continue;
      if ([...hazardColumns].some(col => Math.abs(col - gx) < 3)) continue;
      if (progress < 0.28 && Math.random() < 0.5) continue;
      let surface = -1;
      for (let y = 1; y < H; y++) {
        if (tiles[y][gx] === 1) { surface = y - 1; break; }
      }
      if (surface > 3 && tiles[surface][gx] === 0) {
        const roll = Math.random();
        tiles[surface][gx] = roll < 0.68 ? 3 : (roll < 0.84 ? 4 : 6);
        hazardColumns.add(gx);
      }
    }

    // Sakrash panellari murakkab bo'laklarda tezlik va kreativ yo'l beradi.
    const boostColumns = new Set();
    for (let i = 0; i < Math.floor(W / 16); i++) {
      const gx = 18 + Math.floor(Math.random() * (W - 36));
      if (isSafeColumn(gx, 4) || [...gapColumns].some(col => Math.abs(col - gx) < 3)) continue;
      if ([...hazardColumns].some(col => Math.abs(col - gx) < 3) || [...boostColumns].some(col => Math.abs(col - gx) < 12)) continue;
      let surface = -1;
      for (let y = 1; y < H; y++) {
        if (tiles[y][gx] === 1) { surface = y - 1; break; }
      }
      if (surface > 3 && tiles[surface][gx] === 0) {
        tiles[surface][gx] = 5;
        boostColumns.add(gx);
      }
    }

    const spawnPoints = Array.from({ length: C.MAX_PLAYERS }, (_, i) => ({
      x: 1 + (i % 5),
      y: H - 3 - Math.floor(i / 5),
    }));

    const surfaceAbove = (x) => {
      for (let y = 1; y < H; y++) {
        if (tiles[y][x] === 1 || tiles[y][x] === 2) return y - 1;
      }
      return H - 4;
    };

    const checkpoints = checkpointColumns.map((x, index) => ({
      id: 'cp' + index,
      x,
      y: surfaceAbove(x),
      index,
    }));

    // Takrorlanmaydigan coinlar: xavfli yuqori yo'llarda ikki baravar ko'p imkoniyat.
    const coinSpots = [];
    const usedCoinSpots = new Set();
    const coinAttempts = Math.floor(W * 0.75);
    for (let i = 0; i < coinAttempts; i++) {
      const gx = 6 + Math.floor(Math.random() * (W - 12));
      const gy = surfaceAbove(gx);
      const key = gx + ':' + gy;
      if (gy > 1 && tiles[gy][gx] === 0 && !usedCoinSpots.has(key)) {
        usedCoinSpots.add(key);
        coinSpots.push({ x: gx, y: gy });
      }
    }

    const finishX = W - 3;
    this.map = {
      width: W,
      height: H,
      tileSize: C.TILE_SIZE,
      tiles,
      spawnPoints,
      checkpoints,
      finishLine: { x: finishX, y: surfaceAbove(finishX) },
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
    this.startedAt = Date.now() + C.START_DELAY;
    this.matchEndsAt = this.startedAt + C.MATCH_DURATION;
    this.overtimeEndsAt = 0;
    this.chaos = null;
    this.chaosWarning = null;
    this.nextChaosAt = this.startedAt + C.CHAOS_MIN_INTERVAL + Math.random() * (C.CHAOS_MAX_INTERVAL - C.CHAOS_MIN_INTERVAL);

    this.broadcast('game_start', {
      map: this.map,
      players: [...this.players.values()].map(p => p.toState()),
      hostId: this.hostId,
      startsAt: this.startedAt,
      matchEndsAt: this.matchEndsAt,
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
      ['speed', 'ghost', 'magnet', 'frozen', 'invulnerable'].forEach(k => {
        if (p.effects[k] > 0 && p.effects[k] < now) p.effects[k] = 0;
      });
      // Respawn
      if (p.dead && p.respawnAt && now >= p.respawnAt) {
        p.dead = false;
        p.respawnAt = 0;
        p.x = p.spawn.x;
        p.y = p.spawn.y;
        p.vy = 0; p.vx = 0;
        p.effects.invulnerable = now + C.RESPAWN_INVULNERABLE;
        this.broadcast('player_respawn', { id: p.id, x: p.x, y: p.y, invulnerableFor: C.RESPAWN_INVULNERABLE });
      }
    }

    // Muddati o'tgan tuzoqlarni olib tashlash
    const before = this.traps.length;
    this.traps = this.traps.filter(t => !t.duration || t.placedAt + t.duration > now);
    if (this.traps.length !== before) {
      this.broadcast('traps_state', this.traps.map(t => this.trapToClient(t)));
    }

    // Match va overtime vaqti
    if (now >= this.matchEndsAt || (this.overtimeEndsAt && now >= this.overtimeEndsAt)) {
      this.finishGame();
      return;
    }

    // Chaos eventdan oldin ogohlantirish
    if (!this.chaos && !this.chaosWarning && now >= this.nextChaosAt - C.CHAOS_WARNING_TIME) {
      this.chaosWarning = { startsAt: this.nextChaosAt };
      this.broadcast('chaos_warning', { startsIn: C.CHAOS_WARNING_TIME });
    }
    if (this.chaos && this.chaos.endsAt <= now) {
      this.broadcast('chaos_end', { type: this.chaos.type });
      this.chaos = null;
    }
    if (!this.chaos && now >= this.nextChaosAt) this.triggerChaos();

    this.broadcast('game_state', {
      players: [...this.players.values()].map(p => p.toState()),
      traps: this.traps.map(t => this.trapToClient(t)),
      chaos: this.chaos ? { type: this.chaos.type, endsAt: this.chaos.endsAt } : null,
      matchEndsAt: this.matchEndsAt,
      overtimeEndsAt: this.overtimeEndsAt,
    });
  }

  /* ------------------------------ Tuzoqlar ------------------------------ */

  placeTrap(socketId, payload = {}) {
    const p = this.players.get(socketId);
    const { type, x, y } = payload;
    if (!p || this.state !== 'playing' || p.dead || p.finished) return { ok: false, error: 'Hozir tuzoq qo\'yib bo\'lmaydi' };
    const cfg = C.TRAPS[type];
    if (!cfg) return { ok: false, error: 'Noma\'lum tuzoq' };
    if (Date.now() < this.startedAt) return { ok: false, error: 'Startni kuting' };
    if (Date.now() - p.lastTrapAt < C.TRAP_COOLDOWN) return { ok: false, error: 'Tuzoq hali tayyor emas' };
    if (p.coins < cfg.price) return { ok: false, error: 'Coin yetarli emas! (' + cfg.price + ' kerak)' };
    if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, error: 'Noto\'g\'ri joy' };

    const activeOwned = this.traps.filter(t => t.owner === socketId).length;
    if (activeOwned >= C.MAX_ACTIVE_TRAPS_PER_PLAYER) {
      return { ok: false, error: 'Bir vaqtda ko\'pi bilan ' + C.MAX_ACTIVE_TRAPS_PER_PLAYER + ' ta tuzoq' };
    }

    const tileX = Math.max(1, Math.min(this.map.width - 2, Math.floor(x / C.TILE_SIZE)));
    const snappedX = tileX * C.TILE_SIZE + C.TILE_SIZE / 2;
    if (Math.abs(snappedX - p.x) > 5 * C.TILE_SIZE) return { ok: false, error: 'Tuzoq juda uzoqda' };

    const safe = C.TRAP_SAFE_ZONE_TILES * C.TILE_SIZE;
    const finishX = this.map.finishLine.x * C.TILE_SIZE;
    const nearCheckpoint = this.map.checkpoints.some(cp => Math.abs(snappedX - cp.x * C.TILE_SIZE) < safe / 2);
    if (snappedX < safe || Math.abs(snappedX - finishX) < safe || nearCheckpoint) {
      return { ok: false, error: 'Bu xavfsiz hududga tuzoq qo\'yib bo\'lmaydi' };
    }

    const groundRows = [];
    for (let row = 1; row < this.map.height; row++) {
      const tile = this.map.tiles[row][tileX];
      const validSurface = type === 'hole' ? tile === 1 : (tile === 1 || tile === 2);
      if (validSurface) groundRows.push(row);
    }
    const groundRow = groundRows.sort((a, b) =>
      Math.abs(a * C.TILE_SIZE + C.TILE_SIZE / 2 - y) -
      Math.abs(b * C.TILE_SIZE + C.TILE_SIZE / 2 - y)
    )[0] ?? -1;
    if (groundRow < 0) return { ok: false, error: 'Bu joyda zamin yo\'q' };

    p.coins -= cfg.price;
    p.trapsPlaced++;
    p.lastTrapAt = Date.now();
    const trap = {
      id: 't' + Math.random().toString(36).slice(2, 9),
      type,
      owner: socketId,
      x: snappedX,
      y: groundRow * C.TILE_SIZE,
      placedAt: Date.now(),
      armedAt: Date.now() + C.TRAP_ARM_TIME,
      duration: cfg.duration,
    };
    this.traps.push(trap);
    this.broadcast('trap_placed', this.trapToClient(trap));
    return { ok: true, coins: p.coins, trap: this.trapToClient(trap) };
  }

  trapToClient(t) {
    return { id: t.id, type: t.type, owner: t.owner, x: t.x, y: t.y, duration: t.duration, placedAt: t.placedAt, armedAt: t.armedAt };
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
    if (!p || !coin || this.state !== 'playing' || Date.now() < this.startedAt || p.dead || p.finished) return;
    const coinX = coin.x * C.TILE_SIZE + C.TILE_SIZE / 2;
    const coinY = coin.y * C.TILE_SIZE + C.TILE_SIZE / 2;
    const magnetRadius = p.effects.magnet > Date.now() ? 7 * C.TILE_SIZE : 3 * C.TILE_SIZE;
    if (Math.hypot(p.x - coinX, p.y - coinY) > magnetRadius) return;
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
    if (!p || !pu || this.state !== 'playing' || Date.now() < this.startedAt || p.dead || p.finished) return;
    const puX = pu.x * C.TILE_SIZE + C.TILE_SIZE / 2;
    const puY = pu.y * C.TILE_SIZE + C.TILE_SIZE / 2;
    if (Math.hypot(p.x - puX, p.y - puY) > 3 * C.TILE_SIZE) return;
    pu.taken = true;
    this.powerups = this.powerups.filter(u => u.id !== puId);
    const now = Date.now();
    if (pu.type === 'shield') p.effects.shield = true;
    if (pu.type === 'speed') p.effects.speed = now + 4000;
    if (pu.type === 'ghost') p.effects.ghost = now + 3000;
    if (pu.type === 'magnet') p.effects.magnet = now + 5000;
    this.broadcast('powerup_taken', { id: puId, by: p.id, type: pu.type });
  }

  reachCheckpoint(socketId, checkpointId) {
    const p = this.players.get(socketId);
    const cp = this.map?.checkpoints?.find(item => item.id === checkpointId);
    if (!p || !cp || Date.now() < this.startedAt || p.dead || p.finished || cp.index <= p.checkpointIndex) return false;
    const cpX = cp.x * C.TILE_SIZE + C.TILE_SIZE / 2;
    const cpY = cp.y * C.TILE_SIZE;
    if (Math.hypot(p.x - cpX, p.y - cpY) > 5 * C.TILE_SIZE) return false;
    p.checkpointIndex = cp.index;
    p.spawn = { x: cpX, y: cpY };
    this.broadcast('checkpoint_activated', { id: p.id, checkpointId, index: cp.index });
    return true;
  }

  /** Tuzoq ta'sirini o'yinchiga qo'llash (muz, shamol, kapkon, olov — client hisoblab yuboradi) */
  applyTrapEffect(socketId, { trapId, effect }) {
    const p = this.players.get(socketId);
    const trap = this.traps.find(t => t.id === trapId);
    if (!p || !trap || trap.type !== effect || p.dead || p.finished) return;
    if (Date.now() < trap.armedAt || p.effects.invulnerable > Date.now()) return;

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
      p.x = Math.max(0, p.x - 5 * C.TILE_SIZE); // orqaga 5 tile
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
    if (!p || this.state !== 'playing' || p.finished || p.dead) return false;
    const fx = this.map.finishLine.x * C.TILE_SIZE;
    const fy = this.map.finishLine.y * C.TILE_SIZE;
    if (Math.abs(p.x - fx) > 5 * C.TILE_SIZE || Math.abs(p.y - fy) > 8 * C.TILE_SIZE) return false;

    p.finished = true;
    p.rank = this.rankings.length + 1;
    p.score = C.SCORES[p.rank - 1] || 0;
    this.rankings.push(p.id);
    this.broadcast('player_finished', { id: p.id, rank: p.rank, name: p.name });

    if (this.rankings.length === 1 && this.players.size > 1) {
      this.overtimeEndsAt = Date.now() + C.OVERTIME_DURATION;
      this.broadcast('overtime_started', { endsAt: this.overtimeEndsAt });
    }

    const remaining = [...this.players.values()].filter(pl => !pl.finished).length;
    const target = Math.min(C.FINISH_TOP, this.players.size);
    if (this.rankings.length >= target || remaining === 0) this.finishGame();
    return true;
  }

  finishGame() {
    if (this.state === 'finished') return;
    this.state = 'finished';
    this.stopLoops();
    this.broadcast('chaos_end', { type: this.chaos?.type });
    this.chaos = null;

    const finished = [...this.players.values()]
      .filter(p => p.finished)
      .sort((a, b) => a.rank - b.rank);
    const unfinished = [...this.players.values()]
      .filter(p => !p.finished)
      .sort((a, b) => b.x - a.x);
    const ordered = [...finished, ...unfinished];

    ordered.forEach((p, index) => {
      p.rank = index + 1;
      const placementScore = C.SCORES[index] || Math.max(0, 150 - index * 20);
      const coinBonus = Math.floor(p.coinCount / 5) * 10;
      p.score = placementScore + coinBonus;
    });

    this.broadcast('game_over', { rankings: ordered.map(p => p.toLobby()) });
  }

  /* --------------------------------- Chaos --------------------------------- */

  triggerChaos() {
    const allTypes = ['flip', 'low_gravity', 'coin_rain', 'darkness', 'speed_rush'];
    const types = allTypes.filter(item => item !== this.lastChaosType);
    const durations = { flip: 10000, low_gravity: 12000, coin_rain: 5000, darkness: 8000, speed_rush: 6000 };
    const type = types[Math.floor(Math.random() * types.length)];
    const duration = durations[type];
    this.lastChaosType = type;
    this.chaosWarning = null;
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

  getSnapshot() {
    return {
      state: this.state,
      map: this.map,
      players: [...this.players.values()].map(player => player.toState()),
      hostId: this.hostId,
      startsAt: this.startedAt,
      matchEndsAt: this.matchEndsAt,
      overtimeEndsAt: this.overtimeEndsAt,
      traps: this.traps.map(trap => this.trapToClient(trap)),
      coins: this.coins.filter(coin => !coin.taken),
      powerups: this.powerups.filter(powerup => !powerup.taken),
      chaos: this.chaos,
    };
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
