const SPIDER_SUITS = { 1: ['♠'], 2: ['♠', '♥'], 4: SUITS };

const Spider = createSolitaire({
  id: 'spider',
  cols: 10,
  bottomRow: { left: ['f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'], right: ['stock'] },
  defaults: { suits: 1 },
  schema: [
    { key: 'suits', label: 'Difficulty', choices: [[1, 'One suit (easy)'], [2, 'Two suits (medium)'], [4, 'Four suits (hard)']], nextGame: true },
  ],

  deal(options) {
    const suits = SPIDER_SUITS[options.suits];
    const deck = shuffle(makeDeck(Array.from({ length: 8 }, (_, i) => suits[i % suits.length])));
    const piles = { stock: [] };
    for (let i = 0; i < 8; i++) piles['f' + i] = [];
    for (let col = 0; col < 10; col++) {
      const cards = deck.splice(0, col < 4 ? 6 : 5);
      cards[cards.length - 1].faceUp = true;
      piles['t' + col] = cards;
    }
    piles.stock = deck;
    return { piles, suits: suits.length };
  },

  canPick(state, pile, idx) {
    const cards = state.piles[pile];
    if (pile[0] !== 't' || !cards[idx] || !cards[idx].faceUp) return false;
    return cards.slice(idx).every((c, i) => c.suit === cards[idx].suit && c.value === cards[idx].value - i);
  },

  canDrop(state, run, to) {
    if (to[0] !== 't') return false;
    const dest = state.piles[to];
    return !dest.length || (dest[dest.length - 1].faceUp && dest[dest.length - 1].value === run[0].value + 1);
  },

  // A full king-to-ace run in one suit leaves the table by itself.
  settle(state) {
    for (let col = 0; col < 10; col++) {
      const pile = state.piles['t' + col];
      const tail = pile.slice(-13);
      if (tail.length === 13 && tail.every((c, i) => c.faceUp && c.suit === tail[0].suit && c.value === 13 - i)) {
        const slot = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !state.piles['f' + i].length);
        state.piles['f' + slot] = pile.splice(-13);
      }
    }
    SolitaireRules.flip(state);
  },

  drawStock(state) {
    if (!state.piles.stock.length) return false;
    const columns = Array.from({ length: 10 }, (_, i) => state.piles['t' + i]);
    // With fewer cards than columns the empties can't all be filled, so allow the deal.
    const inPlay = columns.reduce((n, p) => n + p.length, 0);
    if (inPlay >= 10 && columns.some((p) => !p.length)) return 'Fill every empty column before dealing more cards.';
    columns.forEach((p) => {
      const card = state.piles.stock.pop();
      card.faceUp = true;
      p.push(card);
    });
    return true;
  },

  won: (state) => state.piles.f7.length === 13,

  rate(state, { from, idx, to }, run) {
    const under = state.piles[from][idx - 1];
    const dest = state.piles[to];
    const joins = dest.length && dest[dest.length - 1].suit === run[0].suit ? 6 : 0;
    // Already on the next card up: only worth moving to bring a suit together.
    if (under && under.faceUp && under.value === run[0].value + 1) return joins && under.suit !== run[0].suit ? 60 : 0;
    if (!dest.length) return !under ? 0 : under.faceUp ? 10 : 20;
    if (!under) return 70 + joins;
    return joins + (under.faceUp ? 40 + run.length : 80);
  },

  stockHint: (state) => {
    if (!state.piles.stock.length) return null;
    const gap = Object.keys(state.piles).some((p) => p[0] === 't' && !state.piles[p].length);
    return gap ? 'Hint: put a card in each empty column, then deal.' : 'Hint: deal another row from the deck.';
  },

  stockPacks: (state) => state.piles.stock.length / 10,

  // Windows scoring: start at 500, lose a point a move, gain 100 a run.
  info(state) {
    const runs = Object.keys(state.piles).filter((p) => p[0] === 'f' && state.piles[p].length).length;
    return [['Score', 500 - state.moves + 100 * runs], ['Runs', `${runs}/8`], ['Suits', state.suits]];
  },

  help: [
    'Build runs from king down to ace in one suit. A finished run leaves the table; clear all eight to win.',
    'You can stack any suits together, but only cards of the same suit move as a group. Any card or run can go in an empty column.',
    'Tap the deck at the bottom right to deal one card onto every column. It shows one pack for each deal left.',
    'You start with 500 points. Each move costs 1 and each finished run earns 100.',
    'For a harder game, choose two or four suits in Options.',
  ],
});
