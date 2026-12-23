const CACHE = "webterm-shell-v2";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const res = await fetch("/");
      if (res.ok) {
        await cache.put("/", res.clone());
        const html = await res.text();
        const urls = new Set();
        for (const m of html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["']/g)) {
          const url = new URL(m[1], self.location.origin);
          if (url.origin === self.location.origin) urls.add(url.pathname + url.search);
        }
        await Promise.allSettled([...urls].map((u) => cache.add(u)));
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      const cache = await caches.open(CACHE);
      const shell = await cache.match("/");
      if (shell) {
        const keep = new Set();
        const html = await shell.text();
        for (const m of html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["']/g)) {
          const url = new URL(m[1], self.location.origin);
          if (url.origin === self.location.origin) keep.add(url.pathname + url.search);
        }
        for (const req of await cache.keys()) {
          const url = new URL(req.url);
          if (url.pathname.startsWith("/assets/") && !keep.has(url.pathname + url.search)) {
            await cache.delete(req);
          }
        }
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.headers.has("range")) return;
  event.respondWith(networkFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const cached = await cache.match(req);
    if (cached) return cached;
    if (req.mode === "navigate") {
      const shell = await cache.match("/");
      if (shell) return shell;
    }
    throw err;
  }
}
