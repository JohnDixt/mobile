// Offline cache: the app loads without network; Claude calls always need network.
// Network first, and never from the browser's HTTP cache (GitHub Pages lets it keep pages
// for 10 minutes), so a published update is picked up at the next launch.
const CACHE = "sacrilegon-__VERSIONE__";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([new Request("./", { cache: "no-store" })])));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  // Drop caches of older versions.
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.endsWith("/version.json")) return; // always straight to the network
  const pagina = e.request.mode === "navigate";
  e.respondWith(
    fetch(e.request, { cache: pagina ? "no-store" : "default" })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(pagina ? "./" : e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(pagina ? "./" : e.request).then((r) => r || caches.match("./")))
  );
});
