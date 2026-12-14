// Guarda a interface no celular. O PC acrescenta BUILD e FILES no topo: mudou a versão, o celular baixa de novo.
/* global BUILD, FILES */
const CACHE = `claudio-${BUILD}`;

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

// Interface: sempre a cópia guardada. Pedidos ao PC (/api) passam direto.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const key = e.request.mode === 'navigate' ? '/' : url.pathname;
  e.respondWith(caches.match(key, { cacheName: CACHE }).then((hit) => hit || fetch(e.request)));
});

self.addEventListener('push', (e) => {
  let n = {}; try { n = e.data.json(); } catch { /* aviso vazio */ }
  const link = n.link || {};
  e.waitUntil(self.registration.showNotification(n.title || 'CLAUDIO', { body: n.body || '', icon: '/assets/icon.png', badge: '/assets/icon-badge.png', lang: 'pt-BR',
    tag: link.conversationId ? `conversa-${link.conversationId}` : undefined, renotify: !!link.conversationId, data: link }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { view, conversationId } = e.notification.data || {};
  const hash = conversationId ? `#/chat?c=${Number(conversationId)}` : view ? `#/${String(view).replace(/[^\w-]/g, '')}` : '#/overview';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((open) => {
    if (!open.length) return self.clients.openWindow(`/${hash}`);
    open[0].postMessage({ go: hash });
    return open[0].focus();
  }));
});
