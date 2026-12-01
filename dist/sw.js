// Generado por web/scripts/postbuild.mjs
const CACHE = "bap-v3-a2359868afb8";
const ASSETS = [
 "./",
 "./assets/index-BJH6dqxJ.css",
 "./assets/index-Dey9lLcU.js",
 "./assets/inter-latin-ext-wght-normal-DO1Apj_S.woff2",
 "./assets/inter-latin-wght-normal-Dx4kXJAl.woff2",
 "./assets/plus-jakarta-sans-latin-ext-wght-normal-DmpS2jIq.woff2",
 "./assets/plus-jakarta-sans-latin-wght-normal-eXO_dkmS.woff2",
 "./config.js",
 "./icon-192.png",
 "./icon-512.png",
 "./icon.svg",
 "./manifest.webmanifest",
 "./privacy.html",
 "./index.html"
];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.includes("/clasico/") ||
    ["code", "error", "error_code", "error_description", "flow_id"].some((k) => url.searchParams.has(k))) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(event.request);
      if (response.ok && !url.pathname.endsWith("/sw.js")) cache.put(event.request, response.clone());
      return response;
    } catch {
      return (await cache.match(event.request, { ignoreSearch: event.request.mode === "navigate" })) ||
        (event.request.mode === "navigate" ? await cache.match("./index.html") : undefined) || Response.error();
    }
  })());
});
