// =====================================================
// sw.js - Service Worker do Motoboys24h
// Estratégia: REDE PRIMEIRO (sempre pega a versão nova do app);
// se estiver sem internet, usa a cópia guardada.
// Nunca guarda chamadas ao Supabase (outro domínio / não-GET).
// Ao publicar uma atualização grande, mude VERSAO (ex.: 'v2').
// =====================================================
const VERSAO = 'v5';
const CACHE = 'motoboys24h-' + VERSAO;

const ARQUIVOS = [
  'index.html', 'empresa.html', 'motoboy.html', 'admin.html',
  'style.css', 'empresa.css', 'motoboy.css', 'admin.css',
  'supabase.js', 'auth.js', 'empresa.js', 'motoboy.js', 'admin.js', 'mapa.js', 'geocode.js', 'push.js', 'pwa.js',
  'manifest.json', 'icon-192.png', 'icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(
        ARQUIVOS.map((a) => c.add(new Request(a, { cache: 'reload' })))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((chaves) => Promise.all(
        chaves.filter((k) => k.startsWith('motoboys24h-') && k !== CACHE)
              .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;

  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copia = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copia));
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((r) =>
          r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())
        )
      )
  );
});

// ---------- Notificações push ----------
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.titulo || 'Nova corrida', {
    body: d.corpo || '',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: d.tag || 'corrida',
    renotify: true,
    vibrate: [200, 100, 200],
    data: { url: d.url || 'motoboy.html' }
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || 'motoboy.html',
                      self.registration.scope).href;
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
      for (const c of lista) {
        if (c.url.startsWith(self.registration.scope) && 'focus' in c) return c.focus();
      }
      return clients.openWindow(url);
    })
  );
});
