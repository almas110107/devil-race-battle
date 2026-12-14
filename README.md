# 😈 Devil Race Battle

> **Online multiplayer trap platformer** — Do'stlaringga tuzоqlar qo'y, birinchi finishga yet, g'olib bo'l!

---

## 🎮 O'yin haqida

**Devil Race Battle** — bu 1-10 kishilik real-time online o'yin. Har bir o'yinchi bir vaqtda finishga yuguradi, yo'l davomida coin yig'adi va o'sha coinlarni ishlatib **boshqa o'yinchilarga tuzоqlar qo'yadi**. Kim birinchi yetsa — 1-o'rin! Lekin tuzоqlardan omon qolish ham shuncha muhim. 😂

---

## 📁 Loyiha strukturasi

```
devil-race-battle/
├── server/
│   ├── index.js          ← Express + Socket.io server
│   ├── GameRoom.js       ← O'yin xonasi logikasi
│   ├── Player.js         ← O'yinchi holati
│   └── constants.js      ← Umumiy sozlamalar
├── client/
│   ├── index.html        ← Asosiy sahifa (lobby + o'yin)
│   ├── game.js           ← Phaser 3 o'yin logikasi
│   ├── socket.js         ← Server bilan aloqa
│   ├── ui.js             ← Lobby, leaderboard, chat UI
│   └── style.css         ← Dizayn
├── package.json
├── .env.example
└── README.md
```

---

## ⚙️ Texnologiyalar

| Qism | Texnologiya | Sabab |
|------|-------------|-------|
| **Backend** | Node.js + Express | Tez, yengil server |
| **Real-time** | Socket.io | Multiplayer uchun eng qulay |
| **Frontend** | Phaser 3 | 2D o'yin uchun kuchli framework |
| **Styling** | CSS3 | Oddiy, tez |
| **Deploy** | Railway / Render | Bepul, tez deploy |

---

## 🕹️ Boshqaruv

