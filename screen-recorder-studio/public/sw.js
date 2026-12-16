/**
 * Service Worker for DistriDash Screen Recorder & Demo Studio
 *
 * Strategy:
 * - Pre-caches core app shell assets on install so PWA opens instantaneously offline.
 * - Uses network-first (with cached offline fallback) for HTML navigations.
 * - Uses stale-while-revalidate for same-origin JS/CSS/icon shell bundles.
 * - Uses cache-first inside `MODEL_CACHE` for lazy-downloaded WASM and AI weights
 *   (.wasm, .onnx, .bin, .safetensors, /models/) so heavy models download only once.
 */

const SHELL_CACHE = "distridash-recorder-shell-v1";
const MODEL_CACHE = "distridash-recorder-models-v1";

const SHELL_PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

const MODEL_ASSET_RE = /\.(wasm|onnx|bin|safetensors|tflite|gguf)(\?.*)?$/i;
const DEV_BYPASS_RE = /(\/@vite\/|\/@react-refresh|\/src\/|\/node_modules\/)/;

function isModelWeightUrl(url) {
  return (
    MODEL_ASSET_RE.test(url.pathname) ||
    url.pathname.includes("/models/") ||
    url.hostname.endsWith("huggingface.co")
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_PRECACHE_URLS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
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
        const response = await fetch(request);
        if (response && (response.ok || response.type === "opaque")) {
          void cache.put(request, response.clone());
        }
        return response;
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
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            void caches.open(SHELL_CACHE).then((c) => c.put("./index.html", copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          return (await cache.match("./index.html")) || (await cache.match("./"));
        })
    );
    return;
  }

  // Same-origin bundled assets: Stale-While-Revalidate
  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const networkPromise = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            void cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkPromise;
    })
  );
});

self.addEventListener("message", (event) => {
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
            const len = res.headers.get("content-length");
            if (len) modelBytes += Number(len) || 0;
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
