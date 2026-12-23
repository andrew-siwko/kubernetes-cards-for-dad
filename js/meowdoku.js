// Cats: an N x N grid split into N coloured regions. Place N cats so there is exactly
// one cat in every row, every column and every colour, and no two cats touch (not even diagonally).
const Meowdoku = (() => {
  const SIZES = [6, 10, 20];
  // Clearly different pastel colours; regions are also outlined, so neighbours always read apart.
  const COLORS = [
    '#f4a6a6', '#a8d5f2', '#b9e4a6', '#f7d48a', '#d3b5ec', '#f5b98c', '#9fe0d6', '#f2b6d8',
    '#d6d6a0', '#b4c3f5', '#e8c9a8', '#c9f0b8', '#f0e1a0', '#c7a6c9', '#a6c9b8', '#f9c9c9',
    '#bcd9e8', '#dcb98a', '#cfe8f7', '#e5b3f0',
  ];
  const GEN_TIME_MS = { 6: 400, 10: 1200, 20: 2500 };
  const GROWTH = { 6: { alpha: 1, minSize: 2 }, 10: { alpha: 1.3, minSize: 2 }, 20: { alpha: 2, minSize: 3 } };
  const NODE_BUDGET = { 6: 20000, 10: 40000, 20: 200000 };
  const STORE_KEY = 'meowdoku-options';
  const EMPTY = 0, MARK = 1, CAT = 2;

  let root, statusEl, state, timerId, active = false;
  let options = loadOptions();

  function loadOptions() {
    try {
      const o = { size: 6, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') };
      if (!SIZES.includes(o.size)) o.size = 6;
      return o;
    } catch (e) {
      return { size: 6 };
    }
  }

  function saveOptions() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(options)); } catch (e) { /* ignore */ }
  }

  function setStatus(msg) {
    statusEl.textContent = msg || '';
  }

  function rand(k) {
    return Math.floor(Math.random() * k);
  }

  function shuffled(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function range(k) {
    return Array.from({ length: k }, (_, i) => i);
  }

  // ---------- generation ----------

  // A column for each row: all different, and neighbouring rows never within one column.
  function randomPlacement(n) {
    const cols = [];
    const used = new Array(n).fill(false);
    (function place(r) {
      if (r === n) return true;
      for (const c of shuffled(range(n))) {
        if (used[c] || (r > 0 && Math.abs(c - cols[r - 1]) <= 1)) continue;
        used[c] = true;
        cols[r] = c;
        if (place(r + 1)) return true;
        used[c] = false;
      }
      return false;
    })(0);
    return cols;
  }

  function neighbors4(idx, n) {
    const r = Math.floor(idx / n), c = idx % n;
    const out = [];
    if (r > 0) out.push(idx - n);
    if (r < n - 1) out.push(idx + n);
    if (c > 0) out.push(idx - 1);
    if (c < n - 1) out.push(idx + 1);
    return out;
  }

  // Grow one region from each cat until the grid is covered; every region stays connected.
  // Regions first reach `minSize`, then bigger regions grow faster (weight size^alpha):
  // a mix of big and small regions is what makes a puzzle have only one answer.
  function growRegions(n, cats, { alpha, minSize }) {
    const region = new Array(n * n).fill(-1);
    const size = new Array(n).fill(1);
    const frontier = cats.map((c, r) => [r * n + c]);
    cats.forEach((c, r) => { region[r * n + c] = r; });
    let left = n * n - n;
    while (left > 0) {
      const growing = range(n).filter((g) => frontier[g].length);
      const small = growing.filter((g) => size[g] < minSize);
      const pool = small.length ? small : growing;
      const weights = pool.map((g) => (small.length ? 1 : Math.pow(size[g], alpha)));
      let x = Math.random() * weights.reduce((t, w) => t + w, 0);
      let k = 0;
      while (k < pool.length - 1 && x >= weights[k]) x -= weights[k++];
      const g = pool[k];
      const fi = rand(frontier[g].length);
      const open = neighbors4(frontier[g][fi], n).filter((j) => region[j] === -1);
      if (!open.length) {
        frontier[g][fi] = frontier[g][frontier[g].length - 1];
        frontier[g].pop();
        continue;
      }
      const j = open[rand(open.length)];
      region[j] = g;
      size[g]++;
      frontier[g].push(j);
      left--;
    }
    return region;
  }

  // Finds up to `limit` solutions (each one: the cat's column in every row). Returns { solutions, aborted }.
  // Always branches on the row, column or colour with the fewest open squares left.
  function solve(n, region, givens, limit, budget) {
    const N = n * n;
    const units = 3 * n;
    const unitCells = range(units).map(() => []);
    for (let i = 0; i < N; i++) {
      unitCells[Math.floor(i / n)].push(i);
      unitCells[n + (i % n)].push(i);
      unitCells[2 * n + region[i]].push(i);
    }
    // Squares a cat on cell i rules out: its row, column, colour and the 8 around it.
    const blocks = range(N).map((i) => {
      const r = Math.floor(i / n), c = i % n;
      const set = new Set([...unitCells[r], ...unitCells[n + c], ...unitCells[2 * n + region[i]]]);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < n && cc >= 0 && cc < n) set.add(rr * n + cc);
      }
      return [...set];
    });
    const avail = new Uint8Array(N).fill(1);
    const done = new Uint8Array(units);
    const cols = new Array(n).fill(-1);
    const counts = new Int32Array(units);
    const solutions = [];
    let nodes = 0;
    let aborted = false;

    function put(i) {
      const cleared = [];
      for (const j of blocks[i]) if (avail[j]) { avail[j] = 0; cleared.push(j); }
      const r = Math.floor(i / n), c = i % n;
      done[r] = done[n + c] = done[2 * n + region[i]] = 1;
      cols[r] = c;
      return cleared;
    }

    function take(i, cleared) {
      for (const j of cleared) avail[j] = 1;
      const r = Math.floor(i / n), c = i % n;
      done[r] = done[n + c] = done[2 * n + region[i]] = 0;
      cols[r] = -1;
    }

    let placed = 0;
    for (let r = 0; r < n; r++) {
      if (givens[r] < 0) continue;
      const i = r * n + givens[r];
      if (!avail[i]) return { solutions, aborted };
      put(i);
      placed++;
    }

    (function rec(k) {
      if (k === n) { solutions.push(cols.slice()); return; }
      if (++nodes > budget) { aborted = true; return; }
      counts.fill(0);
      for (let i = 0; i < N; i++) {
        if (!avail[i]) continue;
        counts[Math.floor(i / n)]++;
        counts[n + (i % n)]++;
        counts[2 * n + region[i]]++;
      }
      let best = -1;
      for (let u = 0; u < units; u++) {
        if (done[u]) continue;
        if (counts[u] === 0) return;
        if (best < 0 || counts[u] < counts[best]) best = u;
      }
      const options = unitCells[best].filter((i) => avail[i]);
      const tried = [];
      for (const i of options) {
        if (!avail[i]) continue;
        const cleared = put(i);
        rec(k + 1);
        take(i, cleared);
        if (solutions.length >= limit || aborted) break;
        avail[i] = 0; // later branches here can't use i again
        tried.push(i);
      }
      for (const i of tried) avail[i] = 1;
    })(placed);
    return { solutions, aborted };
  }

  function regionConnectedWithout(n, region, g, removed) {
    const cells = [];
    for (let i = 0; i < n * n; i++) if (region[i] === g && i !== removed) cells.push(i);
    if (!cells.length) return false;
    const seen = new Set([cells[0]]);
    const stack = [cells[0]];
    while (stack.length) {
      const i = stack.pop();
      for (const j of neighbors4(i, n)) {
        if (j !== removed && region[j] === g && !seen.has(j)) { seen.add(j); stack.push(j); }
      }
    }
    return seen.size === cells.length;
  }

  // Reshape region borders until only our answer fits (with the starting cat in place).
  // Any other answer puts a cat on a square that isn't ours; handing that square to a
  // neighbouring region breaks that answer. Returns true once the answer is unique.
  function reshape(n, region, cats, givens, budget, maxSteps, deadline) {
    const catCells = new Set(cats.map((c, r) => r * n + c));
    for (let step = 0; step < maxSteps && Date.now() < deadline; step++) {
      const res = solve(n, region, givens, 2, budget);
      if (res.aborted) return false;
      const alt = res.solutions.find((sol) => sol.some((c, r) => c !== cats[r]));
      if (!alt) return true;
      const moves = [];
      alt.forEach((c, r) => {
        const idx = r * n + c;
        if (catCells.has(idx)) return;
        for (const j of neighbors4(idx, n)) {
          if (region[j] !== region[idx]) moves.push([idx, region[j]]);
        }
      });
      const move = shuffled(moves).find(([idx]) => regionConnectedWithout(n, region, region[idx], idx));
      if (!move) return false; // this layout is stuck; start over with a fresh one
      region[move[0]] = move[1];
    }
    return false;
  }

  function generate(n) {
    const start = Date.now();
    const budget = NODE_BUDGET[n];
    let cats, region, givens;
    // Try fresh layouts that need only one starting cat...
    do {
      cats = randomPlacement(n);
      region = growRegions(n, cats, GROWTH[n]);
      givens = new Array(n).fill(-1);
      const first = rand(n);
      givens[first] = cats[first];
      if (reshape(n, region, cats, givens, budget, 8 * n, start + GEN_TIME_MS[n])) return { region, cats, givens };
    } while (Date.now() < start + GEN_TIME_MS[n] * 0.7);

    // ...then settle for a few more starting cats, reshaping a little after each one.
    for (;;) {
      if (reshape(n, region, cats, givens, budget, 2 * n, Date.now() + 400)) break;
      const res = solve(n, region, givens, 2, budget * 4);
      const alt = res.solutions.find((sol) => sol.some((c, r) => c !== cats[r]));
      if (!res.aborted && !alt) break;
      const rows = range(n).filter((r) => givens[r] < 0 && (!alt || alt[r] !== cats[r]));
      if (!rows.length) break;
      const r = rows[rand(rows.length)];
      givens[r] = cats[r];
    }
    return { region, cats, givens };
  }

  // ---------- state ----------

  function newState() {
    const n = options.size;
    const { region, cats, givens } = generate(n);
    const cells = new Array(n * n).fill(EMPTY);
    const locked = new Array(n * n).fill(false);
    givens.forEach((c, r) => {
      if (c >= 0) { cells[r * n + c] = CAT; locked[r * n + c] = true; }
    });
    return {
      n, region, cats, cells, locked,
      history: [],
      wrong: new Set(),
      hints: 0,
      startedAt: Date.now(),
      finishedAt: null,
    };
  }

  function catList() {
    const out = [];
    state.cells.forEach((v, i) => { if (v === CAT) out.push(i); });
    return out;
  }

  function conflicts() {
    const { n, region } = state;
    const cats = catList();
    const bad = new Set();
    for (let a = 0; a < cats.length; a++) {
      for (let b = a + 1; b < cats.length; b++) {
        const i = cats[a], j = cats[b];
        const ri = Math.floor(i / n), ci = i % n, rj = Math.floor(j / n), cj = j % n;
        if (ri === rj || ci === cj || region[i] === region[j] ||
            (Math.abs(ri - rj) <= 1 && Math.abs(ci - cj) <= 1)) {
          bad.add(i);
          bad.add(j);
        }
      }
    }
    return bad;
  }

  function setCell(idx, value, extra) {
    const prev = state.cells[idx];
    if (prev === value) return;
    state.history.push({ idx, prev, next: value, at: Date.now(), ...extra });
    state.cells[idx] = value;
    state.wrong.delete(idx);
  }

  function afterChange() {
    const cats = catList();
    if (cats.length === state.n && conflicts().size === 0) {
      state.finishedAt = Date.now();
      stopTimer();
      const hintText = state.hints ? ` with ${state.hints} hint${state.hints === 1 ? '' : 's'}` : '';
      setStatus(`Purr-fect! 😻 All ${state.n} cats are home. Solved in ${formatTime(state.finishedAt - state.startedAt)}${hintText}.`);
    } else {
      setStatus('');
    }
    render();
  }

  // Single click: toggle an "off-limits" mark.
  function onCellClick(idx) {
    if (state.finishedAt || state.locked[idx]) return;
    const v = state.cells[idx];
    if (v === CAT) return;
    setCell(idx, v === MARK ? EMPTY : MARK, { click: true });
    afterChange();
  }

  // Double click: place a cat (or take one away). The two clicks before it cancel out, so drop them.
  function onCellDblClick(idx) {
    if (state.finishedAt || state.locked[idx]) return;
    const h = state.history;
    const now = Date.now();
    for (let k = 0; k < 2; k++) {
      const last = h[h.length - 1];
      if (last && last.click && last.idx === idx && now - last.at < 1000) {
        state.cells[idx] = last.prev;
        h.pop();
      }
    }
    setCell(idx, state.cells[idx] === CAT ? EMPTY : CAT);
    afterChange();
  }

  function undo() {
    if (!state || state.finishedAt) return;
    const last = state.history.pop();
    if (!last) { setStatus('Nothing to undo.'); return; }
    state.cells[last.idx] = last.prev;
    if (last.hint) state.locked[last.idx] = false;
    state.wrong.delete(last.idx);
    setStatus('');
    render();
  }

  function hint() {
    if (state.finishedAt) return;
    const { n, cats } = state;
    // Clear a wrong cat first; otherwise reveal a missing one.
    const wrongCat = catList().find((i) => cats[Math.floor(i / n)] !== i % n);
    if (wrongCat !== undefined) {
      setCell(wrongCat, MARK);
      state.hints++;
      setStatus('That cat was in the wrong spot, so I moved it out. 🐾');
      render();
      return;
    }
    const rows = range(n).filter((r) => state.cells[r * n + cats[r]] !== CAT);
    if (!rows.length) return;
    const r = rows[rand(rows.length)];
    const idx = r * n + cats[r];
    setCell(idx, CAT, { hint: true });
    state.locked[idx] = true;
    state.hints++;
    afterChange();
  }

  function check() {
    if (state.finishedAt) return;
    const { n, cats } = state;
    state.wrong = new Set();
    state.cells.forEach((v, i) => {
      const isAnswer = cats[Math.floor(i / n)] === i % n;
      if ((v === CAT && !isAnswer) || (v === MARK && isAnswer)) state.wrong.add(i);
    });
    const placed = catList().length;
    setStatus(state.wrong.size
      ? `${state.wrong.size} square${state.wrong.size === 1 ? ' is' : 's are'} wrong (marked in red).`
      : `So far so good! ${placed} of ${n} cats placed. 😸`);
    render();
  }

  function clearBoard() {
    if (state.finishedAt) return;
    state.cells.forEach((v, i) => {
      if (!state.locked[i] && v !== EMPTY) setCell(i, EMPTY);
    });
    setStatus('');
    render();
  }

  // ---------- timer ----------

  function formatTime(ms) {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function stopTimer() {
    if (timerId) { clearInterval(timerId); timerId = null; }
  }

  function startTimer() {
    stopTimer();
    timerId = setInterval(() => {
      const el = root && root.querySelector('.meow-timer');
      if (el && state && !state.finishedAt) el.textContent = '⏱ ' + formatTime(Date.now() - state.startedAt);
    }, 1000);
  }

  // ---------- rendering ----------

  function button(label, onClick, extraClass) {
    const b = document.createElement('button');
    b.className = 'toolbar-btn' + (extraClass ? ' ' + extraClass : '');
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  function renderToolbar() {
    const bar = document.createElement('div');
    bar.className = 'meow-toolbar';
    const sizes = document.createElement('div');
    sizes.className = 'meow-group';
    for (const s of SIZES) {
      sizes.appendChild(button(`${s}×${s}`, () => {
        options.size = s;
        saveOptions();
        newGame();
      }, s === state.n ? 'active' : ''));
    }
    bar.appendChild(sizes);
    bar.appendChild(button('💡 Hint', hint));
    bar.appendChild(button('✔ Check', check));
    bar.appendChild(button('🧽 Clear', clearBoard));
    const timer = document.createElement('span');
    timer.className = 'meow-timer';
    timer.textContent = '⏱ ' + formatTime((state.finishedAt || Date.now()) - state.startedAt);
    bar.appendChild(timer);
    return bar;
  }

  function renderGrid() {
    const { n, region } = state;
    const grid = document.createElement('div');
    grid.className = `meow-grid meow-size-${n}`;
    grid.style.gridTemplateColumns = `repeat(${n}, var(--meow-cell))`;
    const bad = conflicts();
    for (let idx = 0; idx < n * n; idx++) {
      const r = Math.floor(idx / n), c = idx % n;
      const cell = document.createElement('div');
      const cls = ['meow-cell'];
      if (c < n - 1 && region[idx + 1] !== region[idx]) cls.push('wall-right');
      if (r < n - 1 && region[idx + n] !== region[idx]) cls.push('wall-bottom');
      if (state.locked[idx]) cls.push('given');
      if (bad.has(idx) || state.wrong.has(idx)) cls.push('conflict');
      cell.className = cls.join(' ');
      cell.style.background = COLORS[region[idx]];
      const v = state.cells[idx];
      if (v === CAT) cell.innerHTML = '<span class="meow-cat">🐱</span>';
      else if (v === MARK) cell.innerHTML = '<span class="meow-mark">✕</span>';
      cell.addEventListener('click', () => onCellClick(idx));
      cell.addEventListener('dblclick', (e) => { e.preventDefault(); onCellDblClick(idx); });
      grid.appendChild(cell);
    }
    return grid;
  }

  function render() {
    root.innerHTML = '';
    const board = document.createElement('div');
    board.className = 'meow-board';
    board.appendChild(renderToolbar());
    board.appendChild(renderGrid());
    const placed = catList().length;
    const count = document.createElement('div');
    count.className = 'meow-count';
    count.textContent = `🐱 ${placed} / ${state.n} cats placed`;
    board.appendChild(count);
    root.appendChild(board);
  }

  // ---------- engine API ----------

  function newGame() {
    stopTimer();
    setStatus('Herding cats… 🐈');
    root.innerHTML = '<div class="meow-loading">🐾 Making a new puzzle…</div>';
    // Let the browser paint the message before the (possibly slow) generation runs.
    setTimeout(() => {
      state = newState();
      if (!active) return; // user switched to another game meanwhile
      setStatus('');
      render();
      startTimer();
    }, 30);
  }

  function start(container, statusElement) {
    root = container;
    statusEl = statusElement;
    active = true;
    if (state) {
      render();
      if (!state.finishedAt) startTimer();
    } else {
      newGame();
    }
  }

  function stop() {
    active = false;
    stopTimer();
  }

  const help = 'Place one cat in every row, every column and every colour. Cats can\'t touch, not even corner to corner. Click a square to mark it off-limits (✕); double-click to place a cat.';

  return { start, newGame, undo, stop, help };
})();
