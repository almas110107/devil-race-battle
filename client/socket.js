/**
 * Socket — server bilan aloqa qatlami.
 * Barcha ulanish/ui hooklar shu yerda.
 */
const Socket = (() => {
  let socket = null;
  const listeners = {}; // event -> [fn]

  function on(event, fn) {
    (listeners[event] = listeners[event] || []).push(fn);
    if (socket) socket.on(event, fn);
    return fn; // off() uchun reference qaytaramiz
  }

  function off(event, fn) {
    if (socket) socket.off(event, fn);
    const arr = listeners[event];
    if (arr) {
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    }
  }

  function emit(event, data, cb) {
    if (socket) socket.emit(event, data, cb);
  }

  function connect() {
    if (socket) return socket;
    const url = window.location.protocol === 'file:'
      ? 'http://localhost:3000'
      : window.location.origin;
    socket = io(url, { transports: ['websocket', 'polling'] });

    // Oldin ro'yxatdan o'tgan listenerlarni socket'ga ulash
    for (const [event, fns] of Object.entries(listeners)) {
      fns.forEach(fn => socket.on(event, fn));
    }

    socket.on('connect', () => {
      console.log('[Socket] Ulandi:', socket.id);
    });

    socket.on('connect_error', () => {
      if (window.GameUI) GameUI.toast('Serverga ulanib bo\'lmadi!', true);
    });

    return socket;
  }

  return {
    connect, on, off, emit,
    get id() { return socket ? socket.id : null; },
    get connected() { return socket ? socket.connected : false; },
  };
})();
