const FancyHearts = (() => {
  const HUMAN = 0;
  const PLAYERS = [
    { name: 'You', seat: 'bottom', color: '#e0b84b', avatar: '★' },
    { name: 'Rosie', seat: 'left', color: '#d9534f', avatar: 'R' },
    { name: 'Duke', seat: 'top', color: '#5b8def', avatar: 'D' },
    { name: 'Pearl', seat: 'right', color: '#9b6bd6', avatar: 'P' },
  ];
  const PASS_NAMES = ['Left', 'Right', 'Across', 'Hold'];
  const PASS_ARROWS = ['←', '→', '↑', '•'];
  // Display order alternates colors: clubs, diamonds, spades, hearts.
  const SUIT_ORDER = ['♣', '♦', '♠', '♥'];
  const SUIT_NAMES = { '♣': 'clubs', '♦': 'diamonds', '♠': 'spades', '♥': 'hearts' };
  // Where cards fly in from / sweep away to, relative to the trick area.
  const SEAT_OFFSETS = {
    bottom: [0, 260],
    top: [0, -260],
    left: [-330, 0],
    right: [330, 0],
  };
  const SPEEDS = { slow: 1.6, normal: 1, fast: 0.5 };
  const BASE_DELAYS = { play: 650, trick: 850, sweep: 450 };
  const OPTIONS_KEY = 'fancyHearts.options';
  const DEFAULT_OPTIONS = { firstTrickHearts: false, tournament: false, target: 100, speed: 'normal' };

  let root, statusEl, state, options;
  const timers = new Set();

  // ---------- helpers ----------

  function loadOptions() {
    try {
      const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) || '{}');
      return { ...DEFAULT_OPTIONS, ...saved };
    } catch (e) {
      return { ...DEFAULT_OPTIONS };
    }
  }

  function saveOptions() {
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
    } catch (e) {
      /* storage unavailable: options last for this visit only */
    }
  }

  function later(fn, kind) {
    const ms = BASE_DELAYS[kind] * (SPEEDS[options.speed] || 1);
    const t = setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  }

  function clearTimers() {
    timers.forEach(clearTimeout);
    timers.clear();
  }

  function setStatus(msg) {
    statusEl.textContent = msg || '';
  }

  function trickRank(card) {
    return card.value === 1 ? 14 : card.value;
  }

  function isQS(card) {
    return card.suit === '♠' && card.rank === 'Q';
  }

  function isPoint(card) {
    return card.suit === '♥' || isQS(card);
  }

  function cardPoints(card) {
    return card.suit === '♥' ? 1 : isQS(card) ? 13 : 0;
  }

  function cardKey(card) {
    return card.suit + card.rank;
  }

  function cardName(card) {
    return `${card.rank}${card.suit}`;
  }

  function sortHand(hand) {
    hand.sort((a, b) =>
      a.suit === b.suit ? trickRank(a) - trickRank(b) : SUIT_ORDER.indexOf(a.suit) - SUIT_ORDER.indexOf(b.suit)
    );
  }

  function passType(round) {
    return options.tournament ? round % 3 : round % 4;
  }

  function passTarget(player, round) {
    const t = passType(round);
    if (t === 0) return (player + 1) % 4;
    if (t === 1) return (player + 3) % 4;
    if (t === 2) return (player + 2) % 4;
    return player;
  }

  function seen(suit, rank) {
    return state.playedKeys.includes(suit + rank);
  }

  function highest(cards) {
    return cards.reduce((m, c) => (trickRank(c) > trickRank(m) ? c : m), cards[0]);
  }

  function lowest(cards) {
    return cards.reduce((m, c) => (trickRank(c) < trickRank(m) ? c : m), cards[0]);
  }

  function trickWinner(trick) {
    const led = trick[0].card.suit;
    let win = trick[0];
    for (const e of trick) {
      if (e.card.suit === led && trickRank(e.card) > trickRank(win.card)) win = e;
    }
    return win;
  }

  // ---------- match / hand flow ----------

  function newMatch() {
    return {
      scores: [0, 0, 0, 0],
      history: [],
      round: 0,
      phase: 'passing',
      hands: [[], [], [], []],
      passSelection: [],
      received: [],
      currentTrick: [],
      trickNumber: 0,
      currentPlayer: 0,
      heartsBroken: false,
      handPoints: [0, 0, 0, 0],
      tricksWon: [0, 0, 0, 0],
      playedKeys: [],
      lastTrick: null,
      justPlayed: null,
      sweepTo: null,
      hintId: null,
      overlay: null,
    };
  }

  function dealHand() {
    const deck = shuffle(makeDeck(SUITS)).map((c) => ({ ...c, faceUp: true }));
    const hands = [[], [], [], []];
    deck.forEach((card, i) => hands[i % 4].push(card));
    hands.forEach(sortHand);
    Object.assign(state, {
      hands,
      passSelection: [],
      received: [],
      currentTrick: [],
      trickNumber: 0,
      heartsBroken: false,
      handPoints: [0, 0, 0, 0],
      tricksWon: [0, 0, 0, 0],
      playedKeys: [],
      lastTrick: null,
      justPlayed: null,
      sweepTo: null,
      hintId: null,
      overlay: null,
    });
    if (passType(state.round) === 3) {
      state.phase = 'playing';
      setStatus('Hold hand — no passing this time.');
      beginPlay(true);
    } else {
      state.phase = 'passing';
      setStatus(`Choose 3 cards to pass ${PASS_NAMES[passType(state.round)].toLowerCase()}.`);
      render();
    }
  }

  function aiChoosePass(hand) {
    const count = (s) => hand.filter((c) => c.suit === s).length;
    const spades = count('♠');
    const hasQ = hand.some(isQS);
    const danger = (c) => {
      const r = trickRank(c);
      if (isQS(c)) return spades >= 5 ? 20 : 100;
      if (c.suit === '♠' && r > 12) return hasQ ? 95 : spades >= 5 ? 10 : 80;
      if (c.suit === '♥') return 40 + r;
      return r + (count(c.suit) <= 2 ? 25 : 0);
    };
    return hand
      .slice()
      .sort((a, b) => danger(b) - danger(a))
      .slice(0, 3);
  }

  function executePasses() {
    const outgoing = state.hands.map((hand, i) => (i === HUMAN ? state.passSelection.slice() : aiChoosePass(hand)));
    for (let i = 0; i < 4; i++) {
      const ids = new Set(outgoing[i].map((c) => c.id));
      state.hands[i] = state.hands[i].filter((c) => !ids.has(c.id));
    }
    for (let i = 0; i < 4; i++) {
      const target = passTarget(i, state.round);
      state.hands[target].push(...outgoing[i]);
      if (target === HUMAN) state.received = outgoing[i].map((c) => c.id);
    }
    state.hands.forEach(sortHand);
    state.passSelection = [];
    state.phase = 'playing';
    const giver = [0, 1, 2, 3].find((i) => passTarget(i, state.round) === HUMAN);
    setStatus(`${PLAYERS[giver].name} passed you ${state.hands[HUMAN].filter((c) => state.received.includes(c.id)).map(cardName).join(', ')}.`);
    beginPlay(true);
  }

  function beginPlay(keepStatus) {
    const leader = state.hands.findIndex((h) => h.some((c) => c.suit === '♣' && c.rank === '2'));
    state.currentPlayer = leader;
    if (!keepStatus) setStatus('');
    render();
    scheduleTurn(keepStatus);
  }

  function legalPlays(p) {
    const hand = state.hands[p];
    const trick = state.currentTrick;
    if (!trick.length) {
      if (state.trickNumber === 0) {
        const two = hand.filter((c) => c.suit === '♣' && c.rank === '2');
        if (two.length) return two;
      }
      if (!state.heartsBroken) {
        const nonHearts = hand.filter((c) => c.suit !== '♥');
        // Tournament: someone holding only hearts + Q♠ may lead a heart instead.
        if (nonHearts.length && !(options.tournament && nonHearts.every(isQS))) return nonHearts;
      }
      return hand.slice();
    }
    const led = trick[0].card.suit;
    const follow = hand.filter((c) => c.suit === led);
    if (follow.length) return follow;
    if (state.trickNumber === 0) {
      const noQueen = hand.filter((c) => !isQS(c));
      if (options.firstTrickHearts) return noQueen.length ? noQueen : hand.slice();
      const safe = hand.filter((c) => !isPoint(c));
      if (safe.length) return safe;
      if (noQueen.length) return noQueen;
    }
    return hand.slice();
  }

  function aiChooseCard(p) {
    const opts = legalPlays(p);
    if (opts.length === 1) return opts[0];
    const hand = state.hands[p];
    const trick = state.currentTrick;
    const hasQ = hand.some(isQS);
    const queenLoose = !hasQ && !seen('♠', 'Q');
    const suitCount = (s) => hand.filter((c) => c.suit === s).length;

    if (!trick.length) {
      // Try to flush out the queen with low spades if we are safe in spades.
      const highSpade = hand.some((c) => c.suit === '♠' && trickRank(c) > 12);
      const lowSpades = opts.filter((c) => c.suit === '♠' && trickRank(c) < 12);
      if (queenLoose && !highSpade && lowSpades.length) return lowest(lowSpades);
      const score = (c) => {
        let s = trickRank(c);
        if (isQS(c)) s += 100;
        if (c.suit === '♥') s += 15;
        if (c.suit === '♠' && (hasQ || highSpade)) s += 30;
        s -= (6 - Math.min(suitCount(c.suit), 6)) * 0.8;
        return s;
      };
      return opts.reduce((best, c) => (score(c) < score(best) ? c : best), opts[0]);
    }

    const led = trick[0].card.suit;
    const winning = trickWinner(trick).card;
    const pointsSoFar = trick.reduce((s, e) => s + cardPoints(e.card), 0);
    const isLast = trick.length === 3;
    const followers = opts.filter((c) => c.suit === led);

    if (followers.length) {
      const queen = followers.find(isQS);
      if (queen && trickRank(winning) > 12) return queen;
      const under = followers.filter((c) => trickRank(c) < trickRank(winning));
      const safeUnder = under.filter((c) => !isQS(c));
      if (safeUnder.length) return highest(safeUnder);
      if (under.length) return highest(under);
      const nonQ = followers.filter((c) => !isQS(c));
      const pool = nonQ.length ? nonQ : followers;
      if (isLast && pointsSoFar === 0) return highest(pool);
      if (led === '♠' && queenLoose) {
        const belowQ = pool.filter((c) => trickRank(c) < 12);
        if (belowQ.length) return highest(belowQ);
      }
      return lowest(pool);
    }

    // Void in the led suit: discard.
    const queen = opts.find(isQS);
    if (queen) return queen;
    if (queenLoose) {
      const bigSpade = opts.filter((c) => c.suit === '♠' && trickRank(c) > 12);
      if (bigSpade.length) return highest(bigSpade);
    }
    const hearts = opts.filter((c) => c.suit === '♥');
    if (hearts.length) return highest(hearts);
    const dumpScore = (c) => trickRank(c) + (13 - suitCount(c.suit)) * 0.6;
    return opts.reduce((best, c) => (dumpScore(c) > dumpScore(best) ? c : best), opts[0]);
  }

  function playCard(p, card) {
    state.hands[p] = state.hands[p].filter((c) => c.id !== card.id);
    state.currentTrick.push({ player: p, card });
    state.playedKeys.push(cardKey(card));
    if (isPoint(card) && !state.heartsBroken) {
      state.heartsBroken = true;
      setStatus(isQS(card) ? `${PLAYERS[p].name} dropped the Queen of Spades! Hearts are broken.` : 'Hearts are broken!');
    }
    state.justPlayed = card.id;
    state.hintId = null;
    if (p === HUMAN) state.received = [];

    if (state.currentTrick.length === 4) {
      render();
      state.justPlayed = null;
      later(collectTrick, 'trick');
      return;
    }
    state.currentPlayer = (p + 1) % 4;
    render();
    state.justPlayed = null;
    scheduleTurn();
  }

  function collectTrick() {
    state.sweepTo = trickWinner(state.currentTrick).player;
    render();
    later(finishTrick, 'sweep');
  }

  function finishTrick() {
    const w = trickWinner(state.currentTrick).player;
    const pts = state.currentTrick.reduce((s, e) => s + cardPoints(e.card), 0);
    state.handPoints[w] += pts;
    state.tricksWon[w] += 1;
    state.lastTrick = { cards: state.currentTrick, winner: w, points: pts };
    state.currentTrick = [];
    state.sweepTo = null;
    state.trickNumber += 1;
    state.currentPlayer = w;
    if (state.trickNumber === 13) {
      finishHand();
      return;
    }
    if (pts > 0) setStatus(`${PLAYERS[w].name} took ${pts} point${pts === 1 ? '' : 's'}.`);
    render();
    scheduleTurn(pts > 0);
  }

  function finishHand() {
    const scores = state.scores;
    let delta = state.handPoints.slice();
    let note = '';
    const sun = state.tricksWon.findIndex((t) => t === 13);
    const moon = state.handPoints.findIndex((pt) => pt === 26);
    const shooter = sun >= 0 ? sun : moon;
    if (shooter >= 0) {
      const n = sun >= 0 ? 39 : 26;
      const feat = sun >= 0 ? 'shot the sun' : 'shot the moon';
      const proposed = scores.map((s, i) => s + (i === shooter ? 0 : n));
      const othersMin = Math.min(...proposed.filter((_, i) => i !== shooter));
      if (proposed[shooter] <= othersMin) {
        delta = scores.map((_, i) => (i === shooter ? 0 : n));
        note = `${PLAYERS[shooter].name} ${feat}! Everyone else +${n}.`;
      } else {
        delta = scores.map((_, i) => (i === shooter ? -n : 0));
        note = `${PLAYERS[shooter].name} ${feat}! ${shooter === HUMAN ? 'You take' : `${PLAYERS[shooter].name} takes`} −${n}.`;
      }
    }
    for (let i = 0; i < 4; i++) scores[i] += delta[i];
    state.history.push({ delta, note });

    if (scores.some((s) => s >= options.target)) {
      state.phase = 'game-over';
      const min = Math.min(...scores);
      const winners = PLAYERS.filter((_, i) => scores[i] === min).map((p) => p.name);
      const youWon = scores[HUMAN] === min;
      setStatus(
        `${note ? note + ' ' : ''}Game over — ${youWon && winners.length === 1 ? 'you win!' : `${winners.join(' & ')} win${winners.length === 1 && !youWon ? 's' : ''}.`}`
      );
    } else {
      state.phase = 'hand-over';
      setStatus(note || 'Hand complete.');
    }
    state.overlay = 'scores';
    render();
  }

  function nextHand() {
    state.round += 1;
    dealHand();
  }

  function scheduleTurn(keepStatus) {
    if (state.phase !== 'playing') return;
    if (state.currentPlayer === HUMAN) {
      if (!keepStatus) setStatus(turnHint());
      return;
    }
    if (!keepStatus) setStatus(`${PLAYERS[state.currentPlayer].name} is thinking…`);
    later(() => {
      const p = state.currentPlayer;
      playCard(p, aiChooseCard(p));
    }, 'play');
  }

  function turnHint() {
    if (!state.currentTrick.length) return state.trickNumber === 0 ? 'Lead the 2♣ to start.' : 'Your lead.';
    return 'Your turn.';
  }

  function illegalReason(card) {
    const trick = state.currentTrick;
    if (!trick.length) {
      if (state.trickNumber === 0) return 'The 2♣ must lead the first trick.';
      return "Hearts haven't been broken yet — lead another suit.";
    }
    const led = trick[0].card.suit;
    if (card.suit !== led) {
      if (state.hands[HUMAN].some((c) => c.suit === led)) return `You must follow suit — play ${SUIT_NAMES[led]}.`;
      if (isQS(card)) return "The Queen of Spades can't be played on the first trick.";
      return 'No point cards on the first trick.';
    }
    return "You can't play that card now.";
  }

  // ---------- input ----------

  function busy() {
    return state.currentTrick.length === 4 || state.sweepTo !== null;
  }

  function onHumanCard(card) {
    if (state.phase === 'passing') {
      const i = state.passSelection.findIndex((c) => c.id === card.id);
      if (i >= 0) state.passSelection.splice(i, 1);
      else if (state.passSelection.length < 3) state.passSelection.push(card);
      render();
      return;
    }
    if (state.phase !== 'playing' || state.currentPlayer !== HUMAN || busy()) return;
    if (!legalPlays(HUMAN).some((c) => c.id === card.id)) {
      setStatus(illegalReason(card));
      return;
    }
    setStatus('');
    playCard(HUMAN, card);
  }

  function confirmPass() {
    if (state.passSelection.length !== 3) return;
    executePasses();
  }

  function showHint() {
    if (state.phase === 'passing') {
      const picks = aiChoosePass(state.hands[HUMAN]);
      state.passSelection = picks;
      setStatus(`Suggested pass: ${picks.map(cardName).join(', ')}.`);
      render();
      return;
    }
    if (state.phase !== 'playing' || state.currentPlayer !== HUMAN || busy()) {
      setStatus('Wait for your turn to get a hint.');
      return;
    }
    const pick = aiChooseCard(HUMAN);
    state.hintId = pick.id;
    setStatus(`Hint: try the ${cardName(pick)}.`);
    render();
  }

  function openOverlay(name) {
    state.overlay = state.overlay === name ? null : name;
    render();
  }

  // ---------- rendering ----------

  function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function button(label, onClick, className) {
    const b = el('button', className || 'fh-btn', label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function render() {
    root.innerHTML = '';
    const wrap = el('div', 'fh-wrap');
    const table = el('div', 'fh-table');
    const felt = el('div', 'fh-felt');

    // Hand / pass badge
    const badge = el('div', 'fh-badge');
    const pt = passType(state.round);
    badge.appendChild(el('span', 'fh-badge-hand', `Hand ${state.round + 1}`));
    badge.appendChild(el('span', 'fh-badge-pass', `${PASS_ARROWS[pt]} ${PASS_NAMES[pt]}`));
    const broken = el('span', 'fh-broken' + (state.heartsBroken ? ' on' : ''), '♥');
    broken.title = state.heartsBroken ? 'Hearts are broken' : 'Hearts not broken yet';
    badge.appendChild(broken);
    felt.appendChild(badge);

    // Toolbar
    const tools = el('div', 'fh-tools');
    tools.appendChild(button('💡 Hint', showHint));
    const lastBtn = button('↺ Last Trick', () => openOverlay('last'));
    lastBtn.disabled = !state.lastTrick;
    tools.appendChild(lastBtn);
    tools.appendChild(button('📋 Scores', () => openOverlay('scores')));
    tools.appendChild(button('⚙ Options', () => openOverlay('options')));
    felt.appendChild(tools);

    for (let p = 1; p < 4; p++) felt.appendChild(opponentSeat(p));
    felt.appendChild(seatInfo(HUMAN, 'fh-you'));
    felt.appendChild(trickArea());

    table.appendChild(felt);
    table.appendChild(humanHand());
    wrap.appendChild(table);

    if (state.overlay === 'scores') wrap.appendChild(scoresOverlay());
    if (state.overlay === 'last' && state.lastTrick) wrap.appendChild(lastTrickOverlay());
    if (state.overlay === 'options') wrap.appendChild(optionsOverlay());

    root.appendChild(wrap);
  }

  function seatInfo(p, extraClass) {
    const info = el('div', 'fh-info' + (extraClass ? ' ' + extraClass : ''));
    if (state.phase === 'playing' && state.currentPlayer === p && !busy()) info.classList.add('active');
    const av = el('div', 'fh-avatar', PLAYERS[p].avatar);
    av.style.background = PLAYERS[p].color;
    info.appendChild(av);
    const txt = el('div', 'fh-info-text');
    txt.appendChild(el('div', 'fh-name', PLAYERS[p].name));
    const score = el('div', 'fh-score');
    score.innerHTML = `<b>${state.handPoints[p]}</b> <span>/</span> ${state.scores[p]}`;
    score.title = 'Points this hand / game total';
    txt.appendChild(score);
    info.appendChild(txt);
    return info;
  }

  function opponentSeat(p) {
    const seat = el('div', `fh-seat fh-seat-${PLAYERS[p].seat}`);
    seat.appendChild(seatInfo(p));
    const backs = el('div', 'fh-backs');
    const n = state.hands[p].length;
    for (let i = 0; i < n; i++) backs.appendChild(el('div', 'fh-back'));
    seat.appendChild(backs);
    return seat;
  }

  function trickArea() {
    const area = el('div', 'fh-trick');
    if (state.phase === 'passing') {
      area.appendChild(passPanel());
      return area;
    }
    state.currentTrick.forEach((entry) => {
      const seatName = PLAYERS[entry.player].seat;
      const c = cardEl(entry.card, false);
      c.classList.add('fh-tc', `fh-tc-${seatName}`);
      if (entry.card.id === state.justPlayed) {
        const [dx, dy] = SEAT_OFFSETS[seatName];
        c.style.setProperty('--dx', dx + 'px');
        c.style.setProperty('--dy', dy + 'px');
        c.classList.add('fh-enter');
      }
      if (state.sweepTo !== null) {
        const [sx, sy] = SEAT_OFFSETS[PLAYERS[state.sweepTo].seat];
        c.style.setProperty('--sx', sx + 'px');
        c.style.setProperty('--sy', sy + 'px');
        c.classList.add('fh-sweep');
      }
      area.appendChild(c);
    });
    if (state.currentTrick.length === 4 && state.sweepTo === null) {
      const w = trickWinner(state.currentTrick).player;
      area.appendChild(el('div', `fh-wins fh-wins-${PLAYERS[w].seat}`, `${PLAYERS[w].name} ${w === HUMAN ? 'win' : 'wins'}`));
    }
    return area;
  }

  function passPanel() {
    const pt = passType(state.round);
    const target = passTarget(HUMAN, state.round);
    const panel = el('div', 'fh-pass');
    panel.appendChild(el('div', `fh-pass-arrow fh-pass-${PASS_NAMES[pt].toLowerCase()}`, PASS_ARROWS[pt]));
    panel.appendChild(el('div', 'fh-pass-title', `Pass 3 cards to ${PLAYERS[target].name}`));
    panel.appendChild(el('div', 'fh-pass-count', `${state.passSelection.length} of 3 chosen`));
    const b = button('Pass Cards', confirmPass, 'fh-btn fh-btn-gold');
    b.disabled = state.passSelection.length !== 3;
    panel.appendChild(b);
    return panel;
  }

  function humanHand() {
    const hand = state.hands[HUMAN];
    const wrap = el('div', 'fh-hand');
    const yourTurn = state.phase === 'playing' && state.currentPlayer === HUMAN && !busy();
    const legal = yourTurn ? legalPlays(HUMAN) : [];
    const n = hand.length;
    hand.forEach((card, i) => {
      const selected = state.phase === 'passing' && state.passSelection.some((c) => c.id === card.id);
      const c = cardEl(card, selected);
      const offset = i - (n - 1) / 2;
      c.style.setProperty('--rot', offset * 2.4 + 'deg');
      c.style.setProperty('--y', Math.round(offset * offset * 0.9) + 'px');
      c.style.zIndex = i + 1;
      const playable = state.phase === 'passing' || legal.some((x) => x.id === card.id);
      if (playable) c.classList.add('playable');
      else if (state.phase === 'playing') c.classList.add('dim');
      if (state.received.includes(card.id)) c.classList.add('received');
      if (state.hintId === card.id) c.classList.add('hint');
      c.addEventListener('click', () => onHumanCard(card));
      wrap.appendChild(c);
    });
    return wrap;
  }

  function overlayShell(title) {
    const ov = el('div', 'fh-overlay');
    const box = el('div', 'fh-modal');
    box.appendChild(el('h2', null, title));
    ov.appendChild(box);
    ov.addEventListener('click', (e) => {
      if (e.target === ov && (state.phase === 'playing' || state.phase === 'passing')) {
        state.overlay = null;
        render();
      }
    });
    return [ov, box];
  }

  function scoresOverlay() {
    const over = state.phase === 'game-over';
    const [ov, box] = overlayShell(over ? 'Final Scores' : state.phase === 'hand-over' ? 'Hand Complete' : 'Score Sheet');
    const tbl = el('table', 'fh-scoretable');
    const head = el('tr');
    head.appendChild(el('th', null, 'Hand'));
    PLAYERS.forEach((p) => head.appendChild(el('th', null, p.name)));
    tbl.appendChild(head);
    state.history.forEach((h, i) => {
      const tr = el('tr');
      tr.appendChild(el('td', null, String(i + 1)));
      h.delta.forEach((d) => tr.appendChild(el('td', d < 0 ? 'neg' : d === 0 ? 'zero' : null, d > 0 ? `+${d}` : String(d))));
      tbl.appendChild(tr);
      if (h.note) {
        const nr = el('tr', 'fh-note-row');
        const td = el('td', null, '🌙 ' + h.note);
        td.colSpan = 5;
        nr.appendChild(td);
        tbl.appendChild(nr);
      }
    });
    const min = Math.min(...state.scores);
    const total = el('tr', 'fh-total');
    total.appendChild(el('td', null, 'Total'));
    state.scores.forEach((s) => total.appendChild(el('td', s === min && state.history.length ? 'leader' : null, String(s))));
    tbl.appendChild(total);
    if (!state.history.length) {
      box.appendChild(el('p', 'fh-muted', 'No hands finished yet.'));
    }
    box.appendChild(tbl);
    box.appendChild(el('p', 'fh-muted', `Game ends when someone reaches ${options.target}. Lowest score wins.`));

    const actions = el('div', 'fh-actions');
    if (over) actions.appendChild(button('New Game', newGame, 'fh-btn fh-btn-gold'));
    else if (state.phase === 'hand-over') actions.appendChild(button('Next Hand ▶', nextHand, 'fh-btn fh-btn-gold'));
    else actions.appendChild(button('Close', () => openOverlay('scores'), 'fh-btn fh-btn-gold'));
    box.appendChild(actions);
    return ov;
  }

  function lastTrickOverlay() {
    const [ov, box] = overlayShell('Last Trick');
    const row = el('div', 'fh-last');
    state.lastTrick.cards.forEach((e) => {
      const slot = el('div', 'fh-last-slot' + (e.player === state.lastTrick.winner ? ' winner' : ''));
      slot.appendChild(cardEl(e.card, false));
      slot.appendChild(el('div', 'fh-last-name', PLAYERS[e.player].name));
      row.appendChild(slot);
    });
    box.appendChild(row);
    const w = state.lastTrick.winner;
    const pts = state.lastTrick.points;
    box.appendChild(el('p', 'fh-muted', `${PLAYERS[w].name} took it${pts ? ` for ${pts} point${pts === 1 ? '' : 's'}` : ''}.`));
    const actions = el('div', 'fh-actions');
    actions.appendChild(button('Close', () => openOverlay('last'), 'fh-btn fh-btn-gold'));
    box.appendChild(actions);
    return ov;
  }

  function optionsOverlay() {
    const [ov, box] = overlayShell('Options');
    const draft = { ...options };
    const form = el('div', 'fh-options');

    function checkbox(key, label, desc) {
      const row = el('label', 'fh-opt');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = draft[key];
      input.addEventListener('change', () => (draft[key] = input.checked));
      row.appendChild(input);
      const text = el('span');
      text.appendChild(el('b', null, label));
      text.appendChild(el('small', null, desc));
      row.appendChild(text);
      form.appendChild(row);
    }

    function select(key, label, choices) {
      const row = el('label', 'fh-opt');
      row.appendChild(el('b', null, label));
      const sel = document.createElement('select');
      choices.forEach(([value, text]) => {
        const o = document.createElement('option');
        o.value = value;
        o.textContent = text;
        if (String(draft[key]) === String(value)) o.selected = true;
        sel.appendChild(o);
      });
      sel.addEventListener('change', () => (draft[key] = typeof DEFAULT_OPTIONS[key] === 'number' ? Number(sel.value) : sel.value));
      row.appendChild(sel);
      form.appendChild(row);
    }

    checkbox('firstTrickHearts', 'First-trick hearts', 'Allow hearts to be discarded on the first trick (never the Q♠).');
    checkbox('tournament', 'Tournament rules', 'Skip the hold hand, and allow leading a heart when you hold only hearts and the Q♠.');
    select('target', 'Game ends at', [[50, '50 points'], [100, '100 points'], [150, '150 points']]);
    select('speed', 'Game speed', [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']]);
    box.appendChild(form);

    const actions = el('div', 'fh-actions');
    actions.appendChild(
      button('Save Speed Only', () => {
        options.speed = draft.speed;
        saveOptions();
        state.overlay = null;
        render();
      })
    );
    actions.appendChild(
      button(
        'Save & New Game',
        () => {
          options = draft;
          saveOptions();
          newGame();
        },
        'fh-btn fh-btn-gold'
      )
    );
    box.appendChild(actions);
    return ov;
  }

  // ---------- public API ----------

  function newGame() {
    clearTimers();
    state = newMatch();
    dealHand();
  }

  function undo() {
    setStatus("Fancy Hearts can't undo a played card — try the 💡 Hint button instead.");
  }

  function stop() {
    clearTimers();
  }

  function start(container, statusElement) {
    root = container;
    statusEl = statusElement;
    options = loadOptions();
    newGame();
  }

  return { start, newGame, undo, stop };
})();
