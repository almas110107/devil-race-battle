/**
 * GameEngine — Phaser 3 o'yin sahnasi.
 * Harakat: client-side fizika, pozitsiya serverga yuboriladi.
 */
const GameEngine = (() => {

  const TILE = 32;
  const TRAP_DEFS = [
    { key: 'hole', emoji: '[T]', name: 'Tuynuk', price: 45 },
    { key: 'wall', emoji: '[W]', name: 'Devor', price: 25 },
    { key: 'fire', emoji: '[F]', name: 'Olov', price: 35 },
    { key: 'ice', emoji: '[I]', name: 'Muz', price: 30 },
    { key: 'wind', emoji: '[>]', name: 'Shamol', price: 40 },
    { key: 'cage', emoji: '[X]', name: 'Kapkon', price: 45 },
  ];

  const mobileInput = { left: false, right: false, jump: false };
  let mobileControlsReady = false;

  let game = null;      // Phaser.Game
  let scene = null;     // faol Scene
  let active = false;
  let hudInterval = null;
  let audioContext = null;

  function playTone(frequency = 440, duration = 0.08, volume = 0.035) {
    try {
      audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(volume, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + duration);
    } catch (_) {}
  }

  /* ================== SCENE ================== */
  class RaceScene extends Phaser.Scene {
    constructor() { super('race'); }

    init() {
      const d = window.State?.gameData || {};
      this.mapData = d.map || { width: 240, height: 20, tileSize: 32, tiles: [], spawnPoints: [{x:1,y:17}], checkpoints: [], finishLine: {x:237,y:16}, coinSpots: [] };
      this.playersData = d.players || [];
      this.hostId = d.hostId;
      this.startsAt = d.startsAt || Date.now() + 3000;
      this.matchEndsAt = d.overtimeEndsAt || d.matchEndsAt || Date.now() + 300000;
      this.initialTraps = d.traps || [];
      this.initialPowerups = d.powerups || [];
      this.initialChaos = d.chaos || null;
      this.activeCoinIds = Array.isArray(d.coins) ? new Set(d.coins.map(coin => coin.id)) : null;
    }

    create() {
      active = true;
      scene = this;
      const M = this.mapData;
      this.W = M.width * TILE;
      this.H = M.height * TILE;

      // Multiplayer kolleksiyalari obyektlar yaratilishidan oldin tayyor bo'lishi shart.
      this.moveTimer = 0;
      this.remotePlayers = new Map();
      this.trapBodies = new Map();
      this.powerupSprites = new Map();
      this.triggeredTraps = new Set();
      this.reachedCheckpoints = new Set();
      this.finishStarted = false;
      this.canControl = false;
      this.localDead = false;
      this.coyoteUntil = 0;
      this.jumpBufferedUntil = 0;
      this.wasJumpDown = false;
      this.boostCooldown = 0;
      this.stuckSince = 0;
      this.startTime = this.startsAt;

      this.createTextures();
      this.buildWorld();
      this.buildPlayers();
      this.buildCoins();
      this.buildCheckpoints();
      this.buildFinish();

      // Kamera
      this.cameras.main.setBounds(0, -200, this.W, this.H + 200);
      this.cameras.main.setBackgroundColor('#1a1a2e');
      this.cameras.main.setZoom(1);
      if (this.local) this.cameras.main.startFollow(this.local.sprite, true, 0.12, 0.12);

      // Parallaks fon
      this.bg = this.add.tileSprite(0, 0, this.W, this.H, 'bg-stars').setOrigin(0).setScrollFactor(0.3).setDepth(-10);

      // Kirishlar
      this.cursors = this.input.keyboard.createCursorKeys();
      this.keys = this.input.keyboard.addKeys('W,A,S,D,Q,T,R,ENTER,ESC,ONE,TWO,THREE,FOUR,FIVE,SIX,UP,DOWN,SPACE');
      this.input.keyboard.disableGlobalCapture();

      // Tuzoq joylashuvi ko'rinishi
      this.ghostPreview = this.add.rectangle(0, 0, TILE, TILE, 0xff4757, 0.35)
        .setDepth(20).setVisible(false).setStrokeStyle(2, 0xff4757);

      this.runCountdown();

      // Qorong'ilik (darkness chaos) — spotlight
      this.darkMask = this.add.image(0, 0, 'vignette')
        .setDisplaySize(Math.max(window.innerWidth * 1.8, 1400), Math.max(window.innerHeight * 1.8, 1400))
        .setScrollFactor(0).setDepth(15).setVisible(false);

      // HUD
      document.getElementById('hud').classList.remove('hidden');

      // Socket listenerlar va snapshotdan tiklash
      this.bindSockets();
      this.initialTraps.forEach(trap => this.spawnTrap(trap));
      this.initialPowerups.forEach(powerup => this.spawnPowerup(powerup));

      // Fizika sozlamalari
      this.physics.world.gravity.y = 1400;
      this.physics.world.setBounds(0, -200, this.W, this.H + 200);
      if (this.initialChaos?.endsAt > Date.now()) {
        this.startChaos(this.initialChaos.type, this.initialChaos.endsAt - Date.now());
      }
    }

    /* ---------- Teksturalar (kod bilan chizamiz) ---------- */
    createTextures() {
      const g = this.make.graphics({ add: false });

      // Zamin
      g.fillStyle(0x3a7d44); g.fillRect(0, 0, 32, 32);
      g.fillStyle(0x2d6236); g.fillRect(0, 0, 32, 6);
      g.fillStyle(0x4a9d56); g.fillRect(0, 6, 32, 3);
      g.generateTexture('tile-ground', 32, 32); g.clear();

      // Platform
      g.fillStyle(0x8b5a2b); g.fillRect(0, 0, 32, 14);
      g.fillStyle(0xa9713a); g.fillRect(0, 0, 32, 4);
      g.generateTexture('tile-platform', 32, 14); g.clear();

      // Spike
      g.fillStyle(0x888899);
      g.fillTriangle(0, 32, 16, 4, 32, 32);
      g.fillTriangle(0, 32, 16, 12, 16, 32);
      g.generateTexture('tile-spike', 32, 32); g.clear();

      // Lava
      g.fillStyle(0xd63b1f); g.fillRect(0, 8, 32, 24);
      g.fillStyle(0xff7f27); g.fillRect(0, 8, 32, 6);
      g.generateTexture('tile-lava', 32, 32); g.clear();

      // Sakrash paneli
      g.fillStyle(0x172033); g.fillRoundedRect(0, 7, 32, 9, 4);
      g.fillStyle(0x2ed573); g.fillRoundedRect(2, 3, 28, 9, 4);
      g.fillStyle(0xdfffea); g.fillTriangle(6, 8, 11, 1, 16, 8); g.fillTriangle(16, 8, 21, 1, 26, 8);
      g.generateTexture('tile-boost', 32, 16); g.clear();

      // Aylanuvchi disk
      g.fillStyle(0x94a3b8); g.fillCircle(16, 16, 12);
      g.fillStyle(0xe2e8f0); g.fillTriangle(12, 5, 16, 0, 20, 5); g.fillTriangle(27, 12, 32, 16, 27, 20);
      g.fillTriangle(12, 27, 16, 32, 20, 27); g.fillTriangle(5, 12, 0, 16, 5, 20);
      g.fillStyle(0x334155); g.fillCircle(16, 16, 5);
      g.fillStyle(0xffc857); g.fillCircle(16, 16, 2);
      g.generateTexture('tile-saw', 32, 32); g.clear();

      // Chibi runner personajlari: yumaloq tana, visor, qo'l-oyoq va rangli forma.
      const drawRunner = (key, primary, accent) => {
        g.clear();
        g.fillStyle(0x111827); g.fillRoundedRect(7, 35, 11, 12, 4); g.fillRoundedRect(22, 35, 11, 12, 4);
        g.fillStyle(accent); g.fillRoundedRect(5, 42, 14, 5, 2); g.fillRoundedRect(21, 42, 14, 5, 2);
        g.fillStyle(0x111827); g.fillRoundedRect(1, 17, 8, 21, 4); g.fillRoundedRect(31, 17, 8, 21, 4);
        g.fillStyle(primary); g.fillRoundedRect(3, 18, 7, 18, 3); g.fillRoundedRect(30, 18, 7, 18, 3);
        g.fillStyle(0x111827); g.fillRoundedRect(4, 12, 32, 31, 9);
        g.fillStyle(primary); g.fillRoundedRect(6, 13, 28, 28, 8);
        g.fillStyle(accent); g.fillRoundedRect(7, 28, 26, 6, 2);
        g.fillStyle(0x111827); g.fillRoundedRect(7, 1, 26, 23, 9);
        g.fillStyle(primary); g.fillRoundedRect(9, 3, 22, 19, 7);
        g.fillStyle(0x172033); g.fillRoundedRect(11, 8, 18, 8, 4);
        g.fillStyle(0xeafcff); g.fillCircle(16, 12, 2); g.fillCircle(24, 12, 2);
        g.fillStyle(accent); g.fillRoundedRect(15, 19, 10, 3, 1);
        g.generateTexture(key, 40, 48);
      };
      drawRunner('player-red', 0xff5d73, 0xffc857);
      drawRunner('player-green', 0x38d996, 0xb7ffcf);
      drawRunner('player-orange', 0xff9f43, 0xffe08a);
      drawRunner('player-blue', 0x4f7cff, 0x73e0ff);
      drawRunner('player-purple', 0xa66cff, 0xf1a8ff);
      g.clear();

      // Coin
      g.fillStyle(0xffd700); g.fillCircle(10, 10, 9);
      g.fillStyle(0xffec8b); g.fillCircle(10, 10, 5);
      g.generateTexture('coin', 20, 20); g.clear();

      // Yulduzli fon
      g.fillStyle(0x26264d); g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 130; i++) {
        g.fillStyle(Math.random() > 0.5 ? 0x3a3a6e : 0x44447e, 0.8);
        g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
      }
      g.generateTexture('bg-stars', 512, 512); g.clear();

      // O'qilishi oson, yumshoq hitboxli tuzoq teksturalari.
      g.fillStyle(0xff5533); g.fillTriangle(2, 40, 13, 8, 23, 40); g.fillTriangle(15, 40, 28, 1, 39, 40); g.fillTriangle(30, 40, 40, 12, 48, 40);
      g.fillStyle(0xffc857); g.fillTriangle(10, 40, 17, 19, 24, 40); g.fillTriangle(25, 40, 30, 14, 36, 40);
      g.generateTexture('trap-fire', 48, 40); g.clear();

      g.fillStyle(0x50bfff, 0.86); g.fillRoundedRect(0, 4, 64, 14, 7);
      g.fillStyle(0xdff8ff); g.fillTriangle(8, 12, 16, 0, 23, 13); g.fillTriangle(32, 13, 40, 1, 49, 13);
      g.fillStyle(0xffffff, 0.7); g.fillRoundedRect(5, 6, 23, 3, 1);
      g.generateTexture('trap-ice', 64, 20); g.clear();

      g.fillStyle(0x475569); g.fillRoundedRect(0, 0, 28, 72, 4);
      g.fillStyle(0x94a3b8);
      for (let row = 0; row < 4; row++) {
        const offset = row % 2 ? -6 : 1;
        for (let col = 0; col < 3; col++) g.fillRoundedRect(offset + col * 12, 3 + row * 18, 10, 14, 2);
      }
      g.generateTexture('trap-wall', 28, 72); g.clear();

      g.lineStyle(3, 0xffc857, 1); g.strokeCircle(35, 35, 28);
      g.lineStyle(2, 0xffffff, 0.8); g.strokeCircle(35, 35, 18);
      g.fillStyle(0xffc857); g.fillCircle(35, 35, 5);
      g.generateTexture('trap-warning', 70, 70); g.clear();

      // Powerup marka
      g.fillStyle(0x2ed573); g.fillCircle(12, 12, 11);
      g.generateTexture('pu-base', 24, 24); g.clear();

      // Darkness chaos uchun vignette (markazi shaffof)
      const cv = this.textures.createCanvas('vignette', 1400, 1400);
      const ctx = cv.getContext();
      const grad = ctx.createRadialGradient(700, 700, 130, 700, 700, 700);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.35, 'rgba(0,0,0,0.35)');
      grad.addColorStop(1, 'rgba(0,0,0,0.96)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1400, 1400);
      cv.refresh();
    }

    /* ---------- Dunyo qurish ---------- */
    buildWorld() {
      const M = this.mapData;
      this.solidGroup = this.physics.add.staticGroup();
      this.platformGroup = this.physics.add.staticGroup();
      this.tileBodies = [];
      this.boostZones = [];
      if (!M.tiles || !M.tiles.length) return; // tiles yo'q bo'lsa chiqib ketamiz

      for (let y = 0; y < M.height; y++) {
        for (let x = 0; x < M.width; x++) {
          const t = M.tiles[y][x];
          if (t === 1) {
            const s = this.solidGroup.create(x * TILE + 16, y * TILE + 16, 'tile-ground');
            this.tileBodies.push({ tx: x, ty: y, sprite: s });
          } else if (t === 2) {
            const s = this.platformGroup.create(x * TILE + 16, y * TILE + 7, 'tile-platform');
            s.body.setSize(32, 12);
            s.body.setOffset(0, 1);
            this.tileBodies.push({ tx: x, ty: y, sprite: s });
          } else if (t === 3) {
            this.add.image(x * TILE + 16, y * TILE + 16, 'tile-spike').setDepth(1);
            const zone = this.add.zone(x * TILE + 16, y * TILE + 16, 28, 28);
            this.physics.add.existing(zone, true);
            this.killZones = this.killZones || [];
            this.killZones.push(zone);
          } else if (t === 4) {
            this.add.image(x * TILE + 16, y * TILE + 16, 'tile-lava').setDepth(1);
            const zone = this.add.zone(x * TILE + 16, y * TILE + 16, 30, 28);
            this.physics.add.existing(zone, true);
            this.killZones = this.killZones || [];
            this.killZones.push(zone);
          } else if (t === 5) {
            const boost = this.add.image(x * TILE + 16, y * TILE + 24, 'tile-boost').setDepth(2);
            this.tweens.add({ targets: boost, scaleY: 0.75, duration: 420, yoyo: true, repeat: -1 });
            const zone = this.add.zone(x * TILE + 16, y * TILE + 19, 30, 18);
            this.physics.add.existing(zone, true);
            this.boostZones.push(zone);
          } else if (t === 6) {
            const saw = this.add.image(x * TILE + 16, y * TILE + 16, 'tile-saw').setDepth(2);
            this.tweens.add({ targets: saw, rotation: Math.PI * 2, duration: 900, repeat: -1 });
            const zone = this.add.zone(x * TILE + 16, y * TILE + 16, 24, 24);
            this.physics.add.existing(zone, true);
            this.killZones = this.killZones || [];
            this.killZones.push(zone);
          }
        }
      }
    }

    /* ---------- O'yinchilar ---------- */
    buildPlayers() {
      const colors = ['player-red', 'player-green', 'player-orange', 'player-blue', 'player-purple',
        'player-red', 'player-green', 'player-orange', 'player-blue', 'player-purple'];
      let i = 0;
      for (const pd of this.playersData) {
        if (!pd) continue;
        const isLocal = pd.id === Socket.id;
        const startX = Number.isFinite(pd.x) ? pd.x : ((this.mapData.spawnPoints?.[i]?.x * TILE) || 50);
        const startY = Number.isFinite(pd.y) ? pd.y : ((this.mapData.spawnPoints?.[i]?.y * TILE) || 500);
        const shadow = this.add.ellipse(startX, startY + 22, 28, 9, 0x000000, 0.28).setDepth(2);
        const sprite = this.physics.add.sprite(startX, startY, colors[i % colors.length]);
        sprite.shadow = shadow;
        sprite.setCollideWorldBounds(true);
        sprite.setBounce(0.02);
        sprite.body.setSize(22, 36);
        sprite.setDepth(5);
        sprite.nameText = this.add.text(startX, startY - 39, pd.name, {
          fontFamily: 'Segoe UI', fontSize: '12px', color: '#fff', stroke: '#000', strokeThickness: 3
        }).setOrigin(0.5).setDepth(6);

        this.physics.add.collider(sprite, this.solidGroup);
        this.physics.add.collider(
          sprite,
          this.platformGroup,
          null,
          (player, platform) => player.body.velocity.y >= 0 && player.body.bottom <= platform.body.top + 14,
          this
        );

        // Spike/lava zonalar
        if (this.killZones) {
          this.killZones.forEach(z => {
            this.physics.add.overlap(sprite, z, () => {
              if (isLocal) this.localDied();
            });
          });
        }
        if (isLocal && this.boostZones) {
          this.boostZones.forEach(zone => {
            this.physics.add.overlap(sprite, zone, () => {
              const now = performance.now();
              if (now < this.boostCooldown) return;
              this.boostCooldown = now + 650;
              sprite.setVelocityY(-760);
              playTone(620, 0.11, 0.035);
              this.cameras.main.shake(90, 0.004);
            });
          });
        }

        if (isLocal) {
          sprite.nameText.setColor('#73e0ff').setText(pd.name + ' (SIZ)');
          sprite.localMarker = this.add.triangle(startX, startY - 56, 0, 0, 10, 0, 5, 8, 0x73e0ff).setOrigin(0.5).setDepth(7);
          this.local = { sprite, id: pd.id, data: pd, coins: 0, effects: { shield: false, speed: 0, ghost: 0, magnet: 0, invulnerable: 0 } };
        } else {
          sprite.body.setAllowGravity(false);
          sprite.body.setImmovable(true);
          this.remotePlayers.set(pd.id, { sprite, target: { x: pd.x, y: pd.y }, data: pd });
        }
        i++;
      }
    }

    /* ---------- Coinlar ---------- */
    buildCoins() {
      this.coinSprites = new Map();
      const M = this.mapData;
      const float = (s) => this.tweens.add({ targets: s, y: s.y - 5, duration: 700, yoyo: true, repeat: -1, ease: 'sine.inOut' });
      this.mapData.coins = [];
      M.coinSpots.forEach((spot, i) => {
        const id = 'c' + i;
        const wx = spot.x * TILE + 16, wy = spot.y * TILE + 16;
        const s = this.add.image(wx, wy, 'coin').setDepth(3);
        const zone = this.add.zone(wx, wy, 36, 36);
        this.physics.add.existing(zone, true);
        zone.coinId = id; zone.visible = false;
        if (this.local) {
          this.physics.add.overlap(this.local.sprite, zone, () => this.tryTakeCoin(zone, s));
          // Magnet: faqat ko'rinish uchun
        }
        const coinActive = !this.activeCoinIds || this.activeCoinIds.has(id);
        this.coinSprites.set(id, { sprite: s, zone, taken: !coinActive });
        s.setVisible(coinActive);
        this.mapData.coins.push({ id, x: spot.x, y: spot.y });
        float(s);
      });
    }

    tryTakeCoin(zone, sprite) {
      if (!this.canControl || !this.coinSprites.has(zone.coinId)) return;
      const c = this.coinSprites.get(zone.coinId);
      if (c.taken) return;
      c.taken = true;
      c.sprite.setVisible(false);
      Socket.emit('collect_coin', { coinId: zone.coinId });
    }

    buildCheckpoints() {
      this.checkpointVisuals = new Map();
      for (const cp of (this.mapData.checkpoints || [])) {
        const x = cp.x * TILE + TILE / 2;
        const y = cp.y * TILE;
        const pole = this.add.rectangle(x, y - 42, 5, 84, 0x8a8aa8).setDepth(3);
        const flag = this.add.rectangle(x + 14, y - 72, 28, 18, 0xffa502).setDepth(4);
        const label = this.add.text(x, y - 100, 'CP ' + (cp.index + 1), {
          fontFamily: 'Segoe UI', fontSize: '13px', color: '#ffffff', stroke: '#000000', strokeThickness: 3,
        }).setOrigin(0.5).setDepth(5);
        const zone = this.add.zone(x, y - 35, 54, 110);
        this.physics.add.existing(zone, true);
        this.checkpointVisuals.set(cp.id, { pole, flag, label, zone });
        if (this.local) {
          this.physics.add.overlap(this.local.sprite, zone, () => {
            if (this.reachedCheckpoints.has(cp.id)) return;
            this.reachedCheckpoints.add(cp.id);
            flag.setFillStyle(0x2ed573);
            label.setText('SAQLANDI');
            Socket.emit('checkpoint_reached', { checkpointId: cp.id });
            playTone(660, 0.14, 0.045);
            GameUI.toast('Checkpoint saqlandi');
          });
        }
      }
    }

    /* ---------- Finish chizig'i ---------- */
    buildFinish() {
      const f = this.mapData.finishLine;
      const x = f.x * TILE + 16, y = f.y * TILE;
      this.add.text(x, y - 90, 'FINISH', { fontSize: '20px', color: '#ffd700', fontFamily: 'Segoe UI', stroke: '#000', strokeThickness: 4 })
        .setOrigin(0.5).setDepth(8);
      for (let i = 0; i < 4; i++) {
        this.add.rectangle(x, y - i * 20, 24, 18, i % 2 === 0 ? 0xffffff : 0x111111).setDepth(7);
      }
      const zone = this.add.zone(x, y, 40, 300);
      this.physics.add.existing(zone, true);
      if (this.local) {
        this.physics.add.overlap(this.local.sprite, zone, () => this.tryFinish());
      }
    }

    tryFinish() {
      if (this.finishStarted) return;
      this.finishStarted = true;
      this.local.sprite.setVelocity(0, 0);
      Socket.emit('player_finish', null, (result) => {
        if (!result?.ok) this.finishStarted = false;
      });
      // banner game.js player_finished da ko'rsatiladi
    }

    /* ---------- Countdown ---------- */
    runCountdown() {
      const el = document.getElementById('countdown');
      el.classList.remove('hidden');
      let lastValue = null;
      const updateCountdown = () => {
        const remaining = this.startsAt - Date.now();
        if (remaining > 0) {
          const value = Math.ceil(remaining / 1000);
          if (value !== lastValue) el.textContent = value;
          lastValue = value;
          return;
        }
        clearInterval(this.countdownTimer);
        this.countdownTimer = null;
        el.textContent = 'START';
        this.canControl = true;
        setTimeout(() => el.classList.add('hidden'), 650);
      };
      updateCountdown();
      this.countdownTimer = setInterval(updateCountdown, 100);
      this.events.once('shutdown', () => {
        if (this.countdownTimer) clearInterval(this.countdownTimer);
      });
    }

    /* ---------- Socket hodisalari ---------- */
    bindSockets() {
      // Oldingi scene listenerlarini tozalash
      if (GameEngine._cleanups) GameEngine._cleanups.forEach(({ event, fn }) => Socket.off(event, fn));
      GameEngine._cleanups = [];
      const on = (event, fn) => {
        const wrapped = (...args) => { if (scene === this && active) fn(...args); };
        Socket.on(event, wrapped);
        GameEngine._cleanups.push({ event, fn: wrapped });
      };

      on('game_state', (data) => this.onGameState(data));
      on('coin_taken', ({ id, by, coins }) => this.onCoinTaken(id, by, coins));
      on('coin_respawn', ({ id, x, y }) => this.onCoinRespawn(id, x, y));
      on('trap_placed', (trap) => this.spawnTrap(trap));
      on('traps_state', (traps) => this.syncTraps(traps));
      on('powerup_spawned', (pu) => this.spawnPowerup(pu));
      on('powerup_taken', ({ id, by, type }) => this.onPowerupTaken(id, by, type));
      on('player_died', ({ id, respawnIn }) => this.onPlayerDied(id, respawnIn));
      on('player_respawn', ({ id, x, y, invulnerableFor }) => this.onPlayerRespawn(id, x, y, invulnerableFor));
      on('player_frozen', ({ id, duration }) => this.onPlayerFrozen(id, duration));
      on('player_blown', ({ id, x }) => {
        if (id === Socket.id && this.local) {
          this.local.sprite.setPosition(x, this.local.sprite.y - 18);
          this.local.sprite.setVelocity(-260, -260);
        }
      });
      on('shield_saved', ({ id }) => {
        if (id === Socket.id && this.local) {
          this.local.effects.shield = false;
          this.updateHud();
          GameUI.toast('Shield qutqardi!');
        }
      });
      on('checkpoint_activated', ({ id, checkpointId }) => {
        if (id !== Socket.id) return;
        const visual = this.checkpointVisuals?.get(checkpointId);
        if (visual) visual.flag.setFillStyle(0x2ed573);
      });
      on('player_left', ({ id }) => {
        const remote = this.remotePlayers.get(id);
        if (remote) {
          remote.sprite.nameText?.destroy();
          remote.sprite.shadow?.destroy();
          remote.sprite.destroy();
          this.remotePlayers.delete(id);
        }
      });
      on('chaos_warning', () => GameUI.toast('Chaos 3 soniyadan keyin boshlanadi', true));
      on('overtime_started', ({ endsAt }) => {
        this.matchEndsAt = endsAt;
        GameUI.toast('Birinchi o‘yinchi finishda. Qolgan vaqt: 35 soniya', true);
      });
      on('chaos_event', ({ type, duration }) => this.startChaos(type, duration));
      on('chaos_end', ({ type }) => this.endChaos(type));
      on('coin_rain_spawn', (coins) => this.onCoinRain(coins));
      on('coin_rain_end', ({ ids }) => ids.forEach(id => {
        const c = this.coinSprites.get(id);
        if (c) { c.taken = true; c.sprite.setVisible(false); }
      }));
      on('player_finished', ({ id, rank, name }) => {
        const place = rank + '-orin';
        GameUI.toast(`${name} ${rank}-orin!`);
        if (id === Socket.id) {
          playTone(880, 0.28, 0.05);
          const b = document.getElementById('finish-banner');
          document.getElementById('finish-text').textContent = `Siz ${rank}-orin!`;
          b.classList.remove('hidden');
          setTimeout(() => b.classList.add('hidden'), 5000);
        }
      });
    }

    onGameState(data) {
      if (!active || !this.local) return;
      this.serverPlayers = data.players || [];
      this.matchEndsAt = data.overtimeEndsAt || data.matchEndsAt || this.matchEndsAt;
      for (const pd of this.serverPlayers) {
        if (pd.id === Socket.id) {
          this.local.data = pd;
          this.local.coins = pd.coins;
          this.local.effects.shield = Boolean(pd.effects?.shield);
          this.updateHud();
        } else {
          const rp = this.remotePlayers.get(pd.id);
          if (rp) { rp.target = { x: pd.x, y: pd.y }; rp.data = pd; }
        }
      }
    }

    onCoinTaken(id, by, coins) {
      const c = this.coinSprites.get(id);
      if (c) { c.taken = true; c.sprite.setVisible(false); }
      if (by === Socket.id) {
        this.local.coins = coins;
        playTone(760, 0.06, 0.025);
      }
      this.updateHud();
    }

    onCoinRespawn(id, x, y) {
      const c = this.coinSprites.get(id);
      if (c) { c.taken = false; c.sprite.setVisible(true).setPosition(x * TILE + 16, y * TILE + 16); }
    }

    onCoinRain(coins) {
      coins.forEach(rc => {
        if (this.coinSprites.has(rc.id)) return;
        const wx = rc.x * TILE + 16, wy = rc.y * TILE + 16;
        const s = this.add.image(wx, wy, 'coin').setDepth(3);
        const zone = this.add.zone(wx, wy, 36, 36).setVisible(false);
        this.physics.add.existing(zone, true);
        zone.coinId = rc.id;
        if (this.local) this.physics.add.overlap(this.local.sprite, zone, () => this.tryTakeCoin(zone, s));
        this.coinSprites.set(rc.id, { sprite: s, zone, taken: false });
        this.tweens.add({ targets: s, y: s.y - 5, duration: 600, yoyo: true, repeat: -1, ease: 'sine.inOut' });
      });
    }

    onPowerupTaken(id, by, type) {
      const pu = this.powerupSprites?.get(id);
      if (pu) { pu.sprite.destroy(); pu.zone.destroy(); this.powerupSprites.delete(id); }
      if (by === Socket.id) this.applyPowerup(type);
    }

    applyPowerup(type) {
      const eff = this.local.effects;
      const now = performance.now();
      playTone(520, 0.15, 0.04);
      if (type === 'shield') { eff.shield = true; GameUI.toast('Shield olindi!'); }
      if (type === 'speed') { eff.speed = now + 4000; GameUI.toast('Speed! 2x tezlik'); }
      if (type === 'ghost') { eff.ghost = now + 3000; this.local.sprite.setAlpha(0.5); GameUI.toast('Ghost — tuzoqlardan o\'tasiz'); }
      if (type === 'magnet') { eff.magnet = now + 5000; GameUI.toast('Magnet — coinlar keladi'); }
      this.updateHud();
    }

    onPlayerDied(id, respawnIn) {
      if (id === Socket.id) {
        playTone(150, 0.24, 0.05);
        this.cameras.main.shake(180, 0.012);
        this.canControl = false;
        this.local.sprite.setTint(0x555555);
        const ov = document.getElementById('death-overlay');
        ov.classList.remove('hidden');
        let n = Math.ceil(respawnIn / 1000);
        const tEl = document.getElementById('death-timer');
        tEl.textContent = n;
        const iv = setInterval(() => { n--; if (n <= 0) { clearInterval(iv); } else tEl.textContent = n; }, 1000);
        setTimeout(() => ov.classList.add('hidden'), respawnIn);
      } else {
        const rp = this.remotePlayers.get(id);
        if (rp) { rp.sprite.setTint(0x555555); rp.data.dead = true; }
      }
    }

    onPlayerRespawn(id, x, y, invulnerableFor = 1600) {
      if (id === Socket.id) {
        this.local.sprite.clearTint();
        this.local.sprite.setPosition(x, y);
        this.local.sprite.setVelocity(0, 0);
        this.local.effects.invulnerable = performance.now() + invulnerableFor;
        this.canControl = true;
        this.localDead = false;
        this.finishStarted = false;
      } else {
        const rp = this.remotePlayers.get(id);
        if (rp) { rp.sprite.clearTint(); rp.sprite.setPosition(x, y); rp.data.dead = false; }
      }
    }

    onPlayerFrozen(id, duration) {
      if (id === Socket.id) {
        this.frozenUntil = performance.now() + duration;
        this.local.sprite.setTint(0x74b9ff);
        setTimeout(() => this.local.sprite.clearTint(), duration);
        GameUI.toast('Kapkonga tushdingiz! 3 soniya...', true);
      }
    }

    /* ---------- Tuzoqlar ---------- */
    spawnTrap(trap) {
      const id = trap.id;
      const px = trap.x, py = trap.y;
      const entry = { def: trap, zones: [], sprites: [], tiles: [], timers: [], armed: false };
      const owner = trap.owner === Socket.id ? 'siz' : (this.serverPlayers?.find(p => p.id === trap.owner)?.name || 'raqib');
      if (trap.owner !== Socket.id) GameUI.toast(`${owner} tuzoq qo'ydi: ${this.trapEmoji(trap.type)}`);

      const warning = this.add.sprite(px, py - 28, 'trap-warning')
        .setDepth(8)
        .setTint(trap.owner === Socket.id ? 0x2ed573 : 0xffc857)
        .setScale(0.72)
        .setAlpha(0.85);
      entry.sprites.push(warning);
      this.tweens.add({ targets: warning, scale: 1.08, alpha: 0.25, duration: 230, yoyo: true, repeat: -1 });
      this.trapBodies.set(id, entry);

      const activate = () => {
        if (!this.trapBodies.has(id) || entry.armed) return;
        entry.armed = true;
        warning.destroy();
        entry.sprites = entry.sprites.filter(sprite => sprite !== warning);
        playTone(280, 0.07, 0.018);

        if (trap.type === 'hole') {
          const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
          for (const tb of this.tileBodies) {
            if (tb.ty === ty && (tb.tx === tx || tb.tx === tx + 1) && tb.sprite.texture.key === 'tile-ground') {
              tb.sprite.destroy();
              tb.destroyed = true;
              entry.tiles.push(tb);
            }
          }
          this.tileBodies = this.tileBodies.filter(tile => !tile.destroyed);
          const visual = this.add.ellipse(tx * TILE + TILE, py + 4, TILE * 1.8, 16, 0x020617, 0.92)
            .setStrokeStyle(3, 0x64748b, 0.8).setDepth(2);
          entry.sprites.push(visual);
        }

        if (trap.type === 'wall') {
          const wall = this.physics.add.staticSprite(px, py - 36, 'trap-wall').setDepth(4).setAlpha(0.96);
          for (const player of [this.local, ...this.remotePlayers.values()]) {
            if (player) this.physics.add.collider(player.sprite, wall);
          }
          entry.sprites.push(wall);
        }

        if (trap.type === 'fire') {
          const zone = this.add.zone(px, py - 17, 40, 30);
          this.physics.add.existing(zone, true);
          const visual = this.add.sprite(px, py - 20, 'trap-fire').setDepth(3).setAlpha(0.92);
          this.tweens.add({ targets: visual, scaleY: 1.12, alpha: 0.68, duration: 310, yoyo: true, repeat: -1 });
          this.physics.add.overlap(this.local.sprite, zone, () => this.hitFire(id));
          entry.zones.push(zone); entry.sprites.push(visual);
        }

        if (trap.type === 'ice') {
          const zone = this.add.zone(px, py - 7, 58, 16);
          this.physics.add.existing(zone, true);
          const visual = this.add.sprite(px, py - 8, 'trap-ice').setDepth(2).setAlpha(0.88);
          this.tweens.add({ targets: visual, alpha: 0.62, duration: 650, yoyo: true, repeat: -1 });
          this.physics.add.overlap(this.local.sprite, zone, () => this.hitIce(id));
          entry.zones.push(zone); entry.sprites.push(visual);
        }

        if (trap.type === 'wind') {
          const zone = this.add.zone(px, py - 34, 42, 66);
          this.physics.add.existing(zone, true);
          const visual = this.add.text(px - 17, py - 45, '>>>', {
            fontFamily: 'Segoe UI', fontSize: '25px', fontStyle: 'bold', color: '#73e0ff', stroke: '#16324f', strokeThickness: 4,
          }).setOrigin(0.5).setDepth(3);
          this.tweens.add({ targets: visual, x: px + 15, alpha: 0.3, duration: 520, repeat: -1 });
          this.physics.add.overlap(this.local.sprite, zone, () => this.hitWind(id));
          entry.zones.push(zone); entry.sprites.push(visual);
        }

        if (trap.type === 'cage') {
          const zone = this.add.zone(px, py - 10, 34, 22);
          this.physics.add.existing(zone, true);
          const visual = this.add.graphics().setDepth(3);
          visual.fillStyle(0xff5d73, 0.95);
          visual.fillTriangle(px - 20, py, px - 4, py - 24, px - 1, py);
          visual.fillTriangle(px + 20, py, px + 4, py - 24, px + 1, py);
          visual.lineStyle(3, 0xffc857, 1);
          visual.lineBetween(px - 20, py, px + 20, py);
          this.physics.add.overlap(this.local.sprite, zone, () => this.hitCage(id));
          entry.zones.push(zone); entry.sprites.push(visual);
        }
      };

      const delay = Math.max(0, (trap.armedAt || trap.placedAt || Date.now()) - Date.now());
      if (delay === 0) activate();
      else entry.timers.push(setTimeout(activate, delay));
    }

    trapEmoji(type) {
      return { hole: '[T]', wall: '[W]', fire: '[F]', ice: '[I]', wind: '[>]', cage: '[X]' }[type] || '[?]';
    }

    triggerTrapOnce(trapId, effect) {
      if (this.triggeredTraps.has(trapId)) return;
      this.triggeredTraps.add(trapId);
      Socket.emit('trap_effect', { trapId, effect });
      setTimeout(() => this.triggeredTraps.delete(trapId), 900);
    }

    isTrapProtected() {
      const now = performance.now();
      return now < this.local.effects.ghost || now < this.local.effects.invulnerable;
    }

    hitFire(trapId) {
      if (this.isTrapProtected()) return;
      this.triggerTrapOnce(trapId, 'fire');
      if (!this.local.effects.shield) this.localDied();
    }

    hitIce(trapId) {
      if (this.isTrapProtected()) return;
      if (this.local.effects.shield) {
        this.triggerTrapOnce(trapId, 'ice');
        return;
      }
      this.onIce = true;
    }

    hitWind(trapId) {
      if (this.isTrapProtected()) return;
      this.triggerTrapOnce(trapId, 'wind');
    }

    hitCage(trapId) {
      if (this.isTrapProtected()) return;
      this.triggerTrapOnce(trapId, 'cage');
    }

    syncTraps(traps) {
      const activeIds = new Set(traps.map(t => t.id));
      for (const trap of traps) {
        if (!this.trapBodies.has(trap.id)) this.spawnTrap(trap);
      }
      for (const [id, entry] of this.trapBodies) {
        if (!activeIds.has(id)) {
          entry.timers?.forEach(timer => clearTimeout(timer));
          entry.zones?.forEach(z => z.destroy());
          entry.sprites?.forEach(s => s.destroy());
          if (entry.def.type === 'hole') {
            entry.tiles.forEach(tile => {
              const restored = this.solidGroup.create(tile.tx * TILE + 16, tile.ty * TILE + 16, 'tile-ground');
              this.tileBodies.push({ tx: tile.tx, ty: tile.ty, sprite: restored });
            });
          }
          this.trapBodies.delete(id);
        }
      }
    }

    /* ---------- Power-uplar ---------- */
    spawnPowerup(pu) {
      this.powerupSprites = this.powerupSprites || new Map();
      const emojis = { shield: '[S]', speed: '[+]', ghost: '[G]', magnet: '[M]' };
      const s = this.add.text(pu.x * TILE + 16, pu.y * TILE + 16, emojis[pu.type] || '[?]', { fontSize: '22px' })
        .setOrigin(0.5).setDepth(4);
      this.tweens.add({ targets: s, y: s.y - 8, duration: 800, yoyo: true, repeat: -1, ease: 'sine.inOut' });
      const zone = this.add.zone(pu.x * TILE + 16, pu.y * TILE + 16, 40, 40);
      this.physics.add.existing(zone, true);
      if (this.local) {
        this.physics.add.overlap(this.local.sprite, zone, () => {
          if (!this.canControl || !this.powerupSprites.has(pu.id)) return;
          this.powerupSprites.delete(pu.id);
          s.destroy(); zone.destroy();
          Socket.emit('collect_powerup', { puId: pu.id });
        });
      }
      this.powerupSprites.set(pu.id, { sprite: s, zone });
    }

    /* ---------- Chaos ---------- */
    startChaos(type, duration) {
      this.chaos = { type, until: performance.now() + duration };
      const names = {
        flip: 'FLIP — harakat teskari!',
        low_gravity: 'LOW GRAVITY — uchish vaqti!',
        coin_rain: 'COIN RAIN — oltin yomg\'iri!',
        darkness: 'DARKNESS — qorong\'ilik!',
        speed_rush: 'SPEED RUSH — 2x tezlik!',
      };
      GameUI.toast('! ' + (names[type] || type), true);
      const hudChaos = document.getElementById('hud-chaos');
      hudChaos.textContent = names[type] || type;
      setTimeout(() => { hudChaos.textContent = ''; }, duration);

      if (type === 'darkness') this.darkMask.setVisible(true);
      if (type === 'low_gravity') this.physics.world.gravity.y = 500;
      if (type === 'flip') this.flipActive = true;
      if (type === 'speed_rush') this.speedRush = true;
    }

    endChaos(type) {
      if (!this.chaos) return;
      this.chaos = null;
      this.flipActive = false;
      this.speedRush = false;
      this.physics.world.gravity.y = 1400;
      this.darkMask.setVisible(false);
    }

    /* ---------- O'lim (lokal) ---------- */
    localDied() {
      const invulnerable = this.local.effects.invulnerable > now;
      if (invulnerable) return;
      if (this.localDead || this.local.data?.finished) return;
      this.localDead = true;
      Socket.emit('player_died', { x: this.local.sprite.x, y: this.local.sprite.y });
    }

    /* ---------- HUD ---------- */
    updateHud() {
      const coinsEl = document.getElementById('hud-coins');
      if (coinsEl) coinsEl.textContent = this.local.coins;
      const rankEl = document.getElementById('hud-rank');
      if (rankEl && this.local.data) rankEl.textContent = this.local.data.rank ? this.local.data.rank + '-orin' : (this.local.data.finished ? 'Finish' : '-');

      const finishX = this.mapData.finishLine.x * TILE;
      const progress = Math.max(0, Math.min(100, Math.round((this.local.sprite.x / finishX) * 100)));
      const progressFill = document.getElementById('hud-progress-fill');
      const progressText = document.getElementById('hud-progress-text');
      if (progressFill) progressFill.style.width = progress + '%';
      if (progressText) progressText.textContent = progress + '%';

      // Effekt belgilari
      const effEl = document.getElementById('hud-effects');
      const now = performance.now();
      const parts = [];
      if (this.local.effects.shield) parts.push('Shield');
      if (this.local.effects.speed > now) parts.push('Speed ' + Math.ceil((this.local.effects.speed - now) / 1000) + 's');
      if (this.local.effects.ghost > now) parts.push('Ghost ' + Math.ceil((this.local.effects.ghost - now) / 1000) + 's');
      if (this.local.effects.magnet > now) parts.push('Magnet ' + Math.ceil((this.local.effects.magnet - now) / 1000) + 's');
      if (effEl) effEl.innerHTML = parts.map(p => `<div class="hud-effect">${p}</div>`).join('');

      // O'yinchilar paneli
      const playersEl = document.getElementById('hud-players');
      if (playersEl && this.serverPlayers) {
        playersEl.innerHTML = this.serverPlayers.map(p => {
          const dist = p.finished ? 'FINISH' : Math.max(0, Math.round((this.mapData.finishLine.x * TILE - p.x) / TILE)) + 'm';
          return `<div class="hp-row${p.dead ? ' dead' : ''}">${p.name}${p.rank ? (' ' + (p.rank + '-orin')) : ''}<span class="hp-dist">${dist}</span></div>`;
        }).join('');
      }
    }

    /* ---------- Asosiy tsikl ---------- */
    update(time, delta) {
      if (!active || !this.local) return;
      const spr = this.local.sprite;
      const now = performance.now();

      // Ghost tugadi va devor kolliziyasi tiklanadi
      const ghostActive = this.local.effects.ghost > now;
      if (!ghostActive && spr.alpha < 1) spr.setAlpha(1);
      this.trapBodies.forEach(entry => {
        if (entry.def.type === 'wall' && entry.sprites[0]?.body) {
          entry.sprites[0].body.enable = !ghostActive;
        }
      });

      // Freeze holati
      const frozen = this.frozenUntil > now;

      // Nazorat
      let speed = 260;
      if (this.local.effects.speed > now) speed *= 2;
      if (this.speedRush) speed *= 2;
      if (this.chaos?.type === 'low_gravity') speed *= 0.7;

      let left = this.cursors.left.isDown || this.keys.A.isDown || mobileInput.left;
      let right = this.cursors.right.isDown || this.keys.D.isDown || mobileInput.right;
      const jumpDown = this.cursors.up.isDown || this.keys.W.isDown || this.keys.SPACE.isDown || mobileInput.jump;
      if (this.flipActive) { [left, right] = [right, left]; }

      if (jumpDown && !this.wasJumpDown) this.jumpBufferedUntil = now + 140;
      this.wasJumpDown = jumpDown;
      const grounded = spr.body.blocked.down || spr.body.touching.down || spr.body.onFloor();
      if (grounded) this.coyoteUntil = now + 110;

      // R/QAYT checkpointga qaytaradi. Burchakka tiqilib qolsa, yumshoq auto-vault ishlaydi.
      if (Phaser.Input.Keyboard.JustDown(this.keys.R) && !this.localDead && !this.local.data?.finished) {
        this.localDead = true;
        Socket.emit('player_died', { x: spr.x, y: spr.y });
      }
      const pushingButStuck = this.canControl && !frozen && grounded && (left !== right) && Math.abs(spr.body.velocity.x) < 9;
      if (pushingButStuck) {
        if (!this.stuckSince) this.stuckSince = now;
        if (now - this.stuckSince > 850) {
          spr.y -= 14;
          spr.setVelocity((right ? 1 : -1) * 175, -245);
          this.stuckSince = 0;
          playTone(360, 0.08, 0.02);
        }
      } else {
        this.stuckSince = 0;
      }

      if (this.canControl && !frozen && !this.local.data?.finished) {
        const onIce = this.onIce;
        const accel = onIce ? 500 : 2200;
        const damp = onIce ? 0.2 : 14;

        if (left && !right) {
          spr.body.velocity.x = Phaser.Math.Linear(spr.body.velocity.x, -speed, Math.min(1, accel / 1600));
          spr.setFlipX(true);
        } else if (right && !left) {
          spr.body.velocity.x = Phaser.Math.Linear(spr.body.velocity.x, speed, Math.min(1, accel / 1600));
          spr.setFlipX(false);
        } else if (grounded) {
          spr.body.velocity.x *= Math.max(0, 1 - (damp * delta) / 1000);
        }

        if (now < this.jumpBufferedUntil && now < this.coyoteUntil) {
          const jumpV = this.chaos?.type === 'low_gravity' ? -460 : -560;
          spr.setVelocityY(jumpV);
          this.jumpBufferedUntil = 0;
          this.coyoteUntil = 0;
        }
        if (!jumpDown && spr.body.velocity.y < -220) spr.body.velocity.y *= 0.72;
      }
      this.onIce = false;

      // Runner animatsiyasi: yugurishda yumshoq bob, sakrashda cho'zilish va yer soyasi.
      const runAmount = Math.min(1, Math.abs(spr.body.velocity.x) / Math.max(1, speed));
      const localScaleX = grounded ? 1 + runAmount * 0.035 : 0.93;
      const localScaleY = grounded ? 1 - runAmount * 0.025 : 1.07;
      spr.scaleX = Phaser.Math.Linear(Math.abs(spr.scaleX), localScaleX, 0.18);
      spr.scaleY = Phaser.Math.Linear(spr.scaleY, localScaleY, 0.18);
      spr.rotation = Phaser.Math.Linear(spr.rotation, grounded ? (spr.body.velocity.x / 260) * 0.045 : (spr.body.velocity.x / 260) * 0.09, 0.12);
      const bob = grounded ? Math.sin(time * 0.022) * 1.2 * runAmount : 0;
      spr.nameText.setPosition(spr.x, spr.y - 42 + bob);
      spr.localMarker?.setPosition(spr.x, spr.y - 57 + bob);
      spr.shadow?.setPosition(spr.x, spr.y + 23).setScale(grounded ? 1 : 0.68, grounded ? 1 : 0.72);
      if (spr.shadow) spr.shadow.alpha = grounded ? 0.3 : 0.14;
      const invulnerable = this.local.effects.invulnerable > now;
      if (invulnerable) spr.setAlpha(Math.sin(time * 0.035) > 0 ? 0.3 : 0.9);
      else if (ghostActive) spr.setAlpha(0.5);
      else spr.setAlpha(1);

      // Uzoq o'yinchilarni silliq olib borish va animatsiya qilish
      this.remotePlayers.forEach((rp) => {
        const t = rp.target;
        const dx = t.x - rp.sprite.x;
        rp.sprite.x += dx * Math.min(1, 10 * delta / 1000);
        rp.sprite.y += (t.y - rp.sprite.y) * Math.min(1, 10 * delta / 1000);
        if (Math.abs(dx) > 1) rp.sprite.setFlipX(dx < 0);
        const remoteRun = Math.min(1, Math.abs(rp.data?.vx || dx * 10) / 260);
        const remoteAir = Math.abs(rp.data?.vy || 0) > 35;
        rp.sprite.scaleX = Phaser.Math.Linear(Math.abs(rp.sprite.scaleX), remoteAir ? 0.93 : 1 + remoteRun * 0.035, 0.16);
        rp.sprite.scaleY = Phaser.Math.Linear(rp.sprite.scaleY, remoteAir ? 1.07 : 1 - remoteRun * 0.025, 0.16);
        rp.sprite.rotation = Phaser.Math.Linear(rp.sprite.rotation, ((rp.data?.vx || 0) / 260) * (remoteAir ? 0.09 : 0.045), 0.12);
        rp.sprite.nameText.setPosition(rp.sprite.x, rp.sprite.y - 42);
        rp.sprite.shadow?.setPosition(rp.sprite.x, rp.sprite.y + 23).setScale(remoteAir ? 0.68 : 1, remoteAir ? 0.72 : 1);
        if (rp.sprite.shadow) rp.sprite.shadow.alpha = remoteAir ? 0.14 : 0.3;
      });

      // Magnet — yaqin coinlarni tortish (vizual)
      if (this.local.effects.magnet > now) {
        this.coinSprites.forEach((c) => {
          if (c.taken) return;
          const dx = spr.x - c.sprite.x, dy = spr.y - c.sprite.y;
          const d = Math.hypot(dx, dy);
          if (d < 220) {
            c.sprite.x += dx / d * 6;
            c.sprite.y += dy / d * 6;
            c.zone.body.reset(c.sprite.x, c.sprite.y);
          }
        });
      }

      // Qorong'ilikda spotlight — o'yinchi atrofi ko'rinadi
      if (this.darkMask.visible) {
        this.darkMask.setPosition(
          spr.x - this.cameras.main.scrollX,
          spr.y - this.cameras.main.scrollY
        );
      }

      // Qolgan vaqt (server vaqti asosida)
      if (this.canControl && this.local.data && !this.local.data.finished) {
        const remaining = Math.max(0, Math.ceil((this.matchEndsAt - Date.now()) / 1000));
        const tEl = document.getElementById('hud-timer');
        if (tEl && remaining !== this._lastShownSec) {
          this._lastShownSec = remaining;
          tEl.textContent = 'VAQT ' + Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0');
        }
      }

      // Serverga pozitsiya (20 Hz)
      this.moveTimer += delta;
      if (this.moveTimer > 50) {
        this.moveTimer = 0;
        if (this.canControl) {
          Socket.emit('player_move', {
            x: spr.x, y: spr.y,
            vx: spr.body.velocity.x, vy: spr.body.velocity.y,
            dir: spr.body.velocity.x < 0 ? -1 : 1,
          });
        }
      }

      // Pochta: botqoq ostiga tushsa — o'lim
      if (spr.y > this.H + 100) this.localDied();
    }
  }

  function initMobileControls() {
    if (mobileControlsReady) return;
    mobileControlsReady = true;

    const bindHold = (id, key) => {
      const button = document.getElementById(id);
      if (!button) return;
      const press = (event) => {
        event.preventDefault();
        mobileInput[key] = true;
        button.classList.add('pressed');
        button.setPointerCapture?.(event.pointerId);
      };
      const release = (event) => {
        event.preventDefault();
        mobileInput[key] = false;
        button.classList.remove('pressed');
      };
      button.addEventListener('pointerdown', press);
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('pointerleave', release);
      button.addEventListener('contextmenu', event => event.preventDefault());
    };

    bindHold('mobile-left', 'left');
    bindHold('mobile-right', 'right');
    bindHold('mobile-jump', 'jump');

    const dispatchKey = (id, key) => {
      document.getElementById(id)?.addEventListener('click', (event) => {
        event.preventDefault();
        document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      });
    };
    dispatchKey('mobile-trap', 'q');
    dispatchKey('mobile-place', 'Enter');
    dispatchKey('mobile-chat', 't');
    document.getElementById('mobile-reset')?.addEventListener('click', (event) => {
      event.preventDefault();
      if (!active || !scene?.local || scene.localDead || scene.local.data?.finished) return;
      scene.localDead = true;
      Socket.emit('player_died', { x: scene.local.sprite.x, y: scene.local.sprite.y });
    });
  }

  /* ================== Tuzoq menyusi (DOM) ================== */
  function initTrapMenu(engine) {
    const menu = document.getElementById('trap-menu');
    const list = document.getElementById('trap-list');
    let selected = 0;

    function render(coins) {
      list.innerHTML = '';
      TRAP_DEFS.forEach((t, i) => {
        const div = document.createElement('div');
        div.className = 'trap-item' + (i === selected ? ' selected' : '') + (coins < t.price ? ' disabled' : '');
        div.innerHTML = `<div class="t-emoji">${t.emoji}</div><div class="t-name">${t.name}</div><div class="t-price">${t.price} coin</div>`;
        div.addEventListener('click', () => { selected = i; render(coins); });
        list.appendChild(div);
      });
    }
    render(0);

    document.addEventListener('keydown', (e) => {
      if (!active) return;
      if (e.target && e.target.tagName === 'INPUT') return;
      const key = e.key.toLowerCase();

      if (key === 'q') {
        menu.classList.toggle('hidden');
        if (!menu.classList.contains('hidden')) {
          render(scene?.local?.coins || 0);
          refreshPreview();
        } else {
          scene.ghostPreview.setVisible(false);
        }
      }
      if (!menu.classList.contains('hidden')) {
        const nums = ['1','2','3','4','5','6'];
        if (nums.includes(e.key)) {
          selected = parseInt(e.key) - 1;
          render(scene?.local?.coins || 0);
          refreshPreview();
        }
        if (e.key === 'Escape') {
          menu.classList.add('hidden');
          scene.ghostPreview.setVisible(false);
        }
      }
    });

    function refreshPreview() {
      if (scene) {
        const p = scene.local;
        const def = TRAP_DEFS[selected];
        scene.ghostPreview.setVisible(true);
        scene.ghostPreview.setPosition(p.sprite.x + (p.sprite.flipX ? -70 : 70), p.sprite.y + 16);
        scene.ghostPreview.setSize(def.key === 'wall' ? 32 : 64, def.key === 'wall' ? 96 : 32);
      }
    }

    // Preview har kadrda yangilanadi
    setInterval(() => {
      if (!active || !scene) return;
      if (!menu.classList.contains('hidden')) {
        refreshPreview();
      }
    }, 100);

    // Enter — joylash
    document.addEventListener('keydown', (e) => {
      if (!active || !scene) return;
      if (e.target && e.target.tagName === 'INPUT') return;
      if (e.key === 'Enter' && !menu.classList.contains('hidden')) {
        const p = scene.local;
        const def = TRAP_DEFS[selected];
        if ((p.coins || 0) < def.price) {
          GameUI.toast(`${def.price} coin kerak! Sizda ${p.coins}`, true);
          return;
        }
        const px = scene.ghostPreview.x, py = scene.ghostPreview.y;
        Socket.emit('place_trap', { type: def.key, x: px, y: py }, (res) => {
          if (res && !res.ok) GameUI.toast(res.error, true);
          else if (res?.ok) {
            p.coins = res.coins;
            GameUI.toast(`${def.name} qo'yildi`);
            render(p.coins);
          }
        });
      }
    });

    return { refreshCoins: (coins) => { if (!menu.classList.contains('hidden')) render(coins); } };
  }

  /* ================== Chat (o'yin ichida) ================== */
  function initGameChat() {
    const overlay = document.getElementById('chat-overlay');
    const input = document.getElementById('game-chat-input');
    const log = document.getElementById('chat-log-game');

    document.addEventListener('keydown', (e) => {
      if (!active) return;
      if (e.key.toLowerCase() === 't' && document.activeElement !== input) {
        e.preventDefault();
        overlay.classList.remove('hidden');
        input.focus();
      }
      if (e.key === 'Escape' && document.activeElement === input) {
        overlay.classList.add('hidden');
        input.blur();
      }
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const text = input.value.trim();
        if (text) Socket.emit('chat_msg', { text });
        input.value = '';
        overlay.classList.add('hidden');
        input.blur();
      }
      e.stopPropagation();
    });

    Socket.on('chat_msg', ({ name, text }) => {
      const d = document.createElement('div');
      d.innerHTML = `<span class="chat-name">${GameUI.escHtml(name)}:</span> ${GameUI.escHtml(text)}`;
      log.appendChild(d);
      while (log.children.length > 8) log.firstChild.remove();
      setTimeout(() => d.remove(), 12000);
    });
  }

  /* ================== Public ================== */
  let trapMenuRef = null;

  function launch(data) {
    // HUD reset
    document.getElementById('hud').classList.remove('hidden');
    document.getElementById('death-overlay').classList.add('hidden');
    document.getElementById('finish-banner').classList.add('hidden');
    document.getElementById('chat-log-game').innerHTML = '';

    if (game) { game.destroy(true); game = null; scene = null; }

    // Avval ma'lumotni saqlaymiz, keyin Phaser'ni ishga tushiramiz
    window.State.gameData = data;

    game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'game-container',
      width: window.innerWidth,
      height: window.innerHeight,
      backgroundColor: '#1a1a2e',
      physics: { default: 'arcade', arcade: { gravity: { y: 1400 }, debug: false } },
      scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH },
      scene: [RaceScene],
    });
    initMobileControls();
    if (!trapMenuRef) {
      trapMenuRef = initTrapMenu();
      initGameChat();
    }
    active = true;

    if (hudInterval) clearInterval(hudInterval);
    hudInterval = setInterval(() => {
      if (active && scene && trapMenuRef) trapMenuRef.refreshCoins(scene.local?.coins || 0);
    }, 1000);
  }

  function stop() {
    active = false;
    mobileInput.left = mobileInput.right = mobileInput.jump = false;
    if (hudInterval) { clearInterval(hudInterval); hudInterval = null; }
    document.getElementById('hud').classList.add('hidden');
    document.getElementById('trap-menu').classList.add('hidden');
    document.getElementById('chat-overlay').classList.add('hidden');
    if (game) { game.destroy(true); game = null; }
  }

  return { launch, stop };
})();
