// The shell around every game: menu, the five shared buttons, info chips, options, help, keyboard.
const App = (() => {
  const engines = { klondike: Klondike, spider: Spider, freecell: FreeCell, hearts: Hearts, fancyhearts: FancyHearts, uno: Uno, meowdoku: Meowdoku };
  const LAST_GAME = 'cards.lastGame';
  let current = null, name = null;

  const $ = (id) => document.getElementById(id);
  const container = $('game-container');
  const menuButtons = [...document.querySelectorAll('#menu button')];
  const picker = $('gameSelect');
  const titles = {};
  menuButtons.forEach((b) => {
    titles[b.dataset.game] = b.textContent;
    const o = h('option', null, b.textContent);
    o.value = b.dataset.game;
    picker.appendChild(o);
  });

  function selectGame(next) {
    if (next === name) return;
    if (current) current.stop();
    name = next;
    current = engines[name];
    Store.set(LAST_GAME, name);
    menuButtons.forEach((b) => {
      b.classList.toggle('active', b.dataset.game === name);
      b.toggleAttribute('aria-current', b.dataset.game === name);
    });
    picker.value = name;
    document.title = `${titles[name]} · Cards for Dad`;
    container.dataset.game = name;
    UI.setGame(name);
    container.replaceChildren();
    current.start(container, UI);
  }

  // Redraws the buttons and chips to match the game. Games call this whenever something changes.
  let extrasKey = '';
  function refresh() {
    $('undoBtn').disabled = !(current.canUndo && current.canUndo());
    $('undoBtn').title = current.undo ? 'Undo (Ctrl+Z)' : 'Played cards can\'t be taken back in this game';
    $('hintBtn').disabled = !current.canHint();
    $('chips').replaceChildren(...current.info().map(([label, value]) => {
      const c = h('span', 'chip');
      c.append(h('small', null, label), h('b', null, value));
      return c;
    }));
    // Rebuilt only when they differ, so the ticking clock can't swallow a tap.
    const actions = current.actions();
    // A checkbox shows its own tick, so that alone is no reason to rebuild.
    const key = name + JSON.stringify(actions, (k, v) => (k === 'checked' ? 0 : v));
    if (key === extrasKey) return;
    extrasKey = key;
    $('extras').replaceChildren(...actions.map((a) => {
      const run = () => {
        const now = current.actions().find((x) => x.label === a.label);
        if (now) now.run();
      };
      if ('checked' in a) {
        const l = h('label', 'btn check'), input = h('input');
        input.type = 'checkbox';
        input.checked = a.checked;
        input.disabled = !!a.disabled;
        input.addEventListener('change', run);
        l.append(input, a.label);
        return l;
      }
      const b = UI.button(a.label, run, a.primary);
      b.disabled = !!a.disabled;
      return b;
    }));
  }

  function newGame() {
    if (!current.inProgress()) { current.newGame(); return; }
    const counts = !(current.isShared && current.isShared());
    const actions = [{ label: 'Keep playing' }];
    if (current.restart) actions.push({ label: 'Restart this deal', run: current.restart });
    actions.push({ label: 'New Game', primary: true, run: () => { if (counts) UI.record(false); current.newGame(); } });
    UI.modal({ title: 'Start a new game?', body: (counts ? 'The game you\'re playing will count as a loss.' : 'The shared game you\'re playing will be closed.') +
      (current.restart ? ' Restarting the same deal won\'t.' : ''), actions });
  }

  function showOptions() {
    const body = h('div', 'fields');
    const opts = current.options;
    (opts ? opts.schema : []).forEach((f) => {
      const row = h('label', 'field');
      const text = h('span', null);
      text.appendChild(h('b', null, f.label));
      const desc = [f.desc, f.nextGame ? 'Starts with your next new game.' : ''].filter(Boolean).join(' ');
      if (desc) text.appendChild(h('small', null, desc));
      let input;
      if (f.choices) {
        input = h('select');
        f.choices.forEach(([value, label]) => {
          const o = h('option', null, label);
          o.selected = opts.get()[f.key] === value;
          input.appendChild(o);
        });
        input.addEventListener('change', () => opts.set(f.key, f.choices[input.selectedIndex][0]));
      } else {
        input = h('input');
        input.type = 'checkbox';
        input.checked = !!opts.get()[f.key];
        input.addEventListener('change', () => opts.set(f.key, input.checked));
      }
      row.append(text, input);
      body.appendChild(row);
    });
    if (!body.children.length) body.appendChild(h('p', null, 'This game has no options to change.'));
    body.append(h('h3', null, 'Your record'), h('p', null, UI.statsLine(name)));
    UI.modal({ title: `${titles[name]} options`, body, actions: [{ label: 'Done', primary: true }] });
  }

  function showHelp() {
    const body = h('div');
    const list = (items) => {
      const ul = h('ul');
      items.forEach((t) => ul.appendChild(h('li', null, t)));
      body.appendChild(ul);
    };
    list(current.help);
    if (current.restart) {
      body.appendChild(h('h3', null, 'Moving cards'));
      list([
        'Drag a card, or tap it and then tap where it should go. Tap it again to put it back.',
        ...(name === 'spider' ? [] : ['Double-tap a card to send it home. With a mouse, right-click sends home everything that can go.']),
      ]);
    }
    body.appendChild(h('h3', null, 'Keyboard'));
    list([`F2 new game · H hint · Esc close${current.undo ? ' · Ctrl+Z undo' : ''}${current.drawStock ? ' · D draw from the deck' : ''}`]);
    const install = window.PWA && PWA.installHelp();
    if (install) {
      body.appendChild(h('h3', null, 'Install as an app'));
      body.appendChild(install);
    }
    UI.modal({ title: `How to play ${titles[name]}`, body });
  }

  menuButtons.forEach((b) => b.addEventListener('click', () => selectGame(b.dataset.game)));
  picker.addEventListener('change', () => { selectGame(picker.value); picker.blur(); });
  $('newGameBtn').addEventListener('click', newGame);
  $('undoBtn').addEventListener('click', () => current.undo && current.undo());
  $('hintBtn').addEventListener('click', () => current.hint());
  $('optionsBtn').addEventListener('click', showOptions);
  $('helpBtn').addEventListener('click', showHelp);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { UI.closeModal(); return; }
    if (UI.isOpen() || e.target.closest('input, select')) return;
    const key = e.key.toLowerCase();
    if (e.key === 'F2') { e.preventDefault(); newGame(); }
    else if ((e.ctrlKey || e.metaKey) && key === 'z') { e.preventDefault(); if (current.undo) current.undo(); }
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (key === 'h' && current.canHint()) current.hint();
    else if (key === 'd' && current.drawStock) current.drawStock();
  });

  // Phones can close an app in the background without warning: pause and save when hidden.
  let paused = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !paused) { paused = true; current.stop(); }
    else if (!document.hidden && paused) { paused = false; current.start(container, UI); }
  });
  window.addEventListener('pagehide', () => { if (!paused) { paused = true; current.stop(); } });
  window.addEventListener('pageshow', () => { if (paused && !document.hidden) { paused = false; current.start(container, UI); } });

  // Opens the Cats game in a shared link (see share() in meowdoku.js). False if there's no link.
  function openLink() {
    const m = /^#cats=(.*)$/.exec(location.hash);
    if (!m) return false;
    history.replaceState(null, '', location.pathname + location.search); // so a reload keeps your own moves
    const link = Meowdoku.readLink(m[1]);
    const open = () => {
      if (current === Meowdoku) current.stop();
      link.open();
      if (current === Meowdoku) current.start(container, UI);
      else selectGame('meowdoku');
      UI.status('Here\'s the game that was shared with you. 🐾');
    };
    if (link && !link.busy) { UI.closeModal(); open(); return true; }
    selectGame('meowdoku');
    if (link) {
      UI.modal({ title: 'Open the shared game?', body: 'It will replace the Cats game you\'re playing now.',
        actions: [{ label: 'Keep mine' }, { label: 'Open shared game', primary: true, run: open }] });
    } else {
      UI.modal({ title: 'That link doesn\'t work', body: 'Part of it may be missing. Ask for it to be sent again.' });
    }
    return true;
  }
  window.addEventListener('hashchange', openLink);

  UI.onRefresh(refresh);
  if (!openLink()) {
    const last = Store.get(LAST_GAME, 'klondike');
    selectGame(engines[last] ? last : 'klondike');
  }

  return { select: selectGame };
})();
