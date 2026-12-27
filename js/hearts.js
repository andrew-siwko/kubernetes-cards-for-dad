// One Hearts engine, two rule sets (at the bottom of this file):
//   Hearts        plays like Windows Hearts
//   Fancy Hearts  adds options, shooting the sun, and a kinder moon
function createHearts(variant) {
  const { HUMAN, PLAYERS } = Table;
  const GAME_KEY = `cards.${variant.id}.game`;
  const PASS_NAMES = ['Left', 'Right', 'Across', 'Hold'];
  const PASS_ARROWS = ['←', '→', '↑', '•'];
  // Display order alternates colors: clubs, diamonds, spades, hearts.
  const SUIT_ORDER = ['♣', '♦', '♠', '♥'];
  const SUIT_NAMES = { '♣': 'clubs', '♦': 'diamonds', '♠': 'spades', '♥': 'hearts' };
  // Which way cards fly in from / sweep away to, for each seat.
  const SEAT_OFFSETS = {
    bottom: [0, 200],
    top: [0, -200],
    left: [-260, 0],
    right: [260, 0],
  };
  const SPEEDS = { slow: 1.6, normal: 1, fast: 0.5 };
  const BASE_DELAYS = { play: 650, trick: 850, sweep: 450 };
  const DEFAULT_OPTIONS = { firstTrickHearts: false, tournament: false, target: 100, speed: 'normal' };

  let ui, state, options;
  const timers = new Set();

  // ---------- helpers ----------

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
    ui.status(msg);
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
    return state.rules.tournament ? round % 3 : round % 4;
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
      rules: { ...options },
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
        if (nonHearts.length && !(state.rules.tournament && nonHearts.every(isQS))) return nonHearts;
      }
      return hand.slice();
    }
    const led = trick[0].card.suit;
    const follow = hand.filter((c) => c.suit === led);
    if (follow.length) return follow;
    if (state.trickNumber === 0) {
      const noQueen = hand.filter((c) => !isQS(c));
      if (state.rules.firstTrickHearts) return noQueen.length ? noQueen : hand.slice();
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
    if ((variant.queenBreaksHearts ? isPoint(card) : card.suit === '♥') && !state.heartsBroken) {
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
    const sun = variant.shootTheSun ? state.tricksWon.findIndex((t) => t === 13) : -1;
    const moon = state.handPoints.findIndex((pt) => pt === 26);
    const shooter = sun >= 0 ? sun : moon;
    if (shooter >= 0) {
      const n = sun >= 0 ? 39 : 26;
      const feat = sun >= 0 ? 'shot the sun' : 'shot the moon';
      const proposed = scores.map((s, i) => s + (i === shooter ? 0 : n));
      const othersMin = Math.min(...proposed.filter((_, i) => i !== shooter));
      if (!variant.moonCanSubtract || proposed[shooter] <= othersMin) {
        delta = scores.map((_, i) => (i === shooter ? 0 : n));
        note = `${PLAYERS[shooter].name} ${feat}! Everyone else +${n}.`;
      } else {
        delta = scores.map((_, i) => (i === shooter ? -n : 0));
        note = `${PLAYERS[shooter].name} ${feat}! ${shooter === HUMAN ? 'You take' : `${PLAYERS[shooter].name} takes`} −${n}.`;
      }
    }
    for (let i = 0; i < 4; i++) scores[i] += delta[i];
    state.history.push({ delta, note });

    if (scores.some((s) => s >= state.rules.target)) {
      state.phase = 'game-over';
      const min = Math.min(...scores);
      const winners = PLAYERS.filter((_, i) => scores[i] === min).map((p) => p.name);
      const youWon = scores[HUMAN] === min;
      ui.record(youWon);
      setStatus(
        `${note ? note + ' ' : ''}Game over — ${youWon && winners.length === 1 ? 'you win!' : `${winners.join(' & ')} win${winners.length === 1 && !youWon ? 's' : ''}.`}`
      );
    } else {
      state.phase = 'hand-over';
      setStatus(note || 'Hand complete.');
    }
    render();
    showScores();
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

  function render() {
    save();
    const seats = PLAYERS.map((_, p) => {
      const sub = h('div', 'seat-sub');
      sub.innerHTML = `<b>${state.handPoints[p]}</b> / ${state.scores[p]}`;
      sub.title = 'Points this hand / game total';
      return { sub, count: state.hands[p].length, active: state.phase === 'playing' && state.currentPlayer === p && !busy() };
    });
    Table.render({ seats, centre: trickArea(), cards: handCards() });
    ui.refresh();
  }

  function trickArea() {
    const area = h('div', 'trick');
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
      area.appendChild(h('div', 'fh-wins', `${PLAYERS[w].name} ${w === HUMAN ? 'win' : 'wins'}`));
    }
    return area;
  }

  function passPanel() {
    const pt = passType(state.round);
    const target = passTarget(HUMAN, state.round);
    const panel = h('div', 'fh-pass');
    panel.appendChild(h('div', `fh-pass-arrow fh-pass-${PASS_NAMES[pt].toLowerCase()}`, PASS_ARROWS[pt]));
    panel.appendChild(h('div', 'fh-pass-title', `Pass 3 cards to ${PLAYERS[target].name}`));
    panel.appendChild(h('div', 'fh-pass-count', `${state.passSelection.length} of 3 chosen`));
    const b = ui.button('Pass Cards', confirmPass, true);
    b.disabled = state.passSelection.length !== 3;
    panel.appendChild(b);
    return panel;
  }

  function handCards() {
    const yourTurn = state.phase === 'playing' && state.currentPlayer === HUMAN && !busy();
    const legal = yourTurn ? legalPlays(HUMAN) : [];
    return state.hands[HUMAN].map((card) => {
      const c = cardEl(card, state.phase === 'passing' && state.passSelection.some((x) => x.id === card.id));
      if (state.phase === 'passing' || legal.some((x) => x.id === card.id)) c.classList.add('playable');
      else if (yourTurn) c.classList.add('dim');
      if (state.received.includes(card.id)) c.classList.add('received');
      if (state.hintId === card.id) c.classList.add('hint');
      c.addEventListener('click', () => onHumanCard(card));
      return c;
    });
  }

  function showScores() {
    const over = state.phase === 'game-over';
    const between = state.phase === 'hand-over';
    const body = h('div');
    const tbl = h('table', 'scores');
    const row = (cells, className) => {
      const tr = h('tr', className);
      cells.forEach(([text, cls, tag]) => tr.appendChild(h(tag || 'td', cls, text)));
      tbl.appendChild(tr);
      return tr;
    };
    row([['Hand', null, 'th'], ...PLAYERS.map((p) => [p.name, null, 'th'])]);
    state.history.forEach((hand, i) => {
      row([[i + 1], ...hand.delta.map((d) => [d > 0 ? `+${d}` : d, d < 0 ? 'neg' : d === 0 ? 'zero' : null])]);
      if (hand.note) row([[`🌙 ${hand.note}`]], 'note-row').firstChild.colSpan = 5;
    });
    const min = Math.min(...state.scores);
    row([['Total'], ...state.scores.map((s) => [s, s === min && state.history.length ? 'leader' : null])], 'total');
    body.appendChild(tbl);
    body.appendChild(h('p', 'muted', `The game ends when someone reaches ${state.rules.target}. Lowest score wins.`));
    ui.modal({
      title: over ? 'Final scores' : between ? 'Hand complete' : 'Scores',
      body,
      actions: over ? [{ label: 'Close' }, { label: 'New Game', run: newGame, primary: true }]
        : between ? [{ label: 'Next Hand', run: nextHand, primary: true }] : undefined,
    });
  }

  function showLastTrick() {
    const { cards, winner, points } = state.lastTrick;
    const body = h('div');
    const row = h('div', 'last-trick');
    cards.forEach((e) => {
      const slot = h('div', 'last-slot' + (e.player === winner ? ' winner' : ''));
      slot.append(cardEl(e.card, false), h('div', null, PLAYERS[e.player].name));
      row.appendChild(slot);
    });
    body.append(row, h('p', 'muted', `${PLAYERS[winner].name} took it${points ? ` for ${points} point${points === 1 ? '' : 's'}` : ''}.`));
    ui.modal({ title: 'Last trick', body });
  }

  // ---------- saving ----------

  function save() {
    if (state.phase === 'game-over') Store.remove(GAME_KEY);
    else Store.set(GAME_KEY, state);
  }

  function resume() {
    clearTimers();
    state.sweepTo = null;
    render();
    if (state.phase === 'hand-over' || state.phase === 'game-over') showScores();
    else if (state.phase === 'passing') setStatus(`Choose 3 cards to pass ${PASS_NAMES[passType(state.round)].toLowerCase()}.`);
    else if (state.currentTrick.length === 4) later(collectTrick, 'trick');
    else scheduleTurn();
  }

  // ---------- what the app calls ----------

  function newGame() {
    clearTimers();
    state = newMatch();
    dealHand();
  }

  function start(container, shell) {
    ui = shell;
    options = { ...DEFAULT_OPTIONS, ...Store.get(variant.optionsKey, {}) };
    Table.start(container);
    if (!state) state = Store.get(GAME_KEY, null);
    if (state && state.rules && state.hands) resume();
    else newGame();
  }

  function stop() {
    clearTimers();
    Table.stop();
  }

  return {
    help: variant.help,
    start, stop, newGame,
    hint: showHint,
    canHint: () => state.phase === 'passing' || (state.phase === 'playing' && state.currentPlayer === HUMAN && !busy()),
    inProgress: () => !!state && state.phase !== 'game-over' && (state.round > 0 || state.playedKeys.length > 0),
    info: () => [
      ['Hand', state.round + 1],
      ['Pass', `${PASS_ARROWS[passType(state.round)]} ${PASS_NAMES[passType(state.round)]}`],
      ['Hearts', state.heartsBroken ? 'broken' : 'not broken'],
    ],
    actions: () => [
      ...(state.phase === 'hand-over' ? [{ label: 'Next Hand', run: nextHand, primary: true }] : []),
      { label: '↺ Last trick', run: showLastTrick, disabled: !state.lastTrick },
      { label: '📋 Scores', run: showScores },
    ],
    options: {
      schema: variant.schema,
      get: () => options,
      set(key, value) {
        options = { ...options, [key]: value };
        Store.set(variant.optionsKey, options);
      },
    },
  };
}

