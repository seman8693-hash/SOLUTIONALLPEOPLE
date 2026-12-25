const CACHE_NAME = "solap-pwa-v1";
const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/pwa-192x192.png",
  "/pwa-512x512.png",
  "/apple-touch-icon.png",
  "/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("solap-pwa-") && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isBypassRequest(request, url) {
  if (request.method !== "GET") return true;
  if (url.origin !== self.location.origin) return true;
  if (url.pathname.startsWith("/api/")) return true;
  if (url.pathname === "/sw.js") return true;
  if (url.pathname === "/firebase-applet-config.json") return true;
  if (url.pathname.startsWith("/.well-known/")) return true;
  return false;
}

function offlineFallbackResponse() {
  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>SOLAP Cargo – Sedang Offline</title>
  <style>
    body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#07385f; color:#fff; display:flex; min-height:100vh; align-items:center; justify-content:center; padding:20px; }
    .card { max-width:420px; width:100%; background:#fff; color:#071e36; border-radius:24px; padding:24px; text-align:center; box-shadow:0 20px 50px rgba(0,0,0,.35); }
    h1 { font-size:18px; margin:0 0 8px; }
    p { font-size:13px; color:#475569; line-height:1.5; margin:0 0 18px; }
    button { border:0; border-radius:9999px; background:#0b5d94; color:#fff; font-weight:800; font-size:13px; padding:12px 22px; cursor:pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Koneksi Internet Terputus</h1>
    <p>SOLAP Cargo membutuhkan koneksi internet untuk memuat data tarif, booking, dan tracking terbaru. Periksa sinyal atau Wi-Fi Anda lalu coba lagi.</p>
    <button onclick="window.location.reload()">Muat Ulang</button>
  </div>
</body>
</html>`;
  return new Response(html, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

async function networkFirst(request, isNavigation) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (isNavigation) {
      const rootCached = await cache.match("/");
      if (rootCached) return rootCached;
      return offlineFallbackResponse();
    }
    return new Response("", { status: 504 });
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const fetchPromise = fetch(request)
    .then((response) => {
      if (response && response.ok && response.type === "basic") {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
    .catch(() => null);
  return cached || (await fetchPromise) || new Response("", { status: 504 });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (isBypassRequest(request, url)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, true));
    return;
  }

  if (/\.(png|jpg|jpeg|webp|svg|ico)$/i.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  event.respondWith(networkFirst(request, false));
});
