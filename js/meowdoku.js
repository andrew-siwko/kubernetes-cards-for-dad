// Cats: an N x N grid split into N coloured regions. Place N cats so there is exactly
// one cat in every row, every column and every colour, and no two cats touch (not even diagonally).
const Meowdoku = (() => {
  // The level is the grid size. 3x3 (and 2x2) can't be solved without cats touching, so start at 4.
  // There is no top level: the grid just keeps growing.
  const MIN_LEVEL = 4;
  const LIVES = 3;
  // Clearly different pastel colours; regions are also outlined, so neighbours always read apart.
  const COLORS = [
    '#f4a6a6', '#a8d5f2', '#b9e4a6', '#f7d48a', '#d3b5ec', '#f5b98c', '#9fe0d6', '#f2b6d8',
    '#d6d6a0', '#b4c3f5', '#e8c9a8', '#c9f0b8', '#f0e1a0', '#c7a6c9', '#a6c9b8', '#f9c9c9',
    '#bcd9e8', '#dcb98a', '#cfe8f7', '#e5b3f0',
  ];
  // Past the hand-picked colours, step round the colour wheel by the golden angle, in three strengths.
  const fullColor = (g) => COLORS[g] ||
    `hsl(${Math.round(g * 137.5) % 360} ${[75, 45, 90][g % 3]}% ${[80, 70, 88][g % 3]}%)`;
  // Joey mode keeps less than half of each colour's saturation, at about the same brightness.
  const JOEY_SATURATION = 0.4;
  function softRgb(g) {
    let rgb;
    if (COLORS[g]) {
      rgb = [1, 3, 5].map((k) => parseInt(COLORS[g].slice(k, k + 2), 16));
    } else {
      const [hue, sat, light] = fullColor(g).match(/\d+/g).map(Number);
      const amp = sat * Math.min(light, 100 - light) / 100;
      rgb = [0, 8, 4].map((k) => {
        const t = (k + hue / 30) % 12;
        return 2.55 * (light - amp * Math.max(-1, Math.min(t - 3, 9 - t, 1)));
      });
    }
    const grey = 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2];
    return rgb.map((v) => Math.round(grey + (v - grey) * JOEY_SATURATION));
  }

  // sRGB to CIELAB, where distance is how different two colours look.
  function toLab(rgb) {
    const [r, g, b] = rgb.map((v) => (v > 10 ? ((v / 255 + 0.055) / 1.055) ** 2.4 : v / 3295));
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }

  // Joey mode has no lines between colours, so touching regions must look different: hand out
  // soft colours, swapping any two (or one for a spare) whenever that sets neighbours further apart.
  function joeyColors(n, region) {
    const total = Math.max(n, COLORS.length);
    const soft = range(total).map(softRgb);
    const lab = soft.map(toLab);
    const touching = range(n).map(() => new Set());
    region.forEach((g, i) => {
      for (const j of neighbors4(i, n)) if (region[j] !== g) touching[g].add(region[j]);
    });
    const pick = range(total); // pick[g] is region g's colour; past n they're spares
    const clash = (g) => {
      let sum = 0;
      if (g < n) for (const other of touching[g]) {
        const a = lab[pick[g]], b = lab[pick[other]];
        sum += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) ** -6;
      }
      return sum;
    };
    const swap = (g, k) => { [pick[g], pick[k]] = [pick[k], pick[g]]; };
    for (let pass = 0, better = true; better && pass < 20; pass++) {
      better = false;
      for (let g = 0; g < n; g++) for (let k = g + 1; k < total; k++) {
        const before = clash(g) + clash(k);
        swap(g, k);
        if (clash(g) + clash(k) < before * 0.9999) better = true;
        else swap(g, k);
      }
    }
    return pick.slice(0, n).map((c) => `rgb(${soft[c].join(', ')})`);
  }

  let joeyFor = null, joeyList = null; // worked out once per board
  function colorOf(g) {
    if (!options.joey) return fullColor(g);
    if (joeyFor !== state.region) {
      joeyFor = state.region;
      joeyList = joeyColors(state.n, state.region);
    }
    return joeyList[g];
  }
  // Generator tuning by grid size (see generate()).
  const genTimeMs = (n) => (n <= 8 ? 400 : n <= 12 ? 1200 : 2500);
  const nodeBudget = (n) => (n <= 8 ? 20000 : n <= 12 ? 40000 : 200000);
  const growth = (n) => (n <= 5 ? { alpha: 1, minSize: 1 }
    : n <= 8 ? { alpha: 1, minSize: 2 }
      : n <= 12 ? { alpha: 1.3, minSize: 2, cap: 3 * n }
        : n <= 16 ? { alpha: 2, minSize: 3, cap: 3 * n } : { alpha: 3, minSize: 3, cap: 4 * n });
  const STORE_KEY = 'meowdoku-options';
  const GAME_KEY = 'meowdoku-game';
  const EMPTY = 0, MARK = 1, CAT = 2;

  let root, ui, state, timerId, makingId, pausedAt = 0, observer = null, active = false;
  let options = loadOptions();

  function loadOptions() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      const level = Number(saved.level);
      return {
        level: Number.isInteger(level) && level >= MIN_LEVEL ? level : MIN_LEVEL,
        highlightBlanks: saved.highlightBlanks === true,
        highlightObvious: saved.highlightObvious === true,
        autoFill: saved.autoFill === true,
        joey: saved.joey === true,
      };
    } catch (e) {
      return { level: MIN_LEVEL, highlightBlanks: false, highlightObvious: false, autoFill: false, joey: false };
    }
  }

  function saveOptions() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(options)); } catch (e) { /* ignore */ }
  }

  // ---------- saved game (survives a reload) ----------

  // The game in progress is saved after every move and each timer tick. Time counts only
  // while the page is open, so it's stored as elapsed milliseconds.
  function saveGame() {
    if (!state) return;
    try {
      if (state.finishedAt) { localStorage.removeItem(GAME_KEY); return; }
      const { n, region, cats, cells, locked, history, hints, lives } = state;
      localStorage.setItem(GAME_KEY, JSON.stringify({
        n, region, cats, cells, locked, history, hints, lives,
        wrong: [...state.wrong],
        shared: state.shared,
        elapsed: Date.now() - state.startedAt,
      }));
    } catch (e) { /* storage full or blocked: keep playing unsaved */ }
  }

  function loadGame() {
    try {
      const g = JSON.parse(localStorage.getItem(GAME_KEY) || 'null');
      const n = g && g.n;
      const okArray = (a, len) => Array.isArray(a) && a.length === len;
      if (!(Number.isInteger(n) && n >= MIN_LEVEL) || !okArray(g.region, n * n) || !okArray(g.cats, n) ||
          !okArray(g.cells, n * n) || !okArray(g.locked, n * n) || !(g.lives > 0)) return null;
      return {
        n, region: g.region, cats: g.cats, cells: g.cells, locked: g.locked,
        history: Array.isArray(g.history) ? g.history : [],
        wrong: new Set(g.wrong || []),
        hints: g.hints || 0,
        lives: g.lives,
        shared: g.shared === true,
        result: null,
        startedAt: Date.now() - (g.elapsed || 0),
        finishedAt: null,
      };
    } catch (e) {
      return null;
    }
  }

  // ---------- sharing ----------

  // A link holds the whole game after "#cats=", where it never reaches the server: the size, then
  // 6 bits per character. First each row's cat, then for every square whether there's a color
  // boundary on its right and below it, and what's on it (LOCKED: a cat that can't be moved).
  const CODE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const LOCKED = 3;
  const colBits = (n) => Math.ceil(Math.log2(n));
  const bits = (value, width) => value.toString(2).padStart(width, '0');

  function encodeGame() {
    const { n, region, cats, cells, locked } = state;
    let all = cats.map((c) => bits(c, colBits(n))).join('');
    for (let i = 0; i < n * n; i++) {
      all += i % n < n - 1 && region[i + 1] !== region[i] ? 1 : 0;
      all += i < n * n - n && region[i + n] !== region[i] ? 1 : 0;
      all += bits(locked[i] ? LOCKED : cells[i], 2);
    }
    return `${n}.` + all.match(/.{1,6}/g).map((s) => CODE[parseInt(s.padEnd(6, '0'), 2)]).join('');
  }

  // The game in a link, or null if the link is damaged.
  function decodeGame(text) {
    const m = /^(\d{1,3})\.([\w-]+)$/.exec(text);
    const n = m ? Number(m[1]) : 0, w = colBits(n);
    if (n < MIN_LEVEL || m[2].length !== Math.ceil((n * w + 4 * n * n) / 6)) return null;
    const all = [...m[2]].map((ch) => bits(CODE.indexOf(ch), 6)).join('');
    const cats = range(n).map((r) => parseInt(all.substr(r * w, w), 2));
    if (new Set(cats).size !== n || cats.some((c, r) => c >= n || (r && Math.abs(c - cats[r - 1]) <= 1))) return null;
    const square = (i) => all.substr(n * w + 4 * i, 4);
    const wallBetween = (i, j) => square(Math.min(i, j))[Math.abs(i - j) === 1 ? 0 : 1] === '1';
    // Each color spreads out from its cat as far as the boundaries. They must cover the board without meeting.
    const region = new Array(n * n).fill(-1);
    for (let r = 0; r < n; r++) {
      const stack = [r * n + cats[r]];
      if (region[stack[0]] !== -1) return null;
      region[stack[0]] = r;
      while (stack.length) {
        const i = stack.pop();
        for (const j of neighbors4(i, n)) {
          if (region[j] === -1 && !wallBetween(i, j)) { region[j] = r; stack.push(j); }
        }
      }
    }
    if (region.includes(-1)) return null;
    const what = range(n * n).map((i) => parseInt(square(i).slice(2), 2));
    const placed = range(n * n).filter((i) => what[i] >= CAT);
    if (placed.length === n || placed.some((i) => cats[Math.floor(i / n)] !== i % n)) return null;
    return {
      n, region, cats,
      cells: what.map((v) => Math.min(v, CAT)),
      locked: what.map((v) => v === LOCKED),
      history: [],
      wrong: new Set(),
      hints: 0,
      lives: LIVES,
      shared: true, // someone else may have done half the work, so it doesn't change your level or record
      result: null,
      startedAt: Date.now(),
      finishedAt: null,
    };
  }

  // Tablets and phones get their usual share sheet; elsewhere the link is copied.
  async function share() {
    const url = `${location.origin}${location.pathname}#cats=${encodeGame()}`;
    const inHand = window.matchMedia('(pointer: coarse)').matches;
    try {
      if (navigator.share && inHand) {
        await navigator.share({ title: `Cats, Level ${state.n}`, url });
      } else {
        await navigator.clipboard.writeText(url);
        setStatus('Link copied! 🔗');
      }
    } catch (e) {
      if (e.name === 'AbortError') return; // closed the share sheet
      const input = h('input', 'share-link');
      input.readOnly = true;
      input.value = url;
      input.setAttribute('aria-label', 'Link to this game');
      ui.modal({ title: 'Copy this link to share the game', body: input, actions: [{ label: 'Done', primary: true }] });
      input.focus();
      input.select();
    }
  }

  // For the app to open a link: null if it's damaged, otherwise whether you have a game under way
  // and a function that puts the shared one in its place. Call that while Cats is stopped.
  function readLink(text) {
    const game = decodeGame(text);
    if (!game) return null;
    const mine = state || loadGame();
    return {
      busy: !!mine && !mine.finishedAt && mine.history.length > 0,
      open() {
        clearTimeout(makingId); // a new puzzle still being made mustn't replace it
        state = game;
        state.startedAt = Date.now();
        pausedAt = 0;
        autoFill();
        saveGame();
      },
    };
  }

  function setStatus(msg) {
    ui.status(msg);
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
  // The average region is n squares; at `cap` a region stops while others can still grow,
  // so that no single colour takes over the board.
  function growRegions(n, cats, { alpha, minSize, cap = Infinity }) {
    const region = new Array(n * n).fill(-1);
    const size = new Array(n).fill(1);
    const frontier = cats.map((c, r) => [r * n + c]);
    cats.forEach((c, r) => { region[r * n + c] = r; });
    let left = n * n - n;
    while (left > 0) {
      const growing = range(n).filter((g) => frontier[g].length);
      const small = growing.filter((g) => size[g] < minSize);
      const below = growing.filter((g) => size[g] < cap);
      const pool = small.length ? small : below.length ? below : growing;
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
  // Gives up (aborted) after `budget` steps or at `deadline`.
  function solve(n, region, givens, limit, budget, deadline) {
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
      if (++nodes > budget || (nodes % 64 === 0 && Date.now() > deadline)) { aborted = true; return; }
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
      const res = solve(n, region, givens, 2, budget, deadline);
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
    const budget = nodeBudget(n);
    let cats, region, givens;
    // Try fresh layouts that need only one starting cat...
    do {
      cats = randomPlacement(n);
      region = growRegions(n, cats, growth(n));
      givens = new Array(n).fill(-1);
      const first = rand(n);
      givens[first] = cats[first];
      if (reshape(n, region, cats, givens, budget, 8 * n, start + genTimeMs(n))) return { region, cats, givens };
    } while (Date.now() < start + genTimeMs(n) * 0.7);

    // ...then settle for a few more starting cats, reshaping a little after each one.
    for (;;) {
      if (reshape(n, region, cats, givens, budget, 2 * n, Date.now() + 400)) break;
      const res = solve(n, region, givens, 2, budget * 4, Date.now() + 400);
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
    const n = options.level;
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
      lives: LIVES,
      shared: false,
      result: null, // 'won' | 'lost'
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
    state.history.push({ idx, prev, next: value, ...extra });
    state.cells[idx] = value;
    state.wrong.delete(idx);
  }

  function afterChange() {
    const cats = catList();
    if (cats.length === state.n && conflicts().size === 0) {
      finish('won');
      const hintText = state.hints ? ` with ${state.hints} hint${state.hints === 1 ? '' : 's'}` : '';
      setStatus(`Purr-fect! 😻 Level ${state.n} solved in ${formatTime((state.finishedAt - state.startedAt) / 1000)}${hintText}. ${state.shared ? 'Back to your' : 'On to'} Level ${options.level}!`);
    } else {
      setStatus('');
    }
    render();
  }

  // Ends the puzzle and moves the level: up one for a win, down one for a loss.
  // Shared games leave your level and record alone.
  function finish(result) {
    state.result = result;
    state.finishedAt = Date.now();
    stopTimer();
    if (state.shared) return;
    const step = result === 'won' ? 1 : -1;
    ui.record(result === 'won', (state.finishedAt - state.startedAt) / 1000);
    options.level = Math.max(MIN_LEVEL, state.n + step);
    saveOptions();
  }

  // A cat on a square that isn't in the answer costs a life; the square becomes a red ✕.
  function wrongCat(idx) {
    setCell(idx, MARK);
    state.wrong.add(idx);
    state.lives--;
    if (state.lives > 0) {
      setStatus(`Not there! 🙀 ${state.lives} ${state.lives === 1 ? 'life' : 'lives'} left.`);
      render();
      return;
    }
    // Out of lives: show the answer.
    state.cats.forEach((c, r) => { state.cells[r * state.n + c] = CAT; });
    finish('lost');
    const back = state.shared ? ` Back to your Level ${options.level}.` : options.level < state.n ? ` Back to Level ${options.level}.` : ` Try Level ${options.level} again.`;
    setStatus(`Out of lives! 😿 Here's where the cats were.${back}`);
    render();
  }

  // We spot double-clicks ourselves: iPad browsers don't reliably send dblclick for a double-tap.
  const DOUBLE_TAP_MS = 400;
  let lastTap = { idx: -1, at: 0 };

  // Single click: toggle an "off-limits" mark. A second click on the same square soon after places a cat.
  // `at` is when the click happened, not when we got to it, so a slow device doesn't miss the second one.
  function onCellClick(idx, at) {
    if (lastTap.idx === idx && at - lastTap.at < DOUBLE_TAP_MS) {
      lastTap = { idx: -1, at: 0 };
      onCellDblClick(idx);
      return;
    }
    lastTap = { idx, at };
    toggleMark(idx, { click: true });
  }

  // Double click: place a cat (or take one away). Undo the mark the first click just toggled.
  function onCellDblClick(idx) {
    if (state.finishedAt || state.locked[idx]) return;
    const h = state.history;
    const last = h[h.length - 1];
    if (last && last.click && last.idx === idx) {
      state.cells[idx] = last.prev;
      h.pop();
    }
    toggleCat(idx);
  }

  function toggleMark(idx, extra) {
    if (state.finishedAt || state.locked[idx] || state.cells[idx] === CAT) return;
    setCell(idx, state.cells[idx] === MARK ? EMPTY : MARK, extra);
    afterChange();
  }

  function toggleCat(idx) {
    if (state.finishedAt || state.locked[idx]) return;
    if (state.cells[idx] === CAT) {
      setCell(idx, EMPTY);
    } else if (state.cats[Math.floor(idx / state.n)] !== idx % state.n) {
      wrongCat(idx);
      return;
    } else {
      setCell(idx, CAT);
      autoFill(true);
    }
    afterChange();
  }

  function undo() {
    if (!state || state.finishedAt) return;
    const last = state.history.pop();
    if (!last) { setStatus('Nothing to undo.'); return; }
    if (last.batch) {
      last.batch.forEach((i, k) => { state.cells[i] = last.prev ? last.prev[k] : EMPTY; });
      if (last.auto) { undo(); return; } // and the cat that caused it
      setStatus('');
      render();
      return;
    }
    state.cells[last.idx] = last.prev;
    if (last.hint) state.locked[last.idx] = false;
    state.wrong.delete(last.idx);
    setStatus('');
    render();
  }

  // The empty squares that placed cats rule out: their rows, columns, colours and the 8 around each.
  function ruledOut() {
    const { n, region, cells } = state;
    const cats = catList();
    return range(n * n).filter((i) => {
      const r = Math.floor(i / n), c = i % n;
      return cells[i] === EMPTY && cats.some((j) => {
        const rj = Math.floor(j / n), cj = j % n;
        return r === rj || c === cj || region[i] === region[j] || (Math.abs(r - rj) <= 1 && Math.abs(c - cj) <= 1);
      });
    });
  }

  // Put a ✕ on all of them.
  function fill() {
    if (state.finishedAt) return;
    if (!catList().length) { setStatus('Place a cat first, then Fill marks the squares it rules out.'); return; }
    markAll(ruledOut());
  }

  // The same without being asked, if Auto-fill is on. After a move (`withMove`) one Undo takes back
  // both; on a board you haven't touched yet it isn't a move at all.
  function autoFill(withMove) {
    if (!helperOn('autoFill') || catList().length === state.n) return;
    const batch = ruledOut();
    for (const i of batch) state.cells[i] = MARK;
    if (withMove && batch.length) state.history.push({ batch, auto: true });
  }

  // Puts a ✕ on whichever of these squares are empty, as a single move.
  function markAll(squares) {
    if (state.finishedAt) return;
    const filled = squares.filter((i) => state.cells[i] === EMPTY);
    for (const i of filled) state.cells[i] = MARK;
    if (filled.length) state.history.push({ batch: filled });
    setStatus(filled.length ? `Marked ${filled.length} square${filled.length === 1 ? '' : 's'} off-limits.` : 'Nothing new to mark.');
    render();
  }

  function hint() {
    if (state.finishedAt) return;
    const { n, cats } = state;
    // Clear a wrong cat first; otherwise reveal a missing one.
    const badCat = catList().find((i) => cats[Math.floor(i / n)] !== i % n);
    if (badCat !== undefined) {
      setCell(badCat, MARK);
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
    autoFill(true);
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
    autoFill(true); // the cats you were given still rule squares out
    setStatus('');
    render();
  }

  // The ✕s and cats you've put on one colour (not the cats you were given).
  const clearable = (g) => range(state.n * state.n).filter((i) =>
    state.region[i] === g && !state.locked[i] && state.cells[i] !== EMPTY);

  // Empties one colour. A single Undo brings it all back.
  function clearColor(g) {
    const batch = clearable(g);
    if (state.finishedAt || !batch.length) return;
    state.history.push({ batch, prev: batch.map((i) => state.cells[i]) });
    for (const i of batch) { state.cells[i] = EMPTY; state.wrong.delete(i); }
    setStatus('');
    render();
  }

  // The empty squares in line with idx that aren't its colour. They can all be ruled out once
  // you know that this row's (or column's) cat is on this colour.
  function othersInLine(idx, isRow) {
    const { n, region, cells } = state;
    const r = Math.floor(idx / n), c = idx % n;
    return range(n).map((k) => (isRow ? r * n + k : k * n + c))
      .filter((i) => region[i] !== region[idx] && cells[i] === EMPTY);
  }

  // The other way round: the empty squares of idx's colour outside its row (or column), for when
  // you know this colour's cat is in that line.
  function colorOutsideLine(idx, isRow) {
    const { n, region, cells } = state;
    const line = (i) => (isRow ? Math.floor(i / n) : i % n);
    return range(n * n).filter((i) => region[i] === region[idx] && line(i) !== line(idx) && cells[i] === EMPTY);
  }

  // ---------- square menu ----------

  // Opens on a right-click. iPads don't send one for a long press, so we time that ourselves.
  const LONG_PRESS_MS = 500;
  let menu = null, press = null, pressOpened = false;

  function closeMenu() {
    if (menu) menu.remove();
    menu = null;
    const cell = root.querySelector('.picked');
    if (cell) cell.classList.remove('picked');
  }

  function openMenu(idx, x, y) {
    closeMenu();
    if (state.finishedAt) return;
    const g = state.region[idx];
    // A modal <dialog> covers the page, so a tap outside only closes the menu.
    const box = menu = document.createElement('dialog');
    box.className = 'meow-menu';
    box.setAttribute('aria-label', 'Square menu');
    const addItem = (label, enabled, run, icon) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.innerHTML = `<span class="meow-swatch"></span>${label}`;
      if (icon) item.firstChild.textContent = icon;
      else item.firstChild.style.background = colorOf(g);
      item.disabled = !enabled;
      item.addEventListener('click', () => { closeMenu(); run(); });
      box.appendChild(item);
    };
    // The same as a tap and a double-tap.
    const v = state.cells[idx], locked = state.locked[idx];
    addItem(v === MARK ? 'Unmark' : 'Mark', !locked && v !== CAT, () => toggleMark(idx), '✕');
    addItem(v === CAT ? 'Remove cat' : 'Cat', !locked, () => toggleCat(idx), '🐱');
    for (const [label, squares] of [
      ['Mark row except for this color', othersInLine(idx, true)],
      ['Mark column except for this color', othersInLine(idx, false)],
      ['Mark color except for row', colorOutsideLine(idx, true)],
      ['Mark color except for column', colorOutsideLine(idx, false)],
    ]) addItem(label, squares.length && !options.joey, () => markAll(squares));
    addItem('Clear this color', clearable(g).length, () => clearColor(g));
    root.querySelectorAll('.meow-cell')[idx].classList.add('picked'); // shows which row and column
    // The finger that opened the menu may lift over it: only a fresh press (or the keyboard) counts.
    let fresh = false;
    box.addEventListener('pointerdown', () => { fresh = true; });
    box.addEventListener('click', (e) => { if (!fresh && e.detail) e.stopPropagation(); }, true);
    box.addEventListener('keydown', (e) => e.stopPropagation()); // no game shortcuts meanwhile
    box.addEventListener('click', (e) => { if (e.target === box) closeMenu(); });
    box.addEventListener('contextmenu', (e) => { e.preventDefault(); if (e.target === box) closeMenu(); });
    box.addEventListener('close', () => { if (menu === box) closeMenu(); });
    document.body.appendChild(box);
    box.showModal();
    box.style.left = Math.max(8, Math.min(x, innerWidth - box.offsetWidth - 8)) + 'px';
    box.style.top = Math.max(8, Math.min(y, innerHeight - box.offsetHeight - 8)) + 'px';
  }

  function cancelPress() {
    if (press) clearTimeout(press.timer);
    press = null;
  }

  function watchPress(grid) {
    const cellAt = (e) => [...grid.children].indexOf(e.target.closest('.meow-cell'));
    grid.addEventListener('click', (e) => {
      const idx = cellAt(e);
      if (idx >= 0) onCellClick(idx, e.timeStamp);
    });
    grid.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      cancelPress();
      const idx = cellAt(e);
      if (idx >= 0 && !menu) openMenu(idx, e.clientX, e.clientY);
    });
    grid.addEventListener('pointerdown', (e) => {
      cancelPress();
      pressOpened = false;
      const idx = cellAt(e);
      if (e.pointerType === 'mouse' || !e.isPrimary || idx < 0) return;
      const { clientX: x, clientY: y } = e;
      press = { x, y, timer: setTimeout(() => {
        press = null;
        pressOpened = true;
        openMenu(idx, x, y);
      }, LONG_PRESS_MS) };
    });
    grid.addEventListener('pointermove', (e) => {
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancelPress();
    });
    for (const type of ['pointerup', 'pointercancel']) grid.addEventListener(type, cancelPress);
    // Lifting the finger after a long press can still send a click: don't let it mark the square.
    grid.addEventListener('click', (e) => {
      if (pressOpened) { pressOpened = false; e.stopPropagation(); }
    }, true);
  }

  // ---------- timer ----------

  function stopTimer() {
    if (timerId) { clearInterval(timerId); timerId = null; }
  }

  function startTimer() {
    stopTimer();
    timerId = setInterval(() => {
      ui.refresh();
      saveGame();
    }, 1000);
  }

  // ---------- rendering ----------

  // The empty squares that must be cats: the last one open in a row, column or colour that has
  // no cat yet. A square is open if it has no ✕ and no placed cat rules it out, filled in or not.
  // If a misplaced ✕ makes the wrong square look like the last one, it isn't included.
  function obviousCats() {
    const { n, region, cells, cats } = state;
    const placed = catList();
    const lines = (i) => [Math.floor(i / n), n + (i % n), 2 * n + region[i]]; // its row, column and colour
    const done = new Set(placed.flatMap(lines));
    const near = new Set();
    for (const i of placed) for (const dr of [-1, 1]) for (const dc of [-1, 1]) {
      const r = Math.floor(i / n) + dr, c = i % n + dc;
      if (r >= 0 && r < n && c >= 0 && c < n) near.add(r * n + c);
    }
    const open = range(n * n).filter((i) => cells[i] === EMPTY && !near.has(i) && !lines(i).some((u) => done.has(u)));
    const count = new Array(3 * n).fill(0);
    for (const i of open) for (const u of lines(i)) count[u]++;
    return new Set(open.filter((i) => cats[Math.floor(i / n)] === i % n && lines(i).some((u) => count[u] === 1)));
  }

  // Blanks puts green borders on the squares still empty, and Obvious turns the ones that must be
  // cats yellow, while there's a puzzle to solve.
  // Joey mode turns them off, but your choices are kept for when you leave it.
  const helperOn = (key) => options[key] && !options.joey;

  function showHelpers(grid) {
    grid.classList.toggle('show-blanks', helperOn('highlightBlanks') && !state.finishedAt);
    grid.classList.toggle('show-obvious', helperOn('highlightObvious') && !state.finishedAt);
  }

  function buildGrid() {
    const { n } = state;
    const grid = document.createElement('div');
    grid.style.gridTemplateColumns = `repeat(${n}, var(--meow-cell))`;
    for (let idx = 0; idx < n * n; idx++) grid.appendChild(document.createElement('div'));
    watchPress(grid);
    return grid;
  }

  // Brings the squares up to date, touching only those that changed: a big board has thousands.
  function paintGrid(grid) {
    const { n, region } = state;
    grid.className = 'meow-grid' + (state.result === 'lost' ? ' lost' : '') + (options.joey ? ' joey' : '');
    const bad = conflicts(), obvious = obviousCats();
    let cell = grid.firstChild;
    for (let idx = 0; idx < n * n; idx++, cell = cell.nextSibling) {
      const r = Math.floor(idx / n), c = idx % n;
      const v = state.cells[idx];
      let cls = 'meow-cell';
      if (c < n - 1 && region[idx + 1] !== region[idx]) cls += ' wall-right';
      if (r < n - 1 && region[idx + n] !== region[idx]) cls += ' wall-bottom';
      if (state.locked[idx]) cls += ' given';
      if (bad.has(idx) || state.wrong.has(idx)) cls += ' conflict';
      if (v === EMPTY) cls += ' blank';
      if (obvious.has(idx)) cls += ' obvious';
      const color = colorOf(region[idx]);
      if (cell.shownClass !== cls) cell.className = cell.shownClass = cls;
      if (cell.shownColor !== color) cell.style.background = cell.shownColor = color;
      if (cell.shownValue !== v) {
        cell.shownValue = v;
        cell.innerHTML = v === CAT ? '<span class="meow-cat">🐱</span>' : v === MARK ? '<span class="meow-mark">✕</span>' : '';
      }
    }
    showHelpers(grid);
  }

  let shownRegion = null; // the puzzle the grid on screen was built for

  function render() {
    closeMenu();
    cancelPress();
    saveGame();
    const grid = root.querySelector('.meow-grid');
    if (grid && shownRegion === state.region) {
      paintGrid(grid);
    } else {
      shownRegion = state.region;
      const fresh = buildGrid();
      paintGrid(fresh);
      const board = document.createElement('div');
      board.className = 'meow-board';
      board.appendChild(fresh);
      root.replaceChildren(board);
      layout();
    }
    ui.refresh();
  }

  // The whole grid fits the screen, unless that would make the squares too small to tap.
  function layout() {
    const grid = root.querySelector('.meow-grid');
    if (!grid) return;
    const n = state.n;
    const css = getComputedStyle(root), border = grid.offsetWidth - grid.clientWidth;
    const W = root.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - border;
    const H = root.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom) - border;
    const cell = Math.min(72, Math.max(16, W / n), Math.max(24, H / n));
    grid.style.setProperty('--meow-cell', Math.floor(cell) + 'px');
  }

  // ---------- engine API ----------

  function newGame() {
    closeMenu();
    cancelPress();
    stopTimer();
    setStatus(`Level ${options.level}: herding ${options.level} cats… 🐈`);
    root.innerHTML = '<div class="meow-loading">🐾 Making a new puzzle…</div>';
    // Let the browser paint the message before the (possibly slow) generation runs.
    clearTimeout(makingId);
    makingId = setTimeout(() => {
      state = newState();
      autoFill();
      if (!active) { pausedAt = Date.now(); saveGame(); return; } // user switched to another game meanwhile
      setStatus('');
      render();
      startTimer();
    }, 30);
  }

  function start(container, shell) {
    root = container;
    ui = shell;
    active = true;
    if (!observer) observer = new ResizeObserver(layout);
    observer.observe(root);
    if (state && pausedAt) state.startedAt += Date.now() - pausedAt; // the clock stops while you're away
    pausedAt = 0;
    if (!state) {
      state = loadGame();
      if (state) setStatus(`Welcome back! Picking up Level ${state.n} where you left off. 🐾`);
    }
    if (state) {
      render();
      if (!state.finishedAt) startTimer();
    } else {
      newGame();
    }
  }

  function stop() {
    active = false;
    closeMenu();
    cancelPress();
    stopTimer();
    saveGame();
    if (state && !state.finishedAt) pausedAt = Date.now();
    if (observer) observer.disconnect();
  }

  const playing = () => !!state && !state.finishedAt;

  return {
    start, stop, newGame, undo, hint, readLink,
    isShared: () => !!state && state.shared,
    canUndo: () => playing() && state.history.length > 0,
    canHint: () => playing() && !options.joey, // Joey mode is played without help
    inProgress: () => playing() && state.history.length > 0,
    info: () => (state ? [
      ['Level', state.n],
      ['Lives', '❤️'.repeat(state.lives) + '🤍'.repeat(LIVES - state.lives)],
      ['Cats', `${catList().length}/${state.n}`],
      ['Time', formatTime(((state.finishedAt || Date.now()) - state.startedAt) / 1000)],
    ] : []),
    actions: () => (!state ? [] : state.finishedAt
      ? [{ label: `${state.result === 'won' ? '▶' : '↻'} Level ${options.level}`, run: newGame, primary: true }]
      : [
        { label: '✔ Check', run: check, disabled: options.joey },
        { label: '✕ Fill', run: fill, disabled: options.joey },
        { label: '🧽 Clear', run: clearBoard },
        { label: '🔗 Share', run: share },
      ]),
    options: {
      schema: [
        { key: 'highlightBlanks', label: 'Blanks', desc: 'Puts a green border on every empty square.' },
        { key: 'highlightObvious', label: 'Obvious', desc: 'Turns a square bright yellow when it must be a cat.' },
        { key: 'autoFill', label: 'Auto-fill', desc: 'Puts a ✕ on the squares a cat rules out as soon as it\'s placed.' },
        { key: 'joey', label: 'Joey', desc: 'Hides all the lines on the board, softens the colors, and turns off Hint, Check, Fill, Blanks, Obvious, Auto-fill and the Mark row, column and color options.' },
      ],
      get: () => options,
      set: (key, value) => {
        options[key] = value;
        saveOptions();
        if (!root.querySelector('.meow-grid')) return;
        // Switched on, or back on after Joey: catch up with the cats already there.
        if (playing() && helperOn('autoFill') && (key === 'autoFill' || key === 'joey') && ruledOut().length) fill();
        else render();
      },
    },
    help: [
      'Place one cat in every row, every column and every color. Cats can\'t touch, not even corner to corner.',
      'Tap a square to mark it off-limits (✕). Double-tap to place a cat.',
      'Right-click a square, or press and hold it, for its menu. Mark and Cat do the same as a tap and a double-tap. Know which color holds a row\'s or column\'s cat? Mark the rest of that line off-limits. Know which row or column holds a color\'s cat? Mark the rest of that color. You can also clear everything you put on a color.',
      'In Options, tick Blanks to put a green border on every empty square.',
      'In Options, tick Obvious to turn a square bright yellow when it must be a cat: it\'s the last one open in its row, column or color.',
      'In Options, tick Auto-fill to put a ✕ on every square a cat rules out as soon as you place it. The Fill button does the same whenever you tap it.',
      'Share makes a link that opens this game, with the ✕s and cats placed so far, for someone else. Games opened from a link don\'t change your level or record.',
      'Three cats in the wrong spot and you drop a level. Each level is a bigger grid, and there is no last level.',
    ],
  };
})();
