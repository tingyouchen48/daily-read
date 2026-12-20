// Scope the cache by path so other Pages projects on this origin stay independent.
const prefix = 'daily-read:' + self.registration.scope + ':';
// Earlier builds already used the bare v3 key. Keep their cache separate during install.
const version = prefix + 'graduation:v3';
const shell = ['./', './index.html', './styles.css', './app.js', './reader_core.js', './memory_core.js',
  './landscape.js', './manifest.webmanifest', './icon.svg', './icons/icon-192.png',
  './icons/icon-512.png', './art/creeper.png', './articles/index.json'];

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(version);
  await cache.addAll(shell.map(path => new Request(path,{cache:'reload'})));
  const index = await (await cache.match('./articles/index.json')).json();
  const challenges = index.filter(a=>a.category==='Challenge').slice(0,2);
  const offline = new Set([...index.slice(0,14), ...challenges]);
  await Promise.allSettled([...offline].map(a=>cache.add('./articles/'+a.id+'.json')));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for(const name of await caches.keys()) {
    if (name.startsWith(prefix) && name!==version) await caches.delete(name);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch',event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const path = request.url.slice(self.registration.scope.length).split('?')[0];
  if (!shell.includes('./'+path) && !/^articles\/\d{4}-\d\d-\d\d\.json$/.test(path)) return;
  event.respondWith((async()=>{
    const cache = await caches.open(version);
    const key = './'+path;
    const cached = await cache.match(key);
    if(cached && /^(art|icons)\//.test(path)) return cached;
    try {
      const res = await fetch(request);
      if (!res.ok) return cached || res;
      if(path.endsWith('.json')) await res.clone().json();
      await cache.put(key,res.clone()).catch(()=>{});
      return res;
    } catch { return cached || Response.error(); }
  })());
});
