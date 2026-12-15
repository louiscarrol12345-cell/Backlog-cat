const CACHE = "backlogcat-v7";
const SHELL = ["./", "./index.html", "./manifest.webmanifest", "./icon-180.png", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      // allSettled: one missing file must never block the install
      .then((c) => Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: "reload" })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first with a timeout (so weak signal falls back fast) and no-cache
// (so GitHub Pages' 10-minute HTTP cache can't serve a stale index.html).
function fresh(url, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  return fetch(url, { cache: "no-cache", signal: ctl.signal }).finally(() => clearTimeout(t));
}

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fresh(req.url, req.mode === "navigate" ? 3000 : 8000);
      if (res.status === 200) {
        const copy = res.clone(); // only good, complete responses are cached
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      }
      const hit = await caches.match(req, { ignoreSearch: true });
      return hit || res;
    } catch (_) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === "navigate") { const home = await caches.match("./index.html"); if (home) return home; }
      return Response.error();
    }
  })());
});
