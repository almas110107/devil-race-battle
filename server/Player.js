const C = require('./constants');

/** O'yinchi holati — server tomonida saqlanadi */
class Player {
  constructor(id, name, spawn) {
    this.id = id;
    this.name = name;
    this.spawn = spawn || { x: 1, y: 17 };

    // Fizika holati
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.dir = 1;
    this.onGround = false;

    // O'yin statistikasi
    this.coins = 0;         // tuzoq sotib olish uchun valyuta
    this.score = 0;         // yakuniy ball
    this.coinCount = 0;     // yig'ilgan coin soni
    this.deaths = 0;
    this.trapsPlaced = 0;

    // Holat bayroqlari
    this.ready = false;     // rematch uchun
    this.finished = false;
    this.rank = null;
    this.dead = false;
    this.respawnAt = 0;
    this.lastTrapAt = 0;
    this.lastMoveAt = Date.now();
    this.checkpointIndex = -1;

    // Faol effektlar (power-up / tuzoq)
    this.effects = {
      shield: false,
      speed: 0,   // ms qolgan
      ghost: 0,
      magnet: 0,
      frozen: 0,  // kapkon
      invulnerable: 0,
    };
  }

  /** Yangi o'yin uchun spawn nuqtasiga qaytarish */
  reset(spawn) {
    if (spawn) this.spawn = spawn;
    this.x = this.spawn.x;
    this.y = this.spawn.y;
    this.vx = 0;
    this.vy = 0;
    this.coins = 0;
    this.coinCount = 0;
    this.score = 0;
    this.deaths = 0;
    this.trapsPlaced = 0;
    this.finished = false;
    this.rank = null;
    this.dead = false;
    this.respawnAt = 0;
    this.lastTrapAt = 0;
    this.lastMoveAt = Date.now();
    this.checkpointIndex = -1;
    this.effects = { shield: false, speed: 0, ghost: 0, magnet: 0, frozen: 0, invulnerable: 0 };
  }

  /** Broadcast uchun ixcham ko'rinish */
  toState() {
    return {
      id: this.id,
      name: this.name,
      x: Math.round(this.x * 10) / 10,
      y: Math.round(this.y * 10) / 10,
      vx: Math.round(this.vx),
      vy: Math.round(this.vy),
      dir: this.dir,
      coins: this.coins,
      dead: this.dead,
      finished: this.finished,
      rank: this.rank,
      checkpointIndex: this.checkpointIndex,
      effects: this.effects,
    };
  }

  /** Lobby ro'yxati uchun */
  toLobby() {
    return {
      id: this.id,
      name: this.name,
      coins: this.coins,
      coinCount: this.coinCount,
      deaths: this.deaths,
      trapsPlaced: this.trapsPlaced,
      score: this.score,
      finished: this.finished,
      rank: this.rank,
      ready: this.ready,
    };
  }
}

module.exports = Player;