| Tugma | Harakat |
|-------|---------|
| `A` / `←` | Chapga |
| `D` / `→` | O'ngga |
| `W` / `↑` / `Space` | Sakrash |
| `Q` | Tuzоq menyusini och/yop |
| `1-6` | Tuzоq tanlash (menyu ochiq bo'lganda) |
| `Enter` | Tuzоq qo'yish |
| `T` | Chat |
| `R` | Qotib qolsa oxirgi checkpointga qaytish |
| `Esc` | Menyudan chiq |

---

## 😈 Tuzоqlar

| # | Tuzоq | Narx | Effekt | Davomiyligi |
|---|-------|------|--------|-------------|
| 1 | **Tuynuk** | 45 coin | Zamin vaqtincha yo'qoladi | 22 soniya |
| 2 | **Devor** | 25 coin | Yo'lni to'sadi | 18 soniya |
| 3 | **Olov** | 35 coin | Tegsa respawn | 16 soniya |
| 4 | **Muz** | 30 coin | Sirpanadi, nazorat qiyinlashadi | 20 soniya |
| 5 | **Shamol** | 40 coin | Orqaga 5 tile uchiradi | 1 marta |
| 6 | **Kapkon** | 45 coin | 3 soniya qamalib qoladi | 1 marta |

Tuzoqlar qo'yilgandan keyin 0.9 soniya ogohlantirish beradi. Hitboxlar ko'rinadigan shakldan kichikroq, shuning uchun sakrab yoki aylanib o'tish mumkin. Respawndan keyin o'yinchi 1.6 soniya himoyalanadi.

---

## ⚡ Power-ups (yerda yotadi, tegsang olasan)

| Power-up | Effekt | Davomiyligi |
|----------|--------|-------------|
| 🛡️ **Shield** | Keyingi tuzоqdan himoya | 1 marta |
| ⚡ **Speed** | 2x tezlik | 4 soniya |
| 👻 **Ghost** | Tuzоqlardan o'tib ketasan | 3 soniya |
| 🧲 **Magnet** | Yaqindagi coinlarni tortadi | 5 soniya |

---

## 🎲 Chaos Events (random, har 30-60 soniyada)

| Event | Ta'sir |
|-------|--------|
| 🔄 **Flip** | 10 soniya davomida barchaning harakati teskari |
| 🌍 **Low Gravity** | Sakrash balandroq, harakat sekin |
| 💸 **Coin Rain** | 5 soniya davomida ko'p coin tushadi |
| 🌑 **Darkness** | 8 soniya qorong'ilik, faqat o'z atrofingni ko'rasan |
| ⚡ **Speed Rush** | Hamma 3x tezlikda yuguradi 6 soniya |

---

## 🏆 O'yin tugashi va podyum

- Birinchi o'yinchi finishga yetgach qolganlarga 35 soniya overtime beriladi
- Raund maksimal 5 daqiqa davom etadi
- Xarita 3 ta checkpointga ega; o'lganda oxirgi checkpointdan qaytiladi
- Birinchi 3 o'rin mos ravishda 1000, 600 va 300 asosiy ball oladi
- Podyum ekrani + konfetti animatsiyasi
- **Rematch** tugmasi — hamma tayyor bo'lsa qayta boshlanadi

---

## 📡 Socket.io Eventlar

### Client → Server

| Event | Ma'lumot | Izoh |
|-------|----------|------|
| `join_room` | `{name, roomCode}` | Xonaga kirish |
| `create_room` | `{name}` | Yangi xona yaratish |
| `player_move` | `{x, y, vx, vy, dir}` | Pozitsiya yangilash |
| `place_trap` | `{type, x, y}` | Tuzоq qo'yish |
| `start_game` | — | Host o'yinni boshlaydi |
| `chat_msg` | `{text}` | Chat xabari |
| `rematch` | — | Qayta o'ynash |
| `player_died` | `{x, y}` | O'yinchi o'ldi (respawn) |
| `player_finish` | — | Finishga yetdi |

### Server → Client

| Event | Ma'lumot | Izoh |
|-------|----------|------|
| `room_joined` | `{roomCode, players}` | Xonaga muvaffaqiyatli kirildi |
| `player_joined` | `{player}` | Yangi o'yinchi keldi |
| `player_left` | `{id}` | O'yinchi chiqdi |
| `game_start` | `{map, players}` | O'yin boshlanmoqda |
| `game_state` | `{players, traps, coins}` | Holat yangilanishi (60fps) |
| `trap_placed` | `{trap}` | Tuzоq qo'yildi |
| `chaos_event` | `{type, duration}` | Chaos boshlandi |
| `player_finished` | `{id, rank}` | Kimdir finishga yetdi |
| `game_over` | `{rankings}` | O'yin tugadi |
| `chat_msg` | `{name, text}` | Chat xabari keldi |

---

## 🗺️ Map formati

Map JSON formatida, tilemap asosida:

```json
{
  "width": 240,
  "height": 20,
  "tileSize": 32,
  "tiles": [[0,1,1,0,...], ...],
  "spawnPoints": [{"x": 1, "y": 17}, ...],
  "finishLine": {"x": 98, "y": 15},
  "coinSpots": [{"x": 10, "y": 16}, ...]
}
```

**Tile turlari:**
- `0` — Bo'sh (havo)
- `1` — Zamin (solid)
- `2` — Platform (ustiga sakrash mumkin)
- `3` — Spike (o'ldiradi)
- `4` — Lava (o'ldiradi)
- `5` — Sakrash paneli (baland sakratadi)
- `6` — Aylanuvchi disk (o'ldiradi)

---

## 🛠️ O'rnatish va ishga tushirish

### Talablar
- **Node.js** v18 yoki yuqori → [nodejs.org](https://nodejs.org)
- **npm** v8+
- Internet aloqa

### 1. Repositoriyani clone qiling

```bash
git clone https://github.com/siz/devil-race-battle.git
cd devil-race-battle
```

Yoki ZIP yuklab oling va papkani oching.

### 2. Dependencylarni o'rnating

```bash
npm install
```

### 3. Environment variables

`.env.example` faylini nusxalab `.env` yarating:

```bash
cp .env.example .env
```

`.env` ichiga:

```env
PORT=3000
NODE_ENV=development
MAX_ROOMS=50
MAX_PLAYERS_PER_ROOM=10
GAME_TICK_RATE=60
```

### 4. Serverni ishga tushiring

```bash
# Development (nodemon bilan)
npm run dev

# Production
npm start
```

### 5. Brauzerda oching

```
http://localhost:3000
```

---

## 🌐 Online Deploy (do'stlaringiz bilan o'ynash uchun)

### Railway.app (Tavsiya — Bepul)

1. [railway.app](https://railway.app) ga kiring
2. **New Project** → **Deploy from GitHub repo**
3. Repository ni tanlang
4. Environment variables qo'shing (yuqoridagi `.env` kabi)
5. Deploy tugaydi, URL olasiz: `https://devil-race-battle.railway.app`
6. Shu URLni do'stlarga yuboring! ✅

### Render.com (Muqobil — Bepul)

1. [render.com](https://render.com) ga kiring
2. **New Web Service** → GitHub repo ulang
3. **Build Command:** `npm install`
4. **Start Command:** `npm start`
5. Environment variables qo'shing
6. Deploy! ✅

### Lokal tarmoqda (bir xil WiFi)

```bash
npm start
```

Keyin boshqalar: `http://[sizning-IP]:3000`

IP topish:
```bash
# Windows
ipconfig

# Mac/Linux
ifconfig
```

---

## 🎨 O'yin ekranlari (flow)

```
[Bosh sahifa]
  ├── Xona yaratish → [Lobby (host)]
  └── Xonaga kirish (kod bilan) → [Lobby (mehmon)]
        ↓
[Lobby]
  ├── O'yinchilar ro'yxati
  ├── Chat
  └── Host: "O'yinni boshlash" tugmasi
        ↓
[Countdown: 3...2...1...]
        ↓
[O'yin]
  ├── Platformer harakat
  ├── Coin yig'ish
  ├── Tuzоq qo'yish (Q menyusi)
  ├── Power-up olish
  ├── Chaos events
  └── Chat (T tugmasi)
        ↓
[Podyum]
  ├── 1-2-3 o'rin animatsiya
  ├── Statistika (necha marta o'lindi, necha tuzоq qo'yildi)
  └── Rematch / Bosh sahifaga qaytish
```

---

## 🔧 Konfiguratsiya (`server/constants.js`)

```js
module.exports = {
  TICK_RATE: 60,           // Server yangilanish tezligi (fps)
  MAX_PLAYERS: 10,         // Maksimal o'yinchilar
  COIN_VALUE: 10,          // Har bir coin necha ball
  RESPAWN_TIME: 2000,      // O'lgandan keyin qaytish (ms)
  CHAOS_MIN_INTERVAL: 30000, // Chaos eventlar orasidagi minimum vaqt (ms)
  CHAOS_MAX_INTERVAL: 60000, // Maksimum vaqt (ms)
  FINISH_TOP: 3,           // Necha kishi finishga yetgandan keyin o'yin tugaydi
  MAP_WIDTH: 240,          // Tile soni (eni)
  MAP_HEIGHT: 20,          // Tile soni (balandligi)
  TILE_SIZE: 32,           // Piksel
};
```

---

## 🐛 Muammolar va yechimlar

| Muammo | Sabab | Yechim |
|--------|-------|--------|
| `npm install` xato | Node.js eski | Node.js v18+ o'rnating |
| Port 3000 band | Boshqa dastur ishlatmoqda | `.env` da portni o'zgartiring |
| Do'stlar ulana olmaydi | Firewall yoki lokal tarmoq | Railway/Render ga deploy qiling |
| O'yin sekin | Internet sust | Serverga yaqin region tanlang |
| Socket disconnect | Uzilish | O'yin avtomatik reconnect qiladi |

---

## 🗓️ Rivojlantirish yo'l xaritasi

- [x] README va loyiha strukturasi
- [x] Server: Express + Socket.io asosi
- [x] Server: GameRoom va Player logikasi
- [x] Client: Lobby UI
- [x] Client: Phaser 3 o'yin sahifasi
- [x] Client: Tuzоqlar sistema
- [x] Client: Coin va power-up sistema
- [x] Chaos events
- [x] Checkpoint, overtime va mobil boshqaruv
- [x] Podyum va statistika
- [x] Railway deploy

---

## 👥 Hissa qo'shish

Pull requestlar xush kelibsiz! Katta o'zgartirishlar uchun avval **Issue** oching.

---

## 📄 Litsenziya

MIT — Xohlaganingizcha ishlating, o'zgartiring, tarqating.

---

## 🙏 Minnatdorchilik

- [Phaser 3](https://phaser.io) — O'yin engine
- [Socket.io](https://socket.io) — Real-time multiplayer
- [Level Devil](https://apps.apple.com/app/level-devil) — Ilhom manbai 😈

---

> **Eslatma:** Bu o'yin faol rivojlantirilmoqda. Har qanday bug yoki taklif uchun Issue oching!

**Yaxshi o'yinlar! Do'stlaringizni qiynamoqqa tayyor bo'ling 😈🔥**
