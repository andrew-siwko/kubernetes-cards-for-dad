// The numbered deals from Windows FreeCell: game 11982 here is game 11982 there.
function freecellDeal(number) {
  let seed = number;
  const rand = () => {
    seed = (seed * 214013 + 2531011) % 2147483648;
    return Math.floor(seed / 65536);
  };
  const suitOrder = ['♣', '♦', '♥', '♠'];
  const deck = Array.from({ length: 52 }, (_, i) => i);
  const columns = Array.from({ length: 8 }, () => []);
  for (let i = 0; i < 52; i++) {
    const left = 52 - i;
    const j = rand() % left;
    const c = deck[j];
    deck[j] = deck[left - 1];
    columns[i % 8].push(makeCard(SUITS.indexOf(suitOrder[c % 4]), Math.floor(c / 4) + 1, c, true));
  }
  return columns;
}

const FREECELL_GAMES = 1000000;

const FreeCell = createSolitaire({
  id: 'freecell',
  cols: 8,
  topRow: ['c0', 'c1', 'c2', 'c3', 'f0', 'f1', 'f2', 'f3'],
  king: true,
  suitFoundations: true,
  autoTargets: ['f', 'c'],
  defaults: { auto: true },
  schema: [
    { key: 'auto', label: 'Send cards home by themselves', desc: 'Moves a card home once no other card can need it, as Windows FreeCell does.' },
  ],

  deal(options, number) {
    const no = number || 1 + Math.floor(Math.random() * FREECELL_GAMES);
    const piles = { c0: [], c1: [], c2: [], c3: [], f0: [], f1: [], f2: [], f3: [] };
    freecellDeal(no).forEach((cards, i) => { piles['t' + i] = cards; });
    return { piles, no };
  },

  canPick(state, pile, idx) {
    if (pile[0] === 't') return SolitaireRules.alternating(state.piles[pile], idx);
    return pile[0] === 'c' && !!state.piles[pile][idx];
  },

  canDrop(state, run, to) {
    const dest = state.piles[to];
    if (to[0] === 'f') return run.length === 1 && SolitaireRules.fitsHome(state, run[0]);
    if (to[0] === 'c') return run.length === 1 && !dest.length;
    if (dest.length && !SolitaireRules.stacks(dest[dest.length - 1], run[0])) return false;
    const empty = (k) => Object.keys(state.piles).filter((p) => p[0] === k && p !== to && !state.piles[p].length).length;
    const limit = (empty('c') + 1) * 2 ** empty('t');
    if (run.length <= limit) return true;
    return `You can only move ${limit} card${limit === 1 ? '' : 's'} at once right now. Free up a cell or a column first.`;
  },

  settle(state, options) {
    if (!options.auto) return;
    const homeCount = (suit) => state.piles['f' + SUITS.indexOf(suit)].length;
    const safe = (c) => SolitaireRules.fitsHome(state, c) &&
      (c.value <= 2 || SUITS.filter((s) => isRed(s) !== isRed(c.suit)).every((s) => homeCount(s) >= c.value - 1));
    for (let moved = true; moved;) {
      moved = false;
      for (const p in state.piles) {
        const cards = state.piles[p];
        const top = cards[cards.length - 1];
        if (p[0] === 'f' || !top || !safe(top)) continue;
        state.piles['f' + SUITS.indexOf(top.suit)].push(cards.pop());
        moved = true;
      }
    }
  },

  won: (state) => ['f0', 'f1', 'f2', 'f3'].every((f) => state.piles[f].length === 13),

  rate(state, { from, idx, to }, run) {
    if (to[0] === 'f') return 100;
    const toEmpty = !state.piles[to].length;
    if (from[0] === 'c') return to[0] === 'c' ? 0 : toEmpty ? 5 : 80;
    const under = state.piles[from][idx - 1];
    const attached = under && SolitaireRules.stacks(under, run[0]);
    if (to[0] === 'c') return under && !attached ? 8 : attached ? 2 : 0;
    if (toEmpty) return under && !attached ? 10 : 0;
    return attached ? 0 : under ? 50 + run.length : 70;
  },

  slotLabel: (pile) => (pile[0] === 'f' ? SUITS[pile[1]] + TEXT_STYLE : ''),

  info: (state) => [
    ['Cards left', 52 - ['f0', 'f1', 'f2', 'f3'].reduce((n, f) => n + state.piles[f].length, 0)],
    ['Game', `#${state.no}`],
  ],

  actions: (state, ui) => [{
    label: '# Pick game',
    run() {
      const input = h('input', 'number-input');
      input.type = 'number';
      input.inputMode = 'numeric';
      input.min = 1;
      input.max = FREECELL_GAMES;
      input.value = state.no;
      const body = h('label', 'field');
      body.append(h('span', null, `Game number, 1 to ${FREECELL_GAMES.toLocaleString()}. These are the same deals as Windows FreeCell.`), input);
      const play = () => {
        const n = Math.floor(Number(input.value));
        if (n >= 1 && n <= FREECELL_GAMES) FreeCell.playDeal(n);
        else ui.status(`Pick a number from 1 to ${FREECELL_GAMES.toLocaleString()}.`);
      };
      ui.modal({ title: 'Pick a game', body, actions: [{ label: 'Cancel' }, { label: 'Play', run: play, primary: true }] });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { ui.closeModal(); play(); } });
      input.select();
    },
  }],

  help: [
    'Build four piles, one per suit, from ace up to king.',
    'In the columns, stack cards downwards in alternating colours. Any card can go in an empty column.',
    'The four cells at the top left hold one card each. The more that are empty, the more cards you can move at once.',
    'Double-tap a card to send it home, or to a free cell if it can\'t go home yet.',
  ],
});
