// Completa dist/ después de `vite build`:
// - copia config.js y privacy.html
// - publica la versión clásica (v2) en /clasico/ como respaldo durante la transición
// - genera el service worker con la lista real de archivos
// - escribe las cabeceras de seguridad de Cloudflare (_headers)
import { cp, readdir, readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dist = join(root, "dist");

for (const f of ["config.js", "privacy.html"]) await cp(join(root, f), join(dist, f));

// Versión clásica: solo archivos de la app (sin SQL, pruebas ni documentación).
const legacy = join(dist, "clasico");
await mkdir(legacy, { recursive: true });
for (const f of await readdir(root)) {
  if (/\.(test\.(js|mjs))$/.test(f) || f === "auth-email-template.html") continue;
  if (/\.(js|css|html|svg|webmanifest)$/.test(f) && !["package.json"].includes(f)) await cp(join(root, f), join(legacy, f));
}

// Service worker: precarga la app y responde desde la red cuando hay conexión.
async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "clasico") out.push(...(await walk(p)));
    } else out.push(p);
  }
  return out;
}
const files = (await walk(dist))
  .map((p) => "./" + relative(dist, p).split("\\").join("/"))
  .filter((p) => !/\/(sw\.js|_headers|og\.png)$/.test(p) && !/\.woff$/.test(p) && !/(cyrillic|greek|vietnamese)/.test(p));
const hash = createHash("sha256");
for (const f of files) hash.update(f + (await stat(join(dist, f))).size);
const version = hash.digest("hex").slice(0, 12);
const assets = ["./", ...files.filter((f) => f !== "./index.html"), "./index.html"];
await writeFile(
  join(dist, "sw.js"),
  `// Generado por web/scripts/postbuild.mjs
const CACHE = "bap-v3-${version}";
const ASSETS = ${JSON.stringify(assets, null, 1)};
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
`,
);

// Cabeceras de seguridad. Las fuentes ya son locales (antes Google Fonts era bloqueado por la propia CSP).
const config = await readFile(join(root, "config.js"), "utf8");
const supabase = config.match(/https:\/\/[a-z0-9-]+\.supabase\.co/)?.[0] || "";
const ws = supabase.replace("https://", "wss://");
const csp = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self' ${supabase} ${ws} https://cdn.jsdelivr.net https://tessdata.projectnaptha.com`,
  "worker-src 'self' blob: https://cdn.jsdelivr.net",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");
await writeFile(
  join(dist, "_headers"),
  `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=()
  Strict-Transport-Security: max-age=31536000
  Content-Security-Policy: ${csp}
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/sw.js
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/config.js
  Cache-Control: no-cache
`,
);
console.log(`postbuild: ${assets.length} archivos en caché (v${version}), versión clásica en /clasico/, _headers generado.`);
