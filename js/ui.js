// The parts of the screen every game shares: status line, dialogs, win record, winning cascade.
const UI = (() => {
  const statusEl = document.getElementById('status');
  let modalEl = null, onModalClose = null, returnFocus = null;
  let refreshHandler = () => {};
  let gameId = null;

  function status(msg) {
    statusEl.textContent = msg || '';
  }

  function button(label, onClick, primary) {
    const b = h('button', 'btn' + (primary ? ' btn-gold' : ''), label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  // actions: [{ label, run, primary }]. Every action closes the dialog first.
  function modal({ title, body, actions, onClose }) {
    closeModal();
    returnFocus = document.activeElement;
    onModalClose = onClose || null;
    modalEl = h('div', 'modal-back');
    const box = h('div', 'modal');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', title);
    box.tabIndex = -1;
    box.appendChild(h('h2', null, title));
    if (typeof body === 'string') box.appendChild(h('p', null, body));
    else if (body) box.appendChild(body);
    const row = h('div', 'modal-actions');
    (actions || [{ label: 'Close', primary: true }]).forEach((a) => {
      row.appendChild(button(a.label, () => { closeModal(); if (a.run) a.run(); }, a.primary));
    });
    box.appendChild(row);
    modalEl.appendChild(box);
    modalEl.addEventListener('click', (e) => { if (e.target === modalEl) closeModal(); });
    modalEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const stops = box.querySelectorAll('button:not(:disabled), input, select, a[href]');
      if (!stops.length) return;
      const first = stops[0], last = stops[stops.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    document.body.appendChild(modalEl);
    box.focus();
    return box;
  }

  function closeModal() {
    if (!modalEl) return false;
    modalEl.remove();
    modalEl = null;
    const cb = onModalClose;
    onModalClose = null;
    if (returnFocus && returnFocus.isConnected) returnFocus.focus();
    if (cb) cb();
    return true;
  }

  // ---------- win record ----------

  function stats(id) {
    return { played: 0, won: 0, streak: 0, best: null, ...Store.get(`cards.${id}.stats`, {}) };
  }

  function record(won, seconds) {
    const s = stats(gameId);
    s.played += 1;
    s.won += won ? 1 : 0;
    s.streak = won ? s.streak + 1 : 0;
    if (won && seconds && (s.best === null || seconds < s.best)) s.best = seconds;
    Store.set(`cards.${gameId}.stats`, s);
  }

  function statsLine(id) {
    const s = stats(id);
    if (!s.played) return 'No finished games yet.';
    const pct = Math.round((100 * s.won) / s.played);
    return `Won ${s.won} of ${s.played} (${pct}%) · winning streak ${s.streak}` +
      (s.best ? ` · best time ${formatTime(s.best)}` : '');
  }

  // ---------- winning cascade: cards bounce off the foundations and leave trails ----------

  let stopCascade = null;

  // piles: [{ rect, cards }]. Tap or press a key to skip. `done` runs once, at the end.
  function celebrate(piles, done) {
    if (stopCascade) stopCascade(true);
    if (reducedMotion()) { done(); return; }
    const canvas = h('canvas', 'cascade');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth, H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    const queue = [];
    const left = piles.map((p) => p.cards.slice());
    while (left.some((c) => c.length)) {
      left.forEach((c, i) => { if (c.length) queue.push({ card: c.pop(), rect: piles[i].rect }); });
    }
    let current = null, raf = 0;
    const faces = new Map(queue.map(({ card }) => {
      const img = new Image();
      img.src = Faces.url(card);
      return [card.id, img];
    }));
    const deadline = performance.now() + 9000;

    function draw(c, x, y, w, hh) {
      ctx.fillStyle = '#fdfdfd';
      ctx.strokeStyle = '#888';
      ctx.fillRect(x, y, w, hh);
      ctx.strokeRect(x, y, w, hh);
      ctx.fillStyle = isRed(c.suit) ? '#c62828' : '#1a1a1a';
      ctx.textBaseline = 'top';
      ctx.font = `bold ${w * 0.3}px sans-serif`;
      ctx.fillText(c.rank + c.suit + TEXT_STYLE, x + w * 0.07, y + w * 0.07);
      const face = faces.get(c.id);
      if (face.complete && face.naturalWidth) ctx.drawImage(face, x, y + hh * 0.28, w, w);
    }

    function step() {
      for (let k = 0; k < 2; k++) {
        if (!current) {
          const next = queue.shift();
          if (!next) return end();
          current = {
            ...next, x: next.rect.left, y: next.rect.top,
            vx: (Math.random() < 0.6 ? -1 : 1) * (3 + Math.random() * 6), vy: -Math.random() * 5,
          };
        }
        const c = current;
        c.vy += 0.6;
        c.x += c.vx;
        c.y += c.vy;
        if (c.y + c.rect.height > H) { c.y = H - c.rect.height; c.vy *= -0.8; }
        draw(c.card, c.x, c.y, c.rect.width, c.rect.height);
        if (c.x > W || c.x + c.rect.width < 0) current = null;
      }
      if (performance.now() > deadline) return end();
      raf = requestAnimationFrame(step);
    }

    function end(silent) {
      cancelAnimationFrame(raf);
      canvas.remove();
      document.removeEventListener('keydown', skip);
      stopCascade = null;
      if (silent !== true) done();
    }
    function skip() { end(); }
    canvas.addEventListener('click', skip);
    document.addEventListener('keydown', skip);
    stopCascade = end;
    step();
  }

  return {
    status, button, modal, closeModal, record, statsLine, celebrate,
    isOpen: () => !!modalEl,
    refresh: () => refreshHandler(),
    onRefresh(fn) { refreshHandler = fn; },
    setGame(id) {
      gameId = id;
      if (stopCascade) stopCascade(true);
      closeModal();
      status('');
    },
  };
})();
