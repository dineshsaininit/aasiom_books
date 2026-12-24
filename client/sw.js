'use strict';
/* Service worker: opens the installed app instantly from a cached shell.
   Only the public app files are cached. Anything under /api (accounts, books, attachments) always
   goes to the server and is never written to this cache. The server fills in the two values below. */
const BUILD = '__BUILD__';
const SHELL = ['__SHELL__'];
const CACHE = 'aasiom-shell-' + BUILD;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'no-cache' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('aasiom-shell-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
// A new version waits until the person chooses to reload, so an open form is never interrupted.
self.addEventListener('message', (e) => { if (e.data === 'activate') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api')) return;
  const key = e.request.mode === 'navigate' ? '/' : url.pathname;
  if (!SHELL.includes(key)) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key)).then((hit) => hit || fetch(e.request)));
});
