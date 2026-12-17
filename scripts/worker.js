/* CACHE and SHELL are injected after next build. */
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll(SHELL.map((path) => new Request(path, { cache: 'reload' })))))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((key) => key.startsWith('mobile-finance-shell-') && key !== CACHE)
      .map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search) return
  if (!SHELL.includes(url.pathname)) return

  if (request.mode === 'navigate' && url.pathname === '/') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE)
      try {
        const response = await fetch(request)
        if (response.ok) return response
        return await cache.match('/') ?? response
      } catch {
        return await cache.match('/') ?? Response.error()
      }
    })())
    return
  }

  if (url.pathname !== '/') {
    event.respondWith(caches.open(CACHE).then(async (cache) => await cache.match(url.pathname) ?? fetch(request)))
  }
})