const HEARTS_SPEED = { key: 'speed', label: 'Game speed', choices: [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']] };
const HEARTS_HELP = [
  'Lowest score wins. Each heart you take is 1 point and the Queen of Spades is 13.',
  'Pass three cards at the start of a hand: left, then right, then across, then a hand with no passing.',
  'The 2♣ leads. Follow the suit that was led if you can. Hearts can\'t be led until one has been played.',
];

const Hearts = createHearts({
  id: 'hearts',
  optionsKey: 'cards.hearts.options',
  schema: [HEARTS_SPEED],
  help: [...HEARTS_HELP, 'Take every heart and the Queen of Spades and everyone else gets 26 points.'],
});

const FancyHearts = createHearts({
  id: 'fancyhearts',
  optionsKey: 'fancyHearts.options',
  queenBreaksHearts: true,
  shootTheSun: true,
  moonCanSubtract: true,
  schema: [
    HEARTS_SPEED,
    { key: 'target', label: 'Game ends at', choices: [[50, '50 points'], [100, '100 points'], [150, '150 points']], nextGame: true },
    { key: 'firstTrickHearts', label: 'First-trick hearts', desc: 'Allow hearts to be discarded on the first trick (never the Q♠).', nextGame: true },
    { key: 'tournament', label: 'Tournament rules', desc: 'Skip the hold hand, and allow leading a heart when you hold only hearts and the Q♠.', nextGame: true },
  ],
  help: [
    ...HEARTS_HELP,
    'The Queen of Spades also breaks hearts.',
    'Take every point (the moon) or every trick (the sun) and the others gain 26 or 39, or you lose that many if it suits you better.',
  ],
});
