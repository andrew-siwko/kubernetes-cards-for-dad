// One engine for Klondike, Spider and FreeCell. It owns picking up, dragging, double-tap, undo,
// hints, saving and layout, so all three feel the same; each game file only supplies its rules.
//
// Piles are named by kind + number: stock, waste, f0.. (foundations), c0.. (free cells), t0.. (columns).
//
// Rules a game provides:
//   id, cols                      storage name; number of columns on the board
//   topRow                        pile name (or null for a gap) for each column of the top row, if any
//   bottomRow                     { left, right } pile names along the bottom, if any
//   king                          true to seat the FreeCell king in the middle of the top row
//   stockPacks(state)             how many packs the stock shows, one per deal left
//   deal(options, arg)            -> state { piles, ... }
//   canPick(state, pile, idx)     may the cards from idx down be picked up?
//   canDrop(state, run, to)       true, false, or a string saying why not
//   settle(state, options, move)  tidy up after any move: flip cards, collect runs, auto-play
//   drawStock(state, options)     true if it did something, or a string saying why not
//   rate(state, move, run)        how good a move is as a hint (0 = pointless)
//   stockHint(state)              hint text when the stock is the best move, else null
//   won(state), info(state), autoTargets, suitFoundations, defaults, schema, slotLabel, badge
function createSolitaire(game) {
  const GAME_KEY = `cards.${game.id}.game`;
  const OPT_KEY = `cards.${game.id}.options`;
  const DOUBLE_TAP_MS = 400;
  const DRAG_PX = 7;
  const MAX_UNDO = 500;

  let root, ui, state, options;
  let past = [], initial = null, elapsed = 0, done = false;
  let sel = null; // { pile, idx } picked up by tapping
  let hinted = null; // { pile, idx, to }
  let drag = null, dragEndedAt = 0, lastTap = { id: null, at: 0 }, lastPointer = 'mouse';
  let clockTimer = null, finishTimer = null;
  let board = null, observer = null, kingEl = null, kingLook = 0;

  const kind = (pile) => pile.replace(/\d+$/, '');
  const tableauPiles = () => Object.keys(state.piles).filter((p) => kind(p) === 't');

  // ---------- saving: a position is packed into a short string, for undo and for storage ----------

  function pack(s) {
    const piles = {};
    for (const p in s.piles) {
      piles[p] = s.piles[p].map((c) => `${SUITS.indexOf(c.suit)}${c.value.toString(16)}${c.faceUp ? 1 : 0}${c.n}`).join(' ');
    }
    return JSON.stringify({ ...s, piles });
  }

  function unpack(text) {
    const s = JSON.parse(text);
    for (const p in s.piles) {
      s.piles[p] = s.piles[p].split(' ').filter(Boolean)
        .map((t) => makeCard(Number(t[0]), parseInt(t[1], 16), Number(t.slice(3)), t[2] === '1'));
    }
    return s;
  }

  function save() {
    if (!state) return;
    if (done) Store.remove(GAME_KEY);
    else Store.set(GAME_KEY, { state: pack(state), past: past.slice(-100), initial, elapsed });
  }

  function load() {
    const g = Store.get(GAME_KEY, null);
    if (!g) return false;
    try {
      state = unpack(g.state);
      past = g.past || [];
      initial = g.initial;
      elapsed = g.elapsed || 0;
      done = false;
      return true;
    } catch (e) {
      state = null;
      return false;
    }
  }

  // ---------- moves ----------

  // Any foundation accepts a card; it goes to the one for its suit.
  function resolve(run, to) {
    return game.suitFoundations && kind(to) === 'f' ? 'f' + SUITS.indexOf(run[0].suit) : to;
  }

  function verdict(from, idx, to) {
    if (from === to || !game.canPick(state, from, idx)) return false;
    return game.canDrop(state, state.piles[from].slice(idx), to);
  }

  function shift(from, idx, to) {
    const run = state.piles[from].splice(idx);
    state.piles[to].push(...run);
    return { from, to, run };
  }

  // Runs one change as one undo step.
  function commit(change, fromRects) {
    const before = pack(state);
    const move = change();
    if (!move) return false;
    past.push(before);
    if (past.length > MAX_UNDO) past.shift();
    state.moves += 1;
    game.settle(state, options, move === true ? null : move);
    kingLook = !move.to ? kingLook : kind(move.to) === 'f' ? 1 : kind(move.to) === 'c' ? -1 : 0;
    sel = hinted = null;
    lastTap = { id: null, at: 0 };
    render(fromRects);
    afterMove();
    return true;
  }

  function tryMove(from, idx, to, fromRects) {
    const dest = resolve(state.piles[from].slice(idx), to);
    const v = verdict(from, idx, dest);
    if (v !== true) {
      if (typeof v === 'string') ui.status(v);
      return false;
    }
    return commit(() => shift(from, idx, dest), fromRects);
  }

  function afterMove() {
    if (game.won(state)) { win(); return; }
    save();
    startClock();
    if (!allMoves().length && !state.piles.stock?.length && !state.piles.waste?.length) {
      ui.status('No moves left. Undo a few, or start a new game.');
    }
  }

  function allMoves() {
    const out = [];
    const names = Object.keys(state.piles);
    for (const from of names) {
      if (kind(from) === 'stock') continue;
      const pile = state.piles[from];
      for (let idx = 0; idx < pile.length; idx++) {
        if (!game.canPick(state, from, idx)) continue;
        const run = pile.slice(idx);
        for (const to of names) {
          if (to === from || kind(to) === 'stock' || kind(to) === 'waste' || resolve(run, to) !== to) continue;
          if (game.canDrop(state, run, to) === true) out.push({ from, idx, to });
        }
      }
    }
    return out;
  }

  function drawStock() {
    let refused = null;
    const ok = commit(() => {
      const r = game.drawStock(state, options);
      if (typeof r === 'string') { refused = r; return null; }
      return r;
    });
    if (!ok) {
      sel = hinted = null;
      render();
      if (refused) ui.status(refused);
    }
  }

  // Double-tap: send a card home, or to whatever else the game suggests.
  function autoMove(pile, idx) {
    if (idx !== state.piles[pile].length - 1) return false;
    const targets = (game.autoTargets || []).flatMap((k) => Object.keys(state.piles).filter((p) => kind(p) === k));
    const to = targets.find((t) => kind(t) !== kind(pile) && resolve(state.piles[pile].slice(idx), t) === t && verdict(pile, idx, t) === true);
    return !!to && tryMove(pile, idx, to);
  }

  function nextHome() {
    return allMoves().find((m) => kind(m.to) === 'f' && kind(m.from) !== 'f');
  }

  // Right-click, as in Windows: send home everything that can go.
  function sendAllHome() {
    if (!game.suitFoundations || done || finishTimer || !nextHome()) return;
    ui.status('');
    commit(() => {
      let m, last = null;
      while ((m = nextHome())) {
        last = shift(m.from, m.idx, m.to);
        game.settle(state, options, last);
      }
      return true;
    });
  }

  // Every card is face up and in order, so the rest is automatic.
  function canFinish() {
    if (!game.suitFoundations || done || state.piles.stock?.length || state.piles.waste?.length) return false;
    return tableauPiles().every((t) => state.piles[t].every((c, i, p) => c.faceUp && (i === 0 || p[i - 1].value > c.value)));
  }

  function finish() {
    if (finishTimer || !canFinish()) return;
    past.push(pack(state));
    sel = hinted = null;
    finishTimer = setInterval(() => {
      const m = nextHome();
      if (!m) { stopFinish(); return; }
      game.settle(state, options, shift(m.from, m.idx, m.to));
      state.moves += 1;
      render();
      if (game.won(state)) { stopFinish(); win(); }
    }, 110);
  }

  function stopFinish() {
    clearInterval(finishTimer);
    finishTimer = null;
  }

  function win() {
    done = true;
    stopClock();
    save();
    ui.record(true, elapsed);
    ui.refresh();
    const score = game.info ? game.info(state).find(([label]) => label === 'Score') : null;
    const summary = `You won in ${state.moves} moves and ${formatTime(elapsed)}${score ? `, scoring ${score[1]}` : ''}.`;
    ui.status(`${summary} 🎉`);
    const piles = Object.keys(state.piles).filter((p) => kind(p) === 'f' && state.piles[p].length)
      .map((p) => ({ cards: state.piles[p], rect: pileEl(p).getBoundingClientRect() }));
    ui.celebrate(piles, () => {
      ui.modal({
        title: 'You win! 🎉',
        body: `${summary} ${ui.statsLine(game.id)}`,
        actions: [{ label: 'Close' }, { label: 'New Game', run: () => newGame(), primary: true }],
      });
    });
  }

  function hint() {
    if (done || finishTimer) return;
    sel = null;
    const best = allMoves()
      .map((m) => ({ ...m, score: game.rate(state, m, state.piles[m.from].slice(m.idx)) }))
      .sort((a, b) => b.score - a.score)[0];
    if (best && best.score > 0) {
      hinted = best;
      const card = state.piles[best.from][best.idx];
      const target = state.piles[best.to];
      const where = kind(best.to) === 'f' ? 'home'
        : kind(best.to) === 'c' ? 'to a free cell'
          : target.length ? `onto the ${target[target.length - 1].rank}${target[target.length - 1].suit}` : 'to the empty column';
      ui.status(`Hint: move the ${card.rank}${card.suit} ${where}.`);
    } else {
      const s = game.stockHint && game.stockHint(state, options);
      hinted = s ? { pile: 'stock', to: 'stock' } : null;
      ui.status(s || 'No helpful moves that I can see. Try Undo, or a new game.');
    }
    render();
  }

  function undo() {
    if (!past.length || done || finishTimer) return;
    state = unpack(past.pop());
    sel = hinted = null;
    ui.status('');
    render();
    save();
  }

  // ---------- input ----------

  function locate(target) {
    const pileNode = target.closest('[data-pile]');
    if (!pileNode) return null;
    const cardNode = target.closest('.card');
    return { pile: pileNode.dataset.pile, idx: cardNode ? Number(cardNode.dataset.idx) : -1 };
  }

  function onClick(e) {
    if (done || finishTimer || performance.now() - dragEndedAt < 60) return;
    const hit = locate(e.target);
    ui.status('');
    if (!hit) {
      if (sel || hinted) { sel = hinted = null; render(); }
      return;
    }
    const { pile, idx } = hit;
    if (kind(pile) === 'stock') { drawStock(); return; }
    const card = idx >= 0 ? state.piles[pile][idx] : null;

    // Tracked by card, because iPads don't reliably report double-clicks and cards are redrawn between taps.
    const now = performance.now();
    if (card && lastTap.id === card.id && now - lastTap.at < DOUBLE_TAP_MS) {
      lastTap = { id: null, at: 0 };
      if (autoMove(pile, idx)) return;
    } else {
      lastTap = { id: card && card.id, at: now };
    }

    hinted = null;
    const held = sel;
    sel = null;
    if (held && held.pile === pile && held.idx === idx) { render(); return; }
    if (held && tryMove(held.pile, held.idx, pile)) return;
    if (card && game.canPick(state, pile, idx)) sel = { pile, idx };
    render();
  }

  function onPointerDown(e) {
    lastPointer = e.pointerType;
    if (drag || done || finishTimer || e.button !== 0 || !e.isPrimary) return;
    const hit = locate(e.target);
    if (!hit || hit.idx < 0 || kind(hit.pile) === 'stock' || !game.canPick(state, hit.pile, hit.idx)) return;
    drag = { ...hit, x: e.clientX, y: e.clientY, id: e.pointerId, ghost: null, to: null };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', cancelDrag);
  }

  function liftCards() {
    if (sel || hinted) { sel = hinted = null; render(); }
    const run = [...pileEl(drag.pile).querySelectorAll('.card')].filter((c) => Number(c.dataset.idx) >= drag.idx);
    drag.ghost = h('div', 'drag-ghost');
    drag.ghost.className += ` ${[...board.classList].filter((c) => c === 'small' || c === 'tiny').join(' ')}`;
    const look = getComputedStyle(pileEl(drag.pile));
    for (const v of ['--card-w', '--card-h', '--corner']) drag.ghost.style.setProperty(v, look.getPropertyValue(v));
    drag.rects = run.map((c) => c.getBoundingClientRect());
    run.forEach((c, i) => {
      const copy = c.cloneNode(true);
      copy.style.left = drag.rects[i].left + 'px';
      copy.style.top = drag.rects[i].top + 'px';
      drag.ghost.appendChild(copy);
      c.classList.add('dragging');
    });
    drag.ids = run.map((c) => c.dataset.cardId);
    document.body.appendChild(drag.ghost);
    const cards = state.piles[drag.pile].slice(drag.idx);
    drag.targets = [...board.querySelectorAll('[data-pile]')].filter((p) => {
      const to = p.dataset.pile;
      return to !== drag.pile && kind(to) !== 'stock' && kind(to) !== 'waste' &&
        verdict(drag.pile, drag.idx, resolve(cards, to)) === true;
    });
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.ghost) {
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      liftCards();
    }
    drag.dx = dx;
    drag.dy = dy;
    drag.ghost.style.transform = `translate(${dx}px, ${dy}px)`;
    // Drop on the legal pile the dragged card overlaps most, like Windows.
    const r = drag.rects[0];
    let best = null, bestArea = 0;
    for (const p of drag.targets) {
      const q = p.getBoundingClientRect();
      const w = Math.min(r.right + dx, q.right) - Math.max(r.left + dx, q.left);
      const hh = Math.min(r.bottom + dy, q.bottom) - Math.max(r.top + dy, q.top);
      if (w > 0 && hh > 0 && w * hh > bestArea) { bestArea = w * hh; best = p; }
    }
    if (best !== drag.to) {
      if (best) turnKing(kind(best.dataset.pile) === 'f' ? 1 : kind(best.dataset.pile) === 'c' ? -1 : 0);
      if (drag.to) drag.to.classList.remove('drop-ok');
      if (best) best.classList.add('drop-ok');
      drag.to = best;
    }
  }

  function endDrag() {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', cancelDrag);
    const d = drag;
    drag = null;
    if (!d || !d.ghost) return null;
    dragEndedAt = performance.now();
    d.ghost.remove();
    d.from = new Map(d.ids.map((id, i) => [id, { left: d.rects[i].left + (d.dx || 0), top: d.rects[i].top + (d.dy || 0) }]));
    return d;
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = endDrag();
    if (!d) return; // it was a tap: the click event handles it
    ui.status('');
    if (d.to && tryMove(d.pile, d.idx, d.to.dataset.pile, d.from)) return;
    render(d.from);
  }

  function cancelDrag() {
    const d = endDrag();
    if (d) render(d.from);
  }

  // ---------- drawing ----------

  function pileEl(name) {
    return board.querySelector(`[data-pile="${name}"]`);
  }

  function buildPile(name) {
    const cards = state.piles[name];
    const k = kind(name);
    const el = h('div', `pile pile-${k}`);
    el.dataset.pile = name;
    // Only columns and the waste show more than their top card.
    const first = k === 't' ? 0 : k === 'waste' ? Math.max(0, cards.length - Math.max(1, state.fan || 1)) : Math.max(0, cards.length - 1);
    if (k === 'stock' && game.stockPacks) {
      const packs = game.stockPacks(state);
      el.style.setProperty('--packs', packs);
      for (let i = 0; i < packs; i++) {
        const c = cardEl({ faceUp: false });
        c.style.left = `calc(var(--card-w) * ${0.28 * i})`;
        el.appendChild(c);
      }
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', `Deck, ${packs} deals left`);
    }
    if (!cards.length) {
      const slot = h('div', 'empty-slot', game.slotLabel ? game.slotLabel(name, state) : '');
      if (/[♥♦]/.test(slot.textContent)) slot.classList.add('red');
      el.appendChild(slot);
    }
    for (let i = first; i < cards.length && !(k === 'stock' && game.stockPacks); i++) {
      const c = cardEl(cards[i], !!sel && sel.pile === name && i >= sel.idx);
      c.dataset.idx = i;
      if (k !== 'stock' && game.canPick(state, name, i)) c.classList.add('pick');
      if (hinted && hinted.from === name && i >= hinted.idx) c.classList.add('hint');
      if (k === 'waste') c.style.left = `calc(var(--card-w) * ${0.5 * (i - first)})`;
      el.appendChild(c);
    }
    if (hinted && hinted.to === name) el.classList.add('hint-to');
    const badge = game.badge && game.badge(name, state);
    if (badge) el.appendChild(h('div', 'pile-badge', badge));
    return el;
  }

  function render(fromRects) {
    const old = new Map();
    if (board && !reducedMotion()) {
      board.querySelectorAll('.card[data-card-id]').forEach((c) => old.set(c.dataset.cardId, c.getBoundingClientRect()));
    }
    if (fromRects) fromRects.forEach((r, id) => old.set(id, r));

    const next = h('div', `board board-${game.id}`);
    next.style.setProperty('--cols', game.cols);
    const top = game.topRow || [];
    if (game.king) {
      const row = h('div', 'top-row');
      top.forEach((name) => row.appendChild(buildPile(name)));
      kingEl = h('div', 'king');
      turnKing(kingLook);
      row.insertBefore(kingEl, row.children[top.length / 2]);
      next.appendChild(row);
    } else {
      top.forEach((name, i) => {
        if (!name) return;
        const el = buildPile(name);
        el.style.gridColumn = i + 1;
        el.style.gridRow = 1;
        next.appendChild(el);
      });
    }
    tableauPiles().forEach((name, i) => {
      const el = buildPile(name);
      el.style.gridColumn = i + 1;
      el.style.gridRow = 2;
      next.appendChild(el);
    });
    if (game.bottomRow) {
      const row = h('div', 'bottom-row');
      for (const side of ['left', 'right']) {
        const group = h('div', 'pile-group');
        game.bottomRow[side].filter((name) => side === 'right' || state.piles[name].length)
          .forEach((name) => group.appendChild(buildPile(name)));
        row.appendChild(group);
      }
      next.appendChild(row);
    }
    next.addEventListener('click', onClick);
    next.addEventListener('pointerdown', onPointerDown);
    next.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (lastPointer === 'mouse') sendAllHome();
    });
    const scrolled = root.scrollTop;
    root.replaceChildren(next);
    board = next;
    layout();
    root.scrollTop = scrolled;
    if (!reducedMotion()) slide(old);
    ui.refresh();
  }

  // Cards glide from where they were to where they are now.
  function slide(old) {
    board.querySelectorAll('.card[data-card-id]').forEach((c) => {
      const from = old.get(c.dataset.cardId);
      if (!from || !c.animate) return;
      const to = c.getBoundingClientRect();
      const dx = from.left - to.left, dy = from.top - to.top;
      if (Math.abs(dx) < 2 && Math.abs(dy) < 12) return;
      c.style.zIndex = 100 + Number(c.dataset.idx);
      const a = c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 170, easing: 'ease-out' });
      a.onfinish = () => { c.style.zIndex = ''; };
    });
  }

  // Sizes cards so the whole board fits without scrolling. A long column first overlaps more, with
  // smaller ranks; only if that isn't enough do all the cards shrink. Below MIN_W cards would be too
  // small to tap, and only then can the board scroll.
  const MIN_W = 30;
  const MIN_DOWN = 4;

  function layout() {
    if (!board) return;
    const css = getComputedStyle(root);
    const W = root.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    const H = root.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom) - 2;
    if (W <= 0) return;
    const minGap = clamp(3, W * 0.012, 16);
    const rowGap = clamp(6, H * 0.025, 24);
    const heightOf = (w) => Math.round(w * (w < 46 ? 1.5 : 1.4));
    const smallest = (w) => clamp(12, w * 0.22, 20);
    const columns = tableauPiles().map((name) => {
      const covered = state.piles[name].slice(0, -1);
      const up = covered.filter((c) => c.faceUp).length;
      return { name, up, down: covered.length - up };
    });
    const longest = (w) => Math.max(...columns.map((c) => c.up * smallest(w) * 1.08 + c.down * MIN_DOWN));

    const byWidth = Math.floor(Math.min(124, (W - minGap * (game.cols - 1)) / game.cols));
    const sizes = (w) => {
      const top = !game.topRow ? 0 : game.king ? topRowSizes(w).height : heightOf(w);
      const bottomW = game.bottomRow ? Math.floor(clamp(38, H > W ? w : w * 0.66, 76)) : 0;
      const other = (top ? top + rowGap : 0) + (bottomW ? heightOf(bottomW) + rowGap : 0);
      return { ch: heightOf(w), bottomW, room: H - other - heightOf(w) };
    };
    const topRowSizes = (w) => {
      const width = w * game.cols + gapFor(w) * (game.cols - 1);
      const king = Math.round(clamp(28, w * 0.62, 70));
      const pileW = Math.floor((width - king - minGap * game.cols) / game.cols);
      return { king, pileW, height: heightOf(pileW) };
    };
    // Shrinking cards leaves the columns where they are; the gaps take up the slack.
    const start = Math.max(Math.min(byWidth, MIN_W), Math.min(byWidth, Math.floor(H / (game.bottomRow ? 4.6 : 5.3))));
    const gapFor = (w) => minGap + start - w;
    let w = start;
    while (w > MIN_W && longest(w) > sizes(w).room) w--;

    const { ch, bottomW, room } = sizes(w);
    const s = board.style;
    const cardVars = (style, cw) => {
      style.setProperty('--card-w', cw + 'px');
      style.setProperty('--card-h', heightOf(cw) + 'px');
      style.setProperty('--corner', clamp(12, cw * 0.34, 30) + 'px');
    };
    cardVars(s, w);
    s.setProperty('--gap', gapFor(w) + 'px');
    s.setProperty('--row-gap', rowGap + 'px');
    s.minHeight = H + 'px';
    board.classList.toggle('small', w < 54);
    board.classList.toggle('tiny', w < 38);
    if (game.king) {
      const t = topRowSizes(w);
      const row = board.querySelector('.top-row');
      cardVars(row.style, t.pileW);
      row.style.setProperty('--king', t.king + 'px');
    }
    if (bottomW) cardVars(board.querySelector('.bottom-row').style, bottomW);

    const spread = clamp(0.27, room / ch / 18, 0.42); // tall screens get bigger tap targets
    for (const { name, up: nUp, down: nDown } of columns) {
      const cards = state.piles[name];
      const roomyCorner = clamp(12, w * 0.34, 30);
      let up = Math.max(ch * spread, roomyCorner * 1.12), down = ch * 0.14;
      if (nUp * up + nDown * down > room) {
        down = nDown ? clamp(MIN_DOWN, (room - nUp * up) / nDown, down) : down;
        up = nUp ? clamp(smallest(w) * 1.08, (room - nDown * down) / nUp, up) : up;
      }
      const el = pileEl(name);
      el.style.setProperty('--corner', Math.min(roomyCorner, up / 1.08) + 'px');
      let y = 0;
      el.querySelectorAll('.card').forEach((c, i) => {
        c.style.top = y + 'px';
        if (i < cards.length - 1) y += cards[i].faceUp ? up : down;
      });
      el.style.height = y + ch + 'px';
    }
  }

  function turnKing(look) {
    kingLook = look;
    if (kingEl) kingEl.style.backgroundImage = `url("${Faces.king(look)}")`;
  }

  // ---------- clock ----------

  function startClock() {
    if (clockTimer || done || !state.moves) return;
    clockTimer = setInterval(() => { elapsed += 1; ui.refresh(); }, 1000);
  }

  function stopClock() {
    clearInterval(clockTimer);
    clockTimer = null;
  }

  // ---------- what the app calls ----------

  function begin(newState) {
    stopClock();
    stopFinish();
    state = newState;
    past = [];
    elapsed = 0;
    done = false;
    sel = hinted = null;
    ui.status('');
    board = null; // a fresh deal just appears; only moves are animated
    render();
    save();
  }

  function newGame(arg) {
    const s = { moves: 0, ...game.deal(options, arg) };
    initial = pack(s);
    begin(s);
  }

  function start(container, shell) {
    root = container;
    ui = shell;
    options = { ...game.defaults, ...Store.get(OPT_KEY, {}) };
    if (!observer) observer = new ResizeObserver(() => { if (!drag) layout(); });
    observer.observe(root);
    if (state || load()) {
      board = null;
      render();
      startClock();
    } else {
      newGame();
    }
  }

  function stop() {
    cancelDrag();
    if (finishTimer) stopFinish();
    stopClock();
    save();
    if (observer) observer.disconnect();
  }

  return {
    help: game.help,
    start, stop, undo, hint,
    newGame: () => newGame(),
    playDeal: newGame,
    restart: () => begin(unpack(initial)),
    canUndo: () => past.length > 0 && !done && !finishTimer,
    canHint: () => !done && !finishTimer,
    inProgress: () => !!state && !done && state.moves > 0,
    info: () => [['Time', formatTime(elapsed)], ['Moves', state.moves], ...(game.info ? game.info(state) : [])],
    actions: () => [
      ...(canFinish() && !finishTimer ? [{ label: '✨ Finish', run: finish, primary: true }] : []),
      ...(game.actions ? game.actions(state, ui) : []),
    ],
    drawStock: () => { if (state.piles.stock && !done && !finishTimer) drawStock(); },
    options: {
      schema: game.schema || [],
      get: () => options,
      set(key, value) {
        options = { ...options, [key]: value };
        Store.set(OPT_KEY, options);
      },
    },
  };
}

// Rules the solitaires have in common.
const SolitaireRules = {
  alternating(pile, idx) {
    if (!pile[idx] || !pile[idx].faceUp) return false;
    for (let i = idx; i < pile.length - 1; i++) {
      if (isRed(pile[i].suit) === isRed(pile[i + 1].suit) || pile[i].value !== pile[i + 1].value + 1) return false;
    }
    return true;
  },
  stacks(top, card) {
    return top.faceUp && isRed(top.suit) !== isRed(card.suit) && top.value === card.value + 1;
  },
  fitsHome(state, card) {
    return state.piles['f' + SUITS.indexOf(card.suit)].length === card.value - 1;
  },
  // Turns over newly uncovered column cards; returns how many.
  flip(state) {
    let n = 0;
    for (const p in state.piles) {
      if (p[0] !== 't') continue;
      const top = state.piles[p][state.piles[p].length - 1];
      if (top && !top.faceUp) { top.faceUp = true; n++; }
    }
    return n;
  },
};
