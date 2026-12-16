/* SMART POS service worker.
 * Caches ONLY: the app's static files (scripts, styles, fonts, icons) and two data-free shell pages (/pos-offline, /offline).
 * It never caches API calls, server actions, or any page containing business data. Sales made offline are stored by the app
 * itself in IndexedDB (see src/lib/offline), not here. */
const VERSION = "v1";
const STATIC = `smartpos-static-${VERSION}`;
const PAGES = `smartpos-pages-${VERSION}`;
const OFFLINE_POS = "/pos-offline";
const OFFLINE_PAGE = "/offline";

self.addEventListener("install", (event) => { event.waitUntil(precache()); self.skipWaiting(); });
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== STATIC && k !== PAGES && k.startsWith("smartpos-")) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("message", (event) => { if (event.data && event.data.type === "PRECACHE") event.waitUntil(precache()); });

async function cacheAssetsFrom(html) {
  const urls = [...new Set(html.match(/\/_next\/static\/[^"'\s\\)]+/g) || [])];
  const cache = await caches.open(STATIC);
  await Promise.all(urls.map(async (u) => { if (await cache.match(u)) return; try { const r = await fetch(u); if (r.ok) await cache.put(u, r); } catch (e) { /* retried next time */ } }));
}
async function precache() {
  const pages = await caches.open(PAGES);
  for (const url of [OFFLINE_POS, OFFLINE_PAGE]) {
    try {
      const res = await fetch(url, { credentials: "include" });
      // A redirect means the user is signed out (we got the login page): never cache that under the shell URL.
      if (!res.ok || res.redirected) continue;
      await pages.put(url, res.clone()); await cacheAssetsFrom(await res.text());
    } catch (e) { /* offline or signed out: try again later */ }
  }
}
async function cacheFirst(request) {
  const cache = await caches.open(STATIC); const hit = await cache.match(request); if (hit) return hit;
  const res = await fetch(request); if (res.ok) cache.put(request, res.clone()); return res;
}
async function navigate(request, url) {
  try {
    const res = await fetch(request);
    if ((url.pathname === OFFLINE_POS || url.pathname === OFFLINE_PAGE) && res.ok && !res.redirected) (await caches.open(PAGES)).put(url.pathname, res.clone());
    return res;
  } catch (e) {
    const pages = await caches.open(PAGES);
    const wantsPos = url.pathname === "/pos" || url.pathname.startsWith("/pos/") || url.pathname === OFFLINE_POS;
    return (wantsPos && (await pages.match(OFFLINE_POS))) || (await pages.match(OFFLINE_PAGE)) || new Response("You are offline.", { status: 503, headers: { "Content-Type": "text/plain" } });
  }
}
self.addEventListener("fetch", (event) => {
  const req = event.request; if (req.method !== "GET") return;
  const url = new URL(req.url); if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest") { event.respondWith(cacheFirst(req).catch(() => fetch(req))); return; }
  if (req.mode === "navigate") event.respondWith(navigate(req, url));
});
