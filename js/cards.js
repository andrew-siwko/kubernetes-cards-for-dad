// Helpers shared by every game: DOM, storage, cards.
const SUITS = ['♠', '♥', '♦', '♣'];
const SUIT_WORDS = { '♠': 'spades', '♥': 'hearts', '♦': 'diamonds', '♣': 'clubs' };
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const TEXT_STYLE = '\uFE0E'; // stops phones drawing suit symbols as emoji

function h(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

function clamp(lo, x, hi) {
  return Math.max(lo, Math.min(hi, x));
}

function formatTime(seconds) {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function reducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// localStorage that never throws: with storage blocked, games just aren't remembered.
const Store = {
  get(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      return v === null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* full or blocked */ }
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* blocked */ }
  },
};

function isRed(suit) {
  return suit === '♥' || suit === '♦';
}

// `n` tells apart identical cards when a game uses more than one deck.
function makeCard(suitIndex, value, n, faceUp) {
  const suit = SUITS[suitIndex];
  return { id: `${suit}${RANKS[value - 1]}-${n}`, suit, rank: RANKS[value - 1], value, n, faceUp: !!faceUp };
}

function makeDeck(suits) {
  const deck = [];
  for (const suit of suits) {
    for (let v = 1; v <= 13; v++) deck.push(makeCard(SUITS.indexOf(suit), v, deck.length, false));
  }
  return deck;
}

function shuffle(deck) {
  const d = deck.slice();
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

function cardEl(card, selected) {
  const el = h('div', 'card' + (card.faceUp ? '' : ' face-down') + (selected ? ' selected' : ''));
  if (card.id) el.dataset.cardId = card.id;
  if (card.faceUp) {
    el.classList.add(isRed(card.suit) ? 'red' : 'black');
    if (card.value > 10) el.classList.add('court');
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', `${card.rank} of ${SUIT_WORDS[card.suit]}`);
    const suit = card.suit + TEXT_STYLE;
    const corner = `<span class="rank">${card.rank}</span><span class="suit">${suit}</span>`;
    el.innerHTML =
      `<div class="corner">${corner}</div><div class="pip">${suit}</div><div class="face"></div>`;
    el.lastChild.style.backgroundImage = `url("${Faces.url(card)}")`;
  }
  return el;
}
