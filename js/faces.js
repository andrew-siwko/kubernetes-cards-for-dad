// Card artwork, drawn as SVG the way printed cards are: pips in tall columns with the lower half upside
// down, double-ended J, Q and K, and a second index in the bottom corner. A picture covers the card below
// its big top index. Each is made once and reused, and stays sharp at any card size.
const Faces = (() => {
  const MARKS = {
    '♠': '<path d="M0-10C12 0 11 6.5 5.5 6.5 3 6.5 1.2 5 .8 3.5 1 6.5 2 8.5 4 10H-4C-2 8.5-1 6.5-.8 3.5-1.2 5-3 6.5-5.5 6.5-11 6.5-12 0 0-10Z"/>',
    '♥': '<path d="M0 10C-15-1-10-10-5-9.5-2-9.2 0-7 0-5 0-7 2-9.2 5-9.5 10-10 15-1 0 10Z"/>',
    '♦': '<path d="M0-10.5 8 0 0 10.5-8 0Z"/>',
    '♣': '<circle cy="-5" r="4.7"/><circle cx="-5" cy="2" r="4.7"/><circle cx="5" cy="2" r="4.7"/><path d="M-1.4-3H1.4C1.2 5 2 8 4 10H-4C-2 8-1.2 5-1.4-3Z"/>',
  };
  const W = 100, H = 102; // the picture's own units
  const L = 29, C = 50, R = 71, T = 13, B = 87;
  const sides = (...ys) => ys.flatMap((y) => [[L, y], [R, y]]);
  const PIPS = {
    2: [[C, T], [C, B]],
    3: [[C, T], [C, 50], [C, B]],
    4: sides(T, B),
    5: [...sides(T, B), [C, 50]],
    6: sides(T, 50, B),
    7: [...sides(T, 50, B), [C, 31.5]],
    8: [...sides(T, 50, B), [C, 31.5], [C, 68.5]],
    9: [...sides(T, 37.7, 62.3, B), [C, 50]],
    10: [...sides(T, 37.7, 62.3, B), [C, 25.3], [C, 74.7]],
  };

  function mark(suit, x, y, size, flip) {
    return `<g transform="translate(${x} ${y})${flip ? ' rotate(180)' : ''} scale(${size / 20})">${MARKS[suit]}</g>`;
  }

  const SKIN = '#f6d3b3', GOLD = '#e9b93a', LINE = '#4a3520';

  // look: -1 left, 0 ahead, 1 right
  function head(look, hair) {
    const e = look * 2.2;
    return `<ellipse cx="50" cy="43" rx="16.5" ry="19.5" fill="${SKIN}"/>` +
      '<g fill="#fff"><ellipse cx="43" cy="41" rx="4" ry="3"/><ellipse cx="57" cy="41" rx="4" ry="3"/></g>' +
      `<g fill="#26201c"><circle cx="${43 + e}" cy="41" r="2.1"/><circle cx="${57 + e}" cy="41" r="2.1"/></g>` +
      `<g fill="none" stroke="${hair}" stroke-width="1.8" stroke-linecap="round"><path d="M38.5 36.5q4.5-2.5 8 0M53.5 36.5q4-2.5 8 0"/></g>` +
      `<path d="M${50 + look} 43l-1.5 6h3" fill="none" stroke="#c98f68" stroke-width="1.5" stroke-linejoin="round"/>`;
  }

  const COURT = {
    K(robe, hair, look) {
      return `<path d="M8 99C9 76 28 67 50 67S91 76 92 99Z" fill="${robe}"/>` +
        '<path d="M25 71Q50 60 75 71L69 84Q50 92 31 84Z" fill="#fff" stroke="#cfc4ae"/>' +
        `<path d="M32 30Q28 52 36 62H64Q72 52 68 30Z" fill="${hair}"/>${head(look, hair)}` +
        `<path d="M33.5 45Q32 72 50 80 68 72 66.5 45 63 53 57 52 50 48 43 52 37 53 33.5 45Z" fill="${hair}"/>` +
        '<path d="M45.5 57q4.5 3 9 0" fill="none" stroke="#a8443c" stroke-width="2" stroke-linecap="round"/>' +
        `<path d="M30 29 25 6 39 17 50 2 61 17 75 6 70 29Q50 23 30 29Z" fill="${GOLD}" stroke="${LINE}" stroke-width="1.2" stroke-linejoin="round"/>` +
        '<g fill="#c62828"><circle cx="50" cy="19" r="2.8"/><circle cx="38" cy="21.5" r="2"/><circle cx="62" cy="21.5" r="2"/></g>';
    },
    Q(robe, hair, look) {
      return `<path d="M27 42Q25 16 50 16T73 42Q74 62 80 76 68 82 50 80 32 82 20 76 26 62 27 42Z" fill="${hair}"/>` +
        `<path d="M10 99C12 79 30 70 50 70S88 79 90 99Z" fill="${robe}"/>` +
        `<path d="M43 58H57V69Q57 77 50 79 43 77 43 69Z" fill="${SKIN}"/>${head(look, hair)}` +
        `<path d="M33 38Q35 23 50 23T67 38Q60 28 50 28T33 38Z" fill="${hair}"/>` +
        '<path d="M45 53.5q2.5-2 5-.5 2.5-1.5 5 .5-5 5-10 0Z" fill="#c23b3b"/>' +
        '<g fill="#f0a08c" opacity=".6"><circle cx="38.5" cy="49" r="3"/><circle cx="61.5" cy="49" r="3"/></g>' +
        `<path d="M34 24 31 8 42 16 50 5 58 16 69 8 66 24Q50 18 34 24Z" fill="${GOLD}" stroke="${LINE}" stroke-width="1.2" stroke-linejoin="round"/>` +
        `<g fill="${GOLD}"><circle cx="42" cy="73" r="1.8"/><circle cx="46" cy="76" r="1.8"/><circle cx="50" cy="77.5" r="2.2"/><circle cx="54" cy="76" r="1.8"/><circle cx="58" cy="73" r="1.8"/></g>`;
    },
    J(robe, hair, look) {
      return `<path d="M30 34Q26 56 32 62 40 66 50 64 60 66 68 62 74 56 70 34Z" fill="${hair}"/>` +
        `<path d="M12 99C13 78 31 71 50 71S87 78 88 99Z" fill="${robe}"/>` +
        `<path d="M43 58H57V70L50 78 43 70Z" fill="${SKIN}"/>${head(look, hair)}` +
        `<path d="M33 40Q34 28 50 29T67 40Q64 32 50 32T33 40Z" fill="${hair}"/>` +
        '<path d="M45 54q5 3.5 10 0" fill="none" stroke="#a8443c" stroke-width="2" stroke-linecap="round"/>' +
        `<path d="M36 71 50 79 64 71 67 78 50 88 33 78Z" fill="${GOLD}"/>` +
        `<path d="M27 29Q27 9 51 9T73 29Q50 22 27 29Z" fill="${robe}"/><path d="M26 30Q50 21 74 30V25Q50 16 26 25Z" fill="${GOLD}"/>` +
        '<path d="M64 20Q72 0 93 6 91 21 66 24Z" fill="#fff" stroke="#b9ad95"/><path d="M66 22Q78 12 90 8" fill="none" stroke="#b9ad95"/>';
    },
  };

  function svg(inner) {
    return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="204" viewBox="0 0 ${W} ${H}">${inner}</svg>`)}`;
  }

  const cache = new Map();
  function once(key, make) {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key);
  }

  // One end of a picture card; the other end is the same thing turned upside down.
  function courtHalf(card, robe, trim, hair) {
    const held = {
      K: '<path d="M27 50V12" stroke="#8d99a6" stroke-width="3"/><path d="M27 12 25.5 8 27 3 28.5 8Z" fill="#8d99a6"/><path d="M22 36H32" stroke="#e9b93a" stroke-width="2.5" stroke-linecap="round"/>',
      Q: '<path d="M72 50Q75 40 73 32" stroke="#3c7a3f" stroke-width="1.6" fill="none"/><g fill="#d8434c"><circle cx="73" cy="26.5" r="2.6"/><circle cx="69.8" cy="29" r="2.6"/><circle cx="76.2" cy="29" r="2.6"/><circle cx="71" cy="32.4" r="2.6"/><circle cx="75" cy="32.4" r="2.6"/></g><circle cx="73" cy="30" r="1.8" fill="#e9b93a"/>',
      J: '<path d="M27 50V16" stroke="#8a5a2b" stroke-width="2.4"/><path d="M27 6Q33 11 32 19H22Q21 11 27 6Z" fill="#8d99a6"/>',
    }[card.rank];
    return `<path d="M18 51V46Q24 39 36 40H64Q76 39 82 46V51Z" fill="${trim}"/>` +
      '<path d="M18 48.5H82" stroke="#e9b93a" stroke-width="1.6" stroke-dasharray="2.4 1.6"/>' +
      `<g transform="translate(19 1) scale(.62)">${COURT[card.rank](robe, hair, 0)}</g>${held}`;
  }

  function url(card) {
    return once(card.suit + card.rank, () => {
      const ink = isRed(card.suit) ? '#c62828' : '#1a1a1a';
      const inked = (inner) => `<g fill="${ink}">${inner}</g>`;
      const index = inked(`<g transform="translate(91.5 89) rotate(180)"><text text-anchor="middle" font-family="Segoe UI,Helvetica,Arial,sans-serif" font-weight="700" font-size="15" textLength="${card.rank === '10' ? 12.5 : 10}" lengthAdjust="spacingAndGlyphs">${card.rank}</text>${mark(card.suit, 0, 8.5, 11)}</g>`);
      if (card.value === 1) return svg(inked(mark(card.suit, C, 50, 52)) + index);
      if (card.value <= 10) {
        return svg(inked(PIPS[card.value].map(([x, y]) => mark(card.suit, x, y, 19, y > 50)).join('')) + index);
      }
      const red = '#b8282f', blue = '#27407c';
      const [robe, trim] = isRed(card.suit) ? [red, blue] : [blue, red];
      const hair = { '♠': '#3a2b22', '♥': '#c98a2e', '♦': '#a4532a', '♣': '#6b4526' }[card.suit];
      const half = `<g clip-path="url(#h)">${courtHalf(card, robe, trim, hair)}${inked(mark(card.suit, card.rank === 'Q' ? 26 : 74, card.rank === 'J' ? 24 : 10, 13))}</g>`;
      return svg('<clipPath id="h"><rect x="18" y="0" width="64" height="50"/></clipPath>' +
        `<rect x="17" y=".6" width="66" height="98.8" fill="#fdf6e3" stroke="${blue}" stroke-width="1.2"/>` +
        `${half}<g transform="rotate(180 50 50)">${half}</g><path d="M18 50H82" stroke="#e9b93a" stroke-width="1.4"/>${index}`);
    });
  }

  // The FreeCell king, who watches where your cards go.
  function king(look) {
    return once(`king${look}`, () => svg(COURT.K('#b8282f', '#6b4526', look)));
  }

  return { url, king };
})();
