// =====================================================
// sw.js - Service Worker do Motoboys24h
// Estratégia: REDE PRIMEIRO (sempre pega a versão nova do app);
// se estiver sem internet, usa a cópia guardada.
// Nunca guarda chamadas ao Supabase (outro domínio / não-GET).
// Ao publicar uma atualização grande, mude VERSAO (ex.: 'v2').
// =====================================================
const VERSAO = 'v2';
const CACHE = 'motoboys24h-' + VERSAO;

const ARQUIVOS = [
  'index.html', 'empresa.html', 'motoboy.html', 'admin.html',
  'style.css', 'empresa.css', 'motoboy.css', 'admin.css',
  'supabase.js', 'auth.js', 'empresa.js', 'motoboy.js', 'admin.js', 'pwa.js',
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
