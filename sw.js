// Stores the app on the device so it opens without a connection.
// The build stamp changes with every release, which is what tells the browser to fetch a new copy.
const BUILD = "2026-12-05.e062464";
const PREFIX = "ds-prep-";
const CACHE = PREFIX + BUILD;
const FILES = ["index.html", "manifest.webmanifest", "sqlworker.js", "pyworker.js",
  "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];
// Python and SQLite come from these pinned addresses the first time code is run. Their files never change,
// so they are kept in a store of their own that outlives app updates.
const LIBS = ["https://cdn.jsdelivr.net/pyodide/v314.0.8/full/", "https://cdn.jsdelivr.net/npm/sql.js@1.17.0/dist/"];
const LIB_CACHE = "code-libs-1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // "reload" skips the browser's own cache, so a new release never stores stale files
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (LIBS.some((prefix) => request.url.startsWith(prefix))) {
    event.respondWith(caches.open(LIB_CACHE).then((cache) =>
      cache.match(request.url).then((hit) => hit ||
        fetch(request.url, { mode: "cors", credentials: "omit" }).then((response) => {
          if (response.ok) cache.put(request.url, response.clone());
          return response;
        }))));
    return;
  }
  if (new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    // every way of opening the app gets the one stored page
    event.respondWith(
      caches.match("index.html", { cacheName: CACHE }).then((hit) => hit || fetch(request)));
    return;
  }
  event.respondWith(
    caches.match(request, { cacheName: CACHE, ignoreSearch: true }).then((hit) => hit || fetch(request)));
});
