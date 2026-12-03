module.exports = {
  TICK_RATE: 60,            // Server yangilanish tezligi (fps) — game_state broadcast
  STATE_BROADCAST_RATE: 20, // Har 50ms da holat yuborish (bandlikni tejash uchun)
  MAX_PLAYERS: 10,          // Maksimal o'yinchilar
  COIN_VALUE: 10,           // Har bir coin necha ball
  RESPAWN_TIME: 2000,       // O'lgandan keyin qaytish (ms)
  CHAOS_MIN_INTERVAL: 30000,
  CHAOS_MAX_INTERVAL: 60000,
  FINISH_TOP: 3,            // Necha kishi finishga yetgandan keyin o'yin tugaydi
  MAP_WIDTH: 100,           // Tile soni (eni)
  MAP_HEIGHT: 20,           // Tile soni (balandligi)
  TILE_SIZE: 32,            // Piksel
  TRAPS: {
    hole:   { price: 50, duration: 0 },   // doimiy — zamin yo'qoladi
    wall:   { price: 30, duration: 15000 },
    fire:   { price: 40, duration: 0 },   // doimiy
    ice:    { price: 35, duration: 0 },    // doimiy
    wind:   { price: 45, duration: 800 }, // bir marta
    cage:   { price: 60, duration: 3000 } // kapkon
  },
  POWERUPS: ['shield', 'speed', 'ghost', 'magnet'],
  POWERUP_INTERVAL: 12000,   // necha ms da yangi power-up spawn qilinadi
  MAX_POWERUPS: 5,
  SCORES: [1000, 600, 300], // 1-2-3 o'rin ballari
  GRAVITY: 1400,
  PLAYER_SPEED: 260,
  JUMP_VELOCITY: -560,
};
