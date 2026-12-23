const Meowdoku = (() => {
  // Each size: n symbols, boxes of R rows x C columns (R * C === n).
  const SIZES = {
    6: { n: 6, R: 2, C: 3 },
    10: { n: 10, R: 2, C: 5 },
    20: { n: 20, R: 4, C: 5 },
  };
  // Most distinctive cats first, so small grids get the clearest set.
  const CATS = [
    '😺', '😹', '😻', '😼', '🙀', '😿',
    '😾', '😽', '🐱', '😸',
    '🐈', '🐈‍⬛', '🦁', '🐯', '🐆', '🐅', '🐾', '🧶', '🐟', '🐭',
  ];
  // Fraction of cells we try to empty, per difficulty.
  const DIFFICULTY = { easy: 0.42, medium: 0.55, hard: 0.68 };
  const GEN_TIME_MS = { 6: 300, 10: 1200, 20: 2500 };
  const NODE_BUDGET = { 6: 20000, 10: 20000, 20: 6000 };
  const STORE_KEY = 'meowdoku-options';

  let root, statusEl, state, timerId, keyHandler, active = false;
  let options = loadOptions();

  function loadOptions() {
    const defaults = { size: 6, difficulty: 'easy', numbers: false };
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      const o = { ...defaults, ...saved };
      if (!SIZES[o.size]) o.size = 6;
      if (!DIFFICULTY[o.difficulty]) o.difficulty = 'easy';
      return o;
    } catch (e) {
      return defaults;
    }
  }

  function saveOptions() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(options)); } catch (e) { /* ignore */ }
  }

  function setStatus(msg) {
    statusEl.textContent = msg || '';
  }

  function shuffled(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function range(k) {
    return Array.from({ length: k }, (_, i) => i);
  }

  // ---------- generation ----------

  // A valid full grid from the classic pattern, then shuffled bands/stacks/rows/cols/symbols.
  function fullGrid({ n, R, C }) {
    const rows = [];
    for (const band of shuffled(range(C))) for (const r of shuffled(range(R))) rows.push(band * R + r);
    const cols = [];
    for (const stack of shuffled(range(R))) for (const c of shuffled(range(C))) cols.push(stack * C + c);
    const symbols = shuffled(range(n));
    const grid = new Array(n * n);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const rr = rows[r];
        const cc = cols[c];
        const v = (C * (rr % R) + Math.floor(rr / R) + cc) % n;
        grid[r * n + c] = symbols[v] + 1; // 1..n, 0 = empty
      }
    }
    return grid;
  }

  function popcount(x) {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }

  // Counts solutions up to `limit`. Returns `limit` if the node budget runs out (treated as "not unique").
  function countSolutions(grid, { n, R, C }, limit, budget) {
    const g = grid.slice();
    const rowM = new Array(n).fill(0);
    const colM = new Array(n).fill(0);
    const boxM = new Array(n).fill(0);
    const boxOf = (r, c) => Math.floor(r / R) * R + Math.floor(c / C);
    const empties = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const v = g[r * n + c];
        if (!v) { empties.push(r * n + c); continue; }
        const bit = 1 << (v - 1);
        const b = boxOf(r, c);
        if ((rowM[r] | colM[c] | boxM[b]) & bit) return 0;
        rowM[r] |= bit; colM[c] |= bit; boxM[b] |= bit;
      }
    }
    const full = n === 32 ? -1 : (1 << n) - 1;
    let count = 0;
    let nodes = 0;
    let aborted = false;

    function solve(remaining) {
      if (remaining === 0) { count++; return; }
      if (++nodes > budget) { aborted = true; return; }
      let best = -1, bestMask = 0, bestCount = 99;
      for (let i = 0; i < remaining; i++) {
        const idx = empties[i];
        const r = Math.floor(idx / n), c = idx % n;
        const mask = full & ~(rowM[r] | colM[c] | boxM[boxOf(r, c)]);
        const k = popcount(mask);
        if (k < bestCount) {
          best = i; bestMask = mask; bestCount = k;
          if (k <= 1) break;
        }
      }
      if (bestCount === 0) return;
      const idx = empties[best];
      empties[best] = empties[remaining - 1];
      empties[remaining - 1] = idx;
      const r = Math.floor(idx / n), c = idx % n, b = boxOf(r, c);
      let m = bestMask;
      while (m) {
        const bit = m & -m;
        m ^= bit;
        rowM[r] |= bit; colM[c] |= bit; boxM[b] |= bit;
        solve(remaining - 1);
        rowM[r] ^= bit; colM[c] ^= bit; boxM[b] ^= bit;
        if (count >= limit || aborted) break;
      }
      empties[remaining - 1] = empties[best];
      empties[best] = idx;
    }

    solve(empties.length);
    return aborted ? limit : count;
  }

  function generate(size, difficulty) {
    const dims = SIZES[size];
    const n = dims.n;
    const solution = fullGrid(dims);
    const puzzle = solution.slice();
    const target = Math.round(n * n * DIFFICULTY[difficulty]);
    const deadline = Date.now() + GEN_TIME_MS[size];
    let removed = 0;
    for (const idx of shuffled(range(n * n))) {
      if (removed >= target || Date.now() > deadline) break;
      const keep = puzzle[idx];
      puzzle[idx] = 0;
      if (countSolutions(puzzle, dims, 2, NODE_BUDGET[size]) === 1) removed++;
      else puzzle[idx] = keep;
    }
    return { solution, puzzle };
  }

  // ---------- state ----------

  function newState() {
    const size = options.size;
    const dims = SIZES[size];
    const { solution, puzzle } = generate(size, options.difficulty);
    return {
      size,
      dims,
      solution,
      given: puzzle.map((v) => v !== 0),
      values: puzzle.slice(),
      wrong: new Set(),
      selected: puzzle.findIndex((v) => v === 0),
      history: [],
      hints: 0,
      startedAt: Date.now(),
      finishedAt: null,
    };
  }

  function conflicts() {
    const { n, R, C } = state.dims;
    const bad = new Set();
    const groups = [];
    for (let i = 0; i < n; i++) {
      groups.push(range(n).map((c) => i * n + c));
      groups.push(range(n).map((r) => r * n + i));
      const br = Math.floor(i / R) * R; // box rows start
      const bc = (i % R) * C; // box cols start
      const cells = [];
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) cells.push((br + r) * n + bc + c);
      groups.push(cells);
    }
    for (const cells of groups) {
      const seen = {};
      for (const idx of cells) {
        const v = state.values[idx];
        if (!v) continue;
        if (seen[v] !== undefined) { bad.add(idx); bad.add(seen[v]); } else seen[v] = idx;
      }
    }
    return bad;
  }

  function isSolved() {
    return state.values.every((v, i) => v === state.solution[i]);
  }

  function place(value) {
    if (state.finishedAt) return;
    const idx = state.selected;
    if (idx < 0 || state.given[idx]) return;
    const prev = state.values[idx];
    if (prev === value) value = 0; // tapping the same cat again clears it
    state.history.push({ idx, prev, next: value });
    state.values[idx] = value;
    state.wrong.delete(idx);
    afterChange();
  }

  function afterChange() {
    if (isSolved()) {
      state.finishedAt = Date.now();
      stopTimer();
      const hintText = state.hints ? ` with ${state.hints} hint${state.hints === 1 ? '' : 's'}` : '';
      setStatus(`Purr-fect! 😻 Solved in ${formatTime(state.finishedAt - state.startedAt)}${hintText}.`);
    } else {
      const filled = state.values.every((v) => v);
      setStatus(filled ? 'Every square is full, but some cats are in the wrong spot. 🙀' : '');
    }
    render();
  }

  function undo() {
    if (!state || state.finishedAt) return;
    const last = state.history.pop();
    if (!last) { setStatus('Nothing to undo.'); return; }
    state.values[last.idx] = last.prev;
    state.wrong.delete(last.idx);
    state.selected = last.idx;
    if (last.hint) state.given[last.idx] = false;
    setStatus('');
    render();
  }

  function hint() {
    if (state.finishedAt) return;
    let idx = state.selected;
    if (idx < 0 || state.given[idx] || state.values[idx] === state.solution[idx]) {
      const open = range(state.values.length).filter((i) => state.values[i] !== state.solution[i]);
      if (!open.length) return;
      idx = open[Math.floor(Math.random() * open.length)];
    }
    state.history.push({ idx, prev: state.values[idx], next: state.solution[idx], hint: true });
    state.values[idx] = state.solution[idx];
    state.given[idx] = true;
    state.wrong.delete(idx);
    state.selected = idx;
    state.hints++;
    afterChange();
  }

  function check() {
    if (state.finishedAt) return;
    state.wrong = new Set();
    state.values.forEach((v, i) => {
      if (v && v !== state.solution[i]) state.wrong.add(i);
    });
    const left = state.values.filter((v) => !v).length;
    setStatus(state.wrong.size
      ? `${state.wrong.size} cat${state.wrong.size === 1 ? ' is' : 's are'} in the wrong spot (marked in red).`
      : `So far so good! ${left} empty square${left === 1 ? '' : 's'} to go. 😸`);
    render();
  }

  // ---------- timer ----------

  function formatTime(ms) {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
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

  function symbolColor(v, n) {
    return `hsl(${Math.round(((v - 1) * 360) / n)}, 70%, 86%)`;
  }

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
    for (const s of Object.keys(SIZES).map(Number)) {
      sizes.appendChild(button(`${s}×${s}`, () => {
        options.size = s;
        saveOptions();
        newGame();
      }, s === state.size ? 'active' : ''));
    }
    bar.appendChild(sizes);

    const diff = document.createElement('select');
    diff.className = 'meow-select';
    diff.title = 'Difficulty (applies to the next game)';
    for (const d of Object.keys(DIFFICULTY)) {
      const o = document.createElement('option');
      o.value = d;
      o.textContent = d[0].toUpperCase() + d.slice(1);
      o.selected = d === options.difficulty;
      diff.appendChild(o);
    }
    diff.addEventListener('change', () => {
      options.difficulty = diff.value;
      saveOptions();
      newGame();
    });
    bar.appendChild(diff);

    const numLabel = document.createElement('label');
    numLabel.className = 'meow-check';
    const num = document.createElement('input');
    num.type = 'checkbox';
    num.checked = options.numbers;
    num.addEventListener('change', () => {
      options.numbers = num.checked;
      saveOptions();
      render();
    });
    numLabel.append(num, ' Show numbers');
    bar.appendChild(numLabel);

    bar.appendChild(button('💡 Hint', hint));
    bar.appendChild(button('✔ Check', check));
    bar.appendChild(button('🧽 Erase', () => {
      if (state.selected >= 0 && state.values[state.selected]) place(0);
    }));

    const timer = document.createElement('span');
    timer.className = 'meow-timer';
    timer.textContent = '⏱ ' + formatTime((state.finishedAt || Date.now()) - state.startedAt);
    bar.appendChild(timer);
    return bar;
  }

  function symbolSpan(v, n) {
    const span = document.createElement('span');
    span.className = 'meow-cat';
    span.textContent = CATS[v - 1];
    const frag = document.createDocumentFragment();
    frag.appendChild(span);
    if (options.numbers) {
      const num = document.createElement('span');
      num.className = 'meow-num';
      num.textContent = v;
      frag.appendChild(num);
    }
    return frag;
  }

  function renderGrid() {
    const { n, R, C } = state.dims;
    const grid = document.createElement('div');
    grid.className = `meow-grid meow-size-${n}`;
    grid.style.gridTemplateColumns = `repeat(${n}, var(--meow-cell))`;
    const bad = conflicts();
    const sel = state.selected;
    const selR = sel >= 0 ? Math.floor(sel / n) : -1;
    const selC = sel >= 0 ? sel % n : -1;
    const selBox = sel >= 0 ? Math.floor(selR / R) * R + Math.floor(selC / C) : -1;
    const selVal = sel >= 0 ? state.values[sel] : 0;

    for (let idx = 0; idx < n * n; idx++) {
      const r = Math.floor(idx / n), c = idx % n;
      const v = state.values[idx];
      const cell = document.createElement('div');
      const cls = ['meow-cell'];
      if (state.given[idx]) cls.push('given');
      if ((c + 1) % C === 0 && c !== n - 1) cls.push('box-right');
      if ((r + 1) % R === 0 && r !== n - 1) cls.push('box-bottom');
      if (idx === sel) cls.push('selected');
      else if (r === selR || c === selC || Math.floor(r / R) * R + Math.floor(c / C) === selBox) cls.push('peer');
      if (v && v === selVal && idx !== sel) cls.push('same');
      if (bad.has(idx) || state.wrong.has(idx)) cls.push('conflict');
      cell.className = cls.join(' ');
      if (v) {
        cell.style.setProperty('--meow-tint', symbolColor(v, n));
        cell.appendChild(symbolSpan(v, n));
      }
      cell.addEventListener('click', () => {
        state.selected = idx;
        render();
      });
      grid.appendChild(cell);
    }
    return grid;
  }

  function renderPalette() {
    const { n } = state.dims;
    const pal = document.createElement('div');
    pal.className = 'meow-palette';
    const counts = new Array(n + 1).fill(0);
    state.values.forEach((v) => { if (v) counts[v]++; });
    const selectable = state.selected >= 0 && !state.given[state.selected] && !state.finishedAt;
    for (let v = 1; v <= n; v++) {
      const b = document.createElement('button');
      b.className = 'meow-pick' + (counts[v] >= n ? ' done' : '');
      b.style.setProperty('--meow-tint', symbolColor(v, n));
      b.disabled = !selectable;
      b.title = `Cat #${v}` + (v <= 10 ? ` (key ${v % 10})` : '');
      b.appendChild(symbolSpan(v, n));
      b.addEventListener('click', () => place(v));
      pal.appendChild(b);
    }
    return pal;
  }

  function render() {
    root.innerHTML = '';
    const board = document.createElement('div');
    board.className = 'meow-board';
    board.appendChild(renderToolbar());
    board.appendChild(renderGrid());
    board.appendChild(renderPalette());
    root.appendChild(board);
  }

  // ---------- keyboard ----------

  function onKey(e) {
    if (!state || e.target.closest('select, input')) return;
    const n = state.dims.n;
    let sel = state.selected < 0 ? 0 : state.selected;
    let r = Math.floor(sel / n), c = sel % n;
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[e.key]) {
      e.preventDefault();
      r = (r + moves[e.key][0] + n) % n;
      c = (c + moves[e.key][1] + n) % n;
      state.selected = r * n + c;
      render();
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      if (state.values[sel]) place(0);
    } else if (/^[0-9]$/.test(e.key)) {
      const v = e.key === '0' ? 10 : Number(e.key);
      if (v <= n) place(v);
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
      e.preventDefault();
      undo();
    }
  }

  // ---------- engine API ----------

  function newGame() {
    stopTimer();
    setStatus(`Herding ${options.size * options.size} cats… 🐈`);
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
    keyHandler = onKey;
    document.addEventListener('keydown', keyHandler);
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
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  }

  const help = 'Fill the grid so every row, column and box has each cat exactly once. Click a square, then click a cat below (or press 1–9, 0 for 10). Arrow keys move.';

  return { start, newGame, undo, stop, help };
})();
