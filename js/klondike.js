const Klondike = createSolitaire({
  id: 'klondike',
  cols: 7,
  topRow: ['stock', 'waste', null, 'f0', 'f1', 'f2', 'f3'],
  suitFoundations: true,
  autoTargets: ['f'],
  defaults: { draw: 1 },
  schema: [
    { key: 'draw', label: 'Cards to draw', choices: [[1, 'Draw one'], [3, 'Draw three']] },
  ],

  deal() {
    const deck = shuffle(makeDeck(SUITS));
    const piles = { stock: [], waste: [], f0: [], f1: [], f2: [], f3: [] };
    for (let col = 0; col < 7; col++) {
      piles['t' + col] = deck.splice(0, col + 1);
      piles['t' + col][col].faceUp = true;
    }
    piles.stock = deck;
    return { piles, score: 0, passes: 0, fan: 0 };
  },

  canPick(state, pile, idx) {
    const cards = state.piles[pile];
    if (pile[0] === 't') return SolitaireRules.alternating(cards, idx);
    return pile !== 'stock' && idx === cards.length - 1;
  },

  canDrop(state, run, to) {
    const dest = state.piles[to];
    if (to[0] === 'f') return run.length === 1 && SolitaireRules.fitsHome(state, run[0]);
    if (to[0] !== 't') return false;
    return dest.length ? SolitaireRules.stacks(dest[dest.length - 1], run[0]) : run[0].value === 13;
  },

  // Windows "Standard" scoring, without the time penalty.
  settle(state, options, move) {
    let points = 5 * SolitaireRules.flip(state);
    if (move) {
      if (move.from === 'waste') state.fan = Math.max(1, state.fan - 1);
      if (move.to[0] === 'f') points += 10;
      else if (move.from === 'waste') points += 5;
      else if (move.from[0] === 'f') points -= 15;
    }
    state.score = Math.max(0, state.score + points);
  },

  drawStock(state, options) {
    const { stock, waste } = state.piles;
    if (!stock.length && !waste.length) return false;
    if (!stock.length) {
      state.piles.stock = waste.reverse();
      state.piles.stock.forEach((c) => { c.faceUp = false; });
      state.piles.waste = [];
      state.fan = 0;
      state.passes += 1;
      if (options.draw === 1) state.score = Math.max(0, state.score - 100);
      else if (state.passes >= 3) state.score = Math.max(0, state.score - 20);
      return true;
    }
    state.fan = Math.min(options.draw, stock.length);
    for (let i = 0; i < state.fan; i++) {
      const card = stock.pop();
      card.faceUp = true;
      waste.push(card);
    }
    return true;
  },

  won: (state) => ['f0', 'f1', 'f2', 'f3'].every((f) => state.piles[f].length === 13),

  rate(state, { from, idx, to }, run) {
    if (from[0] === 'f') return 0;
    if (to[0] === 'f') return 100;
    if (from === 'waste') return 60;
    const pile = state.piles[from];
    if (idx === 0) {
      // Emptying a column only helps if a king is waiting to use it.
      if (run[0].value === 13) return 0;
      const waiting = Object.keys(state.piles).some((p) => {
        const cards = state.piles[p];
        return p === 'waste' ? cards.length && cards[cards.length - 1].value === 13
          : p[0] === 't' && cards.some((c, i) => i > 0 && c.faceUp && c.value === 13);
      });
      return waiting ? 40 : 0;
    }
    const under = pile[idx - 1];
    if (!under.faceUp) return 70 + idx;
    return SolitaireRules.fitsHome(state, under) ? 50 : 0;
  },

  stockHint(state) {
    const usable = (c) => SolitaireRules.fitsHome(state, c) || Object.keys(state.piles).some((p) => {
      if (p[0] !== 't') return false;
      const dest = state.piles[p];
      return dest.length ? SolitaireRules.stacks(dest[dest.length - 1], c) : c.value === 13;
    });
    const { stock, waste } = state.piles;
    if (![...stock, ...waste].some(usable)) return null;
    return stock.length ? 'Hint: draw from the deck.' : 'Hint: turn the deck over and go through it again.';
  },

  slotLabel(pile, state) {
    if (pile === 'stock') return state.piles.waste.length ? '↺' : '';
    return pile[0] === 'f' ? SUITS[pile[1]] + TEXT_STYLE : '';
  },

  info: (state) => [['Score', state.score]],

  help: [
    'Build four piles, one per suit, from ace up to king.',
    'In the columns, stack cards downwards in alternating colours. Only a king can go in an empty column.',
    'Tap the deck to draw cards. When it runs out, tap ↺ to go through it again.',
  ],
});
