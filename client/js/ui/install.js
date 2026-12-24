'use strict';
/* ================= Installable app + updates + card depth ================= */
const AppInstall = {
  prompt: null,
  get installed() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; },
  get ios() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); },
  /** a button only when installing is possible right now */
  button(cls = 'btn') { return !this.installed && (this.prompt || this.ios) ? `<button class="${cls}" type="button" data-act="install-app">${ic('download', 16)} Install app</button>` : ''; },
  card() {
    const how = this.installed ? 'You are using the installed app.'
      : this.prompt || this.ios ? 'Install Books on this device. It opens in its own window with its own icon.'
        : 'Open this site in Chrome or Edge on a computer or Android phone, or in Safari on an iPhone, to install it.';
    return `<div class="card"><h3>${ic('download')} Get the app</h3><p class="muted">${how}</p><p class="muted sm mt">Your books stay on the server and are not stored in the app, so a lost device does not hold a copy. Signing in needs a connection.</p><div class="mt">${this.button('btn primary')}</div></div>`;
  },
};
Act['install-app'] = async () => {
  if (AppInstall.prompt) {
    const p = AppInstall.prompt; AppInstall.prompt = null; p.prompt();
    if ((await p.userChoice).outcome === 'accepted') toast('Books is being installed');
    AppInstall.refresh(); return;
  }
  modal(`<h2>Install on iPhone or iPad</h2><ol style="margin:12px 0 0 20px;line-height:2"><li>Open this page in Safari</li><li>Tap the Share button</li><li>Choose <b>Add to Home Screen</b></li></ol><div class="row end"><button class="btn primary" data-act="close">Done</button></div>`);
};
AppInstall.refresh = () => {
  const slot = $('#install-slot'); if (slot) slot.innerHTML = AppInstall.button('btn sm');
  if (DB.state?.workspaces.length && parseHash().sec === 'settings' && !Overlay.stack.length) Bus.emit('install-ready');
};
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); AppInstall.prompt = e; AppInstall.refresh(); });
window.addEventListener('appinstalled', () => { AppInstall.prompt = null; AppInstall.refresh(); });
Bus.on('install-ready', () => { const c = $('#install-card'); if (c) c.innerHTML = AppInstall.card(); });

/* The build tag is only present in production, so development always loads fresh files. */
if ('serviceWorker' in navigator && document.querySelector('meta[name=app-build]')) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      let reloading = false;
      const offer = (w) => {
        if (!w || !navigator.serviceWorker.controller || $('#update-bar')) return;
        document.body.insertAdjacentHTML('beforeend', '<div id="update-bar" role="status"><span>A new version of Books is ready.</span><button class="btn sm primary" type="button">Update now</button></div>');
        $('#update-bar button').onclick = async () => {
          if (DB.state && DB.dirty) { await DB.flush(); if (DB.dirty) return toast('Save or resolve your changes first', 'err'); }
          reloading = true; w.postMessage('activate');
        };
      };
      offer(reg.waiting);
      reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) location.reload(); });
      setInterval(() => reg.update().catch(() => { }), 30 * 60 * 1000);
    } catch (e) { console.warn('App cache unavailable', e); }
  });
}

/* Summary cards lean a few degrees towards the pointer. Mouse only; never on touch or reduced motion. */
if (matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)').matches) {
  let card = null, ev = null, raf = 0;
  const flat = (c) => { c.style.removeProperty('--rx'); c.style.removeProperty('--ry'); };
  const lean = () => {
    raf = 0; if (!card || !card.isConnected) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--ry', (((ev.clientX - r.left) / r.width - .5) * 9).toFixed(2) + 'deg');
    card.style.setProperty('--rx', ((.5 - (ev.clientY - r.top) / r.height) * 9).toFixed(2) + 'deg');
  };
  document.addEventListener('pointermove', (e) => {
    const c = e.target.closest?.('.card.kpi,.card.ws-card') || null;
    if (card && c !== card) flat(card);
    card = c; ev = e; if (c && !raf) raf = requestAnimationFrame(lean);
  }, { passive: true });
}
