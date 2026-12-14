module.exports = {
  STATE_BROADCAST_RATE: 20,
  MAX_PLAYERS: 10,
  COIN_VALUE: 10,
  RESPAWN_TIME: 1800,
  RESPAWN_INVULNERABLE: 1600,

  START_DELAY: 3000,
  MATCH_DURATION: 300000,      // 5 daqiqalik maksimal raund
  OVERTIME_DURATION: 35000,    // birinchi finishdan keyin qolganlarga vaqt

  CHAOS_MIN_INTERVAL: 25000,
  CHAOS_MAX_INTERVAL: 45000,
  CHAOS_WARNING_TIME: 3000,
  FINISH_TOP: 3,

  MAP_WIDTH: 240,
  MAP_HEIGHT: 20,
  TILE_SIZE: 32,
  CHECKPOINT_COUNT: 3,

  TRAP_COOLDOWN: 1200,
  TRAP_ARM_TIME: 900,
  MAX_ACTIVE_TRAPS_PER_PLAYER: 4,
  TRAP_SAFE_ZONE_TILES: 7,
  TRAPS: {
    hole: { price: 45, duration: 22000 },
    wall: { price: 25, duration: 18000 },
    fire: { price: 35, duration: 16000 },
    ice:  { price: 30, duration: 20000 },
    wind: { price: 40, duration: 25000 },
    cage: { price: 45, duration: 25000 },
  },

  POWERUPS: ['shield', 'speed', 'ghost', 'magnet'],
  POWERUP_INTERVAL: 11000,
  MAX_POWERUPS: 5,
  SCORES: [1000, 600, 300],

  GRAVITY: 1400,
  PLAYER_SPEED: 260,
  JUMP_VELOCITY: -560,
};
