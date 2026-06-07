// WARZONE service worker.
//
// Hand-rolled, no build step. Vite emits content-hashed asset names, so we
// cannot precache a fixed list. Instead we cache on demand: every successful
// same-origin GET is stored, and future requests are served cache-first with a
// network fallback. A version tag lets us drop stale caches on activate.

const CACHE = "warzone-v1";

self.addEventListener("install", (event) => {
  // The app shell is enough to boot offline; hashed assets fill in on first use.
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(["./", "./index.html"])),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  // Only handle same-origin GETs; let everything else hit the network directly.
  if (
    req.method !== "GET" ||
    new URL(req.url).origin !== self.location.origin
  ) {
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req)
        .then((res) => {
          // Cache a clone of any good response for next time.
          if (res && res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => {
          // Offline and not cached: for navigations, fall back to the shell.
          if (req.mode === "navigate") return caches.match("./index.html");
          return Response.error();
        });
    }),
  );
});
