// The card table shared by Hearts, Fancy Hearts and UNO: four seats, a centre, and your hand.
const Table = (() => {
  const HUMAN = 0;
  const PLAYERS = [
    { name: 'You', seat: 'bottom', color: '#e0b84b', avatar: '★' },
    { name: 'Rosie', seat: 'left', color: '#d9534f', avatar: 'R' },
    { name: 'Duke', seat: 'top', color: '#5b8def', avatar: 'D' },
    { name: 'Pearl', seat: 'right', color: '#9b6bd6', avatar: 'P' },
  ];

  let root = null, felt = null, hand = null, observer = null;

  // "You draw" / "Rosie draws"
  function says(p, you, they) {
    return `${PLAYERS[p].name} ${p === HUMAN ? you : they}`;
  }

  function seat(p, info) {
    const el = h('div', `seat seat-${PLAYERS[p].seat}${info.active ? ' active' : ''}`);
    const tag = h('div', 'seat-info');
    const av = h('div', 'avatar', PLAYERS[p].avatar);
    av.style.background = PLAYERS[p].color;
    const text = h('div', 'seat-text');
    text.append(h('div', 'seat-name', PLAYERS[p].name), info.sub);
    tag.append(av, text);
    el.appendChild(tag);
    if (p !== HUMAN) {
      const backs = h('div', 'backs');
      for (let i = 0; i < Math.min(info.count, 16); i++) backs.appendChild(h('div', 'back'));
      el.appendChild(backs);
    }
    return el;
  }

  // seats: [{ sub: element, count, active }], centre: element, cards: your hand's elements in order.
  function render({ seats, centre, cards }) {
    const table = h('div', 'table');
    felt = h('div', 'felt');
    seats.forEach((s, p) => felt.appendChild(seat(p, s)));
    centre.classList.add('centre');
    felt.appendChild(centre);
    hand = h('div', 'hand');
    hand.cards = cards;
    table.append(felt, hand);
    root.replaceChildren(table);
    layout();
  }

  // Your cards overlap to fit, and go to two or three rows when one would leave too little to tap.
  function layout() {
    if (!hand || !root.clientWidth) return;
    const W = root.clientWidth - 16;
    const H = root.clientHeight;
    const cards = hand.cards;
    const n = cards.length;
    const w = Math.floor(clamp(44, Math.min(W / 5.6, (H * 0.24) / 1.4), 108));
    const ch = Math.round(w * 1.4);
    let rows = 1;
    const stepFor = (r) => Math.min(w * 0.66, (W - w * (W > 700 && r === 1 ? 1.6 : 1)) / // the fan's end cards lean outwards
      Math.max(1, Math.ceil(n / r) - 1));
    while (rows < 3 && H > 430 && stepFor(rows) < Math.min(36, w * 0.55)) rows++;
    const step = stepFor(rows);
    hand.style.setProperty('--card-w', w + 'px');
    hand.style.setProperty('--card-h', ch + 'px');
    hand.style.setProperty('--corner', clamp(13, Math.min(w * 0.3, step * 0.72), 30) + 'px');
    hand.style.setProperty('--step', step - w + 'px');
    hand.replaceChildren();
    const perRow = Math.ceil(n / rows);
    const fanned = rows === 1 && W > 700;
    const edge = fanned ? (n - 1) / 2 : 0;
    hand.style.paddingBottom = 4 + edge * edge * 0.6 + (fanned ? w * 0.1 : 0) + 'px'; // the ends of the fan dip down
    for (let r = 0; r < rows; r++) {
      const row = h('div', 'hand-row');
      const some = cards.slice(r * perRow, (r + 1) * perRow);
      some.forEach((c, i) => {
        const off = fanned ? i - (some.length - 1) / 2 : 0;
        c.style.setProperty('--rot', off * 1.6 + 'deg');
        c.style.setProperty('--y', off * off * 0.6 + 'px');
        row.appendChild(c);
      });
      hand.appendChild(row);
    }

    const fw = felt.clientWidth, fh = felt.clientHeight;
    const roomy = fw >= 720 && fh >= 380;
    felt.classList.toggle('roomy', roomy);
    felt.classList.toggle('narrow', fw < 600);
    felt.classList.toggle('asking', !!felt.querySelector('.fh-pass, .uno-color-picker'));
    const side = fw < 600 ? 74 : 130;
    const tw = Math.floor(clamp(32, Math.min((fh - (roomy ? 130 : 66)) / 3.1, (fw - 2 * side) / 3.3), 104));
    felt.style.setProperty('--card-w', tw + 'px');
    felt.style.setProperty('--card-h', Math.round(tw * 1.4) + 'px');
    felt.style.setProperty('--corner', clamp(12, tw * 0.3, 28) + 'px');
  }

  function start(container) {
    root = container;
    if (!observer) observer = new ResizeObserver(layout);
    observer.observe(root);
  }

  function stop() {
    if (observer) observer.disconnect();
    hand = null;
  }

  return { HUMAN, PLAYERS, says, render, start, stop };
})();
