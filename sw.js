/* GloriusRails service worker — repeat-visit load optimization.
   Bump CACHE_VERSION when the caching strategy changes (old caches are
   deleted on activate). Day-to-day deploys do NOT need a bump: own
   static files are stale-while-revalidate, so a new index/geometry is
   fetched in the background on every visit and served on the next one —
   the site can never be stuck on a stale build.

   Strategies:
   - Own static files (index/navigation, geometry.js, sncf-stops.js,
     trains3d.js, models-data.js): stale-while-revalidate.
   - Versioned CDN assets (Cesium + MapLibre on jsdelivr/unpkg, URLs
     contain the exact version): cache-first, immutable.
   - Everything else (map tiles, live feeds, Worker API): network only,
     never cached — live data must stay live. */
"use strict";
const CACHE_VERSION = "gloriusrails-v1";
const OWN_STATIC = new Set([
  "/", "/index.html", "/geometry.js", "/sncf-stops.js",
  "/trains3d.js", "/models-data.js", "/mav-data.js"
]);
const CDN_HOSTS = new Set(["cdn.jsdelivr.net", "unpkg.com"]);

self.addEventListener("install", event => {
  self.skipWaiting();
  // Warm the cache with the globe library: on the first visit Cesium
  // loads before this worker registers, so without warming it would
  // only be cached from the second visit. Best-effort: a CDN failure
  // must never fail installation (browser HTTP cache usually makes
  // this cheap). MapLibre caches itself on first 2D use.
  event.waitUntil(
    caches.open(CACHE_VERSION).then(cache => Promise.allSettled([
      cache.add("https://cdn.jsdelivr.net/npm/cesium@1.124.0/Build/Cesium/Cesium.js"),
      cache.add("https://cdn.jsdelivr.net/npm/cesium@1.124.0/Build/Cesium/Widgets/widgets.css"),
      // Own static files fetched before this worker took control:
      cache.add("./"),
      cache.add("geometry.js"),
      cache.add("sncf-stops.js"),
      cache.add("mav-data.js"),
      cache.add("trains3d.js")
    ]))
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isOwnStatic(url) {
  if (url.origin !== self.location.origin) return false;
  // Works at domain root and under a project path (GitHub Pages
  // /gloriusrails/): match the trailing file name / directory index.
  const path = url.pathname;
  if (path.endsWith("/")) return true;
  const file = "/" + path.split("/").pop();
  return OWN_STATIC.has(file);
}

function cacheable(response) {
  return response && (response.ok || response.type === "opaque");
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (CDN_HOSTS.has(url.hostname)) {
    // Cache-first: versioned library files never change under their URL.
    event.respondWith(
      caches.open(CACHE_VERSION).then(async cache => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (cacheable(res)) cache.put(req, res.clone());
        return res;
      })
    );
    return;
  }

  if (req.mode === "navigate" || isOwnStatic(url)) {
    // Stale-while-revalidate: instant from cache, fresh copy fetched in
    // the background for the next visit. First visit (no cache) waits
    // for the network as usual.
    event.respondWith(
      caches.open(CACHE_VERSION).then(async cache => {
        const hit = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
        const network = fetch(req)
          .then(res => {
            if (cacheable(res)) cache.put(req, res.clone());
            return res;
          })
          .catch(() => hit);
        return hit || network;
      })
    );
    return;
  }
  // Tiles, feeds, Worker API: straight to network, untouched.
});
