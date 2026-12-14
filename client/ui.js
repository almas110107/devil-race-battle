/**
 * UI — Lobby, podyum, chat, ekran o'tishi, toast.
 * o'yin ekrani HUD'i game.js'da boshqariladi.
 */
const GameUI = (() => {

  /* -------------------- Ekranlar -------------------- */
  let _screenNames = ['home', 'lobby', 'game', 'podium'];
  let lobbySnapshotTimer = null;
  let activeMatchStart = 0;

  function showScreen(name) {
    _screenNames.forEach(n => {
      const el = document.getElementById('screen-' + n);
      if (el) el.classList.toggle('active', n === name);
    });
  }

  /* -------------------- Toast -------------------- */
  let _toastHolder;
  function toast(msg, warn = false) {
    if (!_toastHolder) {
      _toastHolder = document.createElement('div');
      _toastHolder.id = 'toast-holder';
      document.body.appendChild(_toastHolder);
    }
    const t = document.createElement('div');
    t.className = 'toast' + (warn ? ' warn' : '');
    t.textContent = msg;
    _toastHolder.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  function stopLobbySnapshotSync() {
    if (lobbySnapshotTimer) clearInterval(lobbySnapshotTimer);
    lobbySnapshotTimer = null;
  }

  function enterGame(data) {
    if (!data?.map || !Array.isArray(data.players)) return;
    const matchStart = Number(data.startsAt) || Date.now();
    const gameAlreadyOpen = document.getElementById('screen-game')?.classList.contains('active');
    if (gameAlreadyOpen && activeMatchStart === matchStart) return;

    activeMatchStart = matchStart;
    stopLobbySnapshotSync();
    State.gameData = data;
    showScreen('game');
    if (typeof GameEngine !== 'undefined') GameEngine.launch(data);
  }

  function startLobbySnapshotSync() {
    stopLobbySnapshotSync();
    const check = () => {
      if (!document.getElementById('screen-lobby')?.classList.contains('active')) return;
      Socket.emit('get_game_snapshot', null, response => {
        if (response?.ok && response.snapshot?.state === 'playing') enterGame(response.snapshot);
      });
    };
    lobbySnapshotTimer = setInterval(check, 900);
    setTimeout(check, 150);
  }

  /* ============================================================
                        BOSH SAHIFA
     ============================================================ */
  function initHome() {
    const inpName = document.getElementById('inp-name');
    const inpCode = document.getElementById('inp-code');
    const btnCreate = document.getElementById('btn-create');
    const btnJoin = document.getElementById('btn-join');
    const homeErr = document.getElementById('home-error');

    function setErr(msg) { homeErr.textContent = msg || ''; }

    btnCreate.addEventListener('click', () => {
      const name = inpName.value.trim();
      if (!name) return setErr('Iltimos, ismingizni kiriting');
      Socket.connect();
      setErr('');
      Socket.emit('create_room', { name }, (res) => {
        if (!res.ok) return setErr(res.error || 'Xato!');
        State.name = name;
        State.roomCode = res.roomCode;
        State.isHost = true;
        State.players = res.players;
        initLobby(res);
        showScreen('lobby');
      });
    });

    btnJoin.addEventListener('click', () => {
      const name = inpName.value.trim();
      const code = inpCode.value.trim().toUpperCase();
      if (!name) return setErr('Iltimos, ismingizni kiriting');
      if (code.length !== 4) return setErr('4 harfli xona kodini kiriting');
      Socket.connect();
      setErr('');
      Socket.emit('join_room', { name, roomCode: code }, (res) => {
        if (!res.ok) return setErr(res.error || 'Xato!');
        State.name = name;
        State.roomCode = res.roomCode;
        State.isHost = false;
        State.players = res.players;
        initLobby(res);
        showScreen('lobby');
      });
    });

    inpCode.addEventListener('input', () => {
      inpCode.value = inpCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });

    // Enter bilan qo'shilish
    inpCode.addEventListener('keydown', e => { if (e.key === 'Enter') btnJoin.click(); });
    inpName.addEventListener('keydown', e => { if (e.key === 'Enter') btnCreate.click(); });
  }

  /* ============================================================
                          LOBBY
     ============================================================ */
  function initLobby(res) {
    const lobbyCode = document.getElementById('lobby-code');
    const lobbyCount = document.getElementById('lobby-count');
    const lobbyList = document.getElementById('lobby-list');
    const btnCopy = document.getElementById('btn-copy-code');
    const btnStart = document.getElementById('btn-start');
    const hostHint = document.getElementById('lobby-host-hint');
    const btnLeave = document.getElementById('btn-leave');

    lobbyCode.textContent = State.roomCode;

    function renderPlayers(players) {
      lobbyList.innerHTML = '';
      lobbyCount.textContent = players.length;
      players.forEach(p => {
        const li = document.createElement('li');
        li.innerHTML = `<span>${escHtml(p.name)}</span>${p.id === res.hostId ? '<span class="host-badge">Host</span>' : ''}`;
        lobbyList.appendChild(li);
      });
    }

    renderPlayers(res.players);

    if (State.isHost) {
      btnStart.classList.remove('hidden');
      hostHint.classList.add('hidden');
    } else {
      btnStart.classList.add('hidden');
      hostHint.classList.remove('hidden');
    }

    btnCopy.addEventListener('click', () => {
      navigator.clipboard?.writeText(State.roomCode).catch(() => {});
      toast('Kod nusxalandi: ' + State.roomCode);
    });

    btnStart.addEventListener('click', () => {
      Socket.emit('start_game', null, (r) => {
        if (r && !r.ok) toast('Xato: ' + (r.error || 'Nomalum'), true);
        else if (!r) toast('Server bilan aloqa uzildi', true);
      });
    });

    btnLeave.addEventListener('click', () => {
      location.reload();
    });

    // Lobby chat
    const chatLog = document.getElementById('lobby-chat-log');
    const chatInput = document.getElementById('lobby-chat-input');
    const btnSend = document.getElementById('btn-lobby-send');

    function sendChat() {
      const text = chatInput.value.trim();
      if (!text) return;
      Socket.emit('chat_msg', { text });
      chatInput.value = '';
    }
    btnSend.addEventListener('click', sendChat);
    chatInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });

    // --- Socket hodisalari ---
    Socket.on('player_joined', ({ players }) => {
      State.players = players;
      renderPlayers(players);
      appendLobbyMsg(chatLog, 'Yangi o\'yinchi qo\'shildi!', true);
    });

    Socket.on('player_left', ({ id }) => {
      State.players = State.players.filter(p => p.id !== id);
      renderPlayers(State.players);
      appendLobbyMsg(chatLog, 'Bir o\'yinchi chiqib ketdi.', true);
    });

    Socket.on('chat_msg', ({ name, text }) => {
      appendLobbyMsg(chatLog, null, false, name, text);
    });

    startLobbySnapshotSync();
  }

  function appendLobbyMsg(log, sys, isSys, name, text) {
    const d = document.createElement('div');
    if (isSys) { d.className = 'chat-sys'; d.textContent = sys; }
    else {
      d.innerHTML = `<span class="chat-name">${escHtml(name)}:</span> ${escHtml(text)}`;
    }
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
  }

  /* ============================================================
                        PODYUM
     ============================================================ */
  function showPodium(rankings) {
    showScreen('podium');
    const stand = document.getElementById('podium-stand');
    const stats = document.getElementById('podium-stats');

    // 1-2-3 podyum
    const medals = ['1-orin', '2-orin', '3-orin'];
    const colClass = ['first', 'second', 'third'];
    const display = [rankings[1], rankings[0], rankings[2]].map((p, vi) => {
      const realIdx = vi === 1 ? 0 : vi === 0 ? 1 : 2;
      return { p, realIdx };
    });

    stand.innerHTML = '';
    display.forEach(({ p, realIdx }) => {
      if (!p) return;
      const col = document.createElement('div');
      col.className = 'podium-col ' + (colClass[realIdx] || '');
      col.innerHTML = `
        <div class="p-medal">${medals[realIdx] || ''}</div>
        <div class="p-name">${escHtml(p.name)}</div>
        <div class="podium-step" style="height:${[130,100,70][realIdx] || 60}px">${realIdx + 1}</div>
      `;
      stand.appendChild(col);
    });

    // Jadval
    stats.innerHTML = `<table>
      <thead><tr><th>#</th><th>Ism</th><th>Ball</th><th>Coin</th><th>O'lim</th><th>Tuzoq</th></tr></thead>
      <tbody>${rankings.map((p, i) => `
        <tr>
          <td>${i < 3 ? medals[i] : (i + 1)}</td>
          <td>${escHtml(p.name)}</td>
          <td style="color:#ffa502;font-weight:700">${p.score}</td>
          <td>${p.coinCount}</td>
          <td>${p.deaths}</td>
          <td>${p.trapsPlaced}</td>
        </tr>`).join('')}
      </tbody></table>`;

    // Rematch
    const btnRematch = document.getElementById('btn-rematch');
    const btnHome = document.getElementById('btn-home');
    const rematchStatus = document.getElementById('rematch-status');

    btnRematch.disabled = false;
    btnRematch.textContent = 'Rematch';
    btnRematch.onclick = () => {
      Socket.emit('rematch');
      btnRematch.disabled = true;
      btnRematch.textContent = 'Tayyor!';
    };
    btnHome.onclick = () => location.reload();
  }

  /* ============================================================
                          UTILITY
     ============================================================ */
  function escHtml(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  // Global holat
  window.State = {
    name: '',
    roomCode: '',
    isHost: false,
    players: [],
    gameData: null,
  };

  Socket.on('player_ready', ({ name }) => {
    toast(escHtml(name) + ' rematchga tayyor!');
  });

  // Socket global hodisalar
  Socket.on('game_over', ({ rankings }) => {
    stopLobbySnapshotSync();
    if (typeof GameEngine !== 'undefined') GameEngine.stop();
    showPodium(rankings);
  });

  // Normal event ham, lobby snapshot fallback ham ayni kirish funksiyasidan foydalanadi.
  Socket.on('game_start', enterGame);

  // DOM tayyor bo'lganda boshlash
  document.addEventListener('DOMContentLoaded', () => {
    initHome();
    showScreen('home');
  });

  return { showScreen, toast, showPodium, escHtml };
})();
