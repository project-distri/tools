/**
 * @module sw
 *
 * Service Worker for DistriDash Screen Recorder & Demo Studio
 *
 * Strategy:
 * - Pre-caches core app shell assets on install so PWA opens instantaneously offline.
 * - Uses network-first (with cached offline fallback) for HTML navigations.
 * - Uses stale-while-revalidate for same-origin JS/CSS/icon shell bundles.
 * - Uses cache-first inside `MODEL_CACHE` for lazy-downloaded WASM and AI weights
 *   (.wasm, .onnx, .bin, .safetensors, /models/) so heavy models download only once.
 */

const SHELL_CACHE = "distridash-recorder-shell-__BUILD_HASH__";
const MODEL_CACHE = "distridash-recorder-models-v1";

const SHELL_PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

const MODEL_ASSET_RE = /\.(wasm|onnx|bin|safetensors|tflite|gguf)(\?.*)?$/i;
const DEV_BYPASS_RE = /(\/@vite\/|\/@react-refresh|\/src\/|\/node_modules\/)/;

/** Returns true for remote AI model weights, WASM binaries, and HF model URLs eligible for cache-first persistence. */
function isModelWeightUrl(url) {
  return (
    MODEL_ASSET_RE.test(url.pathname) ||
    url.pathname.includes("/models/") ||
    url.hostname === "huggingface.co" ||
    url.hostname.endsWith(".huggingface.co")
  );
}

/** Excludes failed (`!ok`), opaque cross-origin, and synthetic network error responses from Service Worker caches. */
function isCacheableResponse(response) {
  return Boolean(
    response &&
      response.ok &&
      response.type !== "opaque" &&
      response.type !== "error"
  );
}

/** Clones redirected fetch responses without the redirected flag so offline navigations succeed cleanly. */
async function normalizeCacheableResponse(response) {
  if (!response.redirected) return response;
  const buf = await response.clone().arrayBuffer();
  return new Response(buf, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}

/** Builds a clean 503 HTML response when offline navigation finds neither `./index.html` nor `./` in cache. */
function createOfflineHtmlResponse() {
  return new Response(
    "<!doctype html><meta charset='utf-8'><title>Offline</title><body style='font-family:system-ui;padding:2rem'><h1>You are offline</h1><p>Open Screen Recorder Studio once while connected to finish caching offline assets.</p></body>",
    {
      status: 503,
      statusText: "Service Unavailable",
      headers: { "Content-Type": "text/html; charset=utf-8" },
    }
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then(async (cache) => {
        await Promise.all(
          SHELL_PRECACHE_URLS.map(async (assetUrl) => {
            const res = await fetch(new Request(assetUrl, { cache: "reload" }));
            if (!res.ok) {
              throw new Error(`Precache failed (${res.status}) for ${assetUrl}`);
            }
            const clean = await normalizeCacheableResponse(res);
            await cache.put(assetUrl, clean);
          })
        );
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const valid = new Set([SHELL_CACHE, MODEL_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key.startsWith("distridash-recorder-") && !valid.has(key)) {
              return caches.delete(key);
            }
            return Promise.resolve(false);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (DEV_BYPASS_RE.test(url.pathname)) return;

  // Lazy-loaded WASM & local AI model weights: Cache-First forever once downloaded
  if (isModelWeightUrl(url)) {
    event.respondWith(
      caches.open(MODEL_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        try {
          const response = await fetch(request);
          if (isCacheableResponse(response)) {
            event.waitUntil(cache.put(request, response.clone()));
          }
          return response;
        } catch {
          return new Response("", { status: 503, statusText: "Offline" });
        }
      })
    );
    return;
  }

  // Only manage same-origin shell & static assets below
  if (url.origin !== self.location.origin) return;

  // Navigation requests: Network-first with cached shell fallback offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (isCacheableResponse(response)) {
            const clean = await normalizeCacheableResponse(response);
            event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.put("./index.html", clean.clone())));
            return clean;
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          return (
            (await cache.match("./index.html")) ||
            (await cache.match("./")) ||
            createOfflineHtmlResponse()
          );
        })
    );
    return;
  }

  // Same-origin bundled assets: Stale-While-Revalidate
  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const networkPromise = fetch(request)
        .then(async (response) => {
          if (isCacheableResponse(response)) {
            const clean = await normalizeCacheableResponse(response);
            event.waitUntil(cache.put(request, clean.clone()));
            return clean;
          }
          return response;
        })
        .catch(() => cached || new Response("", { status: 503, statusText: "Offline" }));
      return cached || networkPromise;
    })
  );
});

self.addEventListener("message", (event) => {
  if (event.origin && event.origin !== self.location.origin) return;
  const type = event.data && event.data.type;
  if (type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (type === "GET_CACHE_STATS" && event.ports && event.ports[0]) {
    event.waitUntil(
      (async () => {
        const modelCache = await caches.open(MODEL_CACHE);
        const shellCache = await caches.open(SHELL_CACHE);
        const [modelKeys, shellKeys] = await Promise.all([
          modelCache.keys(),
          shellCache.keys(),
        ]);
        let modelBytes = 0;
        for (const req of modelKeys) {
          const res = await modelCache.match(req);
          if (res) {
            const lenHeader = res.headers.get("content-length");
            const parsedHeader = lenHeader ? Number(lenHeader) : 0;
            if (parsedHeader > 0) {
              modelBytes += parsedHeader;
            } else {
              try {
                const blob = await res.clone().blob();
                modelBytes += blob.size;
              } catch {
                // Ignore unreadable opaque entries
              }
            }
          }
        }
        event.ports[0].postMessage({
          shellEntries: shellKeys.length,
          modelEntries: modelKeys.length,
          modelBytes,
        });
      })()
    );
    return;
  }

  if (type === "CLEAR_MODEL_CACHE" && event.ports && event.ports[0]) {
    event.waitUntil(
      caches.delete(MODEL_CACHE).then((deleted) => {
        event.ports[0].postMessage({ cleared: deleted });
      })
    );
  }
});
