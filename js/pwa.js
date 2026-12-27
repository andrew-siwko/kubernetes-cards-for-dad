// Installing and offline play. Everything still works as a plain web page without this.
const PWA = window.PWA = (() => {
  let installPrompt = null;
  const installed = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; });

  // What the Help dialog says about installing, or null once it's installed.
  function installHelp() {
    if (installed()) return null;
    if (installPrompt) {
      return UI.button('Install Cards', () => {
        installPrompt.prompt();
        installPrompt = null;
        UI.closeModal();
      }, true);
    }
    const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    return h('p', null, iOS
      ? 'In Safari, tap the Share button, then "Add to Home Screen". It then opens full screen and works offline.'
      : 'Use your browser\'s menu and choose "Install" or "Add to Home screen". It then opens in its own window and works offline.');
  }

  if ('serviceWorker' in navigator && /^http/.test(location.protocol)) {
    const hadWorker = !!navigator.serviceWorker.controller;
    const bar = document.getElementById('updateBar');
    navigator.serviceWorker.register('sw.js').then((reg) => {
      const offer = (worker) => {
        if (!worker || !navigator.serviceWorker.controller) return;
        bar.hidden = false;
        document.getElementById('updateBtn').onclick = () => worker.postMessage('activate');
      };
      offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker.addEventListener('statechange', () => { if (worker.state === 'installed') offer(worker); });
      });
      // An installed app can stay open for days, so look again whenever it comes back.
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(() => { /* no offline play, but the games still work */ });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadWorker) location.reload(); });
  }

  return { installHelp };
})();
